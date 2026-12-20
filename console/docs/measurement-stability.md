# Measurement stability: timing and memory gates (R366)

Date: 2026-12-20. Command set measured ten times in a row on the same commit,
sequentially, with no other local measuring job. All thresholds, the 88 test
suites, the product behaviour and version `0.1.72` stay unchanged. The long
evidence tables are in [proof/r366-stabilize-gates.md](proof/r366-stabilize-gates.md).

## What changed in measurement

- **Warm-up before measuring.** `bench-server.mts` now starts one excluded
  server process before the counted cold-start series. Each latency level gets
  at least 100 warm-up calls, and at least two calls per concurrent client
  (100 calls at 50 clients), so every worker opens its connection before trial
  1. `memory-recall-eval.mts` runs one excluded warm-up pass over the fixed
  question set before it measures repeated queries.
- **More samples, median instead of one number.** Cold start uses 9 fresh
  processes in both speed gates (was 5 in the startup gate and 3 in the server
  benchmark). Latency uses 7 trials of 300 calls per level (was 5). RSS after
  100 calls uses 5 fresh processes and their median (was one snapshot). The
  memory load gate runs 5 fresh server processes sequentially (separate process
  per sample, fresh home and port) and gates the median of every metric.
- **Memory isolation.** Every memory sample has its own child process, temporary
  `AGENT_ENV_HOME`, port and cleanup. The startup gate skips the latency series
  because it does not judge latency; this removes unnecessary work and shortens
  the measuring job. The memory load gate prepares each sample in a fresh
  process and takes all 5 samples sequentially.
- **Fixed question set.** The memory recall gate still verifies the frozen
  40-question SHA-256 sidecar before running and never edits the questions. It
  now records full latency spread for both RAG and tool search.
- **Explicit `--json` with full spread.** `bench-server.mts`,
  `memory-load.mts` and `memory-recall-eval.mts` accept `--json`. Stdout then
  carries one JSON document while progress stays on stderr. Every metric has
  `min`, `median`, `p95`, `max`, `spread` and `stdev`; sampled metrics also list
  all raw sample values.

## Ten-run result on the same commit (before)

Before the change, all four gates were run ten times in a row on the unchanged
tree (Node v24.22.1, shared Linux VM, sequential runs). Values below are the
reported gate value of each run.

| Gate | Metric | Limit | Min | Median | Max | Spread | Stdev | Runs over limit |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Server startup and memory gate | `coldStartMs` (ms) | 675 | 355.57 | 388.14 | 486.63 | 131.06 | 39.34 | 0/10 |
| Server startup and memory gate | `rssAfterStartMb` (MB) | 218 | 102.00 | 102.46 | 103.49 | 1.49 | 0.52 | 0/10 |
| Server startup and memory gate | `rssAfter100CallsMb` (MB) | 270 | 144.25 | 147.07 | 149.03 | 4.78 | 1.62 | 0/10 |
| Server speed and memory | `coldStartMs` (ms) | 3000 | 319.20 | 373.46 | 440.63 | 121.43 | 41.06 | 0/10 |
| Server speed and memory | `callP95Ms` at 50 clients (ms) | 1000 | 154.99 | 184.63 | 230.85 | 75.86 | 25.57 | 0/10 |
| Server speed and memory | `callP95RegressionPct` (%) | 5 | -37.30 | -25.32 | -6.62 | 30.68 | 10.34 | 0/10 |
| Server speed and memory | `rssAfter100CallsMb` (MB) | 700 | 140.36 | 142.80 | 144.38 | 4.02 | 1.22 | 0/10 |
| Memory recall gate | RAG median (ms) | 250 | 41.057 | 44.178 | 52.107 | 11.050 | 3.235 | 0/10 |
| Memory recall gate | RAG p95 (ms) | 400 | 44.247 | 55.3415 | 70.430 | 26.183 | 7.717 | 0/10 |
| Memory recall gate | RAG recall@1 | >= 0.65 | 0.675 | 0.675 | 0.675 | 0 | 0 | 0/10 |
| Memory recall gate | RAG recall@5 | >= 0.85 | 0.875 | 0.875 | 0.875 | 0 | 0 | 0/10 |
| Server memory load | `rssAfter100Mb` (MB) | 450 | 130.62 | 132.68 | 139.57 | 8.95 | 2.45 | 0/10 |
| Server memory load | `growthFinalVs100Pct` (%) | 15 | 2.70 | 4.435 | 5.57 | 2.87 | 0.89 | 0/10 |
| Server memory load | `rssAfterGcVsStartPct` (%) | 20 | 14.64 | 16.03 | 18.16 | 3.52 | 1.22 | 0/10 |

