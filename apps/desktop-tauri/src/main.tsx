import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";

// The detached account popup is shown by Rust as soon as its native window is
// created. Apply transparency before React's first paint so the global theme
// background never becomes a cached rectangular WebView2 surface behind the
// rounded account card.
const isAccountsPopupWindow =
  new URLSearchParams(window.location.search).get("window") ===
  "codex-accounts-popup";
if (isAccountsPopupWindow) {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
  document.body.style.margin = "0";
  const root = document.getElementById("root");
  if (root) {
    root.style.background = "transparent";
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
