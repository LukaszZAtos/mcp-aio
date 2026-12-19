#!/usr/bin/env tsx
/**
 * R267 / T61: local authorization-server evidence for the MCP auth extensions.
 *
 * Starts the console on a loopback port with a temporary home, registers one
 * public DCR client for the conformance callback (http://127.0.0.1:3000/callback)
 * and runs an `@modelcontextprotocol/conformance@0.2.0 authorization` scenario
 * against it. The official DPoP scenario prints a login URL when the server is
 * login-gated; this helper completes the operator login and consent over HTTP
 * so the scenario can receive its callback without a browser.
 *
 * Usage (from console/):
 *   ./node_modules/.bin/tsx scripts/auth-extension-evidence.mts \
 *     --scenario dpop --spec-version draft --dpop 1 \
 *     --output-dir /tmp/r267-auth-dpop-on
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONFORMANCE_VERSION = '0.2.0'
const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const serverPort = 4331
const callbackPort = 3000
const token = randomBytes(24).toString('hex')

interface Args {
  scenario: string
  specVersion: string
  dpop: string
  outputDir: string
}

function parseArgs(): Args {
  const argv = process.argv.slice(2)
  const args: Args = {
    scenario: 'dpop',
    specVersion: 'draft',
    dpop: '0',
    outputDir: join(tmpdir(), 'r267-auth-extension'),
  }
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    const value = argv[i + 1]
    if (!value) continue
    if (key === '--scenario') args.scenario = value
    else if (key === '--spec-version') args.specVersion = value
    else if (key === '--dpop') args.dpop = value
    else if (key === '--output-dir') args.outputDir = resolve(value)
    else continue
    i += 1
  }
  return args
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

function requestIdOf(html: string): string {
  const match = /name="request_id" value="([^"]+)"/.exec(html)
  if (!match?.[1]) throw new Error('Consent page has no request_id')
  return match[1]
}

async function registerClient(base: string): Promise<string> {
  const res = await fetch(`${base}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'R267 conformance client',
      redirect_uris: [`http://127.0.0.1:${callbackPort}/callback`],
      application_type: 'native',
    }),
  })
  if (res.status !== 201) throw new Error(`DCR failed: ${res.status} ${await res.text()}`)
  const body = (await res.json()) as { client_id?: string }
  if (!body.client_id) throw new Error('DCR returned no client_id')
  return body.client_id
}

async function completeLogin(authorizeUrl: string, passcode: string): Promise<void> {
  const page = await fetch(authorizeUrl, { redirect: 'manual' })
  let html = await page.text()
  if (page.status !== 200) throw new Error(`authorize returned ${page.status}`)
  let requestId = requestIdOf(html)
  const login = await fetch(new URL('/oauth/login', authorizeUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ request_id: requestId, passcode, decision: 'approve' }).toString(),
    redirect: 'manual',
  })
  let callback: string | null = null
  let cookie = ''
  if (login.status === 303 || login.status === 302) {
    const location = login.headers.get('location') ?? ''
    if (location.startsWith('/oauth/consent')) {
      cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
      const consent = await fetch(new URL(location, authorizeUrl), { headers: { Cookie: cookie } })
      html = await consent.text()
      if (consent.status !== 200) throw new Error(`consent page returned ${consent.status}`)
      requestId = requestIdOf(html)
      const decision = await fetch(new URL('/oauth/consent', authorizeUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
        body: new URLSearchParams({ request_id: requestId, decision: 'approve' }).toString(),
        redirect: 'manual',
      })
      if (decision.status !== 302 && decision.status !== 303) {
        throw new Error(`consent decision returned ${decision.status}: ${await decision.text()}`)
      }
      callback = decision.headers.get('location')
    } else {
      callback = location
    }
  } else {
    throw new Error(`login returned ${login.status}: ${await login.text()}`)
  }
  if (!callback) throw new Error('approval returned no callback URL')
  const callbackRes = await fetch(new URL(callback, authorizeUrl))
  if (!callbackRes.ok) throw new Error(`callback returned ${callbackRes.status}`)
}

async function runScenario(args: Args, base: string, clientId: string): Promise<number> {
  const out = join(args.outputDir, args.scenario.replace(/[^a-z0-9-]/gi, '-'))
  rmSync(out, { recursive: true, force: true })
  const conformanceArgs = [
    '--yes',
    `@modelcontextprotocol/conformance@${CONFORMANCE_VERSION}`,
    'authorization',
    '--url',
    base,
    '--scenario',
    args.scenario,
    '--spec-version',
    args.specVersion,
    '--client-id',
    clientId,
    '--resource',
    `${base}/mcp`,
    '--port',
    String(callbackPort),
    '--output-dir',
    out,
  ]
  console.log(`[evidence] npx ${conformanceArgs.join(' ')}`)
  const child = spawn('npx', conformanceArgs, { cwd: consoleRoot, stdio: ['ignore', 'pipe', 'pipe'] })
  let buffer = ''
  let handled = false
  const onChunk = (chunk: Buffer): void => {
    const text = String(chunk)
    process.stdout.write(text)
    buffer += text
    if (handled) return
    const match = new RegExp(`${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/authorize\\?[^\\s]+`).exec(buffer)
    if (!match) return
    handled = true
    const url = match[0]
    void completeLogin(url, token).catch((error) => {
      console.error(`[evidence] login automation failed: ${error instanceof Error ? error.message : String(error)}`)
      child.kill('SIGTERM')
    })
  }
  child.stdout?.on('data', onChunk)
  child.stderr?.on('data', (chunk: Buffer) => process.stderr.write(String(chunk)))
  const code = await new Promise<number>((resolvePromise) => {
    child.once('exit', (exitCode) => resolvePromise(exitCode ?? 1))
    child.once('error', () => resolvePromise(1))
  })
  let checksPath = join(out, 'checks.json')
  try {
    if (!readFileSync(checksPath, 'utf8')) throw new Error('empty')
  } catch {
    const sub = readdirSync(out, { withFileTypes: true }).find((entry) => entry.isDirectory())
    if (sub) checksPath = join(out, sub.name, 'checks.json')
  }
  try {
    const checks = JSON.parse(readFileSync(checksPath, 'utf8')) as Array<{ id: string; status: string; errorMessage?: string }>
    console.log(`[evidence] checks.json (${checks.length}):`)
    for (const check of checks) console.log(`  - ${check.id}: ${check.status}${check.errorMessage ? ` (${check.errorMessage})` : ''}`)
  } catch {
    console.error(`[evidence] no checks.json under ${out}`)
  }
  return code
}

async function main(): Promise<void> {
  const args = parseArgs()
  const home = join(tmpdir(), `r267-auth-home-${process.pid}`)
  rmSync(home, { recursive: true, force: true })
  mkdirSync(home, { recursive: true })
  mkdirSync(args.outputDir, { recursive: true })

  const server = spawn('./node_modules/.bin/tsx', ['server.ts'], {
    cwd: consoleRoot,
    env: {
      ...process.env,
      AGENT_ENV_HOME: home,
      AGENT_ENV_UI_TOKEN: token,
      AGENT_ENV_OAUTH_DPOP_ENABLED: args.dpop === '1' ? '1' : '0',
      PORT: String(serverPort),
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout?.on('data', (chunk: Buffer) => process.stdout.write(`[server] ${String(chunk)}`))
  server.stderr?.on('data', (chunk: Buffer) => process.stderr.write(`[server] ${String(chunk)}`))

  let exitCode = 0
  try {
    const base = `http://127.0.0.1:${serverPort}`
    await waitForHealth(`${base}/api/health`, 60_000)
    const clientId = await registerClient(base)
    console.log(`[evidence] console ready on ${base}; client ${clientId}; dpop=${args.dpop === '1' ? 'on' : 'off'}`)
    exitCode = await runScenario(args, base, clientId)
    console.log(`[evidence] scenario exit=${exitCode}`)
  } catch (error) {
    console.error(`[evidence] failed: ${error instanceof Error ? error.message : String(error)}`)
    exitCode = 1
  } finally {
    await stopChild(server)
    rmSync(home, { recursive: true, force: true })
  }
  process.exit(exitCode)
}

void main()
