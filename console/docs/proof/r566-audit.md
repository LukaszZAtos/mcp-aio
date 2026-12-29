# R566 audit proof — server.mjs compile cut, 800 ms window re-check, tool latency gate thresholds, configurable golden concurrency and read-only latency probes

Date: 28 December 2026. Branch: `main`. Base: `cf17a0c5` (R565 final). Version unchanged: 0.1.75. No publish, no tag, no force push.

Scope: R566-001 server.mjs compile cut; R566-002 800 ms window re-check after the R565 gate profiles; R566-003 tool-group latency gate with thresholds and artifact; R566-004 configurable `eval_run` concurrency (default 8); R566-005 read-only tool latency probes plus separate `sources` threshold; docs, CHANGELOG Unreleased, site point in 6 languages, tests, proof, standard checks.

## R566-001 — `server.mjs` compile cut and chunk coalescing

Baseline is the R565 final build (`cf17a0c5`), after build (`npm run build:server`) of R566:

| Metric | Before (R565) | After (R566) | Change |
| --- | --- | --- | --- |
| `server.mjs` bytes | 1,368,260 | **1,275,524** | -92,736 (-6.78%) |
| `server.mjs` eager inputs | 191 | **179** | -12 |
| Eager static chunks / bytes | 39 / 5,347,518 | **36 / 5,254,261** | -3 / -93,257 |
| `dist-server` files (all) | 185 | **167** | -18 |
| `dist-server` `.mjs` files | 90 | **80** | -10 |
| Local V8 compile median (`coldstart-profile --runs=3`, full cold) | 183.46 ms | **140.95 ms** | -42.51 ms (-23.2%) |
| `compileSourceTextModule` median | 183.46 ms | **128.90 ms** | -54.56 ms (-29.7%) |
| `startupCategories.module_compile` median | 198.27 ms | **140.95 ms** | -57.32 ms (-28.9%) |

What changed:
- **Coalesce small route-only modules into one lazy chunk**: new `console/src/server/route-helpers-r566.ts` (18 modules) is imported lazily as `route-helpers-r566-*.mjs` (135,223 bytes). It holds 11 route-only operator/helper modules that were static before (security posture, policy simulator, operator export, period value report, API contract, host setup generator, eval v1 scorer, task archive trust store, project binding, dev toolkit, MCP catalog) plus the previously lazy report/handler modules (SLA metrics export, skill semantic, agent health, performance heatmap, graph search, tool search probe, consolidated routes, consolidated browser routes, auto-update manager). One chunk replaces the many small route helper files; `server.ts` has one lazy import target for these routes.
- **Remove unused imports/dead files from the eager graph**: removed the unused the graph store import import (`nodeRef`) and unused names (`TeamMemoryGovernanceStore`, `SLA_DELIVERY_RECORD_MAX_AGE_MS`, `SLA_QUEUE_HISTORY_MAX_AGE_MS`, `SKILL_SYNC_RUNS_MAX_AGE_MS`, `SKILL_SYNC_BACKOFF_MAX_AGE_MS`, `SLA_EXPORT_ORPHAN_MAX_AGE_MS`). Eager output loses 12 inputs and the the graph store import chunk contribution.
- V8 compile numbers: the clean 3-run measurement after the change gave compile source 128.9 ms / module compile 140.95 ms; a later run on the heavily throttled shared VM gave 293.13 ms with the same bytes, so the byte/chunk counts above are deterministic and CI V8 numbers are authoritative.

## R566-002 — 800 ms window re-check after the R565 gate profiles

Latest five CI startup profiles after R565 gate runs (gate runs on `main`):

| Gate run | Commit | coldStartMs | Profile total | `modules` | Compare |
| --- | --- | --- | --- | --- | --- |
| `52373145177` | `c2250fa6` | 488.81 | 415 | 340 | window baseline |
| `52386952124` | `a753655d` | 758.06 (WARN) | 622 | 520 | modules +180 / total +207 |
| `52388915438` | `fe45a63f` | 501.41 | 384 | 328 | ok (modules -12) |
| `52400866843` | `c01a401a` | 559.96 | 450 | 372 | ok (modules +32) |
| `52402652501` | `cf17a0c5` (R565 final) | 712.08 | 559 | 455 | WARN: modules +115 ms > 80, total +144 ms > 120 |
| `52427540876` | `1ee18020` (R566) | 490.67 | 377 | 318 | ok: modules -54 ms, total -73 ms, window median 372 ms, warnings none |

