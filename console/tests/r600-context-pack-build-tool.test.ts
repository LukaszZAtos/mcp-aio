/**
 * R600 context_pack_build MCP product tool and budget settlement.
 *
 * Covers:
 * 1. Unit settlement: per-source allocated/used/returned rows and total
 *    allocated = hard limit; header + source allocations fill the limit.
 * 2. Real server: MCP context_pack_build returns the same package and hash as
 *    POST /api/context-packs/build for the same inputs; settlement sums to the
 *    limit; over-limit requests get a clear error; empty explicit sources do
 *    not crash; optional explicit sources work; audit row is written; GET
 *    /api/context-packs exposes the same settlement for the console panel.
 * 3. Rendered ContextPackPanel: table rows and total come from the real API
 *    response, with six-language labels present.
 *
 * Run from console/:
 *   npx tsx tests/r600-context-pack-build-tool.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  buildContextPack,
  type ContextPackSourceItem,
} from '../agent-env-mcp-server/src/lib/context-pack.js'
import { contextPackBudgetSettlement } from '../agent-env-mcp-server/src/lib/context-pack-settlement.js'
import { HandoverStore } from '../agent-env-mcp-server/src/store/handovers.js'
import { PromptHistoryStore } from '../agent-env-mcp-server/src/store/prompt-history.js'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'

type Json = Record<string, any>
const MODERN = '2026-07-28'

// ---- 1. Unit settlement arithmetic ----
{
  const sources: ContextPackSourceItem[] = [
    {
      id: 'h1',
      section: 'handovers',
      timestamp: '2026-12-31T11:00:00.000Z',
      title: 'Handover: release',
      body: 'summary and blocker details '.repeat(40),
      importance: 1.3,
    },
    {
      id: 'p1',
      section: 'prompts',
      timestamp: '2026-12-31T10:00:00.000Z',
      title: 'Prompt: deploy release',
      body: 'deploy the service and verify gates '.repeat(20),
      importance: 0.75,
    },
    {
      id: 't1',
      section: 'traces',
      timestamp: '2026-12-31T12:00:00.000Z',
      title: 'Trace: memory_list (ok)',
      body: 'tool memory_list release gates '.repeat(20),
      importance: 0.5,
    },
  ]
  const built = await buildContextPack({ query: 'release', limitTokens: 400, sources })
  const settlement = contextPackBudgetSettlement(built)
  assert.equal(settlement.rows.length, 3)
  assert.equal(settlement.total.allocatedTokens, 400)
  assert.equal(settlement.total.allocatedTokens, built.limitTokens)
  for (const row of settlement.rows) {
    assert.equal(row.returnedTokens, Math.max(0, row.allocatedTokens - row.usedTokens))
    assert.ok(row.usedTokens >= 0 && row.allocatedTokens >= 0 && row.returnedTokens >= 0)
  }
  assert.equal(
    settlement.rows.reduce((sum, row) => sum + row.allocatedTokens, 0),
    settlement.total.sourceAllocatedTokens,
  )
  assert.equal(
    settlement.total.sourceAllocatedTokens + settlement.total.headerTokens + settlement.total.unallocatedTokens,
    settlement.total.allocatedTokens,
    'source budgets + package header + unallocated fill the hard limit',
  )
  assert.equal(settlement.total.unallocatedTokens, 0, 'with data, all section budget is allocated to sources')
  assert.equal(settlement.total.usedTokens, built.usedTokens)
  assert.equal(settlement.total.returnedTokens, built.remainingTokens)
  console.log('PASS R600 unit: per-source allocated/used/returned rows and total sum to hard limit')
}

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
const home = await mkdtemp(join(tmpdir(), 'r600-server-'))
const workspace = await mkdtemp(join(tmpdir(), 'r600-server-ws-'))
const adminToken = 'r600-admin-token'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null

try {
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
    sessionId: 'r600-alpha-session',
    agent: 'r600-test',
    title: 'Alpha release handover',
    summary: 'Alpha release summary with details. '.repeat(20),
    done: ['R600 tool', 'R600 panel'],
    next: ['deploy and live check'],
    blockers: ['waiting for review'],
    projectId: 'alpha',
  })
  await handovers.save({
    sessionId: 'r600-beta-session',
    agent: 'r600-test',
    title: 'Beta release handover',
    summary: 'Beta project handover text that must stay out of alpha packs. '.repeat(10),
    done: ['beta work'],
    next: ['beta next'],
    projectId: 'beta',
  })
  const traces = new TraceStore(join(home, 'traces'), 4000)
  await traces.init()
  traces.record({
    sessionId: 'r600-alpha-trace',
    agent: 'r600-test',
    kind: 'tool',
    status: 'ok',
    tool: 'memory_list',
    durationMs: 12,
    tokens: 140,
    meta: { projectId: 'alpha' },
  })
  traces.record({
    sessionId: 'r600-alpha-trace',
    agent: 'r600-test',
    kind: 'tool',
    status: 'error',
    tool: 'memory_get',
    durationMs: 30,
    tokens: 160,
    error: 'alpha release lookup failed',
    meta: { projectId: 'alpha' },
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

  const created = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r600-agent-key', role: 'agent', scopes: ['mcp:call'], useDefaultBudget: false }),
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const agentToken = String(created.body.token)

  async function callTool(token: string, tool: string, args: Json = {}): Promise<{ status: number; result: Json; text: string; payload: Json }> {
    const res = await fetch(`${base}/mcp?profile=full&session=r600-${Date.now()}-${Math.random()}`, {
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
            'io.modelcontextprotocol/clientInfo': { name: 'r600-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const raw = await res.text()
    const payload = payloadOf(res.headers.get('content-type') ?? '', raw)
    const result = (payload.result ?? {}) as Json
    const text = ((result.content as Array<{ text?: string }> | undefined) ?? [])
      .map((block) => block.text ?? '')
      .join('\n')
    let parsed: Json = {}
    if (result.structuredContent && typeof result.structuredContent === 'object') parsed = result.structuredContent as Json
    else {
      try {
        parsed = JSON.parse(text) as Json
      } catch {
        parsed = {}
      }
    }
    return { status: res.status, result, text, payload: parsed }
  }

  // Real API build with the same inputs: same package and hash as the MCP tool.
  const apiBuilt = await api<Json>('/api/context-packs/build', {
    method: 'POST',
    body: JSON.stringify({ projectId: 'alpha', period: 'all', query: 'release', tokenBudget: 300 }),
  })
  assert.equal(apiBuilt.status, 201, JSON.stringify(apiBuilt.body))
  const apiPreview = apiBuilt.body.preview as Json
  assert.equal(apiPreview.limitTokens, 300)

  const mcp = await callTool(agentToken, 'context_pack_build', {
    task: 'release',
    tokenBudget: 300,
    projectId: 'alpha',
    period: 'all',
  })
  assert.equal(mcp.status, 200, mcp.text.slice(0, 300))
  assert.notEqual(mcp.result.isError, true, mcp.text.slice(0, 500))
  const built = mcp.payload
  assert.equal(built.ok, true)
  assert.equal(built.action, 'build')
  assert.equal(built.package, apiPreview.package, 'MCP tool returns the same package as POST /api/context-packs/build')
  assert.equal(built.hash, apiPreview.hash, 'MCP tool returns the same hash as the API for the same inputs')
  assert.equal(built.bytes, apiPreview.bytes)
  assert.equal(built.metrics.usedTokens, apiPreview.usedTokens)
  assert.equal(built.metrics.limitTokens, 300)
  assert.ok(built.packId, 'MCP tool stores the pack like the build endpoint')

  // Per-source settlement sums to the hard limit and is derived from real builder numbers.
  const settlement = built.settlement as Json
  assert.equal(settlement.rows.length, 3, 'settlement has one row per source')
  assert.equal(settlement.total.allocatedTokens, 300)
  assert.equal(settlement.total.allocatedTokens, built.metrics.limitTokens)
  assert.equal(
    settlement.rows.reduce((sum: number, row: Json) => sum + row.allocatedTokens, 0),
    settlement.total.sourceAllocatedTokens,
  )
  for (const row of settlement.rows) {
    assert.equal(row.returnedTokens, row.allocatedTokens - row.usedTokens)
    assert.ok(row.allocatedTokens >= 0 && row.usedTokens >= 0 && row.returnedTokens >= 0)
  }
  assert.equal(settlement.total.unallocatedTokens, 0)
  assert.equal(
    settlement.total.sourceAllocatedTokens + settlement.total.headerTokens,
    300,
    'source budgets plus package header sum to the limit',
  )
  assert.equal(settlement.total.usedTokens, built.metrics.usedTokens)
  assert.equal(settlement.total.returnedTokens, built.metrics.remainingTokens)
  for (const section of built.sections as Json[]) {
    const row = (settlement.rows as Json[]).find((entry) => entry.id === section.id)!
    assert.equal(row.allocatedTokens, section.budgetTokens)
    assert.equal(row.usedTokens, section.tokens)
  }

  // Over-limit requests are rejected with a clear, readable error.
  const over = await callTool(agentToken, 'context_pack_build', {
    task: 'release',
    tokenBudget: 4001,
  })
  assert.equal(over.status, 200)
  assert.equal(over.result.isError, true, 'over-limit request is an error result')
  assert.equal(over.payload.ok, false)
  assert.match(String(over.payload.code), /INVALID_ARGUMENTS|TOOL_ERROR/)
  assert.match(String(over.payload.message), /4000|4001/)
  assert.match(String(`${over.payload.message} ${over.payload.hint ?? ''}`), /tokenBudget|less than or equal to 4000|allowed range/i)
  const under = await callTool(agentToken, 'context_pack_build', {
    task: 'release',
    tokenBudget: 199,
  })
  assert.equal(under.result.isError, true, 'under-limit request is rejected')
  assert.equal(under.payload.ok, false)
  assert.match(String(under.payload.message), /greater than or equal to 200|200/)

  // Empty data does not crash the tool and stays inside the limit.
  const empty = await callTool(agentToken, 'context_pack_build', {
    task: 'empty workspace check',
    tokenBudget: 250,
    sources: [],
  })
  assert.equal(empty.status, 200)
  assert.notEqual(empty.result.isError, true, empty.text.slice(0, 400))
  const emptyBuilt = empty.payload
  assert.equal(emptyBuilt.ok, true)
  assert.equal(emptyBuilt.metrics.includedItems, 0)
  assert.ok(emptyBuilt.metrics.usedTokens > 0 && emptyBuilt.metrics.usedTokens <= 250)
  assert.ok(emptyBuilt.package.includes('# Context pack v1'))
  assert.equal(emptyBuilt.settlement.rows.length, 3)
  assert.ok(emptyBuilt.settlement.rows.every((row: Json) => row.allocatedTokens === 0 && row.usedTokens === 0 && row.returnedTokens === 0))
  assert.equal(emptyBuilt.settlement.total.allocatedTokens, 250)
  assert.equal(
    emptyBuilt.settlement.total.sourceAllocatedTokens +
      emptyBuilt.settlement.total.headerTokens +
      emptyBuilt.settlement.total.unallocatedTokens,
    250,
  )
  assert.ok(emptyBuilt.settlement.total.unallocatedTokens > 0, 'empty data leaves section budget unallocated')
  assert.equal(emptyBuilt.settlement.total.returnedTokens, 250 - emptyBuilt.metrics.usedTokens)

  // Optional explicit sources build from the caller's own local items.
  const explicit = await callTool(agentToken, 'context_pack_build', {
    task: 'explicit source release',
    tokenBudget: 360,
    sources: [
      {
        id: 'custom-h1',
        section: 'handovers',
        timestamp: '2026-12-31T11:00:00.000Z',
        title: 'Custom handover',
        body: 'custom explicit source body release '.repeat(12),
        importance: 1.2,
      },
      {
        id: 'custom-p1',
        section: 'prompts',
        timestamp: '2026-12-31T10:00:00.000Z',
        title: 'Custom prompt',
        body: 'custom explicit prompt body release '.repeat(12),
      },
    ],
  })
  assert.notEqual(explicit.result.isError, true, explicit.text.slice(0, 400))
  const explicitBuilt = explicit.payload
  assert.equal(explicitBuilt.ok, true)
  assert.ok(explicitBuilt.package.includes('Custom handover'), 'explicit source appears in the pack')
  assert.ok(!explicitBuilt.package.includes('Alpha release handover'), 'explicit sources bypass local stores')
  assert.equal(explicitBuilt.settlement.rows.length, 3)
  assert.equal(explicitBuilt.settlement.total.allocatedTokens, 360)
  assert.equal(
    explicitBuilt.settlement.total.sourceAllocatedTokens + explicitBuilt.settlement.total.headerTokens,
    360,
  )

  // Audit row for the MCP tool build.
  const audit = await api<Json>(`/api/config-audit?action=context_pack_build&target=context-pack:${built.hash}&limit=20`)
  assert.ok((audit.body.entries ?? []).some((entry: Json) => entry.after?.source === 'agent'), 'MCP tool build writes an audit row')

  // GET preview exposes the settlement used by the console panel.
  const previewResponse = await api<Json>('/api/context-packs?project=alpha&period=all&query=release')
  assert.equal(previewResponse.status, 200, JSON.stringify(previewResponse.body))
  const preview = previewResponse.body.preview as Json
  const previewSettlement = previewResponse.body.settlement as Json
  assert.equal(previewSettlement.total.allocatedTokens, preview.limitTokens)
  assert.equal(previewSettlement.rows.length, 3)
  for (const section of preview.sections as Json[]) {
    const row = (previewSettlement.rows as Json[]).find((entry) => entry.id === section.id)!
    assert.equal(row.allocatedTokens, section.budgetTokens)
    assert.equal(row.usedTokens, section.tokens)
    assert.equal(row.returnedTokens, section.budgetTokens - section.tokens)
  }
  console.log('PASS R600 server: MCP tool matches API package/hash, settlement sums to limit, over-limit errors, empty data, explicit sources, audit and GET settlement')

  // ---- 2. Rendered ContextPackPanel uses the real API settlement ----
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
  const { loadLang, setLang } = await import('../src/lib/i18n.ts')
  const ContextPackPanel = (await import('../src/components/ContextPackPanel.tsx')).default
  const originalFetch = globalThis.fetch
  const jsonResponse = (data: unknown, status = 200): Response =>
    new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.startsWith('/api/context-packs')) return jsonResponse(previewResponse.body)
    return jsonResponse({ ok: true })
  }) as typeof fetch
  const container = win.document.createElement('div')
  win.document.body.appendChild(container)
  const rootEl = createRoot(container)
  try {
    await loadLang('en')
    setLang('en')
    await act(async () => {
      rootEl.render(createElement(ContextPackPanel as any))
    })
    for (let i = 0; i < 160; i++) {
      if (container.querySelector('[data-r600-settlement]')) break
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25))
      })
    }
    const table = container.querySelector('[data-r600-settlement]')
    assert.ok(table, 'settlement table renders')
    const rows = container.querySelectorAll('[data-r600-settlement-row]')
    assert.equal(rows.length, 3, 'panel renders one row per source from the API settlement')
    for (const row of previewSettlement.rows as Json[]) {
      const domRow = container.querySelector(`[data-r600-settlement-row="${row.id}"]`)
      assert.ok(domRow, `panel renders row ${row.id}`)
      assert.equal(domRow.getAttribute('data-r600-allocated'), String(row.allocatedTokens))
      assert.equal(domRow.getAttribute('data-r600-used'), String(row.usedTokens))
      assert.equal(domRow.getAttribute('data-r600-returned'), String(row.returnedTokens))
    }
    const totalRow = container.querySelector('[data-r600-settlement-total]')
    assert.ok(totalRow, 'total row renders')
    assert.equal(totalRow.getAttribute('data-r600-allocated'), String(previewSettlement.total.allocatedTokens))
    assert.equal(totalRow.getAttribute('data-r600-used'), String(previewSettlement.total.usedTokens))
    assert.equal(totalRow.getAttribute('data-r600-returned'), String(previewSettlement.total.returnedTokens))
    assert.ok(container.querySelector('[data-r600-settlement-note]')?.textContent?.includes(String(preview.limitTokens)))
    console.log('PASS R600 panel: settlement table rows and total render from the real API settlement')
  } finally {
    globalThis.fetch = originalFetch
    act(() => rootEl.unmount())
    container.remove()
  }
} finally {
  if (server) {
    server.kill('SIGTERM')
    await new Promise<void>((resolve) => {
      if (server!.exitCode !== null) return resolve()
      const timer = setTimeout(() => {
        server!.kill('SIGKILL')
        resolve()
      }, 3000)
      server!.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
console.log('PASS R600: MCP context_pack_build, settlement, console dispatch and tests')
