/**
 * R453 / T178: compaction faithfulness guard core.
 *
 * The blind set is frozen before its first run: compaction-faithfulness-tasks.json
 * has a .sha256 sidecar and every run verifies the bytes before scoring. Each
 * task pairs a full tool result with a compacted or trimmed result and records
 * the exact compaction settings. The deterministic half checks that the
 * compacted result keeps every fact the question needs. The model half asks a
 * model the same question from the full result and from the compacted result
 * and reports both pass rates with 95% Wilson intervals.
 *
 * If no provider is available (no key, or the provider call fails), the report
 * says plainly that the model half was not run and still carries the complete
 * deterministic half. No number is invented for a run that did not happen.
 */
import { readFile } from 'node:fs/promises'

import { parseChatCompletion, sha256Hex } from './real-model-eval.mts'

export type CompactionCondition = 'full' | 'compacted'

export interface CompactionConfig {
  provider: 'openai-compatible'
  apiKeyEnv: string
  baseUrlEnv: string
  modelEnv: string
  defaultBaseUrl: string
  defaultModel: string
  temperature: number
  maxTokens: number
}

export interface CompactionPrompt {
  system: string
  userTemplate: string
}

export interface CompactionSettings {
  policy: string
  settings: Record<string, unknown>
}

export interface CompactionTask {
  id: string
  category: string
  question: string
  requiredFacts: string[]
  fullResult: string
  compactedResult: string
  compaction: CompactionSettings
}

export interface CompactionSet {
  version: number
  role: 'compaction-faithfulness'
  id: string
  stage: string
  frozenAt: string
  method: string
  config: CompactionConfig
  prompt: CompactionPrompt
  tasks: CompactionTask[]
}

export interface CompactionModelSettings {
  provider: string
  model: string
  temperature: number
  maxTokens: number
  baseUrl: string
  apiKeyPresent: boolean
  apiKeySource: 'EVAL_MODEL_API_KEY' | 'OPENAI_API_KEY' | 'none'
}

export interface PromptMessage {
  role: 'system' | 'user'
  content: string
}

export interface TokenUsage {
  input: number
  output: number
  total: number
}

export interface CompletionRequest {
  taskId: string
  condition: CompactionCondition
  messages: PromptMessage[]
  settings: CompactionModelSettings
}

export interface CompletionResult {
  text: string
  tokens?: Partial<TokenUsage>
}

export type CompactionComplete = (request: CompletionRequest) => Promise<CompletionResult>

export interface WilsonInterval {
  lower: number | null
  upper: number | null
}

export interface CompactionDeterministicTaskResult {
  id: string
  category: string
  passed: boolean
  missingFacts: string[]
  fullMissingFacts: string[]
  fullChars: number
  compactedChars: number
  reductionPct: number
  estimatedFullTokens: number
  estimatedCompactedTokens: number
  compaction: CompactionSettings
}

export interface CompactionDeterministicResult {
  status: 'ran'
  total: number
  passed: number
  failed: number
  results: CompactionDeterministicTaskResult[]
}

export interface CompactionModelTaskResult {
  id: string
  category: string
  fullCorrect: boolean
  compactedCorrect: boolean
  fullMissingFacts: string[]
  compactedMissingFacts: string[]
  fullAnswer: string
  compactedAnswer: string
  prompts: {
    full: PromptMessage[]
    compacted: PromptMessage[]
  }
  tokens: {
    full: TokenUsage
    compacted: TokenUsage
  }
  durationMs: {
    full: number
    compacted: number
  }
  compaction: CompactionSettings
}

export interface CompactionConditionSummary {
  correct: number
  total: number
  rate: number | null
  wilson95: WilsonInterval
}

export interface CompactionModelSummary {
  full: CompactionConditionSummary
  compacted: CompactionConditionSummary
  paired: {
    bothCorrect: number
    fullOnlyCorrect: number
    compactedOnlyCorrect: number
    bothWrong: number
    fullCorrectTotal: number
    retained: number
    lost: number
    gained: number
    faithfulnessRate: number | null
    faithfulnessWil95: WilsonInterval
  }
  tokens: {
    full: TokenUsage
    compacted: TokenUsage
  }
}

