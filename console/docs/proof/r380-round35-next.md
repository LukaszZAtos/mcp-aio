# R380 — next round-35 task (upstream store replica visibility guard)

**Task number:** **T122** (research row T122 / R369; requested delivery number R380).

**Date:** 2026-12-20
**Repo:** `LukaszZAtos/mcp-aio`, `main`
**Task shipped:** **T122** (research row `T122 / R369`; delivered as R380 per this request) — cross-replica upstream store visibility guard.
**Why this task:** T122 is the next task in the round-35 recommended order after T121; it checks that a second store instance sees persisted writes without a restart, and it needs no owner decision.

## 1. What was done

- `console/tests/restart-continuity.test.ts`: added `runFederationUpstreamReplicaTests()` in the existing suite. Two `UpstreamStore` instances share one home. The test checks:
  - instance B sees instance A's create, auth metadata update, disable and delete on its next operation without a restart;
  - a concurrent delete by A wins while B holds a probe in flight: B's probe rejects with `Upstream changed`, and a reopened store sees no record (no resurrection);
  - the 10-record cap applies across both instances and an eleventh record is refused;
  - the canary secret value is absent from disk and from B's `list()` / `publicCatalog()` responses; the env-var name and auth metadata are present;
  - the store file version stays 1.
- `console/agent-env-mcp-server/src/federation/store.ts`: clarified the header comment only. R361 already made every store operation re-read the persisted file, so the runtime behavior for T122 was already in place. R380 closes the gap with a guard test and the explicit contract comment.

**Research entry:** added `console/docs/research/r380-upstream-store-replica-guard.md`.

**Unchanged:** version `0.1.73`, tool names and count `382/52`, thresholds, prefix hashes, workflow files, gates and all 88 suites. No new suite file, no new MCP tool, route or dependency. JSON schema version 1, the 10-record cap, atomic writes and the shared lock stay unchanged. Untracked local directories were left untouched.

## 2. Gates and test evidence

All commands were run locally on the tree based on `b46a3471`. Before push, `main` advanced twice (to `af292f61`, then `47f6121a`); our commit rebased cleanly except for the generated security scan report, which was regenerated on the final rebased tree. On that final tree, `lint`, `tests/restart-continuity.test.ts`, `verify:generated`, `verify:docs`, `check:facts`, `context-cost-ci --recorded`, `security:scan` and `i18n:gate` passed; the full `npm test` below passed on `b46a3471`, and CI runs it on the final tree.

| Gate | Result | Evidence |
| --- | --- | --- |
| `npx tsx tests/restart-continuity.test.ts` | PASS | `PASS federation replica visibility: instance B sees create/update/disable/delete without restart, concurrent delete wins, 10-record cap and no secret on disk or responses`; `RESTART CONTINUITY SUITE PASSED`; exit 0 |
| `npm test` | PASS | exit 0; 88 suites (no suite added) |
| `npm run lint` | PASS | `tsc --noEmit`; exit 0 |
| `npm run build` | PASS | client and server build; exit 0 |
| `npm run i18n:gate` | PASS | hardcoded gate OK; exit 0 |
| `npm run security:scan` | PASS | `high=0 medium=106 files=368 packages=394 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`; exit 0 (final tree) |
| `npm run verify:generated` | PASS | `PASS verify:generated: 7/7 artifacts fresh`; exit 0 (ran after `security:scan`) |
| `npx tsx scripts/context-cost-ci.mts --recorded` | PASS | `PASS context-cost CI (recorded)`; exit 0 |
| `npm run check:facts` | PASS | `facts match: 0.1.73 with 397 tools in 53 groups, 88 test suites, 7 client profiles`; exit 0 |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS (final tree) | exit 0; every link, anchor and number matches the registry. Earlier on base `b46a3471` it failed only in `console/docs/proof/r377-site-release-sync.md` (a cited console overview image path was missing and a stale tool-count claim was wrong); another chat fixed that file during the rebase and R380 did not edit it. |
| `npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | PASS | rssAfter100Mb=131.22 (limit 450), growthFinalVs100Pct=5.17 (limit 15), rssAfterGcVsStartPct=16.19 (limit 20); exit 0 |
| `npx tsx scripts/bench-server.mts --startup-gate --no-write --json` | PASS | coldStartMs=358.76 (limit 675), rssAfterStartMb=103.11 (limit 218), rssAfter100CallsMb=132.66 (limit 270); exit 0 |
| `git diff --check` | PASS | clean; exit 0 |

Note: `security:scan` updated the tracked `console/docs/proof-security/dependency-scan.md` line count (187526 → 187528, source files 368). No threshold or limit changed.

## 3. Proposal / left open

No owner-decision task was encountered, so no owner-decision item was skipped or left as a proposal. T123–T128 remain the later round-35 tasks.

## 4. Final CI after push

**Commit:** `519349da` (`R380 T122 guard cross-replica upstream store visibility`), pushed to `main` at 2026-12-20 10:29 UTC.

- **CI push run `50613509962`:** **failure** — 21 jobs total, 20 success, 1 failure. The failure is `Operator console` in the end-to-end suite: `console/tests/self-improvement.test.ts` reports an unused i18n catalog entry `inference.probeConfigurationChanged`. That entry is from recent inference commits on `main`, not from R380. The same job log shows R380 passing: `PASS federation replica visibility: ...` and `RESTART CONTINUITY SUITE PASSED`. URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50613509962
- **Other push workflows:** Server startup and memory gate `50613510002` success; Distribution `50613510011` success; Lighthouse `50613509983` success.
- **Known blocked check-runs:** `Page against the repository` and `Deploy production site` failed in the Site version workflow `50613510028`. They wait on the deploy credential and were not touched.
- **Check-runs for `519349da`:** 28 total — 25 success, 3 failures (`Operator console`, `Page against the repository`, `Deploy production site`).
- No duplicate CI run was dispatched; the push run started on its own.
- **This proof update** is committed with `[skip ci]`.
