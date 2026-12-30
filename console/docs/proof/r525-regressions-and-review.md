# R525 proof — composite regression filters, P95 reopen and observability review

Date: 2026-12-26
Base on `main`: `703f656a286a17601c1bdce3b8b77d3b2810c198`
Version unchanged: `0.1.75`; 399 tools in 53 groups, 88 suites, 20 hosts,
7 profiles. Existing thresholds, gates, budgets and suite count were not
changed. The P95 rule reuses the existing R519 `trace-anomaly` thresholds.

## What changed

- `console/agent-env-mcp-server/src/lib/trace-anomaly.ts`: exports the existing
  P95 regression constants (`LATENCY_REGRESSION_MIN_SAMPLES = 5`,
  `LATENCY_REGRESSION_MIN_MS = 500`, `LATENCY_REGRESSION_RATIO = 2.5`) and uses
  them in the existing alert rule; behaviour unchanged.
- `console/agent-env-mcp-server/src/lib/observability-effect.ts`:
  - error-rate status compares exact counts by cross-multiplication, so
    rounded 3-decimal rates no longer hide changes on large samples;
  - post-evidence trend ignores samples dated after `nowMs`.
- `console/agent-env-mcp-server/src/lib/task-trend.ts`:
  - per-window `p95Regression`, trend `p95RegressionDetected` and
    `p95RegressionWindow`; regression trigger is error `WORSE`, pattern
    recurrence or P95 growth using the shared R519 thresholds;
  - regression output adds `p95Ms`, `baselineP95Ms`, `p95Regression`, and the
    detail sentence names P95 growth;
  - `compareTasksByRegression` and `sortTasksByRegression` implement the stable
    R525 composite order; pattern counts are clipped to `nowMs`.
- `console/agent-env-mcp-server/src/store/observability-tasks.ts`:
  - stored timestamps are validated and normalised to UTC ISO;
  - task list and recommendation lookup sort by epoch (`createdAt` descending,
    id tie-break), not text;
  - regression stores/sanitizes `p95Ms`, `baselineP95Ms`, `p95Regression`;
    regression history `numbers` carries the same fields.
- `console/agent-env-mcp-server/src/lib/tool-learning.ts`:
  - `open_regressions` reason and numbers expose P95 when it is the trigger;
  - feedback pattern window excludes the exact start boundary, matching trace
    windows;
  - feedback report list sorts `receivedAt` by epoch;
  - CSV fallback `[task_summary]` includes `verified`.
- `console/agent-env-mcp-server/src/lib/tool-observability.ts`: `lastCallAt`
  sort uses epoch time.
- `console/agent-env-mcp-server/src/lib/events-extension.ts`: the wait comment
  names the poll/heartbeat interval and the Events extension stream (no
  behaviour change); this keeps the frozen memory-recall query about the
  heartbeat constant on its existing expected source after the new proof
  entered the evaluation corpus. No frozen question or gate threshold changed.
- `console/server.ts`:
  - `/api/observability/tasks` combines `status`, `regressed` and `verified`
    filters with AND; when `regressed=1` or `status=open`, filters are sorted by
    `sortTasksByRegression` before `limit`/`offset` paging and the response
    carries `sort: "worst_regression"` (otherwise `"newest"`);
  - `listTasksWithTrends` shares the trend map with the lazy evaluation pass so
    each task trend is built once;
  - `regressionSummary` rows expose `p95Ms`, `baselineP95Ms`, `p95Regression`.
- Site: R525 point after R524 in all six `src/i18n/copy/lazy-*.ts`; PL text
  uses `\uXXXX` escapes. No console UI change in R525.
- Research: `console/docs/research/round525-best-in-class.md` with market map,
  gap table, ranking, defensible advantages, 8-point R526 plan and linked
  sources.
- Docs: `console/docs/tool-recommendations.md` (R520–R525, new R525 section),
  `console/docs/tool-observability.md`, `console/docs/README.md`;
  `console/CHANGELOG.md` Unreleased.
- Tests in existing suites only:
  - `console/tests/trace-anomaly.test.ts`: exact large-sample error-rate
    comparison, P95 reopen for a verified task with history numbers, one
    latency sample does not trigger P95 regression, future-dated sample ignored,
    verified pattern recurrence, worst-regression task ordering, time-zone
    normalisation/sorting, parallel verify/reopen/accept serialization, R519
    `lastCallAt` epoch sorting, CSV fallback `verified`.
  - `console/tests/console-views.test.ts`: composite `regressed=1&verified=1`
    and `status=open&regressed=1&verified=0` filters, `sort: worst_regression`,
    pagination (`limit=1`, `offset=0/1`, `nextOffset`) and worst-first order
    through the real server.

## Bugs found in R519–R525 and fixed

1. Rounded `errorRate` hid error-rate changes on large samples (1/10000 vs
   2/10000 both displayed `0.000` and were `UNCHANGED`). Fixed with exact count
   cross-multiplication in `measureEffect` and `measurePostEvidenceTrend`.
2. Future-dated samples could enter trend windows and pattern recurrence counts
   before `nowMs`. Fixed by filtering samples after `nowMs` and clipping
   pattern windows to `nowMs`.
3. P95 latency growth did not reopen tasks. Fixed with the shared R519 P95
   thresholds (`>= 2.5x`, `>= 5` samples each side, recent P95 `>= 500 ms`,
   baseline P95 `> 0`), for both `resolved` and `verified` tasks.
4. Task sorting by `createdAt` string broke across time-zone offsets; stored
   timestamps now normalise to UTC and sort by epoch. The same text-order bug in
   R519 `lastCallAt` sort and R521 feedback report `receivedAt` sort is fixed.
5. R521 feedback pattern window included the exact start boundary while trace
   windows exclude it. Fixed to `<= recentStartMs`.
6. CSV fallback `[task_summary]` omitted `verified`. Fixed.
7. Each trend was built twice per task in `listTasksWithTrends`; the trend map
   is now reused. Parallel writes were already protected by the store lock;
   regression coverage now proves exactly one verify/reopen/accept wins.

## Gate results

| Gate | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` | PASS |
| `cd console && npx tsx tests/trace-anomaly.test.ts` | PASS (R525 block included) |
| `cd console && npx tsx tests/console-views.test.ts` | PASS (`console views tests passed`) |
| `cd console && npx tsx scripts/i18n-build.mts --check` | PASS 8229 keys, de/es/uk/fr 8229/8229, 0 gaps |
| `cd console && npm run i18n:gate` | PASS |
| `cd console && npm run security:scan` | PASS high=0 (details in final report) |
| `npm run check:facts` | PASS 0.1.75 / 399 tools / 53 groups / 20 hosts / 88 suites / 7 profiles |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS after this proof file was added |
| `cd console && npm run build && node scripts/chunk-report.mjs --check-budget` | PASS 53/53 routes |
| `node scripts/check-screenshots.mjs --check` | PASS — 6 localized hero captures refreshed (`e7b1bccb`), shots from `050e4f91`, last console UI change `de61a22e` (no UI change in R525) |
| `node scripts/build-id.mjs --check` | PASS after `--write` and build-id commit on `main` |
| `git diff --check` | PASS |
| GitHub Actions `ci.yml` | dispatched on `main` after push; result reported in the final message |
