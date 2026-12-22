# R364 — Round 34 KPI measurement proof

Date: 2026-12-20. Measured `main` at `34804ed7` (`git pull --rebase origin main` before measurement; `git rev-parse HEAD` = `34804ed723152c4699f3e8961346e9c28e61a0ae`). The final docs commit was rebased onto later `main` commits before push; the measurement below was not adjusted. Version stays **0.1.72**; **388 tools in 52 groups**, **88 suites**, **7 profiles** stay unchanged. R364 changes no product code, test, threshold, workflow, dependency or generated artifact; only this proof, the measurement report, the round 35 research and the round 35 rows in `console/docs/continuous-improvement-tasks.json` are added. This proof has no task ID (R364 is not a planned task row).

## Raw command output — measured commit `34804ed7`

### `git rev-parse HEAD`

```text
34804ed723152c4699f3e8961346e9c28e61a0ae
```

### `Server startup and memory gate` — CI job `156070365388` (run `50579857191`)

Command: `npx tsx scripts/bench-server.mts --startup-gate --no-write` (after `npm run build:server`, Node v22.24.0, Ubuntu runner).

```text
COLD run=1/5 ms=485.3 rss=103.2MB rssGc=103.2MB heapUsedGc=29.1MB externalGc=3.7MB
COLD run=2/5 ms=434.5 rss=102.9MB rssGc=103.1MB heapUsedGc=29.1MB externalGc=3.7MB
COLD run=3/5 ms=440.4 rss=103.5MB rssGc=103.5MB heapUsedGc=29.1MB externalGc=3.7MB
COLD run=4/5 ms=439.5 rss=102.3MB rssGc=103.4MB heapUsedGc=29.1MB externalGc=3.7MB
COLD run=5/5 ms=435.5 rss=103.0MB rssGc=103.5MB heapUsedGc=29.1MB externalGc=3.7MB
LATENCY conc= 1 calls=300/trial trials=5 median p50=5.1 p95=8.8 p99=26.0 max=35.5 (p95 trials: 7.47, 7.14, 8.82, 9.9, 8.88 ms)
LATENCY conc=10 calls=300/trial trials=5 median p50=36.1 p95=51.0 p99=58.7 max=66.5 (p95 trials: 50.97, 49.33, 47.86, 60.64, 62.41 ms)
LATENCY conc=50 calls=300/trial trials=5 median p50=166.1 p95=200.5 p99=210.7 max=245.2 (p95 trials: 200.47, 203.15, 217.75, 200.01, 198.4 ms)
TIMING_METRIC gate=startup-memory-gate metric=coldStartMs samples=5 min=434.54 median=439.46 max=485.26 spread=50.72 stdev=21.51 value=439.46 limit=675 ok=PASS runId=50579857191
TIMING_METRIC gate=startup-memory-gate metric=rssAfterStartMb samples=5 min=102.28 median=102.96 max=103.49 spread=1.21 stdev=0.45 value=102.96 limit=218 ok=PASS runId=50579857191
TIMING_METRIC gate=startup-memory-gate metric=rssAfter100CallsMb samples=1 min=152.58 median=152.58 max=152.58 spread=0 stdev=0 value=152.58 limit=270 ok=PASS runId=50579857191
TIMING_METRIC gate=startup-memory-gate metric=rssAfterStartGcMb samples=5 min=103.11 median=103.38 max=103.53 spread=0.42 stdev=0.18 value=103.38 limit=none ok=diagnostic runId=50579857191
TIMING_METRIC gate=startup-memory-gate metric=rssAfterFirstToolCallMb samples=5 min=118.71 median=118.98 max=119.23 spread=0.52 stdev=0.2 value=118.98 limit=none ok=diagnostic runId=50579857191
BENCH cold=439.5ms rssStart=103.0MB rssFirst=119.0MB rss100=152.6MB rssAll=208.9MB median_p95@50=200.5ms (median of 5 trials, 300 calls each, 20 warm-up calls/level excluded)
PASS startup-gate coldStartMs=439.46 (limit 675)
PASS startup-gate rssAfterStartMb=102.96 (limit 218)
PASS startup-gate rssAfter100CallsMb=152.58 (limit 270)
```

### `Server speed and memory` — CI job `156070365675` (run `50579857134`)

