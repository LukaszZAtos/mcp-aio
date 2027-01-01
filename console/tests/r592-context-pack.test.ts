/**
 * R592 deterministic context pack within a hard token limit.
 *
 * Covers:
 * 1. Unit builder: same sources/query/limit give the same package and SHA-256
 *    hash; used tokens never exceed the limit; section priority keeps
 *    handovers before prompts before traces; clipped items carry reasons
 *    (budget / trimmed-to-fit); secrets are redacted.
 * 2. Store: per-key and per-project limits, key limit can only tighten the
 *    project limit, requested limit can only lower the base limit, state file
 *    stays mode 0600.
 * 3. Real server: admin preview with project/period/query filters, deterministic
 *    hash across two calls, 403 for a normal key on preview/build/limits,
 *    limit PUT/DELETE with config-audit rows, POST build stores hash/bytes/
 *    clipped sections with audit, MCP context_optimizer action "build" uses the
 *    key limit and writes audit, CLI counts the pack without calling a model.
 * 4. Rendered ContextPackPanel: token meter, clipped reasons, package preview,
 *    filters, build action, audit row; 403 hides the panel; Polish plurals and
 *    all six languages.
 *
 * Run from console/:
 *   npx tsx tests/r592-context-pack.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CONTEXT_PACK_DEFAULT_LIMIT,
  buildContextPack,
  normalizeContextPackLimit,
  type ContextPackSourceItem,
} from '../agent-env-mcp-server/src/lib/context-pack.js'
import { measureTokens } from '../agent-env-mcp-server/src/lib/token-count.js'
import { ContextPackStore } from '../agent-env-mcp-server/src/store/context-pack.js'
import { HandoverStore } from '../agent-env-mcp-server/src/store/handovers.js'
import { PromptHistoryStore } from '../agent-env-mcp-server/src/store/prompt-history.js'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'

type Json = Record<string, any>
const MODERN = '2026-07-28'

// ---- 1. Unit builder: determinism, hard limit, priority, clipping, redaction ----
const unitDir = await mkdtemp(join(tmpdir(), 'r592-unit-'))
try {
  const sources: ContextPackSourceItem[] = [
    {
      id: 'p1',
      section: 'prompts',
      timestamp: '2026-12-31T10:00:00.000Z',
      title: 'Prompt: deploy service',
      body: 'deploy the service and verify gates '.repeat(20),
      importance: 0.75,
    },
    {
      id: 'h1',
      section: 'handovers',
      timestamp: '2026-12-31T11:00:00.000Z',
      title: 'Handover: release',
      body: 'summary and blocker details '.repeat(60),
      importance: 1.3,
    },
    {
      id: 't1',
      section: 'traces',
      timestamp: '2026-12-31T12:00:00.000Z',
      title: 'Trace: memory_list (ok)',
      body: 'tool memory_list deploy gates '.repeat(30),
      importance: 0.5,
    },
    {
      id: 't2',
      section: 'traces',
      timestamp: '2026-12-31T09:00:00.000Z',
      title: 'Trace: memory_get (error)',
      body: 'tool memory_get failed with token sk-r592-unit-secret '.repeat(20),
      importance: 0.8,
    },
    {
      id: 'p2',
      section: 'prompts',
      timestamp: '2026-12-30T10:00:00.000Z',
      title: 'Prompt: older request',
      body: 'older prompt text '.repeat(40),
      importance: 0.75,
    },
  ]
  const input = { query: 'memory deploy gates', projectId: 'alpha', period: '7d' as const, sources }
  const a = await buildContextPack({ ...input, limitTokens: 400 })
  const b = await buildContextPack({ ...input, limitTokens: 400 })
  assert.equal(a.package, b.package, 'same sources and limit give the same package')
  assert.equal(a.hash, b.hash, 'same sources and limit give the same hash')
  assert.equal(a.hash, createHash('sha256').update(a.package, 'utf8').digest('hex'), 'hash is SHA-256 of the exact package')
  assert.equal(a.bytes, Buffer.byteLength(a.package, 'utf8'))
  const aCount = await measureTokens(a.package)
  assert.equal(a.usedTokens, aCount.tokens, 'used tokens match gpt-tokenizer r50k_base exactly')
  assert.equal(a.tokensMeasured, true, 'pack tokens are measured with the tokenizer')
  assert.ok(a.tokenEstimate.includes('r50k_base'), 'pack names the tokenizer')
  assert.equal(a.allocation.adaptive, true)
  assert.ok(a.allocation.sectionBudgetTokens > 0)
  assert.ok(a.hash.length === 64)
  assert.ok(a.clippedSections >= 1 && a.clippedItems >= 1, 'tight limit clips sections and items')
  assert.deepEqual(
    a.sections.map((section) => section.id),
    ['handovers', 'prompts', 'traces'],
    'sections are reported in source order with adaptive priority values',
  )
  assert.deepEqual(
    [...a.sections].map((section) => section.priority).sort(),
    [1, 2, 3],
    'adaptive section priority is a permutation of ranks 1..3',
  )
  assert.deepEqual(
    [...a.sections].sort((left, right) => left.priority - right.priority).map((section) => section.budgetTokens),
    [...a.sections].map((section) => section.budgetTokens).sort((left, right) => right - left),
    'rank 1 has the largest allocated budget',
  )

  for (const limit of [200, 240, 300, 400, 800, 1200]) {
    const built = await buildContextPack({ ...input, limitTokens: limit })
    assert.equal(built.limitTokens, limit)
    assert.ok(built.usedTokens <= limit, `limit ${limit}: used ${built.usedTokens} never exceeds the hard limit`)
    assert.equal(built.remainingTokens, limit - built.usedTokens)
    const builtCount = await measureTokens(built.package)
    assert.equal(built.usedTokens, builtCount.tokens, `limit ${limit}: used tokens match gpt-tokenizer`)
    assert.equal(built.tokensMeasured, true)
    assert.ok(built.clipped.every((item) => item.reason === 'budget' || item.reason === 'trimmed-to-fit'))
    if (built.clippedItems > 0) {
      assert.ok(built.clipped.some((item) => ['handovers', 'prompts', 'traces'].includes(item.section)))
    }
  }

  const tight = await buildContextPack({ ...input, limitTokens: 200 })
  const handoverSection = tight.sections.find((section) => section.id === 'handovers')!
  const traceSection = tight.sections.find((section) => section.id === 'traces')!
  assert.ok(tight.includedItems >= 1, 'tight limit includes at least one item from the adaptive allocation')
  assert.ok(traceSection.minTokens > 0 && traceSection.budgetTokens >= traceSection.minTokens, 'trace source gets its minimum share')
  assert.ok(handoverSection.minTokens > 0 && handoverSection.budgetTokens >= handoverSection.minTokens, 'handover source gets its minimum share')
  assert.ok(tight.clipped.some((item) => item.reason === 'trimmed-to-fit' || item.reason === 'budget'), 'tight limit records clipping reasons')

  const wide = await buildContextPack({ ...input, limitTokens: 1400 })
  assert.equal(wide.clippedItems, 0, 'wide limit clips nothing')
  assert.equal(wide.clippedSections, 0)
  assert.ok(wide.package.includes('sk-r592-unit-secret') === false, 'secret-like token is redacted')
  assert.ok(wide.package.includes('[REDACTED') || wide.package.includes('***') || wide.package.includes('<redacted'), 'redaction marker is present')

  const withQuery = await buildContextPack({ ...input, query: 'memory_get failure', limitTokens: 1400 })
  assert.notEqual(withQuery.hash, wide.hash, 'different query changes the package and hash')
  assert.equal(withQuery.query, 'memory_get failure')

  const normalized = await buildContextPack({ ...input, limitTokens: 50 })
  assert.equal(normalized.limitTokens, CONTEXT_PACK_DEFAULT_LIMIT, 'below-minimum limit falls back to the default hard limit')
  assert.equal(normalizeContextPackLimit(4000), 4000)
  assert.equal(normalizeContextPackLimit(4001), null, 'over-maximum limit is rejected')

  // Empty input: a valid header only, no items, no clipping, same hash each time.
  const empty = await buildContextPack({ limitTokens: 200, sources: [] })
  const emptyAgain = await buildContextPack({ limitTokens: 200, sources: [] })
  assert.equal(empty.usedTokens <= 200, true, 'empty input stays inside the hard limit')
  assert.equal(empty.includedItems, 0)
  assert.equal(empty.clippedItems, 0)
  assert.equal(empty.clippedSections, 0)
  assert.equal(empty.hash, emptyAgain.hash, 'empty input is deterministic')
  assert.ok(empty.package.includes('# Context pack v1 (hard limit 200 tokens)'))
  assert.equal(empty.sections.every((section) => section.candidates === 0 && section.included === 0), true)

  // Very large input: the hard limit holds, the critical handover section is never dropped,
  // lower-priority sections are clipped first, and the hash stays deterministic.
  const bigSources: ContextPackSourceItem[] = [
    {
      id: 'h-critical',
      section: 'handovers',
      timestamp: '2026-12-31T12:00:00.000Z',
      title: 'Handover: blocker',
      body: 'critical handover summary '.repeat(30),
      importance: 2,
    },
    ...Array.from({ length: 300 }, (_, index) => ({
      id: `p-${index}`,
      section: 'prompts' as const,
      timestamp: new Date(Date.UTC(2026, 11, 31, 11, 0, index)).toISOString(),
      title: `Prompt ${index}`,
      body: 'prompt body '.repeat(80),
      importance: 0.5,
    })),
    ...Array.from({ length: 600 }, (_, index) => ({
      id: `t-${index}`,
      section: 'traces' as const,
      timestamp: new Date(Date.UTC(2026, 11, 31, 10, 0, index)).toISOString(),
      title: `Trace ${index}`,
      body: 'trace detail '.repeat(80),
      importance: 0.4,
    })),
  ]
  const big = await buildContextPack({ query: 'handover blocker', limitTokens: 200, sources: bigSources })
  const bigAgain = await buildContextPack({ query: 'handover blocker', limitTokens: 200, sources: bigSources })
  assert.equal(big.usedTokens <= 200, true, 'very large input never exceeds the hard limit')
  assert.equal(big.candidateItems, 901)
  assert.equal(big.hash, bigAgain.hash, 'very large input gives the same hash each time')
  const bigHandover = big.sections.find((section) => section.id === 'handovers')!
  const bigPrompts = big.sections.find((section) => section.id === 'prompts')!
  assert.equal(bigHandover.included >= 1, true, 'critical handover is included on very large input')
  assert.ok(big.package.includes('[handovers:h-critical]'), 'critical handover text is present')
  assert.ok(bigPrompts.budgetTokens >= bigPrompts.minTokens && bigPrompts.minTokens > 0, 'prompt source keeps its minimum share')
  assert.ok(big.clippedItems > 0)
  assert.ok(big.sourceTokens > 0)
  console.log('PASS R592 unit: deterministic package/hash, hard limit, priority, clipped reasons, redaction, empty and very large input')
} finally {
  await rm(unitDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

// ---- 2. Store: per-key/per-project limits and 0600 state ----
const storeDir = await mkdtemp(join(tmpdir(), 'r592-store-'))
try {
  const statePath = join(storeDir, 'context-packs.json')
  const store = new ContextPackStore(statePath)
  await store.setLimit({ scope: 'project', id: 'alpha', limit: 400 })
  let resolved = await store.resolveLimit(900, { projectId: 'alpha' })
  assert.equal(resolved.limitTokens, 400)
  assert.equal(resolved.source, 'project')
  await store.setLimit({ scope: 'key', id: 'tok_a', limit: 500 })
  resolved = await store.resolveLimit(900, { projectId: 'alpha', keyId: 'tok_a' })
  assert.equal(resolved.limitTokens, 400, 'a higher key limit does not raise the project limit')
  assert.equal(resolved.source, 'project')
  await store.setLimit({ scope: 'key', id: 'tok_a', limit: 300 })
  resolved = await store.resolveLimit(900, { projectId: 'alpha', keyId: 'tok_a' })
  assert.equal(resolved.limitTokens, 300, 'a lower key limit tightens the project limit')
  assert.equal(resolved.source, 'key')
  resolved = await store.resolveLimit(900, { projectId: 'alpha', keyId: 'tok_a', requested: 500 })
  assert.equal(resolved.limitTokens, 300, 'requested limit cannot raise the base limit')
  resolved = await store.resolveLimit(900, { projectId: 'alpha', keyId: 'tok_a', requested: 220 })
  assert.equal(resolved.limitTokens, 220, 'requested limit can lower the base limit')
  assert.equal(resolved.source, 'request')
  resolved = await store.resolveLimit(900, {})
  assert.equal(resolved.limitTokens, 900)
  assert.equal(resolved.source, 'default')
  const built = await buildContextPack({
    limitTokens: 300,
    sources: [
      {
        id: 'h1',
        section: 'handovers',
        timestamp: '2026-12-31T11:00:00.000Z',
        title: 'Handover',
        body: 'handover body '.repeat(40),
      },
    ],
  })
  const saved = await store.savePack(built, { limitSource: 'key', keyId: 'tok_a', actor: 'test', source: 'test' })
  assert.equal(saved.hash, built.hash)
  assert.equal(saved.bytes, built.bytes)
  assert.equal(saved.clippedSections, built.clippedSections)
  assert.equal((await store.listPacks({ projectId: null })).length, 1)
  const listed = await store.listPacks({ limit: 1 })
  assert.equal(listed[0]!.id, saved.id)
  const mode = (await stat(statePath)).mode & 0o777
  assert.equal(mode, 0o600, 'context pack state is stored with mode 0600')
  const deleted = await store.deleteLimit({ scope: 'project', id: 'alpha' })
  assert.equal(deleted.before?.limit, 400)
  resolved = await store.resolveLimit(900, { projectId: 'alpha', keyId: 'tok_a' })
  assert.equal(resolved.limitTokens, 300, 'key limit stays after the project limit is removed')
  assert.equal(resolved.source, 'key')
  console.log('PASS R592 store: per-key/per-project limit tightening, requested lowering, saved hash/bytes/clipped, mode 0600')
} finally {
  await rm(storeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

// ---- 3. Real server HTTP + MCP + CLI checks ----
async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = address && typeof address === 'object' ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

function payloadOf(contentType: string, text: string): Json {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Json
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Json
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r592-server-'))
const workspace = await mkdtemp(join(tmpdir(), 'r592-server-ws-'))
const adminToken = 'r592-admin-token'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
try {
  // Seed local stores before the server starts: two projects, all sections.
  const promptHistory = new PromptHistoryStore(join(home, 'prompt-history.jsonl'), { enabled: true, maxBytes: 5_000_000 })
  await promptHistory.init()
  await promptHistory.record({
    prompt: 'Alpha release checklist: deploy service and verify gates. '.repeat(12),
    profile: 'default',
    tool: 'memory_list',
    outcome: 'success',
    inputTokens: 120,
    outputTokens: 40,
    durationMs: 25,
    projectId: 'alpha',
  })
  await promptHistory.record({
    prompt: 'Beta release prompt that must not leak into alpha packs. '.repeat(8),
    profile: 'default',
    tool: 'memory_search',
    outcome: 'failed',
    inputTokens: 90,
    outputTokens: 20,
    durationMs: 18,
    projectId: 'beta',
  })
  const handovers = new HandoverStore(join(home, 'handovers'))
  await handovers.init()
  await handovers.save({
    sessionId: 'r592-alpha-session',
    agent: 'r592-test',
    title: 'Alpha release handover',
    summary: 'Alpha release summary with details. '.repeat(20),
    done: ['R592 builder', 'R592 routes'],
    next: ['deploy and live check'],
    blockers: ['waiting for review'],
    projectId: 'alpha',
  })
  await handovers.save({
    sessionId: 'r592-beta-session',
    agent: 'r592-test',
    title: 'Beta release handover',
    summary: 'Beta project handover text that must stay out of alpha packs. '.repeat(10),
    done: ['beta work'],
    next: ['beta next'],
    projectId: 'beta',
  })
  const traces = new TraceStore(join(home, 'traces'), 4000)
  await traces.init()
  traces.record({
    sessionId: 'r592-alpha-trace',
    agent: 'r592-test',
    kind: 'tool',
    status: 'ok',
    tool: 'memory_list',
    durationMs: 12,
    tokens: 140,
    meta: { projectId: 'alpha' },
  })
  traces.record({
    sessionId: 'r592-alpha-trace',
    agent: 'r592-test',
    kind: 'tool',
    status: 'error',
    tool: 'memory_get',
    durationMs: 30,
    tokens: 160,
    error: 'alpha release lookup failed',
    meta: { projectId: 'alpha' },
  })
  traces.record({
    sessionId: 'r592-beta-trace',
    agent: 'r592-test',
    kind: 'tool',
    status: 'ok',
    tool: 'memory_search',
    durationMs: 9,
    tokens: 80,
    meta: { projectId: 'beta' },
  })
  await traces.waitForPendingStrict()

  server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_UI_TOKEN: adminToken,
      AGENT_ENV_DEMO: '',
      AGENT_ENV_SKILL_SYNC: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const deadline = Date.now() + 60_000
  let up = false
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) {
        up = true
        break
      }
    } catch {
      // server starting
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  const api = async <T>(path: string, init: RequestInit = {}, token = adminToken): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    })
    const text = await res.text()
    let body: unknown = null
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
    return { status: res.status, body: body as T }
  }

  async function mintKey(label: string, scopes = ['mcp:call']): Promise<{ id: string; token: string }> {
    const created = await api<Json>('/api/tokens', {
      method: 'POST',
      body: JSON.stringify({ label, role: 'agent', scopes, useDefaultBudget: false }),
    })
    assert.equal(created.status, 201, `create ${label}: ${JSON.stringify(created.body)}`)
    return { id: String(created.body.record.id), token: String(created.body.token) }
  }

  async function callTool(token: string, tool: string, args: Json = {}): Promise<{ status: number; result: Json; text: string }> {
    const res = await fetch(`${base}/mcp?profile=full&session=r592-${Date.now()}-${Math.random()}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': tool,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: tool,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r592-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const raw = await res.text()
    const payload = payloadOf(res.headers.get('content-type') ?? '', raw)
    const result = (payload.result ?? {}) as Json
    const contentText = ((result.content as Array<{ text?: string }> | undefined) ?? [])
      .map((block) => block.text ?? '')
      .join('\n')
    return { status: res.status, result, text: contentText }
  }

  // Non-admin key: 403 on preview, build and limits.
  const userKey = await mintKey('r592-user-key')
  for (const [method, path, body] of [
    ['GET', '/api/context-packs?project=alpha', null],
    ['POST', '/api/context-packs/build', { projectId: 'alpha', period: 'all' }],
    ['PUT', '/api/context-packs/limits', { scope: 'project', id: 'alpha', limit: 300 }],
    ['DELETE', '/api/context-packs/limits', { scope: 'project', id: 'alpha' }],
  ] as const) {
    const denied = await api<Json>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }, userKey.token)
    assert.equal(denied.status, 403, `non-admin ${method} ${path} returns 403`)
  }

  // Admin preview with project filter + determinism.
  const preview1 = await api<Json>('/api/context-packs?project=alpha&period=all&query=release')
  assert.equal(preview1.status, 200, JSON.stringify(preview1.body))
  const p1 = preview1.body.preview as Json
  assert.equal(p1.projectId, 'alpha')
  assert.equal(p1.period, 'all')
  assert.equal(p1.query, 'release')
  assert.ok(p1.sourceCounts.handovers >= 1, 'alpha handovers are included')
  assert.ok(p1.sourceCounts.prompts >= 1, 'alpha prompts are included')
  assert.ok(p1.sourceCounts.traces >= 2, 'alpha traces are included')
  assert.ok(p1.package.includes('Alpha release handover'), 'alpha handover text is in the package')
  assert.ok(!p1.package.includes('Beta release'), 'beta sources are filtered out by project')
  assert.ok(!p1.package.includes('Beta project'), 'beta handover text is filtered out')
  assert.equal(p1.usedTokens, (await measureTokens(p1.package)).tokens, 'preview used tokens match gpt-tokenizer')
  assert.ok(p1.usedTokens <= p1.limitTokens)
  assert.equal(p1.hash.length, 64)
  assert.ok(preview1.body.projects.includes('alpha') && preview1.body.projects.includes('beta'))
  const preview2 = await api<Json>('/api/context-packs?project=alpha&period=all&query=release')
  assert.equal(preview2.body.preview.hash, p1.hash, 'same history/traces/filters give the same hash on repeat')
  assert.equal(preview2.body.preview.package, p1.package, 'same history/traces/filters give the same package')
  assert.ok(Number(preview2.body.preview.bytes) > 0)

  // Period filter: 24h has current seeded records; all and 24h counts are deterministic.
  const preview24 = await api<Json>('/api/context-packs?project=alpha&period=24h')
  assert.equal(preview24.status, 200)
  assert.equal(preview24.body.preview.period, '24h')
  assert.ok(preview24.body.preview.sourceCounts.handovers >= 1)
  const previewBad = await api<Json>('/api/context-packs?project=../bad')
  assert.equal(previewBad.status, 400, 'invalid project id is rejected')

  // Project limit 260 lowers active limit and forces clipping; key limit 320 cannot raise it; key 240 tightens.
  const limitSet = await api<Json>('/api/context-packs/limits', {
    method: 'PUT',
    body: JSON.stringify({ scope: 'project', id: 'alpha', limit: 260 }),
  })
  assert.equal(limitSet.status, 200, JSON.stringify(limitSet.body))
  assert.equal(limitSet.body.after.limit, 260)
  assert.equal(limitSet.body.before, null)
  const limited = await api<Json>('/api/context-packs?project=alpha&period=all&query=release')
  assert.equal(limited.body.preview.limitTokens, 260)
  assert.equal(limited.body.limits.activeLimitSource, 'project')
  assert.ok(limited.body.preview.usedTokens <= 260, 'preview never exceeds the project limit')
  assert.ok(limited.body.preview.clippedItems >= 1, 'project limit forces clipping')
  assert.ok(limited.body.preview.clippedSections >= 1)
  assert.ok(
    limited.body.preview.clipped.every((item: Json) => item.reason === 'budget' || item.reason === 'trimmed-to-fit'),
    'each clipped item explains why',
  )
  const setKeyHigh = await api<Json>('/api/context-packs/limits', {
    method: 'PUT',
    body: JSON.stringify({ scope: 'key', id: userKey.id, limit: 320 }),
  })
  assert.equal(setKeyHigh.status, 200, JSON.stringify(setKeyHigh.body))
  const withHighKey = await api<Json>(`/api/context-packs?project=alpha&period=all&key=${encodeURIComponent(userKey.id)}`)
  assert.equal(withHighKey.body.preview.limitTokens, 260, 'a higher key limit does not raise the project limit')
  assert.equal(withHighKey.body.limits.activeLimitSource, 'project')
  const setKeyLow = await api<Json>('/api/context-packs/limits', {
    method: 'PUT',
    body: JSON.stringify({ scope: 'key', id: userKey.id, limit: 240 }),
  })
  assert.equal(setKeyLow.status, 200)
  const withLowKey = await api<Json>(`/api/context-packs?project=alpha&period=all&key=${encodeURIComponent(userKey.id)}`)
  assert.equal(withLowKey.body.preview.limitTokens, 240, 'a lower key limit tightens the project limit')
  assert.equal(withLowKey.body.limits.activeLimitSource, 'key')
  const invalidLimit = await api<Json>('/api/context-packs/limits', {
    method: 'PUT',
    body: JSON.stringify({ scope: 'key', id: userKey.id, limit: 50 }),
  })
  assert.equal(invalidLimit.status, 400, 'limit below 200 is rejected')
  const auditLimit = await api<Json>('/api/config-audit?category=limit&action=update&target=context-pack-limits:project:alpha&limit=20')
  assert.equal(auditLimit.status, 200, JSON.stringify(auditLimit.body))
  const limitAuditRow = (auditLimit.body.entries ?? []).find((entry: Json) => entry.target === 'context-pack-limits:project:alpha' && entry.after?.limit === 260)
  assert.ok(limitAuditRow, 'limit change is recorded in config-audit')
  assert.equal(limitAuditRow.category, 'limit')
  assert.ok(limitAuditRow.actor, 'audit row has an actor')
  assert.ok(limitAuditRow.at, 'audit row has a timestamp')

  // Build endpoint saves the pack and records audit; requested budget only lowers.
  const built = await api<Json>('/api/context-packs/build', {
    method: 'POST',
    body: JSON.stringify({ projectId: 'alpha', period: 'all', query: 'release', keyId: userKey.id, tokenBudget: 230 }),
  })
  assert.equal(built.status, 201, JSON.stringify(built.body))
  const saved = built.body.pack as Json
  assert.ok(saved.id, 'stored pack has an id')
  assert.equal(saved.hash, built.body.preview.hash)
  assert.equal(saved.bytes, Buffer.byteLength(saved.package, 'utf8'))
  assert.equal(saved.usedTokens, (await measureTokens(saved.package)).tokens, 'stored pack used tokens match gpt-tokenizer')
  assert.ok(saved.usedTokens <= 230, 'requested budget is a hard limit')
  assert.equal(saved.limitTokens, 230)
  assert.equal(saved.limitSource, 'request')
  assert.ok(saved.clippedSections >= 1, 'stored pack records clipped sections')
  assert.ok(saved.clippedItems >= 1, 'stored pack records clipped items')
  assert.ok(saved.createdAt && saved.actor)
  const savedHash = saved.hash
  const auditBuild = await api<Json>('/api/config-audit?action=context_pack_build&limit=20')
  const buildAuditRow = (auditBuild.body.entries ?? []).find((entry: Json) => entry.target === `context-pack:${savedHash}`)
  assert.ok(buildAuditRow, 'pack build is recorded in config-audit')
  assert.equal(buildAuditRow.category, 'other')
  assert.equal(buildAuditRow.after?.hash, savedHash)
  assert.equal(buildAuditRow.after?.bytes, saved.bytes)
  assert.equal(buildAuditRow.after?.clippedSections, saved.clippedSections)
  assert.equal(buildAuditRow.after?.usedTokens, saved.usedTokens)
  assert.equal(buildAuditRow.after?.limitTokens, 230)
  const auditPreview = await api<Json>('/api/config-audit?action=context_pack_preview&limit=20')
  assert.ok((auditPreview.body.entries ?? []).some((entry: Json) => entry.after?.hash === p1.hash), 'preview is recorded in config-audit')
  const afterBuild = await api<Json>('/api/context-packs?project=alpha&period=all')
  assert.ok(afterBuild.body.packs.some((pack: Json) => pack.id === saved.id && pack.hash === savedHash), 'stored pack appears in the list')
  const buildHighRequest = await api<Json>('/api/context-packs/build', {
    method: 'POST',
    body: JSON.stringify({ projectId: 'alpha', period: 'all', keyId: userKey.id, tokenBudget: 900 }),
  })
  assert.equal(buildHighRequest.body.pack.limitTokens, 240, 'requested budget cannot raise the key limit')
  assert.equal(buildHighRequest.body.pack.limitSource, 'key')

  // MCP tool action build: key limit applies, hash/bytes/clipped returned, audit row written.
  const toolBuild = await callTool(userKey.token, 'context_optimizer', {
    action: 'build',
    query: 'release',
    projectId: 'alpha',
    period: 'all',
    tokenBudget: 225,
  })
  assert.equal(toolBuild.status, 200, toolBuild.text.slice(0, 300))
  const toolPayload = JSON.parse(toolBuild.result.structuredContent ? JSON.stringify(toolBuild.result.structuredContent) : toolBuild.text) as Json
  const toolRecord = (toolPayload.ok ? toolPayload : toolPayload.result ?? toolPayload) as Json
  assert.equal(toolRecord.action, 'build')
  assert.ok(toolRecord.hash && toolRecord.hash.length === 64)
  assert.ok(toolRecord.metrics.usedTokens <= toolRecord.metrics.limitTokens)
  assert.equal(toolRecord.metrics.limitTokens, 225, 'requested budget lowers the key limit')
  assert.equal(toolRecord.limit.source, 'request')
  assert.ok(toolRecord.metrics.clippedSections >= 1)
  assert.ok(toolRecord.packId)
  const auditAfterTool = await api<Json>(`/api/config-audit?action=context_pack_build&target=context-pack:${toolRecord.hash}&limit=20`)
  assert.ok((auditAfterTool.body.entries ?? []).length >= 1, 'MCP build writes a config-audit row')

  // Delete key limit, audit delete row.
  const deletedLimit = await api<Json>('/api/context-packs/limits', {
    method: 'DELETE',
    body: JSON.stringify({ scope: 'key', id: userKey.id }),
  })
  assert.equal(deletedLimit.status, 200)
  assert.equal(deletedLimit.body.before.limit, 240)
  const auditDelete = await api<Json>('/api/config-audit?category=limit&action=delete&action=delete&limit=20')
  assert.ok((auditDelete.body.entries ?? []).some((entry: Json) => entry.target === `context-pack-limits:key:${userKey.id}`))

  // CLI: counts the pack without calling a model and without a network call.
  const { execFile } = await import('node:child_process')
  const runCli = async (extra: string[]): Promise<{ code: number; stdout: string; stderr: string }> => {
    return await new Promise((resolve) => {
      execFile(
        join(process.cwd(), 'node_modules', '.bin', tsx),
        ['scripts/context-pack-cli.mts', ...extra],
        {
          cwd: process.cwd(),
          env: { ...process.env, AGENT_ENV_HOME: home, AGENT_ENV_WORKSPACE_DIR: workspace, AGENT_ENV_DEMO: '', AGENT_ENV_SKILL_SYNC: '0' },
          timeout: 45_000,
        },
        (error, stdout, stderr) => resolve({ code: error && typeof (error as { code?: unknown }).code === 'number' ? Number((error as { code?: number }).code) : error ? 1 : 0, stdout: String(stdout), stderr: String(stderr) }),
      )
    })
  }
  const cli1 = await runCli(['--query', 'release', '--project', 'alpha', '--period', 'all', '--limit', '250', '--json'])
  assert.equal(cli1.code, 0, cli1.stderr)
  const cliJson1 = JSON.parse(cli1.stdout) as Json
  assert.equal(cliJson1.ok, true)
  assert.equal(cliJson1.sentToModel, false, 'CLI counts the pack without sending it to a model')
  assert.equal(cliJson1.limitTokens, 250, 'CLI --limit lowers the active limit')
  assert.ok(cliJson1.usedTokens <= 250)
  assert.equal(cliJson1.usedTokens, (await measureTokens(String(cliJson1.package))).tokens, 'CLI used tokens match gpt-tokenizer')
  assert.ok(cliJson1.clippedSections >= 1)
  assert.equal(cliJson1.packId, null, 'CLI without --save does not store a pack')
  const cli2 = await runCli(['--query', 'release', '--project', 'alpha', '--period', 'all', '--limit', '250', '--json', '--save'])
  assert.equal(cli2.code, 0, cli2.stderr)
  const cliJson2 = JSON.parse(cli2.stdout) as Json
  assert.equal(cliJson2.hash, cliJson1.hash, 'CLI is deterministic across runs')
  assert.equal(cliJson2.package, cliJson1.package)
  assert.ok(cliJson2.packId, 'CLI --save stores the pack')
  const cliHuman = await runCli(['--query', 'release', '--project', 'alpha', '--period', 'all', '--limit', '250'])
  assert.equal(cliHuman.code, 0, cliHuman.stderr)
  assert.match(cliHuman.stdout, /sent to model: no/i)
  assert.match(cliHuman.stdout, /tokens: \d+ \/ 250/)
  const cliBad = await runCli(['--limit', '50'])
  assert.notEqual(cliBad.code, 0, 'CLI rejects a limit below 200')
  console.log('PASS R592 server: admin preview/filters/determinism, 403 non-admin, per-key/project limits, build+audit, MCP build, CLI count without model')

  // ---- 4. Rendered ContextPackPanel + six languages ----
  const { JSDOM } = await import('jsdom')
  const requireRoot = createRequire(join(process.cwd(), 'package.json'))
  const reactRoot = requireRoot('react') as typeof import('react')
  const { act, createElement } = reactRoot
  Object.defineProperty(globalThis, 'React', { value: reactRoot, configurable: true, writable: true })
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1:3000/?view=costs',
    pretendToBeVisual: true,
  })
  const win = dom.window as unknown as Window & typeof globalThis
  for (const key of [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLSelectElement',
    'HTMLTextAreaElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
  ]) {
    Object.defineProperty(globalThis, key, { value: (win as unknown as Record<string, unknown>)[key], configurable: true, writable: true })
  }
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = requireRoot('react-dom/client') as typeof import('react-dom/client')
  const { loadLang, setLang, plural } = await import('../src/lib/i18n.ts')
  const ContextPackPanel = (await import('../src/components/ContextPackPanel.tsx')).default

  const originalFetch = globalThis.fetch
  const samplePreview = {
    version: 1,
    format: 'mcp-aio/context-pack/v1',
    package: '# Context pack v1 (hard limit 300 tokens)\nQuery: release\nProject: alpha\nPeriod: 7d\n\n## Handovers\n- [handovers:h1] 2026-12-31T11:00:00.000Z | Handover: release: summary',
    hash: 'a'.repeat(64),
    bytes: 180,
    chars: 180,
    usedTokens: 240,
    limitTokens: 300,
    remainingTokens: 60,
    utilizationPct: 80,
    tokenEstimate: 'ceil(chars/4)',
    query: 'release',
    projectId: 'alpha',
    period: '7d',
    includedItems: 2,
    candidateItems: 5,
    sourceTokens: 900,
    sections: [
      { id: 'handovers', priority: 1, candidates: 1, included: 1, clipped: 0, tokens: 120 },
      { id: 'prompts', priority: 2, candidates: 2, included: 1, clipped: 1, tokens: 80 },
      { id: 'traces', priority: 3, candidates: 2, included: 0, clipped: 2, tokens: 0 },
    ],
    clippedSections: 2,
    clippedItems: 3,
    clipped: [
      { section: 'prompts', id: 'p2', title: 'Prompt: old', reason: 'trimmed-to-fit', originalTokens: 160, includedTokens: 80, droppedTokens: 80 },
      { section: 'traces', id: 't1', title: 'Trace: memory_list (ok)', reason: 'budget', originalTokens: 100, includedTokens: 0, droppedTokens: 100 },
      { section: 'traces', id: 't2', title: 'Trace: memory_get (error)', reason: 'budget', originalTokens: 110, includedTokens: 0, droppedTokens: 110 },
    ],
    sourceCounts: { handovers: 1, prompts: 2, traces: 2 },
    truncated: true,
  }
  const sampleResponse = {
    ok: true,
    preview: samplePreview,
    packs: [
      { id: 'cp_1', createdAt: '2026-12-31T12:00:00.000Z', ...samplePreview },
      { id: 'cp_2', createdAt: '2026-12-31T12:05:00.000Z', ...samplePreview },
    ],
    limits: { defaultLimit: 900, keys: {}, projects: { alpha: 300 }, activeLimit: 300, activeLimitSource: 'project' },
    projects: ['alpha', 'beta'],
    periods: ['24h', '7d', '30d', 'all'],
    audit: [
      {
        id: 'ca_1',
        at: '2026-12-31T12:00:00.000Z',
        actor: 'admin',
        action: 'context_pack_build',
        target: `context-pack:${'a'.repeat(64)}`,
        after: { hash: 'a'.repeat(64), usedTokens: 240, limitTokens: 300, clippedItems: 3, clippedSections: 2 },
      },
    ],
  }
  let panelMode: 'admin' | 'forbidden' = 'admin'
  const requestedUrls: string[] = []
  const postBodies: Json[] = []
  const jsonResponse = (data: unknown, status = 200): Response =>
    new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    requestedUrls.push(url)
    if (url.startsWith('/api/context-packs')) {
      if (panelMode === 'forbidden') return jsonResponse({ ok: false, error: 'forbidden' }, 403)
      if (url.startsWith('/api/context-packs/build') && init?.method === 'POST') {
        postBodies.push(JSON.parse(String(init.body ?? '{}')) as Json)
        return jsonResponse({ ok: true, pack: { id: 'cp_3' } }, 201)
      }
      return jsonResponse(sampleResponse)
    }
    return jsonResponse({ ok: true })
  }) as typeof fetch

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  async function waitFor(check: () => boolean, message: string): Promise<void> {
    for (let i = 0; i < 160; i++) {
      if (check()) return
      await act(async () => {
        await sleep(25)
      })
    }
    throw new Error(`timed out waiting for ${message}`)
  }
  async function mountPanel() {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(createElement(ContextPackPanel as any))
    })
    const unmount = () => {
      act(() => rootEl.unmount())
      container.remove()
    }
    return { container, unmount }
  }
  try {
    await loadLang('en')
    setLang('en')
    panelMode = 'admin'
    const admin = await mountPanel()
    await waitFor(() => admin.container.querySelector('[data-r592-package]') !== null, 'context pack panel')
    assert.ok(admin.container.querySelector('[data-r592-context-pack]'), 'panel section renders')
    assert.equal(admin.container.querySelector('[data-r592-used-tokens]')?.getAttribute('data-r592-used-tokens'), '240')
    assert.equal(admin.container.querySelector('[data-r592-used-tokens]')?.getAttribute('data-r592-limit-tokens'), '300')
    assert.ok(admin.container.querySelector('[data-r592-hash]')?.textContent?.includes('aaaaaaaaaaaaaaaa'), 'hash is shown')
    assert.ok(admin.container.querySelector('[data-r592-package]')?.textContent?.includes('# Context pack'), 'package preview is shown')
    assert.equal(admin.container.querySelectorAll('[data-r592-section]').length, 3, 'three sections are shown')
    const clippedItems = admin.container.querySelectorAll('[data-r592-clipped-item]')
    assert.equal(clippedItems.length, 3, 'all clipped items render')
    assert.equal(admin.container.querySelectorAll('[data-r592-reason="budget"]').length, 2, 'budget reason renders')
    assert.equal(admin.container.querySelectorAll('[data-r592-reason="trimmed-to-fit"]').length, 1, 'trimmed-to-fit reason renders')
    assert.ok(admin.container.querySelector('[data-r592-clipped]')?.textContent?.includes('no room in limit'))
    assert.ok(admin.container.querySelector('[data-r592-clipped]')?.textContent?.includes('shortened to fit'))
    const projectOptions = Array.from(admin.container.querySelectorAll('[data-r592-project] option')).map((opt) => opt.getAttribute('value'))
    assert.ok(projectOptions.includes('alpha') && projectOptions.includes('beta'), 'project filter lists projects')
    const periodOptions = Array.from(admin.container.querySelectorAll('[data-r592-period] option')).map((opt) => opt.getAttribute('value'))
    assert.deepEqual(periodOptions, ['24h', '7d', '30d', 'all'], 'period filter lists all periods')
    assert.ok(admin.container.querySelector('[data-r592-audit-row]')?.textContent?.includes('admin'), 'audit row shows actor')
    assert.ok(admin.container.querySelector('[data-r592-limit-source]')?.textContent?.includes('300'), 'active limit and source shown')

    // Filter change refetches with period + project.
    const periodEl = admin.container.querySelector('[data-r592-period]') as HTMLSelectElement
    await act(async () => {
      periodEl.value = '7d'
      periodEl.dispatchEvent(new win.Event('change', { bubbles: true }))
    })
    await waitFor(() => requestedUrls.some((url) => url.includes('period=7d')), 'period filter request')
    const projectEl = admin.container.querySelector('[data-r592-project]') as HTMLSelectElement
    await act(async () => {
      projectEl.value = 'alpha'
      projectEl.dispatchEvent(new win.Event('change', { bubbles: true }))
    })
    await waitFor(() => requestedUrls.some((url) => url.includes('period=7d') && url.includes('project=alpha')), 'project filter request')

    // Build button posts the filters and shows the saved notice.
    const buildBtn = admin.container.querySelector('[data-r592-build]') as HTMLButtonElement
    await act(async () => {
      buildBtn.click()
    })
    await waitFor(() => postBodies.length === 1, 'build request')
    assert.equal(postBodies[0]!.projectId, 'alpha')
    assert.equal(postBodies[0]!.period, '7d')
    await waitFor(() => admin.container.querySelector('[data-r592-notice]') !== null, 'saved notice')
    admin.unmount()

    panelMode = 'forbidden'
    const denied = await mountPanel()
    await act(async () => {
      await sleep(120)
    })
    assert.equal(denied.container.querySelector('[data-r592-context-pack]'), null, '403 hides the panel')
    assert.equal(denied.container.textContent?.includes('403'), false, '403 shows no error banner')
    denied.unmount()

    await loadLang('pl')
    setLang('pl')
    assert.equal(plural('r592.pack.count', 1), '1\u00A0pakiet')
    assert.equal(plural('r592.pack.count', 2), '2\u00A0pakiety')
    assert.equal(plural('r592.pack.count', 5), '5\u00A0pakietów')
    assert.equal(plural('r592.pack.count', 22), '22\u00A0pakiety')
    assert.equal(plural('r592.pack.clipped', 1), '1\u00A0fragment obcięty')
    assert.equal(plural('r592.pack.clipped', 2), '2\u00A0fragmenty obcięte')
    assert.equal(plural('r592.pack.clipped', 5), '5\u00A0fragmentów obciętych')
    assert.equal(plural('r592.pack.clipped', 22), '22\u00A0fragmenty obcięte')
    assert.equal(plural('r592.pack.sectionsClipped', 1), '1\u00A0sekcja z obcięciem')
    assert.equal(plural('r592.pack.sectionsClipped', 3), '3\u00A0sekcje z obcięciem')
    assert.equal(plural('r592.pack.sectionsClipped', 5), '5\u00A0sekcji z obcięciem')
    assert.equal(plural('r592.pack.limitsKeys', 1), '1\u00A0klucz z własnym limitem')
    assert.equal(plural('r592.pack.limitsKeys', 2), '2\u00A0klucze z własnym limitem')
    assert.equal(plural('r592.pack.limitsKeys', 5), '5\u00A0kluczy z własnym limitem')
    assert.equal(plural('r592.pack.limitsProjects', 1), '1\u00A0projekt z własnym limitem')
    assert.equal(plural('r592.pack.limitsProjects', 2), '2\u00A0projekty z własnym limitem')
    assert.equal(plural('r592.pack.limitsProjects', 5), '5\u00A0projektów z własnym limitem')

    // Render in Polish to prove the pluralized count and clipped summary.
    panelMode = 'admin'
    const plPanel = await mountPanel()
    await waitFor(() => plPanel.container.querySelector('[data-r592-count]') !== null, 'PL context pack panel')
    assert.equal(plPanel.container.querySelector('[data-r592-count]')?.textContent, '2\u00A0pakiety')
    const plClipped = plPanel.container.querySelector('[data-r592-clipped-count]')?.textContent ?? ''
    assert.ok(plClipped.includes('3\u00A0fragmenty obcięte'), `PL clipped count: ${plClipped}`)
    assert.ok(plClipped.includes('2\u00A0sekcje z obcięciem'), `PL sections count: ${plClipped}`)
    plPanel.unmount()

    // Six languages: every R592 key exists and is not empty in base + de/es/fr/uk parts.
    const baseEntries = (await import('../scripts/i18n-base.json')).default as Array<{ key: string; pl: string; en: string }>
    const baseR592 = baseEntries.filter((entry) => entry.key.startsWith('r592.pack.'))
    assert.equal(baseR592.length, 75, 'base has 75 R592 keys')
    for (const entry of baseR592) {
      assert.ok(entry.pl.trim().length > 0, `pl: ${entry.key}`)
      assert.ok(entry.en.trim().length > 0, `en: ${entry.key}`)
    }
    const parts: Record<string, Record<string, string>> = {
      de: (await import('../scripts/i18n-de/part-r592-context-pack.json')).default as Record<string, string>,
      es: (await import('../scripts/i18n-es/part-r592-context-pack.json')).default as Record<string, string>,
      fr: (await import('../scripts/i18n-fr/part-r592-context-pack.json')).default as Record<string, string>,
      uk: (await import('../scripts/i18n-uk/part-r592-context-pack.json')).default as Record<string, string>,
    }
    for (const [lang, catalog] of Object.entries(parts)) {
      assert.equal(Object.keys(catalog).length, 75, `${lang}: 75 R592 keys`)
      for (const entry of baseR592) {
        const value = catalog[entry.key]
        assert.ok(typeof value === 'string' && value.trim().length > 0, `${lang}: ${entry.key} is not empty`)
      }
    }
    console.log('PASS R592 panel: meter, clipped reasons, preview, filters, build, audit, 403 hide, PL plurals, six languages')
  } finally {
    globalThis.fetch = originalFetch
    dom.window.close()
  }
} finally {
  try {
    server?.kill('SIGTERM')
  } catch {
    // ignore
  }
  await new Promise((resolve) => setTimeout(resolve, 300))
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
}
