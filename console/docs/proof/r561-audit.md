# R561 audit proof — next lazy route stores, coldStartMs decision, memory baseline log, trend rows CSV, anchor alert filter/export, forecast reset, per-method thresholds

Date: 28 December 2026. Base: `main` at `07cc6530` (R560). Version unchanged: 0.1.75. No `npm publish`, tags, force push or version bump. `coldStartMs` stays 950 ms.

## Scope delivered

1. **`coldStartMs` decision and memory measurement stability** — limit stays **950 ms**. R561 rule: lower to 850 ms only when at least 5 CI profile artifacts after R560 exist and the reserve is clear. R560 produced **4** startup-profile artifacts (`8d3bfebb` run `52323662244`, `9f368443` run `52325633909`, `359e52de` run `52330226784`, `07cc6530` run `52334310418`); the rule required 5, so **1 profile artifact was missing**. Reference: final R560 gate `coldStartMs` 738.93 ms (limit 950), `rssAfterStartMb` 114.68 MB (limit 218), `rssAfter100CallsMb` 163.14 MB (limit 270); rolling comparison `windowCount=5`, `totalDeltaMs=-11`, `modulesDeltaMs=-11`, `warnings=none`. Memory measurement: `rssAfterGcVsStartPct` keeps the 20% numeric limit and the R560 120 MB GC baseline floor (`baseline = max(start, 120 MB)`); R561 records `baselineMb` and `rawActual` in `MemoryThresholdCheck` and prints them in the gate log: `PASS memory rssAfterGcVsStartPct=<pct> (limit 20, baseline=max(start,floor)=120MB, rawVsStart=<pct>%)`. All other limits (450 MB, 15%, 218 MB, 270 MB) are unchanged. The memory-load test verifies the log format and source guards; CI verifies the actual run.
2. **Next lazy route-only stores** — `server.ts` now loads `InferenceLatencyMonitorStore` (`latency-monitor-*.mjs`), `FleetCoordinatorStore` (`fleet-coordinator-*.mjs`), `ModelBenchmarkStore` + `renderLeaderboardMarkdown` (`model-benchmark-*.mjs`) and `ResumableRunStore` (`resumable-run-*.mjs`) dynamically on first route use through `createLazyServiceProxy` / cached import helper. Tool registration is unchanged; routes remain awaited. `tests/r561-lazy-stores.test.ts` exercises each endpoint and source guards.
   - Local `bench-server --startup-profile --runs=5`, Node v24.22.1: before (`07cc6530` build): total median 598 ms (min 586, max 809), `modules` 495 ms (472–667), `init` 30 ms, `routes` 23 ms, process CPU 755 ms. After R561 build: total 433 ms (388–452), `modules` 362 ms (322–385), `init` 21 ms, `routes` 16 ms, CPU 545 ms. Four async chunks exist in `dist-server/`.
3. **Optional trend CSV rows variant** — `GET /api/mcp/headers/metrics?format=csv&mode=methods` accepts `trendFormat=column` (default) or `trendFormat=rows`; invalid values return 400 `invalid-header-trend-format`. `rows` replaces the JSON `trend` column with `bucket_start`, `trend_requests`, `trend_mismatches`, one row per method/bucket with stats repeated (methods without buckets get one empty-bucket row); same RFC 4180 quoting and formula guard (`'` prefix). Time filters build rows from buckets inside range. Covered by `tests/r561-trend-rows.test.ts`.
4. **Anchor alert filter/export and forecast reset** — config audit `GET /api/config-audit` accepts exact `action` for listing and CSV/JSONL/XLSX exports; config audit CSV gains the formula guard. Audit panel adds `data-audit-alert-filter` (reloads `category=other&action=anchor_mismatch_alert`, rows expose `data-config-audit-entry`) and `data-audit-alert-export` CSV download. Costs forecast filter adds `data-forecast-history-reset`, which resets scope/name/From/To/preset and removes `mcp-aio.forecastHistoryFilter.v1`; default state is not persisted. Covered by `tests/r561-audit-alerts-filter.test.ts` and the extended `tests/r560-forecast-30d-persistence.test.ts`.
5. **Per-method anchor/header mismatch alert threshold config** — `PUT /api/mcp/headers/config` accepts `methodAlertThresholds` (`Record<method, 0..100 | null>`; `null` removes), persisted in runtime settings and audited at `mcp-headers.method-alert-threshold`. `GET` returns the map; metrics JSON returns `methodAlertThresholds`, `byMethod[].alertThresholdPct`, and `alert.methodAlerts` (with `override`); `alert.active` and the log-only suggestion include method alerts even below the global threshold; invalid values 400 `invalid-method-alert-threshold`, unsafe method keys rejected 400. Header panel adds `data-header-method-thresholds` with `data-header-method-threshold="<method>"` inputs and save buttons. Covered by `tests/r561-method-threshold.test.ts`.

## Regression tests

Five new files in `scripts/test-plan.mjs` (145 planned commands, `tests/test-plan.test.ts` updated from 140):

- `tests/r561-lazy-stores.test.ts` — dynamic import source guards and first-use endpoints for latency monitor, fleet coordinator, model benchmark (JSON + markdown) and resumable runs.
- `tests/r561-trend-rows.test.ts` — `trendFormat=rows` bucket rows, RFC 4180 quoting, formula guard source check, invalid parameter 400, empty filter header.
- `tests/r561-audit-alerts-filter.test.ts` — action filter listing, filtered CSV, Chromium filter toggle/rows and export download.
- `tests/r561-method-threshold.test.ts` — per-method override alert below global threshold, audit entry, null removal, invalid values and UI source guard.
- `tests/r561-memory-floor.test.ts` — 120 MB floor, 20% limit unchanged, gate log contains `baseline=max(start,floor)=120MB` and `rawVsStart=...%` in a real `--samples=1` run.

Extended `tests/r560-forecast-30d-persistence.test.ts` with reset button clearing localStorage and restoring defaults across reload.

## Gates and verification

- `npx tsc --noEmit` (console): pass.
- `npm run typecheck` (root): to record.
- `i18n-build --check`, `i18n:gate`: to record (8856 keys, 0 gaps expected).
- `npm run security:scan`: to record.
- `npm run check:facts`: to record.
- `verify-docs`: to record.
- Budgets: to record (`call-health` ≤ 139 799 B, `reflections` ≤ 150 363 B).
- `build:server`, root build, `build-id`, `check:screenshots`, `verify:generated`: to record.
- Full `npm test` (145 planned commands): to record.
- CI, startup gate and rolling comparison: to record.

## Commits

- R561 code/tests/i18n/docs/site/proof commit: to record
- hero/build-id/build chore: to record
- evidence/docs commits: to record

## Blockers and R562 candidates

- No hard blockers. `coldStartMs` stays 950 ms; R560 produced 4/5 required profile artifacts (1 missing), R561 adds a new artifact for R562.
- R562 candidates: decide `coldStartMs` from 5 R560 profile artifacts; lazy-load more route-only work (auto-update manager where safe, consolidated routes verification); per-method threshold clear button and per-method max mismatch count; saved filter presets in Costs; CSV trend rows for time-bucketed compliance export; memory gate multi-run trend in CI log.
