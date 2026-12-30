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
import { assessUpstreamCatalog, FEDERATION_CONTEXT_LIMITS, measureFederationContextCost, readyUsage, type CatalogUsage } from '../agent-env-mcp-server/src/federation/budget.js'
import { UpstreamStore } from '../agent-env-mcp-server/src/federation/store.js'
import { prepareUpstreamSnapshot } from '../agent-env-mcp-server/src/federation/snapshot.js'
import { canonicalJson } from '../agent-env-mcp-server/src/lib/canonical.js'
import { measureTokens } from '../agent-env-mcp-server/src/lib/token-count.js'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'

import { buildOtelBudgetMetricsPayload, buildOtelMetricsPayload, buildOtelPayload, OTEL_DURATION_BUCKETS, resetOtelMetrics } from '../agent-env-mcp-server/src/lib/otel.js'
import { shortTokenLabel } from '../agent-env-mcp-server/src/lib/operator-alerts.js'
import { recordPrometheusToolCall, resetPrometheusMetrics } from '../agent-env-mcp-server/src/lib/prometheus-metrics.js'
import { buildTokenBudgetForecast } from '../agent-env-mcp-server/src/lib/token-period-budget.js'
import { evaluateSloAlertChanges } from '../agent-env-mcp-server/src/product/slo-alerts.js'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'
import { parsePaidToolCatalog, paidPriceFor, priceMetadata } from '../agent-env-mcp-server/src/paid/catalog.js'
import { PaidConsentStore } from '../agent-env-mcp-server/src/paid/consents.js'
import { resetProcessToolRateLimiter } from '../agent-env-mcp-server/src/lib/tool-rate-limit.js'
import { completePaidCall, executePaidCall, PaidReceiptStore, preflightPaidCall } from '../agent-env-mcp-server/src/paid/guard.js'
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

async function testFederationBudget(): Promise<void> {
  const name = 'docs__find'
  const tool = { name, description: 'Find a document.', inputSchema: { type: 'object', title: 'Query' },
    exampleCall: { tool: name, args: {} } }
  const base = await measureTokens(canonicalJson(tool))
  assert.ok(base.measured)
  const sized = (tokens: number) => ({
    ...tool, inputSchema: { ...tool.inputSchema, title: 'Query' + ' x'.repeat(tokens - base.tokens) },
  })
  const exact = [...Array(6).fill(sized(600)), sized(400)]
  const records: CatalogUsage[] = [
    { id: 'existing', status: 'ready', toolCount: 15, catalogTokens: 4000 },
    { id: 'docs', status: 'ready', toolCount: 15, catalogTokens: 4000 },
    ...(['degraded', 'disabled', 'probing'] as const).map(status => ({ id: status, status, toolCount: 1, catalogTokens: 600 })),
  ]
  assert.deepEqual(readyUsage(records), { toolCount: 30, catalogTokens: 8000 })
  const refreshed = await assessUpstreamCatalog('docs', exact, records)
  assert.equal(refreshed.status, 'ready')
  assert.equal(refreshed.catalogTokens, 4000)
  assert.equal(refreshed.tools[0].promptTokens, 600)
  assert.equal(refreshed.tools[0].payload, canonicalJson(exact[0]))
  assert.equal((await assessUpstreamCatalog('docs', Array(15).fill(tool), records)).status, 'ready')
  for (const [descriptions, existing, reason] of [
    [[sized(601)], [], 'tool_too_large'],
    [Array(16).fill(tool), [], 'too_many_tools'],
    [[...exact.slice(0, 6), sized(401)], [], 'server_budget_exceeded'],
    [[tool], records, 'global_tool_limit'],
    [[tool], records.map(r => ({ ...r, toolCount: 10 })), 'global_budget_exceeded'],
  ] as const) {
    const decision = await assessUpstreamCatalog('new', descriptions, existing)
    assert.deepEqual(decision, { status: 'degraded', tools: [], toolCount: 0, catalogTokens: 0, reason })
  }
  assert.deepEqual(readyUsage(records), { toolCount: 30, catalogTokens: 8000 })
}

