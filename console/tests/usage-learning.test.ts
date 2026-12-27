/**
 * R54 usage learning suite: local counters, search outcome tracking, decay,
 * TTL, byte cap, off switch, ranking bonus, gateway auto-pinning, the
 * read-only usage_learning_report tool and GET /api/usage-learning.
 *
 * Run from console/:
 *   npx tsx tests/usage-learning.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { canLearnSearch, isCheckedSearch, withCheckedSearch } from '../agent-env-mcp-server/src/lib/search-learning.js'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { summarizeLiveUsage } from '../src/lib/usage-learning.js'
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

async function tempDir(label: string): Promise<string> {
  return await mkdtemp(join(tmpdir(), `usage-learning-${label}-`))
}

// Store timers and concurrent test processes can race a plain recursive rm.
// Close the stores first, and retry a transient ENOTEMPTY/EBUSY from cleanup.
async function removeDir(dir: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true })
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt < 5 && (code === 'ENOTEMPTY' || code === 'EBUSY' || code === 'EPERM')) {
        await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)))
        continue
      }
      throw error
    }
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

async function testLiveSearchMetrics(): Promise<void> {
  const dir = await tempDir('live-search')
  const store = new UsageLearningStore(join(dir, 'usage-learning.json'), baseSettings())
  await store.init()
  try {
    const summary = () => {
      const report = store.report({ limit: 1 })
      return summarizeLiveUsage({ ...report, queryClasses: [], recentQueries: [] })
    }
    const search = { query: 'find notes', classKey: 'memory', matches: ['memory_get', 'memory_list'] }
    store.recordSearch(search)
    store.recordToolCall({ tool: 'tool_search', resultTokens: 120 })
    assert.equal(summary().totalQueries, 1)
    assert.equal(summary().missedTop1Queries, 0, 'a pending choice is not a miss')
    store.recordToolCall({ tool: 'memory_list', resultTokens: 10 })
    store.recordToolCall({ tool: 'memory_list', resultTokens: 10 })
    assert.equal(summary().topTools[0]?.tool, 'memory_list')
    assert.equal(summary().wastedTokensEstimate, 120, 'use token ranking when call ranking omits search')
    store.recordSearch({ ...search, matches: [] })
    assert.equal(summary().missedTop1Queries, 2, 'empty results cannot lead to a first-choice hit')
    store.recordSearch(search)
    assert.equal(summary().missedTop1Queries, 2, 'resolved empty results must not count twice')
    store.recordToolCall({ tool: 'memory_get', resultTokens: 10 })
    assert.equal(summary().missedTop1Queries, 2)
  } finally {
    await store.close()
    await removeDir(dir)
  }
}

async function testSharedWeightClock(): Promise<void> {
  const dir = await tempDir('weight-clock')
  const file = join(dir, 'usage-learning.json')
  let now = Date.parse('2026-12-01T00:00:00Z')
  const settings = baseSettings()
  const store = new UsageLearningStore(file, settings, { now: () => now })
  try {
    await store.init()
    const search = { query: 'read report', classKey: 'report', matches: ['alpha_read', 'beta_read'] }
    store.recordSearch(search)
    store.recordToolCall({ tool: 'alpha_read' })
    now += settings.decayHalfLifeMs
    store.recordSearch(search)
    store.recordToolCall({ tool: 'beta_read' })
    await store.flush()
    const { tools } = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(tools.alpha_read.usageWeight, 0.5, 'a rejection must not refresh old usage')
    assert.equal(tools.alpha_read.selectedWeight, 0.5, 'a rejection must not refresh past selections')
    assert.equal(tools.alpha_read.rejectedWeight, 1)
    assert.equal(tools.beta_read.rejectedWeight, 0.5, 'a successful call must not refresh old rejections')
    assert.equal(tools.beta_read.selectedWeight, 1)
    assert.equal(tools.beta_read.usageWeight, 1)
  } finally {
    await store.close()
    await removeDir(dir)
  }
  console.log('PASS usage, selection and rejection weights share one decay clock')
}

async function testClassFeedbackExpiry(): Promise<void> {
  const dir = await tempDir('class-expiry')
  const day = 24 * 3600_000
  let now = Date.parse('2026-10-01T00:00:00Z')
  const store = new UsageLearningStore(join(dir, 'usage-learning.json'),
    baseSettings({ scope: 'caller', callerWarmupObservations: 1 }),
    { now: () => now, callerId: () => 'expiry-test' })
  try {
    await store.init()
    const pick = (tool: string) => {
      store.recordSearch({ query: 'read report', classKey: 'report', matches: [tool] })
      store.recordToolCall({ tool })
    }
    pick('alpha_read')
    now += 20 * day
    pick('beta_read')
    store.recordToolCall({ tool: 'alpha_read' })
    assert.equal(store.rankingProvider()?.hasPersonalHistory?.('alpha_read', 'report'), true)
    now += 11 * day
    const provider = store.rankingProvider()!
    assert.equal(provider.hasPersonalHistory?.('alpha_read'), true)
    assert.equal(provider.hasPersonalHistory?.('beta_read', 'report'), true)
    assert.equal(provider.hasPersonalHistory?.('alpha_read', 'report'), false, 'another choice cannot prolong expired class feedback')
    assert.equal(provider.boost('alpha_read', 'report'), provider.boost('alpha_read', 'other'))
  } finally {
    await store.close()
    await removeDir(dir)
  }
  console.log('PASS independent expiry of preferences within a live query class')
}

async function testStore(): Promise<void> {
  const dir = await tempDir('store')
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
  await store.close()
  await reloaded.close()
  await capStore.close()
  await disabled.close()
  await rankingOff.close()
  await removeDir(dir)
  console.log('PASS store counters, outcomes, decay, TTL, byte cap and off switch')
}

async function testSearchWindowScopes(): Promise<void> {
  const dir = await tempDir('window-scopes')
  let caller = 'private-A'
  let stable: string | null | undefined
  const path = join(dir, 'windows.json')
  const open = () => new UsageLearningStore(path, baseSettings({ scope: 'global', searchHintMinCalls: 3 }), {
    callerId: () => caller, searchSession: () => stable,
  })
  let store = open()
  try {
    await store.init()
    const sessionId = 'shared-label'
    for (let i = 0; i < 3; i++) store.recordToolCall({ tool: 'tool_search', sessionId })
    caller = 'private-B'
    assert.equal(store.searchOverheadHint({ sessionId }), null, 'a shared label must not leak search hints')
    store.recordToolCall({ tool: 'tool_dispatch', sessionId })
    assert.equal(store.report().searchOverhead.windows, 2)
    await store.close()
    assert.doesNotMatch(await readFile(path, 'utf8'), /private-[AB]|shared-label/)
    store = open()
    await store.init()
    caller = 'private-A'
    assert.match(store.searchOverheadHint({ sessionId }) ?? '', /3 tool_search/)
    stable = null
    for (let i = 0; i < 3; i++) store.recordToolCall({ tool: 'tool_search', sessionId: 'http_' + i })
    assert.match(store.searchOverheadHint({ sessionId: 'http_3' }) ?? '', /3 tool_search/)
    assert.equal(store.report().searchOverhead.windows, 3)
    caller = 'private-B'
    assert.equal(store.searchOverheadHint({ sessionId: 'http_3' }), null)
  } finally {
    await store.close()
    await removeDir(dir)
  }
}

async function testInterleavedHints(): Promise<void> {
  const dir = await tempDir('interleaved-hints')
  try {
    let caller = 'private-first-client'
    let now = Date.UTC(2026, 0, 1)
    const open = async () => {
      const store = new UsageLearningStore(join(dir, 'usage.json'),
        baseSettings({ hintMinObservations: 1, hints: true, taskGapMs: 2000 }),
        { callerId: () => caller, now: () => now })
      await store.init()
      return store
    }
    const a = 'private-session-first'
    const b = 'private-session-second'
    let store = await open()
    const step = (sessionId: string, tool: string, isError = false, showHint = true) =>
      store.nextStep({ sessionId, tool, isError, showHint, now: ++now })
    try {
      step(a, 'alpha')
      step(b, 'gamma')
      step(a, 'beta')
      step(b, 'delta')
      const pairs = store.report().transitions.pairs.map(row => row.from + ':' + row.to).sort()
      assert.deepEqual(pairs, ['alpha:beta', 'gamma:delta'])
      assert.equal(step(a, 'alpha')?.next_likely[0]?.tool, 'beta')
      assert.equal(step(b, 'gamma')?.next_likely[0]?.tool, 'delta')
      caller = 'private-other-client'
      step(a, 'wrong', true)
      caller = 'private-first-client'
      await store.close()
      assert.doesNotMatch(await readFile(join(dir, 'usage.json'), 'utf8'), /private-/)
      store = await open()
      step(b, 'delta', false, false)
      step(a, 'beta', false, false)
      const hints = store.report().transitions.hint
      assert.equal(hints.followed, 2)
      assert.equal(hints.missed, 0)
      step(a, 'alpha')
      step(b, 'gamma')
      now += 3000
      step(a, 'different')
      assert.equal(store.report().transitions.hint.expired, 2)
      for (let i = 0; i < 80; i++) step('private-session-' + i, 'read', false, false)
      assert.equal(store.snapshot().stepSessions.length, 64)
      const legacy = store.snapshot()
      await store.close()
      await writeFile(join(dir, 'usage.json'), JSON.stringify({
        ...legacy, stepSessions: undefined, lastSuccess: { tool: 'legacy', ts: now },
        pendingHint: { from: 'legacy', tools: ['resume'], ts: now },
      }))
      store = await open()
      step(b, 'other')
      assert.equal(store.report().transitions.hint.missed, 0)
      caller = ''
      store.nextStep({ tool: 'resume', isError: false, now: ++now })
      assert.equal(store.report().transitions.hint.followed, 3)
      assert.ok(store.report().transitions.pairs.some(row => row.from === 'legacy' && row.to === 'resume'))
    } finally {
      await store.close()
    }
    // A cold caller may use global hints, but only when the response permits a hint.
    caller = 'new-caller'
    const cold = new UsageLearningStore(join(dir, 'usage.json'),
      baseSettings({ scope: 'caller', hintMinObservations: 1, hints: true }),
      { callerId: () => caller, now: () => now })
    await cold.init()
    try {
      assert.equal(cold.nextStep({ tool: 'alpha', isError: false, showHint: false }), null)
      assert.equal(cold.nextStep({ tool: 'alpha', isError: false })?.next_likely[0]?.tool, 'beta')
    } finally {
      await cold.close()
    }
  } finally {
    await removeDir(dir)
  }
  console.log('PASS next-step pairs and hint outcomes stay within the caller and session across restarts')
}

async function testInterleavedSearches(): Promise<void> {
  const dir = await tempDir('interleaved')
  try {
    for (const scope of ['global', 'caller'] as const) {
      let caller = 'private-first-caller'
      const file = join(dir, scope + '.json')
      const open = async () => {
        const store = new UsageLearningStore(file, baseSettings({ scope }), { callerId: () => caller })
        await store.init()
        return store
      }
      const store = await open()
      const a = 'private-session-a'
      const b = 'private-session-b'
      const search = (sessionId: string, tool: string) => store.recordSearch({
        sessionId, query: tool, classKey: 'general', matches: [tool],
      })
      search(a, 'alpha_read')
      search(b, 'beta_read')
      caller = 'private-second-caller'
      search(a, 'gamma_read')
      assert.equal(store.snapshot().pending.length, 3, 'independent searches must not supersede each other')
      store.interruptSearch(a)
      assert.equal(store.snapshot().pending.length, 2, 'only this caller and session are interrupted')
      assert.deepEqual(store.snapshot().queries.general.toolWeights, {}, 'no rejections on interruption')
      assert.equal(store.report().totals.none, 1)
      if (scope === 'caller') {
        await store.flush()
        const { spaces } = JSON.parse(await readFile(store.callerFilePath, 'utf8'))
        const personal = spaces[createHash('sha256').update(caller).digest('hex')].state
        assert.equal(personal.pending.length, 0)
        assert.deepEqual(personal.queries.general.toolWeights, {})
        assert.equal(personal.queries.general.none, 1)
      }
      search(a, 'gamma_read')
      store.recordToolCall({ sessionId: b, tool: 'beta_read', isError: true })
      assert.equal(store.snapshot().pending.length, 3, 'unrelated errors must not close searches')
      await store.close()
      const persisted = await readFile(file, 'utf8')
      assert.doesNotMatch(persisted, /private-session|private-first-caller|private-second-caller/)
      const restored = await open()
      try {
        restored.recordToolCall({ sessionId: a, tool: 'gamma_read' })
        caller = 'private-first-caller'
        restored.recordToolCall({ sessionId: b, tool: 'beta_read' })
        restored.recordToolCall({ sessionId: a, tool: 'alpha_read' })
        assert.equal(restored.report().totals.top1, 3)
        assert.equal(restored.report().totals.none, 1)
        assert.equal(restored.snapshot().pending.length, 0)
      } finally {
        await restored.close()
      }
    }
  } finally {
    await removeDir(dir)
  }
  console.log('PASS interleaved caller and session searches remain independent across restarts')
}

async function testFailedChoice(): Promise<void> {
  const dir = await tempDir('failed-choice')
  const store = new UsageLearningStore(join(dir, 'usage.json'),
    baseSettings({ scope: 'caller', callerWarmupObservations: 2 }),
    { now: () => Date.UTC(2026, 0, 1), callerId: () => 'synthetic-caller' })
  await store.init()
  try {
    const query = 'read report'
    const classKey = usageQueryClass(query)
    const matches = ['alpha_read', 'beta_read', 'gamma_read', 'delta_read']
    for (const tool of matches) {
      store.recordSearch({ query, classKey, matches })
      store.recordToolCall({ tool, isError: true, resultTokens: 17 })
    }
    const report = store.report()
    assert.equal(report.totals.none, matches.length, 'failed calls must close searches without a hit')
    assert.equal(report.totals.top1 + report.totals.top3 + report.totals.later, 0)
    assert.ok(report.recentQueries.every(row => row.chosen === null))
    const provider = store.rankingProvider({ pin: true })!
    assert.deepEqual(provider.pinned, [])
    for (const tool of matches) {
      const row = report.usage.find(item => item.tool === tool)!
      assert.deepEqual([row.calls, row.errors, row.resultTokens, row.weight], [1, 1, 17, 0])
      assert.equal(provider.boost(tool, classKey), 0, 'errors neither reward a tool nor penalize alternatives')
    }
    store.recordToolCall({ tool: 'alpha_read' })
    assert.equal(store.report().totals.top1, 0, 'a later call cannot claim a failed search')
    assert.equal(store.rankingProvider()!.hasPersonalHistory?.('alpha_read'), false)
    store.recordToolCall({ tool: 'beta_read' })
    store.recordToolCall({ tool: 'beta_read', isError: true })
    assert.deepEqual(store.pinnedTools(), ['alpha_read', 'beta_read'], 'errors cannot win a pin tie')
    assert.equal(store.report().usage.find(row => row.tool === 'beta_read')?.weight, 1)
    store.recordSearch({ query, classKey, matches })
    store.recordToolCall({ tool: 'tool_describe', isError: true })
    store.recordToolCall({ tool: 'alpha_read', inputRequired: true, resultTokens: 7 })
    const waiting = store.report()
    assert.equal(waiting.totals.top1, 0)
    const alpha = waiting.usage.find(row => row.tool === 'alpha_read')!
    assert.equal(alpha.inputRequests, 1)
    assert.equal(alpha.weight, 1)
    assert.equal(alpha.errors, 1)
    assert.equal(store.rankingProvider()!.hasPersonalHistory?.('alpha_read'), false)
    store.recordToolCall({ tool: 'alpha_read' })
    assert.equal(store.report().totals.top1, 1)
    assert.equal(store.rankingProvider()!.hasPersonalHistory?.('alpha_read'), true)
  } finally {
    await store.close()
    await removeDir(dir)
  }
}

async function testResumeAfterRestart(): Promise<void> {
  const dir = await tempDir('resume')
  const open = async (file = 'usage.json', maxBytes = 262_144) => {
    const store = new UsageLearningStore(join(dir, file),
      baseSettings({ scope: 'caller', callerWarmupObservations: 1, maxBytes }),
      { now: () => Date.UTC(2026, 0, 1), callerId: () => 'synthetic-caller' })
    await store.init()
    return store
  }
  const tool = 'beta_read'
  const search = { query: 'read report', classKey: 'read', matches: [tool] }
  let store = await open()
  try {
    store.recordSearch(search)
    store.recordToolCall({ tool, inputRequired: true, resultTokens: 7 })
    await store.close()
    store = await open()
    assert.equal(store.snapshot().pending.length, 1)
    assert.equal(store.report().usage[0]?.inputRequests, 1)
    assert.equal(store.rankingProvider()!.hasPersonalHistory?.(tool), false)
    store.recordToolCall({ tool, isError: true, resultTokens: 13 })
    store.recordFailure({ kind: 'wrong_type', tool, hinted: true })
    await store.close()
    store = await open()
    const { totals, failures, usage } = store.report()
    assert.equal(totals.none, 1)
    assert.equal(store.snapshot().pending.length, 0)
    assert.deepEqual([failures.total, failures.withHintTotal, failures.inTtl], [1, 1, 1])
    const row = usage[0]!
    assert.deepEqual([row.calls, row.inputRequests, row.errors, row.resultTokens, row.weight], [2, 1, 1, 20, 0])
    assert.equal(store.rankingProvider()!.hasPersonalHistory?.(tool), false)
    store.recordSearch(search)
    store.recordToolCall({ tool, inputRequired: true })
    await store.close()
    store = await open()
    store.recordToolCall({ tool })
    assert.equal(store.report().totals.top1, 1)
    assert.equal(store.rankingProvider()!.hasPersonalHistory?.(tool), true)
    await store.close()

    // At the minimum cap, a single pending request used to survive every halving pass.
    store = await open('compact.json', 1024)
    for (const kind of ['unknown_tool', 'invalid_arguments', 'missing_field', 'wrong_type'] as const) {
      store.recordFailure({ kind, tool, hinted: true })
    }
    const from = 'alpha'.repeat(20)
    const to = 'beta'.repeat(25)
    for (let i = 0; i < 5; i++) {
      store.nextStep({ tool: from, isError: false, showHint: false })
      store.nextStep({ tool: to, isError: false, showHint: false })
    }
    assert.ok(store.nextStep({ tool: from, isError: false, showHint: true }))
    store.recordSearch({ ...search, query: 'ą'.repeat(160) })
    store.recordToolCall({ tool, inputRequired: true })
    await store.close()
    assert.ok((await readFile(join(dir, 'compact.json'))).length <= 1024)
    store = await open('compact.json', 1024)
    assert.equal(store.report().failures.total, 4)
    assert.equal(store.report().failures.withHintTotal, 4)
    await store.close()

    const oldLimit = process.env.AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES
    try {
      process.env.AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES = '2400'
      let caller = ''
      let now = Date.UTC(2026, 0, 1)
      const reopen = async () => {
        const s = new UsageLearningStore(join(dir, 'many.json'),
          baseSettings({ scope: 'caller', callerWarmupObservations: 1 }),
          { now: () => now, callerId: () => caller })
        await s.init()
        return s
      }
      store = await reopen()
      for (let i = 0; i < 10; i++) {
        caller = 'caller-' + i
        store.recordToolCall({ tool: 'read_' + i })
        now += 1000
      }
      await store.close()
      assert.ok((await readFile(store.callerFilePath)).length <= 2400)
      store = await reopen()
      assert.equal(store.rankingProvider()!.hasPersonalHistory?.('read_9'), true)
      caller = 'caller-0'
      assert.ok(!store.rankingProvider()!.hasPersonalHistory?.('read_0'))
    } finally {
      if (oldLimit === undefined) delete process.env.AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES
      else process.env.AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES = oldLimit
    }
  } finally {
    await store.close()
    await removeDir(dir)
  }
}

async function testFailureLearning(): Promise<void> {
  const dir = await tempDir('failures')
  let now = Date.parse('2026-12-16T12:00:00.000Z')
  const store = new UsageLearningStore(join(dir, 'failures.json'), baseSettings(), { now: () => now })
  await store.init()
  store.recordFailure({ kind: 'unknown_tool', tool: 'memory_st', hinted: true })
  store.recordFailure({ kind: 'missing_field', tool: 'memory_get', hinted: true })
  store.recordFailure({ kind: 'wrong_type', tool: 'memory_get', hinted: true })
  store.recordFailure({ kind: 'missing_field', tool: 'tool_search', queryClass: 'memory', hinted: true })
  store.recordFailure({ kind: 'unknown_tool', tool: 'weather_report_xyz', hinted: false })
  const report = store.report()
  assert.equal(report.failures.total, 5, 'all failures must be counted')
  assert.equal(report.failures.inTtl, 5, 'fresh failures must be in the TTL window')
  assert.equal(report.failures.withHint, 4, 'withHint counts only failures that got a correction hint')
  assert.equal(report.failures.byKind.unknown_tool, 2, 'unknown tool failures must be counted by kind')
  assert.equal(report.failures.byKind.missing_field, 2, 'missing field failures must be counted by kind')
  assert.equal(report.failures.byKind.wrong_type, 1, 'wrong type failures must be counted by kind')
  assert.equal(report.failures.byKind.invalid_arguments, 0, 'generic validation errors must be counted by kind')
  assert.ok(report.failures.byTool.some((row) => row.tool === 'memory_get' && row.count === 2), 'per-tool counters must be reported')
  assert.ok(
    report.failures.pairs.some(
      (row) => row.kind === 'missing_field' && row.tool === 'tool_search' && row.queryClass === 'memory' && row.count === 1,
    ),
    'tool_search failures must carry the keyword class, never the raw query',
  )
  assert.ok(report.failures.example && report.failures.example.kind && report.failures.example.description.length > 20, 'top failure needs an English description')
  const raw = JSON.stringify(store.snapshot())
  assert.equal(raw.includes('weather report'), false, 'raw user text must not be stored')

  // TTL: pair counters expire, the total stays as an all-time counter.
  now += 31 * 24 * 3600_000
  const expired = store.report()
  assert.equal(expired.failures.total, 5, 'all-time total must stay after the TTL')
  assert.equal(expired.failures.inTtl, 0, 'in-TTL failures must expire')
  assert.equal(expired.failures.withHint, 0, 'in-TTL hint count must expire')
  assert.equal(expired.failures.example, null, 'no example after all rows expire')

  // Off switch and persistence.
  const disabled = new UsageLearningStore(join(dir, 'disabled.json'), baseSettings({ enabled: false }), { now: () => now })
  await disabled.init()
  disabled.recordFailure({ kind: 'unknown_tool', tool: 'memory_st', hinted: true })
  assert.equal(disabled.report().failures.total, 0, 'disabled store must not count failures')

  now = Date.parse('2026-12-16T12:00:00.000Z')
  const reloaded = new UsageLearningStore(join(dir, 'failures.json'), baseSettings(), { now: () => now })
  store.recordFailure({ kind: 'wrong_type', tool: 'memory_set', hinted: true })
  await store.flush()
  await reloaded.init()
  const fromFile = reloaded.report()
  assert.equal(fromFile.failures.total, 6, 'reloaded store must keep failure totals')
  assert.equal(fromFile.failures.pairs.some((row) => row.tool === 'memory_set' && row.kind === 'wrong_type'), true, 'reloaded store must keep failure pairs')
  await store.close()
  await disabled.close()
  await reloaded.close()
  await removeDir(dir)
  console.log('PASS failure counter store: kinds, pairs, tool_search query class, TTL, off switch and reload')
}

async function testNextStepHints(): Promise<void> {
  const dir = await tempDir('hints')
  const settings = baseSettings({ hintMinObservations: 5, hintLeadRatio: 1.5, taskGapMs: 5 * 60_000 })
  let now = Date.parse('2026-12-16T12:00:00.000Z')
  const store = new UsageLearningStore(join(dir, 'hints.json'), settings, { now: () => now })
  await store.init()
  const step = (tool: string, showHint = true, isError = false, gapMs = 10_000) => {
    now += gapMs
    return store.nextStep({ tool, isError, showHint })
  }
  const newTask = () => {
    now += 6 * 60_000
  }

  // Four observations are not enough for a hint.
  for (let i = 0; i < 4; i += 1) {
    newTask()
    step('alpha')
    step('beta')
  }
  newTask()
  assert.equal(step('alpha'), null, 'four observations must not produce a hint')
  step('beta')
  newTask()
  const hint = step('alpha')
  assert.ok(hint, 'five observations with a clear lead must produce a hint')
  assert.deepEqual(hint!.next_likely, [{ tool: 'beta', p: 1, n: 5 }], 'hint must carry the next tool with share and observations')
  step('beta')
  let report = store.report()
  assert.deepEqual(report.transitions.hint, {
    enabled: true,
    minObservations: 5,
    leadRatio: 1.5,
    maxGapMs: 300_000,
    shown: 1,
    followed: 1,
    missed: 0,
    expired: 0,
    followedRate: 1,
    estimatedStepsSaved: 1,
  })
  const pair = report.transitions.pairs.find((item) => item.from === 'alpha' && item.to === 'beta')
  assert.ok(pair && pair.count >= 6 && pair.share === 1, 'transition pair must be reported')

  // Errors break the pair; a gap over 5 minutes starts a new task.
  newTask()
  step('alpha')
  step('beta', true, true)
  step('gamma')
  report = store.report()
  assert.equal(report.transitions.pairs.some((item) => item.from === 'alpha' && item.to === 'gamma'), false, 'an error breaks the pair')
  assert.equal(report.transitions.pairs.some((item) => item.from === 'beta' && item.to === 'gamma'), false, 'an error clears the previous tool')
  step('alpha')
  now += 6 * 60_000
  step('gamma')
  report = store.report()
  assert.equal(report.transitions.pairs.some((item) => item.from === 'alpha' && item.to === 'gamma'), false, 'a gap over the task limit breaks the pair')
  assert.equal(store.nextStep({ tool: 'tool_search', isError: false, showHint: true }), null, 'gateway meta tools are skipped')
  assert.equal(store.report().transitions.pairs.some((item) => item.from === 'tool_search'), false)

  // Clear lead over the second candidate.
  const leadStore = new UsageLearningStore(join(dir, 'lead.json'), settings, { now: () => now })
  await leadStore.init()
  const leadStep = (tool: string) => {
    now += 10_000
    return leadStore.nextStep({ tool, isError: false, showHint: true })
  }
  const leadTask = () => {
    now += 6 * 60_000
  }
  for (let i = 0; i < 5; i += 1) {
    leadTask()
    leadStep('start')
    leadStep('one')
  }
  for (let i = 0; i < 4; i += 1) {
    leadTask()
    leadStep('start')
    leadStep('two')
  }
  leadTask()
  assert.equal(leadStep('start'), null, 'a 5 vs 4 split has no clear lead (needs 1.5x)')
  leadStep('one')
  // Two more observations give 7 vs 4, which clears the 1.5x lead even with decay.
  for (let i = 0; i < 2; i += 1) {
    leadTask()
    leadStep('start')
    leadStep('one')
  }
  leadTask()
  const clearLead = leadStep('start')
  assert.equal(clearLead?.next_likely[0]?.tool, 'one', 'a 7 vs 4 split meets the 1.5x lead rule')

  // Hints off keeps transition counters but stops attaching hints.
  const offStore = new UsageLearningStore(join(dir, 'off.json'), baseSettings({ hints: false }), { now: () => now })
  await offStore.init()
  let offNow = now
  for (let i = 0; i < 5; i += 1) {
    offNow += 6 * 60_000
    offStore.nextStep({ tool: 'alpha', isError: false, showHint: true, now: offNow })
    offNow += 10_000
    offStore.nextStep({ tool: 'beta', isError: false, showHint: true, now: offNow })
  }
  offNow += 6 * 60_000
  assert.equal(offStore.nextStep({ tool: 'alpha', isError: false, showHint: true, now: offNow }), null)
  const offReport = offStore.report({ now: offNow })
  assert.equal(offReport.transitions.pairs.find((item) => item.from === 'alpha' && item.to === 'beta')?.count, 5)
  assert.equal(offReport.transitions.hint.enabled, false)
  assert.equal(offReport.transitions.hint.shown, 0)

  // A restart after the task gap does not glue two distant calls into a pair.
  await store.flush()
  const reloaded = new UsageLearningStore(join(dir, 'hints.json'), settings, { now: () => now })
  await reloaded.init()
  reloaded.nextStep({ tool: 'delta', isError: false, showHint: false })
  assert.equal(
    reloaded.report().transitions.pairs.some((item) => item.from === 'gamma' && item.to === 'delta'),
    false,
    'a new process must not pair across a restart after the task gap',
  )

  // Off switch.
  const disabled = new UsageLearningStore(join(dir, 'disabled.json'), baseSettings({ enabled: false }), { now: () => now })
  await disabled.init()
  assert.equal(disabled.nextStep({ tool: 'alpha', isError: false, showHint: true }), null)
  assert.equal(disabled.report().transitions.totalPairs, 0)

  // TTL: transitions and hint stats expire.
  now += 31 * 24 * 3600_000
  report = store.report()
  assert.equal(report.transitions.totalPairs, 0, 'transitions must expire after the TTL')
  assert.equal(report.transitions.hint.shown, 0, 'hint stats must expire after the TTL')
  await store.close()
  await leadStore.close()
  await offStore.close()
  await reloaded.close()
  await disabled.close()
  await removeDir(dir)
  console.log('PASS next-step hints: task boundary, thresholds, off switch, process boundary and TTL')
}

async function testPersistentNextStep(): Promise<void> {
  const dir = await tempDir('persist')
  const settings = baseSettings({ hintMinObservations: 5, hintLeadRatio: 1.5, taskGapMs: 5 * 60_000 })
  let now = Date.parse('2026-12-16T12:00:00.000Z')
  const file = join(dir, 'persist.json')

  // Process A learns alpha -> beta, shows a hint on alpha, then closes.
  const processA = new UsageLearningStore(file, settings, { now: () => now })
  await processA.init()
  for (let i = 0; i < 5; i += 1) {
    now += 6 * 60_000
    processA.nextStep({ tool: 'alpha', isError: false, showHint: true })
    now += 10_000
    processA.nextStep({ tool: 'beta', isError: false, showHint: true })
  }
  now += 6 * 60_000
  const shown = processA.nextStep({ tool: 'alpha', isError: false, showHint: true })
  assert.equal(shown?.next_likely[0]?.tool, 'beta', 'process A must show the learned hint')
  await processA.close()

  // Process B loads pairs, hint stats and the pending hint from the file.
  const processB = new UsageLearningStore(file, settings, { now: () => now })
  await processB.init()
  let report = processB.report()
  const persistedPair = report.transitions.pairs.find((item) => item.from === 'alpha' && item.to === 'beta')
  assert.ok(persistedPair && persistedPair.count === 5, 'pairs must survive a process restart')
  assert.equal(persistedPair?.source, 'persisted', 'loaded pairs must be marked as persisted')
  assert.equal(persistedPair?.persistedCount, 5, 'loaded observations must be counted as persisted')
  assert.equal(persistedPair?.processCount, 0, 'a fresh process has no process observations yet')
  assert.equal(report.transitions.sources.persisted >= 1, true, 'report must count persisted pairs')
  assert.equal(report.transitions.sources.persistedObservations >= 5, true, 'report must count persisted observations')
  assert.equal(report.transitions.hint.shown, 1, 'shown hint counter must survive a restart')
  assert.equal(report.transitions.hint.followed, 0, 'pending hint is not resolved yet')
  now += 10_000
  processB.nextStep({ tool: 'beta', isError: false, showHint: true })
  report = processB.report()
  assert.equal(report.transitions.hint.followed, 1, 'a hint shown before restart must be followed after restart')
  assert.equal(report.transitions.hint.estimatedStepsSaved, 1, 'estimated saved steps must survive a restart')
  const mixedPair = report.transitions.pairs.find((item) => item.from === 'alpha' && item.to === 'beta')
  assert.equal(mixedPair?.count, 6, 'a call after restart must add a new observation')
  assert.equal(mixedPair?.source, 'mixed', 'a pair with old and new observations must be mixed')
  assert.equal(mixedPair?.processCount, 1, 'new observations must be counted as process')
  assert.equal(mixedPair?.persistedCount, 5, 'old observations must stay persisted')
  assert.equal(report.transitions.sources.mixed >= 1, true, 'report must count mixed pairs')
  // Show another hint before closing B so C can count it as missed after restart.
  now += 10_000
  assert.ok(processB.nextStep({ tool: 'alpha', isError: false, showHint: true }), 'B must show a hint on alpha')
  await processB.close()

  // Process C pairs alpha -> gamma within the 5-minute window across restart.
  now += 10_000
  const processC = new UsageLearningStore(file, settings, { now: () => now })
  await processC.init()
  processC.nextStep({ tool: 'gamma', isError: false, showHint: false })
  report = processC.report()
  assert.equal(
    report.transitions.pairs.some((item) => item.from === 'alpha' && item.to === 'gamma'),
    true,
    'a restart inside the task gap must connect the previous call to the next one',
  )
  assert.equal(report.transitions.sources.process >= 1, true, 'report must count process-only pairs')
  assert.equal(report.transitions.hint.missed, 1, 'a pending hint from before restart must resolve as missed after restart')
  assert.equal(report.transitions.hint.shown, 2, 'shown counter must stay after restart')
  // Show a hint at the end of C so D can count it as expired after the gap.
  now += 10_000
  assert.ok(processC.nextStep({ tool: 'alpha', isError: false, showHint: true }), 'C must show a hint on alpha')
  await processC.close()

  // Process D starts after the task gap: pending hint expires, no gamma -> delta pair.
  now += 6 * 60_000
  const processD = new UsageLearningStore(file, settings, { now: () => now })
  await processD.init()
  report = processD.report()
  assert.equal(report.transitions.hint.expired, 1, 'a pending hint older than the task gap must expire after restart')
  assert.equal(report.transitions.hint.shown, 3, 'shown counter must stay across the next restart')
  processD.nextStep({ tool: 'delta', isError: false, showHint: false })
  report = processD.report()
  assert.equal(
    report.transitions.pairs.some((item) => item.from === 'gamma' && item.to === 'delta'),
    false,
    'a restart after the task gap must not glue distant calls',
  )
  assert.equal(report.transitions.pairs.some((item) => item.from === 'alpha' && item.to === 'beta'), true, 'old pairs stay after restart')
  await processD.close()

  // TTL: persisted pairs and hint counters expire after 30 days.
  now += 31 * 24 * 3600_000
  const expired = new UsageLearningStore(file, settings, { now: () => now })
  await expired.init()
  const expiredReport = expired.report()
  assert.equal(expiredReport.transitions.totalPairs, 0, 'persisted pairs must expire after the TTL')
  assert.equal(expiredReport.transitions.hint.shown, 0, 'persisted hint counters must expire after the TTL')
  assert.equal(expiredReport.transitions.sources.persisted, 0, 'expired pairs must not be counted as persisted')

  // A damaged file is ignored and the server keeps working.
  const brokenFile = join(dir, 'broken.json')
  await writeFile(brokenFile, '{not valid json', 'utf8')
  const broken = new UsageLearningStore(brokenFile, settings, { now: () => now })
  await broken.init()
  assert.equal(broken.report().transitions.totalPairs, 0, 'a damaged file must start empty')
  broken.nextStep({ tool: 'alpha', isError: false, showHint: false })
  await broken.flush()
  assert.equal(JSON.parse(await readFile(brokenFile, 'utf8')).version, 1, 'a damaged file must be replaced by valid JSON')

  // 256 KB cap trims the oldest pairs first and keeps the newest.
  const capFile = join(dir, 'cap.json')
  const capStore = new UsageLearningStore(capFile, baseSettings({ maxBytes: 4096 }), { now: () => now })
  await capStore.init()
  for (let i = 0; i < 100; i += 1) {
    now += 6 * 60_000
    capStore.nextStep({ tool: `from_${i}`, isError: false, showHint: false })
    now += 10_000
    capStore.nextStep({ tool: `to_${i}`, isError: false, showHint: false })
  }
  await capStore.flush()
  const capSize = Buffer.byteLength(await readFile(capFile, 'utf8'), 'utf8')
  assert.ok(capSize <= 4096, `pair file must stay under the byte cap, got ${capSize}`)
  const capReport = capStore.report({ limit: 100 })
  assert.equal(capReport.transitions.pairs.some((item) => item.from === 'from_99' && item.to === 'to_99'), true, 'the newest pair must stay')
  assert.equal(capReport.transitions.pairs.some((item) => item.from === 'from_0' && item.to === 'to_0'), false, 'the oldest pair must be trimmed')

  // Off switch: no pairs, no hint counters and no file.
  const offFile = join(dir, 'off-persist.json')
  const offStore = new UsageLearningStore(offFile, baseSettings({ enabled: false }), { now: () => now })
  await offStore.init()
  assert.equal(offStore.nextStep({ tool: 'alpha', isError: false, showHint: true }), null)
  assert.equal(offStore.report().transitions.totalPairs, 0)
  await offStore.flush()
  assert.equal((await readdir(dir)).includes('off-persist.json'), false, 'disabled store must not write a file')
  await expired.close()
  await broken.close()
  await capStore.close()
  await offStore.close()
  await removeDir(dir)
  console.log('PASS persistent next-step: restart pairs, hint counters, source, TTL, damaged file, 256 KB cap and off switch')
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
    usage: { boost: () => 0, pinned: ['gamma_read'], hasPersonalHistory: name => name === 'gamma_read' },
  }).matches.map((m) => m.name)
  assert.equal(pinned[0], 'gamma_read', 'a pinned strong match goes to the front')
  const globalTie = searchToolCatalog(entries, {
    query: 'read report', usage: { boost: () => 0, pinned: ['gamma_read'] },
  })
  assert.equal(globalTie.matches[0]?.name, baseline[0], 'global popularity cannot decide the first tie')
  assert.equal(globalTie.matches[1]?.name, 'gamma_read', 'global pins still rank alternatives')
  const withBoost = searchToolCatalog(entries, {
    query: 'read report',
    limit: 8,
    usage: { boost: (name) => (name === 'beta_read' ? 10 : 0), pinned: [] },
  }).matches.map((m) => m.name)
  assert.equal(withBoost[0], 'beta_read', 'a small learned bonus can lift a matching tool')
  const query = 'read report'
  const usage = { boost: (name: string) => name === 'gamma_read' ? 100 : 0, pinned: ['gamma_read'] }
  const legacy = searchToolCatalog(entries, { query, usage, protectLeader: false })
  assert.equal(legacy.matches[0]?.name, 'gamma_read', 'fixture reproduces displacement by usage')
  const guarded = searchToolCatalog(entries, { query, usage, explain: true })
  assert.deepEqual(guarded.matches.map(m => m.name), ['beta_read', 'gamma_read', 'alpha_read'])
  assert.ok(guarded.matches[1]?.explanation?.events.some(e => e.kind === 'usage_boost'))
  assert.equal(searchToolCatalog(entries, { query, usage, limit: 1 }).matches[0]?.name, 'beta_read')
  assert.equal(searchToolCatalog(entries, { query: '', usage }).matches.length, 0)
  console.log('PASS pinned ordering and usage boost in searchToolCatalog')
}

async function testServerWiring(): Promise<void> {
  // Off switch through createUnifiedStores.
  const disabledHome = await tempDir('disabled')
  const disabledStores = await createUnifiedStores({ ...homeConfig(disabledHome), usageLearning: false })
  disabledStores.usageLearning.recordToolCall({ tool: 'memory_list', resultTokens: 50 })
  assert.equal(disabledStores.usageLearning.report().totals.calls, 0, 'config usageLearning=false must disable counting')
  await disabledStores.usageLearning.close()
  await removeDir(disabledHome)

  const home = await tempDir('http')
  // R72: a damaged usage file must not stop the server from starting.
  await writeFile(join(home, 'usage-learning.json'), '{broken json', 'utf8')
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground, stores } = await createMcpAioApp(homeConfig(home), { disableScheduler: true })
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
      return { isError: Boolean(result.isError), text, json, raw: result as { _meta?: Record<string, any> } }
    }

    const gatewayList = await rpc('gateway', 'tools/list')
    const gatewayNames = ((gatewayList.payload.result ?? {}) as { tools?: Array<{ name: string }> }).tools ?? []
    assert.deepEqual(gatewayNames.map((tool) => tool.name).sort(), ['code_mode_exec', 'submit_feedback', 'tool_describe', 'tool_dispatch', 'tool_search'], 'gateway list must expose 4 meta-tools and submit_feedback')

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
    assert.ok(report.json.transitions && Array.isArray(report.json.transitions.pairs), 'report must expose transitions')
    assert.equal(typeof report.json.transitions.hint.estimatedStepsSaved, 'number', 'report must expose estimated saved steps')
    assert.equal(report.json.searchOverhead.windows, 1, 'stateless requests from one token share a window')
    assert.equal(report.json.searchOverhead.dispatchSuccesses, 1)
    assert.equal(report.json.searchOverhead?.measurementOnly, true, 'report must expose searchOverhead as a measurement')
    assert.equal(typeof report.json.searchOverhead?.searchCalls, 'number', 'searchOverhead must report search calls')
    assert.equal(typeof report.json.searchOverhead?.overheadRatio, 'number', 'searchOverhead must report the ratio')
    assert.equal(typeof report.json.searchOverhead?.searchTokensPctOfSaved, 'number', 'searchOverhead must report percentages')
    assert.match(String(report.json.searchOverhead?.note), /not ranking/i, 'searchOverhead note must say it is not ranking')

    const savings = await call('full', 'token_savings_report', { limit: 5 })
    assert.equal(savings.isError, false, `token_savings_report failed: ${savings.text}`)
    assert.equal(savings.json.searchOverhead?.measurementOnly, true, 'token_savings_report must expose searchOverhead')
    assert.equal(typeof savings.json.searchOverhead?.searchCalls, 'number', 'token_savings_report searchOverhead must carry counts')
    assert.equal(typeof savings.json.searchOverhead?.searchTokensPctOfSaved, 'number', 'token_savings_report searchOverhead must carry percentages')
    assert.match(String(savings.json.searchOverhead?.note), /not ranking/i, 'token_savings_report searchOverhead note must say it is not ranking')

    const code = await call('gateway', 'code_mode_exec', {
      code: `
        const hits = mcp.search('save a memory note')
        const saved = await mcp.call('memory_set', { key: 'r54/code', value: 'learned' })
        return { found: hits.matches.some(m => m.tool === 'memory_set'), saved: saved.ok }
      `,
    })
    assert.equal(code.isError, false, code.text)
    assert.deepEqual(code.json.result, { found: true, saved: true })
    const afterCode = await call('full', 'usage_learning_report', { limit: 10 })
    assert.equal(afterCode.json.recentQueries[0].query, '[mcp.search]')
    assert.equal(afterCode.json.recentQueries[0].classKey, usageQueryClass('save a memory note'))
    assert.equal(afterCode.json.recentQueries[0].chosen, 'memory_set')
    const prior = report.json.totals
    const next = afterCode.json.totals
    assert.equal(next.queries, prior.queries + 1, 'code mode must count each mcp.search once')
    assert.equal(next.top1 + next.top3 + next.later, prior.top1 + prior.top3 + prior.later + 1,
      'the nested mcp.call must resolve the search in the same session')

    const skipped = await call('gateway', 'code_mode_exec', {
      code: `
        mcp.search('save a memory note')
        mcp.search('memory search https://fixture:sample-password@example.invalid/')
        await mcp.call('memory_set', { key: 'r54/after-private', value: 'sample' })
        mcp.search('x'.repeat(501))
        return true
      `,
    })
    assert.equal(skipped.isError, false, skipped.text)
    const afterSkipped = await call('full', 'usage_learning_report', { limit: 10 })
    assert.equal(afterSkipped.json.totals.queries, next.queries + 1,
      'redacted or oversized code searches must not enter the learning store')
    assert.equal(afterSkipped.json.recentQueries[0].chosen, null,
      'a call after an excluded search must not train the previous search')
    assert.doesNotMatch(JSON.stringify(afterSkipped.json), /sample-password/)

    // R69: errors with hints and failure counters. Run after the never-used
    // check so failed memory_get calls do not make memory_get look used.
    const unknownClose = await call('gateway', 'tool_dispatch', { tool: 'memory_st', args: {} })
    assert.equal(unknownClose.isError, true)
    assert.match(String(unknownClose.json.hint), /closest allowed tools are: memory_(get|set)/)
    const closeNames = String(unknownClose.json.hint).match(/memory_[a-z_]+/g) ?? []
    assert.ok(closeNames.length >= 1 && closeNames.length <= 2, `at most 2 close names, got ${closeNames.join(', ')}`)
    const unknownFar = await call('gateway', 'tool_dispatch', { tool: 'weather_report_xyz', args: {} })
    assert.equal(unknownFar.isError, true)
    assert.doesNotMatch(String(unknownFar.json.hint), /closest allowed tools are:/)
    const missingField = await call('full', 'memory_get', {})
    assert.equal(missingField.isError, true)
    assert.match(String(missingField.json.hint), /Try: key: string\./)
    const wrongType = await call('full', 'memory_get', { key: 42 })
    assert.equal(wrongType.isError, true)
    assert.match(String(wrongType.json.hint), /Try: key: string\./)
    const wrongField = await call('full', 'memory_set', { ky: 'x', value: 'y' })
    assert.equal(wrongField.isError, true)
    assert.match(String(wrongField.json.hint), /Try: key: string\./)
    assert.match(String(wrongField.json.message), /ky: Unrecognized key.*key: /, 'a misspelled name reports the unknown field and the missing one')
    const searchWrongType = await call('gateway', 'tool_search', { query: 'memory note', limit: 'many' })
    assert.equal(searchWrongType.isError, true)
    assert.match(String(searchWrongType.json.hint), /Try: limit: number\./)

    // R63: five successful memory_list -> task_list pairs make a hint on the next result.
    for (let i = 0; i < 5; i += 1) {
      const first = await call('full', 'memory_list', {})
      assert.equal(first.isError, false, `memory_list failed: ${first.text}`)
      const second = await call('full', 'task_list', {})
      assert.equal(second.isError, false, `task_list failed: ${second.text}`)
    }
    const hintedResult = await call('full', 'memory_list', {})
    assert.ok(Array.isArray(hintedResult.raw._meta?.next_likely), 'a learned transition must add next_likely to the result metadata')
    assert.equal(
      hintedResult.raw._meta?.['io.modelcontextprotocol/serverInfo']?.name,
      'io.github.LukaszZAtos/agent-env',
      'R128: serverInfo must merge alongside next_likely without overwriting it',
    )
    assert.equal(hintedResult.raw._meta?.next_likely[0]?.tool, 'task_list', 'next_likely must name the learned next tool')
    assert.ok(hintedResult.raw._meta?.next_likely[0]?.n >= 5 && hintedResult.raw._meta?.next_likely[0]?.p > 0, 'hint must carry share and observations')
    assert.equal(hintedResult.json.next_likely, undefined, 'the JSON body must stay unchanged')
    await call('full', 'task_list', {})

    const withHints = await call('full', 'usage_learning_report', { limit: 10 })
    assert.equal(withHints.isError, false)
    const learnedPair = withHints.json.transitions.pairs.find(
      (item: { from: string; to: string }) => item.from === 'memory_list' && item.to === 'task_list',
    )
    assert.ok(learnedPair && learnedPair.count >= 5, 'report must list the learned transition pair')
    assert.ok(withHints.json.transitions.hint.shown >= 1, 'report must count shown hints')
    assert.ok(withHints.json.transitions.hint.followed >= 1, 'report must count followed hints')
    assert.ok(withHints.json.transitions.hint.estimatedStepsSaved >= 1, 'report must estimate saved steps')
    assert.ok(withHints.json.transitions.sources && typeof withHints.json.transitions.sources.process === 'number', 'report must show process vs persisted pair sources')
    assert.ok(withHints.json.transitions.pairs.every((item: { source?: string }) => item.source === 'process' || item.source === 'persisted' || item.source === 'mixed'), 'each pair must carry its source')
    assert.equal(withHints.json.failures.total, 6, 'report must count all failed calls')
    assert.equal(withHints.json.failures.withHint, 5, 'report must count failures that got a hint')
    assert.equal(withHints.json.failures.byKind.unknown_tool, 2, 'report must count unknown tool failures')
    assert.equal(withHints.json.failures.byKind.missing_field, 2, 'report must count missing field failures')
    assert.equal(withHints.json.failures.byKind.wrong_type, 2, 'report must count wrong type failures')
    assert.ok(
      withHints.json.failures.pairs.some(
        (row: { tool: string; kind: string; queryClass: string | null }) =>
          row.tool === 'tool_search' && row.kind === 'wrong_type' && row.queryClass === usageQueryClass('memory note'),
      ),
      'report must list the tool_search validation pair',
    )
    assert.ok(withHints.json.failures.example?.description, 'report must include one English failure example')

    // A typo can leave a required input missing. An extra field alongside all
    // required inputs must still be rejected, but defaulted inputs are optional.
    const extra = await call('full', 'memory_set', { key: 'valid', value: 'sample', ky: 'extra' })
    assert.equal(extra.isError, true)
    assert.equal(extra.json.code, 'INVALID_ARGUMENTS')
    const afterExtra = await call('full', 'usage_learning_report', { limit: 10 })
    assert.equal(afterExtra.json.failures.total, 7)
    assert.equal(afterExtra.json.failures.byKind.missing_field, 2)
    assert.equal(afterExtra.json.failures.byKind.invalid_arguments, 1)

    // R202: operator analytics routes need the admin scope; the operator
    // session has it, while the narrow token is denied (tested in large-results).
    const api = await fetch(`${base}/api/usage-learning?limit=5`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    })
    assert.equal(api.status, 200, 'GET /api/usage-learning must answer 200')
    const apiBody = (await api.json()) as Record<string, any>
    assert.equal(apiBody.ok, true)
    assert.ok(apiBody.totals.queries >= 1, 'API report must expose the same counters')
    assert.ok(apiBody.topTokenTools.length > 0, 'API report must expose expensive tools')
    assert.ok(apiBody.transitions.pairs.some((item: { from: string; to: string }) => item.from === 'memory_list' && item.to === 'task_list'), 'API must expose transitions')
    assert.ok(apiBody.transitions.hint.estimatedStepsSaved >= 1, 'API must expose estimated saved steps')
    assert.ok(apiBody.transitions.sources && typeof apiBody.transitions.sources.persisted === 'number', 'API must expose pair sources')

    // Normal and invalid searches must share the Code Mode privacy boundary.
    const marker = 'fixtureprivatevalue'
    assert.equal(canLearnSearch('ordinary text', null), false, 'secret lookup failure must disable learning')
    await Promise.all([true, false].map(allowed =>
      withCheckedSearch({ query: marker }, allowed ? [] : [marker], async () => {
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(isCheckedSearch(marker), allowed, 'concurrent checks are isolated')
        assert.equal(isCheckedSearch('other text'), false)
      }),
    ))
    assert.equal(isCheckedSearch(marker), false)
    await stores.secrets.set({ name: 'test.search', value: marker })
    const beforePrivate = stores.usageLearning.report().totals.queries
    for (const query of ['memory ' + marker, 'memory https://fixture:sample-password@example.invalid/']) {
      const result = await call('gateway', 'tool_search', { query })
      assert.equal(result.isError, false, 'private searches still work')
      const invalid = await call('gateway', 'tool_search', { query, limit: 'many' })
      assert.equal(invalid.isError, true)
    }
    assert.equal(stores.usageLearning.report().totals.queries, beforePrivate)
    assert.doesNotMatch(JSON.stringify(stores.usageLearning.snapshot()), /fixtureprivatevalue|sample-password/)

    // Two concurrent sessions share a token. Resolve them in the opposite order.
    const scopedCall = async (session: string, name: string, args: Record<string, unknown>) => {
      const result = await rpc('full', 'tools/call', { name, arguments: args }, name, { 'x-mcp-session-id': session })
      assert.equal(result.status, 200)
      assert.ok(result.payload.result && !(result.payload.result as { isError?: boolean }).isError)
    }
    const transitions = () => Object.values(stores.usageLearning.snapshot().transitions)
      .reduce((sum, pair) => sum + pair.count, 0)
    const previousCount = transitions()
    const before = stores.usageLearning.report().totals
    await scopedCall('session-first', 'tool_search', { query: 'memory_list' })
    await scopedCall('session-second', 'tool_search', { query: 'task_list' })
    await scopedCall('session-second', 'task_list', {})
    await scopedCall('session-first', 'memory_list', {})
    const after = stores.usageLearning.report().totals
    assert.equal(after.top1, before.top1 + 2, 'both explicit HTTP sessions should receive their own hit')
    assert.equal(after.none, before.none)
    assert.equal(transitions(), previousCount, 'separate sessions cannot create a tool pair')
    await scopedCall('session-second', 'memory_list', {})
    assert.equal(transitions(), previousCount + 1, 'same session learns a pair despite another client intervening')

    // The atomic write lands shortly after the calls (debounced).
    await new Promise((resolve) => setTimeout(resolve, 250))
    const saved = JSON.parse(await readFile(join(home, 'usage-learning.json'), 'utf8')) as { version: number; tools: Record<string, unknown> }
    assert.doesNotMatch(JSON.stringify(saved), /fixtureprivatevalue|sample-password/)
    assert.equal(saved.version, 1)
    assert.ok(saved.tools.memory_set, 'usage file must persist in AGENT_ENV_HOME')
    console.log('PASS HTTP report tool, API endpoint, gateway list and file persistence')
  } finally {
    server.close()
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
    await stopBackground()
    await removeDir(home)
  }
}

async function testSearchOverhead(): Promise<void> {
  const dir = await tempDir('search-overhead')
  let now = Date.parse('2026-12-16T12:00:00.000Z')
  const settings = baseSettings({ searchHint: true, searchHintMinCalls: 3, searchHintTokenRatio: 1 })
  const store = new UsageLearningStore(join(dir, 'search.json'), settings, { now: () => now })
  await store.init()
  const rawSession = 'raw-session-r152-secret'
  const rawQuery = 'zapisz tajna notatke r152'
  const cls = usageQueryClass('save a memory note')
  const entries: SearchableTool[] = [
    { name: 'alpha_read', title: 'Read alpha report', description: 'Read the alpha report file', group: 'test', source: 'builtin' },
    { name: 'beta_read', title: 'Read alpha report', description: 'Read the alpha report file', group: 'test', source: 'builtin' },
    { name: 'gamma_read', title: 'Read alpha report', description: 'Read the alpha report file', group: 'test', source: 'builtin' },
  ]

  store.recordSearch({ query: rawQuery, classKey: cls, matches: ['memory_set'] })
  store.recordToolCall({ tool: 'tool_search', resultTokens: 100, sessionId: rawSession })
  let report = store.report()
  assert.equal(report.searchOverhead.measurementOnly, true, 'searchOverhead must say it is a measurement')
  assert.match(report.searchOverhead.note, /not ranking/i, 'searchOverhead must say it is not ranking input')
  assert.equal(report.searchOverhead.windows, 1, 'one session window must be counted')
  assert.equal(report.searchOverhead.searchCalls, 1, 'tool_search call must be counted')
  assert.equal(report.searchOverhead.searchTokens, 100, 'search result tokens must be summed')
  assert.ok(report.searchOverhead.schemaSavedTokens > 0, 'saved schema tokens must come from profile metrics')
  assert.equal(typeof report.searchOverhead.overheadRatio, 'number')
  assert.equal(typeof report.searchOverhead.searchTokensPctOfSaved, 'number')
  assert.equal(report.searchOverhead.hintShown, 0, 'one search must not show the hint')
  assert.equal(store.searchOverheadHint({ sessionId: rawSession }), null, 'one search must not produce next_step')

  // A successful tool_dispatch prevents the call-count hint on the same session.
  store.recordToolCall({ tool: 'tool_dispatch', isError: false, resultTokens: 20, sessionId: rawSession })
  store.recordToolCall({ tool: 'tool_search', resultTokens: 50, sessionId: rawSession })
  report = store.report()
  assert.equal(report.searchOverhead.dispatchCalls, 1, 'tool_dispatch call must be counted')
  assert.equal(report.searchOverhead.dispatchSuccesses, 1, 'successful tool_dispatch must be counted')
  assert.equal(report.searchOverhead.dispatchSuccessPct, 100, 'dispatch success percentage must be reported')
  assert.equal(store.searchOverheadHint({ sessionId: rawSession }), null, 'successful dispatch must prevent the numeric hint')

  // Three searches without a successful dispatch produce one short next_step.
  const hintSession = 'r152-hint-session'
  store.recordToolCall({ tool: 'tool_search', resultTokens: 50, sessionId: hintSession })
  assert.equal(store.searchOverheadHint({ sessionId: hintSession }), null, 'first search must not hint')
  store.recordToolCall({ tool: 'tool_search', resultTokens: 50, sessionId: hintSession })
  assert.equal(store.searchOverheadHint({ sessionId: hintSession }), null, 'second search must not hint')
  store.recordToolCall({ tool: 'tool_search', resultTokens: 50, sessionId: hintSession })
  const boostBeforeHint = store.rankingProvider()?.boost('memory_set', cls)
  const orderBeforeHint = searchToolCatalog(entries, {
    query: 'read report',
    limit: 8,
    usage: store.rankingProvider(),
  }).matches.map((match) => match.name)
  const hint = store.searchOverheadHint({ sessionId: hintSession })
  assert.ok(hint, 'third search without dispatch must produce a next_step hint')
  assert.equal(store.rankingProvider()?.boost('memory_set', cls), boostBeforeHint, 'next_step must not change ranking')
  const orderAfterHint = searchToolCatalog(entries, {
    query: 'read report',
    limit: 8,
    usage: store.rankingProvider(),
  }).matches.map((match) => match.name)
  assert.deepEqual(orderAfterHint, orderBeforeHint, 'next_step must not change tool_search result order')
  assert.match(hint, /profile=coding/, 'next_step must name a fixed profile')
  assert.match(hint, /tool_describe/, 'next_step must name tool_describe')
  report = store.report()
  assert.equal(report.searchOverhead.hintShown, 1, 'shown next_step hint must be counted')
  assert.equal(report.searchOverhead.searchCalls, 5, 'all session searches must be summed')
  assert.equal(report.searchOverhead.windows, 2, 'windows are isolated per session hash')
  assert.equal(report.searchOverhead.byWindow.every((row: { window: string }) => /^[a-f0-9]{16}$/.test(row.window)), true, 'window keys must be anonymous hashes')
  const rawWindows = JSON.stringify(store.snapshot().searchWindows)
  assert.equal(rawWindows.includes(rawQuery), false, 'search windows must not store raw query text')
  assert.equal(rawWindows.includes(rawSession), false, 'search windows must not store raw session ids')
  assert.equal(JSON.stringify(report.searchOverhead).includes(rawQuery), false, 'report must not expose raw query text')

  // Persistence keeps the anonymous counters and no raw text.
  await store.flush()
  const savedRaw = await readFile(join(dir, 'search.json'), 'utf8')
  assert.equal(savedRaw.includes(rawSession), false, 'saved store must not contain the raw session id')
  const reloaded = new UsageLearningStore(join(dir, 'search.json'), settings, { now: () => now })
  await reloaded.init()
  assert.equal(reloaded.report().searchOverhead.searchCalls, 5, 'search windows must survive a restart')

  // The token threshold is numeric too: searchTokens > schemaSavedTokens.
  const tokenStore = new UsageLearningStore(join(dir, 'tokens.json'), baseSettings({ searchHintMinCalls: 99 }), {
    now: () => now,
  })
  await tokenStore.init()
  tokenStore.recordToolCall({ tool: 'tool_search', resultTokens: 50_000_000, sessionId: 'token-session' })
  const tokenHint = tokenStore.searchOverheadHint({ sessionId: 'token-session' })
  assert.ok(tokenHint, 'search tokens above saved schema tokens must produce next_step')
  assert.match(tokenHint, /exceed saved schema tokens/, 'token threshold hint must name the numeric reason')

  // Hint off keeps counters but emits no next_step; measurement off keeps nothing.
  const hintOff = new UsageLearningStore(join(dir, 'hint-off.json'), baseSettings({ searchHint: false }), { now: () => now })
  await hintOff.init()
  for (let i = 0; i < 3; i += 1) hintOff.recordToolCall({ tool: 'tool_search', resultTokens: 10, sessionId: 'off-session' })
  assert.equal(hintOff.searchOverheadHint({ sessionId: 'off-session' }), null, 'searchHint=false must not emit next_step')
  assert.equal(hintOff.report().searchOverhead.searchCalls, 3, 'searchHint=false must keep counters')
  assert.equal(hintOff.report().searchOverhead.threshold.enabled, false, 'report must show hint threshold disabled')

  const disabled = new UsageLearningStore(join(dir, 'disabled.json'), baseSettings({ enabled: false }), { now: () => now })
  await disabled.init()
  for (let i = 0; i < 3; i += 1) disabled.recordToolCall({ tool: 'tool_search', resultTokens: 10, sessionId: 'disabled-session' })
  assert.equal(disabled.searchOverheadHint({ sessionId: 'disabled-session' }), null, 'disabled measurement must not emit next_step')
  assert.equal(disabled.report().searchOverhead.searchCalls, 0, 'disabled measurement must not count searches')

  // TTL drops old windows.
  now += 31 * 24 * 3600_000
  assert.equal(store.report().searchOverhead.windows, 0, 'search windows must expire after the TTL')
  await store.close()
  await reloaded.close()
  await tokenStore.close()
  await hintOff.close()
  await disabled.close()
  await removeDir(dir)
  console.log('PASS search overhead: per-session counters, numeric thresholds, no raw queries, off switches and TTL')
}

async function testCallerScope(): Promise<void> {
  const dir = await tempDir('caller')
  const file = join(dir, 'usage-learning.json')
  const callerFile = join(dir, 'usage-learning-callers.json')
  const entries: SearchableTool[] = [
    { name: 'alpha_read', title: 'Read alpha report', description: 'Read the alpha report file', group: 'test', source: 'builtin' },
    { name: 'beta_read', title: 'Read alpha report', description: 'Read the alpha report file', group: 'test', source: 'builtin' },
    { name: 'gamma_read', title: 'Read alpha report', description: 'Read the alpha report file', group: 'test', source: 'builtin' },
  ]
  const cls = usageQueryClass('read report')
  const tokenA = 'raw-token-A-9f2c'
  const tokenB = 'raw-token-B-7e1d'
  let activeToken = tokenA
  let now = Date.parse('2026-12-16T12:00:00.000Z')
  const feed = (store: UsageLearningStore, tool: string, count: number, clock: boolean) => {
    for (let i = 0; i < count; i += 1) {
      if (clock) now += 1000
      store.recordSearch({ query: 'read report', classKey: cls, matches: ['alpha_read', 'beta_read', 'gamma_read'], now })
      store.recordToolCall({ tool, resultTokens: 20, now })
    }
  }
  const settings = baseSettings({
    scope: 'caller',
    callerWarmupObservations: 5,
    maxCallerSpaces: 2,
  })
  const callerStore = new UsageLearningStore(file, settings, { now: () => now, callerId: () => activeToken })
  await callerStore.init()
  const globalStore = new UsageLearningStore(join(dir, 'global.json'), baseSettings(), { now: () => now })
  await globalStore.init()

  // Token A: five alpha picks. Global and caller rank alpha first.
  activeToken = tokenA
  feed(callerStore, 'alpha_read', 5, false)
  feed(globalStore, 'alpha_read', 5, false)
  const providerA = callerStore.rankingProvider({ pin: true })!
  assert.equal(providerA.pinned[0], 'alpha_read', 'warm token A pins its own tool')
  assert.ok(providerA.boost('alpha_read', cls) > providerA.boost('beta_read', cls), 'token A ranks alpha above beta')

  assert.equal(providerA.hasPersonalHistory?.('alpha_read', cls), true)
  const anotherQuery = 'read file'
  assert.notEqual(usageQueryClass(anotherQuery), cls)
  assert.equal(providerA.hasPersonalHistory?.('alpha_read', usageQueryClass(anotherQuery)), false)
  assert.equal(providerA.hasPersonalHistory?.('alpha_read'), true, 'tool-level warmup is independent of query class')
  assert.equal(searchToolCatalog(entries, { query: 'read report', usage: providerA }).matches[0]?.name, 'alpha_read')

  const unrelated = searchToolCatalog(entries, { query: anotherQuery, usage: providerA })
  const globalUnrelated = searchToolCatalog(entries, { query: anotherQuery, usage: globalStore.rankingProvider({ pin: true }) })
  assert.ok(unrelated.matches.length > 1)
  assert.deepEqual(unrelated.matches, globalUnrelated.matches, 'a different class uses global pins, scores and tie-breaking')
  const absent = entries.filter(entry => entry.name !== 'alpha_read')
  assert.deepEqual(
    searchToolCatalog(absent, { query: 'read report', usage: providerA }).matches,
    searchToolCatalog(absent, { query: 'read report', usage: globalStore.rankingProvider({ pin: true }) }).matches,
    'feedback outside the candidate set must not activate personal ranking',
  )

  // Token B with one call is below the warmup threshold: it uses the global ranking.
  activeToken = tokenB
  feed(callerStore, 'beta_read', 1, false)
  feed(globalStore, 'beta_read', 1, false)
  const providerBCold = callerStore.rankingProvider({ pin: true })!
  const globalAfterB1 = globalStore.rankingProvider({ pin: true })!
  assert.deepEqual(providerBCold.pinned, globalAfterB1.pinned, 'cold caller must use global pins')
  assert.equal(
    providerBCold.boost('alpha_read', cls),
    globalAfterB1.boost('alpha_read', cls),
    'cold caller must use the global boost for alpha',
  )
  assert.equal(
    providerBCold.boost('beta_read', cls),
    globalAfterB1.boost('beta_read', cls),
    'cold caller must use the global boost for beta',
  )

  // After reaching five calls token B has its own ranking and pins.
  activeToken = tokenB
  feed(callerStore, 'beta_read', 4, false)
  feed(globalStore, 'beta_read', 4, false)
  const providerB = callerStore.rankingProvider({ pin: true })!
  assert.equal(providerB.pinned[0], 'beta_read', 'warm token B pins its own tool')
  assert.ok(providerB.boost('beta_read', cls) > providerB.boost('alpha_read', cls), 'token B ranks beta above alpha')
  assert.ok(providerA.boost('alpha_read', cls) > providerA.boost('beta_read', cls), 'token A ranking stays isolated from B')
  const globalAfterB5 = globalStore.rankingProvider({ pin: true })!
  assert.notEqual(providerB.pinned[0], globalAfterB5.pinned[0], 'caller ranking must differ from global')
  activeToken = tokenA
  const searchA = searchToolCatalog(entries, { query: 'read report', limit: 8, usage: callerStore.rankingProvider({ pin: true }) })
  activeToken = tokenB
  const searchB = searchToolCatalog(entries, { query: 'read report', limit: 8, usage: callerStore.rankingProvider({ pin: true }) })
  assert.equal(searchA.matches[0]?.name, 'alpha_read', 'tool_search must use token A ranking')
  assert.equal(searchB.matches[0]?.name, 'beta_read', 'tool_search must use token B ranking')

  // The default global scope ignores caller identity completely.
  const globalMode = new UsageLearningStore(join(dir, 'global-mode.json'), baseSettings(), { now: () => now, callerId: () => activeToken })
  await globalMode.init()
  activeToken = tokenA
  feed(globalMode, 'alpha_read', 5, false)
  activeToken = tokenB
  feed(globalMode, 'beta_read', 5, false)
  activeToken = tokenA
  const globalProvider = globalMode.rankingProvider({ pin: true })!
  activeToken = tokenB
  const globalProviderB = globalMode.rankingProvider({ pin: true })!
  assert.deepEqual(globalProvider.pinned, globalProviderB.pinned, 'global scope must share one ranking')
  assert.equal(globalProvider.boost('alpha_read', cls), globalProviderB.boost('alpha_read', cls), 'global boost must not depend on caller')

  // LRU cap: touching T1 before adding T3 evicts the older T2, not T1.
  const lruDir = join(dir, 'lru')
  await mkdir(lruDir, { recursive: true })
  const lruFile = join(lruDir, 'usage-learning.json')
  let lruNow = Date.parse('2026-12-16T12:00:00.000Z')
  let lruToken = 'raw-token-T1'
  const lruStore = new UsageLearningStore(lruFile, baseSettings({ scope: 'caller', maxCallerSpaces: 2 }), {
    now: () => lruNow,
    callerId: () => lruToken,
  })
  await lruStore.init()
  lruToken = 'raw-token-T1'
  lruStore.recordToolCall({ tool: 'alpha_read', now: lruNow })
  lruNow += 1000
  lruToken = 'raw-token-T2'
  lruStore.recordToolCall({ tool: 'beta_read', now: lruNow })
  lruNow += 1000
  lruToken = 'raw-token-T1'
  lruStore.recordToolCall({ tool: 'gamma_read', now: lruNow })
  lruNow += 1000
  lruToken = 'raw-token-T3'
  lruStore.recordToolCall({ tool: 'alpha_read', now: lruNow })
  await lruStore.flush()
  const lruRaw = await readFile(join(lruDir, 'usage-learning-callers.json'), 'utf8')
  const lruParsed = JSON.parse(lruRaw) as { spaces: Record<string, { state: { tools: Record<string, unknown> } }> }
  const hash = (value: string) => createHash('sha256').update(value).digest('hex')
  assert.ok(lruParsed.spaces[hash('raw-token-T1')], 'recently touched T1 space must stay')
  assert.ok(lruParsed.spaces[hash('raw-token-T3')], 'new T3 space must exist')
  assert.equal(lruParsed.spaces[hash('raw-token-T2')], undefined, 'oldest LRU T2 space must be evicted')
  assert.ok(Object.keys(lruParsed.spaces).every((key) => /^[a-f0-9]{64}$/.test(key)), 'caller keys must be sha256 hashes')
  for (const token of ['raw-token-T1', 'raw-token-T2', 'raw-token-T3']) {
    assert.equal(lruRaw.includes(token), false, `caller file must not contain raw token ${token}`)
  }
  const globalRaw = await readFile(lruFile, 'utf8')
  for (const token of ['raw-token-T1', 'raw-token-T2', 'raw-token-T3']) {
    assert.equal(globalRaw.includes(token), false, `global file must not contain raw token ${token}`)
  }

  // Persisted caller space keeps working after a restart and per-space byte cap holds.
  await callerStore.flush()
  const callerRaw = await readFile(callerFile, 'utf8')
  for (const token of [tokenA, tokenB]) {
    assert.equal(callerRaw.includes(token), false, `caller file must not contain raw token ${token}`)
  }
  const persisted = JSON.parse(callerRaw) as { spaces: Record<string, { state: unknown }> }
  assert.ok(persisted.spaces[hash(tokenA)], 'token A space must be stored under sha256')
  assert.ok(persisted.spaces[hash(tokenB)], 'token B space must be stored under sha256')
  activeToken = tokenA
  const reloaded = new UsageLearningStore(file, settings, { now: () => now, callerId: () => activeToken })
  await reloaded.init()
  assert.equal(reloaded.rankingProvider({ pin: true })!.pinned[0], 'alpha_read', 'caller space must survive a restart')

  // A warm tool must not unlock personal pins for less-observed tools.
  feed(reloaded, 'gamma_read', 4, false)
  reloaded.recordToolCall({ tool: 'gamma_read', isError: true, now })
  const partial = reloaded.rankingProvider({ pin: true })!
  assert.equal(partial.hasPersonalHistory?.('gamma_read'), false)
  assert.deepEqual(partial.pinned, ['alpha_read'])
  feed(reloaded, 'gamma_read', 1, false)
  const ready = reloaded.rankingProvider({ pin: true })!
  assert.equal(ready.hasPersonalHistory?.('gamma_read'), true)
  assert.ok(ready.pinned.includes('gamma_read'))

  const capDir = join(dir, 'cap')
  await mkdir(capDir, { recursive: true })
  const capFile = join(capDir, 'usage-learning.json')
  const capToken = 'raw-token-cap'
  const capped = new UsageLearningStore(capFile, baseSettings({ scope: 'caller', maxBytes: 4096 }), {
    now: () => lruNow,
    callerId: () => capToken,
  })
  await capped.init()
  for (let i = 0; i < 120; i += 1) {
    capped.recordSearch({ query: `read report number ${i} with extra words`, classKey: `class_${i}`, matches: [`tool_${i}`, 'alpha_read'] })
    capped.recordToolCall({ tool: `tool_${i}`, resultTokens: i })
  }
  await capped.flush()
  const capParsed = JSON.parse(await readFile(join(capDir, 'usage-learning-callers.json'), 'utf8')) as {
    spaces: Record<string, { state: unknown }>
  }
  const capSpace = capParsed.spaces[hash(capToken)]!
  assert.ok(Buffer.byteLength(JSON.stringify(capSpace.state), 'utf8') <= 4096, 'each caller space must obey the byte cap')

  // next_likely pairs are per caller too.
  const hintDir = join(dir, 'hints')
  await mkdir(hintDir, { recursive: true })
  let hintToken = 'raw-token-hint-A'
  let hintNow = Date.parse('2026-12-16T12:00:00.000Z')
  const hintStore = new UsageLearningStore(join(hintDir, 'usage-learning.json'), baseSettings({ scope: 'caller' }), {
    now: () => hintNow,
    callerId: () => hintToken,
  })
  await hintStore.init()
  const trainHint = (token: string, next: string) => {
    hintToken = token
    for (let i = 0; i < 6; i += 1) {
      hintNow += 1000
      hintStore.nextStep({ tool: 'alpha_read', isError: false, showHint: false, now: hintNow })
      hintNow += 1000
      hintStore.nextStep({ tool: next, isError: false, showHint: false, now: hintNow })
    }
  }
  trainHint('raw-token-hint-A', 'beta_read')
  trainHint('raw-token-hint-B', 'gamma_read')
  hintToken = 'raw-token-hint-A'
  hintNow += 600_000
  hintStore.nextStep({ tool: 'alpha_read', isError: false, showHint: false, now: hintNow })
  const hintA = hintStore.nextStep({ tool: 'alpha_read', isError: false, showHint: true, now: hintNow })
  hintToken = 'raw-token-hint-B'
  hintNow += 600_000
  hintStore.nextStep({ tool: 'alpha_read', isError: false, showHint: false, now: hintNow })
  const hintB = hintStore.nextStep({ tool: 'alpha_read', isError: false, showHint: true, now: hintNow })
  assert.equal(hintA?.next_likely[0]?.tool, 'beta_read', 'caller A must see its own next_likely hint')
  assert.equal(hintB?.next_likely[0]?.tool, 'gamma_read', 'caller B must see its own next_likely hint')

  await callerStore.close()
  await globalStore.close()
  await globalMode.close()
  await lruStore.close()
  await reloaded.close()
  await capped.close()
  await hintStore.close()
  console.log('PASS caller scope: A/B isolation, warmup fallback, LRU cap, per-space cap, hashed keys and per-caller hints')
  await removeDir(dir)
}

async function main(): Promise<void> {
  await testSearchWindowScopes()
  await testInterleavedHints()
  await testInterleavedSearches()
  await testLiveSearchMetrics()
  await testSharedWeightClock()
  await testClassFeedbackExpiry()
  await testStore()
  await testFailedChoice()
  await testResumeAfterRestart()
  await testFailureLearning()
  await testNextStepHints()
  await testPersistentNextStep()
  await testPinnedRanking()
  await testSearchOverhead()
  await testCallerScope()
  await testServerWiring()
  console.log('ALL USAGE LEARNING TESTS PASSED')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
