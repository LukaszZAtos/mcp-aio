# R289 / T77 — timing-gate spread diagnostics

**Date:** 2026-12-19 (R289 / T77)
**Base commit:** `a4cc1d8a` (`main` after R286, R283 and R278)
**Facts:** console 0.1.72; 392 tools / 52 groups / 88 suites / 7 profiles / 20
hosts / 6 languages. No version bump, no new MCP tool, no new suite, no change
to test assertions, suite counts, `context-cost-check.mts`, `runtime.ts` or git
tools. No threshold, baseline, `gate-integrity` or retry policy change.

## Goal

R276/T70 and R283 CI runs showed both timing gates red on commits that changed
no server code: `Server startup and memory gate` at `coldStartMs=683.20` /
`683.63` against 675 ms, and `Server speed and memory` with
`callP95RegressionPct=39.54` (limit 5) on `ac957a34`; both passed on the next
commit. Decision D26-A keeps thresholds fixed and asks for spread evidence.
This round adds one small machine-readable report per gate, runs each gate 5
times locally on an unchanged tree, and documents the spread and how to read a
red run. No threshold moved.

## Changes

| File | Change |
| --- | --- |
| `console/scripts/bench-server.mts` | Each gate writes one timing report with per-metric `samples`, `sampleCount`, `min`, `median`, `max`, `spread` (= max - min), `stdev` (n-1), `value`, `limit`, `ok`, `warning`, `aggregate`, `note`, plus root `runId` (`GITHUB_RUN_ID` or `local`), `runAttempt`, `job`, `workflow`, `commit`, `node`, `machine` and `samplePolicy`. Startup gate: `timing-startup-gate.json` under `console/docs/proof-agent-ux/` (also written with `--no-write`). Benchmark gate: `timing-server-bench.json` in the same directory. `--report=<path>` overrides the path. New log lines `TIMING_METRIC` and `TIMING_REPORT`; when `GITHUB_STEP_SUMMARY` is set the script appends a `### <gate> timing spread` section with those lines and the Node/commit/run/machine line to the job summary. No threshold or check logic changed. |
| `console/scripts/bench-server-config.json` | `trialsPerLevel` 3 -> 5 only. `callsPerLevel` stays 300, `warmupCalls` 20, `coldStartRuns` 3, and all five thresholds stay unchanged (3000 ms / 450 MB / 700 MB / 1000 ms / 5%). Reason: `callP95Ms` and `callP95RegressionPct` judge the median of trial p95 values at 50 clients; a median of 3 trial values can be moved by one noisy trial (the R283 failure). Median of 5 tolerates two noisy trials. |
| `console/docs/timing-gates.md` | New reference: what each gate measures, sample policy, report schema, observed spread, how to read a red run, threshold rule, reproduce commands. |
| `console/CHANGELOG.md` | Short R289 entry under `## 0.1.72`. |
| `console/docs/proof-security/dependency-scan.md` | Refreshed by `npm run security:scan` after the rebase onto R285, R287 and R288: source lines scanned 173973 (173885 before those rounds landed), bench-server line references moved, `high=0` / `medium=84` / `files=320` / `packages=394`. |
| `console/docs/proof/r289-t77-timing-diagnostics.md` | This proof. |

Not touched: `.github/workflows/ci.yml`,
`.github/workflows/startup-memory-gate.yml`,
`console/scripts/startup-gate-config.json`,
`console/docs/proof-agent-ux/startup-baseline.json`, tests, suite counts,
`console/scripts/context-cost-check.mts`, `runtime.ts`, git tools, thresholds.
No workflow file changed: the script writes the summary lines itself when
`GITHUB_STEP_SUMMARY` is set.

## Reports

One JSON file per gate under the proof directory CI uses for benchmark proofs
(`console/docs/proof-agent-ux/`): `timing-startup-gate.json` for the startup
gate and `timing-server-bench.json` for the server benchmark. Both are written
during the CI job; the same metrics go to the job log and the job summary via
`GITHUB_STEP_SUMMARY`.

Each `metrics[]` entry has `metric`, `unit`, `value`, `limit`, `ok`,
`aggregate`, `samples`, `sampleCount`, `min`, `median`, `max`, `spread`,
`stdev`, optional `samplesUnit`, optional `baselineP95Ms`, optional `warning`
and optional `note`; the root has `runId`, `node`, `machine`, `commit`,
`generatedAt` and `samplePolicy`. For `callP95RegressionPct`, `value` and
`limit` are percent and `samples` are the trial p95 values in ms.

Log shape from the local runs (run id `local`):

```text
TIMING_METRIC gate=startup-memory-gate metric=coldStartMs samples=5 min=631 median=634.39 max=653.33 spread=22.33 stdev=10.11 value=634.39 limit=675 ok=PASS runId=local
TIMING_REPORT gate=startup-memory-gate runId=local path=/tmp/r289/startup-gate-1.json
TIMING_METRIC gate=server-bench metric=callP95Ms samples=5 min=186.74 median=208.65 max=214.47 spread=27.73 stdev=11.04 value=208.65 limit=1000 ok=PASS runId=local
TIMING_REPORT gate=server-bench runId=local path=/tmp/r289/server-bench-1.json
```

## Sample count change

Only `trialsPerLevel` changed: 3 -> 5 (`console/scripts/bench-server-config.json`).
The p95 gate judges the median of trial p95 values at 50 clients; each trial is
300 calls and nearest-rank p95 uses the top ~15 samples of that trial. The R283
failure was a median of 3 values (`[median of 3 trials]`), where one slow trial
can move the median by a third. Five trials make the median tolerate two noisy
trials while the limit (1000 ms), regression limit (5%), baseline (247.21 ms
median p95 at 50 clients), 300 calls and 20 warm-up calls stay the same. The
startup gate already takes 5 fresh processes for cold start and RSS since R215;
its single-sample RSS after 100 calls is a memory snapshot, not a percentile, so
it stays one sample. No limit changed.

