# R339 / T105 — fixed memory recall regression gate

Date: 2026-12-19. Final base: `main` at `0cf58edf` after
`git pull --rebase origin main`; other chats' changes (R332, R333, R335, R337,
R338, R340, R341) were kept. Console version stays `0.1.72`; 387 tools in 52
groups, 88 suites, 7 client profiles, 20 hosts, 6 languages. R339 had no row in
`console/docs/continuous-improvement-tasks.json`, so it was assigned the next
free task ID, `T105` (`process/CI`, `planned: false`, `status: landed`, no
change to the round 32 planned/landed counts). No version bump, no npm
publish, no tag, no force push, no new workflow, no threshold relaxation. The
cold-start 675 ms, Lighthouse and p95 gates were not changed.

## Frozen question set

Unchanged: `console/docs/eval/memory-recall/memory-recall-questions.json` and
its fixtures. SHA-256 checked by the script and the gate before any query:
`c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c`. The gate
also refuses a `--report` file whose `frozenSet.sha256` differs.

## Thresholds in one config file

`console/scripts/memory-recall-gate-config.json` (next to the script):

```json
{
  "schema": "memory-recall-gate-config/v1",
  "thresholds": {
    "ragRecallAt1Min": 0.65,
    "ragRecallAt5Min": 0.85,
    "ragMedianMsMax": 250,
    "ragP95MsMax": 400
  }
}
```

`console/scripts/lib/memory-recall-gate.mts` validates the config and evaluates
a report against those four thresholds. No thresholds are scattered in the
script or tests.

## Script modes and tests

`console/scripts/memory-recall-eval.mts`:

- no flag: measurement run, prints the baseline, exits 0 even when metrics
  are poor;
- `--gate`: measures the frozen set, prints every metric PASS/FAIL, exits 1
  and names every broken threshold;
- `--gate --report=<file>`: evaluates a saved or artificial report without
  running queries (no wall-clock timing involved).

Tests in the existing `console/tests/rag-index-integrity.test.ts` (88 suites
stay 88) use only artificial report JSON with the frozen hash, spawn the CLI,
and assert exit codes and output:

```
PASS R339 memory recall gate: exact thresholds exit 0, each broken threshold prints its metric and exits 1
```

- exact thresholds (`recallAt1 0.65`, `recallAt5 0.85`, `medianMs 250`,
  `p95Ms 400`) -> exit 0, `GATE PASS: 4/4 thresholds met`;
- each threshold broken one at a time (0.64, 0.84, 251 ms, 401 ms) -> exit 1,
  `GATE FAIL:` names that metric.

## Gate result on current main

Command, timed locally:

```
cd console && npx tsx scripts/memory-recall-eval.mts --gate --no-json
```

Result: exit 0, local step duration **81.076 s** (indexing the 393-file /
5,367-chunk corpus dominates the step).

```
label=run
rag recall@1=0.675 recall@5=0.875 median=67.38ms p95=84.188ms
tool_search recall@1=0.9 recall@5=0.9 median=8.199ms p95=17.202ms
frozen_set_sha256=c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c
corpus_files=393 corpus_chunks=5367
GATE rag recall@1: actual=0.675 limit>=0.65 PASS
GATE rag recall@5: actual=0.875 limit>=0.85 PASS
GATE rag median latency: actual=67.38 limit<=250 PASS
GATE rag p95 latency: actual=84.188 limit<=400 PASS
GATE PASS: 4/4 thresholds met
```

## Deliberately broken result

Artificial report (same frozen hash; recall@5 0.80 and p95 420 ms below/over
threshold, recall@1 and median passing):

```
GATE rag recall@1: actual=0.675 limit>=0.65 PASS
GATE rag recall@5: actual=0.8 limit>=0.85 FAIL
GATE rag median latency: actual=141 limit<=250 PASS
GATE rag p95 latency: actual=420 limit<=400 FAIL
GATE FAIL: rag recall@5 actual=0.8 limit>=0.85; rag p95 latency actual=420 limit<=400
BROKEN_EXIT=1
```

## CI and docs

- Added `Memory recall gate` (`npx tsx scripts/memory-recall-eval.mts --gate
  --no-json`) to the existing `Operator console` job in
  `.github/workflows/ci.yml`, after `Run the end-to-end suite`; no new
  workflow.
- Added `console/docs/memory-recall.md` (measurement, gate, thresholds, what
  to do when the gate fails) and linked it from `console/docs/README.md`.
- Added the R339 / T105 entry under `## 0.1.72` in `console/CHANGELOG.md`.
- Refreshed `console/docs/proof-security/dependency-scan.md` after the new
  script/test files (files 335 -> 336, lines 179829 -> 180012, high 0, medium
  96).

## Gates run locally

| Gate | Result |
| --- | --- |
| `npm run lint` (console) | pass |
| `npm run build` (console) | pass |
| focused `tests/rag-index-integrity.test.ts` | pass (RAG, R332, R339) |
| `node agent-env-mcp-server/scripts/verify-docs.mjs` | pass |
| `MCP_AIO_DIR=. node scripts/check-facts.mjs` | pass |
| `npm run security:scan` | pass (high 0, medium 96, files 336) |
| `npm run verify:generated` | pass (6/6 fresh after refresh) |
| `npm test` (console, all 88 suites) | pass (exit 0) |
| CI on `main` | pushed commit check-runs verified after the push |
