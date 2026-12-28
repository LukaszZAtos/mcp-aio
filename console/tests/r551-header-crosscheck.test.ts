/**
 * R551 Mcp-Method / Mcp-Name header cross-check regression suite.
 *
 * Covers:
 * - mismatched Mcp-Method returns a clear -32020 error with both values and a
 *   warning log line carrying both values;
 * - mismatched Mcp-Name returns a clear -32020 error with both values and a log;
 * - matching headers run normally and remain in trace metering beside body name;
 * - legacy clients that omit the headers still initialize successfully.
 *
 * Run from console/:
 *   npx tsx tests/r551-header-crosscheck.test.ts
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
const home = await mkdtemp(join(tmpdir(), 'r551-headers-'))
const workspace = await mkdtemp(join(tmpdir(), 'r551-headers-ws-'))
const adminToken = 'r551-headers-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
const serverStderr: string[] = []
try {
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

  async function postMcp(
    body: Json,
    headers: Record<string, string>,
    profile = 'full',
  ): Promise<{ status: number; payload: Json; text: string }> {
    const res = await fetch(`${base}/mcp?profile=${profile}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${adminToken}`,
        ...headers,
      },
      body: JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, payload: payloadOf(res.headers.get('content-type') ?? '', text) as Json, text }
  }

  const modernMeta = {
    'io.modelcontextprotocol/protocolVersion': MODERN,
    'io.modelcontextprotocol/clientInfo': { name: 'r551-header-test', version: '1.0.0' },
    'io.modelcontextprotocol/clientCapabilities': {},
  }

  // 1. Mcp-Method mismatch: clear error with both values.
  const wrongMethod = await postMcp(
    { jsonrpc: '2.0', id: 11, method: 'tools/list', params: { _meta: modernMeta } },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call' },
  )
  assert.equal(wrongMethod.status, 400)
  assert.equal(wrongMethod.payload.error?.code, -32020)
  assert.match(String(wrongMethod.payload.error?.message), /Mcp-Method header=tools\/call/)
  assert.match(String(wrongMethod.payload.error?.message), /body method=tools\/list/)
  assert.equal(wrongMethod.payload.error?.data?.code, 'HEADER_MISMATCH')
  assert.equal(wrongMethod.payload.error?.data?.mismatch?.method?.header, 'tools/call')
  assert.equal(wrongMethod.payload.error?.data?.mismatch?.method?.body, 'tools/list')

  // 2. Mcp-Name mismatch: clear error with both values.
  const wrongName = await postMcp(
    {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'memory_list', arguments: { limit: 1 }, _meta: modernMeta },
    },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call', 'Mcp-Name': 'wrong_tool_name' },
  )
  assert.equal(wrongName.status, 400)
  assert.equal(wrongName.payload.error?.code, -32020)
  assert.match(String(wrongName.payload.error?.message), /Mcp-Name header=wrong_tool_name/)
  assert.match(String(wrongName.payload.error?.message), /body name=memory_list/)
  assert.equal(wrongName.payload.error?.data?.mismatch?.name?.header, 'wrong_tool_name')
  assert.equal(wrongName.payload.error?.data?.mismatch?.name?.body, 'memory_list')

  // Both mismatch values reach the warning log with both sides.
  let logHasBoth = false
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const log = serverStderr.join('')
    if (
      log.includes('mcp header/body mismatch') &&
      log.includes('Mcp-Method header=tools/call body=tools/list') &&
      log.includes('Mcp-Name header=wrong_tool_name body=memory_list')
    ) {
      logHasBoth = true
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.ok(logHasBoth, `warning log carries both header and body values; got ${serverStderr.join('').slice(-1500)}`)

  // 3. Matching headers run and metering keeps both header values beside body tool.
  const matched = await postMcp(
    {
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: { name: 'memory_list', arguments: { limit: 1 }, _meta: modernMeta },
    },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call', 'Mcp-Name': 'memory_list' },
  )
  assert.equal(matched.status, 200, JSON.stringify(matched.payload))
  assert.notEqual(matched.payload.result?.isError, true)
  const tracesRes = await fetch(`${base}/api/traces?tool=memory_list&limit=20`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(tracesRes.status, 200)
  const traces = (await tracesRes.json()) as { events?: Json[] }
  const okEvent = (traces.events ?? []).find((event) => event.status === 'ok' && event.tool === 'memory_list')
  assert.ok(okEvent, 'matching tool call trace exists')
  assert.equal(okEvent.meta?.mcpMethodHeader, 'tools/call')
  assert.equal(okEvent.meta?.mcpNameHeader, 'memory_list')
  assert.equal(okEvent.meta?.rateLimit?.tool ?? 'memory_list', 'memory_list')

  // 4. Legacy client without Mcp-Method/Mcp-Name headers still initializes.
  const legacy = await postMcp(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'r551-legacy-client', version: '1.0.0' },
      },
    },
    {},
    'gateway',
  )
  assert.equal(legacy.status, 200, `legacy client without headers must work: ${legacy.text.slice(0, 500)}`)
  assert.ok(legacy.payload.result, 'legacy initialize returns a result')
  const legacyList = await postMcp(
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    {},
    'gateway',
  )
  assert.equal(legacyList.status, 200, `legacy tools/list without headers must work: ${legacyList.text.slice(0, 500)}`)
  assert.ok(Array.isArray(legacyList.payload.result?.tools), 'legacy tools/list returns tools')
  console.log('PASS R551 header cross-check: mismatch errors/log with both values, matching metering and headerless clients')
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
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}
