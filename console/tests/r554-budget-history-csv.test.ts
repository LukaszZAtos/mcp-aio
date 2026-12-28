/**
 * R554 budget history CSV export, period comparison and sparkline comparison UI.
 *
 * Covers:
 * - store history keeps samples across period rollover with per-sample deltas;
 * - summarizeBudgetRange sums deltas for two periods correctly;
 * - GET /api/token-budgets?format=csv exports key/group/model/tool rows with
 *   time filters, RFC4180 escaping, formula protection and header-only empty
 *   export;
 * - ScopeUsageComparison renders two series and period sums; real Chromium UI
 *   check when Chromium and the built client are available, explicit fallback
 *   otherwise.
 *
 * Run from console/:
 *   npx tsx tests/r554-budget-history-csv.test.ts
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

import { normalizeTokenBudgetConfig, resolveTokenBudgetConfig, type TokenBudgetConfig } from '../agent-env-mcp-server/src/lib/token-period-budget.js'
import { TokenBudgetStore } from '../agent-env-mcp-server/src/store/token-budgets.js'
import ScopeUsageComparison from '../src/components/ScopeUsageComparison.js'
import { summarizeBudgetRange } from '../src/lib/budget-history.js'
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

// ---- 1. Store history across period rollover and comparison sums ----
{
  const dir = await mkdtemp(join(tmpdir(), 'r554-budget-unit-'))
  const previousInterval = process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS
  process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS = '1000'
  try {
    const store = new TokenBudgetStore(join(dir, 'token-budget-state.json'))
    const parsed = normalizeTokenBudgetConfig({
      period: 'day',
      limitCalls: 100,
      mode: 'enforce',
      groupLimits: { memory: { limitCalls: 50 } },
    })
    const base = (parsed as { ok: true; value: TokenBudgetConfig }).value
    const group = resolveTokenBudgetConfig(base, 'group', 'memory')!
    const scope = { key: 'group:memory', type: 'group' as const, name: 'memory' }
    const day1 = Date.parse('2026-12-26T10:00:00.000Z')
    const day2 = Date.parse('2026-12-27T10:00:00.000Z')
    await store.chargeWithAlerts('tok_hist', group, { tokens: 100, inputTokens: 40, outputTokens: 60 }, day1, scope)
    await store.chargeWithAlerts('tok_hist', group, { tokens: 50, inputTokens: 20, outputTokens: 30 }, day1 + 1000, scope)
    await store.chargeWithAlerts('tok_hist', group, { tokens: 200, inputTokens: 80, outputTokens: 120 }, day2, scope)
    const history = await store.readHistory('tok_hist', scope)
    assert.equal(history.length, 3, 'history keeps samples across the day rollover')
    assert.notEqual(history[0]?.periodStart, history[2]?.periodStart, 'new period starts a new counter window')
    assert.deepEqual(history.map((sample) => sample.deltaCalls), [1, 1, 1], 'deltas reset across period rollover')
    assert.deepEqual(history.map((sample) => sample.deltaTokens), [100, 50, 200])
    const periodA = summarizeBudgetRange(history, day1, day1 + 5000)
    assert.equal(periodA.calls, 2, 'period A sums two calls')
    assert.equal(periodA.tokens, 150, 'period A sums tokens')
    const periodB = summarizeBudgetRange(history, day2, day2 + 5000)
    assert.equal(periodB.calls, 1, 'period B sums one call')
    assert.equal(periodB.tokens, 200, 'period B sums its own tokens only')
    assert.equal(periodB.points.length, 1)
    const empty = summarizeBudgetRange(history, day2 + 10_000, day2 + 20_000)
    assert.equal(empty.calls, 0)
    assert.equal(empty.tokens, 0)
    assert.equal(empty.points.length, 0)
  } finally {
    if (previousInterval === undefined) delete process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS
    else process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS = previousInterval
    await rm(dir, { recursive: true, force: true })
  }
}

// ---- 2. Static markup of two-period comparison ----
await loadLang('en')
setLang('en')
{
  const now = Date.now()
  const markup = renderToStaticMarkup(
    React.createElement(ScopeUsageComparison, {
      entries: [
        {
          scopeType: 'group',
          scopeName: 'memory',
          history: [
            { at: new Date(now - 120_000).toISOString(), calls: 2, tokens: 100, usd: 0.01, deltaCalls: 2, deltaTokens: 100, deltaUsd: 0.01 },
            { at: new Date(now - 60_000).toISOString(), calls: 3, tokens: 150, usd: 0.02, deltaCalls: 1, deltaTokens: 50, deltaUsd: 0.01 },
          ],
        },
      ],
    }),
  )
  assert.ok(markup.includes('data-budget-comparison'), 'comparison panel rendered')
  assert.ok(markup.includes('data-comparison-series="A"'), 'series A rendered')
  assert.ok(markup.includes('data-comparison-series="B"'), 'series B rendered')
  assert.ok(markup.includes('data-comparison-scope'), 'scope selector rendered')
  assert.ok(markup.includes('data-comparison-a-start') && markup.includes('data-comparison-b-end'), 'period A/B inputs rendered')
}

// ---- 3. Real server CSV export with filters, formulas, RFC4180 and empty export ----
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
const home = await mkdtemp(join(tmpdir(), 'r554-budget-'))
const workspace = await mkdtemp(join(tmpdir(), 'r554-budget-ws-'))
const adminToken = 'r554-budget-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
let browser: Awaited<ReturnType<typeof import('playwright-core').chromium.launch>> | null = null

async function startServer(): Promise<void> {
  const child = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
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
  server = child
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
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
    body: JSON.stringify({ label: '=budget-label', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)
  const groupName = '=grp,"q"'
  const budget = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitCalls: 100,
        mode: 'log-only',
        groupLimits: { [groupName]: { limitCalls: 10 } },
        modelLimits: { 'm-del': { limitCalls: 5 } },
        toolLimits: { memory_list: { enabled: true, limitCalls: 4 } },
      },
    }),
  })
  assert.equal(budget.status, 200, JSON.stringify(budget.body))
  // One call creates scoped counters for key, group and tool.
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
          'io.modelcontextprotocol/clientInfo': { name: 'r554-budget-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  await callRes.text()
  await stopServer()

  // Inject deterministic history points for key, group, model and tool scopes.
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
  // Ensure model/memory_list history exists even if no counter was created for them yet.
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
  ensureCounter(`${tokenId}::model:m-del`, 3)
  ensureCounter(`${tokenId}::group:${groupName}`, 2)
  ensureCounter(`${tokenId}::tool:memory_list`, 4)
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
  await startServer()

  const getCsv = async (query: string): Promise<{ status: number; text: string; contentType: string; disposition: string }> => {
    const res = await fetch(`${base}/api/token-budgets?format=csv${query}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    return {
      status: res.status,
      text: await res.text(),
      contentType: String(res.headers.get('content-type') ?? ''),
      disposition: String(res.headers.get('content-disposition') ?? ''),
    }
  }

  const all = await getCsv('')
  assert.equal(all.status, 200)
  assert.ok(all.contentType.includes('text/csv'))
  assert.match(all.disposition, /attachment; filename="token-budget-history-\d{4}-\d{2}-\d{2}\.csv"/)
  const allLines = all.text.trim().split('\n')
  assert.equal(allLines[0], 'token_id,token_label,scope_type,scope_name,period_start,at,calls,tokens,usd,delta_calls,delta_tokens,delta_usd')
  assert.ok(allLines.length > 5, `CSV has history rows: ${allLines.length}`)
  assert.ok(all.text.includes("'=budget-label"), 'formula-like token label is prefixed with apostrophe')
  assert.ok(all.text.includes(`"'=grp,""q"""`), 'formula-like scope name is quoted and prefixed RFC4180')
  assert.ok(allLines.some((line) => line.includes(',key,')), 'key scope row present')
  assert.ok(allLines.some((line) => line.includes(',group,')), 'group scope row present')
  assert.ok(allLines.some((line) => line.includes(',model,')), 'model scope row present')
  assert.ok(allLines.some((line) => line.includes(',tool,')), 'tool scope row present')
  assert.ok(allLines.some((line) => line.includes("'=grp,")), 'formula group name present in filtered column')

  const scopeOnly = await getCsv(`&scopeType=group&scopeName=${encodeURIComponent(groupName)}`)
  assert.equal(scopeOnly.status, 200)
  const scopeLines = scopeOnly.text.trim().split('\n')
  assert.equal(scopeLines.length, 3, 'group filter yields header + two sample rows for group')
  assert.ok(scopeLines.every((line, index) => index === 0 || line.includes(',group,')))
  assert.ok(scopeLines.every((line, index) => index === 0 || line.includes("'=grp,")))

  const firstOnly = await getCsv(`&scopeType=tool&from=${encodeURIComponent(t1)}&to=${encodeURIComponent(t1)}`)
  const firstLines = firstOnly.text.trim().split('\n')
  assert.equal(firstLines.length, 2, 'inclusive from/to returns one sample row')
  assert.ok(firstLines[1]!.includes(',tool,memory_list,'))
  assert.ok(firstLines[1]!.includes(t1))
  assert.equal(firstLines[1]!.split(',')[6], '4', 'tool history first sample cumulative calls from fixture')
  assert.equal(firstLines[1]!.split(',')[9], '4', 'tool history first sample delta calls from fixture')

  const empty = await getCsv(`&from=${encodeURIComponent(new Date(Date.now() + 60 * 60_000).toISOString())}`)
  assert.equal(empty.status, 200)
  assert.equal(empty.text.trim().split('\n').length, 1, 'empty range yields header only')
  assert.ok(empty.text.startsWith('token_id,token_label,scope_type'))

  const invalidScope = await getCsv('&scopeType=bad')
  assert.equal(invalidScope.status, 400)
  const invalidTime = await getCsv('&from=not-a-date')
  assert.equal(invalidTime.status, 400)

  // ---- 4. Browser UI for comparison when Chromium + built client exist ----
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce', locale: 'en' })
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
    if ((await costsNav.count()) > 0) {
      await costsNav.evaluate((element) => (element as HTMLElement).click())
    } else {
      await page.goto(`${base}/?lang=en&view=costs`, { waitUntil: 'domcontentloaded' })
    }
    const comparison = page.locator('[data-budget-comparison]').first()
    await comparison.waitFor({ state: 'attached', timeout: 20_000 })
    assert.equal(await page.locator('[data-comparison-series="A"]').count(), 1, 'browser renders period A series')
    assert.equal(await page.locator('[data-comparison-series="B"]').count(), 1, 'browser renders period B series')
    const sumB = await page.locator('[data-comparison-sum="B"]').first().innerText()
    assert.match(sumB, /\d+ calls/, `browser shows period B sum: ${sumB}`)
    const aStart = page.locator('[data-comparison-a-start]').first()
    assert.equal(await aStart.inputValue().then((value) => value.length > 8), true, 'browser shows period A start input')
    console.log('PASS R554 budget history: rollout deltas, CSV filters/RFC4180/formula/empty, comparison sums and Chromium comparison UI')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'ScopeUsageComparison.tsx'), 'utf8')
    assert.ok(source.includes('data-comparison-series'))
    assert.ok(source.includes('data-comparison-a-start'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R554 budget history: rollout deltas, CSV filters/RFC4180/formula/empty, comparison sums and static UI fallback (${reason})`)
  }
} finally {
  if (browser) await browser.close().catch(() => undefined)
  await stopServer()
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}
