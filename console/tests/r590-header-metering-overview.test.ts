/**
 * R590 SEP-2243 header metering follow-up regression suite.
 *
 * Over a real server in log-only mismatch mode:
 * 1. metrics grow per method and per tool name (tools/call, tools/list, other);
 * 2. a header/body mismatch stays a counter, not a call error;
 * 3. a missing header falls back to the body and does not break the call;
 * 4. Costs overview returns method buckets, top tools by calls and cost, period
 *    filter and mismatch policy with audit examples;
 * 5. non-admin callers get 403 on the admin-only overview endpoint.
 *
 * Run from console/:
 *   npx tsx tests/r590-header-metering-overview.test.ts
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
const home = await mkdtemp(join(tmpdir(), 'r590-metering-'))
const workspace = await mkdtemp(join(tmpdir(), 'r590-metering-ws-'))
const adminToken = 'r590-metering-admin'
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

  const api = async <T>(path: string, token = adminToken, init: RequestInit = {}): Promise<{ status: number; body: T; headers: Headers }> => {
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
    return { status: res.status, body: body as T, headers: res.headers }
  }

  const rpc = async (
    token: string,
    bodyMethod: string,
    bodyNameOrUri: string | null,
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
    const params: Record<string, unknown> = bodyMethod === 'tools/call'
      ? { name: bodyNameOrUri, arguments: bodyNameOrUri === 'memory_list' ? { limit: 1 } : {} }
      : bodyMethod === 'resources/read'
        ? { uri: bodyNameOrUri }
        : bodyMethod === 'prompts/list'
          ? {}
          : {}
    if (modern) {
      params._meta = {
        'io.modelcontextprotocol/protocolVersion': MODERN,
        'io.modelcontextprotocol/clientInfo': { name: 'r590-metering-test', version: '1.0.0' },
        'io.modelcontextprotocol/clientCapabilities': {},
      }
    }
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: bodyMethod, params }),
    })
    const text = await res.text()
    return { status: res.status, payload: payloadOf(res.headers.get('content-type') ?? '', text), text }
  }

  const keyRes = await api<Json>('/api/tokens', adminToken, {
    method: 'POST',
    body: JSON.stringify({ label: 'r590-metering-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(keyRes.status, 201, JSON.stringify(keyRes.body))
  const token = String(keyRes.body.token)

  // ---- 403 for a caller without admin permission ----
  const forbidden = await api<Json>('/api/metering/headers/overview?period=24h', token)
  assert.equal(forbidden.status, 403, JSON.stringify(forbidden.body))

  // ---- Calls: matching, missing header, mismatch and non-tool methods ----
  const matching1 = await rpc(token, 'tools/call', 'memory_list', { method: 'tools/call', name: 'memory_list' })
  assert.equal(matching1.status, 200, matching1.text)
  const matching2 = await rpc(token, 'tools/call', 'memory_list', { method: 'tools/call', name: 'memory_list' })
  assert.equal(matching2.status, 200, matching2.text)
  const matchingGet = await rpc(token, 'tools/call', 'memory_get', { method: 'tools/call', name: 'memory_get' })
  assert.equal(matchingGet.status, 200, matchingGet.text)
  const headerless = await rpc(token, 'tools/call', 'memory_list')
  assert.equal(headerless.status, 200, `missing header must not break the call: ${headerless.text}`)
  const mismatched = await rpc(token, 'tools/call', 'memory_list', { method: 'tools/call', name: 'memory_get' })
  assert.equal(mismatched.status, 200, `log-only mismatch must not fail the call: ${mismatched.text}`)
  const toolsList = await rpc(token, 'tools/list', null, { method: 'tools/list' })
  assert.equal(toolsList.status, 200, toolsList.text)
  const promptsList = await rpc(token, 'prompts/list', null, { method: 'prompts/list' })
  assert.ok([200, 400].includes(promptsList.status), `prompts/list handled: ${promptsList.status}`)

  // ---- Admin overview: per-method, per-name, top tools, policy, examples ----
  const overview = await api<Json>('/api/metering/headers/overview?period=24h')
  assert.equal(overview.status, 200, JSON.stringify(overview.body))
  const o = overview.body
  assert.equal(o.ok, true)
  assert.equal(o.admin, true)
  assert.equal(o.period.key, '24h')
  assert.ok(o.period.from, 'period 24h carries a from timestamp')

  const buckets = new Map((o.methodBreakdown as Json[]).map((row) => [row.bucket, row]))
  assert.deepEqual([...buckets.keys()], ['tools/call', 'tools/list', 'resources/read', 'other'])
  assert.equal(buckets.get('tools/call')?.calls, 5, 'tools/call bucket grew for every tool call')
  assert.equal(buckets.get('tools/list')?.calls, 1, 'tools/list bucket grew from the list call')
  assert.equal(buckets.get('resources/read')?.calls, 0)
  assert.ok((buckets.get('other')?.calls ?? 0) >= 1, 'prompts/list falls into other')
  assert.ok(
    (buckets.get('other')?.methods as Json[]).some((row) => row.method === 'prompts/list'),
    'other bucket lists its raw methods',
  )

  const byName = new Map((o.byName as Json[]).map((row) => [row.name, row]))
  assert.equal(byName.get('memory_list')?.calls, 3, 'memory_list usage grew by name')
  assert.equal(byName.get('memory_list')?.missingHeaders, 1, 'missing header counted separately')
  assert.equal(byName.get('memory_get')?.calls, 2, 'header name wins on mismatch')
  assert.equal(byName.get('memory_get')?.mismatches, 1)
  assert.equal(o.summary.missingHeaders, 1)
  assert.equal(o.summary.mismatch.traced, 1)

  assert.equal(o.topTools.byCalls[0].name, 'memory_list')
  assert.equal(o.topTools.byCalls[0].calls, 3)
  assert.equal(o.topTools.byCost[0].name, 'memory_list')
  assert.ok((o.topTools.byCalls[0].costUsd as number) >= 0)
  assert.ok((o.topTools.byCost as Json[]).every((row, index, rows) => index === 0 || rows[index - 1].costUsd >= row.costUsd))

  assert.equal(o.policy.mode, 'log-only')
  assert.equal(o.policy.missingHeaders, 1, 'policy counts calls with a missing header')
  assert.equal(o.policy.mismatches, 1, 'policy counts mismatches as a separate counter')
  assert.equal(o.policy.methodMismatches, 0)
  assert.equal(o.policy.nameMismatches, 1)
  assert.equal(o.policy.logOnlyAllowed, 1)
  assert.equal(o.policy.rejected, 0)
  assert.equal(o.policy.tracedMismatches, 1)
  assert.equal(typeof o.policy.errorCountUnchanged, 'number', 'error count stays a separate metric')
  assert.match(String(o.policy.auditLink), /^\/\?view=audit/)
  assert.match(String(o.auditLink), /^\/\?view=audit/)
  const examples = o.auditExamples as Json[]
  assert.ok(examples.some((example) => example.state === 'mismatch' && example.name === 'memory_get'))
  assert.ok(examples.some((example) => example.state === 'missing-header' && example.name === 'memory_list'))

  // ---- Period filter ----
  const futureFrom = Date.now() + 60_000
  const emptyRange = await api<Json>(`/api/metering/headers/overview?from=${futureFrom}`)
  assert.equal(emptyRange.status, 200, JSON.stringify(emptyRange.body))
  assert.equal(emptyRange.body.summary.calls, 0)
  assert.equal(emptyRange.body.policy.requests, 0)
  assert.equal(emptyRange.body.policy.missingHeaders, 0)
  assert.ok((emptyRange.body.methodBreakdown as Json[]).every((row) => row.calls === 0))

  const invalidPeriod = await api<Json>('/api/metering/headers/overview?period=year')
  assert.equal(invalidPeriod.status, 400)
  assert.equal(invalidPeriod.body.code, 'INVALID_METERING_PERIOD')

  // ---- Trace status: mismatch and missing header stay successful calls ----
  const traceRes = await api<Json>('/api/traces?tool=memory_list&limit=20')
  assert.equal(traceRes.status, 200)
  const traceEvents = traceRes.body.events as Json[]
  const mismatchEvent = traceEvents.find((event) => event.mcpHeaderMismatch === true)
  assert.ok(mismatchEvent, 'mismatch trace exists')
  assert.notEqual(mismatchEvent.status, 'error', 'mismatch is not a call error')
  const headerlessEvent = traceEvents.find((event) => event.mcpAttribution === 'body-fallback')
  assert.ok(headerlessEvent, 'headerless trace exists')
  assert.notEqual(headerlessEvent.status, 'error', 'missing header is not a call error')

  console.log('PASS R590 header metering overview: per-method/name growth, missing/mismatch counters, period, top tools, audit examples, 403')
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
