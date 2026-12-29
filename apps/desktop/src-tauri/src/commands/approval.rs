use serde_json::Value;
use tauri::{State, Window};

use crate::runtime::RuntimeState;

fn ensure_main_window(window: &Window) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Approval decisions are only accepted in the main window.".into());
    }
    Ok(())
}

/// Reads the pending review object from the runtime. The chat has
/// its own capability scope and cannot call `mail_command`.
#[tauri::command(rename_all = "camelCase")]
pub async fn approval_list(
    window: Window,
    state: State<'_, RuntimeState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    state.approval_list().await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn approval_decide(
    window: Window,
    state: State<'_, RuntimeState>,
    approval_id: String,
    decision: String,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    if decision != "approve" && decision != "deny" {
        return Err("Unknown approval decision.".into());
    }
    if approval_id.trim().is_empty() {
        return Err("Approval id is required.".into());
    }
    state.approval_decide(approval_id, decision).await
}
