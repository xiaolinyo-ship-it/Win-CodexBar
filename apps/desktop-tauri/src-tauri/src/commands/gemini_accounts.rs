use std::collections::HashMap;
use std::fs;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::events;
use crate::state::AppState;

const GEMINI_ACCOUNT_STATUS_PATH: &str = r"C:\Users\xiaolin\.workbuddy\gemini-account-status.json";

/// Read-only status supplied by WorkBuddy for the two Gemini account lanes.
/// This adapter deliberately does not probe Gemini, billing, routing, or keys.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeminiAccountStatus {
    pub account: String,
    pub display_name: String,
    pub available: bool,
    pub model: String,
    pub route: String,
    pub response_latency_ms: Option<u64>,
    pub billing_source: String,
    pub remaining_credit: serde_json::Value,
    pub last_checked_at: String,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GeminiAccountStatusFile {
    accounts: HashMap<String, GeminiAccountStatus>,
}

fn read_gemini_account_statuses() -> Result<Vec<GeminiAccountStatus>, String> {
    let raw = fs::read_to_string(GEMINI_ACCOUNT_STATUS_PATH).map_err(|error| {
        format!(
            "Failed to read Gemini account status file {}: {error}",
            GEMINI_ACCOUNT_STATUS_PATH
        )
    })?;
    let file: GeminiAccountStatusFile = serde_json::from_str(&raw).map_err(|error| {
        format!(
            "Invalid Gemini account status JSON {}: {error}",
            GEMINI_ACCOUNT_STATUS_PATH
        )
    })?;

    ["gemini-a", "gemini-b"]
        .into_iter()
        .map(|account| {
            file.accounts
                .get(account)
                .cloned()
                .ok_or_else(|| format!("Gemini account status is missing account {account}"))
        })
        .collect()
}

/// Refresh the WorkBuddy-backed lanes as part of the existing provider cycle.
pub(crate) fn refresh_gemini_account_statuses(
    app: &AppHandle,
    state: &State<'_, Mutex<AppState>>,
    generation: u64,
) -> Result<(), String> {
    let statuses = read_gemini_account_statuses()?;
    let mut guard = state.lock().map_err(|error| error.to_string())?;
    if guard.provider_refresh_generation != generation {
        return Ok(());
    }
    guard.gemini_account_cache = statuses;
    drop(guard);
    events::emit_gemini_account_status_updated(app);
    Ok(())
}

#[tauri::command]
pub fn get_gemini_account_statuses(
    state: State<'_, Mutex<AppState>>,
) -> Result<Vec<GeminiAccountStatus>, String> {
    let cached = state
        .lock()
        .map_err(|error| error.to_string())?
        .gemini_account_cache
        .clone();
    if !cached.is_empty() {
        return Ok(cached);
    }

    let statuses = read_gemini_account_statuses()?;
    state
        .lock()
        .map_err(|error| error.to_string())?
        .gemini_account_cache = statuses.clone();
    Ok(statuses)
}

