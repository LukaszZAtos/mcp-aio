/*
  Real data for the R526 charts. The latency rows come from the R364 CI run
  (commit 34804ed7, console/docs/proof/r364-round34-kpi.md: concurrency 1, 10
  and 50). The recommendation effect comes from the R524 verification scenario
  (baseline 4 errors in 6 calls, 4x window 0 errors in 2 calls). Do not edit
  these values by hand without a matching proof file.
*/
export const ROUND526_LATENCY = [
  { concurrency: 1, p50: 5.1, p95: 8.8 },
  { concurrency: 10, p50: 36.1, p95: 51.0 },
  { concurrency: 50, p50: 166.1, p95: 200.5 },
] as const

export const ROUND526_EFFECT = {
  baseline: { calls: 6, errors: 4, errorRatePct: 66.7 },
  after: { calls: 2, errors: 0, errorRatePct: 0 },
} as const
