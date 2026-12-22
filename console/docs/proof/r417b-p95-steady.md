# R417b: steady 50-client p95 benchmark measurement — proof

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). Round-37 follow-up to R417;
no new task ID. No publish, tag or force push. No product, doctor, setup CLI or
MCP tool code changed in the shipped change. 384 tools in 52 groups, 88 suites,
20 hosts, 7 profiles, setup defaults, budgets and every threshold stay
unchanged; the baseline file `console/docs/proof-agent-ux/startup-baseline.json`
(247.21 ms) is untouched.

## 1. Measurements

All local runs used Node `v24.22.1` on the shared Linux x64 VM (4 CPUs,
7936 MB), the production bundle and the same benchmark command:

```bash
cd console
npm run bench:server -- --json --no-write --report=/tmp/<name>.json
```

`--no-write` and `--report` only redirect report files; the measurement code is
the CI command. Every local run below is recorded, not just the best one. The
benchmark script, config and baseline file had no diff between baseline commits
`2463fc57` / `dd19956a` and the current `main` start (`b544ba75`) before this
change.

### 1a. R417 CI evidence (same server code)

| Run | Commit | Server code | p95 at 50 clients | Regression | Result |
| --- | --- | --- | ---: | ---: | --- |
| First push run [50813856370](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50813856370) | `9f0bb817` | R417 | 262.15 ms | +6.04% (allowed 259.57 ms) | FAIL |
| Fresh push run [50816303693](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50816303693) | `36c31c93` | identical (diff is 3 proof docs only) | 166.63 ms | -32.60% | PASS |

The two CI runs differ by 95.52 ms (57.4% relative) on identical server code.
The failing run's 15 trial p95 values were 248.31-311.01 ms (spread 62.70,
stdev 18.49, median 262.15); the passing run's 15 values were 153.09-188.70 ms
(spread 35.61, stdev 12.70, median 166.63), from the archived `server-bench`
artifact (`startup.json`, Node `v22.24.0`, linux 7.0.0-1024-azure, 4 CPUs,
15983 MB). All absolute limits passed in both runs (cold start 319.31 ms in the
passing run, limit 3000; RSS 104.26 / 117.49 / 140.30 MB, limits 450 / 700 /
700). The failure was only `callP95RegressionPct`.

### 1b. Current `main` before this change — five runs

| Run | p95 median (ms) | Regression | Trial p95 min-max (ms) | Trial spread | Trial stdev | Cold start (ms) | Result |
| ---: | ---: | ---: | --- | ---: | ---: | ---: | --- |
| 1 | 264.21 | +6.88% | 179.19-365.67 | 186.48 | 50.37 | 386.63 | FAIL |
| 2 | 198.56 | -19.68% | 169.96-269.67 | 99.71 | 26.04 | 321.26 | PASS |
| 3 | 187.93 | -23.98% | 167.87-243.71 | 75.84 | 19.30 | 406.94 | PASS |
| 4 | 201.73 | -18.40% | 155.72-235.49 | 79.77 | 23.23 | 323.24 | PASS |
| 5 | 203.52 | -17.67% | 179.25-260.31 | 81.06 | 24.69 | 339.09 | PASS |

Five run medians: min 187.93, median 201.73, max 264.21, spread 76.28 ms. One
of five identical runs missed the unchanged 5% limit. The first run after the
build was the slow outlier (264.21 ms, trial spread 186.48 ms).

### 1c. Baseline commits — three runs each

`2463fc57` is the commit before R407 route splitting (`3cb56abb`) and before
the recent memory work (`35b42ed7` refinement, `47ac4d57` R406 vector index and
`b2495f4a` R408 vector refinement); `dd19956a` is the commit immediately before
R406 vector index (`47ac4d57`). The R408 vector refinement landed on upstream
`main` while this follow-up was in progress; the initial panel ran on
`b544ba75` (before R408 refinement), and section 4b re-verifies the method on
the rebased tree (`496a0a27`, including `b2495f4a`). R408 only changes vector
index code and the `memory_set` duplicate-append path; `memory_list` is
unchanged.

