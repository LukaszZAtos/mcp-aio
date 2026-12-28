/**
 * R555 budget exhaustion forecast, A/B comparison CSV and once-per-window trend alert.
 *
 * Run from console/:
 *   npx tsx tests/r555-budget-forecast-compare-alert.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { computeBudgetHistoryForecast } from '../src/lib/budget-history.js'
import { normalizeTokenBudgetConfig, type TokenBudgetConfig } from '../agent-env-mcp-server/src/lib/token-period-budget.js'
import { TokenBudgetStore } from '../agent-env-mcp-server/src/store/token-budgets.js'
import ScopeUsageComparison from '../src/components/ScopeUsageComparison.js'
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

// ---- 1. Forecast unit: rates, ETA, statuses and insufficient data ----
{
  const t0 = Date.parse('2026-12-28T10:00:00.000Z')
  const history = [
    { at: new Date(t0).toISOString(), periodStart: new Date(t0).toISOString(), calls: 10, tokens: 100, usd: 0.1, deltaCalls: 10, deltaTokens: 100, deltaUsd: 0.1 },
    { at: new Date(t0 + 10 * 60_000).toISOString(), periodStart: new Date(t0).toISOString(), calls: 20, tokens: 200, usd: 0.2, deltaCalls: 10, deltaTokens: 100, deltaUsd: 0.1 },
  ]
  const critical = computeBudgetHistoryForecast(history, {
    nowMs: t0 + 10 * 60_000,
    limitCalls: 50,
    warningPct: 80,
    windowEnd: new Date(t0 + 60 * 60_000).toISOString(),
  })
  assert.equal(critical.sufficientData, true)
  assert.equal(critical.status, 'critical')
  assert.equal(critical.limitKind, 'calls')
  assert.equal(critical.sampleCount, 2)
  assert.equal(critical.windowMinutes, 10)
  assert.equal(critical.ratePerHour?.calls, 120, 'two calls per minute become 120 calls/hour')
  assert.equal(critical.projected.calls, 120, 'projected from last sample to window end')
  assert.ok((critical.etaMs ?? 0) > 0 && (critical.etaMs ?? 0) < 20 * 60_000, 'ETA to limit is computed')
  assert.ok(critical.etaAt && Date.parse(critical.etaAt) > t0 + 10 * 60_000)

  const warning = computeBudgetHistoryForecast(history, {
    nowMs: t0 + 10 * 60_000,
    limitCalls: 150,
    warningPct: 80,
    windowEnd: new Date(t0 + 60 * 60_000).toISOString(),
  })
  assert.equal(warning.status, 'warning', 'projected 80% of limit is warning')
  const ok = computeBudgetHistoryForecast(history, {
    nowMs: t0 + 10 * 60_000,
    limitCalls: 500,
    warningPct: 80,
    windowEnd: new Date(t0 + 60 * 60_000).toISOString(),
  })
  assert.equal(ok.status, 'ok')

  const one = computeBudgetHistoryForecast(history.slice(0, 1), {
    nowMs: t0 + 10 * 60_000,
    limitCalls: 50,
    windowEnd: new Date(t0 + 60 * 60_000).toISOString(),
  })
  assert.equal(one.status, 'insufficient-data')
  assert.equal(one.sufficientData, false)
  assert.equal(one.reason, 'need-two-samples')
  assert.equal(one.sampleCount, 1)
  assert.equal(one.ratePerHour, null)
  assert.equal(one.etaAt, null)
  assert.match(one.message, /Not enough samples/)
  const none = computeBudgetHistoryForecast([], { nowMs: t0 })
  assert.equal(none.status, 'insufficient-data')
  assert.equal(none.reason, 'no-samples')
  assert.match(none.message, /Not enough samples/)
  const sameTime = computeBudgetHistoryForecast(
    [history[0]!, { ...history[1]!, at: history[0]!.at }],
    { nowMs: t0, limitCalls: 50 },
  )
  assert.equal(sameTime.status, 'insufficient-data')
  assert.equal(sameTime.reason, 'zero-span')

  const mixedPeriods = [
    { ...history[0]!, periodStart: '2026-12-27T00:00:00.000Z', at: '2026-12-27T10:00:00.000Z' },
    { ...history[1]!, periodStart: '2026-12-27T00:00:00.000Z', at: '2026-12-27T10:10:00.000Z' },
    ...history,
  ]
  const latest = computeBudgetHistoryForecast(mixedPeriods, {
    nowMs: t0 + 10 * 60_000,
    limitCalls: 50,
    windowEnd: new Date(t0 + 60 * 60_000).toISOString(),
  })
  assert.equal(latest.sampleCount, 2, 'only the latest period samples feed the rate')
  assert.equal(latest.status, 'critical')
}

// ---- 2. Store trend alert once per window and scoped label ----
{
  const dir = await mkdtemp(join(tmpdir(), 'r555-budget-store-'))
  const previous = process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS
  process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS = '1000'
  try {
    const store = new TokenBudgetStore(join(dir, 'token-budget-state.json'))
    const parsed = normalizeTokenBudgetConfig({
      period: 'day',
      limitCalls: 100,
      warningPct: 80,
      mode: 'log-only',
      groupLimits: { memory: { limitCalls: 100 } },
    })
    const base = (parsed as { ok: true; value: TokenBudgetConfig }).value
    const group = resolveGroup(base)
    const t0 = Date.parse('2026-12-28T08:00:00.000Z')
    const first = await store.chargeWithAlerts('tok_trend', base, { tokens: 10 }, t0)
    assert.equal(first.trendAlert, null, 'one sample is not enough for a trend alert')
    const second = await store.chargeWithAlerts('tok_trend', base, { tokens: 10 }, t0 + 1000)
    assert.ok(second.trendAlert, 'second sample triggers the trend alert')
    assert.equal(second.trendAlert?.scope, 'key')
    assert.equal(second.trendAlert?.scopeType, 'key')
    assert.ok(second.trendAlert?.projectedPct && second.trendAlert.projectedPct >= 80)
    assert.ok(second.trendAlert?.etaAt)
    const third = await store.chargeWithAlerts('tok_trend', base, { tokens: 10 }, t0 + 2000)
    assert.equal(third.trendAlert, null, 'trend alert fires only once in the same window')
    const counter = await store.readCounter('tok_trend')
    assert.equal(counter?.trendAlertedFor, counter?.windowStart, 'marker persisted for the window')
    const scope = { key: 'group:memory', type: 'group' as const, name: 'memory' }
    await store.chargeWithAlerts('tok_trend', group, { tokens: 10 }, t0, scope)
    const scoped = await store.chargeWithAlerts('tok_trend', group, { tokens: 10 }, t0 + 1000, scope)
    assert.equal(scoped.trendAlert?.scope, 'group:memory')
    assert.equal(scoped.trendAlert?.scopeType, 'group')
  } finally {
    if (previous === undefined) delete process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS
    else process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS = previous
    await rm(dir, { recursive: true, force: true })
  }
}

function resolveGroup(base: TokenBudgetConfig): TokenBudgetConfig {
  return {
    ...base,
    limitCalls: 100,
    mode: 'log-only',
    groupLimits: undefined,
    modelLimits: undefined,
    toolLimits: undefined,
  }
}

// ---- 3. Static UI: comparison CSV button and forecast markup ----
await loadLang('en')
setLang('en')
{
  const markup = renderToStaticMarkup(
    React.createElement(ScopeUsageComparison, {
      entries: [
        {
          scopeType: 'group',
          scopeName: 'memory',
          history: [
            { at: new Date(Date.now() - 120_000).toISOString(), calls: 1, tokens: 10, usd: 0.01, deltaCalls: 1, deltaTokens: 10, deltaUsd: 0.01 },
            { at: new Date(Date.now() - 60_000).toISOString(), calls: 2, tokens: 20, usd: 0.02, deltaCalls: 1, deltaTokens: 10, deltaUsd: 0.01 },
          ],
        },
      ],
    }),
  )
  assert.ok(markup.includes('data-comparison-export-csv'), 'comparison CSV export button rendered')
  assert.ok(markup.includes('data-comparison-series="A"') && markup.includes('data-comparison-series="B"'))
}

// ---- 4. Server: API forecast + comparison CSV and optional Chromium UI ----
const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r555-budget-'))
const workspace = await mkdtemp(join(tmpdir(), 'r555-budget-ws-'))
const adminToken = 'r555-budget-admin'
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
    body: JSON.stringify({ label: '=cmp-label', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)
  const groupName = '=grp,"cmp"'
  const budget = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitCalls: 100,
        mode: 'log-only',
        warningPct: 80,
        groupLimits: { [groupName]: { limitCalls: 8 } },
        toolLimits: { memory_list: { enabled: true, limitCalls: 4 } },
      },
    }),
  })
  assert.equal(budget.status, 200, JSON.stringify(budget.body))
  const callRes = await fetch(`${base}/mcp?profile=full`, {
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
          'io.modelcontextprotocol/clientInfo': { name: 'r555-budget-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  await callRes.text()
  await stopServer()

  const statePath = join(home, 'token-budget-state.json')
  const state = JSON.parse(await readFile(statePath, 'utf8')) as Json
  const now = Date.now()
  const t1 = new Date(now - 2 * 60 * 60_000).toISOString()
  const t2 = new Date(now - 60 * 60_000).toISOString()
  const periodStart = new Date(new Date(now).setUTCHours(0, 0, 0, 0)).toISOString()
  const hist = (mult: number): Json[] => [
    { at: t1, periodStart, calls: 1 * mult, tokens: 10 * mult, usd: 0.01 * mult, deltaCalls: 1 * mult, deltaTokens: 10 * mult, deltaUsd: 0.01 * mult },
    { at: t2, periodStart, calls: 3 * mult, tokens: 30 * mult, usd: 0.03 * mult, deltaCalls: 2 * mult, deltaTokens: 20 * mult, deltaUsd: 0.02 * mult },
  ]
  for (const key of Object.keys(state.counters)) {
    const counter = state.counters[key]
    if (key === tokenId) counter.history = hist(1)
    else if (key.includes('::group:')) counter.history = hist(2)
    else if (key.includes('::tool:')) counter.history = hist(4)
  }
  const ensureCounter = (key: string, mult: number): void => {
    if (state.counters[key]) return
    state.counters[key] = {
      tokenId,
      period: 'day',
      windowStart: periodStart,
      windowEnd: new Date(now + 12 * 60 * 60_000).toISOString(),
      tokens: 30 * mult,
      usd: 0.03 * mult,
      calls: 3 * mult,
      updatedAt: t2,
      alertedWarning: false,
      alertedExceeded: false,
      samples: [],
      history: hist(mult),
    }
  }
  ensureCounter(`${tokenId}::group:${groupName}`, 2)
  ensureCounter(`${tokenId}::tool:memory_list`, 4)
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
  await startServer()

  // API rows include historyForecast with status/rate/eta.
  const rows = await api<Json>('/api/token-budgets')
  assert.equal(rows.status, 200)
  const row = (rows.body.items as Json[]).find((item) => item.tokenId === tokenId)
  assert.ok(row, 'budget row exists')
  assert.equal(row.historyForecast?.sufficientData, true)
  assert.ok(['ok', 'warning', 'critical'].includes(String(row.historyForecast?.status)))
  assert.equal(row.historyForecast?.sampleCount, 2)
  const groupScope = (row.scopedSnapshots as Json[]).find((item) => item.scopeType === 'group' && item.scopeName === groupName)
  assert.ok(groupScope?.historyForecast, 'scoped snapshot has history forecast')
  assert.equal(groupScope?.historyForecast?.sampleCount, 2)

  const csv = async (query: string): Promise<{ status: number; text: string }> => {
    const res = await fetch(`${base}/api/token-budgets?format=csv${query}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    return { status: res.status, text: await res.text() }
  }
  const periodQuery = new URLSearchParams({
    mode: 'comparison',
    scopeType: 'group',
    scopeName: groupName,
    aFrom: t1,
    aTo: t1,
    bFrom: t2,
    bTo: t2,
  })
  const comparison = await csv(`&${periodQuery.toString()}`)
  assert.equal(comparison.status, 200)
  const lines = comparison.text.trim().split('\n')
  assert.equal(
    lines[0],
    'token_id,token_label,scope_type,scope_name,period,from,to,calls,tokens,usd,delta_calls,delta_tokens,delta_usd',
  )
  assert.equal(lines.length, 3, 'header + period A + period B rows')
  assert.ok(lines[1]!.includes(`"'=grp,""cmp"""`), 'formula group name quoted and prefixed')
  assert.ok(lines[1]!.includes(`'=cmp-label`), 'formula token label prefixed')
  const rowA = parseCsvRow(lines[1]!)
  const rowB = parseCsvRow(lines[2]!)
  assert.equal(rowA[4], 'A')
  assert.equal(rowA[7], '2', 'period A calls sum from deltas')
  assert.equal(rowA[8], '20', 'period A tokens sum from deltas')
  assert.equal(rowA[9], '0.02')
  assert.equal(rowB[4], 'B')
  assert.equal(rowB[7], '4', 'period B calls sum from deltas')
  assert.equal(rowB[8], '40')
  assert.equal(rowB[9], '0.04')
  const compareAlias = await csv(
    `&compare=1&scopeType=tool&scopeName=memory_list&aFrom=${encodeURIComponent(t1)}&aTo=${encodeURIComponent(t1)}&bFrom=${encodeURIComponent(t2)}&bTo=${encodeURIComponent(t2)}`,
  )
  assert.equal(compareAlias.status, 200)
  const aliasLines = compareAlias.text.trim().split('\n')
  assert.equal(aliasLines.length, 3)
  assert.equal(parseCsvRow(aliasLines[1]!)[7], '4', 'tool A calls')
  assert.equal(parseCsvRow(aliasLines[2]!)[7], '8', 'tool B calls')

  const badPeriod = await csv('&mode=comparison&aFrom=nope&aTo=nope&bFrom=nope&bTo=nope')
  assert.equal(badPeriod.status, 400)
  assert.equal((JSON.parse(badPeriod.text) as Json).error, 'invalid-budget-comparison-period')
  const missingPeriod = await csv('&mode=comparison')
  assert.equal(missingPeriod.status, 400)
  const reversed = await csv(
    `&mode=comparison&aFrom=${encodeURIComponent(t2)}&aTo=${encodeURIComponent(t1)}&bFrom=${encodeURIComponent(t2)}&bTo=${encodeURIComponent(t2)}`,
  )
  assert.equal(reversed.status, 400)

  // Optional real Chromium UI for forecast and comparison export button.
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 1200 }, reducedMotion: 'reduce', locale: 'en', acceptDownloads: true })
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
    await page.locator('[data-budget-forecast]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const forecastStatus = await page.locator('[data-budget-forecast]').first().getAttribute('data-forecast-status')
    assert.ok(['ok', 'warning', 'critical'].includes(String(forecastStatus)), `forecast status shown: ${forecastStatus}`)
    const exportButton = page.locator('[data-comparison-export-csv]').first()
    await exportButton.waitFor({ state: 'attached', timeout: 20_000 })
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 })
    await exportButton.click()
    const download = await downloadPromise
    assert.match(download.suggestedFilename(), /^token-budget-comparison-.*\.csv$/, 'browser downloads comparison CSV')
    console.log('PASS R555 budget forecast/compare/alerts: forecast unit+insufficient status, once-per-window trend alert, comparison CSV with formulas and Chromium forecast+download verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'ScopeUsageComparison.tsx'), 'utf8')
    assert.ok(source.includes('data-comparison-export-csv'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R555 budget forecast/compare/alerts: forecast unit+insufficient status, once-per-window trend alert, comparison CSV with formulas and UI source fallback (${reason})`)
  }
} finally {
  if (browser) await browser.close().catch(() => undefined)
  await stopServer()
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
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
