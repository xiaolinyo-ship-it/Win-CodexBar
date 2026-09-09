use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use uuid::Uuid;

use codexbar::codex_accounts::{
    AccountStore, CodexAccount, CodexAccountApi, CodexAccountManager, CodexAccountManagerError,
    CodexAccountRuntime, CodexApiError, CodexSwitchResult, SnapshotStore,
    file_locations::ambient_codex_home, restart_codex_desktop,
};

use crate::state::AppState;

use super::*;

// ── Codex multi-account (ADR 0003, milestone 2) ──────────────────────

const DEFAULT_FETCH_TIMEOUT_SECONDS: u64 = 60;
const POPUP_ACCOUNT_REFRESH_COOLDOWN: Duration = Duration::from_secs(60);
const MAX_CONCURRENT_ACCOUNT_FETCHES: usize = 8;

static ACCOUNT_LANE_REFRESH_IN_FLIGHT: AtomicBool = AtomicBool::new(false);
static LAST_POPUP_ACCOUNT_REFRESH: OnceLock<Mutex<Option<Instant>>> = OnceLock::new();
static POPUP_RUNTIME_TRACE_ID: OnceLock<Uuid> = OnceLock::new();

fn popup_runtime_trace_id() -> Uuid {
    *POPUP_RUNTIME_TRACE_ID.get_or_init(Uuid::new_v4)
}

pub(crate) fn popup_runtime_trace_path() -> PathBuf {
    std::env::temp_dir().join(format!(
        "codexbar-popup-runtime-trace-{}.jsonl",
        std::process::id()
    ))
}

pub(crate) fn write_popup_runtime_trace(point: &str, detail: serde_json::Value) {
    let timestamp = chrono::Utc::now()
        .with_timezone(&chrono::FixedOffset::east_opt(8 * 60 * 60).expect("valid offset"))
        .to_rfc3339();
    let record = serde_json::json!({
        "timestamp": timestamp,
        "traceId": popup_runtime_trace_id().to_string(),
        "point": point,
        "detail": detail,
    });
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(popup_runtime_trace_path())
    {
        use std::io::Write;
        let _ = writeln!(file, "{record}");
    }
}

fn account_suffix(id: Uuid) -> String {
    id.to_string()
        .chars()
        .rev()
        .take(4)
        .collect::<String>()
        .chars()
        .rev()
        .collect()
}

fn api_error_category(error: &CodexApiError) -> &'static str {
    match error {
        CodexApiError::Network(_) => "NETWORK",
        CodexApiError::Parse(_) => "PARSE",
        CodexApiError::Message(message)
            if message.contains("401")
                || message.contains("403")
                || message.contains("unauthorized")
                || message.contains("refresh token")
                || message.contains("Sign in again")
                || message.contains("sign in again")
                || message.contains("No refresh token") =>
        {
            "AUTH"
        }
        CodexApiError::Message(message) if message.contains("HTTP") => "HTTP",
        CodexApiError::Message(_) => "OTHER",
    }
}

struct AccountLaneRefreshGuard;

impl Drop for AccountLaneRefreshGuard {
    fn drop(&mut self) {
        ACCOUNT_LANE_REFRESH_IN_FLIGHT.store(false, Ordering::Release);
    }
}

fn popup_refresh_due(last_started: Option<Instant>, now: Instant) -> bool {
    last_started
        .is_none_or(|last| now.saturating_duration_since(last) >= POPUP_ACCOUNT_REFRESH_COOLDOWN)
}

