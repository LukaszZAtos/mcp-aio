#!/usr/bin/env tsx
/**
 * R218 / G2 Code Mode measurement on the frozen task set.
 *
 * Runs ten frozen chain, fan-out and mixed tasks against the real HTTP server
 * in five variants:
 *   gateway-dispatch  tool_search + tool_describe + tool_dispatch loop
 *   gateway-code      one code_mode_exec call under the gateway profile
 *   subset-code       one code_mode_exec call with a measured two-entry
 *                     tool_search + code_mode_exec schema (hypothetical profile)
 *   coding            direct calls under the coding profile
 *   full              direct calls under the full profile
 *
 * Every token number comes from the server trace (gpt-tokenizer r50k_base):
 * model-visible input = schema tokens per outer call + measured arguments;
 * output = measured response content. Inner calls made by tool_dispatch or
 * code_mode_exec are traced with meta.dispatched=true and are reported
 * separately, not counted as model-visible tokens.
 *
 * The task file is frozen: code-mode-tasks.mts.sha256 must match before the
 * first run. Reports: docs/proof/r218-code-mode-measure.json and .md.
 *
 * Run from console/:
 *   npx tsx scripts/code-mode-eval.mts
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { CODE_MODE_TASKS, type CodeModeTask } from './code-mode-tasks.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof')
const tasksFile = join(consoleRoot, 'scripts/code-mode-tasks.mts')
const hashFile = `${tasksFile}.sha256`
const MODERN = '2026-07-28'

const VARIANTS = ['gateway-dispatch', 'gateway-code', 'subset-code', 'coding', 'full'] as const
type Variant = (typeof VARIANTS)[number]
const PROFILE_FOR: Record<Variant, 'gateway' | 'coding' | 'full'> = {
  'gateway-dispatch': 'gateway',
  'gateway-code': 'gateway',
  'subset-code': 'gateway',
  coding: 'coding',
  full: 'full',
}
const SCHEMA_FOR: Record<Variant, 'gateway' | 'subset' | 'coding' | 'full'> = {
  'gateway-dispatch': 'gateway',
  'gateway-code': 'gateway',
  'subset-code': 'subset',
  coding: 'coding',
  full: 'full',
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
    githubToken: 'code-mode-eval-fake-token',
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

function renderCode(code: string, prefix: string, dir: string): string {
  return code.replaceAll('__PREFIX__', JSON.stringify(prefix)).replaceAll('__DIR__', JSON.stringify(dir))
}

function renderKey(key: string, prefix: string): string {
  return key.replaceAll('{{prefix}}', prefix)
}

interface OuterCall {
  tool: string
  phase?: string
  logicalTool: string
  ok: boolean
  text: string
  durationMs: number
}

interface TraceEvent {
  kind?: string
  tool?: string
  durationMs?: number
  tokens?: number
  resultTokens?: number
  tokensMeasured?: boolean
  meta?: Record<string, unknown>
}

async function main(): Promise<void> {
  const taskSource = await readFile(tasksFile, 'utf8')
  const expectedHash = (await readFile(hashFile, 'utf8').catch(() => '')).trim()
  const actualHash = createHash('sha256').update(taskSource).digest('hex')
  if (!expectedHash) throw new Error(`missing ${hashFile}; freeze the task set before the first run`)
  if (expectedHash !== actualHash) {
    throw new Error(`frozen task set hash mismatch: expected ${expectedHash}, got ${actualHash}`)
  }

  const stamp = Date.now()
  const home = join('/tmp', `agent-code-mode-${stamp}`)
  const repoDir = join(home, 'workspace')
  await mkdir(repoDir, { recursive: true })
  execFileSync('git', ['init', '-b', 'feature/r218', repoDir], { stdio: 'ignore' })
  execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'eval@example.invalid'])
  execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Eval'])

  const cfg = homeConfig(home, repoDir)
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(cfg, { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'code-mode-eval-password' }),
    })
    if (!claim.ok) throw new Error(`auth claim failed: ${claim.status}`)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'code-mode-eval',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read'],
      }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    if (!mintedBody.token) throw new Error(`token mint failed: ${mintedBody.error}`)
    const token = mintedBody.token

    const rpc = async (
      method: string,
      params: Record<string, unknown>,
      profile: string,
      session: string,
    ): Promise<{ result: Record<string, any>; durationMs: number }> => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': method,
      }
      if (method === 'tools/call' && typeof params.name === 'string') headers['Mcp-Name'] = params.name
      const callArgs =
        method === 'tools/call' && params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : undefined
      if (callArgs && typeof callArgs.group === 'string') headers['Mcp-Param-Group'] = callArgs.group
      if (callArgs && typeof callArgs.tool === 'string') headers['Mcp-Param-Tool'] = callArgs.tool
      const bodyParams: Record<string, unknown> = {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'code-mode-eval', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      }
      const rawRequest = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: bodyParams })
      const started = Date.now()
      const response = await fetch(
        `${base}/mcp?profile=${encodeURIComponent(profile)}&session=${encodeURIComponent(session)}`,
        { method: 'POST', headers, body: rawRequest },
      )
      const rawResponse = await response.text()
      const payload = payloadOf(response.headers.get('content-type') ?? '', rawResponse)
      return { result: (payload.result ?? {}) as Record<string, any>, durationMs: Date.now() - started }
    }

    const callTool = async (
      name: string,
      args: Record<string, unknown>,
      profile: 'gateway' | 'coding' | 'full',
      session: string,
    ): Promise<OuterCall & { result: Record<string, any> }> => {
      const response = await rpc('tools/call', { name, arguments: args }, profile, session)
      const result = response.result
      const text = ((result.content as Array<{ type?: string; text?: string }>) ?? [])
        .filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text as string)
        .join('\n')
      const isError = Boolean(result.isError) || result.resultType === 'input_required'
      return {
        tool: name,
        logicalTool: name,
        ok: !isError,
        text,
        durationMs: response.durationMs,
        result,
      }
    }

    const traceEventsFor = async (session: string): Promise<TraceEvent[]> => {
      const response = await fetch(
        `${base}/api/traces?sessionId=${encodeURIComponent(session)}&limit=1000`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
      const body = (await response.json()) as { events?: TraceEvent[] }
      return [...(body.events ?? [])].reverse()
    }

    // Schema tokens: server trace measurement for gateway, coding and full.
    const schema: Record<string, { tools: number; tokens: number; measured: boolean; tokenizer: string }> = {}
    let gatewayListResult: Record<string, any> = {}
    for (const profile of ['gateway', 'coding', 'full'] as const) {
      const session = `r218-schema-${profile}-${stamp}`
      const list = await rpc('tools/list', {}, profile, session)
      if (profile === 'gateway') gatewayListResult = list.result
      const events = (await traceEventsFor(session)).filter(
        (event) => event.tool === 'tools/list' && event.kind === 'custom',
      )
      const event = events[events.length - 1]
      if (!event || event.tokensMeasured !== true || typeof event.tokens !== 'number') {
        throw new Error(`server trace has no measured tools/list tokens for profile ${profile}`)
      }
      schema[profile] = {
        tools: Array.isArray(list.result.tools) ? list.result.tools.length : 0,
        tokens: event.tokens,
        measured: true,
        tokenizer: `${event.meta?.tokenizer ?? 'gpt-tokenizer'} ${event.meta?.tokenizerEncoding ?? 'r50k_base'}@${event.meta?.tokenizerVersion ?? '4.1.2'}`,
      }
    }

    const tokenizer = (await import('gpt-tokenizer/encoding/r50k_base')) as { countTokens: (text: string) => number }
    const gatewayTools = (gatewayListResult.tools ?? []) as Array<{ name?: string }>
    const subsetTools = gatewayTools.filter((tool) => tool.name === 'tool_search' || tool.name === 'code_mode_exec')
    const subsetResult = { ...gatewayListResult, tools: subsetTools }
    const subsetTokens = tokenizer.countTokens(JSON.stringify(subsetResult))
    const subsetToolsOnlyTokens = tokenizer.countTokens(JSON.stringify({ tools: subsetTools }))
    const gatewayRecomputedTokens = tokenizer.countTokens(JSON.stringify(gatewayListResult))
    schema.subset = {
      tools: subsetTools.length,
      tokens: subsetTokens,
      measured: true,
      tokenizer: 'gpt-tokenizer r50k_base@4.1.2 (same result envelope, tools filtered to tool_search + code_mode_exec)',
    }

    const reportTasks: Array<Record<string, any>> = []

    for (const task of CODE_MODE_TASKS) {
      const taskRow: Record<string, any> = { id: task.id, kind: task.kind, goal: task.goal, variants: {} }
      for (const variant of VARIANTS) {
        const prefix = `r218/${task.id}/${variant}/${stamp}`
        const dir = `runs/${task.id}-${variant}`
        const session = `r218-${task.id}-${variant}-${stamp}`
        const profile = PROFILE_FOR[variant]
        const schemaKey = SCHEMA_FOR[variant]
        const schemaTokens = schema[schemaKey]!.tokens

        // Isolation: each task/variant starts with an empty memory store, so
        // global memory search/list sees only this run's setup.
        await rm(cfg.memoryDir, { recursive: true, force: true })
        await mkdir(cfg.memoryDir, { recursive: true })

        // Setup: files directly in the workspace, memories through the full profile.
        await mkdir(join(repoDir, dir), { recursive: true })
        for (const file of task.setup.files ?? []) {
          const target = join(repoDir, dir, file.path)
          await mkdir(dirname(target), { recursive: true })
          await writeFile(target, file.content)
        }
        for (const memory of task.setup.memories ?? []) {
          const seeded = await callTool(
            'memory_set',
            { key: renderKey(memory.key, prefix), value: memory.value, ...(memory.tags ? { tags: memory.tags } : {}) },
            'full',
            `seed-${task.id}-${variant}-${stamp}`,
          )
          if (!seeded.ok) throw new Error(`seed failed for ${task.id}/${variant}: ${seeded.text.slice(0, 200)}`)
        }

        const outerCalls: OuterCall[] = []
        const record = (call: OuterCall & { result?: Record<string, any> }, phase?: string, logicalTool?: string) => {
          outerCalls.push({
            tool: call.tool,
            ...(phase ? { phase } : {}),
            logicalTool: logicalTool ?? call.tool,
            ok: call.ok,
            text: call.text,
            durationMs: call.durationMs,
          })
        }

        if (variant === 'gateway-dispatch') {
          const known = new Set<string>()
          for (const step of task.steps) {
            const args = step.args({ prefix, dir })
            if (!known.has(step.tool)) {
              const search = await callTool('tool_search', { query: step.query, limit: 5 }, 'gateway', session)
              record(search, 'search', step.tool)
              const describe = await callTool('tool_describe', { tools: [step.tool] }, 'gateway', session)
              record(describe, 'describe', step.tool)
              known.add(step.tool)
            }
            const dispatched = await callTool('tool_dispatch', { tool: step.tool, args }, 'gateway', session)
            record(dispatched, 'dispatch', step.tool)
          }
        } else if (variant === 'gateway-code' || variant === 'subset-code') {
          const code = renderCode(task.code, prefix, dir)
          const call = await callTool('code_mode_exec', { code, timeoutMs: 8_000, maxCalls: 12 }, 'gateway', session)
          record(call, 'code', 'code_mode_exec')
        } else {
          for (const step of task.steps) {
            const args = step.args({ prefix, dir })
            const call = await callTool(step.tool, args, profile, session)
            record(call, undefined, step.tool)
          }
        }

        const trace = await traceEventsFor(session)
        const visible = trace.filter(
          (event) =>
            event.kind === 'tool' &&
            typeof event.tool === 'string' &&
            event.tool !== 'tools/list' &&
            event.meta?.dispatched !== true,
        )
        const nested = trace.filter((event) => event.kind === 'tool' && event.meta?.dispatched === true)
        const problems: string[] = []
        if (visible.length !== outerCalls.length) {
          problems.push(`trace has ${visible.length} model-visible calls for ${outerCalls.length} outer calls`)
        }
        const calls: Array<Record<string, any>> = []
        let inputTokens = 0
        let outputTokens = 0
        let toolDurationMs = 0
        for (let index = 0; index < outerCalls.length; index += 1) {
          const outer = outerCalls[index]!
          const event = visible[index]
          if (!event) {
            problems.push(`${outer.tool}: no matching server trace event`)
            continue
          }
          const meta = (event.meta ?? {}) as Record<string, unknown>
          const argsMeasured = meta.inputTokensMeasured
          const outputMeasured = meta.outputTokensMeasured ?? event.resultTokens
          if (
            event.tokensMeasured !== true ||
            typeof argsMeasured !== 'number' ||
            typeof outputMeasured !== 'number'
          ) {
            problems.push(`${outer.tool}: server trace tokens are not measured`)
            continue
          }
          const input = schemaTokens + argsMeasured
          const output = outputMeasured
          inputTokens += input
          outputTokens += output
          toolDurationMs += typeof event.durationMs === 'number' ? event.durationMs : 0
          calls.push({
            tool: outer.tool,
            ...(outer.phase ? { phase: outer.phase } : {}),
            logicalTool: outer.logicalTool,
            inputTokens: input,
            outputTokens: output,
            totalTokens: input + output,
            durationMs: typeof event.durationMs === 'number' ? event.durationMs : outer.durationMs,
            ok: outer.ok,
          })
          if (!outer.ok) problems.push(`${outer.tool}${outer.phase ? ` (${outer.phase})` : ''}: call failed: ${outer.text.slice(0, 300)}`)
        }

        const verifyProblems: string[] = []
        for (const file of task.verify.files ?? []) {
          const content = await readFile(join(repoDir, dir, file.path), 'utf8').catch(() => '')
          if (!content.includes(file.contains)) verifyProblems.push(`file ${file.path} misses "${file.contains}" (got: ${content.slice(0, 200)})`)
          if (file.notContains && content.includes(file.notContains)) {
            verifyProblems.push(`file ${file.path} still contains "${file.notContains}"`)
          }
        }
        for (const memory of task.verify.memories ?? []) {
          const got = await callTool(
            'memory_get',
            { key: renderKey(memory.key, prefix) },
            'full',
            `verify-${task.id}-${variant}-${stamp}`,
          )
          if (!got.ok || !got.text.includes(memory.contains)) {
            verifyProblems.push(`memory ${renderKey(memory.key, prefix)} misses "${memory.contains}"`)
          }
        }
        problems.push(...verifyProblems)

        const innerTokens = nested.reduce((sum, event) => sum + (typeof event.tokens === 'number' ? event.tokens : 0), 0)
        const innerTools = [...new Set(nested.map((event) => event.tool).filter((name): name is string => typeof name === 'string'))]
        taskRow.variants[variant] = {
          profile,
          schemaKey,
          schemaTokens,
          schemaTools: schema[schemaKey]!.tools,
          logicalSteps: task.steps.length,
          modelCalls: visible.length,
          inputTokens,
          outputTokens,
          totalTokens: inputTokens + outputTokens,
          toolDurationMs,
          wallDurationMs: outerCalls.reduce((sum, call) => sum + call.durationMs, 0),
          innerCalls: nested.length,
          innerTokens,
          innerTools,
          ok: problems.length === 0,
          problems,
          calls,
        }
      }
      reportTasks.push(taskRow)
    }

    const aggregate: Record<string, any> = {}
    for (const variant of VARIANTS) {
      const rows = reportTasks.map((task) => task.variants[variant])
      const totalTokens = rows.reduce((sum, row) => sum + row.totalTokens, 0)
      const inputTokens = rows.reduce((sum, row) => sum + row.inputTokens, 0)
      const outputTokens = rows.reduce((sum, row) => sum + row.outputTokens, 0)
      const modelCalls = rows.reduce((sum, row) => sum + row.modelCalls, 0)
      const innerCalls = rows.reduce((sum, row) => sum + row.innerCalls, 0)
      const innerTokens = rows.reduce((sum, row) => sum + row.innerTokens, 0)
      const toolDurationMs = rows.reduce((sum, row) => sum + row.toolDurationMs, 0)
      const wallDurationMs = rows.reduce((sum, row) => sum + row.wallDurationMs, 0)
      aggregate[variant] = {
        tasks: rows.length,
        passed: rows.filter((row) => row.ok).length,
        totalTokens,
        avgTokens: Math.round(totalTokens / rows.length),
        inputTokens,
        outputTokens,
        avgInputTokens: Math.round(inputTokens / rows.length),
        avgOutputTokens: Math.round(outputTokens / rows.length),
        modelCalls,
        avgModelCalls: Number((modelCalls / rows.length).toFixed(2)),
        innerCalls,
        innerTokens,
        avgToolDurationMs: Math.round(toolDurationMs / rows.length),
        avgWallDurationMs: Math.round(wallDurationMs / rows.length),
        schemaTokens: schema[SCHEMA_FOR[variant]]!.tokens,
      }
    }
    const gatewayTotal = aggregate['gateway-dispatch'].totalTokens
    const codingTotal = aggregate.coding.totalTokens
    const fullTotal = aggregate.full.totalTokens
    for (const variant of VARIANTS) {
      aggregate[variant].relativeToGatewayDispatch = Number((aggregate[variant].totalTokens / gatewayTotal).toFixed(4))
      aggregate[variant].relativeToCoding = Number((aggregate[variant].totalTokens / codingTotal).toFixed(4))
      aggregate[variant].relativeToFull = Number((aggregate[variant].totalTokens / fullTotal).toFixed(4))
      aggregate[variant].savingVsGatewayDispatchPct = Number((100 - (aggregate[variant].totalTokens / gatewayTotal) * 100).toFixed(1))
    }

    const report = {
      generatedAt: new Date().toISOString(),
      taskSet: {
        file: 'console/scripts/code-mode-tasks.mts',
        sha256: actualHash,
        tasks: CODE_MODE_TASKS.length,
        kinds: CODE_MODE_TASKS.reduce<Record<string, number>>((acc, task) => {
          acc[task.kind] = (acc[task.kind] ?? 0) + 1
          return acc
        }, {}),
      },
      tokenizer: 'gpt-tokenizer r50k_base@4.1.2 (server trace measurement; same tokenizer as R15 task cost)',
      methodology: {
        modelVisibleInput: 'schema tokens for the variant + server-measured tools/call argument tokens, summed over model-visible outer calls',
        modelVisibleOutput: 'server-measured response content tokens of model-visible outer calls',
        modelVisibleCalls: 'outer calls only; inner tool_dispatch/code_mode_exec calls have meta.dispatched=true and are reported as innerCalls/innerTokens',
        schema: 'gateway/coding/full from server tools/list trace events; subset measured with the same tokenizer on the gateway tools/list result with tools filtered to tool_search and code_mode_exec',
        subsetNote: 'subset-code runs through the existing gateway endpoint because no two-entry profile exists; only the schema token count is hypothetical, no profile or tool was added',
        cost: 'relative token cost = total tokens / baseline total tokens; no USD price is assumed',
      },
      schema: {
        gateway: schema.gateway,
        subset: schema.subset,
        coding: schema.coding,
        full: schema.full,
        gatewayRecomputedTokens,
        subsetToolsOnlyTokens,
        subsetToolNames: subsetTools.map((tool) => tool.name),
      },
      aggregate,
      tasks: reportTasks,
    }
    await mkdir(proofDir, { recursive: true })
    await writeFile(join(proofDir, 'r218-code-mode-measure.json'), `${JSON.stringify(report, null, 2)}\n`)

    const md: string[] = []
    md.push('# R218 / G2 Code Mode measurement')
    md.push('')
    md.push(`Generated: ${report.generatedAt}`)
    md.push(`Frozen task set: \`console/scripts/code-mode-tasks.mts\` (${CODE_MODE_TASKS.length} tasks; SHA-256 \`${actualHash}\`).`)
    md.push('')
    md.push('## Method')
    md.push('')
    md.push('- Ten deterministic tasks: chain, fan-out and mixed. Each task writes a file or memory note; success is checked on real state.')
    md.push('- Five variants: `gateway-dispatch` (tool_search + tool_describe + tool_dispatch loop), `gateway-code` (one `code_mode_exec` under gateway), `subset-code` (one `code_mode_exec` with a measured two-entry `tool_search` + `code_mode_exec` schema), `coding` and `full` (direct calls).')
    md.push('- Every token number comes from the server trace with `gpt-tokenizer r50k_base@4.1.2`. Model-visible input = schema tokens per outer call + measured arguments; output = measured response content. Inner calls made by `tool_dispatch`/`code_mode_exec` have `meta.dispatched=true` and are reported separately, not counted as model-visible tokens.')
    md.push('- The two-entry subset is a schema measurement only: no profile or tool was added, and its task calls run through the existing gateway endpoint.')
    md.push('- No live LLM was used. The plans are deterministic scripts, so this measures tool-call and token mechanics, not model reasoning accuracy.')
    md.push('')
    md.push('## Schema tokens (measured)')
    md.push('')
    md.push('| Schema | Tools | Tokens |')
    md.push('| --- | ---: | ---: |')
    md.push(`| gateway | ${schema.gateway.tools} | ${schema.gateway.tokens} |`)
    md.push(`| subset (tool_search + code_mode_exec) | ${schema.subset.tools} | ${schema.subset.tokens} |`)
    md.push(`| coding | ${schema.coding.tools} | ${schema.coding.tokens} |`)
    md.push(`| full | ${schema.full.tools} | ${schema.full.tokens} |`)
    md.push('')
    md.push(`Gateway recomputed with the same tokenizer on the raw tools/list result: ${gatewayRecomputedTokens} tokens. Subset with only \`{tools}\`: ${subsetToolsOnlyTokens} tokens.`)
    md.push('')
    md.push('## Aggregate results')
    md.push('')
    md.push('| Variant | Passed | Avg tokens/task | Avg input | Avg output | Avg model calls | Inner calls | Avg tool ms | Relative to gateway-dispatch | Saving vs gateway-dispatch | Relative to coding | Relative to full |')
    md.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
    for (const variant of VARIANTS) {
      const row = aggregate[variant]
      md.push(
        `| ${variant} | ${row.passed}/${row.tasks} | ${row.avgTokens} | ${row.avgInputTokens} | ${row.avgOutputTokens} | ${row.avgModelCalls} | ${row.innerCalls} | ${row.avgToolDurationMs} | ${row.relativeToGatewayDispatch}× | ${row.savingVsGatewayDispatchPct}% | ${row.relativeToCoding}× | ${row.relativeToFull}× |`,
      )
    }
    md.push('')
    md.push('## Per-task results')
    md.push('')
    md.push('| Task | Kind | Variant | Tokens | Input | Output | Model calls | Inner calls | Tool ms | Result |')
    md.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |')
    for (const task of reportTasks) {
      for (const variant of VARIANTS) {
        const row = task.variants[variant]
        md.push(
          `| ${task.id} | ${task.kind} | ${variant} | ${row.totalTokens} | ${row.inputTokens} | ${row.outputTokens} | ${row.modelCalls} | ${row.innerCalls} | ${row.toolDurationMs} | ${row.ok ? 'ok' : `FAIL: ${row.problems.join('; ')}`} |`,
        )
      }
    }
    md.push('')
    md.push('## Limits')
    md.push('')
    md.push('- No live model: plans are deterministic scripts; the result does not measure whether a model writes correct Code Mode scripts or chooses the right variant.')
    md.push('- The task set is small (ten tasks) and uses only fs and memory tools; it does not cover approvals, network tools, large payloads or errors.')
    md.push('- `subset-code` uses the gateway endpoint; only the schema token count is hypothetical. A real two-entry profile would need a separate decision and would change profile counts.')
    md.push('- Schema tokens are charged per model-visible call, matching the R15 task-cost method; real hosts may cache or resend schemas differently.')
    md.push('- `r50k_base` is the repository tokenizer, not the vocabulary of every model; absolute numbers differ from other tokenizers, ratios are the useful signal.')
    md.push('')
    await writeFile(join(proofDir, 'r218-code-mode-measure.md'), `${md.join('\n')}\n`)
    process.stdout.write(`${md.join('\n')}\n`)

    const failed = reportTasks.some((task) => VARIANTS.some((variant) => !task.variants[variant].ok))
    if (failed) process.exitCode = 1
  } finally {
    await stopBackground()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
  process.exit(1)
})
