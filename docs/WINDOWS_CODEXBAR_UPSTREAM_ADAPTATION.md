# Win-CodexBar Upstream Adaptation Runbook

This runbook adapts the local Windows port to changes in the canonical upstream
repository without replacing the locked local behavior.

## Read-only intake

```powershell
cd C:\tools\Win-CodexBar
git fetch --prune upstream
git show -s --format='%H %ad %s' --date=iso upstream/main
git tag --sort=-v:refname | Select-Object -First 5
git log --oneline LOCAL_BASE_COMMIT..upstream/main
```

Record the upstream tag/release/HEAD first. Do not merge or rebase the working
baseline during intake.

## Controlled adaptation

1. Create an adaptation branch from the locked local commit: `git switch -c
   codex/upstream-adapt-YYYYMMDD`.
2. Compare the upstream change with the local source and classify each hunk as
   safe, additive, or conflict.
3. Treat these as high-risk locked surfaces requiring explicit review:
   native Popup window creation/hit-testing/transparency, Popup and FloatBar
   data/event bridges, authentication/account snapshots, provider refresh, the
   network indicator, and the pre-init single-instance guard.
4. Preserve local account/runtime storage. Never copy `auth.json`, cookies,
   tokens, snapshots, managed homes, or logs into the branch.
5. Run source tests and checks. For UI changes, rebuild a fresh desktop binary
   and perform the real Windows visual/manual proof required by `AGENTS.md`.
6. Require human approval before any production install. An upstream release is
   not permission to merge, build, or install it.

## Verification gate

```powershell
git diff --check
pnpm --dir apps/desktop-tauri test
pnpm --dir apps/desktop-tauri exec tsc --noEmit
cargo fmt --all -- --check
cargo check --manifest-path apps/desktop-tauri/src-tauri/Cargo.toml
```

If source code changes, use the formal production command in the baseline
record. Compare the new binary SHA256 and re-check the single-instance and
Popup behavior before installation.

## Stop and rollback

Stop on authentication, snapshot, native-window, provider-refresh, or
single-instance conflicts. Keep the locked branch installed and report the
conflict. Rollback is a rebuild from the last approved commit; do not reset
destructively and do not delete runtime state.
