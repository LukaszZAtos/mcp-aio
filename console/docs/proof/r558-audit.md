# R558 audit proof — shorter module load, CI profile comparison, forecast-history UI filter, per-method CSV time filter, anchor manifest UI

Date: 28 December 2026. Base: `main` at `9649de8e` (R557). Version unchanged: 0.1.75. No `npm publish`, tags, force push or version bump. `coldStartMs` gate limit stays 950 ms.

## Scope delivered

1. **Startup module-load reduction** — three commits:
   - `f01ac1f1` precomputes the untrusted-content trigger table and skips regexes whose literal triggers are absent in `detectUntrustedSignals`, `sanitizeUntrustedText` and `textHasInjectionSignal` (`agent-env-mcp-server/src/lib/untrusted.ts`). The multilingual corpus, signals and neutralisations are unchanged.
   - `f2802790` lazy-loads `AgentCoordinationAndEnvHubStore` (about 280 KB) in `agent-env-mcp-server/src/runtime.ts` through a cached dynamic import and proxy; it initialises on first route/tool call, and the three synchronous call sites await it.
   - `4850a4d4` moves `src/server/tool-search-probe.ts` import into `/api/tool-search-probe`, taking `tools/tool-search.ts` (about 129 KB) out of the eager server shared chunk. Eager `dist-server/server.mjs` shrank from about 3.3 MB to about 3.0 MB; coordination hub is a separate ~280 KB async chunk.
   - `bench-server.mts --startup-profile` reports now include `totalMinMs`/`totalMaxMs` and `phasesMinMs`/`phasesMaxMs` beside medians.
2. **CI profile comparison** — `scripts/compare-startup-profile.mts` compares the current profile with `--previous <file>` or with the previous main-branch artifact via `--github` (GitHub API with `GITHUB_TOKEN`, `unzip -p`). It computes deltas for `modules`, `init`, `routes` and `total`, writes JSON (`--out`) and a markdown table (`--summary`), prints `STARTUP_PROFILE_COMPARE status=ok|warn|no-previous ...`, emits a GitHub warning annotation above thresholds (80 ms modules, 25 ms init/routes, 120 ms total) and exits 0. The workflow grants `actions: read`, compares after the profile step, uploads artifact `startup-profile-<runId>` (14 days, `if-no-files-found: ignore`) and keeps `STARTUP_PROFILE*` lines in the job summary.
3. **Forecast history UI filter** — `GET /api/token-budgets?format=csv&mode=forecast-history` accepts `from`/`to` (aliases `since`/`until`, ISO or epoch ms) with `scopeType`/`scopeName`; forecast at a sample still uses full history up to that sample, output rows are filtered by `at`; invalid/reversed bounds return 400 `invalid-budget-history-time-filter` and an empty range returns header only. `TokenBudgetEditor` adds `data-forecast-history-filter` with budget scope select (`key`/`group`/`model`/`tool`/all), scope name, `From`/`To` inputs and `Export forecast history CSV`; `ScopeForecastTrend` accepts the key scope and charts follow the filters, with `data-forecast-history-empty` when nothing matches. Export sends the same scope/time parameters to CSV.
4. **Per-method CSV time filter** — header compatibility metrics keep per-minute per-method buckets (capped, oldest evicted). `GET /api/mcp/headers/metrics?format=csv&mode=methods` accepts `from`/`to` (aliases `since`/`until`, ISO or epoch ms); rows aggregate methods in overlapping minute buckets with the same columns, RFC 4180 quoting and formula protection; invalid/reversed bounds return 400 `invalid-header-metrics-time-filter`. Panel adds `data-header-methods-from`/`data-header-methods-to` inputs wired into the methods CSV download.
5. **Anchor history and manifest UI** — `ConfigAuditPanel` loads `/api/config-audit/anchors` and renders `data-audit-anchor-panel` with one `data-audit-anchor-item` per signed anchor showing count, head, key id, time, full `prevAnchorHash` (`null` first) and coverage range (`data-anchor-coverage`, entries previous count + 1 to this count). `data-audit-anchor-manifest-load` fetches `/api/config-audit/anchor/manifest` and shows `data-audit-anchor-manifest-preview`: summary (anchors, chain entries), `anchorsDigest`, chain validity/head, key id, per-anchor coverage and `data-anchor-manifest-coverage` (`Manifest covers audit entries 1 to N`).

