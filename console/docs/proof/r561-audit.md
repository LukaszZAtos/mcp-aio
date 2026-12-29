# R561 audit proof — next lazy route stores, coldStartMs decision, memory baseline log, trend rows CSV, anchor alert filter/export, forecast reset, per-method thresholds

Date: 28 December 2026. Base: `main` at `07cc6530` (R560). Version unchanged: 0.1.75. No `npm publish`, tags, force push or version bump. `coldStartMs` stays 950 ms.

## Scope delivered

1. **`coldStartMs` decision and memory measurement stability** — limit stays **950 ms**. R561 rule: lower to 850 ms only when at least 5 CI profile artifacts after R560 exist and the reserve is clear. R560 produced **4** startup-profile artifacts (`8d3bfebb` run `52323662244`, `9f368443` run `52325633909`, `359e52de` run `52330226784`, `07cc6530` run `52334310418`); the rule required 5, so **1 profile artifact was missing**. Reference: final R560 gate `coldStartMs` 738.93 ms (limit 950), `rssAfterStartMb` 114.68 MB (limit 218), `rssAfter100CallsMb` 163.14 MB (limit 270); rolling comparison `windowCount=5`, `totalDeltaMs=-11`, `modulesDeltaMs=-11`, `warnings=none`. Memory measurement: `rssAfterGcVsStartPct` keeps the 20% numeric limit and the R560 120 MB GC baseline floor (`baseline = max(start, 120 MB)`); R561 records `baselineMb` and `rawActual` in `MemoryThresholdCheck` and prints them in the gate log: `PASS memory rssAfterGcVsStartPct=<pct> (limit 20, baseline=max(start,floor)=120MB, rawVsStart=<pct>%)`. All other limits (450 MB, 15%, 218 MB, 270 MB) are unchanged. The memory-load test verifies the log format and source guards; CI verifies the actual run.
2. **Next lazy route-only stores** — `server.ts` now loads `InferenceLatencyMonitorStore` (`latency-monitor-*.mjs`), `FleetCoordinatorStore` (`fleet-coordinator-*.mjs`), `ModelBenchmarkStore` + `renderLeaderboardMarkdown` (`model-benchmark-*.mjs`) and `ResumableRunStore` (`resumable-run-*.mjs`) dynamically on first route use through `createLazyServiceProxy` / cached import helper. Tool registration is unchanged; routes remain awaited. `tests/r561-lazy-stores.test.ts` exercises each endpoint and source guards.
   - Local `bench-server --startup-profile --runs=5`, Node v24.22.1: before (`07cc6530` build): total median 598 ms (min 586, max 809), `modules` 495 ms (472–667), `init` 30 ms, `routes` 23 ms, process CPU 755 ms. After R561 build: total 433 ms (388–452), `modules` 362 ms (322–385), `init` 21 ms, `routes` 16 ms, CPU 545 ms. Four async chunks exist in `dist-server/`.
3. **Optional trend CSV rows variant** — `GET /api/mcp/headers/metrics?format=csv&mode=methods` accepts `trendFormat=column` (default) or `trendFormat=rows`; invalid values return 400 `invalid-header-trend-format`. `rows` replaces the JSON `trend` column with `bucket_start`, `trend_requests`, `trend_mismatches`, one row per method/bucket with stats repeated (methods without buckets get one empty-bucket row); same RFC 4180 quoting and formula guard (`'` prefix). Time filters build rows from buckets inside range. Covered by `tests/r561-trend-rows.test.ts`.
4. **Anchor alert filter/export and forecast reset** — config audit `GET /api/config-audit` accepts exact `action` for listing and CSV/JSONL/XLSX exports; config audit CSV gains the formula guard. Audit panel adds `data-audit-alert-filter` (reloads `category=other&action=anchor_mismatch_alert`, rows expose `data-config-audit-entry`) and `data-audit-alert-export` CSV download. Costs forecast filter adds `data-forecast-history-reset`, which resets scope/name/From/To/preset and removes `mcp-aio.forecastHistoryFilter.v1`; default state is not persisted. Covered by `tests/r561-audit-alerts-filter.test.ts` and the extended `tests/r560-forecast-30d-persistence.test.ts`.
5. **Per-method anchor/header mismatch alert threshold config** — `PUT /api/mcp/headers/config` accepts `methodAlertThresholds` (`Record<method, 0..100 | null>`; `null` removes), persisted in runtime settings and audited at `mcp-headers.method-alert-threshold`. `GET` returns the map; metrics JSON returns `methodAlertThresholds`, `byMethod[].alertThresholdPct`, and `alert.methodAlerts` (with `override`); `alert.active` and the log-only suggestion include method alerts only for methods with a configured override, even below the global threshold; invalid values 400 `invalid-method-alert-threshold`, unsafe method keys rejected 400. Header panel adds `data-header-method-thresholds` with `data-header-method-threshold="<method>"` inputs and save buttons. Covered by `tests/r561-method-threshold.test.ts`.

## Regression tests

Five new files in `scripts/test-plan.mjs` (145 planned commands, `tests/test-plan.test.ts` updated from 140):

