#!/usr/bin/env tsx
/**
 * R306 (T86): phase profiler for the built console server.
 *
 * Measures where cold-start time goes in `dist-server/server.mjs` with the
 * same production flags CI uses (`--enable-source-maps
 * --max-old-space-size=192 --max-semi-space-size=4`), a fresh temporary home
 * and the legacy `initialize` request. It measures only; it does not change
 * startup code, thresholds or tool definitions.
 *
 * Phases:
 * - module load: process start to the `[startup] modules-loaded` diagnostic
 *   (`AGENT_ENV_STARTUP_DIAGNOSTICS=1`); it includes Node bootstrap, ESM
 *   compile/link, top-level bundle evaluation and config/env parsing.
 * - config and env parsing: fresh-process probe that imports the same
 *   `config.ts` + `dotenv/config` bundle (median of the same run count); it
 *   includes the small probe module compile and is a subset of module load.
 *   V8 samples of top-level bundle evaluation map to `server.mjs`, so the
 *   phase uses this isolated probe instead of CPU frame attribution.
 * - storage open: `app-enter` to `stores-ready`.
 * - seed: `stores-ready` to `seed-done`.
 * - app routes/setup: `seed-done` to `app-ready`.
 * - HTTP listen: `app-ready` to `listening`.
 * - first initialize: client round trip of the successful `initialize`.
 * - tool registry build and schema build: CPU samples mapped to registry
 *   functions and Zod files. Legacy `initialize` defers the catalogue parse
 *   (R14), so the full registry/schema cost is also measured on the first
 *   `tools/list` right after initialize, per profile.
 *
 * Two starts are measured for `gateway` and `full`:
 * - cold: a fresh Node process per run (spawn -> initialize -> first
 *   `tools/list`). The V8 inspector samples the startup window and the
 *   tools/list window separately.
 * - warm: the built bundle is imported once, then each run creates a new app
 *   with `createMcpAioApp` (same warm home, config already parsed), listens on
 *   a loopback port, sends `initialize` and `tools/list`.
 *
 * Run from console/:
 *   npx tsx scripts/coldstart-profile.mts                 # 20 runs per case
 *   npx tsx scripts/coldstart-profile.mts --runs=20 --report=/tmp/r306.json
 *   npx tsx scripts/coldstart-profile.mts --runs=2        # quick shape check
 *   npx tsx scripts/coldstart-profile.mts --runs=20 --compile-cache=/tmp/v8-cache --report=/tmp/r317.json
 *
 * R317: `--compile-cache=<dir>` sets NODE_COMPILE_CACHE for the fresh server
 * children only. Without the flag the child environment has no compile cache
 * (the flag is off by default). The directory is created by Node on first use.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import * as nodeModule from 'node:module'
import { createServer as createNetServer } from 'node:net'
import { cpus, platform, release, totalmem } from 'node:os'
import { build as esbuild } from 'esbuild'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import inspector from 'node:inspector'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const SERVER_NODE_FLAGS = ['--enable-source-maps', '--max-old-space-size=192', '--max-semi-space-size=4']
const TOKEN = 'coldstart-profiler-token'
const LEGACY_PROTOCOL = '2025-11-25'
const PROFILES = ['gateway', 'full'] as const
type ProfileId = (typeof PROFILES)[number]

function argValue(name: string): string | null {
  const prefix = `--${name}=`
  const hit = process.argv.find((arg) => arg.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : null
}

const runsArg = argValue('runs')
const RUNS = Math.max(1, Number.parseInt(runsArg ?? '20', 10) || 20)
const REPORT_PATH = argValue('report')
const COMPILE_CACHE_DIR = argValue('compile-cache')

function round(value: number, digits = 2): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]!
}

function stats(values: number[]): { median: number; p95: number; min: number; max: number } {
  return {
    median: round(median(values)),
    p95: round(percentile(values, 95)),
    min: round(Math.min(...values)),
    max: round(Math.max(...values)),
  }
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
  if (!port) throw new Error('could not find a free local port')
  return port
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

interface CpuProfile {
  nodes: Array<{
    id: number
    callFrame: { functionName?: string; url?: string; lineNumber?: number; columnNumber?: number }
  }>
  samples?: number[]
  timeDeltas?: number[]
}

interface ProfileSummary {
  totalMs: number
  categories: Record<string, number>
  functions: Record<string, number>
  frames: Array<{ key: string; ms: number }>
}

const sourceMaps = new Map<string, unknown>()
const frameCache = new Map<string, { file: string; fn: string; category: string }>()

async function mapFor(file: string): Promise<unknown> {
  if (sourceMaps.has(file)) return sourceMaps.get(file)
  let map: unknown = null
  try {
    const raw = JSON.parse(await readFile(join(consoleRoot, 'dist-server', `${file}.map`), 'utf8'))
    const SourceMapCtor = (nodeModule as unknown as { SourceMap?: new (payload: unknown) => unknown }).SourceMap
    if (SourceMapCtor) map = new SourceMapCtor(raw)
  } catch {
    map = null
  }
  sourceMaps.set(file, map)
  return map
}

async function resolveFrame(cf: {
  functionName?: string
  url?: string
  lineNumber?: number
  columnNumber?: number
}): Promise<{ file: string; fn: string; category: string }> {
  const url = cf.url ?? ''
  const base = url.split('/').pop() || url
  const cacheKey = `${base}|${cf.lineNumber ?? -1}|${cf.columnNumber ?? -1}|${cf.functionName ?? ''}`
  const cached = frameCache.get(cacheKey)
  if (cached) return cached
  const rawFn = cf.functionName || '(anon)'
  let file = base || url
  let fn = rawFn
  if (/\.mjs$/.test(base)) {
    const map = (await mapFor(base)) as
      | { findEntry?: (line: number, col: number) => { originalSource?: string; name?: string; originalLine?: number } | null }
      | null
    if (map?.findEntry) {
      try {
        const entry = map.findEntry(cf.lineNumber ?? 0, cf.columnNumber ?? 0)
        if (entry?.originalSource) {
          file = entry.originalSource.replace(/^\.\.\//, '')
          if (entry.name) fn = entry.name
          if (entry.originalLine !== undefined) fn = `${fn}@${entry.originalLine}`
        }
      } catch {
        // keep the bundle name
      }
    }
  }
  const resolved = { file, fn, category: categorize(base, rawFn, file, fn) }
  // The script's own helper frames and the inspector socket are not server
  // costs; keep them out of the top-cost list (they stay visible in raw JSON).
  if (file.includes('node:inspector') || file.endsWith('coldstart-profile.mts') || base === 'coldstart-profile.mts') {
    resolved.category = 'inspector'
  }
  frameCache.set(cacheKey, resolved)
  return resolved
}

function categorize(base: string, rawFn: string, file: string, fn: string): string {
  if (file.includes('node:inspector') || base === 'node:inspector') return 'inspector'
  if (rawFn === '(idle)') return 'idle'
  if (rawFn === '(garbage collector)') return 'gc'
  if (rawFn === '(program)' || rawFn === '(root)') return 'vm'
  if (
    /compileSourceTextModule|compileForInternalLoader|syncLink|ModuleLoader|SourceTextModule|runEntryPoint|initializeModule/.test(
      rawFn,
    ) ||
    /node:internal\/modules|node:internal\/bootstrap/.test(file)
  ) {
    return 'module_compile'
  }
  if (file.endsWith('agent-env-mcp-server/src/config.ts') || file.endsWith('agent-env-mcp-server/src/lib/server-identity.ts')) {
    return 'config_env'
  }
  if (file.includes('node_modules/zod/') || base === 'chunk-2Q46BKG6.mjs') return 'schema_build'
  if (
    file.endsWith('agent-env-mcp-server/src/runtime.ts') &&
    /buildMcpServerInstance|createLazyToolState|getLazyToolCatalog|getLazyToolCatalogMeta|countExposedTools|registerLazy|ensureLazyToolArtifact|parseLazyCatalogPayload/.test(
      fn,
    )
  ) {
    return 'tool_registry'
  }
  if (
    file.endsWith('agent-env-mcp-server/src/tools/env.ts') &&
    /McpProfile|ProfileSelection|enforceTokenMcpPolicy|resolveMcpProfile|TOOL_GROUPS/.test(fn)
  ) {
    return 'tool_registry'
  }
  if (
    (file.endsWith('agent-env-mcp-server/src/runtime.ts') && /createUnifiedStores/.test(fn)) ||
    file.includes('agent-env-mcp-server/src/store/') ||
    /seedInitialWorkspace|seedState/.test(fn)
  ) {
    return 'storage_open'
  }
  if (/agent-env-mcp-server\/src\/tools\/.*schema/i.test(file)) return 'schema_build'
  return 'other'
}

async function summarizeProfile(profile: CpuProfile): Promise<ProfileSummary> {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  const samples = profile.samples ?? []
  const deltas = profile.timeDeltas ?? []
  const categories: Record<string, number> = {}
  const functions: Record<string, number> = {}
  let totalMs = 0
  for (let i = 0; i < samples.length; i += 1) {
    const node = nodes.get(samples[i]!)
    if (!node) continue
    const weightMs = (deltas[i] ?? 0) / 1000
    totalMs += weightMs
    const resolved = await resolveFrame(node.callFrame)
    categories[resolved.category] = (categories[resolved.category] ?? 0) + weightMs
    const fnKey = `${resolved.fn} [${resolved.file}]`
    functions[fnKey] = (functions[fnKey] ?? 0) + weightMs
  }
  const frames = Object.entries(functions)
    .map(([key, ms]) => ({ key, ms }))
    .filter((frame) => !/\[(?:node:inspector|.*coldstart-profile\.mts)\]/.test(frame.key))
    .sort((a, b) => b.ms - a.ms)
  return { totalMs, categories, functions, frames }
}

interface InspectorConnection {
  send: (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>
  close: () => void
}

async function connectInspector(wsUrl: string): Promise<InspectorConnection> {
  const WS = (globalThis as unknown as { WebSocket: new (url: string) => any }).WebSocket
  const ws = new WS(wsUrl)
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true })
    ws.addEventListener('error', (event: unknown) => reject(new Error(`inspector socket error: ${String(event)}`)), {
      once: true,
    })
  })
  let nextId = 1
  const pending = new Map<number, { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }>()
  ws.addEventListener('message', (event: { data: string }) => {
    const message = JSON.parse(String(event.data)) as { id?: number; result?: Record<string, unknown>; error?: { message?: string } }
    if (typeof message.id !== 'number') return
    const waiter = pending.get(message.id)
    if (!waiter) return
    pending.delete(message.id)
    if (message.error) waiter.reject(new Error(message.error.message ?? 'inspector error'))
    else waiter.resolve(message.result ?? {})
  })
  return {
    send: (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = nextId
        nextId += 1
        pending.set(id, { resolve, reject })
        ws.send(JSON.stringify({ id, method, params }))
      }),
    close: () => {
      try {
        ws.close()
      } catch {
        // ignore close errors
      }
    },
  }
}

interface ColdRun {
  profile: ProfileId
  totalMs: number
  phases: Record<string, number>
  profileStartup: ProfileSummary
  profileToolsList: ProfileSummary
  toolsListMs: number
  toolsListTools: number
  toolsListBytes: number
}

const DIAG_RE = /^\[startup\] (\S+) t=([0-9.]+)ms/

async function runColdOnce(profile: ProfileId, runIndex: number): Promise<ColdRun> {
  const home = join('/tmp', `coldstart-profile-cold-${profile}-${process.pid}-${runIndex}-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const port = await freePort()
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'production',
    AGENT_ENV_HOME: home,
    AGENT_ENV_WORKSPACE_DIR: consoleRoot,
    AGENT_ENV_UI_TOKEN: TOKEN,
    AGENT_ENV_OTEL: '',
    AGENT_ENV_OTEL_ENDPOINT: '',
    AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED: '0',
    AGENT_ENV_STARTUP_DIAGNOSTICS: '1',
  }
  if (COMPILE_CACHE_DIR) childEnv.NODE_COMPILE_CACHE = COMPILE_CACHE_DIR
  else delete childEnv.NODE_COMPILE_CACHE
  const child = spawn(
    process.execPath,
    [...SERVER_NODE_FLAGS, '--inspect-brk=127.0.0.1:0', 'dist-server/server.mjs'],
    {
      cwd: consoleRoot,
      env: childEnv,
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  )
  let stderrText = ''
  const diagnostics = new Map<string, number>()
  let resolveWs: ((url: string) => void) | null = null
  let resolveListening: (() => void) | null = null
  let listeningSeen = false
  const wsUrlPromise = new Promise<string>((resolve) => {
    resolveWs = resolve
  })
  const listeningPromise = new Promise<void>((resolve) => {
    resolveListening = resolve
  })
  child.stderr?.on('data', (chunk) => {
    const text = String(chunk)
    stderrText += text
    for (const line of text.split('\n')) {
      const wsMatch = /Debugger listening on (ws:\/\/\S+)/.exec(line)
      if (wsMatch && resolveWs) {
        resolveWs(wsMatch[1]!)
        resolveWs = null
      }
      const diag = DIAG_RE.exec(line.trim())
      if (diag) {
        diagnostics.set(diag[1]!, Number(diag[2]))
        if (diag[1] === 'listening' && !listeningSeen) {
          listeningSeen = true
          resolveListening?.()
        }
      }
    }
  })
  const exitPromise = new Promise<number | null>((resolve) => {
    child.once('exit', (code) => resolve(code))
    child.once('error', () => resolve(null))
  })
  const spawnAt = performance.now()
  let connection: InspectorConnection | null = null
  const cleanup = async (): Promise<void> => {
    connection?.close()
    if (child.exitCode === null) {
      child.kill('SIGTERM')
      await Promise.race([exitPromise, new Promise((resolve) => setTimeout(resolve, 3_000))])
      if (child.exitCode === null) child.kill('SIGKILL')
    }
    await rm(home, { recursive: true, force: true })
  }
  try {
    const wsUrl = await Promise.race([
      wsUrlPromise,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no inspector URL: ${stderrText.slice(-500)}`)), 15_000)),
    ])
    connection = await connectInspector(wsUrl)
    await connection.send('Profiler.enable')
    await connection.send('Profiler.setSamplingInterval', { interval: 100 })
    await connection.send('Profiler.start')
    await connection.send('Runtime.runIfWaitingForDebugger')
    await Promise.race([
      listeningPromise,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`server did not listen: ${stderrText.slice(-500)}`)), 20_000)),
    ])
    const base = `http://127.0.0.1:${port}`
    const initStarted = performance.now()
    const initResponse = await fetch(`${base}/mcp?profile=${profile}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: LEGACY_PROTOCOL,
          capabilities: {},
          clientInfo: { name: 'coldstart-profile', version: '1.0.0' },
        },
      }),
    })
    const initText = await initResponse.text()
    const initMs = performance.now() - initStarted
    const totalMs = performance.now() - spawnAt
    const initPayload = payloadOf(initResponse.headers.get('content-type') ?? '', initText)
    const initResult = (initPayload.result ?? {}) as { protocolVersion?: string }
    if (initResponse.status !== 200 || !initResult.protocolVersion) {
      throw new Error(`initialize failed: status=${initResponse.status} body=${initText.slice(0, 200)}`)
    }
    const sessionId = initResponse.headers.get('mcp-session-id') ?? ''
    const stop1 = await connection.send('Profiler.stop')
    const profileStartup = await summarizeProfile(stop1.profile as CpuProfile)

    await connection.send('Profiler.start')
    const toolsStarted = performance.now()
    const toolsHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${TOKEN}`,
      'MCP-Protocol-Version': LEGACY_PROTOCOL,
    }
    if (sessionId) toolsHeaders['Mcp-Session-Id'] = sessionId
    const toolsResponse = await fetch(`${base}/mcp?profile=${profile}`, {
      method: 'POST',
      headers: toolsHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    })
    const toolsText = await toolsResponse.text()
    const toolsListMs = performance.now() - toolsStarted
    const toolsPayload = payloadOf(toolsResponse.headers.get('content-type') ?? '', toolsText)
    const toolsResult = (toolsPayload.result ?? {}) as { tools?: unknown[] }
    if (toolsResponse.status !== 200 || !Array.isArray(toolsResult.tools)) {
      throw new Error(`tools/list failed: status=${toolsResponse.status} body=${toolsText.slice(0, 200)}`)
    }
    const stop2 = await connection.send('Profiler.stop')
    const profileToolsList = await summarizeProfile(stop2.profile as CpuProfile)

    const modulesLoaded = diagnostics.get('modules-loaded') ?? 0
    const appEnter = diagnostics.get('app-enter') ?? modulesLoaded
    const storesReady = diagnostics.get('stores-ready') ?? appEnter
    const seedDone = diagnostics.get('seed-done') ?? storesReady
    const appReady = diagnostics.get('app-ready') ?? seedDone
    const listening = diagnostics.get('listening') ?? appReady
    const phases: Record<string, number> = {
      moduleLoad: modulesLoaded,
      storageOpen: storesReady - appEnter,
      seed: seedDone - storesReady,
      appSetup: appReady - seedDone,
      httpListen: listening - appReady,
      firstInitialize: initMs,
      spawnAttachOverhead: Math.max(0, totalMs - listening - initMs),
    }
    return {
      profile,
      totalMs,
      phases,
      profileStartup,
      profileToolsList,
      toolsListMs,
      toolsListTools: toolsResult.tools.length,
      toolsListBytes: Buffer.byteLength(toolsText),
    }
  } finally {
    await cleanup()
  }
}

const startupDiagLines: string[] = []
const originalStderrWrite = process.stderr.write.bind(process.stderr)
function captureStartupDiag(chunk: unknown): boolean {
  const text = String(chunk)
  if (text.startsWith('[startup]')) {
    startupDiagLines.push(text)
    return true
  }
  return originalStderrWrite(chunk as string)
}

interface WarmRun {
  profile: ProfileId
  totalMs: number
  phases: Record<string, number>
  profileStartup: ProfileSummary
  profileToolsList: ProfileSummary
  toolsListMs: number
  toolsListTools: number
  toolsListBytes: number
}

let warmImportMs = 0

async function warmSetup(): Promise<{
  createMcpAioApp: (
    config?: unknown,
    options?: Record<string, unknown>,
  ) => Promise<{ app: import('node:http').RequestListener; stopBackground: () => Promise<void> }>
}> {
  const warmHome = join('/tmp', `coldstart-profile-warm-${process.pid}-${Date.now()}`)
  await mkdir(warmHome, { recursive: true })
  process.env.AGENT_ENV_HOME = warmHome
  process.env.AGENT_ENV_WORKSPACE_DIR = consoleRoot
  process.env.AGENT_ENV_UI_TOKEN = TOKEN
  process.env.AGENT_ENV_OTEL = ''
  process.env.AGENT_ENV_OTEL_ENDPOINT = ''
  process.env.AGENT_ENV_STARTUP_DIAGNOSTICS = '1'
  process.env.NODE_ENV = 'production'
  const importStarted = performance.now()
  const serverModule = (await import(pathToFileURL(join(consoleRoot, 'dist-server', 'server.mjs')).href)) as {
    createMcpAioApp: (
      config?: unknown,
      options?: Record<string, unknown>,
    ) => Promise<{ app: import('node:http').RequestListener; stopBackground: () => Promise<void> }>
  }
  warmImportMs = performance.now() - importStarted
  return { createMcpAioApp: serverModule.createMcpAioApp }
}

function sessionPost(session: inspector.Session, method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    session.post(method as never, (params ?? {}) as never, (error, result) => {
      if (error) reject(error)
      else resolve((result ?? {}) as unknown as Record<string, unknown>)
    })
  })
}

async function runWarmOnce(
  profile: ProfileId,
  createMcpAioApp: Awaited<ReturnType<typeof warmSetup>>['createMcpAioApp'],
  runIndex: number,
  session: inspector.Session,
): Promise<WarmRun> {
  startupDiagLines.length = 0
  await sessionPost(session, 'Profiler.start')
  // Start the wall clock after Profiler.start so the inspector handshake is not
  // counted in the warm start total.
  const started = performance.now()
  const appResult = await createMcpAioApp()
  const appReady = performance.now()
  const diag = new Map<string, number>()
  for (const line of startupDiagLines) {
    const match = DIAG_RE.exec(line.trim())
    if (match) diag.set(match[1]!, Number(match[2]))
  }
  const appEnter = diag.get('app-enter') ?? started
  const storesReady = diag.get('stores-ready') ?? appEnter
  const seedDone = diag.get('seed-done') ?? storesReady
  const demoGitDone = diag.get('demo-git-done') ?? seedDone

  const listenStarted = performance.now()
  const httpServer = createHttpServer(appResult.app)
  const port = await new Promise<number>((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(0, '127.0.0.1', () => {
      const address = httpServer.address()
      if (typeof address === 'object' && address) resolve(address.port)
      else reject(new Error('warm http server has no port'))
    })
  })
  const listenMs = performance.now() - listenStarted
  try {
    const base = `http://127.0.0.1:${port}`
    const initStarted = performance.now()
    const initResponse = await fetch(`${base}/mcp?profile=${profile}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: LEGACY_PROTOCOL,
          capabilities: {},
          clientInfo: { name: 'coldstart-profile-warm', version: '1.0.0' },
        },
      }),
    })
    const initText = await initResponse.text()
    const initMs = performance.now() - initStarted
    const totalMs = performance.now() - started
    const initPayload = payloadOf(initResponse.headers.get('content-type') ?? '', initText)
    const initResult = (initPayload.result ?? {}) as { protocolVersion?: string }
    if (initResponse.status !== 200 || !initResult.protocolVersion) {
      throw new Error(`warm initialize failed: status=${initResponse.status} body=${initText.slice(0, 200)}`)
    }
    const sessionId = initResponse.headers.get('mcp-session-id') ?? ''
    const stop1 = await sessionPost(session, 'Profiler.stop')
    const profileStartup = await summarizeProfile((stop1.profile ?? {}) as CpuProfile)

    await sessionPost(session, 'Profiler.start')
    const toolsStarted = performance.now()
    const toolsHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${TOKEN}`,
      'MCP-Protocol-Version': LEGACY_PROTOCOL,
    }
    if (sessionId) toolsHeaders['Mcp-Session-Id'] = sessionId
    const toolsResponse = await fetch(`${base}/mcp?profile=${profile}`, {
      method: 'POST',
      headers: toolsHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    })
    const toolsText = await toolsResponse.text()
    const toolsListMs = performance.now() - toolsStarted
    const toolsPayload = payloadOf(toolsResponse.headers.get('content-type') ?? '', toolsText)
    const toolsResult = (toolsPayload.result ?? {}) as { tools?: unknown[] }
    if (toolsResponse.status !== 200 || !Array.isArray(toolsResult.tools)) {
      throw new Error(`warm tools/list failed: status=${toolsResponse.status} body=${toolsText.slice(0, 200)}`)
    }
    const stop2 = await sessionPost(session, 'Profiler.stop')
    const profileToolsList = await summarizeProfile((stop2.profile ?? {}) as CpuProfile)

    const phases: Record<string, number> = {
      moduleLoad: 0,
      storageOpen: storesReady - appEnter,
      seed: seedDone - storesReady,
      appSetup: appReady - demoGitDone,
      httpListen: listenMs,
      firstInitialize: initMs,
    }
    return {
      profile,
      totalMs,
      phases,
      profileStartup,
      profileToolsList,
      toolsListMs,
      toolsListTools: toolsResult.tools.length,
      toolsListBytes: Buffer.byteLength(toolsText),
    }
  } finally {
    httpServer.closeAllConnections?.()
    await new Promise<void>((resolve) => httpServer.close(() => resolve()))
    await appResult.stopBackground().catch(() => undefined)
  }
}

interface CaseReport {
  cold: ColdRun[]
  warm: WarmRun[]
}

function summarizeCase(caseRuns: { totalMs: number; phases: Record<string, number>; profileStartup: ProfileSummary; profileToolsList: ProfileSummary; toolsListMs: number; toolsListTools: number; toolsListBytes: number }[]): Record<string, unknown> {
  const phaseKeys = ['moduleLoad', 'storageOpen', 'seed', 'appSetup', 'httpListen', 'firstInitialize', 'spawnAttachOverhead']
  const phases: Record<string, unknown> = {}
  for (const key of phaseKeys) {
    if (caseRuns.some((run) => run.phases[key] !== undefined)) {
      phases[key] = stats(caseRuns.map((run) => run.phases[key] ?? 0))
    }
  }
  const categoryKeys = ['module_compile', 'config_env', 'storage_open', 'tool_registry', 'schema_build', 'inspector', 'gc', 'idle', 'vm', 'other']
  const startupCategories: Record<string, unknown> = {}
  const toolsListCategories: Record<string, unknown> = {}
  for (const key of categoryKeys) {
    startupCategories[key] = stats(caseRuns.map((run) => run.profileStartup.categories[key] ?? 0))
    toolsListCategories[key] = stats(caseRuns.map((run) => run.profileToolsList.categories[key] ?? 0))
  }
  const totals = stats(caseRuns.map((run) => run.totalMs))
  const toolsListStats = stats(caseRuns.map((run) => run.toolsListMs))
  return {
    runs: caseRuns.length,
    totalMs: totals,
    phases,
    startupCategories,
    toolsList: {
      wallMs: toolsListStats,
      tools: caseRuns[0]?.toolsListTools ?? 0,
      bytes: caseRuns[0]?.toolsListBytes ?? 0,
      categories: toolsListCategories,
    },
  }
}

function topFunctions(caseRuns: { totalMs: number; profileStartup: ProfileSummary }[], limit = 12): Array<{ key: string; medianMs: number; shareOfTotal: number }> {
  const keys = new Set<string>()
  for (const run of caseRuns) for (const frame of run.profileStartup.frames.slice(0, 120)) keys.add(frame.key)
  const totals = caseRuns.map((run) => run.totalMs)
  const totalMedian = median(totals)
  const rows = [...keys]
    .filter((key) => !/\[(idle|gc|vm|node:inspector|.*coldstart-profile\.mts)\]/.test(key) && key !== '(idle) []' && key !== '(garbage collector) []' && key !== '(program) []')
    .map((key) => {
      const values = caseRuns.map((run) => run.profileStartup.functions[key] ?? 0)
      return { key, medianMs: round(median(values)) }
    })
  rows.sort((a, b) => b.medianMs - a.medianMs)
  return rows.slice(0, limit).map((row) => ({
    ...row,
    shareOfTotal: totalMedian > 0 ? round((row.medianMs / totalMedian) * 100, 1) : 0,
  }))
}

function topFunctionsForToolsList(caseRuns: { profileToolsList: ProfileSummary; toolsListMs: number }[], limit = 10): Array<{ key: string; medianMs: number; shareOfToolsList: number }> {
  const keys = new Set<string>()
  for (const run of caseRuns) for (const frame of run.profileToolsList.frames.slice(0, 120)) keys.add(frame.key)
  const totalMedian = median(caseRuns.map((run) => run.toolsListMs))
  const rows = [...keys]
    .filter((key) => !/\[(idle|gc|vm|node:inspector|.*coldstart-profile\.mts)\]/.test(key) && key !== '(idle) []' && key !== '(garbage collector) []' && key !== '(program) []')
    .map((key) => {
      const values = caseRuns.map((run) => run.profileToolsList.functions[key] ?? 0)
      return { key, medianMs: round(median(values)) }
    })
  rows.sort((a, b) => b.medianMs - a.medianMs)
  return rows.slice(0, limit).map((row) => ({
    ...row,
    shareOfToolsList: totalMedian > 0 ? round((row.medianMs / totalMedian) * 100, 1) : 0,
  }))
}

function printTable(title: string, rows: Array<[string, { median: number; p95: number }]>, unit = 'ms'): void {
  console.log(`\n${title}`)
  console.log(`${'phase'.padEnd(60)} ${'median'.padStart(9)} ${'p95'.padStart(9)} ${unit}`)
  for (const [label, value] of rows) {
    console.log(`${label.padEnd(60)} ${value.median.toFixed(2).padStart(9)} ${value.p95.toFixed(2).padStart(9)} ${unit}`)
  }
}

async function measureConfigParse(runs: number): Promise<{ median: number; p95: number; runs: number }> {
  const built = await esbuild({
    stdin: {
      contents: "import 'dotenv/config'\nimport './agent-env-mcp-server/src/config.ts'\n",
      resolveDir: consoleRoot,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node22'],
    minify: true,
    charset: 'ascii',
    banner: {
      js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
    },
    write: false,
    logLevel: 'silent',
  })
  const probePath = join('/tmp', `coldstart-config-probe-${process.pid}.mjs`)
  await writeFile(probePath, built.outputFiles[0]!.text)
  const samples: number[] = []
  try {
    const code =
      "const t=performance.now(); await import(process.env.COLDSTART_CONFIG_PROBE); console.log((performance.now()-t).toFixed(4))"
    for (let i = 0; i < runs; i += 1) {
      const probeEnv: NodeJS.ProcessEnv = {
        ...process.env,
        COLDSTART_CONFIG_PROBE: pathToFileURL(probePath).href,
        AGENT_ENV_HOME: join('/tmp', `coldstart-config-home-${process.pid}-${i}`),
        AGENT_ENV_WORKSPACE_DIR: consoleRoot,
        NODE_ENV: 'production',
      }
      if (COMPILE_CACHE_DIR) probeEnv.NODE_COMPILE_CACHE = COMPILE_CACHE_DIR
      else delete probeEnv.NODE_COMPILE_CACHE
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
        encoding: 'utf8',
        env: probeEnv,
        timeout: 15_000,
      })
      const value = Number.parseFloat((result.stdout ?? '').trim().split('\n').pop() ?? '')
      if (Number.isFinite(value)) samples.push(value)
    }
  } finally {
    await rm(probePath, { force: true })
  }
  const summary = stats(samples)
  return { median: summary.median, p95: summary.p95, runs: samples.length }
}

async function main(): Promise<void> {
  console.log('R306 cold/warm start phase profile of console/dist-server/server.mjs (measure only)')
  console.log(
    `machine: Node ${process.version}, ${platform()} ${release()}, ${process.arch}, ${cpus().length} CPUs, ${Math.round(totalmem() / 1024 / 1024)} MB RAM; runs=${RUNS} per case; built server flags: ${SERVER_NODE_FLAGS.join(' ')}`,
  )
  console.log('cold runs attach the V8 inspector before module evaluation; warm runs import the bundle once and reuse the process')

  const configParse = await measureConfigParse(RUNS)
  console.log(
    `config/env parsing isolated probe: median ${configParse.median} ms, p95 ${configParse.p95} ms (n=${configParse.runs}, fresh process importing bundled config.ts + dotenv/config)`,
  )
  const reports: Record<string, { cold: CaseReport['cold']; warm: CaseReport['warm'] }> = {}

  for (const profile of PROFILES) {
    const cold: ColdRun[] = []
    for (let run = 0; run < RUNS; run += 1) {
      cold.push(await runColdOnce(profile, run))
      if ((run + 1) % 5 === 0 || run === RUNS - 1) {
        console.log(`cold ${profile}: ${run + 1}/${RUNS} runs (last total ${cold[cold.length - 1]!.totalMs.toFixed(1)} ms)`)
      }
    }
    reports[profile] = { cold, warm: [] }
  }

  process.stderr.write = captureStartupDiag as typeof process.stderr.write
  const { createMcpAioApp } = await warmSetup()
  const session = new inspector.Session()
  session.connect()
  await sessionPost(session, 'Profiler.enable')
  await sessionPost(session, 'Profiler.setSamplingInterval', { interval: 100 })
  try {
    for (const profile of PROFILES) {
      const warm: WarmRun[] = []
      // One unrecorded warm-up start loads any lazy chunk and creates the
      // home files, so the recorded warm runs measure a real second start.
      await runWarmOnce(profile, createMcpAioApp, -1, session)
      for (let run = 0; run < RUNS; run += 1) {
        warm.push(await runWarmOnce(profile, createMcpAioApp, run, session))
        if ((run + 1) % 5 === 0 || run === RUNS - 1) {
          console.log(`warm ${profile}: ${run + 1}/${RUNS} runs (last total ${warm[warm.length - 1]!.totalMs.toFixed(1)} ms)`)
        }
      }
      reports[profile]!.warm = warm
    }
  } finally {
    session.disconnect()
    process.stderr.write = originalStderrWrite
  }

  const summary: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    configParseMs: configParse,
    machine: {
      node: process.version,
      platform: platform(),
      release: release(),
      arch: process.arch,
      cpus: cpus().length,
      totalMemMb: Math.round(totalmem() / 1024 / 1024),
    },
    runs: RUNS,
    serverNodeFlags: SERVER_NODE_FLAGS,
    compileCacheDir: COMPILE_CACHE_DIR,
    warmBundleImportMs: round(warmImportMs),
    cases: {},
  }

  for (const profile of PROFILES) {
    const { cold, warm } = reports[profile]!
    const coldSummary = summarizeCase(cold)
    const warmSummary = summarizeCase(warm)
    ;(summary.cases as Record<string, unknown>)[profile] = {
      cold: { ...coldSummary, topFunctions: topFunctions(cold), topToolsListFunctions: topFunctionsForToolsList(cold) },
      warm: { ...warmSummary, topFunctions: topFunctions(warm), topToolsListFunctions: topFunctionsForToolsList(warm) },
    }

    console.log(`\n=== profile=${profile} ===`)
    for (const [kind, runs] of [['cold', cold], ['warm', warm]] as const) {
      const caseSummary = kind === 'cold' ? coldSummary : warmSummary
      const phases = caseSummary.phases as Record<string, { median: number; p95: number }>
      const startupCategories = caseSummary.startupCategories as Record<string, { median: number; p95: number }>
      const toolsList = caseSummary.toolsList as {
        wallMs: { median: number; p95: number }
        categories: Record<string, { median: number; p95: number }>
        tools: number
        bytes: number
      }
      printTable(`${kind} start phases (${profile}, n=${RUNS})`, [
        ['module load (spawn -> modules-loaded)', phases.moduleLoad!],
        [
          kind === 'cold'
            ? '  config and env parsing (isolated probe, inside load)'
            : '  config and env parsing (0: parsed once at import)',
          kind === 'cold' ? configParse : { median: 0, p95: 0 },
        ],
        ['  schema build (Zod, CPU attributed)', startupCategories.schema_build!],
        ['  tool registry build (CPU attributed)', startupCategories.tool_registry!],
        ['storage open (app-enter -> stores-ready)', phases.storageOpen!],
        ['seed workspace (stores-ready -> seed-done)', phases.seed!],
        ['app routes/setup (seed-done -> app-ready)', phases.appSetup!],
        ['HTTP listen (app-ready -> listening)', phases.httpListen!],
        ['first initialize (client round trip)', phases.firstInitialize!],
        ...(kind === 'cold' ? [['spawn/exec + profiler attach + transport', phases.spawnAttachOverhead!] as [string, { median: number; p95: number }]] : []),
        [`total ${kind} start`, caseSummary.totalMs as { median: number; p95: number }],
      ])
      printTable(`${kind} first tools/list (${profile}, ${toolsList.tools} tools, ${toolsList.bytes} bytes)`, [
        ['first tools/list (client round trip)', toolsList.wallMs],
        ['  tool registry build (CPU attributed)', toolsList.categories.tool_registry!],
        ['  schema build (Zod, CPU attributed)', toolsList.categories.schema_build!],
      ])
      console.log(`\n${kind} top CPU costs (${profile}) median self time / total median`)
      for (const row of (kind === 'cold' ? topFunctions(cold) : topFunctions(warm)).slice(0, 10)) {
        console.log(`  ${row.medianMs.toFixed(2).padStart(8)} ms ${String(row.shareOfTotal).padStart(5)}%  ${row.key}`)
      }
      console.log(`${kind} first tools/list top CPU costs (${profile}) median self time / tools/list median`)
      for (const row of (kind === 'cold' ? topFunctionsForToolsList(cold) : topFunctionsForToolsList(warm)).slice(0, 6)) {
        console.log(`  ${row.medianMs.toFixed(2).padStart(8)} ms ${String(row.shareOfToolsList).padStart(5)}%  ${row.key}`)
      }
    }
  }
  console.log(`\nwarm bundle import (one time, before warm runs): ${warmImportMs.toFixed(1)} ms`)
  console.log('\nNotes: config/env parsing, schema build and tool registry build are CPU sample sums and can overlap wall phases;')
  console.log('legacy initialize defers the tool catalogue parse (R14), so tool registry build is mostly charged to first tools/list.')
  console.log('Cold total includes V8 inspector attach before module evaluation; compare with --startup-gate for the CI-shaped total.')
  console.log('The warm runs reuse one temporary home after the one-time import.')

  if (REPORT_PATH) {
    await writeFile(REPORT_PATH, `${JSON.stringify(summary, null, 2)}\n`)
    console.log(`\nwrote ${REPORT_PATH}`)
  }
}

await main()