/// Request one non-blocking refresh for the account popup after it becomes
/// visible. The popup keeps rendering its cached state immediately; the
/// existing `codex-accounts-updated` event delivers successful lane updates.
/// A cooldown prevents repeated hover transitions from creating request storms.
pub(crate) fn request_popup_account_refresh(app: &tauri::AppHandle) {
    if ACCOUNT_LANE_REFRESH_IN_FLIGHT.load(Ordering::Acquire) {
        write_popup_runtime_trace(
            "B_request_popup_account_refresh",
            serde_json::json!({
                "decision": "SKIP_IN_FLIGHT"
            }),
        );
        return;
    }

    let now = Instant::now();
    let last_refresh = LAST_POPUP_ACCOUNT_REFRESH.get_or_init(|| Mutex::new(None));
    let Ok(mut last_started) = last_refresh.lock() else {
        write_popup_runtime_trace(
            "B_request_popup_account_refresh",
            serde_json::json!({
                "decision": "SKIP_LOCK_ERROR"
            }),
        );
        return;
    };
    if !popup_refresh_due(*last_started, now) {
        write_popup_runtime_trace(
            "B_request_popup_account_refresh",
            serde_json::json!({
                "decision": "SKIP_COOLDOWN"
            }),
        );
        return;
    }
    *last_started = Some(now);
    drop(last_started);

    write_popup_runtime_trace(
        "B_request_popup_account_refresh",
        serde_json::json!({
            "decision": "START"
        }),
    );

    let app = app.clone();
    let permits = Arc::new(tokio::sync::Semaphore::new(MAX_CONCURRENT_ACCOUNT_FETCHES));
    tauri::async_runtime::spawn(async move {
        refresh_codex_account_lanes(app, permits).await;
    });
}

/// Reconcile persisted accounts with accounts discovered from managed homes.
///
/// The boolean reports whether at least one account was newly discovered and
/// therefore needs to be written to the account store. Keeping this decision
/// explicit prevents every read from rewriting the protected store while
/// still giving first-time discoveries a stable UUID for later commands.
fn reconcile_codex_accounts(
    existing: &[CodexAccount],
    managed: &[CodexAccount],
    ambient: Option<CodexAccount>,
) -> (Vec<CodexAccount>, bool) {
    let mut merged: Vec<CodexAccount> = managed.to_vec();
    if let Some(ambient) = ambient {
        if let Some(entry) = merged.iter_mut().find(|account| account.matches(&ambient)) {
            entry.merge_from(&ambient);
        } else {
            merged.push(ambient);
        }
    }

    // Reconcile persisted metadata (nickname, stored timestamps) for managed homes.
    let mut reconciled: Vec<CodexAccount> = existing
        .iter()
        .map(|account| {
            let mut account = account.clone();
            if let Some(fresh) = managed.iter().find(|fresh| fresh.matches(&account)) {
                account.merge_from(fresh);
            }
            account
        })
        .collect();

    // Add any newly discovered accounts that are not yet persisted.
    let mut has_new_accounts = false;
    for candidate in &merged {
        if !reconciled.iter().any(|account| account.matches(candidate)) {
            has_new_accounts = true;
            reconciled.push(candidate.clone());
        }
    }

    (reconciled, has_new_accounts)
}

/// All stored + discovered Codex accounts, with the stored list preferred.
pub(crate) fn load_codex_accounts() -> Result<Vec<CodexAccount>, String> {
    let store = AccountStore::new();
    let existing = store.load_accounts().map_err(|e| e.to_string())?;

    let manager = CodexAccountManager::new();
    let managed = manager
        .discover_managed_accounts(&existing)
        .map_err(|e| e.to_string())?;
    let ambient = manager.discover_ambient_account(&existing);

    let (reconciled, has_new_accounts) = reconcile_codex_accounts(&existing, &managed, ambient);
    if has_new_accounts {
        // Persist only first-time discoveries. `persist_codex_accounts` retains
        // the existing removedAccounts list and all metadata already in the store.
        persist_codex_accounts(&reconciled)?;
    }

    Ok(reconciled)
}

/// Persist the given accounts to the account store.
pub(crate) fn persist_codex_accounts(accounts: &[CodexAccount]) -> Result<(), String> {
    let store = AccountStore::new();
    let (_existing, removed) = store.load().map_err(|e| e.to_string())?;
    store
        .save(accounts, Some(&removed))
        .map_err(|e| e.to_string())
}

