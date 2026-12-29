use std::sync::Arc;

use mail_agent_app_runtime::Runtime;
use serde_json::{Value, json};

async fn connected_mock() -> (
    mock_exchange::MockServer,
    tempfile::TempDir,
    Runtime,
    String,
    String,
) {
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
        .dispatch(json!({"op":"connect_mock", "endpoint": server.endpoint().as_str()}))
        .await
        .unwrap();
    let bootstrap = runtime.dispatch(json!({"op":"bootstrap"})).await.unwrap();
    let account_id = bootstrap["accounts"][0]["id"].as_str().unwrap().to_owned();
    let inbox_id = bootstrap["folders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|folder| folder["kind"] == "inbox")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    (server, dir, runtime, account_id, inbox_id)
}

#[tokio::test]
async fn categories_round_trip_through_the_mock_master_list() {
    let (server, _dir, runtime, account_id, inbox_id) = connected_mock().await;

    let listed = runtime
        .dispatch(json!({"op":"list_categories","accountId":account_id}))
        .await
        .unwrap();
    assert_eq!(listed["source"], "exchange");
    assert!(
        listed["categories"]
            .as_array()
            .unwrap()
            .iter()
            .any(|category| category["name"] == "Work" && category["color"] == "blue")
    );

    let created = runtime
        .dispatch(json!({
            "op":"save_category",
            "accountId":account_id,
            "name":"  Finance ",
            "color":"red",
            "description":"Invoices and reminders",
            "aiEnabled":true
        }))
        .await
        .unwrap();
    assert_eq!(created["category"]["name"], "Finance");
    assert_eq!(created["category"]["color"], "red");
    assert_eq!(created["category"]["source"], "exchange");

    let recolored = runtime
        .dispatch(json!({
            "op":"save_category",
            "accountId":account_id,
            "name":"Finance",
            "color":"teal",
            "description":"Invoices and reminders"
        }))
        .await
        .unwrap();
    assert_eq!(recolored["category"]["color"], "teal");
    assert_eq!(
        recolored["category"]["description"],
        "Invoices and reminders"
    );

    let listed = runtime
        .dispatch(json!({"op":"list_categories","accountId":account_id}))
        .await
        .unwrap();
    assert!(
        listed["categories"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|category| category["name"] == "Finance")
            .count()
            == 1
    );

    // A name with a separator is rejected before any write.
    assert!(
        runtime
            .dispatch(json!({
                "op":"save_category",
                "accountId":account_id,
                "name":"Bad, Name",
                "color":"red"
            }))
            .await
            .is_err()
    );

    // A Persian category name round-trips through EWS XmlData and a message.
    runtime
        .dispatch(json!({
            "op":"save_category",
            "accountId":account_id,
            "name":"پروژه",
            "color":"purple",
            "description":"کارهای پروژه"
        }))
        .await
        .unwrap();
    let list = runtime
        .dispatch(json!({
            "op":"list_conversations",
            "accountId":account_id,
            "folderId":inbox_id,
            "limit":1
        }))
        .await
        .unwrap();
    let conversation_id = list["items"][0]["id"].as_str().unwrap().to_owned();
    runtime
        .dispatch(json!({
            "op":"categorize_messages",
            "accountId":account_id,
            "ids":[conversation_id],
            "add":["پروژه","Finance"]
        }))
        .await
        .unwrap();
    let conversation = runtime
        .dispatch(json!({
            "op":"get_conversation",
            "accountId":account_id,
            "conversationId":conversation_id
        }))
        .await
        .unwrap();
    let tags = conversation["summary"]["categoryTags"].as_array().unwrap();
    assert!(tags.iter().any(|tag| tag["name"] == "پروژه"));
    assert!(
        tags.iter()
            .any(|tag| tag["name"] == "Finance" && tag["color"] == "teal")
    );

    // Cross-folder category listing returns the conversation once.
    let filtered = runtime
        .dispatch(json!({
            "op":"list_conversations",
            "accountId":account_id,
            "category":"Finance",
            "limit":50
        }))
        .await
        .unwrap();
    assert_eq!(
        filtered["items"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|item| item["id"] == conversation_id.as_str())
            .count(),
        1
    );

    runtime
        .dispatch(json!({"op":"delete_category","accountId":account_id,"name":"Finance"}))
        .await
        .unwrap();
    let listed = runtime
        .dispatch(json!({"op":"list_categories","accountId":account_id}))
        .await
        .unwrap();
    assert!(
        !listed["categories"]
            .as_array()
            .unwrap()
            .iter()
            .any(|category| category["name"] == "Finance")
    );
    assert!(
        listed["uncatalogued"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["name"] == "Finance")
    );

    drop(runtime);
    server.shutdown().await;
}

#[tokio::test]
async fn triage_model_requires_consent_and_settings_reject_the_model_key() {
    let (server, _dir, runtime, _account_id, _inbox_id) = connected_mock().await;
    let status = runtime
        .dispatch(json!({"op":"triage_status"}))
        .await
        .unwrap();
    assert_eq!(status["state"], "off");

    // update_settings cannot set the triage model.
    assert!(
        runtime
            .dispatch(json!({
                "op":"update_settings",
                "patch":{"triageModel":{"provider":"custom","model":"small"}}
            }))
            .await
            .is_err()
    );
    runtime
        .dispatch(json!({
            "op":"update_settings",
            "patch":{"triageDailyCap":300,"triageWaitingDays":3,"agentAutoContext":"open"}
        }))
        .await
        .unwrap();

    // Configure a loopback custom provider, reusing the saved profile.
    runtime
        .dispatch(json!({
            "op":"provider_save",
            "profile":{
                "kind":"custom",
                "baseUrl":"http://127.0.0.1:9/v1",
                "model":"small-model",
                "contextWindow":8192
            }
        }))
        .await
        .unwrap();
    assert!(
        runtime
            .dispatch(json!({
                "op":"triage_set_model",
                "provider":"custom",
                "model":"small-model",
                "contextWindow":8192
            }))
            .await
            .is_err(),
        "the call must carry consent for the host"
    );
    let turned_on = runtime
        .dispatch(json!({
            "op":"triage_set_model",
            "provider":"custom",
            "model":"small-model",
            "contextWindow":8192,
            "consentHost":"local"
        }))
        .await
        .unwrap();
    assert_eq!(turned_on["status"]["state"], "on");
    assert_eq!(turned_on["status"]["model"]["model"], "small-model");
    assert_eq!(turned_on["status"]["model"]["local"], true);

    // Changing to another model on the same host does not ask for consent again.
    let changed = runtime
        .dispatch(json!({
            "op":"triage_set_model",
            "provider":"custom",
            "model":"other-model",
            "contextWindow":8192
        }))
        .await
        .unwrap();
    assert_eq!(changed["status"]["state"], "on");

    let off = runtime
        .dispatch(json!({"op":"triage_set_model","provider":null}))
        .await
        .unwrap();
    assert_eq!(off["status"]["state"], "off");
    assert!(
        runtime
            .dispatch(json!({"op":"triage_run","accountId":"x","conversationId":"y"}))
            .await
            .is_err()
    );

    drop(runtime);
    server.shutdown().await;
}

#[tokio::test]
async fn agent_context_is_stored_with_refs_and_threads_survive_a_restart() {
    let server = mock_exchange::MockServer::start(mock_exchange::MockConfig {
        auth: mock_exchange::AuthMode::None,
        ..mock_exchange::MockConfig::default()
    })
    .await
    .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let secrets = Arc::new(mail_agent_secrets::MemoryStore::default());
    let runtime = Runtime::open_with_secrets(dir.path().into(), secrets.clone()).unwrap();
    runtime
        .dispatch(json!({"op":"connect_mock", "endpoint": server.endpoint().as_str()}))
        .await
        .unwrap();
    let bootstrap = runtime.dispatch(json!({"op":"bootstrap"})).await.unwrap();
    let account_id = bootstrap["accounts"][0]["id"].as_str().unwrap().to_owned();
    let inbox_id = bootstrap["folders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|folder| folder["kind"] == "inbox")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let list = runtime
        .dispatch(json!({
            "op":"list_conversations",
            "accountId":account_id,
            "folderId":inbox_id,
            "limit":1
        }))
        .await
        .unwrap();
    let conversation_id = list["items"][0]["id"].as_str().unwrap().to_owned();
    let thread_id = runtime
        .dispatch(json!({"op":"agent_new_thread"}))
        .await
        .unwrap()["thread"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let sent = runtime
        .dispatch(json!({
            "op":"agent_send",
            "threadId":thread_id,
            "text":"Summarize this email.",
            "context":{
                "items":[{"kind":"conversation","id":conversation_id,"origin":"manual"}]
            }
        }))
        .await
        .unwrap();
    let user = sent["thread"]["messages"]
        .as_array()
        .unwrap()
        .iter()
        .find(|message| message["role"] == "user")
        .unwrap();
    assert!(
        user["parts"]
            .as_array()
            .unwrap()
            .iter()
            .any(|part| part["type"] == "context" && part["items"][0]["state"] == "attached")
    );
    let refs = sent["thread"]["refs"].as_object().unwrap();
    assert!(
        refs.contains_key("m1"),
        "context refs are in the thread: {refs:?}"
    );
    assert_eq!(refs["m1"]["kind"], "mail");

    // A second runtime over the same data dir and keychain lists the chat in History.
    let restarted = Runtime::open_with_secrets(dir.path().into(), secrets).unwrap();
    restarted
        .dispatch(json!({"op":"connect_mock", "endpoint": server.endpoint().as_str()}))
        .await
        .unwrap();
    let threads = restarted
        .dispatch(json!({"op":"agent_threads"}))
        .await
        .unwrap();
    assert!(
        threads["threads"]
            .as_array()
            .unwrap()
            .iter()
            .any(|thread| thread["id"] == thread_id.as_str())
    );
    let thread = restarted
        .dispatch(json!({"op":"agent_thread","threadId":thread_id}))
        .await
        .unwrap();
    assert!(thread["thread"]["refs"]["m1"]["kind"] == Value::String("mail".into()));

    drop(restarted);
    drop(runtime);
    server.shutdown().await;
}

async fn scripted_model_server(
    content: String,
) -> (
    String,
    Arc<std::sync::Mutex<Vec<String>>>,
    tokio::task::JoinHandle<()>,
) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let requests = Arc::new(std::sync::Mutex::new(Vec::new()));
    let captured = requests.clone();
    let handle = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let captured = captured.clone();
            let content = content.clone();
            tokio::spawn(async move {
                let mut request = Vec::new();
                let mut buf = [0u8; 4096];
                let (end, length) = loop {
                    let Ok(n) = socket.read(&mut buf).await else {
                        return;
                    };
                    if n == 0 {
                        return;
                    }
                    request.extend_from_slice(&buf[..n]);
                    if let Some(end) = request.windows(4).position(|bytes| bytes == b"\r\n\r\n") {
                        let header = String::from_utf8_lossy(&request[..end]);
                        let length = header
                            .lines()
                            .filter_map(|line| line.split_once(':'))
                            .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
                            .and_then(|(_, value)| value.trim().parse::<usize>().ok())
                            .unwrap_or(0);
                        break (end + 4, length);
                    }
                };
                while request.len() < end + length {
                    let Ok(n) = socket.read(&mut buf).await else {
                        return;
                    };
                    if n == 0 {
                        break;
                    }
                    request.extend_from_slice(&buf[..n]);
                }
                captured
                    .lock()
                    .unwrap()
                    .push(String::from_utf8_lossy(&request[end..end + length]).into_owned());
                let chunk = serde_json::json!({
                    "choices": [{ "delta": { "content": content } }]
                });
                let usage = serde_json::json!({
                    "choices": [],
                    "usage": { "prompt_tokens": 120, "completion_tokens": 30 }
                });
                let body = format!("data: {chunk}\n\ndata: {usage}\n\ndata: [DONE]\n\n");
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = socket.write_all(response.as_bytes()).await;
            });
        }
    });
    (format!("http://{address}/v1"), requests, handle)
}