Command: `npm run bench:server` (same `bench-server.mts` script, 3 fresh processes, 5 trials of 300 calls).

```text
COLD run=1/3 ms=508.4 rss=104.3MB
COLD run=2/3 ms=467.5 rss=104.4MB
COLD run=3/3 ms=463.8 rss=104.5MB
LATENCY conc= 1 calls=300/trial trials=5 median p50=4.4 p95=6.6 p99=23.4 max=27.0 (p95 trials: 6.72, 6.56, 6.03, 5.75, 7.22 ms)
LATENCY conc=10 calls=300/trial trials=5 median p50=35.7 p95=52.6 p99=58.3 max=58.4 (p95 trials: 52.61, 47.97, 45.01, 52.74, 60.12 ms)
LATENCY conc=50 calls=300/trial trials=5 median p50=163.7 p95=191.6 p99=208.8 max=231.8 (p95 trials: 191.58, 187, 211.57, 189.73, 197.36 ms)
TIMING_METRIC gate=server-bench metric=coldStartMs samples=3 min=463.77 median=467.54 max=508.38 spread=44.61 stdev=24.74 value=467.54 limit=3000 ok=PASS runId=50579857134
TIMING_METRIC gate=server-bench metric=rssAfterStartMb samples=3 min=104.31 median=104.44 max=104.5 spread=0.19 stdev=0.1 value=104.44 limit=450 ok=PASS runId=50579857134
TIMING_METRIC gate=server-bench metric=rssAfterFirstToolCallMb samples=3 min=117.5 median=118.03 max=118.04 spread=0.54 stdev=0.31 value=118.03 limit=700 ok=PASS runId=50579857134
TIMING_METRIC gate=server-bench metric=rssAfter100CallsMb samples=1 min=159.03 median=159.03 max=159.03 spread=0 stdev=0 value=159.03 limit=700 ok=PASS runId=50579857134
TIMING_METRIC gate=server-bench metric=callP95Ms samples=5 min=187 median=191.58 max=211.57 spread=24.57 stdev=9.78 value=191.58 limit=1000 ok=PASS runId=50579857134
TIMING_METRIC gate=server-bench metric=callP95RegressionPct samples=5 min=187 median=191.58 max=211.57 spread=24.57 stdev=9.78 value=-22.5 samplesUnit=ms limit=5 ok=PASS runId=50579857134
BENCH cold=467.5ms rssStart=104.4MB rssFirst=118.0MB rss100=159.0MB rssAll=210.2MB median_p95@50=191.6ms (median of 5 trials, 300 calls each, 20 warm-up calls/level excluded)
PASS threshold coldStartMs=467.54 (limit 3000)
PASS threshold rssAfterStartMb=104.44 (limit 450)
PASS threshold rssAfter100CallsMb=159.03 (limit 700)
PASS threshold callP95Ms=191.58 (limit 1000) [median of 5 trials]
PASS threshold callP95RegressionPct=-22.5 (limit 5) [median of 5 trials]
```

### `Server memory load` — CI job `156070365584` and local run

Command: `npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write`.

CI on `34804ed7`:

```text
CALLS calls=100 rss=140.3MB elapsed=783ms
CALLS calls=300 rss=145.2MB elapsed=1812ms
MEMORY start=104.6MB rss100=140.3MB rss500=—MB rss1000=—MB sessions=146.4MB gc=122.6MB growth=3.5%
PASS memory rssAfter100Mb=140.33 (limit 450)
PASS memory growthFinalVs100Pct=3.49 (limit 15)
PASS memory rssAfterGcVsStartPct=17.23 (limit 20)
```

Local on `34804ed7` (Node v24.22.1, built from the same tree):

```text
CALLS calls=100 rss=132.5MB elapsed=648ms
CALLS calls=300 rss=137.5MB elapsed=1619ms
MEMORY start=100.8MB rss100=132.5MB rss500=—MB rss1000=—MB sessions=137.8MB gc=118.3MB growth=3.7%
PASS memory rssAfter100Mb=132.53 (limit 450)
PASS memory growthFinalVs100Pct=3.73 (limit 15)
PASS memory rssAfterGcVsStartPct=17.32 (limit 20)
```

### Context cost — local on `34804ed7`

Commands: `cd console && npx tsx scripts/context-cost-check.mts --check` and `npx tsx scripts/context-cost-check.mts --live`.