/// Refresh quota snapshots for every Codex account (ADR 0003 multi-account
/// lanes).
///
/// Runs on the same refresh cycle as the ambient Codex provider lane: each
/// account (ambient + managed) is fetched concurrently, bounded by the shared
/// provider fetch semaphore, and persisted to the account snapshot store. A
/// `codex-accounts-updated` event lets surfaces (Settings accounts panel)
/// re-read the store without manual fetch.
///
/// Failures are per-account and non-fatal: the ambient provider snapshot and
/// the on-demand `codex_account_fetch` command remain authoritative, and the
/// store keeps the last good snapshot per account.
pub(crate) async fn refresh_codex_account_lanes(
    app: tauri::AppHandle,
    fetch_permits: Arc<tokio::sync::Semaphore>,
) {
    if ACCOUNT_LANE_REFRESH_IN_FLIGHT.swap(true, Ordering::AcqRel) {
        return;
    }
    let _refresh_guard = AccountLaneRefreshGuard;
    write_popup_runtime_trace("C_refresh_codex_account_lanes_start", serde_json::json!({}));

    let accounts = match load_codex_accounts() {
        Ok(accounts) => accounts,
        Err(e) => {
            tracing::warn!("codex account lanes: failed to load accounts: {e}");
            write_popup_runtime_trace(
                "C_refresh_codex_account_lanes_end",
                serde_json::json!({
                    "result": "ACCOUNT_LOAD_ERROR"
                }),
            );
            return;
        }
    };
    if accounts.is_empty() {
        write_popup_runtime_trace(
            "C_refresh_codex_account_lanes_end",
            serde_json::json!({
                "result": "NO_ACCOUNTS"
            }),
        );
        return;
    }

    // The active account is represented by the ambient Codex home after a
    // successful native OAuth login. The persisted registry can still retain
    // that account's historical managed-home path (especially after a manual
    // login or desktop restart). Read the active lane from the ambient home so
    // the popup cannot keep showing a revoked/stale managed credential while
    // the main provider is already showing the live account.
    let active_account_id = active_codex_account_id(&accounts);
    let ambient_home = ambient_codex_home();

    let snapshots_before = SnapshotStore::new().load().unwrap_or_default();
    let before_by_id = snapshots_before
        .iter()
        .map(|(id, snapshot)| (*id, snapshot.updated_at.to_rfc3339()))
        .collect::<HashMap<_, _>>();
    let mut handles = Vec::with_capacity(accounts.len());
    for (account_index, account) in accounts.into_iter().enumerate() {
        let permits = Arc::clone(&fetch_permits);
        let snapshot_timestamp_before = before_by_id.get(&account.id).cloned();
        let ambient_home = ambient_home.clone();
        handles.push(tokio::spawn(async move {
            let Ok(_permit) = permits.acquire_owned().await else {
                return None;
            };
            let api = CodexAccountApi::new();
            let home_path = if active_account_id == Some(account.id)
                && ambient_home.join("auth.json").exists()
            {
                ambient_home.clone()
            } else {
                account.codex_home_path.clone()
            };
            let email_hint = account.email_hint.clone();
            let account_id = account.id;
            let (fetch_result, verification_mode) = match tokio::time::timeout(
                std::time::Duration::from_secs(DEFAULT_FETCH_TIMEOUT_SECONDS),
                api.fetch_snapshot(&home_path, email_hint.as_deref(), true),
            )
            .await
            {
                Ok(Ok(snapshot)) => (Ok(snapshot), "verified"),
                Ok(Err(CodexApiError::Message(message)))
                    if message == "Live API responses were inconsistent. The data could not be verified." =>
                {
                    // The provider-level OAuth read is already live and the
                    // backend may legitimately change quota values between
                    // consecutive reads. Keep the strict three-read check as
                    // the first attempt, but do not leave the popup on an old
                    // snapshot when only that consistency check failed.
                    tracing::debug!(
                        "codex account lane {} had inconsistent live reads; retrying one live read",
                        account_id
                    );
                    match tokio::time::timeout(
                        std::time::Duration::from_secs(DEFAULT_FETCH_TIMEOUT_SECONDS),
                        api.fetch_snapshot(&home_path, email_hint.as_deref(), false),
                    )
                    .await
                    {
                        Ok(result) => (result, "single_retry"),
                        Err(_) => (
                            Err(CodexApiError::Message(
                                "Timed out waiting for the Codex usage API.".to_string(),
                            )),
                            "single_retry",
                        ),
                    }
                }
                Ok(Err(e)) => (Err(e), "verified"),
                Err(_) => (
                    Err(CodexApiError::Message(
                        "Timed out waiting for the Codex usage API.".to_string(),
                    )),
                    "verified",
                ),
            };

            match fetch_result {
                Ok(snapshot) => {
                    write_popup_runtime_trace(
                        "D_account_refresh",
                        serde_json::json!({
                            "account": account_index + 1,
                            "idSuffix": account_suffix(account_id),
                            "result": "SUCCESS",
                            "verificationMode": verification_mode,
                            "snapshotTimestampBefore": snapshot_timestamp_before,
                            "snapshotTimestampAfter": snapshot.updated_at.to_rfc3339(),
                        }),
                    );
                    Some((account_id, snapshot))
                }
                Err(e) => {
                    let category = api_error_category(&e);
                    let message = into_api_message(e);
                    tracing::debug!("codex account lane {} failed: {}", account_id, message);
                    write_popup_runtime_trace(
                        "D_account_refresh",
                        serde_json::json!({
                            "account": account_index + 1,
                            "idSuffix": account_suffix(account_id),
                            "result": "FAILURE",
                            "errorCategory": category,
                            "verificationMode": verification_mode,
                        }),
                    );
                    None
                }
            }
        }));
    }

    let mut snapshots = snapshots_before;
    let before = before_by_id
        .into_iter()
        .map(|(id, timestamp)| (account_suffix(id), timestamp))
        .collect::<HashMap<_, _>>();
    for handle in handles {
        if let Ok(Some((id, snapshot))) = handle.await {
            snapshots.insert(id, snapshot);
        }
    }
    let save_result = SnapshotStore::new().save(&snapshots);
    write_popup_runtime_trace(
        "E_snapshot_store_write",
        serde_json::json!({
            "result": if save_result.is_ok() { "SUCCESS" } else { "FAILURE" },
            "snapshotTimestampBefore": before,
        }),
    );
    if let Err(e) = save_result {
        tracing::warn!("codex account lanes: failed to persist snapshots: {e}");
    }
    let emit_result = events::emit_codex_accounts_updated(&app);
    write_popup_runtime_trace(
        "F_codex_accounts_updated_emit",
        serde_json::json!({
            "result": if emit_result.is_ok() { "SUCCESS" } else { "FAILURE" },
        }),
    );
    write_popup_runtime_trace(
        "C_refresh_codex_account_lanes_end",
        serde_json::json!({
            "result": "COMPLETE"
        }),
    );
}

