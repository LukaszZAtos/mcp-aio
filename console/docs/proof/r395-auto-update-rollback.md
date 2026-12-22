# R395 proof — automatic auto-update rollback and manual update commands

**Date:** 2026-12-20
**Repo:** `LukaszZAtos/mcp-aio`, `main` at `33fd65f9` before this round, rebased
onto `85cfc4e0` (console `0.1.75`, unchanged by this round; 387 tools in 52
groups, 88 suites, 6 languages). No version bump, publish, tag, force push, release-key change, site
change, deploy workflow change, console UI change or RAG change.
**CI:** recorded after the push and the manual `ci.yml` dispatch (see the final
line of this file).

## What changed

- `console/src/server/auto-update.ts`: after the `current` switch and the
  `pendingSha` state write, `AutoUpdateManager` watches the new build for a
  short window (default 10 s): `GET /api/health` with `{"ok":true}` and one real
  `task_list` MCP tool call over `/mcp` with a temporary `mcp:call` token. On
  failure it restores `current` to `previousSha`, restarts the previous build
  through the existing restart handler, logs and saves one line, and records
  `failedSha` with `failedAttempts: 3` so the SHA is not retried in a loop.
- `console/agent-env-mcp-server/src/update-cli.ts` plus wiring in
  `console/agent-env-mcp-server/src/index.ts` and `console/bin/entrypoint.mjs`:
  `mcp-aio update --status` (current version, previous version, last attempt
  result and why) and `mcp-aio update --rollback` (back to the last good build
  with atomic symlink and state writes).
- `console/tests/restart-continuity.test.ts`: post-switch watch rollback/no-retry
  case, restart of the previous build, and `--status` / `--rollback` cases
  (suite count stays 88).
- `console/scripts/r382-auto-update-dry-run.mts`: sixth run added. Existing
  R382 guarantees stay: manifest verified before build and before switch,
  download size/interruption checks, old build kept on refusal, atomic
  `state.json`, no new environment variable.
- Docs: `README.md`, `console/docs/auto-update.md`,
  `console/docs/operator-runbook.md` section 48, `console/CHANGELOG.md`,
  `console/docs/research/r395-auto-update-rollback.md`.

## How the rollback decides

1. The pre-switch checks (download, manifest, build, temporary-port health)
   still run first. A failure there refuses before switching `current` and ends
   with `...; old version kept`.
2. After `current` points at the new build and `pendingSha` is saved, the watch
   runs on the new build: health check plus one real `task_list` tool call.
3. If either the health check or the tool call fails, the result is `rollback`:
   `current` is restored to `previousSha`, the previous build is restarted, the
   reason is one line `watch failed: <detail>; rolled back to <sha>; old version
   kept`, and `state.json` keeps `failedSha` with `failedAttempts: 3`.
4. The next check for that same SHA returns `attempt_limit_reached` before any
   download, build or restart. A different SHA starts fresh.
5. If the watch passes, the normal restart onto the new build runs and the
   update is recorded as `success`.

## Sixth dry run (R395)

Command:

```text
cd console && npx tsx scripts/r382-auto-update-dry-run.mts
```

Setup is the R382 loopback script: one `AutoUpdateManager` with `env: {}`
(defaults: enabled, 12 h, `main`), loopback server serving commit JSON, real
`.tgz`, signed manifests from `agent-env-mcp-server/scripts/release-manifest.mjs`,
real tar extraction and verifier, real state/symlink writes, real child
processes for `/api/health` and the post-switch `task_list` tool call, and only
`npm` build commands and the restart call stubbed. A test Ed25519 key is the
trust anchor (production registry still empty, D3).

Sixth run entry from the script output:

```json
{
  "label": "6 tool call fails after switch rolls back",
  "advertisedSha": "78a90375aa752b160bab6248a29e64db45447554",
  "lastResult": "rollback",
  "reason": "watch failed: tool call task_list failed: task_list failed after switch; rolled back to 5ccfd4312d5d995550c1793454c88ee6ec6ae42f; old version kept",
  "currentSha": "5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
  "link": "versions/5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
  "nextCheckAt": "2026-12-23T12:00:00.000Z",
  "buildsRun": 3,
  "restarts": 2,
  "log": [
    "[auto-update] watch failed: tool call task_list failed: task_list failed after switch; rolled back to 5ccfd4312d5d995550c1793454c88ee6ec6ae42f; old version kept"
  ],
  "notRetried": {
    "lastResult": "failure",
    "reason": "attempt_limit_reached",
    "currentSha": "5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
    "failedSha": "78a90375aa752b160bab6248a29e64db45447554",
    "failedAttempts": 3,
    "link": "versions/5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
    "buildsRun": 3,
    "restarts": 2
  }
}
```

What the sixth run shows:

- Build E answered `/api/health` (so the pre-switch health check passed and the
  switch happened), but its `/mcp` `task_list` call returned a JSON-RPC error.
- The result is `rollback`, `current` is back at `versions/5ccfd4…` (build A),
  and the previous build was restarted (`restarts` went from 1 to 2).
- `state.json` records `failedSha: 78a903…` and `failedAttempts: 3`.
- A follow-up check while the same E SHA was still advertised returned
  `attempt_limit_reached`; `buildsRun` stayed 3 and `restarts` stayed 2, so the
  failed version was not retried or rebuilt.
- The run helper also asserted complete JSON in `state.json`, no `.tmp` file
  left behind, and no stack trace in state/logs.

Summary of all six runs:

| Run | Result | Old build | Build / restart |
| --- | --- | --- | --- |
| 1 newer build updates | pass, `success` | replaced by A | 1 build, 1 restart |
| 2 nothing new does nothing | pass, `idle` / `up_to_date` | A stays | 0 new builds, 0 new restarts |
| 3 bad signature refuses | pass, refused `MANIFEST_SIGNATURE_INVALID` | A stays | 0 new builds, 0 new restarts |
| 4 half-downloaded file refuses | pass, refused incomplete download | A stays | 0 new builds, 0 new restarts |
| 5 health check fails | pass, refused `health failed: ...; old version kept` | A stays | builds ran for D, 0 new restarts |
| 6 tool call fails after switch | pass, `watch failed: ...; rolled back to A; old version kept` | A restored and restarted | builds ran for E, previous restarted; retry blocked |

## Checks observed locally

| Check | Result |
| --- | --- |
| `cd console && npm run lint` | pass (`tsc --noEmit`) |
| `cd console && npx tsx tests/restart-continuity.test.ts` | pass (`RESTART CONTINUITY SUITE PASSED`) |
| `cd console && npx tsx scripts/r382-auto-update-dry-run.mts` | pass, six runs as above |
| `cd console && npm run build` | pass |
| `cd console && npm run i18n:gate` | pass, 0 gaps (no settings text added) |
| `cd console && npm run security:scan` | pass, report refreshed |
| `cd console && npm run verify:generated` | pass |
| `npm run check:facts` (repo root) | pass |
| `cd agent-env-mcp-server && npm run verify:docs` | pass |
| `cd console && npm test` | pass, exit 0, all 88 suites |

## CI result

Commit `d3b0925c611485001a7fde43ac899d17a83d4048` on `main`:

- Push run: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50642403731
- Manual `ci.yml` dispatch run: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50642427921
- Check-runs on `d3b0925c`: **51 completed, 49 success, 2 failure**. The two
  failures are `Page against the repository` and `Deploy production site`
  (expected on the missing deploy credential). All other checks passed,
  including Node 20/22/24, Operator console, Real Chromium, Site release sync,
  Console container image, Console widths, Dependency and surface scan.
