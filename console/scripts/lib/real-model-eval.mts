/**
 * R231 / G7 T27: real-model task-success harness core.
 *
 * The task set is frozen before its first run: a sidecar `.sha256` file holds
 * the SHA-256 of the JSON bytes and the harness refuses to run when it differs.
 * Model id, temperature and max tokens are recorded with every result; the
 * API key and endpoint come only from the environment (never from the repo).
 *
 * Nothing here invents a successful real-model run: without a key the CLI
 * reports `pending key`. The deterministic fake agent exists for tests and for
 * checking that the harness, scoring and result validation work end to end.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export type EvalMode = 'direct' | 'gateway'

export interface RealModelTaskCall {
  tool: string
  args: Record<string, unknown>
  resultContains?: string
}

export interface RealModelTask {
  id: string
  category: 'search' | 'select' | 'args' | 'read' | 'chain'
  goal: string
  expected: {
    calls: RealModelTaskCall[]
    answerMustContain?: string[]
  }
}

export interface RealModelModelConfig {
  provider: 'openai-compatible'
  apiKeyEnv: string
  baseUrlEnv: string
  modelEnv: string
  defaultBaseUrl: string
  defaultModel: string
  temperature: number
  maxTokens: number
  maxTurns: number
}

export interface RealModelTaskSet {
  version: number
  role: string
  stage: string
  frozenAt: string
  method: string
  config: RealModelModelConfig
  tasks: RealModelTask[]
}

export interface ResolvedModelSettings {
  provider: string
  model: string
  temperature: number
  maxTokens: number
  maxTurns: number
  baseUrl: string
  apiKeyPresent: boolean
  apiKeySource: 'EVAL_MODEL_API_KEY' | 'OPENAI_API_KEY' | 'none'
}

export interface AgentCall {
  /** Logical MCP tool after unwrapping tool_dispatch. */
  tool: string
  /** Raw tool name called by the model. */
  rawTool: string
  args: Record<string, unknown>
  ok: boolean
  isError: boolean
  text: string
  shape: 'direct' | 'gateway' | 'code_mode'
}

export interface AgentTaskResult {
  calls: AgentCall[]
  finalAnswer: string
  tokens: { input: number; output: number; total: number }
  durationMs: number
  error?: string
}

export type AgentRunner = (task: RealModelTask, context: { settings: ResolvedModelSettings; mode: EvalMode }) => Promise<AgentTaskResult>

export interface ScoredTask {
  id: string
  category: RealModelTask['category']
  goal: string
  pass: boolean
  reasons: string[]
  readResult: boolean
  matchedCalls: number
  expectedCalls: number
  calls: Array<{ tool: string; rawTool: string; shape: AgentCall['shape']; args: Record<string, unknown>; ok: boolean }>
  finalAnswer: string
  tokens: { input: number; output: number; total: number }
  durationMs: number
  error?: string
}

