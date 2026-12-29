//! Opt-in smoke test of the production EWS client. Never runs in CI by default.

use std::time::Duration;

use mail_agent_ews::{Auth, EwsClient, EwsClientConfig, FolderRef, MailError, ProxyMode};
use url::Url;

#[tokio::test]
#[ignore = "requires an authorized live Exchange mailbox; only GetFolder is called"]
async fn live_inbox_get_folder() {
    let endpoint = std::env::var("EWS_SERVER").expect("set EWS_SERVER to the HTTPS EWS URL");
    let url = Url::parse(&endpoint).expect("invalid EWS endpoint");
    assert!(
        url.scheme() == "https"
            && url.host().is_some()
            && url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
            && url.path().eq_ignore_ascii_case("/EWS/Exchange.asmx"),
        "use a full HTTPS EWS endpoint without embedded credentials"
    );
    let username = std::env::var("EWS_USERNAME").expect("set EWS_USERNAME");
    let password = std::env::var("EWS_PASSWORD").expect("set EWS_PASSWORD securely");
    let mut config = EwsClientConfig::new(url, Auth::ntlm(username, password));
    config.connect_timeout = Duration::from_secs(8);
    config.request_timeout = Duration::from_secs(15);
    if std::env::var_os("EWS_NO_PROXY").is_some() {
        config.proxy = ProxyMode::None;
    }
    let mut client = EwsClient::new(config).unwrap_or_else(|_| panic!("EWS client setup failed"));
    if let Err(error) = client.get_folder(FolderRef::distinguished("inbox")).await {
        match error {
            MailError::HttpStatus { status, .. } => panic!("Inbox GetFolder failed: HTTP {status}"),
            MailError::Ews { .. } => panic!("Inbox GetFolder failed: Exchange SOAP error"),
            MailError::Transport(_) => panic!("Inbox GetFolder failed: transport error"),
            _ => panic!("Inbox GetFolder failed: invalid response or authentication setup"),
        }
    }
}

/// One read-only `GetUserPhoto` per address in `EWS_PHOTO_PROBE` (comma
/// separated). It prints only whether a picture exists and how big it is, never
/// the picture or the address, so the output is safe to share.
#[tokio::test]
#[ignore = "requires an authorized live Exchange mailbox; only GetUserPhoto is called"]
async fn live_user_photo_support() {
    use mail_agent_ews::response::UserPhoto;

    let endpoint = std::env::var("EWS_SERVER").expect("set EWS_SERVER to the HTTPS EWS URL");
    let url = Url::parse(&endpoint).expect("invalid EWS endpoint");
    assert!(url.scheme() == "https" && url.path().eq_ignore_ascii_case("/EWS/Exchange.asmx"));
    let username = std::env::var("EWS_USERNAME").expect("set EWS_USERNAME");
    let password = std::env::var("EWS_PASSWORD").expect("set EWS_PASSWORD securely");
    let probes = std::env::var("EWS_PHOTO_PROBE").expect("set EWS_PHOTO_PROBE");
    let mut config = EwsClientConfig::new(url, Auth::ntlm(username, password));
    config.connect_timeout = Duration::from_secs(8);
    config.request_timeout = Duration::from_secs(15);
    if std::env::var_os("EWS_NO_PROXY").is_some() {
        config.proxy = ProxyMode::None;
    }
    let mut client = EwsClient::new(config).unwrap_or_else(|_| panic!("EWS client setup failed"));
    for (index, address) in probes
        .split(',')
        .map(str::trim)
        .filter(|a| !a.is_empty())
        .enumerate()
    {
        match client.get_user_photo(address, "HR64x64").await {
            Ok(UserPhoto::Found(bytes)) => {
                let kind = match bytes.as_slice() {
                    [0xFF, 0xD8, ..] => "jpeg",
                    [0x89, b'P', b'N', b'G', ..] => "png",
                    [b'G', b'I', b'F', ..] => "gif",
                    _ => "other",
                };
                println!(
                    "probe {}: photo found, {} bytes, {kind}",
                    index + 1,
                    bytes.len()
                );
            }
            Ok(UserPhoto::None) => println!("probe {}: no photo", index + 1),
            Ok(UserPhoto::Unchanged) => println!("probe {}: unchanged", index + 1),
            Err(MailError::HttpStatus { status, .. }) => {
                println!("probe {}: HTTP {status}", index + 1)
            }
            Err(MailError::Transport(_)) => println!("probe {}: transport error", index + 1),
            Err(MailError::Ews {
                code,
                response_class,
                ..
            }) => {
                println!("probe {}: EWS {response_class}/{code}", index + 1)
            }
            Err(MailError::SoapFault { code, .. }) => {
                println!("probe {}: SOAP fault {code}", index + 1)
            }
            Err(MailError::Xml(_)) => println!("probe {}: invalid XML", index + 1),
            Err(MailError::Missing(what)) => {
                println!("probe {}: response missing {what}", index + 1)
            }
            Err(MailError::InvalidResponse(_)) => {
                println!("probe {}: unexpected response", index + 1)
            }
            Err(_) => println!("probe {}: other error", index + 1),
        }
    }
}

