import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  ModelBenchmarkStore,
  renderLeaderboardMarkdown,
  wilsonLowerBound95,
} from '../agent-env-mcp-server/src/lib/model-benchmark.js'

const tempDir = await mkdtemp(join(tmpdir(), 'model-benchmark-'))
try {
  // 1. Wilson 95% lower bound favors statistically strong 19/20 over noisy 1/1.
  const lbStrong = wilsonLowerBound95(19, 20)
  const lbNoisy = wilsonLowerBound95(1, 1)
  assert.ok(lbStrong > lbNoisy, `expected ${lbStrong} > ${lbNoisy}`)
  assert.equal(wilsonLowerBound95(0, 0), 0)

  const store = new ModelBenchmarkStore(tempDir)
  const digestA = 'abcdef0123456789abcdef0123456789'

  // 2. Validation rejections.
  await assert.rejects(() =>
    store.recordRun({
      month: '2026-13',
      suiteId: 'eval-v1',
      suiteDigestSha256: digestA,
      modelId: 'm-bad',
      provider: 'test',
      taskCount: 10,
      passedCount: 5,
      medianLatencyMs: 100,
      p95LatencyMs: 200,
      totalInputTokens: 100,
      totalOutputTokens: 50,
      totalCostUsd: 0.01,
    }),
  )
  await assert.rejects(() =>
    store.recordRun({
      month: '2026-12',
      suiteId: 'eval-v1',
      suiteDigestSha256: digestA,
      modelId: 'm-bad',
      provider: 'test',
      taskCount: 5,
      passedCount: 6,
      medianLatencyMs: 100,
      p95LatencyMs: 200,
      totalInputTokens: 100,
      totalOutputTokens: 50,
      totalCostUsd: 0.01,
    }),
  )
  await assert.rejects(() =>
    store.recordRun({
      month: '2026-12',
      suiteId: 'eval-v1',
      suiteDigestSha256: 'not-hex',
      modelId: 'm-bad',
      provider: 'test',
      taskCount: 5,
      passedCount: 3,
      medianLatencyMs: 100,
      p95LatencyMs: 200,
      totalInputTokens: 100,
      totalOutputTokens: 50,
      totalCostUsd: 0.01,
    }),
  )
  await assert.rejects(() =>
    store.recordRun({
      month: '2026-12',
      suiteId: 'eval-v1',
      suiteDigestSha256: digestA,
      modelId: 'm-bad',
      provider: 'test',
      taskCount: 5,
      passedCount: 3,
      medianLatencyMs: 100,
      p95LatencyMs: 200,
      totalInputTokens: 100,
      totalOutputTokens: 50,
      totalCostUsd: -0.5,
    }),
  )
  await assert.rejects(() =>
    store.recordRun({
      month: '2026-12',
      suiteId: 'eval-v1',
      suiteDigestSha256: digestA,
      modelId: 'm-bad',
      provider: 'test',
      taskCount: 5,
      passedCount: 3,
      medianLatencyMs: 500,
      p95LatencyMs: 200,
      totalInputTokens: 100,
      totalOutputTokens: 50,
      totalCostUsd: 0.05,
    }),
    /p95LatencyMs/,
  )

  // 3. Seed December & November runs.
  await store.recordRun({
    month: '2026-12',
    suiteId: 'eval-v1',
    suiteDigestSha256: digestA,
    modelId: 'model-noisy',
    provider: 'prov-a',
    taskCount: 1,
    passedCount: 1,
    medianLatencyMs: 90,
    p95LatencyMs: 110,
    totalInputTokens: 500,
    totalOutputTokens: 200,
    totalCostUsd: 0.005,
  })
  await store.recordRun({
    month: '2026-12',
    suiteId: 'eval-v1',
    suiteDigestSha256: digestA,
    modelId: 'model-strong-expensive',
    provider: 'prov-b',
    taskCount: 20,
    passedCount: 19,
    medianLatencyMs: 420,
    p95LatencyMs: 850,
    totalInputTokens: 12000,
    totalOutputTokens: 4000,
    totalCostUsd: 1.9,
  })
  await store.recordRun({
    month: '2026-12',
    suiteId: 'eval-v1',
    suiteDigestSha256: digestA,
    modelId: 'model-strong-cheap',
    provider: 'prov-c',
    taskCount: 20,
    passedCount: 19,
    medianLatencyMs: 210,
    p95LatencyMs: 390,
    totalInputTokens: 11000,
    totalOutputTokens: 3500,
    totalCostUsd: 0.38,
  })
  await store.recordRun({
    month: '2026-11',
    suiteId: 'eval-v1',
    suiteDigestSha256: digestA,
    modelId: 'model-nov-only',
    provider: 'prov-d',
    taskCount: 10,
    passedCount: 10,
    medianLatencyMs: 150,
    p95LatencyMs: 250,
    totalInputTokens: 5000,
    totalOutputTokens: 1500,
    totalCostUsd: 0.1,
  })

  const dec = await store.buildLeaderboard({ month: '2026-12', suiteId: 'eval-v1' })
  assert.equal(dec.totalRuns, 3)
  assert.equal(dec.totalModels, 3)
  // Tie on Wilson LB & pass rate -> cheaper cost/passed ranks #1!
  assert.equal(dec.entries[0]?.modelId, 'model-strong-cheap')
  assert.equal(dec.entries[0]?.rank, 1)
  assert.equal(dec.entries[1]?.modelId, 'model-strong-expensive')
  assert.equal(dec.entries[2]?.modelId, 'model-noisy')

  const nov = await store.buildLeaderboard({ month: '2026-11' })
  assert.equal(nov.totalModels, 1)
  assert.equal(nov.entries[0]?.modelId, 'model-nov-only')

  const md = renderLeaderboardMarkdown(dec)
  assert.ok(md.includes('# Model Benchmark Leaderboard (month=2026-12, suite=eval-v1)'))
  assert.ok(md.includes('model-strong-cheap'))
  assert.ok(md.includes('abcdef012345'))
  assert.ok(md.includes('Wilson 95%'))

  // Markdown table cells escape pipes and newlines from provider/model metadata.
  const trickyMd = renderLeaderboardMarkdown({
    ...dec,
    suiteId: 'suite|one',
    entries: [{ ...dec.entries[0]!, modelId: 'model|pipe', provider: 'prov\nnext' }],
  })
  assert.ok(trickyMd.includes('suite=\\|one') || trickyMd.includes('suite=suite\\|one'))
  assert.ok(trickyMd.includes('`model\\|pipe`'))
  assert.ok(trickyMd.includes('prov next'))
  assert.equal(trickyMd.split('\n').some((line) => line.startsWith('| 1 |') && line.endsWith('|')), true)

  // 4. Task-weighted median latency & per-task normalized qualityPerDollar.
  await store.recordRun({
    month: '2026-10',
    suiteId: 'weight-suite',
    suiteDigestSha256: digestA,
    modelId: 'model-weighted',
    provider: 'prov-w',
    taskCount: 1,
    passedCount: 1,
    medianLatencyMs: 1000,
    p95LatencyMs: 1200,
    totalInputTokens: 100,
    totalOutputTokens: 50,
    totalCostUsd: 0.01,
  })
  await store.recordRun({
    month: '2026-10',
    suiteId: 'weight-suite',
    suiteDigestSha256: digestA,
    modelId: 'model-weighted',
    provider: 'prov-w',
    taskCount: 99,
    passedCount: 99,
    medianLatencyMs: 100,
    p95LatencyMs: 180,
    totalInputTokens: 9900,
    totalOutputTokens: 4950,
    totalCostUsd: 0.99,
  })
  const weighted = await store.buildLeaderboard({ month: '2026-10', suiteId: 'weight-suite' })
  assert.equal(weighted.entries[0]?.medianLatencyMs, 109)

  await store.recordRun({
    month: '2026-09',
    suiteId: 'qpd-suite',
    suiteDigestSha256: digestA,
    modelId: 'model-x',
    provider: 'prov-x',
    taskCount: 20,
    passedCount: 16,
    medianLatencyMs: 200,
    p95LatencyMs: 300,
    totalInputTokens: 2000,
    totalOutputTokens: 1000,
    totalCostUsd: 0.4,
  })
  const qpdOnce = await store.buildLeaderboard({ month: '2026-09', suiteId: 'qpd-suite' })
  const e1 = qpdOnce.entries[0]!
  assert.equal(e1.qualityPerDollar, Math.round((e1.wilsonLowerBound95 / e1.avgCostUsdPerTask) * 10000) / 10000)
  await store.recordRun({
    month: '2026-09',
    suiteId: 'qpd-suite',
    suiteDigestSha256: digestA,
    modelId: 'model-x',
    provider: 'prov-x',
    taskCount: 20,
    passedCount: 16,
    medianLatencyMs: 200,
    p95LatencyMs: 300,
    totalInputTokens: 2000,
    totalOutputTokens: 1000,
    totalCostUsd: 0.4,
  })
  const qpdTwice = await store.buildLeaderboard({ month: '2026-09', suiteId: 'qpd-suite' })
  const e2 = qpdTwice.entries[0]!
  assert.equal(e2.avgCostUsdPerTask, e1.avgCostUsdPerTask)
  assert.equal(e2.qualityPerDollar, Math.round((e2.wilsonLowerBound95 / e2.avgCostUsdPerTask) * 10000) / 10000)
  assert.ok(e2.qualityPerDollar! >= e1.qualityPerDollar!, 'adding an identical run must not halve qualityPerDollar')

  console.log('PASS model-benchmark tests (Wilson 95% ranking, cost tie-break, weighted latency, normalized qualityPerDollar, validation rejects, monthly filter, Markdown export)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
