# The call-p95 regression check only blocks when the baseline describes the run (proof)

Date: 2026-12-25. Started from `main` at `26402f31`. No threshold, no limit and
no baseline value was changed: `maxP95RegressionPct` stays 5, the baseline stays
`startup-baseline.json` with p95 247.21 ms, and `callP95Ms` stays 1000 ms.

## The failure that started this

`Server speed and memory` failed on PR #21 (run `51783661099`, job `160088685673`)
with `FAIL threshold callP95RegressionPct=7.65 (limit 5)`. That pull request
changed three files and five lines: an error message in two tool handlers and
its test. The same job on `main` at the same time reported `-22.85%` with the
same server code.

## What the gate was comparing

`console/docs/proof-agent-ux/startup-baseline.json` was generated on
2026-12-16 with:

| | Baseline (`startup-baseline.json`) | CI run (`ubuntu-latest`) |
| --- | --- | --- |
| Node | v24.22.1 | v22.24.0 |
| kernel | 4.19.0-gvisor | 7.0.0-1024-azure |
| memory | 8192 MB | 15983 MB |
| calls per level | 100 | 300 |
| excluded warm-up calls | 1 | 600 per level |
| trials at 50 clients | 1 | 45, across 3 fresh processes |

Both the machine and the load methodology changed after that file was written,
so the percentage mixes a host difference, a warm-up difference and a trial-count
difference into one number judged against a 5% limit.

## Spread of the same number on unchanged server code

Seven `Server speed and memory` jobs from 2026-12-25, each reporting the median
of 45 trials at 50 clients against the same 247.21 ms baseline:

| run | Node | median p95 @50 | `callP95RegressionPct` | cold start |
| --- | --- | ---: | ---: | ---: |
| 51780597313 | v22.24.0 | 162.1 ms | −34.44% | 399.3 ms |
| 51780147351 | v22.24.0 | 159.1 ms | −35.65% | 400.1 ms |
| 51779806308 | v22.24.0 | 239.0 ms | −3.34% | 613.0 ms |
| 51780198428 | v22.24.0 | 231.5 ms | −6.35% | 600.6 ms |
| 51780405146 | v22.24.0 | 253.2 ms | +2.43% | 586.0 ms |
| 51781350996 | v22.24.0 | 190.7 ms | −22.85% | 487.1 ms |
| 51783661099 | v22.24.0 | 266.1 ms | **+7.65% (red)** | 606.2 ms |

The range of the percentage on one code base is 43 points, and cold start tracks
it (399 ms when the percentage was −35.65%, 613 ms when it was −3.34%): the host
itself moved by more than half. A 5% limit inside that band cannot separate a
change from a machine, so the check was red or green by luck.

## The rule now

`console/scripts/lib/bench-regression.mts` (`compareRegression`) decides whether
the percentage may block, from the two files themselves:

- environment: `platform`, `release`, `arch`, `cpus`, `totalMemMb` and the Node
  major must all match the baseline;
- methodology: `callsPerLevel`, `trialsPerLevel`, `latencyProcesses` and
  `warmupCalls` must all match the baseline.

A field the baseline does not record — the trial count, the process count, the
warm-up count, all of which predate the current methodology — counts as a
mismatch, so an old baseline can never silently vouch for a different method.
When everything matches, `p95 <= baseline * 1.05` blocks exactly as before. When
something differs, the percentage is still computed, printed as
`PASS threshold callP95RegressionPct=… — reported only, the limit is not
enforced: <every reason>`, raised as a `::warning` in Actions, and written into
`startup.json` and `startup.md` with the same reasons and the regeneration
command. The absolute thresholds (`callP95Ms` 1000 ms, RSS 450/700 MB, cold start
3000 ms) keep failing the job on their own, unchanged.

## How the limit starts blocking again

`.github/workflows/bench-baseline.yml` (manual `Bench baseline`) runs
`npx tsx scripts/bench-server.mts --write-baseline` on `ubuntu-latest` with the
checked-in config and uploads `startup-baseline.json` as an artifact. Committing
that file makes the environment and methodology match on every later run, so the
5% limit blocks again with no change to this rule, the limit or the thresholds.
The workflow never commits by itself: a gate must not rewrite its own baseline.

## Verification

Unit cases in `console/tests/bench-regression-gate.test.ts` (9 tests, green):
a comparable run inside the limit passes, a comparable run above it fails, the
boundary at 259.57/259.58 ms behaves, the committed baseline reports instead of
enforcing, a methodology mismatch alone reports, an environment field the
baseline does not record reports, a missing environment or methodology reports
instead of passing, a zero baseline does not divide by zero, and only a differing
Node major counts as a Node mismatch.

End to end, the same numbers as run `51783661099` through the new rule:
`currentP95Ms` 266.11 against `baselineP95Ms` 247.21 gives `actualPct` 7.65,
`allowedP95Ms` 259.57 and `ok: true` with the note naming the kernel, memory,
Node major and methodology differences, while the same 266.11 ms against a
matching baseline gives `ok: false`.

`npm run security:scan` was regenerated with this change because the scan counts
source lines, and `npx tsc --noEmit` plus the console suites cover the wiring.

## Risk note

The loss is real but small and named: a 5–20% server slowdown that is uniform
across concurrency levels would now be reported rather than failed, until a
baseline for the CI image exists, because the current comparison cannot see it
through the host difference. What is not lost: a gross slowdown still trips
`callP95Ms` at 1000 ms, memory and cold-start regressions still fail on every
run, and the percentage keeps being printed, recorded and warned about. The
alternative — leaving the gate as it was — fails random pull requests for reasons
the pull request did not cause, which is the failure mode this repository has
already fixed twice (the daily live-site check and the orphaned browser wait).
