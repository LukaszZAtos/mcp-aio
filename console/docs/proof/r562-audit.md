# R562 audit proof — coldStartMs 850 ms, lazy auto-update/consolidated routes, saved presets, compliance trend rows, threshold clear/max mismatch counter, memory trend log

Date: 28 December 2026. Base: `main` at `b5c88ad2` (R561). Version unchanged: 0.1.75. No `npm publish`, tags, force push or version bump.

## 1. coldStartMs decision: lowered cautiously from 950 to 850 ms

Data: five latest CI startup-gate profiles across R560/R561 (rolling window `windowCount=5`, all produced by R560/R561 code):

| Gate run | Commit | coldStartMs median |
| --- | --- | ---: |
| `52330226784` | `359e52de` | 766.79 ms |
| `52334310418` | `07cc6530` | 738.93 ms |
| `52346511124` | `eeb49628` | 728.76 ms |
| `52348200427` | `10639bb4` | 446.71 ms |
| `52349948000` | `b5c88ad2` | 566.13 ms |

Window median 728.76 ms, max 766.79 ms, min 446.71 ms. R562 sets `coldStartMs` to **850 ms** in `scripts/startup-gate-config.json`: about 11% headroom over the worst observed median (766.79 ms) and 16.6% over the window median; memory limits are unchanged (218 MB after start, 270 MB after 100 calls). The next gate run records whether 850 ms holds in CI.

## 2. Lazy route-only modules: auto-update facade and consolidated route verification

- `server.ts`: `AutoUpdateManager` is type-only at the top; a lazy facade computes `autoUpdateConfig` from the tiny new `src/server/auto-update-config.ts` (`readAutoUpdateConfig`), loads `auto-update-*.mjs` only when an enabled start/boot/update route needs it, and defers the restart handler until the manager exists. Startup profile runs with `AGENT_ENV_AUTO_UPDATE=0`, so the manager module stays out of the eager chunk.
- `server.ts`: `registerConsolidatedRoutes` is not imported statically; `consolidated-routes-*.mjs` loads only when one of the extended feature flags (`AGENT_ENV_EXTENDED_BROWSER/VERIFY/WORKFLOWS/REPORTS`) is on. Inside `consolidated-routes.ts`, verification helpers (`verification-*.mjs`) and workflow catalog helpers (`professional-workflows-*.mjs`) load dynamically inside their route handlers.
- Local `bench-server --startup-profile --runs=5` (Node v24.22.1, shared VM): before R561 build total median 899 ms (745–944), `modules` 648 ms (637–834), `init` 36 ms, `routes` 34 ms, CPU 1074 ms; after R562 build total 585 ms (472–662), `modules` 482 ms (392–546), `init` 29 ms, `routes` 17 ms, CPU 729 ms. The VM is noisy; the structural check is the four emitted async chunks in `dist-server/` (`auto-update-*.mjs`, `consolidated-routes-*.mjs`, `verification-*.mjs`, `professional-workflows-*.mjs`) and `tests/r562-lazy-modules.test.ts`.

## 3. Per-method threshold clear button and optional max mismatch counter

- `HeaderMismatchSettingsPanel.tsx`: each method row has `data-header-method-threshold-clear="<method>"` (sends `methodAlertThresholds: { [method]: null }`) and optional `data-header-method-max-mismatches="<method>"` with save/clear buttons sent through `methodMaxMismatchThresholds`.
- `runtime-settings.ts`: new persisted map `mcpHeaderMethodMaxMismatchThresholds` (method keys, integers 1–10000, null removes), audited at `mcp-headers.method-max-mismatch-threshold`.
- `server.ts`: `PUT /api/mcp/headers/config` accepts `methodMaxMismatchThresholds` (400 `invalid-method-max-mismatch-threshold` for invalid values); `GET`/metrics return it; `byMethod[].alertMaxMismatches` and `alert.methodAlerts[]` carry the count limit; a method with a count override alerts when its mismatches reach the limit even below the global rate threshold. Rate/global behavior for methods without overrides is unchanged (R555 regression test passes).
- Tested in extended `tests/r561-method-threshold.test.ts`: clear override via null, max count alert, clear, invalid 0, audit entry and UI data attributes.

## 4. Trend rows in compliance CSV with time split

`GET /api/mcp/headers/metrics?format=csv&trendFormat=rows` (compliance, with or without `mode=compliance`) appends `bucket_start`, `trend_requests`, `trend_mismatches` to the 16-column compliance header and emits `scope=trend` rows per method minute bucket (`key` = method, `requests`/`mismatches` = bucket values, `mismatch_rate_pct` computed, time split from `from`/`to` or `trendMinutes`). Default compliance CSV is unchanged. `tests/r561-trend-rows.test.ts` verifies header/row widths, bucket sums, RFC 4180/formula guard and future time filter (zero trend rows).

## 5. Saved forecast presets and memory indicator trend in CI log

