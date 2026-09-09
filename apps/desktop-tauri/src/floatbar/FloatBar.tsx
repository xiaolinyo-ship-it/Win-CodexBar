import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useFormattedResetTime } from "../hooks/useFormattedResetTime";
import { useLocale } from "../hooks/useLocale";
import { useProviders } from "../hooks/useProviders";
import {
  getProviderLocalUsageSummary,
  getCodexAccountsState,
  getSettingsSnapshot,
  listAgentSessions,
  refreshProvidersIfStale,
} from "../lib/tauri";
import { ProviderIcon } from "../components/providers/ProviderIcon";
import { getProviderIcon } from "../components/providers/providerIcons";
import { codexProviderFromAccountSnapshot } from "../components/codexAccountSnapshotSync";
import type {
  BootstrapState,
  AgentSessionDiscoveryResult,
  ProviderLocalUsageSummary,
  ProviderUsageSnapshot,
  CodexAccountsStateBridge,
  SettingsSnapshot,
} from "../types/bridge";
import {
  FLOAT_BAR_CONFIG_CHANGED_EVENT,
  resizeFloatBar,
} from "./api";
import "./FloatBar.css";

function ResetIcon({ size }: { size: number }) {
  return (
    <svg
      className="floatbar__reset-icon-svg"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12.9 7.1a5 5 0 1 0-1.2 3.9"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M12.9 3.8v3.3H9.6"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function inlineResetTime(resetText: string): string {
  const normalized = resetText.trim();
  if (/^reset(?:s|ting)?(?:\s+due)?\s*(?:now)?$/i.test(normalized)) {
    return "now";
  }
  return normalized
    .replace(/^resets?\s+in\s+/i, "")
    .replace(/^resets?\s+/i, "")
    .trim();
}

function compactResetDate(resetAt: string | null): string {
  if (!resetAt) return "—";
  const timestamp = Date.parse(resetAt);
  if (!Number.isFinite(timestamp)) return "—";
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}.${day}`;
}

type CodexTaskState = "active" | "idle";
type CodexNetworkIndicatorState = "clear" | "slow" | "full";

const CODEX_SLOW_FETCH_THRESHOLD_MS = 5_000;

function codexNetworkIndicatorState(
  provider: ProviderUsageSnapshot | undefined,
  snapshots: CodexAccountsStateBridge["snapshots"],
): CodexNetworkIndicatorState {
  const anyAccountWeeklyAtHundred = Object.values(snapshots).some(
    (snapshot) =>
      snapshot.secondaryWindow !== null &&
      Math.round(snapshot.secondaryWindow.remainingPercent) === 100,
  );
  if (anyAccountWeeklyAtHundred) return "full";
  if (
    provider &&
    (provider.error !== null ||
      (provider.fetchDurationMs ?? 0) > CODEX_SLOW_FETCH_THRESHOLD_MS)
  ) {
    return "slow";
  }
  return "clear";
}

function codexTaskStateFromSessions(
  result: AgentSessionDiscoveryResult,
): CodexTaskState | null {
  if (result.status !== "hosts") return null;
  const sessions = result.hosts
    .flatMap((host) => host.sessions)
    .filter((session) => session.provider === "codex");
  if (sessions.length === 0) return null;
  return sessions.some((session) => session.state === "active") ? "active" : "idle";
}

function useCodexTaskState(enabled: boolean): CodexTaskState | null {
  const [state, setState] = useState<CodexTaskState | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!enabled) {
      setState(null);
      return () => {
        cancelled = true;
      };
    }

    const refresh = () => {
      void listAgentSessions()
        .then((result) => {
          if (!cancelled) setState(codexTaskStateFromSessions(result));
        })
        .catch(() => {
          if (!cancelled) setState(null);
        });
    };
    refresh();
    const interval = window.setInterval(refresh, 2_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [enabled]);

  return state;
}

type FloatBarCostSummary = {
  key: string;
  providerId: string;
  displayName: string;
  todayCost: number | null;
  thirtyDayCost: number | null;
};

type FloatBarCostTarget = {
  key: string;
  providerId: string;
  displayName: string;
};

function providerCostKey(provider: ProviderUsageSnapshot): string {
  return `${provider.providerId}:${provider.accountEmail ?? ""}`;
}

function hasLocalCost(summary: ProviderLocalUsageSummary | null): summary is ProviderLocalUsageSummary {
  return summary?.todayCost != null || summary?.thirtyDayCost != null;
}

function formatUsd(value: number | null): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  return `$${value.toFixed(2)}`;
}

function CostPill({
  summary,
  scale,
  todayLabel,
  thirtyDayLabel,
}: {
  summary: FloatBarCostSummary;
  scale: number;
  todayLabel: string;
  thirtyDayLabel: string;
}) {
  const today = formatUsd(summary.todayCost);
  const thirtyDay = formatUsd(summary.thirtyDayCost);
  const iconSize = Math.round(10 * scale);
  const brand = getProviderIcon(summary.providerId).brandColor;
  const title = [
    today ? `${todayLabel} ${today}` : null,
    thirtyDay ? `${thirtyDayLabel} ${thirtyDay}` : null,
  ]
    .filter(Boolean)
    .join(" / ");

  return (
    <div
      className="floatbar__cost-pill"
      aria-label={`${summary.displayName}: ${title}`}
      data-tauri-drag-region
      style={{ "--brand": brand } as CSSProperties}
    >
      <span className="floatbar__provider-icon" data-tauri-drag-region>
        <ProviderIcon providerId={summary.providerId} size={iconSize} />
      </span>
      <span className="floatbar__cost-items" data-tauri-drag-region>
        {today && (
          <span className="floatbar__cost-item" data-tauri-drag-region>
            <span className="floatbar__cost-label" data-tauri-drag-region>
              {todayLabel}
            </span>
            <span className="floatbar__cost-value" data-tauri-drag-region>
              {today}
            </span>
          </span>
        )}
        {thirtyDay && (
          <span className="floatbar__cost-item" data-tauri-drag-region>
            <span className="floatbar__cost-label" data-tauri-drag-region>
              {thirtyDayLabel}
            </span>
            <span className="floatbar__cost-value" data-tauri-drag-region>
              {thirtyDay}
            </span>
          </span>
        )}
      </span>
    </div>
  );
}
/**
 * The capacity pill shown for a single provider.
 *
 * Color follows usage: green default, amber when remaining drops below the
 * high-usage threshold, red when remaining is below the critical threshold
 * or the provider is exhausted.
 */
function ProviderPill({
  provider,
  codexTaskState,
  highRemaining,
  critRemaining,
  showAsUsed,
  scale,
  showResetInline,
  resetRelative,
  usedSuffix,
  remainingSuffix,
  networkState,
}: {
  provider: ProviderUsageSnapshot;
  codexTaskState: CodexTaskState | null;
  highRemaining: number;
  critRemaining: number;
  showAsUsed: boolean;
  scale: number;
  showResetInline: boolean;
  resetRelative: boolean;
  usedSuffix: string;
  remainingSuffix: string;
  networkState: CodexNetworkIndicatorState;
}) {
  const rateWindow = provider.selectedMetric;
  const codexDetailed = provider.providerId === "codex";
  const remaining = Math.max(0, Math.min(100, rateWindow.remainingPercent));
  const used = Math.max(0, Math.min(100, rateWindow.usedPercent));
  const displayPercent = showAsUsed ? used : remaining;
  const displaySuffix = showAsUsed ? usedSuffix : remainingSuffix;
  const exhausted = rateWindow.isExhausted || provider.error;
  let tone: "ok" | "warn" | "crit" = "ok";
  if (exhausted || remaining <= critRemaining) tone = "crit";
  else if (remaining <= highRemaining) tone = "warn";

  const brand = getProviderIcon(provider.providerId).brandColor;
  const label = provider.error ? "—" : `${Math.round(displayPercent)}%`;
  const resetText = useFormattedResetTime(
    rateWindow.resetsAt,
    rateWindow.resetDescription,
    resetRelative,
  );
  const primaryResetText = useFormattedResetTime(
    provider.primary.resetsAt,
    provider.primary.resetDescription,
    resetRelative,
  );
  const resetSuffix = resetText ? `\n${resetText}` : "";
  const inlineReset = resetText ? inlineResetTime(resetText) : null;
  const resetIconSize = Math.round(10 * scale);

  // The taskbar must use the same live provider snapshot as the main Codex
  // surface. Account snapshots are a separate cached multi-account view and
  // can lag behind a successful provider refresh.
  const codexPrimaryPercent = provider.error
    ? "—"
    : `${Math.round(provider.primary.remainingPercent)}%`;
  const codexWeeklyPercent = provider.error || !provider.secondary
    ? "—"
    : `${Math.round(provider.secondary.remainingPercent)}%`;
  const codexWeeklyReset = provider.error || !provider.secondary
    ? "—"
    : compactResetDate(provider.secondary.resetsAt);
  const codexTaskStatus = codexTaskState === "active"
    ? "思考中"
    : codexTaskState === "idle"
      ? "空闲"
      : "—";

  return (
    <div
      className={`floatbar__pill floatbar__pill--${tone} floatbar__pill--network-${networkState}`}
      aria-label={`${provider.displayName}: ${label} ${displaySuffix}${resetSuffix}`}
      data-tauri-drag-region
      style={{
        "--brand": brand,
        borderColor: "var(--floatbar-network-color)",
      } as CSSProperties}
    >
      {!codexDetailed && (
        <span className="floatbar__provider-icon" data-tauri-drag-region>
          <ProviderIcon providerId={provider.providerId} size={Math.round(11 * scale)} />
        </span>
      )}
      <span className="floatbar__text" data-tauri-drag-region>
        {codexDetailed ? (
          <>
            <span className="floatbar__metric" data-tauri-drag-region>
              <span className="floatbar__metric-label" data-tauri-drag-region>5h</span>
              <span className="floatbar__pct" data-tauri-drag-region>{codexPrimaryPercent}</span>
            </span>
            <span className="floatbar__separator" aria-hidden="true">|</span>
            <span className="floatbar__metric" data-tauri-drag-region>
              <span className="floatbar__metric-label" data-tauri-drag-region>W</span>
              <span className="floatbar__pct" data-tauri-drag-region>{codexWeeklyPercent}</span>
            </span>
            <span className="floatbar__separator" aria-hidden="true">|</span>
            <span
              className="floatbar__reset"
              aria-label={provider.secondary?.resetDescription ?? codexWeeklyReset}
              data-tauri-drag-region
            >
              <span className="floatbar__reset-time" data-tauri-drag-region>
                {codexWeeklyReset}
              </span>
            </span>
            <span className="floatbar__separator" aria-hidden="true">|</span>
            <span className="floatbar__status" data-tauri-drag-region>
              {codexTaskStatus}
            </span>
          </>
        ) : (
          <>
            <span className="floatbar__pct" data-tauri-drag-region>{label}</span>
            {showResetInline && resetText && inlineReset && (
              <span
                className="floatbar__reset"
                aria-label={resetText}
                data-tauri-drag-region
              >
                <ResetIcon size={resetIconSize} />
                <span className="floatbar__reset-time" data-tauri-drag-region>
                  {inlineReset}
                </span>
              </span>
            )}
          </>
        )}
      </span>
    </div>
  );
}

/**
 * The always-on-top floating capacity bar.
 *
 * Renders a tiny strip of provider pills. Listens to the same provider
 * refresh cycle as the rest of the app via `useProviders`, and reacts to
 * setting changes (filter list, orientation) live without a reload.
 */
export default function FloatBar({ state }: { state: BootstrapState }) {
  const { t } = useLocale();
  const { providers } = useProviders({
    // The detached floatbar is the always-visible surface. Force one refresh
    // on startup so a cached auth error cannot hide the active provider after
    // an account switch or an app restart.
    refreshOnMount: true,
    forceRefreshOnMount: true,
  });
  const [codexAccountState, setCodexAccountState] =
    useState<CodexAccountsStateBridge | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadActiveCodexSnapshot = async () => {
      try {
        const accountState = await getCodexAccountsState();
        if (cancelled) return;
        setCodexAccountState(accountState);
      } catch {
        if (!cancelled) setCodexAccountState(null);
      }
    };
    const unlistenPromise = listen("codex-accounts-updated", () => {
      void loadActiveCodexSnapshot();
    });
    void loadActiveCodexSnapshot();
    return () => {
      cancelled = true;
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);
  const startDrag = useCallback((event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    void getCurrentWindow().startDragging().catch(() => {});
  }, []);

  // Mark the body so our CSS can strip the dark theme background — the
  // floatbar window is meant to be fully transparent around the pills.
  useEffect(() => {
    document.body.classList.add("floatbar-window");
    return () => {
      document.body.classList.remove("floatbar-window");
    };
  }, []);

  // Local settings: event stream is source of truth after mount; re-seed
  // if the bootstrap prop identity changes (rare parent remount path).
  const [settings, setSettings] = useState(state.settings);
  const [settingsSeed, setSettingsSeed] = useState(state.settings);
  if (state.settings !== settingsSeed) {
    setSettingsSeed(state.settings);
    setSettings(state.settings);
  }
  const [localCosts, setLocalCosts] = useState<Record<string, FloatBarCostSummary>>({});

  // Native Rust owns popup hover. The detached floatbar should keep usage fresh, but it must not open or
  // focus any other surface. Refresh data only; provider-updated events feed
  // this window when the backend completes. Respect Low Power Mode's 30-min
  // floor for automatic ticks (manual refresh stays elsewhere/immediate).
  useEffect(() => {
    const baseMs = Math.max(60_000, settings.refreshIntervalSecs * 1000);
    const intervalMs = settings.lowPowerMode
      ? Math.max(baseMs, 30 * 60 * 1000)
      : baseMs;
    const tick = () => {
      void refreshProvidersIfStale().catch(() => {});
    };
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [settings.refreshIntervalSecs, settings.lowPowerMode]);

  useEffect(() => {
    const unlisten = listen(FLOAT_BAR_CONFIG_CHANGED_EVENT, () => {
      void getSettingsSnapshot().then(setSettings).catch(() => {});
    });
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  // Orientation flips re-lay-out the bar without recreating the window.
  const orientation: "horizontal" | "vertical" =
    settings.floatBarOrientation === "vertical" ? "vertical" : "horizontal";
  const style = settings.floatBarStyle === "taskbar" ? "taskbar" : "floating";
  const filterIds = settings.floatBarProviderIds;
  const scale = Math.max(0.75, Math.min(2, settings.floatBarScale / 100));
  const showResetInline = settings.floatBarShowResetInline;
  const showCost = settings.floatBarShowCost;
  const rawCodexProvider = providers.find(
    (provider) => provider.providerId === "codex",
  );
  const displayProviders = useMemo(() => {
    const activeAccountId =
      codexAccountState?.activeAccountId ??
      codexAccountState?.accounts.find((account) => account.source === "ambient")?.id ??
      null;
    const accountSnapshot = activeAccountId
      ? codexAccountState?.snapshots[activeAccountId]
      : undefined;
    if (!accountSnapshot || !rawCodexProvider?.error) return providers;
    const fallback = codexProviderFromAccountSnapshot(
      accountSnapshot,
      rawCodexProvider,
    );
    if (!fallback) return providers;
    return providers.map((provider) =>
      provider.providerId === "codex" ? fallback : provider,
    );
  }, [codexAccountState, providers, rawCodexProvider]);
  const visible = useMemo(() => {
    const enabled = new Set(settings.enabledProviders);
    let list = displayProviders.filter((p) => enabled.has(p.providerId));
    if (filterIds && filterIds.length > 0) {
      const wanted = new Set(filterIds);
      list = list.filter((p) => wanted.has(p.providerId));
    }
    return [...list].sort(
      (a, b) =>
        b.selectedMetric.usedPercent - a.selectedMetric.usedPercent,
    );
  }, [displayProviders, settings.enabledProviders, filterIds]);
  const selectedProvider = visible.find(
    (provider) => provider.providerId === "codex",
  ) ?? null;
  const displayedProviders = useMemo(
    () => (selectedProvider ? [selectedProvider] : []),
    [selectedProvider],
  );
  const codexTaskState = useCodexTaskState(
    visible.some((provider) => provider.providerId === "codex"),
  );
  const codexProvider = rawCodexProvider ?? visible.find((provider) => provider.providerId === "codex");
  const codexNetworkState = codexNetworkIndicatorState(
    codexProvider,
    codexAccountState?.snapshots ?? {},
  );

  const visibleCostTargets = useMemo<FloatBarCostTarget[]>(
    () =>
      showCost
        ? displayedProviders.map((provider) => ({
            key: providerCostKey(provider),
            providerId: provider.providerId,
            displayName: provider.displayName,
          }))
        : [],
    [displayedProviders, showCost],
  );

  useEffect(() => {
    let cancelled = false;
    const targets = visibleCostTargets;

    if (targets.length === 0) {
      setLocalCosts({});
      return () => {
        cancelled = true;
      };
    }

    Promise.allSettled(
      targets.map(async (target) => {
        const localUsage = await getProviderLocalUsageSummary(target.providerId);
        if (!hasLocalCost(localUsage)) return null;
        return {
          key: target.key,
          providerId: target.providerId,
          displayName: target.displayName,
          todayCost: localUsage.todayCost,
          thirtyDayCost: localUsage.thirtyDayCost,
        } satisfies FloatBarCostSummary;
      }),
    )
      .then((results) => {
        if (cancelled) return;
        const next: Record<string, FloatBarCostSummary> = {};
        for (const result of results) {
          if (result.status === "fulfilled" && result.value) {
            next[result.value.key] = result.value;
          }
        }
        setLocalCosts(next);
      })
      .catch(() => {
        if (!cancelled) setLocalCosts({});
      });

    return () => {
      cancelled = true;
    };
  }, [visibleCostTargets]);

  const visibleCosts = visible
    .map((provider) => localCosts[providerCostKey(provider)])
    .filter((summary): summary is FloatBarCostSummary => Boolean(summary));
  const visibleCostValuesKey = visibleCosts
    .map((summary) => `${summary.key}:${summary.todayCost ?? ""}:${summary.thirtyDayCost ?? ""}`)
    .join("|");
  // Keep the native floatbar window fitted when late data/fonts/icons change layout.
  const lastResizeRef = useRef<{ w: number; h: number } | null>(null);
  const resizeRafRef = useRef<number | null>(null);
  const resizeToContent = useCallback(() => {
    const el = document.querySelector<HTMLElement>(".floatbar");
    if (!el) return;
    if (resizeRafRef.current !== null) {
      cancelAnimationFrame(resizeRafRef.current);
    }
    resizeRafRef.current = requestAnimationFrame(() => {
      resizeRafRef.current = null;
      const rect = el.getBoundingClientRect();
      const padding = 8;
      const dpr =
        Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
          ? window.devicePixelRatio
          : 1;
      // DOM measurements are CSS pixels; the native command accepts physical
      // pixels so the window remains correctly sized on scaled displays.
      const w = Math.ceil(Math.ceil(rect.width + padding) * dpr);
      const h = Math.ceil(Math.ceil(rect.height + padding) * dpr);
      const last = lastResizeRef.current;
      if (last && Math.abs(last.w - w) <= 1 && Math.abs(last.h - h) <= 1) return;
      lastResizeRef.current = { w, h };
      void resizeFloatBar(w, h).catch(() => {});
    });
  }, []);

  useEffect(() => {
    resizeToContent();
  }, [
    resizeToContent,
    selectedProvider?.updatedAt,
    visibleCostValuesKey,
    orientation,
    style,
    scale,
    showResetInline,
    settings.resetTimeRelative,
  ]);

  useEffect(() => {
    const el = document.querySelector<HTMLElement>(".floatbar");
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(resizeToContent);
    observer.observe(el);
    return () => observer.disconnect();
  }, [resizeToContent]);

  useEffect(() => {
    // Re-measure after moving onto a monitor with a different scale factor.
    window.addEventListener("resize", resizeToContent);
    return () => window.removeEventListener("resize", resizeToContent);
  }, [resizeToContent]);

  useEffect(
    () => () => {
      if (resizeRafRef.current !== null) {
        cancelAnimationFrame(resizeRafRef.current);
      }
    },
    [],
  );

  const highRemaining = 100 - settings.highUsageThreshold;
  const critRemaining = 100 - settings.criticalUsageThreshold;
  const opacityFraction = Math.max(0.3, Math.min(1, settings.floatBarOpacity / 100));

  return (
    <div
      role="button"
      tabIndex={-1}
      aria-label={t("AppName")}
      className={`floatbar floatbar--${orientation} floatbar--${style} floatbar--network-${codexNetworkState}${settings.floatBarDarkText ? " floatbar--light-bg" : ""}`}
      data-tauri-drag-region
      onMouseDown={startDrag}
      style={
        {
          opacity: opacityFraction,
          "--floatbar-scale": scale,
        } as CSSProperties
      }
    >
      <div className="floatbar__content">
        <div
          className={`floatbar__handle floatbar__network-dot floatbar__network-dot--${codexNetworkState}`}
          data-network-state={codexNetworkState}
          data-tauri-drag-region
          aria-hidden
        />
        {selectedProvider === null ? (
          <div className="floatbar__empty" data-tauri-drag-region>
            {t("FloatBarNoProviders")}
          </div>
        ) : (
          <>
            <ProviderPill
              key={providerCostKey(selectedProvider)}
              provider={selectedProvider}
              codexTaskState={codexTaskState}
              highRemaining={highRemaining}
              critRemaining={critRemaining}
              showAsUsed={settings.showAsUsed}
              scale={scale}
              showResetInline={showResetInline}
              resetRelative={settings.resetTimeRelative}
              usedSuffix={t("PanelUsedSuffix")}
              remainingSuffix={t("FloatBarRemainingSuffix")}
              networkState={codexNetworkState}
            />
            {visibleCosts.map((summary) => (
              <CostPill
                key={`cost:${summary.key}`}
                summary={summary}
                scale={scale}
                todayLabel={t("PanelToday")}
                thirtyDayLabel={t("FloatBarThirtyDayShort")}
              />
            ))}
          </>
        )}
      </div>
    </div>
  );
}