Five-profile window: `488.81, 758.06, 501.41, 559.96, 712.08` ms — median **559.96 ms**, max **758.06 ms**, min **488.81 ms**. Headroom at 800 ms: `(800 - 758.06) / 758.06 = 5.53%`, below the 19.6% threshold needed to lower; **limit stays 800 ms**.

Runner variance: the `modules` phase moved between 328 and 520 ms across four gate runs on the same code family (window compare `windowModulesMedianMs=340`, `windowModulesStdevMs=83.4`), and `total` moved 384-622 ms. R566 gate run `52427540876` returned to `modules` 318 ms / total 377 ms (below R563 340/415), `coldStartMs=490.67`, compare `status=ok previousRun=52402652501 currentRun=52427540876 windowCount=5 totalDeltaMs=-73 modulesDeltaMs=-54 initDeltaMs=0 routesDeltaMs=-5 windowModulesMedianMs=372 windowModulesStdevMs=82.1 warnings=none`; RSS start 115.48 MB <= 218, after 100 calls 161.27 MB <= 270. The window still includes the historical 758.06 ms max, so the 800 ms limit stays. The 758.06 ms and 712.08 ms samples passed inside the 800 ms limit; compare warnings are informational and caused by the shared runner's module phase, not by new eager R564/R565/R566 chunks (R566 shrinks eager bytes and files).

## R566-003 — tool-group latency in the startup gate

`scripts/tool-group-latency.mts` (R566 schemaVersion 2) now runs in `.github/workflows/startup-memory-gate.yml` after the memory trend step:
`npx tsx scripts/tool-group-latency.mts --samples=20 --readonly-samples=3 --out="$RUNNER_TEMP/tool-group-latency.json"`.
The step tees into `startup-gate.log`; a separate step uploads artifact `tool-group-latency-<run_id>` (JSON) with `if: always()`. The job summary grep captures `TOOL_GROUP_LATENCY`, `PASS TOOL_GROUP_LATENCY` and `FAIL TOOL_GROUP_LATENCY` lines.

Hard thresholds in the script (exit code 1 when any fails):
- `evaluationP95Ms <= 450`
- `deployP95Ms <= 450`
- `medianGroupP95Ms < 30` (median of all 53 group p95 values)
- `sourcesP95Ms <= 100` (separate stricter threshold for the `sources` group)

Each check prints `PASS|FAIL TOOL_GROUP_LATENCY threshold=<name> actualMs=<x> limitMs=<limit> comparison=<op> ok=<bool>`; the verdict line `TOOL_GROUP_LATENCY_VERDICT status=PASS|FAIL checks=4 failed=<n> evaluationP95Ms=<x> deployP95Ms=<x> sourcesP95Ms=<x> medianGroupP95Ms=<x> readonlyTools=185 readonlyOk=<n>` makes a broken threshold visible in the gate log and job summary. JSON contains `limits`, `verdict`, `checks`, `groups`, `readonlyTools`.

