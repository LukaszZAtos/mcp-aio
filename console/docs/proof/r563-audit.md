# R563 audit proof — 850 ms window re-check, lazy watchdog/browser route helpers, tool/client compliance trend rows, saved preset rename/reorder, memory trend decision

Date: 28 December 2026. Base: `main` at `cfd5e978` (R562). Version unchanged: 0.1.75. No `npm publish`, tags, force push or version bump.

## 1. Window re-evaluation after the first CI profiles at the 850 ms limit: keep 850 ms

Latest five CI startup-gate profile medians (rolling window `windowCount=5` after the R562 final docs run):

| Gate run | Commit | coldStartMs median | Under 850 limit |
| --- | --- | ---: | --- |
| `52346511124` | `eeb49628` | 728.76 ms | no (R561, limit 950) |
| `52348200427` | `10639bb4` | 446.71 ms | no (R561, limit 950) |
| `52349948000` | `b5c88ad2` | 566.13 ms | no (R561, limit 950) |
| `52360212178` | `7f90d3f0` | 451.77 ms | yes (first gate run at 850 ms) |
| `52362210281` | `cfd5e978` | 668.81 ms | yes (R562 final, 850 ms) |

Window median 566.13 ms, max 728.76 ms, min 446.71 ms. Decision: **stays 850 ms**. The two runs under the 850 limit passed at 451.77 ms and 668.81 ms, but the window maximum is still 728.76 ms (a pre-850 profile): lowering to 800 ms would leave only 71.24 ms (9.8%) over the worst observed median, below the ~11% headroom used when R562 set 850 ms (766.79 ms max -> 850 ms), and the five values span 282 ms. No further cut without more profiles at 850 ms. Reference final R562 gate: `coldStartMs` 451.77 ms (limit 850), RSS start 114.78 MB, RSS after 100 calls 160.25 MB.

## 2. Next lazy route-only helpers: auto-update watchdog fragments and browser helpers

- `auto-update.ts` now dynamically imports `auto-update-watchdog-*.mjs` (`auto-update-watchdog.ts`: `probeTaskList`, `probeServingBuild`, `defaultPostSwitchWatch`) only when the watchdog or post-switch watch runs; the manager chunk no longer carries HTTP/tool-call probe helpers.
- `consolidated-routes.ts` dynamically imports `consolidated-browser-routes-*.mjs` (`consolidated-browser-routes.ts`, visual baselines/diff/devtools routes) only when `extendedBrowserEnabled()` is on; `registerConsolidatedRoutes` is now async, awaited in `server.ts`.
- `server.ts` loads `browserInfo` from `engine-*.mjs` inside the browser-info route instead of statically.
- Local `bench-server --startup-profile --runs=5` (Node v24.22.1, shared VM): before R562 build total median 486 ms (427–526), `modules` 405 ms (340–412), `init` 26 ms, `routes` 21 ms, CPU 626 ms; after R563 build total 416 ms (391–511), `modules` 346 ms (319–436), `init` 21 ms, `routes` 17 ms, CPU 530 ms. `dist-server/` contains `auto-update-watchdog-*.mjs`, `consolidated-browser-routes-*.mjs` and `engine-*.mjs`; `tests/r562-lazy-modules.test.ts` calls the lazy update, workflows, verification and browser-baseline routes with source guards.

## 3. Compliance trend rows for tools and clients

`headerCompatibilityMetrics` now keeps bounded per-minute `toolBuckets` and `clientBuckets` (20,000 keys cap, oldest 5,000 dropped) next to `methodBuckets`. Metrics JSON adds `byTool[].trend` and `clients[].trend`; with `format=csv&trendFormat=rows` the compliance export emits `scope=trend_tool` rows (each bucket per `key` = tool) and `scope=trend_client` rows (each bucket per `key` = client) in addition to `scope=trend` method rows, keeping the same `bucket_start`, `trend_requests`, `trend_mismatches` columns, RFC 4180 quoting and formula protection. `from`/`to` filter all three trend scopes by minute range. Extended `tests/r561-trend-rows.test.ts` checks tool/client trend rows, bucket sums, bucket timestamps and empty future range.

## 4. Saved forecast preset rename and reorder

`TokenBudgetEditor.tsx` adds inline rename input/button (`data-forecast-preset-rename-input`, `data-forecast-preset-rename`) and move up/down buttons (`data-forecast-preset-up`, `data-forecast-preset-down`, disabled at the ends). Rename trims to 1–60 characters and rejects duplicate names case-insensitively; reorder swaps with the neighbor; both persist the same `mcp-aio.forecastHistoryPresets.v1` array. Extended `tests/r560-forecast-30d-persistence.test.ts` in Chromium saves two presets, moves the second up/down, renames the first, applies the renamed preset, reloads and deletes both.

## 5. Gate summary memory trend acceptance