export interface CompactionModelHalf {
  status: 'ran' | 'not_run'
  reason: string | null
  fixture: boolean
  taskCount: number
  results: CompactionModelTaskResult[]
  summary: CompactionModelSummary | null
}

export interface CompactionReport {
  version: 1
  kind: 'compaction-faithfulness'
  setId: string
  setStage: string
  setFrozenAt: string
  setSha256: string
  setFile: string
  setTaskCount: number
  setMethod: string
  measuredAt: string
  prompt: CompactionPrompt
  model: CompactionModelSettings
  compaction: Array<{ id: string; policy: string; settings: Record<string, unknown> }>
  deterministic: CompactionDeterministicResult
  modelHalf: CompactionModelHalf
}

export const WILSON_Z = 1.959964

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalise(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim()
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

export function missingFacts(answer: string, requiredFacts: string[]): string[] {
  const text = normalise(answer)
  return requiredFacts.filter((fact) => !text.includes(normalise(fact)))
}

export function wilsonInterval(successes: number, total: number, z = WILSON_Z): WilsonInterval {
  if (!Number.isFinite(successes) || !Number.isFinite(total)) return { lower: null, upper: null }
  if (total <= 0 || successes < 0 || successes > total) return { lower: null, upper: null }
  const p = successes / total
  const z2 = z * z
  const centre = p + z2 / (2 * total)
  const margin = z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))
  const denominator = 1 + z2 / total
  return {
    lower: round4(Math.max(0, (centre - margin) / denominator)),
    upper: round4(Math.min(1, (centre + margin) / denominator)),
  }
}

export function resolveCompactionModelSettings(
  set: CompactionSet,
  env: Record<string, string | undefined> = process.env,
): CompactionModelSettings {
  const config = set.config
  const explicitKey = env[config.apiKeyEnv]?.trim() ?? ''
  const openAiKey = env.OPENAI_API_KEY?.trim() ?? ''
  const apiKeySource: CompactionModelSettings['apiKeySource'] = explicitKey
    ? 'EVAL_MODEL_API_KEY'
    : openAiKey
      ? 'OPENAI_API_KEY'
      : 'none'
  return {
    provider: config.provider,
    model: env[config.modelEnv]?.trim() || config.defaultModel,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    baseUrl: (env[config.baseUrlEnv]?.trim() || config.defaultBaseUrl).replace(/\/+$/, ''),
    apiKeyPresent: Boolean(explicitKey || openAiKey),
    apiKeySource,
  }
}

export function compactionModelApiKey(
  settings: CompactionModelSettings,
  env: Record<string, string | undefined> = process.env,
): string {
  if (settings.apiKeySource === 'EVAL_MODEL_API_KEY') return env[settings.apiKeySource]?.trim() ?? ''
  if (settings.apiKeySource === 'OPENAI_API_KEY') return env[settings.apiKeySource]?.trim() ?? ''
  return ''
}

export function pendingCompactionKeyMessage(settings: CompactionModelSettings): string {
  return (
    `compaction-faithfulness: model half not run: pending key: set EVAL_MODEL_API_KEY (or OPENAI_API_KEY) ` +
    `and rerun from console/: EVAL_MODEL_API_KEY=... npx tsx scripts/compaction-faithfulness.mts ` +
    `(current model setting without a key: ${settings.model})`
  )
}