Local measurement on the environment-throttled VM (`--samples=20 --readonly-samples=3`) failed two thresholds (`evaluation` p95 1029.65 ms, median group p95 60.51 ms; `deploy` 146.58 ms PASS, `sources` 42.45 ms PASS) while the shared VM had heavy CPU throttling; standalone direct golden suite measured ~430-500 ms and single-server `eval_run` measured 368-525 ms before throttling. This confirmed the failure lines and exit code 1 work. CI gate run `52427540876` on `1ee18020` (GitHub runner) passed all four: `PASS TOOL_GROUP_LATENCY threshold=evaluationP95Ms actualMs=315.73 limitMs=450 comparison=<= ok=true`, `PASS ... deployP95Ms actualMs=31.99 limitMs=450 ...`, `PASS ... medianGroupP95Ms actualMs=14.87 limitMs=30 comparison=< ok=true`, `PASS ... sourcesP95Ms actualMs=14.46 limitMs=100 ...`; `TOOL_GROUP_LATENCY_VERDICT status=PASS checks=4 failed=0 evaluationP95Ms=315.73 deployP95Ms=31.99 sourcesP95Ms=14.46 medianGroupP95Ms=14.87 readonlyTools=185 readonlyOk=144`; `TOOL_GROUP_LATENCY_SUMMARY groups=53 probesOk=50 samplesPerGroup=20 slowestGroup=evaluation slowestTool=eval_run slowestP50Ms=285.84 slowestP95Ms=315.73 readonlyTools=185 readonlyOk=144 medianGroupP95Ms=14.87`. Artifact `tool-group-latency-52427540876` (id `18104633126`, 7,087 bytes) uploaded plus startup-profile artifact `18104677838`; gate log also has `MEMORY_TREND_SUMMARY accepted=true status=PASS flooredPct=17.47 rawPct=18.37 limit=20 floorMb=120 direction=down rawDirection=down`.

## R566-004 — configurable golden concurrency

`agent-env-mcp-server/src/eval/runner.ts`:
- `GOLDEN_CONCURRENCY_DEFAULT = 8`, `GOLDEN_CONCURRENCY_MAX = 64`.
- `resolveGoldenConcurrency(explicit?)`: explicit option wins, else `AGENT_ENV_GOLDEN_CONCURRENCY` when it is a positive integer, else 8; non-finite values fall back to 8 and the result is clamped to 1-64.
- `runGoldenTasks(tasks, { cwd, onlyIds, concurrency })`: bounded worker pool of `min(resolved, selected.length)` workers, results placed by original index so order stays equal to selected task order.
- `runGoldenSuite` accepts `concurrency`; `eval_run` schema adds optional `concurrency: z.number().int().min(1).max(64)` and passes it through. Docs in `docs/timing-gates.md`.
- Per-task child env uses `maxMemoryMb: 256` (was 2048) and resolves `node`/`node.exe` to `process.execPath` to cut child startup on the 30-task starter suite.

Test extension in `tests/r562-lazy-modules.test.ts`: default 8, explicit 4, clamp 999 -> 64, 0 -> 1, env `3` -> 3, schema contains concurrency, parallel 4-task result order equals `sleep-0..sleep-3`, parallel elapsed < serial elapsed and serial waits >= 250 ms, all probes pass.

## R566-005 — read-only tool latency probes and sources threshold

`scripts/tool-group-latency.mts` now measures every tool whose `tools/list` annotation has `readOnlyHint === true` (185 read-only entries in the current catalog), 3 samples each by default (`--readonly-samples`), prints one `TOOL_READONLY_LATENCY group=<group> tool=<tool> samples=<n> p50Ms=<x> p95Ms=<x> maxMs=<x> ok=<bool>` line per tool, and includes all rows in the JSON artifact (`readonlyTools`). Required arguments come from explicit group overrides where present or generated best-effort placeholder values from the tool's JSON schema. Separate `sources` threshold is p95 <= 100 ms (checked as `sourcesP95Ms` in the same verdict; current local p95 42.45 ms). Local read-only probe highlights: `deploy_status` p95 765.31 ms (network/CI status), `env_check` p95 360 ms, `deploy_plan` p95 310.47 ms, `package_verify` p95 281.8 ms; 144/185 probes returned ok, the rest returned expected environment errors and are still timed/logged.

## Tests, docs, site and CHANGELOG

- Extended existing tests (plan count unchanged, 146): `tests/r562-lazy-modules.test.ts` covers coalesced barrel chunk, lazy route calls, R566 thresholds/source guards, gate workflow step + artifact + summary grep, read-only measurement source, configurable concurrency behavior and source-order preservation.
- Docs: `docs/timing-gates.md` (R566 compile/window/gate/eval concurrency), `CHANGELOG.md` Unreleased R566 section, `docs/README.md` R566 proof row.
- Site point added in 6 languages: `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts` (after R565 gate runs), ASCII text for PL as in earlier rounds.

