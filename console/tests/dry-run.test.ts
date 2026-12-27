/**
 * R549 universal dry-run coverage.
 *
 * Boots the real console server and proves:
 * - every tool with `annotations.readOnlyHint !== true` has a dry-run path:
 *   either its own schema declares `dryRun` (native) or `{ dryRun: true }`
 *   answers the generic dry-run plan without running the handler;
 * - the list of tools without dry-run is empty;
 * - real state-changing tools change nothing with dryRun:true and still work
 *   without it.
 *
 * Run from console/:
 *   npx tsx tests/dry-run.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, unknown>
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

function rpcPayload(contentType: string, text: string): Json | null {
  if (!text.trim()) return null
  if (contentType.includes('text/event-stream')) {
    const events: Json[] = []
    for (const frame of text.split('\n\n')) {
      const data = frame
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('\n')
      if (!data) continue
      try {
        events.push(JSON.parse(data) as Json)
      } catch {
        // ignore non-JSON frame
      }
    }
    return events[events.length - 1] ?? null
  }
  return JSON.parse(text) as Json
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'mcp-dry-run-'))
const workspace = await mkdtemp(join(tmpdir(), 'mcp-dry-run-ws-'))
const token = 'dry-run-admin-token'
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
const base = `http://127.0.0.1:${port}`
try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_UI_TOKEN: token,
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
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  let nextId = 1
  async function rpc(method: string, params: Json, name?: string): Promise<{ status: number; result: Json; error: Json | undefined; headers: Headers }> {
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': method,
        ...(name ? { 'Mcp-Name': name } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: nextId++,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'dry-run-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    const payload = rpcPayload(res.headers.get('content-type') ?? '', text)
    return {
      status: res.status,
      result: (payload?.result ?? {}) as Json,
      error: payload?.error as Json | undefined,
      headers: res.headers,
    }
  }

  const list = await rpc('tools/list', {})
  assert.equal(list.status, 200)
  const tools = (list.result.tools as Array<{ name: string; annotations?: { readOnlyHint?: boolean }; inputSchema?: { properties?: Record<string, unknown> } }>) ?? []
  assert.ok(tools.length > 350, `expected the full tool list, got ${tools.length}`)

  const required: string[] = []
  const native: string[] = []
  const generic: string[] = []
  const uncovered: string[] = []
  for (const tool of tools) {
    if (tool.annotations?.readOnlyHint === true) continue
    required.push(tool.name)
    const props = tool.inputSchema?.properties as Record<string, unknown> | undefined
    const optionsProps = props && typeof props.options === 'object' && props.options !== null ? ((props.options as { properties?: Record<string, unknown> }).properties ?? {}) : {}
    const nativeDryRun = Boolean((props && props.dryRun !== undefined) || optionsProps.dryRun !== undefined)
    if (nativeDryRun) {
      native.push(tool.name)
      continue
    }
    const call = await rpc('tools/call', { name: tool.name, arguments: { dryRun: true } }, tool.name)
    const text = ((call.result.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n')
    let parsed: Json = {}
    try {
      parsed = JSON.parse(text) as Json
    } catch {
      // non-JSON
    }
    const ok = call.status === 200 && !call.error && call.result.isError !== true && parsed.dryRun === true && parsed.executed === false
    if (!ok) uncovered.push(`${tool.name} (${JSON.stringify(parsed).slice(0, 120)})`)
    else generic.push(tool.name)
  }
  assert.deepEqual(uncovered, [], `tools without a dry-run path: ${uncovered.join(', ')}`)
  assert.ok(required.length > 150, `expected state-changing tools, got ${required.length}`)
  assert.ok(generic.length > 100, `expected generic dry-run tools, got ${generic.length}`)

  const parseTool = (result: Json): Json => {
    const text = ((result.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n')
    try {
      return JSON.parse(text) as Json
    } catch {
      return { text }
    }
  }

  // memory_set dry-run changes nothing; a real call writes the note.
  const key = 'r549/dry-run-note'
  const dryMemory = await rpc('tools/call', { name: 'memory_set', arguments: { key, value: 'must not be stored', dryRun: true } }, 'memory_set')
  const dryMemoryBody = parseTool(dryMemory.result)
  assert.equal(dryMemoryBody.dryRun, true)
  assert.equal(dryMemoryBody.executed, false)
  assert.equal(dryMemoryBody.tool, 'memory_set')
  const missing = await rpc('tools/call', { name: 'memory_get', arguments: { key } }, 'memory_get')
  assert.equal(missing.result.isError, true, 'memory_get must not find a dry-run note')
  const realMemory = await rpc('tools/call', { name: 'memory_set', arguments: { key, value: 'stored for real' } }, 'memory_set')
  assert.notEqual(realMemory.result.isError, true)
  const found = await rpc('tools/call', { name: 'memory_get', arguments: { key } }, 'memory_get')
  assert.notEqual(found.result.isError, true)
  assert.equal((parseTool(found.result).record as Json).value, 'stored for real')

  // fs_write dry-run creates no file; a real call creates it.
  const file = 'r549-dry-run.txt'
  const dryFs = await rpc('tools/call', { name: 'fs_write', arguments: { path: file, content: 'must not exist', dryRun: true } }, 'fs_write')
  const dryFsBody = parseTool(dryFs.result)
  assert.equal(dryFsBody.dryRun, true)
  assert.equal(dryFsBody.executed, false)
  const missingFile = await rpc('tools/call', { name: 'fs_read', arguments: { path: file } }, 'fs_read')
  assert.equal(missingFile.result.isError, true, 'fs_read must not find a dry-run file')
  const realFs = await rpc('tools/call', { name: 'fs_write', arguments: { path: file, content: 'written for real' } }, 'fs_write')
  assert.notEqual(realFs.result.isError, true)
  const readBack = await rpc('tools/call', { name: 'fs_read', arguments: { path: file } }, 'fs_read')
  assert.notEqual(readBack.result.isError, true)

  console.log(
    `PASS dry-run coverage: required=${required.length} native=${native.length} generic=${generic.length} uncovered=0`,
  )
} finally {
  if (server && server.exitCode === null) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        server!.kill('SIGKILL')
        resolve()
      }, 5000)
      server!.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      server!.kill('SIGTERM')
    })
  }
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}
