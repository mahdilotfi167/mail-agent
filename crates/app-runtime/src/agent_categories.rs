//! The assistant's category tools: create or edit a category and its
//! description, and put it on (or take it off) emails from the chat. Both are
//! writes, so both go through the approval card.

use std::collections::BTreeMap;
use std::sync::Arc;

use agent_api::{
    AccountId, ConversationStore, Egress, ReviewDraft, ReviewError, ReviewSource, RiskLevel,
    ThreadId, ToolCall, ToolClass, ToolOutcome, ToolScope, ToolSpec, ToolStatus,
};
use async_trait::async_trait;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::Mutex;

use crate::{Mailbox, categories};

pub const SAVE_CATEGORY_TOOL: &str = "save_category";
pub const APPLY_CATEGORY_TOOL: &str = "apply_category";

const MAX_REFS: usize = 25;

pub(crate) fn is_category_tool(name: &str) -> bool {
    matches!(name, SAVE_CATEGORY_TOOL | APPLY_CATEGORY_TOOL)
}

pub fn category_write_specs() -> Vec<ToolSpec> {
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
            SAVE_CATEGORY_TOOL,
            "Create a mail category, or change the color or description of an existing one. The description says which mail belongs in it; automatic labelling relies on it, so write a specific one. Call list_categories first. Requires the user's approval.",
            json!({
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "description": { "type": "string" },
                    "color": { "type": "string", "enum": ["red","orange","yellow","green","teal","blue","purple","pink","gray","brown"] }
                },
                "required": ["name", "description"],
                "additionalProperties": false
            }),
        ),
        spec(
            APPLY_CATEGORY_TOOL,
            "Add an existing category to emails from this chat (refs like m1), or remove it. Requires the user's approval.",
            json!({
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "refs": { "type": "array", "items": { "type": "string" }, "maxItems": MAX_REFS },
                    "remove": { "type": "boolean" }
                },
                "required": ["name", "refs"],
                "additionalProperties": false
            }),
        ),
    ]
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SaveArgs {
    name: String,
    description: String,
    color: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ApplyArgs {
    name: String,
    refs: Vec<String>,
    #[serde(default)]
    remove: bool,
}

struct SavePlan {
    name: String,
    color: String,
    description: String,
    exists: bool,
}

struct ApplyPlan {
    name: String,
    item_ids: Vec<String>,
    emails: usize,
    remove: bool,
}

pub struct CategoryTools {
    pub(crate) mailbox: Arc<Mutex<Option<Arc<Mailbox>>>>,
    pub account_id: String,
    pub agent_store: Arc<mail_agent::SqliteConversationStore>,
}

impl CategoryTools {
    async fn state(&self, account: &AccountId) -> Result<Arc<Mailbox>, String> {
        self.mailbox
            .lock()
            .await
            .clone()
            .filter(|mailbox| mailbox.id == self.account_id && account.as_str() == self.account_id)
            .ok_or_else(|| "Mailbox is not connected".to_owned())
    }

    async fn plan_save(&self, account: &AccountId, arguments: &Value) -> Result<SavePlan, String> {
        let args: SaveArgs = serde_json::from_value(arguments.clone())
            .map_err(|_| "the category arguments are not valid".to_owned())?;
        let name = mail_agent_intel::validate_category_name(&args.name)?;
        let description = args.description.trim().to_owned();
        if description.chars().count() > 300 {
            return Err("Use at most 300 characters for the description.".into());
        }
        let key = mail_agent_intel::category_name_key(&name);
        let state = self.state(account).await?;
        let existing = categories::load_snapshot(&state)
            .await
            .categories
            .into_iter()
            .find(|entry| mail_agent_intel::category_name_key(&entry.name) == key);
        let color = match args.color {
            Some(color) => {
                categories::parse_color(&color).ok_or("Choose a category color.")?;
                color
            }
            None => existing
                .as_ref()
                .map_or("blue", |entry| categories::color_name(entry.color))
                .to_owned(),
        };
        Ok(SavePlan {
            exists: existing.is_some(),
            name: existing.map_or(name, |entry| entry.name),
            color,
            description,
        })
    }

    async fn plan_apply(
        &self,
        account: &AccountId,
        thread: &ThreadId,
        arguments: &Value,
    ) -> Result<ApplyPlan, String> {
        let args: ApplyArgs = serde_json::from_value(arguments.clone())
            .map_err(|_| "the category arguments are not valid".to_owned())?;
        if args.refs.is_empty() || args.refs.len() > MAX_REFS {
            return Err(format!("Name between 1 and {MAX_REFS} email refs."));
        }
        let key = mail_agent_intel::category_name_key(&args.name);
        let state = self.state(account).await?;
        let name = categories::load_snapshot(&state)
            .await
            .categories
            .into_iter()
            .find(|entry| mail_agent_intel::category_name_key(&entry.name) == key)
            .map(|entry| entry.name)
            .ok_or("That category does not exist. Create it with save_category first.")?;
        let conversation = self
            .agent_store
            .load(thread)
            .await
            .map_err(|_| "This chat is no longer available".to_owned())?;
        let refs = crate::agent_service::thread_refs(&conversation);
        let mut item_ids = Vec::new();
        for reference in &args.refs {
            let info = refs
                .get(reference.trim())
                .ok_or_else(|| format!("{reference} is not an email in this chat"))?;
            let text = |field: &str| info.get(field).and_then(Value::as_str);
            let ids = match (text("itemId"), text("conversationId")) {
                (Some(id), _) => vec![id.to_owned()],
                (None, Some(conversation_id)) => state
                    .store
                    .list_conversation_items(conversation_id)
                    .map_err(|_| "Could not read the conversation".to_owned())?
                    .into_iter()
                    .filter(|item| !item.is_draft)
                    .map(|item| item.id)
                    .collect(),
                _ => return Err(format!("{reference} is not an email")),
            };
            item_ids.extend(ids);
        }
        item_ids.sort();
        item_ids.dedup();
        if item_ids.is_empty() || item_ids.len() > 50 {
            return Err("Choose between 1 and 50 messages.".into());
        }
        Ok(ApplyPlan {
            name,
            item_ids,
            emails: args.refs.len(),
            remove: args.remove,
        })
    }

    pub(crate) async fn execute(
        &self,
        call: &ToolCall,
        account: &AccountId,
        thread: &ThreadId,
    ) -> ToolOutcome {
        let result = if call.name == SAVE_CATEGORY_TOOL {
            self.save(account, &call.arguments).await
        } else {
            self.apply(account, thread, &call.arguments).await
        };
        match result {
            Ok((message, structured)) => {
                let name = call.arguments["name"]
                    .as_str()
                    .map(|name| name.trim().to_owned());
                let mut outcome = ToolOutcome::ok(
                    call,
                    account.clone(),
                    message.clone(),
                    Some(structured),
                    false,
                );
                outcome.display = name.or(Some(message));
                outcome
            }
            Err(message) => {
                ToolOutcome::error(call, account.clone(), ToolStatus::Error, message, false)
            }
        }
    }

    async fn save(
        &self,
        account: &AccountId,
        arguments: &Value,
    ) -> Result<(String, Value), String> {
        let plan = self.plan_save(account, arguments).await?;
        let state = self.state(account).await?;
        categories::save_category(
            &state,
            &plan.name,
            &plan.color,
            Some(&plan.description),
            None,
        )
        .await?;
        let verb = if plan.exists { "Updated" } else { "Created" };
        Ok((
            format!("{verb} the category {}", plan.name),
            json!({ "status": "category_saved", "name": plan.name }),
        ))
    }

    async fn apply(
        &self,
        account: &AccountId,
        thread: &ThreadId,
        arguments: &Value,
    ) -> Result<(String, Value), String> {
        let plan = self.plan_apply(account, thread, arguments).await?;
        let state = self.state(account).await?;
        let targets: Vec<_> = plan
            .item_ids
            .iter()
            .filter_map(|id| {
                let key = state.store.get_item_change_key(id).ok().flatten()?;
                Some(crate::writes::MailItemRef::message(
                    mail_agent_ews::ItemId::with_change_key(id.clone(), key),
                ))
            })
            .collect();
        let name = std::slice::from_ref(&plan.name);
        let (add, remove): (&[String], &[String]) = if plan.remove {
            (&[], name)
        } else {
            (name, &[])
        };
        let report = {
            let mut client = state.client.lock().await;
            crate::writes::UserMailbox::new(&mut client)
                .categorize(&targets, add, remove)
                .await
        };
        if targets.is_empty() || (report.updated == 0 && report.has_failures()) {
            return Err("Exchange did not change the categories".into());
        }
        let verb = if plan.remove { "Removed" } else { "Added" };
        Ok((
            format!("{verb} {} on {} message(s)", plan.name, report.updated),
            json!({ "status": "category_applied", "name": plan.name, "updated": report.updated }),
        ))
    }
}

#[async_trait]
impl ReviewSource for CategoryTools {
    async fn prepare(
        &self,
        call: &ToolCall,
        scope: &ToolScope,
    ) -> Result<ReviewDraft, ReviewError> {
        let (title, summary, body, item_count) = match call.name.as_str() {
            SAVE_CATEGORY_TOOL => {
                let plan = self
                    .plan_save(&scope.account, &call.arguments)
                    .await
                    .map_err(ReviewError::Failed)?;
                let title = if plan.exists {
                    "Change a category"
                } else {
                    "Create a category"
                };
                let body = format!(
                    "Name: {}\nColor: {}\nDescription: {}",
                    plan.name, plan.color, plan.description
                );
                (title, format!("{title}: {}", plan.name), body, 1)
            }
            APPLY_CATEGORY_TOOL => {
                let plan = self
                    .plan_apply(&scope.account, &scope.thread, &call.arguments)
                    .await
                    .map_err(ReviewError::Failed)?;
                let title = if plan.remove {
                    "Remove a category from emails"
                } else {
                    "Add a category to emails"
                };
                let body = format!(
                    "Category: {}\nEmails: {}\nMessages: {}",
                    plan.name,
                    plan.emails,
                    plan.item_ids.len()
                );
                (
                    title,
                    format!("{title}: {}", plan.name),
                    body,
                    plan.item_ids.len() as u32,
                )
            }
            _ => return Err(ReviewError::Unsupported),
        };
        Ok(ReviewDraft {
            operation: call.name.clone(),
            title: title.to_owned(),
            summary,
            change_keys: Vec::new(),
            recipients: Vec::new(),
            external_recipients: Vec::new(),
            item_count,
            diff: None,
            warnings: Vec::new(),
            risk: RiskLevel::Low,
            metadata: BTreeMap::from([("body".to_owned(), body)]),
        })
    }
}
