/**
 * Guards the tool-search quality route data against the repository reports.
 * The view reads one generated module; this test rebuilds it from
 * `docs/proof-agent-ux/control.json`, `docs/agent-ux.md` and the query files,
 * and requires an exact match. It also checks the report document carries the
 * first-run metrics so the two documents cannot drift silently.
 *
 * Run from console/:
 *   npx tsx tests/tool-search-quality.test.ts
 */
import assert from 'node:assert/strict'
import { assessUpstreamCatalog } from '../agent-env-mcp-server/src/federation/budget.js'
import { buildDescribedTool } from '../agent-env-mcp-server/src/lib/tool-discovery.js'
import { countTokens } from 'gpt-tokenizer/encoding/r50k_base'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  createFixtureAgent,
  pendingKeyMessage,
  resolveModelSettings,
  resolvePriceAssumptions,
  runEvaluation,
  estimateEvalCost,
  scoreTask,
  sha256Hex,
  validateReport,
  verifyTaskSetChecksum,
  type AgentTaskResult,
  type RealModelTaskSet,
} from '../scripts/lib/real-model-eval.mts'

import {
  buildCompactionPrompt,
  formatCompactionMarkdown,
  missingFacts,
  pendingCompactionKeyMessage,
  resolveCompactionModelSettings,
  runCompactionFaithfulness,
  runDeterministicCheck,
  validateCompactionReport,
  verifyCompactionSetChecksum,
  wilsonInterval,
  type CompactionComplete,
  type CompactionReport,
  type CompactionSet,
} from '../scripts/lib/compaction-faithfulness.mts'
import { buildToolSearchQuality, renderQualityModule } from '../scripts/lib/tool-search-quality.mts'
import {
  TOOL_SEARCH_QUALITY_GENERATED_AT,
  TOOL_SEARCH_QUALITY_SETS,
  TOOL_SEARCH_QUALITY_SOURCE,
} from '../src/lib/tool-search-quality.ts'

const consoleRoot = process.cwd()
const data = buildToolSearchQuality(consoleRoot)

assert.equal(TOOL_SEARCH_QUALITY_GENERATED_AT, data.generatedAt, 'generated timestamp must match control.json')
assert.equal(TOOL_SEARCH_QUALITY_SOURCE, data.source, 'source note must match the generator')
assert.deepEqual(
  JSON.parse(JSON.stringify(TOOL_SEARCH_QUALITY_SETS)),
  JSON.parse(JSON.stringify(data.sets)),
  'src/lib/tool-search-quality.ts must match the reports; run npx tsx scripts/generate-tool-search-quality.mts',
)
assert.equal(
  readFileSync(join(consoleRoot, 'src', 'lib', 'tool-search-quality.ts'), 'utf8'),
  renderQualityModule(data),
  'module text must be the generated output',
)

const report = JSON.parse(
  readFileSync(join(consoleRoot, 'docs', 'proof-agent-ux', 'control.json'), 'utf8'),
) as {
  sets: Array<{
    id: string
    role: string
    queries: number
    file: string
    metrics: { top1: number; top3: number; mrr: number; noToolCorrect: number; noToolTotal: number }
  }>
}
const evalReport = readFileSync(join(consoleRoot, 'docs', 'proof-agent-ux', 'eval.md'), 'utf8')
const agentUx = readFileSync(join(consoleRoot, 'docs', 'agent-ux.md'), 'utf8')

assert.equal(TOOL_SEARCH_QUALITY_SETS.length, report.sets.length, 'every control set is shown')
for (const [index, set] of TOOL_SEARCH_QUALITY_SETS.entries()) {
  const source = report.sets[index]!
  assert.equal(set.id, source.id)
  assert.equal(set.role, source.role)
  assert.equal(set.queries, source.queries)
  assert.equal(set.file, source.file)
  assert.equal(set.afterFix.top1, Math.round(source.metrics.top1 * 1000) / 1000)
  assert.equal(set.afterFix.top3, Math.round(source.metrics.top3 * 1000) / 1000)
  assert.equal(set.afterFix.mrr, Math.round(source.metrics.mrr * 1000) / 1000)
  assert.equal(set.afterFix.noToolCorrect, source.metrics.noToolCorrect)
  assert.equal(set.afterFix.noToolTotal, source.metrics.noToolTotal)
  if (set.role === 'measurement') {
    assert.ok(set.firstRun, `${set.id} has a first-run result`)
    assert.ok(agentUx.includes(set.id), `docs/agent-ux.md describes ${set.id}`)
    assert.ok(
      agentUx.includes(`top-1 ${set.firstRun.top1.toFixed(3)}`) ||
        agentUx.includes(`top-1 ${set.firstRun.top1}`),
      `${set.id} first-run top-1 is recorded in docs/agent-ux.md`,
    )
    if (set.id !== 'control4') {
      assert.ok(
        evalReport.includes(`top-1 ${set.firstRun.top1.toFixed(3)}`),
        `${set.id} first-run top-1 is recorded in docs/proof-agent-ux/eval.md`,
      )
    }
  } else {
    assert.equal(set.firstRun, null, 'tuning sets have no first-run evidence column')
  }
}