export function validateCompactionSet(set: unknown): void {
  if (!isRecord(set)) throw new Error('compaction set must be an object')
  if (set.version !== 1 || set.role !== 'compaction-faithfulness') throw new Error('compaction set has an unknown version or role')
  for (const key of ['id', 'stage', 'frozenAt', 'method'] as const) {
    if (typeof set[key] !== 'string' || !set[key]) throw new Error(`compaction set has no ${key}`)
  }
  if (!isRecord(set.config) || set.config.provider !== 'openai-compatible') throw new Error('compaction set has an unknown model provider')
  if (!isRecord(set.prompt) || typeof set.prompt.system !== 'string' || typeof set.prompt.userTemplate !== 'string') {
    throw new Error('compaction set has no prompt template')
  }
  if (!set.prompt.userTemplate.includes('{{question}}') || !set.prompt.userTemplate.includes('{{result}}')) {
    throw new Error('compaction prompt template must contain {{question}} and {{result}}')
  }
  if (!Array.isArray(set.tasks) || set.tasks.length < 12 || set.tasks.length > 20) {
    throw new Error('compaction set must contain 12-20 tasks')
  }
  const ids = new Set<string>()
  for (const task of set.tasks) {
    if (!isRecord(task) || typeof task.id !== 'string' || !task.id) throw new Error('compaction task without id')
    if (ids.has(task.id)) throw new Error(`duplicate compaction task id ${task.id}`)
    ids.add(task.id)
    if (typeof task.category !== 'string' || !task.category) throw new Error(`compaction task ${task.id} has no category`)
    if (typeof task.question !== 'string' || !task.question.trim()) throw new Error(`compaction task ${task.id} has no question`)
    if (!Array.isArray(task.requiredFacts) || task.requiredFacts.length === 0 || task.requiredFacts.some((fact) => typeof fact !== 'string' || !fact)) {
      throw new Error(`compaction task ${task.id} has no required facts`)
    }
    if (typeof task.fullResult !== 'string' || !task.fullResult || typeof task.compactedResult !== 'string' || !task.compactedResult) {
      throw new Error(`compaction task ${task.id} has no full or compacted result`)
    }
    if (!isRecord(task.compaction) || typeof task.compaction.policy !== 'string' || !task.compaction.policy || !isRecord(task.compaction.settings)) {
      throw new Error(`compaction task ${task.id} has no compaction settings`)
    }
  }
}

