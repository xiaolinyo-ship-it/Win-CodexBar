import { useCallback, useEffect } from "react";
import type { CSSProperties } from "react";
import { resizeCodexAccountsPopup } from "./api";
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
    // The popup element is the complete visual surface. Matching the native
    // window to this rect avoids transparent over-height at the bottom edge.
    const width = Math.ceil(rect.width * dpr);
    const height = Math.ceil(rect.height * dpr);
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

  const scale = Math.max(0.75, Math.min(2, state.settings.floatBarScale / 100));

  return (
    <div
      className="accounts-popup-window-root"
      style={{ "--floatbar-scale": scale } as CSSProperties}
    >
      <CodexAccountsPopup hideEmail={state.settings.hidePersonalInfo} />
    </div>
  );
}
