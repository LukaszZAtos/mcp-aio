/**
 * R9 token cost control suite.
 *
 * Covers:
 * - warning at 80% of the session budget: the result carries
 *   `tokenBudgetWarning`, the trace holds `profile` and `resultTokens`;
 * - hard stop at 100%: a call is refused before it runs with
 *   TOKEN_BUDGET_EXCEEDED and a hint, and nothing is written;
 * - per-call budget: a large result is withheld with TOOL_TOKEN_BUDGET_EXCEEDED;
 * - savings report on a prepared trace: top tools, top profiles (tokens per
 *   task), full -> gateway projection on the same tasks, and one recommendation.
 *
 * Run from console/:
 *   npx tsx tests/token-budget.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'

function testConfig(home: string, overrides: Partial<Config> = {}): Config {
  return {
    ...config,
    home,
    workspaceDir: process.cwd(),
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
    irreversibleGuard: false,
    accessMode: 'write',
    readOnly: false,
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
    ssrfAllowLocal: true,
    tokenBudgetPerCall: 25_000,
    tokenBudgetPerSession: 2_000_000,
    tokenBudgetWarningPct: 80,
    tokenBudgetHardStopPct: 100,
    ...overrides,
  }
}

type SeedEvent = Omit<TraceEvent, 'id' | 'ts'>

interface CallReply {
  isError: boolean
  text: string
  json: Record<string, any>
  raw: Record<string, any>
}

interface OpenServer {
  stores: Awaited<ReturnType<typeof import('../agent-env-mcp-server/src/runtime.js').createUnifiedStores>>
  call: (name: string, args?: Record<string, unknown>) => Promise<CallReply>
  close: () => Promise<void>
}

async function openServer(
  home: string,
  sessionId: string,
  profile: string,
  overrides: Partial<Config> = {},
  seed: SeedEvent[] = [],
): Promise<OpenServer> {
  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')

  const stores = await createUnifiedStores(testConfig(home, overrides))
  for (const event of seed) stores.traces.record(event)
  await stores.traces.waitForPending()

  const { server } = buildMcpServerInstance(stores, {
    sessionId,
    agent: 'token-budget-test',
    profile,
    enforcePolicyGates: false,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'token-budget-client', version: '1.0.0' })
  await client.connect(clientTransport)

  const call = async (name: string, args: Record<string, unknown> = {}): Promise<CallReply> => {
    const raw = (await client.callTool({ name, arguments: args })) as Record<string, any>
    const text = (raw.content ?? [])
      .filter((c: { type?: string }) => c.type === 'text')
      .map((c: { text?: string }) => c.text ?? '')
      .join('\n')
    let json: Record<string, any> = {}
    try {
      json = JSON.parse(text) as Record<string, any>
    } catch {
      json = {}
    }
    return { isError: Boolean(raw.isError), text, json, raw }
  }

  const close = async (): Promise<void> => {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }

  return { stores, call, close }
}

function seedTool(sessionId: string, tool: string, tokens: number, profile: string, extra: Partial<SeedEvent> = {}): SeedEvent {
  return {
    sessionId,
    agent: 'token-budget-test',
    kind: 'tool',
    tool,
    status: 'ok',
    args: '{}',
    outputChars: Math.max(0, tokens * 4),
    resultTokens: Math.max(0, Math.floor(tokens * 0.95)),
    tokens,
    profile,
    ...extra,
  }
}

async function main(): Promise<void> {
  const root = join('/tmp', `token-budget-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(root, { recursive: true })
  try {
    // 1. Warning at 80% + per-result cost recorded with tool and profile.
    {
      const home = join(root, 'warn')
      const sessionId = 'budget-warn'
      const server = await openServer(
        home,
        sessionId,
        'full',
        { tokenBudgetPerSession: 1000, tokenBudgetWarningPct: 80, tokenBudgetHardStopPct: 100 },
        [seedTool(sessionId, 'seed_call', 810, 'full')],
      )
      try {
        const reply = await server.call('task_list', {})
        assert.equal(reply.isError, false, `task_list should run below the hard stop: ${reply.text}`)
        const warning = reply.json.tokenBudgetWarning
        assert.ok(warning, 'result must carry tokenBudgetWarning at 80%')
        assert.equal(warning.scope, 'session')
        assert.equal(warning.state, 'warning')
        assert.ok(warning.usedPct >= 80 && warning.usedPct < 100, `usedPct should be 80..100, got ${warning.usedPct}`)
        assert.ok(warning.usedTokens >= 810, 'usage includes the seeded call')
        assert.match(warning.hint, /token_savings_report/)

        const events = await server.stores.traces.read({ sessionId, tool: 'task_list' })
        const event = events.find((e) => e.tool === 'task_list')
        assert.ok(event, 'task_list event must be in the trace')
        assert.equal(event.profile, 'full')
        assert.ok((event.resultTokens ?? 0) > 0, 'resultTokens must be recorded')
        assert.ok((event.tokens ?? 0) > 0, 'tokens must be recorded')
        assert.equal(event.meta?.tokenBudgetWarning, true)

        const usage = await server.call('usage_report', {})
        assert.equal(usage.isError, false)
        assert.ok(usage.json.tokenBudget, 'usage_report must include tokenBudget status')
        assert.equal(usage.json.tokenBudget.sessionId, sessionId)
        const lastCall = usage.json.tokenBudget.lastCall
        assert.ok(lastCall, 'usage_report tokenBudget must include lastCall')
        assert.equal(lastCall.tool, 'task_list')
        assert.equal(lastCall.ts, event.ts)
        assert.equal(lastCall.outputTokens, event.resultTokens, 'outputTokens match the trace resultTokens')
        assert.equal(lastCall.totalTokens, event.tokens, 'totalTokens match the trace tokens')
        assert.equal(lastCall.inputTokens, (event.tokens ?? 0) - (event.resultTokens ?? 0), 'inputTokens is total minus output')
        assert.equal(lastCall.measured, true)
        assert.equal(lastCall.source, 'measured')
        assert.equal(lastCall.tokenizer, 'gpt-tokenizer')
        assert.equal(lastCall.tokenizerEncoding, 'r50k_base')
        assert.equal(lastCall.tokenizerVersion, '4.1.2')
        assert.equal(lastCall.measurementReason, null)
        assert.equal(event.tokensMeasured, true, 'trace event must be measured by the tokenizer')
        assert.equal(event.tokenizer, 'gpt-tokenizer')
        assert.equal(event.tokenizerVersion, '4.1.2')
        assert.equal(lastCall.usedTokens, event.resultTokens, 'per-call snapshot uses the output tokens')
      } finally {
        await server.close()
      }
    }

    // 2. Hard stop at 100%: refused before the handler runs, with a hint.
    {
      const home = join(root, 'stop')
      const sessionId = 'budget-stop'
      const server = await openServer(
        home,
        sessionId,
        'full',
        { tokenBudgetPerSession: 1000, tokenBudgetWarningPct: 80, tokenBudgetHardStopPct: 100 },
        [seedTool(sessionId, 'seed_call', 1000, 'full')],
      )
      try {
        const reply = await server.call('memory_set', { key: 'blocked', value: 'must-not-write' })
        assert.equal(reply.isError, true, 'call over the session budget must be refused')
        assert.equal(reply.json.ok, false)
        assert.equal(reply.json.code, 'TOKEN_BUDGET_EXCEEDED')
        assert.match(reply.json.message, /budget/i)
        assert.match(reply.json.hint, /AGENT_ENV_TOKEN_BUDGET_PER_SESSION/)
        assert.match(reply.json.hint, /token_savings_report/)

        const memories = await server.stores.memory.list()
        assert.equal(
          memories.some((m) => m.key === 'blocked'),
          false,
          'refused call must not write memory',
        )
        const events = await server.stores.traces.read({ sessionId, tool: 'memory_set' })
        const event = events.find((e) => e.tool === 'memory_set')
        assert.ok(event, 'refusal must be recorded in the trace')
        assert.equal(event.status, 'error')
        assert.equal(event.tokens, 0)
        assert.equal(event.meta?.budgetStop, true)
        assert.equal(event.meta?.scope, 'session')
      } finally {
        await server.close()
      }
    }

    // 3. Per-call budget: a large result is withheld with a clear error + hint.
    {
      const home = join(root, 'per-call')
      const sessionId = 'budget-per-call'
      const server = await openServer(home, sessionId, 'full', {
        tokenBudgetPerCall: 50,
        tokenBudgetPerSession: 1_000_000,
        tokenBudgetWarningPct: 80,
        tokenBudgetHardStopPct: 100,
      })
      try {
        const reply = await server.call('env_overview', {})
        assert.equal(reply.isError, true, 'result above the per-call budget must be withheld')
        assert.equal(reply.json.code, 'TOOL_TOKEN_BUDGET_EXCEEDED')
        assert.match(reply.json.message, /env_overview/)
        assert.match(reply.json.hint, /AGENT_ENV_TOKEN_BUDGET_PER_CALL/)
        const events = await server.stores.traces.read({ sessionId, tool: 'env_overview' })
        const event = events.find((e) => e.tool === 'env_overview')
        assert.ok(event, 'per-call refusal must be recorded in the trace')
        assert.equal(event.status, 'error')
        assert.equal(event.meta?.budgetPerCallStop, true)
        assert.ok((event.resultTokens ?? 0) > 50, 'trace keeps the real result size')
        assert.equal(event.profile, 'full')
      } finally {
        await server.close()
      }
    }

    // 4. Savings report over a prepared trace with full and gateway tasks.
    {
      const home = join(root, 'report')
      const sessionId = 'report-session'
      const seed: SeedEvent[] = [
        seedTool('full-task-1', 'memory_list', 420, 'full'),
        seedTool('full-task-1', 'task_list', 280, 'full'),
        seedTool('full-task-2', 'fs_read', 520, 'full'),
        seedTool('gw-task-1', 'tool_search', 90, 'gateway'),
        seedTool('gw-task-1', 'tool_dispatch', 180, 'gateway'),
        seedTool('gw-task-1', 'memory_list', 140, 'gateway', { meta: { dispatched: true } }),
        seedTool('gw-task-1', 'fs_list', 0, 'gateway', { meta: { dispatched: true } }),
        seedTool('gw-task-1', 'task_list', 0, 'gateway', { meta: { dispatched: true } }),
        seedTool('gw-task-1', 'memory_get', 0, 'gateway', { meta: { dispatched: true } }),
        seedTool('gw-task-1', 'fs_read', 0, 'gateway', { meta: { dispatched: true } }),
      ]
      const server = await openServer(home, sessionId, 'full', {}, seed)
      try {
        const reply = await server.call('token_savings_report', { limit: 5 })
        assert.equal(reply.isError, false, `token_savings_report failed: ${reply.text}`)
        const report = reply.json
        assert.match(report.source.traceFile, /events\.jsonl$/)
        assert.equal(report.source.eventsAnalyzed, 10, 'report reads the prepared trace from home')

        // Nested dispatch call is not counted twice in the visible totals.
        assert.equal(report.totals.calls, 5)
        assert.equal(report.totals.tokens, 1490)
        const memoryList = report.topTools.find((t: { tool: string }) => t.tool === 'memory_list')
        assert.ok(memoryList, 'memory_list must be in topTools')
        assert.equal(memoryList.calls, 1)
        assert.equal(memoryList.tokens, 420)
        assert.equal(report.topTools[0].tool, 'fs_read')

        const full = report.topProfiles.find((p: { profile: string }) => p.profile === 'full')
        const gateway = report.topProfiles.find((p: { profile: string }) => p.profile === 'gateway')
        assert.ok(full && gateway, 'both profiles must be reported')
        assert.equal(full.tasks, 2)
        assert.equal(full.tokens, 1220)
        assert.equal(full.averageTokensPerTask, 610, 'full profile costs 610 tokens per task here')
        assert.equal(full.averageTokensPerCall, 407)
        assert.equal(gateway.tasks, 1)
        assert.equal(gateway.tokens, 270)

        const savings = report.gatewaySavings
        assert.equal(savings.tasks, 2, 'the same two full-profile tasks')
        assert.equal(savings.calls, 3)
        assert.equal(savings.fullTokens, 1220)
        assert.equal(savings.dispatchSamples, 5, 'five gateway dispatch samples are counted')
        assert.equal(savings.dispatchMeasured, true, 'five samples make the dispatch measurement valid')
        assert.equal(savings.dispatchReason, null)
        assert.equal(savings.gatewayMetaOverheadPerCall, 26, 'observed overhead: (90 + 180 - 140) / 5')
        assert.equal(savings.gatewayMetaOverheadTotal, 78, 'overhead per call times three full calls')
        assert.equal(savings.gatewaySchemaTokensPerTask, 1990)
        assert.ok(savings.fullSchemaTokensPerTask > 20_000)
        assert.equal(savings.schemaTokensSource, 'measured')
        assert.equal(savings.schemaTokenizer, 'gpt-tokenizer')
        assert.ok(savings.estimatedSavingTokens > 40_000, `saving should be large, got ${savings.estimatedSavingTokens}`)
        assert.ok(savings.estimatedSavingPct > 80)
        assert.equal(savings.projectedGatewayTokens, savings.projectedFullTokens - savings.estimatedSavingTokens)
        assert.equal(savings.projectedGatewayTokens < savings.projectedFullTokens, true)
        assert.equal(savings.topFullTools[0].tool, 'fs_read')

        assert.ok(report.recommendation && typeof report.recommendation === 'object', 'one recommendation expected')
        assert.equal(Array.isArray(report.recommendation), false)
        assert.equal(report.recommendation.id, 'switch_full_to_gateway')
        assert.equal(report.recommendation.tasks, 2)
        assert.equal(report.recommendation.estimatedSavingTokens, savings.estimatedSavingTokens)
        assert.match(report.recommendation.message, /2 task/)
        assert.match(report.recommendation.message, /gateway/)
        assert.match(report.recommendation.message, new RegExp(String(savings.estimatedSavingTokens)))

        // The report call itself is charged with tool, profile and resultTokens.
        await server.stores.traces.waitForPending()
        const events = await server.stores.traces.read({ sessionId, tool: 'token_savings_report' })
        const event = events.find((e) => e.tool === 'token_savings_report')
        assert.ok(event, 'report call must be traced')
        assert.equal(event.profile, 'full')
        assert.ok((event.resultTokens ?? 0) > 0)
        assert.ok((event.tokens ?? 0) > 0)
      } finally {
        await server.close()
      }
    }

    // 5. Dispatch measurement: fewer than five samples is null plus a reason;
    //    five zero-overhead samples are a measured real zero.
    {
      const home = join(root, 'dispatch-unmeasured')
      const seed: SeedEvent[] = [
        seedTool('full-1', 'memory_list', 420, 'full'),
        seedTool('gw-1', 'tool_dispatch', 180, 'gateway'),
        seedTool('gw-1', 'memory_list', 140, 'gateway', { meta: { dispatched: true } }),
      ]
      const server = await openServer(home, 'dispatch-session', 'full', {}, seed)
      try {
        const reply = await server.call('token_savings_report', { limit: 5 })
        const savings = reply.json.gatewaySavings
        assert.equal(savings.dispatchSamples, 1)
        assert.equal(savings.dispatchMeasured, false)
        assert.equal(savings.gatewayMetaOverheadPerCall, null, 'one sample must not report a number')
        assert.equal(savings.gatewayMetaOverheadTotal, null)
        assert.match(savings.dispatchReason, /1 gateway dispatch sample/)
        assert.match(savings.dispatchReason, /at least 5 required/)
        assert.match(reply.json.recommendation.message, /not measured yet/)
      } finally {
        await server.close()
      }
    }
    {
      const home = join(root, 'dispatch-zero')
      const seed: SeedEvent[] = [
        seedTool('full-1', 'memory_list', 420, 'full'),
        seedTool('gw-1', 'tool_dispatch', 100, 'gateway'),
        seedTool('gw-1', 'memory_list', 100, 'gateway', { meta: { dispatched: true } }),
        seedTool('gw-1', 'fs_list', 0, 'gateway', { meta: { dispatched: true } }),
        seedTool('gw-1', 'task_list', 0, 'gateway', { meta: { dispatched: true } }),
        seedTool('gw-1', 'memory_get', 0, 'gateway', { meta: { dispatched: true } }),
        seedTool('gw-1', 'fs_read', 0, 'gateway', { meta: { dispatched: true } }),
      ]
      const server = await openServer(home, 'dispatch-session', 'full', {}, seed)
      try {
        const reply = await server.call('token_savings_report', { limit: 5 })
        const savings = reply.json.gatewaySavings
        assert.equal(savings.dispatchSamples, 5)
        assert.equal(savings.dispatchMeasured, true)
        assert.equal(savings.gatewayMetaOverheadPerCall, 0, 'a measured zero is a real number')
        assert.equal(savings.gatewayMetaOverheadTotal, 0)
        assert.equal(savings.dispatchReason, null)
      } finally {
        await server.close()
      }
    }

    console.log('token budget tests passed: warning, hard stop, per-call stop, savings report, dispatch measurement')
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
