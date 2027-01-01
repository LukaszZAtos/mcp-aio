/**
 * R601 SEP-2792 leftovers: fail-closed HeaderMismatch, header/language cache
 * keys and the -32020 rejection counter beside header metering.
 *
 * Covers:
 * 1. Gateway cache key includes resolved/requested acceptLanguage language and
 *    Mcp-Method/Mcp-Name; one shared cache keeps two languages and two
 *    Mcp-Name values isolated.
 * 2. Real server (default error mode): bad Mcp-Method/Mcp-Name and missing
 *    Mcp-Method/Mcp-Name on modern 2026-07-28 requests answer HTTP 400 with
 *    JSON-RPC -32020, HEADER_MISMATCH and a readable message; legacy clients
 *    without headers still work.
 * 3. Admin overview API returns real -32020 rejection counts; the rendered
 *    HeaderMeteringPanel shows them from that real API response.
 *
 * Run from console/:
 *   npx tsx tests/r601-sep-2792-mismatch-cache.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  computeGatewayCacheKey,
  GatewayResponseCache,
} from '../agent-env-mcp-server/src/lib/gateway-cache.js'

type Json = Record<string, any>
const MODERN = '2026-07-28'

// ---- 1. Cache key and one shared cache isolation ----
{
  const cacheDir = await mkdtemp(join(tmpdir(), 'r601-cache-'))
  try {
    const base = {
      callerIdentity: 'tok_r601',
      profile: 'full',
      scopes: ['user'],
      toolName: 'memory_get',
      args: { key: 'alpha', nested: { b: 2, a: 1 } },
      mcpMethod: 'tools/call',
      mcpName: 'memory_get',
    }
    const pl = computeGatewayCacheKey({ ...base, language: 'pl', acceptLanguage: 'pl, en;q=0.9' })
    const de = computeGatewayCacheKey({ ...base, language: 'de', acceptLanguage: 'de' })
    const plReordered = computeGatewayCacheKey({
      ...base,
      args: { nested: { a: 1, b: 2 }, key: 'alpha' },
      language: 'pl',
      acceptLanguage: 'pl, en;q=0.9',
    })
    assert.equal(pl, plReordered, 'same language and headers keep the same key across reordered args')
    assert.notEqual(pl, de, 'two acceptLanguage languages produce two cache keys')
    assert.notEqual(
      computeGatewayCacheKey({ ...base, acceptLanguage: 'pl' }),
      computeGatewayCacheKey({ ...base, acceptLanguage: 'de' }),
      'acceptLanguage alone changes the cache key',
    )
    assert.notEqual(
      pl,
      computeGatewayCacheKey({ ...base, language: 'pl', acceptLanguage: 'pl, en;q=0.9', mcpName: 'memory_list' }),
      'a different Mcp-Name produces a different cache key',
    )
    assert.notEqual(
      pl,
      computeGatewayCacheKey({ ...base, language: 'pl', acceptLanguage: 'pl, en;q=0.9', mcpMethod: 'tools/list' }),
      'a different Mcp-Method produces a different cache key',
    )

    const cache = new GatewayResponseCache(cacheDir)
    const now = 1_000_000
    await cache.updatePolicy({
      enabled: true,
      defaultTtlMs: 30_000,
      maxEntries: 20,
      maxEntryBytes: 8192,
      toolTtlOverrides: {},
    })
    const plReq = { ...base, language: 'pl', acceptLanguage: 'pl, en;q=0.9' }
    const deReq = { ...base, language: 'de', acceptLanguage: 'de' }
    const otherNameReq = { ...base, language: 'pl', acceptLanguage: 'pl, en;q=0.9', mcpName: 'memory_list' }
    await cache.set(plReq, { content: [{ type: 'text', text: 'Odpowiedz PL' }] }, now)
    await cache.set(deReq, { content: [{ type: 'text', text: 'Antwort DE' }] }, now)
    await cache.set(otherNameReq, { content: [{ type: 'text', text: 'PL memory_list' }] }, now)

    const hitPl = await cache.get<{ content: Array<{ type: string; text: string }> }>(plReq, now + 1000)
    assert.equal(hitPl.hit, true)
    if (hitPl.hit) assert.equal(hitPl.value.content[0]?.text, 'Odpowiedz PL')
    const hitDe = await cache.get<{ content: Array<{ type: string; text: string }> }>(deReq, now + 1000)
    assert.equal(hitDe.hit, true)
    if (hitDe.hit) assert.equal(hitDe.value.content[0]?.text, 'Antwort DE')
    const hitOtherName = await cache.get<{ content: Array<{ type: string; text: string }> }>(otherNameReq, now + 1000)
    assert.equal(hitOtherName.hit, true)
    if (hitOtherName.hit) assert.equal(hitOtherName.value.content[0]?.text, 'PL memory_list')

    const missLanguage = await cache.get({ ...plReq, language: 'fr', acceptLanguage: 'fr' }, now + 1000)
    assert.equal(missLanguage.hit, false, 'a third language misses in the shared cache')
    const missName = await cache.get({ ...plReq, mcpName: 'unknown_tool' }, now + 1000)
    assert.equal(missName.hit, false, 'a new Mcp-Name misses in the shared cache')
    const snap = await cache.snapshot(now + 2000)
    assert.equal(snap.stats.activeEntries, 3, 'two languages and two Mcp-Name variants stay as separate entries')
    console.log('PASS R601 cache: acceptLanguage language and Mcp-Method/Mcp-Name isolate entries in one shared cache')
  } finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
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
const home = await mkdtemp(join(tmpdir(), 'r601-headers-'))
const workspace = await mkdtemp(join(tmpdir(), 'r601-headers-ws-'))
const adminToken = 'r601-headers-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
const serverStderr: string[] = []
const serverEnv: Record<string, string | undefined> = {
  ...process.env,
  NODE_ENV: 'test',
  PORT: String(port),
  AGENT_ENV_HOME: home,
  AGENT_ENV_WORKSPACE_DIR: workspace,
  AGENT_ENV_UI_TOKEN: adminToken,
  AGENT_ENV_DEMO: '',
  AGENT_ENV_SKILL_SYNC: '0',
  MCP_USER_LANGUAGE: 'on',
  AGENT_ENV_GATEWAY_CACHE_ENABLED: '1',
}
delete serverEnv.MCP_HEADER_MISMATCH_MODE
delete serverEnv.AGENT_ENV_MCP_HEADER_MISMATCH_MODE
try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env: serverEnv as NodeJS.ProcessEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stderr?.on('data', (chunk: Buffer) => serverStderr.push(chunk.toString('utf8')))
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
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  const api = async <T>(path: string, token = adminToken, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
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

  const keyRes = await api<Json>('/api/tokens', adminToken, {
    method: 'POST',
    body: JSON.stringify({ label: 'r601-header-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(keyRes.status, 201, JSON.stringify(keyRes.body))
  const token = String(keyRes.body.token)

  const modernMeta = {
    'io.modelcontextprotocol/protocolVersion': MODERN,
    'io.modelcontextprotocol/clientInfo': { name: 'r601-header-test', version: '1.0.0' },
    'io.modelcontextprotocol/clientCapabilities': {},
  }

  async function postMcp(body: Json, headers: Record<string, string>): Promise<{ status: number; payload: Json; text: string }> {
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        ...headers,
      },
      body: JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, payload: payloadOf(res.headers.get('content-type') ?? '', text) as Json, text }
  }

  // ---- 2. Fail closed on bad and missing routing headers (modern) ----
  const badMethod = await postMcp(
    { jsonrpc: '2.0', id: 6001, method: 'tools/list', params: { _meta: modernMeta } },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call' },
  )
  assert.equal(badMethod.status, 400, badMethod.text)
  assert.equal(badMethod.payload.jsonrpc, '2.0')
  assert.equal(badMethod.payload.error?.code, -32020)
  assert.match(String(badMethod.payload.error?.message), /Header mismatch/)
  assert.match(String(badMethod.payload.error?.message), /Mcp-Method header=tools\/call/)
  assert.match(String(badMethod.payload.error?.message), /body method=tools\/list/)
  assert.equal(badMethod.payload.error?.data?.code, 'HEADER_MISMATCH')
  assert.equal(badMethod.payload.error?.data?.mismatch?.method?.header, 'tools/call')
  assert.equal(badMethod.payload.error?.data?.mismatch?.method?.body, 'tools/list')

  const badName = await postMcp(
    {
      jsonrpc: '2.0',
      id: 6002,
      method: 'tools/call',
      params: { name: 'memory_list', arguments: { limit: 1 }, _meta: modernMeta },
    },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call', 'Mcp-Name': 'wrong_tool_name' },
  )
  assert.equal(badName.status, 400, badName.text)
  assert.equal(badName.payload.error?.code, -32020)
  assert.match(String(badName.payload.error?.message), /Mcp-Name header=wrong_tool_name/)
  assert.match(String(badName.payload.error?.message), /body name=memory_list/)
  assert.equal(badName.payload.error?.data?.code, 'HEADER_MISMATCH')

  const missingMethod = await postMcp(
    { jsonrpc: '2.0', id: 6003, method: 'tools/list', params: { _meta: modernMeta } },
    { 'MCP-Protocol-Version': MODERN },
  )
  assert.equal(missingMethod.status, 400, missingMethod.text)
  assert.equal(missingMethod.payload.error?.code, -32020)
  assert.equal(missingMethod.payload.error?.data?.code, 'HEADER_MISMATCH')
  assert.equal(missingMethod.payload.error?.data?.missing?.method, true)
  assert.equal(missingMethod.payload.error?.data?.missing?.name, false)
  assert.equal(missingMethod.payload.error?.data?.mismatch?.method?.header, null)
  assert.equal(missingMethod.payload.error?.data?.mismatch?.method?.body, 'tools/list')
  assert.match(String(missingMethod.payload.error?.message), /missing required Mcp-Method/i)
  assert.match(String(missingMethod.payload.error?.message), /Mcp-Method header=absent/)

  const missingName = await postMcp(
    {
      jsonrpc: '2.0',
      id: 6004,
      method: 'tools/call',
      params: { name: 'memory_list', arguments: { limit: 1 }, _meta: modernMeta },
    },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call' },
  )
  assert.equal(missingName.status, 400, missingName.text)
  assert.equal(missingName.payload.error?.code, -32020)
  assert.equal(missingName.payload.error?.data?.code, 'HEADER_MISMATCH')
  assert.equal(missingName.payload.error?.data?.missing?.method, false)
  assert.equal(missingName.payload.error?.data?.missing?.name, true)
  assert.equal(missingName.payload.error?.data?.mismatch?.name?.header, null)
  assert.equal(missingName.payload.error?.data?.mismatch?.name?.body, 'memory_list')
  assert.match(String(missingName.payload.error?.message), /missing required Mcp-Name/i)
  assert.match(String(missingName.payload.error?.message), /Mcp-Name header=absent/)

  // Warning logs name the missing headers and body values.
  let logHasMissing = false
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const log = serverStderr.join('')
    if (
      log.includes('mcp header/body mismatch (missing required Mcp-Method)') &&
      log.includes('Mcp-Method header=absent body=tools/list') &&
      log.includes('mcp header/body mismatch (missing required Mcp-Name)') &&
      log.includes('Mcp-Name header=absent body=memory_list')
    ) {
      logHasMissing = true
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.ok(logHasMissing, `missing-header warning logs exist; got ${serverStderr.join('').slice(-1600)}`)

  // Matching modern headers still succeed; Mcp-Name stays optional for tools/list.
  const matchingList = await postMcp(
    { jsonrpc: '2.0', id: 6005, method: 'tools/list', params: { _meta: modernMeta } },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/list' },
  )
  assert.equal(matchingList.status, 200, matchingList.text)
  assert.ok(Array.isArray(matchingList.payload.result?.tools))
  const matchingCall = await postMcp(
    {
      jsonrpc: '2.0',
      id: 6006,
      method: 'tools/call',
      params: { name: 'memory_list', arguments: { limit: 1 }, _meta: modernMeta },
    },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call', 'Mcp-Name': 'memory_list' },
  )
  assert.equal(matchingCall.status, 200, matchingCall.text)
  assert.notEqual(matchingCall.payload.result?.isError, true)

  // Legacy 2025 clients that omit the routing headers keep body-fallback.
  const legacyList = await postMcp({ jsonrpc: '2.0', id: 6007, method: 'tools/list', params: {} }, {})
  assert.equal(legacyList.status, 200, legacyList.text)
  assert.ok(Array.isArray(legacyList.payload.result?.tools))

  // ---- 3. Real API rejection count and rendered panel badge ----
  const overview = await api<Json>('/api/metering/headers/overview?period=24h')
  assert.equal(overview.status, 200, JSON.stringify(overview.body))
  const overviewBody = overview.body
  assert.equal(overviewBody.policy.mode, 'error')
  assert.equal(overviewBody.policy.rejected, 4, 'four fail-closed -32020 rejections are counted from real request handling')
  assert.equal(overviewBody.policy.logOnlyAllowed, 0)
  assert.equal(overviewBody.policy.mismatches, 4)
  assert.equal(overviewBody.policy.methodMismatches, 2)
  assert.equal(overviewBody.policy.nameMismatches, 2)
  assert.equal(overviewBody.summary.mismatch.rejected, 4)
  assert.equal(overviewBody.summary.mismatch.traced, 0)
  assert.equal(overviewBody.summary.mismatch.total, 4)
  const buckets = new Map((overviewBody.methodBreakdown as Json[]).map((row) => [row.bucket, row]))
  assert.equal(buckets.get('tools/call')?.rejected, 2)
  assert.equal(buckets.get('tools/list')?.rejected, 2)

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
  const HeaderMeteringPanel = (await import('../src/components/HeaderMeteringPanel.tsx')).default
  const originalFetch = globalThis.fetch
  const jsonResponse = (data: unknown, status = 200): Response =>
    new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.startsWith('/api/metering/headers/overview')) return jsonResponse(overviewBody)
    return jsonResponse({ ok: true })
  }) as typeof fetch
  const container = win.document.createElement('div')
  win.document.body.appendChild(container)
  const rootEl = createRoot(container)
  try {
    await loadLang('en')
    setLang('en')
    await act(async () => {
      rootEl.render(createElement(HeaderMeteringPanel as any))
    })
    for (let i = 0; i < 160; i += 1) {
      if (container.querySelector('[data-header-metering-rejected32020]')) break
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25))
      })
    }
    const badge = container.querySelector('[data-header-metering-rejected32020]')
    assert.ok(badge, 'panel renders the -32020 rejection badge beside header metering')
    assert.equal(badge.getAttribute('data-header-metering-rejected32020'), '4')
    assert.match(String(badge.textContent), /-32020/)
    assert.match(String(badge.textContent), /Rejected/)
    assert.match(String(badge.textContent), /4/)
    const policyRejected = container.querySelector('[data-policy-rejected]')
    assert.ok(policyRejected, 'policy line keeps the rejection counter')
    assert.equal(policyRejected.getAttribute('data-policy-rejected'), '4')
    assert.match(String(policyRejected.textContent), /-32020/)
    assert.ok(badge.parentElement?.querySelector('[data-header-metering-mismatches]'))
    assert.ok(badge.parentElement?.querySelector('[data-header-metering-missing]'))
    console.log('PASS R601 panel: -32020 rejection count renders beside header metering from the real overview API')
  } finally {
    globalThis.fetch = originalFetch
    act(() => rootEl.unmount())
    container.remove()
  }
  // ---- 4. Runtime gateway cache: two languages and two Mcp-Name headers ----
  const purge = await api<Json>('/api/operator/gateway-cache/purge', adminToken, {
    method: 'POST',
    body: JSON.stringify({}),
  })
  assert.equal(purge.status, 200, JSON.stringify(purge.body))
  const cacheBefore = await api<Json>('/api/operator/gateway-cache')
  assert.equal(cacheBefore.status, 200, JSON.stringify(cacheBefore.body))
  assert.equal(cacheBefore.body.policy.enabled, true)
  assert.equal(cacheBefore.body.stats.activeEntries, 0)
  const baseHits = Number(cacheBefore.body.stats.hits)
  const baseMisses = Number(cacheBefore.body.stats.misses)
  const lookupCall = async (lang: string, mcpName: string): Promise<Json> => {
    const res = await postMcp(
      {
        jsonrpc: '2.0',
        id: 6100 + Math.floor(Math.random() * 1000),
        method: 'tools/call',
        params: {
          name: 'capability_lookup',
          arguments: { query: 'symbol search' },
          _meta: { ...modernMeta, 'io.modelcontextprotocol/acceptLanguage': lang },
        },
      },
      { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call', 'Mcp-Name': mcpName },
    )
    assert.equal(res.status, 200, res.text)
    assert.notEqual(res.payload.result?.isError, true, res.text)
    return res.payload.result as Json
  }
  const plLookup = await lookupCall('pl', 'capability_lookup')
  const deLookup = await lookupCall('de', 'capability_lookup')
  assert.equal(plLookup._meta?.['io.modelcontextprotocol/contentLanguage'], 'pl')
  assert.equal(deLookup._meta?.['io.modelcontextprotocol/contentLanguage'], 'de')
  assert.notEqual(
    JSON.stringify(plLookup.structuredContent ?? plLookup.content),
    JSON.stringify(deLookup.structuredContent ?? deLookup.content),
    'two languages return different cached content from the same shared cache',
  )
  const plLookupHit = await lookupCall('pl', 'capability_lookup')
  assert.equal(plLookupHit._meta?.['io.modelcontextprotocol/contentLanguage'], 'pl')
  const deLookupHit = await lookupCall('de', 'capability_lookup')
  assert.equal(deLookupHit._meta?.['io.modelcontextprotocol/contentLanguage'], 'de')
  const cacheLang = await api<Json>('/api/operator/gateway-cache')
  assert.equal(cacheLang.body.stats.activeEntries, 2, 'two languages are two entries in the shared cache')
  assert.equal(Number(cacheLang.body.stats.misses) - baseMisses, 2)
  assert.equal(Number(cacheLang.body.stats.hits) - baseHits, 2)

  const toLogOnly = await api<Json>('/api/mcp/headers/config', adminToken, {
    method: 'PUT',
    body: JSON.stringify({ mode: 'log-only' }),
  })
  assert.equal(toLogOnly.status, 200, JSON.stringify(toLogOnly.body))
  const nameA = await lookupCall('en', 'header_alpha')
  const nameB = await lookupCall('en', 'header_beta')
  assert.equal(nameA._meta?.['io.modelcontextprotocol/contentLanguage'], 'en')
  assert.equal(nameB._meta?.['io.modelcontextprotocol/contentLanguage'], 'en')
  const nameA2 = await lookupCall('en', 'header_alpha')
  const nameB2 = await lookupCall('en', 'header_beta')
  assert.equal(nameA2._meta?.['io.modelcontextprotocol/contentLanguage'], 'en')
  assert.equal(nameB2._meta?.['io.modelcontextprotocol/contentLanguage'], 'en')
  const cacheHeaders = await api<Json>('/api/operator/gateway-cache')
  assert.equal(cacheHeaders.body.stats.activeEntries, 4, 'two Mcp-Name headers add two isolated entries in the same cache')
  assert.equal(Number(cacheHeaders.body.stats.misses) - baseMisses, 4)
  assert.equal(Number(cacheHeaders.body.stats.hits) - baseHits, 4)
  console.log('PASS R601 runtime cache: two languages and two Mcp-Name headers stay isolated in one shared cache')

  console.log('PASS R601: fail-closed HeaderMismatch, language/header cache keys, -32020 overview and panel')
} finally {
  if (server && server.exitCode === null) {
    await new Promise<void>((done) => {
      const timer = setTimeout(() => {
        server!.kill('SIGKILL')
        done()
      }, 5000)
      server!.once('exit', () => {
        clearTimeout(timer)
        done()
      })
      server!.kill('SIGTERM')
    })
  }
  await rm(home, { recursive: true, force: true }).catch(() => undefined)
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
}