| Commit | Run | p95 median (ms) | Regression | Trial p95 min-max (ms) | Trial spread | Trial stdev | Cold start (ms) |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| `2463fc57` (before R407 + memory work) | 1 | 236.65 | -4.27% | 179.08-285.69 | 106.61 | 31.97 | 350.41 |
| `2463fc57` | 2 | 229.85 | -7.02% | 195.44-324.14 | 128.70 | 32.54 | 367.28 |
| `2463fc57` | 3 | 207.60 | -16.02% | 175.64-254.62 | 78.98 | 27.91 | 363.36 |
| `dd19956a` (before R406 vector index) | 1 | 245.66 | -0.63% | 171.61-354.83 | 183.22 | 58.59 | 332.39 |
| `dd19956a` | 2 | 234.25 | -5.24% | 169.20-350.37 | 181.17 | 54.88 | 357.96 |
| `dd19956a` | 3 | 180.09 | -27.15% | 151.28-248.06 | 96.78 | 23.78 | 340.88 |

`2463fc57` median 229.85 ms (spread 29.05); `dd19956a` median 234.25 ms
(spread 65.57). Both baselines are slower than current `main` (median
201.73 ms), so the recent memory work and route splitting did not regress this
metric.

## 2. Verdict: machine noise, not a code regression

1. **Current code is not slower than the baselines.**    The five current `main`
   run medians are 187.93-264.21 ms (median 201.73), below the stored baseline
   247.21 ms and below both measured baseline commits (medians 229.85 and
   234.25). After upstream R408 refinement landed, three rebased-tree runs read
   185.42-202.76 ms (median 189.39, section 4b). R406/R408
   `RagStore.ensureVectorIndex()` runs on `rag.init()` and vector
   search, not on the `memory_list` call path; cold start stays 321-407 ms
   (limit 3000) and RSS stays ~103 / 114 / 132 MB (limits 450 / 700 / 700).
2. **The stored baseline is a single old sample on a different machine and
   methodology.** `startup-baseline.json` was generated 2026-12-16T04:45:35Z on
   Node `v24.22.1`, `4.19.0-gvisor`, 4 CPUs, 8192 MB with **100 calls, one
   warm-up call and one trial** (p95@50 247.21 ms). CI runs Node `v22.24.0` on a
   shared `ubuntu-latest` Azure runner (4 CPUs, 15983 MB) with 300 calls and
   multiple trials. A 5% relative limit around a cross-machine absolute number
   is tighter than the observed runner variation.
3. **Shared-runner CPU contention moves the whole distribution.** CI read
   262.15 ms on one run and 166.63 ms on a fresh run of identical server code;
   locally current `main` read 264.21 ms once and 187.93-203.52 ms in the next
   four runs. p50 moves with p95, and trial ranges shift together, not one
   outlier trial. During the R417b session the shared VM load later raised the
   post-change medians to 196.66-244.65 ms without changing code.
4. **Cold page cache / first run and single-process state.** The first local run
   after the build was the 264.21 ms outlier; the next four runs were faster.
   Also, putting all 45 trials into one server process grew RSS after all calls
   from ~217.5 MB at 15 trials to 631.9 MB at 45 trials; late trials drifted
   (250-594 ms in one run) and one 45-trial run failed with `fetch failed` at
   trial 42. Fresh short processes keep each process's state bounded.

## 3. What changed

- `console/scripts/bench-server-config.json`: `trialsPerLevel` 15 -> **45**,
  new `latencyProcesses: 3`, `warmupCalls` 300 -> **600**. `callsPerLevel` stays
  300, `coldStartRuns` stays 31, `memorySamples` stays 5, and every threshold
  stays fixed: `coldStartMs` 3000, `rssAfterStartMb` 450,
  `rssAfter100CallsMb` 700, `callP95Ms` 1000, `maxP95RegressionPct` 5.
- `console/scripts/bench-server.mts`: the 50-client series now runs 45 trials
  split 15 each across 3 fresh short-lived latency server processes, each with
  `--expose-gc` and 600 excluded warm-up calls per level; every trial still runs
  300 calls with explicit `gc()` before it outside the measured window. The
  first process also runs the 1- and 10-client levels (5 trials each). All 45
  trial p95 values at 50 clients are merged and the **median** is compared with
  the unchanged baseline and 5% limit. `bench-server.mts` defaults, JSON
  methodology, timing-report aggregate/note/sample policy and Markdown output
  now report the 3 processes and 45 total trials. No threshold, limit, baseline,
  tool count, suite count or version changed.
- `console/docs/timing-gates.md`: sample policy updated to 45 trials across 3
  fresh processes and 600 warm-up calls, with pointer to this proof.
