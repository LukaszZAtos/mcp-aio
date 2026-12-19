#!/usr/bin/env tsx
/**
 * R231 / G7 T27: real-model task-success harness.
 *
 * Runs the frozen 17-task set in scripts/real-model-eval-tasks.json against
 * the real MCP server with an OpenAI-compatible chat model. The task set is
 * verified against scripts/real-model-eval-tasks.json.sha256 before any model
 * call. Model settings (model, temperature, max tokens), date, server version
 * and task-set hash are recorded in the JSON result.
 *
 * Secrets and endpoints come only from the environment:
 *   EVAL_MODEL_API_KEY (or OPENAI_API_KEY), EVAL_MODEL_BASE_URL, EVAL_MODEL
 * Cost fields (R259 / T56) need operator-supplied price assumptions:
 *   EVAL_MODEL_INPUT_PRICE_PER_1M, EVAL_MODEL_OUTPUT_PRICE_PER_1M
 *   (or --input-price-per-1m / --output-price-per-1m). A missing price is a
 *   clear error; the harness never guesses. The result records inputTokens,
 *   outputTokens, estimatedCostUsd, priceAssumptions, correctTasks and
 *   costPerCorrectAnswer (null when no task passed).
 * No secret is written to the repo or the result. Without a key the harness
 * prints `pending key` and exits 2; it never invents a number.
 *
 * `--fake` uses the deterministic fake agent for tests: it proves the harness,
 * server execution, scoring and result validation work, and is not a model
 * measurement. Reports: docs/proof-agent-ux/r231-real-model-eval.json / .md
 * (or --output/--md paths).
 *
 * Run from console/:
 *   npx tsx scripts/real-model-eval.mts --mode gateway
 *   EVAL_MODEL_API_KEY=... npx tsx scripts/real-model-eval.mts --mode gateway
 *   npx tsx scripts/real-model-eval.mts --fake --output /tmp/r231-fake.json --md /tmp/r231-fake.md
 */
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import {
  createFixtureAgent,
  formatMarkdownReport,
  modelApiKey,
  parseChatCompletion,
  pendingKeyMessage,
  resolveModelSettings,
  resolvePriceAssumptions,
  runEvaluation,
  validateReport,
  verifyTaskSetChecksum,
  type AgentCall,
  type AgentTaskResult,
  type EvalMode,
  type RealModelTask,
  type RealModelTaskCall,
  type ResolvedModelSettings,
} from './lib/real-model-eval.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'

function argument(name: string): string | null {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] ?? null : null
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name)
}

function homeConfig(home: string, repoDir: string): Config {
  return {
    ...config,
    home,
    workspaceDir: repoDir,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: true,
    accessMode: 'write',
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
    githubApi: 'http://127.0.0.1:9',
    githubToken: 'real-model-eval-fake-token',
  }
}

function payloadOf(contentType: string, text: string): Record<string, any> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, any>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, any>
}