// R231 / T27: frozen real-model task set, hash, fake harness, scoring and
// result validation. The fake agent is a deterministic fixture, never a
// model measurement; the real first result is pending a key.
const tasksPath = join(consoleRoot, 'scripts', 'real-model-eval-tasks.json')
const tasksText = readFileSync(tasksPath, 'utf8')
const taskSet = JSON.parse(tasksText) as RealModelTaskSet
const sidecar = readFileSync(`${tasksPath}.sha256`, 'utf8').trim().split(/\s+/)[0] ?? ''
assert.equal(sidecar, sha256Hex(tasksText), 'the frozen task-set sidecar must match the set bytes')
assert.ok(taskSet.tasks.length >= 12 && taskSet.tasks.length <= 20, 'the frozen set has 12-20 tasks')
assert.deepEqual([...new Set(taskSet.tasks.map((task) => task.category))].sort(), ['args', 'chain', 'read', 'search', 'select'])

const verified = await verifyTaskSetChecksum(tasksPath)
assert.equal(verified.sha256, sidecar)
assert.equal(verified.taskSet.tasks.length, taskSet.tasks.length)

const tamperDir = mkdtempSync(join(tmpdir(), 'r231-eval-set-'))
try {
  const tamperPath = join(tamperDir, 'tasks.json')
  copyFileSync(tasksPath, tamperPath)
  copyFileSync(`${tasksPath}.sha256`, `${tamperPath}.sha256`)
  writeFileSync(tamperPath, `${tasksText}\n`, 'utf8')
  let rejected = false
  try {
    await verifyTaskSetChecksum(tamperPath)
  } catch {
    rejected = true
  }
  assert.equal(rejected, true, 'a changed task set must fail the checksum before any model run')
} finally {
  rmSync(tamperDir, { recursive: true, force: true })
}

const settings = resolveModelSettings(taskSet, {
  EVAL_MODEL_API_KEY: 'test-key-not-a-secret',
  EVAL_MODEL_BASE_URL: 'https://eval.example.test/v1/',
  EVAL_MODEL: 'pinned-test-model',
})
assert.equal(settings.model, 'pinned-test-model')
assert.equal(settings.baseUrl, 'https://eval.example.test/v1')
assert.equal(settings.temperature, taskSet.config.temperature)
assert.equal(settings.maxTokens, taskSet.config.maxTokens)
assert.equal(settings.apiKeyPresent, true)
assert.equal(settings.apiKeySource, 'EVAL_MODEL_API_KEY')
const noKey = resolveModelSettings(taskSet, {})
assert.equal(noKey.apiKeyPresent, false)
assert.equal(noKey.apiKeySource, 'none')
assert.match(pendingKeyMessage(noKey), /pending key: set EVAL_MODEL_API_KEY/)