- `console/CHANGELOG.md`: entry under the current `Unreleased` section.
- `console/docs/continuous-improvement-tasks.json`: round 37 `fixes: ["R417"]`
  and a short note in the round 37 `notes` in the existing style.

## 4. After change — five runs of the final method

All five runs used the exact CI command with `--no-write --report=/tmp/...`:

| Run | p95 median (ms) | Regression | Trial p95 min-max (ms) | Trial spread | Trial stdev | Cold start (ms) | RSS after start (MB) | Process RSS after all calls (MB) | Result |
| ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 223.25 | -9.69% | 181.81-311.73 | 129.92 | 28.27 | 349.82 | 102.81 | 227.3 | PASS |
| 2 | 239.76 | -3.01% | 175.55-362.79 | 187.24 | 49.55 | 370.73 | 102.74 | 225.2 | PASS |
| 3 | 215.89 | -12.67% | 173.77-305.73 | 131.96 | 25.92 | 389.14 | 102.88 | 227.4 | PASS |
| 4 | 196.66 | -20.45% | 165.11-388.79 | 223.68 | 42.15 | 386.91 | 102.80 | 230.2 | PASS |
| 5 | 244.65 | -1.04% | 175.81-415.12 | 239.31 | 51.19 | 391.15 | 102.87 | 218.80 | PASS |

Five run medians: min 196.66, median **223.25**, max 244.65, spread **47.99 ms**
(stdev 19.31), median regression **-9.69%**. All 5/5 passed the unchanged 5%
limit (allowed median <= 259.57 ms) and the 1000 ms absolute limit. The worst
run (244.65 ms, -1.04%) stayed 14.92 ms under the allowed median. Per-process
RSS after all calls stayed 218.8-230.2 MB instead of 631.9 MB in the rejected
single-process 45-trial experiment. The before spread was 76.28 ms with 1/5
failing; the after spread is 47.99 ms with 0/5 failing, while the host was under
heavier shared-VM load during the after panel (median 223.25 vs 201.73 ms).

### 4b. Rebased tree with upstream R408 refinement, R422/R423/R424 — three runs

After resolving the pull conflicts onto upstream `496a0a27` (R408 refinement
`b2495f4a` plus R422/R423/R424), the same final method ran three times:

| Run | p95 median (ms) | Regression | Trial p95 min-max (ms) | Trial spread | Trial stdev | Cold start (ms) | Process RSS after all calls (MB) | Result |
| ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | 185.42 | -24.99% | 146.69-243.43 | 96.74 | 23.05 | 336.36 | 223.4 | PASS |
| 2 | 202.76 | -17.98% | 167.98-287.76 | 119.78 | 24.91 | 342.32 | 221.0 | PASS |
| 3 | 189.39 | -23.39% | 152.11-246.82 | 94.71 | 25.57 | 340.32 | 226.6 | PASS |

Run medians: min 185.42, median **189.39**, max 202.76, spread **17.34 ms**
(stdev 9.05), median regression **-23.39%**. All 3/3 PASS; worst run 202.76 ms
is 56.81 ms under the allowed 259.57 ms median. Cold start 336-342 ms and RSS
221-227 MB stay well within limits.

## 5. Deliberately slowed build

Temporary proof-only patch (reverted before commit; `memory.ts` has no diff): a
3 ms busy loop at the start of the `memory_list` handler in
`console/agent-env-mcp-server/src/tools/memory.ts`, to model a real per-call
server regression. After rebuilding `dist-server/server.mjs` with the production
build, the same benchmark command returned **exit 1**:

| Metric | Value | Limit | Result |
| --- | ---: | ---: | --- |
| `callP95Ms` (median of 45 trials, 3 processes) | 423.77 ms | 1000 ms | PASS |
| `callP95RegressionPct` | **+71.42%** | 5% (allowed 259.57 ms) | **FAIL** |
| Trial p95 min-max (45 trials) | 367.73-604.48 ms (spread 236.75, stdev 59.12) | — | — |
| `coldStartMs` | 333.97 ms | 3000 ms | PASS |
| `rssAfterStartMb` / first call / 100 calls | 102.73 / 115.50 / 133.34 MB | 450 / 700 / 700 MB | PASS |

The same real regression signal still fails the gate after stabilization: only
`callP95RegressionPct` failed, with every one of the 45 trial p95 values at or
above 367.73 ms, far above the allowed 259.57 ms median.