- Costs forecast filter: named saved presets in `localStorage` key `mcp-aio.forecastHistoryPresets.v1` (last 20): `data-forecast-preset-name`, `data-forecast-preset-save`, chips with `data-forecast-preset-apply="<name>"` and `data-forecast-preset-delete="<name>"`; applying relative presets recomputes bounds; reset does not delete saved presets; deleting the last preset clears storage. Verified in Chromium by extended `tests/r560-forecast-30d-persistence.test.ts`.
- `scripts/memory-load.mts`: after `MEMORY_SPREAD` prints `MEMORY_TREND metric=rssAfterGcVsStartPct samples=<n> first=... last=... direction=up|down|flat values=... rawValues=... rawDirection=... baselineFloorMb=120`; numeric limits stay 20%/450 MB/15% and the 120 MB baseline floor stays. Verified by `tests/r561-memory-floor.test.ts` (real `--samples=1` run).

## Tests (146 planned commands)

New `tests/r562-lazy-modules.test.ts` (source guards + lazy auto-update route + consolidated workflows catalog + verification loopback-refusal path) and extended `r561-method-threshold`, `r561-trend-rows`, `r560-forecast-30d-persistence`, `r561-memory-floor`; `scripts/test-plan.mjs` and `tests/test-plan.test.ts` updated 145 → 146.

## Gates and verification

- `npx tsc --noEmit` (console): pass. `npm run typecheck` (root): pass.
- `npx tsx scripts/i18n-build.mts --check`: pass — 8872 keys (2643 hand-written, 6229 extracted), de/es/uk/fr 8872/8872, 0 gaps.
- `npm run i18n:gate`: pass — 137 UI files + server files, 109 allowlisted texts, 4 allowlisted paths.
- `npm run security:scan`: pass (exit 0; documented intentional `workflow_runs` exemption).
- `npm run check:facts`: pass — 0.1.75 with 400 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles (github main).
- `node agent-env-mcp-server/scripts/verify-docs.mjs`: pass — every link/anchor/number matches the registry.
- Component budgets: pass — `call-health` 138 856 ≤ 139 799 B, `reflections` 144 829 ≤ 150 363 B; per-route JS gzip budgets 53/53 pass (default overview 130 891 B of 333 587 B).
- `npm run build:server`: pass (async chunks `auto-update-*.mjs`, `consolidated-routes-*.mjs`, `verification-*.mjs`, `professional-workflows-*.mjs` emitted).
- Root `npm run build`: pass (PL gallery start 77.6 kB of 150 kB, theme switch 74.6 kB of 250 kB, lazy set 66 files 1605.4 kB of 1800 kB; `verify:generated` 22/22 fresh).
- `node scripts/build-id.mjs --write`: `fd584ffdaa11ed21` written; root build refreshed.
- `npm run check:screenshots`: pass — 6 localized screenshots match page languages, hashes and console UI history (`25842c8ec014`).
- Full `npm test`: pass — 146 commands in 815 s, exit 0 (after the site-data test fixture fix `361e4720`).
- CI run `52360211819` on `7f90d3f0`: success. Memory load pass: `rssAfterGcVsStartPct` 17.37% (limit 20, baseline 120 MB floor, raw 19.58%), `rssAfter100Mb` 163.85 MB ≤ 450, `growthFinalVs100Pct` 4.88% ≤ 15. CI log trend line: `MEMORY_TREND metric=rssAfterGcVsStartPct samples=5 first=15.39 last=17.22 direction=up values=15.39,18.89,16.95,17.37,17.22 rawValues=20.17,18.89,20.57,19.58,17.22 rawDirection=down baselineFloorMb=120`.
- Startup and memory gate run `52360212178` on `7f90d3f0`: success under the new 850 ms limit. `coldStartMs` 451.77 ms (limit 850, 398 ms headroom); `rssAfterStartMb` 114.78 MB ≤ 218 MB; `rssAfter100CallsMb` 160.25 MB ≤ 270 MB.
- Rolling comparison: `STARTUP_PROFILE_COMPARE status=ok previousRun=52349948000 currentRun=52360212178 windowCount=5 totalDeltaMs=-193 modulesDeltaMs=-148 initDeltaMs=-9 routesDeltaMs=-10 windowModulesMedianMs=452 windowModulesStdevMs=68.8 warnings=none`.

## Commits

- `25842c8e` feat(console): R562 coldStartMs 850, lazy auto-update/consolidated routes, presets, compliance trend rows, threshold clear/max counter (includes tests, i18n, docs, CHANGELOG, site point and this proof)
- `71da6dc5` fix(site): read auto-update config defaults from the lightweight config module (root build generator)
- `46ffef9f` chore(site): refresh build id for R562
- `361e4720` test(console): R562 include auto-update config in site data temporary tree (first full test run failed only this generator-input fixture)
- `7f90d3f0` docs: record R562 gate results and full test run
- final proof/CI results commit: record final CI run, startup gate under 850 ms, rolling comparison and memory trend log

## Blockers and R563 candidates

- No hard blockers. `coldStartMs` is 850 ms; CI must confirm the first gate run under the new limit.
- R563 candidates: re-check window with the new 850 ms profile; lazy-load more route-only work (auto-update watchdog where safe, consolidated browser helpers); per-method max mismatch clear already added; compliance CSV trend row option for tools/clients; saved preset rename/ordering; memory trend accepted/rejected indication in gate summary.