/// Structure-only look at the messages of one meeting thread across the
/// mailbox folders. `EWS_THREAD_PROBE` is a word from the subject; it is used
/// to pick items and never printed. Output has no names, addresses, subjects
/// or text: only folders, item classes, yes/no facts and times.
#[tokio::test]
#[ignore = "requires an authorized live Exchange mailbox; read-only FindItem/GetItem"]
async fn live_meeting_thread_structure() {
    use mail_agent_ews::{FindItemsOptions, ItemShape, SortOrder};

    let endpoint = std::env::var("EWS_SERVER").expect("set EWS_SERVER");
    let url = Url::parse(&endpoint).expect("invalid EWS endpoint");
    assert!(url.scheme() == "https" && url.path().eq_ignore_ascii_case("/EWS/Exchange.asmx"));
    let me = std::env::var("EWS_EMAIL")
        .unwrap_or_default()
        .to_lowercase();
    let needle = std::env::var("EWS_THREAD_PROBE")
        .expect("set EWS_THREAD_PROBE")
        .to_lowercase();
    let username = std::env::var("EWS_USERNAME").expect("set EWS_USERNAME");
    let password = std::env::var("EWS_PASSWORD").expect("set EWS_PASSWORD securely");
    let mut config = EwsClientConfig::new(url, Auth::ntlm(username, password));
    config.connect_timeout = Duration::from_secs(8);
    config.request_timeout = Duration::from_secs(30);
    let mut client = EwsClient::new(config).unwrap_or_else(|_| panic!("EWS client setup failed"));

    let yes = |value: bool| if value { "yes" } else { "no" };
    let mut conversations: Vec<String> = Vec::new();
    for folder in ["inbox", "drafts", "outbox", "sentitems", "deleteditems"] {
        let options = FindItemsOptions::new()
            .page(0, 400)
            .sort(SortOrder::new("item:DateTimeCreated", true))
            .shape(ItemShape::all_properties());
        let found = match client
            .find_items(FolderRef::distinguished(folder), options)
            .await
        {
            Ok(found) => found,
            Err(_) => {
                println!("{folder}: could not list");
                continue;
            }
        };
        let mut shown = 0;
        for item in found.items.iter().filter(|item| {
            item.subject
                .as_deref()
                .unwrap_or_default()
                .to_lowercase()
                .contains(&needle)
        }) {
            shown += 1;
            let conversation = item.conversation_id.clone().unwrap_or_default();
            let index = match conversations
                .iter()
                .position(|known| *known == conversation)
            {
                Some(index) => index,
                None => {
                    conversations.push(conversation);
                    conversations.len() - 1
                }
            };
            let from_me = item
                .from
                .as_ref()
                .and_then(|from| from.address.as_deref())
                .is_some_and(|address| address.to_lowercase() == me);
            let meeting = item.meeting.as_ref();
            println!(
                "{folder} #{shown}: kind={:?} class={} conv=C{index} \
                 from={} from_routing={} from_is_me={} organizer={} received={} sent={} read={} \
                 find_body={} req_type={} resp_type={}",
                item.kind,
                item.item_class.as_deref().unwrap_or("?"),
                yes(item.from.is_some()),
                item.from
                    .as_ref()
                    .and_then(|f| f.routing_type.as_deref())
                    .unwrap_or("-"),
                yes(from_me),
                yes(meeting.is_some_and(|m| m.organizer.is_some())),
                item.received_at
                    .as_deref()
                    .map(|t| &t[11..19.min(t.len())])
                    .unwrap_or("-"),
                item.sent_at
                    .as_deref()
                    .map(|t| &t[11..19.min(t.len())])
                    .unwrap_or("-"),
                yes(item.is_read.unwrap_or(false)),
                yes(item
                    .body
                    .as_ref()
                    .is_some_and(|body| !body.value.trim().is_empty())),
                meeting
                    .and_then(|m| m.request_type.as_deref())
                    .unwrap_or("-"),
                meeting
                    .and_then(|m| m.response_type.as_deref())
                    .unwrap_or("-"),
            );
            // The same item through the default shape and through GetItem,
            // which is how the app's detail fetch reads it.
            for (label, shape) in [
                ("default", ItemShape::default()),
                ("all", ItemShape::all_properties()),
            ] {
                match client.get_item(&item.id, shape).await {
                    Ok(Some(fetched)) => println!(
                        "    get_item[{label}]: from={} body={} class={}",
                        yes(fetched.from.is_some()),
                        yes(fetched
                            .body
                            .as_ref()
                            .is_some_and(|body| !body.value.trim().is_empty())),
                        fetched.item_class.as_deref().unwrap_or("?"),
                    ),
                    Ok(None) => println!("    get_item[{label}]: not found"),
                    Err(_) => println!("    get_item[{label}]: error"),
                }
            }
        }
        println!(
            "{folder}: {} listed, {shown} match the thread",
            found.items.len()
        );
    }
}
