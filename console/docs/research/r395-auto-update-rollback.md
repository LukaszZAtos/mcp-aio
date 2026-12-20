# R395 research — automatic rollback after a post-switch failure

**Date:** 2026-12-20
**Repo state:** `main` on `33fd65f9`, rebased onto `85cfc4e0`, console `0.1.75`
(unchanged by this round), edition with 88 suites and 6 languages. No release signing key, site, deploy
workflow, console UI or RAG change. No version bump, publish, tag or force push.

## The hole after R382

R382 verified the archive and signed manifest, built the new version, tested
`GET /api/health` on a temporary port, swapped the `current` symlink and asked
for a restart. `bin/entrypoint.mjs` rolled back a pending version that exited
before boot. That left one case open: a build that **passes the pre-switch health
check, takes the `current` switch, and then breaks in real use** — for example
it answers `/api/health` but a real MCP tool call fails. Nobody had to fix that
by hand only because no automatic check covered it.

## What changed

| Item | Change |
| --- | --- |
| Post-switch watch | After `pointCurrentTo(sha)` and the `pendingSha` state write, `AutoUpdateManager` starts the new build on a free loopback port with a separate temporary `AGENT_ENV_HOME` and a temporary `mcp:call` token. It requires `/api/health` `{"ok":true}` and one real `tools/call` for `task_list` through `/mcp` within a short window (default 10 s). |
| Automatic rollback | If the watch fails, `current` is atomically restored to `previousSha`, the previous build is restarted through the existing restart handler, and one line is saved/logged: `watch failed: <detail>; rolled back to <previous>; old version kept`. No secret and no stack trace. |
| No retry loop | The failed SHA is saved as `failedSha` with `failedAttempts: 3`, so the next check returns `attempt_limit_reached` without download, build or restart until GitHub advertises another SHA. |
| Manual commands | `mcp-aio update --status` prints `current version`, `previous version`, `last attempt result` and `why`. `mcp-aio update --rollback` atomically switches `current` to the last good build (`previousSha`, else `lastSuccessSha`), marks the version it leaves as not retried, and writes `state.json` through a temp file and `rename`. Both work through `bin/entrypoint.mjs` and the bundled stdio CLI (`console/agent-env-mcp-server/src/update-cli.ts`). |
| R382 guarantees kept | Manifest signature checked before build and before switch; transfer size/interrupt checks; old build kept on every refusal; atomic `state.json`; no new environment variable; release signing registry untouched (D3 still open). |

## Why watch before the restart

The watch runs while `current` already points at the new build. `AutoUpdateManager`
does the watch in the same process and only then calls the restart handler for
the new build. On a failed watch the catch block restores the link, saves the
rollback state first, logs the one plain line, and calls the restart handler
with the previous version directory. In Docker that produces exit code 75 and
`bin/entrypoint.mjs` starts the restored `current` (the previous build); in
direct mode the existing handler spawns the previous build. `entrypoint.mjs`
still rolls back a pending version that exits before boot.

## Dry run

Script: `console/scripts/r382-auto-update-dry-run.mts` (extended, not replaced).
Run: `cd console && npx tsx scripts/r382-auto-update-dry-run.mts`.

The existing five R382 scenarios stay. Run 6 adds a signed new build E whose
loopback server answers `/api/health` with `{"ok":true}` but returns a JSON-RPC
error for `task_list` on `/mcp`. The run uses the real verifier, real tar,
real state/symlink writes, and real child processes for the pre-switch health
check and the post-switch health + tool-call watch; only `npm` and restart are
stubbed. Observed result: `rollback`, `current` stays on A, previous build A is
restarted (restart count 2), one line `watch failed: tool call task_list failed:
task_list failed after switch; rolled back to 5ccfd4…; old version kept`, and a
follow-up check for E returns `attempt_limit_reached` with no new build or
restart. Full output: `console/docs/proof/r395-auto-update-rollback.md`.

## Still open

- Production release signing key and published manifest (D3) are an owner
  decision and are unchanged. Without them the HTTPS + archive + watch path is
  used as in R382.
- The watch checks `/api/health` and `task_list`; deeper feature-specific
  failures after more time still rely on the operator or the next update.
- `mcp-aio update --rollback` switches `current` and state; a separately
  running server process picks the rollback up on its next restart.
