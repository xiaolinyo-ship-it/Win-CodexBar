//! Codex account actions for the native Windows tray menu.

use codexbar::codex_accounts::CodexAccount;
use codexbar::locale::{self, LocaleKey};
use codexbar::settings::{Language, Settings};
use tauri::AppHandle;

use crate::tray_menu::TrayMenuEntry;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AccountMenuAction {
    AddCodexAccount,
    SwitchCodexAccount(String),
}

pub(crate) fn prepend_account_menus(spec: &mut Vec<TrayMenuEntry>, settings: &Settings) {
    let accounts = crate::commands::load_codex_accounts().unwrap_or_default();
    let active =
        codexbar::codex_accounts::CodexAccountManager::new().discover_ambient_account(&accounts);
    spec.insert(
        0,
        codex_accounts_menu(
            &accounts,
            active.as_ref(),
            settings.ui_language,
            settings.hide_personal_info,
        ),
    );
}

pub(crate) fn resolve_action(id: &str) -> Option<AccountMenuAction> {
    match id {
        "add_codex_account" => Some(AccountMenuAction::AddCodexAccount),
        _ if id.starts_with("switch_codex_account:") => {
            let id = id.strip_prefix("switch_codex_account:")?;
            uuid::Uuid::parse_str(id).ok()?;
            Some(AccountMenuAction::SwitchCodexAccount(id.to_string()))
        }
        _ => None,
    }
}

pub(crate) fn handle_action(app: &AppHandle, action: AccountMenuAction) {
    match action {
        AccountMenuAction::AddCodexAccount => {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                match crate::commands::codex_account_add(handle.clone()).await {
                    Ok(_) => show_message(&handle, "Codex account added."),
                    Err(error) => show_message(&handle, &error),
                }
            });
        }
        AccountMenuAction::SwitchCodexAccount(id) => {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                match crate::commands::codex_account_switch(handle.clone(), id).await {
                    Ok(result) => {
                        use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
                        if result.desktop_session_restore_path.is_some() {
                            let dialog_handle = handle.clone();
                            let restart = tauri::async_runtime::spawn_blocking(move || {
                                dialog_handle
                                    .dialog()
                                    .message("Account switched. Restart Codex Desktop to use it? This stops running desktop tasks.")
                                    .title("Codex Accounts")
                                    .buttons(MessageDialogButtons::OkCancelCustom(
                                        "Restart".into(),
                                        "Later".into(),
                                    ))
                                    .blocking_show()
                            })
                            .await
                            .unwrap_or(false);
                            if restart {
                                if let Err(error) = crate::commands::codex_account_restart_desktop(
                                    handle.clone(),
                                    result.switch_id.to_string(),
                                )
                                .await
                                {
                                    show_message(&handle, &error);
                                }
                            }
                        } else {
                            show_message(&handle, "Codex account switched.");
                        }
                    }
                    Err(error) => show_message(&handle, &error),
                }
            });
        }
    }
}

fn show_message(app: &AppHandle, message: &str) {
    use tauri_plugin_dialog::DialogExt;
    app.dialog()
        .message(message)
        .title("Codex Accounts")
        .show(|_| {});
}

fn codex_accounts_menu(
    accounts: &[CodexAccount],
    active: Option<&CodexAccount>,
    lang: Language,
    hide_personal_info: bool,
) -> TrayMenuEntry {
    let text = |key| locale::get_text(lang, key);
    let mut children: Vec<_> = accounts
        .iter()
        .map(|account| {
            let is_active = active.is_some_and(|current| current.matches(account));
            let label = if hide_personal_info
                && account
                    .nickname
                    .as_deref()
                    .is_none_or(|nickname| nickname.trim().is_empty())
            {
                codexbar::core::PersonalInfoRedactor::partial_redact_email(
                    account.email_hint.as_deref(),
                    true,
                )
            } else {
                account.display_name()
            };
            let mut entry = TrayMenuEntry::check_item(
                format!("switch_codex_account:{}", account.id),
                label,
                is_active,
            );
            entry.disabled = is_active;
            entry
        })
        .collect();
    if children.is_empty() {
        children.push(TrayMenuEntry::status_row(
            "codex_accounts_empty",
            text(LocaleKey::CodexAccountsEmpty),
        ));
    }
    children.push(TrayMenuEntry::separator());
    children.push(TrayMenuEntry::item(
        "add_codex_account",
        text(LocaleKey::CodexAccountsAddButton),
    ));
    TrayMenuEntry::submenu(
        "codex_accounts",
        text(LocaleKey::CodexAccountsTitle),
        children,
    )
}
