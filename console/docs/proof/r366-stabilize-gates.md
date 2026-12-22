# R366: stabilize timing and memory gates — proof

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`. Version stays `0.1.72`.

## Scope and constraints

- Change measurement only; no threshold, test count, product behaviour or
  version change.
- Gates covered: `Server startup and memory gate`, `Server speed and memory`,
  `Memory recall gate`, and `Server memory load` (the GC check noted in R361 as
  fluctuating around 20%).
- Ten sequential runs on the same commit for each gate, before and after the
  measurement code changes. No other measuring job runs at the same time.
- Baseline commit: `4e15cb03` (tree after `git pull --rebase origin main`).
  After-runs: `bc800459` plus the R366 changes. Before commit, parallel main
  commits were pulled and the R366 commit was rebased onto `8b349b95`; those
  upstream commits include a console version bump to 0.1.73, while the R366
  diff itself contains no version change.

## Baseline (before), 10 runs on `4e15cb03`

All values are the reported gate value per run; `spread = max - min`; `p95` is
the nearest-rank p95 of the 10 run values. Threshold crossing counts use the
unchanged limits.

| Gate | Metric | Limit | Min | Median | P95 | Max | Spread | Stdev | Crossings |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Server startup and memory gate | `coldStartMs` (ms) | 675 | 355.57 | 388.14 | 486.63 | 486.63 | 131.06 | 39.34 | 0/10 |
| Server startup and memory gate | `rssAfterStartMb` (MB) | 218 | 102.00 | 102.46 | 103.49 | 103.49 | 1.49 | 0.52 | 0/10 |
| Server startup and memory gate | `rssAfter100CallsMb` (MB) | 270 | 144.25 | 147.07 | 149.03 | 149.03 | 4.78 | 1.62 | 0/10 |
| Server speed and memory | `coldStartMs` (ms) | 3000 | 319.20 | 373.46 | 440.63 | 440.63 | 121.43 | 41.06 | 0/10 |
| Server speed and memory | `rssAfterStartMb` (MB) | 450 | 100.98 | 101.325 | 102.25 | 102.25 | 1.27 | 0.37 | 0/10 |
| Server speed and memory | `rssAfterFirstToolCallMb` (MB) | 700 | 113.38 | 113.72 | 114.21 | 114.21 | 0.83 | 0.23 | 0/10 |
| Server speed and memory | `rssAfter100CallsMb` (MB) | 700 | 140.36 | 142.80 | 144.38 | 144.38 | 4.02 | 1.22 | 0/10 |
| Server speed and memory | `callP95Ms` at 50 clients (ms) | 1000 | 154.99 | 184.625 | 230.85 | 230.85 | 75.86 | 25.57 | 0/10 |
| Server speed and memory | `callP95RegressionPct` (%) | 5 | -37.30 | -25.32 | -6.62 | -6.62 | 30.68 | 10.34 | 0/10 |
| Memory recall gate | RAG recall@1 | >= 0.65 | 0.675 | 0.675 | 0.675 | 0.675 | 0 | 0 | 0/10 |
| Memory recall gate | RAG recall@5 | >= 0.85 | 0.875 | 0.875 | 0.875 | 0.875 | 0 | 0 | 0/10 |
| Memory recall gate | RAG median (ms) | 250 | 41.057 | 44.178 | 52.107 | 52.107 | 11.050 | 3.235 | 0/10 |
| Memory recall gate | RAG p95 (ms) | 400 | 44.247 | 55.3415 | 70.430 | 70.430 | 26.183 | 7.717 | 0/10 |
| Memory recall gate | tool_search median (ms) | — | 6.229 | 7.3825 | 10.915 | 10.915 | 4.686 | 1.673 | — |
| Memory recall gate | tool_search p95 (ms) | — | 9.680 | 12.8035 | 16.858 | 16.858 | 7.178 | 2.457 | — |
| Server memory load | `rssAfter100Mb` (MB) | 450 | 130.62 | 132.675 | 139.57 | 139.57 | 8.95 | 2.45 | 0/10 |
| Server memory load | `growthFinalVs100Pct` (%) | 15 | 2.70 | 4.435 | 5.57 | 5.57 | 2.87 | 0.89 | 0/10 |
| Server memory load | `rssAfterGcVsStartPct` (%) | 20 | 14.64 | 16.03 | 18.16 | 18.16 | 3.52 | 1.22 | 0/10 |

Raw before values:

- Startup `coldStartMs`: 415.49, 486.63, 372.53, 442.20, 394.64, 355.57, 395.47, 371.29, 378.32, 381.64.
- Startup `rssAfter100CallsMb`: 147.91, 144.52, 149.03, 145.16, 147.58, 144.25, 147.26, 145.59, 146.88, 147.89.
- Speed `coldStartMs`: 420.07, 413.66, 344.76, 375.55, 319.20, 423.93, 371.37, 440.63, 341.96, 360.97.
- Speed `callP95Ms`: 230.85, 222.16, 174.31, 188.31, 167.47, 208.65, 189.18, 154.99, 161.41, 180.94.
- Speed `callP95RegressionPct`: -6.62, -10.13, -29.49, -23.83, -32.26, -15.60, -23.47, -37.30, -34.71, -26.81.
- Recall RAG median (ms): 52.107, 44.564, 45.635, 43.792, 46.235, 46.182, 42.396, 41.622, 42.439, 41.057.
- Recall RAG p95 (ms): 70.430, 60.037, 58.727, 51.845, 55.967, 57.003, 54.716, 44.247, 45.549, 48.720.
- Memory load `rssAfterGcVsStartPct`: 14.88, 16.96, 16.11, 14.79, 14.64, 14.74, 17.09, 18.16, 15.95, 16.62.

## Measurement changes

- `console/scripts/bench-server.mts` and `bench-server-config.json`:
  `COLD_START_WARMUP_RUNS = 1` excluded process; `coldStartRuns: 9`;
  `memorySamples: 5` fresh processes for `rssAfter100CallsMb` (20 warm-up calls
  excluded, 100 `memory_list` calls per process, median); `trialsPerLevel: 7`;
  `warmupCalls: 100` and at least `2 * concurrency` warm-up calls per level;
  `p95` in every timing metric spread; raw memory samples in the report; the
  startup gate skips latency because it does not judge latency; `--json` sends
  one JSON document to stdout and progress to stderr.
- `console/scripts/memory-load.mts` and `memory-report.mts`: sequential fresh
  child process per sample (`--samples`, default 5), fresh home and port, median
  gate values, per-metric `sampleSpread` with min/median/p95/max/spread/stdev,
  `--json` pure stdout, unchanged thresholds 450/15/20.
- `console/scripts/memory-recall-eval.mts`: `REPEATS = 7` (was 5),
  `WARMUP_PASSES = 1` excluded pass over the frozen question set for RAG and
  tool search, full `latencySpread` for both, `--json` pure stdout, unchanged
  frozen-set verification and thresholds 0.65/0.85/250/400.
- Workflows: startup gate, server benchmark, memory load and memory recall gate
  invoke the scripts with `--json`. Thresholds and baseline files are untouched.

## After, 10 runs on the same final tree

After: `bc800459` (pulled main) plus the R366 measurement changes and these two
new documents. All ten runs per gate exited 0. The recall corpus is 428 files /
5868 chunks (baseline was 425 files); recall quality stayed flat and the
recall@1 shift 0.675 -> 0.70 comes from corpus content, not measurement.
After the ten runs, the final tree was rebased onto `8b349b95` (parallel main
commits; corpus 431 files / 5899 chunks). One final sequential run of each gate
passed (see Checks below).

| Gate | Metric | Limit | Min | Median | P95 | Max | Spread | Stdev | Crossings |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Server startup and memory gate | `coldStartMs` (ms) | 675 | 356.20 | 411.67 | 466.18 | 466.18 | 109.98 | 41.89 | 0/10 |
| Server startup and memory gate | `rssAfterStartMb` (MB) | 218 | 102.83 | 103.035 | 103.18 | 103.18 | 0.35 | 0.10 | 0/10 |
| Server startup and memory gate | `rssAfter100CallsMb` (MB) | 270 | 130.39 | 131.555 | 132.70 | 132.70 | 2.31 | 0.63 | 0/10 |
| Server speed and memory | `coldStartMs` (ms) | 3000 | 315.77 | 347.355 | 430.22 | 430.22 | 114.45 | 37.28 | 0/10 |
| Server speed and memory | `rssAfterStartMb` (MB) | 450 | 101.81 | 101.92 | 102.21 | 102.21 | 0.40 | 0.13 | 0/10 |
| Server speed and memory | `rssAfterFirstToolCallMb` (MB) | 700 | 112.91 | 113.21 | 113.43 | 113.43 | 0.52 | 0.14 | 0/10 |
| Server speed and memory | `rssAfter100CallsMb` (MB) | 700 | 130.68 | 131.75 | 132.57 | 132.57 | 1.89 | 0.49 | 0/10 |
| Server speed and memory | `callP95Ms` at 50 clients (ms) | 1000 | 139.43 | 175.375 | 249.31 | 249.31 | 109.88 | 39.30 | 0/10 |
| Server speed and memory | `callP95RegressionPct` (%) | 5 | -43.60 | -29.06 | 0.85 | 0.85 | 44.45 | 15.90 | 0/10 |
| Memory recall gate | RAG recall@1 | >= 0.65 | 0.70 | 0.70 | 0.70 | 0.70 | 0 | 0 | 0/10 |
| Memory recall gate | RAG recall@5 | >= 0.85 | 0.875 | 0.875 | 0.875 | 0.875 | 0 | 0 | 0/10 |
| Memory recall gate | RAG median (ms) | 250 | 41.852 | 45.7875 | 50.499 | 50.499 | 8.647 | 2.792 | 0/10 |
| Memory recall gate | RAG p95 (ms) | 400 | 46.263 | 53.5215 | 60.138 | 60.138 | 13.875 | 4.243 | 0/10 |
| Memory recall gate | tool_search median (ms) | — | 4.126 | 4.5455 | 5.297 | 5.297 | 1.171 | 0.351 | — |
| Memory recall gate | tool_search p95 (ms) | — | 8.826 | 9.213 | 12.506 | 12.506 | 3.680 | 1.083 | — |
| Server memory load | `rssAfter100Mb` (MB) | 450 | 132.33 | 132.695 | 133.03 | 133.03 | 0.70 | 0.20 | 0/10 |
| Server memory load | `growthFinalVs100Pct` (%) | 15 | 3.87 | 4.18 | 4.42 | 4.42 | 0.55 | 0.16 | 0/10 |
| Server memory load | `rssAfterGcVsStartPct` (%) | 20 | 14.92 | 15.78 | 16.61 | 16.61 | 1.69 | 0.48 | 0/10 |

After raw values:

- Startup `coldStartMs`: 410.67, 391.90, 356.20, 381.26, 458.29, 458.07, 466.18, 358.27, 412.67, 447.84. Within-run sample spreads: 205.97, 86.94, 21.10, 62.69, 112.89, 113.83, 183.28, 48.22, 74.95, 141.34 ms.
- Startup `rssAfter100CallsMb`: 131.37, 131.20, 132.70, 131.57, 130.39, 131.54, 130.95, 131.92, 131.93, 131.86.
- Speed `coldStartMs`: 430.22, 352.36, 330.57, 335.64, 358.44, 419.54, 349.17, 315.77, 343.62, 345.54.
- Speed `callP95Ms`: 249.31, 139.43, 147.86, 169.89, 208.56, 248.28, 158.91, 156.34, 180.86, 182.96. Within-run trial spreads: 28.84, 41.57, 33.77, 77.32, 123.71, 165.63, 60.52, 42.55, 68.31, 57.61 ms.
- Speed `callP95RegressionPct`: 0.85, -43.60, -40.19, -31.28, -15.63, 0.43, -35.72, -36.76, -26.84, -25.99.
- Recall RAG median (ms): 45.695, 42.007, 43.379, 45.880, 48.764, 46.105, 41.852, 50.499, 47.515, 45.062.
- Recall RAG p95 (ms): 53.725, 46.263, 52.004, 54.776, 57.380, 50.795, 49.839, 60.138, 58.623, 53.318.
- Memory load `rssAfterGcVsStartPct`: 15.46, 16.43, 16.61, 16.21, 14.92, 15.78, 15.78, 16.02, 15.77, 15.78.

### Before/after spread change

| Gate / metric | Before spread | After spread | Change |
| --- | ---: | ---: | --- |
| Startup `coldStartMs` | 131.06 ms | 109.98 ms | -16% |
| Startup `rssAfterStartMb` | 1.49 MB | 0.35 MB | -77% |
| Startup `rssAfter100CallsMb` | 4.78 MB | 2.31 MB | -52% |
| Speed `coldStartMs` | 121.43 ms | 114.45 ms | -6% |
| Speed `callP95Ms` | 75.86 ms | 109.88 ms | +45% (worse) |
| Speed `callP95RegressionPct` | 30.68 pp | 44.45 pp | +45% (worse) |
| Speed `rssAfter100CallsMb` | 4.02 MB | 1.89 MB | -53% |
| Recall RAG median | 11.050 ms | 8.647 ms | -22% |
| Recall RAG p95 | 26.183 ms | 13.875 ms | -47% |
| Recall tool_search p95 | 7.178 ms | 3.680 ms | -49% |
| Memory load `rssAfter100Mb` | 8.95 MB | 0.70 MB | -92% |
| Memory load `growthFinalVs100Pct` | 2.87 pp | 0.55 pp | -81% |
| Memory load `rssAfterGcVsStartPct` | 3.52 pp | 1.69 pp | -52% |

## Checks and gate results

- `npm test` (console, 88 suites): completed; log has no failing suite and ends
  with `context-ci-hook.test.ts: ok` (started in the background, so a separate
  exit code was not captured).
- `npm run lint`: exit 0.
- `npm run i18n:gate`: exit 0 (111 UI files + server files, 101 allowlisted texts).
- `npm run build` (console client and server): exit 0.
- `npm run verify:docs` (from `agent-env-mcp-server`): exit 0; every link,
  anchor and documented count matches the registry.
- `MCP_AIO_DIR=. npm run check:facts`: exit 0 on local checkout; facts match
  0.1.73 with 384 tools in 52 groups, 88 test suites, 7 client profiles.
- `npm run security:scan`: exit 0, high=0, medium=104; generated report
  `console/docs/proof-security/dependency-scan.md` matches the scan.
- `npm run verify:generated`: exit 0, 6/6 artifacts fresh.
- Final sequential measuring gates on `8b349b95` plus R366 changes:
  - Startup gate: PASS cold 391.09 ms (limit 675), start RSS 103.03 MB (218),
    RSS100 131.59 MB (270).
  - Server speed and memory: PASS cold 355.18 ms (3000), start RSS 101.86 MB
    (450), first-call RSS 113.13 MB (700), RSS100 131.48 MB (700), p95 220.38
    ms (1000), regression -10.85% (5).
  - Server memory load: PASS RSS100 132.48 MB (450), growth 3.79% (15), GC
    ratio 15.64% (20).
  - Memory recall gate: PASS recall@1 0.675 (>= 0.65), recall@5 0.875
    (>= 0.85), median 43.032 ms (250), p95 49.569 ms (400) on corpus 431 files
    / 5899 chunks.

## Open risk

Cold start and the 50-client p95 still swing. Cold-start spread is about
110 ms in both gates (individual cold samples within one run spread up to 206
ms), and the speed benchmark p95 spread rose to 109.88 ms (139.43-249.31 ms)
with a regression range of -43.60% to +0.85%. The 5% regression limit is the
nearest risk; one noisy run can cross it. Memory load is tighter (GC ratio
14.92-16.61% against 20%) but still spans 1.69 points. The proposed separate
decision is to keep every threshold unchanged now; if the next ten-run CI
sample still crosses 5%, choose in its own change between more trials with a
pre-registered robust aggregate or a reviewed baseline reset with fresh CI
evidence.