## Checks and gates

- `npx tsc --noEmit` (console) and `npm run typecheck` (root): pass.
- Full `npm test`: pass — 146 commands in 876 s, exit 0 (after refreshing host-schema report, pinned prefix hash, date-independent retention fixture and profile-token-cost expectations).
- `i18n-build --check` / `i18n:gate`: pass — 8887 keys, 0 gaps; hardcoded gate OK (137 UI files + server files).
- `security:scan`: pass; `check:facts`: pass; `verify:docs`: pass; `verify:generated`: 22/22 fresh after generated refresh. Adding optional `concurrency` to the `eval_run` schema adds 28 tokens to the full `tools/list` (206,805 -> 206,833): refreshed `tools-snapshot.json`, `eval.json`, `tasks.json`/`tasks.md` (task-cost eval), `profile-token-cost.generated.json`/`profile-token-cost.md`, context-cost model + prefix hashes, README profile table and site cost data. Context-cost recorded check passes all 7 profiles; local live prefix check passes all 7 profiles byte-identical. The same +28-token schema change refreshed `docs/host-schema-scan.md` (host schema digest) and the pinned prefix-file hash in `tests/execution-security.test.ts`; both targeted tests pass (`tests/tool-surface.test.ts`, `tests/execution-security.test.ts`).
- Budgets (`node scripts/chunk-report.mjs`): `call-health` 138 837 B <= 139 799 B, `reflections` 144 812 B <= 150 363 B; default overview 130 871 B; all per-route budgets met.
- `build-id`: `594768d3c5e661cf` written; `check:screenshots`: PASS (shots from `5781f9b47274`, last console UI change `5781f9b4`); root build passed (`check-budget` within budget); `build:server` passed (`server.mjs` 1245.6 KiB, `dist-server` 167 files, 80 `.mjs`; barrel chunk `route-helpers-r566-*.mjs` 135,223 bytes, 18 modules).
- Targeted tests: `tests/r562-lazy-modules.test.ts` passed (barrel/lazy guards, thresholds, workflow step/artifact, concurrency default/env/clamp, parallel order/timing), `tests/tool-surface.test.ts` passed, `tests/execution-security.test.ts` passed; full `npm test` to record (first run caught stale host-schema report, second run caught the pinned prefix hash, fourth run caught stale profile-token-cost timestamp/token assertions in `tests/site-start-data.test.ts` (23:51:36Z generation, 104,431/183,515, saving 181,245). `tests/console-views.test.ts` also got a date-independent daily-key boundary fixture after a midnight rollover made its hardcoded `2026-12-26` key stale. All targeted tests pass; final full run passed (146 commands, 876 s).

## Commits, CI and gate

- `dbb7ecc6` feat(console): R566 code, tests, docs, generated artifact refresh, site copy, initial proof
- `e6d06044` chore(docs): refresh host schema scan after eval_run concurrency schema change
- `81bd52b1` test(security): update pinned prefix hash after eval_run schema token change
- `9fea240b` test(console): make retention prune daily-key fixture date-independent
- `40071ffa` test(site): update profile token cost expectations after schema refresh
- `91ba8a6a` test(site): update calculator expectations after eval_run schema token refresh
- `1ee18020` docs: record R566 checks and full test run
- final evidence/docs commit: record R566 CI run, gate run, tool latency verdicts, artifact and profile numbers
- CI run `52427540944` on `1ee18020`: success
- Startup and memory gate run `52427540876` on `1ee18020`: success. `coldStartMs=490.67` (limit 800), `rssAfterStartMb=115.48` (limit 218), `rssAfter100CallsMb=161.27` (limit 270), `MEMORY_TREND_SUMMARY` line above, all four tool latency thresholds PASS (artifact uploaded).
- CI run and startup gate run IDs, tool latency verdict/thresholds, artifact: to record after push.