- `tests/r561-lazy-stores.test.ts` — dynamic import source guards and first-use endpoints for latency monitor, fleet coordinator, model benchmark (JSON + markdown) and resumable runs.
- `tests/r561-trend-rows.test.ts` — `trendFormat=rows` bucket rows, RFC 4180 quoting, formula guard source check, invalid parameter 400, empty filter header.
- `tests/r561-audit-alerts-filter.test.ts` — action filter listing, filtered CSV, Chromium filter toggle/rows and export download.
- `tests/r561-method-threshold.test.ts` — per-method override alert below global threshold, audit entry, null removal, invalid values and UI source guard.
- `tests/r561-memory-floor.test.ts` — 120 MB floor, 20% limit unchanged, gate log contains `baseline=max(start,floor)=120MB` and `rawVsStart=...%` in a real `--samples=1` run.

Extended `tests/r560-forecast-30d-persistence.test.ts` with reset button clearing localStorage and restoring defaults across reload.

## Gates and verification

- `npx tsc --noEmit` (console): pass. `npm run typecheck` (root): pass.
- `npx tsx scripts/i18n-build.mts --check`: pass — 8856 keys (2627 hand-written, 6229 extracted), de/es/uk/fr 8856/8856, 0 gaps.
- `npm run i18n:gate`: pass — 137 UI files + server files, 109 allowlisted texts, 4 allowlisted paths.
- `npm run security:scan`: pass (exit 0; documented intentional `workflow_runs` exemption).
- `npm run check:facts`: pass — 0.1.75 with 398 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles (github main).
- `node agent-env-mcp-server/scripts/verify-docs.mjs`: pass — every link/anchor/number matches the registry.
- Component budgets: pass — `call-health` 138 849 ≤ 139 799 B, `reflections` 144 820 ≤ 150 363 B; per-route JS gzip budgets 53/53 pass (default overview 130 880 B of 333 587 B).
- `npm run build:server`: pass (async chunks `latency-monitor-*.mjs`, `fleet-coordinator-*.mjs`, `model-benchmark-*.mjs`, `resumable-run-*.mjs` emitted).
- Root `npm run build`: pass (PL gallery start 77.6 kB of 150 kB, theme switch 74.6 kB of 250 kB, lazy set 66 files 1605.4 kB of 1800 kB).
- `node scripts/build-id.mjs --write`: `91eef0f3d83bfe69` written; root build refreshed.
- `npm run check:screenshots`: pass — 6 localized screenshots match page languages, hashes and console UI history (`72689b3a510e`).
- `npm run verify:generated`: pass — 22/22 artifacts fresh.
- Full `npm test`: pass — 145 commands in 869 s, exit 0 (after the per-method override fix `55ac2da9`).
- CI run `52346511137` on `eeb49628` failed in shard 4/4 only on the new `r561-memory-floor` log regex (it expected `120MB` literally while CI start RSS pushed the baseline above 120 MB). Fix commit `10639bb4` accepts any numeric baseline in the log regex while still asserting the 120 MB floor in source and the log shape. Full local `npm test` had already passed 145 commands in 869 s before that test-only fix.
- Final CI run `52348200488` on `10639bb4`: success. Memory gate log: `PASS memory rssAfterGcVsStartPct=17.37 (limit 20, baseline=max(start,floor)=120MB, rawVsStart=20.51%)`, `rssAfter100Mb` 164.63 MB ≤ 450, `growthFinalVs100Pct` 4.15% ≤ 15. This is the intended stabilization: raw ratio 20.51% would have failed the old unfloored check; the 120 MB baseline floor keeps 17.37% with the same 20% limit and prints both numbers.
- Final startup and memory gate run `52348200427` on `10639bb4`: success. `coldStartMs` 446.71 ms ≤ 950 ms; `rssAfterStartMb` 116.51 MB ≤ 218 MB; `rssAfter100CallsMb` 164.10 MB ≤ 270 MB.
- Final rolling comparison: `STARTUP_PROFILE_COMPARE status=ok previousRun=52346511124 currentRun=52348200427 windowCount=5 totalDeltaMs=-176 modulesDeltaMs=-137 initDeltaMs=-10 routesDeltaMs=-13 windowModulesMedianMs=460 windowModulesStdevMs=56.4 warnings=none`. The lazy route-store gain is visible in the CI profile as well.

## Commits

- `72689b3a` feat(console): R561 lazy route stores, trend rows, alert filter/export, forecast reset, per-method thresholds (includes tests, i18n, docs, CHANGELOG, site point and this proof)
- `11268be8` chore(site): refresh build id for R561
- `55ac2da9` fix(console): R561 apply per-method alert thresholds only for configured overrides (keeps the R555 global-threshold behaviour unchanged)
- `eeb49628` docs: record R561 gate results and full test run
- `10639bb4` test(console): R561 accept any baseline value in memory gate log regex
- final proof/CI results commit: record final CI, startup gate, rolling comparison and memory floor log

## Blockers and R562 candidates

- No hard blockers. `coldStartMs` stays 950 ms; R560 produced 4/5 required profile artifacts (1 missing), R561 adds a new artifact for R562.
- R562 candidates: decide `coldStartMs` from 5 R560 profile artifacts; lazy-load more route-only work (auto-update manager where safe, consolidated routes verification); per-method threshold clear button and per-method max mismatch count; saved filter presets in Costs; CSV trend rows for time-bucketed compliance export; memory gate multi-run trend in CI log.
