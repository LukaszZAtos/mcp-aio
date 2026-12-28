/**
 * R552 SEP-2243 header mismatch mode regression suite.
 *
 * Covers:
 * - default mode: Mcp-Method/Mcp-Name mismatch with the JSON-RPC body stays a
 *   clear HTTP 400 HEADER_MISMATCH (-32020) with both values and warning log;
 * - MCP_HEADER_MISMATCH_MODE=log-only: the request passes, the warning log has
 *   both values and the log-only marker, and the body tool is metered normally.
 *
 * Run from console/:
 *   npx tsx tests/r552-header-log-only.test.ts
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

const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
const state: {
  proc: ChildProcess | null
  stderr: string[]
  base: string
  home: string | null
  workspace: string | null
} = { proc: null, stderr: [], base: '', home: null, workspace: null }

async function startServer(mismatchMode: 'default' | 'log-only'): Promise<void> {
  await stopServer()
  const port = await freePort()
  const home = await mkdtemp(join(tmpdir(), `r552-headers-${mismatchMode}-`))
  const workspace = await mkdtemp(join(tmpdir(), `r552-headers-ws-${mismatchMode}-`))
  state.home = home
  state.workspace = workspace
  state.stderr = []
  state.base = `http://127.0.0.1:${port}`
  const env: Record<string, string | undefined> = {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(port),
    AGENT_ENV_HOME: home,
    AGENT_ENV_WORKSPACE_DIR: workspace,
    AGENT_ENV_UI_TOKEN: 'r552-headers-admin',
    AGENT_ENV_DEMO: '',
    AGENT_ENV_SKILL_SYNC: '0',
  }
  if (mismatchMode === 'log-only') env.MCP_HEADER_MISMATCH_MODE = 'log-only'
  else {
    delete env.MCP_HEADER_MISMATCH_MODE
    delete env.AGENT_ENV_MCP_HEADER_MISMATCH_MODE
  }
  const child = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  state.proc = child
  child.stderr?.on('data', (chunk: Buffer) => state.stderr.push(chunk.toString('utf8')))
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${state.base}/api/health`)
      if (res.ok) return
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`server (${mismatchMode}) did not start`)
}

async function stopServer(): Promise<void> {
  if (state.proc && state.proc.exitCode === null) {
    await new Promise<void>((done) => {
      const timer = setTimeout(() => {
        state.proc!.kill('SIGKILL')
        done()
      }, 5000)
      state.proc!.once('exit', () => {
        clearTimeout(timer)
        done()
      })
      state.proc!.kill('SIGTERM')
    })
  }
  state.proc = null
  if (state.home) await rm(state.home, { recursive: true, force: true }).catch(() => undefined)
  if (state.workspace) await rm(state.workspace, { recursive: true, force: true }).catch(() => undefined)
  state.home = null
  state.workspace = null
}

async function postMcp(body: Json, headers: Record<string, string>): Promise<{ status: number; payload: Json }> {
  const res = await fetch(`${state.base}/mcp?profile=full`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: 'Bearer r552-headers-admin',
      ...headers,
    },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, payload: payloadOf(res.headers.get('content-type') ?? '', text) as Json }
}

const modernMeta = {
  'io.modelcontextprotocol/protocolVersion': MODERN,
  'io.modelcontextprotocol/clientInfo': { name: 'r552-header-test', version: '1.0.0' },
  'io.modelcontextprotocol/clientCapabilities': {},
}

async function waitForLog(predicate: (log: string) => boolean): Promise<string> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const log = state.stderr.join('')
    if (predicate(log)) return log
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return state.stderr.join('')
}

try {
  // ---- 1. Default mode: mismatch is still 400 HEADER_MISMATCH ----
  await startServer('default')
  const defaultMismatch = await postMcp(
    { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: modernMeta } },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call' },
  )
  assert.equal(defaultMismatch.status, 400, 'default mode rejects header mismatch')
  assert.equal(defaultMismatch.payload.error?.code, -32020)
  assert.equal(defaultMismatch.payload.error?.data?.code, 'HEADER_MISMATCH')
  assert.match(String(defaultMismatch.payload.error?.message), /Mcp-Method header=tools\/call/)
  assert.match(String(defaultMismatch.payload.error?.message), /body method=tools\/list/)
  const defaultLog = await waitForLog((log) => log.includes('mcp header/body mismatch'))
  assert.ok(defaultLog.includes('mcp header/body mismatch:'), 'default warning has no log-only marker')
  assert.equal(defaultLog.includes('(log-only: allowed)'), false, 'default mode does not mark allowed')

  // ---- 2. log-only mode: request passes with warning carrying both values ----
  await startServer('log-only')
  const allowed = await postMcp(
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'memory_list', arguments: { limit: 1 }, _meta: modernMeta },
    },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/list', 'Mcp-Name': 'wrong_tool_name' },
  )
  assert.equal(allowed.status, 200, `log-only mismatch must pass: ${JSON.stringify(allowed.payload)}`)
  assert.equal(allowed.payload.error, undefined, 'log-only mismatch has no protocol error')
  assert.equal(allowed.payload.result?.isError, undefined, 'body tool memory_list runs normally')
  const logOnlyLog = await waitForLog(
    (log) =>
      log.includes('mcp header/body mismatch (log-only: allowed)') &&
      log.includes('Mcp-Method header=tools/list body=tools/call') &&
      log.includes('Mcp-Name header=wrong_tool_name body=memory_list'),
  )
  assert.ok(
    logOnlyLog.includes('mcp header/body mismatch (log-only: allowed)'),
    `log-only warning present; got ${logOnlyLog.slice(-1200)}`,
  )
  assert.ok(logOnlyLog.includes('Mcp-Method header=tools/list body=tools/call'), 'log carries both method values')
  assert.ok(logOnlyLog.includes('Mcp-Name header=wrong_tool_name body=memory_list'), 'log carries both name values')

  // Matching headers still work in log-only mode.
  const matched = await postMcp(
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'memory_list', arguments: { limit: 1 }, _meta: modernMeta },
    },
    { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call', 'Mcp-Name': 'memory_list' },
  )
  assert.equal(matched.status, 200)
  assert.equal(matched.payload.result?.isError, undefined)
  console.log('PASS R552 header log-only: default 400 HEADER_MISMATCH, log-only passes with warning carrying both values')
} finally {
  await stopServer()
}