The local thresholds were not crossed in these ten runs, but the swing is large:
cold start ranged over 131 ms, the 50-client p95 ranged over 76 ms (relative
spread about 33% of the median), and the GC-to-start memory ratio moved 3.52
percentage points and reached 18.16% against a 20% limit. Earlier CI runs show
the same swing crossing a limit on unchanged code: `coldStartMs=683.20` against
675, `callP95RegressionPct=39.54` against 5, and memory load at 29.01% against
20%.

## Sources of noise and evidence

- **Node module cold start and filesystem page cache.** The first counted fresh
  process in a run was often the slowest (for example 579.2 ms in run 1 and
  505.85 ms in run 2 while later samples in the same run were near 360-490 ms).
  This points to one-time module and page-cache loading, not server work. A
  single excluded warm-up process addresses it.
- **JIT and lazy tool setup.** The first requests of a concurrency level pay
  for JIT, connection setup and lazy schema/handler build. In the old method the
  50-client level had only 20 warm-up calls for 50 workers, so 30 workers made
  their first call inside trial 1. Warm-up now gives each worker at least two
  calls before measurement.
- **GC and process memory state.** A single RSS snapshot moved between runs;
  the 100-call reading spread 4-9 MB and the GC ratio spread 3.52 points.
  Respawning a fresh process for each memory sample and taking the median
  removes one process's heap history from the gate value.
- **Shared CI machines and parallel jobs.** Runner speed changes absolute
  values; the local cold-start medians moved from 415 ms to 486 ms in early
  runs, then settled near 360-395 ms. The startup gate now skips the unrelated
  latency series, all samples inside one gate run sequentially, and the
  workflow keeps one run per commit with no cancellation.
- **HTTP warm-up and DNS cache.** Every server binds `127.0.0.1` with a fresh
  port and a temporary home; no DNS lookup is needed. Warm-up requests fill TCP
  and HTTP connection state before measured calls. The first call also builds
  the tool schema, so it is excluded.
- **Random test order.** Neither measuring script shuffles questions, tools or
  trials. The recall questions are fixed and hash-verified; corpus walking is
  sorted; trials are in fixed order and reported as median values.
- **Timer resolution and polling.** Cold start polls `initialize` every 20 ms;
  this adds at most one poll interval of noise, much smaller than the observed
  spread. Timings use `performance.now()` (monotonic), not wall clock.
- **Client count.** Latency is judged only at 50 concurrent clients. A fixed
  set of 50 workers runs each trial; warm-up now reaches every worker.

## After the measurement change

The same four gates were then run ten times in a row on the after-run tree
(`bc800459` plus the R366 measurement edits, including this report and the
proof). All runs exited 0. The corpus for the recall gate moved from 425 files
on the old baseline commit to 428 files and 5868 chunks after pulling main and
adding these documents; recall quality itself was unchanged in every run
below, and the shift 0.675 -> 0.70 is from corpus content, not measurement.

