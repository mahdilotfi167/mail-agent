//! The mock's hand-operated panel: delivering mail and invitations, and the
//! limits that keep it from being driven by another web page.

use mock_exchange::{AuthMode, MockConfig, MockServer};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

async fn server() -> MockServer {
    MockServer::start(MockConfig {
        auth: AuthMode::None,
        ..MockConfig::default()
    })
    .await
    .expect("start mock")
}

struct Reply {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

impl Reply {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or(Value::Null)
    }
}

/// One plain HTTP/1.1 request over a loopback socket.
async fn request(
    port: u16,
    method: &str,
    path: &str,
    host: &str,
    content_type: Option<&str>,
    body: &str,
) -> Reply {
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .expect("connect");
    let mut head = format!("{method} {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n");
    if let Some(content_type) = content_type {
        head.push_str(&format!("Content-Type: {content_type}\r\n"));
    }
    head.push_str(&format!("Content-Length: {}\r\n\r\n", body.len()));
    stream.write_all(head.as_bytes()).await.unwrap();
    stream.write_all(body.as_bytes()).await.unwrap();
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).await.unwrap();
    let text = String::from_utf8_lossy(&raw).into_owned();
    let (head, body) = text.split_once("\r\n\r\n").expect("a response");
    let mut lines = head.lines();
    let status = lines
        .next()
        .unwrap()
        .split(' ')
        .nth(1)
        .unwrap()
        .parse()
        .unwrap();
    let headers = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(key, value)| (key.trim().to_owned(), value.trim().to_owned()))
        .collect();
    let body = if headers_say_chunked(&text) {
        dechunk(body)
    } else {
        body.to_owned()
    };
    Reply {
        status,
        headers,
        body,
    }
}

fn headers_say_chunked(text: &str) -> bool {
    text.to_ascii_lowercase()
        .contains("transfer-encoding: chunked")
}

fn dechunk(body: &str) -> String {
    let mut out = String::new();
    let mut rest = body;
    while let Some((size, tail)) = rest.split_once("\r\n") {
        let Ok(length) = usize::from_str_radix(size.trim(), 16) else {
            break;
        };
        if length == 0 || tail.len() < length {
            break;
        }
        out.push_str(&tail[..length]);
        rest = tail[length..].trim_start_matches("\r\n");
    }
    out
}

fn port(server: &MockServer) -> u16 {
    server.endpoint().port().unwrap()
}

async fn post_json(port: u16, path: &str, body: Value) -> Reply {
    request(
        port,
        "POST",
        path,
        &format!("127.0.0.1:{port}"),
        Some("application/json"),
        &body.to_string(),
    )
    .await
}

async fn get(port: u16, path: &str) -> Reply {
    request(port, "GET", path, &format!("127.0.0.1:{port}"), None, "").await
}

fn mail(subject: &str) -> Value {
    json!({
        "fromName": "Sara Ahmadi",
        "fromAddress": "sara@example.test",
        "subject": subject,
        "body": "Hello from the panel."
    })
}

#[tokio::test]
async fn the_page_is_served_and_names_what_it_can_do() {
    let server = server().await;
    let page = get(port(&server), "/panel").await;
    assert_eq!(page.status, 200);
    assert_eq!(page.header("x-frame-options"), Some("DENY"));
    assert!(
        page.header("content-security-policy")
            .unwrap()
            .contains("frame-ancestors 'none'")
    );
    assert!(page.body.contains("Send an email to the mailbox"));
    assert!(page.body.contains("Send a meeting invitation"));
    assert_eq!(
        get(port(&server), "/").await.status,
        200,
        "the root address opens the panel too"
    );
}

#[tokio::test]
async fn a_delivered_email_reaches_the_inbox_unread_with_todays_date() {
    let server = server().await;
    let before = server.exchange().item_count("inbox");

    let reply = post_json(port(&server), "/panel/deliver", mail("Hello there")).await;
    assert_eq!(reply.status, 200, "{}", reply.body);
    let id = reply.json()["id"].as_str().expect("an id").to_owned();

    assert_eq!(server.exchange().item_count("inbox"), before + 1);
    let mailbox = server.exchange().mailbox();
    let item = mailbox.items.get(&id).expect("the item is stored");
    assert_eq!(item.subject, "Hello there");
    assert!(!item.is_read, "delivered mail is unread by default");
    assert_eq!(item.from.as_ref().unwrap().1, "sara@example.test");
    assert_eq!(
        item.to[0].1, "me@example.test",
        "it is addressed to the mailbox owner"
    );
    assert_ne!(
        item.received_at, "2026-12-09T12:00:00Z",
        "new mail is not stamped with the fixed seed date"
    );
    assert!(
        item.received_at.ends_with('Z') && item.received_at.len() == 20,
        "{}",
        item.received_at
    );
    assert!(
        mailbox.item_journal.iter().any(|entry| entry.item_id == id),
        "the change feed lists it, so a sync picks it up"
    );
}

#[tokio::test]
async fn a_reply_joins_the_conversation_of_the_message_it_answers() {
    let server = server().await;
    let first = post_json(port(&server), "/panel/deliver", mail("Budget question"))
        .await
        .json()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut answer = mail("Re: Budget question");
    answer["inReplyTo"] = json!(first);
    let second = post_json(port(&server), "/panel/deliver", answer).await;
    assert_eq!(second.status, 200, "{}", second.body);

    let mailbox = server.exchange().mailbox();
    let one = mailbox.items[&first].conversation_id.clone();
    let two = mailbox.items[second.json()["id"].as_str().unwrap()]
        .conversation_id
        .clone();
    assert!(one.is_some());
    assert_eq!(one, two);

    let mut missing = mail("Re: nothing");
    missing["inReplyTo"] = json!("no-such-item");
    let refused = post_json(port(&server), "/panel/deliver", missing).await;
    assert_eq!(refused.status, 400);
    assert!(
        refused.json()["error"]
            .as_str()
            .unwrap()
            .contains("does not exist")
    );
}

