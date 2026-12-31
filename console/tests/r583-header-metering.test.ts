/**
 * R583 SEP-2243 header-keyed metering and export regression suite.
 *
 * Four scenarios over a real server in log-only mismatch mode:
 * 1. matching Mcp-Method/Mcp-Name headers key the call;
 * 2. missing headers fall back to the JSON-RPC body;
 * 3. a header/body mismatch stays visible as a separate counter;
 * 4. metering export filters by method/name, honours the row limit and
 *    carries the export version (JSON and CSV).
 *
 * Run from console/:
 *   npx tsx tests/r583-header-metering.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, any>
const MODERN = '2026-07-28'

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
const home = await mkdtemp(join(tmpdir(), 'r583-metering-'))
const workspace = await mkdtemp(join(tmpdir(), 'r583-metering-ws-'))
const adminToken = 'r583-metering-admin'
const base = `http://127.0.0.1:${port}`
let server: ChildProcess | null = null
try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx'), ['server.ts'], {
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
      MCP_HEADER_MISMATCH_MODE: 'log-only',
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
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T; headers: Headers }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
    })
    const text = await res.text()
    let body: unknown = null
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
    return { status: res.status, body: body as T, headers: res.headers }
  }

  const rpc = async (
    token: string,
    bodyName: string,
    headers?: { method?: string; name?: string },
  ): Promise<{ status: number; payload: Json; text: string }> => {
    const modern = headers !== undefined
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      ...(modern ? { 'MCP-Protocol-Version': MODERN } : {}),
    }
    if (headers?.method !== undefined) h['Mcp-Method'] = headers.method
    if (headers?.name !== undefined) h['Mcp-Name'] = headers.name
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: bodyName,
          arguments: bodyName === 'memory_list' ? { limit: 1 } : {},
          ...(modern
            ? {
                _meta: {
                  'io.modelcontextprotocol/protocolVersion': MODERN,
                  'io.modelcontextprotocol/clientInfo': { name: 'r583-metering-test', version: '1.0.0' },
                  'io.modelcontextprotocol/clientCapabilities': {},
                },
              }
            : {}),
        },
      }),
    })
    const text = await res.text()
    return { status: res.status, payload: payloadOf(res.headers.get('content-type') ?? '', text), text }
  }

  const keyRes = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r583-metering-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(keyRes.status, 201, JSON.stringify(keyRes.body))
  const keyId = String(keyRes.body.record.id)
  const token = String(keyRes.body.token)

  // ---- Scenario 1: matching headers key the call ----
  const matching = await rpc(token, 'memory_list', { method: 'tools/call', name: 'memory_list' })
  assert.equal(matching.status, 200, matching.text)
  const traceAfterMatching = await api<Json>(`/api/traces?tool=memory_list&limit=20`)
  assert.equal(traceAfterMatching.status, 200)
  const matchingEvent = (traceAfterMatching.body.events as Json[]).find((event) => event.tokenId === keyId)
  assert.ok(matchingEvent, 'matching call trace exists')
  assert.equal(matchingEvent.mcpMethod, 'tools/call')
  assert.equal(matchingEvent.mcpName, 'memory_list')
  assert.equal(matchingEvent.mcpAttribution, 'header')
  assert.equal(matchingEvent.mcpHeaderMismatch, false)
  assert.equal(matchingEvent.meta?.mcpMeteringSource, 'header')

  // ---- Scenario 2: missing headers fall back to the JSON-RPC body ----
  const headerless = await rpc(token, 'memory_list')
  assert.equal(headerless.status, 200, headerless.text)
  const traceAfterHeaderless = await api<Json>(`/api/traces?tool=memory_list&limit=20`)
  const headerlessEvent = (traceAfterHeaderless.body.events as Json[]).find(
    (event) => event.tokenId === keyId && event.mcpAttribution === 'body-fallback',
  )
  assert.ok(headerlessEvent, 'headerless call trace exists')
  assert.equal(headerlessEvent.mcpMethod, 'tools/call')
  assert.equal(headerlessEvent.mcpName, 'memory_list')
  assert.equal(headerlessEvent.mcpHeaderMismatch, false)
  assert.equal(headerlessEvent.meta?.mcpMeteringSource, 'body-fallback')

  // ---- Scenario 3: a header/body mismatch stays a separate indicator ----
  const mismatched = await rpc(token, 'memory_list', { method: 'tools/call', name: 'memory_get' })
  assert.equal(mismatched.status, 200, `log-only mismatch must pass: ${mismatched.text}`)
  const traceAfterMismatch = await api<Json>(`/api/traces?tool=memory_list&limit=20`)
  const mismatchEvent = (traceAfterMismatch.body.events as Json[]).find(
    (event) => event.tokenId === keyId && event.mcpAttribution === 'header-mismatch',
  )
  assert.ok(mismatchEvent, 'mismatch call trace exists')
  assert.equal(mismatchEvent.mcpMethod, 'tools/call')
  assert.equal(mismatchEvent.mcpName, 'memory_get', 'header value wins over body on mismatch')
  assert.equal(mismatchEvent.tool, 'memory_list', 'body tool still ran')
  assert.equal(mismatchEvent.mcpHeaderMismatch, true)
  assert.equal(mismatchEvent.meta?.mcpMeteringSource, 'header-mismatch')

  const meterMismatch = await api<Json>(`/api/metering/headers?method=tools%2Fcall&name=memory_get`)
  assert.equal(meterMismatch.status, 200, JSON.stringify(meterMismatch.body))
  assert.equal(meterMismatch.body.ok, true)
  assert.equal(meterMismatch.body.summary.calls, 1)
  assert.equal(meterMismatch.body.summary.mismatch.traced, 1)
  assert.equal(meterMismatch.body.summary.mismatch.total >= 1, true)
  assert.equal(meterMismatch.body.rows[0]?.source, 'header-mismatch')
  assert.equal(meterMismatch.body.rows[0]?.mismatches, 1)

  // Budget counters carry the same header attribution without changing limits.
  const budgetRes = await api<Json>('/api/token-budgets')
  assert.equal(budgetRes.status, 200)
  const keyRow = (budgetRes.body.items as Json[]).find((row) => row.tokenId === keyId)
  assert.ok(keyRow, 'metering key has a budget row')
  assert.equal(keyRow.snapshot?.calls, 3)
  assert.equal(keyRow.snapshot?.limitCalls, 1000, 'default policy limit unchanged')
  assert.equal(keyRow.snapshot?.byMethod?.['tools/call']?.calls, 3)
  assert.equal(keyRow.snapshot?.byName?.['memory_list']?.calls, 2)
  assert.equal(keyRow.snapshot?.byName?.['memory_get']?.calls, 1)
  assert.equal(keyRow.snapshot?.byName?.['memory_get']?.mismatches, 1)

  // ---- Scenario 4: export filter, row limit and export version ----
  const filteredJson = await api<Json>(`/api/metering/headers?format=json&method=tools%2Fcall&name=memory_list&limit=200`)
  assert.equal(filteredJson.status, 200, JSON.stringify(filteredJson.body))
  assert.equal(filteredJson.headers.get('x-mcp-aio-export-version'), '1')
  assert.equal(filteredJson.body.exportVersion, 1)
  assert.equal(filteredJson.body.filters.method, 'tools/call')
  assert.equal(filteredJson.body.filters.name, 'memory_list')
  assert.equal(filteredJson.body.summary.calls, 2, 'only matching header/fallback calls are in the filter')
  assert.equal(filteredJson.body.summary.mismatch.traced, 0)
  assert.deepEqual(
    (filteredJson.body.rows as Json[]).map((row) => row.source).sort(),
    ['body-fallback', 'header'],
  )
  assert.ok((filteredJson.body.rows as Json[]).every((row) => row.method === 'tools/call' && row.name === 'memory_list'))

  const limitedJson = await api<Json>(`/api/metering/headers?format=json&name=memory_list&limit=1`)
  assert.equal(limitedJson.status, 200)
  assert.equal(limitedJson.body.exportVersion, 1)
  assert.equal((limitedJson.body.rows as Json[]).length, 1)
  assert.equal(limitedJson.body.paging.limit, 1)
  assert.equal(limitedJson.body.paging.truncated, true)
  assert.equal(limitedJson.headers.get('x-mcp-aio-rows-truncated'), 'true')

  const csvRes = await fetch(`${base}/api/metering/headers?format=csv&method=tools%2Fcall&name=memory_list&limit=1`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(csvRes.status, 200)
  assert.equal(csvRes.headers.get('x-mcp-aio-export-version'), '1')
  assert.match(String(csvRes.headers.get('content-disposition')), /mcp-metering-headers-.*\.csv/)
  const csvText = await csvRes.text()
  const csvLines = csvText.trim().split('\n')
  assert.equal(csvLines.length, 2, 'header row + one limited row')
  assert.match(csvLines[0]!, /^export_version,key_id,method,name,source,calls,errors,tokens,result_tokens,cost_usd,mismatches,duration_ms,p50_ms,p95_ms,last_call_at$/)
  assert.ok(csvLines[1]!.startsWith('1,'), 'row carries the export version')
  assert.ok(csvLines[1]!.includes(',tools/call,memory_list,'))

  const wrongFilter = await api<Json>(`/api/metering/headers?format=json&method=prompts%2Fget&name=memory_list`)
  assert.equal(wrongFilter.status, 200)
  assert.equal(wrongFilter.body.summary.calls, 0)
  assert.deepEqual(wrongFilter.body.rows, [])

  console.log('PASS R583 header-keyed metering: matching headers, body fallback, mismatch indicator and filtered export')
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
