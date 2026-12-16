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

import { LEARNING_CHUNKS, LEARNING_FACTS, NEXT_STEP_HINT } from '../../src/learning-data.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

async function main(): Promise<void> {
  const reportText = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'usage-learning.json'), 'utf8')
  const nextStepText = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'next-step.json'), 'utf8')
  const nextStepMd = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'next-step.md'), 'utf8')
  const nextStep = JSON.parse(nextStepText) as {
    generatedAt: string
    definition: { minObservations: number; leadRatio: number; maxHintTools: number; onlySuccessful: boolean; metaToolsSkipped: boolean }
    stream: { evaluationTasks: number; queries: number; successfulSteps: number; chunks: number; tasksPerChunk: number }
    comparison: {
      baseline: { wrongSteps: number; tokens: number; wrongTokens: number; hintTokens: number }
      hints: { wrongSteps: number; tokens: number; wrongTokens: number; hintTokens: number; hintsShown: number; hintsFollowed: number }
      wrongStepsRemoved: number
      wrongStepReductionPct: number
      wrongTokensAvoided: number
      hintOverheadTokens: number
      tokensSaved: number
      tokensSavedPct: number
    }
    chunks: Array<{ chunk: number; tasks: number; baselineWrong: number; hintedWrong: number; removed: number; hintTokens: number; tokensSaved: number }>
    noDropOnExisting: boolean
  }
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

  // R63 next-step hint data: sealed to the committed report, Markdown and arithmetic.
  const ns = nextStep.comparison
  assert.equal(NEXT_STEP_HINT.measured, true, 'next-step data must be marked measured')
  assert.equal(NEXT_STEP_HINT.simulated, true, 'next-step data must be marked simulated')
  assert.equal(NEXT_STEP_HINT.generatedAt, nextStep.generatedAt)
  assert.equal(NEXT_STEP_HINT.tasks, 200)
  assert.equal(NEXT_STEP_HINT.tasks, nextStep.stream.evaluationTasks)
  assert.equal(NEXT_STEP_HINT.chunks, 10)
  assert.equal(NEXT_STEP_HINT.chunks, nextStep.stream.chunks)
  assert.equal(NEXT_STEP_HINT.tasksPerChunk, 20)
  assert.equal(NEXT_STEP_HINT.tasksPerChunk, nextStep.stream.tasksPerChunk)
  assert.equal(nextStep.stream.queries, 200)
  assert.equal(nextStep.stream.successfulSteps, 800)
  assert.equal(nextStep.stream.chunks, nextStep.chunks.length)
  assert.equal(nextStep.definition.onlySuccessful, true)
  assert.equal(nextStep.definition.metaToolsSkipped, true)
  assert.equal(NEXT_STEP_HINT.minObservations, 5)
  assert.equal(NEXT_STEP_HINT.minObservations, nextStep.definition.minObservations)
  assert.equal(NEXT_STEP_HINT.leadRatio, 1.5)
  assert.equal(NEXT_STEP_HINT.leadRatio, nextStep.definition.leadRatio)
  assert.equal(NEXT_STEP_HINT.maxTools, 2)
  assert.equal(NEXT_STEP_HINT.maxTools, nextStep.definition.maxHintTools)
  assert.equal(NEXT_STEP_HINT.wrongBefore, 278)
  assert.equal(NEXT_STEP_HINT.wrongBefore, ns.baseline.wrongSteps)
  assert.equal(NEXT_STEP_HINT.wrongAfter, 39)
  assert.equal(NEXT_STEP_HINT.wrongAfter, ns.hints.wrongSteps)
  assert.equal(NEXT_STEP_HINT.wrongRemoved, 239)
  assert.equal(NEXT_STEP_HINT.wrongRemoved, ns.wrongStepsRemoved)
  assert.equal(NEXT_STEP_HINT.wrongReductionPct, 85.97)
  assert.equal(NEXT_STEP_HINT.wrongReductionPct, ns.wrongStepReductionPct)
  assert.equal(NEXT_STEP_HINT.wrongTokensBefore, 132884)
  assert.equal(NEXT_STEP_HINT.wrongTokensBefore, ns.baseline.wrongTokens)
  assert.equal(NEXT_STEP_HINT.wrongTokensAfter, 18642)
  assert.equal(NEXT_STEP_HINT.wrongTokensAfter, ns.hints.wrongTokens)
  assert.equal(NEXT_STEP_HINT.wrongTokensAvoided, 114242)
  assert.equal(NEXT_STEP_HINT.wrongTokensAvoided, ns.wrongTokensAvoided)
  assert.equal(NEXT_STEP_HINT.hintTokens, 9209)
  assert.equal(NEXT_STEP_HINT.hintTokens, ns.hintOverheadTokens)
  assert.equal(NEXT_STEP_HINT.hintTokens, ns.hints.hintTokens)
  assert.equal(NEXT_STEP_HINT.tokensBefore, 301884)
  assert.equal(NEXT_STEP_HINT.tokensBefore, ns.baseline.tokens)
  assert.equal(NEXT_STEP_HINT.tokensAfter, 196851)
  assert.equal(NEXT_STEP_HINT.tokensAfter, ns.hints.tokens)
  assert.equal(NEXT_STEP_HINT.tokensSaved, 105033)
  assert.equal(NEXT_STEP_HINT.tokensSaved, ns.tokensSaved)
  assert.equal(NEXT_STEP_HINT.tokensSavedPct, 34.79)
  assert.equal(NEXT_STEP_HINT.tokensSavedPct, ns.tokensSavedPct)
  assert.equal(NEXT_STEP_HINT.hintsShown, ns.hints.hintsShown)
  assert.equal(NEXT_STEP_HINT.hintsFollowed, ns.hints.hintsFollowed)
  assert.equal(NEXT_STEP_HINT.noDrop, true)
  assert.equal(nextStep.noDropOnExisting, true)
  assert.equal(NEXT_STEP_HINT.wrongBefore - NEXT_STEP_HINT.wrongAfter, NEXT_STEP_HINT.wrongRemoved)
  assert.equal(Number((NEXT_STEP_HINT.wrongRemoved / NEXT_STEP_HINT.wrongBefore * 100).toFixed(2)), NEXT_STEP_HINT.wrongReductionPct)
  assert.equal(NEXT_STEP_HINT.wrongTokensBefore - NEXT_STEP_HINT.wrongTokensAfter, NEXT_STEP_HINT.wrongTokensAvoided)
  assert.equal(NEXT_STEP_HINT.tokensBefore - NEXT_STEP_HINT.tokensAfter, NEXT_STEP_HINT.tokensSaved)
  assert.equal(NEXT_STEP_HINT.wrongTokensAvoided - NEXT_STEP_HINT.hintTokens, NEXT_STEP_HINT.tokensSaved)
  assert.equal(Number((NEXT_STEP_HINT.tokensSaved / NEXT_STEP_HINT.tokensBefore * 100).toFixed(2)), NEXT_STEP_HINT.tokensSavedPct)
  assert.equal(nextStep.chunks.length, 10)
  let nsTasks = 0
  let nsBaselineWrong = 0
  let nsHintedWrong = 0
  let nsRemoved = 0
  let nsHintTokens = 0
  let nsTokensSaved = 0
  for (const [index, chunk] of nextStep.chunks.entries()) {
    assert.equal(chunk.chunk, index + 1)
    assert.equal(chunk.tasks, 20)
    assert.equal(chunk.removed, chunk.baselineWrong - chunk.hintedWrong)
    nsTasks += chunk.tasks
    nsBaselineWrong += chunk.baselineWrong
    nsHintedWrong += chunk.hintedWrong
    nsRemoved += chunk.removed
    nsHintTokens += chunk.hintTokens
    nsTokensSaved += chunk.tokensSaved
  }
  assert.equal(nsTasks, 200)
  assert.equal(nsBaselineWrong, NEXT_STEP_HINT.wrongBefore)
  assert.equal(nsHintedWrong, NEXT_STEP_HINT.wrongAfter)
  assert.equal(nsRemoved, NEXT_STEP_HINT.wrongRemoved)
  assert.equal(nsHintTokens, NEXT_STEP_HINT.hintTokens)
  assert.equal(nsTokensSaved, NEXT_STEP_HINT.tokensSaved)
  for (const line of [
    `| Wrong next steps | ${ns.baseline.wrongSteps} | ${ns.hints.wrongSteps} | -${ns.wrongStepsRemoved} |`,
    `| Wrong-step tokens | ${ns.baseline.wrongTokens} | ${ns.hints.wrongTokens} | -${ns.wrongTokensAvoided} |`,
    `| Hint overhead tokens | 0 | ${ns.hints.hintTokens} | +${ns.hintOverheadTokens} |`,
    `| Total task tokens (queries + steps + wrong steps + hints) | ${ns.baseline.tokens} | ${ns.hints.tokens} | -${ns.tokensSaved} |`,
  ]) {
    assert.ok(nextStepMd.includes(line), `next-step.md keeps the row: ${line}`)
  }
  const nextStepFlat = nextStepMd.replace(/\s+/g, ' ')
  assert.ok(nextStepFlat.includes(`Wrong steps fall by ${NEXT_STEP_HINT.wrongRemoved} (${NEXT_STEP_HINT.wrongReductionPct.toFixed(2)}%)`))
  assert.ok(nextStepFlat.includes(`Net tokens saved: ${NEXT_STEP_HINT.tokensSaved} (${NEXT_STEP_HINT.tokensSavedPct.toFixed(2)}% of the baseline total)`))
  assert.ok(nextStepFlat.includes(`at least ${NEXT_STEP_HINT.minObservations} observations`))
  assert.ok(nextStepFlat.includes(`at least ${NEXT_STEP_HINT.leadRatio}x`))
  assert.ok(nextStepFlat.includes(`at most two names are shown`))

  // The section and its six language copies exist and keep the disclaimer.
  const section = await readFile(join(root, 'src', 'sections', 'Learning.tsx'), 'utf8')
  assert.ok(section.includes('LEARNING_CHUNKS') && section.includes('LEARNING_FACTS') && section.includes('NEXT_STEP_HINT'))
  assert.ok(section.includes('NextStepHintChart'))
  assert.ok(section.includes("id=\"learning\""))
  assert.ok(section.includes('data-learning-next-step'))
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${code}.ts`), 'utf8')
    assert.ok(copy.includes('learning: {'), `${code} copy has the learning block`)
    assert.ok(copy.includes('simulationBadge:'), `${code} copy marks the simulation`)
    assert.ok(copy.includes('simulationNote:'), `${code} copy explains the simulation`)
    assert.ok(copy.includes('notes: ['), `${code} copy lists the limits`)
    assert.ok(copy.includes('LEARNING_FACTS'), `${code} copy reads the generated facts`)
    assert.ok(copy.includes('NEXT_STEP_HINT'), `${code} copy reads the next-step hint data`)
    assert.ok(copy.includes('nextStepTitle:'), `${code} copy has the next-step title`)
    assert.ok(copy.includes('nextStepChartDesc:'), `${code} copy has the next-step chart description`)
    assert.ok(copy.includes('nextStepWhat:'), `${code} copy explains the next-step hint`)
  }
  const english = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-en.ts'), 'utf8')
  assert.ok(english.includes('not live user results'))
  assert.ok(english.includes('does not make the server understand a request'))

  console.log('site learning data tests passed: 10 chunks, 200 queries, 157 hits, 78.5% overall, 0% baseline, no drop; next-step hint 278 -> 39, -85.97% wrong steps, -34.79% net tokens')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
