import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CodexAccount,
  CodexAccountUsageSnapshot,
  CodexAccountsStateBridge,
  ProviderUsageSnapshot,
} from "../types/bridge";
import { LocaleProvider } from "../i18n/LocaleProvider";

const tauriMocks = vi.hoisted(() => ({
  getCodexAccountsState: vi.fn(),
  getCachedProviders: vi.fn(),
  popupRuntimeTrace: vi.fn(),
  codexAccountSwitch: vi.fn(),
  refreshProviders: vi.fn(),
  getLocaleStrings: vi.fn(),
}));

const eventMocks = vi.hoisted(() => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}));

vi.mock("../lib/tauri", () => tauriMocks);
vi.mock("@tauri-apps/api/event", () => eventMocks);

import CodexAccountsPopup from "./CodexAccountsPopup";
import { buildBundle } from "../test/localeHarness";

function account(id: string, extra: Partial<CodexAccount> = {}): CodexAccount {
  return {
    id,
    nickname: null,
    emailHint: `account-${id}@example.com`,
    authSubject: null,
    providerAccountId: null,
    codexHomePath: `C:/fixture/${id}`,
    source: id === "a" ? "ambient" : "managedByApp",
    createdAt: "2026-08-29T00:00:00Z",
    updatedAt: "2026-08-29T00:00:00Z",
    lastAuthenticatedAt: null,
    ...extra,
  };
}

function snapshot(
  primaryUsedPercent: number,
  weeklyUsedPercent = primaryUsedPercent,
): CodexAccountUsageSnapshot {
  return {
    email: "account@example.com",
    providerAccountId: null,
    plan: "pro",
    allowed: true,
    limitReached: false,
    primaryWindow: {
      usedPercent: primaryUsedPercent,
      remainingPercent: 100 - primaryUsedPercent,
      resetAt: null,
      limitWindowSeconds: 18_000,
    },
    secondaryWindow: {
      usedPercent: weeklyUsedPercent,
      remainingPercent: 100 - weeklyUsedPercent,
      resetAt: "2026-09-04T03:00:00Z",
      limitWindowSeconds: 604_800,
    },
    credits: null,
    updatedAt: "2026-08-29T00:00:00Z",
  };
}

function providerSnapshot(
  primaryRemaining: number,
  weeklyRemaining: number,
): ProviderUsageSnapshot {
  const window = (remainingPercent: number, windowMinutes: number) => ({
    usedPercent: 100 - remainingPercent,
    remainingPercent,
    windowMinutes,
    resetsAt: "2026-09-15T03:00:00Z",
    resetDescription: null,
    isExhausted: remainingPercent <= 0,
    reservePercent: null,
    reserveDescription: null,
  });
  const primary = window(primaryRemaining, 5 * 60);
  return {
    providerId: "codex",
    displayName: "Codex",
    primary,
    selectedMetric: primary,
    secondary: window(weeklyRemaining, 7 * 24 * 60),
    modelSpecific: null,
    tertiary: null,
    extraRateWindows: [],
    cost: null,
    planName: "pro",
    accountEmail: "account-b@example.com",
    sourceLabel: "Codex",
    updatedAt: "2026-09-09T02:00:00Z",
    error: null,
    pace: null,
    accountOrganization: null,
    trayStatusLabel: null,
  };
}

const state: CodexAccountsStateBridge = {
  accounts: [
    account("a"),
    account("b"),
    account("c", {
      emailHint: "a-very-long-account-identifier-that-must-stay-clamped@example.com",
    }),
  ],
  snapshots: { a: snapshot(10), b: snapshot(20), c: snapshot(30) },
};

function renderPopup() {
  tauriMocks.getCodexAccountsState.mockResolvedValue(state);
  return render(
    <LocaleProvider>
      <CodexAccountsPopup hideEmail={false} />
    </LocaleProvider>,
  );
}

