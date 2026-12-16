/**
 * Root site usage-learning data suite: the generated src/learning-data.ts must
 * match the committed R54 simulation report, its totals and the no-drop check,
 * and the section copy must keep the simulation disclaimer in all six languages.
 *
 * Run from console/:
 *   npx tsx tests/site-learning-data.test.ts
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { LEARNING_CHUNKS, LEARNING_FACTS } from '../../src/learning-data.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

async function main(): Promise<void> {
  const reportText = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'usage-learning.json'), 'utf8')
  const report = JSON.parse(reportText) as {
    generatedAt: string
    stream: { queries: number; calls: number; chunks: number; queriesPerChunk: number }
    chunks: Array<{ chunk: number; queries: number; top1: number; top1Hits: number }>
    totals: { top1: number; baselineTop1: number; firstChunkTop1: number; lastChunkTop1: number; growthPct: number }
    controlSets: Array<{
      id: string
      before: { total: number; top1: number; top3: number; mrr: number }
      after: { total: number; top1: number; top3: number; mrr: number }
      deltaTop1: number
      deltaTop3: number
      deltaMrr: number
      dropped: boolean
    }>
    hard: {
      before: { total: number; top1: number; top3: number; mrr: number }
      after: { total: number; top1: number; top3: number; mrr: number }
      deltaTop1: number
      deltaTop3: number
      deltaMrr: number
      dropped: boolean
    }
    noDropOnExisting: boolean
    tokenReport: { savedBytes: number; maxBytes: number; baselineTop1: number; retryTokensAvoidedEstimate: number }
  }

  // The generated file is sealed to the report, chunk by chunk.
  assert.equal(LEARNING_FACTS.measured, true, 'learning data must be marked measured')
  assert.equal(LEARNING_FACTS.simulated, true, 'learning data must be marked simulated')
  assert.equal(LEARNING_FACTS.generatedAt, report.generatedAt)
  assert.equal(LEARNING_CHUNKS.length, 10)
  assert.equal(LEARNING_CHUNKS.length, report.chunks.length)
  let hits = 0
  let queries = 0
  for (const [index, row] of LEARNING_CHUNKS.entries()) {
    const source = report.chunks[index]
    assert.ok(source, `report chunk ${index + 1} exists`)
    assert.deepEqual(row, { chunk: source.chunk, queries: source.queries, top1: source.top1, hits: source.top1Hits })
    assert.equal(row.chunk, index + 1)
    assert.equal(row.queries, 20)
    assert.equal(Number((row.hits / row.queries).toFixed(3)), row.top1)
    assert.ok(row.top1 >= 0 && row.top1 <= 1)
    hits += row.hits
    queries += row.queries
  }
  assert.equal(queries, 200)
  assert.equal(hits, 157)

  // Totals, baseline and growth in the generated facts.
  assert.equal(LEARNING_FACTS.queries, report.stream.queries)
  assert.equal(LEARNING_FACTS.calls, report.stream.calls)
  assert.equal(LEARNING_FACTS.chunks, report.stream.chunks)
  assert.equal(LEARNING_FACTS.queriesPerChunk, report.stream.queriesPerChunk)
  assert.equal(LEARNING_FACTS.overall, Number((hits / queries).toFixed(3)))
  assert.equal(LEARNING_FACTS.overall, 0.785)
  assert.equal(LEARNING_FACTS.overall, report.totals.top1)
  assert.equal(LEARNING_FACTS.first, report.chunks[0]!.top1)
  assert.equal(LEARNING_FACTS.first, 0.2)
  assert.equal(LEARNING_FACTS.last, report.chunks[report.chunks.length - 1]!.top1)
  assert.equal(LEARNING_FACTS.last, 0.9)
  assert.equal(LEARNING_FACTS.growthPct, report.totals.growthPct)
  assert.equal(LEARNING_FACTS.growthPct, 70)
  assert.equal(LEARNING_FACTS.baseline, 0)
  assert.equal(LEARNING_FACTS.baseline, report.totals.baselineTop1)
  assert.equal(LEARNING_FACTS.hits, hits)
  assert.equal(LEARNING_FACTS.misses, queries - hits)

  // Control1-control8 and the hard set show no drop before and after learning.
  assert.equal(report.noDropOnExisting, true)
  assert.equal(LEARNING_FACTS.noDrop, true)
  assert.equal(report.controlSets.length, 8)
  assert.equal(LEARNING_FACTS.controlSets, 8)
  report.controlSets.forEach((set, index) => {
    assert.equal(set.id, `control${index + 1}`)
    assert.equal(set.dropped, false, `${set.id} must not drop`)
    assert.equal(set.deltaTop1, 0, `${set.id} deltaTop1`)
    assert.equal(set.deltaTop3, 0, `${set.id} deltaTop3`)
    assert.equal(set.deltaMrr, 0, `${set.id} deltaMrr`)
    assert.equal(set.before.total, set.after.total)
    assert.equal(set.before.top1, set.after.top1)
    assert.equal(set.before.top3, set.after.top3)
    assert.equal(set.before.mrr, set.after.mrr)
    assert.ok(set.before.total > 0)
  })
  assert.equal(report.hard.dropped, false, 'hard set must not drop')
  assert.equal(report.hard.deltaTop1, 0)
  assert.equal(report.hard.deltaTop3, 0)
  assert.equal(report.hard.deltaMrr, 0)
  assert.equal(report.hard.before.top1, report.hard.after.top1)
  assert.equal(LEARNING_FACTS.hardQueries, report.hard.before.total)
  assert.equal(LEARNING_FACTS.hardQueries, 66)

  // Local state stays bounded; the report numbers match.
  assert.ok(report.tokenReport.savedBytes > 0)
  assert.ok(report.tokenReport.savedBytes <= report.tokenReport.maxBytes)
  assert.equal(report.tokenReport.baselineTop1, 0)
  assert.equal(LEARNING_FACTS.savedBytes, report.tokenReport.savedBytes)
  assert.equal(LEARNING_FACTS.maxBytes, report.tokenReport.maxBytes)
  assert.equal(LEARNING_FACTS.retryTokensAvoided, report.tokenReport.retryTokensAvoidedEstimate)

  // Documented limits and the generated-file honesty comment.
  assert.equal(LEARNING_FACTS.pinLimit, 5)
  assert.equal(LEARNING_FACTS.decayDays, 7)
  const generated = await readFile(join(root, 'src', 'learning-data.ts'), 'utf8')
  assert.ok(generated.includes('simulation on a local synthetic stream'), 'generated file names the simulation')
  assert.ok(generated.includes('not from live user traffic'), 'generated file says it is not live traffic')

  // The section and its six language copies exist and keep the disclaimer.
  const section = await readFile(join(root, 'src', 'sections', 'Learning.tsx'), 'utf8')
  assert.ok(section.includes('LEARNING_CHUNKS') && section.includes('LEARNING_FACTS'))
  assert.ok(section.includes("id=\"learning\""))
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${code}.ts`), 'utf8')
    assert.ok(copy.includes('learning: {'), `${code} copy has the learning block`)
    assert.ok(copy.includes('simulationBadge:'), `${code} copy marks the simulation`)
    assert.ok(copy.includes('simulationNote:'), `${code} copy explains the simulation`)
    assert.ok(copy.includes('notes: ['), `${code} copy lists the limits`)
    assert.ok(copy.includes('LEARNING_FACTS'), `${code} copy reads the generated facts`)
  }
  const english = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-en.ts'), 'utf8')
  assert.ok(english.includes('not live user results'))
  assert.ok(english.includes('does not make the server understand a request'))

  console.log('site learning data tests passed: 10 chunks, 200 queries, 157 hits, 78.5% overall, 0% baseline, no drop')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
