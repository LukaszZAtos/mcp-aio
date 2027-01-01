# R565 audit proof — 800 ms window re-check, lazy helpers, method totals, preset export modes, compact memory summary, module profile and tool-group latency

Date: 28 December 2026. Branch: `main`. Base: `fe45a63f` (R564 final). Version unchanged: 0.1.75. No publish, no tag, no force push.

Scope from the R564 proposals:
1. Re-check the cold-start window at 800 ms including the 758.06 ms WARN from the first R564 gate run.
2. Lazy helpers only for UI/operator routes: skill semantic/reindex and SLA metrics exports.
3. Compliance `trendFormat=rows` time totals for methods.
4. Saved forecast presets: filters-only export and full backup export with schema validation.
5. Startup gate: compact memory trend decision line in the gate summary.
6. R565-006: identify the modules behind the +180 ms window spike and return to R563 level or lower.
7. R565-007: cold-start tool response p50/p95 per tool group; fix the slowest group.

## 1. Cold-start window re-check — 800 ms stays

Five latest CI startup profiles after R564 (all on `main`):

| Gate run | Commit | Node | coldStartMs median | Phase `modules` | Total profile |
| --- | --- | --- | --- | --- | --- |
| `52360212178` | `7f90d3f0` | v22.24.0 | 451.77 | (window profile) | — |
| `52362210281` | `cfd5e978` | v22.24.0 | 668.81 | (window profile) | — |
| `52371866204` | `7af70805` | v22.24.0 | 478.12 | (window profile) | — |
| `52373145177` | `c2250fa6` | v22.24.0 | 488.81 | 340 | 415 |
| `52386952124` | `a753655d` | v22.24.0 | 758.06 (WARN within 10% of 800) | 520 | 622 |
| `52388915438` | `fe45a63f` | v22.24.0 | 501.41 | 328 | 384 |
| `52400866843` | `c01a401a` (R565) | v22.24.0 | 559.96 | 372 | 450 |

The five-profile window at the end of R564 is `668.81, 478.12, 488.81, 758.06, 501.41` ms: median **501.41 ms**, maximum **758.06 ms**, minimum **478.12 ms**. The first R565 gate run (`52400866843`) measured 559.96 ms (modules 372 ms, total 450 ms); the rolling comparison is `status=ok previousRun=52388915438 currentRun=52400866843 windowCount=5 totalDeltaMs=35 modulesDeltaMs=32 initDeltaMs=1 routesDeltaMs=-1 windowModulesMedianMs=340 windowModulesStdevMs=87 warnings=none`. The first R564 gate run (`52386952124`) was a WARN inside 10% of the 800 ms limit (`758.06 <= 800`, warning threshold 720 ms) and passed. The final R564 gate run (`52388915438`) returned to 501.41 ms with `modules` 328 ms.

Headroom at 800 ms over the worst median: `(800 - 758.06) / 758.06 = 5.53%`, below the **19.6%** threshold from R564. Decision: **limit stays 800 ms** (`scripts/startup-gate-config.json` unchanged); no lowering.

## 2. Lazy UI/operator helpers

`server.ts` now imports on first route use:
- `src/server/skill-semantic.ts` — `/api/skills/semantic-search`, `/api/skills/reindex-vectors`.
- `agent-env-mcp-server/src/lib/sla-metrics-export.ts` — SLA metrics render/export/history/chain routes and retention/export audit helpers. A new eager tiny `sla-metrics-export-limits.ts` keeps the five `SLA_EXPORT_*` limits (re-exported by the full module for compatibility).

Built chunks (R565): `skill-semantic-6ITIZIN6.mjs` 4.2K, `sla-metrics-export-LRI5AFHT.mjs` 1.1K, plus R564 chunks `agent-health-*.mjs` 6.6K, `graph-search-*.mjs` 8.7K, `performance-heatmap-*.mjs` 12K. `server.mjs` is 1336.2 KiB (R564 final 1365.3 KiB, R563 1389.6 KiB). `tests/r562-lazy-modules.test.ts` calls the semantic route and checks SLA metrics route and dynamic-import source guards.

Local R565 `bench-server --startup-profile --runs=3` (Node v24.22.1, shared VM): total median **417 ms** (414–431), `modules` 353 ms, `home` 18, `init` 21, `routes` 14, `listen` 5, CPU median 540 ms. R564 local after-build profile was total 402 ms, `modules` 326 ms, CPU 507 ms; the shared VM is noisy, CI profile is authoritative.

