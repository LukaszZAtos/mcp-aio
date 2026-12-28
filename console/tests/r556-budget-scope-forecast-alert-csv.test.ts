/**
 * R556 per-scope budget forecast threshold/alerts, one trend view and forecast CSV.
 *
 * Run from console/:
 *   npx tsx tests/r556-budget-scope-forecast-alert-csv.test.ts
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

import {
  normalizeTokenBudgetConfig,
  resolveTokenBudgetConfig,
  type TokenBudgetConfig,
} from '../agent-env-mcp-server/src/lib/token-period-budget.js'
import { TokenBudgetStore } from '../agent-env-mcp-server/src/store/token-budgets.js'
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

// ---- 1. Threshold validation/defaults/inheritance ----
{
  const base = normalizeTokenBudgetConfig({ period: 'day', limitCalls: 10 })
  assert.equal(base.ok, true)
  if (base.ok) assert.equal(base.value?.forecastThresholdPct, undefined, 'default threshold is 80 when omitted')
  assert.equal(computeBudgetHistoryForecast([], {}).warningPct, 80)
  for (const invalid of [-1, 101, 'abc']) {
    const parsed = normalizeTokenBudgetConfig({ period: 'day', limitCalls: 10, forecastThresholdPct: invalid })
    assert.equal(parsed.ok, false, `invalid base threshold ${String(invalid)} rejected`)
    if (!parsed.ok) assert.equal(parsed.error, 'invalid-budget-forecast-threshold')
  }
  const scopedInvalid = normalizeTokenBudgetConfig({
    period: 'day',
    limitCalls: 10,
    groupLimits: { memory: { limitCalls: 5, forecastThresholdPct: 150 } },
  })
  assert.equal(scopedInvalid.ok, false)
  if (!scopedInvalid.ok) assert.equal(scopedInvalid.error, 'invalid-budget-forecast-threshold')
  const valid = normalizeTokenBudgetConfig({
    period: 'day',
    limitCalls: 10,
    forecastThresholdPct: 0,
    groupLimits: { memory: { limitCalls: 5, forecastThresholdPct: 100 } },
    modelLimits: { m1: { forecastThresholdPct: 55 } },
  })
  assert.equal(valid.ok, true)
  if (valid.ok && valid.value) {
    assert.equal(valid.value.forecastThresholdPct, 0)
    const group = resolveTokenBudgetConfig(valid.value, 'group', 'memory')!
    assert.equal(group.forecastThresholdPct, 100)
    const model = resolveTokenBudgetConfig(valid.value, 'model', 'm1')!
    assert.equal(model.forecastThresholdPct, 55)
    assert.equal(model.limitCalls, 10, 'model inherits base limit')
  }
  const noThresholdBase = normalizeTokenBudgetConfig({ period: 'day', limitCalls: 10, groupLimits: { memory: { limitCalls: 5 } } })
  assert.equal(noThresholdBase.ok, true)
  if (noThresholdBase.ok && noThresholdBase.value) {
    const group = resolveTokenBudgetConfig(noThresholdBase.value, 'group', 'memory')!
    assert.equal(group.forecastThresholdPct, undefined)
  }
  const forecastA = computeBudgetHistoryForecast(
    [
      { at: '2026-12-28T01:00:00.000Z', periodStart: '2026-12-28T00:00:00.000Z', calls: 1, tokens: 1, usd: 0, deltaCalls: 1, deltaTokens: 1, deltaUsd: 0 },
      { at: '2026-12-28T11:00:00.000Z', periodStart: '2026-12-28T00:00:00.000Z', calls: 2, tokens: 2, usd: 0, deltaCalls: 1, deltaTokens: 1, deltaUsd: 0 },
    ],
    { nowMs: Date.parse('2026-12-28T11:00:00.000Z'), limitCalls: 10, warningPct: 40, windowEnd: '2026-12-29T00:00:00.000Z' },
  )
  const forecastB = computeBudgetHistoryForecast(
    [
      { at: '2026-12-28T01:00:00.000Z', periodStart: '2026-12-28T00:00:00.000Z', calls: 1, tokens: 1, usd: 0, deltaCalls: 1, deltaTokens: 1, deltaUsd: 0 },
      { at: '2026-12-28T11:00:00.000Z', periodStart: '2026-12-28T00:00:00.000Z', calls: 2, tokens: 2, usd: 0, deltaCalls: 1, deltaTokens: 1, deltaUsd: 0 },
    ],
    { nowMs: Date.parse('2026-12-28T11:00:00.000Z'), limitCalls: 10, warningPct: 80, windowEnd: '2026-12-29T00:00:00.000Z' },
  )
  assert.equal(forecastA.status, 'warning')
  assert.equal(forecastB.status, 'ok')
}

// ---- 2. Forecast alert per scope, configurable threshold, once per window ----
{
  const dir = await mkdtemp(join(tmpdir(), 'r556-budget-store-'))
  const previous = process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS
  process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS = '1000'
  try {
    const store = new TokenBudgetStore(join(dir, 'token-budget-state.json'))
    const parsed = normalizeTokenBudgetConfig({
      period: 'day',
      limitCalls: 10,
      warningPct: 80,
      forecastThresholdPct: 80,
      mode: 'log-only',
      groupLimits: { memory: { limitCalls: 10, forecastThresholdPct: 20 } },
      modelLimits: { m1: { forecastThresholdPct: 50 } },
      toolLimits: { memory_list: { enabled: true, limitCalls: 10, forecastThresholdPct: 40 } },
    })
    assert.equal(parsed.ok, true)
    const base = (parsed as { ok: true; value: TokenBudgetConfig }).value
    const group = resolveTokenBudgetConfig(base, 'group', 'memory')!
    const model = resolveTokenBudgetConfig(base, 'model', 'm1')!
    const tool = resolveTokenBudgetConfig(base, 'tool', 'memory_list')!
    const t0 = Date.parse('2026-12-28T01:00:00.000Z')
    const t1 = Date.parse('2026-12-28T11:00:00.000Z')
    const t2 = Date.parse('2026-12-28T12:00:00.000Z')
    const scopeGroup = { key: 'group:memory', type: 'group' as const, name: 'memory' }
    const scopeModel = { key: 'model:m1', type: 'model' as const, name: 'm1' }
    const scopeTool = { key: 'tool:memory_list', type: 'tool' as const, name: 'memory_list' }
    await store.chargeWithAlerts('tok_scopes', base, { tokens: 5 }, t0)
    const baseAlert = await store.chargeWithAlerts('tok_scopes', base, { tokens: 5 }, t1)
    assert.equal(baseAlert.trendAlert, null, 'base 46% projection stays below default 80% threshold')
    await store.chargeWithAlerts('tok_scopes', group, { tokens: 5 }, t0, scopeGroup)
    const groupAlert = await store.chargeWithAlerts('tok_scopes', group, { tokens: 5 }, t1, scopeGroup)
    assert.ok(groupAlert.trendAlert, 'group threshold 20 triggers forecast alert')
    assert.equal(groupAlert.trendAlert?.scope, 'group:memory')
    assert.equal(groupAlert.trendAlert?.status, 'warning')
    const groupAgain = await store.chargeWithAlerts('tok_scopes', group, { tokens: 5 }, t2, scopeGroup)
    assert.equal(groupAgain.trendAlert, null, 'group alert fires once per window')
    await store.chargeWithAlerts('tok_scopes', model, { tokens: 5 }, t0, scopeModel)
    const modelAlert = await store.chargeWithAlerts('tok_scopes', model, { tokens: 5 }, t1, scopeModel)
    assert.equal(modelAlert.trendAlert, null, 'model threshold 50 does not alert at 46% projection')
    await store.chargeWithAlerts('tok_scopes', tool, { tokens: 5 }, t0, scopeTool)
    const toolAlert = await store.chargeWithAlerts('tok_scopes', tool, { tokens: 5 }, t1, scopeTool)
    assert.ok(toolAlert.trendAlert, 'tool threshold 40 triggers forecast alert')
    assert.equal(toolAlert.trendAlert?.scope, 'tool:memory_list')
    const toolAgain = await store.chargeWithAlerts('tok_scopes', tool, { tokens: 5 }, t2, scopeTool)
    assert.equal(toolAgain.trendAlert, null, 'tool alert fires once per window')
  } finally {
    if (previous === undefined) delete process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS
    else process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS = previous
    await rm(dir, { recursive: true, force: true })
  }
}

// ---- 3. One trend view static markup with three scopes ----
await loadLang('en')
setLang('en')
{
  const now = new Date().toISOString()
  const forecast = computeBudgetHistoryForecast([], { nowMs: Date.now(), limitCalls: 10 })
  const markup = renderToStaticMarkup(
    React.createElement(ScopeForecastTrend, {
      entries: [
        { scopeType: 'group', scopeName: 'memory', history: [{ at: now, calls: 1, tokens: 1, usd: 0 }], historyForecast: forecast, forecastThresholdPct: 30 },
        { scopeType: 'model', scopeName: 'm1', history: [{ at: now, calls: 2, tokens: 2, usd: 0 }], historyForecast: forecast, forecastThresholdPct: 40 },
        { scopeType: 'tool', scopeName: 'memory_list', history: [{ at: now, calls: 3, tokens: 3, usd: 0 }], historyForecast: forecast, forecastThresholdPct: 50 },
      ],
    }),
  )
  assert.ok(markup.includes('data-scope-forecast-trend'))
  assert.equal((markup.match(/data-scope-forecast-trend-item=/g) ?? []).length, 3, 'one view renders group, model and tool')
  assert.ok(markup.includes('data-scope-forecast-trend-item="group:memory"'))
  assert.ok(markup.includes('data-scope-forecast-trend-item="model:m1"'))
  assert.ok(markup.includes('data-scope-forecast-trend-item="tool:memory_list"'))
}

// ---- 4. Server: validation, forecast rows, CSV and optional Chromium trend view ----
const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r556-budget-'))
const workspace = await mkdtemp(join(tmpdir(), 'r556-budget-ws-'))
const adminToken = 'r556-budget-admin'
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
    body: JSON.stringify({ label: '=forecast-label', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)
  const groupName = '=grp,"forecast"'
  const invalidBase = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({ budget: { period: 'day', limitCalls: 10, forecastThresholdPct: 101 } }),
  })
  assert.equal(invalidBase.status, 400)
  assert.equal(invalidBase.body.error, 'invalid-budget-forecast-threshold')
  const invalidScope = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitCalls: 10,
        groupLimits: { [groupName]: { limitCalls: 8, forecastThresholdPct: -5 } },
      },
    }),
  })
  assert.equal(invalidScope.status, 400)
  assert.equal(invalidScope.body.error, 'invalid-budget-forecast-threshold')
  const budget = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitCalls: 100,
        mode: 'log-only',
        warningPct: 80,
        forecastThresholdPct: 25,
        groupLimits: { [groupName]: { limitCalls: 8, forecastThresholdPct: 30 } },
        modelLimits: { 'm1': { limitCalls: 10, forecastThresholdPct: 40 } },
        toolLimits: { memory_list: { enabled: true, limitCalls: 4, forecastThresholdPct: 50 } },
      },
    }),
  })
  assert.equal(budget.status, 200, JSON.stringify(budget.body))
  assert.equal(budget.body.budget?.forecastThresholdPct, 25)
  assert.equal(budget.body.budget?.groupLimits?.[groupName]?.forecastThresholdPct, 30)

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
          'io.modelcontextprotocol/clientInfo': { name: 'r556-budget-test', version: '1.0.0' },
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
    else if (key.includes('::model:')) counter.history = hist(3)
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
  ensureCounter(`${tokenId}::model:m1`, 3)
  ensureCounter(`${tokenId}::tool:memory_list`, 4)
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
  await startServer()

  const rows = await api<Json>('/api/token-budgets')
  const row = (rows.body.items as Json[]).find((item) => item.tokenId === tokenId)
  assert.ok(row, 'budget row exists')
  assert.equal(row.historyForecast?.warningPct, 25, 'base forecast uses configured threshold')
  const scoped = row.scopedSnapshots as Json[]
  assert.equal(scoped.filter((item) => ['group', 'model', 'tool'].includes(item.scopeType)).length, 3)
  const groupScope = scoped.find((item) => item.scopeType === 'group' && item.scopeName === groupName)
  const modelScope = scoped.find((item) => item.scopeType === 'model' && item.scopeName === 'm1')
  const toolScope = scoped.find((item) => item.scopeType === 'tool' && item.scopeName === 'memory_list')
  assert.equal(groupScope?.historyForecast?.warningPct, 30)
  assert.equal(modelScope?.historyForecast?.warningPct, 40)
  assert.equal(toolScope?.historyForecast?.warningPct, 50)
  for (const scope of [groupScope, modelScope, toolScope]) {
    assert.equal(scope?.historyForecast?.sufficientData, true)
    assert.ok(['warning', 'critical'].includes(String(scope?.historyForecast?.status)))
  }

  const forecastCsvRes = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast&scopeType=group&scopeName=${encodeURIComponent(groupName)}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(forecastCsvRes.status, 200)
  const forecastCsv = await forecastCsvRes.text()
  const csvLines = forecastCsv.trim().split('\n')
  assert.ok(
    csvLines[0]!.startsWith('token_id,token_label,scope_type,scope_name,forecast_threshold_pct,forecast_status,sufficient_data,'),
    `forecast CSV header: ${csvLines[0]}`,
  )
  const header = parseCsvRow(csvLines[0]!)
  assert.equal(csvLines.length, 2, 'scope filter yields header + one group row')
  const cells = parseCsvRow(csvLines[1]!)
  const col = (name: string): string => cells[header.indexOf(name)] ?? ''
  assert.equal(col('scope_type'), 'group')
  assert.ok(col('scope_name').includes('=grp,"forecast"'), 'formula-like scope name preserved')
  assert.ok(col('scope_name').startsWith("'"), 'formula-like scope name prefixed with apostrophe')
  assert.equal(col('forecast_threshold_pct'), '30')
  assert.ok(['warning', 'critical'].includes(col('forecast_status')))
  assert.equal(col('sufficient_data'), 'true')
  assert.equal(col('trend_alert'), 'yes')
  assert.ok(Number(col('projected_pct')) > 30)
  const allForecastRes = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(allForecastRes.status, 200)
  const allForecastLines = (await allForecastRes.text()).trim().split('\n')
  assert.ok(allForecastLines.length >= 5, 'forecast CSV includes key, group, model and tool rows')
  const allCells = allForecastLines.slice(1).map(parseCsvRow)
  assert.ok(allCells.some((row) => row[2] === 'key' && row[1] === "'=forecast-label"), 'formula-like token label prefixed')
  assert.ok(allCells.some((row) => row[2] === 'model' && row[3] === 'm1' && row[4] === '40'))
  assert.ok(allCells.some((row) => row[2] === 'tool' && row[3] === 'memory_list' && row[4] === '50'))
  const badScopeRes = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast&scopeType=bad`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(badScopeRes.status, 400)
  assert.equal((await badScopeRes.json() as Json).error, 'invalid-budget-history-scope')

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
    const trend = page.locator('[data-scope-forecast-trend]').first()
    await trend.waitFor({ state: 'attached', timeout: 20_000 })
    const trendItems = page.locator('[data-scope-forecast-trend-item]')
    // R558 adds the key scope entry beside group, model and tool.
    assert.equal(await trendItems.count(), 4, 'browser trend view shows key, group, model and tool')
    const trendText = (await trendItems.allInnerTexts()).join('\n')
    assert.ok(trendText.includes('key:=forecast-label'), 'trend view lists the key scope')
    assert.ok(trendText.includes(`group:${groupName}`), `trend view lists the group scope: ${trendText}`)
    assert.ok(trendText.includes('model:m1'), 'trend view lists the model scope')
    assert.ok(trendText.includes('tool:memory_list'), 'trend view lists the tool scope')
    const baseThreshold = page.locator('[data-budget-forecast-threshold]').first()
    assert.equal(await baseThreshold.inputValue(), '25', 'budget editor shows configured forecast threshold')
    console.log('PASS R556 budget scope forecast/alerts/CSV: threshold validation, per-scope once-per-window alerts, forecast CSV and Chromium three-scope trend view verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'ScopeForecastTrend.tsx'), 'utf8')
    assert.ok(source.includes('data-scope-forecast-trend'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R556 budget scope forecast/alerts/CSV: threshold validation, per-scope once-per-window alerts, forecast CSV and static trend fallback (${reason})`)
  }
} finally {
  if (browser) await browser.close().catch(() => undefined)
  await stopServer()
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}

