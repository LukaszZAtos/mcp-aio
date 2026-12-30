# R559 audit proof — lazy route managers, rolling startup profile window, forecast time presets, anchor verify UI, coldStartMs decision

Date: 28 December 2026. Base: `main` at `44d23a5c` (R558). Version unchanged: 0.1.75. No `npm publish`, tags, force push or version bump.

## Scope delivered

1. **Lazy route managers** — `createLazyServiceProxy` in `agent-env-mcp-server/src/runtime.ts` (cached dynamic import, awaited method proxy, optional `skipWhenUnloaded`). `AgentEfficiencyHubStore` loads on first efficiency route/tool and initialises inside the import; `BatchRunnerManager`, `CollaborationRunnerManager` and `TrainingSessionStore` are dynamic imports in `server.ts` created on first route use. Synchronous call sites now await (`efficiencyHub.getOverviewReport`, `getHypothesis` in notebook and optimization journal, `batchRunner.getActiveBatchesCount`, `collabRunner.notifyApprovalDecided`); `batchRunner.stopAll()` returns without loading when never initialised. Build emits separate async chunks (`agent-efficiency-hub-*.mjs` ~50 KB, `batch-runner-*.mjs` ~14 KB, `collab-runner-*.mjs` ~15 KB, `training-sessions-*.mjs` ~16 KB); `server.mjs` is ~1.53 MB.
2. **Rolling startup profile window** — `scripts/compare-startup-profile.mts` accepts repeated `--history <file>` or `--previous <file>` locally and `--window-size=N` (default 5; workflow passes 5). In `--github` mode it lists main-branch `startup-profile-<runId>` artifacts, excludes the current run, downloads up to N newest profiles and extracts their JSON. For `total`/`modules`/`init`/`routes` it returns window median, sample standard deviation, min and max plus per-run entries in JSON (`window.mediansMs`, `window.stdevMs`, `window.minMs`, `window.maxMs`, `window.runs`); deltas compare current against the rolling median. Warning thresholds stay 80/25/25/120 ms and still exit 0 with a warning annotation. Workflow uploads both `startup-profile.json` and `startup-profile-compare.json`, and prints the comparison table and `STARTUP_PROFILE_COMPARE` (with `windowCount`, `windowModulesMedianMs`, `windowModulesStdevMs`) to the job summary.
3. **`coldStartMs` decision** — limit stays **950 ms**. R558 CI data: cold gate medians 730.80 ms (max sample 800.75) and 690.97 ms, CI profile totals 561 ms (modules 471/464 ms) versus R557 814.28 ms / 708 ms. R558 already gives a visible reserve, but lowering the gate needs several consecutive post-change CI comparisons in the new rolling window; R559 does not tighten the limit. Memory thresholds and `gate-integrity` stay unchanged. The rolling window from R559 runs is the input for an R560 threshold decision.
4. **Anchor chain verification UI** — `POST /api/config-audit/anchor/verify` (admin + operator role) verifies the audit JSONL hash chain, all history anchors (signature with persisted keyring, `prevAnchorHash` link, count and prefix head) and the latest `config-audit-anchor.json` signature/coverage. It returns `{ status: 'ok'|'mismatch', verified, reason, failedIndex, anchorCount, chainCount, chainValid, head, checkedAt }` and writes one audit row category `other`, action `verify_anchor`, target `config-audit.anchor` with before/after status and reason. `ConfigAuditPanel` adds `data-audit-anchor-verify`, shows `data-audit-anchor-verify-result` (`data-anchor-verify-status`, ok/mismatch text, reason and counts) and refreshes the audit list; the R558 anchor history/manifest preview stays.
5. **Forecast time presets** — `GET /api/token-budgets?format=csv&mode=forecast-history` accepts `preset=1h|24h|7d` (missing `from` = now - preset, missing `to` = now; explicit `from`/`to` override; invalid preset 400 `invalid-budget-history-time-preset`). Costs filter adds `data-forecast-history-presets` buttons `1h`/`24h`/`7d`/`all` (`data-forecast-history-preset`), fills From/To inputs, filters `ScopeForecastTrend` history points, and the export passes the computed bounds to CSV so view and CSV match.
6. **Per-method header CSV time filter** — delivered in R558 (`mode=methods` `from`/`to`, RFC 4180, formula protection, `invalid-header-metrics-time-filter`, UI date inputs); R558 regression test `r558-header-methods-time-filter.test.ts` stays in the 136-command plan and passes.

## Startup measurements (before / after lazy managers)

Local `npx tsx scripts/bench-server.mts --startup-profile --runs=5`, Node v24.22.1 on the shared VM (process-lifetime phases):

| Point | total ms | modules ms | init ms | routes ms | process CPU ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before (`44d23a5c`), median (min–max) | 368 (351–378) | 295 (286–309) | 26 (17–31) | 13 (11–15) | 473 |
| After lazy commit (`fa424d8a`) run 1, median (min–max) | 420 (412–467) | 344 (339–402) | 22 (20–23) | 15 (13–18) | 543 |
| After lazy commit (`fa424d8a`) run 2, median (min–max) | 381 (368–455) | 317 (304–388) | 18 (15–20) | 15 (14–17) | 507 |

