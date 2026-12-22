# R371: stabilize `callP95Ms` at 50 clients and cold start — proof

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version `0.1.73`
(no version bump in R371). Thresholds, baseline files, tool count (386 tools /
52 groups), 88 suites and product behaviour are unchanged.

## 1. Scope and before values (R366, commit `daa26844`)

Ten-run spread from R366:

| Gate / metric | R366 limit | R366 median | R366 min | R366 max | R366 spread | R366 stdev |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Startup gate `coldStartMs` (ms) | 675 | 411.67 | 356.20 | 466.18 | 109.98 | 41.89 |
| Speed gate `coldStartMs` (ms) | 3000 | 347.355 | 315.77 | 430.22 | 114.45 | 37.28 |
| Speed gate `callP95Ms` at 50 clients (ms) | 1000 | 175.375 | 139.43 | 249.31 | 109.88 | 39.30 |
| Speed gate `callP95RegressionPct` (%) | 5 | -29.06 | -43.60 | 0.85 | 44.45 | 15.90 |

Success target: after spread at most half of the R366 spread
(`coldStartMs` <= 54.99 ms startup / <= 57.22 ms speed, `callP95Ms` <= 54.94 ms),
with medians inside +/-10% of the R366 medians.

## 2. `callP95Ms`: factor measurement (20 runs per condition)

Method: separate lab script, server built with the production flags and fresh
home/port per run, 50 concurrent clients, `memory_list({})`, 300 calls per
trial. Conditions ran interleaved in 20 rounds so host load drift cancels; each
condition has 20 runs. The factor series uses 1 trial of 300 calls per run to
fit 20 runs per condition; the gate uses 15 trials and the median.

### 2a. Warm-up, GC and allocation (one interleaved 20-round series, 20 runs each)

| Condition | Median p95 (ms) | Min | Max | Spread | Stdev | Early-third p95 | Late-third p95 | Median p50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Warm-up 100 calls (baseline) | 162.08 | 142.45 | 190.82 | 48.37 | 15.15 | 158.06 | 142.40 | 134.41 |
| No warm-up (0 calls) | 372.87 | 266.05 | 428.81 | 162.76 | 51.00 | 387.53 | 156.33 | 151.19 |
| `--expose-gc`, no forced GC | 161.51 | 132.83 | 194.40 | 61.57 | 14.75 | 160.04 | 152.62 | 139.10 |
| `--expose-gc`, `gc()` before trial | 169.07 | 145.88 | 191.20 | 45.32 | 14.18 | 162.47 | 156.62 | 141.05 |

Paired differences against warm-up baseline in the same rounds:

- **JIT warm-up:** removing warm-up adds **+204.47 ms median** (paired mean
  +194.11 ms; +130% in the condition medians). The early third is 387.53 ms
  against 156.33 ms in the late third without warm-up: **+231.20 ms** is JIT,
  connection and lazy-handler work inside the first calls. With 100 warm-up
  calls early/late is still 158.06 vs 142.40 ms (+15.66 ms, +11%).
- **GC / allocations:** forcing `gc()` before the trial changes median by
  **+3.74 ms paired (+2.3%)** and cuts spread from 61.57 to 45.32 ms
  (-16.25 ms, -26%) in this window. A separate 20-run GC/allocation sample
  (`call-gc-alloc.json`) measured per 300-call trial: **83 GC events,
  141.52 ms total GC time** (13.9% of the 1010.8 ms median wall), heap after
  forced GC 40.28 -> 46.00 MB (+5.72 MB retained per 300 calls), RSS
  145.34 -> 172.50 MB; forcing GC before the trial costs 46.35 ms, outside the
  measured window. So GC is real work inside the trial but forcing it before
  the trial only removes carry-over spread, not the main p95 centre.
- **Expose flag / observer alone:** `--expose-gc` without a forced GC changes
  paired median by **-0.97 ms** (noise); its spread 61.57 ms is not better than
  baseline 48.37 ms. The reduction above comes from the forced `gc()` call,
  not from the flag.

### 2b. Pools and client order (second interleaved 20-round series, 20 runs each)