## Regression tests

Four new files registered in `scripts/test-plan.mjs` (132 planned commands, `tests/test-plan.test.ts` updated):

- `tests/r558-startup-profile-compare.test.ts` — compare script ok/warn/no-previous, JSON/summary outputs, warning thresholds and exit code, usage error, workflow upload/compare wiring, untrusted detection/neutralisation corpus and clean text.
- `tests/r558-forecast-history-ui-filter.test.ts` — forecast-history CSV scope/time filters, combined filter, validation, Chromium UI scope/time filter, empty state, chart series and filtered CSV download matching filters.
- `tests/r558-header-methods-time-filter.test.ts` — methods CSV from/to filtering, epoch ms bounds, header-only empty range, validation, formula+comma cell quoting, Chromium inputs and filtered download.
- `tests/r558-audit-anchor-manifest-ui.test.ts` — Chromium anchor history with `prevAnchorHash`, coverage ranges, manifest preview digest, chain/key and covered entries.

## Startup measurements and decision

All numbers are process-lifetime `console_startup_profile` phase medians unless marked. Local runs use Node v24.22.1 on a shared VM; CI runs use Node 22.24.0.

| Point | Runs | total ms | modules ms | init ms | routes ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| R557 baseline, local profile | 3 | 622 | 500 | 34 | 22 |
| R557 baseline, CI profile (run 52284095088) | 3 | 708 | 598 | 37 | 27 |
| Commit `f01ac1f1` (trigger table), local | 5 | 411 | 329 | 23 | 15 |
| Commit `f2802790` (lazy coordination hub), local | 5 | 372 | 302 | 18 | 13 |
| Commit `4850a4d4` (lazy probe import), local | 5 | 493 | 386 | 34 | 19 |
| Final working tree, local | 5 | 367 (min 351, max 384) | 305 (281–317) | 25 (18–35) | 12 (12–14) |
| CI run `52298940986` (commit `11190e4f`, baseline) | 3 | 561 (min 553, max 595) | 471 (458–505) | 25 (25–26) | 22 (21–24) |
| CI run `52300331552` (commit `a470274d`, compared with previous) | 3 | 561 (min 534, max 579) | 464 (446–485) | 25 (20–26) | 21 (21–25) |

The `4850a4d4` point was measured during a higher shared-VM load period (same profile shows module median 386 ms while the bundle shrank); local points before min/max reporting exist as medians only. The independent `scripts/coldstart-profile.mts --runs=2` run gives a stable before/after comparison on the same VM: gateway total `980.92 ms -> 564.68 ms`, module load `496.65 ms -> 361.30 ms`, first initialize `343.99 ms -> 125.44 ms`, top `detectUntrustedSignals` self time `199.86 ms -> 48.09 ms`; full-profile cold total `907.5 ms -> 532.64 ms`. Bundle evidence: `dist-server/server.mjs` about 3.3 MB -> about 3.0 MB, `agent-coordination-hub-*.mjs` ~280 KB async chunk, `tools.mjs` / `chunk-*` shared reduction ~129 KB (tool-search moved out of eager shared chunk).

Decision on the gate limit: `coldStartMs` stays at 950 ms in R558. The optimisations clearly reduce module load and cold start, but tightening the threshold needs fresh multi-run CI evidence across several commits and a separate recorded decision (D26-A); the new CI comparison table supplies that evidence for R559. Memory thresholds and `gate-integrity` stay unchanged.

## Gates and verification

