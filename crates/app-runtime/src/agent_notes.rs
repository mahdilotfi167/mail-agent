//! The assistant's note tools and the app's note commands. Changing a note from
//! the chat is a write that always asks, also in auto mode.

use std::collections::BTreeMap;
use std::sync::Arc;

use agent_api::{
    AccountId, ConversationStore, Egress, Part, Review, ReviewDraft, ReviewError, ReviewSource,
    RiskLevel, ThreadId, ToolCall, ToolClass, ToolOutcome, ToolScope, ToolSpec, ToolStatus,
};
use async_trait::async_trait;
use mail_agent::notes::{self, NoteKind};
use mail_agent_store::{NoteRecord, Store};
use serde::Deserialize;
use serde_json::{Value, json};

pub const EDIT_NOTE_TOOL: &str = "edit_note";
pub const DELETE_NOTE_TOOL: &str = "delete_note";

/// How far back a loaded writing-style note still counts as read.
const COMPOSER_SEEN_MESSAGES: usize = 30;

pub(crate) fn is_note_tool(name: &str) -> bool {
    matches!(name, EDIT_NOTE_TOOL | DELETE_NOTE_TOOL)
}

pub fn note_write_specs() -> Vec<ToolSpec> {
    let spec = |name: &str, description: &str, input_schema: Value| ToolSpec {
        name: name.to_owned(),
        description: description.to_owned(),
        input_schema,
        class: ToolClass::Write,
        egress: Egress::None,
        untrusted_output: false,
    };
    vec![
        spec(
            EDIT_NOTE_TOOL,
            "Create or change a note. `new` replaces `old`, or is added at the end when `old` is left out. `description` is needed when creating a note under a name of your own. Requires the user's approval.",
            json!({
                "type": "object",
                "properties": {
                    "key": { "type": "string" },
                    "old": { "type": "string" },
                    "new": { "type": "string" },
                    "description": { "type": "string" }
                },
                "required": ["key", "new"],
                "additionalProperties": false
            }),
        ),
        spec(
            DELETE_NOTE_TOOL,
            "Delete a whole note. Requires the user's approval.",
            json!({
                "type": "object",
                "properties": { "key": { "type": "string" } },
                "required": ["key"],
                "additionalProperties": false
            }),
        ),
    ]
}

/// What every model call is told about notes, read fresh so an approved change
/// applies at once.
pub fn prompt_section(store: &Store) -> String {
    let records = store.list_notes().unwrap_or_default();
    let content = |key: &str| {
        records
            .iter()
            .find(|note| note.key == key)
            .map_or("", |note| note.content.as_str())
    };
    let index: Vec<(String, String)> = records
        .iter()
        .filter_map(|note| Some((note.key.clone(), note.description.clone()?)))
        .collect();
    notes::prompt_section(&index, content(notes::SYSTEM), content(notes::MEMORY))
}

fn kind_name(kind: NoteKind) -> &'static str {
    match kind {
        NoteKind::Reserved => "reserved",
        NoteKind::Custom => "custom",
        NoteKind::Person => "person",
        NoteKind::Conversation => "conversation",
        NoteKind::Event => "event",
    }
}

fn view(key: &str, record: Option<&NoteRecord>) -> Value {
    let reserved = notes::RESERVED
        .iter()
        .find(|(name, _)| *name == key)
        .map(|(_, description)| *description);
    json!({
        "key": key,
        "kind": kind_name(notes::kind(key)),
        "content": record.map_or("", |note| note.content.as_str()),
        "label": record.map_or("", |note| note.label.as_str()),
        "description": reserved.map(str::to_owned)
            .or_else(|| record.and_then(|note| note.description.clone()))
            .unwrap_or_default(),
        "limit": notes::max_chars(key),
        "updatedAt": record.map(|note| crate::presentation::iso8601_from_unix_millis(note.updated_at)),
    })
}

/// Which attached refs, and senders among them, have a note.
pub(crate) fn noted_refs(store: &Store, refs: &BTreeMap<String, Value>) -> Option<String> {
    let keys: std::collections::BTreeSet<String> = store
        .list_notes()
        .unwrap_or_default()
        .into_iter()
        .map(|note| note.key)
        .collect();
    let mut noted = std::collections::BTreeSet::new();
    for (ref_id, info) in refs {
        if notes::resolve_key(ref_id, refs).is_ok_and(|key| keys.contains(&key)) {
            noted.insert(ref_id.clone());
        }
        if let Some(sender) = info["from"]["email"].as_str().map(str::to_lowercase)
            && keys.contains(&sender)
        {
            noted.insert(sender);
        }
    }
    (!noted.is_empty()).then(|| {
        format!(
            "Notes exist for: {}. Use load_note if they bear on the request.",
            noted.into_iter().collect::<Vec<_>>().join(", ")
        )
    })
}

