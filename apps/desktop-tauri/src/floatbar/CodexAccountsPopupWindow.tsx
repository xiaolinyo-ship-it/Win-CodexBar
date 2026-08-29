import { useCallback, useEffect, useRef } from "react";
import { emit } from "@tauri-apps/api/event";
import {
  CODEX_ACCOUNTS_POPUP_ENTERED_EVENT,
  hideCodexAccountsPopup,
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
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.body.classList.add("accounts-popup-window");
    return () => document.body.classList.remove("accounts-popup-window");
  }, []);

  useEffect(() => {
    const popup = document.querySelector<HTMLElement>(".floatbar__accounts-popup");
    if (!popup) return;
    const frame = window.requestAnimationFrame(resizeToContent);
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(resizeToContent);
    observer?.observe(popup);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [resizeToContent]);

  return (
    <div
      className="accounts-popup-window-root"
      onMouseEnter={() => {
        if (closeTimerRef.current !== null) {
          window.clearTimeout(closeTimerRef.current);
          closeTimerRef.current = null;
        }
        void emit(CODEX_ACCOUNTS_POPUP_ENTERED_EVENT).catch(() => {});
      }}
      onMouseLeave={() => {
        if (closeTimerRef.current !== null) {
          window.clearTimeout(closeTimerRef.current);
        }
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          void hideCodexAccountsPopup().catch(() => {});
        }, 220);
      }}
    >
      <CodexAccountsPopup hideEmail={state.settings.hidePersonalInfo} />
    </div>
  );
}
