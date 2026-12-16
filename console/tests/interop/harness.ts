/**
 * Shared helpers for the client interoperability suite.
 *
 * The suite drives the built artifacts in `dist-server/` (never tsx), because
 * the point is to test what users actually run: `npm run build:server` first.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer as createHttpServer, type Server } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const serverBundle = join(consoleRoot, 'dist-server', 'server.mjs')
export const stdioBundle = join(consoleRoot, 'dist-server', 'stdio.mjs')

export const MODERN = '2026-07-28'
export const LEGACY = '2025-11-25'

export interface SlowStats {
  hits: number
  aborts: number
  completes: number
}

export interface SlowUpstream {
  origin: string
  urlFor(ms: number, id: string): string
  stats(id: string): SlowStats
  waitFor(id: string, predicate: (stats: SlowStats) => boolean, timeoutMs: number, label: string): Promise<SlowStats>
  close(): Promise<void>
}

export async function freePort(): Promise<number> {
  return await new Promise<number>((resolvePort, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = address && typeof address === 'object' ? address.port : 0
      probe.close(() => resolvePort(port))
    })
  })
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms))
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause
    return cause ? `${error.name}: ${error.message} (cause: ${errorMessage(cause)})` : `${error.name}: ${error.message}`
  }
  return String(error)
}

export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs} ms waiting for ${label}`)), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Slow loopback HTTP server used by the slow `web_fetch` tool calls. It answers
 * `/stats/<id>` with JSON so a client process can wait until its tool call has
 * really reached the upstream before cancelling or dropping the connection.
 */
export async function startSlowUpstream(): Promise<SlowUpstream> {
  const statsById = new Map<string, SlowStats>()
  const entry = (id: string): SlowStats => {
    let current = statsById.get(id)
    if (!current) {
      current = { hits: 0, aborts: 0, completes: 0 }
      statsById.set(id, current)
    }
    return current
  }

  const server: Server = createHttpServer((req, res) => {
    const parsed = new URL(req.url ?? '/', 'http://127.0.0.1')
    const statsMatch = parsed.pathname.match(/^\/stats\/([^/]+)$/)
    if (statsMatch) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(entry(decodeURIComponent(statsMatch[1]!))))
      return
    }
    const slowMatch = parsed.pathname.match(/^\/slow\/([^/]+)$/)
    if (!slowMatch) {
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      res.end('not found')
      return
    }
    const id = decodeURIComponent(slowMatch[1]!)
    const current = entry(id)
    const ms = Number(parsed.searchParams.get('ms') ?? '1000')
    current.hits += 1
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    const timer = setTimeout(() => {
      if (res.writableEnded) return
      current.completes += 1
      res.end('slow-ok')
    }, Number.isFinite(ms) && ms >= 0 ? ms : 1000)
    res.on('close', () => {
      if (!res.writableEnded) {
        clearTimeout(timer)
        current.aborts += 1
      }
    })
  })
  server.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const port = (server.address() as { port: number }).port
  const origin = `http://127.0.0.1:${port}`

  const waitFor = async (
    id: string,
    predicate: (stats: SlowStats) => boolean,
    timeoutMs: number,
    label: string,
  ): Promise<SlowStats> => {
    const startedAt = Date.now()
    for (;;) {
      const current = statsById.get(id) ?? { hits: 0, aborts: 0, completes: 0 }
      if (predicate(current)) return current
      if (Date.now() - startedAt > timeoutMs) {
        throw new Error(
          `timed out after ${timeoutMs} ms waiting for ${label}; stats=${JSON.stringify(current)}`,
        )
      }
      await delay(20)
    }
  }

  return {
    origin,
    urlFor: (ms, id) => `${origin}/slow/${encodeURIComponent(id)}?ms=${ms}`,
    stats: (id) => ({ ...(statsById.get(id) ?? { hits: 0, aborts: 0, completes: 0 }) }),
    waitFor,
    close: async () => {
      server.closeAllConnections?.()
      await new Promise<void>((done) => server.close(() => done()))
    },
  }
}