interface ToolInfo {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

interface ToolOutput {
  ok: boolean
  isError: boolean
  text: string
}

interface HarnessServer {
  listTools(profile: 'full' | 'gateway'): Promise<ToolInfo[]>
  callTool(profile: 'full' | 'gateway', name: string, args: Record<string, unknown>): Promise<ToolOutput>
  close(): Promise<void>
}

async function createHarnessServer(): Promise<HarnessServer> {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`
  const home = join('/tmp', `real-model-eval-${stamp}`)
  const repoDir = join(home, 'repo')
  await mkdir(repoDir, { recursive: true })
  execFileSync('git', ['init', '-b', 'feature/r231-eval', repoDir], { stdio: 'ignore' })
  execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'r231-eval@example.invalid'])
  execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'R231 Eval'])
  await writeFile(join(repoDir, 'README.md'), '# r231 real-model eval fixture\n')

  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(homeConfig(home, repoDir), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the harness app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  const claim = await fetch(`${base}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode: 'r231-eval-password' }),
  })
  if (!claim.ok) throw new Error(`harness auth claim failed: ${claim.status}`)
  const { sessionToken } = (await claim.json()) as { sessionToken: string }
  const minted = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ label: 'r231-real-model-eval', role: 'admin', scopes: ['mcp:call', 'memory:read', 'memory:write'] }),
  })
  const mintedBody = (await minted.json()) as { token?: string; error?: string }
  if (!mintedBody.token) throw new Error(`harness token mint failed: ${mintedBody.error}`)
  const token = mintedBody.token

  const rpc = async (
    profile: 'full' | 'gateway',
    method: 'tools/list' | 'tools/call',
    params: Record<string, unknown>,
    toolName?: string,
  ): Promise<Record<string, any>> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': method,
    }
    if (toolName) headers['Mcp-Name'] = toolName
    const response = await fetch(`${base}/mcp?profile=${profile}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'real-model-eval', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const textBody = await response.text()
    const payload = payloadOf(response.headers.get('content-type') ?? '', textBody)
    if (payload.error) throw new Error(`MCP ${method} error: ${String(payload.error.message ?? payload.error.code ?? 'unknown')}`)
    return (payload.result ?? {}) as Record<string, any>
  }

  return {
    async listTools(profile) {
      const result = await rpc(profile, 'tools/list', {})
      const tools = Array.isArray(result.tools) ? result.tools : []
      return tools.map((tool: any) => ({
        name: String(tool?.name ?? ''),
        description: typeof tool?.description === 'string' ? tool.description : '',
        inputSchema: tool?.inputSchema && typeof tool.inputSchema === 'object' ? (tool.inputSchema as Record<string, unknown>) : { type: 'object', properties: {} },
      }))
    },
    async callTool(profile, name, args) {
      const result = await rpc(profile, 'tools/call', { name, arguments: args }, name)
      const text = ((result.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
        .map((item) => (item?.type === 'text' ? item.text ?? '' : ''))
        .join('\n')
      return { ok: !result.isError, isError: Boolean(result.isError), text }
    },
    async close() {
      await new Promise<void>((done) => server.close(() => done()))
      stopBackground()
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          await rm(home, { recursive: true, force: true })
          break
        } catch {
          await new Promise((done) => setTimeout(done, 50))
        }
      }
    },
  }
}

function openAiTools(tools: ToolInfo[]): Array<Record<string, unknown>> {
  return tools
    .filter((tool) => tool.name)
    .map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description ?? '',
        parameters: tool.inputSchema ?? { type: 'object', properties: {} },
      },
    }))
}

async function completeChat(args: {
  settings: ResolvedModelSettings
  apiKey: string
  messages: Array<Record<string, unknown>>
  tools: Array<Record<string, unknown>>
}): Promise<{ content: string; toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown>; rawArguments: string }>; tokens: { input: number; output: number; total: number }; assistantMessage: Record<string, unknown> }> {
  const response = await fetch(`${args.settings.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${args.apiKey}`,
    },
    body: JSON.stringify({
      model: args.settings.model,
      temperature: args.settings.temperature,
      max_tokens: args.settings.maxTokens,
      messages: args.messages,
      tools: args.tools,
      tool_choice: 'auto',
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
      payload && typeof payload === 'object' && 'error' in payload && (payload as any).error?.message
        ? String((payload as any).error.message).slice(0, 160)
        : `HTTP ${response.status}`
    throw new Error(`model provider error: ${message}`)
  }
  const parsed = parseChatCompletion(payload)
  const assistantMessage: Record<string, unknown> = {
    role: 'assistant',
    content: parsed.content || null,
  }
  if (parsed.toolCalls.length > 0) {
    assistantMessage.tool_calls = parsed.toolCalls.map((call) => ({
      id: call.id,
      type: 'function',
      function: { name: call.name, arguments: call.rawArguments },
    }))
  }
  return { ...parsed, assistantMessage }
}

function createOpenAiAgent(
  server: HarnessServer,
  settings: ResolvedModelSettings,
  apiKey: string,
  mode: EvalMode,
  toolsCache: { full?: ToolInfo[]; gateway?: ToolInfo[] },
): (task: RealModelTask) => Promise<AgentTaskResult> {
  const profile = mode === 'gateway' ? 'gateway' : 'full'
  return async (task) => {
    const started = Date.now()
    const calls: AgentCall[] = []
    const tokens = { input: 0, output: 0, total: 0 }
    let finalAnswer = ''
    let error: string | undefined
    try {
      let toolInfos = toolsCache[profile]
      if (!toolInfos) {
        toolInfos = await server.listTools(profile)
        toolsCache[profile] = toolInfos
      }
      const tools = openAiTools(toolInfos)
      const messages: Array<Record<string, unknown>> = [
        {
          role: 'system',
          content:
            'You are a new user testing an MCP server. Use the provided tools to complete the task. Call tools with the correct arguments and exact values from the request. After tool results arrive, answer briefly with the requested value.',
        },
        { role: 'user', content: task.goal },
      ]
      for (let turn = 0; turn < settings.maxTurns; turn += 1) {
        const completion = await completeChat({ settings, apiKey, messages, tools })
        tokens.input += completion.tokens.input
        tokens.output += completion.tokens.output
        tokens.total = tokens.input + tokens.output
        messages.push(completion.assistantMessage)
        if (completion.toolCalls.length === 0) {
          finalAnswer = completion.content.trim()
          break
        }
        for (const call of completion.toolCalls) {
          const output = await server.callTool(profile, call.name, call.arguments)
          let logicalTool = call.name
          let logicalArgs = call.arguments
          if (call.name === 'tool_dispatch') {
            const nested = call.arguments.args
            if (typeof call.arguments.tool === 'string' && nested && typeof nested === 'object' && !Array.isArray(nested)) {
              logicalTool = call.arguments.tool
              logicalArgs = nested as Record<string, unknown>
            }
          }
          const shape: AgentCall['shape'] =
            call.name === 'code_mode_exec' ? 'code_mode' : call.name === 'tool_dispatch' || mode === 'gateway' ? 'gateway' : 'direct'
          calls.push({
            tool: logicalTool,
            rawTool: call.name,
            args: logicalArgs,
            ok: output.ok,
            isError: output.isError,
            text: output.text,
            shape,
          })
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: output.text.slice(0, 6000) || (output.isError ? 'error' : 'ok'),
          })
        }
      }
      if (!finalAnswer) finalAnswer = ''
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
    return { calls, finalAnswer, tokens, durationMs: Date.now() - started, ...(error ? { error } : {}) }
  }
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    console.log('Usage: npx tsx scripts/real-model-eval.mts [--mode direct|gateway] [--fake] [--tasks <file>] [--output <json>] [--md <md>] [--input-price-per-1m <usd>] [--output-price-per-1m <usd>]')
    console.log('Env: EVAL_MODEL_API_KEY (or OPENAI_API_KEY), EVAL_MODEL_BASE_URL, EVAL_MODEL')
    console.log('Cost env: EVAL_MODEL_INPUT_PRICE_PER_1M, EVAL_MODEL_OUTPUT_PRICE_PER_1M (required; missing price is an error)')
    return
  }
  const tasksPath = argument('--tasks') ?? join(consoleRoot, 'scripts', 'real-model-eval-tasks.json')
  const mode = (argument('--mode') ?? 'gateway') as EvalMode
  if (mode !== 'direct' && mode !== 'gateway') throw new Error('--mode must be direct or gateway')
  const fake = hasFlag('--fake')
  const outputPath = argument('--output') ?? join(consoleRoot, 'docs', 'proof-agent-ux', 'r231-real-model-eval.json')
  const mdPath = argument('--md') ?? outputPath.replace(/\.json$/, '.md')

  const { taskSet, sha256 } = await verifyTaskSetChecksum(tasksPath)
  const settings = resolveModelSettings(taskSet)
  const pkg = JSON.parse(await readFile(join(consoleRoot, 'package.json'), 'utf8')) as { version?: string }
  const serverVersion = typeof pkg.version === 'string' ? pkg.version : 'unknown'

  console.log(`real-model-eval: tasks=${taskSet.tasks.length} sha256=${sha256} model=${settings.model} temperature=${settings.temperature} maxTokens=${settings.maxTokens} mode=${mode}`)
  if (!fake && !settings.apiKeyPresent) {
    console.error(pendingKeyMessage(settings))
    process.exitCode = 2
    return
  }
  let prices: ReturnType<typeof resolvePriceAssumptions>
  try {
    prices = resolvePriceAssumptions(process.env, {
      inputPricePer1M: argument('--input-price-per-1m'),
      outputPricePer1M: argument('--output-price-per-1m'),
    })
  } catch (error) {
    console.error(`real-model-eval: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
    return
  }

  const apiKey = fake ? '' : modelApiKey(settings)
  const server = await createHarnessServer()
  try {
    let agent
    if (fake) {
      agent = createFixtureAgent(async (call: RealModelTaskCall) => {
        const output = await server.callTool('full', call.tool, call.args)
        return { ok: output.ok && !output.isError, text: output.text }
      })
    } else {
      const runner = createOpenAiAgent(server, settings, apiKey, mode, {})
      agent = async (task: RealModelTask) => runner(task)
    }
    const report = await runEvaluation({
      taskSet,
      sha256,
      settings,
      mode,
      serverVersion,
      prices,
      fixture: fake,
      agent,
      measuredAt: new Date().toISOString(),
    })
    const problems = validateReport(report, taskSet, sha256)
    if (problems.length > 0) throw new Error(`result validation failed: ${problems.join('; ')}`)
    await mkdir(dirname(outputPath), { recursive: true })
    await mkdir(dirname(mdPath), { recursive: true })
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    await writeFile(mdPath, formatMarkdownReport(report), 'utf8')
    console.log(
      `real-model-eval: ${fake ? 'FAKE fixture (not a real model measurement) ' : ''}passed=${report.passed}/${report.taskCount} correctTasks=${report.correctTasks} average=${report.average.passRate} tokensPerTask=${report.average.tokensPerTask} inputTokens=${report.inputTokens} outputTokens=${report.outputTokens} estimatedCostUsd=${report.estimatedCostUsd} priceAssumptions=input:${report.priceAssumptions.inputUsdPer1M}/output:${report.priceAssumptions.outputUsdPer1M} USD per 1M tokens costPerCorrectAnswer=${report.costPerCorrectAnswer === null ? 'n/a' : report.costPerCorrectAnswer} msPerTask=${report.average.durationMsPerTask} failures=${report.failed} fixture=${report.fixture} sha256=${sha256}`,
    )
    for (const failure of report.failures) console.log(`FAIL ${failure.id}: ${failure.reasons.join('; ')}`)
    console.log(`report=${outputPath} md=${mdPath}`)
    if (report.failed > 0) process.exitCode = 1
  } finally {
    await server.close()
  }
}

await main()
