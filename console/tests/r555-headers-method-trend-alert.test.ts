/**
 * R555 header compatibility metrics per method/tool, trend, alert threshold and log-only suggestion.
 *
 * Run from console/:
 *   npx tsx tests/r555-headers-method-trend-alert.test.ts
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

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r555-headers-'))
const workspace = await mkdtemp(join(tmpdir(), 'r555-headers-ws-'))
const adminToken = 'r555-headers-admin'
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
  const mcp = async (options: {
    client: string
    bodyMethod: string
    headerMethod: string
    name?: string
  }): Promise<{ status: number; payload: Json }> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${adminToken}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': options.headerMethod,
    }
    if (options.name) headers['Mcp-Name'] = options.name
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: options.bodyMethod,
        params: {
          ...(options.name ? { name: options.name, arguments: {} } : {}),
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: options.client, version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    return { status: res.status, payload: payloadOf(res.headers.get('content-type') ?? '', await res.text()) as Json }
  }

  // ---- 1. Zero mismatches: no alert and no suggestion ----
  const initial = await api<Json>('/api/mcp/headers/metrics')
  assert.equal(initial.status, 200)
  assert.equal(initial.body.requests, 0)
  assert.equal(initial.body.alert?.active, false)
  assert.equal(initial.body.suggestion, null, 'no suggestion without real mismatches')
  assert.equal(initial.body.alertThresholdPct, 5)
  assert.equal((await api<Json>('/api/mcp/headers/config')).body.alertThresholdPct, 5)

  const good = await mcp({ client: 'client-good', bodyMethod: 'tools/list', headerMethod: 'tools/list' })
  assert.equal(good.status, 200, JSON.stringify(good.payload))
  let metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.requests, 1)
  assert.equal(metrics.mismatches, 0)
  assert.equal(metrics.suggestion, null, 'matching requests never produce a suggestion')
  assert.equal(metrics.alert.active, false)
  const listRow = (metrics.byMethod as Json[]).find((entry) => entry.method === 'tools/list')
  assert.equal(listRow?.requests, 1)
  assert.equal(listRow?.mismatches, 0)
  assert.ok(Array.isArray(metrics.trend) && metrics.trend.length >= 1)
  assert.equal(metrics.trend[0].requests, 1)
  assert.equal(metrics.trend[0].mismatches, 0)

  // ---- 2. Threshold validation and audit ----
  const badLow = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ alertThresholdPct: -1 }),
  })
  assert.equal(badLow.status, 400)
  assert.equal(badLow.body.error, 'invalid-header-alert-threshold')
  const badHigh = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ alertThresholdPct: 101 }),
  })
  assert.equal(badHigh.status, 400)
  assert.equal(badHigh.body.error, 'invalid-header-alert-threshold')
  const badType = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ alertThresholdPct: 'high' }),
  })
  assert.equal(badType.status, 400)
  assert.equal(badType.body.error, 'invalid-header-alert-threshold')
  const set60 = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ alertThresholdPct: 60 }),
  })
  assert.equal(set60.status, 200, JSON.stringify(set60.body))
  assert.equal(set60.body.alertThresholdPct, 60)
  assert.equal(set60.body.mode, 'error', 'threshold change does not change mode')
  const thresholdAudit = await api<Json>('/api/config-audit?limit=30&target=mcp-headers.alert-threshold')
  const thresholdRow = (thresholdAudit.body.entries as Json[])[0]
  assert.equal(thresholdRow?.before?.alertThresholdPct, 5)
  assert.equal(thresholdRow?.after?.alertThresholdPct, 60)

  // ---- 3. Real mismatches below and above threshold ----
  const mismatch1 = await mcp({
    client: 'client-bad',
    bodyMethod: 'tools/call',
    headerMethod: 'tools/list',
    name: 'memory_list',
  })
  assert.equal(mismatch1.status, 400, 'error mode still rejects mismatch')
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.requests, 2)
  assert.equal(metrics.mismatches, 1)
  assert.equal(metrics.mismatchRatePct, 50)
  assert.equal(metrics.alertThresholdPct, 60)
  assert.equal(metrics.alert.active, false, '50% is below 60% threshold')
  assert.equal(metrics.suggestion, null, 'below threshold gives no suggestion')
  const callRow1 = (metrics.byMethod as Json[]).find((entry) => entry.method === 'tools/call')
  assert.equal(callRow1?.requests, 1)
  assert.equal(callRow1?.mismatches, 1)
  const toolRow1 = (metrics.byTool as Json[]).find((entry) => entry.tool === 'memory_list')
  assert.equal(toolRow1?.requests, 1)
  assert.equal(toolRow1?.mismatches, 1)

  const mismatch2 = await mcp({
    client: 'client-bad',
    bodyMethod: 'tools/call',
    headerMethod: 'tools/list',
    name: 'memory_list',
  })
  assert.equal(mismatch2.status, 400)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.requests, 3)
  assert.equal(metrics.mismatches, 2)
  assert.equal(metrics.mismatchRatePct, 66.67)
  assert.equal(metrics.alert.active, true, '66.67% exceeds threshold 60')
  assert.equal(metrics.alert.thresholdPct, 60)
  assert.match(String(metrics.alert.reason), /2 mismatch\(es\) in 3 request\(s\)/)
  assert.ok(metrics.suggestion, 'suggestion appears with real mismatches above threshold')
  assert.equal(metrics.suggestion.switchToLogOnly, true)
  assert.equal(metrics.suggestion.recommendedMode, 'log-only')
  assert.equal(metrics.suggestion.mismatches, 2)
  assert.equal(metrics.suggestion.requests, 3)
  assert.ok(
    (metrics.suggestion.affectedMethods as Json[]).some((item) => item.method === 'tools/call' && item.mismatches === 2),
    'suggestion names affected method',
  )
  assert.match(String(metrics.suggestion.reason), /not changed automatically/)
  const callRow2 = (metrics.byMethod as Json[]).find((entry) => entry.method === 'tools/call')
  assert.equal(callRow2?.requests, 2)
  assert.equal(callRow2?.mismatches, 2)
  assert.equal(callRow2?.methodMismatches, 2)
  const listRow2 = (metrics.byMethod as Json[]).find((entry) => entry.method === 'tools/list')
  assert.equal(listRow2?.requests, 1, 'tools/list breakdown stays at the matching request')
  assert.equal(listRow2?.mismatches, 0)
  const toolRow2 = (metrics.byTool as Json[]).find((entry) => entry.tool === 'memory_list')
  assert.equal(toolRow2?.requests, 2)
  assert.equal(toolRow2?.mismatches, 2)
  const trendRow = (metrics.trend as Json[]).reduce(
    (sum, bucket) => ({ requests: sum.requests + Number(bucket.requests), mismatches: sum.mismatches + Number(bucket.mismatches) }),
    { requests: 0, mismatches: 0 },
  )
  assert.equal(trendRow.requests, 3, 'trend buckets sum all requests')
  assert.equal(trendRow.mismatches, 2, 'trend buckets sum all mismatches')
  assert.equal(metrics.mode, 'error', 'suggestion does not switch the mode')

  // Threshold above the observed rate removes the alert and suggestion.
  const set90 = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ alertThresholdPct: 90 }),
  })
  assert.equal(set90.status, 200)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.alertThresholdPct, 90)
  assert.equal(metrics.alert.active, false)
  assert.equal(metrics.suggestion, null, 'raising threshold removes suggestion without changing metrics')
  assert.equal((await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 60 }) })).status, 200)

  // In log-only mode the suggestion says mode is already active and never switches automatically.
  const toLogOnly = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ mode: 'log-only' }),
  })
  assert.equal(toLogOnly.status, 200)
  const allowed = await mcp({
    client: 'client-bad',
    bodyMethod: 'tools/call',
    headerMethod: 'tools/list',
    name: 'memory_list',
  })
  assert.equal(allowed.status, 200, 'log-only allows mismatch')
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.mismatches, 3)
  assert.equal(metrics.mode, 'log-only')
  assert.equal(metrics.suggestion?.switchToLogOnly, false, 'already in log-only mode')
  assert.equal((await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ mode: 'error' }) })).status, 200)

  const missing = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({}),
  })
  assert.equal(missing.status, 400)

  // ---- 4. Real Chromium UI: threshold form, method breakdown, suggestion ----
  const executablePath = findChromium()
  const distIndex = join(process.cwd(), 'dist', 'index.html')
  if (executablePath && existsSync(distIndex)) {
    const { chromium } = await import('playwright-core')
    const launchEnv: Record<string, string | undefined> = { ...process.env }
    const localLibs = '/tmp/pwlibs/usr/lib/x86_64-linux-gnu'
    if (existsSync(localLibs)) launchEnv.LD_LIBRARY_PATH = launchEnv.LD_LIBRARY_PATH ? `${localLibs}:${launchEnv.LD_LIBRARY_PATH}` : localLibs
    if (existsSync('/tmp/pwfonts/fonts.conf')) {
      launchEnv.FONTCONFIG_FILE = '/tmp/pwfonts/fonts.conf'
      launchEnv.FONTCONFIG_PATH = '/tmp/pwfonts'
    }
    browser = await chromium.launch({ executablePath, env: launchEnv })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1400 }, reducedMotion: 'reduce', locale: 'en' })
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
    if ((await approvalsNav.count()) > 0) await approvalsNav.evaluate((element) => (element as HTMLElement).click())
    else await page.goto(`${base}/?lang=en&view=approvals`, { waitUntil: 'domcontentloaded' })
    const methodRow = page.locator('[data-header-method-row="tools/call"]').first()
    await methodRow.waitFor({ state: 'attached', timeout: 20_000 })
    const methodText = await methodRow.innerText()
    assert.match(methodText, /tools\/call/)
    assert.match(methodText, /3/)
    await page.locator('[data-header-suggestion]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const suggestionText = await page.locator('[data-header-suggestion]').first().innerText()
    assert.match(suggestionText, /log-only/i)
    assert.equal(await page.locator('[data-header-alert]').first().getAttribute('data-header-alert-active'), 'true')
    assert.ok((await page.locator('[data-header-trend-bucket]').count()) >= 1, 'panel shows trend buckets')
    const thresholdInput = page.locator('[data-header-alert-threshold]').first()
    assert.equal(await thresholdInput.inputValue(), '60')
    await thresholdInput.fill('95')
    await page.locator('[data-header-alert-threshold-save]').first().click()
    await page.waitForFunction(() => {
      const alert = document.querySelector('[data-header-alert]')
      return alert?.getAttribute('data-header-alert-active') === 'false' && !document.querySelector('[data-header-suggestion]')
    })
    const saved = await api<Json>('/api/mcp/headers/config')
    assert.equal(saved.body.alertThresholdPct, 95, 'panel saved threshold')
    assert.equal(saved.body.mode, 'error', 'panel threshold save leaves mode untouched')
    console.log('PASS R555 headers method/trend/alert: per-method+tool breakdown, trend buckets, threshold validation+audit, suggestion only with real mismatches above threshold, Chromium panel verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'HeaderMismatchSettingsPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-header-alert-threshold'))
    assert.ok(source.includes('data-header-method-row'))
    assert.ok(source.includes('data-header-suggestion'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R555 headers method/trend/alert: per-method+tool breakdown, trend buckets, threshold validation+audit, suggestion only with real mismatches above threshold, UI source fallback (${reason})`)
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