| Gate | Metric | Limit | Min | Median | Max | Spread | Stdev | Runs over limit |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Server startup and memory gate | `coldStartMs` (ms) | 675 | 356.20 | 411.67 | 466.18 | 109.98 | 41.89 | 0/10 |
| Server startup and memory gate | `rssAfterStartMb` (MB) | 218 | 102.83 | 103.035 | 103.18 | 0.35 | 0.10 | 0/10 |
| Server startup and memory gate | `rssAfter100CallsMb` (MB) | 270 | 130.39 | 131.555 | 132.70 | 2.31 | 0.63 | 0/10 |
| Server speed and memory | `coldStartMs` (ms) | 3000 | 315.77 | 347.355 | 430.22 | 114.45 | 37.28 | 0/10 |
| Server speed and memory | `callP95Ms` at 50 clients (ms) | 1000 | 139.43 | 175.375 | 249.31 | 109.88 | 39.30 | 0/10 |
| Server speed and memory | `callP95RegressionPct` (%) | 5 | -43.60 | -29.06 | 0.85 | 44.45 | 15.90 | 0/10 |
| Server speed and memory | `rssAfter100CallsMb` (MB) | 700 | 130.68 | 131.75 | 132.57 | 1.89 | 0.49 | 0/10 |
| Memory recall gate | RAG median (ms) | 250 | 41.852 | 45.7875 | 50.499 | 8.647 | 2.792 | 0/10 |
| Memory recall gate | RAG p95 (ms) | 400 | 46.263 | 53.5215 | 60.138 | 13.875 | 4.243 | 0/10 |
| Memory recall gate | RAG recall@1 | >= 0.65 | 0.70 | 0.70 | 0.70 | 0 | 0 | 0/10 |
| Memory recall gate | RAG recall@5 | >= 0.85 | 0.875 | 0.875 | 0.875 | 0 | 0 | 0/10 |
| Server memory load | `rssAfter100Mb` (MB) | 450 | 132.33 | 132.695 | 133.03 | 0.70 | 0.20 | 0/10 |
| Server memory load | `growthFinalVs100Pct` (%) | 15 | 3.87 | 4.18 | 4.42 | 0.55 | 0.16 | 0/10 |
| Server memory load | `rssAfterGcVsStartPct` (%) | 20 | 14.92 | 15.78 | 16.61 | 1.69 | 0.48 | 0/10 |

Compared with before: memory load `rssAfterGcVsStartPct` spread fell from 3.52
to 1.69 percentage points (max 18.16 -> 16.61, margin 3.39 points) and its
RSS spread fell from 8.95 to 0.70 MB; server benchmark `rssAfter100CallsMb`
spread fell from 4.02 to 1.89 MB; startup `rssAfterStartMb` spread fell from
1.49 to 0.35 MB; recall RAG p95 spread fell from 26.18 to 13.88 ms and tool
search p95 spread fell from 7.18 to 3.68 ms. Cold start spread stayed high
(131.06 -> 109.98 ms on the startup gate and 121.43 -> 114.45 ms on the speed
benchmark), and the 50-client p95 spread rose from 75.86 to 109.88 ms (its
within-run trial spread reached 165.63 ms in run 6).

After these ten runs, parallel main commits were pulled onto base `8b349b95`
(corpus 431 files / 5899 chunks). One final sequential gate run on that tree
passed all thresholds: startup cold 391.09 ms, start RSS 103.03 MB, RSS100
131.59 MB; speed cold 355.18 ms, RSS100 131.48 MB, p95 220.38 ms, regression
-10.85%; memory load 132.48 MB / 3.79% / 15.64%; recall@1 0.675, recall@5
0.875, median 43.032 ms, p95 49.569 ms.

## Still swinging / open risk

- **Cold start still swings.** Startup `coldStartMs` spread is 109.98 ms
  (356.20-466.18 ms) over 10 runs; individual samples inside one run spread up
  to 205.97 ms. The limit is 675 ms, so there is headroom, but the gate value
  is not stable.
- **50-client p95 and its regression still swing.** `callP95Ms` spread is
  109.88 ms (139.43-249.31 ms), 33% worse in spread than before, and
  `callP95RegressionPct` spans -43.60% to +0.85% (spread 44.45 points). The
  5% regression limit is the closest risk: local values stayed under it this
  time, but a single noisy run could cross it. The absolute p95 limit (1000 ms)
  has wide headroom.
- **GC memory ratio is tighter but not flat.** It still spans 1.69 points
  (14.92-16.61%) against the 20% limit. The measurement now takes 5 fresh
  processes, and the median reduced the swing by about half.
- **Proposed separate decision (not applied in R366):** keep all thresholds
  unchanged for now. If the next ten-run CI sample still crosses the 5%
  regression limit, decide in a separate change between (a) more trials per
  level with a pre-registered robust aggregate, or (b) a reviewed baseline
  reset with fresh CI evidence. Do not loosen a threshold inside a
  measurement-only change.

## Reproduce

From `console/` (build the server first):

```bash
npm run build:server
npx tsx scripts/bench-server.mts --startup-gate --no-write --json --report=/tmp/startup-gate.json
npm run bench:server -- --no-write --json --report=/tmp/server-bench.json
npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json
npx tsx scripts/memory-recall-eval.mts --gate --json
```