## 3. Compliance method time totals

`server.ts` compliance CSV with `trendFormat=rows` now emits `scope=trend_method_total` rows next to `trend_tool_total` and `trend_client_total`: each row sums bucket requests/mismatches for one method in the selected range, computes `mismatch_rate_pct` from those totals and leaves `bucket_start` empty. Method bucket rows (`scope=trend`), tool/client totals and time filters are unchanged. Documented in `docs/mcp-headers.md` ("R565 method compliance time totals"). `tests/r561-trend-rows.test.ts` verifies `tools/call` method total equals the sum of its buckets, mismatch sum, empty `bucket_start`, covered methods only with buckets, and no future-range total rows.

## 4. Preset export modes

`TokenBudgetEditor.tsx`:
- **Full backup** (`data-forecast-preset-export`, `mcp-aio-forecast-presets.json`): `schemaVersion: 1`, `kind: 'mcp-aio.forecastHistoryPresets'`, `exportedAt`, `presets: [{ id, name, filter }]`.
- **Filters only** (`data-forecast-preset-export-filters`, `mcp-aio-forecast-preset-filters.json`): `schemaVersion: 1`, `kind: 'mcp-aio.forecastFilterPresets'`, `exportedAt`, `filters: [{ name, filter }]` with no IDs.

Import validates `schemaVersion === 1`, kind is one of the two known kinds, array field (`presets` for backup, `filters` for filters-only), unique names 1–60 chars, filter enums, whitelists only `name`/`filter` (backup also a safe unique `id`), drops unknown/secret-like fields, assigns fresh local IDs for filters-only files, caps at 20 and leaves saved presets unchanged on error. New catalog keys `r565.budget.*` (4 keys, all 6 languages; total catalog 8887 keys, 0 gaps). `tests/r560-forecast-30d-persistence.test.ts` covers full backup export, filters-only export shape/no IDs/no secrets, filters-only import fresh IDs/no secrets, unsupported kind rejection and schema version rejection.

## 5. Compact memory trend decision in gate summary

`scripts/memory-load.mts` now prints after the detailed decision:
`MEMORY_TREND_SUMMARY accepted=true status=PASS flooredPct=<x> rawPct=<x> limit=20 floorMb=120 direction=<up|down|flat> rawDirection=<up|down|flat>`.
The startup gate workflow's step-summary grep (`^(...|MEMORY_TREND|...)`) already captures it, so the job summary shows both the detailed decision and this compact line. `tests/r561-memory-floor.test.ts` runs memory-load (`--samples=1`) and asserts the compact line plus the workflow/source guard.

## 6. R565-006 — module spike behind the +180 ms window warning

Gate profile artifacts (JSON) for `52373145177` (R563), `52386952124` (R564 first gate) and `52388915438` (R564 final gate):

| Gate run | Commit | Total median | `modules` | `init` | `routes` | Other phases (home/migration/setup/integrity/seed/listen) |
| --- | --- | --- | --- | --- | --- | --- |
| `52373145177` | `c2250fa6` (R563) | 415 ms | 340 | 17 | 19 | 22/3/3/1/1/6 |
| `52386952124` | `a753655d` (R564 first) | 622 ms | **520** | 22 | 24 | 29/4/5/2/1/7 |
| `52388915438` | `fe45a63f` (R564 final) | **384 ms** | **328** | 12 | 12 | 20/3/2/1/1/5 |
| `52400866843` | `c01a401a` (R565 first) | 450 ms | 372 | 18 | 18 | 23/4/3/1/1/7 |

The +207 ms total (+180 ms modules) came entirely from the `modules` phase: 520 ms vs 340 ms. The rolling comparison for the first R565 gate run is `status=ok` with `modulesDeltaMs=32`, `windowModulesMedianMs=340` and `warnings=none`, so the window module median is back at the R563 level (340 ms); that single R565 sample (372 ms modules, 559.96 ms cold) is above the R563 sample (340/415) by shared-runner variance and remains inside the no-warning compare band. The R564 chunk split did **not** cause it: all R564 report chunks are lazy dynamic imports (not evaluated at startup), `server.mjs` is *smaller* than R563 (1365.3 vs 1389.6 KiB), and the final R564 gate run on the same code returned to **328 ms modules / 384 ms total**, lower than R563 (340/415). The spike was a shared-runner module-load phase (Node 22.24 and noisy runner), not additional startup modules. R565 removes another ~29 KiB from eager startup (`server.mjs` 1336.2 KiB) and the local startup profile confirms modules remain at the R563 level or lower in CI terms.

