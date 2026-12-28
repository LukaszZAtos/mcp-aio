/**
 * R559 forecast history time presets (1h/24h/7d) in CSV mode=forecast-history and the Costs UI,
 * with matching filtered CSV export.
 *
 * Run from console/:
 *   npx tsx tests/r559-forecast-presets.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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
function parseCsvRow(line: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i += 1
        } else quoted = false
      } else current += char
    } else if (char === '"') quoted = true
    else if (char === ',') {
      cells.push(current)
      current = ''
    } else current += char
  }
  cells.push(current)
  return cells
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r559-presets-'))
const workspace = await mkdtemp(join(tmpdir(), 'r559-presets-ws-'))
const adminToken = 'r559-presets-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
let browser: Awaited<ReturnType<typeof import('playwright-core').chromium.launch>> | null = null

async function startServer(): Promise<void> {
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
      AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS: '1000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('server did not start')
}
async function stopServer(): Promise<void> {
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
  server = null
}
const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
  })
  return { status: res.status, body: (await res.json()) as T }
}
const fetchCsv = async (query: string): Promise<{ status: number; text: string; error?: string }> => {
  const res = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast-history&${query}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const text = await res.text()
  let error: string | undefined
  if (!res.ok) {
    try {
      error = (JSON.parse(text) as Json).error
    } catch {
      error = undefined
    }
  }
  return { status: res.status, text, error }
}

try {
  await startServer()
  const created = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r559-preset-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)
  const budget = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({ budget: { period: 'day', limitCalls: 100, mode: 'log-only', forecastThresholdPct: 20 } }),
  })
  assert.equal(budget.status, 200, JSON.stringify(budget.body))
  const res = await fetch(`${base}/mcp?profile=full`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${agentToken}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': 'tools/call',
      'Mcp-Name': 'memory_list',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'memory_list',
        arguments: { limit: 1 },
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'r559-presets-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  await res.text()
  await stopServer()

  const statePath = join(home, 'token-budget-state.json')
  const state = JSON.parse(await readFile(statePath, 'utf8')) as Json
  const now = Date.now()
  const oldAt = new Date(now - 48 * 60 * 60_000).toISOString()
  const midAt = new Date(now - 30 * 60_000).toISOString()
  const recentAt = new Date(now - 60_000).toISOString()
  const periodStart = new Date(new Date(now).setUTCHours(0, 0, 0, 0)).toISOString()
  const history = [
    { at: oldAt, periodStart, calls: 1, tokens: 10, usd: 0.01, deltaCalls: 1, deltaTokens: 10, deltaUsd: 0.01 },
    { at: midAt, periodStart, calls: 2, tokens: 20, usd: 0.02, deltaCalls: 1, deltaTokens: 10, deltaUsd: 0.01 },
    { at: recentAt, periodStart, calls: 4, tokens: 40, usd: 0.04, deltaCalls: 2, deltaTokens: 20, deltaUsd: 0.02 },
  ]
  if (!state.counters[tokenId]) {
    state.counters[tokenId] = {
      tokenId,
      period: 'day',
      windowStart: periodStart,
      windowEnd: new Date(now + 12 * 60 * 60_000).toISOString(),
      tokens: 40,
      usd: 0.04,
      calls: 4,
      updatedAt: recentAt,
      alertedWarning: false,
      alertedExceeded: false,
      samples: [],
      history,
    }
  } else {
    state.counters[tokenId].history = history
    state.counters[tokenId].calls = 4
    state.counters[tokenId].tokens = 40
    state.counters[tokenId].usd = 0.04
  }
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
  await startServer()

  // ---- 1. CSV preset parameter ----
  const allRes = await fetchCsv('')
  assert.equal(allRes.status, 200)
  const allLines = allRes.text.trim().split('\n')
  const header = parseCsvRow(allLines[0]!)
  const atIdx = header.indexOf('at')
  const allRows = allLines.slice(1).map(parseCsvRow)
  assert.equal(allRows.length, 3, 'baseline CSV has three samples')

  const oneHour = await fetchCsv('preset=1h')
  assert.equal(oneHour.status, 200)
  const oneHourRows = oneHour.text.trim().split('\n').slice(1).map(parseCsvRow)
  assert.equal(oneHourRows.length, 2, '1h preset keeps the 30-minute and 1-minute samples')
  assert.ok(oneHourRows.every((row) => Date.parse(row[atIdx]!) >= now - 3_600_000))

  const day = await fetchCsv('preset=24h')
  assert.equal(day.status, 200)
  assert.equal(day.text.trim().split('\n').slice(1).length, 2, '24h preset keeps two recent samples')

  const week = await fetchCsv('preset=7d')
  assert.equal(week.status, 200)
  assert.equal(week.text.trim().split('\n').slice(1).length, 3, '7d preset includes the 48-hour sample')

  const override = await fetchCsv(
    `preset=1h&from=${encodeURIComponent(new Date(now - 49 * 60 * 60_000).toISOString())}&to=${encodeURIComponent(new Date(now - 47 * 60 * 60_000).toISOString())}`,
  )
  assert.equal(override.status, 200)
  const overrideRows = override.text.trim().split('\n').slice(1).map(parseCsvRow)
  assert.equal(overrideRows.length, 1, 'explicit from/to override the preset bounds')
  assert.equal(overrideRows[0]![atIdx], oldAt)

  const badPreset = await fetchCsv('preset=30m')
  assert.equal(badPreset.status, 400)
  assert.equal(badPreset.error, 'invalid-budget-history-time-preset')

  // ---- 2. UI preset buttons + matching CSV download ----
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 1400 }, reducedMotion: 'reduce', locale: 'en', acceptDownloads: true })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const exportRequests: string[] = []
    page.on('request', (req) => {
      if (req.url().includes('/api/token-budgets?') && req.url().includes('mode=forecast-history')) exportRequests.push(req.url())
    })
    await page.goto(`${base}/?lang=en&view=costs`, { waitUntil: 'domcontentloaded' })
    const passcode = page.locator('#auth-credential')
    await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
    if ((await passcode.count()) > 0) {
      await passcode.fill(adminToken)
      const confirm = page.locator('#auth-confirm')
      if ((await confirm.count()) > 0) await confirm.fill(adminToken)
      await passcode.press('Enter')
    }
    await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
    const costsNav = page.locator('[data-nav-id="costs"]').first()
    if ((await costsNav.count()) > 0) await costsNav.evaluate((element) => (element as HTMLElement).click())
    else await page.goto(`${base}/?lang=en&view=costs`, { waitUntil: 'domcontentloaded' })
    const editorSelect = page.locator('[aria-labelledby="token-budget-editor-title"] select').first()
    await editorSelect.waitFor({ state: 'attached', timeout: 20_000 })
    await editorSelect.selectOption(tokenId)
    await page.locator('[data-forecast-history-filter]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const pointsCount = async (): Promise<number> => {
      const points = await page.locator('[data-forecast-chart^="key:"] [data-forecast-series-history]').first().getAttribute('points')
      return points ? points.trim().split(/\s+/).length : 0
    }
    await page.waitForFunction(
      () => {
        const line = document.querySelector('[data-forecast-chart^="key:"] [data-forecast-series-history]')
        return line && (line.getAttribute('points') ?? '').trim().split(/\s+/).length === 3
      },
      undefined,
      { timeout: 20_000 },
    )
    assert.equal(await pointsCount(), 3, 'all-time chart shows three history points')
    assert.deepEqual(
      await page.locator('[data-forecast-history-preset]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-forecast-history-preset'))),
      ['1h', '24h', '7d', '30d', 'all'],
    )
    const fromInput = page.locator('[data-forecast-history-from]').first()
    const toInput = page.locator('[data-forecast-history-to]').first()
    await page.locator('[data-forecast-history-preset="1h"]').click()
    assert.ok((await fromInput.inputValue()).length > 8, '1h preset fills from')
    assert.ok((await toInput.inputValue()).length > 8, '1h preset fills to')
    await page.waitForFunction(
      () => (document.querySelector('[data-forecast-chart^="key:"] [data-forecast-series-history]')?.getAttribute('points') ?? '').trim().split(/\s+/).length === 2,
      undefined,
      { timeout: 10_000 },
    )
    await page.locator('[data-forecast-history-preset="24h"]').click()
    assert.equal(await pointsCount(), 2, '24h preset keeps two samples')
    await page.locator('[data-forecast-history-preset="7d"]').click()
    await page.waitForFunction(
      () => (document.querySelector('[data-forecast-chart^="key:"] [data-forecast-series-history]')?.getAttribute('points') ?? '').trim().split(/\s+/).length === 3,
      undefined,
      { timeout: 10_000 },
    )
    assert.equal(await pointsCount(), 3, '7d preset shows all three samples')

    await page.locator('[data-forecast-history-preset="1h"]').click()
    const oneHourDownload = page.waitForEvent('download', { timeout: 15_000 })
    await page.locator('[data-forecast-history-export]').click()
    const oneHourFile = await oneHourDownload
    const oneHourPath = await oneHourFile.path()
    assert.ok(oneHourPath)
    const oneHourCsv = await readFile(oneHourPath, 'utf8')
    const oneHourDownloaded = oneHourCsv.trim().split('\n').slice(1).map(parseCsvRow)
    assert.equal(oneHourDownloaded.length, 2, '1h preset CSV export has the two in-range rows')
    assert.ok(oneHourDownloaded.every((row) => Date.parse(row[atIdx]!) >= now - 3_600_000))
    assert.ok(
      exportRequests.some((url) => url.includes('from=') && url.includes('to=') && url.includes('mode=forecast-history')),
      'preset export sends the computed from/to bounds to CSV',
    )

    await page.locator('[data-forecast-history-preset="7d"]').click()
    const weekDownload = page.waitForEvent('download', { timeout: 15_000 })
    await page.locator('[data-forecast-history-export]').click()
    const weekFile = await weekDownload
    const weekPath = await weekFile.path()
    assert.ok(weekPath)
    const weekDownloaded = (await readFile(weekPath, 'utf8')).trim().split('\n').slice(1).map(parseCsvRow)
    assert.equal(weekDownloaded.length, 3, '7d preset CSV export includes the 48-hour sample')

    await page.locator('[data-forecast-history-preset="all"]').click()
    assert.equal(await fromInput.inputValue(), '', 'All time clears from')
    assert.equal(await toInput.inputValue(), '', 'All time clears to')
    await page.waitForFunction(
      () => (document.querySelector('[data-forecast-chart^="key:"] [data-forecast-series-history]')?.getAttribute('points') ?? '').trim().split(/\s+/).length === 3,
      undefined,
      { timeout: 10_000 },
    )
    console.log('PASS R559 forecast presets: CSV preset 1h/24h/7d + override + validation and Chromium preset buttons/chart/export verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'TokenBudgetEditor.tsx'), 'utf8')
    assert.ok(source.includes('data-forecast-history-preset'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R559 forecast presets: CSV preset 1h/24h/7d + override + validation and UI source fallback (${reason}) verified`)
  }
} finally {
  if (browser) await browser.close().catch(() => undefined)
  await stopServer()
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}
