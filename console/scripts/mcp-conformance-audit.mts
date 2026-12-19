#!/usr/bin/env tsx
/**
 * R253 / T52: local MCP conformance audit helper.
 *
 * The official `server` command has no `--header` option, so this script starts
 * the console on a loopback port, puts a tiny proxy in front of `/mcp` that only
 * adds `Authorization: Bearer <AGENT_ENV_UI_TOKEN>` and forwards everything else
 * unchanged, then runs the pinned official conformance suite against the proxy.
 *
 * R274 / T66: optional --expected-failures PATH evaluates the saved server
 * checks.json files (including not-scored scenarios) against a pinned per-check
 * YAML baseline and reports unexpected failures (regressions) and stale entries
 * (a listed failure that now passes, is skipped, or disappears).
 *
 * Usage (from console/):
 *   ./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts [--output-dir DIR]
 *     [--expected-failures PATH]
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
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

function parseArgs(): { outputDir: string; expectedFailuresPath?: string } {
  const args = process.argv.slice(2)
  let outputDir = join(tmpdir(), 'mcp-conformance-audit')
  let expectedFailuresPath: string | undefined
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--output-dir') {
      if (!args[i + 1]) throw new Error('--output-dir requires a path')
      outputDir = resolve(args[i + 1]!)
      i += 1
    } else if (args[i] === '--expected-failures') {
      if (!args[i + 1]) throw new Error('--expected-failures requires a path')
      expectedFailuresPath = resolve(args[i + 1]!)
      i += 1
    }
  }
  return { outputDir, expectedFailuresPath }
}

function loadExpectedFailures(filePath: string): string[] {
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/)
  const entries: string[] = []
  const seen = new Set<string>()
  let inServer = false
  let sawServer = false
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!.replace(/\s+#.*$/, '').trim()
    if (!raw || raw.startsWith('#')) continue
    if (raw === 'server:') {
      inServer = true
      sawServer = true
      continue
    }
    if (/^[A-Za-z_][\w-]*:\s*$/.test(raw)) {
      inServer = false
      continue
    }
    if (!raw.startsWith('- ')) {
      throw new Error(`Invalid expected-failures file ${filePath}:${i + 1}: expected a YAML list item under server:`)
    }
    if (!inServer) {
      throw new Error(`Invalid expected-failures file ${filePath}:${i + 1}: entries must be under the server: section`)
    }
    const entry = raw.slice(2).trim()
    const sep = entry.indexOf(':')
    if (sep <= 0 || sep === entry.length - 1 || /\s/.test(entry)) {
      throw new Error(`Invalid expected-failures file ${filePath}:${i + 1}: entry ${JSON.stringify(entry)} must be <scenario>:<check-id>`)
    }
    if (seen.has(entry)) {
      throw new Error(`Invalid expected-failures file ${filePath}:${i + 1}: duplicate entry ${JSON.stringify(entry)}`)
    }
    seen.add(entry)
    entries.push(entry)
  }
  if (!sawServer) throw new Error(`Invalid expected-failures file ${filePath}: missing server: section`)
  return entries
}

interface ObservedCheck {
  id: string
  status: string
}

function collectServerResults(outDir: string): Map<string, ObservedCheck[]> {
  const results = new Map<string, ObservedCheck[]>()
  if (!existsSync(outDir)) return results
  for (const item of readdirSync(outDir, { withFileTypes: true })) {
    if (!item.isDirectory()) continue
    const matched = item.name.match(/^server-(.+?)-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}/)
    if (!matched) continue
    const checksPath = join(outDir, item.name, 'checks.json')
    if (!existsSync(checksPath)) continue
    const parsed = JSON.parse(readFileSync(checksPath, 'utf8')) as unknown
    if (!Array.isArray(parsed)) {
      throw new Error(`Invalid checks.json in ${checksPath}: expected an array`)
    }
    const checks: ObservedCheck[] = []
    for (const check of parsed) {
      if (typeof check !== 'object' || check === null) continue
      const id = (check as { id?: unknown }).id
      const status = (check as { status?: unknown }).status
      if (typeof id === 'string' && typeof status === 'string') checks.push({ id, status })
    }
    results.set(matched[1]!, checks)
  }
  return results
}

function evaluateExpectedFailures(
  outputDir: string,
  baselinePath: string,
): { unexpected: string[]; stale: string[]; expected: string[] } {
  const baseline = loadExpectedFailures(baselinePath)
  const baselineSet = new Set(baseline)
  const observedFailures = new Set<string>()
  for (const revision of ['2026-07-28', '2025-11-25']) {
    const results = collectServerResults(join(outputDir, `server-${revision}`))
    for (const [scenario, checks] of results) {
      for (const check of checks) {
        if (check.status === 'FAILURE') {
          observedFailures.add(`${scenario}:${check.id}`)
        }
      }
    }
  }
  const expected = baseline.filter((entry) => observedFailures.has(entry))
  const stale = baseline.filter((entry) => !observedFailures.has(entry))
  const unexpected = [...observedFailures]
    .filter((entry) => !baselineSet.has(entry))
    .sort()
  return { unexpected, stale, expected }
}

function printExpectedFailuresReport(
  baselinePath: string,
  result: { unexpected: string[]; stale: string[]; expected: string[] },
): void {
  console.log(`\n[audit] expected-failures baseline: ${baselinePath}`)
  console.log(
    `[audit] baseline entries=${result.expected.length + result.stale.length} ` +
      `matched=${result.expected.length} unexpected=${result.unexpected.length} stale=${result.stale.length}`,
  )
  if (result.unexpected.length > 0) {
    console.log('[audit] unexpected failures (regressions, not in baseline):')
    for (const entry of result.unexpected) console.log(`  NEW ${entry}`)
  }
  if (result.stale.length > 0) {
    console.log('[audit] stale baseline entries (now passing, skipped, or absent):')
    for (const entry of result.stale) console.log(`  STALE ${entry}`)
  }
  if (result.unexpected.length === 0 && result.stale.length === 0) {
    console.log('[audit] baseline OK: all failures are expected and no stale entries')
  }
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
  const { outputDir, expectedFailuresPath } = parseArgs()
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
    if (expectedFailuresPath) {
      // Validate the baseline before starting the long suite run.
      loadExpectedFailures(expectedFailuresPath)
    }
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
    if (expectedFailuresPath) {
      const baselineResult = evaluateExpectedFailures(outputDir, expectedFailuresPath)
      printExpectedFailuresReport(expectedFailuresPath, baselineResult)
      if (baselineResult.unexpected.length > 0 || baselineResult.stale.length > 0) exitCode = 1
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