#[tauri::command]
pub fn popup_runtime_trace(point: String, detail: serde_json::Value) -> Result<String, String> {
    write_popup_runtime_trace(&point, detail);
    Ok(popup_runtime_trace_path().to_string_lossy().into_owned())
}

#[tauri::command]
pub fn codex_accounts_list() -> Result<Vec<CodexAccount>, String> {
    load_codex_accounts()
}

#[tauri::command]
pub async fn codex_account_add(app: tauri::AppHandle) -> Result<CodexAccount, String> {
    let runtime = CodexAccountRuntime::new();
    let _mutation = runtime.try_begin_mutation().map_err(into_user_message)?;
    let manager = CodexAccountManager::new();
    let account = tauri::async_runtime::spawn_blocking(move || manager.add_managed_account(None))
        .await
        .map_err(|e| e.to_string())?
        .map_err(into_user_message)?;

    if let Err(e) = refresh_persisted_accounts(app) {
        tracing::error!("failed to persist accounts after add: {e}");
    }
    Ok(account)
}

/// Re-run the native Codex OAuth flow for an existing managed account.
///
/// The login runner opens the normal Codex CLI browser flow in the account's
/// isolated home. It never reads or exposes token contents to the frontend.
#[tauri::command]
pub async fn codex_account_reauthenticate(
    app: tauri::AppHandle,
    id: String,
) -> Result<CodexAccount, String> {
    let runtime = CodexAccountRuntime::new();
    let _mutation = runtime.try_begin_mutation().map_err(into_user_message)?;
    let accounts = load_codex_accounts()?;
    let target = accounts
        .iter()
        .find(|account| account.id.to_string() == id)
        .ok_or_else(|| "Codex account not found.".to_string())?
        .clone();

    let account = tauri::async_runtime::spawn_blocking(move || {
        CodexAccountManager::new().reauthenticate(&target, None)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(into_user_message)?;

    if let Err(e) = refresh_persisted_accounts(app) {
        tracing::error!("failed to persist account after reauthentication: {e}");
    }
    Ok(account)
}

#[tauri::command]
pub fn codex_account_remove(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let runtime = CodexAccountRuntime::new();
    let _mutation = runtime.try_begin_mutation().map_err(into_user_message)?;
    let manager = CodexAccountManager::new();
    let accounts = load_codex_accounts()?;
    let target = accounts
        .iter()
        .find(|account| account.id.to_string() == id)
        .ok_or_else(|| "Codex account not found.".to_string())?;

    manager
        .remove_managed_files_if_owned(target)
        .map_err(into_user_message)?;
    runtime
        .invalidate_restart_for_removed_account(target)
        .map_err(into_user_message)?;

    let remaining: Vec<CodexAccount> = accounts
        .into_iter()
        .filter(|account| account.id.to_string() != id)
        .collect();
    persist_codex_accounts(&remaining)?;
    events::emit_settings_changed(&app);
    accounts_changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn codex_account_switch(
    app: tauri::AppHandle,
    id: String,
) -> Result<CodexSwitchResult, String> {
    let runtime = CodexAccountRuntime::new();
    let _mutation = runtime.try_begin_mutation().map_err(into_user_message)?;
    let manager = CodexAccountManager::new();
    let accounts = load_codex_accounts()?;
    let target = accounts
        .iter()
        .find(|account| account.id.to_string() == id)
        .ok_or_else(|| "Codex account not found.".to_string())?
        .clone();

    let persisted = accounts.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        manager.switch_active_account(&target, &persisted)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(into_user_message)?;

    runtime
        .remember_restart(&result)
        .map_err(into_user_message)?;

    // Credential switching is already committed at this point. Metadata is
    // useful but must not prevent the authoritative refresh from publishing.
    persist_materialized_account(result.materialized_account.as_ref());

    // Account switching changes the credential identity used by every
    // detached surface. Invalidate any refresh that started before the copy
    // above, then complete one authoritative refresh before notifying the UI.
    // This prevents a late result for the previous account from replacing the
    // new account with an empty/error snapshot, and avoids each surface
    // starting its own competing refresh.
    let settings = Settings::load();
    let enabled_ids = settings.get_enabled_provider_ids();
    let state = app.state::<Mutex<AppState>>();
    if let Err(error) = invalidate_provider_refresh_and_prune_disabled(&state, &enabled_ids) {
        tracing::warn!("failed to invalidate provider refresh after Codex switch: {error}");
    }
    if let Err(error) = do_refresh_providers(&app).await {
        // The identity switch itself succeeded. Keep that result authoritative;
        // the provider cache contains the per-provider error if the live read
        // is unavailable, and the next scheduled refresh can retry it.
        tracing::warn!("provider refresh after Codex switch failed: {error}");
    }

    // Account switching changes the identity used by every detached surface.
    // It is not a persisted settings change: emitting settings-changed here
    // makes provider hooks discard their in-flight snapshots and can leave the
    // main floatbar empty after the switch.
    accounts_changed(&app);
    events::emit_codex_account_switched(&app);
    Ok(result)
}

#[tauri::command]
pub async fn codex_account_fetch(
    app: tauri::AppHandle,
    id: String,
) -> Result<codexbar::codex_accounts::AccountUsageSnapshot, String> {
    let accounts = load_codex_accounts()?;
    let target = accounts
        .iter()
        .find(|account| account.id.to_string() == id)
        .ok_or_else(|| "Codex account not found.".to_string())?
        .clone();

    let api = CodexAccountApi::new();
    let home_path = target.codex_home_path.clone();
    let email_hint = target.email_hint.clone();
    let snapshot = tokio::time::timeout(
        std::time::Duration::from_secs(DEFAULT_FETCH_TIMEOUT_SECONDS),
        api.fetch_snapshot(&home_path, email_hint.as_deref(), true),
    )
    .await
    .map_err(|_| "Timed out waiting for the Codex usage API.".to_string())?
    .map_err(into_api_message)?;

    // Persist snapshot to the snapshot store, keyed by account id.
    if let Ok(mut snapshots) = SnapshotStore::new().load() {
        snapshots.insert(target.id, snapshot.clone());
        let _ = SnapshotStore::new().save(&snapshots);
    }

    if refresh_persisted_accounts(app).is_err() {
        // Non-fatal: the snapshot was still fetched.
    }
    Ok(snapshot)
}

#[tauri::command]
pub fn codex_account_snapshots()
-> Result<HashMap<Uuid, codexbar::codex_accounts::AccountUsageSnapshot>, String> {
    SnapshotStore::new().load().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn codex_account_restart_desktop(
    _app: tauri::AppHandle,
    switch_id: String,
) -> Result<(), String> {
    let runtime = CodexAccountRuntime::new();
    let _mutation = runtime.try_begin_mutation().map_err(into_user_message)?;
    let active = CodexAccountManager::new().discover_ambient_account(&[]);
    let pending = runtime
        .pending_restart_for(&switch_id, active.as_ref())
        .map_err(into_user_message)?;
    tauri::async_runtime::spawn_blocking(move || {
        restart_codex_desktop(
            0.8,
            None,
            pending.desktop_session_backup_path.as_deref(),
            pending.desktop_session_restore_path.as_deref(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    runtime.clear_pending_restart().map_err(into_user_message)?;
    Ok(())
}

fn persist_materialized_account(materialized: Option<&CodexAccount>) {
    let Some(materialized) = materialized else {
        return;
    };
    let persist = || -> Result<(), String> {
        let mut accounts = load_codex_accounts()?;
        if let Some(entry) = accounts.iter_mut().find(|a| a.matches(materialized)) {
            entry.merge_from(materialized);
        } else {
            accounts.push(materialized.clone());
        }
        persist_codex_accounts(&accounts)
    };
    if let Err(error) = persist() {
        tracing::warn!("Codex account switched but account metadata could not be saved: {error}");
    }
}

/// Merge discovered accounts back into the persisted list after identity
/// changes (login/switch) so the store reflects reality.
fn refresh_persisted_accounts(app: tauri::AppHandle) -> Result<(), String> {
    let accounts = load_codex_accounts()?;
    persist_codex_accounts(&accounts)?;
    events::emit_settings_changed(&app);
    accounts_changed(&app);
    Ok(())
}

fn accounts_changed(app: &tauri::AppHandle) {
    let _ = events::emit_codex_accounts_updated(app);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || crate::tray_bridge::rebuild_tray_menu(&handle));
}

fn into_user_message(error: CodexAccountManagerError) -> String {
    match error {
        CodexAccountManagerError::Message(msg) => msg,
        CodexAccountManagerError::Io(e) => e.to_string(),
    }
}

fn into_api_message(error: CodexApiError) -> String {
    match error {
        CodexApiError::Message(msg) => msg,
        CodexApiError::Network(e) => format!("network error: {e}"),
        CodexApiError::Parse(e) => format!("failed to parse Codex payload: {e}"),
    }
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexAccountsStateBridge {
    pub accounts: Vec<CodexAccount>,
    pub snapshots: HashMap<Uuid, codexbar::codex_accounts::AccountUsageSnapshot>,
    pub active_account_id: Option<Uuid>,
    pub runtime_trace_id: String,
}

fn active_codex_account_id(accounts: &[CodexAccount]) -> Option<Uuid> {
    let active = CodexAccountManager::new().load_active_identity()?;
    let normalize = |value: Option<&str>| {
        value
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_lowercase)
    };
    let provider_account_id = normalize(active.provider_account_id.as_deref());
    let auth_subject = normalize(active.auth_subject.as_deref());
    let email = normalize(active.email.as_deref());

    accounts
        .iter()
        .find(|account| {
            provider_account_id.is_some()
                && account.normalized_provider_account_id() == provider_account_id
        })
        .or_else(|| {
            accounts.iter().find(|account| {
                auth_subject.is_some() && account.normalized_auth_subject() == auth_subject
            })
        })
        .or_else(|| {
            accounts
                .iter()
                .find(|account| email.is_some() && account.normalized_email_hint() == email)
        })
        .map(|account| account.id)
}

#[tauri::command]
pub fn get_codex_accounts_state(
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<CodexAccountsStateBridge, String> {
    let _guard = state.lock().map_err(|e| e.to_string())?;
    let accounts = load_codex_accounts()?;
    Ok(CodexAccountsStateBridge {
        active_account_id: active_codex_account_id(&accounts),
        accounts,
        snapshots: codex_account_snapshots()?,
        runtime_trace_id: popup_runtime_trace_id().to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_account() -> CodexAccount {
        CodexAccount::new(
            Uuid::new_v4(),
            None,
            Some("user@example.com".to_string()),
            Some("auth0|acct".to_string()),
            Some("acct".to_string()),
            std::path::PathBuf::from("/tmp/fake-home"),
            codexbar::codex_accounts::CodexAccountSource::ManagedByApp,
            codexbar::codex_accounts::utc_now(),
            codexbar::codex_accounts::utc_now(),
            Some(codexbar::codex_accounts::utc_now()),
        )
    }

    #[test]
    fn into_user_message_preserves_friendly_text() {
        assert_eq!(
            into_user_message(CodexAccountManagerError::Message(
                "The `codex` command could not be found.".to_string()
            )),
            "The `codex` command could not be found."
        );
    }

    #[test]
    fn sample_account_serializes_camel_case() {
        let json = serde_json::to_value(sample_account()).unwrap();
        assert!(json.get("codexHomePath").is_some());
        assert!(json.get("providerAccountId").is_some());
    }

    #[test]
    fn popup_refresh_cooldown_allows_first_and_post_cooldown_requests() {
        let now = Instant::now();
        assert!(popup_refresh_due(None, now));
        assert!(!popup_refresh_due(Some(now), now + Duration::from_secs(59)));
        assert!(popup_refresh_due(Some(now), now + Duration::from_secs(60)));
    }

    #[test]
    fn discovered_account_id_is_stable_after_persistence_and_preserves_metadata() {
        let root = std::env::temp_dir().join(format!("codexbar-account-test-{}", Uuid::new_v4()));
        let support_root = root.join("codex-accounts");
        let managed_home = support_root.join("managed-homes").join("account-02");
        std::fs::create_dir_all(&managed_home).unwrap();
        std::fs::write(
            managed_home.join("auth.json"),
            br#"{"tokens":{"access_token":"fixture-account-b","account_id":"account-b"}}"#,
        )
        .unwrap();

        let accounts_path = support_root.join("accounts.json");
        let store = AccountStore::with_path(accounts_path.clone());
        assert!(!accounts_path.exists());
        assert!(managed_home.join("auth.json").exists());

        codexbar::codex_accounts::file_locations::with_app_support_directory(support_root.clone());
        codexbar::codex_accounts::file_locations::with_ambient_codex_home(
            root.join("ambient-codex"),
        );

        let first = load_codex_accounts().unwrap();
        let first_id = first
            .iter()
            .find(|account| account.codex_home_path == managed_home)
            .unwrap()
            .id;
        assert!(accounts_path.exists());

        let second = load_codex_accounts().unwrap();
        let second_id = second
            .iter()
            .find(|account| account.codex_home_path == managed_home)
            .unwrap()
            .id;
        assert_eq!(first_id, second_id);

        let existing_home = root.join("external-existing");
        let existing = CodexAccount::new(
            Uuid::new_v4(),
            Some("keep-this-nickname".to_string()),
            Some("existing@example.com".to_string()),
            None,
            Some("existing-account".to_string()),
            existing_home,
            codexbar::codex_accounts::CodexAccountSource::ManagedByApp,
            codexbar::codex_accounts::utc_now(),
            codexbar::codex_accounts::utc_now(),
            None,
        );
        let removed = codexbar::codex_accounts::RemovedAccountIdentity::from_account(&existing);
        let mut with_metadata = second;
        with_metadata.push(existing.clone());
        store
            .save(&with_metadata, Some(std::slice::from_ref(&removed)))
            .unwrap();

        let second_managed_home = support_root.join("managed-homes").join("account-03");
        std::fs::create_dir_all(&second_managed_home).unwrap();
        std::fs::write(
            second_managed_home.join("auth.json"),
            br#"{"tokens":{"access_token":"fixture-account-c","account_id":"account-c"}}"#,
        )
        .unwrap();
        let _ = load_codex_accounts().unwrap();

        let (loaded, removed_after) = store.load().unwrap();
        assert_eq!(
            loaded
                .iter()
                .find(|account| account.codex_home_path == existing.codex_home_path)
                .unwrap()
                .nickname
                .as_deref(),
            Some("keep-this-nickname")
        );
        assert_eq!(removed_after.len(), 1);

        codexbar::codex_accounts::file_locations::clear_app_support_directory_override();
        codexbar::codex_accounts::file_locations::clear_ambient_codex_home_override();
        let _ = std::fs::remove_dir_all(root);
    }
}
