//! Process-wide coordination for Codex account mutations and Desktop restart handoff.
//!
//! Account mutations are serialized so a second switch cannot race the
//! credential copy or consume a restart request belonging to another switch.

use std::sync::Mutex;

use super::{CodexAccount, CodexAccountManagerError, CodexSwitchResult};

static ACCOUNT_MUTATION: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static PENDING_RESTART: Mutex<Option<CodexSwitchResult>> = Mutex::new(None);

#[derive(Debug, Default, Clone, Copy)]
pub struct CodexAccountRuntime;

impl CodexAccountRuntime {
    pub fn new() -> Self {
        Self
    }

    pub fn try_begin_mutation(
        &self,
    ) -> Result<tokio::sync::MutexGuard<'static, ()>, CodexAccountManagerError> {
        ACCOUNT_MUTATION.try_lock().map_err(|_| {
            CodexAccountManagerError::Message(
                "A Codex account operation is already in progress.".to_string(),
            )
        })
    }

    pub fn remember_restart(
        &self,
        result: &CodexSwitchResult,
    ) -> Result<(), CodexAccountManagerError> {
        let pending = result
            .desktop_session_restore_path
            .as_ref()
            .map(|_| result.clone());
        *PENDING_RESTART
            .lock()
            .map_err(|error| CodexAccountManagerError::Message(error.to_string()))? = pending;
        Ok(())
    }

    pub fn invalidate_restart_for_removed_account(
        &self,
        removed: &CodexAccount,
    ) -> Result<(), CodexAccountManagerError> {
        let mut pending = PENDING_RESTART
            .lock()
            .map_err(|error| CodexAccountManagerError::Message(error.to_string()))?;
        if pending.as_ref().is_some_and(|result| {
            result
                .materialized_account
                .as_ref()
                .is_some_and(|account| account.matches(removed))
                || result
                    .ambient_account
                    .as_ref()
                    .is_some_and(|account| account.matches(removed))
                || [
                    &result.desktop_session_backup_path,
                    &result.desktop_session_restore_path,
                ]
                .into_iter()
                .flatten()
                .any(|path| path.parent() == Some(removed.codex_home_path.as_path()))
        }) {
            *pending = None;
        }
        Ok(())
    }

    pub fn pending_restart_for(
        &self,
        switch_id: &str,
        active: Option<&CodexAccount>,
    ) -> Result<CodexSwitchResult, CodexAccountManagerError> {
        let pending = PENDING_RESTART
            .lock()
            .map_err(|error| CodexAccountManagerError::Message(error.to_string()))?;
        pending
            .as_ref()
            .filter(|result| {
                result.switch_id.to_string() == switch_id
                    && result
                        .ambient_account
                        .as_ref()
                        .zip(active)
                        .is_some_and(|(expected, current)| expected.matches(current))
            })
            .cloned()
            .ok_or_else(|| {
                CodexAccountManagerError::Message(
                    "The selected account changed after this restart prompt opened. Switch to the intended account again before restarting Codex Desktop.".to_string(),
                )
            })
    }

    pub fn clear_pending_restart(&self) -> Result<(), CodexAccountManagerError> {
        *PENDING_RESTART
            .lock()
            .map_err(|error| CodexAccountManagerError::Message(error.to_string()))? = None;
        Ok(())
    }
}