`memory-load.mts` prints after `MEMORY_TREND`:
`MEMORY_TREND_DECISION accepted=true|false status=PASS|FAIL metric=rssAfterGcVsStartPct flooredPct=... rawPct=... flooredDirection=... rawDirection=... limit=20 baselineFloorMb=120 reason=floored-check-pass|memory-check-failed`.
The acceptance rule is the floored GC/start check result (20% limit, 120 MB baseline floor, numeric limits unchanged). `memory-report.mts` adds `Memory trend: accepted|rejected` to the rendered section. Extended `tests/r561-memory-floor.test.ts` runs `--samples=1` and checks both lines.

## Tests (146 planned commands)

Plan count unchanged (146); no new file. Extended: `tests/r562-lazy-modules.test.ts`, `tests/r561-trend-rows.test.ts`, `tests/r560-forecast-30d-persistence.test.ts`, `tests/r561-memory-floor.test.ts`. `tests/restart-continuity.test.ts` was re-run locally for the watchdog split (pass).

## Gates and verification

- `npx tsc --noEmit` (console): pass. `npm run typecheck` (root): pass.
- `npx tsx scripts/i18n-build.mts --check`: pass — 8877 keys (2648 hand-written, 6229 extracted), de/es/uk/fr 8877/8877, 0 gaps.
- `npm run i18n:gate`: pass — 137 UI files + server files, 109 allowlisted texts, 4 allowlisted paths (auto-update watchdog diagnostics covered by the auto-update allowlist path).
- `npm run security:scan`: pass (exit 0; documented intentional `workflow_runs` exemption).
- `npm run check:facts`: pass — 0.1.75 with 397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles (github main).
- `node agent-env-mcp-server/scripts/verify-docs.mjs`: pass — every link/anchor/number matches the registry.
- Component budgets: pass — `call-health` 138 841 ≤ 139 799 B, `reflections` 144 814 ≤ 150 363 B; per-route JS gzip budgets 53/53 pass (default overview 130 875 B of 333 587 B).
- `npm run build:server`: pass (async chunks `auto-update-watchdog-*.mjs`, `consolidated-browser-routes-*.mjs`, `engine-*.mjs` emitted).
- Root `npm run build`: pass (PL gallery start 77.6 kB of 150 kB, theme switch 74.6 kB of 250 kB, lazy set 66 files 1605.4 kB of 1800 kB; `verify:generated` 22/22 fresh).
- `node scripts/build-id.mjs --write`: `a7d9230d30039503` written; root build refreshed.
- `npm run check:screenshots`: pass — 6 localized screenshots match page languages, hashes and console UI history (`76f1c2481965`).
- Full `npm test`: pass — 146 commands in 876 s, exit 0.
- CI run `52371866066` on `7af70805`: success. Memory load pass: `rssAfterGcVsStartPct=16.12` (limit 20, baseline 120 MB floor, raw 20.32%), `rssAfter100Mb` 162.29 MB ≤ 450, `growthFinalVs100Pct` 5.12% ≤ 15. CI log: `MEMORY_TREND metric=rssAfterGcVsStartPct samples=5 first=16.55 last=16.11 direction=down values=16.55,16.35,15.95,16.12,16.11 rawValues=20.77,20.03,20.42,20.31,20.32 rawDirection=down baselineFloorMb=120` and `MEMORY_TREND_DECISION accepted=true status=PASS metric=rssAfterGcVsStartPct flooredPct=16.12 rawPct=20.32 flooredDirection=down rawDirection=down limit=20 baselineFloorMb=120 reason=floored-check-pass`.
- Startup and memory gate run `52371866204` on `7af70805`: success under 850 ms. `coldStartMs` 478.12 ms (limit 850, 372 ms headroom); `rssAfterStartMb` 116.21 MB ≤ 218 MB; `rssAfter100CallsMb` 161.71 MB ≤ 270 MB.
- Rolling comparison: `STARTUP_PROFILE_COMPARE status=ok previousRun=52362210281 currentRun=52371866204 windowCount=5 totalDeltaMs=-48 modulesDeltaMs=-51 initDeltaMs=-6 routesDeltaMs=0 windowModulesMedianMs=368 windowModulesStdevMs=65.1 warnings=none`.

## Commits

- `76f1c248` feat(console): R563 lazy watchdog/browser helpers, tool/client compliance trend rows, preset rename/reorder, memory trend decision (includes tests, i18n, docs, CHANGELOG, site point and this proof)
- `13964505` chore(site): refresh build id for R563
- `7af70805` docs: record R563 gate results and full test run
- final proof/CI results commit: record final CI run, gate under 850 ms, rolling comparison and memory trend decision

## Blockers and R564 candidates

- No hard blockers. `coldStartMs` stays 850 ms pending more profiles under that limit.
- R564 candidates: re-check window after R563 profile artifacts; lazy-load more route-only helpers (graph/search and health reports used only by UI routes); compliance trend rows option for tools/clients time totals; saved preset import/export; memory trend decision detail in startup gate summary.