export interface BuiltServer {
  base: string
  token: string
  home: string
  port: number
  logs(): string
  /** Abrupt SIGKILL (crash simulation); leaves the home directory for a restart. */
  killHard(): Promise<void>
  stop(): Promise<void>
}

export async function startBuiltServer(
  options: {
    allowedOrigins?: string[]
    env?: Record<string, string>
    /** Reuse an existing home (restart); the caller removes it after the test. */
    home?: string
    port?: number
    /** Reuse an existing bearer token (restart skips claim/mint). */
    token?: string
  } = {},
): Promise<BuiltServer> {
  if (!existsSync(serverBundle)) {
    throw new Error(`missing ${serverBundle}; run "npm run build:server" in console/ before the interoperability suite`)
  }
  if (!existsSync(stdioBundle)) {
    throw new Error(`missing ${stdioBundle}; run "npm run build:server" in console/ before the interoperability suite`)
  }
  const reused = Boolean(options.home)
  const home = options.home ?? (await mkdtemp(join(tmpdir(), 'mcp-interop-server-')))
  if (reused) await mkdir(home, { recursive: true })
  const port = options.port ?? (await freePort())
  const base = `http://127.0.0.1:${port}`
  let logs = ''
  const child: ChildProcess = spawn(process.execPath, [serverBundle], {
    cwd: consoleRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: consoleRoot,
      AGENT_ENV_SSRF_ALLOW_LOCAL: '1',
      AGENT_ENV_MCP_ALLOWED_ORIGINS: (options.allowedOrigins ?? []).join(','),
      ...options.env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk) => {
    logs += String(chunk)
  })
  child.stderr?.on('data', (chunk) => {
    logs += String(chunk)
  })
  let exited = false
  child.once('exit', () => {
    exited = true
  })

  const killHard = async (): Promise<void> => {
    if (exited) return
    child.kill('SIGKILL')
    await Promise.race([
      new Promise<void>((done) => child.once('exit', () => done())),
      delay(1500),
    ])
  }
  const stop = async (): Promise<void> => {
    if (!exited) {
      child.kill('SIGTERM')
      const exitedCleanly = await Promise.race([
        new Promise<boolean>((done) => child.once('exit', () => done(true))),
        delay(3000).then(() => false),
      ])
      if (!exitedCleanly && !exited) {
        child.kill('SIGKILL')
        await Promise.race([
          new Promise<void>((done) => child.once('exit', () => done())),
          delay(1000),
        ])
      }
    }
    if (!reused) await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }

  try {
    const startedAt = Date.now()
    let ready = false
    while (Date.now() - startedAt < 20_000) {
      if (exited) throw new Error(`built server exited before it was ready:\n${logs.slice(-2000)}`)
      try {
        const res = await fetch(`${base}/api/mcp/profiles`)
        await res.arrayBuffer().catch(() => undefined)
        ready = true
        break
      } catch {
        await delay(100)
      }
    }
    if (!ready) throw new Error(`built server did not become ready within 20 s:\n${logs.slice(-2000)}`)

    if (options.token) {
      return {
        base,
        token: options.token,
        home,
        port,
        logs: () => logs,
        killHard,
        stop,
      }
    }

    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: `interop-pass-${Date.now()}` }),
    })
    const claimBody = (await claim.json()) as { sessionToken?: string; error?: string }
    if (claim.status !== 201 || !claimBody.sessionToken) {
      throw new Error(`auth claim failed (${claim.status}): ${claimBody.error ?? JSON.stringify(claimBody)}`)
    }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${claimBody.sessionToken}` },
      body: JSON.stringify({
        label: 'interop-suite',
        role: 'admin',
        scopes: ['mcp:call', 'mcp:write', 'memory:read', 'memory:write', 'traces:read', 'admin'],
      }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    if (minted.status !== 201 || !mintedBody.token) {
      throw new Error(`token mint failed (${minted.status}): ${mintedBody.error ?? JSON.stringify(mintedBody)}`)
    }
    return {
      base,
      token: mintedBody.token,
      home,
      port,
      logs: () => logs,
      killHard,
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}
