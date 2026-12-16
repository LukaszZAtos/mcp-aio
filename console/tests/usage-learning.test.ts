/**
 * R54 usage learning suite: local counters, search outcome tracking, decay,
 * TTL, byte cap, off switch, ranking bonus, gateway auto-pinning, the
 * read-only usage_learning_report tool and GET /api/usage-learning.
 *
 * Run from console/:
 *   npx tsx tests/usage-learning.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { UsageLearningStore, type UsageLearningSettings } from '../agent-env-mcp-server/src/store/usage-learning.js'
import { createUnifiedStores } from '../agent-env-mcp-server/src/runtime.js'
import { searchToolCatalog, usageQueryClass, type SearchableTool } from '../agent-env-mcp-server/src/tools/tool-search.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'

function homeConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: consoleRoot,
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
    usageLearning: true,
    usageRanking: true,
    usageLearningFile: join(home, 'usage-learning.json'),
  }
}

function baseSettings(overrides: Partial<UsageLearningSettings> = {}): UsageLearningSettings {
  return {
    enabled: true,
    ranking: true,
    rankingWeight: 4,
    decayHalfLifeMs: 7 * 24 * 3600_000,
    ttlMs: 30 * 24 * 3600_000,
    maxBytes: 262_144,
    pinLimit: 5,
    ...overrides,
  }
}

function payloadOf(contentType: string, text: string): Record<string, unknown> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, unknown>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, unknown>
}

async function testStore(): Promise<void> {
  const dir = join('/tmp', `usage-learning-store-${Date.now()}`)
  await mkdir(dir, { recursive: true })
  let now = Date.parse('2026-12-16T12:00:00.000Z')
  const store = new UsageLearningStore(join(dir, 'usage-learning.json'), baseSettings(), { now: () => now })
  await store.init()
  const cls = usageQueryClass('save a memory note')

  // Outcomes: top-1, top-3, later, none.
  store.recordSearch({ query: 'save a memory note', classKey: cls, matches: ['memory_set', 'memory_get', 'memory_search'] })
  store.recordToolCall({ tool: 'memory_set', resultTokens: 120 })
  assert.equal(store.report().totals.top1, 1, 'chosen top-1 result must be recorded as top1')
  store.recordSearch({ query: 'save a memory note', classKey: cls, matches: ['memory_set', 'memory_get', 'memory_search'] })
  store.recordToolCall({ tool: 'memory_get', resultTokens: 30 })
  assert.equal(store.report().totals.top3, 1, 'chosen second result must be recorded as top3')
  store.recordSearch({ query: 'save a memory note', classKey: cls, matches: ['memory_set', 'memory_get', 'memory_search'] })
  store.recordToolCall({ tool: 'memory_delete', resultTokens: 10 })
  assert.equal(store.report().totals.none, 1, 'unrelated call must close the search as none')
  // A new search supersedes an unresolved earlier one.
  store.recordSearch({ query: 'remember a note', classKey: cls, matches: ['memory_set', 'memory_get', 'memory_search'] })
  store.recordSearch({ query: 'remember a note', classKey: cls, matches: ['memory_set', 'memory_get'] })
  store.recordToolCall({ tool: 'memory_get', resultTokens: 20 })
  assert.equal(store.report().totals.none, 2, 'superseded search must close as none')
  // Tool stats.
  const usage = store.report().usage.find((item) => item.tool === 'memory_set')
  assert.ok(usage && usage.calls === 1 && usage.resultTokens === 120 && usage.lastUsed, 'per-tool counters must be stored')
  assert.equal(usage?.avgResultTokens, 120)

  // Ranking: picked tool gets a bonus, rejected rival gets a penalty.
  const provider = store.rankingProvider({ pin: true })
  assert.ok(provider, 'ranking provider must exist when enabled')
  const boostGet = provider!.boost('memory_get', cls)
  const boostSet = provider!.boost('memory_set', cls)
  assert.ok(boostGet > 0, `picked tool must have a positive boost, got ${boostGet}`)
  assert.ok(boostSet < 0, `rejected tool must have a negative boost, got ${boostSet}`)
  assert.ok(provider!.pinned.includes('memory_get'), 'most used tool must be pinned')

  // Decay: weight halves after one half-life.
  const weightNow = store.report().usage.find((item) => item.tool === 'memory_set')!.weight
  now += 7 * 24 * 3600_000
  const weightLater = store.report().usage.find((item) => item.tool === 'memory_set')!.weight
  assert.ok(Math.abs(weightLater - weightNow / 2) < 0.05, `weight should halve after one half-life: ${weightNow} -> ${weightLater}`)

  // TTL: after 31 days everything expires.
  now += 31 * 24 * 3600_000
  assert.equal(store.report().totals.calls, 0, 'entries past TTL must disappear from the report')
  assert.equal(store.report().totals.queries, 0)

  // Atomic write and reload.
  now = Date.parse('2026-12-16T12:00:00.000Z')
  store.recordSearch({ query: 'list memory notes', classKey: usageQueryClass('list memory notes'), matches: ['memory_list'] })
  store.recordToolCall({ tool: 'memory_list', resultTokens: 40 })
  store.recordSearch({ query: 'cos nieznanego w katalogu', classKey: usageQueryClass('cos nieznanego w katalogu'), matches: [] })
  await store.flush()
  const file = join(dir, 'usage-learning.json')
  const raw = await readFile(file, 'utf8')
  assert.equal(JSON.parse(raw).version, 1, 'file must be valid JSON')
  const leftovers = (await readdir(dir)).filter((name) => name.startsWith('.tmp-'))
  assert.deepEqual(leftovers, [], 'atomic write must not leave temp files')
  const reloaded = new UsageLearningStore(file, baseSettings(), { now: () => now })
  await reloaded.init()
  const report = reloaded.report({ catalogTools: ['memory_list', 'memory_get', 'memory_set', 'tool_search'] })
  assert.ok(report.totals.calls >= 1 && report.totals.queries >= 1, 'reloaded store must keep counters')
  assert.equal(report.zeroHitQueries.length, 1, 'zero-hit query must be reported')
  assert.deepEqual(report.neverUsedTools, ['memory_get', 'memory_set'], 'never-used tools exclude used ones and meta tools')

  // Size cap.
  const capStore = new UsageLearningStore(join(dir, 'capped.json'), baseSettings({ maxBytes: 4096 }), { now: () => now })
  await capStore.init()
  for (let i = 0; i < 500; i += 1) {
    capStore.recordToolCall({ tool: `tool_${i}`, resultTokens: i, isError: i % 7 === 0 })
  }
  await capStore.flush()
  const cappedSize = Buffer.byteLength(await readFile(join(dir, 'capped.json'), 'utf8'), 'utf8')
  assert.ok(cappedSize <= 4096, `file must stay under the byte cap, got ${cappedSize}`)

  // Off switch.
  const disabled = new UsageLearningStore(join(dir, 'disabled.json'), baseSettings({ enabled: false }), { now: () => now })
  await disabled.init()
  disabled.recordSearch({ query: 'save a memory note', classKey: cls, matches: ['memory_set'] })
  disabled.recordToolCall({ tool: 'memory_set', resultTokens: 100 })
  assert.equal(disabled.report().totals.calls, 0, 'disabled store must not count calls')
  assert.equal(disabled.rankingProvider(), null, 'disabled store must not rank')
  await disabled.flush()
  const disabledFiles = (await readdir(dir)).filter((name) => name === 'disabled.json')
  assert.deepEqual(disabledFiles, [], 'disabled store must not write a file')

  // Ranking off keeps counters but returns no provider.
  const rankingOff = new UsageLearningStore(join(dir, 'ranking-off.json'), baseSettings({ ranking: false }), { now: () => now })
  await rankingOff.init()
  rankingOff.recordToolCall({ tool: 'memory_set', resultTokens: 5 })
  assert.equal(rankingOff.report().totals.calls, 1, 'ranking off must still count calls')
  assert.equal(rankingOff.rankingProvider(), null, 'ranking off must not rank')
  await rm(dir, { recursive: true, force: true })
  console.log('PASS store counters, outcomes, decay, TTL, byte cap and off switch')
}

async function testPinnedRanking(): Promise<void> {
  const entries: SearchableTool[] = [
    { name: 'alpha_read', title: 'Read alpha report', description: 'Read the alpha report file', group: 'test', source: 'builtin' },
    { name: 'beta_read', title: 'Read alpha report', description: 'Read the alpha report file', group: 'test', source: 'builtin' },
    { name: 'gamma_read', title: 'Read alpha report', description: 'Read the alpha report file', group: 'test', source: 'builtin' },
  ]
  const baseline = searchToolCatalog(entries, { query: 'read report', limit: 8 }).matches.map((m) => m.name)
  assert.equal(baseline[0], 'beta_read', 'baseline tie-break is stable')
  const pinned = searchToolCatalog(entries, {
    query: 'read report',
    limit: 8,
    usage: { boost: () => 0, pinned: ['gamma_read'] },
  }).matches.map((m) => m.name)
  assert.equal(pinned[0], 'gamma_read', 'a pinned strong match goes to the front')
  const withBoost = searchToolCatalog(entries, {
    query: 'read report',
    limit: 8,
    usage: { boost: (name) => (name === 'beta_read' ? 10 : 0), pinned: [] },
  }).matches.map((m) => m.name)
  assert.equal(withBoost[0], 'beta_read', 'a small learned bonus can lift a matching tool')
  console.log('PASS pinned ordering and usage boost in searchToolCatalog')
}

async function testServerWiring(): Promise<void> {
  // Off switch through createUnifiedStores.
  const disabledHome = join('/tmp', `usage-learning-disabled-${Date.now()}`)
  await mkdir(disabledHome, { recursive: true })
  const disabledStores = await createUnifiedStores({ ...homeConfig(disabledHome), usageLearning: false })
  disabledStores.usageLearning.recordToolCall({ tool: 'memory_list', resultTokens: 50 })
  assert.equal(disabledStores.usageLearning.report().totals.calls, 0, 'config usageLearning=false must disable counting')
  await disabledStores.usageLearning.flush()
  await rm(disabledHome, { recursive: true, force: true })

  const home = join('/tmp', `usage-learning-http-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(homeConfig(home), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'usage-learning-password' }),
    })
    assert.equal(claim.status, 201)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'usage-learning-test',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read'],
      }),
    })
    const { token } = (await minted.json()) as { token?: string }
    assert.ok(token, 'token mint failed')

    const rpc = async (profile: string, method: string, params: Record<string, unknown> = {}, toolName?: string, headers: Record<string, string> = {}) => {
      const response = await fetch(`${base}/mcp?profile=${profile}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': method,
          ...(toolName ? { 'Mcp-Name': toolName } : {}),
          ...headers,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'usage-learning-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const text = await response.text()
      return { status: response.status, payload: payloadOf(response.headers.get('content-type') ?? '', text) }
    }
    const call = async (profile: string, name: string, args: Record<string, unknown>) => {
      const headers: Record<string, string> = {}
      if (typeof args.tool === 'string') headers['Mcp-Param-Tool'] = args.tool
      const response = await rpc(profile, 'tools/call', { name, arguments: args }, name, headers)
      assert.equal(response.status, 200, `${name} must answer HTTP 200`)
      const result = (response.payload.result ?? {}) as { isError?: boolean; content?: Array<{ type?: string; text?: string }> }
      const text = (result.content ?? []).map((item) => (item?.type === 'text' ? item.text ?? '' : '')).join('\n')
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        json = {}
      }
      return { isError: Boolean(result.isError), text, json }
    }

    const gatewayList = await rpc('gateway', 'tools/list')
    const gatewayNames = ((gatewayList.payload.result ?? {}) as { tools?: Array<{ name: string }> }).tools ?? []
    assert.deepEqual(gatewayNames.map((tool) => tool.name).sort(), ['code_mode_exec', 'tool_describe', 'tool_dispatch', 'tool_search'], 'gateway list must stay 4 tools')

    const fullList = await rpc('full', 'tools/list')
    const fullTools = ((fullList.payload.result ?? {}) as { tools?: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }> }).tools ?? []
    const reportTool = fullTools.find((tool) => tool.name === 'usage_learning_report')
    assert.ok(reportTool, 'usage_learning_report must be in the full catalogue')
    assert.equal(reportTool?.annotations?.readOnlyHint, true, 'usage_learning_report must be read-only')

    const search = await call('gateway', 'tool_search', { query: 'save a memory note', limit: 8 })
    assert.equal(search.isError, false)
    assert.ok(search.json.matches?.length > 0, 'tool_search must return matches')
    const dispatch = await call('gateway', 'tool_dispatch', { tool: 'memory_set', args: { key: 'r54/test', value: 'learned' } })
    assert.equal(dispatch.isError, false, `memory_set through tool_dispatch failed: ${dispatch.text}`)

    const report = await call('full', 'usage_learning_report', { limit: 10 })
    assert.equal(report.isError, false, `usage_learning_report failed: ${report.text}`)
    assert.ok(report.json.totals.queries >= 1, 'search query must be counted')
    assert.ok(report.json.totals.top1 + report.json.totals.top3 + report.json.totals.later >= 1, 'search must be resolved by the dispatched call')
    const memorySet = report.json.usage.find((item: { tool: string }) => item.tool === 'memory_set')
    assert.ok(memorySet && memorySet.calls >= 1 && memorySet.lastUsed, 'memory_set usage must be recorded')
    assert.ok(memorySet.resultTokens > 0, 'result tokens must be recorded')
    assert.ok(Array.isArray(report.json.neverUsedTools) && report.json.neverUsedTools.includes('memory_get'), 'never-used tools must list memory_get')
    assert.ok(!report.json.neverUsedTools.includes('tool_search'), 'gateway meta tools are not listed as never-used')
    assert.ok(report.json.topTokenTools.length > 0, 'report must rank tools by result tokens')

    const api = await fetch(`${base}/api/usage-learning?limit=5`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(api.status, 200, 'GET /api/usage-learning must answer 200')
    const apiBody = (await api.json()) as Record<string, any>
    assert.equal(apiBody.ok, true)
    assert.ok(apiBody.totals.queries >= 1, 'API report must expose the same counters')
    assert.ok(apiBody.topTokenTools.length > 0, 'API report must expose expensive tools')

    // The atomic write lands shortly after the calls (debounced).
    await new Promise((resolve) => setTimeout(resolve, 250))
    const saved = JSON.parse(await readFile(join(home, 'usage-learning.json'), 'utf8')) as { version: number; tools: Record<string, unknown> }
    assert.equal(saved.version, 1)
    assert.ok(saved.tools.memory_set, 'usage file must persist in AGENT_ENV_HOME')
    console.log('PASS HTTP report tool, API endpoint, gateway list and file persistence')
  } finally {
    server.close()
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
    await stopBackground()
    await rm(home, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  await testStore()
  await testPinnedRanking()
  await testServerWiring()
  console.log('ALL USAGE LEARNING TESTS PASSED')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
