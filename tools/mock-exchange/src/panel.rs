//! A small web page for driving the mock by hand: deliver an email to the
//! mailbox, send a meeting invitation, and see what has been delivered.
//!
//! The page is served only when the mock listens on a loopback address. Every
//! write needs a JSON body and a loopback `Host` header, so another web page
//! cannot post to it (a cross-site form cannot send JSON without a CORS
//! preflight, which the mock never answers) and a rebinding hostname cannot
//! reach it.

use axum::Router;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use serde::{Deserialize, Serialize};

use crate::server::{Delivery, MockExchange};

const PAGE: &str = include_str!("panel.html");

const MAX_SUBJECT: usize = 998;
const MAX_BODY: usize = 1_000_000;
const MAX_ADDRESS: usize = 320;

pub(crate) fn routes(exchange: MockExchange) -> Router {
    Router::new()
        .route("/", get(page))
        .route("/panel", get(page))
        .route("/panel/state", get(state))
        .route("/panel/deliver", post(deliver))
        .route("/panel/meeting", post(meeting))
        .with_state(exchange)
}

async fn page(headers: HeaderMap) -> Response {
    if let Err(response) = loopback_host(&headers) {
        return response;
    }
    (
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::X_FRAME_OPTIONS, "DENY"),
            (header::CONTENT_SECURITY_POLICY, "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'"),
        ],
        Html(PAGE),
    )
        .into_response()
}

#[derive(Serialize)]
struct FolderView {
    id: String,
    name: String,
    total: usize,
    unread: usize,
}

#[derive(Serialize)]
struct DeliveredView {
    id: String,
    folder: String,
    subject: String,
    from: String,
    at: String,
}

#[derive(Serialize)]
struct StateView {
    folders: Vec<FolderView>,
    delivered: Vec<DeliveredView>,
    owner: String,
}

async fn state(State(exchange): State<MockExchange>, headers: HeaderMap) -> Response {
    if let Err(response) = loopback_host(&headers) {
        return response;
    }
    let view = StateView {
        folders: exchange
            .folder_counts()
            .into_iter()
            .map(|(id, name, total, unread)| FolderView {
                id,
                name,
                total,
                unread,
            })
            .collect(),
        delivered: exchange
            .delivered()
            .into_iter()
            .rev()
            .map(|entry| DeliveredView {
                id: entry.id,
                folder: entry.folder,
                subject: entry.subject,
                from: entry.from,
                at: entry.at,
            })
            .collect(),
        owner: exchange.owner_address(),
    };
    ([(header::CACHE_CONTROL, "no-store")], axum::Json(view)).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DeliverRequest {
    #[serde(default)]
    folder: Option<String>,
    #[serde(default)]
    from_name: Option<String>,
    from_address: String,
    #[serde(default)]
    to_address: Option<String>,
    subject: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    html: bool,
    #[serde(default = "yes")]
    unread: bool,
    /// An item to reply to: the new message joins its conversation.
    #[serde(default)]
    in_reply_to: Option<String>,
}

fn yes() -> bool {
    true
}

async fn deliver(
    State(exchange): State<MockExchange>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let request = match parse::<DeliverRequest>(&headers, &body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    let from_address = request.from_address.trim().to_owned();
    if !plausible_address(&from_address) {
        return problem("Enter a complete sender address.");
    }
    let to_address = request
        .to_address
        .as_deref()
        .map(str::trim)
        .filter(|address| !address.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| exchange.owner_address());
    if !plausible_address(&to_address) {
        return problem("Enter a complete recipient address.");
    }
    let subject = request.subject.trim().to_owned();
    if subject.is_empty() {
        return problem("Enter a subject.");
    }
    if subject.chars().count() > MAX_SUBJECT || request.body.len() > MAX_BODY {
        return problem("The subject or the body is too long.");
    }
    let folder = request.folder.as_deref().unwrap_or("inbox");
    match exchange.deliver_custom(Delivery {
        folder: folder.to_owned(),
        from_name: request
            .from_name
            .map(|name| name.trim().to_owned())
            .filter(|name| !name.is_empty()),
        from_address,
        to_address,
        subject,
        body: request.body,
        html: request.html,
        unread: request.unread,
        in_reply_to: request.in_reply_to.filter(|id| !id.is_empty()),
    }) {
        Ok(id) => (StatusCode::OK, axum::Json(serde_json::json!({ "id": id }))).into_response(),
        Err(message) => problem(&message),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MeetingRequest {
    subject: String,
}

async fn meeting(
    State(exchange): State<MockExchange>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let request = match parse::<MeetingRequest>(&headers, &body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    let subject = request.subject.trim();
    if subject.is_empty() || subject.chars().count() > MAX_SUBJECT {
        return problem("Enter a subject.");
    }
    let id = exchange.deliver_meeting_request("inbox", subject, &crate::server::utc_now());
    exchange.record_delivery(&id, "inbox", subject, "organizer@example.test");
    (StatusCode::OK, axum::Json(serde_json::json!({ "id": id }))).into_response()
}

fn parse<T: for<'de> Deserialize<'de>>(headers: &HeaderMap, body: &[u8]) -> Result<T, Response> {
    loopback_host(headers)?;
    let json = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            value
                .trim()
                .to_ascii_lowercase()
                .starts_with("application/json")
        });
    if !json {
        return Err((StatusCode::UNSUPPORTED_MEDIA_TYPE, "Send application/json.").into_response());
    }
    serde_json::from_slice(body).map_err(|_| problem("That request was not understood."))
}

fn problem(message: &str) -> Response {
    (
        StatusCode::BAD_REQUEST,
        axum::Json(serde_json::json!({ "error": message })),
    )
        .into_response()
}

/// Whether the request names this machine, whatever port it uses.
fn loopback_host(headers: &HeaderMap) -> Result<(), Response> {
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    let name = match host.strip_prefix('[') {
        Some(rest) => rest.split(']').next().map(|inner| format!("[{inner}]")),
        None => host.split(':').next().map(str::to_owned),
    }
    .unwrap_or_default()
    .to_ascii_lowercase();
    if matches!(name.as_str(), "127.0.0.1" | "localhost" | "[::1]") {
        Ok(())
    } else {
        Err((StatusCode::FORBIDDEN, "This page answers on loopback only.").into_response())
    }
}

fn plausible_address(value: &str) -> bool {
    value.len() <= MAX_ADDRESS
        && value
            .split_once('@')
            .is_some_and(|(local, domain)| !local.is_empty() && domain.contains('.'))
        && !value.chars().any(|c| {
            c.is_whitespace() || c.is_control() || matches!(c, '<' | '>' | ',' | ';' | '"')
        })
}