/// Every note, with the reserved ones listed even while empty.
pub(crate) fn list(store: &Store) -> Result<Value, String> {
    let records = store.list_notes().map_err(|_| "Could not read the notes")?;
    let find = |key: &str| records.iter().find(|note| note.key == key);
    let mut out: Vec<Value> = notes::RESERVED
        .iter()
        .map(|(key, _)| view(key, find(key)))
        .collect();
    out.extend(
        records
            .iter()
            .filter(|note| notes::kind(&note.key) != NoteKind::Reserved)
            .map(|note| view(&note.key, Some(note))),
    );
    Ok(json!({ "notes": out }))
}

/// A note the user typed. Empty text removes it.
pub(crate) fn save(
    store: &Store,
    key: &str,
    content: &str,
    description: Option<&str>,
    label: Option<&str>,
) -> Result<Value, String> {
    let key = notes::resolve_key(key, &BTreeMap::new())?;
    let content = content.trim();
    if content.is_empty() {
        store
            .delete_note(&key)
            .map_err(|_| "Could not delete the note")?;
        return Ok(json!({ "note": view(&key, None) }));
    }
    notes::check_content(&key, content)?;
    let existing = store
        .get_note(&key)
        .map_err(|_| "Could not read the note")?;
    let description = describe(&key, description, existing.as_ref())?;
    store
        .save_note(
            &key,
            content,
            label.unwrap_or_default().trim(),
            description.as_deref(),
        )
        .map_err(|_| "Could not save the note")?;
    let saved = store
        .get_note(&key)
        .map_err(|_| "Could not read the note")?;
    Ok(json!({ "note": view(&key, saved.as_ref()) }))
}