export interface RealModelEvalReport {
  version: 1
  kind: 'real-model-task-success'
  taskSetStage: string
  taskSetSha256: string
  frozenAt: string
  measuredAt: string
  serverVersion: string
  mode: EvalMode
  settings: ResolvedModelSettings
  taskCount: number
  passed: number
  failed: number
  average: {
    passRate: number
    tokensPerTask: number
    durationMsPerTask: number
    readResultRate: number
  }
  shapeCounts: { direct: number; gateway: number; code_mode: number; none: number }
  failures: Array<{ id: string; category: string; reasons: string[] }>
  tasks: ScoredTask[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export async function verifyTaskSetChecksum(filePath: string): Promise<{ text: string; taskSet: RealModelTaskSet; sha256: string }> {
  const text = await readFile(filePath, 'utf8')
  const expected = (await readFile(`${filePath}.sha256`, 'utf8')).trim().split(/\s+/)[0] ?? ''
  const actual = sha256Hex(text)
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error(`invalid task set checksum sidecar for ${filePath}`)
  if (actual !== expected) throw new Error(`task set checksum mismatch: expected ${expected}, got ${actual}`)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`task set is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const taskSet = parsed as RealModelTaskSet
  validateTaskSet(taskSet)
  return { text, taskSet, sha256: actual }
}

export function validateTaskSet(taskSet: RealModelTaskSet): void {
  if (!isRecord(taskSet)) throw new Error('task set must be an object')
  if (typeof taskSet.version !== 'number' || taskSet.role !== 'real-model-eval') throw new Error('task set has an unknown version or role')
  if (typeof taskSet.frozenAt !== 'string' || !taskSet.frozenAt) throw new Error('task set has no frozenAt date')
  if (!isRecord(taskSet.config) || taskSet.config.provider !== 'openai-compatible') throw new Error('task set has an unknown model provider')
  if (!Array.isArray(taskSet.tasks) || taskSet.tasks.length < 12 || taskSet.tasks.length > 20) {
    throw new Error('task set must contain 12-20 tasks')
  }
  const ids = new Set<string>()
  for (const task of taskSet.tasks) {
    if (!task || typeof task.id !== 'string' || !task.id) throw new Error('task without id')
    if (ids.has(task.id)) throw new Error(`duplicate task id ${task.id}`)
    ids.add(task.id)
    if (!['search', 'select', 'args', 'read', 'chain'].includes(task.category)) throw new Error(`task ${task.id} has unknown category`)
    if (typeof task.goal !== 'string' || !task.goal.trim()) throw new Error(`task ${task.id} has no goal`)
    if (!Array.isArray(task.expected?.calls) || task.expected.calls.length === 0) throw new Error(`task ${task.id} has no expected calls`)
    for (const call of task.expected.calls) {
      if (!call || typeof call.tool !== 'string' || !isRecord(call.args)) throw new Error(`task ${task.id} has an invalid expected call`)
    }
  }
}

export function resolveModelSettings(taskSet: RealModelTaskSet, env: Record<string, string | undefined> = process.env): ResolvedModelSettings {
  const config = taskSet.config
  const explicitKey = env[config.apiKeyEnv]?.trim() ?? ''
  const openAiKey = env.OPENAI_API_KEY?.trim() ?? ''
  const apiKeyPresent = Boolean(explicitKey || openAiKey)
  const apiKeySource: ResolvedModelSettings['apiKeySource'] = explicitKey
    ? 'EVAL_MODEL_API_KEY'
    : openAiKey
      ? 'OPENAI_API_KEY'
      : 'none'
  return {
    provider: config.provider,
    model: env[config.modelEnv]?.trim() || config.defaultModel,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    maxTurns: config.maxTurns,
    baseUrl: (env[config.baseUrlEnv]?.trim() || config.defaultBaseUrl).replace(/\/+$/, ''),
    apiKeyPresent,
    apiKeySource,
  }
}

export function modelApiKey(settings: ResolvedModelSettings, env: Record<string, string | undefined> = process.env): string {
  if (settings.apiKeySource === 'EVAL_MODEL_API_KEY') return env[settings.apiKeySource]?.trim() ?? ''
  if (settings.apiKeySource === 'OPENAI_API_KEY') return env[settings.apiKeySource]?.trim() ?? ''
  return ''
}

export function pendingKeyMessage(settings: ResolvedModelSettings): string {
  return (
    'real-model-eval: pending key: set EVAL_MODEL_API_KEY (or OPENAI_API_KEY) and rerun ' +
    'from console/: EVAL_MODEL_API_KEY=... npx tsx scripts/real-model-eval.mts'
  )
}

function argsSubset(actual: Record<string, unknown>, expected: Record<string, unknown>): boolean {
  for (const [key, value] of Object.entries(expected)) {
    if (!(key in actual)) return false
    const got = actual[key]
    if (Array.isArray(value)) {
      if (!Array.isArray(got) || got.length !== value.length) return false
      if (value.some((item, index) => JSON.stringify(item) !== JSON.stringify(got[index]))) return false
    } else if (JSON.stringify(got) !== JSON.stringify(value)) {
      return false
    }
  }
  return true
}

function isDiscoveryTool(tool: string): boolean {
  return tool === 'tool_search' || tool === 'tool_describe'
}

export function scoreTask(task: RealModelTask, result: AgentTaskResult): ScoredTask {
  const reasons: string[] = []
  const calls = result.calls ?? []
  const discoveryExpected = task.expected.calls.some((call) => isDiscoveryTool(call.tool))
  const executed = calls.filter((call) => discoveryExpected || !isDiscoveryTool(call.tool))
  const used = new Set<number>()
  let matchedCalls = 0
  let cursor = 0
  for (const expected of task.expected.calls) {
    let found = -1
    for (let index = cursor; index < executed.length; index += 1) {
      const call = executed[index]!
      if (used.has(index)) continue
      if (call.tool !== expected.tool) continue
      if (!argsSubset(call.args, expected.args)) continue
      if (!call.ok || call.isError || !call.text.trim()) continue
      if (expected.resultContains && !call.text.toLowerCase().includes(expected.resultContains.toLowerCase())) continue
      found = index
      break
    }
    if (found < 0) {
      const label = `${expected.tool} ${JSON.stringify(expected.args)}`
      const seen = executed
        .slice(cursor)
        .map((call) => `${call.rawTool}(${JSON.stringify(call.args)})`)
        .join(', ')
      reasons.push(`expected call ${label}${expected.resultContains ? ` returning "${expected.resultContains}"` : ''} was not matched${seen ? `; saw ${seen}` : '; no tool call'}`)
      break
    }
    used.add(found)
    cursor = found + 1
    matchedCalls += 1
  }
  for (let index = 0; index < executed.length; index += 1) {
    if (!used.has(index)) {
      const call = executed[index]!
      reasons.push(`unexpected tool call ${call.rawTool} -> ${call.tool}(${JSON.stringify(call.args)})`)
    }
  }
  const answer = (result.finalAnswer ?? '').trim()
  let readResult = matchedCalls === task.expected.calls.length && answer.length > 0
  if (!answer) {
    reasons.push('final answer is empty: the result was not read back')
    readResult = false
  } else {
    for (const needle of task.expected.answerMustContain ?? []) {
      if (!answer.toLowerCase().includes(needle.toLowerCase())) {
        reasons.push(`final answer does not mention "${needle}"`)
        readResult = false
      }
    }
  }
  if (result.error) reasons.push(`model error: ${result.error}`)
  if (result.error) readResult = false
  return {
    id: task.id,
    category: task.category,
    goal: task.goal,
    pass: reasons.length === 0,
    reasons,
    readResult,
    matchedCalls,
    expectedCalls: task.expected.calls.length,
    calls: calls.map((call) => ({
      tool: call.tool,
      rawTool: call.rawTool,
      shape: call.shape,
      args: call.args,
      ok: call.ok && !call.isError,
    })),
    finalAnswer: answer,
    tokens: result.tokens ?? { input: 0, output: 0, total: 0 },
    durationMs: result.durationMs ?? 0,
    ...(result.error ? { error: result.error } : {}),
  }
}

export function validateReport(report: unknown, taskSet: RealModelTaskSet, sha256: string): string[] {
  const problems: string[] = []
  if (!isRecord(report)) return ['report is not an object']
  if (report.kind !== 'real-model-task-success' || report.version !== 1) problems.push('unknown report kind or version')
  if (report.taskSetSha256 !== sha256) problems.push('report task set hash does not match the task set')
  if (!isRecord(report.settings) || typeof report.settings.model !== 'string' || !report.settings.model) problems.push('report has no model id')
  if (!isRecord(report.settings) || typeof report.settings.temperature !== 'number') problems.push('report has no temperature')
  if (!isRecord(report.settings) || typeof report.settings.maxTokens !== 'number') problems.push('report has no maxTokens')
  if (typeof report.measuredAt !== 'string' || Number.isNaN(Date.parse(report.measuredAt))) problems.push('report has no valid measuredAt date')
  if (typeof report.serverVersion !== 'string' || !report.serverVersion) problems.push('report has no server version')
  if (!Array.isArray(report.tasks) || report.tasks.length !== taskSet.tasks.length) problems.push('report task count does not match the task set')
  if (typeof report.passed !== 'number' || typeof report.failed !== 'number' || typeof report.taskCount !== 'number') problems.push('report has no pass/fail counts')
  if (typeof report.taskCount === 'number' && typeof report.passed === 'number' && typeof report.failed === 'number') {
    if (report.passed + report.failed !== report.taskCount) problems.push('passed + failed must equal taskCount')
  }
  if (!Array.isArray(report.failures)) problems.push('report must list failures separately')
  if (Array.isArray(report.tasks)) {
    const reportIds = new Set<string>()
    for (const task of report.tasks) {
      if (!isRecord(task) || typeof task.id !== 'string') {
        problems.push('report has a task without id')
        continue
      }
      reportIds.add(task.id)
      if (typeof task.pass !== 'boolean') problems.push(`task ${task.id} has no boolean pass`)
      if (!Array.isArray(task.reasons)) problems.push(`task ${task.id} has no reasons list`)
      if (typeof task.readResult !== 'boolean') problems.push(`task ${task.id} has no readResult flag`)
    }
    for (const task of taskSet.tasks) if (!reportIds.has(task.id)) problems.push(`report is missing task ${task.id}`)
  }
  if (isRecord(report.average) && typeof report.average.passRate !== 'number') problems.push('report has no passRate average')
  return problems
}

export async function runEvaluation(args: {
  taskSet: RealModelTaskSet
  sha256: string
  settings: ResolvedModelSettings
  mode: EvalMode
  serverVersion: string
  agent: AgentRunner
  measuredAt?: string
}): Promise<RealModelEvalReport> {
  const tasks: ScoredTask[] = []
  const shapeCounts = { direct: 0, gateway: 0, code_mode: 0, none: 0 }
  for (const task of args.taskSet.tasks) {
    const result = await args.agent(task, { settings: args.settings, mode: args.mode })
    const scored = scoreTask(task, result)
    tasks.push(scored)
    for (const call of scored.calls) {
      if (call.shape === 'direct') shapeCounts.direct += 1
      else if (call.shape === 'gateway') shapeCounts.gateway += 1
      else if (call.shape === 'code_mode') shapeCounts.code_mode += 1
    }
    if (scored.calls.length === 0) shapeCounts.none += 1
  }
  const total = tasks.length
  const passed = tasks.filter((task) => task.pass).length
  const failed = total - passed
  const totalTokens = tasks.reduce((sum, task) => sum + (task.tokens.total || 0), 0)
  const totalDuration = tasks.reduce((sum, task) => sum + task.durationMs, 0)
  const readOk = tasks.filter((task) => task.readResult).length
  const report: RealModelEvalReport = {
    version: 1,
    kind: 'real-model-task-success',
    taskSetStage: args.taskSet.stage,
    taskSetSha256: args.sha256,
    frozenAt: args.taskSet.frozenAt,
    measuredAt: args.measuredAt ?? new Date().toISOString(),
    serverVersion: args.serverVersion,
    mode: args.mode,
    settings: args.settings,
    taskCount: total,
    passed,
    failed,
    average: {
      passRate: total ? Math.round((passed / total) * 1000) / 1000 : 0,
      tokensPerTask: total ? Math.round(totalTokens / total) : 0,
      durationMsPerTask: total ? Math.round(totalDuration / total) : 0,
      readResultRate: total ? Math.round((readOk / total) * 1000) / 1000 : 0,
    },
    shapeCounts,
    failures: tasks.filter((task) => !task.pass).map((task) => ({ id: task.id, category: task.category, reasons: task.reasons })),
    tasks,
  }
  const problems = validateReport(report, args.taskSet, args.sha256)
  if (problems.length > 0) throw new Error(`invalid eval report: ${problems.join('; ')}`)
  return report
}

/** Deterministic fake agent for tests and the `--fake` harness check. */
export function createFixtureAgent(executor: (call: RealModelTaskCall) => Promise<{ ok: boolean; text: string }>): AgentRunner {
  return async (task) => {
    const started = Date.now()
    const calls: AgentCall[] = []
    const tokens = { input: 0, output: 0, total: 0 }
    let finalAnswer = ''
    try {
      for (const expected of task.expected.calls) {
        const output = await executor(expected)
        calls.push({
          tool: expected.tool,
          rawTool: expected.tool,
          args: expected.args,
          ok: output.ok,
          isError: !output.ok,
          text: output.text,
          shape: 'direct',
        })
        tokens.input += 20
        tokens.output += Math.max(1, Math.ceil(output.text.length / 4))
        tokens.total = tokens.input + tokens.output
        if (output.ok) finalAnswer = output.text.trim()
      }
      if (!finalAnswer) finalAnswer = task.expected.answerMustContain?.join(' ') ?? 'done'
    } catch (error) {
      return {
        calls,
        finalAnswer: '',
        tokens,
        durationMs: Date.now() - started,
        error: error instanceof Error ? error.message : String(error),
      }
    }
    return { calls, finalAnswer, tokens, durationMs: Date.now() - started }
  }
}

export function formatMarkdownReport(report: RealModelEvalReport): string {
  const lines: string[] = []
  lines.push('# R231 real-model task-success evaluation')
  lines.push('')
  lines.push(`- Measured at: ${report.measuredAt}`)
  lines.push(`- Server version: ${report.serverVersion}`)
  lines.push(`- Task set: ${report.taskSetStage} (${report.taskCount} tasks, frozen ${report.frozenAt})`)
  lines.push(`- Task set SHA-256: \`${report.taskSetSha256}\``)
  lines.push(`- Model: \`${report.settings.model}\` (${report.settings.provider})`)
  lines.push(`- Settings: temperature ${report.settings.temperature}, maxTokens ${report.settings.maxTokens}, mode ${report.mode}, key source ${report.settings.apiKeySource}`)
  lines.push(`- Result: **${report.passed}/${report.taskCount} passed** (${report.average.passRate}); failures: ${report.failed}`)
  lines.push(`- Average tokens per task: ${report.average.tokensPerTask}; average duration: ${report.average.durationMsPerTask} ms; read-result rate: ${report.average.readResultRate}`)
  lines.push(`- Call shape: direct ${report.shapeCounts.direct}, gateway ${report.shapeCounts.gateway}, code_mode ${report.shapeCounts.code_mode}, none ${report.shapeCounts.none}`)
  lines.push('')
  lines.push('## Tasks')
  lines.push('')
  lines.push('| Task | Category | Pass | Reason | Calls | Read result | Tokens | ms |')
  lines.push('| --- | --- | --- | --- | ---: | --- | ---: | ---: |')
  for (const task of report.tasks) {
    const reason = task.pass ? 'ok' : task.reasons.join('; ').replaceAll('|', '\\|')
    lines.push(`| ${task.id} | ${task.category} | ${task.pass ? 'yes' : 'no'} | ${reason} | ${task.calls.length} | ${task.readResult ? 'yes' : 'no'} | ${task.tokens.total} | ${task.durationMs} |`)
  }
  lines.push('')
  if (report.failures.length > 0) {
    lines.push('## Failures')
    lines.push('')
    for (const failure of report.failures) lines.push(`- **${failure.id}** (${failure.category}): ${failure.reasons.join('; ')}`)
    lines.push('')
  }
  return `${lines.join('\n')}\n`
}

/**
 * Validate the OpenAI-compatible tool-call response shape before using it.
 * Keeps the harness honest when a provider returns an error body (no secret
 * values are echoed into the result).
 */
export function parseChatCompletion(payload: unknown): {
  content: string
  toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown>; rawArguments: string }>
  tokens: { input: number; output: number; total: number }
} {
  if (!isRecord(payload)) throw new Error('model response is not an object')
  if (isRecord(payload.error)) {
    const message = typeof payload.error.message === 'string' ? payload.error.message : 'unknown provider error'
    throw new Error(`provider error: ${message}`)
  }
  const choices = payload.choices
  if (!Array.isArray(choices) || choices.length === 0) throw new Error('model response has no choices')
  const choice = choices[0]
  if (!isRecord(choice) || !isRecord(choice.message)) throw new Error('model response has no message')
  const message = choice.message
  const content = typeof message.content === 'string' ? message.content : ''
  const rawCalls = Array.isArray(message.tool_calls) ? message.tool_calls : []
  const toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown>; rawArguments: string }> = []
  for (const raw of rawCalls) {
    if (!isRecord(raw) || !isRecord(raw.function)) continue
    const name = raw.function.name
    if (typeof name !== 'string' || !name) continue
    const rawArguments = typeof raw.function.arguments === 'string' ? raw.function.arguments : '{}'
    let args: Record<string, unknown> = {}
    try {
      const parsed = JSON.parse(rawArguments)
      if (isRecord(parsed)) args = parsed
    } catch {
      args = {}
    }
    toolCalls.push({ id: typeof raw.id === 'string' ? raw.id : `call_${toolCalls.length}`, name, arguments: args, rawArguments })
  }
  const usage = isRecord(payload.usage) ? payload.usage : {}
  const input = typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : 0
  const output = typeof usage.completion_tokens === 'number' ? usage.completion_tokens : 0
  const total = typeof usage.total_tokens === 'number' ? usage.total_tokens : input + output
  return { content, toolCalls, tokens: { input, output, total } }
}