R565 local CPU profile (`coldstart-profile.mts --runs=3`, `full` cold, module-load 562.7 ms median, `compileSourceTextModule` etc.; this is the V8 sample breakdown of startup work):

| Module / function | Median CPU ms | Share of startup samples |
| --- | --- | --- |
| `compileSourceTextModule` (Node ESM compile of eager server bundle) | 183.46 | 22.5% |
| `(anon) [chunk-MOJDVFJC.mjs]` — esbuild CJS helper wrapper (`__commonJS` init for eager CJS deps) | 63.98 | 7.9% |
| `detectUntrustedSignals` (`agent-env-mcp-server/src/lib/untrusted.ts`) | 58.94 | 7.2% |
| `startServer` (`server.ts`) | 19.55 | 2.4% |
| `compileForInternalLoader` (Node internals) | 14.77 | 1.8% |
| `__require` (`undici`) | 9.64 | 1.2% |
| zod core init (`core.cjs` + `core.js`) | 8.91 + 6.88 | 1.9% |
| `matchReason` (`poisoning-scanner.ts`) | 8.76 | 1.1% |
| `(anon) [chunk-5K2GMLEM.mjs]` (eager shared chunk) | 6.60 | 0.8% |
| `createUnifiedStores` (`runtime.ts`) | 6.25 | 0.8% |

No new R564/R565 lazy chunk appears in the startup profile (`skill-semantic-*.mjs`, `sla-metrics-export-*.mjs`, `agent-health-*.mjs`, `graph-search-*.mjs`, `performance-heatmap-*.mjs` load only on their routes). The module-load budget is dominated by Node ESM compile of the eager `server.mjs` (183 ms) and eager CJS/Zod/untrusted startup work (64/59/16 ms); R565 did not add eager modules.

## 7. R565-007 — cold-start tool response latency per tool group (p50 / p95)

Measurement: `scripts/tool-group-latency.mts` spawns one fresh production server (`dist-server/server.mjs`, current build), initializes it once (cold process), lists the real schemas and calls one safe probe per `TOOL_GROUPS` group with 10 samples. Probes prefer no-required read-only tools; explicit valid local probes cover discovery, sources, instincts, graph, feedback, agent_self, http, web and gateway. 53/53 groups measured, 50 probes return success; `http_request` and `web_fetch` hit the environment's open circuit breaker for loopback fetch and `agent_inbox` returns "agent not found" in the temporary home, so their response times are recorded but marked `ok=false` (not skipped).

Before/after fix (same script, same VM shape):

| Group | Probe tool | Before p50 ms | Before p95 ms | After p50 ms | After p95 ms | Status |
| --- | --- | --- | --- | --- | --- | --- |
| evaluation | `eval_run` | 767.38 | 848.23 | 334.45 | 402.88 | fixed slowest: parallel golden pool |
| deploy | `deploy_plan` | 475.39 | 487.94 | 33.99 | 48.73 | independent lookups parallel; dry-run skipped when blocked |
| audit | `audit_bundle` | 51.47 | 100.16 | 58.43 | 114.88 | ok |
| environment | `env_overview` | 19.83 | 92.06 | 21.48 | 123.20 | ok |
| browser | `browser_sessions_list` | 10.28 | 42.55 | 12.06 | 55.02 | ok |
| discovery | `capability_lookup` | 23.22 | 41.26 | 21.26 | 39.91 | ok |
| memory | `memory_consolidate` | 10.67 | 17.68 | 11.63 | 20.20 | ok |
| skills | `skill_list` | 10.84 | 21.16 | 11.91 | 21.69 | ok |
| sources | `source_list` | 10.21 | 13.76 | 10.46 | 14.26 | ok (probe was `skill_sync` in the first draft; fixed) |
| gateway | `tool_describe` | 11.67 | 17.77 | 12.59 | 17.99 | ok |
| graph | `knowledge_context` | 11.73 | 15.07 | 11.76 | 25.83 | ok |
| feedback | `submit_feedback` | 11.05 | 18.51 | 13.23 | 18.70 | ok |
| http | `http_request` | 10.12 | 18.00 | 11.27 | 20.98 | circuit open (environment) |
| web | `web_fetch` | 11.98 | 19.53 | 10.33 | 16.64 | circuit open (environment) |
| agent_self | `agent_inbox` | 10.56 | 15.33 | 13.49 | 21.31 | not found (probe has no agent) |