- `npx tsc --noEmit` (console): pass.
- `npm run typecheck` (root): pass.
- `npm run i18n:gate`: pass (137 UI files + server files, 109 allowlisted texts, 4 allowlisted paths); `npx tsx scripts/i18n-build.mts --check`: 8829 keys, 0 gaps.
- `npm run security:scan`: pass.
- `npm run check:facts`: pass (0.1.75, 400 tools, 53 groups, 20 hosts).
- `node agent-env-mcp-server/scripts/verify-docs.mjs`: pass.
- Component budgets (`node scripts/chunk-report.mjs --check-budget`): pass; `call-health` 138 846 B (limit 139 799 B), `reflections` 144 816 B (limit 150 363 B), per-route JS gzip budgets 53/53 pass.
- `npm run build:server`: pass. Root `npm run build`: pass (`check-budget: within budget`). `build-id --write`: `f710890b9578598a`; `check:screenshots`: PASS (6 localized screenshots from `ed7bfeefafed`); `npm run verify:generated`: PASS 22/22 artifacts fresh.
- Full `npm test` (132 planned commands): pass, `console shard passed: 132 command(s) in 642s`, exit 0 (log `/tmp/r558-npm-test2.log`). First run failed only the R556 trend scope count after the new key scope entry; `32844b02` updated that test and the full rerun passed.
- CI on commit `11190e4f`: `CI` run `52298941271` completed **success** (all jobs); `Server startup and memory gate` run `52298940986` completed **success**.
  - CI startup gate: `coldStartMs=730.80` (limit 950, 31 samples min 721.13, max 800.75, stdev 14.04) PASS; `rssAfterStartMb=125.15` PASS; `rssAfter100CallsMb=166.62` PASS. Compared with R557 CI cold median 814.28 ms and profile modules 598 ms -> 471 ms (-127 ms), total 708 -> 561 ms (-147 ms).
  - CI profile comparison on this first run: `STARTUP_PROFILE_COMPARE status=no-previous previousRun=none currentRun=52298940986 ... warnings=none` (baseline run uploaded `startup-profile-52298940986`; next main run compares against it).
  - CI profile detail: median `modules 471, home 22, migration 5, setup 5, init 25, integrity 2, seed 2, extensions 1, routes 22, listen 8`; max `modules 505, init 26, routes 24`; process CPU median 665 ms; Node v22.24.0.
- CI on commit `a470274d` (second push, comparison against previous artifact): `CI` run `52300331312` completed **success** (all jobs); `Server startup and memory gate` run `52300331552` completed **success**.
  - `STARTUP_PROFILE_COMPARE status=ok previousRun=52298940986 currentRun=52300331552 totalDeltaMs=0 modulesDeltaMs=-7 initDeltaMs=0 routesDeltaMs=-1 warnings=none` — the workflow downloaded the previous main artifact, compared phase deltas and wrote the comparison table to the job summary.
  - Startup gate on this run: `coldStartMs=690.97` (limit 950) PASS; `rssAfterStartMb=124.99` PASS; `rssAfter100CallsMb=167.80` PASS.
  - CI profile detail: total median 561 ms (min 534, max 579); phases median/max `modules 464/485`, `init 25/26`, `routes 21/25`, `home 26`, `listen 8`; Node v22.24.0, process CPU median 658 ms.
  - R558 reduction versus R557 CI profile baseline: modules 598 -> 471/464 ms (about -21%/-22%), total 708 -> 561 ms (about -21%), cold gate median 814.28 -> 730.80/690.97 ms. `coldStartMs` limit remains 950 ms; any lowering is deferred to an R559 decision with this multi-run CI evidence.

## Commits

- `f01ac1f1` perf(console): R558 precompute injection pattern trigger table and skip absent patterns in detection
- `f2802790` perf(console): R558 lazy-load coordination hub module on first route or tool call
- `4850a4d4` perf(console): R558 lazy-load tool search probe module only on probe requests
- `ed7bfeef` feat(console): R558 CI startup profile comparison, forecast-history UI filter, methods CSV time filter, anchor manifest UI (code, tests, docs, CHANGELOG, site 6 languages, proof)
- `5a9611d0` chore(site): refresh hero screenshots and build id for R558
- `32844b02` fix(console): account for R558 key scope entry in R556 trend view test
- docs proof/evidence commit: this commit

## Blockers and R559 candidates

- No hard blockers. Shared-VM local profile noise stays; CI comparison step and uploaded artifacts should be used for threshold decisions.
- R559 candidates: decide whether to lower `coldStartMs` from continuous CI comparison evidence; lazy-load more route-only stores (efficiency hub, training/collab/batch managers) if needed; add per-method trend sparkline using the new method buckets; anchor manifest verify button in UI; forecast history preset ranges (1h/24h/7d); compare trend over a window of runs instead of only previous run.
