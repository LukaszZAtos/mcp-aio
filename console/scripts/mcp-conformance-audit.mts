#!/usr/bin/env tsx
/**
 * R253 / T52: local MCP conformance audit helper.
 *
 * The official `server` command has no `--header` option, so this script starts
 * the console on a loopback port, puts a tiny proxy in front of `/mcp` that only
 * adds `Authorization: Bearer <AGENT_ENV_UI_TOKEN>` and forwards everything else
 * unchanged, then runs the pinned official conformance suite against the proxy.
 *
 * Usage (from console/):
 *   ./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts [--output-dir DIR]
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const CONFORMANCE_VERSION = '0.2.0'
const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const serverPort = 4321
const proxyPort = 4322
const token = randomBytes(24).toString('hex')
const fixtureMrtrKey = randomBytes(32).toString('hex')
const fixtureAdapterUrl = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'mcp-conformance-fixtures.mjs')).href

function parseArgs(): { outputDir: string } {
  const args = process.argv.slice(2)
  let outputDir = join(tmpdir(), 'mcp-conformance-audit')
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--output-dir' && args[i + 1]) {
      outputDir = resolve(args[i + 1]!)
      i += 1
    }
  }
  return { outputDir }
}

function waitForHealth(url: string, timeoutMs: number): Promise<void> {
  const started = Date.now()
  return new Promise((resolvePromise, reject) => {
    const attempt = async (): Promise<void> => {
      try {
        const res = await fetch(url)
        if (res.ok) {
          resolvePromise()
          return
        }
      } catch {
        // Server is still starting.
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error(`Local console did not become healthy within ${timeoutMs} ms`))
        return
      }
      setTimeout(() => void attempt(), 500)
    }
    void attempt()
  })
}

function startAuthProxy(): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    const headers = { ...req.headers, authorization: `Bearer ${token}` }
    const upstream = http.request(
      {
        host: '127.0.0.1',
        port: serverPort,
        method: req.method,
        path: req.url,
        headers,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers)
        upstreamRes.pipe(res)
      },
    )
    upstream.on('error', (error) => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: String(error) }))
    })
    req.on('aborted', () => upstream.destroy())
    req.pipe(upstream)
  })
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(proxyPort, '127.0.0.1', () => resolvePromise(server))
  })
}

function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.killed) return Promise.resolve()
  return new Promise((resolvePromise) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolvePromise()
    }, 5000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolvePromise()
    })
    child.kill('SIGTERM')
  })
}

async function runConformance(label: string, args: string[]): Promise<number> {
  console.log(`\n[audit] ${label}: npx --yes @modelcontextprotocol/conformance@${CONFORMANCE_VERSION} ${args.join(' ')}`)
  const child = spawn(
    'npx',
    ['--yes', `@modelcontextprotocol/conformance@${CONFORMANCE_VERSION}`, ...args],
    { cwd: consoleRoot, stdio: 'inherit' },
  )
  return await new Promise((resolvePromise) => {
    child.once('error', (error) => {
      console.error(`[audit] failed to start conformance: ${String(error)}`)
      resolvePromise(1)
    })
    child.once('exit', (code) => resolvePromise(code ?? 1))
  })
}

async function main(): Promise<void> {
  const { outputDir } = parseArgs()
  const home = join(tmpdir(), `mcp-conformance-home-${process.pid}`)
  rmSync(home, { recursive: true, force: true })
  mkdirSync(home, { recursive: true })
  mkdirSync(outputDir, { recursive: true })

  const server = spawn('./node_modules/.bin/tsx', ['server.ts'], {
    cwd: consoleRoot,
    env: {
      ...process.env,
      AGENT_ENV_HOME: home,
      AGENT_ENV_UI_TOKEN: token,
      PORT: String(serverPort),
      NODE_ENV: 'production',
      AGENT_ENV_CONFORMANCE_FIXTURES: '1',
      AGENT_ENV_MRTR_STATE_KEY: fixtureMrtrKey,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${fixtureAdapterUrl}`.trim(),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout?.on('data', (chunk: Buffer) => process.stdout.write(`[server] ${String(chunk)}`))
  server.stderr?.on('data', (chunk: Buffer) => process.stderr.write(`[server] ${String(chunk)}`))
  server.once('error', (error) => console.error(`[audit] server spawn error: ${String(error)}`))

  let proxy: http.Server | null = null
  let exitCode = 0
  try {
    await waitForHealth(`http://127.0.0.1:${serverPort}/api/health`, 60_000)
    proxy = await startAuthProxy()
    console.log(`[audit] console ready on http://127.0.0.1:${serverPort}; auth proxy on http://127.0.0.1:${proxyPort}/mcp`)

    const url = `http://127.0.0.1:${proxyPort}/mcp`
    for (const revision of ['2026-07-28', '2025-11-25']) {
      const out = join(outputDir, `server-${revision}`)
      rmSync(out, { recursive: true, force: true })
      const code = await runConformance(`server requirements ${revision}`, [
        'server',
        '--url', url,
        '--requirements', revision,
        '--timeout', '20000',
        '--output-dir', out,
      ])
      // Non-zero is expected while fixture scenarios fail; keep running the audit.
      console.log(`[audit] server ${revision} exit=${code}`)
    }

    for (const revision of ['2026-07-28', '2025-11-25']) {
      const out = join(outputDir, `auth-metadata-${revision}`)
      rmSync(out, { recursive: true, force: true })
      const code = await runConformance(`authorization metadata ${revision}`, [
        'authorization',
        '--url', `http://127.0.0.1:${serverPort}`,
        '--scenario', 'authorization-server-metadata-endpoint',
        '--spec-version', revision,
        '--output-dir', out,
      ])
      console.log(`[audit] auth metadata ${revision} exit=${code}`)
      if (code !== 0) exitCode = 1
    }
    console.log(`\n[audit] results saved under ${outputDir}`)
  } catch (error) {
    console.error(`[audit] failed: ${error instanceof Error ? error.message : String(error)}`)
    exitCode = 1
  } finally {
    if (proxy) await new Promise<void>((resolvePromise) => proxy!.close(() => resolvePromise()))
    await stopChild(server)
    rmSync(home, { recursive: true, force: true })
  }
  process.exit(exitCode)
}

void main()