describe("CodexAccountsPopup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tauriMocks.getCachedProviders.mockResolvedValue([]);
    tauriMocks.codexAccountSwitch.mockResolvedValue({});
    tauriMocks.refreshProviders.mockResolvedValue(undefined);
    tauriMocks.popupRuntimeTrace.mockResolvedValue("");
    tauriMocks.getLocaleStrings.mockResolvedValue(buildBundle({}));
    eventMocks.listen.mockResolvedValue(() => {});
  });

  it("renders all three real account rows without a tooltip title", async () => {
    const { container } = renderPopup();

    await screen.findByText("account-a");
    const rows = container.querySelectorAll(".floatbar__account-row");
    expect(rows).toHaveLength(3);
    expect(screen.getByText("account-b")).toBeDefined();
    expect(screen.getByText("a-very-long-account-identifier-that-must-stay-clamped")).toBeDefined();
    expect(container.querySelectorAll("[title]")).toHaveLength(0);
    expect(rows[2].querySelector(".floatbar__account-name")).not.toBeNull();
    expect(rows[0].textContent).toContain("到期 —");
    expect(rows[1].textContent).toContain("到期 —");
    expect(rows[2].textContent).toContain("到期 —");
    expect(rows[0].textContent).not.toContain("@example.com");
  });

  it("renders a trusted account expiry metadata value without reusing reset dates", async () => {
    tauriMocks.getCodexAccountsState.mockResolvedValue({
      accounts: [account("a", { expiresAt: "2026-08-26T00:00:00Z" }), account("b")],
      snapshots: { a: snapshot(10), b: snapshot(20) },
    });
    const { container } = render(
      <LocaleProvider>
        <CodexAccountsPopup hideEmail={false} />
      </LocaleProvider>,
    );

    await screen.findByText("account-a");
    const rows = container.querySelectorAll(".floatbar__account-row");
    expect(rows[0].textContent).toContain("到期 08.26");
    expect(rows[1].textContent).toContain("到期 —");
  });

  it("renders the three locked account expiry dates", async () => {
    tauriMocks.getCodexAccountsState.mockResolvedValue({
      accounts: [
        account("a", { expiresAt: "2026-09-24T00:00:00Z" }),
        account("b", { expiresAt: "2026-09-26T00:00:00Z" }),
        account("c", { expiresAt: "2026-09-09T00:00:00Z" }),
      ],
      snapshots: { a: snapshot(10), b: snapshot(20), c: snapshot(30) },
    });
    const { container } = render(
      <LocaleProvider>
        <CodexAccountsPopup hideEmail={false} />
      </LocaleProvider>,
    );

    await screen.findByText("account-a");
    const rows = container.querySelectorAll(".floatbar__account-row");
    expect(rows[0].textContent).toContain("到期 09.24");
    expect(rows[1].textContent).toContain("到期 09.26");
    expect(rows[2].textContent).toContain("到期 09.09");
  });

  it("renders remaining percentages from each window instead of used percentages", async () => {
    tauriMocks.getCodexAccountsState.mockResolvedValue({
      accounts: [account("a"), account("b")],
      snapshots: {
        a: snapshot(0, 67),
        b: snapshot(67, 0),
      },
    });
    const { container } = render(
      <LocaleProvider>
        <CodexAccountsPopup hideEmail={false} />
      </LocaleProvider>,
    );

    await screen.findByText("account-a");
    const rows = container.querySelectorAll(".floatbar__account-row");
    expect(rows[0].textContent).toContain("5h 100%");
    expect(rows[0].textContent).toContain("W 33%");
    expect(rows[1].textContent).toContain("5h 33%");
    expect(rows[1].textContent).toContain("W 100%");
    expect(rows[0].textContent).not.toContain("5h 0%");
    expect(rows[0].textContent).not.toContain("W 67%");
  });

  it("uses the live provider snapshot for the active account row", async () => {
    tauriMocks.getCodexAccountsState.mockResolvedValue({
      accounts: [account("a"), account("b", { source: "ambient" })],
      activeAccountId: "b",
      snapshots: { a: snapshot(10, 20), b: snapshot(20, 30) },
    });
    tauriMocks.getCachedProviders.mockResolvedValue([
      providerSnapshot(85, 72),
    ]);
    const { container } = render(
      <LocaleProvider>
        <CodexAccountsPopup hideEmail={false} />
      </LocaleProvider>,
    );

    await screen.findByText("account-b");
    const rows = container.querySelectorAll(".floatbar__account-row");
    expect(rows[1].textContent).toContain("5h 85%");
    expect(rows[1].textContent).toContain("W 72%");
    expect(rows[0].textContent).toContain("5h 90%");
    expect(rows[0].textContent).toContain("W 80%");
  });

  it("listens on the popup webview window target and reloads after an account update", async () => {
    renderPopup();
    await screen.findByText("account-a");

    expect(eventMocks.listen).toHaveBeenCalledWith(
      "codex-accounts-updated",
      expect.any(Function),
    );

    const accountUpdateCall = (eventMocks.listen.mock.calls as unknown[][]).find(
      ([event]) => event === "codex-accounts-updated",
    );
    const listener = accountUpdateCall?.[1] as (() => void) | undefined;
    listener?.();
    await waitFor(() => {
      expect(tauriMocks.getCodexAccountsState).toHaveBeenCalledTimes(2);
    });
  });

  it("does not switch the active account and calls the existing switch once for another row", async () => {
    const { container } = renderPopup();
    await screen.findByText("account-a");

    const rows = container.querySelectorAll<HTMLButtonElement>(".floatbar__account-row");
    fireEvent.click(rows[0]);
    expect(tauriMocks.codexAccountSwitch).not.toHaveBeenCalled();

    fireEvent.click(rows[1]);
    await waitFor(() => {
      expect(tauriMocks.codexAccountSwitch).toHaveBeenCalledTimes(1);
    });
    expect(tauriMocks.codexAccountSwitch).toHaveBeenCalledWith("b");
    expect(tauriMocks.refreshProviders).not.toHaveBeenCalled();
  });
});