#[tokio::test]
async fn a_meeting_invitation_can_be_sent() {
    let server = server().await;
    let before = server.exchange().item_count("inbox");
    let reply = post_json(
        port(&server),
        "/panel/meeting",
        json!({"subject": "Sprint planning"}),
    )
    .await;
    assert_eq!(reply.status, 200, "{}", reply.body);
    assert_eq!(server.exchange().item_count("inbox"), before + 1);
    let mailbox = server.exchange().mailbox();
    let item = &mailbox.items[reply.json()["id"].as_str().unwrap()];
    assert_eq!(item.item_class, "IPM.Schedule.Meeting.Request");
    assert_eq!(item.subject, "Sprint planning");
    assert_ne!(item.received_at, "2026-12-09T12:00:00Z");
}

#[tokio::test]
async fn the_state_lists_folders_and_what_was_delivered() {
    let server = server().await;
    post_json(port(&server), "/panel/deliver", mail("Listed")).await;
    let state = get(port(&server), "/panel/state").await.json();
    assert_eq!(state["owner"], "me@example.test");
    let folders = state["folders"].as_array().unwrap();
    let inbox = folders
        .iter()
        .find(|folder| folder["id"] == "inbox")
        .expect("inbox");
    assert!(inbox["unread"].as_u64().unwrap() >= 1);
    assert!(
        folders.iter().all(|folder| folder["id"] != "calendar"),
        "only mail folders"
    );
    assert_eq!(state["delivered"][0]["subject"], "Listed");
}

#[tokio::test]
async fn bad_input_is_refused_with_a_reason_and_changes_nothing() {
    let server = server().await;
    let before = server.exchange().item_count("inbox");
    for (patch, reason) in [
        (json!({"fromAddress": "not-an-address"}), "sender address"),
        (
            json!({"toAddress": "two words@example.test"}),
            "recipient address",
        ),
        (json!({"subject": "   "}), "subject"),
        (json!({"folder": "no-such-folder"}), "folder"),
        (json!({"subject": "x".repeat(1000)}), "too long"),
    ] {
        let mut body = mail("Fine");
        for (key, value) in patch.as_object().unwrap() {
            body[key] = value.clone();
        }
        let reply = post_json(port(&server), "/panel/deliver", body).await;
        assert_eq!(reply.status, 400, "{patch}");
        assert!(
            reply.json()["error"]
                .as_str()
                .unwrap()
                .to_lowercase()
                .contains(reason),
            "{patch}: {}",
            reply.body
        );
    }
    let unknown = post_json(
        port(&server),
        "/panel/deliver",
        json!({"fromAddress":"a@b.test","subject":"s","surprise":1}),
    )
    .await;
    assert_eq!(unknown.status, 400, "unknown fields are refused");
    assert_eq!(server.exchange().item_count("inbox"), before);
}

#[tokio::test]
async fn another_web_page_cannot_drive_it() {
    let server = server().await;
    let port = port(&server);
    let before = server.exchange().item_count("inbox");
    let here = format!("127.0.0.1:{port}");

    // A form post from another site is form-encoded, never JSON.
    let form = request(
        port,
        "POST",
        "/panel/deliver",
        &here,
        Some("application/x-www-form-urlencoded"),
        "fromAddress=a%40b.test&subject=hi",
    )
    .await;
    assert_eq!(form.status, 415);
    let plain = request(
        port,
        "POST",
        "/panel/deliver",
        &here,
        Some("text/plain"),
        &mail("Sneaky").to_string(),
    )
    .await;
    assert_eq!(plain.status, 415);

    // A hostname that points at this machine from the outside (rebinding).
    for host in [
        "evil.example",
        "127.0.0.1.evil.example",
        "localhost.evil.example:80",
    ] {
        let rebound = request(
            port,
            "POST",
            "/panel/deliver",
            host,
            Some("application/json"),
            &mail("Rebound").to_string(),
        )
        .await;
        assert_eq!(rebound.status, 403, "{host}");
        let page = request(port, "GET", "/panel", host, None, "").await;
        assert_eq!(page.status, 403, "{host} may not read the page either");
    }
    assert_eq!(server.exchange().item_count("inbox"), before);

    // The names that do mean this machine are accepted.
    for host in ["localhost:9", "127.0.0.1", "[::1]:8080"] {
        let ok = request(
            port,
            "POST",
            "/panel/deliver",
            host,
            Some("application/json"),
            &mail("Local").to_string(),
        )
        .await;
        assert_eq!(ok.status, 200, "{host}");
    }
}

#[tokio::test]
async fn the_panel_is_not_offered_when_the_mock_listens_beyond_this_machine() {
    let open = MockServer::start(MockConfig {
        listen: "0.0.0.0:0".to_owned(),
        auth: AuthMode::None,
        ..MockConfig::default()
    })
    .await
    .expect("start mock");
    let port = open.endpoint().port().unwrap();
    assert_eq!(get(port, "/panel").await.status, 404);
    assert_eq!(
        post_json(port, "/panel/deliver", mail("No")).await.status,
        404
    );
    assert_eq!(
        get(port, "/health").await.status,
        200,
        "EWS itself still works"
    );
    open.shutdown().await;
}
