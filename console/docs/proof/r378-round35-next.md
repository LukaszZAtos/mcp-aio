# R378 — next round-35 task (real-listen upstream reprobe guard)

**Task number:** **T121** (research row T121 / R368; requested delivery number R378).

**Date:** 2026-12-20
**Repo:** `LukaszZAtos/mcp-aio`, `main`
**Task shipped:** **T121** (research row `T121 / R368`; delivered as R378 per this request) — real-listen upstream reprobe wiring and guard.
**Why this task:** T121 is the next task in the round-35 recommended order after T120; it closes the R361 gap where `reprobeEnabled` after `listen` was not exercised through a real listen, and it needs no owner decision.

## 1. What was done

- `console/server.ts`: extracted `listenWithUpstreamReprobe(server, port, host, upstreams, onListening?)` and switched `startServer` to use it. The real listen callback calls `upstreams.reprobeEnabled()` in the background, so health responses never wait for the probe. The helper is exported for the real-listen test.
- `console/tests/restart-continuity.test.ts`: added `runFederationUpstreamListenReprobeTests()` with two enabled fake upstreams (one stable, one changed digest) and one disabled fake upstream. The test uses the real `createMcpAioApp`, a real HTTP server and the exported listen helper with injected DNS resolver and transport (no network).
- The test checks:
  - creating the app and calling store start makes 0 probes;
  - after the real listen, one background probe starts for each enabled record and both are held on `tools/list`;
  - `/api/health` returns 200 `{ ok: true }` while both probes are still held;
  - the disabled record is skipped and gets no transport call;
  - after release, the stable record keeps the same pin and resolved names (`docs__lookup`);
  - the changed record stays `degraded` with the old pin, `failure: digest_drift`, and a new pending digest;
  - the store file version stays 1 and no extra probe starts per enabled record.

**Research entry:** added `console/docs/research/r378-upstream-reprobe-listen.md`.

**Unchanged:** version `0.1.73`, tool names and count `382/52`, thresholds, prefix hashes, workflow files, gates and all 88 suites. No new suite file, no new MCP tool, endpoint or dependency. The store file version 1 and 10-record cap stay unchanged. Untracked local directories were left untouched.

## 2. Gates and test evidence

All commands were run locally on the tree based on `107ad515` (after a required `git pull --rebase origin main`). Before push, `main` advanced to `c147f504`; our commit rebased cleanly except for the generated security scan report, which was regenerated on the rebased tree. A final rebase onto `7ccf89a9` added only CI commits. On the rebased code tree, `lint`, `build`, `tests/restart-continuity.test.ts`, `verify:generated`, `verify:docs`, `check:facts`, `context-cost-ci --recorded`, `security:scan`, memory load and startup gate were rerun and passed; the full `npm test` below passed on `107ad515`, and CI ran it on the final tree.

| Gate | Result | Evidence |
| --- | --- | --- |
| `npx tsx tests/restart-continuity.test.ts` | PASS | `PASS federation listen reprobe: health answers while probes are held, one probe per enabled record, disabled skipped, same pin/names and drift degraded`; `RESTART CONTINUITY SUITE PASSED`; exit 0 |
| `npm run lint` | PASS | `tsc --noEmit`; exit 0 |
| `npm test` | PASS | exit 0; 88 suites (no suite added) |
| `npm run build` | PASS | vite build + `build:server`; exit 0 |
| `npm run i18n:gate` | PASS | hardcoded gate OK; exit 0 |
| `npm run verify:generated` | PASS | `PASS verify:generated: 6/6 artifacts fresh`; exit 0 (ran after `security:scan`) |
| `npm run security:scan` | PASS | `high=0 medium=106 files=367 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`; exit 0 |
| `npx tsx scripts/context-cost-ci.mts --recorded` | PASS | `PASS context-cost CI (recorded)`; exit 0 |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS | links, anchors, numbers and unpublished-version checks OK; exit 0 |
| `npm run check:facts` | PASS | `facts match: 0.1.73 with 382 tools in 52 groups, 88 test suites, 7 client profiles`; exit 0 |
| `npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | PASS | rssAfter100Mb=132.75 (limit 450), growthFinalVs100Pct=4.10 (limit 15), rssAfterGcVsStartPct=15.97 (limit 20); exit 0 (final tree) |
| `npx tsx scripts/bench-server.mts --startup-gate --no-write --json` | PASS | coldStartMs=372.14 (limit 675), rssAfterStartMb=103.07 (limit 218), rssAfter100CallsMb=132.40 (limit 270); exit 0 (final tree) |

Note: `security:scan` updated the tracked `console/docs/proof-security/dependency-scan.md` line count for the combined tree (now 187218 lines). `verify:generated` was rerun after that scan and passed 6/6. No threshold or limit changed.

## 3. Proposal / left open

No owner-decision task was encountered, so no owner-decision item was skipped or left as a proposal. T122–T128 remain the later round-35 tasks.

## 4. Final CI after push

**Commit:** `1f2e2417` (`R378 T121 cover real-listen upstream reprobe`), pushed to `main` at 2026-12-20 09:51 UTC.

- **CI push run `50609863200`:** **success** — all 20 jobs passed (Node 20, Node 22, Node 24, Operator console, Console widths, Real Chromium, Real Docker, Packed tarball and the other jobs). URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50609863200
- **Other push workflows:** Server startup and memory gate `50609863195` success; Distribution `50609863285` success; Lighthouse `50609863228` success.
- **Known blocked check-runs:** `Page against the repository` and `Deploy production site` failed in the Site version workflow `50609863215`. They wait on the deploy credential and were not touched.
- **Check-runs for `1f2e2417`:** 27 total — 25 success, 2 failures (`Page against the repository`, `Deploy production site`).
- A duplicate hand-dispatched CI run `50609900643` was cancelled after the push run appeared.
- **This proof update** is committed with `[skip ci]`.