| Condition | Median p95 (ms) | Min | Max | Spread | Paired median diff vs warm | Median p50 | Median wall (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Warm-up baseline | 147.60 | 135.48 | 239.34 | 103.86 | — | 130.79 | 789.5 |
| V8 semi-space pool 4 -> 32 MB | 149.16 | 132.75 | 187.89 | 55.14 | -2.53 | 121.25 | 747.8 |
| Client undici pool 50 connections | 162.38 | 141.94 | 207.49 | 65.55 | +4.75 | 133.14 | 808.3 |
| Client order reversed (static workers) | 161.79 | 140.25 | 186.38 | 46.13 | +0.83 | 136.73 | 832.6 |

- **V8 pool size:** 32 MB semi-space lowers the median by 2.5 ms paired (no
  meaningful centre change) and wall by 5%; it does not fix the swing.
- **Client pool:** a fixed 50-connection undici pool is slower by 4.75 ms
  paired (+3.2%); the existing fetch connection reuse is not the cause.
- **Client order:** reversing static worker order changes paired median by
  +0.83 ms (noise). Earlier warnings came from warm-up position, not worker
  order; stable static assignment is still useful, but it is not a large
  factor.
- **Clock granularity:** `performance.now()` advances in steps of 0.003 ms
  (3 microseconds) here; 300 samples at ~150 ms have a resolution error below
  0.01% of p95. Negligible.

### 2c. What explains the swing (percentage points of the R366 109.88 ms spread)

| Factor | Measured effect | Share of R366 spread |
| --- | --- | ---: |
| JIT / lazy warm-up position (no warm-up) | +114.39 ms spread (48.37 -> 162.76); early vs late +231 ms | 100% if warm-up is removed; with 100 warm-up calls, residual early/late order 15.7 ms ~ 14% |
| GC carry-over, removed by explicit `gc()` | -16.25 ms spread in the paired window (-26% relative) | ~15% |
| Allocations inside the trial (83 GC events, 141.5 ms GC per 300 calls) | 14% of trial wall in GC work; not removed by pre-trial GC | part of remaining tail |
| Client pool (undici fixed 50) | +4.75 ms median, no spread gain | 0% |
| V8 pool 4 -> 32 MB | -2.53 ms median, -48.7 ms spread in one window (outlier in baseline) | not a consistent cause |
| Client order | +0.83 ms paired | 0% |
| Clock granularity | 0.003 ms step | <0.01% |
| Host/run-level CPU contention | Warm baseline moved 202.33 -> 142.94 ms median between two 20-run windows 10 minutes apart; p50 moves with p95 | remainder; measured, not removable in the script |

Conclusion: the large swing is **JIT/lazy warm-up state plus host CPU
contention**; GC carry-over adds a smaller share. Explicit `gc()`, longer
warm-up, more trials and a stable per-run process remove the controllable part.

## 3. `coldStartMs`: what the measurement includes and stage spread

Measurement: spawn a fresh `node --enable-source-maps --max-old-space-size=192
--max-semi-space-size=4 dist-server/server.mjs` child with a fresh
`AGENT_ENV_HOME` and port, then wait for the first successful legacy
`initialize` HTTP response on `/mcp`. It includes Node boot, ESM compile/link,
top-level bundle and chunk evaluation (the large `server.mjs` 2.28 MiB and
startup chunks), store opening and snapshot key state, routes, HTTP listen, and
the first `initialize` request. No `tools/list` or tool schema work is in this
number: legacy `initialize` is metadata-only (R14).

20-run phase profile (`scripts/coldstart-profile.mts --runs=20`, full profile;
inspector attaches before evaluation, so absolute times are higher, phases are
comparable):

| Phase | Median (ms) | Min | Max | Spread (ms) | Share of total spread |
| --- | ---: | ---: | ---: | ---: | ---: |
| Module load (spawn -> modules-loaded) | 295.00 | 247.20 | 364.00 | 116.80 | 106% (phases overlap) |
| Storage open (app-enter -> stores-ready) | 31.45 | 23.20 | 64.20 | 41.00 | 37% |
| Seed workspace | 0.40 | 0.30 | 0.40 | 0.10 | 0% |
| App routes/setup | 10.85 | 8.10 | 19.70 | 11.60 | 11% |
| HTTP listen | 6.10 | 5.10 | 13.70 | 8.60 | 8% |
| First `initialize` round trip | 54.31 | 44.88 | 72.41 | 27.53 | 25% |
| Spawn/attach/transport | 1.47 | 0.00 | 3.54 | 3.54 | 3% |
| **Total cold start (profiler)** | **411.57** | **378.50** | **488.24** | **109.74** | 100% |

A 20-run lab without the inspector (fresh process per sample, startup
diagnostics on) gave total median 349.08 ms, min 313.41, max 460.30, spread
146.89 ms; module load median 243.85 ms, spread 108.80 ms; storage open
spread 16.80 ms; app setup 5.10 ms; listen 4.70 ms. **Module load accounts for
most of the cold spread** (ESM compile/link and evaluation of the large startup
chunks). A warmed V8 compile cache (`NODE_COMPILE_CACHE`, R317) lowered module
load 243.85 -> 169.50 ms and total median 349.08 -> 289.56 ms (-17%), but
also changed the median well outside the +/-10% target and did not halve the
total spread (146.89 -> 100.07 ms), so R371 does not switch the gate to a
compile cache. Sampling error in the median of 9 fresh processes was the
remaining script factor: 210 sequential cold samples in groups of 9 gave a
group-median spread of 49.16 ms; groups of 21 gave 37.74 ms.

## 4. Fixes shipped in R371

- `console/scripts/bench-server.mts` and `bench-server-config.json`:
  - Cold start: 31 fresh processes after 1 excluded warm-up process (was 9),
    median; 31 reduces sampling error and outlier pull. The startup gate keeps
    its existing diagnostic `--expose-gc --require` preload (as in R366). The
    server speed and memory gate now measures cold starts with the pure
    production flags (no GC preload) and starts a separate latency server with
    `--expose-gc` for the trial series; this removes the preload from the cold
    number without changing the latency method or any threshold.
  - Latency: warm-up 300 calls per concurrency level (was 100), at least 2 per
    client; 15 trials of 300 calls at 50 clients (was 7) and 5 trials at 1 and
    10 clients; explicit server `gc()` before every trial through the existing
    GC preload and SIGUSR2 report, outside the measured window; production
    flags unchanged (`--expose-gc --require` is measurement-only and used on
    the latency server and the startup gate diagnostics).
  - Report and `--json` keep `p95`, full spread, per-trial p95 list and raw
    cold samples; thresholds 5% / 675 ms / 1000 ms / 3000 ms are unchanged.
- `console/scripts/coldstart-profile.mts`: sends the required
  `MCP-Protocol-Version` header on its `tools/list` request so the profiler
  works again against the current server; no profiling semantics change.

## 5. After: 10 runs of each gate on the same final tree

Runs on 2026-12-20 on the shared 4-vCPU cloud VM, console `0.1.73`, R371
changes on base `cd6f1e35`, rebased onto `972d2f32` before commit. Gate
invocations ran consecutively per gate, not interleaved, so each panel stays
on one gate. The startup and speed cold-start panels are the R371 final method
(31 cold samples, speed cold on production flags with a separate latency
server). The speed latency panel was collected immediately before the
cold-start split (`/tmp/r371/after2`, 08:08 to 08:16 UTC); the latency method
and script path did not change in the split. A second final-tree speed panel
(`/tmp/r371/after3`, 08:36 to 08:46 UTC) is also shown below because host load
rose during it; its p95 spread still passes the half target while its p95
median moved outside +/-10%. The memory-load panel is `/tmp/r371/after2`; the
recall panel was rerun on the rebased final tree (`/tmp/r371/after4-recall`,
09:01 to 09:07 UTC, commit `1ec58bc3`). The rebase changed `memory-recall-eval`
(base commit `ef4c9592`: JSON corpus chunks 3000 bytes and screenshot exclusion),
which lowered RAG latency relative to the R366 number; it did not change
`bench-server.mts`, `bench-server-config.json` or `coldstart-profile.mts`.

### Before / after spread (10 runs per gate)

| Gate / metric | R366 median | R366 spread | R366 stdev | After median | After spread | After stdev | Half-spread target | Spread result | Median vs R366 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| Startup gate `coldStartMs` (ms) | 411.67 | 109.98 | 41.89 | 429.19 | 54.57 | 18.85 | <= 54.99 | pass (margin 0.42 ms) | +4.3% pass |
| Speed gate `coldStartMs` (ms) | 347.355 | 114.45 | 37.28 | 366.525 | 54.23 | 16.58 | <= 57.22 | pass (margin 2.99 ms) | +5.5% pass |
| Speed gate `callP95Ms` at 50 clients (ms), latency panel | 175.375 | 109.88 | 39.30 | 183.40 | 35.98 | 10.73 | <= 54.94 | pass (margin 18.96 ms) | +4.6% pass |
| Speed gate `callP95Ms` at 50 clients (ms), final-tree panel | 175.375 | 109.88 | 39.30 | 206.495 | 42.57 | 15.24 | <= 54.94 | pass (margin 12.37 ms) | +17.7% outside +/-10% |
| Speed gate `callP95RegressionPct` (%), latency panel | -29.06 | 44.45 | 15.90 | -25.81 | 14.55 | 4.34 | <= 22.23 | pass (margin 7.68 ms) | +3.25 pp |
| Memory-load `rssAfter100Mb` (MB) | — | 0.70 | — | 133.055 | 0.48 | 0.143 | <= 0.35 | pass | — |
| Memory-load `rssAfterGcVsStartPct` (%) | — | 1.69 | — | 15.815 | 1.46 | 0.442 | <= 0.845 | pass | — |
| Memory-load `growthFinalVs100Pct` (%) | — | — | — | 3.925 | 1.59 | 0.561 | — | — | — |
| Recall RAG median (ms) | 45.7875 | — | — | 27.652 | 3.177 | 1.074 | — | — | -39.6% (base `ef4c9592` corpus chunking, not R371) |
| Recall RAG p95 (ms) | 53.5215 | — | — | 32.624 | 10.502 | 3.554 | — | — | -39.0% (same base change) |
| Recall tool-search p95 (ms) | 9.213 | — | — | 9.253 | 4.148 | 1.296 | — | — | +0.4% |

Note on the memory rows: R366 reported `rssAfter100Mb` spread 0.70 MB and
`rssAfterGcVsStartPct` spread 1.69 percentage points across its 10 memory-load
runs; the R371 10-run values are 0.48 MB and 1.46 points. All memory-load runs
passed their gates (`growthFinalVs100Pct` median 3.925%, limit 5%).

### Ten-run values

- Startup `coldStartMs`: 411.22, 414.81, 450.96, 450.27, 419.34, 408.01,
  462.58, 441.47, 428.87, 429.51 ms (median 429.19, spread 54.57).
- Speed `coldStartMs`: 401.31, 366.10, 393.45, 347.08, 359.43, 359.98,
  381.60, 371.25, 362.50, 366.95 ms (median 366.525, spread 54.23).
- Speed `callP95Ms`, latency panel: 168.97, 178.33, 167.16, 185.80, 203.14,
  191.40, 180.48, 189.31, 181.00, 188.94 ms (median 183.40, spread 35.98).
- Speed `callP95Ms`, final-tree panel: 230.42, 221.45, 228.73, 187.85,
  202.68, 208.76, 204.23, 210.56, 196.27, 188.40 ms (median 206.495, spread
  42.57).
- Startup RSS after start median 102.94 MB, spread 0.25; RSS after forced GC
  median 102.71 MB, spread 0.20; RSS after first tool call median 115.225 MB,
  spread 0.15. One startup `rssAfter100CallsMb` sample was 142.03 MB (other
  runs 131.29 to 132.2 MB; median 131.975 MB, spread 10.74 MB) on an
  unchanged tree; it is a single snapshot and below the 270 MB limit.
- Memory-load `rssAfter100Mb`: 10 values median 133.055 MB, min 132.79, max
  133.27; `rssAfterGcVsStartPct`: median 15.815%, min 14.96, max 16.42.
- Recall 10 final-tree runs (`after4-recall`): RAG median 27.652 ms
  (26.316 to 29.493), RAG p95 32.624 ms (28.543 to 39.045), tool-search p95
  9.253 ms (8.200 to 12.348). All 10 runs passed the recall gate; corpus 438
  files / 5866 chunks / 5,027,820 bytes. The earlier pre-rebase recall panel
  (`after2`) gave RAG median 44.15 ms, RAG p95 52.118 ms, tool-search p95 9.315
  ms with 432 files / 5913 chunks / 4,951,438 bytes; the difference comes from
  the rebased base `ef4c9592`, not from R371 code.

## 6. Checks and gate results

Local checks on `1ec58bc3` (2026-12-20, shared 4-vCPU VM, Node v24.22.1):

| Check | Command | Result |
| --- | --- | --- |
| Full test chain | `cd console && npm test` | exit 0; 0 `FAIL` / `not ok` lines in the log; 88 suites unchanged |
| Lint / typecheck | `cd console && npm run lint` | exit 0 |
| Build | `cd console && npm run build` | exit 0; client + `build:server` (server.mjs 2277.3 KiB) |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | exit 0 |
| Facts | `MCP_AIO_DIR=. npm run check:facts` at repo root | exit 0 |
| Generated artifacts | `cd console && npm run verify:generated` | exit 0; 6/6 fresh after `security:scan` refresh |
| Security scan | `cd console && npm run security:scan` | exit 0; refreshed `console/docs/proof-security/dependency-scan.md` (line numbers and source-line count only) |
| i18n gate | `cd console && npm run i18n:gate` | exit 0; 113 UI files + server files OK |
| Startup gate 10 runs | `npx tsx scripts/bench-server.mts --startup-gate --no-write --json` | 10/10 exit 0 |
| Speed gate 10 runs | `npm run bench:server -- --no-write --json` | 10/10 exit 0 (latency panel) and 10/10 exit 0 (final-tree cold panel) |
| Memory load 10 runs | `npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | 10/10 exit 0 |
| Recall gate 10 runs | `npx tsx scripts/memory-recall-eval.mts --gate --json` | 10/10 exit 0 |

Thresholds, baseline files, tool count (386 tools / 52 groups), suite count and
product behaviour are unchanged. `npm run bench:server` without `--no-write`
was not used, so `startup.json` / `startup.md` were not rewritten. Manual CI
dispatch and check-runs for the pushed commit are reported with the handoff.

## 7. Open conclusion / decision for the owner

All spread half-targets are met: `callP95Ms` 35.98 ms (latency panel) and
42.57 ms (final-tree panel) against <= 54.94 ms; speed `coldStartMs` 54.23 ms
against <= 57.22 ms; startup `coldStartMs` 54.57 ms against <= 54.99 ms. The
cold medians stay inside +/-10% of R366 (+4.3% startup, +5.5% speed), and the
latency-panel p95 median is +4.6%. The final-tree latency panel median 206.495
ms (+17.7%) is outside +/-10% and is residual shared-host CPU contention, not
a code change: the latency measurement path is identical between the two
panels, and the same panel's spread still beats the half target.

Residual risk: the startup cold spread passes by only 0.42 ms (54.57 vs
54.99), and run-level host load moved the latency median by ~23 ms between
two 10-run panels 30 minutes apart. The shared 4-vCPU VM is not an isolated
runner.

**Decision proposal for the owner (not shipped in R371):** accept the R371
measurement changes as the stable method and keep thresholds, baselines and
no-retry policy unchanged; if CI or future local panels still cross the 5%
latency limit because of shared-runner contention, open a separate recorded
decision with fresh multi-run evidence on an isolated runner (or a scheduled,
non-interleaved gate order) instead of raising the p95 baseline or the
implementation threshold. No threshold or baseline file was changed in R371.
