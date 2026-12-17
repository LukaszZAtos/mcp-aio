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

import { FAILURE_LEARNING, LEARNING_CHUNKS, LEARNING_FACTS, NEXT_STEP_HINT } from '../../src/learning-data.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

async function main(): Promise<void> {
  const reportText = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'usage-learning.json'), 'utf8')
  const nextStepText = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'next-step.json'), 'utf8')
  const nextStepMd = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'next-step.md'), 'utf8')
  const failureText = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'failure-learning.json'), 'utf8')
  const failureMd = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'failure-learning.md'), 'utf8')
  const failure = JSON.parse(failureText) as {
    generatedAt: string
    definition: {
      tasks: number
      tasksPerKind: number
      mistakeTypes: string[]
      hints: string
      guessCorrectRateWhenNoHelpfulHint: number
      misleadingRule: string
      tokenModel: { errorStepTokens: number; successStepTokens: number; searchStepTokens: number }
      timeModelMs: { failedStep: number; successStep: number; searchStep: number }
      noToolRequests: string[]
    }
    comparison: {
      failedCalls: { before: number; after: number; removed: number }
      tokens: {
        before: number
        after: number
        saved: number
        savedPct: number
        breakdownBefore: { failed: number; hints: number; success: number; search: number }
        breakdownAfter: { failed: number; hints: number; success: number; search: number }
      }
      timeMs: { before: number; after: number; saved: number; savedPct: number; avgTaskBefore: number; avgTaskAfter: number }
      hints: {
        total: number
        shown: number
        helpful: number
        misleading: number
        missed: number
        helpfulRate: number
        misleadingRate: number
        noToolChecked: number
        noToolFalseHints: number
        allMisleadingRate: number
        thresholdOk: boolean
      }
      byKind: Array<{ mistake: string; kind: string; tasks: number; helpful: number; misleading: number; missed: number }>
      failuresByKindBefore: Record<string, number>
      failuresByKindAfter: Record<string, number>
      initialTasks: number
    }
    report: {
      failures: { total: number; inTtl: number; withHint: number; withHintTotal: number; byKind: Record<string, number> }
      fileBytes: number
      maxBytes: number
    }
    controlSets: Array<{
      id: string
      role: string
      before: { total: number; top1: number; top3: number; mrr: number }
      after: { total: number; top1: number; top3: number; mrr: number }
      dropped: boolean
      matchesR63: boolean
    }>
    hard: {
      before: { total: number; top1: number; top3: number; mrr: number }
      after: { total: number; top1: number; top3: number; mrr: number }
      dropped: boolean
      matchesR63: boolean
    }
    scale: {
      rows: Array<{
        multiplier: number
        tools: number
        before: { total: number; top1: number; top3: number; mrr: number }
        after: { total: number; top1: number; top3: number; mrr: number }
        dropped: boolean
        matchesR63: boolean
      }>
      dropped: boolean
    }
    noDropOnExisting: boolean
  }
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

  // R69 failure-learning data: sealed to the report, Markdown, arithmetic and thresholds.
  const fl = failure.comparison
  assert.equal(FAILURE_LEARNING.measured, true, 'failure-learning data must be marked measured')
  assert.equal(FAILURE_LEARNING.simulated, true, 'failure-learning data must be marked simulated')
  assert.equal(FAILURE_LEARNING.generatedAt, failure.generatedAt)
  assert.equal(FAILURE_LEARNING.tasks, 200)
  assert.equal(FAILURE_LEARNING.tasks, failure.definition.tasks)
  assert.equal(FAILURE_LEARNING.tasksPerKind, 50)
  assert.equal(FAILURE_LEARNING.tasksPerKind, failure.definition.tasksPerKind)
  assert.equal(FAILURE_LEARNING.mistakeKinds, 4)
  assert.equal(FAILURE_LEARNING.mistakeKinds, failure.definition.mistakeTypes.length)
  assert.equal(failure.definition.mistakeTypes.length * failure.definition.tasksPerKind, failure.definition.tasks)
  assert.equal(failure.definition.noToolRequests.length, 40)
  assert.equal(failure.definition.guessCorrectRateWhenNoHelpfulHint, 0.5)
  const failureMaxNames = Number(/up to (\d+) close catalog names/.exec(failure.definition.hints)?.[1])
  const failureMisleadingLimit = Number(/more than (\d+)% of shown hints/.exec(failure.definition.misleadingRule)?.[1])
  assert.equal(failureMaxNames, 2)
  assert.equal(FAILURE_LEARNING.maxCloseNames, failureMaxNames)
  assert.equal(failureMisleadingLimit, 10)
  assert.equal(FAILURE_LEARNING.misleadingLimitPct, failureMisleadingLimit)
  assert.equal(FAILURE_LEARNING.failedBefore, 297)
  assert.equal(FAILURE_LEARNING.failedBefore, fl.failedCalls.before)
  assert.equal(FAILURE_LEARNING.failedAfter, 200)
  assert.equal(FAILURE_LEARNING.failedAfter, fl.failedCalls.after)
  assert.equal(FAILURE_LEARNING.failedRemoved, 97)
  assert.equal(FAILURE_LEARNING.failedRemoved, fl.failedCalls.removed)
  assert.equal(FAILURE_LEARNING.failedReductionPct, 32.66)
  assert.equal(FAILURE_LEARNING.failedReductionPct, Number((FAILURE_LEARNING.failedRemoved / FAILURE_LEARNING.failedBefore * 100).toFixed(2)))
  assert.equal(FAILURE_LEARNING.tokensBefore, 95314)
  assert.equal(FAILURE_LEARNING.tokensBefore, fl.tokens.before)
  assert.equal(FAILURE_LEARNING.tokensAfter, 43809)
  assert.equal(FAILURE_LEARNING.tokensAfter, fl.tokens.after)
  assert.equal(FAILURE_LEARNING.tokensSaved, 51505)
  assert.equal(FAILURE_LEARNING.tokensSaved, fl.tokens.saved)
  assert.equal(FAILURE_LEARNING.tokensSavedPct, 54.04)
  assert.equal(FAILURE_LEARNING.tokensSavedPct, Number((fl.tokens.savedPct * 100).toFixed(2)))
  assert.equal(FAILURE_LEARNING.hintTokens, 3009)
  assert.equal(FAILURE_LEARNING.hintTokens, fl.tokens.breakdownAfter.hints)
  assert.equal(FAILURE_LEARNING.helpfulHints, 200)
  assert.equal(FAILURE_LEARNING.helpfulHints, fl.hints.helpful)
  assert.equal(FAILURE_LEARNING.misleadingHints, 0)
  assert.equal(FAILURE_LEARNING.misleadingHints, fl.hints.misleading)
  assert.equal(FAILURE_LEARNING.noToolChecked, 40)
  assert.equal(FAILURE_LEARNING.noToolChecked, fl.hints.noToolChecked)
  assert.equal(FAILURE_LEARNING.noToolFalseHints, 0)
  assert.equal(FAILURE_LEARNING.noToolFalseHints, fl.hints.noToolFalseHints)
  assert.equal(FAILURE_LEARNING.noDrop, true)
  assert.equal(failure.noDropOnExisting, true)
  assert.equal(fl.hints.total, 200)
  assert.equal(fl.hints.shown, 200)
  assert.equal(fl.hints.missed, 0)
  assert.equal(fl.hints.helpfulRate, 1)
  assert.equal(fl.hints.misleadingRate, 0)
  assert.equal(fl.hints.allMisleadingRate, 0)
  assert.equal(fl.hints.thresholdOk, true)
  assert.equal(fl.initialTasks, 200)
  assert.equal(FAILURE_LEARNING.failedBefore - FAILURE_LEARNING.failedAfter, FAILURE_LEARNING.failedRemoved)
  assert.equal(FAILURE_LEARNING.tokensBefore - FAILURE_LEARNING.tokensAfter, FAILURE_LEARNING.tokensSaved)
  assert.equal(Number((FAILURE_LEARNING.tokensSaved / FAILURE_LEARNING.tokensBefore * 100).toFixed(2)), FAILURE_LEARNING.tokensSavedPct)
  assert.equal(fl.tokens.breakdownBefore.failed + fl.tokens.breakdownBefore.hints + fl.tokens.breakdownBefore.success + fl.tokens.breakdownBefore.search, FAILURE_LEARNING.tokensBefore)
  assert.equal(fl.tokens.breakdownAfter.failed + fl.tokens.breakdownAfter.hints + fl.tokens.breakdownAfter.success + fl.tokens.breakdownAfter.search, FAILURE_LEARNING.tokensAfter)
  assert.equal(fl.tokens.breakdownBefore.hints, 0)
  assert.equal(fl.tokens.breakdownBefore.failed - fl.tokens.breakdownAfter.failed - FAILURE_LEARNING.hintTokens + (fl.tokens.breakdownBefore.search - fl.tokens.breakdownAfter.search), FAILURE_LEARNING.tokensSaved)
  assert.equal(fl.tokens.breakdownBefore.failed, fl.failedCalls.before * failure.definition.tokenModel.errorStepTokens)
  assert.equal(fl.tokens.breakdownAfter.failed, fl.failedCalls.after * failure.definition.tokenModel.errorStepTokens)
  assert.equal(fl.tokens.breakdownBefore.success, failure.definition.tasks * failure.definition.tokenModel.successStepTokens)
  assert.equal(fl.tokens.breakdownAfter.success, failure.definition.tasks * failure.definition.tokenModel.successStepTokens)
  assert.equal(fl.tokens.breakdownAfter.search, 0)
  assert.equal(fl.timeMs.before - fl.timeMs.after, fl.timeMs.saved)
  assert.equal(fl.timeMs.before, 215060)
  assert.equal(fl.timeMs.after, 120000)
  assert.equal(fl.timeMs.saved, 95060)
  assert.equal(fl.timeMs.savedPct, 0.442)
  assert.equal(fl.timeMs.avgTaskBefore, 1075)
  assert.equal(fl.timeMs.avgTaskAfter, 600)
  assert.equal(fl.timeMs.before, fl.failedCalls.before * failure.definition.timeModelMs.failedStep + failure.definition.tasks * failure.definition.timeModelMs.successStep + (fl.tokens.breakdownBefore.search / failure.definition.tokenModel.searchStepTokens) * failure.definition.timeModelMs.searchStep)
  assert.equal(fl.timeMs.after, fl.failedCalls.after * failure.definition.timeModelMs.failedStep + failure.definition.tasks * failure.definition.timeModelMs.successStep)
  assert.equal(fl.hints.helpful + fl.hints.misleading + fl.hints.missed, fl.hints.shown)
  assert.equal(fl.hints.helpfulRate, Number((fl.hints.helpful / fl.hints.shown).toFixed(4)))
  assert.equal(fl.hints.misleadingRate, Number((fl.hints.misleading / fl.hints.shown).toFixed(4)))
  assert.equal(fl.hints.allMisleadingRate, Number(((fl.hints.misleading + fl.hints.noToolFalseHints) / (fl.hints.shown + fl.hints.noToolChecked)).toFixed(4)))
  assert.equal(fl.hints.noToolChecked, failure.definition.noToolRequests.length)
  assert.ok(fl.hints.misleadingRate <= failureMisleadingLimit / 100)
  assert.ok(fl.hints.allMisleadingRate <= failureMisleadingLimit / 100)
  assert.equal(fl.byKind.length, 4)
  let flKindTasks = 0
  let flKindHelpful = 0
  let flKindMisleading = 0
  let flKindMissed = 0
  for (const row of fl.byKind) {
    assert.equal(row.tasks, 50)
    assert.ok(row.helpful >= 0 && row.helpful <= row.tasks)
    assert.ok(row.helpful + row.misleading + row.missed <= row.tasks)
    assert.ok(failureMd.includes(`| ${row.mistake} | ${row.tasks} | ${row.helpful} | ${row.misleading} | ${row.missed} |`), `failure-learning.md keeps the row for ${row.mistake}`)
    flKindTasks += row.tasks
    flKindHelpful += row.helpful
    flKindMisleading += row.misleading
    flKindMissed += row.missed
  }
  assert.equal(flKindTasks, FAILURE_LEARNING.tasks)
  assert.equal(flKindHelpful, FAILURE_LEARNING.helpfulHints)
  assert.equal(flKindMisleading, FAILURE_LEARNING.misleadingHints)
  assert.equal(flKindMissed, fl.hints.missed)
  const failureKinds = ['unknown_tool', 'invalid_arguments', 'missing_field', 'wrong_type']
  let flBeforeSum = 0
  let flAfterSum = 0
  for (const kind of failureKinds) {
    assert.ok(Number.isInteger(fl.failuresByKindBefore[kind]))
    assert.ok(Number.isInteger(fl.failuresByKindAfter[kind]))
    assert.ok(fl.failuresByKindAfter[kind]! <= fl.failuresByKindBefore[kind]!)
    flBeforeSum += fl.failuresByKindBefore[kind]!
    flAfterSum += fl.failuresByKindAfter[kind]!
    assert.equal(failure.report.failures.byKind[kind], fl.failuresByKindAfter[kind])
  }
  assert.equal(flBeforeSum, FAILURE_LEARNING.failedBefore)
  assert.equal(flAfterSum, FAILURE_LEARNING.failedAfter)
  assert.equal(failure.report.failures.total, FAILURE_LEARNING.failedAfter)
  assert.equal(failure.report.failures.inTtl, 200)
  assert.equal(failure.report.failures.withHint, 200)
  assert.equal(failure.report.failures.withHintTotal, 200)
  assert.ok(failure.report.fileBytes > 0 && failure.report.fileBytes <= failure.report.maxBytes)
  assert.equal(failure.controlSets.length, 10)
  for (const [index, set] of failure.controlSets.entries()) {
    assert.equal(set.id, `control${index + 1}`)
    assert.equal(set.dropped, false, `${set.id} must not drop`)
    assert.equal(set.matchesR63, true, `${set.id} must match R63`)
    assert.deepEqual(set.after, set.before, `${set.id} before/after must match`)
    assert.ok(failureMd.includes(`| ${set.id} | ${set.role} | ${(set.before.top1 * 100).toFixed(1)}% | ${(set.before.top3 * 100).toFixed(1)}% | ${set.before.mrr.toFixed(3)} | yes | no |`), `failure-learning.md keeps the ${set.id} row`)
  }
  assert.equal(failure.hard.dropped, false)
  assert.equal(failure.hard.matchesR63, true)
  assert.deepEqual(failure.hard.after, failure.hard.before)
  assert.equal(failure.scale.dropped, false)
  assert.equal(failure.scale.rows.length, 3)
  assert.deepEqual(failure.scale.rows.map((row) => row.multiplier), [1, 3, 5])
  for (const row of failure.scale.rows) {
    assert.equal(row.dropped, false)
    assert.equal(row.matchesR63, true)
    assert.deepEqual(row.after, row.before)
    assert.ok(failureMd.includes(`| x${row.multiplier} | ${row.tools} | ${(row.before.top1 * 100).toFixed(1)}% | ${(row.before.top3 * 100).toFixed(1)}% | ${row.before.mrr.toFixed(3)} | yes | no |`), `failure-learning.md keeps the x${row.multiplier} row`)
  }
  for (const line of [
    `| Failed calls (initial ${fl.initialTasks} included) | ${fl.failedCalls.before} | ${fl.failedCalls.after} | -${fl.failedCalls.removed} |`,
    `| Failed-step tokens | ${fl.tokens.breakdownBefore.failed} | ${fl.tokens.breakdownAfter.failed} | -${fl.tokens.breakdownBefore.failed - fl.tokens.breakdownAfter.failed} |`,
    `| Hint overhead tokens | 0 | ${fl.tokens.breakdownAfter.hints} | +${fl.tokens.breakdownAfter.hints} |`,
    `| Total task tokens | ${fl.tokens.before} | ${fl.tokens.after} | -${fl.tokens.saved} |`,
    `| Total task time (model, ms) | ${fl.timeMs.before} | ${fl.timeMs.after} | -${fl.timeMs.saved} |`,
    `| Average task time (model, ms) | ${fl.timeMs.avgTaskBefore} | ${fl.timeMs.avgTaskAfter} | -${fl.timeMs.avgTaskBefore - fl.timeMs.avgTaskAfter} |`,
  ]) {
    assert.ok(failureMd.includes(line), `failure-learning.md keeps the row: ${line}`)
  }
  const failureFlat = failureMd.replace(/\s+/g, ' ')
  assert.ok(failureFlat.includes(`Failed calls fall by ${fl.failedCalls.removed} (${(fl.failedCalls.removed / fl.failedCalls.before * 100).toFixed(1)}%). Total tokens fall by ${fl.tokens.saved} (${(fl.tokens.saved / fl.tokens.before * 100).toFixed(1)}%). Model step time falls by ${fl.timeMs.saved} ms (${(fl.timeMs.saved / fl.timeMs.before * 100).toFixed(1)}%), average ${fl.timeMs.avgTaskBefore} ms -> ${fl.timeMs.avgTaskAfter} ms per task.`))
  assert.ok(failureFlat.includes(`Hints shown: ${fl.hints.shown} of ${failure.definition.tasks} tasks. Helpful: ${fl.hints.helpful} (${(fl.hints.helpfulRate * 100).toFixed(1)}%), misleading: ${fl.hints.misleading} (${(fl.hints.misleadingRate * 100).toFixed(1)}% of shown), missed: ${fl.hints.missed}. No-tool requests checked: ${fl.hints.noToolChecked}, false tool-name suggestions: ${fl.hints.noToolFalseHints}. Misleading share including no-tool: ${(fl.hints.allMisleadingRate * 100).toFixed(1)}% (rule: at most ${failureMisleadingLimit}%: pass).`))
  assert.ok(failureFlat.includes(`up to ${failureMaxNames} close catalog names`))
  assert.ok(failureFlat.includes('`Try: field: type.`'))
  assert.ok(failureFlat.includes(`rule: at most ${failureMisleadingLimit}%`))
  assert.ok(failureFlat.includes(`The simulation runs ${failure.definition.tasks} tasks in a temporary \`AGENT_ENV_HOME\`: ${failure.definition.tasksPerKind} unknown tool-name typos, ${failure.definition.tasksPerKind} missing required fields, ${failure.definition.tasksPerKind} wrong field names (a close typo that leaves a required field missing) and ${failure.definition.tasksPerKind} wrong value types.`))
  assert.ok(failureFlat.includes(`Store bytes: ${failure.report.fileBytes} of ${failure.report.maxBytes}. Failures recorded by the hint run: total ${failure.report.failures.total}, in TTL ${failure.report.failures.inTtl}, with hint ${failure.report.failures.withHint}.`))
  assert.ok(failureFlat.includes('No drop and identical to R63 on existing sets: **yes**.'))

  // The section and its six language copies exist and keep the disclaimer.
  const section = await readFile(join(root, 'src', 'sections', 'Learning.tsx'), 'utf8')
  assert.ok(section.includes('LEARNING_CHUNKS') && section.includes('LEARNING_FACTS') && section.includes('NEXT_STEP_HINT') && section.includes('FAILURE_LEARNING'))
  assert.ok(section.includes('NextStepHintChart'))
  assert.ok(section.includes('FailureLearningChart'))
  assert.ok(section.includes("id=\"learning\""))
  assert.ok(section.includes('data-learning-next-step'))
  assert.ok(section.includes('data-learning-failure'))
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
    assert.ok(copy.includes('FAILURE_LEARNING'), `${code} copy reads the failure-learning data`)
    assert.ok(copy.includes('failureTitle:'), `${code} copy has the failure-learning title`)
    assert.ok(copy.includes('failureChartDesc:'), `${code} copy has the failure-learning chart description`)
    assert.ok(copy.includes('failureWhat:'), `${code} copy explains failure-learning hints`)
  }
  const english = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-en.ts'), 'utf8')
  assert.ok(english.includes('not live user results'))
  assert.ok(english.includes('does not make the server understand a request'))

  console.log(`site learning data tests passed: 10 chunks, 200 queries, 157 hits, 78.5% overall, 0% baseline, no drop; next-step hint 278 -> 39, -85.97% wrong steps, -34.79% net tokens; failure learning 297 -> ${FAILURE_LEARNING.failedAfter}, -${FAILURE_LEARNING.failedReductionPct}% failed calls, -${FAILURE_LEARNING.tokensSavedPct}% net tokens`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
