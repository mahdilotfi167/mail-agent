//! Notes end to end: what reaches the model, and what the model may change.

use std::sync::{Arc, Mutex};

use mail_agent_app_runtime::Runtime;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

type Seen = Arc<Mutex<Vec<String>>>;

/// Makes each of `calls` in its own turn, then answers in text.
async fn model(calls: Vec<(&'static str, Value)>) -> (String, Seen) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let seen: Seen = Arc::default();
    let log = seen.clone();
    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let mut request = Vec::new();
            let mut buf = [0u8; 8192];
            loop {
                let n = socket.read(&mut buf).await.unwrap_or(0);
                if n == 0 {
                    break;
                }
                request.extend_from_slice(&buf[..n]);
                let text = String::from_utf8_lossy(&request).into_owned();
                if let Some(end) = text.find("\r\n\r\n") {
                    let length = text[..end]
                        .lines()
                        .filter_map(|line| line.split_once(':'))
                        .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
                        .and_then(|(_, value)| value.trim().parse::<usize>().ok())
                        .unwrap_or(0);
                    if request.len() >= end + 4 + length {
                        break;
                    }
                }
            }
            let text = String::from_utf8_lossy(&request).into_owned();
            let done = text.matches("\"role\":\"tool\"").count();
            log.lock().unwrap().push(text.clone());
            let learning = text.contains("You keep the notes");
            let chunk = match calls.get(done) {
                _ if learning => json!({"choices":[{"delta":{"content":
                    "{\"changes\":[{\"key\":\"composer\",\"old\":null,\"new\":\"No greeting\",\"reason\":\"Removed\"}]}"
                },"finish_reason":"stop"}]}),
                Some((name, arguments)) => json!({"choices":[{"delta":{"tool_calls":[{
                    "index":0,"id":format!("call-{done}"),"type":"function",
                    "function":{"name":name,"arguments":arguments.to_string()}}]},
                    "finish_reason":"tool_calls"}]}),
                None => {
                    json!({"choices":[{"delta":{"content":"ALL-DONE"},"finish_reason":"stop"}]})
                }
            };
            let body = format!("data: {chunk}\n\ndata: [DONE]\n\n");
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = socket.write_all(response.as_bytes()).await;
        }
    });
    (format!("http://{address}/v1"), seen)
}

struct App {
    server: mock_exchange::MockServer,
    _dir: tempfile::TempDir,
    runtime: Runtime,
    account: String,
    seen: Seen,
}