// R259 / T56: price assumptions must come from the operator; a missing price is
// a clear error and no cost number is guessed.
const prices = resolvePriceAssumptions({ EVAL_MODEL_INPUT_PRICE_PER_1M: '0.15', EVAL_MODEL_OUTPUT_PRICE_PER_1M: '0.6' })
assert.equal(prices.currency, 'USD')
assert.equal(prices.unit, 'per 1M tokens')
assert.equal(prices.inputUsdPer1M, 0.15)
assert.equal(prices.outputUsdPer1M, 0.6)
assert.match(prices.source, /EVAL_MODEL_INPUT_PRICE_PER_1M/)
const overridePrices = resolvePriceAssumptions(
  { EVAL_MODEL_INPUT_PRICE_PER_1M: '0.15', EVAL_MODEL_OUTPUT_PRICE_PER_1M: '0.6' },
  { inputPricePer1M: '2', outputPricePer1M: null },
)
assert.equal(overridePrices.inputUsdPer1M, 2)
assert.equal(overridePrices.outputUsdPer1M, 0.6)
const priceError = (fn: () => unknown): string => {
  try {
    fn()
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  return ''
}
assert.match(priceError(() => resolvePriceAssumptions({})), /missing input price: set EVAL_MODEL_INPUT_PRICE_PER_1M/)
assert.match(priceError(() => resolvePriceAssumptions({ EVAL_MODEL_INPUT_PRICE_PER_1M: '0.15' })), /missing output price/)
assert.match(priceError(() => resolvePriceAssumptions({ EVAL_MODEL_INPUT_PRICE_PER_1M: 'free', EVAL_MODEL_OUTPUT_PRICE_PER_1M: '0.6' })), /invalid input price/)
assert.match(priceError(() => resolvePriceAssumptions({ EVAL_MODEL_INPUT_PRICE_PER_1M: '-1', EVAL_MODEL_OUTPUT_PRICE_PER_1M: '0.6' })), /invalid input price/)

const fixtureAgent = createFixtureAgent(async (call) => ({
  ok: true,
  text: call.resultContains ?? 'ok',
}))
const fixtureReport = await runEvaluation({
  taskSet,
  sha256: sidecar,
  settings,
  mode: 'gateway',
  serverVersion: '0.1.72',
  prices,
  fixture: true,
  agent: fixtureAgent,
  measuredAt: '2026-12-18T00:00:00.000Z',
})
assert.equal(fixtureReport.passed, taskSet.tasks.length, 'the deterministic fake agent passes every task')
assert.equal(fixtureReport.failed, 0)
assert.equal(fixtureReport.average.passRate, 1)
assert.equal(fixtureReport.taskSetSha256, sidecar)
assert.equal(fixtureReport.serverVersion, '0.1.72')
assert.equal(fixtureReport.settings.model, 'pinned-test-model')
assert.equal(fixtureReport.fixture, true, 'the fake run is labelled as a fixture')
assert.equal(fixtureReport.correctTasks, fixtureReport.passed)
const fixtureInput = fixtureReport.tasks.reduce((sum, task) => sum + task.tokens.input, 0)
const fixtureOutput = fixtureReport.tasks.reduce((sum, task) => sum + task.tokens.output, 0)
assert.equal(fixtureReport.inputTokens, fixtureInput)
assert.equal(fixtureReport.outputTokens, fixtureOutput)
const expectedFixtureCost = estimateEvalCost({
  inputTokens: fixtureInput,
  outputTokens: fixtureOutput,
  correctTasks: fixtureReport.passed,
  priceAssumptions: prices,
})
assert.ok(Math.abs(fixtureReport.estimatedCostUsd - ((fixtureInput / 1_000_000) * 0.15 + (fixtureOutput / 1_000_000) * 0.6)) < 1e-8)
assert.equal(fixtureReport.estimatedCostUsd, expectedFixtureCost.estimatedCostUsd)
assert.equal(fixtureReport.costPerCorrectAnswer, expectedFixtureCost.costPerCorrectAnswer)
assert.ok(fixtureReport.costPerCorrectAnswer !== null && fixtureReport.costPerCorrectAnswer > 0)
assert.deepEqual(fixtureReport.priceAssumptions, prices)
assert.deepEqual(validateReport(fixtureReport, taskSet, sidecar), [])
let missingPriceRejected = ''
try {
  await runEvaluation({
    taskSet,
    sha256: sidecar,
    settings,
    mode: 'gateway',
    serverVersion: '0.1.72',
    agent: fixtureAgent,
  } as Parameters<typeof runEvaluation>[0])
} catch (error) {
  missingPriceRejected = error instanceof Error ? error.message : String(error)
}
assert.match(missingPriceRejected, /missing input price/, 'a run without price assumptions fails clearly instead of guessing')

const firstTask = taskSet.tasks[0]!
const goodResult: AgentTaskResult = {
  calls: firstTask.expected.calls.map((call) => ({
    tool: call.tool,
    rawTool: call.tool,
    args: call.args,
    ok: true,
    isError: false,
    text: call.resultContains ?? 'ok',
    shape: 'direct' as const,
  })),
  finalAnswer: firstTask.expected.answerMustContain?.join(' ') ?? 'ok',
  tokens: { input: 10, output: 5, total: 15 },
  durationMs: 12,
}
assert.equal(scoreTask(firstTask, goodResult).pass, true)
const wrongTool: AgentTaskResult = {
  ...goodResult,
  calls: goodResult.calls.map((call, index) => (index === 0 ? { ...call, tool: 'memory_get', rawTool: 'memory_get' } : call)),
}
const wrongToolScore = scoreTask(firstTask, wrongTool)
assert.equal(wrongToolScore.pass, false, 'a wrong tool choice is a failed task')
assert.match(wrongToolScore.reasons.join(' '), /expected call tool_search/)
const wrongArgs: AgentTaskResult = {
  ...goodResult,
  calls: goodResult.calls.map((call, index) => (index === 0 ? { ...call, args: { query: 'something else', limit: 5 } } : call)),
}
const wrongArgsScore = scoreTask(firstTask, wrongArgs)
assert.equal(wrongArgsScore.pass, false, 'wrong arguments are a failed task')
assert.match(wrongArgsScore.reasons.join(' '), /was not matched/)
const emptyAnswer = scoreTask(firstTask, { ...goodResult, finalAnswer: '' })
assert.equal(emptyAnswer.pass, false, 'an empty final answer means the result was not read back')
assert.equal(emptyAnswer.readResult, false)

assert.equal(validateReport({ ...fixtureReport, taskSetSha256: '0'.repeat(64) }, taskSet, sidecar).some((item) => item.includes('hash')), true)
assert.equal(validateReport({ ...fixtureReport, passed: 0 }, taskSet, sidecar).some((item) => item.includes('passed + failed')), true)
assert.equal(validateReport({ ...fixtureReport, failures: 'none' }, taskSet, sidecar).some((item) => item.includes('failures')), true)
assert.equal(validateReport({ ...fixtureReport, priceAssumptions: undefined }, taskSet, sidecar).some((item) => item.includes('priceAssumptions')), true)
assert.equal(validateReport({ ...fixtureReport, correctTasks: 0 }, taskSet, sidecar).some((item) => item.includes('correctTasks must equal passed')), true)
assert.equal(validateReport({ ...fixtureReport, estimatedCostUsd: 1 }, taskSet, sidecar).some((item) => item.includes('estimatedCostUsd does not match')), true)
assert.equal(validateReport({ ...fixtureReport, costPerCorrectAnswer: 1 }, taskSet, sidecar).some((item) => item.includes('costPerCorrectAnswer does not match')), true)
assert.equal(validateReport({ ...fixtureReport, fixture: undefined }, taskSet, sidecar).some((item) => item.includes('fixture flag')), true)
const failedFixtureReport = await runEvaluation({
  taskSet,
  sha256: sidecar,
  settings,
  mode: 'gateway',
  serverVersion: '0.1.72',
  prices,
  fixture: true,
  agent: createFixtureAgent(async () => ({ ok: false, text: '' })),
})
assert.equal(failedFixtureReport.failed, taskSet.tasks.length)
assert.equal(failedFixtureReport.failures.length, taskSet.tasks.length, 'failures are listed next to the average')
assert.equal(failedFixtureReport.average.passRate, 0)
assert.equal(failedFixtureReport.correctTasks, 0)
assert.equal(failedFixtureReport.costPerCorrectAnswer, null, 'no correct answer means no cost per correct answer, not a division by zero')
assert.deepEqual(validateReport(failedFixtureReport, taskSet, sidecar), [])
const qualityDoc = readFileSync(join(consoleRoot, 'docs', 'tool-search-quality.md'), 'utf8')
assert.match(qualityDoc, /Per-stage frozen-set rule \(R221 \/ R231 T28\)/)
assert.match(qualityDoc, /First result published without changes/)
assert.match(qualityDoc, /costPerCorrectAnswer/)
assert.match(qualityDoc, /missing input price/)
assert.match(qualityDoc, /fixture/i)
assert.match(readFileSync(join(consoleRoot, 'docs', 'research', 'round24-2026-12.md'), 'utf8'), /tool-search-quality\.md.*T28/)

console.log('tool-search quality data matches control.json, eval.md and agent-ux.md')
console.log(`PASS R231 T27 real-model eval fixture: ${fixtureReport.passed}/${fixtureReport.taskCount} fake tasks, hash ${sidecar.slice(0, 12)}, scoring and validation checked`)
console.log(`PASS R259 T56 cost fields: inputTokens=${fixtureReport.inputTokens} outputTokens=${fixtureReport.outputTokens} estimatedCostUsd=${fixtureReport.estimatedCostUsd} correctTasks=${fixtureReport.correctTasks} costPerCorrectAnswer=${fixtureReport.costPerCorrectAnswer} fixture=${fixtureReport.fixture}`)
console.log('PASS R231 T28 per-stage frozen-set rule documented')

const upstreamDescription = buildDescribedTool({
  name: 'docs__lookup', description: 'Find a document.',
  inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
})
const priced = await assessUpstreamCatalog('docs', [upstreamDescription], [])
assert.equal(priced.status, 'ready')
assert.deepEqual(JSON.parse(priced.tools[0].payload), upstreamDescription)
assert.equal(priced.tools[0].promptTokens, countTokens(priced.tools[0].payload))
const { upstreamSearchEntry, searchToolCatalog } = await import('../agent-env-mcp-server/src/tools/tool-search.js')
const external = upstreamSearchEntry(upstreamDescription)
assert.equal(searchToolCatalog([external], { query: external.name, group: 'upstream', limit: 1 }).matches[0]?.name, external.name)
assert.equal(searchToolCatalog([external], { query: external.name, group: 'memory', limit: 1 }).count, 0)

// R453 / T178: compaction faithfulness blind set, deterministic half, Wilson
// intervals, no-key pending state, labelled fake model run and committed first
// report. The set is new and frozen before its first run; no existing set is
// edited.
const compactionPath = join(consoleRoot, 'scripts', 'compaction-faithfulness-tasks.json')
const compactionText = readFileSync(compactionPath, 'utf8')
const compactionSidecar = readFileSync(`${compactionPath}.sha256`, 'utf8').trim().split(/\s+/)[0] ?? ''
const compactionSet = JSON.parse(compactionText) as CompactionSet
assert.equal(compactionSet.role, 'compaction-faithfulness')
assert.equal(compactionSet.version, 1)
assert.equal(compactionSidecar, sha256Hex(compactionText), 'the compaction set sidecar must match the frozen set bytes')
assert.ok(compactionSet.tasks.length >= 12 && compactionSet.tasks.length <= 20, 'the compaction set has 12-20 tasks')
assert.equal(
  new Set(compactionSet.tasks.map((task) => task.category)).size,
  compactionSet.tasks.length,
  'each compaction task covers a distinct category',
)
assert.ok(
  compactionSet.tasks.every((task) => task.compactedResult.length < task.fullResult.length),
  'every compacted result must be smaller than its full result',
)
assert.ok(
  compactionSet.prompt.userTemplate.includes('{{question}}') && compactionSet.prompt.userTemplate.includes('{{result}}'),
  'the recorded prompt template must contain the question and result placeholders',
)
const verifiedCompactionSet = await verifyCompactionSetChecksum(compactionPath)
assert.equal(verifiedCompactionSet.sha256, compactionSidecar)
assert.equal(verifiedCompactionSet.set.id, compactionSet.id)
assert.equal(verifiedCompactionSet.set.tasks.length, compactionSet.tasks.length)

const compactionTamperDir = mkdtempSync(join(tmpdir(), 'r453-compaction-set-'))
try {
  const tamperPath = join(compactionTamperDir, 'tasks.json')
  copyFileSync(compactionPath, tamperPath)
  copyFileSync(`${compactionPath}.sha256`, `${tamperPath}.sha256`)
  writeFileSync(tamperPath, `${compactionText}\n`, 'utf8')
  let rejected = false
  try {
    await verifyCompactionSetChecksum(tamperPath)
  } catch {
    rejected = true
  }
  assert.equal(rejected, true, 'a changed compaction set must fail the checksum before any run')
} finally {
  rmSync(compactionTamperDir, { recursive: true, force: true })
}

const deterministic = runDeterministicCheck(compactionSet)
assert.equal(deterministic.status, 'ran')
assert.equal(deterministic.total, compactionSet.tasks.length)
assert.equal(deterministic.passed, compactionSet.tasks.length, 'every compacted result keeps the facts its question needs')
assert.equal(deterministic.failed, 0)
for (const row of deterministic.results) {
  assert.deepEqual(row.missingFacts, [], `${row.id} has no missing compacted facts`)
  assert.deepEqual(row.fullMissingFacts, [], `${row.id} has no missing full facts`)
  assert.ok(row.fullChars > row.compactedChars, `${row.id} really compacts`)
  assert.ok(row.reductionPct > 0, `${row.id} has a positive reduction`)
  assert.ok(row.estimatedFullTokens >= row.estimatedCompactedTokens, `${row.id} has token estimates`)
  assert.ok(row.compaction.policy.length > 0 && Object.keys(row.compaction.settings).length > 0)
}
const missingFactSet = JSON.parse(JSON.stringify(compactionSet)) as CompactionSet
missingFactSet.tasks[0]!.requiredFacts.push('fact-that-is-not-in-any-result')
const missingFactRun = runDeterministicCheck(missingFactSet)
assert.equal(missingFactRun.passed, compactionSet.tasks.length - 1, 'a missing required fact fails the deterministic check')
assert.equal(missingFactRun.failed, 1)
assert.deepEqual(missingFactRun.results[0]!.missingFacts, ['fact-that-is-not-in-any-result'])
assert.deepEqual(missingFacts('The answer has ALPHA and 42', ['alpha', '42']), [])
assert.deepEqual(missingFacts('The answer has alpha only', ['alpha', '42']), ['42'])

const wilsonSixOfSix = wilsonInterval(6, 6)
assert.ok(wilsonSixOfSix.lower !== null && Math.abs(wilsonSixOfSix.lower - 0.6097) < 0.0002, 'Wilson 6/6 lower bound')
assert.equal(wilsonSixOfSix.upper, 1)
const wilsonFiveOfTen = wilsonInterval(5, 10)
assert.ok(wilsonFiveOfTen.lower !== null && Math.abs(wilsonFiveOfTen.lower - 0.2366) < 0.0002, 'Wilson 5/10 lower bound')
assert.ok(wilsonFiveOfTen.upper !== null && wilsonFiveOfTen.upper > 0.7 && wilsonFiveOfTen.upper < 0.8)
assert.deepEqual(wilsonInterval(0, 0), { lower: null, upper: null })
assert.deepEqual(wilsonInterval(2, 1), { lower: null, upper: null })

const noKeyCompactionSettings = resolveCompactionModelSettings(compactionSet, {})
assert.equal(noKeyCompactionSettings.apiKeyPresent, false)
assert.equal(noKeyCompactionSettings.apiKeySource, 'none')
assert.match(pendingCompactionKeyMessage(noKeyCompactionSettings), /model half not run: pending key: set EVAL_MODEL_API_KEY/)
const keyedCompactionSettings = resolveCompactionModelSettings(compactionSet, {
  EVAL_MODEL_API_KEY: 'test-key-not-a-secret',
  EVAL_MODEL_BASE_URL: 'https://eval.example.test/v1/',
  EVAL_MODEL: 'pinned-compaction-model',
})
assert.equal(keyedCompactionSettings.model, 'pinned-compaction-model')
assert.equal(keyedCompactionSettings.baseUrl, 'https://eval.example.test/v1')
assert.equal(keyedCompactionSettings.temperature, compactionSet.config.temperature)
assert.equal(keyedCompactionSettings.maxTokens, compactionSet.config.maxTokens)
assert.equal(keyedCompactionSettings.apiKeyPresent, true)
assert.equal(keyedCompactionSettings.apiKeySource, 'EVAL_MODEL_API_KEY')
const openAiKeyCompactionSettings = resolveCompactionModelSettings(compactionSet, { OPENAI_API_KEY: 'test-key-not-a-secret' })
assert.equal(openAiKeyCompactionSettings.apiKeyPresent, true)
assert.equal(openAiKeyCompactionSettings.apiKeySource, 'OPENAI_API_KEY')

const pendingCompactionReport = await runCompactionFaithfulness({
  set: compactionSet,
  setSha256: compactionSidecar,
  setFile: 'console/scripts/compaction-faithfulness-tasks.json',
  settings: noKeyCompactionSettings,
  measuredAt: '2026-12-22T00:00:00.000Z',
})
assert.equal(pendingCompactionReport.deterministic.passed, compactionSet.tasks.length)
assert.equal(pendingCompactionReport.modelHalf.status, 'not_run', 'no key leaves the model half not run')
assert.match(pendingCompactionReport.modelHalf.reason ?? '', /pending key: set EVAL_MODEL_API_KEY/)
assert.match(pendingCompactionReport.modelHalf.reason ?? '', /not run/i)
assert.equal(pendingCompactionReport.modelHalf.results.length, 0, 'a not-run model half has no invented results')
assert.equal(pendingCompactionReport.modelHalf.summary, null, 'a not-run model half has no invented score')
assert.deepEqual(validateCompactionReport(pendingCompactionReport, compactionSet, compactionSidecar), [])
const pendingCompactionMarkdown = formatCompactionMarkdown(pendingCompactionReport)
assert.match(pendingCompactionMarkdown, /Model half: NOT RUN/)
assert.match(pendingCompactionMarkdown, /pending key/)
assert.ok(pendingCompactionMarkdown.includes(compactionSidecar))

const committedCompactionReport = JSON.parse(
  readFileSync(join(consoleRoot, 'docs', 'proof-agent-ux', 'compaction-faithfulness.json'), 'utf8'),
) as CompactionReport
assert.deepEqual(
  validateCompactionReport(committedCompactionReport, compactionSet, compactionSidecar),
  [],
  'the committed first-run report must match the frozen set, deterministic half and settings',
)
assert.equal(committedCompactionReport.setSha256, compactionSidecar)
assert.equal(committedCompactionReport.deterministic.passed, compactionSet.tasks.length)
assert.equal(committedCompactionReport.deterministic.failed, 0)
assert.equal(committedCompactionReport.modelHalf.status, 'not_run', 'the first run records the model half as not run without a key')
assert.equal(committedCompactionReport.modelHalf.fixture, false)
assert.match(committedCompactionReport.modelHalf.reason ?? '', /pending key/)
assert.equal(committedCompactionReport.modelHalf.results.length, 0)
assert.equal(committedCompactionReport.modelHalf.summary, null)
assert.equal(committedCompactionReport.prompt.userTemplate, compactionSet.prompt.userTemplate)
assert.equal(committedCompactionReport.model.apiKeyPresent, false)
assert.deepEqual(
  committedCompactionReport.compaction,
  compactionSet.tasks.map((task) => ({ id: task.id, policy: task.compaction.policy, settings: task.compaction.settings })),
  'the first-run report records the exact compaction settings',
)
const committedCompactionMarkdown = readFileSync(
  join(consoleRoot, 'docs', 'proof-agent-ux', 'compaction-faithfulness.md'),
  'utf8',
)
assert.match(committedCompactionMarkdown, /Model half: NOT RUN/)
assert.ok(committedCompactionMarkdown.includes(compactionSidecar))

const fakeCompactionComplete: CompactionComplete = async (request) => {
  const task = compactionSet.tasks.find((item) => item.id === request.taskId)
  assert.ok(task, `unknown compaction task ${request.taskId}`)
  assert.deepEqual(request.messages, buildCompactionPrompt(compactionSet, task, request.condition))
  if (request.condition === 'full') {
    assert.ok(request.messages[1]!.content.includes(task.fullResult))
    assert.ok(!request.messages[1]!.content.includes('{{result}}'))
    return { text: task.requiredFacts.join(' '), tokens: { input: 10, output: 2, total: 12 } }
  }
  assert.ok(request.messages[1]!.content.includes(task.compactedResult))
  if (task.id === 'artifact-annotated') {
    return { text: 'artifact://trace/9f2c', tokens: { input: 7, output: 1, total: 8 } }
  }
  return { text: task.requiredFacts.join(' '), tokens: { input: 8, output: 2, total: 10 } }
}
const fakeCompactionReport = await runCompactionFaithfulness({
  set: compactionSet,
  setSha256: compactionSidecar,
  setFile: 'console/scripts/compaction-faithfulness-tasks.json',
  settings: keyedCompactionSettings,
  complete: fakeCompactionComplete,
  fixture: true,
  measuredAt: '2026-12-22T00:00:00.000Z',
})
assert.equal(fakeCompactionReport.modelHalf.status, 'ran')
assert.equal(fakeCompactionReport.modelHalf.fixture, true)
assert.equal(fakeCompactionReport.modelHalf.results.length, compactionSet.tasks.length)
assert.equal(fakeCompactionReport.modelHalf.results[0]!.prompts.full.length, 2)
assert.equal(fakeCompactionReport.modelHalf.results[0]!.prompts.full[0]!.content, compactionSet.prompt.system)
const fakeSummary = fakeCompactionReport.modelHalf.summary
assert.ok(fakeSummary)
assert.equal(fakeSummary.full.correct, compactionSet.tasks.length)
assert.equal(fakeSummary.compacted.correct, compactionSet.tasks.length - 1)
assert.equal(fakeSummary.full.rate, 1)
assert.equal(fakeSummary.paired.bothCorrect, compactionSet.tasks.length - 1)
assert.equal(fakeSummary.paired.fullOnlyCorrect, 1)
assert.equal(fakeSummary.paired.lost, 1)
assert.equal(fakeSummary.paired.compactedOnlyCorrect, 0)
assert.equal(fakeSummary.paired.faithfulnessRate, Math.round(((compactionSet.tasks.length - 1) / compactionSet.tasks.length) * 10000) / 10000)
assert.deepEqual(fakeSummary.full.wilson95, wilsonInterval(compactionSet.tasks.length, compactionSet.tasks.length))
assert.deepEqual(fakeSummary.compacted.wilson95, wilsonInterval(compactionSet.tasks.length - 1, compactionSet.tasks.length))
assert.deepEqual(fakeSummary.paired.faithfulnessWil95, wilsonInterval(compactionSet.tasks.length - 1, compactionSet.tasks.length))
assert.equal(fakeSummary.tokens.full.total, compactionSet.tasks.length * 12)
assert.equal(fakeSummary.tokens.compacted.total, (compactionSet.tasks.length - 1) * 10 + 8)
assert.equal(fakeCompactionReport.model.temperature, 0)
assert.equal(fakeCompactionReport.model.maxTokens, 400)
assert.deepEqual(validateCompactionReport(fakeCompactionReport, compactionSet, compactionSidecar), [])
const fakeCompactionMarkdown = formatCompactionMarkdown(fakeCompactionReport)
assert.match(fakeCompactionMarkdown, /Wilson 95% interval/)
assert.match(fakeCompactionMarkdown, /FAKE fixture, not a real model measurement/)
assert.match(fakeCompactionMarkdown, /Lost tasks/)
assert.match(fakeCompactionMarkdown, /artifact-annotated/)

const failedProviderReport = await runCompactionFaithfulness({
  set: compactionSet,
  setSha256: compactionSidecar,
  setFile: 'console/scripts/compaction-faithfulness-tasks.json',
  settings: keyedCompactionSettings,
  complete: async () => {
    throw new Error('provider offline')
  },
  measuredAt: '2026-12-22T00:00:00.000Z',
})
assert.equal(failedProviderReport.deterministic.passed, compactionSet.tasks.length)
assert.equal(failedProviderReport.modelHalf.status, 'not_run', 'a provider error leaves the model half not run')
assert.match(failedProviderReport.modelHalf.reason ?? '', /provider call failed: provider offline/)
assert.equal(failedProviderReport.modelHalf.results.length, 0)
assert.deepEqual(validateCompactionReport(failedProviderReport, compactionSet, compactionSidecar), [])

const compactionQualityDoc = readFileSync(join(consoleRoot, 'docs', 'tool-search-quality.md'), 'utf8')
assert.match(compactionQualityDoc, /Compaction faithfulness guard \(R453 \/ T178\)/)
assert.match(compactionQualityDoc, /compaction-faithfulness-tasks\.json/)
assert.match(compactionQualityDoc, /95% Wilson intervals/)
assert.match(compactionQualityDoc, /Model half: NOT RUN/)
assert.match(compactionQualityDoc, /regression guard, not a new-user estimate/)
assert.match(compactionQualityDoc, /eval:compaction-faithfulness/)
const compactionPackage = JSON.parse(readFileSync(join(consoleRoot, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
assert.equal(compactionPackage.scripts['eval:compaction-faithfulness'], 'tsx scripts/compaction-faithfulness.mts')
const compactionProof = readFileSync(join(consoleRoot, 'docs', 'proof', 'r453-compaction-faithfulness.md'), 'utf8')
assert.match(compactionProof, /12\/12/)
assert.match(compactionProof, /Model half: NOT RUN|model half is NOT RUN|model half not run/i)
assert.match(compactionProof, /What the website should say/i)
assert.match(compactionProof, /regression guard, not a new-user estimate/i)
console.log(`PASS R453 T178 compaction faithfulness: set ${compactionSidecar.slice(0, 12)}, deterministic ${deterministic.passed}/${deterministic.total}, first run model half ${committedCompactionReport.modelHalf.status}, fake fixture ${fakeSummary.full.correct}/${fakeSummary.compacted.correct}`)