/// The index entry to write: only added notes have one, and they need it.
fn describe(
    key: &str,
    description: Option<&str>,
    existing: Option<&NoteRecord>,
) -> Result<Option<String>, String> {
    if notes::kind(key) != NoteKind::Custom {
        return Ok(None);
    }
    let description = description.map(str::trim).filter(|text| !text.is_empty());
    match description {
        Some(text) if text.chars().count() > notes::MAX_DESCRIPTION_CHARS => Err(format!(
            "use at most {} characters for the description",
            notes::MAX_DESCRIPTION_CHARS
        )),
        Some(text) => Ok(Some(text.replace('\n', " "))),
        None if existing.is_some_and(|note| note.description.is_some()) => Ok(None),
        None => Err("a new note needs a description saying when to load it".to_owned()),
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct EditArgs {
    key: String,
    old: Option<String>,
    new: String,
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct DeleteArgs {
    key: String,
}

struct Plan {
    key: String,
    /// The key, or what the note is attached to.
    name: String,
    label: String,
    before: Option<NoteRecord>,
    /// `None` deletes.
    after: Option<String>,
    description: Option<String>,
}

pub struct NoteTools {
    pub store: Arc<Store>,
    pub agent_store: Arc<mail_agent::SqliteConversationStore>,
}

impl NoteTools {
    async fn plan(&self, thread: &ThreadId, call: &ToolCall) -> Result<Plan, String> {
        let invalid = |_| "the note arguments are not valid".to_owned();
        let (raw, edit) = if call.name == EDIT_NOTE_TOOL {
            let args: EditArgs = serde_json::from_value(call.arguments.clone()).map_err(invalid)?;
            (args.key.clone(), Some(args))
        } else {
            let args: DeleteArgs =
                serde_json::from_value(call.arguments.clone()).map_err(invalid)?;
            (args.key, None)
        };
        let conversation = self
            .agent_store
            .load(thread)
            .await
            .map_err(|_| "This chat is no longer available".to_owned())?;
        let refs = crate::agent_service::thread_refs(&conversation);
        let key = notes::resolve_key(&raw, &refs)?;
        let before = self
            .store
            .get_note(&key)
            .map_err(|_| "Could not read the note")?;
        let label = refs
            .get(raw.trim())
            .and_then(|info| {
                ["subject", "title", "name"]
                    .iter()
                    .find_map(|field| info.get(field).and_then(Value::as_str))
            })
            .unwrap_or_default()
            .to_owned();
        let name = [
            label.as_str(),
            before.as_ref().map_or("", |note| &note.label),
        ]
        .into_iter()
        .find(|text| !text.is_empty())
        .unwrap_or(&key)
        .to_owned();
        let Some(args) = edit else {
            if before.is_none() {
                return Err("there is no note under this key".to_owned());
            }
            return Ok(Plan {
                key,
                name,
                label,
                before,
                after: None,
                description: None,
            });
        };
        let current = before.as_ref().map_or("", |note| note.content.as_str());
        let after = notes::apply_edit(current, args.old.as_deref(), &args.new)?;
        notes::check_content(&key, &after)?;
        let description = describe(&key, args.description.as_deref(), before.as_ref())?;
        Ok(Plan {
            key,
            name,
            label,
            before,
            after: Some(after),
            description,
        })
    }

    pub(crate) async fn execute(
        &self,
        call: &ToolCall,
        account: &AccountId,
        thread: &ThreadId,
    ) -> ToolOutcome {
        let result = match self.plan(thread, call).await {
            Ok(plan) => match &plan.after {
                Some(content) => self
                    .store
                    .save_note(&plan.key, content, &plan.label, plan.description.as_deref())
                    .map(|()| ("note_saved", plan))
                    .map_err(|_| "Could not save the note".to_owned()),
                None => self
                    .store
                    .delete_note(&plan.key)
                    .map(|_| ("note_deleted", plan))
                    .map_err(|_| "Could not delete the note".to_owned()),
            },
            Err(message) => Err(message),
        };
        match result {
            Ok((status, plan)) => {
                let message = if plan.after.is_some() {
                    "The note was saved."
                } else {
                    "The note was deleted."
                };
                let mut outcome = ToolOutcome::ok(
                    call,
                    account.clone(),
                    message,
                    Some(json!({ "status": status, "key": plan.key })),
                    false,
                );
                outcome.display = Some(plan.name);
                outcome
            }
            Err(message) => {
                ToolOutcome::error(call, account.clone(), ToolStatus::Error, message, false)
            }
        }
    }
}

#[async_trait]
impl ReviewSource for NoteTools {
    async fn prepare(
        &self,
        call: &ToolCall,
        scope: &ToolScope,
    ) -> Result<ReviewDraft, ReviewError> {
        let plan = self
            .plan(&scope.thread, call)
            .await
            .map_err(ReviewError::Failed)?;
        let title = match (&plan.after, &plan.before) {
            (None, _) => "Delete a note",
            (Some(_), None) => "Create a note",
            (Some(_), Some(_)) => "Change a note",
        };
        let mut metadata = BTreeMap::from([
            ("noteName".to_owned(), plan.name.clone()),
            (
                "noteBefore".to_owned(),
                plan.before
                    .as_ref()
                    .map_or_else(String::new, |note| note.content.clone()),
            ),
            (
                "noteAfter".to_owned(),
                plan.after.clone().unwrap_or_default(),
            ),
        ]);
        if let Some(description) = &plan.description {
            metadata.insert("noteDescription".to_owned(), description.clone());
        }
        Ok(ReviewDraft {
            operation: call.name.clone(),
            title: title.to_owned(),
            summary: format!("{title}: {}", plan.name),
            change_keys: Vec::new(),
            recipients: Vec::new(),
            external_recipients: Vec::new(),
            item_count: 1,
            diff: None,
            warnings: Vec::new(),
            risk: RiskLevel::Low,
            metadata,
        })
    }
}

/// Holds back a draft until the chat has read the user's writing style.
pub struct ComposerGuard {
    pub inner: Arc<dyn ReviewSource>,
    pub store: Arc<Store>,
    pub agent_store: Arc<mail_agent::SqliteConversationStore>,
}

impl ComposerGuard {
    async fn unread(&self, thread: &ThreadId) -> bool {
        if !matches!(self.store.get_note(notes::COMPOSER), Ok(Some(_))) {
            return false;
        }
        let Ok(conversation) = self.agent_store.load(thread).await else {
            return false;
        };
        !conversation
            .messages
            .iter()
            .rev()
            .take(COMPOSER_SEEN_MESSAGES)
            .flat_map(|message| &message.parts)
            .any(|part| {
                matches!(part, Part::ToolResult { name, outcome, .. }
                    if name == "load_note"
                        && outcome.structured.as_ref()
                            .is_some_and(|data| data["key"] == notes::COMPOSER))
            })
    }
}

#[async_trait]
impl ReviewSource for ComposerGuard {
    async fn prepare(
        &self,
        call: &ToolCall,
        scope: &ToolScope,
    ) -> Result<ReviewDraft, ReviewError> {
        if self.unread(&scope.thread).await {
            return Err(ReviewError::Failed(
                "call load_note with key composer first, then save the draft in that style"
                    .to_owned(),
            ));
        }
        self.inner.prepare(call, scope).await
    }

    async fn revalidate(&self, review: &Review) -> Result<(), ReviewError> {
        self.inner.revalidate(review).await
    }
}