#[tokio::test]
async fn triage_worker_calls_the_chosen_model_once_and_stores_a_validated_result() {
    let content = serde_json::json!({
        "view": "needs-reply",
        "reason": "Sara asks for an answer.",
        "summary": "Sara asks a question and expects a reply.",
        "actionNeeded": "Reply to Sara.",
        "categories": ["Finance", "Not offered"],
        "actions": [{"kind": "draft_reply", "hint": "Reply **soon** https://evil.test"}]
    })
    .to_string();
    let (base_url, requests, model_server) = scripted_model_server(content).await;
    let (server, _dir, runtime, account_id, inbox_id) = connected_mock().await;

    let list = runtime
        .dispatch(json!({
            "op":"list_conversations","accountId":account_id,"folderId":inbox_id,"limit":1
        }))
        .await
        .unwrap();
    let conversation_id = list["items"][0]["id"].as_str().unwrap().to_owned();
    runtime
        .dispatch(json!({
            "op":"save_category",
            "accountId":account_id,
            "name":"Finance",
            "color":"red",
            "description":"Invoices and payment reminders"
        }))
        .await
        .unwrap();

    runtime
        .dispatch(json!({
            "op":"provider_save",
            "profile":{
                "kind":"custom",
                "baseUrl":base_url,
                "model":"small-model",
                "contextWindow":8192
            }
        }))
        .await
        .unwrap();
    let status = runtime
        .dispatch(json!({
            "op":"triage_set_model",
            "provider":"custom",
            "model":"small-model",
            "contextWindow":8192,
            "consentHost":"local"
        }))
        .await
        .unwrap();
    assert_eq!(status["status"]["state"], "on");

    runtime
        .dispatch(json!({
            "op":"triage_run",
            "accountId":account_id,
            "conversationId":conversation_id,
            "forceSummary":true
        }))
        .await
        .unwrap();

    let mut ready = false;
    for _ in 0..100 {
        let conversation = runtime
            .dispatch(json!({
                "op":"get_conversation","accountId":account_id,"conversationId":conversation_id
            }))
            .await
            .unwrap();
        if conversation["triage"]["status"] == "ready" {
            assert_eq!(conversation["triage"]["view"], "needs-reply");
            assert_eq!(conversation["triage"]["model"], "small-model");
            assert_eq!(conversation["triage"]["summaryState"], "present");
            assert_eq!(conversation["triage"]["reason"], "Sara asks for an answer.");
            let categories = conversation["triage"]["categories"].as_array().unwrap();
            assert_eq!(categories.len(), 1, "only the offered category survives");
            assert_eq!(categories[0]["name"], "Finance");
            let action = &conversation["triage"]["actions"][0];
            assert_eq!(action["kind"], "draft_reply");
            assert_eq!(
                action["hint"], "Reply soon",
                "URL and markdown are stripped"
            );
            ready = true;
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    assert!(ready, "the worker should store a ready result");

    // Smart views use the effective label across folders.
    let view_list = runtime
        .dispatch(json!({
            "op":"list_conversations","accountId":account_id,"smartView":"needs-reply","limit":50
        }))
        .await
        .unwrap();
    assert!(
        view_list["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|item| item["id"] == conversation_id.as_str())
    );

    // User override persists and can be cleared.
    let changed = runtime
        .dispatch(json!({"op":"triage_set_view","conversationId":conversation_id,"view":"fyi"}))
        .await
        .unwrap();
    assert_eq!(changed["triage"]["view"], "fyi");
    assert_eq!(changed["triage"]["viewSource"], "user");
    let cleared = runtime
        .dispatch(json!({"op":"triage_set_view","conversationId":conversation_id,"view":null}))
        .await
        .unwrap();
    assert_eq!(cleared["triage"]["view"], "needs-reply");

    // Mark done removes it from smart views until reopened.
    runtime
        .dispatch(json!({"op":"triage_mark_done","conversationId":conversation_id,"done":true}))
        .await
        .unwrap();
    let view_list = runtime
        .dispatch(json!({
            "op":"list_conversations","accountId":account_id,"smartView":"needs-reply","limit":50
        }))
        .await
        .unwrap();
    assert!(
        !view_list["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|item| item["id"] == conversation_id.as_str())
    );

    let usage = runtime
        .dispatch(json!({"op":"triage_status"}))
        .await
        .unwrap();
    assert_eq!(usage["today"]["calls"], 1);
    assert_eq!(usage["today"]["inputTokens"], 120);
    assert_eq!(usage["today"]["outputTokens"], 30);

    let captured = requests.lock().unwrap().clone();
    assert_eq!(captured.len(), 1, "one model call per conversation");
    let body: Value = serde_json::from_str(&captured[0]).unwrap();
    assert_eq!(body["model"], "small-model");
    assert_eq!(body["temperature"].as_f64(), Some(0.0));
    assert!(
        body.get("tools")
            .and_then(Value::as_array)
            .is_none_or(Vec::is_empty)
    );
    let prompt = serde_json::to_string(&body["messages"]).unwrap();
    assert!(prompt.contains("UNTRUSTED_DATA"));
    assert!(
        captured[0].contains("summary") && captured[0].contains("needs-reply"),
        "forced summary widens the schema"
    );

    let cleared_all = runtime
        .dispatch(json!({"op":"triage_clear","accountId":account_id}))
        .await
        .unwrap();
    assert_eq!(cleared_all["cleared"], 1);
    let conversation = runtime
        .dispatch(json!({
            "op":"get_conversation","accountId":account_id,"conversationId":conversation_id
        }))
        .await
        .unwrap();
    assert_eq!(conversation["triage"]["status"], "off");

    model_server.abort();
    drop(runtime);
    server.shutdown().await;
}

#[tokio::test]
async fn list_conversations_combines_filters_from_the_ui() {
    let (_server, _dir, runtime, account_id, inbox_id) = connected_mock().await;
    let list = |extra: Value| {
        let runtime = &runtime;
        let account_id = account_id.clone();
        async move {
            let mut request = json!({"op":"list_conversations","accountId":account_id,"limit":100});
            for (key, value) in extra.as_object().unwrap() {
                request[key] = value.clone();
            }
            runtime.dispatch(request).await.unwrap()
        }
    };
    let ids = |response: &Value| -> Vec<String> {
        response["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item["id"].as_str().unwrap().to_owned())
            .collect()
    };

    let everything = list(json!({"folderId": inbox_id})).await;
    let unread = list(json!({"folderId": inbox_id, "filter": {"unread": true}})).await;
    // The UI sends `{unread: true}`; it used to be ignored and returned everything.
    assert!(unread["total"].as_u64().unwrap() > 0);
    assert!(unread["total"].as_u64().unwrap() <= everything["total"].as_u64().unwrap());
    assert!(
        unread["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|item| item["unreadCount"].as_u64().unwrap() > 0)
    );
    let flagged_too =
        list(json!({"folderId": inbox_id, "filter": {"unread": true, "flagged": true}})).await;
    assert!(ids(&flagged_too).iter().all(|id| ids(&unread).contains(id)));

    // A category AND a folder (the old request dropped the folder).
    let conversation_id = ids(&everything)[0].clone();
    runtime
        .dispatch(json!({
            "op":"categorize_messages","accountId":account_id,
            "ids":[conversation_id],"add":["Finance"]
        }))
        .await
        .unwrap();
    let in_folder =
        list(json!({"folderId": inbox_id, "categories": ["Finance"], "allFolders": false})).await;
    assert_eq!(ids(&in_folder), vec![conversation_id.clone()]);
    let nowhere =
        list(json!({"folderId": "no-such-folder", "categories": ["Finance"], "allFolders": false}))
            .await;
    assert!(ids(&nowhere).is_empty());

    // Several categories are alternatives; an unknown one adds nothing.
    let either = list(json!({"categories": ["Finance", "Nope"]})).await;
    assert_eq!(ids(&either), vec![conversation_id.clone()]);

    // Old single-value requests still work.
    let old = list(json!({"category": "Finance"})).await;
    assert_eq!(ids(&old), ids(&either));

    // A category AND a sender that does not match leaves nothing.
    let none = list(json!({"categories": ["Finance"], "filter": {"from": "zzz-nobody"}})).await;
    assert!(ids(&none).is_empty());

    // Bad input is rejected, not ignored.
    assert!(
        runtime
            .dispatch(
                json!({"op":"list_conversations","accountId":account_id,"smartViews":["bogus"]})
            )
            .await
            .is_err()
    );
}

#[tokio::test]
async fn people_photos_are_fetched_once_cached_and_never_fail_the_caller() {
    let (server, _dir, runtime, _account_id, _inbox_id) = connected_mock().await;
    let png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 9, 9, 9];
    server
        .exchange()
        .set_photo("Sara@Example.Test", png.clone());

    let ask = |addresses: Value, refresh: bool| {
        let runtime = &runtime;
        async move {
            runtime
                .dispatch(json!({"op":"people_photos","addresses":addresses,"refresh":refresh}))
                .await
                .unwrap()
        }
    };
    let before = server.exchange().operation_count("GetUserPhoto");
    let first = ask(
        json!([
            "sara@example.test",
            "nobody@example.test",
            "not-an-address",
            "sara@example.test"
        ]),
        false,
    )
    .await;
    let url = first["photos"]["sara@example.test"].as_str().unwrap();
    assert!(url.starts_with("data:image/png;base64,"));
    // Only people who have a picture are in the reply; duplicates and junk are dropped.
    assert_eq!(first["photos"].as_object().unwrap().len(), 1);
    let asked = server.exchange().operation_count("GetUserPhoto") - before;
    assert_eq!(asked, 2, "one request per distinct valid address");

    // The second call is answered from the cache, including the "none" answer.
    let second = ask(json!(["sara@example.test", "nobody@example.test"]), false).await;
    assert_eq!(second["photos"], first["photos"]);
    assert_eq!(
        server.exchange().operation_count("GetUserPhoto") - before,
        asked,
        "no new requests"
    );

    // A picture set after "none" was cached shows up on an explicit refresh.
    server
        .exchange()
        .set_photo("nobody@example.test", png.clone());
    let refreshed = ask(json!(["nobody@example.test"]), true).await;
    assert!(refreshed["photos"]["nobody@example.test"].is_string());

    // A server that serves a non-image is treated as "no picture", not shown.
    server
        .exchange()
        .set_photo("bad@example.test", b"<html>login</html>".to_vec());
    let bad = ask(json!(["bad@example.test"]), false).await;
    assert!(bad["photos"].as_object().unwrap().is_empty());

    // Too many addresses are capped rather than rejected.
    let many: Vec<String> = (0..100)
        .map(|index| format!("p{index}@example.test"))
        .collect();
    let capped = ask(json!(many), false).await;
    assert!(capped["photos"].as_object().unwrap().is_empty());
}

#[tokio::test]
async fn a_person_without_a_picture_does_not_hide_the_pictures_after_them() {
    let (server, _dir, runtime, _account_id, _inbox_id) = connected_mock().await;
    let png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 7, 7, 7];
    server
        .exchange()
        .set_photo("has1@example.test", png.clone());
    server.exchange().set_photo("has2@example.test", png);

    // The server answers HTTP 404 for people without a picture; the people
    // after them in the same batch (visible senders) still get theirs.
    let reply = runtime
        .dispatch(json!({"op":"people_photos","addresses":[
            "none1@example.test","has1@example.test","none2@example.test","has2@example.test"]}))
        .await
        .unwrap();
    let photos = reply["photos"].as_object().unwrap();
    assert!(photos.contains_key("has1@example.test") && photos.contains_key("has2@example.test"));
    assert_eq!(photos.len(), 2);
    // Everyone got a definite answer, so nothing is left to retry.
    assert!(reply["unchecked"].as_array().unwrap().is_empty());
    assert_eq!(server.exchange().operation_count("GetUserPhoto"), 4);

    // The "none" answers are remembered, so the next batch asks nobody.
    runtime
        .dispatch(json!({"op":"people_photos","addresses":[
            "none1@example.test","has1@example.test","none2@example.test","has2@example.test"]}))
        .await
        .unwrap();
    assert_eq!(server.exchange().operation_count("GetUserPhoto"), 4);
}

#[tokio::test]
async fn a_conversation_marked_read_is_read_in_the_very_next_list() {
    let (_server, _dir, runtime, account_id, inbox_id) = connected_mock().await;
    let list = || async {
        runtime
            .dispatch(
                json!({"op":"list_conversations","accountId":account_id,"folderId":inbox_id,
                "limit":100,"filter":{"unread":true}}),
            )
            .await
            .unwrap()
    };
    let before = list().await;
    let first = before["items"][0]["id"].as_str().unwrap().to_owned();
    // Opening the conversation fetches its details first, as the reader does.
    runtime
        .dispatch(json!({"op":"get_conversation","accountId":account_id,"conversationId":first}))
        .await
        .unwrap();
    runtime
        .dispatch(
            json!({"op":"mark_read","accountId":account_id,"ids":[first],"folderId":inbox_id}),
        )
        .await
        .unwrap();
    let after = list().await;
    let still: Vec<_> = after["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["id"] == first.as_str())
        .collect();
    assert!(
        still.is_empty(),
        "the conversation is still unread right after mark_read"
    );
}

#[tokio::test]
async fn a_read_change_shows_in_the_list_even_when_no_sync_can_run() {
    let (_server, _dir, runtime, account_id, inbox_id) = connected_mock().await;
    let unread_ids = || async {
        let page = runtime
            .dispatch(
                json!({"op":"list_conversations","accountId":account_id,"folderId":inbox_id,
                "limit":100,"filter":{"unread":true}}),
            )
            .await
            .unwrap();
        page["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item["id"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    let before = unread_ids().await;
    let target = before[0].clone();
    runtime
        .dispatch(json!({"op":"get_conversation","accountId":account_id,"conversationId":target}))
        .await
        .unwrap();

    // Paused: every sync request is refused, so only the local record can
    // make the list change.
    runtime
        .dispatch(json!({"op":"sync_action","action":"pause"}))
        .await
        .unwrap();
    let reply = runtime
        .dispatch(
            json!({"op":"mark_read","accountId":account_id,"ids":[target],"folderId":inbox_id}),
        )
        .await
        .unwrap();
    assert!(reply["updated"].as_u64().unwrap() >= 1);
    let after = unread_ids().await;
    assert!(
        !after.contains(&target),
        "still unread in the list right after mark_read"
    );
    assert_eq!(
        after.len(),
        before.len() - 1,
        "no other conversation changed"
    );

    runtime
        .dispatch(
            json!({"op":"mark_unread","accountId":account_id,"ids":[target],"folderId":inbox_id}),
        )
        .await
        .unwrap();
    assert!(
        unread_ids().await.contains(&target),
        "mark_unread is not shown either"
    );
}

#[tokio::test]
async fn address_suggestions_come_from_stored_mail_without_asking_the_server() {
    let (server, _dir, runtime, account_id, _inbox_id) = connected_mock().await;
    let suggest = |query: &str, scope: &str| {
        let runtime = &runtime;
        let account_id = account_id.clone();
        let request =
            json!({"op":"suggest_people","accountId":account_id,"query":query,"scope":scope});
        async move { runtime.dispatch(request).await.unwrap() }
    };
    let names = |reply: &Value| -> Vec<String> {
        reply["people"]
            .as_array()
            .unwrap()
            .iter()
            .map(|person| person["email"].as_str().unwrap().to_owned())
            .collect()
    };

    let everyone = suggest("", "recipient").await;
    let all = names(&everyone);
    assert!(!all.is_empty(), "the mock mailbox has correspondents");
    assert!(all.len() <= 8, "the default limit applies");

    // A fragment of a real address finds that person, however it is cased.
    let target = all[0].clone();
    let fragment = target
        .split('@')
        .next()
        .unwrap()
        .chars()
        .take(3)
        .collect::<String>()
        .to_uppercase();
    let found = suggest(&fragment, "recipient").await;
    assert!(
        names(&found).contains(&target),
        "{fragment} must find {target}"
    );

    let none = suggest("zzzz-nobody-has-this", "recipient").await;
    assert!(names(&none).is_empty());

    let bad = runtime
        .dispatch(
            json!({"op":"suggest_people","accountId":account_id,"query":"a","scope":"everyone"}),
        )
        .await;
    assert!(bad.is_err(), "an unknown scope is refused");

    assert_eq!(
        server.exchange().operation_count("ResolveNames"),
        0,
        "suggestions never ask the server"
    );
}

/// A stored summary is kept on disk per account, so it must survive the app
/// restarting and the mock server restarting on the same address.
#[tokio::test]
async fn a_stored_summary_survives_an_app_restart_and_a_mock_restart() {
    let content = serde_json::json!({
        "view": "needs-reply", "reason": "Asks a question.",
        "summary": "Sara asks a question and expects a reply.",
        "actionNeeded": "Reply.", "categories": [], "actions": []
    })
    .to_string();
    let (base_url, _requests, _model) = scripted_model_server(content).await;
    let mut server = mock_exchange::MockServer::start(mock_exchange::MockConfig {
        auth: mock_exchange::AuthMode::None,
        ..mock_exchange::MockConfig::default()
    })
    .await
    .unwrap();
    let endpoint = server.endpoint().as_str().to_owned();
    let listen = format!("127.0.0.1:{}", server.endpoint().port().unwrap());
    let dir = tempfile::tempdir().unwrap();
    let secrets = Arc::new(mail_agent_secrets::MemoryStore::default());
    let open = || Runtime::open_with_secrets(dir.path().into(), secrets.clone()).unwrap();

    let runtime = open();
    runtime
        .dispatch(json!({"op":"connect_mock","endpoint":endpoint}))
        .await
        .unwrap();
    let bootstrap = runtime.dispatch(json!({"op":"bootstrap"})).await.unwrap();
    let account_id = bootstrap["accounts"][0]["id"].as_str().unwrap().to_owned();
    let inbox_id = bootstrap["folders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|folder| folder["kind"] == "inbox")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let list = runtime
        .dispatch(
            json!({"op":"list_conversations","accountId":account_id,"folderId":inbox_id,"limit":1}),
        )
        .await
        .unwrap();
    let conversation_id = list["items"][0]["id"].as_str().unwrap().to_owned();
    runtime.dispatch(json!({"op":"provider_save","profile":{"kind":"custom","baseUrl":base_url,"model":"small-model","contextWindow":8192}})).await.unwrap();
    runtime.dispatch(json!({"op":"triage_set_model","provider":"custom","model":"small-model","contextWindow":8192,"consentHost":"local"})).await.unwrap();
    runtime.dispatch(json!({"op":"triage_run","accountId":account_id,"conversationId":conversation_id,"forceSummary":true})).await.unwrap();

    async fn state(runtime: &Runtime, account_id: &str, conversation_id: &str) -> Value {
        runtime
            .dispatch(json!({"op":"get_conversation","accountId":account_id,"conversationId":conversation_id}))
            .await
            .unwrap()["triage"]
            .clone()
    }
    let mut before = Value::Null;
    for _ in 0..100 {
        before = state(&runtime, &account_id, &conversation_id).await;
        if before["status"] == "ready" {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    assert_eq!(before["status"], "ready", "the summary was made: {before}");
    assert_eq!(before["summaryState"], "present");
    drop(runtime);

    // The app starts again on the same data folder.
    let runtime = open();
    runtime
        .dispatch(json!({"op":"connect_mock","endpoint":endpoint}))
        .await
        .unwrap();
    let after_app_restart = state(&runtime, &account_id, &conversation_id).await;
    assert_eq!(
        after_app_restart["summary"], before["summary"],
        "lost after an app restart: {after_app_restart}"
    );

    // The mock server restarts on the same address, then the app syncs.
    server.shutdown().await;
    server = mock_exchange::MockServer::start(mock_exchange::MockConfig {
        listen,
        auth: mock_exchange::AuthMode::None,
        ..mock_exchange::MockConfig::default()
    })
    .await
    .unwrap();
    let _ = runtime
        .dispatch(json!({"op":"sync_action","action":"now"}))
        .await;
    let after_mock_restart = state(&runtime, &account_id, &conversation_id).await;
    assert_eq!(
        after_mock_restart["summary"], before["summary"],
        "lost after a mock restart: {after_mock_restart}"
    );
    drop(runtime);
    let runtime = open();
    runtime
        .dispatch(json!({"op":"connect_mock","endpoint":endpoint}))
        .await
        .unwrap();
    let both = state(&runtime, &account_id, &conversation_id).await;
    assert_eq!(
        both["summary"], before["summary"],
        "lost after both restarts: {both}"
    );
    server.shutdown().await;
}

#[tokio::test]
async fn the_directory_search_lists_each_person_once() {
    let (_server, _dir, runtime, _account_id, _inbox_id) = connected_mock().await;
    for query in ["sara", "example", "a"] {
        let reply = runtime
            .dispatch(json!({"op":"search_people","query":query}))
            .await
            .unwrap();
        let addresses: Vec<String> = reply["people"]
            .as_array()
            .unwrap()
            .iter()
            .map(|person| person["email"].as_str().unwrap().to_lowercase())
            .collect();
        let mut unique = addresses.clone();
        unique.sort();
        unique.dedup();
        assert_eq!(addresses.len(), unique.len(), "{query}: {addresses:?}");
    }
}

#[tokio::test]
async fn a_described_category_is_applied_a_vague_one_is_asked_and_removal_sticks() {
    let content = serde_json::json!({
        "view": "fyi", "reason": "Invoice.", "summary": "An invoice.",
        "actionNeeded": null, "categories": ["Finance", "Vague"], "actions": []
    })
    .to_string();
    let (base_url, _requests, model_server) = scripted_model_server(content).await;
    let (server, _dir, runtime, account_id, inbox_id) = connected_mock().await;
    let list = runtime
        .dispatch(
            json!({"op":"list_conversations","accountId":account_id,"folderId":inbox_id,"limit":1}),
        )
        .await
        .unwrap();
    let conversation_id = list["items"][0]["id"].as_str().unwrap().to_owned();
    for (name, description) in [("Finance", "Invoices and payments"), ("Vague", "")] {
        runtime
            .dispatch(json!({"op":"save_category","accountId":account_id,"name":name,"color":"red","description":description}))
            .await
            .unwrap();
    }
    runtime
        .dispatch(json!({"op":"provider_save","profile":{"kind":"custom","baseUrl":base_url,"model":"small-model","contextWindow":8192}}))
        .await
        .unwrap();
    runtime
        .dispatch(json!({"op":"triage_set_model","provider":"custom","model":"small-model","contextWindow":8192,"consentHost":"local"}))
        .await
        .unwrap();

    let run = json!({"op":"triage_run","accountId":account_id,"conversationId":conversation_id,"forceSummary":true});
    let get =
        json!({"op":"get_conversation","accountId":account_id,"conversationId":conversation_id});
    let ready = || async {
        for _ in 0..100 {
            let conversation = runtime.dispatch(get.clone()).await.unwrap();
            if conversation["triage"]["status"] == "ready" {
                return conversation;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        panic!("no triage result");
    };
    runtime.dispatch(run.clone()).await.unwrap();
    let conversation = ready().await;
    let state_of = |conversation: &Value, name: &str| {
        conversation["triage"]["categories"]
            .as_array()
            .unwrap()
            .iter()
            .find(|entry| entry["name"] == name)
            .map(|entry| entry["state"].as_str().unwrap().to_owned())
    };
    assert_eq!(
        state_of(&conversation, "Finance").as_deref(),
        Some("applied")
    );
    assert_eq!(
        state_of(&conversation, "Vague").as_deref(),
        Some("suggested")
    );
    let on_mail = |name: &str| {
        let name = name.to_owned();
        server.exchange().edit_mailbox(move |mailbox| {
            mailbox
                .items
                .values()
                .any(|item| item.categories.contains(&name))
        })
    };
    assert!(on_mail("Finance"));

    runtime
        .dispatch(json!({"op":"triage_category","conversationId":conversation_id,"name":"Finance","decision":"dismiss"}))
        .await
        .unwrap();
    assert!(!on_mail("Finance"), "removing it takes it off the mail");
    runtime.dispatch(run).await.unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    let again = ready().await;
    assert_ne!(state_of(&again, "Finance").as_deref(), Some("applied"));
    assert!(!on_mail("Finance"), "and it is not added back");
    model_server.abort();
}

/// A model that asks for one tool call, then ends with a sentence once it has
/// seen the result.
async fn tool_calling_model(tool: &str, arguments: Value) -> (String, tokio::task::JoinHandle<()>) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let call = serde_json::json!({"choices":[{"delta":{"tool_calls":[{
        "index":0,"id":"call-1","type":"function",
        "function":{"name":tool,"arguments":arguments.to_string()}
    }]},"finish_reason":"tool_calls"}]});
    let handle = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let call = call.clone();
            tokio::spawn(async move {
                let mut request = Vec::new();
                let mut buf = [0u8; 8192];
                loop {
                    let Ok(n) = socket.read(&mut buf).await else {
                        return;
                    };
                    if n == 0 {
                        return;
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
                let seen = String::from_utf8_lossy(&request).contains("\"role\":\"tool\"");
                let chunk = if seen {
                    serde_json::json!({"choices":[{"delta":{"content":"Done."},"finish_reason":"stop"}]})
                } else {
                    call
                };
                let body = format!("data: {chunk}\n\ndata: [DONE]\n\n");
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
            });
        }
    });
    (format!("http://{address}/v1"), handle)
}

#[tokio::test]
async fn the_assistant_creates_a_category_only_after_approval() {
    for approve in [false, true] {
        let (base_url, model_server) = tool_calling_model(
            "save_category",
            serde_json::json!({"name":"Releases","color":"green","description":"Build and release notices"}),
        )
        .await;
        let (server, _dir, runtime, account_id, _inbox) = connected_mock().await;
        runtime
            .dispatch(json!({"op":"provider_save","profile":{"kind":"custom","baseUrl":base_url,"model":"m","contextWindow":8192}}))
            .await
            .unwrap();
        runtime
            .dispatch(json!({"op":"provider_select","kind":"custom"}))
            .await
            .unwrap();
        let exists = || async {
            let list = runtime
                .dispatch(json!({"op":"list_categories","accountId":account_id}))
                .await
                .unwrap();
            list["categories"]
                .as_array()
                .unwrap()
                .iter()
                .find(|entry| entry["name"] == "Releases")
                .cloned()
        };
        let thread = runtime
            .dispatch(json!({"op":"agent_new_thread"}))
            .await
            .unwrap();
        let sent = runtime
            .dispatch(json!({"op":"agent_send","threadId":thread["thread"]["id"],"text":"Make a category for releases"}))
            .await
            .unwrap();
        assert!(
            exists().await.is_none(),
            "nothing changes before approval: {sent}"
        );
        let approvals = runtime.approval_list().await.unwrap();
        let approval = &approvals["approval"];
        assert!(
            approval["body"]
                .as_str()
                .unwrap_or_default()
                .contains("Build and release notices"),
            "{approvals}"
        );
        let id = approval["id"].as_str().unwrap().to_owned();
        runtime
            .approval_decide(id, if approve { "approve" } else { "deny" }.to_owned())
            .await
            .unwrap();
        let saved = exists().await;
        if approve {
            assert_eq!(saved.unwrap()["description"], "Build and release notices");
        } else {
            assert!(saved.is_none());
        }
        model_server.abort();
        drop(runtime);
        server.shutdown().await;
    }
}

#[tokio::test]
async fn an_event_approval_shows_its_time_and_a_time_without_an_offset_is_refused() {
    for (start, end, accepted) in [
        (
            "2026-12-27T10:00:00+03:30",
            "2026-12-27T11:00:00+03:30",
            true,
        ),
        ("2026-12-27T10:00:00", "2026-12-27T11:00:00", false),
    ] {
        let (base_url, model_server) = tool_calling_model(
            "create_event",
            serde_json::json!({"title":"Grooming","start":start,"end":end}),
        )
        .await;
        let (server, _dir, runtime, _account_id, _inbox) = connected_mock().await;
        runtime
            .dispatch(json!({"op":"provider_save","profile":{"kind":"custom","baseUrl":base_url,"model":"m","contextWindow":8192}}))
            .await
            .unwrap();
        runtime
            .dispatch(json!({"op":"provider_select","kind":"custom"}))
            .await
            .unwrap();
        let thread = runtime
            .dispatch(json!({"op":"agent_new_thread"}))
            .await
            .unwrap();
        let sent = runtime
            .dispatch(json!({
                "op":"agent_send","threadId":thread["thread"]["id"],"text":"Schedule it",
                "clock":{"now":"2026-12-25T14:00:00+03:30","timeZone":"Asia/Tehran","today":"Friday, December 25, 2026"}
            }))
            .await
            .unwrap();
        let approvals = runtime.approval_list().await.unwrap();
        if accepted {
            assert_eq!(approvals["approval"]["event"]["start"], start, "{sent}");
            assert_eq!(approvals["approval"]["event"]["end"], end);
            assert_eq!(approvals["approval"]["event"]["title"], "Grooming");
        } else {
            assert!(approvals["approval"].is_null(), "{approvals}");
        }
        model_server.abort();
        drop(runtime);
        server.shutdown().await;
    }
}

/// A model that records what it is sent. When the request contains `trigger`
/// it asks to draft a reply to `m1`; otherwise it just answers.
async fn recording_model(
    trigger: &'static str,
) -> (
    String,
    Arc<std::sync::Mutex<Vec<String>>>,
    tokio::task::JoinHandle<()>,
) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
    let captured = seen.clone();
    let handle = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let captured = captured.clone();
            tokio::spawn(async move {
                let mut request = Vec::new();
                let mut buf = [0u8; 8192];
                loop {
                    let Ok(n) = socket.read(&mut buf).await else {
                        return;
                    };
                    if n == 0 {
                        return;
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
                let body = text.split_once("\r\n\r\n").map_or("", |(_, body)| body);
                captured.lock().unwrap().push(body.to_owned());
                let chunk = if body.contains(trigger) && !body.contains("\"role\":\"tool\"") {
                    serde_json::json!({"choices":[{"delta":{"tool_calls":[{
                        "index":0,"id":"call-1","type":"function",
                        "function":{"name":"save_draft","arguments":"{\"replyTo\":\"m1\",\"mode\":\"reply\",\"body\":\"Will do.\"}"}
                    }]},"finish_reason":"tool_calls"}]})
                } else {
                    serde_json::json!({"choices":[{"delta":{"content":"Ok."},"finish_reason":"stop"}]})
                };
                let body = format!("data: {chunk}\n\ndata: [DONE]\n\n");
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
            });
        }
    });
    (format!("http://{address}/v1"), seen, handle)
}

#[tokio::test]
async fn an_attached_email_keeps_its_ref_sends_only_new_messages_and_can_be_replied_to() {
    let (base_url, seen, model_server) = recording_model("Reply to this email").await;
    let (server, _dir, runtime, account_id, inbox_id) = connected_mock().await;
    runtime
        .dispatch(json!({"op":"provider_save","profile":{"kind":"custom","baseUrl":base_url,"model":"m","contextWindow":32000}}))
        .await
        .unwrap();
    runtime
        .dispatch(json!({"op":"provider_select","kind":"custom"}))
        .await
        .unwrap();
    let deliver = |subject: &str, body: &str, parent: Option<String>| {
        server
            .exchange()
            .deliver_custom(mock_exchange::Delivery {
                folder: "inbox".into(),
                from_name: Some("Sara".into()),
                from_address: "sara@example.test".into(),
                to_address: "me@example.test".into(),
                subject: subject.into(),
                body: body.into(),
                html: false,
                unread: true,
                in_reply_to: parent,
            })
            .unwrap()
    };
    let sync = || async {
        runtime
            .dispatch(json!({"op":"sync_action","action":"now"}))
            .await
            .unwrap();
    };
    let first = deliver("Grooming", "FIRST-BODY", None);
    sync().await;
    let list = runtime
        .dispatch(json!({"op":"list_conversations","accountId":account_id,"folderId":inbox_id,"limit":200}))
        .await
        .unwrap();
    let conversation = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["subject"] == "Grooming")
        .unwrap_or_else(|| panic!("{list}"))["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let thread = runtime
        .dispatch(json!({"op":"agent_new_thread"}))
        .await
        .unwrap();
    let thread_id = thread["thread"]["id"].clone();
    let send = |text: &str, items: Value, open: Value| {
        let request = json!({"op":"agent_send","threadId":thread_id,"text":text,
            "context":{"items":items,"openConversationId":open}});
        let runtime = &runtime;
        async move { runtime.dispatch(request).await.unwrap() }
    };
    let attach = json!([{"kind":"conversation","id":conversation}]);

    let sent = send("Summarize", attach.clone(), json!(conversation)).await;
    assert_eq!(
        sent["thread"]["mail"][&conversation]
            .as_array()
            .unwrap()
            .len(),
        1,
        "{sent}"
    );

    deliver("RE: Grooming", "SECOND-BODY", Some(first.clone()));
    sync().await;
    let sent = send("What changed?", attach, json!(conversation)).await;
    assert_eq!(
        sent["thread"]["mail"][&conversation]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert!(sent["thread"]["refs"].get("m2").is_none(), "{sent}");
    let request = seen.lock().unwrap().last().unwrap().clone();
    assert!(
        request.contains("1 new message(s) since it was attached"),
        "{request}"
    );
    assert_eq!(request.matches("FIRST-BODY").count(), 1, "{request}");

    // Nothing new is attached; only the pointer to the open email goes.
    send("Reply to this email", json!([]), json!(conversation)).await;
    let request = seen.lock().unwrap().last().unwrap().clone();
    assert!(request.contains("Open on screen now: [[m1]]"), "{request}");
    assert_eq!(request.matches("SECOND-BODY").count(), 1);
    let approvals = runtime.approval_list().await.unwrap();
    let approval = &approvals["approval"];
    assert_eq!(approval["replyingTo"]["from"], "Sara", "{approvals}");
    assert_eq!(approval["replyingTo"]["subject"], "RE: Grooming");
    runtime
        .approval_decide(
            approval["id"].as_str().unwrap().to_owned(),
            "approve".to_owned(),
        )
        .await
        .unwrap();
    let after = runtime
        .dispatch(json!({"op":"agent_thread","threadId":thread_id}))
        .await
        .unwrap();
    assert!(after.to_string().contains("\"kind\":\"draft\""), "{after}");

    model_server.abort();
    drop(runtime);
    server.shutdown().await;
}

/// A model that asks for `calls` once, then says it is done.
async fn calling_model(calls: Vec<(&'static str, Value)>) -> (String, tokio::task::JoinHandle<()>) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let handle = tokio::spawn(async move {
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
            let chunk = if String::from_utf8_lossy(&request).contains("\"role\":\"tool\"") {
                json!({"choices":[{"delta":{"content":"ALL-DONE"},"finish_reason":"stop"}]})
            } else {
                let calls: Vec<Value> = calls
                    .iter()
                    .enumerate()
                    .map(|(index, (name, arguments))| {
                        json!({"index":index,"id":format!("call-{index}"),"type":"function",
                            "function":{"name":name,"arguments":arguments.to_string()}})
                    })
                    .collect();
                json!({"choices":[{"delta":{"tool_calls":calls},"finish_reason":"tool_calls"}]})
            };
            let body = format!("data: {chunk}\n\ndata: [DONE]\n\n");
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = socket.write_all(response.as_bytes()).await;
        }
    });
    (format!("http://{address}/v1"), handle)
}

async fn ask(
    calls: Vec<(&'static str, Value)>,
    auto: bool,
) -> (Value, Runtime, tempfile::TempDir, mock_exchange::MockServer) {
    let (base_url, _model) = calling_model(calls).await;
    let (server, dir, runtime, _account_id, _inbox_id) = connected_mock().await;
    for request in [
        json!({"op":"provider_save","profile":{"kind":"custom","baseUrl":base_url,"model":"m","contextWindow":32000}}),
        json!({"op":"provider_select","kind":"custom"}),
        json!({"op":"update_settings","patch":{"agentAutoApprove":auto}}),
    ] {
        runtime.dispatch(request).await.unwrap();
    }
    let thread = runtime
        .dispatch(json!({"op":"agent_new_thread"}))
        .await
        .unwrap();
    let sent = runtime
        .dispatch(json!({"op":"agent_send","threadId":thread["thread"]["id"],"text":"go"}))
        .await
        .unwrap();
    (sent, runtime, dir, server)
}

fn tool_rows(sent: &Value) -> Vec<Value> {
    sent["thread"]["messages"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|message| message["parts"].as_array().unwrap())
        .filter(|part| part["type"] == "tool")
        .map(|part| part["tool"].clone())
        .collect()
}

fn category(name: &str) -> (&'static str, Value) {
    (
        "save_category",
        json!({"name":name,"description":"d","color":"blue"}),
    )
}

#[tokio::test]
async fn auto_mode_runs_what_may_run_unasked_and_stops_at_invitations() {
    let (sent, runtime, _dir, server) = ask(vec![category("Alpha"), category("Beta")], true).await;
    assert!(sent["pendingApproval"].is_null(), "{sent}");
    assert!(sent.to_string().contains("ALL-DONE"), "{sent}");
    let rows = tool_rows(&sent);
    assert_eq!(rows.len(), 2);
    for (row, name) in rows.iter().zip(["Alpha", "Beta"]) {
        assert_eq!(row["summary"], name, "{row}");
        assert_eq!(row["automatic"], true, "{row}");
        assert!(row.get("output").is_none());
    }
    drop(runtime);
    server.shutdown().await;

    let invite = json!({"title":"Sync","start":"2026-12-27T10:00:00+03:30",
        "end":"2026-12-27T11:00:00+03:30","attendees":["sara@example.test"]});
    let (sent, runtime, _dir, server) =
        ask(vec![category("Gamma"), ("create_event", invite)], true).await;
    let approval = &sent["pendingApproval"];
    assert_eq!(approval["callId"], "call-1", "{sent}");
    assert_eq!(approval["event"]["title"], "Sync");
    assert_eq!(tool_rows(&sent)[0]["automatic"], true);
    assert!(!sent.to_string().contains("ALL-DONE"), "{sent}");
    let pending = runtime.approval_list().await.unwrap();
    assert_eq!(pending["pendingCount"], 1);
    drop(runtime);
    server.shutdown().await;
}

#[tokio::test]
async fn without_auto_mode_each_request_waits_with_its_full_content() {
    let (sent, runtime, _dir, server) = ask(vec![category("Alpha")], false).await;
    let part = sent["thread"]["messages"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|message| message["parts"].as_array().unwrap())
        .find(|part| part["type"] == "approval")
        .unwrap_or_else(|| panic!("{sent}"));
    assert_eq!(part["approval"]["callId"], "call-0");
    assert!(part["approval"]["body"].as_str().is_some(), "{part}");
    drop(runtime);
    server.shutdown().await;
}

#[tokio::test]
async fn a_reply_draft_keeps_its_text_and_can_be_discarded_after_it_is_gone() {
    let (base_url, _model) = calling_model(vec![(
        "save_draft",
        json!({"replyTo":"m1","mode":"reply-all","body":"TYPED <b> & more"}),
    )])
    .await;
    let (server, _dir, runtime, account_id, inbox_id) = connected_mock().await;
    for request in [
        json!({"op":"provider_save","profile":{"kind":"custom","baseUrl":base_url,"model":"m","contextWindow":32000}}),
        json!({"op":"provider_select","kind":"custom"}),
        json!({"op":"update_settings","patch":{"agentAutoApprove":true}}),
    ] {
        runtime.dispatch(request).await.unwrap();
    }
    server
        .exchange()
        .deliver_custom(mock_exchange::Delivery {
            folder: "inbox".into(),
            from_name: Some("Sara".into()),
            from_address: "sara@example.test".into(),
            to_address: "demo@example.test".into(),
            subject: "Re: Plan".into(),
            body: "<p>ORIGINAL</p>".into(),
            html: true,
            unread: true,
            in_reply_to: None,
        })
        .unwrap();
    runtime
        .dispatch(json!({"op":"sync_action","action":"now"}))
        .await
        .unwrap();
    let list = runtime
        .dispatch(json!({"op":"list_conversations","accountId":account_id,"folderId":inbox_id,"limit":200}))
        .await
        .unwrap();
    let conversation = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["subject"] == "Re: Plan")
        .unwrap()["id"]
        .clone();
    let thread = runtime
        .dispatch(json!({"op":"agent_new_thread"}))
        .await
        .unwrap();
    let sent = runtime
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
        .as_str()
        .unwrap()
        .to_owned();
    let read = json!({"op":"get_draft","accountId":account_id,"draftId":draft_id});

    let draft = runtime.dispatch(read.clone()).await.unwrap();
    let text = draft["draft"]["body"]["text"].as_str().unwrap().to_owned();
    assert!(text.contains("TYPED <b> & more"), "{draft}");
    assert!(text.contains("ORIGINAL") && !text.contains("<p>"), "{text}");
    assert_eq!(draft["draft"]["subject"], "Re: Plan");

    // Deleted on the server while the app still has its copy.
    server.exchange().edit_mailbox(|mailbox| {
        mailbox.items.remove(&draft_id);
    });
    let discard = json!({"op":"delete_draft","accountId":account_id,"draftId":draft_id});
    runtime
        .dispatch(discard.clone())
        .await
        .expect("already gone");
    runtime.dispatch(discard).await.expect("and stays so");
    let gone = runtime.dispatch(read).await.unwrap();
    assert!(gone["draft"].is_null(), "{gone}");

    drop(runtime);
    server.shutdown().await;
}