```text
PASS context cost check: 116 USD figures in console/docs/context-cost-model.md match 59 recomputed values within $0.01
live prefix check on console 0.1.72 (in-process local server, temporary home)
  gateway      tools=  5 bytes=   9006 tokens=  2525 table=  2525 estimate=  1855 hash=20d5e3e16315a55b order=ok restart=ok
  minimal      tools= 21 bytes=  41080 tokens= 11626 table= 11626 estimate=  8582 hash=f301afef19edcd5e order=ok restart=ok
  coding       tools= 40 bytes=  71963 tokens= 20559 table= 20559 estimate= 14796 hash=ac9a4fd7e286e2d7 order=ok restart=ok
  orchestrator tools= 57 bytes= 115435 tokens= 32672 table= 32672 estimate= 24300 hash=8ce595fef4be29d1 order=ok restart=ok
  research     tools=180 bytes= 307800 tokens= 87644 table= 87644 estimate= 62740 hash=05fbd14a0777b58b order=ok restart=ok
  ops          tools=227 bytes= 389571 tokens=111213 table=111213 estimate= 79376 hash=d5ab2e90199daac5 order=ok restart=ok
  full         tools=382 bytes= 653182 tokens=187062 table=187062 estimate=132999 hash=c8cf96e462519cd2 order=ok restart=ok
PASS live prefix check: 7 profiles byte-identical across repeat and restart, tokens match the profile table within 1 token, hashes match console/scripts/context-cost-prefix-hashes.json
```

### Memory recall gate — local on `34804ed7` and CI job `156070365597`

Command: `cd console && npx tsx scripts/memory-recall-eval.mts --gate --no-json`.

Local:

```text
rag recall@1=0.675 recall@5=0.875 median=31.126ms p95=34.549ms
tool_search recall@1=0.9 recall@5=0.9 median=5.057ms p95=7.268ms
GATE rag recall@1: actual=0.675 limit>=0.65 PASS
GATE rag recall@5: actual=0.875 limit>=0.85 PASS
GATE rag median latency: actual=31.126 limit<=250 PASS
GATE rag p95 latency: actual=34.549 limit<=400 PASS
GATE PASS: 4/4 thresholds met
```

CI `Operator console` job on `34804ed7` (same runner class as the round 33 previous value; used in the comparison table):

```text
rag recall@1=0.675 recall@5=0.875 median=39.372ms p95=43.014ms
tool_search recall@1=0.9 recall@5=0.9 median=8.151ms p95=14.674ms
GATE rag recall@1: actual=0.675 limit>=0.65 PASS
GATE rag recall@5: actual=0.875 limit>=0.85 PASS
GATE rag median latency: actual=39.372 limit<=250 PASS
GATE rag p95 latency: actual=43.014 limit<=400 PASS
```

### Facts, security scan, npm pack — local on `34804ed7`

```text
$ npm run check:facts
facts match: 0.1.72 with 388 tools in 52 groups, 88 test suites, 7 client profiles

$ cd console && npm run security:scan
security:scan high=0 medium=104 files=360 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match report=docs/proof-security/dependency-scan.md

$ cd agent-env-mcp-server && npm pack --pack-destination /tmp/r364-pack --json
filename: agent-env-mcp-server-0.2.0.tgz
size: 675905
unpackedSize: 2832200
total files (CI npm tarball job 156070365201): 303
shasum: 9a4cf85ee5a7b7fa888465416fd6e464c9d5bb31
integrity: sha512-X2VkpmSaSBkNhWcd+WSCVGCHLYP2mPsk6XuPUbtnwFGpz7FmC2GF6F2WG7clyjCCA4bdZ2BYV7j7BioeVDA0tQ==
```

### Official conformance audit — local on `34804ed7`

Command: `cd console && npx tsx scripts/mcp-conformance-audit.mts --output-dir /tmp/r364-conformance --expected-failures scripts/mcp-conformance-expected-failures.yaml` (exit 0; pinned `@modelcontextprotocol/conformance@0.2.0`).

