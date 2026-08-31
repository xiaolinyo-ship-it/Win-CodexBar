# Win-CodexBar Windows Custom Baseline

This record locks the local Windows customization as of 2026-08-30 in
`Asia/Shanghai (UTC+08:00)`. It is a source and recovery record, not a runtime
configuration export.

## Identity and storage boundary

- `LOCAL_SOURCE`: `C:\tools\Win-CodexBar`
- `INSTALL_PATH`: `C:\Users\xiaolin\AppData\Local\Programs\CodexBar\codexbar.exe`
- `RUNTIME_CORE`: `C:\Users\xiaolin\AppData\Roaming\CodexBar`
- `INSTALL_SHA256`: `65167B955129AEB1A5DBBA3555FEFD29AA4E87575A9348B903E317EC591C459B`
- `RUNNING_PID_AT_LOCK`: `19396`; parent process: `explorer.exe`
- `LOCAL_BASE_TAG`: `v0.55.0`
- `LOCAL_BASE_COMMIT`: `bdf0773f66c60810886037cfe5f160e0a9fa4fe7`
- `UPSTREAM_REPOSITORY`: `https://github.com/steipete/CodexBar.git`
- `ORIGIN_REPOSITORY`: `https://github.com/xiaolinyo-ship-it/Win-CodexBar.git`
- `SOURCE_FORK_REPOSITORY`: `https://github.com/nesszer/Win-CodexBar.git`
- `UPSTREAM_HEAD_AT_AUDIT`: `efb952e0bf5f92e639959de549952ec73a88b9e9`
- `UPSTREAM_LATEST_RELEASE_AT_AUDIT`: `v0.56.1`

The checkout is a shallow local port baseline. The local base tag resolves to
the Windows v0.55.0 port commit; no automatic merge or rebase with upstream is
implied by this record. The `upstream` remote is read-only for comparison.

Runtime accounts, authentication, snapshots, settings, managed homes, and
diagnostic logs remain local. They are never committed, uploaded, or used as
source artifacts.

## Locked behavior

| Area | Locked behavior | Main source files |
| --- | --- | --- |
| Native Popup | Independent Tauri native window; 324 px; opacity 0.8; vertical offset -12 px; layered outer transparency; 5h/W tracks both reserve space for 100% | `apps/desktop-tauri/src-tauri/src/floatbar/window.rs`, `apps/desktop-tauri/src/floatbar/CodexAccountsPopupWindow.tsx`, `apps/desktop-tauri/src/floatbar/FloatBar.css` |
| Account data | Popup and FloatBar consume the active account snapshot through `codex-accounts-updated`; expiry dates stay account-scoped | `apps/desktop-tauri/src-tauri/src/commands/codex_accounts.rs`, `apps/desktop-tauri/src-tauri/src/events.rs`, `apps/desktop-tauri/src/floatbar/FloatBar.tsx` |
| Account switching | Popup selection uses the existing account-switch/restart path; credentials are not embedded in UI or logs | `apps/desktop-tauri/src/components/CodexAccountsPopup.tsx`, `apps/desktop-tauri/src/lib/tauri.ts` |
| Network indicator | 7 px soft white breathing point; red for slow/error; green when any account is at 100%; reduced-motion is honored | `apps/desktop-tauri/src/floatbar/FloatBar.tsx`, `apps/desktop-tauri/src/floatbar/FloatBar.css` |
| Startup | CodexBar is independent of Codex and has a pre-initialization Windows named mutex plus Tauri single-instance handoff; `menubar` cannot create a second resident instance | `apps/desktop-tauri/src-tauri/src/single_instance.rs`, `apps/desktop-tauri/src-tauri/src/main.rs` |
| Permissions | Popup label is present in the default capability set so its event listener can register | `apps/desktop-tauri/src-tauri/capabilities/default.json` |

The complete current customization is represented by the local commits after
`v0.55.0` plus the source changes included in the lock commit. The commits are
small, chronological changes covering the account popup, layout, expiry data,
active snapshot unification, popup transparency, status point, and single
instance startup guard. Use `git log --oneline LOCAL_BASE_COMMIT..HEAD` for the
exact immutable list.

## Build and installation rule

Only the formal Tauri production build may be installed:

```powershell
cd apps/desktop-tauri
pnpm install --frozen-lockfile
cd ../..
pnpm --dir apps/desktop-tauri run tauri:build
```

Do not install a raw `cargo build --release` desktop artifact; it can retain a
development URL and produce the known localhost:1420 blank window.

## Evidence and acceptance boundary

- Focused Popup/FloatBar tests and the prior full-suite evidence are retained
  in Git history; this lock requires a fresh targeted test pass before commit.
- `git diff --check`, TypeScript (`tsc --noEmit`), Rust formatting/checks, and
  targeted frontend/Rust tests are the source-level gates.
- A production binary hash is an installation identity, not visual proof.
  Human confirmation remains required for Popup geometry, transparent outer
  canvas, status-point appearance, and FloatBar visibility.
- Known high-risk adaptation files are the native window builder, Popup/FloatBar
  components and CSS, account command/event bridge, provider refresh path, and
  single-instance startup guard.

## Recovery

1. Stop the installed CodexBar instance normally.
2. Check out this lock commit or a later explicitly approved adaptation branch.
3. Rebuild only with the formal Tauri command above.
4. Verify the resulting SHA256 before installing.
5. Keep `C:\Users\xiaolin\AppData\Roaming\CodexBar` untouched unless a separate,
   explicitly authorized runtime recovery task says otherwise.

Rollback means selecting a known-good committed source and rebuilding; it does
not mean deleting runtime state or restoring credentials from a repository.

## Local-only and cleanup policy

Regenerable `target`, `apps/desktop-tauri/dist`, and
`apps/desktop-tauri/node_modules` are local build caches and are not source.
Completed trace files with the exact `codexbar-popup-runtime-trace-` prefix may
be removed only after source commit/push and process verification. Unknown Temp
files, managed homes, `accounts.json`, `snapshots.json`, auth backups, settings,
geometry, and all credentials are preserved. No runtime core file belongs in
GitHub.

## Upstream status

The read-only `upstream` remote points to the original author repository. The
scheduled/manual workflow at
`.github/workflows/upstream-update-check.yml` records the latest release/tag/
HEAD as an artifact and maintains one review issue when a new upstream state is
observed. It never merges, builds, installs, or overwrites this customization.