## 6. Gates and checks

Run on the final tree (temporary slowdown reverted; `memory.ts` has no diff):

| Check | Command | Result |
| --- | --- | --- |
| Full test chain | `cd console && npm test` | exit 0 on the rebased final tree (`496a0a27` + this change); 88 suites unchanged, 0 `FAIL` / `not ok` lines, log ends `context-ci-hook.test.ts: ok` and `NPMTEST_RC:0` |
| Lint / typecheck | `cd console && npm run lint` | exit 0 |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | exit 0; 29 files, 171 links, 59 anchors, 27 numbers, 88/88 documented tools, 384 tools in 52 groups |
| Facts | `MCP_AIO_DIR=. npm run check:facts` | exit 0; 0.1.75, 384 tools in 52 groups, 20 hosts, 88 suites, 7 profiles |
| Security scan | `cd console && npm run security:scan` | exit 0; high=0, medium=113, files=388, packages=391, `surfacePin=match`; refreshed `docs/proof-security/dependency-scan.md` |
| Generated artifacts | `cd console && npm run verify:generated` | exit 0; 13/13 artifacts fresh (upstream added `site-agent-skill`) |
| Whitespace | `git diff --check` | exit 0 |
| Server build | `cd console && npm run build:server` | exit 0; restored production bundle after the temporary slow-build test |
| Benchmark smoke | `npx tsx scripts/bench-server.mts --runs=1 --calls=20 --no-write --json --report=/tmp/r417b-smoke.json` | exit 0; three latency processes, 45 merged trials at 50 clients |

Thresholds, limits, baseline `startup-baseline.json` (247.21 ms), tool count (382
in 52 groups), suite count (88), hosts (20), profiles (7), version 0.1.75,
budgets and workflow files are unchanged. No `npm publish`, tag or force push.

## 7. CI

Push commit `1873ce78` (rebased onto upstream `79fb23f3` after
`git pull --rebase --autostash origin main`) started CI run
[50834657827](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50834657827),
Node `v22.24.0`, linux 7.0.0-1024-azure, 4 CPUs, 15983 MB.

**`Server speed and memory` job 156890647281: success.**

| Metric | Value | Limit | Result |
| --- | ---: | ---: | --- |
| `callP95Ms` (median of 45 trials, 3 processes) | 180.62 ms | 1000 ms | PASS |
| `callP95RegressionPct` | **-26.94%** | 5% (allowed <= 259.57 ms) | **PASS** |
| Trial p95 min-max (45 trials) | 168.82-208.20 ms (spread 39.38, stdev 8.09) | — | — |
| `coldStartMs` | 362.34 ms | 3000 ms | PASS |
| `rssAfterStartMb` / first call / 100 calls | 104.34 / 117.69 / 140.10 MB | 450 / 700 / 700 MB | PASS |
| Process RSS after all calls | 226.9 MB | — | — |

All six metric thresholds passed in the run; the CI p95 median is 78.95 ms
below the allowed 259.57 ms.

Companion workflows on the same commit: `Server startup and memory gate`
success, `Distribution` success, `Lighthouse` success; `Site version` failure
in the known `Page against the repository` and `Deploy production site` jobs
(missing deploy credential, unchanged from prior runs).

Main CI overall concluded `failure` because 22/23 jobs passed and `Operator
console` job `156890646759` failed its separate `Memory recall gate` step:
`rag recall@1=0.525` (limit `>=0.65`) FAIL while `rag recall@5=0.875`
(`>=0.85`), median latency and p95 latency passed. This is unrelated to R417b:
the gate reproduces locally with the same `rag recall@1=0.525` / `recall@5=0.875`
when the new `r417b-p95-steady.md` proof file is temporarily removed, no R417b
proof appears in the failing top predictions, this change does not touch
retrieval or memory-eval code, and the upstream R408 proof still contains
`FROZEN_GATE_RESULT` placeholders in its gate table. Flagged for the owner as a
pre-existing upstream retrieval regression; not changed here.

## 8. Owner

No threshold, baseline, version, tool count, suite count, budget, workflow or
publish change is requested from the owner. If a future CI runner pool runs
whole-job >5% slower on unchanged code, the residual limit is still the fixed
cross-machine baseline; that would need a separate recorded decision from fresh
multi-run evidence, not a threshold change in this follow-up.
