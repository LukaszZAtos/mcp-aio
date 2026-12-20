/**
 * R13 lazy tool schemas: the generated catalogue must emit exactly the same
 * tools/list as the full registration path (all profiles, same hashes), and a
 * tool's schema/handler must be built once on its first tools/call.
 */
import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const TOKEN = 'lazy-tools-test-token'
const PROFILES = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const

interface SnapshotTool {
  name: string
  title: string | null
  description: string | null
  inputSchema: Record<string, unknown> | null
  outputSchema: Record<string, unknown> | null
  annotations: Record<string, unknown> | null
}

interface SnapshotFile {
  profiles: Record<string, { count: number; hash: string; tools: SnapshotTool[] }>
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const record = value as Record<string, unknown>
  const next: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) next[key] = canonicalize(record[key])
  return next
}

function hashTools(tools: Array<Record<string, unknown>>): string {
  const normalized = tools.map((tool) => ({
    name: String(tool.name ?? ''),
    title: typeof tool.title === 'string' ? tool.title : null,
    description: typeof tool.description === 'string' ? tool.description : null,
    inputSchema:
      tool.inputSchema && typeof tool.inputSchema === 'object'
        ? (canonicalize(tool.inputSchema) as Record<string, unknown>)
        : null,
    outputSchema:
      tool.outputSchema && typeof tool.outputSchema === 'object'
        ? (canonicalize(tool.outputSchema) as Record<string, unknown>)
        : null,
    annotations:
      tool.annotations && typeof tool.annotations === 'object'
        ? (canonicalize(tool.annotations) as Record<string, unknown>)
        : null,
  }))
  return createHash('sha256').update(JSON.stringify(canonicalize(normalized))).digest('hex')
}

async function freePort(): Promise<number> {
  const probe = createNetServer()
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => resolve())
  })
  const address = probe.address()
  const port = typeof address === 'object' && address ? address.port : 0
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  if (!port) throw new Error('no free port')
  return port
}

function readRssMb(pid: number): number {
  try {
    const text = execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim()
    const kb = Number.parseInt(text, 10)
    if (Number.isFinite(kb)) return kb / 1024
  } catch {
    // Fall through to 0 when RSS is unavailable.
  }
  return 0
}

interface InspectorSocket {
  addEventListener(event: string, listener: (event: { data?: unknown }) => void): void
  send(data: string): void
  close(): void
}