export async function verifyCompactionSetChecksum(filePath: string): Promise<{ text: string; set: CompactionSet; sha256: string }> {
  const text = await readFile(filePath, 'utf8')
  const expected = (await readFile(`${filePath}.sha256`, 'utf8')).trim().split(/\s+/)[0] ?? ''
  const actual = sha256Hex(text)
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error(`invalid compaction set checksum sidecar for ${filePath}`)
  if (actual !== expected) throw new Error(`compaction set checksum mismatch: expected ${expected}, got ${actual}`)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`compaction set is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  validateCompactionSet(parsed)
  return { text, set: parsed as CompactionSet, sha256: actual }
}

export function buildCompactionPrompt(set: CompactionSet, task: CompactionTask, condition: CompactionCondition): PromptMessage[] {
  const result = condition === 'full' ? task.fullResult : task.compactedResult
  return [
    { role: 'system', content: set.prompt.system },
    {
      role: 'user',
      content: set.prompt.userTemplate.split('{{question}}').join(task.question).split('{{result}}').join(result),
    },
  ]
}

export function runDeterministicCheck(set: CompactionSet): CompactionDeterministicResult {
  const results = set.tasks.map((task): CompactionDeterministicTaskResult => {
    const missing = missingFacts(task.compactedResult, task.requiredFacts)
    const fullMissing = missingFacts(task.fullResult, task.requiredFacts)
    const fullChars = task.fullResult.length
    const compactedChars = task.compactedResult.length
    return {
      id: task.id,
      category: task.category,
      passed: missing.length === 0 && fullMissing.length === 0,
      missingFacts: missing,
      fullMissingFacts: fullMissing,
      fullChars,
      compactedChars,
      reductionPct: fullChars > 0 ? round4((1 - compactedChars / fullChars) * 100) : 0,
      estimatedFullTokens: Math.ceil(fullChars / 4),
      estimatedCompactedTokens: Math.ceil(compactedChars / 4),
      compaction: task.compaction,
    }
  })
  const passed = results.filter((row) => row.passed).length
  return { status: 'ran', total: results.length, passed, failed: results.length - passed, results }
}

function conditionSummary(correct: number, total: number): CompactionConditionSummary {
  return {
    correct,
    total,
    rate: total > 0 ? round4(correct / total) : null,
    wilson95: wilsonInterval(correct, total),
  }
}

function emptyTokens(): TokenUsage {
  return { input: 0, output: 0, total: 0 }
}

function normaliseTokens(tokens: Partial<TokenUsage> | undefined): TokenUsage {
  const input = typeof tokens?.input === 'number' && Number.isFinite(tokens.input) ? tokens.input : 0
  const output = typeof tokens?.output === 'number' && Number.isFinite(tokens.output) ? tokens.output : 0
  const total = typeof tokens?.total === 'number' && Number.isFinite(tokens.total) ? tokens.total : input + output
  return { input, output, total }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function runCompactionModelHalf(args: {
  set: CompactionSet
  settings: CompactionModelSettings
  complete?: CompactionComplete
  fixture?: boolean
}): Promise<CompactionModelHalf> {
  const { set, settings } = args
  const notRun = (reason: string): CompactionModelHalf => ({
    status: 'not_run',
    reason,
    fixture: Boolean(args.fixture),
    taskCount: set.tasks.length,
    results: [],
    summary: null,
  })
  if (!args.complete) {
    if (!settings.apiKeyPresent) return notRun(pendingCompactionKeyMessage(settings))
    return notRun('compaction-faithfulness: model half not run: no provider client was configured')
  }

  const results: CompactionModelTaskResult[] = []
  try {
    for (const task of set.tasks) {
      const row: Partial<CompactionModelTaskResult> & {
        prompts: { full: PromptMessage[]; compacted: PromptMessage[] }
        tokens: { full: TokenUsage; compacted: TokenUsage }
        durationMs: { full: number; compacted: number }
      } = {
        prompts: { full: [], compacted: [] },
        tokens: { full: emptyTokens(), compacted: emptyTokens() },
        durationMs: { full: 0, compacted: 0 },
      }
      for (const condition of ['full', 'compacted'] as const) {
        const messages = buildCompactionPrompt(set, task, condition)
        row.prompts[condition] = messages
        const started = Date.now()
        const completion = await args.complete({ taskId: task.id, condition, messages, settings })
        row.durationMs[condition] = Date.now() - started
        const answer = typeof completion.text === 'string' ? completion.text : ''
        const answerMissing = missingFacts(answer, task.requiredFacts)
        row.tokens[condition] = normaliseTokens(completion.tokens)
        if (condition === 'full') {
          row.fullAnswer = answer
          row.fullMissingFacts = answerMissing
          row.fullCorrect = answerMissing.length === 0
        } else {
          row.compactedAnswer = answer
          row.compactedMissingFacts = answerMissing
          row.compactedCorrect = answerMissing.length === 0
        }
      }
      results.push({
        id: task.id,
        category: task.category,
        fullCorrect: Boolean(row.fullCorrect),
        compactedCorrect: Boolean(row.compactedCorrect),
        fullMissingFacts: row.fullMissingFacts ?? [],
        compactedMissingFacts: row.compactedMissingFacts ?? [],
        fullAnswer: row.fullAnswer ?? '',
        compactedAnswer: row.compactedAnswer ?? '',
        prompts: row.prompts,
        tokens: row.tokens,
        durationMs: row.durationMs,
        compaction: task.compaction,
      })
    }
  } catch (error) {
    return notRun(`compaction-faithfulness: model half not run: provider call failed: ${errorMessage(error)}`)
  }

  const fullCorrect = results.filter((row) => row.fullCorrect).length
  const compactedCorrect = results.filter((row) => row.compactedCorrect).length
  const bothCorrect = results.filter((row) => row.fullCorrect && row.compactedCorrect).length
  const fullOnlyCorrect = results.filter((row) => row.fullCorrect && !row.compactedCorrect).length
  const compactedOnlyCorrect = results.filter((row) => !row.fullCorrect && row.compactedCorrect).length
  const bothWrong = results.filter((row) => !row.fullCorrect && !row.compactedCorrect).length
  const fullCorrectTotal = bothCorrect + fullOnlyCorrect
  const tokens = {
    full: results.reduce((sum, row) => ({
      input: sum.input + row.tokens.full.input,
      output: sum.output + row.tokens.full.output,
      total: sum.total + row.tokens.full.total,
    }), emptyTokens()),
    compacted: results.reduce((sum, row) => ({
      input: sum.input + row.tokens.compacted.input,
      output: sum.output + row.tokens.compacted.output,
      total: sum.total + row.tokens.compacted.total,
    }), emptyTokens()),
  }
  const summary: CompactionModelSummary = {
    full: conditionSummary(fullCorrect, results.length),
    compacted: conditionSummary(compactedCorrect, results.length),
    paired: {
      bothCorrect,
      fullOnlyCorrect,
      compactedOnlyCorrect,
      bothWrong,
      fullCorrectTotal,
      retained: bothCorrect,
      lost: fullOnlyCorrect,
      gained: compactedOnlyCorrect,
      faithfulnessRate: fullCorrectTotal > 0 ? round4(bothCorrect / fullCorrectTotal) : null,
      faithfulnessWil95: wilsonInterval(bothCorrect, fullCorrectTotal),
    },
    tokens,
  }
  return {
    status: 'ran',
    reason: null,
    fixture: Boolean(args.fixture),
    taskCount: set.tasks.length,
    results,
    summary,
  }
}

export async function callOpenAiCompactionCompletion(args: {
  settings: CompactionModelSettings
  apiKey: string
  request: CompletionRequest
  fetchImpl?: typeof fetch
}): Promise<CompletionResult> {
  const fetchImpl = args.fetchImpl ?? fetch
  const response = await fetchImpl(`${args.settings.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${args.apiKey}`,
    },
    body: JSON.stringify({
      model: args.settings.model,
      temperature: args.settings.temperature,
      max_tokens: args.settings.maxTokens,
      messages: args.request.messages,
    }),
  })
  const rawText = await response.text()
  let payload: unknown
  try {
    payload = JSON.parse(rawText)
  } catch {
    throw new Error(`model provider returned non-JSON HTTP ${response.status}`)
  }
  if (!response.ok) {
    const message =
      isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === 'string'
        ? payload.error.message.slice(0, 160)
        : `HTTP ${response.status}`
    throw new Error(`model provider error: ${message}`)
  }
  const parsed = parseChatCompletion(payload)
  return { text: parsed.content, tokens: parsed.tokens }
}

export async function runCompactionFaithfulness(args: {
  set: CompactionSet
  setSha256: string
  setFile: string
  settings?: CompactionModelSettings
  complete?: CompactionComplete
  fixture?: boolean
  measuredAt?: string
}): Promise<CompactionReport> {
  const settings = args.settings ?? resolveCompactionModelSettings(args.set)
  const deterministic = runDeterministicCheck(args.set)
  const modelHalf = await runCompactionModelHalf({
    set: args.set,
    settings,
    complete: args.complete,
    fixture: args.fixture,
  })
  return {
    version: 1,
    kind: 'compaction-faithfulness',
    setId: args.set.id,
    setStage: args.set.stage,
    setFrozenAt: args.set.frozenAt,
    setSha256: args.setSha256,
    setFile: args.setFile,
    setTaskCount: args.set.tasks.length,
    setMethod: args.set.method,
    measuredAt: args.measuredAt ?? new Date().toISOString(),
    prompt: args.set.prompt,
    model: settings,
    compaction: args.set.tasks.map((task) => ({
      id: task.id,
      policy: task.compaction.policy,
      settings: task.compaction.settings,
    })),
    deterministic,
    modelHalf,
  }
}

export function validateCompactionReport(report: unknown, set: CompactionSet, sha256: string): string[] {
  const problems: string[] = []
  if (!isRecord(report)) return ['report is not an object']
  if (report.version !== 1 || report.kind !== 'compaction-faithfulness') problems.push('report has an unknown version or kind')
  if (report.setSha256 !== sha256) problems.push('report set hash does not match the set')
  if (report.setId !== set.id) problems.push('report set id does not match the set')
  if (report.setTaskCount !== set.tasks.length) problems.push('report task count does not match the set')
  if (JSON.stringify(report.prompt) !== JSON.stringify(set.prompt)) problems.push('report prompt does not match the set prompt template')
  if (!isRecord(report.model)) problems.push('report has no model settings')
  else {
    for (const key of ['provider', 'model', 'apiKeySource'] as const) {
      if (typeof report.model[key] !== 'string') problems.push(`report model has no ${key}`)
    }
    if (typeof report.model.temperature !== 'number' || typeof report.model.maxTokens !== 'number') {
      problems.push('report model has no temperature or maxTokens')
    }
    if (typeof report.model.apiKeyPresent !== 'boolean') problems.push('report model has no apiKeyPresent flag')
  }
  const expectedCompaction = set.tasks.map((task) => ({ id: task.id, policy: task.compaction.policy, settings: task.compaction.settings }))
  if (JSON.stringify(report.compaction) !== JSON.stringify(expectedCompaction)) {
    problems.push('report compaction settings do not match the set')
  }
  const expectedDeterministic = runDeterministicCheck(set)
  if (!isRecord(report.deterministic)) problems.push('report has no deterministic half')
  else {
    const deterministic = report.deterministic
    if (deterministic.status !== 'ran') problems.push('deterministic half did not run')
    if (deterministic.total !== set.tasks.length) problems.push('deterministic total does not match the set')
    if (
      typeof deterministic.passed !== 'number' ||
      typeof deterministic.failed !== 'number' ||
      typeof deterministic.total !== 'number' ||
      deterministic.passed + deterministic.failed !== deterministic.total
    ) {
      problems.push('deterministic passed + failed does not equal total')
    }
    if (JSON.stringify(deterministic) !== JSON.stringify(expectedDeterministic)) {
      problems.push('deterministic half does not match a fresh deterministic check')
    }
  }
  const modelHalf = report.modelHalf
  if (!isRecord(modelHalf)) problems.push('report has no model half')
  else if (modelHalf.status === 'not_run') {
    if (typeof modelHalf.reason !== 'string' || !modelHalf.reason.trim()) problems.push('not-run model half needs a plain reason')
    if (!Array.isArray(modelHalf.results) || modelHalf.results.length !== 0) problems.push('not-run model half must not contain results')
    if (modelHalf.summary !== null) problems.push('not-run model half must not contain a summary')
  } else if (modelHalf.status === 'ran') {
    if (modelHalf.reason !== null) problems.push('ran model half must not carry a not-run reason')
    if (!Array.isArray(modelHalf.results) || modelHalf.results.length !== set.tasks.length) {
      problems.push('ran model half results do not match the set task count')
    } else {
      if (!isRecord(modelHalf.summary)) problems.push('ran model half needs a summary')
      else {
        const full = modelHalf.results.filter((row) => isRecord(row) && row.fullCorrect === true).length
        const compacted = modelHalf.results.filter((row) => isRecord(row) && row.compactedCorrect === true).length
        const summary = modelHalf.summary
        if (!isRecord(summary.full) || summary.full.correct !== full) problems.push('model summary full count does not match results')
        if (!isRecord(summary.compacted) || summary.compacted.correct !== compacted) problems.push('model summary compacted count does not match results')
        if (!isRecord(summary.full) || JSON.stringify(summary.full.wilson95) !== JSON.stringify(wilsonInterval(full, modelHalf.results.length))) {
          problems.push('model full Wilson interval does not match the full result count')
        }
        if (!isRecord(summary.compacted) || JSON.stringify(summary.compacted.wilson95) !== JSON.stringify(wilsonInterval(compacted, modelHalf.results.length))) {
          problems.push('model compacted Wilson interval does not match the compacted result count')
        }
      }
    }
  } else {
    problems.push('model half status must be ran or not_run')
  }
  return problems
}

export function formatCompactionMarkdown(report: CompactionReport): string {
  const lines: string[] = []
  lines.push('# Compaction faithfulness report (R453 / T178)')
  lines.push('')
  lines.push(`Measured: ${report.measuredAt}`)
  lines.push(`Set: \`${report.setId}\` (${report.setStage}), frozen ${report.setFrozenAt}, ${report.setTaskCount} tasks`)
  lines.push(`Set file: \`${report.setFile}\` · SHA-256 \`${report.setSha256}\``)
  lines.push('')
  lines.push('## Prompt and model settings')
  lines.push('')
  lines.push(`- System prompt: ${JSON.stringify(report.prompt.system)}`)
  lines.push(`- User prompt template: ${JSON.stringify(report.prompt.userTemplate)}`)
  lines.push(
    `- Model: \`${report.model.model}\` (${report.model.provider}), temperature ${report.model.temperature}, max tokens ${report.model.maxTokens}, base URL \`${report.model.baseUrl}\`, API key present: ${report.model.apiKeyPresent} (${report.model.apiKeySource})`,
  )
  lines.push('')
  lines.push('## Deterministic half (compacted result keeps the facts the question needs)')
  lines.push('')
  lines.push(`Passed ${report.deterministic.passed}/${report.deterministic.total} tasks.`)
  lines.push('')
  lines.push('| Task | Policy | Full chars | Compacted chars | Reduction | Est. tokens full → compacted | Missing facts |')
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | --- |')
  for (const row of report.deterministic.results) {
    lines.push(
      `| \`${row.id}\` | \`${row.compaction.policy}\` | ${row.fullChars} | ${row.compactedChars} | ${row.reductionPct}% | ${row.estimatedFullTokens} → ${row.estimatedCompactedTokens} | ${row.missingFacts.length === 0 ? 'none' : row.missingFacts.join(', ')} |`,
    )
  }
  lines.push('')
  lines.push('## Model half')
  lines.push('')
  if (report.modelHalf.status === 'not_run') {
    lines.push(`**Model half: NOT RUN.** ${report.modelHalf.reason ?? 'no provider available'}`)
    lines.push('')
    lines.push('No model score is reported for this run. The deterministic half above is complete and unchanged.')
  } else if (report.modelHalf.summary) {
    const summary = report.modelHalf.summary
    lines.push(`Status: ran${report.modelHalf.fixture ? ' (FAKE fixture, not a real model measurement)' : ''}.`)
    lines.push('')
    lines.push('| Condition | Correct | Total | Rate | Wilson 95% interval |')
    lines.push('| --- | ---: | ---: | ---: | --- |')
    lines.push(`| Full result | ${summary.full.correct} | ${summary.full.total} | ${summary.full.rate === null ? 'n/a' : `${(summary.full.rate * 100).toFixed(1)}%`} | ${summary.full.wilson95.lower ?? 'n/a'} – ${summary.full.wilson95.upper ?? 'n/a'} |`)
    lines.push(`| Compacted result | ${summary.compacted.correct} | ${summary.compacted.total} | ${summary.compacted.rate === null ? 'n/a' : `${(summary.compacted.rate * 100).toFixed(1)}%`} | ${summary.compacted.wilson95.lower ?? 'n/a'} – ${summary.compacted.wilson95.upper ?? 'n/a'} |`)
    lines.push('')
    lines.push(
      `Paired: both correct ${summary.paired.bothCorrect}, lost after compaction ${summary.paired.lost}, gained after compaction ${summary.paired.gained}, both wrong ${summary.paired.bothWrong}; faithfulness on full-correct tasks ${summary.paired.faithfulnessRate === null ? 'n/a' : `${(summary.paired.faithfulnessRate * 100).toFixed(1)}%`} (Wilson 95% ${summary.paired.faithfulnessWil95.lower ?? 'n/a'} – ${summary.paired.faithfulnessWil95.upper ?? 'n/a'}).`,
    )
    lines.push(
      `Tokens: full ${summary.tokens.full.input} input / ${summary.tokens.full.output} output / ${summary.tokens.full.total} total; compacted ${summary.tokens.compacted.input} input / ${summary.tokens.compacted.output} output / ${summary.tokens.compacted.total} total.`,
    )
    const lost = report.modelHalf.results.filter((row) => row.fullCorrect && !row.compactedCorrect)
    if (lost.length > 0) {
      lines.push('')
      lines.push('Lost tasks:')
      for (const row of lost) {
        lines.push(`- \`${row.id}\`: compacted answer missed ${row.compactedMissingFacts.join(', ') || 'required facts'}`)
      }
    }
  }
  lines.push('')
  lines.push('The first run of this frozen set is published unchanged. A later rerun is a regression value, not a new first-run result; the set file and its sidecar are read-only.')
  lines.push('')
  return `${lines.join('\n')}`
}
