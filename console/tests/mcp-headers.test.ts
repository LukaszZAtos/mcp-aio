/**
 * R550 SEP-2243 header logging and metering regression suite.
 *
 * Sends Mcp-Method and Mcp-Name on modern tools/call requests and proves they
 * reach call traces, structured logs and rate-limit metering beside the
 * JSON-RPC body fields.
 *
 * Run from console/:
 *   npx tsx tests/mcp-headers.test.ts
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
const home = await mkdtemp(join(tmpdir(), 'r550-headers-'))
const workspace = await mkdtemp(join(tmpdir(), 'r550-headers-ws-'))
const adminToken = 'r550-headers-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
const stderrLines: string[] = []
let server: ChildProcess | null = null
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
      // One call burst so the second call is refused by the rate limiter.
      AGENT_ENV_TOOLS_RATE_LIMIT_BURST: '1',
      AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE: '1',
      AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stderr?.on('data', (chunk: Buffer) => stderrLines.push(chunk.toString('utf8')))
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

  async function callMemoryList(): Promise<{ status: number; result: Json; text: string }> {
    const res = await fetch(`${base}/mcp?profile=full&session=r550-headers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${adminToken}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': 'memory_list',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'memory_list',
          arguments: { limit: 1 },
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r550-headers-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    const payload = payloadOf(res.headers.get('content-type') ?? '', text)
    const result = (payload.result ?? {}) as Json
    const contentText = ((result.content as Array<{ text?: string }> | undefined) ?? [])
      .map((block) => block.text ?? '')
      .join('\n')
    return { status: res.status, result, text: contentText }
  }

  const first = await callMemoryList()
  assert.equal(first.status, 200, `first call must run: ${first.text}`)
  assert.equal(first.result.isError, undefined)

  // Second call is refused by the rate limiter and the refusal metering carries headers.
  const second = await callMemoryList()
  assert.equal(second.result.isError, true)
  assert.match(second.text, /RATE_LIMITED/)

  // Successful call trace has both headers beside the body tool name.
  const tracesRes = await fetch(`${base}/api/traces?tool=memory_list&limit=20`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(tracesRes.status, 200)
  const traces = (await tracesRes.json()) as { events?: Json[] }
  const events = traces.events ?? []
  const okEvent = events.find((event) => event.status === 'ok' && event.tool === 'memory_list')
  assert.ok(okEvent, 'successful memory_list trace exists')
  assert.equal(okEvent.meta?.mcpMethodHeader, 'tools/call')
  assert.equal(okEvent.meta?.mcpNameHeader, 'memory_list')

  const deniedEvent = events.find(
    (event) => event.status === 'error' && event.error === 'RATE_LIMITED' && event.tool === 'memory_list',
  )
  assert.ok(deniedEvent, 'rate-limit refusal trace exists')
  assert.equal(deniedEvent.meta?.mcpMethodHeader, 'tools/call')
  assert.equal(deniedEvent.meta?.mcpNameHeader, 'memory_list')
  assert.equal(deniedEvent.meta?.rateLimit?.result, 'denied')
  assert.equal(deniedEvent.meta?.rateLimit?.tool, 'memory_list')

  // Structured call logs carry the headers next to the body tool name.
  let logHasHeaders = false
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const log = stderrLines.join('')
    if (
      log.includes('"mcpMethodHeader":"tools/call"') &&
      log.includes('"mcpNameHeader":"memory_list"') &&
      log.includes('tools/call rate limit:')
    ) {
      logHasHeaders = true
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.ok(logHasHeaders, `structured logs must include headers; got: ${stderrLines.join('').slice(-1200)}`)

  console.log('PASS MCP headers: Mcp-Method/Mcp-Name in trace meta, rate-limit metering and structured logs')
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
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