```text
[audit] server requirements 2026-07-28 ... exit=0
Total: 192 passed, 1 failed
Not scored for 2026-07-28: 13 scenario(s) run, 1 failing. These do not affect conformance.
  ✗ tasks-required-task-error (extension)
...
[audit] server requirements 2025-11-25 ... exit=0
Total: 82 passed, 0 failed
Not scored for 2025-11-25: 3 scenario(s) run, 0 failing. These do not affect conformance.
...
[audit] auth metadata 2026-07-28 exit=0
Passed: 2/2, 0 failed, 0 warnings
[audit] auth metadata 2025-11-25 exit=0
Passed: 2/2, 0 failed, 0 warnings
[audit] baseline entries=1 matched=1 unexpected=0 stale=0
[audit] baseline OK: all failures are expected and no stale entries
```

### Container image — CI job `156070365787` on `34804ed7` (VM has no Docker daemon)

```text
image size budget: 85000000 bytes
image size (amd64): 76911788 bytes (76.91 MB)
layer count (amd64): 11
image size (arm64): 76616160 bytes (76.62 MB)
layer count (arm64): 11
rootfs layers: 11 sum layer bytes: 76899695
pull-to-healthy (local start to healthy; image built locally): 7563 ms
```

### npm package — CI job `156070365201` on `34804ed7`

```text
npm notice filename: agent-env-mcp-server-0.2.0.tgz
npm notice package size: 675.9 kB
npm notice unpacked size: 2.8 MB
npm notice shasum: 9a4cf85ee5a7b7fa888465416fd6e464c9d5bb31
npm notice total files: 303
```

## Previous round 33 (`c13d021b`) raw evidence (downloaded from its CI jobs)

- Startup gate job `155983276552`: `TIMING_METRIC ... coldStartMs samples=5 min=410.44 median=413.62 max=446.68 ... value=413.62 limit=675 ok=PASS`; `rssAfterStartMb=126.78`, `rssAfter100CallsMb=178.60`, `rssAfterStartGcMb=126.85`, `rssAfterFirstToolCallMb=143.05`; `LATENCY conc= 1 ... p95=5.2`; `LATENCY conc=50 ... p95=169.5 (p95 trials: 179.18, 157.57, 173, 165.8, 169.48 ms)`.
- Speed bench job `155983277679`: cold `563.84` (samples 643.83, 563.84, 536.15); `LATENCY conc= 1 ... p95=6.2`; `LATENCY conc=50 ... p95=201.9 (p95 trials: 207.02, 201.93, 214.46, 197.62, 190.94 ms)`; `callP95RegressionPct=-18.32`; `rssAfterStartMb=127.8`, `rssAfter100CallsMb=179.79`.
- Memory load job `155983277274`: `MEMORY start=128.6MB rss100=161.9MB sessions=170.1MB gc=144.9MB growth=4.5%`; `rssAfter100Mb=161.91`, `growthFinalVs100Pct=4.51`, `rssAfterGcVsStartPct=12.66`.
- Operator console job `155983277529` recall: `rag recall@1=0.675 recall@5=0.875 median=37.199ms p95=41.435ms`.
- Security job `155983277425`: `security:scan high=0 medium=96 files=340 packages=391 ...`.
- Container image job `155983277643`: `image size (amd64): 76866360 bytes (76.87 MB)`, `layer count (amd64): 11`, `image size (arm64): 76570556 bytes (76.57 MB)`, `layer count (arm64): 11`, pull-to-healthy `7378 ms`.
- npm tarball job `155983277210`: `package size: 675.9 kB`, `unpacked size: 2.8 MB`, `shasum: 9a4cf85ee5a7b7fa888465416fd6e464c9d5bb31`, `total files: 303`.
- Check-runs on `c13d021b`: 28 total, 26 success, 2 failure (`Deploy production site`, `Page against the repository`). Check-runs on measured `34804ed7`: 27 total, 25 success, 2 failure (same two site checks).

## Gates on the final R364 docs commit

- `cd agent-env-mcp-server && npm run verify:docs` — PASS (links, anchors, task-loop rules).
- `npm run check:facts` — PASS (0.1.72, 388 tools / 52 groups, 88 suites, 7 profiles).
- `cd console && npm run verify:generated` — PASS (6/6 fresh).
- `cd console && npm run security:scan` — PASS (high=0; report matches committed `docs/proof-security/dependency-scan.md`).
- `git diff --check` — clean.
- No test, threshold, version, product code, workflow or generated file changed by R364.