async function connectInspector(port: number): Promise<{ gc: () => Promise<void>; close: () => void }> {
  let target: { webSocketDebuggerUrl?: string } | undefined
  for (let i = 0; i < 200; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      const list = (await response.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>
      target = list.find((entry) => entry.type === 'node' && entry.webSocketDebuggerUrl)
      if (target) break
    } catch {
      // Inspector not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  if (!target?.webSocketDebuggerUrl) throw new Error('server inspector did not become ready')
  const WebSocketCtor = (globalThis as unknown as { WebSocket?: new (url: string) => InspectorSocket }).WebSocket
  if (!WebSocketCtor) throw new Error('global WebSocket is not available in this Node runtime')
  const ws = new WebSocketCtor(target.webSocketDebuggerUrl)
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve())
    ws.addEventListener('error', () => reject(new Error('inspector WebSocket failed')))
  })
  let seq = 0
  const pending = new Map<number, (value: unknown) => void>()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data ?? '{}')) as { id?: number; result?: unknown }
    if (!message.id || !pending.has(message.id)) return
    pending.get(message.id)!(message.result)
    pending.delete(message.id)
  })
  const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
    new Promise((resolve) => {
      const id = ++seq
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
  return {
    gc: async () => {
      await send('HeapProfiler.collectGarbage')
      await send('HeapProfiler.collectGarbage')
      await new Promise((resolve) => setTimeout(resolve, 50))
    },
    close: () => ws.close(),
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

async function rpc(
  base: string,
  profile: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const modern = method === 'tools/list' || method === 'tools/call'
  const response = await fetch(`${base}/mcp?profile=${profile}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${TOKEN}`,
      ...(modern
        ? {
            'MCP-Protocol-Version': '2026-07-28',
            'Mcp-Method': method,
            ...(method === 'tools/call' ? { 'Mcp-Name': String(params.name ?? '') } : {}),
          }
        : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: modern
        ? {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': '2026-07-28',
              'io.modelcontextprotocol/clientInfo': { name: 'lazy-tools-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          }
        : params,
    }),
  })
  const text = await response.text()
  return { status: response.status, payload: payloadOf(response.headers.get('content-type') ?? '', text) }
}

function buildLogs(stderr: () => string): string[] {
  return stderr()
    .split('\n')
    .filter((line) => line.startsWith('[lazy-tools] build '))
    .map((line) => line.slice('[lazy-tools] build '.length).trim())
}

async function main(): Promise<void> {
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:server'], {
    cwd: consoleRoot,
    stdio: 'pipe',
  })
  // Compare the packed production vocabulary with the installed tokenizer
  // across every ordinary rank, including non-UTF-8 byte fragments.
  const dist = join(consoleRoot, 'dist-server')
  const chunk = (await readdir(dist)).find(file => /^r50k_base-.*\.mjs$/.test(file))
  assert.ok(chunk, 'r50k_base must remain a lazy chunk')
  const reference = await import('gpt-tokenizer/encoding/r50k_base')
  const packed: typeof reference = await import(pathToFileURL(join(dist, chunk)).href)
  packed.setMergeCacheSize(1024)
  for (let base = 0; base < 50256; base += 256) {
    const ids = Array.from({ length: Math.min(256, 50256 - base) }, (_, index) => base + index)
    const text = reference.decode(ids)
    assert.equal(packed.decode(ids), text)
    assert.deepEqual(packed.encode(text), reference.encode(text))
    assert.equal(packed.countTokens(text), reference.countTokens(text))
  }
  const snapshot = JSON.parse(
    await readFile(join(consoleRoot, 'docs/proof-agent-ux/tools-snapshot.json'), 'utf8'),
  ) as SnapshotFile
  const home = await mkdtemp(join(tmpdir(), 'lazy-tools-test-'))
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const child: ChildProcess = spawn(
    process.execPath,
    [
      '--enable-source-maps',
      '--max-old-space-size=192',
      '--max-semi-space-size=4',
      join(consoleRoot, 'dist-server', 'server.mjs'),
    ],
    {
      cwd: consoleRoot,
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: 'production',
        AGENT_ENV_HOME: home,
        AGENT_ENV_WORKSPACE_DIR: consoleRoot,
        AGENT_ENV_UI_TOKEN: TOKEN,
        AGENT_ENV_OTEL: '',
        AGENT_ENV_LAZY_DIAGNOSTICS: '1',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  )
  let err = ''
  child.stderr?.on('data', (chunk) => {
    err += String(chunk)
  })
  try {
    let ready = false
    for (let i = 0; i < 300; i += 1) {
      try {
        const response = await fetch(`${base}/api/health`)
        if (response.ok) {
          ready = true
          break
        }
      } catch {
        // server still starting
      }
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.ok(ready, `server did not start: ${err.slice(-500)}`)
    // R349: the tool modules are lazy. Starting the server and answering health
    // must not load the separate tools.mjs chunk.
    assert.doesNotMatch(err, /\[lazy-tools\] modules loaded/, 'lazy tool modules must not load at startup')

    // 1. Full catalogue hash before/after: every profile must match the snapshot.
    for (const profile of PROFILES) {
      const response = await rpc(base, profile, 'tools/list')
      assert.equal(response.status, 200, `tools/list ${profile} status`)
      const tools = ((response.payload.result ?? {}) as { tools?: Array<Record<string, unknown>> }).tools ?? []
      assert.equal(tools.length, snapshot.profiles[profile]!.count, `${profile} tool count`)
      const hash = hashTools(tools)
      assert.equal(hash, snapshot.profiles[profile]!.hash, `${profile} tools/list hash changed`)
    }
    assert.doesNotMatch(err, /\[lazy-tools\] modules loaded/, 'tools/list must not load the lazy tool modules')

    // 2. Concurrent first calls build the tool once.
    const calls = await Promise.all(
      Array.from({ length: 4 }, () =>
        rpc(base, 'full', 'tools/call', { name: 'memory_list', arguments: {} }),
      ),
    )
    for (const call of calls) {
      assert.equal(call.status, 200)
      const result = call.payload.result as { isError?: boolean } | undefined
      assert.equal(result?.isError, undefined)
    }
    assert.equal(
      buildLogs(() => err).filter((name) => name === 'memory_list').length,
      1,
      'concurrent calls must build memory_list once',
    )
    assert.match(err, /\[lazy-tools\] modules loaded/, 'the first tools/call must load the lazy tool modules')

    // 2b. R349: the first call of each lazy area works (heavy tools, parsers and
    // clients were moved out of the startup chunk). Valid calls must not error.
    const lazyFirstCalls: Array<{ name: string; arguments: Record<string, unknown> }> = [
      { name: 'env_overview', arguments: {} },
      { name: 'capability_lookup', arguments: { query: 'memory' } },
      { name: 'tool_search', arguments: { query: 'memory note' } },
      { name: 'optimization_journal_list', arguments: {} },
      { name: 'browser_sessions_list', arguments: {} },
      { name: 'ai_provider_models', arguments: { providerId: 'gemini' } },
      { name: 'doc_to_markdown', arguments: { path: 'docs/registry-ledger.md' } },
    ]
    for (const lazyCall of lazyFirstCalls) {
      const response = await rpc(base, 'full', 'tools/call', lazyCall)
      assert.equal(response.status, 200, `${lazyCall.name} first call status`)
      const result = response.payload.result as { isError?: boolean; content?: Array<{ text?: string }> } | undefined
      assert.ok(result, `${lazyCall.name} first call must return a result`)
      assert.notEqual(
        result.isError,
        true,
        `${lazyCall.name} first call failed: ${result.content?.[0]?.text?.slice(0, 300) ?? 'no text'}`,
      )
    }

    // 3. First call validates against the real schema, not the lightweight stub.
    const invalid = await rpc(base, 'full', 'tools/call', { name: 'memory_get', arguments: {} })
    assert.equal(invalid.status, 200)
    const invalidResult = invalid.payload.result as { isError?: boolean; content?: Array<{ text?: string }> } | undefined
    assert.equal(invalidResult?.isError, true)
    assert.match(invalidResult?.content?.[0]?.text ?? '', /INVALID_ARGUMENTS/)
    assert.deepEqual(buildLogs(() => err).filter((name) => name === 'memory_get'), ['memory_get'])

    // 4. Unknown tool errors without building anything.
    const buildsBefore = buildLogs(() => err).length
    const unknown = await rpc(base, 'full', 'tools/call', { name: 'no_such_lazy_tool', arguments: {} })
    assert.ok(unknown.status >= 400 || (unknown.payload.error as unknown) !== undefined, 'unknown tool must fail')
    assert.equal(buildLogs(() => err).length, buildsBefore, 'unknown tool must not build a schema')
  } finally {
    child.kill('SIGTERM')
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        resolve()
      }, 3000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    await rm(home, { recursive: true, force: true })
  }
  console.log('PASS lazy tool schemas: full hash matches, one build per tool, unknown tool builds nothing')
  await testMemoryAfterDeterministicSeries()
}

async function testMemoryAfterDeterministicSeries(): Promise<void> {
  // R360: a small fixed series of tasks must stay under the 20% RSS-after-GC
  // limit against the ready baseline; no elapsed-time assertion is used.
  const home = await mkdtemp(join(tmpdir(), 'lazy-tools-memory-'))
  const port = await freePort()
  const inspectPort = await freePort()
  const base = `http://127.0.0.1:${port}`
  const child: ChildProcess = spawn(
    process.execPath,
    [
      `--inspect=127.0.0.1:${inspectPort}`,
      '--enable-source-maps',
      '--max-old-space-size=192',
      '--max-semi-space-size=4',
      join(consoleRoot, 'dist-server', 'server.mjs'),
    ],
    {
      cwd: consoleRoot,
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: 'production',
        AGENT_ENV_HOME: home,
        AGENT_ENV_WORKSPACE_DIR: consoleRoot,
        AGENT_ENV_UI_TOKEN: TOKEN,
        AGENT_ENV_OTEL: '',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  )
  let err = ''
  child.stderr?.on('data', (chunk) => {
    err += String(chunk)
  })
  try {
    let ready = false
    for (let i = 0; i < 300; i += 1) {
      try {
        const response = await fetch(`${base}/api/health`)
        if (response.ok) {
          ready = true
          break
        }
      } catch {
        // Server still starting.
      }
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.ok(ready, `memory-series server did not start: ${err.slice(-500)}`)
    const init = await rpc(base, 'full', 'initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'lazy-memory-series', version: '1.0.0' },
    })
    assert.equal(init.status, 200)
    const inspector = await connectInspector(inspectPort)
    try {
      const pid = child.pid ?? 0
      const startRss = readRssMb(pid)
      assert.ok(startRss > 0, 'RSS baseline must be readable')
      for (let i = 0; i < 12; i += 1) {
        const tool = ['memory_list', 'skill_list', 'task_list'][i % 3]!
        const response = await rpc(base, 'full', 'tools/call', { name: tool, arguments: {} })
        assert.equal(response.status, 200, `${tool} status`)
        assert.notEqual((response.payload.result as { isError?: boolean } | undefined)?.isError, true, `${tool} result`)
      }
      const reset = await fetch(`${base}/api/mcp/guards/reset`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(reset.ok, true, 'guards reset must succeed')
      await inspector.gc()
      const afterRss = readRssMb(pid)
      const growthPct = ((afterRss - startRss) / startRss) * 100
      assert.ok(
        afterRss <= startRss * 1.2,
        `memory after 12 deterministic tasks is ${growthPct.toFixed(1)}% (limit 20%; start=${startRss.toFixed(1)}MB gc=${afterRss.toFixed(1)}MB)`,
      )
      console.log(
        `PASS memory series: 12 tasks, RSS after GC ${growthPct.toFixed(1)}% vs start (limit 20%, start=${startRss.toFixed(1)}MB gc=${afterRss.toFixed(1)}MB)`,
      )
    } finally {
      inspector.close()
    }
  } finally {
    child.kill('SIGTERM')
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        resolve()
      }, 3000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    await rm(home, { recursive: true, force: true })
  }
}

await main()