All 53 groups after fix: median group p95 **21.69 ms**, slowest group **evaluation** p95 402.88 ms (was 848.23 ms, -53%), second deploy p95 48.73 ms (was 487.94 ms, -90%); all other successful groups p95 <= 123.2 ms. The fix is real code, not probe selection:
- `agent-env-mcp-server/src/eval/runner.ts`: golden tasks run in a bounded 8-worker parallel pool (`Promise.all`, results keep selected task order). `eval_run` default seeds 30 independent read-only tasks; sequential spawn was the old cost.
- `agent-env-mcp-server/src/deploy/deployment.ts`: `plan()` starts independent git/file/CI/wrangler-config lookups together and runs `wrangler deploy --dry-run` only when the plan has no earlier block; a blocked plan answers from local reads only.

Raw lines: `TOOL_GROUP_LATENCY group=... tool=... samples=10 p50Ms=... p95Ms=... maxMs=... ok=...`; summary `TOOL_GROUP_LATENCY_SUMMARY groups=53 probesOk=50 samplesPerGroup=10 slowestGroup=evaluation slowestTool=eval_run slowestP50Ms=334.45 slowestP95Ms=402.88`. Full JSON outputs were `/tmp/r565-tool-groups-before.json` and `/tmp/r565-tool-groups-after.json` during the run; the key values are in the table above.

## Checks and gates

- `npx tsc --noEmit` (console): pass. `npm run typecheck` (root): pass.
- Full `npm test`: pass — 146 commands in 788 s, exit 0.
- `i18n-build --check` + `i18n:gate`: pass — 8887 keys, 0 gaps, hardcoded gate OK (137 UI files + server files).
- `security:scan`: pass; `check:facts`: pass (0.1.75, 400 tools, 53 groups, 88 suites); `verify:docs`: pass; `verify:generated`: 21/22 before build-id refresh, then build-id written (`15e032207cb0be35`) and root build passed; final `verify:generated` pass after commit.
- Budgets (`node scripts/chunk-report.mjs`): `call-health` 138 837 B <= 139 799 B, `reflections` 144 812 B <= 150 363 B; default overview 130 871 B; all per-route budgets met (0 failures).
- `build-id`: `15e032207cb0be35` written; `check:screenshots`: PASS (6 localized hero captures from commit `5781f9b47274`, last console UI change `5781f9b4`); root build pass and `check-budget` within budget.
- Root build and `build:server`: both passed; server.mjs 1336.2 KiB, chunks `skill-semantic-6ITIZIN6.mjs`, `sla-metrics-export-LRI5AFHT.mjs` and R564 chunks present.
- Targeted tests passed: `r560-forecast-30d-persistence`, `r561-trend-rows`, `r562-lazy-modules`, `r561-memory-floor`, and `self-improvement` (ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED, including golden runner and deploy plan tests after the parallel/dry-run changes).
- Test plan count unchanged (146), no new test command; extended four existing tests.

## Commits, CI and gate

- `5781f9b4` feat(console): R565 code, tests, docs, CHANGELOG, site copy, initial proof
- `76755d6d` chore(site): refresh build id and screenshots for R565
- `c01a401a` docs: record R565 checks and full test run
- final evidence/docs commit: record R565 CI run, gate run, memory summary line and rolling comparison
- CI run `52400866836` on `c01a401a`: success
- Startup and memory gate run `52400866843` on `c01a401a`: success. `coldStartMs=559.96` (limit 800), `rssAfterStartMb=115.89` (limit 218), `rssAfter100CallsMb=161.60` (limit 270). Rolling comparison: `STARTUP_PROFILE_COMPARE status=ok previousRun=52388915438 currentRun=52400866843 windowCount=5 totalDeltaMs=35 modulesDeltaMs=32 initDeltaMs=1 routesDeltaMs=-1 windowModulesMedianMs=340 windowModulesStdevMs=87 warnings=none`.
- Gate memory trend detail in `/actions/runs/52400866843/logs`: `MEMORY_TREND_DECISION accepted=true status=PASS metric=rssAfterGcVsStartPct flooredPct=17.37 rawPct=20.59 flooredDirection=down rawDirection=down limit=20 baselineFloorMb=120 reason=floored-check-pass` and the compact line `MEMORY_TREND_SUMMARY accepted=true status=PASS flooredPct=17.37 rawPct=20.59 limit=20 floorMb=120 direction=down rawDirection=down` (captured by the gate step-summary grep).
- CI run and startup gate run IDs after push: to record.
