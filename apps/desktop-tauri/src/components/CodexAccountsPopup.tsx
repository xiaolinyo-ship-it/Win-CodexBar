import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type {
  CodexAccount,
  CodexAccountUsageSnapshot,
  CodexAccountsStateBridge,
  CodexUsageWindow,
} from "../types/bridge";
import { useLocale } from "../hooks/useLocale";
import { maskEmail } from "./MenuCard";
import {
  codexAccountSwitch,
  getCodexAccountsState,
  refreshProviders,
} from "../lib/tauri";

interface CodexAccountsPopupProps {
  hideEmail: boolean;
}

function percent(window: CodexUsageWindow | null): string {
  return window ? `${Math.round(window.usedPercent)}%` : "—";
}

function resetLabel(window: CodexUsageWindow | null): string {
  if (!window?.resetAt) return "—";
  const date = new Date(window.resetAt);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function accountLabel(account: CodexAccount): string {
  return account.nickname ?? account.emailHint ?? account.authSubject ?? account.id;
}

/**
 * Compact multi-account popup for the detached FloatBar.
 *
 * It deliberately consumes the existing account state and switch command used
 * by Settings; it does not create an account registry or touch auth files.
 */
export default function CodexAccountsPopup({ hideEmail }: CodexAccountsPopupProps) {
  const { t } = useLocale();
  const [accounts, setAccounts] = useState<CodexAccount[]>([]);
  const [snapshots, setSnapshots] = useState<
    Record<string, CodexAccountUsageSnapshot>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next: CodexAccountsStateBridge = await getCodexAccountsState();
      setAccounts(next.accounts);
      setSnapshots(next.snapshots);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    const unlistenPromise = listen("codex-accounts-updated", () => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
      void unlistenPromise.then((fn) => fn());
    };
  }, [load]);

  const handleAccountClick = async (account: CodexAccount) => {
    if (account.source === "ambient" || busyId !== null) return;
    setBusyId(account.id);
    setError(null);
    try {
      await codexAccountSwitch(account.id);
      await load();
      void refreshProviders().catch(() => {});
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  if (accounts.length <= 1) return null;

  return (
    <section className="floatbar__accounts-popup" aria-label={t("CodexAccountsTitle")}>
      <div className="floatbar__accounts-heading">
        <span>{t("CodexAccountsTitle")}</span>
        <span className="floatbar__accounts-count">{accounts.length}</span>
      </div>
      {error && (
        <div className="floatbar__accounts-error" role="alert">
          {error}
        </div>
      )}
      <div className="floatbar__accounts-list">
        {accounts.map((account) => {
          const snapshot = snapshots[account.id];
          const primary = snapshot?.primaryWindow ?? null;
          const weekly = snapshot?.secondaryWindow ?? null;
          const label = accountLabel(account);
          const shownLabel = hideEmail ? maskEmail(label) : label;
          const isActive = account.source === "ambient";
          return (
            <button
              type="button"
              key={account.id}
              className={`floatbar__account-row${isActive ? " floatbar__account-row--active" : ""}`}
              aria-current={isActive ? "true" : undefined}
              disabled={busyId !== null && !isActive}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={() => void handleAccountClick(account)}
              title={label}
            >
              <span className="floatbar__account-header">
                <span className="floatbar__account-active-dot" aria-hidden="true" />
                <span className="floatbar__account-name">{shownLabel}</span>
                <span className="floatbar__account-source">
                  {isActive
                    ? t("CodexAccountsSourceAmbient")
                    : t("CodexAccountsSourceManaged")}
                </span>
              </span>
              <span className="floatbar__account-metrics">
                <span className="floatbar__account-metric">
                  <span>5h</span> {percent(primary)}
                </span>
                <span className="floatbar__account-metric">
                  <span>W</span> {percent(weekly)}
                </span>
                <span className="floatbar__account-reset">D {resetLabel(primary)}</span>
              </span>
            </button>
          );
        })}
      </div>
      {busyId !== null && <span className="floatbar__accounts-status">{t("CodexSwitchSuccess")}</span>}
    </section>
  );
}
