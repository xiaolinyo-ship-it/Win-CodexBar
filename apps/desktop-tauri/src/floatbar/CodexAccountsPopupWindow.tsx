import { useCallback, useEffect } from "react";
import { emit } from "@tauri-apps/api/event";
import {
  CODEX_ACCOUNTS_POPUP_ENTERED_EVENT,
  CODEX_ACCOUNTS_POPUP_LEFT_EVENT,
  resizeCodexAccountsPopup,
} from "./api";
import CodexAccountsPopup from "../components/CodexAccountsPopup";
import type { BootstrapState } from "../types/bridge";
import "./FloatBar.css";

/** Contents of the dedicated native account popup window. */
export default function CodexAccountsPopupWindow({
  state,
}: {
  state: BootstrapState;
}) {
  const resizeToContent = useCallback(() => {
    const popup = document.querySelector<HTMLElement>(".floatbar__accounts-popup");
    if (!popup) return;
    const rect = popup.getBoundingClientRect();
    const dpr =
      Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
        ? window.devicePixelRatio
        : 1;
    const width = Math.ceil(Math.ceil(rect.width + 8) * dpr);
    const height = Math.ceil(Math.ceil(rect.height + 8) * dpr);
    void resizeCodexAccountsPopup(width, height).catch(() => {});
  }, []);
  useEffect(() => {
    document.body.classList.add("accounts-popup-window");
    return () => document.body.classList.remove("accounts-popup-window");
  }, []);

  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    const frame = window.requestAnimationFrame(resizeToContent);
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(resizeToContent);
    const mutationObserver =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver(resizeToContent);
    const popup = root.querySelector<HTMLElement>(".floatbar__accounts-popup");
    if (popup) resizeObserver?.observe(popup);
    mutationObserver?.observe(root, { childList: true, subtree: true });
    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [resizeToContent]);

  return (
    <div
      className="accounts-popup-window-root"
      onPointerEnter={() => void emit(CODEX_ACCOUNTS_POPUP_ENTERED_EVENT).catch(() => {})}
      onPointerLeave={() => void emit(CODEX_ACCOUNTS_POPUP_LEFT_EVENT).catch(() => {})}
    >
      <CodexAccountsPopup hideEmail={state.settings.hidePersonalInfo} />
    </div>
  );
}