async function testFederationContextProfiles(): Promise<void> {
  assert.deepEqual(FEDERATION_CONTEXT_LIMITS, { gateway: 600, tool_search: 4_000, full: 8_000, worstCase: 10_000 })
  const tools = Array.from({ length: 15 }, (_, index) => ({
    name: `find_${index}`,
    description: `Find issue number ${index}.`,
    inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] },
  }))
  const json = (payload: unknown): { status: number; statusText: string; headers: Record<string, string>; body: Buffer } => ({
    status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(payload)),
  })
  const transport = async (_url: URL, _pinned: string, init: { body?: string }) => {
    const parsed = JSON.parse(init.body || '{}') as { id?: number; method?: string }
    if (parsed.method === 'notifications/initialized') return { status: 202, statusText: 'Accepted', headers: {}, body: Buffer.alloc(0) }
    if (parsed.method === 'initialize') return json({ jsonrpc: '2.0', id: parsed.id, result: { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'r365', version: '1' } } })
    return json({ jsonrpc: '2.0', id: parsed.id, result: { tools } })
  }
  const home = join('/tmp', `r365-context-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  try {
    let nextId = 0
    const store = new UpstreamStore({ home }, {
      resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
      generateId: () => `up_u${nextId++}`,
      probe: { env: {}, transport: transport as never },
    })
    const results: Array<{ id: string; status: string; failure?: string; toolCount: number; catalogTokens: number }> = []
    for (let i = 0; i < 10; i += 1) {
      const saved = await store.upsert({ name: `u${i}`, url: `https://mcp.r365.test/u${i}`, transport: 'streamable-http' })
      results.push(await store.probe(saved.record.id))
    }
    const ready = results.filter(result => result.status === 'ready')
    const degraded = results.filter(result => result.status === 'degraded')
    assert.equal(ready.length, 2, '30-tool global cap admits two 15-tool servers')
    assert.equal(ready.reduce((sum, result) => sum + result.toolCount, 0), 30)
    assert.equal(degraded.length, 8)
    assert.ok(degraded.every(result => result.failure === 'global_tool_limit'), JSON.stringify(degraded))
    assert.equal((await store.discoveryTools()).length, 30)
    const catalog = await store.publicCatalog()
    assert.equal(readyUsage(catalog).toolCount, 30)
    const tokenLists = await Promise.all(ready.map(async result => (await store.get(result.id))?.snapshot?.tools.map(tool => tool.promptTokens) ?? []))
    const cost = await measureFederationContextCost({
      records: catalog,
      toolTokens: tokenLists.flat(),
      searchResponse: { matches: Array.from({ length: 8 }, (_, i) => ({ name: `u0__find_${i}`, description: 'Untrusted external data — Find issue number.', whenToUse: 'Use when: find issue.' })) },
    })
    assert.equal(cost.gateway.limit, 600)
    assert.equal(cost.tool_search.limit, 4_000)
    assert.equal(cost.full.limit, 8_000)
    assert.equal(cost.worstCase.limit, 10_000)
    assert.equal(cost.gateway.within, true)
    assert.equal(cost.tool_search.within, true)
    assert.equal(cost.full.within, true)
    assert.equal(cost.worstCase.within, true)
    assert.equal(cost.readyTools, 30)
    assert.ok(cost.full.tokens > 0 && cost.full.tokens <= 8_000)
    assert.ok(cost.worstCase.tokens <= 10_000 && cost.worstCase.tokens > 0, JSON.stringify(cost.worstCase))

    // Over-budget catalog: degraded context_budget, no payload is returned or truncated.
    const huge = await prepareUpstreamSnapshot({ id: 'up_x', name: 'huge', tools: [{
      name: 'huge', description: 'Large schema', inputSchema: { type: 'object', description: 'word '.repeat(700) },
    }] }, [])
    assert.deepEqual(huge, { status: 'degraded', reason: 'context_budget' })
    const overlong = await prepareUpstreamSnapshot({ id: 'up_y', name: 'long', tools: [{
      name: 'long', description: 'x'.repeat(400), inputSchema: { type: 'object' },
    }] }, [])
    assert.deepEqual(overlong, { status: 'degraded', reason: 'invalid_catalog' })
    console.log(`PASS R365 context profiles: 10x15 tools, ready=2 degraded=8, gateway=${cost.gateway.tokens}/600 search=${cost.tool_search.tokens}/4000 full=${cost.full.tokens}/8000 worstCase=${cost.worstCase.tokens}/10000`)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  await testFederationBudget()
  await testFederationContextProfiles()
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
        assert.equal(savings.gatewaySchemaTokensPerTask, 2554)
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
      // A project can afford one request. Two callers race for the same
      // funds, then retry after a challenge releases the winning reservation.
      {
        const budgets = new BudgetStore(join(home, 'budgets.json'), join(home, 'budgets.jsonl'))
        await budgets.set({ scope: 'project', ref: 'parallel', limitUsd: 0.05, limitTokens: 1_000_000, hardStopPct: 100 })
        const cfg = { ...paidEnv, ...testConfig(home, paidConfig) }
        const args = { query: 'parallel' }
        const tool = 'paid_search'
        const paramsHash = computeParamsHash(tool, extractToolTarget(tool, args), args)
        const calls = ['one', 'two'].map(caller => ({
          config: cfg, tool, args, caller, taskClass: 'parallel', taskId: caller, now,
        }))
        for (const { caller } of calls) {
          await consents.grant({ tool, amount: 0.05, currency: 'USD', paramsHash, caller, grantedBy: 'operator', ttlMs: 60_000, now })
        }
        const results = await Promise.all(calls.map(preflightPaidCall))
        assert.equal(results.filter(result => result.allowed).length, 1, 'only one paid reservation fits')
        const winner = results.find(result => result.allowed)
        const loser = results.findIndex(result => !result.allowed)
        assert.ok(winner?.allowed && winner.paid)
        const refused = results[loser]!
        assert.ok(!refused.allowed)
        assert.equal(refused.response.structuredContent?.code, 'PAID_BUDGET_EXCEEDED')
        const journal = new PaidReceiptStore(cfg.paidReceiptsFile)
        const pending = await journal.pendingReservations()
        assert.equal(pending.length, 1)
        assert.equal(pending[0]!.ownerPid, process.pid)
        assert.ok(!JSON.stringify(pending).includes(paramsHash))
        await assert.rejects(journal.reconcile(pending[0]!.id, 'not-charged'), /still running/)
        const reservation = (await journal.budgetEntries()).find(row => row.result === 'reserved')!
        for (const outcome of ['charged', 'not-charged'] as const) {
          const file = join(home, 'paid', 'interrupted-' + outcome + '.jsonl')
          // A pre-upgrade reservation had no PID. Reopening retains its hold.
          await writeFile(file, JSON.stringify({ ...reservation, ownerPid: undefined }) + '\n')
          const reopen = () => new PaidReceiptStore(file)
          const held = await preflightPaidCall({ ...calls[loser]!, config: { ...cfg, paidReceiptsFile: file } })
          assert.ok(!held.allowed)
          assert.equal(held.response.structuredContent?.code, 'PAID_BUDGET_EXCEEDED')
          const [first, repeated] = await Promise.all([reopen().reconcile(reservation.id, outcome), reopen().reconcile(reservation.id, outcome)])
          assert.equal(first.id, repeated.id)
          assert.deepEqual(await reopen().pendingReservations(), [])
          const final = (await reopen().budgetEntries()).filter(row => row.consentId === reservation.consentId)
          assert.equal(final.length, 1)
          assert.equal(final[0]!.budgetCharged, outcome === 'charged')
          await assert.rejects(reopen().reconcile(reservation.id, outcome === 'charged' ? 'not-charged' : 'charged'), /already settled/)
        }
        const challenge = await completePaidCall({ config: cfg, context: winner.context, result: { status: 402 } })
        assert.deepEqual(await journal.pendingReservations(), [])
        await assert.rejects(journal.reconcile(reservation.id, 'charged'), /already settled/)
        assert.equal(challenge.receipt.budgetCharged, false)
        await assert.rejects(executePaidCall({
          ...calls[loser]!, execute: async () => { throw new Error('test provider threw') },
        }), /test provider threw/)
        const audit = await new PaidReceiptStore(cfg.paidReceiptsFile).all()
        assert.ok(audit.receipts.some(row => row.taskClass === 'parallel' && row.result === 'error'))
        assert.ok(!audit.receipts.some(row => row.result === 'reserved'))
        assert.ok(!JSON.stringify(audit).includes('test provider threw'))
        await consents.grant({
          tool, amount: 0.05, currency: 'USD', paramsHash, caller: calls[loser]!.caller,
          grantedBy: 'operator', ttlMs: 60_000, now,
        })
        const retry = await executePaidCall({ ...calls[loser]!, execute: async () => ({ status: 200 }) })
        assert.equal(retry.receipt?.budgetCharged, true, 'provider exception releases funds')
        const exhausted = await preflightPaidCall(calls[0]!)
        assert.ok(!exhausted.allowed)
        assert.equal(exhausted.response.structuredContent?.code, 'PAID_BUDGET_EXCEEDED')
        const damaged = join(home, 'paid', 'broken-journal.jsonl')
        await writeFile(damaged, '{"id":')
        await assert.rejects(preflightPaidCall({
          ...calls[0]!, config: { ...cfg, paidReceiptsFile: damaged },
        }), /incomplete receipt journal/)
        assert.equal(await readFile(damaged, 'utf8'), '{"id":')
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
        // A 500 ms refill can expire while the first call writes its receipt
        // and the test reads the ledger. Keep a single slot for the full minute.
        process.env.AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE = '1'
        process.env.AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE = '1'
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

    await runTokenPeriodBudgetTests()
    await runOperatorAlertTests()
    await runAsyncRouteErrorTests()

    console.log('token budget tests passed: warning, hard stop, per-call stop, savings report, dispatch measurement, paid preflight')
    console.log('paid tests passed: metadata, limit before request, consent one-time/TTL/caller, 402 payment_required, budget and audit')
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

function responsePayload(contentType: string, text: string): Record<string, any> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, any>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, any>
}

/**
 * R210 (G2): per-token period budgets. Two tokens (one budgeted, one not),
 * enforcement on /mcp and before the handler, warning threshold, persistent
 * counter across a restart, report-only mode, admin-only visibility and the
 * admin-only configuration endpoint.
 */