The shared VM load makes local `modules` medians noisy (295 vs 317–344 ms) even though the four modules are now separate async chunks only loaded on first use and the eager entry is smaller; `init` dropped from 26 to 18–22 ms. Reliable cross-commit evidence comes from CI: the 136-command suite, the lazy-route API regression test, the bundle chunk evidence, and the first R559 CI rolling-window comparison against the previous R558 artifacts (recorded below).

## Regression tests

Four new files in `scripts/test-plan.mjs` (136 planned commands, `tests/test-plan.test.ts` updated):

- `tests/r559-startup-window-compare.test.ts` — 3-profile rolling median/stdev/min/max, JSON `window` fields, delta against median, window-size cap, unchanged warning thresholds and annotations, `--previous` compatibility, workflow `--window-size=5` and compare JSON upload.
- `tests/r559-forecast-presets.test.ts` — CSV `preset=1h/24h/7d` row filtering, explicit from/to override, invalid preset 400, Chromium preset buttons filling inputs, chart history point filtering (2/2/3/3), filtered CSV downloads and All time reset.
- `tests/r559-audit-anchor-verify-ui.test.ts` — API ok verification, browser ok result, tampered latest anchor file mismatch (`anchor-file-signature-invalid`), two extra audit rows with `verify_anchor` target/status/reason.
- `tests/r559-lazy-route-modules.test.ts` — source guards for dynamic imports and first-use API responses of efficiency hub, batch list/resource governor, training sessions, collaboration cancel and coordination hub.

Existing R558 compare test updated for the new rolling-window summary table row; R558 audit/forecast tests still pass.

## Gates and verification

- `npx tsc --noEmit` (console): pass.
- `npm run typecheck` (root): pass.
- `npm run i18n:gate`: pass (137 UI files + server files, 109 allowlisted texts, 4 allowlisted paths); `npx tsx scripts/i18n-build.mts --check`: 8840 keys, 0 gaps.
- `npm run security:scan`: pass.
- `npm run check:facts`: pass (0.1.75, 399 tools, 53 groups, 20 hosts).
- `node agent-env-mcp-server/scripts/verify-docs.mjs`: pass.
- Component budgets (`node scripts/chunk-report.mjs --check-budget`): pass; `call-health` 138 850 B (limit 139 799 B), `reflections` 144 820 B (limit 150 363 B), per-route JS gzip budgets 53/53 pass.
- `npm run build:server`: pass. Root `npm run build`: pass (`check-budget: within budget`). `build-id --write`: `f6309b3646f7c646`; `check:screenshots`: PASS (6 localized screenshots from `21f4ff7c25cc`); `npm run verify:generated`: PASS 22/22 artifacts fresh.
- Full `npm test` (136 planned commands): pass, `console shard passed: 136 command(s) in 934s`, exit 0 (log `/tmp/r559-npm-test.log`).
- CI on commit `00943b23`: `CI` run `52312416591` completed **success** (all jobs); `Server startup and memory gate` run `52312416733` completed **success**.
  - Startup gate on this run: `coldStartMs=700.42` (limit 950, 31 samples min 676.71, max 754.97, stdev 15.35) PASS; `rssAfterStartMb=119.46` PASS; `rssAfter100CallsMb=164.00` PASS.
  - R559 CI profile (3 runs): total median 582 ms (min 530, max 594), `modules` 475 ms (min 447, max 489), `init` 20 ms (18–22), `routes` 25 ms (21–26), `home` 25, `listen` 7; process CPU median 682 ms; Node v22.24.0.
  - First R559 rolling-window comparison: `STARTUP_PROFILE_COMPARE status=ok previousRun=52302104512 currentRun=52312416733 windowCount=3 totalDeltaMs=21 modulesDeltaMs=11 initDeltaMs=-5 routesDeltaMs=4 windowModulesMedianMs=464 windowModulesStdevMs=61 warnings=none` — the workflow downloaded the last three R558 profile artifacts (window 3), computed median 464 ms and stdev 61 ms for modules, and raised no warning because deltas are inside the unchanged 80/25/25/120 ms thresholds.
  - `coldStartMs` decision confirmed with CI evidence: R558 runs were 730.80/690.97 ms and R559 is 700.42 ms against the 950 ms limit. The reserve is visible, but this is only the first R559 rolling comparison; the limit stays 950 ms and R560 should decide on lowering after the five-profile window fills with post-R559 runs.
  - Per-method header CSV time filter (R558) and the new rolling comparison both ran in the 136-command CI suite; no failures.

## Commits

- `fa424d8a` perf(console): R559 lazy-load efficiency hub and training, collab and batch managers
- `21f4ff7c` feat(console): R559 rolling startup profile window, forecast presets, anchor chain verify UI (code, tests, docs, CHANGELOG, site 6 languages, proof)
- `7924f443` chore(site): refresh hero screenshots and build id for R559
- docs proof/evidence commit: this commit

## Blockers and R560 candidates

- No hard blockers. Shared-VM local module-load profiling stays noisy; CI rolling window is the reference.
- R560 candidates: decide on lowering `coldStartMs` from the accumulated rolling window (e.g. 850 ms if five-run median and max keep clear margin); lazy-load more route-only stores (memory fusion, trace prompt optimizer, timeline debugger); per-method trend sparkline from method buckets; anchor verify result included in manifest preview; forecast preset `30d`/custom persistence; automatic audit verify schedule with alert on mismatch.
