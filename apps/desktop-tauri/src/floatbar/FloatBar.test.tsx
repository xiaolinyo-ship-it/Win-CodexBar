import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const tauriMocks = vi.hoisted(() => ({
  getCachedProviders: vi.fn(),
  getGeminiAccountStatuses: vi.fn().mockResolvedValue([]),
  getProviderChartData: vi.fn(),
  getProviderLocalUsageSummary: vi.fn(),
  listAgentSessions: vi.fn(),
  refreshProviders: vi.fn(),
  refreshProvidersIfStale: vi.fn(),
  getSettingsSnapshot: vi.fn(),
  updateSettings: vi.fn(),
  getLocaleStrings: vi.fn(),
  setUiLanguage: vi.fn(),
  getCodexAccountsState: vi.fn(),
  codexAccountSwitch: vi.fn(),
}));

const eventMocks = vi.hoisted(() => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}));

const windowMocks = vi.hoisted(() => ({
  getCurrentWindow: vi.fn(() => ({
    startDragging: vi.fn().mockResolvedValue(undefined),
  })),
}));

const coreMocks = vi.hoisted(() => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../lib/tauri", () => tauriMocks);
vi.mock("@tauri-apps/api/event", () => eventMocks);
vi.mock("@tauri-apps/api/window", () => windowMocks);
vi.mock("@tauri-apps/api/core", () => coreMocks);

import FloatBar from "./FloatBar";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { buildBundle } from "../test/localeHarness";
import type {
  BootstrapState,
  CodexAccountUsageSnapshot,
  ProviderUsageSnapshot,
  RateWindowSnapshot,
  SettingsSnapshot,
} from "../types/bridge";

type RateWindowOptions = {
  exhausted?: boolean;
  informational?: boolean;
  resetsAt?: string | null;
  resetDescription?: string | null;
};

function rateWindow(
  used: number,
  opts: RateWindowOptions = {},
): RateWindowSnapshot {
  return {
    usedPercent: used,
    remainingPercent: 100 - used,
    windowMinutes: null,
    resetsAt: opts.resetsAt ?? null,
    resetDescription: opts.resetDescription ?? null,
    isExhausted: opts.exhausted ?? false,
    isInformational: opts.informational,
    reservePercent: null,
    reserveDescription: null,
  };
}

function snapshot(
  id: string,
  display: string,
  used: number,
  opts: {
    exhausted?: boolean;
    error?: string | null;
    resetsAt?: string | null;
    resetDescription?: string | null;
    informational?: boolean;
    secondary?: {
      used: number;
      exhausted?: boolean;
      informational?: boolean;
      resetsAt?: string | null;
      resetDescription?: string | null;
    };
    selected?: {
      used: number;
      exhausted?: boolean;
      informational?: boolean;
      resetsAt?: string | null;
      resetDescription?: string | null;
    };
    fetchDurationMs?: number | null;
  } = {},
): ProviderUsageSnapshot {
  const primary = rateWindow(used, opts);
  const secondary = opts.secondary
    ? rateWindow(opts.secondary.used, opts.secondary)
    : null;
  const selectedMetric = opts.selected
    ? rateWindow(opts.selected.used, opts.selected)
    : primary.isInformational && secondary && !secondary.isInformational
      ? secondary
      : primary;

  return {
    providerId: id,
    displayName: display,
    primary,
    selectedMetric,
    secondary,
    modelSpecific: null,
    tertiary: null,
    extraRateWindows: [],
    cost: null,
    planName: null,
    accountEmail: null,
    sourceLabel: "auto",
    updatedAt: "2026-05-15T00:00:00Z",
    error: opts.error ?? null,
    pace: null,
    accountOrganization: null,
    trayStatusLabel: null,
    fetchDurationMs: opts.fetchDurationMs ?? null,
  };
}

function accountUsageSnapshot(
  primaryRemaining: number,
  secondaryRemaining = 50,
): CodexAccountUsageSnapshot {
  return {
    email: null,
    providerAccountId: null,
    plan: "pro",
    allowed: true,
    limitReached: false,
    primaryWindow: {
      usedPercent: 100 - primaryRemaining,
      remainingPercent: primaryRemaining,
      resetAt: null,
      limitWindowSeconds: 18_000,
    },
    secondaryWindow: {
      usedPercent: 100 - secondaryRemaining,
      remainingPercent: secondaryRemaining,
      resetAt: "2026-09-06T00:00:00Z",
      limitWindowSeconds: 604_800,
    },
    credits: null,
    updatedAt: "2026-08-30T08:50:01Z",
  };
}

function settings(overrides: Partial<SettingsSnapshot> = {}): SettingsSnapshot {
  return {
    enabledProviders: ["claude", "codex"],
    refreshIntervalSecs: 300,
    adaptiveRefresh: false,
    refreshAllProvidersOnMenuOpen: false,
    lowPowerMode: false,
    startAtLogin: false,
    startMinimized: false,
    showNotifications: true,
    soundEnabled: true,
    notificationSoundTheme: "windows",
    notificationSoundPaths: {
      predictiveWarning: null,
      highUsage: null,
      criticalUsage: null,
      exhausted: null,
      statusIssue: null,
      sessionDepleted: null,
      sessionRestored: null,
    },
    highUsageThreshold: 70,
    criticalUsageThreshold: 90,
    predictivePaceWarningEnabled: false,
    trayIconMode: "single",
    switcherShowsIcons: true,
    menuBarShowsHighestUsage: false,
    menuBarShowsPercent: false,
    showAsUsed: true,
    showAllTokenAccountsInMenu: false,
    enableAnimations: true,
    resetTimeRelative: true,
    showResetWhenExhausted: false,
    menuBarDisplayMode: "detailed",
    hidePersonalInfo: false,
    updateChannel: "stable",
    autoDownloadUpdates: false,
    installUpdatesOnQuit: false,
    globalShortcut: "Ctrl+Shift+U",
    codexCustomSessionsDirs: [],
    uiLanguage: "english",
    theme: "dark",
    windowScalePercent: 125,
    trayScalePercent: 100,
    powertoysStatusPipeEnabled: false,
    claudeAvoidKeychainPrompts: false,
    codexSparkUsageVisible: true,
    disableKeychainAccess: false,
    providerMetrics: {},
    floatBarEnabled: true,
    floatBarOpacity: 80,
    floatBarScale: 100,
    floatBarOrientation: "horizontal",
    floatBarStyle: "floating",
    floatBarClickThrough: false,
    floatBarProviderIds: [],
    floatBarDarkText: false,
    floatBarShowResetInline: false,
    floatBarShowCost: false,
    claudeDailyRoutinesUsageVisible: true,
    claudeAllowReadingClaudeCodeCredentials: false,
    alibabaTokenPlanRegion: "cn",
    weeklyProgressWorkDays: null,
    costSummaryDisplayStyle: "compact",
    providerAccentColors: {},
    ...overrides,
  };
}

function bootstrap(settingsOverrides: Partial<SettingsSnapshot> = {}): BootstrapState {
  return {
    contractVersion: "v1",
    providers: [],
    settings: settings(settingsOverrides),
  };
}

function renderFloatBar(state: BootstrapState) {
  return render(
    <LocaleProvider>
      <FloatBar state={state} />
    </LocaleProvider>,
  );
}

describe("FloatBar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tauriMocks.refreshProviders.mockResolvedValue(undefined);
    tauriMocks.refreshProvidersIfStale.mockResolvedValue(undefined);
    tauriMocks.getProviderLocalUsageSummary.mockResolvedValue(null);
    tauriMocks.listAgentSessions.mockResolvedValue({ status: "disabled" });
    tauriMocks.getCodexAccountsState.mockResolvedValue({ accounts: [], snapshots: {} });
    tauriMocks.codexAccountSwitch.mockResolvedValue({});
    tauriMocks.getLocaleStrings.mockResolvedValue(
      buildBundle({
        ResetsInHoursMinutes: "Resets in {}h {}m",
        ResetsInDaysHours: "Resets in {}d {}h",
        TrayResetsDueNow: "Resetting",
        PanelToday: "Today",
        PanelUsedSuffix: "used",
        FloatBarThirtyDayShort: "30d",
        FloatBarNoProviders: "No providers",
        FloatBarRemainingSuffix: "remaining",
      }),
    );
  });

  it("keeps the main bar fixed to Codex when other providers are enabled", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("claude", "Claude", 20),
      snapshot("codex", "Codex", 75),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(
      settings({ floatBarShowCost: true }),
    );

    const { container } = renderFloatBar(bootstrap());
    await waitFor(() => {
      const pills = container.querySelectorAll(".floatbar__pill");
      expect(pills.length).toBe(1);
    });

    expect(container.querySelector(".floatbar__pill")?.getAttribute("aria-label"))
      .toMatch(/Codex: 75% used/);
    expect(container.querySelector(".floatbar__provider-switcher")).toBeNull();
  });

  it("keeps the Codex bar aligned to 5h, weekly, weekly reset date, and task status", async () => {
    const resetsAt = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    const weeklyResetsAt = "2026-09-04T03:00:00Z";
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 25, {
        resetsAt,
        secondary: { used: 50, resetsAt: weeklyResetsAt },
      }),
    ]);
    tauriMocks.listAgentSessions.mockResolvedValue({
      status: "hosts",
      hosts: [{ host: "local", sessions: [{ provider: "codex", state: "active" }] }],
    });
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());

    await waitFor(() => {
      const pill = container.querySelector<HTMLElement>(".floatbar__pill");
      expect(pill?.textContent).toContain("5h");
      expect(pill?.textContent).toContain("75%");
      expect(pill?.textContent).toContain("W");
      expect(pill?.textContent).toContain("50%");
      expect(pill?.textContent).toMatch(/\d{2}\.\d{2}/);
      expect(pill?.textContent).toContain("思考中");
      expect(pill?.textContent).not.toContain("M");
      expect(pill?.textContent).not.toContain("D");
      expect(pill?.textContent).not.toContain("resets in");
      expect(pill?.textContent).not.toContain("Codex");
      expect(pill?.textContent).toContain("|");
      expect(pill?.textContent?.match(/\|/g)?.length).toBe(3);
      expect(pill?.querySelector(".floatbar__provider-icon")).toBeNull();
    });
  });

  it("uses the live provider snapshot for the Codex values shown in the main bar", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 36, {
        secondary: { used: 21, resetsAt: "2026-09-06T00:00:00Z" },
      }),
    ]);
    tauriMocks.getCodexAccountsState.mockResolvedValue({
      accounts: [],
      activeAccountId: "active-account",
      snapshots: {
        "active-account": {
          email: null,
          providerAccountId: null,
          plan: "pro",
          allowed: true,
          limitReached: false,
          primaryWindow: {
            usedPercent: 40,
            remainingPercent: 60,
            resetAt: null,
            limitWindowSeconds: 18_000,
          },
          secondaryWindow: {
            usedPercent: 22,
            remainingPercent: 78,
            resetAt: "2026-09-06T00:00:00Z",
            limitWindowSeconds: 604_800,
          },
          credits: null,
          updatedAt: "2026-08-30T08:50:01Z",
        },
      },
    });
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());

    await waitFor(() => {
      const text = container.querySelector(".floatbar__pill")?.textContent ?? "";
      expect(text).toContain("5h64%");
      expect(text).toContain("W79%");
      expect(text).not.toContain("5h60%");
      expect(text).not.toContain("W78%");
    });
  });

  it("uses the active account snapshot when the provider lane reports an error", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 0, { error: "Authentication required" }),
    ]);
    tauriMocks.getCodexAccountsState.mockResolvedValue({
      accounts: [],
      activeAccountId: "active-account",
      snapshots: {
        "active-account": accountUsageSnapshot(64, 78),
      },
    });
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());

    await waitFor(() => {
      const text = container.querySelector(".floatbar__pill")?.textContent ?? "";
      expect(text).toContain("5h64%");
      expect(text).toContain("W78%");
      expect(text).not.toContain("5h—");
      expect(text).not.toContain("W—");
    });
  });

  it("shows a green network dot only when any Codex account has 100 percent weekly remaining", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 50, { fetchDurationMs: 8_000 }),
    ]);
    tauriMocks.getCodexAccountsState.mockResolvedValue({
      accounts: [],
      activeAccountId: null,
      snapshots: {
        "inactive-full-account": accountUsageSnapshot(100, 100),
      },
    });

    const { container } = renderFloatBar(bootstrap());

    await waitFor(() => {
      expect(
        container.querySelector<HTMLElement>(".floatbar__network-dot")?.dataset.networkState,
      ).toBe("full");
      expect(container.querySelector(".floatbar__pill--network-full")).not.toBeNull();
    });
  });

  it("does not turn green when only the 5h window is at 100 percent", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 50),
    ]);
    tauriMocks.getCodexAccountsState.mockResolvedValue({
      accounts: [],
      activeAccountId: null,
      snapshots: {
        "inactive-session-full": accountUsageSnapshot(100, 99),
      },
    });

    const { container } = renderFloatBar(bootstrap());

    await waitFor(() => {
      expect(
        container.querySelector<HTMLElement>(".floatbar__network-dot")?.dataset.networkState,
      ).toBe("clear");
      expect(container.querySelector(".floatbar__pill--network-clear")).not.toBeNull();
    });
  });

  it("shows a red network dot when the latest Codex refresh exceeds five seconds", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 50, { fetchDurationMs: 5_001 }),
    ]);

    const { container } = renderFloatBar(bootstrap());

    await waitFor(() => {
      expect(
        container.querySelector<HTMLElement>(".floatbar__network-dot")?.dataset.networkState,
      ).toBe("slow");
    });
  });

  it("shows a white network dot after a successful Codex refresh within five seconds", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 50, { fetchDurationMs: 5_000 }),
    ]);

    const { container } = renderFloatBar(bootstrap());

    await waitFor(() => {
      expect(
        container.querySelector<HTMLElement>(".floatbar__network-dot")?.dataset.networkState,
      ).toBe("clear");
    });
  });

  it("maps an idle Codex session to the idle task status", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 25, {
        resetsAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
        secondary: { used: 50, resetsAt: "2026-09-04T03:00:00Z" },
      }),
    ]);
    tauriMocks.listAgentSessions.mockResolvedValue({
      status: "hosts",
      hosts: [{ host: "local", sessions: [{ provider: "codex", state: "idle" }] }],
    });
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());

    await waitFor(() => {
      expect(container.querySelector(".floatbar__pill")?.textContent).toContain("空闲");
    });
  });

  it("uses the selected session window when a weekly window is available", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 20, { secondary: { used: 90 } }),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(
      settings({ providerMetrics: { codex: "session" } }),
    );

    const { container } = renderFloatBar(
      bootstrap({ providerMetrics: { codex: "session" } }),
    );
    await waitFor(() => {
      expect(container.querySelector(".floatbar__pill")?.getAttribute("aria-label")).toContain(
        "Codex: 20% used",
      );
    });
  });

  it("uses the selected weekly window in the floating bar", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 0, {
        informational: true,
        secondary: { used: 37 },
        selected: { used: 37 },
      }),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(
      settings({ providerMetrics: { codex: "weekly" } }),
    );

    const { container } = renderFloatBar(
      bootstrap({ providerMetrics: { codex: "weekly" } }),
    );
    await waitFor(() => {
      expect(container.querySelector(".floatbar__pill")?.getAttribute("aria-label")).toContain(
        "Codex: 37% used",
      );
    });
  });

  it("uses a real secondary window when the primary window is informational", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 10, {
        informational: true,
        secondary: {
          used: 80,
          resetsAt: null,
          resetDescription: "Resets in 2 hours",
        },
      }),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(
      settings({ floatBarShowResetInline: true }),
    );

    const { container } = renderFloatBar(bootstrap({ floatBarShowResetInline: true }));
    await waitFor(() => {
      const pill = container.querySelector(".floatbar__pill");
      expect(pill?.getAttribute("aria-label")).toContain("Codex: 80% used\nResets in 2 hours");
      expect(pill?.classList.contains("floatbar__pill--warn")).toBe(true);
    });
  });

  it("keeps an informational primary window when no secondary window is available", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 10, { informational: true }),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());
    await waitFor(() => {
      expect(container.querySelector(".floatbar__pill")?.getAttribute("aria-label")).toContain(
        "Codex: 10% used",
      );
    });
  });

  it("keeps an informational primary window when the secondary window is informational", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 10, {
        informational: true,
        secondary: { used: 90, informational: true },
      }),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());
    await waitFor(() => {
      expect(container.querySelector(".floatbar__pill")?.getAttribute("aria-label")).toContain(
        "Codex: 10% used",
      );
    });
  });

  it("does not expose non-Codex providers through the main bar", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("claude", "Claude", 90, {
        secondary: { used: 20 },
        selected: { used: 20 },
      }),
      snapshot("codex", "Codex", 50),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(
      settings({ providerMetrics: { claude: "weekly" } }),
    );

    const { container } = renderFloatBar(
      bootstrap({ providerMetrics: { claude: "weekly" } }),
    );
    await waitFor(() => {
      expect(container.querySelector(".floatbar__pill")?.getAttribute("aria-label"))
        .toBe("Codex: 50% used");
    });
    expect(container.textContent).not.toContain("Claude");
  });

  it("loads local cost summaries without using the foreground chart endpoint", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 75),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());
    tauriMocks.getProviderLocalUsageSummary.mockResolvedValue({
      todayCost: 1.25,
      thirtyDayCost: 12.5,
      thirtyDayTokens: 1000,
      latestTokens: 200,
      topModel: "gpt-5",
      estimateNote: "Estimated from local logs",
      tokenCostUpdatedAtMs: 1234,
    });

    renderFloatBar(bootstrap({ floatBarShowCost: true }));

    await waitFor(() => {
      expect(tauriMocks.getProviderLocalUsageSummary).toHaveBeenCalledWith("codex");
    });
    expect(tauriMocks.getProviderChartData).not.toHaveBeenCalled();
  });

  it("does not scan local costs by default", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 75),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    renderFloatBar(bootstrap());

    await waitFor(() => {
      expect(tauriMocks.getCachedProviders).toHaveBeenCalled();
    });
    expect(tauriMocks.getProviderLocalUsageSummary).not.toHaveBeenCalled();
  });

  it("can show remaining percentages when configured", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 20),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings({ showAsUsed: false }));

    const { container } = renderFloatBar(bootstrap({ showAsUsed: false }));

    await waitFor(() => {
      const label = container
        .querySelector(".floatbar__pill")
        ?.getAttribute("aria-label");
      expect(label).toContain("Codex: 80% remaining");
    });
  });

  it("applies warning tone when remaining drops below the high threshold", async () => {
    // highUsageThreshold = 70 → high-remaining cutoff = 30%.
    // codex at 80% used → 20% remaining → critical (also below crit cutoff 10).
    // Use 75% used → 25% remaining → warn (between 10 and 30).
    tauriMocks.getCachedProviders.mockResolvedValue([snapshot("codex", "Codex", 75)]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());
    await waitFor(() => {
      expect(container.querySelector(".floatbar__pill--warn")).not.toBeNull();
    });
  });

  it("applies critical tone when the provider is exhausted", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 100, { exhausted: true }),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());
    await waitFor(() => {
      expect(container.querySelector(".floatbar__pill--crit")).not.toBeNull();
    });
  });

  it("filters to the floatBarProviderIds allowlist when non-empty", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("claude", "Claude", 30),
      snapshot("codex", "Codex", 50),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(
      settings({ floatBarProviderIds: ["codex"] }),
    );

    const { container } = renderFloatBar(
      bootstrap({ floatBarProviderIds: ["codex"] }),
    );
    await waitFor(() => {
      const pills = container.querySelectorAll(".floatbar__pill");
      expect(pills.length).toBe(1);
      expect(pills[0].getAttribute("aria-label")).toMatch(/Codex/);
    });
  });

  it("does not show stale cached providers when all providers are disabled", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("claude", "Claude", 30),
      snapshot("codex", "Codex", 50),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(
      settings({ enabledProviders: [] }),
    );

    const { container } = renderFloatBar(bootstrap({ enabledProviders: [] }));
    await waitFor(() => {
      expect(container.querySelectorAll(".floatbar__pill").length).toBe(0);
      expect(container.querySelector(".floatbar__empty")).not.toBeNull();
    });
  });

  it("shows an empty state when no providers match", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());
    await waitFor(() => {
      expect(container.querySelector(".floatbar__empty")).not.toBeNull();
    });
  });

  it("applies the light-background class and CSS opacity", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(
      settings({ floatBarDarkText: true, floatBarOpacity: 45 }),
    );

    const { container } = renderFloatBar(
      bootstrap({ floatBarDarkText: true, floatBarOpacity: 45 }),
    );

    await waitFor(() => {
      const bar = container.querySelector<HTMLElement>(".floatbar");
      expect(bar).not.toBeNull();
      expect(bar?.classList.contains("floatbar--light-bg")).toBe(true);
      expect(bar?.style.opacity).toBe("0.45");
    });
  });

  it("applies the configured scale as a CSS variable", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings({ floatBarScale: 150 }));

    const { container } = renderFloatBar(bootstrap({ floatBarScale: 150 }));

    await waitFor(() => {
      const bar = container.querySelector<HTMLElement>(".floatbar");
      expect(bar).not.toBeNull();
      expect(bar?.style.getPropertyValue("--floatbar-scale")).toBe("1.5");
    });
  });

  it("resizes the native window in physical pixels at the WebView DPI", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());
    const originalDevicePixelRatio = window.devicePixelRatio;
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      value: 1.5,
    });
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        x: 0,
        y: 0,
        width: 100,
        height: 20,
        top: 0,
        right: 100,
        bottom: 20,
        left: 0,
        toJSON: () => ({}),
      });

    try {
      renderFloatBar(bootstrap());

      await waitFor(() => {
        expect(coreMocks.invoke).toHaveBeenCalledWith("resize_float_bar", {
          width: 162,
          height: 42,
        });
      });
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, "devicePixelRatio", {
        configurable: true,
        value: originalDevicePixelRatio,
      });
    }
  });

  it("uses the localized reset formatter in pill accessibility labels", async () => {
    const resetsAt = new Date(Date.now() + 3 * 60 * 60_000 + 42 * 60_000).toISOString();
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 20, { resetsAt }),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());

    const { container } = renderFloatBar(bootstrap());

    await waitFor(() => {
      const label = container
        .querySelector(".floatbar__pill")
        ?.getAttribute("aria-label");
      expect(label).toContain("Codex: 20% used");
      expect(label).toMatch(/Resets in 3h 4[12]m/);
      expect(label).not.toContain("Resets in due now");
    });
  });

  it("keeps the Codex-specific weekly reset display without a generic reset icon", async () => {
    const resetsAt = new Date(Date.now() + 2 * 60 * 60_000 + 5 * 60_000).toISOString();
    tauriMocks.getCachedProviders.mockResolvedValue([
      snapshot("codex", "Codex", 20, {
        resetsAt,
        secondary: { used: 30, resetsAt },
      }),
    ]);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(
      settings({ floatBarShowResetInline: true }),
    );

    const { container } = renderFloatBar(
      bootstrap({ floatBarShowResetInline: true }),
    );

    await waitFor(() => {
      const reset = container.querySelector(".floatbar__reset");
      expect(reset).not.toBeNull();
      expect(reset?.textContent).toMatch(/\d{2}\.\d{2}/);
      expect(container.querySelector(".floatbar__reset-icon-svg")).toBeNull();
    });
  });

  it("polls refreshProvidersIfStale on the configured interval", async () => {
    vi.useFakeTimers();
    try {
      tauriMocks.getCachedProviders.mockResolvedValue([]);
      tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());
      // 60s minimum is enforced in FloatBar.tsx; use the floor here.
      await act(async () => {
        renderFloatBar(bootstrap({ refreshIntervalSecs: 60 }));
      });

      // The floatbar forces one provider refresh on mount; its periodic tick
      // remains stale-aware and is still checked independently.
      await vi.waitFor(() => {
        expect(tauriMocks.refreshProvidersIfStale).toHaveBeenCalledTimes(1);
        expect(tauriMocks.refreshProviders).toHaveBeenCalledTimes(1);
      });
      const initialCalls = tauriMocks.refreshProvidersIfStale.mock.calls.length;

      // Advance the timer past the 60-second interval — the floatbar tick
      // should fire again.
      await vi.advanceTimersByTimeAsync(60_000);
      expect(tauriMocks.refreshProvidersIfStale.mock.calls.length).toBeGreaterThan(
        initialCalls,
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
