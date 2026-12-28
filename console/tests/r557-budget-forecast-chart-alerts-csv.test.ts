/**
 * R557 budget forecast chart with limit/threshold lines, operator-alerts event and forecast-history CSV.
 *
 * Run from console/:
 *   npx tsx tests/r557-budget-forecast-chart-alerts-csv.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import ScopeForecastTrend from '../src/components/ScopeForecastTrend.js'
import { computeBudgetHistoryForecast } from '../src/lib/budget-history.js'
import { loadLang, setLang } from '../src/lib/i18n.js'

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

// ---- 1. Static chart markup: history series, projection series, limit and threshold lines ----
await loadLang('en')
setLang('en')
{
  const now = Date.now()
  const history = [
    { at: new Date(now - 120_000).toISOString(), periodStart: new Date(now - 3_600_000).toISOString(), calls: 2, tokens: 20, usd: 0.02, deltaCalls: 2, deltaTokens: 20, deltaUsd: 0.02 },
    { at: new Date(now - 60_000).toISOString(), periodStart: new Date(now - 3_600_000).toISOString(), calls: 4, tokens: 40, usd: 0.04, deltaCalls: 2, deltaTokens: 20, deltaUsd: 0.02 },
  ]
  const forecast = computeBudgetHistoryForecast(history, {
    nowMs: now,
    limitCalls: 10,
    warningPct: 50,
    windowEnd: new Date(now + 3_600_000).toISOString(),
  })
  assert.equal(forecast.sufficientData, true)
  const markup = renderToStaticMarkup(
    React.createElement(ScopeForecastTrend, {
      entries: [
        { scopeType: 'group', scopeName: 'memory', history, historyForecast: forecast, forecastThresholdPct: 50, limitCalls: 10 },
      ],
    }),
  )
  assert.ok(markup.includes('data-forecast-chart="group:memory"'), 'forecast chart rendered')
  assert.ok(markup.includes('data-forecast-series-history'), 'history series rendered')
  assert.ok(markup.includes('data-forecast-series-projection'), 'projection series rendered')
  assert.ok(markup.includes('data-forecast-limit-line'), 'limit line rendered')
  assert.ok(markup.includes('data-forecast-threshold-line'), 'threshold line rendered')
}

// ---- 2. Server: operator-alerts event once per window, forecast-history CSV and Chromium chart ----
const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r557-budget-'))
const workspace = await mkdtemp(join(tmpdir(), 'r557-budget-ws-'))
const adminToken = 'r557-budget-admin'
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

try {
  await startServer()
  const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
    })
    return { status: res.status, body: (await res.json()) as T }
  }
  const created = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: '=chart-label', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)
  const budget = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitCalls: 100,
        mode: 'log-only',
        forecastThresholdPct: 5,
        groupLimits: { memory: { limitCalls: 10, forecastThresholdPct: 20 } },
      },
    }),
  })
  assert.equal(budget.status, 200, JSON.stringify(budget.body))
  const callTool = async (): Promise<void> => {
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
            'io.modelcontextprotocol/clientInfo': { name: 'r557-budget-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    await res.text()
  }
  await callTool()
  await new Promise((resolve) => setTimeout(resolve, 1100))
  await callTool()
  await new Promise((resolve) => setTimeout(resolve, 150))
  const alerts1 = await api<Json>('/api/operator-alerts')
  assert.equal(alerts1.status, 200)
  const forecastAlerts1 = (alerts1.body.alerts as Json[]).filter((event) => event.name === 'budget.forecast_trend')
  const keyAlerts = forecastAlerts1.filter((event) => event.data?.scope === 'key')
  assert.equal(keyAlerts.length, 1, 'forecast alert reaches operator-alerts once for the key scope')
  assert.equal(keyAlerts[0]?.data?.scopeType, 'key')
  assert.ok(Number(keyAlerts[0]?.data?.projectedPct) >= 5)
  assert.ok(keyAlerts[0]?.data?.status === 'warning' || keyAlerts[0]?.data?.status === 'critical')
  const groupAlerts = forecastAlerts1.filter((event) => event.data?.scope === 'group:memory')
  assert.equal(groupAlerts.length, 1, 'scoped group forecast alert reaches operator-alerts once')

  await new Promise((resolve) => setTimeout(resolve, 1100))
  await callTool()
  await new Promise((resolve) => setTimeout(resolve, 150))
  const alerts2 = await api<Json>('/api/operator-alerts')
  const forecastAlerts2 = (alerts2.body.alerts as Json[]).filter((event) => event.name === 'budget.forecast_trend')
  assert.equal(
    forecastAlerts2.filter((event) => event.data?.scope === 'key').length,
    1,
    'second call in the same window does not add another forecast alert',
  )

  const forecastHistoryRes = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast-history&scopeType=key`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(forecastHistoryRes.status, 200)
  const forecastHistoryCsv = await forecastHistoryRes.text()
  const historyLines = forecastHistoryCsv.trim().split('\n')
  const header = parseCsvRow(historyLines[0]!)
  assert.ok(header.includes('token_label'))
  assert.ok(header.includes('forecast_threshold_pct'))
  assert.ok(header.includes('forecast_status'))
  assert.ok(header.includes('trend_alert'))
  assert.ok(historyLines.length >= 3, 'forecast-history CSV has multiple sample rows')
  const rows = historyLines.slice(1).map(parseCsvRow)
  const col = (row: string[], name: string): string => row[header.indexOf(name)] ?? ''
  assert.ok(rows.every((row) => col(row, 'scope_type') === 'key'), 'scope filter returns key rows only')
  assert.ok(rows.every((row) => col(row, 'token_label') === "'=chart-label"), 'formula-like token label is protected')
  assert.ok(rows.every((row) => col(row, 'forecast_threshold_pct') === '5'))
  const firstRow = rows[0]!
  const lastRow = rows[rows.length - 1]!
  assert.equal(col(firstRow, 'forecast_status'), 'insufficient-data', 'first sample has too few samples for a forecast')
  assert.equal(col(firstRow, 'trend_alert'), 'no')
  assert.ok(['warning', 'critical'].includes(col(lastRow, 'forecast_status')))
  assert.equal(col(lastRow, 'trend_alert'), 'yes')
  assert.ok(Number(col(lastRow, 'rate_calls_per_hour')) > 0)
  const badHistoryScope = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast-history&scopeType=bad`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(badHistoryScope.status, 400)
  assert.equal(((await badHistoryScope.json()) as Json).error, 'invalid-budget-history-scope')

  // Chromium chart with series + projection + limit/threshold lines.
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
    const chart = page.locator('[data-forecast-chart="group:memory"]').first()
    await chart.waitFor({ state: 'attached', timeout: 20_000 })
    assert.equal(await chart.locator('[data-forecast-series-history]').count(), 1, 'chart shows history series')
    assert.equal(await chart.locator('[data-forecast-series-projection]').count(), 1, 'chart shows projection series')
    assert.equal(await chart.locator('[data-forecast-limit-line]').count(), 1, 'chart shows limit line')
    assert.equal(await chart.locator('[data-forecast-threshold-line]').count(), 1, 'chart shows threshold line')
    console.log('PASS R557 budget forecast chart/alerts/CSV: chart series+limit+threshold, operator-alerts once per window, forecast-history CSV and Chromium chart verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'ScopeForecastTrend.tsx'), 'utf8')
    assert.ok(source.includes('data-forecast-limit-line'))
    assert.ok(source.includes('data-forecast-series-projection'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R557 budget forecast chart/alerts/CSV: chart series+limit+threshold, operator-alerts once per window, forecast-history CSV and UI source fallback (${reason})`)
  }
} finally {
  if (browser) await browser.close().catch(() => undefined)
  await stopServer()
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}