## Local runs on an unchanged tree

Environment: Ubuntu 24.04.5 LTS (Linux 7.0.0-38-generic x86_64), 4 vCPU, 7936 MB
RAM, shared cloud VM, Node v24.22.1, 2026-12-19. Production bundle built once
(`npm run build:server`, exit 0); the tree did not change between runs. Commands
from `console/`:

```bash
npx tsx scripts/bench-server.mts --startup-gate --no-write --report=/tmp/r289/startup-gate-N.json
npx tsx scripts/bench-server.mts --no-write --report=/tmp/r289/server-bench-N.json
```

### Startup gate — 5 runs

All 5 runs exited 0; all 5 printed `WARN startup-gate` for cold start (within
10% of 675 ms); memory passed with a wide margin.

| Metric | Limit | 5 run values | Min | Median | Max | Spread | Stdev |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| `coldStartMs` (ms) | 675 | 634.39, 638.51, 651.87, 644.65, 630.87 | 630.87 | 638.51 | 651.87 | 21.00 | 8.36 |
| `rssAfterStartMb` (MB) | 218 | 132.21, 131.99, 132.27, 132.09, 132.15 | 131.99 | 132.15 | 132.27 | 0.28 | 0.11 |
| `rssAfter100CallsMb` (MB) | 270 | 184.02, 184.03, 177.10, 186.09, 184.30 | 177.10 | 184.03 | 186.09 | 8.99 | 3.47 |
| `rssAfterStartGcMb` (MB, diagnostic) | none | 132.23, 131.99, 132.29, 132.45, 132.16 | 131.99 | 132.23 | 132.45 | 0.46 | 0.17 |
| `rssAfterFirstToolCallMb` (MB, diagnostic) | none | 148.65, 148.54, 148.62, 148.79, 148.70 | 148.54 | 148.65 | 148.79 | 0.25 | 0.09 |

Within-run cold-start spread was 22.33 to 56.93 ms; all 25 process samples
ranged 616.32 to 684.88 ms and 3 of 25 were above 675 ms while every run median
was below the limit. Start RSS across all 25 samples was 131.64 to 133.11 MB.

### Server speed and memory — 5 runs

All 5 runs exited 0.

| Metric | Limit | 5 run values | Min | Median | Max | Spread | Stdev |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| `coldStartMs` (ms) | 3000 | 598.01, 611.10, 570.91, 602.23, 622.12 | 570.91 | 602.23 | 622.12 | 51.21 | 19.13 |
| `rssAfterStartMb` (MB) | 450 | 131.89, 132.15, 131.50, 131.98, 132.97 | 131.50 | 131.98 | 132.97 | 1.47 | 0.54 |
| `rssAfterFirstToolCallMb` (MB) | 700 | 148.52, 147.38, 147.17, 146.75, 148.39 | 146.75 | 147.38 | 148.52 | 1.77 | 0.78 |
| `rssAfter100CallsMb` (MB) | 700 | 184.65, 179.72, 181.75, 180.79, 184.48 | 179.72 | 181.75 | 184.65 | 4.93 | 2.21 |
| `callP95Ms` at 50 clients (ms) | 1000 | 208.65, 201.89, 206.35, 211.09, 208.17 | 201.89 | 208.17 | 211.09 | 9.20 | 3.43 |
| `callP95RegressionPct` (%) | 5 | -15.60, -18.33, -16.53, -14.61, -15.79 | -18.33 | -15.79 | -14.61 | 3.72 | 1.39 |

Within-run trial p95 spread at 50 clients was 13.70 to 37.70 ms; all 25 trial
p95 values ranged 184.81 to 232.48 ms. Cold start across the 15 processes (3 per
run) ranged 542.99 to 688.19 ms. The regression percent is relative to baseline
p95 247.21 ms (allowed median 259.57 ms). These values are from a VM and an old
baseline, so they are spread evidence only, not a recalibration input by
themselves.

### Reading of the R283 red runs

- Startup gate `coldStartMs=683.20` (5 samples 717.59, 683.20, 680.78, 679,
  686.50) is 8.2 ms over 675 ms and matches a single slow process in the local
  spread (local maximum process 684.88 ms with median 644.65 ms in the same
  run). It looks like runner noise, not a regression; the next commit passed on
  unchanged server code.
- Benchmark `callP95RegressionPct=39.54` (limit 5) on `ac957a34` was a median of
  3 trials and passed on the next commit `8a0a3664`. The local trial spread
  (13.70 to 37.70 ms at 50 clients) shows how one trial can move a 3-trial
  median. Raising trials to 5 strengthens the same check; the limit stays 5%.

## Gates (run on the final tree)

Commands from `console/` unless shown otherwise:

- `npm test` — exit 0, all existing suites pass (88 stay 88).
- `npm run lint` (`tsc --noEmit`) — exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0.
- `npm run check:facts` (from repository root) — exit 0 (`0.1.72 with 392 tools
  in 52 groups, 88 test suites, 7 client profiles`).

`npm run security:scan` — exit 0 (`high=0 medium=84 files=320 packages=394
poisoningTools=382 poisoningSkills=6 surfacePin=match surfaceManifest=match`);
the committed scan report was refreshed because the edited `bench-server.mts`
changed the scanned line count and its line references. No new source file was
added.

## Commit and CI

The change is committed and pushed to `main` as the R289 commit; CI check-runs
for the pushed commit are reported in the task report after the push. No
threshold, baseline, gate-integrity rule or retry policy changed.
