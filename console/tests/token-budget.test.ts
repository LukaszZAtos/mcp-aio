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
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'
import { parsePaidToolCatalog, paidPriceFor, priceMetadata } from '../agent-env-mcp-server/src/paid/catalog.js'
import { PaidConsentStore } from '../agent-env-mcp-server/src/paid/consents.js'
import { resetProcessToolRateLimiter } from '../agent-env-mcp-server/src/lib/tool-rate-limit.js'
import { executePaidCall, PaidReceiptStore } from '../agent-env-mcp-server/src/paid/guard.js'
import { BudgetStore } from '../agent-env-mcp-server/src/store/budgets.js'
import { computeParamsHash, extractToolTarget } from '../agent-env-mcp-server/src/store/policies.js'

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
  listTools: () => Promise<Array<{ name: string; _meta?: Record<string, any> }>>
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

  const listTools = async (): Promise<Array<{ name: string; _meta?: Record<string, any> }>> => {
    const listed = await client.listTools()
    return (listed.tools ?? []) as Array<{ name: string; _meta?: Record<string, any> }>
  }

  const close = async (): Promise<void> => {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }

  return { stores, call, listTools, close }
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
        assert.equal(savings.gatewaySchemaTokensPerTask, 2443)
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

    // 6. R116 (L5): paid tool preflight, limits, one-time consent, 402 and audit.
    {
      const home = join(root, 'paid')
      await mkdir(join(home, 'paid'), { recursive: true })
      const paidToolsFile = join(home, 'paid-tools.json')
      const future = new Date(Date.now() + 24 * 3600_000).toISOString()
      const catalog = {
        version: 1,
        tools: {
          paid_search: { maxAmount: 0.05, currency: 'USD', validUntil: future, provider: 'simulated-pay' },
          memory_set: { maxAmount: 0.05, currency: 'USD', validUntil: future, provider: 'simulated-pay' },
          broken_tool: { maxAmount: -1, currency: 'usd', validUntil: 'not-a-date' },
        },
      }
      await writeFile(paidToolsFile, JSON.stringify(catalog), 'utf8')
      const parsed = parsePaidToolCatalog(JSON.stringify(catalog))
      assert.equal(parsed.skipped, 1, 'an invalid price row is skipped')
      const directlyParsed = parsePaidToolCatalog(JSON.stringify({ tools: { bad: { maxAmount: 'x', currency: 'USD', validUntil: future } } }))
      assert.equal(directlyParsed.prices.size, 0, 'damaged metadata is ignored, not fatal')
      const price = paidPriceFor(paidToolsFile, 'paid_search')
      assert.ok(price, 'catalog price must be readable before the call')
      assert.deepEqual(priceMetadata(price!), {
        maxAmount: 0.05,
        currency: 'USD',
        validUntil: future,
        provider: 'simulated-pay',
      })

      const paidConfig: Partial<Config> = {
        paidToolsEnabled: true,
        paidToolsFile,
        paidMaxAmount: 1,
        paidCurrency: 'USD',
        paidConsentsFile: join(home, 'paid', 'consents.jsonl'),
        paidReceiptsFile: join(home, 'paid', 'receipts.jsonl'),
        paidConsentTtlMs: 60_000,
      }
      const paidEnv = paidConfig as Config
      const callArgs = { query: 'alpha' }
      const paramsHash = computeParamsHash('paid_search', extractToolTarget('paid_search', callArgs), callArgs)
      const consents = new PaidConsentStore(paidConfig.paidConsentsFile!)
      const now = Date.now()

      // 6a. Over the envelope limit: refused before any provider request.
      {
        const budgets = new BudgetStore(join(home, 'budgets.json'), join(home, 'budgets.jsonl'))
        await budgets.set({ scope: 'task', ref: 'paid-over', limitUsd: 0.02, limitTokens: 1_000_000, hardStopPct: 100 })
        let requests = 0
        const out = await executePaidCall({
          config: { ...paidEnv, ...testConfig(home, paidConfig) },
          tool: 'paid_search',
          args: callArgs,
          caller: 'token-a',
          taskId: 'paid-over',
          now,
          execute: async () => {
            requests += 1
            return { status: 200, body: { ok: true } }
          },
        })
        assert.equal(out.requested, false, 'an over-limit paid call must not run the provider')
        assert.equal(requests, 0, 'no request leaves the process on an over-limit call')
        assert.equal(out.result.isError, true)
        assert.equal(out.result.structuredContent?.code, 'PAID_BUDGET_EXCEEDED')
        assert.match(String(out.result.structuredContent?.message), /0\.05|hard stop|budget/i)
        assert.equal(out.receipt?.result, 'refused')
        assert.equal(out.receipt?.budgetCharged, false)
      }
      // 6b. Global per-call limit.
      {
        let requests = 0
        const out = await executePaidCall({
          config: { ...paidEnv, ...testConfig(home, { ...paidConfig, paidMaxAmount: 0.01 }) },
          tool: 'paid_search',
          args: callArgs,
          caller: 'token-a',
          now,
          execute: async () => {
            requests += 1
            return { status: 200, body: { ok: true } }
          },
        })
        assert.equal(requests, 0)
        assert.equal(out.result.structuredContent?.code, 'PAID_LIMIT_EXCEEDED')
      }
      // 6c. No consent, then grant and retry; one-time; wrong fingerprint; A/B separation; TTL.
      {
        const cfg = { ...paidEnv, ...testConfig(home, paidConfig) }
        let requests = 0
        const provider = async () => {
          requests += 1
          return { status: 200, headers: { 'x-provider-key': 'sk-live-header-secret-0123456789' }, body: { ok: true, result: 'data' } }
        }
        const denied = await executePaidCall({
          config: cfg,
          tool: 'paid_search',
          args: callArgs,
          caller: 'token-a',
          now,
          execute: provider,
        })
        assert.equal(denied.requested, false)
        assert.equal(requests, 0)
        assert.equal(denied.result.structuredContent?.code, 'PAID_CONSENT_REQUIRED')
        assert.match(String(denied.result.structuredContent?.message), /no_consent/)

        const granted = await consents.grant({
          tool: 'paid_search',
          amount: 0.05,
          currency: 'USD',
          paramsHash,
          caller: 'token-a',
          grantedBy: 'operator',
          ttlMs: 60_000,
          now,
        })
        assert.equal(granted.active, true)

        // Token B must not use token A's consent.
        const otherToken = await executePaidCall({
          config: cfg,
          tool: 'paid_search',
          args: callArgs,
          caller: 'token-b',
          now,
          execute: provider,
        })
        assert.equal(otherToken.requested, false)
        assert.equal(otherToken.result.structuredContent?.code, 'PAID_CONSENT_REQUIRED')
        assert.match(String(otherToken.result.structuredContent?.message), /no_consent/)

        // Wrong parameter fingerprint is refused even with an active consent.
        const wrongArgs = { query: 'different' }
        const wrongGrant = await consents.grant({
          tool: 'paid_search',
          amount: 0.05,
          currency: 'USD',
          paramsHash: computeParamsHash('paid_search', extractToolTarget('paid_search', wrongArgs), wrongArgs),
          caller: 'token-b',
          grantedBy: 'operator',
          ttlMs: 60_000,
          now,
        })
        const mismatch = await executePaidCall({
          config: cfg,
          tool: 'paid_search',
          args: callArgs,
          caller: 'token-b',
          now,
          execute: provider,
        })
        assert.equal(mismatch.requested, false)
        assert.equal(mismatch.result.structuredContent?.code, 'PAID_CONSENT_REQUIRED')
        assert.match(String(mismatch.result.structuredContent?.message), /params_mismatch/)
        assert.ok(wrongGrant.id.startsWith('pcn_'))

        const ok = await executePaidCall({
          config: cfg,
          tool: 'paid_search',
          args: callArgs,
          caller: 'token-a',
          now,
          execute: provider,
        })
        assert.equal(ok.requested, true)
        assert.equal(requests, 1)
        assert.equal(ok.result.isError, undefined)
        assert.equal(ok.receipt?.result, 'paid')
        assert.equal(ok.receipt?.budgetCharged, true)
        assert.equal(ok.receipt?.consentId, granted.id)
        assert.equal(ok.receipt?.consentGrantedBy, 'operator')

        // One-time: the same consent cannot be used again.
        const replay = await executePaidCall({
          config: cfg,
          tool: 'paid_search',
          args: callArgs,
          caller: 'token-a',
          now,
          execute: provider,
        })
        assert.equal(replay.requested, false)
        assert.equal(requests, 1)
        assert.match(String(replay.result.structuredContent?.message), /consumed/)

        // TTL: an expired consent is refused.
        await consents.grant({
          tool: 'paid_search',
          amount: 0.05,
          currency: 'USD',
          paramsHash,
          caller: 'token-c',
          grantedBy: 'operator',
          ttlMs: 1_000,
          now,
        })
        const expired = await executePaidCall({
          config: cfg,
          tool: 'paid_search',
          args: callArgs,
          caller: 'token-c',
          now: now + 2_000,
          execute: provider,
        })
        assert.equal(expired.requested, false)
        assert.match(String(expired.result.structuredContent?.message), /expired/)
        assert.equal(requests, 1)

        // Receipts and consents never hold raw tokens, keys or headers.
        const receiptRaw = await readFile(paidConfig.paidReceiptsFile!, 'utf8')
        const consentRaw = await readFile(paidConfig.paidConsentsFile!, 'utf8')
        for (const raw of [receiptRaw, consentRaw]) {
          assert.equal(raw.includes('token-a'), false, 'raw caller token must not be stored')
          assert.equal(raw.includes('token-b'), false)
          assert.equal(raw.includes('sk-live'), false, 'provider keys must not be stored')
          assert.equal(raw.includes('x-provider-key'), false, 'header names must not be stored')
        }
      }
      // 6d. A 402/x402 challenge is explicit payment_required, never auto-paid,
      //      and it does not consume the budget; a successful call does.
      {
        const budgets = new BudgetStore(join(home, 'budgets.json'), join(home, 'budgets.jsonl'))
        await budgets.set({ scope: 'task', ref: 'paid-402', limitUsd: 0.05, limitTokens: 1_000_000, hardStopPct: 100 })
        const cfg = { ...paidEnv, ...testConfig(home, paidConfig) }
        const args = { query: 'challenge' }
        const challengeHash = computeParamsHash('paid_search', extractToolTarget('paid_search', args), args)
        await consents.grant({
          tool: 'paid_search',
          amount: 0.05,
          currency: 'USD',
          paramsHash: challengeHash,
          caller: 'token-402',
          grantedBy: 'operator',
          ttlMs: 60_000,
          now,
        })
        let requests = 0
        const challenged = await executePaidCall({
          config: cfg,
          tool: 'paid_search',
          args,
          caller: 'token-402',
          taskId: 'paid-402',
          now,
          execute: async () => {
            requests += 1
            return {
              status: 402,
              headers: {
                'www-authenticate': 'x402 realm="paid" authorization=header-secret-value',
                'x-api-key': 'sk-live-header-secret-0123456789',
              },
              body: {
                x402Version: 1,
                accepts: [
                  {
                    scheme: 'exact',
                    network: 'base',
                    maxAmountRequired: '0.05',
                    asset: 'USDC',
                    payTo: '0xabc',
                    resource: 'https://example.invalid/paid/search',
                    description: 'Paid search',
                    maxTimeoutSeconds: 60,
                  },
                ],
              },
            }
          },
        })
        assert.equal(challenged.requested, true)
        assert.equal(requests, 1)
        assert.equal(challenged.result.isError, true)
        const required = challenged.result.structuredContent as Record<string, any>
        assert.equal(required.code, 'PAYMENT_REQUIRED')
        assert.equal(required.payment_required.tool, 'paid_search')
        assert.equal(required.payment_required.amount, 0.05)
        assert.equal(required.payment_required.currency, 'USD')
        assert.equal(required.payment_required.scheme, 'x402')
        assert.equal(required.payment_required.autoPay, false)
        assert.equal(required.payment_required.paid, false)
        assert.equal(required.payment_required.budgetCharged, false)
        assert.equal(required.payment_required.terms[0].network, 'base')
        assert.equal(required.payment_required.terms[0].description, 'Paid search')
        const requiredText = JSON.stringify(required)
        assert.equal(requiredText.includes('header-secret-value'), false, 'header values must not leak')
        assert.equal(requiredText.includes('sk-live'), false, 'provider keys must not leak')
        assert.equal(requiredText.includes('x-api-key'), false, 'header names must not leak')
        assert.equal(challenged.receipt?.result, 'payment_required')
        assert.equal(challenged.receipt?.budgetCharged, false)

        // The 402 did not charge the budget: a fresh consent for the same task
        // can still buy one successful call at the full 0.05 limit.
        await consents.grant({
          tool: 'paid_search',
          amount: 0.05,
          currency: 'USD',
          paramsHash: challengeHash,
          caller: 'token-402',
          grantedBy: 'operator',
          ttlMs: 60_000,
          now,
        })
        const paid = await executePaidCall({
          config: cfg,
          tool: 'paid_search',
          args,
          caller: 'token-402',
          taskId: 'paid-402',
          now,
          execute: async () => {
            requests += 1
            return { status: 200, body: { ok: true, data: 'paid result' } }
          },
        })
        assert.equal(paid.requested, true)
        assert.equal(requests, 2)
        assert.equal(paid.result.isError, undefined)
        assert.equal(paid.receipt?.result, 'paid')
        assert.equal(paid.receipt?.budgetCharged, true)

        // Now spend 0.05 of 0.05: the next paid call passes the hard stop.
        await consents.grant({
          tool: 'paid_search',
          amount: 0.05,
          currency: 'USD',
          paramsHash: challengeHash,
          caller: 'token-402',
          grantedBy: 'operator',
          ttlMs: 60_000,
          now,
        })
        const over = await executePaidCall({
          config: cfg,
          tool: 'paid_search',
          args,
          caller: 'token-402',
          taskId: 'paid-402',
          now,
          execute: async () => {
            requests += 1
            return { status: 200, body: { ok: true } }
          },
        })
        assert.equal(over.requested, false, 'only the successful call may spend the envelope')
        assert.equal(over.result.structuredContent?.code, 'PAID_BUDGET_EXCEEDED')
        assert.equal(requests, 2)

        const receiptsStore = new PaidReceiptStore(paidConfig.paidReceiptsFile!)
        const listed = await receiptsStore.all()
        assert.ok(listed.receipts.some((row) => row.result === 'payment_required' && row.budgetCharged === false))
        assert.ok(listed.receipts.some((row) => row.result === 'paid' && row.budgetCharged === true))
        const receiptJson = JSON.stringify(listed.receipts)
        assert.equal(receiptJson.includes('header-secret-value'), false)
        assert.equal(receiptJson.includes('x-api-key'), false)
        assert.equal(receiptJson.includes('sk-live'), false)
      }
      // 6e. Expired price metadata is refused before the provider is called.
      {
        const expiredFile = join(home, 'expired-tools.json')
        await writeFile(
          expiredFile,
          JSON.stringify({ tools: { paid_search: { maxAmount: 0.05, currency: 'USD', validUntil: '2020-01-01T00:00:00Z' } } }),
          'utf8',
        )
        let requests = 0
        const out = await executePaidCall({
          config: { ...paidEnv, ...testConfig(home, { ...paidConfig, paidToolsFile: expiredFile }) },
          tool: 'paid_search',
          args: callArgs,
          caller: 'token-x',
          now,
          execute: async () => {
            requests += 1
            return { status: 200, body: { ok: true } }
          },
        })
        assert.equal(requests, 0)
        assert.equal(out.result.structuredContent?.code, 'PAID_PRICE_EXPIRED')
      }
      // 6f. Runtime wiring: tools/list _meta.paid before the call, refusal before
      //     the handler, consent retry, trace receipt, and switch-off compatibility.
      {
        const sessionId = 'paid-runtime'
        const runtimeConfig = testConfig(home, paidConfig)
        const server = await openServer(home, sessionId, 'full', runtimeConfig)
        try {
          const tools = await server.listTools()
          const marked = tools.find((tool) => tool.name === 'memory_set')
          assert.ok(marked, 'memory_set must stay in tools/list')
          assert.equal(marked?._meta?.paid?.maxAmount, 0.05)
          assert.equal(marked?._meta?.paid?.currency, 'USD')
          assert.equal(marked?._meta?.paid?.validUntil, future)
          const totalBefore = tools.length
          assert.ok(totalBefore > 100, 'no new tool is added to tools/list')

          const callArgs = { key: 'paid/note', value: 'paid-value' }
          const blocked = await server.call('memory_set', callArgs)
          assert.equal(blocked.isError, true, 'paid call without consent must be refused')
          assert.equal(blocked.json.code, 'PAID_CONSENT_REQUIRED')
          assert.equal(blocked.json.message.includes('no_consent'), true)
          assert.equal(blocked.json.hint.includes('--paid-consent grant'), true)
          const beforeMemory = await server.stores.memory.list()
          assert.equal(beforeMemory.some((m) => m.key === 'paid/note'), false, 'refused handler must not run')

          const runtimeHash = computeParamsHash('memory_set', extractToolTarget('memory_set', callArgs), callArgs)
          await consents.grant({
            tool: 'memory_set',
            amount: 0.05,
            currency: 'USD',
            paramsHash: runtimeHash,
            caller: sessionId,
            grantedBy: 'operator',
            ttlMs: 60_000,
          })
          const allowed = await server.call('memory_set', callArgs)
          assert.equal(allowed.isError, false, `paid call after consent must run: ${allowed.text}`)
          const afterMemory = await server.stores.memory.list()
          assert.ok(afterMemory.some((m) => m.key === 'paid/note'), 'allowed handler ran once')

          await server.stores.traces.waitForPending()
          const events = await server.stores.traces.read({ sessionId, tool: 'memory_set' })
          const receiptEvent = events.find((event) => (event.meta?.paid as any)?.receipt?.result === 'paid')
          assert.ok(receiptEvent, 'trace must carry the paid receipt')
          const receipt = (receiptEvent!.meta!.paid as any).receipt
          assert.equal(receipt.tool, 'memory_set')
          assert.equal(receipt.amount, 0.05)
          assert.equal(receipt.currency, 'USD')
          assert.equal(receipt.consentGrantedBy, 'operator')
          assert.equal(receipt.budgetCharged, true)
          const receiptText = JSON.stringify(receipt)
          assert.equal(receiptText.includes('paid-value'), false, 'receipt must not carry tool arguments')
          assert.equal(receiptText.includes('paid/note'), false, 'receipt must not carry tool arguments')
          assert.equal(receiptText.includes(sessionId), false, 'receipt must not carry raw caller id')
          assert.equal((receiptEvent!.meta!.paid as any).receipt.paramsHash.length, 64, 'receipt keeps a hashed parameter fingerprint')

          const refusedEvent = events.find((event) => (event.meta?.paid as any)?.receipt?.result === 'refused')
          assert.ok(refusedEvent, 'refused paid call must be in the trace with a receipt')
          assert.equal((refusedEvent!.meta!.paid as any).receipt.reason, 'no_consent')
        } finally {
          await server.close()
        }

        // Backward compatibility: with the switch off, the same catalog does
        // not mark the tool and no consent or receipt is needed.
        const offHome = join(root, 'paid-off')
        await mkdir(join(offHome, 'paid'), { recursive: true })
        const offServer = await openServer(
          offHome,
          'paid-off-session',
          'full',
          testConfig(offHome, { ...paidConfig, paidToolsEnabled: false, paidToolsFile }),
        )
        try {
          const offTools = await offServer.listTools()
          const offMarked = offTools.find((tool) => tool.name === 'memory_set')
          assert.equal(offMarked?._meta?.paid, undefined, 'switch off must not change tool metadata')
          const reply = await offServer.call('memory_set', { key: 'paid/off', value: 'no-charge' })
          assert.equal(reply.isError, false, `unpaid tool must work with switch off: ${reply.text}`)
        } finally {
          await offServer.close()
        }
      }
      // 6g. R125: a call refused by the tools/call rate limiter never reaches
      //     paid preflight, so it creates no receipt and spends no budget.
      {
        const rateKeys = [
          'AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED',
          'AGENT_ENV_TOOLS_RATE_LIMIT_BURST',
          'AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE',
          'AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE',
        ] as const
        const savedRate = new Map<string, string | undefined>(rateKeys.map((key) => [key, process.env[key]]))
        const sessionId = 'paid-rate-limit'
        process.env.AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED = '1'
        process.env.AGENT_ENV_TOOLS_RATE_LIMIT_BURST = '1'
        process.env.AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE = '120'
        process.env.AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE = '120'
        resetProcessToolRateLimiter()
        const server = await openServer(home, sessionId, 'full', testConfig(home, paidConfig))
        try {
          const firstArgs = { key: 'paid/rate-1', value: 'charged-once' }
          const firstHash = computeParamsHash('memory_set', extractToolTarget('memory_set', firstArgs), firstArgs)
          await consents.grant({
            tool: 'memory_set',
            amount: 0.05,
            currency: 'USD',
            paramsHash: firstHash,
            caller: sessionId,
            grantedBy: 'operator',
            ttlMs: 60_000,
          })
          const first = await server.call('memory_set', firstArgs)
          assert.equal(first.isError, false, `the first paid call must run: ${first.text}`)

          const receiptsStore = new PaidReceiptStore(paidConfig.paidReceiptsFile!)
          const receiptsBefore = (await receiptsStore.all()).receipts
          const paidBefore = receiptsBefore.filter((row) => row.result === 'paid').length
          const memoryBefore = await server.stores.memory.list()
          const second = await server.call('memory_set', { key: 'paid/rate-2', value: 'must-not-charge' })
          assert.equal(second.isError, true)
          assert.equal(second.raw.structuredContent?.code, 'RATE_LIMITED')
          assert.equal(second.json.code, 'RATE_LIMITED')
          const receiptsAfter = (await receiptsStore.all()).receipts
          assert.equal(receiptsAfter.length, receiptsBefore.length, 'a rate-limited paid call must not add a receipt')
          assert.equal(receiptsAfter.filter((row) => row.result === 'paid').length, paidBefore, 'the rate-limited call did not charge the budget again')
          const memoryAfter = await server.stores.memory.list()
          assert.equal(memoryAfter.length, memoryBefore.length, 'the rate-limited paid call must not run the handler')
          assert.equal(memoryAfter.some((m) => m.key === 'paid/rate-2'), false)

          await server.stores.traces.waitForPending()
          const rateEvents = await server.stores.traces.read({ sessionId, tool: 'memory_set' })
          const rateEvent = rateEvents.find((event) => event.error === 'RATE_LIMITED')
          assert.ok(rateEvent, 'the rate-limit denial must be in the trace')
          const rateMeta = (rateEvent!.meta as Record<string, any> | undefined)?.rateLimit as Record<string, any> | undefined
          assert.equal(rateMeta?.result, 'denied')
          assert.equal(rateMeta?.tool, 'memory_set')
          assert.match(String(rateMeta?.tokenRef ?? ''), /^tok_[a-f0-9]+$/)
          assert.notEqual(rateMeta?.tokenRef, sessionId, 'the audit stores a token ref, not the raw caller key')
          assert.equal(JSON.stringify(rateMeta).includes(sessionId), false, 'the rate-limit meta must not carry the raw caller key')
        } finally {
          await server.close()
          for (const key of rateKeys) {
            const value = savedRate.get(key)
            if (value === undefined) delete process.env[key]
            else process.env[key] = value
          }
          resetProcessToolRateLimiter()
        }
      }
    }

    console.log('token budget tests passed: warning, hard stop, per-call stop, savings report, dispatch measurement, paid preflight')
    console.log('paid tests passed: metadata, limit before request, consent one-time/TTL/caller, 402 payment_required, budget and audit')
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
