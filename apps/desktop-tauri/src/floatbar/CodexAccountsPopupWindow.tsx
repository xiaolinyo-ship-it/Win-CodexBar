import { useEffect } from "react";
import type { CSSProperties } from "react";
import CodexAccountsPopup from "../components/CodexAccountsPopup";
import type { BootstrapState } from "../types/bridge";
import "./FloatBar.css";

/** Contents of the dedicated native account popup window. */
export default function CodexAccountsPopupWindow({
  state,
}: {
  state: BootstrapState;
}) {
  useEffect(() => {
    document.body.classList.add("accounts-popup-window");
    return () => document.body.classList.remove("accounts-popup-window");
  }, []);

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
