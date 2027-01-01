/**
 * R554 header mismatch client compatibility metrics and automatic log-only expiry.
 *
 * Covers:
 * - metrics count total requests, with/without headers, mismatches (method/name),
 *   log-only allowances, rejections and per-client rows from request counters;
 * - log-only window validation rejects bad/past timestamps and logOnlyUntil
 *   together with error mode;
 * - an expired log-only window automatically returns effective mode to error,
 *   writes one flag/auto_expire audit row (with before/after) and rejects later
 *   mismatches again;
 * - real Chromium UI shows metrics, client table and the window input and saves
 *   a window, or explicit source fallback when Chromium/dist is unavailable.
 *
 * Run from console/:
 *   npx tsx tests/r554-headers-metrics-expiry.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, any>
const MODERN = '2026-07-28'

function findChromium(): string | undefined {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) return process.env.CHROMIUM_PATH
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  if (!existsSync(cache)) return undefined
  const builds = readdirSync(cache).sort().reverse()
  for (const build of builds.filter((name) => name.startsWith('chromium_headless_shell-'))) {
    const candidate = join(cache, build, 'chrome-linux/headless_shell')
    if (existsSync(candidate)) return candidate
  }
  for (const build of builds.filter((name) => name.startsWith('chromium-'))) {
    const candidate = join(cache, build, 'chrome-linux/chrome')
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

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

function toLocalInput(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r554-headers-'))
const workspace = await mkdtemp(join(tmpdir(), 'r554-headers-ws-'))
const adminToken = 'r554-headers-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
let browser: Awaited<ReturnType<typeof import('playwright-core').chromium.launch>> | null = null

try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_UI_TOKEN: adminToken,
      AGENT_ENV_BIND_HOST: '127.0.0.1',
      AGENT_ENV_AUTO_UPDATE: '0',
      AGENT_ENV_DEMO: '',
      AGENT_ENV_SKILL_SYNC: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) break
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
    })
    return { status: res.status, body: (await res.json()) as T }
  }
  const mcpRequest = async (options: {
    client: string
    bodyMethod: string
    headerMethod?: string
    headerName?: string
    headerless?: boolean
  }): Promise<{ status: number; payload: Json }> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${adminToken}`,
    }
    if (!options.headerless) {
      headers['MCP-Protocol-Version'] = MODERN
      headers['Mcp-Method'] = options.headerMethod ?? options.bodyMethod
      if (options.headerName) headers['Mcp-Name'] = options.headerName
    }
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: options.bodyMethod,
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: options.client, version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    return { status: res.status, payload: payloadOf(res.headers.get('content-type') ?? '', text) as Json }
  }

  // ---- 1. Validation of the log-only window ----
  const initial = await api<Json>('/api/mcp/headers/config')
  assert.equal(initial.status, 200)
  assert.equal(initial.body.mode, 'error')
  assert.equal(initial.body.effectiveMode, 'error')
  assert.equal(initial.body.logOnlyUntil, null)
  assert.deepEqual(initial.body.allowedModes, ['error', 'log-only'])

  const badUntil = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ mode: 'log-only', logOnlyUntil: 'not-a-date' }),
  })
  assert.equal(badUntil.status, 400)
  assert.equal(badUntil.body.error, 'invalid-log-only-until')
  assert.match(String(badUntil.body.message), /future ISO timestamp/)
  const pastUntil = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ mode: 'log-only', logOnlyUntil: new Date(Date.now() - 60_000).toISOString() }),
  })
  assert.equal(pastUntil.status, 400)
  assert.equal(pastUntil.body.error, 'invalid-log-only-until')
  const untilWithError = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ mode: 'error', logOnlyUntil: new Date(Date.now() + 60_000).toISOString() }),
  })
  assert.equal(untilWithError.status, 400)
  assert.equal(untilWithError.body.error, 'invalid-log-only-until')
  assert.match(String(untilWithError.body.message), /requires log-only/)
  assert.equal((await api<Json>('/api/mcp/headers/config')).body.mode, 'error', 'rejected windows do not change mode')

  // ---- 2. Metrics in default error mode: matching, mismatch, headerless ----
  const good = await mcpRequest({ client: 'client-good', bodyMethod: 'tools/list' })
  assert.equal(good.status, 200, JSON.stringify(good.payload))
  const bad = await mcpRequest({ client: 'client-bad', bodyMethod: 'tools/list', headerMethod: 'tools/call' })
  assert.equal(bad.status, 400, 'default error mode rejects mismatch')
  assert.equal(bad.payload.error?.data?.code, 'HEADER_MISMATCH')
  const legacy = await mcpRequest({ client: 'client-legacy', bodyMethod: 'tools/list', headerless: true })
  assert.equal(legacy.status, 400, 'modern body envelope without Mcp-Method fails closed (R601)')
  assert.equal(legacy.payload.error?.code, -32020)
  assert.equal(legacy.payload.error?.data?.code, 'HEADER_MISMATCH')

  let metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.ok, true)
  assert.equal(metrics.mode, 'error')
  assert.equal(metrics.requests, 3, 'three MCP requests counted')
  assert.equal(metrics.withHeaders, 2, 'two requests carried protocol headers')
  assert.equal(metrics.headerless, 1, 'one request was headerless')
  assert.equal(metrics.mismatches, 2, 'present mismatch and missing modern Mcp-Method counted')
  assert.equal(metrics.methodMismatches, 2)
  assert.equal(metrics.nameMismatches, 0)
  assert.equal(metrics.rejected, 2)
  assert.equal(metrics.logOnlyAllowed, 0)
  const clientBad = (metrics.clients as Json[]).find((client) => client.client === 'client-bad')
  const clientGood = (metrics.clients as Json[]).find((client) => client.client === 'client-good')
  const clientLegacy = (metrics.clients as Json[]).find((client) => client.client === 'client-legacy')
  assert.ok(clientBad, 'client-bad metrics row exists')
  assert.equal(clientBad.requests, 1)
  assert.equal(clientBad.mismatches, 1)
  assert.equal(clientBad.methodMismatches, 1)
  assert.equal(clientBad.rejected, 1)
  assert.ok(clientBad.lastMismatchAt)
  assert.ok(clientGood && clientGood.mismatches === 0 && clientGood.withHeaders === 1)
  assert.ok(clientLegacy && clientLegacy.headerless === 1)
  assert.equal(clientLegacy.rejected, 1)
  assert.ok(metrics.mismatchRatePct > 0 && metrics.mismatchRatePct <= 100)

  // ---- 3. Windowed log-only: allow, expire, audit once, return to error ----
  const until = new Date(Date.now() + 900).toISOString()
  const setWindow = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ mode: 'log-only', logOnlyUntil: until }),
  })
  assert.equal(setWindow.status, 200, JSON.stringify(setWindow.body))
  assert.equal(setWindow.body.mode, 'log-only')
  assert.equal(setWindow.body.effectiveMode, 'log-only')
  assert.equal(setWindow.body.logOnlyUntil, until)
  assert.equal(setWindow.body.logOnlyWindowActive, true)
  const allowed = await mcpRequest({ client: 'client-bad', bodyMethod: 'tools/list', headerMethod: 'tools/call' })
  assert.equal(allowed.status, 200, `log-only window allows mismatch: ${JSON.stringify(allowed.payload)}`)
  assert.equal(allowed.payload.error, undefined)

  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.mode, 'log-only')
  assert.equal(metrics.logOnlyUntil, until)
  assert.equal(metrics.mismatches, 3)
  assert.equal(metrics.logOnlyAllowed, 1)
  assert.equal(metrics.rejected, 2)
  const clientBadAllowed = (metrics.clients as Json[]).find((client) => client.client === 'client-bad')
  assert.ok(clientBadAllowed, 'client-bad metrics row exists after log-only request')
  assert.equal(clientBadAllowed.logOnlyAllowed, 1)
  assert.equal(clientBadAllowed.requests, 2)

  await new Promise((resolve) => setTimeout(resolve, 1200))
  const expired = await api<Json>('/api/mcp/headers/config')
  assert.equal(expired.status, 200)
  assert.equal(expired.body.mode, 'error', 'stored mode returns to error after window expiry')
  assert.equal(expired.body.effectiveMode, 'error')
  assert.equal(expired.body.logOnlyUntil, null)
  const expiryAudit = await api<Json>('/api/config-audit?limit=50&category=flag&target=mcp-headers.mode')
  const autoExpireRows = (expiryAudit.body.entries as Json[]).filter((entry) => entry.action === 'auto_expire')
  assert.equal(autoExpireRows.length, 1, 'one auto_expire audit row written')
  assert.equal(autoExpireRows[0].actor, 'system:header-mismatch-window')
  assert.equal(autoExpireRows[0].after?.mode, 'error')
  assert.equal(autoExpireRows[0].after?.logOnlyUntil, null)
  assert.equal(autoExpireRows[0].before?.mode, 'log-only')
  assert.equal(autoExpireRows[0].before?.logOnlyUntil, until)
  await api<Json>('/api/mcp/headers/config')
  await api<Json>('/api/mcp/headers/metrics')
  const expiryAuditAgain = await api<Json>('/api/config-audit?limit=50&category=flag&target=mcp-headers.mode')
  assert.equal(
    (expiryAuditAgain.body.entries as Json[]).filter((entry) => entry.action === 'auto_expire').length,
    1,
    'auto_expire audit is written only once',
  )
  const rejected = await mcpRequest({ client: 'client-bad', bodyMethod: 'tools/list', headerMethod: 'tools/call' })
  assert.equal(rejected.status, 400, 'mismatch is rejected again after expiry')
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.mismatches, 4)
  assert.equal(metrics.rejected, 3)
  assert.equal(metrics.logOnlyAllowed, 1)

  // ---- 4. Real Chromium UI: metrics, client table and window input ----
  const executablePath = findChromium()
  const distIndex = join(process.cwd(), 'dist', 'index.html')
  if (executablePath && existsSync(distIndex)) {
    const { chromium } = await import('playwright-core')
    const launchEnv: Record<string, string | undefined> = { ...process.env }
    const localLibs = '/tmp/pwlibs/usr/lib/x86_64-linux-gnu'
    if (existsSync(localLibs)) {
      launchEnv.LD_LIBRARY_PATH = launchEnv.LD_LIBRARY_PATH ? `${localLibs}:${launchEnv.LD_LIBRARY_PATH}` : localLibs
    }
    if (existsSync('/tmp/pwfonts/fonts.conf')) {
      launchEnv.FONTCONFIG_FILE = '/tmp/pwfonts/fonts.conf'
      launchEnv.FONTCONFIG_PATH = '/tmp/pwfonts'
    }
    browser = await chromium.launch({ executablePath, env: launchEnv })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1300 }, reducedMotion: 'reduce', locale: 'en' })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    await page.goto(`${base}/?lang=en&view=approvals`, { waitUntil: 'domcontentloaded' })
    const passcode = page.locator('#auth-credential')
    await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
    if ((await passcode.count()) > 0) {
      await passcode.fill(adminToken)
      const confirm = page.locator('#auth-confirm')
      if ((await confirm.count()) > 0) await confirm.fill(adminToken)
      await passcode.press('Enter')
    }
    await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
    const approvalsNav = page.locator('[data-nav-id="approvals"]').first()
    if ((await approvalsNav.count()) > 0) {
      await approvalsNav.evaluate((element) => (element as HTMLElement).click())
    } else {
      await page.goto(`${base}/?lang=en&view=approvals`, { waitUntil: 'domcontentloaded' })
    }
    await page.locator('[data-header-metrics]').first().waitFor({ state: 'attached', timeout: 20_000 })
    await page.locator('[data-header-metrics] [data-header-metric="mismatches"]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const mismatchText = await page.locator('[data-header-metrics] [data-header-metric="mismatches"]').first().innerText()
    assert.equal(Number.parseInt(mismatchText, 10), 4, `panel shows mismatch count: ${mismatchText}`)
    const clientRow = page.locator('[data-header-client-row="client-bad"]').first()
    assert.equal(await clientRow.count(), 1, 'panel lists client-bad row')
    assert.match(await clientRow.innerText(), /client-bad/)
    assert.match(await clientRow.innerText(), /3/)
    const untilInput = page.locator('[data-header-mismatch-until]').first()
    assert.equal(await untilInput.count(), 1, 'panel renders log-only window input')
    const futureLocal = toLocalInput(Date.now() + 15 * 60_000)
    await untilInput.fill(futureLocal)
    await page.locator('[data-header-mismatch-mode="log-only"]').first().click()
    await page.waitForFunction(() => {
      const element = document.querySelector('[data-header-mismatch-window]')
      const effective = document.querySelector('[data-header-mismatch-effective]')
      return Boolean(element) && effective?.getAttribute('data-header-mismatch-effective') === 'log-only'
    })
    const savedConfig = (await api<Json>('/api/mcp/headers/config')).body
    assert.equal(savedConfig.mode, 'log-only')
    assert.equal(savedConfig.effectiveMode, 'log-only')
    assert.ok(savedConfig.logOnlyUntil && Date.parse(savedConfig.logOnlyUntil) > Date.now(), 'panel saved future log-only window')
    assert.equal(savedConfig.logOnlyWindowActive, true)
    await page.locator('[data-header-mismatch-mode="error"]').first().click()
    await page.waitForFunction(() => {
      const effective = document.querySelector('[data-header-mismatch-effective]')
      return effective?.getAttribute('data-header-mismatch-effective') === 'error'
    })
    console.log('PASS R554 headers metrics/expiry: validation rejects bad window, metrics count clients/mismatches, expired window audits once and returns to error, Chromium panel metrics+window verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'HeaderMismatchSettingsPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-header-metrics'))
    assert.ok(source.includes('data-header-mismatch-until'))
    assert.ok(source.includes('data-header-client-row'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R554 headers metrics/expiry: validation rejects bad window, metrics count clients/mismatches, expired window audits once and returns to error, UI source fallback (${reason})`)
  }
} finally {
  if (browser) await browser.close().catch(() => undefined)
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