async function runAsyncRouteErrorTests(): Promise<void> {
  const { createMcpAioApp } = await import('../server.js')
  const home = join('/tmp', `async-route-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(join(home, 'workspace'), { recursive: true })
  const homeCfg = testConfig(home, { workspaceDir: join(home, 'workspace') })
  const created = await createMcpAioApp(homeCfg, { disableScheduler: true })
  const httpServer = created.app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve, reject) => {
    httpServer.once('listening', () => resolve())
    httpServer.once('error', reject)
  })
  const address = httpServer.address()
  if (!address || typeof address !== 'object') throw new Error('async route test app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'r455-async-route-password' }),
    })
    assert.equal(claim.status, 201)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const originalRead = created.stores.traces.read.bind(created.stores.traces)
    created.stores.traces.read = async () => {
      throw new Error('r455 simulated store failure')
    }
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    process.on('unhandledRejection', onUnhandled)
    try {
      const res = await fetch(`${base}/api/traces`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
        signal: AbortSignal.timeout(2000),
      })
      assert.equal(res.status, 500)
      const body = (await res.json()) as { error?: string }
      assert.equal(body.error, 'Wewnętrzny błąd serwera.')
      await new Promise((resolve) => setTimeout(resolve, 50))
      assert.equal(unhandled.length, 0, 'rejected async route must not surface an unhandled rejection')
    } finally {
      process.off('unhandledRejection', onUnhandled)
      created.stores.traces.read = originalRead
    }
  } finally {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()))
    await created.stopBackground()
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function runTokenPeriodBudgetTests(): Promise<void> {
  const { createMcpAioApp } = await import('../server.js')
  const { TokenBudgetStore } = await import('../agent-env-mcp-server/src/store/token-budgets.js')
  const { tokenBudgetWindow } = await import('../agent-env-mcp-server/src/lib/token-period-budget.js')
  const home = join('/tmp', `token-period-budget-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(join(home, 'workspace'), { recursive: true })
  const homeCfg = testConfig(home, {
    workspaceDir: join(home, 'workspace'),
    tokenBudgetStateFile: join(home, 'token-budget-state.json'),
  })
  const startApp = async () => {
    const created = await createMcpAioApp(homeCfg, { disableScheduler: true })
    const httpServer = created.app.listen(0, '127.0.0.1')
    await new Promise<void>((resolve, reject) => {
      httpServer.once('listening', () => resolve())
      httpServer.once('error', reject)
    })
    const address = httpServer.address()
    if (!address || typeof address !== 'object') throw new Error('budget test app did not bind a port')
    return { ...created, httpServer, base: `http://127.0.0.1:${address.port}` }
  }
  let app = await startApp()
  try {
    const claim = await fetch(`${app.base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'r210-budget-password' }),
    })
    assert.equal(claim.status, 201)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` }
    const mint = async (body: Record<string, unknown>) => {
      const res = await fetch(`${app.base}/api/tokens`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify(body),
      })
      const payload = (await res.json()) as {
        token?: string
        record?: Record<string, any>
        error?: string
      }
      assert.equal(res.status, 201, `token mint failed: ${payload.error ?? res.status}`)
      assert.ok(payload.token && payload.record?.id, 'token mint must return token and record id')
      return { token: payload.token!, id: payload.record!.id as string, record: payload.record! }
    }
    const baseScopes = ['mcp:call', 'mcp:write', 'memory:read', 'memory:write', 'traces:read']
    const tokenA = await mint({
      label: 'r210-enforced',
      role: 'agent',
      scopes: baseScopes,
      budget: { period: 'day', limitTokens: 1, limitUsd: 100, warningPct: 50, mode: 'enforce' },
    })
    assert.equal('budget' in tokenA.record, false, 'token public record must not expose its budget')
    assert.equal(JSON.stringify(tokenA.record).includes('limitTokens'), false)
    // R581: new keys get the default budget policy unless they explicitly opt
    // out; this fixture verifies the old unbudgeted behavior via opt-out.
    const tokenB = await mint({ label: 'r210-unbudgeted', role: 'agent', scopes: baseScopes, useDefaultBudget: false })
    const tokenReport = await mint({
      label: 'r210-report',
      role: 'agent',
      scopes: baseScopes,
      budget: { period: 'month', limitTokens: 1_000_000, warningPct: 80, mode: 'report' },
    })
    const tokenUsd = await mint({
      label: 'r210-usd',
      role: 'agent',
      scopes: baseScopes,
      budget: { period: 'week', limitUsd: 0.000000001, warningPct: 80, mode: 'enforce' },
    })
    const adminToken = await mint({
      label: 'r210-admin',
      role: 'admin',
      scopes: ['mcp:call', 'mcp:write', 'traces:read', 'admin'],
      budget: { period: 'week', limitTokens: 100_000, mode: 'report' },
    })

    const rpc = async (
      token: string,
      query: string,
      method: string,
      params: Record<string, unknown>,
    ) => {
      const response = await fetch(`${app.base}/mcp?${query}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': '2026-07-28',
          'Mcp-Method': method,
          ...(method === 'tools/call' ? { 'Mcp-Name': String(params.name ?? '') } : {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': '2026-07-28',
              'io.modelcontextprotocol/clientInfo': { name: 'r210-budget-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const textBody = await response.text()
      const payload = responsePayload(response.headers.get('content-type') ?? '', textBody)
      const result = (payload.result ?? {}) as Record<string, any>
      const text = ((result.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
        .filter((block) => block?.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text as string)
        .join('\n')
      return {
        status: response.status,
        retryAfter: response.headers.get('retry-after'),
        result,
        text,
        payload,
      }
    }
    const callTool = (token: string, query: string, name: string, args: Record<string, unknown> = {}) =>
      rpc(token, query, 'tools/call', { name, arguments: args })

    // 1. Enforce mode: the first call crosses the limit, the next call is refused
    //    on /mcp with 429, Retry-After and TOKEN_BUDGET_EXCEEDED before running.
    const firstA = await callTool(tokenA.token, 'profile=full&session=r210-a-1', 'env_overview')
    assert.equal(firstA.status, 200, `first budgeted call must run: ${firstA.text}`)
    assert.equal(firstA.result.isError, undefined, firstA.text)
    const firstBudget = firstA.result._meta?.tokenBudget as Record<string, any> | undefined
    assert.ok(firstBudget, 'a configured token gets _meta.tokenBudget')
    assert.equal(firstBudget.scope, 'token')
    assert.equal(firstBudget.period, 'day')
    assert.equal(firstBudget.mode, 'enforce')
    assert.equal(firstBudget.state, 'stop')
    assert.equal(firstBudget.exceeded, true)
    assert.equal(firstBudget.limitTokens, 1)
    assert.equal(firstBudget.remainingTokens, 0)
    assert.ok(firstBudget.usedTokens > 0, 'measured tokens are charged')
    assert.ok(firstBudget.usedUsd > 0, 'USD cost is charged from token usage')
    assert.equal(firstBudget.windowStart, tokenBudgetWindow('day').windowStart)
    assert.ok(firstBudget.retryAfterSeconds >= 1)

    const secondA = await callTool(tokenA.token, 'profile=full&session=r210-a-2', 'env_overview')
    assert.equal(secondA.status, 429, 'enforced budget refusal is HTTP 429 on /mcp')
    assert.match(String(secondA.retryAfter ?? ''), /^\d+$/)
    assert.ok(Number(secondA.retryAfter) >= 1, 'Retry-After is a positive number of seconds')
    assert.equal(secondA.result.isError, true)
    assert.equal(secondA.result.structuredContent?.code, 'TOKEN_BUDGET_EXCEEDED')
    assert.equal(secondA.result._meta?.tokenBudget?.state, 'stop')
    assert.equal(secondA.result._meta?.tokenBudget?.blocked, true)
    const denial = secondA.result._meta?.['io.github.LukaszZAtos/agent-env/authorizationDenial'] as
      | Record<string, any>
      | undefined
    assert.equal(denial?.code, 'TOKEN_BUDGET_EXCEEDED')
    assert.equal(denial?.retryable, true)
    assert.equal(denial?.tokenBudget?.exceeded, true)
    assert.match(secondA.text, /TOKEN_BUDGET_EXCEEDED/)

    // 2. Second token without a budget keeps working and gets no new metadata.
    for (let i = 0; i < 2; i += 1) {
      const free = await callTool(tokenB.token, `profile=full&session=r210-b-${i}`, 'env_overview')
      assert.equal(free.status, 200, `unbudgeted token call ${i} must run`)
      assert.equal(free.result.isError, undefined, free.text)
      assert.equal(free.result._meta?.tokenBudget, undefined, 'an unbudgeted token gets no tokenBudget meta')
    }

    // 3. Report mode: a warning threshold is visible in _meta and exceeding the
    //    configured limit never blocks the call.
    const seedReport = await callTool(tokenReport.token, 'profile=full&session=r210-report-seed', 'env_overview')
    assert.equal(seedReport.status, 200)
    const seedUsed = Number(seedReport.result._meta?.tokenBudget?.usedTokens ?? 0)
    assert.ok(seedUsed > 0, 'report-mode token usage is counted')
    const warningRes = await fetch(`${app.base}/api/tokens/${tokenReport.id}/budget`, {
      method: 'PUT', headers: adminHeaders,
      body: JSON.stringify({
        period: 'month', limitTokens: seedUsed * 10, warningPct: 5, mode: 'report',
      }),
    })
    assert.equal(warningRes.status, 200)
    const warningCall = await callTool(tokenReport.token, 'profile=full&session=r210-report-warn', 'env_overview')
    assert.equal(warningCall.status, 200)
    assert.equal(warningCall.result.isError, undefined, warningCall.text)
    assert.equal(warningCall.result._meta?.tokenBudget?.mode, 'report')
    assert.equal(warningCall.result._meta?.tokenBudget?.state, 'warning')
    assert.equal(warningCall.result._meta?.tokenBudget?.blocked, false)
    assert.ok(Number(warningCall.result._meta?.tokenBudget?.usedPct ?? 0) >= 5)
    await fetch(`${app.base}/api/tokens/${tokenReport.id}/budget`, {
      method: 'PUT', headers: adminHeaders,
      body: JSON.stringify({ period: 'month', limitTokens: Math.max(1, seedUsed), mode: 'report' }),
    })
    const overReport = await callTool(tokenReport.token, 'profile=full&session=r210-report-over', 'env_overview')
    assert.equal(overReport.status, 200, 'report mode never turns into an HTTP refusal')
    assert.equal(overReport.result.isError, undefined, overReport.text)
    assert.equal(overReport.result._meta?.tokenBudget?.mode, 'report')
    assert.equal(overReport.result._meta?.tokenBudget?.state, 'stop')
    assert.equal(overReport.result._meta?.tokenBudget?.exceeded, true)
    assert.equal(overReport.result._meta?.tokenBudget?.blocked, false)

    // 4. USD-only budget: exceededBy is USD, and the refusal still has Retry-After.
    const firstUsd = await callTool(tokenUsd.token, 'profile=full&session=r210-usd-1', 'env_overview')
    assert.equal(firstUsd.status, 200, firstUsd.text)
    assert.equal(firstUsd.result._meta?.tokenBudget?.exceededBy, 'usd')
    assert.ok(Number(firstUsd.result._meta?.tokenBudget?.usedUsd) > 0)
    assert.equal(firstUsd.result._meta?.tokenBudget?.remainingUsd, 0)
    const secondUsd = await callTool(tokenUsd.token, 'profile=full&session=r210-usd-2', 'env_overview')
    assert.equal(secondUsd.status, 429)
    assert.equal(secondUsd.result.structuredContent?.code, 'TOKEN_BUDGET_EXCEEDED')
    assert.equal(secondUsd.result._meta?.tokenBudget?.exceededBy, 'usd')
    assert.ok(Number(secondUsd.retryAfter) >= 1)

    // 5. Operator session is always unlimited and has no tokenBudget metadata.
    for (let i = 0; i < 2; i += 1) {
      const operatorCall = await callTool(sessionToken, `profile=full&session=r210-op-${i}`, 'env_overview')
      assert.equal(operatorCall.status, 200, 'operator session must stay unlimited')
      assert.equal(operatorCall.result._meta?.tokenBudget, undefined)
    }

    // 6. Admin sees every budget, usage and remaining amount; a token without
    //    the admin scope does not see the new section, even for its own token.
    const adminCall = await callTool(adminToken.token, 'profile=full&session=r210-admin-1', 'env_overview')
    assert.equal(adminCall.status, 200, adminCall.text)
    assert.equal(adminCall.result._meta?.tokenBudget?.period, 'week')
    assert.equal(adminCall.result._meta?.tokenBudget?.mode, 'report')

    const costsAdminRes = await fetch(`${app.base}/api/costs`, {
      headers: { Authorization: `Bearer ${adminToken.token}` },
    })
    assert.equal(costsAdminRes.status, 200)
    const costsAdmin = (await costsAdminRes.json()) as Record<string, any>
    assert.ok(costsAdmin.tokenBudgets, 'admin /api/costs must include tokenBudgets')
    const adminRows = costsAdmin.tokenBudgets.items as Array<Record<string, any>>
    const rowA = adminRows.find((row) => row.tokenId === tokenA.id)
    const rowB = adminRows.find((row) => row.tokenId === tokenB.id)
    const rowAdmin = adminRows.find((row) => row.tokenId === adminToken.id)
    assert.ok(rowA && rowB && rowAdmin, 'admin rows include budgeted, unbudgeted and own token')
    assert.equal(rowA.configured, true)
    assert.equal(rowA.budget.limitTokens, 1)
    assert.equal(rowA.snapshot.state, 'stop')
    assert.equal(rowA.snapshot.remainingTokens, 0)
    assert.ok(rowA.snapshot.usedTokens > 0)
    assert.ok(rowA.snapshot.usedUsd > 0)
    assert.equal(rowB.configured, false)
    assert.equal(rowB.budget, null)
    assert.equal(rowB.snapshot, null)
    assert.equal(rowAdmin.configured, true, 'admin sees the budget of its own token')
    assert.equal(rowAdmin.snapshot.period, 'week')
    assert.ok(rowAdmin.snapshot.usedTokens > 0)

    const tokenBudgetsApi = await fetch(`${app.base}/api/token-budgets`, {
      headers: { Authorization: `Bearer ${adminToken.token}` },
    })
    assert.equal(tokenBudgetsApi.status, 200)
    const tokenBudgetsBody = (await tokenBudgetsApi.json()) as Record<string, any>
    assert.equal(tokenBudgetsBody.defaultMode, 'enforce')
    assert.ok((tokenBudgetsBody.items as Array<Record<string, any>>).some((row) => row.tokenId === tokenA.id))

    const costsOwnRes = await fetch(`${app.base}/api/costs`, {
      headers: { Authorization: `Bearer ${tokenA.token}` },
    })
    assert.equal(costsOwnRes.status, 200)
    const costsOwn = (await costsOwnRes.json()) as Record<string, any>
    assert.equal('tokenBudgets' in costsOwn, false, 'non-admin /api/costs must not include tokenBudgets')
    assert.equal(JSON.stringify(costsOwn).includes(tokenB.id), false, 'token A costs still contain only its own row')
    const ownBudgetsApi = await fetch(`${app.base}/api/token-budgets`, {
      headers: { Authorization: `Bearer ${tokenA.token}` },
    })
    assert.equal(ownBudgetsApi.status, 403, 'non-admin token cannot read the token-budget API')
    const ownPut = await fetch(`${app.base}/api/token-budgets/${tokenA.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA.token}` },
      body: JSON.stringify({ period: 'day', limitTokens: 9_999_999, mode: 'report' }),
    })
    assert.equal(ownPut.status, 403, 'non-admin token cannot change a budget')
    const accessRes = await fetch(`${app.base}/api/access`, {
      headers: { Authorization: `Bearer ${tokenA.token}` },
    })
    assert.equal(accessRes.status, 200)
    const accessBody = (await accessRes.json()) as { tokens: Array<Record<string, unknown>> }
    for (const listedToken of accessBody.tokens) {
      assert.equal('budget' in listedToken, false, '/api/access must not expose budget config')
      assert.equal(JSON.stringify(listedToken).includes('limitTokens'), false, '/api/access must not expose budget fields')
    }

    const invalidBudget = await fetch(`${app.base}/api/token-budgets/${tokenB.id}`, {
      method: 'PUT', headers: adminHeaders,
      body: JSON.stringify({ period: 'day', limitTokens: 0 }),
    })
    assert.equal(invalidBudget.status, 400, 'invalid budget is rejected')
    const validBudget = await fetch(`${app.base}/api/token-budgets/${tokenB.id}`, {
      method: 'PUT', headers: adminHeaders,
      body: JSON.stringify({ period: 'week', limitTokens: 5000, mode: 'report' }),
    })
    assert.equal(validBudget.status, 200)
    const clearBudget = await fetch(`${app.base}/api/tokens/${tokenB.id}/budget`, {
      method: 'DELETE', headers: adminHeaders,
    })
    assert.equal(clearBudget.status, 200)
    const cleared = (await clearBudget.json()) as { budget: unknown }
    assert.equal(cleared.budget, null)

    // 7. A refused call is in the trace with a tokenRef (never a raw token), and
    //    the period counter is durable across a fresh store and an app restart.
    await app.stores.traces.waitForPending()
    const deniedEvents = await app.stores.traces.read({ sessionId: 'r210-a-2', limit: 10 })
    const deniedEvent = deniedEvents.find((event) => event.error === 'TOKEN_BUDGET_EXCEEDED')
    assert.ok(deniedEvent, 'budget refusal must be recorded in the trace')
    assert.equal(deniedEvent!.tokenId, tokenA.id)
    const deniedMeta = deniedEvent!.meta?.tokenBudget as Record<string, any>
    assert.equal(deniedMeta.result, 'denied')
    assert.equal(deniedMeta.tool, 'env_overview')
    assert.match(String(deniedMeta.tokenRef ?? ''), /^tok_[a-f0-9]+$/)
    assert.equal(JSON.stringify(deniedMeta).includes(tokenA.token), false, 'trace must not carry the raw token')

    const stateFile = join(home, 'token-budget-state.json')
    const rawState = JSON.parse(await readFile(stateFile, 'utf8')) as {
      counters: Record<string, { tokens: number; usd: number; calls: number; windowStart: string }>
    }
    assert.ok(rawState.counters[tokenA.id]?.tokens > 0, 'counter file holds token A usage')
    assert.equal(rawState.counters[tokenB.id], undefined, 'an unbudgeted token has no counter')
    const freshStore = new TokenBudgetStore(stateFile)
    const persisted = await freshStore.inspect(tokenA.id, {
      period: 'day', limitTokens: 1, limitUsd: 100, warningPct: 50, mode: 'enforce',
      inputUsdPerMTok: null, outputUsdPerMTok: null,
    })
    assert.equal(persisted.allowed, false, 'a fresh store reads the persisted exhausted counter')
    assert.equal(persisted.snapshot.remainingTokens, 0)
    assert.ok(persisted.snapshot.usedTokens > 0)

    const beforeRestart = rowA.snapshot.usedTokens as number
    await new Promise<void>((resolve) => app.httpServer.close(() => resolve()))
    await app.stopBackground().catch(() => undefined)
    app = await startApp()
    const afterRestart = await callTool(tokenA.token, 'profile=full&session=r210-a-restart', 'env_overview')
    assert.equal(afterRestart.status, 429, 'after restart the exhausted budget still refuses')
    assert.equal(afterRestart.result.structuredContent?.code, 'TOKEN_BUDGET_EXCEEDED')
    assert.ok(Number(afterRestart.retryAfter) >= 1)
    const costsAfterRestartRes = await fetch(`${app.base}/api/costs`, {
      headers: { Authorization: `Bearer ${adminToken.token}` },
    })
    assert.equal(costsAfterRestartRes.status, 200)
    const costsAfterRestart = (await costsAfterRestartRes.json()) as Record<string, any>
    const rowAfterRestart = (costsAfterRestart.tokenBudgets.items as Array<Record<string, any>>).find(
      (row) => row.tokenId === tokenA.id,
    )
    assert.equal(rowAfterRestart?.snapshot?.usedTokens, beforeRestart, 'usage survives an app restart')
  } finally {
    await new Promise<void>((resolve) => app.httpServer.close(() => resolve()))
    await app.stopBackground().catch(() => undefined)
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * R223 (G4): operator alerts, OTel usage metrics and the budget forecast.
 * Covers: one signed webhook delivery per threshold per period (HMAC verified,
 * no prompt/argument/secret), forecast in _meta, warning event and budget
 * status, SLO change aggregation once, OTel names/attributes without content,
 * admin-only read endpoints/resource and resource subscribe access.
 */
async function runOperatorAlertTests(): Promise<void> {
  const { createMcpAioApp } = await import('../server.js')
  const home = join('/tmp', `operator-alerts-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(join(home, 'workspace'), { recursive: true })
  const homeCfg = testConfig(home, {
    workspaceDir: join(home, 'workspace'),
    tokenBudgetStateFile: join(home, 'token-budget-state.json'),
  })
  const webhookEnvKeys = [
    'AGENT_ENV_EVENTS_WEBHOOK_ENABLED', 'AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP', 'AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE',
    'AGENT_ENV_EVENTS_WEBHOOK_POLL_MS', 'AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS', 'AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS',
    'AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS',
  ]
  interface Received { headers: Record<string, string>; body: string }
  const received: Received[] = []
  const receiver = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      const headers: Record<string, string> = {}
      for (const [key, value] of Object.entries(req.headers)) {
        headers[key.toLowerCase()] = Array.isArray(value) ? value.join(',') : String(value ?? '')
      }
      received.push({ headers, body })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{"ok":true}')
    })
  })
  await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', () => resolve()))
  const receiverAddress = receiver.address()
  if (!receiverAddress || typeof receiverAddress !== 'object') throw new Error('alert webhook receiver did not bind a port')
  const receiverBase = `http://127.0.0.1:${receiverAddress.port}`
  let app: Awaited<ReturnType<typeof createMcpAioApp>> & { httpServer: ReturnType<typeof import('node:http').createServer>; base: string } | null = null
  try {
    const created = await createMcpAioApp(homeCfg, { disableScheduler: true })
    const httpServer = created.app.listen(0, '127.0.0.1')
    await new Promise<void>((resolve, reject) => {
      httpServer.once('listening', () => resolve())
      httpServer.once('error', reject)
    })
    const address = httpServer.address()
    if (!address || typeof address !== 'object') throw new Error('operator alert app did not bind a port')
    app = { ...created, httpServer, base: `http://127.0.0.1:${address.port}` }
    const base = app.base
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'r223-alert-password' }),
    })
    assert.equal(claim.status, 201)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` }
    const mint = async (body: Record<string, unknown>) => {
      const res = await fetch(`${base}/api/tokens`, {
        method: 'POST', headers: adminHeaders, body: JSON.stringify(body),
      })
      const payload = (await res.json()) as { token?: string; record?: Record<string, any>; error?: string }
      assert.equal(res.status, 201, `token mint failed: ${payload.error ?? res.status}`)
      return { token: payload.token!, id: payload.record!.id as string, record: payload.record! }
    }
    const baseScopes = ['mcp:call', 'mcp:write', 'memory:read', 'memory:write', 'traces:read']
    const adminToken = await mint({ label: 'r223-admin', role: 'admin', scopes: ['mcp:call', 'mcp:write', 'traces:read', 'admin'] })
    const agentA = await mint({
      label: 'r223-agent-a', role: 'agent', scopes: baseScopes,
      budget: { period: 'day', limitTokens: 1, limitUsd: 100, warningPct: 50, mode: 'enforce' },
    })
    const agentB = await mint({ label: 'r223-agent-b', role: 'agent', scopes: baseScopes })
    const rpc = async (token: string, query: string, method: string, params: Record<string, unknown>) => {
      const name =
        method === 'resources/read' || method === 'resources/subscribe'
          ? String(params.uri ?? '')
          : method === 'tools/call' || method === 'events/poll' || method === 'events/subscribe'
            ? String(params.name ?? '')
            : ''
      const response = await fetch(`${base}/mcp?${query}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`, 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method,
          ...(name ? { 'Mcp-Name': name } : {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0', id: 1, method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': '2026-07-28',
              'io.modelcontextprotocol/clientInfo': { name: 'r223-alert-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const payload = responsePayload(response.headers.get('content-type') ?? '', await response.text())
      return {
        status: response.status,
        result: (payload.result ?? {}) as Record<string, any>,
        error: payload.error as Record<string, any> | undefined,
      }
    }
    const callTool = (token: string, query: string, name: string, args: Record<string, unknown> = {}) =>
      rpc(token, query, 'tools/call', { name, arguments: args })
    const verifySignature = (secret: string, headers: Record<string, string>, body: string): boolean => {
      const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
      const expected = `v1,${createHmac('sha256', key).update(`${headers['webhook-id']}.${headers['webhook-timestamp']}.${body}`).digest('base64')}`
      const actual = Buffer.from(headers['webhook-signature'] ?? '', 'utf8')
      const want = Buffer.from(expected, 'utf8')
      return actual.length === want.length && timingSafeEqual(actual, want)
    }
    const waitFor = async (predicate: (entry: Received) => boolean, timeoutMs = 5_000): Promise<Received> => {
      const started = Date.now()
      for (;;) {
        const found = received.find(predicate)
        if (found) return found
        if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for alert webhook: ${JSON.stringify(received.map((entry) => entry.body))}`)
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
    }
    for (const key of webhookEnvKeys) delete process.env[key]
    process.env.AGENT_ENV_EVENTS_ENABLED = '1'
    process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED = '1'
    process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP = '1'
    process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE = '1'
    process.env.AGENT_ENV_EVENTS_WEBHOOK_POLL_MS = '30'
    process.env.AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS = '30'
    process.env.AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS = '2'
    process.env.AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS = '500'
    const secrets: Record<string, string> = {}
    // Keep subscriptions alive through all four registrations and the SLO checks on busy CI hosts.
    // The delivery timeout is independent of the lifetime of a subscription.
    for (const name of ['budget.warning', 'budget.exceeded', 'slo.warning', 'slo.critical']) {
      const sub = await rpc(adminToken.token, 'profile=full', 'events/subscribe', {
        name, url: `${receiverBase}/alerts`, ttlMs: 300_000,
      })
      assert.equal(sub.error, undefined, `subscribe ${name}: ${JSON.stringify(sub.error)}`)
      assert.match(String(sub.result.secret ?? ''), /^whsec_/)
      secrets[name] = sub.result.secret as string
    }

    // 1. First call crosses warning and exceeded in one charge: one event and
    //    one signed webhook delivery per threshold, never a prompt or secret.
    const first = await callTool(agentA.token, 'profile=full&session=r223-a-1', 'env_overview')
    assert.equal(first.status, 200, JSON.stringify(first.error))
    const budgetMeta = first.result._meta?.tokenBudget as Record<string, any>
    assert.ok(budgetMeta?.forecast, 'budget status carries the forecast')
    assert.equal(budgetMeta.forecast.basis, 'current_rate')
    assert.equal(typeof budgetMeta.forecast.projectedExceeded, 'boolean')
    assert.equal(budgetMeta.state, 'stop')
    const atLimitForecast = buildTokenBudgetForecast({
      usedTokens: 100, usedUsd: 0, limitTokens: 200, limitUsd: null, remainingTokens: 100, remainingUsd: null,
      exceeded: false, calls: 1, windowStartMs: 1_000, windowEndMs: 2_000, nowMs: 1_500,
    })
    assert.equal(atLimitForecast.projectedTokens, 200)
    assert.equal(atLimitForecast.projectedExceeded, true, 'a projection that reaches the token limit counts as exceeded, like the snapshot')

    const warnDelivery = await waitFor((entry) => {
      try { return (JSON.parse(entry.body) as Record<string, any>).type === 'budget.warning' } catch { return false }
    })
    const overDelivery = await waitFor((entry) => {
      try { return (JSON.parse(entry.body) as Record<string, any>).type === 'budget.exceeded' } catch { return false }
    })
    const warnBody = JSON.parse(warnDelivery.body) as Record<string, any>
    const overBody = JSON.parse(overDelivery.body) as Record<string, any>
    assert.equal(verifySignature(secrets['budget.warning'], warnDelivery.headers, warnDelivery.body), true, 'budget.warning HMAC is valid')
    assert.equal(verifySignature(secrets['budget.exceeded'], overDelivery.headers, overDelivery.body), true, 'budget.exceeded HMAC is valid')
    for (const body of [warnBody, overBody]) {
      assert.match(String(body.data.tokenRef), /^tok_[0-9a-f]{8}$/)
      assert.equal(body.data.tokenRef, shortTokenLabel(agentA.id))
      assert.ok(body.data.forecast && body.data.forecast.basis === 'current_rate', 'alert event carries the forecast')
      const json = JSON.stringify(body)
      assert.equal(json.includes(agentA.token), false, 'event carries no raw token')
      assert.equal(json.includes(agentA.id), false, 'event carries no raw token id')
      for (const forbidden of ['arguments', 'prompt', 'content', 'secret']) {
        assert.equal(json.includes(`"${forbidden}"`) || json.includes(forbidden + '='), false, `event carries no ${forbidden}`)
      }
    }
    assert.equal(warnBody.type, 'budget.warning')
    assert.equal(overBody.type, 'budget.exceeded')

    // 2. A refused call does not duplicate alert events for the same window.
    const second = await callTool(agentA.token, 'profile=full&session=r223-a-2', 'env_overview')
    assert.equal(second.status, 429)
    await new Promise((resolve) => setTimeout(resolve, 250))
    const countDeliveries = (name: string): number =>
      received.filter((entry) => {
        try { return (JSON.parse(entry.body) as Record<string, any>).type === name } catch { return false }
      }).length
    assert.equal(countDeliveries('budget.warning'), 1, 'budget.warning is delivered once per threshold per period')
    assert.equal(countDeliveries('budget.exceeded'), 1, 'budget.exceeded is delivered once per threshold per period')
    const alertEvents = await app.stores.events.list({
      access: { operator: true }, since: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(), limit: 50,
      filter: (event) => event.name === 'budget.warning' || event.name === 'budget.exceeded',
    })
    const warnStored = alertEvents.events.filter((event) => event.name === 'budget.warning')
    const overStored = alertEvents.events.filter((event) => event.name === 'budget.exceeded')
    assert.equal(warnStored.length, 1)
    assert.equal(overStored.length, 1)
    assert.equal(warnStored[0]!.ownerId, agentA.id, 'budget event is owned by the token')
    assert.equal(overStored[0]!.ownerId, agentA.id)

    // 3. Admin-only read: /api/operator-alerts and the resource return forecast
    //    and alerts; a non-admin token is refused both.
    const forbidden = await fetch(`${base}/api/operator-alerts`, {
      headers: { Authorization: `Bearer ${agentB.token}` },
    })
    assert.equal(forbidden.status, 403, '/api/operator-alerts is admin-only')
    const allowed = await fetch(`${base}/api/operator-alerts`, {
      headers: { Authorization: `Bearer ${adminToken.token}` },
    })
    assert.equal(allowed.status, 200)
    const allowedBody = (await allowed.json()) as Record<string, any>
    const rowA = (allowedBody.tokenBudgets.items as Array<Record<string, any>>).find((row) => row.tokenId === agentA.id)
    assert.ok(rowA?.snapshot?.forecast, '/api/operator-alerts includes the forecast')
    assert.equal(rowA!.snapshot.forecast.basis, 'current_rate')
    assert.ok((allowedBody.alerts as Array<Record<string, any>>).some((event) => event.name === 'budget.warning'))
    assert.ok((allowedBody.alerts as Array<Record<string, any>>).some((event) => event.name === 'budget.exceeded'))
    const operatorSession = await fetch(`${base}/api/operator-alerts`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    })
    assert.equal(operatorSession.status, 200)

    const agentRead = await rpc(agentB.token, 'profile=full', 'resources/read', { uri: 'agentenv://alerts' })
    assert.ok(agentRead.error, 'non-admin cannot read agentenv://alerts')
    const adminRead = await rpc(adminToken.token, 'profile=full', 'resources/read', { uri: 'agentenv://alerts' })
    assert.equal(adminRead.error, undefined, JSON.stringify(adminRead.error))
    const resourceText = String((adminRead.result.contents as Array<{ text?: string }>)[0]?.text ?? '')
    const resourceJson = JSON.parse(resourceText) as Record<string, any>
    assert.ok((resourceJson.alerts as Array<Record<string, any>>).some((event) => event.name === 'budget.exceeded'))
    const resourceRow = (resourceJson.tokenBudgets as Array<Record<string, any>>).find((row) => row.tokenRef === warnBody.data.tokenRef)
    assert.ok(resourceRow?.snapshot?.forecast, 'agentenv://alerts includes the budget forecast')
    assert.equal(resourceText.includes(agentA.token), false, 'alerts resource carries no raw token')
    assert.equal(resourceText.includes(agentA.id), false, 'alerts resource carries no raw token id')

    // 4. SLO alerts: aggregate changes into one event, worst severity first,
    //    no duplicate on identical re-evaluation.
    resetOtelMetrics()
    const sloStateFile = join(home, 'slo-alert-state.json')
    const reportWith = (alerts: Array<Record<string, unknown>>) => ({ windows: [{ days: 7, alerts }] }) as any
    const warningAlert = { code: 'SLO_TTFS_WARNING', metric: 'ttfs', severity: 'warning', observed: 10, target: 8, message: 'slow' }
    const criticalAlert = { code: 'SLO_TTFS_CRITICAL', metric: 'ttfs', severity: 'critical', observed: 20, target: 15, message: 'very slow' }
    const sloWarn = await evaluateSloAlertChanges({ report: reportWith([warningAlert]), stateFile: sloStateFile, events: app.stores.events })
    assert.equal(sloWarn.emitted?.name, 'slo.warning')
    assert.equal(sloWarn.emitted?.ownerId, null, 'SLO events are shared operator events')
    assert.equal(sloWarn.emitted?.data.changed, 1)
    assert.deepEqual(sloWarn.emitted?.data.codes, ['SLO_TTFS_WARNING'])
    const sloRepeat = await evaluateSloAlertChanges({ report: reportWith([warningAlert]), stateFile: sloStateFile, events: app.stores.events })
    assert.equal(sloRepeat.emitted, null, 'an unchanged SLO evaluation emits nothing')
    const sloCrit = await evaluateSloAlertChanges({ report: reportWith([criticalAlert]), stateFile: sloStateFile, events: app.stores.events })
    assert.equal(sloCrit.emitted?.name, 'slo.critical', 'severity escalation emits slo.critical')
    assert.equal(sloCrit.emitted?.data.changed, 1)
    assert.deepEqual(sloCrit.emitted?.data.codes, ['SLO_TTFS_CRITICAL'])
    assert.equal(sloCrit.emitted?.data.previousSeverity, undefined)
    const sloResolved = await evaluateSloAlertChanges({ report: reportWith([]), stateFile: sloStateFile, events: app.stores.events })
    assert.equal(sloResolved.emitted?.name, 'slo.warning', 'resolution is a warning change')
    assert.equal(sloResolved.emitted?.data.changed, 1)
    const sloJson = JSON.stringify(sloCrit.emitted)
    assert.equal(sloJson.includes('very slow'), false, 'SLO event carries codes and values, not free text')

    // 5. OTel: token and cost counters plus budget gauge, attributes without
    //    content; duration stays metrics[0] and no extra request when disabled.
    resetOtelMetrics()
    const otelConfig = { enabled: true, endpoint: 'http://127.0.0.1:9/otlp', serviceName: 'r223-test' } as any
    const spanInput = {
      traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), tool: 'env_overview',
      startedAtMs: 1_000, endedAtMs: 1_050, durationMs: 50, status: 'ok' as const,
      outputBytes: 10, outputChars: 10, sessionId: 's1', agent: 'a1',
      profile: 'gateway', tokenLabel: 'tok_abcdef12',
      usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150, costUsd: 0.0012, measured: true },
    }
    const otelSpanPayload = buildOtelPayload(spanInput, otelConfig) as Record<string, any>
    const otelPayload = buildOtelMetricsPayload(spanInput, otelConfig) as Record<string, any>
    const otelMetrics = otelPayload.resourceMetrics[0].scopeMetrics[0].metrics as Array<Record<string, any>>
    assert.equal(otelMetrics[0].name, 'mcp.server.operation.duration', 'duration stays the first metric')
    const tokensMetric = otelMetrics.find((metric) => metric.name === 'mcp.tokens.used')
    const costMetric = otelMetrics.find((metric) => metric.name === 'mcp.cost.usd')
    assert.ok(tokensMetric && costMetric, 'token and cost counters are exported')
    const tokenPoint = tokensMetric!.sum.dataPoints[0] as Record<string, any>
    const tokenAttrs = Object.fromEntries((tokenPoint.attributes as Array<{ key: string; value: Record<string, any> }>).map((a) => [a.key, a.value.stringValue]))
    assert.deepEqual(tokenAttrs, { 'gen_ai.tool.name': 'env_overview', 'mcp.profile': 'gateway', 'token.label': 'tok_abcdef12' })
    assert.equal(tokenPoint.asInt, '150')
    assert.equal(String((costMetric!.sum.dataPoints[0] as Record<string, any>).asDouble), '0.0012')
    const spanAttrs = (otelSpanPayload.resourceSpans[0].scopeSpans[0].spans[0].attributes as Array<{ key: string; value: Record<string, any> }>)
    assert.ok(spanAttrs.some((a) => a.key === 'gen_ai.usage.input_tokens' && a.value.intValue === '120'))
    assert.ok(spanAttrs.some((a) => a.key === 'gen_ai.usage.output_tokens' && a.value.intValue === '30'))
    assert.ok(spanAttrs.some((a) => a.key === 'mcp.cost.usd_estimated' && a.value.doubleValue === 0.0012))
    assert.ok(spanAttrs.some((a) => a.key === 'token.label' && a.value.stringValue === 'tok_abcdef12'))
    const otelJson = JSON.stringify(otelPayload)
    assert.equal(otelJson.includes('PROMPT_SECRET'), false)
    const gaugePayload = buildOtelBudgetMetricsPayload({
      state: 'warning', period: 'day', usedPct: 42.5, profile: 'gateway', tokenLabel: 'tok_abcdef12',
    }, otelConfig) as Record<string, any>
    const gauge = gaugePayload.resourceMetrics[0].scopeMetrics[0].metrics[0] as Record<string, any>
    assert.equal(gauge.name, 'mcp.budget.state')
    assert.equal(gauge.gauge.dataPoints[0].asDouble, 42.5)
    const gaugeAttrs = Object.fromEntries((gauge.gauge.dataPoints[0].attributes as Array<{ key: string; value: Record<string, any> }>).map((a) => [a.key, a.value.stringValue]))
    assert.deepEqual(gaugeAttrs, { 'budget.state': 'warning', 'budget.period': 'day', 'mcp.profile': 'gateway', 'token.label': 'tok_abcdef12' })

    // 6. R230 (R31 T21): Prometheus /metrics — admin-only, text format 0.0.4,
    //    names/labels map to OTel, no arguments, prompts or secrets.
    resetPrometheusMetrics()
    const unauthenticated = await fetch(`${base}/metrics`)
    assert.equal(unauthenticated.status, 401, '/metrics requires authentication')
    const nonAdminScrape = await fetch(`${base}/metrics`, {
      headers: { Authorization: `Bearer ${agentB.token}` },
    })
    assert.equal(nonAdminScrape.status, 403, '/metrics requires the admin scope')
    // A real tool call with a secret-like argument value; the value must never appear.
    const metricsCall = await callTool(agentB.token, 'profile=full&session=r230-metrics-1', 'memory_set', {
      key: 'r230/metrics-key', value: 'SECRET_ARG_VALUE_R230',
    })
    assert.equal(metricsCall.status, 200, JSON.stringify(metricsCall.error))
    recordPrometheusToolCall({
      tool: 'evil"tool\nx{leak="prompt"}', profile: 'full', status: 'error', durationMs: 12, tokens: 5, costUsd: 0.00001,
    })
    recordPrometheusToolCall({ tool: 'r239\ncollide', profile: 'full', status: 'ok', durationMs: 1 })
    recordPrometheusToolCall({ tool: 'r239 collide', profile: 'full', status: 'ok', durationMs: 1 })
    const scrape = await fetch(`${base}/metrics`, {
      headers: { Authorization: `Bearer ${adminToken.token}` },
    })
    assert.equal(scrape.status, 200)
    assert.equal(scrape.headers.get('content-type'), 'text/plain; version=0.0.4; charset=utf-8')
    const scrapeText = await scrape.text()
    const operatorScrape = await fetch(`${base}/metrics`, { headers: { Authorization: `Bearer ${sessionToken}` } })
    assert.equal(operatorScrape.status, 200, 'operator session can scrape /metrics')
    await operatorScrape.text()
    // Format: every sample is one valid line, every family has HELP and TYPE,
    // the histogram has all OTel buckets plus +Inf, sum and count.
    assert.ok(scrapeText.endsWith('\n'), 'Prometheus output ends with a newline')
    const parsedSamples: Array<{ name: string; labels: Record<string, string>; value: number }> = []
    const types = new Map<string, string>()
    const helps = new Set<string>()
    for (const line of scrapeText.split('\n').slice(0, -1)) {
      if (line.startsWith('# HELP ')) { helps.add(line.split(' ')[2]!); continue }
      if (line.startsWith('# TYPE ')) {
        const [, , name, type] = line.split(' ')
        types.set(name!, type!)
        continue
      }
      assert.ok(!line.startsWith('#'), `unexpected comment line: ${line}`)
      const match = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{(?:"(?:[^"\\]|\\.)*"|[^}])*\})? (-?[0-9]+(?:\.[0-9]+)?(?:e[+-]?[0-9]+)?)$/.exec(line)
      assert.ok(match, `invalid Prometheus sample line: ${line}`)
      const labelText = match![2] ?? ''
      const labelMap: Record<string, string> = {}
      if (labelText) {
        for (const pair of labelText.slice(1, -1).split(',')) {
          const pairMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"$/.exec(pair)
          assert.ok(pairMatch, `invalid Prometheus label: ${pair}`)
          labelMap[pairMatch![1]!] = pairMatch![2]!.replace(/\\"/g, '"').replace(/\\\\/g, '\\')
        }
      }
      parsedSamples.push({ name: match![1]!, labels: labelMap, value: Number(match![3]) })
    }
    for (const family of [
      'mcp_server_calls_total', 'mcp_server_errors_total', 'mcp_server_operation_duration_seconds',
      'mcp_tokens_used_total', 'mcp_cost_usd_total', 'mcp_budget_state',
    ]) {
      assert.ok(helps.has(family), `${family} has HELP`)
      assert.ok(types.has(family), `${family} has TYPE`)
    }
    assert.equal(types.get('mcp_server_calls_total'), 'counter')
    assert.equal(types.get('mcp_server_errors_total'), 'counter')
    assert.equal(types.get('mcp_server_operation_duration_seconds'), 'histogram')
    assert.equal(types.get('mcp_tokens_used_total'), 'counter')
    assert.equal(types.get('mcp_cost_usd_total'), 'counter')
    assert.equal(types.get('mcp_budget_state'), 'gauge')
    const findSample = (name: string, wanted: Record<string, string>) =>
      parsedSamples.find((sample) => sample.name === name && Object.entries(wanted).every(([key, value]) => sample.labels[key] === value))
    const okCalls = findSample('mcp_server_calls_total', { profile: 'full', tool_group: 'memory', tool_name: 'memory_set', status: 'ok' })
    assert.ok(okCalls && okCalls.value >= 1, 'real memory_set call is counted with catalog group and profile')
    const errorCalls = findSample('mcp_server_calls_total', { profile: 'full', tool_name: 'evil"tool x{leak="prompt"}', status: 'error' })
    assert.ok(errorCalls && errorCalls.value === 1, 'error series is counted; quotes and newlines are escaped')
    const collided = parsedSamples.filter((sample) => sample.name === 'mcp_server_calls_total' && sample.labels.tool_name === 'r239 collide' && sample.labels.profile === 'full' && sample.labels.status === 'ok')
    assert.equal(collided.length, 1, 'normalized control characters keep one Prometheus series per label set')
    assert.equal(collided[0]!.value, 2, 'names that differ only by newline merge into one series')
    const durationCount = findSample('mcp_server_operation_duration_seconds_count', { profile: 'full', tool_group: 'memory', tool_name: 'memory_set', status: 'ok' })
    assert.equal(durationCount?.value, okCalls!.value, 'histogram count matches call counter')
    for (const bound of [...OTEL_DURATION_BUCKETS.map(String), '+Inf']) {
      const bucket = findSample('mcp_server_operation_duration_seconds_bucket', { profile: 'full', tool_group: 'memory', tool_name: 'memory_set', status: 'ok', le: bound })
      assert.ok(bucket, `histogram has le="${bound}" bucket`)
    }
    const infBucket = findSample('mcp_server_operation_duration_seconds_bucket', { profile: 'full', tool_group: 'memory', tool_name: 'memory_set', status: 'ok', le: '+Inf' })
    assert.equal(infBucket?.value, durationCount?.value, '+Inf bucket equals count')
    const durationSum = findSample('mcp_server_operation_duration_seconds_sum', { profile: 'full', tool_group: 'memory', tool_name: 'memory_set', status: 'ok' })
    assert.ok(durationSum && durationSum.value >= 0, 'histogram sum is present')
    const tokensSample = findSample('mcp_tokens_used_total', { profile: 'full', tool_group: 'memory', tool_name: 'memory_set' })
    assert.ok(tokensSample && tokensSample.value > 0, 'token counter is present')
    const costSample = findSample('mcp_cost_usd_total', { profile: 'full', tool_group: 'memory', tool_name: 'memory_set' })
    assert.ok(costSample && costSample.value > 0, 'estimated USD cost is present')
    const budgetSample = findSample('mcp_budget_state', {
      budget_state: 'stop', budget_period: 'day', token_label: shortTokenLabel(agentA.id),
    })
    assert.ok(budgetSample && budgetSample.value > 0, 'budget gauge exposes state and used percent')
    assert.equal(scrapeText.includes('SECRET_ARG_VALUE_R230'), false, 'no argument value in /metrics')
    assert.equal(scrapeText.includes('r230/metrics-key'), false, 'no argument key in /metrics')
    assert.equal(scrapeText.includes(agentA.token), false, 'no raw token in /metrics')
    assert.equal(scrapeText.includes(agentA.id), false, 'no raw token id in /metrics')
    assert.equal(scrapeText.includes(agentB.token), false, 'no raw agent token in /metrics')

    // 7. R230/T23: budget alert markers fire once per threshold per period and
    //    reset when the budget window rolls.
    const { TokenBudgetStore } = await import('../agent-env-mcp-server/src/store/token-budgets.js')
    const windowStore = new TokenBudgetStore(join(home, 'r230-window-budget-state.json'))
    const windowConfig = {
      period: 'day' as const, limitTokens: 100, limitUsd: null, warningPct: 50, mode: 'enforce' as const,
      inputUsdPerMTok: null, outputUsdPerMTok: null,
    }
    const dayStart = Date.UTC(2026, 11, 18, 10, 0, 0)
    const warnCharge = await windowStore.chargeWithAlerts('tok-r230-window', windowConfig, { tokens: 60 }, dayStart)
    assert.equal(warnCharge.alerts.warning, true, 'warning fires when crossing the threshold')
    assert.equal(warnCharge.alerts.exceeded, false)
    const repeatCharge = await windowStore.chargeWithAlerts('tok-r230-window', windowConfig, { tokens: 10 }, dayStart + 1_000)
    assert.deepEqual(repeatCharge.alerts, { warning: false, exceeded: false }, 'same threshold does not repeat in one period')
    const overCharge = await windowStore.chargeWithAlerts('tok-r230-window', windowConfig, { tokens: 40 }, dayStart + 2_000)
    assert.deepEqual(overCharge.alerts, { warning: false, exceeded: true }, 'exceeded fires once when the limit is crossed')
    const overRepeat = await windowStore.chargeWithAlerts('tok-r230-window', windowConfig, { tokens: 5 }, dayStart + 3_000)
    assert.deepEqual(overRepeat.alerts, { warning: false, exceeded: false }, 'exceeded does not repeat in one period')
    const nextPeriod = await windowStore.chargeWithAlerts('tok-r230-window', windowConfig, { tokens: 60 }, dayStart + 24 * 60 * 60 * 1000)
    assert.equal(nextPeriod.alerts.warning, true, 'the next budget period starts with clean alert markers')
  } finally {
    for (const key of webhookEnvKeys) delete process.env[key]
    await new Promise<void>((resolve) => receiver.close(() => resolve()))
    if (app) {
      await new Promise<void>((resolve) => app!.httpServer.close(() => resolve()))
      await app.stopBackground().catch(() => undefined)
    }
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
