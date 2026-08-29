/**
 * Tauri command wrappers for the floating-bar window.
 *
 * Kept inside the module so the rest of the desktop shell doesn't see
 * these — the Settings UI uses the regular `update_settings` bridge to
 * mutate float-bar fields, while these commands drive the native window
 * directly: tray toggle paths outside the React tree, plus `resizeFloatBar`,
 * which lets the floatbar webview hand a size change to the native layer so
 * the resize and the Win32 interaction state are applied together.
 */

import { invoke } from "@tauri-apps/api/core";

export function resizeFloatBar(width: number, height: number): Promise<void> {
  return invoke<void>("resize_float_bar", { width, height });
}

export function showCodexAccountsPopup(): Promise<void> {
  return invoke<void>("show_codex_accounts_popup");
}

export function hideCodexAccountsPopup(): Promise<void> {
  return invoke<void>("hide_codex_accounts_popup");
}

export function resizeCodexAccountsPopup(width: number, height: number): Promise<void> {
  return invoke<void>("resize_codex_accounts_popup", { width, height });
}

/** Window label used by the floatbar webview. */
export const FLOATBAR_WINDOW_LABEL = "floatbar";

/** Window label used by the dedicated Codex account popup. */
export const CODEX_ACCOUNTS_POPUP_WINDOW_LABEL = "codex-accounts-popup";

/** Emitted by the popup when the pointer crosses into its separate window. */
export const CODEX_ACCOUNTS_POPUP_ENTERED_EVENT = "codex-accounts-popup-entered";

/** Emitted by the popup when the pointer leaves its separate window. */
export const CODEX_ACCOUNTS_POPUP_LEFT_EVENT = "codex-accounts-popup-left";

/** Tauri event emitted when float-bar settings change. */
export const FLOAT_BAR_CONFIG_CHANGED_EVENT = "float-bar-config-changed";
