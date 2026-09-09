import type {
  CodexAccountUsageSnapshot,
  CodexUsageWindow,
  ProviderUsageSnapshot,
  RateWindowSnapshot,
} from "../types/bridge";

/**
 * Keep the active account row identical to the snapshot consumed by the
 * always-visible FloatBar. Inactive rows remain backed by their own account
 * lane snapshots.
 */
export function mergeActiveCodexProviderSnapshot(
  snapshots: Record<string, CodexAccountUsageSnapshot>,
  activeAccountId: string | null,
  providers: ProviderUsageSnapshot[],
): Record<string, CodexAccountUsageSnapshot> {
  if (!activeAccountId) return snapshots;

  const provider = providers.find(
    (candidate) => candidate.providerId === "codex" && candidate.error == null,
  );
  const existing = snapshots[activeAccountId];
  if (!provider || !existing) return snapshots;

  return {
    ...snapshots,
    [activeAccountId]: {
      ...existing,
      primaryWindow: toCodexUsageWindow(provider.primary),
      secondaryWindow: toCodexUsageWindow(provider.secondary),
      updatedAt: provider.updatedAt || existing.updatedAt,
    },
  };
}

/**
 * Keep the main FloatBar useful when the generic Codex provider lane returns
 * an auth/network error but the account lane already has a usable snapshot.
 * The original provider error is intentionally preserved by the caller for
 * the network indicator; this function only builds the display snapshot.
 */
export function codexProviderFromAccountSnapshot(
  accountSnapshot: CodexAccountUsageSnapshot,
  existing: ProviderUsageSnapshot | null,
  displayName = "Codex",
): ProviderUsageSnapshot | null {
  const primary = toProviderRateWindow(accountSnapshot.primaryWindow);
  if (!primary) return null;
  const secondary = toProviderRateWindow(accountSnapshot.secondaryWindow);
  const base = existing ?? emptyCodexProvider(displayName);
  return {
    ...base,
    displayName: existing?.displayName ?? displayName,
    primary,
    selectedMetric: primary,
    secondary,
    planName: accountSnapshot.plan ?? base.planName,
    accountEmail: accountSnapshot.email ?? base.accountEmail,
    sourceLabel: "codex-account-api",
    updatedAt: accountSnapshot.updatedAt || base.updatedAt,
    error: null,
  };
}

function toCodexUsageWindow(
  window: ProviderUsageSnapshot["primary"] | null,
): CodexUsageWindow | null {
  if (!window) return null;
  return {
    usedPercent: window.usedPercent,
    remainingPercent: window.remainingPercent,
    resetAt: window.resetsAt,
    limitWindowSeconds:
      window.windowMinutes == null
        ? 0
        : Math.max(0, Math.round(window.windowMinutes * 60)),
  };
}

function toProviderRateWindow(
  window: CodexUsageWindow | null,
): RateWindowSnapshot | null {
  if (!window) return null;
  return {
    usedPercent: window.usedPercent,
    remainingPercent: window.remainingPercent,
    windowMinutes:
      window.limitWindowSeconds > 0
        ? Math.round(window.limitWindowSeconds / 60)
        : null,
    resetsAt: window.resetAt,
    resetDescription: null,
    isExhausted: window.remainingPercent <= 0,
    isInformational: false,
    reservePercent: null,
    reserveDescription: null,
  };
}

function emptyRateWindow(): RateWindowSnapshot {
  return {
    usedPercent: 0,
    remainingPercent: 100,
    windowMinutes: null,
    resetsAt: null,
    resetDescription: null,
    isExhausted: false,
    reservePercent: null,
    reserveDescription: null,
  };
}

function emptyCodexProvider(displayName: string): ProviderUsageSnapshot {
  const primary = emptyRateWindow();
  return {
    providerId: "codex",
    displayName,
    primary,
    selectedMetric: primary,
    secondary: null,
    modelSpecific: null,
    tertiary: null,
    extraRateWindows: [],
    cost: null,
    planName: null,
    accountEmail: null,
    sourceLabel: "codex-account-api",
    updatedAt: new Date(0).toISOString(),
    error: null,
    pace: null,
    accountOrganization: null,
    trayStatusLabel: null,
    fetchDurationMs: null,
  };
}