impl App {
    async fn new(calls: Vec<(&'static str, Value)>) -> Self {
        let (base_url, seen) = model(calls).await;
        let server = mock_exchange::MockServer::start(mock_exchange::MockConfig {
            auth: mock_exchange::AuthMode::None,
            ..mock_exchange::MockConfig::default()
        })
        .await
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let runtime = Runtime::open_with_secrets(
            dir.path().into(),
            Arc::new(mail_agent_secrets::MemoryStore::default()),
        )
        .unwrap();
        runtime
            .dispatch(json!({"op":"connect_mock","endpoint":server.endpoint().as_str()}))
            .await
            .unwrap();
        let boot = runtime.dispatch(json!({"op":"bootstrap"})).await.unwrap();
        let account = boot["accounts"][0]["id"].as_str().unwrap().to_owned();
        for request in [
            json!({"op":"provider_save","profile":{"kind":"custom","baseUrl":base_url,"model":"m","contextWindow":32000}}),
            json!({"op":"provider_select","kind":"custom"}),
            // Note changes must ask even then.
            json!({"op":"update_settings","patch":{"agentAutoApprove":true}}),
        ] {
            runtime.dispatch(request).await.unwrap();
        }
        Self {
            server,
            _dir: dir,
            runtime,
            account,
            seen,
        }
    }

    async fn note(&self, key: &str, content: &str, description: Option<&str>) {
        self.runtime
            .dispatch(json!({"op":"save_note","accountId":self.account,"key":key,
                "content":content,"description":description}))
            .await
            .unwrap();
    }

    async fn content(&self, key: &str) -> String {
        let list = self
            .runtime
            .dispatch(json!({"op":"list_notes","accountId":self.account}))
            .await
            .unwrap();
        list["notes"]
            .as_array()
            .unwrap()
            .iter()
            .find(|note| note["key"] == key)
            .map_or("", |note| note["content"].as_str().unwrap())
            .to_owned()
    }

    async fn send(&self) -> Value {
        let thread = self
            .runtime
            .dispatch(json!({"op":"agent_new_thread"}))
            .await
            .unwrap();
        self.runtime
            .dispatch(json!({"op":"agent_send","threadId":thread["thread"]["id"],"text":"go"}))
            .await
            .unwrap()
    }

    async fn close(self) {
        drop(self.runtime);
        self.server.shutdown().await;
    }

    fn request(&self, index: usize) -> String {
        self.seen.lock().unwrap()[index].clone()
    }
}

#[tokio::test]
async fn standing_notes_and_the_index_reach_the_model_and_others_load_on_demand() {
    let app = App::new(vec![("load_note", json!({"key":"weekly-report"}))]).await;
    app.note("system", "SYSTEM-NOTE", None).await;
    app.note("memory", "MEMORY-NOTE", None).await;
    app.note("triage", "TRIAGE-NOTE", None).await;
    app.note("weekly-report", "REPORT-BODY", Some("REPORT-DESCRIPTION"))
        .await;

    app.send().await;

    let first = app.request(0);
    for expected in [
        "SYSTEM-NOTE",
        "MEMORY-NOTE",
        "weekly-report: REPORT-DESCRIPTION",
    ] {
        assert!(first.contains(expected), "{expected}: {first}");
    }
    assert!(!first.contains("REPORT-BODY") && !first.contains("TRIAGE-NOTE"));
    assert!(app.request(1).contains("REPORT-BODY"));
    app.close().await;
}

#[tokio::test]
async fn changing_a_note_waits_for_approval_even_in_auto_mode() {
    let app = App::new(vec![(
        "edit_note",
        json!({"key":"memory","old":"tea","new":"coffee"}),
    )])
    .await;
    app.note("memory", "Likes tea", None).await;

    let sent = app.send().await;
    let approval = sent["pendingApproval"].clone();
    assert_eq!(approval["actionTitle"], "Change a note", "{sent}");
    assert_eq!(approval["note"]["before"], "Likes tea", "{approval}");
    assert_eq!(approval["note"]["after"], "Likes coffee");
    assert_eq!(app.content("memory").await, "Likes tea");

    app.runtime
        .approval_decide(
            approval["id"].as_str().unwrap().to_owned(),
            "approve".to_owned(),
        )
        .await
        .unwrap();
    assert_eq!(app.content("memory").await, "Likes coffee");
    app.close().await;
}

#[tokio::test]
async fn a_new_note_needs_a_description_and_a_denied_one_is_not_written() {
    let app = App::new(vec![("edit_note", json!({"key":"reports","new":"x"}))]).await;
    let sent = app.send().await;
    assert!(sent["pendingApproval"].is_null(), "{sent}");
    app.close().await;

    let app = App::new(vec![(
        "edit_note",
        json!({"key":"reports","new":"x","description":"Weekly reports"}),
    )])
    .await;
    let sent = app.send().await;
    let id = sent["pendingApproval"]["id"]
        .as_str()
        .expect("asks")
        .to_owned();
    app.runtime
        .approval_decide(id, "deny".to_owned())
        .await
        .unwrap();
    assert_eq!(app.content("reports").await, "");
    app.close().await;
}

#[tokio::test]
async fn a_draft_waits_until_the_writing_style_was_read() {
    let draft = (
        "save_draft",
        json!({"to":["a@example.test"],"subject":"s","body":"b"}),
    );
    let load = ("load_note", json!({"key":"composer"}));
    let app = App::new(vec![draft.clone(), load, draft]).await;
    app.note("composer", "STYLE-NOTE", None).await;

    let sent = app.send().await;

    // The first attempt is turned back, the second runs after the load.
    assert!(
        app.request(1)
            .contains("call load_note with key composer first")
    );
    assert!(app.request(2).contains("STYLE-NOTE"));
    let text = sent.to_string();
    assert!(
        sent["pendingApproval"].is_null() && text.contains("ALL-DONE"),
        "{text}"
    );
    app.close().await;
}

/// The assistant drafts a reply to an HTML mail, the user edits it and sends.
async fn send_edited_reply(learn: bool, body: impl Fn(&str) -> String) -> (App, Value) {
    let app = App::new(vec![(
        "save_draft",
        json!({"replyTo":"m1","mode":"reply","body":"Dear Sara,\nAGENT-LINE"}),
    )])
    .await;
    app.runtime
        .dispatch(json!({"op":"update_settings","patch":{"agentLearnFromEdits":learn}}))
        .await
        .unwrap();
    app.server
        .exchange()
        .deliver_custom(mock_exchange::Delivery {
            folder: "inbox".into(),
            from_name: Some("Sara".into()),
            from_address: "sara@example.test".into(),
            to_address: "demo@example.test".into(),
            subject: "Plan".into(),
            body: "<p>QUOTED-ORIGINAL</p>".into(),
            html: true,
            unread: true,
            in_reply_to: None,
        })
        .unwrap();
    app.runtime
        .dispatch(json!({"op":"sync_action","action":"now"}))
        .await
        .unwrap();
    let boot = app
        .runtime
        .dispatch(json!({"op":"bootstrap"}))
        .await
        .unwrap();
    let inbox = boot["folders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|folder| folder["kind"] == "inbox")
        .unwrap()["id"]
        .clone();
    let list = app
        .runtime
        .dispatch(
            json!({"op":"list_conversations","accountId":app.account,"folderId":inbox,"limit":200}),
        )
        .await
        .unwrap();
    let conversation = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["subject"] == "Plan")
        .unwrap()["id"]
        .clone();
    let thread = app
        .runtime
        .dispatch(json!({"op":"agent_new_thread"}))
        .await
        .unwrap();
    let sent = app
        .runtime
        .dispatch(
            json!({"op":"agent_send","threadId":thread["thread"]["id"],"text":"go",
            "context":{"items":[{"kind":"conversation","id":conversation}]}}),
        )
        .await
        .unwrap();
    let draft_id = sent["thread"]["refs"]
        .as_object()
        .unwrap()
        .values()
        .find(|info| info["kind"] == "draft")
        .unwrap_or_else(|| panic!("{sent}"))["itemId"]
        .clone();
    let draft = app
        .runtime
        .dispatch(json!({"op":"get_draft","accountId":app.account,"draftId":draft_id}))
        .await
        .unwrap()["draft"]
        .clone();
    let text = draft["body"]["text"].as_str().unwrap();
    let outcome = app
        .runtime
        .dispatch(
            json!({"op":"send_message","draft":{"accountId":app.account,"id":draft_id,
            "to":draft["to"],"cc":[],"bcc":[],"subject":draft["subject"],"body":body(text),
            "attachments":[],"kind":"new"}}),
        )
        .await
        .unwrap();
    assert_eq!(outcome["status"], "confirmed", "{outcome}");
    (app, draft_id)
}

impl App {
    /// The suggestions, once the background pass has finished.
    async fn suggestions(&self) -> Vec<Value> {
        for _ in 0..200 {
            let list = self
                .runtime
                .dispatch(json!({"op":"list_note_suggestions","accountId":self.account}))
                .await
                .unwrap();
            if list["pending"] == 0 {
                return list["suggestions"].as_array().unwrap().clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        panic!("still learning");
    }

    fn learning_requests(&self) -> Vec<String> {
        let seen = self.seen.lock().unwrap();
        seen.iter()
            .filter(|request| request.contains("You keep the notes"))
            .cloned()
            .collect()
    }
}

#[tokio::test]
async fn an_edited_draft_offers_a_note_change_that_waits_for_the_user() {
    let (app, _) = send_edited_reply(true, |text| {
        text.replace("Dear Sara,", "")
            .replace("AGENT-LINE", "USER-LINE")
    })
    .await;

    let suggestions = app.suggestions().await;
    assert_eq!(suggestions.len(), 1, "{suggestions:?}");
    assert_eq!(suggestions[0]["sent"], "USER-LINE");
    assert_eq!(suggestions[0]["changes"][0]["new"], "No greeting");
    assert_eq!(suggestions[0]["changes"][0]["before"], "");
    let request = &app.learning_requests()[0];
    assert!(request.contains("AGENT-LINE") && request.contains("USER-LINE"));
    assert!(!request.contains("QUOTED-ORIGINAL"), "{request}");
    assert_eq!(app.content("composer").await, "");

    app.runtime
        .dispatch(
            json!({"op":"decide_note_suggestion","accountId":app.account,
            "id":suggestions[0]["id"],"change":"No greeting","accept":true,"text":"Never greet"}),
        )
        .await
        .unwrap();
    assert_eq!(app.content("composer").await, "Never greet");
    assert!(app.suggestions().await.is_empty());
    app.close().await;
}

#[tokio::test]
async fn an_unchanged_draft_or_learning_turned_off_makes_no_call() {
    for (learn, change) in [(true, false), (false, true)] {
        let (app, _) = send_edited_reply(learn, |text| {
            if change {
                text.replace("AGENT-LINE", "USER-LINE")
            } else {
                text.to_owned()
            }
        })
        .await;
        assert!(app.suggestions().await.is_empty());
        assert!(app.learning_requests().is_empty(), "learn={learn}");
        app.close().await;
    }
}
