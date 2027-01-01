/**
 * Root site R244 context optimizer data suite: the R225 card must show only
 * facts from the repository, with the frozen measurement honestly labelled and
 * full six-language copy. Run from console/:
 *   npx tsx tests/site-context-optimizer-data.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CONTEXT_OPTIMIZER_FACTS, CONTEXT_PACK_BENCHMARK, CONTEXT_PACK_BENCHMARK_R598, CONTEXT_PACK_BENCHMARK_R599, CONTEXT_PACK_MEASUREMENT } from '../../src/context-optimizer-data.ts'
import { evaluateReleaseSync, parseChangelog, parseCheckFactsCounts } from '../../scripts/lib/release-history.mjs'
import { buildToolsCatalog, parseToolGroups, toolsCatalogSource } from '../../scripts/lib/tools-catalog.mjs'
import { buildHostsCatalog, hostsCatalogSource } from '../../scripts/lib/hosts-catalog.mjs'
import { COST_PROFILES } from '../../src/cost-data.ts'
import { FACTS, MEASURED } from '../../src/facts.ts'
import {
  FEDERATION_APPROVAL, FEDERATION_DOCS, FEDERATION_LIMITS, FEDERATION_LIVE,
  FEDERATION_MEASUREMENT, FEDERATION_PROBE, FEDERATION_PROFILES, FEDERATION_STATES,
} from '../../src/federation-data.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const inspectSourceDir = async (path: string) => (await readdir(join(root, path))).length > 0
const read = (path: string) => readFile(join(root, path), 'utf8')

const POLISH_ONLY = /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/
const POLISH_GUARDS = [
  'Optymalizator kontekstu',
  'Jeden pakiet kontekstu',
  'Pomiar na zamrożonym',
  'Mniej tokenów',
  'Wymagane fakty',
  'Historia promptów bez',
]

function shape(value: unknown): unknown {
  if (Array.isArray(value)) return ['array', value.length, value.length ? shape(value[0]) : null]
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, shape(item)]),
    )
  }
  return typeof value
}

async function main(): Promise<void> {
  const [guide, proof, runbook, testSource, toolSource, libSource, storeSource, historySource, configSource, envSource, ciDoc, section, chart] =
    await Promise.all([
      read('console/docs/context-optimizer.md'),
      read('console/docs/proof/r225-context-optimizer.md'),
      read('console/docs/operator-runbook.md'),
      read('console/tests/context-optimizer.test.ts'),
      read('console/agent-env-mcp-server/src/tools/context-optimizer.ts'),
      read('console/agent-env-mcp-server/src/lib/context-optimizer.ts'),
      read('console/agent-env-mcp-server/src/store/context-optimizer.ts'),
      read('console/agent-env-mcp-server/src/store/prompt-history.ts'),
      read('console/agent-env-mcp-server/src/config.ts'),
      read('console/agent-env-mcp-server/src/tools/env.ts'),
      read('console/docs/continuous-improvement.md'),
      read('src/sections/Improvement.tsx'),
      read('src/components/charts/ContextPackChart.tsx'),
    ])

  // Every documented path exists and has readable content.
  for (const [name, path] of Object.entries(CONTEXT_OPTIMIZER_FACTS.docs)) {
    assert.ok((await read(path)).length > 0, `docs.${name} exists: ${path}`)
  }

  // Tool, group and actions.
  assert.equal(CONTEXT_OPTIMIZER_FACTS.tool, 'context_optimizer')
  assert.equal(CONTEXT_OPTIMIZER_FACTS.group, 'optimization_advice')
  assert.deepEqual([...CONTEXT_OPTIMIZER_FACTS.actions], ['pack', 'feedback', 'history', 'build'])
  assert.ok(toolSource.includes("z.enum(['pack', 'feedback', 'history', 'build'])"), 'tool declares pack, feedback, history and build')
  assert.ok(envSource.includes("group: 'optimization_advice'") && /optimization_advice[\s\S]{0,300}context_optimizer/.test(envSource), 'context_optimizer sits in optimization_advice')
  assert.ok(guide.includes('`context_optimizer`') && guide.includes('`optimization_advice`'), 'guide names tool and group')
  assert.ok(runbook.includes('### Context optimizer (R225)') && runbook.includes('context_optimizer'), 'runbook documents R225')

  // Hard budget: default 900, env clamp 200-4000, per-call 200-4000.
  assert.deepEqual(CONTEXT_OPTIMIZER_FACTS.budget, {
    defaultTokens: 900,
    minTokens: 200,
    maxTokens: 4000,
    env: 'AGENT_ENV_CONTEXT_PACK_BUDGET',
  })
  const budgetMatch = configSource.match(
    /contextOptimizerBudget:\s*Math\.min\((\d+),\s*Math\.max\((\d+),\s*intEnv\('AGENT_ENV_CONTEXT_PACK_BUDGET',\s*(\d+)\)\)\)/,
  )
  assert.ok(budgetMatch, 'config clamps AGENT_ENV_CONTEXT_PACK_BUDGET')
  assert.equal(Number(budgetMatch![1]), CONTEXT_OPTIMIZER_FACTS.budget.maxTokens)
  assert.equal(Number(budgetMatch![2]), CONTEXT_OPTIMIZER_FACTS.budget.minTokens)
  assert.equal(Number(budgetMatch![3]), CONTEXT_OPTIMIZER_FACTS.budget.defaultTokens)
  assert.ok(toolSource.includes('.min(200)') && toolSource.includes('.max(4000)'), 'tool schema accepts 200-4000')
  assert.ok(toolSource.includes('deps.config.contextOptimizerBudget ?? 900'), 'tool fallback is 900')
  assert.ok(guide.includes('Default: 900 tokens') && guide.includes('200-4000') && guide.includes('AGENT_ENV_CONTEXT_PACK_BUDGET'), 'guide documents budget')
  assert.ok(proof.includes('`AGENT_ENV_CONTEXT_PACK_BUDGET` default 900, clamped 200-4000'), 'proof documents budget')
  assert.ok(guide.includes('hard token budget') && proof.includes('hard token budget'), 'docs call the budget hard')

  // Eleven sources and their citation shapes match the source union and guide table.
  const unionMatch = libSource.match(/export type ContextSourceType =\n([\s\S]*?)\n\n/)
  assert.ok(unionMatch, 'ContextSourceType union exists')
  const unionIds = [...unionMatch![1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1])
  assert.deepEqual([...unionIds].sort(), CONTEXT_OPTIMIZER_FACTS.sources.map((source) => source.id).sort())
  assert.equal(CONTEXT_OPTIMIZER_FACTS.sources.length, 11)
  for (const source of CONTEXT_OPTIMIZER_FACTS.sources) {
    assert.ok(guide.includes(`\`${source.citation}\``), `guide lists citation ${source.citation}`)
    assert.ok(guide.includes(source.id.replace(/_/g, ' ')) || guide.includes(source.id), `guide names source ${source.id}`)
    assert.ok(libSource.includes(`'${source.id}'`), `source union/lib references ${source.id}`)
  }
  assert.ok(toolSource.includes("sourceType: 'prompt_history'") && toolSource.includes("sourceType: 'handoff_capsule'") && toolSource.includes("sourceType: 'rag'"), 'tool collects prompt history, capsules and RAG')
  assert.ok(guide.includes('All input is local workspace data under `AGENT_ENV_HOME`') && guide.includes('no\nnetwork calls'), 'guide says input is local and offline')
  assert.ok(proof.includes('only local workspace stores are read; no network call'), 'proof says local only')

  // Prompt history: whitelist, 200-char snippet, hash, 4 MiB cap, disable switch, no full text.
  const history = CONTEXT_OPTIMIZER_FACTS.promptHistory
  assert.equal(history.file, '$AGENT_ENV_HOME/prompt-history.jsonl')
  assert.equal(history.fileEnv, 'AGENT_ENV_PROMPT_HISTORY_FILE')
  assert.equal(history.enabledEnv, 'AGENT_ENV_PROMPT_HISTORY')
  assert.equal(history.disableValue, '0')
  assert.equal(history.maxBytesEnv, 'AGENT_ENV_PROMPT_HISTORY_MAX_BYTES')
  assert.equal(history.defaultMaxBytes, 4 * 1024 * 1024)
  assert.equal(history.maxSnippetChars, 200)
  assert.equal(history.maxToolsUsed, 8)
  assert.equal(history.fullContentStored, false)
  assert.equal(Number(historySource.match(/PROMPT_SNIPPET_CHARS = (\d+)/)?.[1]), history.maxSnippetChars)
  assert.equal(historySource.match(/defaultBytes:\s*4 \* 1024 \* 1024/) !== null, true)
  assert.ok(historySource.includes(', 8)'), 'source caps toolsUsed at 8')
  assert.ok(historySource.includes("envName: 'AGENT_ENV_PROMPT_HISTORY_MAX_BYTES'"), 'source names byte-limit env')
  assert.ok(historySource.includes('AGENT_ENV_PROMPT_HISTORY=0'), 'store documents the disable env')
  assert.ok(configSource.includes('AGENT_ENV_PROMPT_HISTORY_FILE?.trim()'), 'config reads the prompt history file env')
  assert.ok(configSource.includes("AGENT_ENV_PROMPT_HISTORY_FILE?.trim() || join(home, 'prompt-history.jsonl')"), 'config wires prompt-history.jsonl')
  assert.ok(configSource.includes("boolEnv('AGENT_ENV_PROMPT_HISTORY', true)"), 'prompt history is on by default')
  assert.ok(configSource.includes("intEnv('AGENT_ENV_PROMPT_HISTORY_MAX_BYTES', 4 * 1024 * 1024)"), 'config defaults to 4 MiB')
  assert.ok(toolSource.includes(`${history.historyResponseFlag}: false`), 'history response reports fullContentStored false')
  const historySection = guide.slice(guide.indexOf('## Prompt history'), guide.indexOf('## Feedback'))
  for (const key of history.promptKeys) assert.ok(historySection.includes(`\`${key}\``), `guide lists prompt key ${key}`)
  for (const key of history.promptKeys) assert.ok(historySource.includes(`'${key}'`), `source whitelists prompt key ${key}`)
  for (const field of [...history.fields, ...history.optionalFields]) {
    assert.ok(historySection.includes(`\`${field}\``), `guide lists history field ${field}`)
    assert.ok(historySource.includes(field), `source stores history field ${field}`)
  }
  assert.ok(guide.includes('Full prompt text is never stored'), 'guide says full prompt text is never stored')
  assert.ok(guide.includes('`AGENT_ENV_PROMPT_HISTORY=0`') && guide.includes('`AGENT_ENV_PROMPT_HISTORY_MAX_BYTES`') && guide.includes('4 MiB'), 'guide documents prompt history switch and cap')
  assert.ok(testSource.includes('UNIQUE_TAIL_SHOULD_NOT_BE_STORED') && testSource.includes('full prompt text is not stored'), 'R225 test proves tail is not stored')
  assert.ok(testSource.includes('snippet is capped at 200 characters'), 'R225 test proves the 200-char cap')

  // Feedback, learned weights, outcome ledger and state file.
  const fb = CONTEXT_OPTIMIZER_FACTS.feedback
  assert.deepEqual([...fb.outcomes], ['success', 'partial', 'failed', 'unknown'])
  assert.ok(toolSource.includes("z.enum(['success', 'partial', 'failed', 'unknown'])"), 'tool accepts the four feedback outcomes')
  assert.equal(Number(storeSource.match(/const SOURCE_STEP = ([\d.]+)/)?.[1]), fb.sourceStep)
  assert.equal(Number(storeSource.match(/const TERM_STEP = ([\d.]+)/)?.[1]), fb.termStep)
  assert.equal(Number(storeSource.match(/const MAX_PACKS = (\d+)/)?.[1]), fb.maxPacks)
  assert.equal(Number(storeSource.match(/const MAX_FEEDBACK = (\d+)/)?.[1]), fb.maxFeedback)
  assert.equal(Number(libSource.match(/sourceMin: ([\d.]+)/)?.[1]), fb.sourceMin)
  assert.equal(Number(libSource.match(/sourceMax: ([\d.]+)/)?.[1]), fb.sourceMax)
  assert.equal(Number(libSource.match(/termMin: ([\d.]+)/)?.[1]), fb.termMin)
  assert.equal(Number(libSource.match(/termMax: ([\d.]+)/)?.[1]), fb.termMax)
  assert.equal(fb.ledgerSource, 'context_optimizer')
  assert.equal(fb.ledgerKind, 'context_pack_feedback')
  assert.equal(fb.workPerformed, false)
  assert.equal(fb.stateFile, '$AGENT_ENV_HOME/context-optimizer.json')
  assert.equal(fb.stateEnv, 'AGENT_ENV_CONTEXT_OPTIMIZER_FILE')
  assert.ok(toolSource.includes("source: 'context_optimizer'") && toolSource.includes("kind: 'context_pack_feedback'"), 'tool appends the context_pack_feedback ledger line')
  assert.ok(toolSource.includes('workPerformed: false'), 'feedback ledger line keeps workPerformed false')
  assert.ok(configSource.includes("process.env.AGENT_ENV_CONTEXT_OPTIMIZER_FILE?.trim() || join(home, 'context-optimizer.json')"), 'config wires context-optimizer.json')
  for (const text of ['0.06', '0.03', '0.5-1.8', '0.75-1.3', 'source: "context_optimizer"', 'context_pack_feedback', 'workPerformed: false', '$AGENT_ENV_HOME/context-optimizer.json', 'AGENT_ENV_CONTEXT_OPTIMIZER_FILE']) {
    assert.ok(guide.includes(text), `guide documents feedback fact ${text}`)
  }
  assert.ok(guide.includes('Packs are capped at 50 and feedback records at 200'), 'guide documents pack and feedback caps')
  assert.ok(proof.includes('0.06') && proof.includes('0.03') && proof.includes('0.5-1.8') && proof.includes('0.75-1.3'), 'proof records weight steps and bounds')
  assert.ok(guide.includes('There are no rules by\n  tool id or tool name.') && proof.includes('never keys rules\n  on a tool id or name.'), 'docs say rules never key on tool id or name')
  assert.ok(testSource.includes('used handover source weight rises on success') && testSource.includes('used source weight falls on failure'), 'R225 test checks weight direction')

  // Citations, dedupe and redaction.
  assert.equal(CONTEXT_OPTIMIZER_FACTS.citations.format, '[source: <type>:<ref>; relevance <score>]')
  assert.ok(guide.includes(CONTEXT_OPTIMIZER_FACTS.citations.format), 'guide uses the citation format')
  assert.ok(libSource.includes('[source: ${item.citation}; relevance ${item.relevance}]'), 'lib emits the citation format')
  assert.ok(libSource.includes('seenFingerprints') && libSource.includes('seenSources'), 'lib dedupes by content fingerprint and citation')
  assert.ok(guide.includes('Duplicates are removed by content fingerprint and by citation'), 'guide explains dedupe')
  assert.ok(proof.includes('Duplicates are removed by content fingerprint and citation'), 'proof explains dedupe')
  assert.ok(CONTEXT_OPTIMIZER_FACTS.citations.redaction === 'redactText' && libSource.includes('redactText') && toolSource.includes('redacts secrets'), 'lib redacts text and tool declares secret redaction')
  assert.ok(guide.includes('redactText') && guide.includes('never includes a raw secret'), 'guide documents redaction')
  assert.ok(testSource.includes('api key not in package') && testSource.includes('bearer token not in package'), 'R225 test checks secret redaction')
  assert.ok(libSource.includes('Math.ceil(text.length / 4)'), 'estimateTokens is ceil(chars / 4)')
  assert.equal(CONTEXT_OPTIMIZER_FACTS.tokenEstimator, 'ceil(chars / 4)')
  assert.ok(guide.includes('ceil(chars / 4)') && proof.includes('ceil(chars / 4)'), 'docs state the token estimator')

  // Frozen measurement: 4 tasks, 10 archive notes, 400 budget, 2084 -> 415, 4/4 hits.
  const m = CONTEXT_PACK_MEASUREMENT
  assert.deepEqual([...m.frozenTasks], ['release', 'billing', 'incident', 'onboarding'])
  assert.equal(m.totalTasks, 4)
  assert.equal(m.matchingExcerpts, 4)
  assert.equal(m.archivedNotes, 10)
  assert.equal(m.budgetTokens, 400)
  assert.equal(m.beforeTokens, 2084)
  assert.equal(m.afterTokens, 415)
  assert.equal(m.hitsBefore, 4)
  assert.equal(m.hitsAfter, 4)
  assert.equal(m.tunedAfterFirstRun, false)
  assert.equal(m.tokenEstimator, 'ceil(chars / 4)')
  const frozenMatch = testSource.match(/const frozenTasks = \[([\s\S]*?)\n    \]/)
  assert.ok(frozenMatch, 'test defines frozenTasks')
  assert.deepEqual([...frozenMatch![1].matchAll(/id: '([^']+)'/g)].map((match) => match[1]), [...m.frozenTasks])
  assert.ok(testSource.includes('Array.from({ length: 10 }'), 'test adds 10 unrelated archive notes')
  assert.ok(testSource.includes('maxTokenBudget: 400'), 'frozen pack uses a 400-token budget')
  assert.ok(testSource.includes('not tuned after the first run'), 'test says the set was not tuned after the first run')
  assert.ok(testSource.includes('assert.equal(hitsAfter, hitsBefore'), 'test checks hits are preserved')
  assert.ok(proof.includes('4 tasks (`release`, `billing`, `incident`, `onboarding`)'), 'proof names the frozen tasks')
  assert.ok(proof.includes('4 matching source excerpts plus 10 unrelated archive notes'), 'proof records 4 matching excerpts plus 10 archive notes')
  assert.ok(proof.includes('400-token budget'), 'proof records the 400-token budget')
  assert.ok(proof.includes('| Total tokens (4 tasks) | 2,084 | 415 |'), 'proof table has 2,084 -> 415')
  assert.ok(proof.includes('| Required fact hits | 4 / 4 | 4 / 4 |'), 'proof table has 4/4 hits')
  assert.ok(proof.includes('beforeTokens=2084 afterTokens=415 hitsBefore=4 hitsAfter=4'), 'proof PASS output matches measurement')
  assert.ok(proof.includes('does not measure end-to-end model answer\nquality or live token billing in a host'), 'proof states measurement scope honestly')
  assert.ok(guide.includes('estimates rather than a tokenizer run'), 'guide says token counts are local estimates')
  assert.ok(testSource.includes('raw source dump vs packed context') || testSource.includes('Before = dump'), 'test describes before/after scope')

  // Continuous Improvement link uses category context; R243 hook details are not claimed.
  assert.equal(CONTEXT_OPTIMIZER_FACTS.continuousImprovementCategory, 'context')
  assert.ok(ciDoc.includes('R225 context optimizer') && ciDoc.includes('category (`context`)'), 'Continuous Improvement doc links R225 under category context')
  assert.ok(guide.includes('context') && guide.includes('outcome ledger'), 'guide mentions context outcomes')

  // R593: 24-task real-data benchmark, raw CSV, proof and six-language table copy.
  const [benchmarkCsv, benchmarkProof] = await Promise.all([
    read('console/docs/proof/R593-token-savings.csv'),
    read('console/docs/proof/R593-token-savings.md'),
  ])
  const bench = CONTEXT_PACK_BENCHMARK
  assert.equal(bench.round, 'R593')
  assert.equal(bench.tasks.length, 24)
  assert.equal(bench.variants.length, 3)
  assert.deepEqual(bench.variants.map((variant) => variant.id), ['full', 'clipped', 'pack'])
  assert.ok(new Set(bench.tasks.map((task) => task.toolGroup)).size >= 16, 'R593 covers many tool groups')
  assert.equal(bench.modelMeasurement.modelMeasured, false)
  assert.ok(String(bench.modelMeasurement.missingKey).includes('EVAL_MODEL_API_KEY'))
  assert.equal(bench.tokenizer.name, 'gpt-tokenizer')
  assert.equal(bench.tokenizer.encoding, 'r50k_base')
  assert.equal(bench.limitTokens, 900)
  assert.equal(bench.clipTokens, 900)
  assert.equal(bench.corpus.handovers, 9)
  assert.equal(bench.corpus.prompts, 5)
  assert.equal(bench.corpus.traces, 181)
  assert.equal(bench.corpus.fullTokens, 16081)
  const [benchFull, benchClipped, benchPack] = bench.variants
  assert.equal(benchFull.inputTokens.mean, 16100.46)
  assert.equal(benchClipped.inputTokens.mean, 919.46)
  assert.equal(benchPack.inputTokens.mean, 1166.29)
  assert.equal(benchFull.relevance.mean, 1)
  assert.equal(benchClipped.relevance.mean, 0.5833)
  assert.equal(benchPack.relevance.mean, 0.75)
  assert.equal(benchFull.missedCriticalSections, 0)
  assert.equal(benchClipped.missedCriticalSections, 10)
  assert.equal(benchPack.missedCriticalSections, 6)
  assert.equal(benchPack.savingsPct.inputTokens.mean, 92.76)
  assert.equal(benchPack.savingsPct.inputTokens.median, 92.75)
  assert.equal(benchPack.savingsPct.inputTokens.p95, 92.8)
  assert.equal(benchPack.passRatePct, 75)
  assert.equal(benchClipped.passRatePct, 58.33)
  const csvLines = benchmarkCsv.trim().split('\n')
  assert.equal(csvLines.length, 73, 'R593 CSV has header plus 24 x 3 rows')
  for (const column of ['task_id', 'tool_group', 'prompt', 'variant', 'input_tokens', 'output_tokens', 'time_ms', 'relevance', 'missed_critical_sections']) {
    assert.ok(csvLines[0]!.includes(column), `R593 CSV has column ${column}`)
  }
  for (const variant of ['full', 'clipped', 'pack']) {
    assert.equal(csvLines.slice(1).filter((line) => line.includes(`,${variant},`)).length, 24, `R593 CSV has 24 ${variant} rows`)
  }
  for (const marker of ['Method', 'Raw data', 'Conclusions', 'No model key', 'EVAL_MODEL_API_KEY', 'R593-token-savings.csv', 'gpt-tokenizer', 'r50k_base', '16,081', '92.76', '92.75', '92.80', '75', '58.33']) {
    assert.ok(benchmarkProof.includes(marker), `R593 proof includes ${marker}`)
  }
  for (const marker of [
    'CONTEXT_PACK_BENCHMARK_R598',
    'CONTEXT_PACK_BENCHMARK_R599',
    'data-context-pack-benchmark',
    'data-benchmark-variant=',
    'data-benchmark-round=',
    'data-benchmark-input-mean=',
    'data-benchmark-relevance=',
    'data-benchmark-missed=',
    'data-benchmark-trace-passed=',
    'data-benchmark-trace-total=',
    'data-benchmark-savings-mean=',
    'benchmarkTitle',
    'benchConclusion',
    'benchModelNote',
    'benchVariantPackBefore',
    'benchVariantPackAfter',
    'benchVariantPackAfterR599',
    'benchTraceCoverage',
    'benchRound',
  ]) {
    assert.ok(section.includes(marker), `context optimizer section includes R598 marker ${marker}`)
  }

  // R598: same 24 tasks rerun with adaptive per-source budget, explicit before/after comparison.
  const [benchmarkCsvR598, benchmarkProofR598] = await Promise.all([
    read('console/docs/proof/R598-token-savings.csv'),
    read('console/docs/proof/R598-token-savings.md'),
  ])
  const benchR598 = CONTEXT_PACK_BENCHMARK_R598
  assert.equal(benchR598.round, 'R598')
  assert.equal(benchR598.baselineRound, 'R593')
  assert.equal(benchR598.tasks.length, 24)
  assert.equal(benchR598.traceTaskIds.length, 6)
  assert.deepEqual(benchR598.traceTaskIds, ['r593-19', 'r593-20', 'r593-21', 'r593-22', 'r593-23', 'r593-24'])
  assert.equal(benchR598.modelMeasurement.modelMeasured, false)
  assert.ok(String(benchR598.modelMeasurement.missingKey).includes('EVAL_MODEL_API_KEY'))
  assert.equal(benchR598.tokenizer.name, 'gpt-tokenizer')
  assert.equal(benchR598.tokenizer.encoding, 'r50k_base')
  assert.equal(benchR598.builder.hardLimitTokens, 900)
  assert.equal(benchR598.builder.apiUnchanged, 'POST /api/context-packs/build')
  assert.equal(benchR598.builder.adaptive, true)
  assert.deepEqual(benchR598.builder.minShare, { handovers: 0.2, prompts: 0.24, traces: 0.24 })
  assert.equal(benchR598.builder.maxSingleSourceShare, 0.5)
  assert.equal(benchR598.corpus.handovers, 9)
  assert.equal(benchR598.corpus.prompts, 5)
  assert.equal(benchR598.corpus.traces, 181)
  assert.equal(benchR598.corpus.fullTokens, 16081)
  assert.equal(benchR598.corpus.fullSha256, '36d758c53a6472c75831db29fd9d30c330cdb10a1def1b65e9a299b89f345cc8')
  assert.deepEqual(benchR598.after.variants.map((variant) => variant.id), ['full', 'clipped', 'pack'])
  const afterFull = benchR598.after.variants[0]!
  const afterClipped = benchR598.after.variants[1]!
  const afterPack = benchR598.after.variants[2]!
  assert.equal(afterFull.inputTokens.mean, 16100.46)
  assert.equal(afterClipped.inputTokens.mean, 919.46)
  assert.equal(afterPack.inputTokens.mean, 853.88)
  assert.equal(afterPack.inputTokens.median, 839)
  assert.equal(afterPack.inputTokens.p95, 920)
  assert.equal(afterPack.relevance.mean, 0.9583)
  assert.equal(afterPack.passRatePct, 95.83)
  assert.equal(afterPack.missedCriticalSections, 1)
  assert.equal(afterPack.savingsPct.inputTokens.mean, 94.7)
  assert.equal(afterPack.savingsPct.inputTokens.median, 94.79)
  assert.equal(afterPack.savingsPct.inputTokens.p95, 94.97)
  assert.equal(afterFull.traceCoverage.passed, 6)
  assert.equal(afterClipped.traceCoverage.passed, 0)
  assert.equal(afterPack.traceCoverage.passed, 6)
  assert.equal(afterPack.traceCoverage.total, 6)
  assert.equal(benchR598.comparison.pack.before.inputMean, 1166.29)
  assert.equal(benchR598.comparison.pack.before.savingsMean, 92.76)
  assert.equal(benchR598.comparison.pack.before.relevancePct, 75)
  assert.equal(benchR598.comparison.pack.before.missedCriticalSections, 6)
  assert.equal(benchR598.comparison.pack.before.tracePassed, 0)
  assert.equal(benchR598.comparison.pack.before.traceTotal, 6)
  assert.equal(benchR598.comparison.pack.after.inputMean, 853.88)
  assert.equal(benchR598.comparison.pack.after.savingsMean, 94.7)
  assert.equal(benchR598.comparison.pack.after.relevancePct, 95.83)
  assert.equal(benchR598.comparison.pack.after.missedCriticalSections, 1)
  assert.equal(benchR598.comparison.pack.after.tracePassed, 6)
  assert.equal(benchR598.comparison.pack.after.traceTotal, 6)
  assert.equal(benchR598.comparison.pack.delta.tracePassed, 6)
  assert.equal(benchR598.tasks.filter((task) => task.isTraceTask).length, 6)
  assert.equal(benchR598.tasks.filter((task) => task.isTraceTask && task.after.passed).length, 6, 'all 6 trace tasks pass after R598')
  assert.equal(benchR598.tasks.filter((task) => task.after.passed).length, 23, '23 of 24 tasks pass after R598')
  const csvLinesR598 = benchmarkCsvR598.trim().split('\n')
  assert.equal(csvLinesR598.length, 145, 'R598 CSV has header plus R593 and R598 24 x 3 rows')
  for (const column of ['round', 'task_id', 'tool_group', 'prompt', 'variant', 'input_tokens', 'output_tokens', 'time_ms', 'relevance', 'missed_critical_sections']) {
    assert.ok(csvLinesR598[0]!.includes(column), `R598 CSV has column ${column}`)
  }
  for (const round of ['R593', 'R598']) {
    for (const variant of ['full', 'clipped', 'pack']) {
      assert.equal(csvLinesR598.slice(1).filter((line) => line.startsWith(`${round},`) && line.includes(`,${variant},`)).length, 24, `R598 CSV has 24 ${round} ${variant} rows`)
    }
  }
  for (const marker of ['Method', 'R598', 'R593', 'Raw data', 'Conclusions', 'No model key', 'EVAL_MODEL_API_KEY', 'R598-token-savings.csv', 'gpt-tokenizer', 'r50k_base', '16,081', '92.76', '75%', '0/6', '94.70', '95.83', '6/6', '853.88', '1 missed', 'POST /api/context-packs/build', '20%', '24%', '50%']) {
    assert.ok(benchmarkProofR598.includes(marker), `R598 proof includes ${marker}`)
  }


  // R599: same 24 tasks rerun after whole-token/IDF ranking and small-limit protection; third round column.
  const [benchmarkCsvR599, benchmarkProofR599] = await Promise.all([
    read('console/docs/proof/R599-token-savings.csv'),
    read('console/docs/proof/R599-token-savings.md'),
  ])
  const benchR599 = CONTEXT_PACK_BENCHMARK_R599
  assert.equal(benchR599.round, 'R599')
  assert.deepEqual([...benchR599.baselineRounds], ['R593', 'R598'])
  assert.equal(benchR599.tasks.length, 24)
  assert.equal(benchR599.traceTaskIds.length, 6)
  assert.deepEqual(benchR599.traceTaskIds, ['r593-19', 'r593-20', 'r593-21', 'r593-22', 'r593-23', 'r593-24'])
  assert.equal(benchR599.modelMeasurement.modelMeasured, false)
  assert.ok(String(benchR599.modelMeasurement.missingKey).includes('EVAL_MODEL_API_KEY'))
  assert.equal(benchR599.tokenizer.name, 'gpt-tokenizer')
  assert.equal(benchR599.tokenizer.encoding, 'r50k_base')
  assert.equal(benchR599.builder.hardLimitTokens, 900)
  assert.equal(benchR599.builder.apiUnchanged, 'POST /api/context-packs/build')
  assert.equal(benchR599.builder.adaptive, true)
  assert.deepEqual(benchR599.builder.minShare, { handovers: 0.15, prompts: 0.24, traces: 0.24 })
  assert.equal(benchR599.builder.maxSingleSourceShare, 0.5)
  assert.equal(benchR599.corpus.handovers, 9)
  assert.equal(benchR599.corpus.prompts, 5)
  assert.equal(benchR599.corpus.traces, 181)
  assert.equal(benchR599.corpus.fullTokens, 16081)
  assert.equal(benchR599.corpus.fullSha256, '36d758c53a6472c75831db29fd9d30c330cdb10a1def1b65e9a299b89f345cc8')
  assert.deepEqual(benchR599.after.variants.map((variant) => variant.id), ['full', 'clipped', 'pack'])
  const afterFullR599 = benchR599.after.variants[0]!
  const afterClippedR599 = benchR599.after.variants[1]!
  const afterPackR599 = benchR599.after.variants[2]!
  assert.equal(afterFullR599.inputTokens.mean, 16100.46)
  assert.equal(afterClippedR599.inputTokens.mean, 919.46)
  assert.equal(afterPackR599.inputTokens.mean, 892.08)
  assert.equal(afterPackR599.inputTokens.median, 889)
  assert.equal(afterPackR599.inputTokens.p95, 921)
  assert.equal(afterPackR599.relevance.mean, 1)
  assert.equal(afterPackR599.passRatePct, 100)
  assert.equal(afterPackR599.missedCriticalSections, 0)
  assert.equal(afterPackR599.savingsPct.inputTokens.mean, 94.46)
  assert.equal(afterPackR599.savingsPct.inputTokens.median, 94.48)
  assert.equal(afterPackR599.savingsPct.inputTokens.p95, 94.67)
  assert.equal(afterFullR599.traceCoverage.passed, 6)
  assert.equal(afterClippedR599.traceCoverage.passed, 0)
  assert.equal(afterPackR599.traceCoverage.passed, 6)
  assert.equal(afterPackR599.traceCoverage.total, 6)
  assert.equal(benchR599.comparison.pack.before.inputMean, 1166.29)
  assert.equal(benchR599.comparison.pack.before.savingsMean, 92.76)
  assert.equal(benchR599.comparison.pack.before.relevancePct, 75)
  assert.equal(benchR599.comparison.pack.before.missedCriticalSections, 6)
  assert.equal(benchR599.comparison.pack.before.tracePassed, 0)
  assert.equal(benchR599.comparison.pack.before.traceTotal, 6)
  assert.equal(benchR599.comparison.pack.afterR598.inputMean, 853.88)
  assert.equal(benchR599.comparison.pack.afterR598.savingsMean, 94.7)
  assert.equal(benchR599.comparison.pack.afterR598.relevancePct, 95.83)
  assert.equal(benchR599.comparison.pack.afterR598.missedCriticalSections, 1)
  assert.equal(benchR599.comparison.pack.afterR598.tracePassed, 6)
  assert.equal(benchR599.comparison.pack.afterR598.traceTotal, 6)
  assert.equal(benchR599.comparison.pack.after.inputMean, 892.08)
  assert.equal(benchR599.comparison.pack.after.savingsMean, 94.46)
  assert.equal(benchR599.comparison.pack.after.relevancePct, 100)
  assert.equal(benchR599.comparison.pack.after.missedCriticalSections, 0)
  assert.equal(benchR599.comparison.pack.after.tracePassed, 6)
  assert.equal(benchR599.comparison.pack.after.traceTotal, 6)
  assert.equal(benchR599.comparison.pack.delta.tracePassed, 6)
  assert.equal(benchR599.comparison.pack.deltaFromR598.relevancePct, 4.17)
  assert.equal(benchR599.comparison.pack.deltaFromR598.missedCriticalSections, -1)
  assert.equal(benchR599.tasks.filter((task) => task.isTraceTask).length, 6)
  assert.equal(benchR599.tasks.filter((task) => task.isTraceTask && task.after.passed).length, 6, 'all 6 trace tasks pass after R599')
  assert.equal(benchR599.tasks.filter((task) => task.after.passed).length, 24, '24 of 24 tasks pass after R599')
  assert.equal(benchR599.tasks.find((task) => task.id === 'r593-02')!.after.passed, true, 'r593-02 passes after R599')
  const csvLinesR599 = benchmarkCsvR599.trim().split('\n')
  assert.equal(csvLinesR599.length, 217, 'R599 CSV has header plus R593, R598 and R599 24 x 3 rows')
  for (const column of ['round', 'task_id', 'tool_group', 'prompt', 'variant', 'input_tokens', 'output_tokens', 'time_ms', 'relevance', 'missed_critical_sections']) {
    assert.ok(csvLinesR599[0]!.includes(column), `R599 CSV has column ${column}`)
  }
  for (const round of ['R593', 'R598', 'R599']) {
    for (const variant of ['full', 'clipped', 'pack']) {
      assert.equal(csvLinesR599.slice(1).filter((line) => line.startsWith(`${round},`) && line.includes(`,${variant},`)).length, 24, `R599 CSV has 24 ${round} ${variant} rows`)
    }
  }
  for (const marker of ['Method', 'R599', 'R593', 'R598', 'r593-02', 'whole-token', 'IDF', '24/24', '100%', '94.46', '94.48', '94.67', '892.08', '6/6', '0/6', '15%', '24%', '50%', '200', '4000', '900', 'POST /api/context-packs/build', 'No model key', 'EVAL_MODEL_API_KEY', 'R599-token-savings.csv', 'R593-token-savings.json', 'R598-token-savings.json', 'gpt-tokenizer', 'r50k_base', '16,081']) {
    assert.ok(benchmarkProofR599.includes(marker), `R599 proof includes ${marker}`)
  }

  // Section and chart wiring.
  for (const marker of [
    'data-context-optimizer',
    'id="context-optimizer"',
    'ContextPackChart',
    'CONTEXT_OPTIMIZER_FACTS',
    'CONTEXT_PACK_MEASUREMENT',
    'CONTEXT_OPTIMIZER_FACTS.sources',
    'CONTEXT_OPTIMIZER_FACTS.promptHistory.file',
    'CONTEXT_OPTIMIZER_FACTS.docs.guide',
    'CONTEXT_OPTIMIZER_FACTS.docs.proof',
    'CONTEXT_OPTIMIZER_FACTS.docs.tool',
  ]) {
    assert.ok(section.includes(marker), `section includes ${marker}`)
  }
  for (const marker of [
    'useDraw',
    'var(--color-',
    'data-context-pack-chart',
    'data-context-pack-stage=',
    'data-context-pack-tokens=',
    'data-context-pack-hits=',
    'role="img"',
  ]) {
    assert.ok(chart.includes(marker), `chart includes ${marker}`)
  }

  // Six-language copy: same shape, technical terms, honest numbers, no Polish fallback.
  const loadCopy = async (code: string) => {
    const mod = await import(`../../src/i18n/copy/lazy-${code}.ts`)
    return (mod as Record<string, any>)[`lazy${code[0]!.toUpperCase()}${code.slice(1)}`].improvement.contextOptimizer
  }
  const copies: Record<string, any> = {}
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) copies[code] = await loadCopy(code)
  const englishShape = shape(copies.en)
  for (const code of ['pl', 'de', 'es', 'fr', 'uk']) {
    assert.deepEqual(shape(copies[code]), englishShape, `${code} context optimizer copy has the same shape as EN`)
  }
  const sourceIds = CONTEXT_OPTIMIZER_FACTS.sources.map((source) => source.id).sort()
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const copy = copies[code]
    assert.deepEqual(Object.keys(copy.sourceNames).sort(), sourceIds)
    for (const id of sourceIds) assert.ok(copy.sourceNames[id].length > 0, `${code} names source ${id}`)
    const serialized = JSON.stringify(copy)
    for (const term of [
      'R593',
      'R598',
      'R599',
      '15%',
      '94.46',
      '94.48',
      '94.67',
      '892.08',
      '24/24',
      '100%',
      '16,081',
      '92.76',
      '92.75',
      '92.80',
      '94.70',
      '94.79',
      '94.97',
      '95.83%',
      '853.88',
      '6/6',
      '0/6',
      '20%',
      '24%',
      '50%',
      '75%',
      '58.33%',
      '1,166',
      'gpt-tokenizer',
      'r50k_base',
      'EVAL_MODEL_API_KEY',
      'R225',
      'context_optimizer',
      'optimization_advice',
      'AGENT_ENV_CONTEXT_PACK_BUDGET',
      '900',
      '200-4000',
      'AGENT_ENV_PROMPT_HISTORY=0',
      'AGENT_ENV_PROMPT_HISTORY_MAX_BYTES',
      '4 MiB',
      '0.06',
      '0.03',
      '0.5-1.8',
      '0.75-1.3',
      'success',
      'partial',
      'failed',
      'unknown',
      'redactText',
      'workPerformed',
      'context',
      '400',
      '415',
      '4/4',
      'ceil(chars / 4)',
      'SHA-256',
      '200',
    ]) {
      assert.ok(serialized.includes(term), `${code} context optimizer copy keeps technical term ${term}`)
    }
    assert.match(copy.chartNote, /2[ ,.\u00a0\u202f]?084/, `${code} chart note shows 2,084`)
    assert.ok(copy.chartBadge.length > 20 && copy.chartNote.includes('400') && copy.chartNote.includes('415'), `${code} labels the measurement scope`)
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(serialized), false, `${code} context optimizer copy has no Polish-only diacritics`)
      for (const guard of POLISH_GUARDS) assert.equal(serialized.includes(guard), false, `${code} context optimizer copy has no Polish fallback: ${guard}`)
    }
  }


  // R373 federation data, proofs, section wiring and six-language copy.
  const [federationSection, homeSource, layoutsSource, navSource, budgetSource, proof365, proof368, probesDoc] =
    await Promise.all([
      read('src/sections/Federation.tsx'),
      read('src/pages/Home.tsx'),
      read('src/sections/layouts.ts'),
      read('src/sections/Nav.tsx'),
      read('console/agent-env-mcp-server/src/federation/budget.ts'),
      read('console/docs/proof/r365-federation-hardening.md'),
      read('console/docs/proof/r368-federation-loose-ends.md'),
      read('console/docs/upstream-probes.md'),
    ])
  for (const path of Object.values(FEDERATION_DOCS)) {
    if (path === FEDERATION_DOCS.sourceDir) assert.ok((await inspectSourceDir(path)), `federation source dir exists: ${path}`)
    else assert.ok((await read(path)).length > 0, `federation doc exists: ${path}`)
  }
  assert.deepEqual(FEDERATION_LIMITS, {
    records: 10, toolsPerServer: 15, toolsTotal: 30, tokensPerTool: 600,
    tokensPerServer: 4_000, tokensTotal: 8_000, tokensDiscovery: 10_000,
  })
  assert.deepEqual([...FEDERATION_STATES], ['ready', 'degraded'])
  assert.deepEqual(
    FEDERATION_PROFILES.map((row) => [row.id, row.measured, row.limit]),
    [['gateway', 49, 600], ['tool_search', 261, 4_000], ['full', 1_860, 8_000], ['worstCase', 2_170, 10_000]],
  )
  assert.deepEqual(FEDERATION_MEASUREMENT, {
    records: 10, entriesPerRecord: 15, ready: 2, readyEntries: 30, degraded: 8,
    degradedReason: 'context_budget', readyTokens: 1_860,
    source: 'console/docs/proof/r365-federation-hardening.md',
    test: 'console/tests/token-budget.test.ts',
  })
  assert.equal(FEDERATION_LIVE.server, 'DeepWiki')
  assert.equal(FEDERATION_LIVE.url, 'https://mcp.deepwiki.com/mcp')
  assert.equal(FEDERATION_LIVE.tools, 3)
  assert.equal(FEDERATION_LIVE.toolNames.length, 3)
  assert.equal(FEDERATION_LIVE.probeMs, 571)
  assert.equal(FEDERATION_LIVE.recordedProofMs, 268)
  assert.equal(FEDERATION_PROBE.transport, 'streamable-http')
  assert.equal(FEDERATION_PROBE.scheme, 'https')
  assert.equal(FEDERATION_PROBE.port, 443)
  assert.equal(FEDERATION_PROBE.defaultTimeoutMs, 10_000)
  assert.equal(FEDERATION_PROBE.maxTimeoutMs, 30_000)
  assert.equal(FEDERATION_PROBE.maxDescriptionChars, 350)
  const toolSurfaceSource = await read('console/agent-env-mcp-server/src/lib/tool-surface.ts')
  assert.ok(toolSurfaceSource.includes(`MAX_DESCRIPTION_CHARS = ${FEDERATION_PROBE.maxDescriptionChars}`), 'federation description cap matches the server source')
  for (const code of [
    'redirect_rejected:3xx', 'tls_failed', 'timeout', 'payload_too_large', 'invalid_jsonrpc',
    'blocked_target:scheme', 'blocked_target:port', 'blocked_target:private_ip',
    'blocked_target:loopback', 'blocked_target:host', 'blocked_target:dns',
    'auth_unavailable', 'env_var_missing:<VAR>', 'probe_failed', 'invalid_catalog', 'context_budget',
  ]) assert.ok((FEDERATION_PROBE.errorCodes as readonly string[]).includes(code), `probe code ${code}`)
  assert.equal(FEDERATION_PROBE.errorCodes.length, 16)
  assert.ok(FEDERATION_APPROVAL.actions.includes('approveDigest') && FEDERATION_APPROVAL.actions.includes('quarantine'))
  assert.ok(budgetSource.includes('gateway: 600, tool_search: 4_000, full: 8_000, worstCase: 10_000'), 'source limits match site data')
  assert.ok(budgetSource.includes('toolTokens: 600, serverTools: 15, serverTokens: 4_000'), 'source per-server limits')
  assert.ok(budgetSource.includes('globalTools: 30, globalTokens: 8_000, discoveryTokens: 10_000'), 'source global limits')
  for (const marker of ['| `gateway` | 600 | 49 | yes |', '| `tool_search` | 4,000 | 261 | yes |', '| `full` | 8,000 | 1,860 | yes |', '| `worstCase` | 10,000 | 2,170 | yes |']) {
    assert.ok(proof365.includes(marker), `R365 proof records ${marker}`)
  }
  assert.ok(proof365.includes('30 entries, 1,860 catalog tokens') && proof365.includes('degraded'), 'R365 proof records ready and degraded states')
  assert.ok(proof368.includes('tools/list: 3 entries') && proof368.includes('probe time: 268 ms'), 'R368 proof records DeepWiki 3 tools and recorded probe time')
  assert.ok(probesDoc.includes('blocked_target') || probesDoc.includes('private'), 'probe docs cover SSRF blocking')
  assert.ok(probesDoc.toLowerCase().includes('approve'), 'probe docs cover digest approval')
  for (const marker of [
    'data-federation-limits', 'data-federation-live', 'FEDERATION_PROFILES',
    'FEDERATION_MEASUREMENT', 'FEDERATION_LIVE', 'FEDERATION_PROBE', 'Bars',
    'federation-context-cost', 'f.probeRules', 'f.approvalSteps', 'f.errorCodes',
  ]) assert.ok(federationSection.includes(marker), `federation section includes ${marker}`)
  assert.ok(layoutsSource.includes("'federation'"), 'section order includes federation')
  assert.ok(homeSource.includes('LazyFederation') && homeSource.includes('federation: LazyFederation'), 'Home renders lazy Federation')
  assert.ok(navSource.includes("'federation'"), 'nav includes federation')
  const federationCopy = async (code: string) => {
    const mod = await import(`../../src/i18n/copy/lazy-${code}.ts`)
    return (mod as Record<string, any>)[`lazy${code[0]!.toUpperCase()}${code.slice(1)}`]
  }
  const fedCopies: Record<string, any> = {}
  const releaseCopies: Record<string, any> = {}
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const lazy = await federationCopy(code)
    fedCopies[code] = lazy.federation
    releaseCopies[code] = lazy.releases
    const footer = (await read(`src/i18n/${code}.ts`)) + (await read(`src/i18n/shell/${code}.ts`))
    assert.ok(footer.includes("href: '/#federation'"), `${code} footer links federation`)
  }

  // R377: release history is generated from console/CHANGELOG.md only.
  const changelogSource = await read('console/CHANGELOG.md')
  const releaseHistory = JSON.parse(await read('src/release-history.generated.json'))
  const parsedReleases = parseChangelog(changelogSource)
  assert.equal(releaseHistory.source, 'console/CHANGELOG.md', 'history names CHANGELOG.md as its only source')
  assert.deepEqual(releaseHistory.releases, parsedReleases, 'generated history equals the parsed CHANGELOG.md entries')
  assert.equal(parsedReleases[0].version, '0.1.76')
  assert.equal(parsedReleases[0].date, '2026-12-30')
  assert.deepEqual(
    parsedReleases.slice(0, 3).map((entry: any) => [entry.version, entry.date]),
    [['0.1.76', '2026-12-30'], ['0.1.75', '2026-12-20'], ['0.1.74', '2026-12-20']],
    'latest three CHANGELOG entries are present',
  )
  const latestEntry = JSON.stringify(parsedReleases[0])
  for (const term of ['osiris-round-brief-index', 'R578', 'root dependencies']) {
    assert.ok(latestEntry.includes(term), `0.1.76 includes ${term}`)
  }
  const previousEntry = JSON.stringify(parsedReleases[1])
  for (const term of ['Training evidence', 'skill_matrix_auto_assign_training', 'Resource alerts and updates']) {
    assert.ok(previousEntry.includes(term), `0.1.75 generated entry stays as written in CHANGELOG (${term})`)
  }
  const olderEntry = JSON.stringify(parsedReleases[2])
  for (const term of ['Swarm simulation', 'PROJECT_NOT_FOUND', 'Registry usage measurements']) {
    assert.ok(olderEntry.includes(term), `0.1.74 generated entry stays as written in CHANGELOG (${term})`)
  }
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    assert.equal(releaseCopies[code].items, undefined, `${code} releases copy has no hand-kept items`)
    assert.deepEqual(
      shape(releaseCopies[code]),
      shape(releaseCopies.en),
      `${code} releases labels have the same key shape as EN`,
    )
    assert.ok(typeof releaseCopies[code].title === 'string' && releaseCopies[code].title.length > 0, `${code} releases heading is translated from a key`)
    if (code !== 'en') assert.notEqual(releaseCopies[code].title, releaseCopies.en.title, `${code} releases heading is translated`)
    const copySource = await read(`src/i18n/copy/lazy-${code}.ts`)
    const block = copySource.slice(copySource.indexOf('  releases: {'), copySource.indexOf('    guarantee: {', copySource.indexOf('  releases: {')))
    assert.ok(block.length > 0, `${code} releases block exists`)
    assert.ok(!/\b\d+\.\d+\.\d+\b/.test(block), `${code} releases copy has no hand-kept version numbers`)
  }
  const releasesSection = await read('src/sections/Releases.tsx')
  assert.ok(releasesSection.includes("from '../release-history.generated.json'"), 'Releases reads the generated history')
  assert.ok(!/\b0\.1\.\d+\b/.test(releasesSection), 'Releases component has no hand-kept version')
  assert.ok(releasesSection.includes('data-release-version') && releasesSection.includes('dateTime={item.date}'), 'Releases renders version and date from generated data')
  assert.ok(releasesSection.includes('change.heading') && releasesSection.includes('change.blocks'), 'Releases renders the CHANGELOG change list')

  // R377: feature numbers compare with their single sources of truth.
  assert.equal(FACTS.tools, MEASURED.manifest.full.tools, 'FACTS.tools matches the full manifest profile')
  assert.equal(COST_PROFILES.length, FACTS.profiles, 'cost-data has one row per client profile')
  for (const row of COST_PROFILES) {
    const manifest = (MEASURED.manifest as Record<string, { tools: number; tokens: number }>)[row.id]
    assert.ok(manifest, `src/facts.ts MEASURED.manifest has ${row.id}`)
    assert.equal(row.tools, manifest.tools, `${row.id}: src/cost-data.ts tools match MEASURED.manifest`)
    assert.equal(row.tokens, manifest.tokens, `${row.id}: src/cost-data.ts tokens match MEASURED.manifest`)
  }
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const mod = await import(`../../src/i18n/${code}.ts`)
    const copy = (mod as Record<string, any>)[code]
    const expectedTools = String(MEASURED.manifest.coding.tools)
    assert.ok(copy.profiles.coding.blurb.includes(expectedTools), `${code} coding blurb uses the manifest tool count`)
    assert.ok(copy.shots.overview.caption.includes(expectedTools), `${code} hero caption uses the manifest tool count`)
  }
  const federationNumbers = [
    FEDERATION_PROFILES.find((row) => row.id === 'gateway')!.measured,
    FEDERATION_PROFILES.find((row) => row.id === 'tool_search')!.measured,
    FEDERATION_PROFILES.find((row) => row.id === 'full')!.measured,
    FEDERATION_PROFILES.find((row) => row.id === 'worstCase')!.measured,
    FEDERATION_LIMITS.tokensPerTool,
    FEDERATION_LIMITS.tokensPerServer,
    FEDERATION_LIMITS.tokensTotal,
    FEDERATION_MEASUREMENT.records,
    FEDERATION_MEASUREMENT.entriesPerRecord,
    FEDERATION_MEASUREMENT.readyEntries,
    FEDERATION_LIVE.recordedProofMs,
    FEDERATION_LIVE.probeMs,
    FEDERATION_PROBE.port,
    FEDERATION_PROBE.maxListEntries,
    FEDERATION_PROBE.maxDescriptionChars,
  ]
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const digits = JSON.stringify(fedCopies[code]).replace(/\D+/g, '')
    for (const value of federationNumbers) {
      assert.ok(digits.includes(String(value)), `${code} federation copy keeps source number ${value}`)
    }
  }

  // R377: Site release sync gate (local logic plus the real CLI).
  const factsSourceText = await read('src/facts.ts')
  const productSourceText = await read('src/product.ts')
  const factsVersion = factsSourceText.match(/version:\s*'([^']+)'/)?.[1]
  const productVersion = productSourceText.match(/version:\s*'([^']+)'/)?.[1]
  const toolsCatalogText = await read('src/tools-catalog.generated.json')
  const toolsCatalog = JSON.parse(toolsCatalogText)
  const factsOutput = `ok   tools      page=${FACTS.tools} repo=${FACTS.tools}\nok   groups     page=${FACTS.groups} repo=${FACTS.groups}\nok   hosts      page=${FACTS.hosts} repo=${FACTS.hosts}\nfacts match: 0.1.76 with ${FACTS.tools} tools in ${FACTS.groups} groups, ${FACTS.hosts} hosts, 88 test suites, 7 client profiles`
  const base = {
    changelog: changelogSource,
    history: releaseHistory,
    factsVersion,
    productVersion,
    checkFacts: { ok: true, exitCode: 0, command: 'check:facts', output: factsOutput },
    toolsCatalog,
    toolsCatalogFresh: true,
  }
  assert.deepEqual(parseCheckFactsCounts(factsOutput), { tools: FACTS.tools, groups: FACTS.groups, hosts: FACTS.hosts }, 'gate reads tool, group and host counts from check:facts output')
  assert.equal(evaluateReleaseSync(base).ok, true, 'current tree passes Site release sync')
  const bumped = evaluateReleaseSync({
    ...base,
    changelog: `## 0.1.77 - 2026-12-31\n\n### Fake release\n\nFake text.\n\n${changelogSource}`,
  })
  assert.equal(bumped.ok, false, 'a newer CHANGELOG version fails the gate')
  assert.ok(bumped.failures.some((line: string) => line.includes('0.1.77') && line.includes('newer than the site footer')), 'gate names the newer version and the footer')
  const missingLastTwo = evaluateReleaseSync({
    ...base,
    history: { source: releaseHistory.source, releases: releaseHistory.releases.filter((entry: any) => !['0.1.76', '0.1.75'].includes(entry.version)) },
  })
  assert.equal(missingLastTwo.ok, false, 'missing latest CHANGELOG entries fail the gate')
  assert.ok(missingLastTwo.failures.some((line: string) => line.includes('0.1.76')))
  assert.ok(missingLastTwo.failures.some((line: string) => line.includes('0.1.75')))
  const wrongFacts = evaluateReleaseSync({
    ...base,
    checkFacts: { ok: false, exitCode: 1, command: 'check:facts', output: `FAIL tools page=${FACTS.tools} repo=${FACTS.tools + 1}\nok   groups     page=${FACTS.groups} repo=${FACTS.groups}` },
  })
  assert.equal(wrongFacts.ok, false, 'a tool count or context cost difference from check:facts fails the gate')
  assert.ok(wrongFacts.failures.some((line: string) => line.includes('tool count or context cost differs from check:facts')))

  // R386: whole tool catalogue generated from the server registry + tools/list snapshot.
  const registrySource = await read('console/agent-env-mcp-server/src/tools/env.ts')
  const toolsSnapshot = JSON.parse(await read('console/docs/proof-agent-ux/tools-snapshot.json'))
  const rebuiltCatalog = buildToolsCatalog({ registry: registrySource, snapshot: toolsSnapshot })
  assert.equal(toolsCatalogSource(rebuiltCatalog), toolsCatalogText, 'src/tools-catalog.generated.json is fresh from env.ts and tools-snapshot.json')
  assert.deepEqual(toolsCatalog.counts, { tools: FACTS.tools, groups: FACTS.groups, entries: 403 }, 'generated catalogue counts match facts (399 tools in 53 groups, 402 group entries)')
  assert.equal(toolsCatalog.groups.length, FACTS.groups)
  const manifestGroups = parseToolGroups(registrySource)
  assert.deepEqual(toolsCatalog.groups.map((group: any) => group.id), manifestGroups.map((group: any) => group.group), 'generated groups follow TOOL_GROUPS order')
  const snapshotTitles = new Map(toolsSnapshot.profiles.full.tools.map((tool: any) => [tool.name, String(tool.title ?? '').replace(/\s+/g, ' ').trim()]))
  for (const manifestGroup of manifestGroups) {
    const generatedGroup = toolsCatalog.groups.find((group: any) => group.id === manifestGroup.group)
    assert.ok(generatedGroup, `generated catalogue contains group ${manifestGroup.group}`)
    assert.deepEqual(generatedGroup.tools.map((tool: any) => tool.name), manifestGroup.tools, `generated group ${manifestGroup.group} has the manifest names in order`)
    for (const tool of generatedGroup.tools) {
      assert.ok(tool.summary.length > 0 && !/[\r\n]/.test(tool.summary), `${tool.name} has a one-line summary`)
      assert.equal(tool.summary, snapshotTitles.get(tool.name), `${tool.name} summary equals the server title`)
    }
  }
  assert.equal(new Set(toolsCatalog.groups.flatMap((group: any) => group.tools.map((tool: any) => tool.name))).size, FACTS.tools, 'generated catalogue has 399 distinct tools')
  const toolsHomeSource = await read('src/pages/Home.tsx')
  const toolsLayoutsSource = await read('src/sections/layouts.ts')
  const toolsSection = await read('src/sections/Tools.tsx')
  assert.ok(toolsLayoutsSource.includes("'tool-catalog'") && toolsLayoutsSource.includes("'Tools'"), 'section order and metadata include tool-catalog')
  assert.ok(toolsHomeSource.includes("const LazyTools = deferred('tool-catalog'") && toolsHomeSource.includes("'tool-catalog': LazyTools"), 'Home renders Tools in a lazy chunk')
  assert.ok(toolsSection.includes("from '../tools-catalog.generated.json'"), 'Tools reads the generated catalogue')
  assert.ok(toolsSection.includes('aria-labelledby="tool-catalog-title"') && toolsSection.includes('data-tool-group'), 'Tools renders accessible group rows from generated data')
  assert.ok(toolsSection.includes('useLazyCopy') && toolsSection.includes('copy.empty'), 'Tools uses six-language lazy copy and a plain empty state')
  assert.ok(toolsSection.includes('new Set(shown.flatMap('), 'Tools counter uses distinct tools, not the 395 shared group entries')
  assert.ok(!toolsSection.includes('env_overview') && !toolsSection.includes('memory_search'), 'Tools has no hand-kept tool names')

  const toolsCopies: Record<string, any> = {}
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const lazy = await federationCopy(code)
    toolsCopies[code] = lazy.tools
    const copy = toolsCopies[code]
    assert.ok(copy, `${code} lazy copy has a tools block`)
    assert.deepEqual(shape(copy), shape(toolsCopies.en), `${code} tools copy has the same key shape as EN`)
    assert.ok(copy.title.includes(String(FACTS.tools)) && copy.title.includes(String(FACTS.groups)), `${code} tools heading carries 399 and 53`)
    assert.ok(typeof copy.eyebrow === 'string' && copy.eyebrow.length > 0 && typeof copy.sub === 'string' && copy.sub.length > 0, `${code} tools headings are present`)
    assert.ok(typeof copy.searchLabel === 'string' && copy.searchLabel.length > 0, `${code} tools search label is present`)
    assert.ok(copy.searchPlaceholder.includes(String(FACTS.tools)) && copy.searchPlaceholder.includes(String(FACTS.groups)), `${code} tools placeholder carries the counts`)
    assert.ok(copy.groupCount(2).includes('2') && copy.toolCount(2).includes('2'), `${code} tools count labels format numbers`)
    assert.ok(copy.empty('zzzz').includes('zzzz'), `${code} tools empty state names the query`)
    if (code !== 'en') {
      for (const key of ['eyebrow', 'title', 'sub', 'searchLabel', 'searchPlaceholder']) {
        assert.notEqual(copy[key], toolsCopies.en[key], `${code} tools ${key} is translated, not English`)
      }
      assert.notEqual(copy.empty('zzzz'), toolsCopies.en.empty('zzzz'), `${code} tools empty state is translated`)
      const serialized = JSON.stringify(copy)
      if (code !== 'pl') assert.equal(POLISH_ONLY.test(serialized), false, `${code} tools copy has no Polish-only diacritics`)
    }
    const top = await import(`../../src/i18n/${code}.ts`)
    const labels = new Set(((top as Record<string, any>)[code]).catalogue.groups.map((group: any) => group.id))
    for (const group of toolsCatalog.groups) assert.ok(labels.has(group.id), `${code} catalogue has the group label for ${group.id}`)
    const copySource = await read(`src/i18n/copy/lazy-${code}.ts`)
    assert.ok(copySource.includes('  tools: {'), `${code} lazy copy source has the tools block (no preview-only key)`)
  }

  // R386: a fake added tool changes the generated file and the gate catches the count mismatch.
  const fakeRegistry = registrySource.replace(
    "{ group: 'environment', tools: ['env_overview', 'env_check', 'time_convert'] }",
    "{ group: 'environment', tools: ['env_overview', 'env_check', 'time_convert', '__KEEP_R386_TOOL__'] }",
  )
  assert.notEqual(fakeRegistry, registrySource, 'fake tool injection changed the registry source')
  const fakeSnapshot = structuredClone(toolsSnapshot)
  fakeSnapshot.profiles.full.tools.push({ name: '__KEEP_R386_TOOL__', title: 'Fake tool added by the R386 test', description: 'Fake.' })
  fakeSnapshot.profiles.full.count = fakeSnapshot.profiles.full.tools.length
  const fakeCatalog = buildToolsCatalog({ registry: fakeRegistry, snapshot: fakeSnapshot })
  const fakeSource = toolsCatalogSource(fakeCatalog)
  assert.notEqual(fakeSource, toolsCatalogText, 'a fake added tool changes the generated file')
  assert.equal(fakeCatalog.counts.tools, FACTS.tools + 1, 'fake generated file counts 383 tools')
  assert.equal(fakeCatalog.counts.groups, FACTS.groups, 'fake generated file keeps 53 groups')
  assert.ok(fakeSource.includes('__KEEP_R386_TOOL__') && fakeSource.includes('Fake tool added by the R386 test'), 'fake generated file carries the fake tool and summary')
  const fakeMismatch = evaluateReleaseSync({
    ...base,
    toolsCatalog: fakeCatalog,
    toolsCatalogFresh: true,
    checkFacts: { ok: true, exitCode: 0, command: 'check:facts', output: factsOutput },
  })
  assert.equal(fakeMismatch.ok, false, 'gate catches the fake tool count mismatch')
  assert.ok(fakeMismatch.failures.some((line: string) => line.includes('tools catalogue') && line.includes(String(FACTS.tools + 1)) && line.includes(`check:facts counted ${FACTS.tools}`) && line.includes('tool count differs from check:facts')), `gate names the fake count mismatch: ${fakeMismatch.failures.join('; ')}`)
  const staleCatalog = evaluateReleaseSync({ ...base, toolsCatalogFresh: false })
  assert.equal(staleCatalog.ok, false, 'a stale generated tool catalogue fails the gate')
  assert.ok(staleCatalog.failures.some((line: string) => line.includes('tools catalogue file is stale')))
  // R390: host catalogue generated from the installer host tables and console HOST_CONFIGS.
  const [
    hostsCatalogText, panelSource, setupInstallerSource, configSnippetsSource, legacyHostsSource,
    hostsHomeSource, hostsLayoutsSource, hostsSection,
  ] = await Promise.all([
    read('src/hosts.generated.json'),
    read('console/src/lib/agent-panel.ts'),
    read('console/agent-env-mcp-server/src/setup-installer.ts'),
    read('console/agent-env-mcp-server/src/config-snippets.ts'),
    read('console/agent-env-mcp-server/src/hostconfig.ts'),
    read('src/pages/Home.tsx'),
    read('src/sections/layouts.ts'),
    read('src/sections/Hosts.tsx'),
  ])
  const hostsCatalog = JSON.parse(hostsCatalogText)
  const rebuiltHosts = await buildHostsCatalog({
    hostConfigsSource: panelSource,
    setupInstallerSource,
    configSnippetsSource,
    legacyHostsSource,
  })
  assert.equal(hostsCatalogSource(rebuiltHosts), hostsCatalogText, 'src/hosts.generated.json is fresh from installer host tables and console HOST_CONFIGS')
  assert.deepEqual(hostsCatalog.counts, { hosts: FACTS.hosts }, 'generated host catalogue counts match facts (20 hosts)')
  assert.equal(hostsCatalog.hosts.length, FACTS.hosts)
  const setupHosts = [...setupInstallerSource.match(/export const SETUP_HOSTS = \[([\s\S]*?)\] as const/)![1]!.matchAll(/'([^']+)'/g)].map((match) => match[1])
  assert.deepEqual(hostsCatalog.hosts.map((host: any) => host.id), setupHosts, 'generated hosts follow SETUP_HOSTS order')
  assert.equal(hostsCatalog.endpoint, 'https://your-server.example/mcp?profile=gateway')
  for (const host of hostsCatalog.hosts) {
    assert.ok(host.name.length > 0 && host.configPath.length > 0 && host.docPath.startsWith('console/docs/hosts/'), `${host.id} has name, config path and doc path`)
    assert.ok(host.config.includes('https://your-server.example/mcp?profile=gateway'), `${host.id} config targets the default OAuth endpoint`)
    assert.equal(host.config.includes('Authorization'), false, `${host.id} config has no token header`)
  }
  assert.ok(hostsLayoutsSource.indexOf("'hosts'") > hostsLayoutsSource.indexOf("'tool-catalog'"), 'hosts section sits after tool-catalog')
  assert.ok(hostsHomeSource.includes("const LazyHosts = deferred('hosts'") && hostsHomeSource.includes('hosts: LazyHosts'), 'Home renders Hosts in a lazy chunk')
  assert.ok(hostsSection.includes("from '../hosts.generated.json'") && hostsSection.includes('HOSTS.map'), 'Hosts renders generated hosts')
  assert.ok(hostsSection.includes('data-host={host.id}') && hostsSection.includes('data-host-copy={host.id}') && hostsSection.includes('type="button"'), 'Hosts has keyboard-reachable native copy buttons')
  assert.ok(hostsSection.includes('role="status"'), 'Hosts exposes copy status')
  assert.ok(hostsSection.includes('copy.copied') && hostsSection.includes('copy.copyFailed') && hostsSection.includes('copy.empty'), 'Hosts uses copied, failure and empty states')
  assert.ok(hostsSection.includes('descriptions[host.id] ?? copy.descriptionFallback'), 'Hosts renders localized host descriptions')
  assert.ok(hostsSection.includes('useLazyCopy') && hostsSection.includes('copy.copyLabel') && hostsSection.includes('copy.configPath'), 'Hosts uses six-language lazy copy')
  assert.ok(!hostsSection.includes("'claude-code'") && !hostsSection.includes("'microsoft-365-copilot'"), 'Hosts has no hand-kept host list')

  const hostsCopies: Record<string, any> = {}
  const hostIds = hostsCatalog.hosts.map((host: any) => host.id).sort()
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const lazy = await federationCopy(code)
    hostsCopies[code] = lazy.hosts
    const copy = hostsCopies[code]
    assert.ok(copy, `${code} lazy copy has a hosts block`)
    assert.deepEqual(shape(copy), shape(hostsCopies.en), `${code} hosts copy has the same key shape as EN`)
    assert.ok(copy.title.includes(String(FACTS.hosts)), `${code} hosts heading carries 20`)
    assert.ok(copy.eyebrow.length > 0 && copy.sub.length > 0, `${code} hosts headings are present`)
    assert.ok(copy.count(1).includes('1') && copy.count(FACTS.hosts).includes(String(FACTS.hosts)), `${code} hosts count labels format numbers`)
    assert.ok(copy.copyAria(copy.copyLabel, 'Claude Code').includes(copy.copyLabel) && copy.copyAria(copy.copyLabel, 'Claude Code').includes('Claude Code'), `${code} host copy aria label names the action and host`)
    assert.deepEqual(Object.keys(copy.descriptions).sort(), hostIds, `${code} hosts copy describes every generated host`)
    for (const id of hostIds) assert.ok(copy.descriptions[id].length > 0 && !/[\r\n]/.test(copy.descriptions[id]), `${code} describes ${id} in one line`)
    for (const key of ['copyLabel', 'copied', 'copyFailed', 'empty', 'configPath', 'descriptionFallback', 'source']) {
      assert.ok(typeof copy[key] === 'string' && copy[key].length > 0, `${code} hosts ${key} is present`)
    }
    if (code !== 'en') {
      for (const key of ['eyebrow', 'title', 'sub', 'configPath', 'copyLabel', 'copied', 'copyFailed', 'empty', 'descriptionFallback', 'source']) {
        assert.notEqual(copy[key], hostsCopies.en[key], `${code} hosts ${key} is translated, not English`)
      }
      assert.notEqual(copy.copyAria(copy.copyLabel, 'X'), hostsCopies.en.copyAria(hostsCopies.en.copyLabel, 'X'), `${code} hosts copy aria label is translated`)
      assert.notEqual(copy.copiedStatus('X'), hostsCopies.en.copiedStatus('X'), `${code} hosts copied status is translated`)
      assert.notEqual(copy.failedStatus('X'), hostsCopies.en.failedStatus('X'), `${code} hosts failed status is translated`)
      for (const id of hostIds) assert.notEqual(copy.descriptions[id], hostsCopies.en.descriptions[id], `${code} describes ${id} in its language`)
      const serialized = JSON.stringify(copy)
      if (code !== 'pl') assert.equal(POLISH_ONLY.test(serialized), false, `${code} hosts copy has no Polish-only diacritics`)
    }
    const copySource = await read(`src/i18n/copy/lazy-${code}.ts`)
    assert.ok(copySource.includes('  hosts: {'), `${code} lazy copy source has the hosts block`)
  }

  const fakePanel = panelSource.replace(
    ']\n\nexport function hostConfigById',
    "  {\n    id: 'fake-r390-host',\n    name: 'Fake R390 Host',\n    docPath: 'console/docs/hosts/fake-r390-host.md',\n    configPath: '.fake/mcp.json',\n    build: (endpoint: string) => json({ mcpServers: { 'mcp-aio': { type: 'http', url: endpoint } } }),\n  },\n]\n\nexport function hostConfigById",
  )
  assert.notEqual(fakePanel, panelSource, 'fake host injection changed the console HOST_CONFIGS source')
  const addFakeHost = (source: string) => source.replace(/'microsoft-365-copilot',\n] as const/g, "'microsoft-365-copilot',\n  'fake-r390-host',\n] as const")
  const fakeSetup = addFakeHost(setupInstallerSource)
  const fakeSnippets = addFakeHost(configSnippetsSource)
  const fakeLegacy = legacyHostsSource.replace("'microsoft-365-copilot',\n  'json',", "'microsoft-365-copilot',\n  'fake-r390-host',\n  'json',")
  assert.notEqual(fakeSetup, setupInstallerSource, 'fake host injection changed SETUP_HOSTS')
  assert.notEqual(fakeSnippets, configSnippetsSource, 'fake host injection changed CONFIG_HOSTS')
  assert.notEqual(fakeLegacy, legacyHostsSource, 'fake host injection changed legacy HOSTS')
  const fakeHostsCatalog = await buildHostsCatalog({
    hostConfigsSource: fakePanel,
    setupInstallerSource: fakeSetup,
    configSnippetsSource: fakeSnippets,
    legacyHostsSource: fakeLegacy,
  })
  const fakeHostsSource = hostsCatalogSource(fakeHostsCatalog)
  assert.notEqual(fakeHostsSource, hostsCatalogText, 'a fake added host changes the generated hosts file')
  assert.equal(fakeHostsCatalog.counts.hosts, FACTS.hosts + 1, 'fake generated file counts 21 hosts')
  assert.ok(fakeHostsSource.includes('fake-r390-host') && fakeHostsSource.includes('Fake R390 Host'), 'fake generated file carries the fake host and config')
  const fakeHostsMismatch = evaluateReleaseSync({
    ...base,
    hostsCatalog: fakeHostsCatalog,
    hostsCatalogFresh: true,
    checkFacts: { ok: true, exitCode: 0, command: 'check:facts', output: factsOutput },
  })
  assert.equal(fakeHostsMismatch.ok, false, 'gate catches the fake host count mismatch')
  assert.ok(fakeHostsMismatch.failures.some((line: string) => line.includes('hosts catalogue') && line.includes(String(FACTS.hosts + 1)) && line.includes(`check:facts counted ${FACTS.hosts}`) && line.includes('host count differs from check:facts')), `gate names the fake host count mismatch: ${fakeHostsMismatch.failures.join('; ')}`)
  const staleHosts = evaluateReleaseSync({ ...base, hostsCatalog, hostsCatalogFresh: false })
  assert.equal(staleHosts.ok, false, 'a stale generated host catalogue fails the gate')
  assert.ok(staleHosts.failures.some((line: string) => line.includes('hosts catalogue file is stale')))
  assert.equal(evaluateReleaseSync({ ...base, hostsCatalog, hostsCatalogFresh: true }).ok, true, 'current host catalogue passes the gate')
  await assert.rejects(
    () => buildHostsCatalog({ hostConfigsSource: panelSource, setupInstallerSource: fakeSetup, configSnippetsSource, legacyHostsSource }),
    /CONFIG_HOSTS differs from SETUP_HOSTS/,
    'generator rejects a host added only to the installer host table',
  )

  const gateRun = spawnSync(process.execPath, [join(root, 'scripts', 'check-release-sync.mjs')], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, MCP_AIO_DIR: root, NO_UPDATE_NOTIFIER: '1' },
  })
  assert.equal(gateRun.status, 0, `Site release sync CLI passes: ${gateRun.stdout}${gateRun.stderr}`)
  assert.match(gateRun.stdout, /Site release sync: PASS/)
  assert.match(gateRun.stdout, /hosts catalogue matches check:facts: 20 hosts/)
  assert.match(gateRun.stdout, /tools catalogue matches check:facts: 400 tools in 53 groups \(403 group entries\)/)

  console.log(
    'site release sync tests: generated history matches CHANGELOG.md, last two entries present in six languages, gate red on newer version/missing history/check:facts drift, fake tool count mismatch and stale tools catalogue, and green on the current tree',
  )
  console.log(
    'site tools catalogue tests: generated from TOOL_GROUPS + tools/list snapshot (400 tools, 53 groups, 403 entries), lazy Tools section in six languages, fake added tool changes the file and fails the gate on the count mismatch',
  )
  console.log(
    'site hosts catalogue tests: generated from installer SETUP_HOSTS + console HOST_CONFIGS (20 hosts), lazy Hosts section in six languages, fake added host changes the file and fails the gate on the count mismatch',
  )
  const fedShape = shape(fedCopies.en)
  const fedTerms = [
    'R365', 'R368', 'context_budget', 'ready', 'degraded', 'streamable-http',
    'blocked_target:scheme', 'blocked_target:private_ip', 'approveDigest',
    'auditDegraded', 'audit-fallback.jsonl', 'tool_search', '30', 'deepwiki',
  ]
  for (const code of ['pl', 'de', 'es', 'fr', 'uk']) {
    assert.deepEqual(shape(fedCopies[code]), fedShape, `${code} federation copy has the same shape as EN`)
    const serialized = JSON.stringify(fedCopies[code])
    for (const term of fedTerms) {
      const found = term === 'deepwiki' ? serialized.toLowerCase().includes(term) : serialized.includes(term)
      assert.ok(found, `${code} federation copy keeps ${term}`)
    }
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(serialized), false, `${code} federation copy has no Polish-only diacritics`)
      assert.equal(serialized.includes(fedCopies.pl.heading.title), false, `${code} federation copy has no Polish fallback`)
    }
  }
  assert.ok(fedCopies.pl.heading.title.length > 0 && fedCopies.pl.probeRules.length === 5)

  console.log(
    'site context optimizer data tests passed: R225 11 sources, hard budget 900 (200-4000), prompt history 200-char snippet and 4 MiB cap without full text, feedback weights and ledger, citations/redaction and frozen measurement 2084 -> 415 with 4/4 hits match source and docs; 6 language copies complete',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
