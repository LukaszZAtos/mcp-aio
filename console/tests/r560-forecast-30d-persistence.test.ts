/**
 * R560 forecast history: 30d preset in CSV and UI, selected filter persisted across reloads.
 *
 * Run from console/:
 *   npx tsx tests/r560-forecast-30d-persistence.test.ts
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
const home = await mkdtemp(join(tmpdir(), 'r560-preset-'))
const workspace = await mkdtemp(join(tmpdir(), 'r560-preset-ws-'))
const adminToken = 'r560-preset-admin'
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
  const label = 'r560-preset-key'
  const created = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label, role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)
  assert.equal(
    (await api<Json>(`/api/token-budgets/${tokenId}`, {
      method: 'PUT',
      body: JSON.stringify({ budget: { period: 'day', limitCalls: 100, mode: 'log-only', forecastThresholdPct: 20 } }),
    })).status,
    200,
  )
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
          'io.modelcontextprotocol/clientInfo': { name: 'r560-preset-test', version: '1.0.0' },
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
  const oldAt = new Date(now - 10 * 24 * 60 * 60_000).toISOString()
  const midAt = new Date(now - 2 * 24 * 60 * 60_000).toISOString()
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
  }
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
  await startServer()

  // ---- 1. CSV preset=30d includes the 10-day-old sample; 7d excludes it ----
  const allLines = (await fetchCsv('')).text.trim().split('\n')
  const header = parseCsvRow(allLines[0]!)
  const atIdx = header.indexOf('at')
  assert.equal(allLines.slice(1).length, 3)
  const month = await fetchCsv('preset=30d')
  assert.equal(month.status, 200)
  const monthRows = month.text.trim().split('\n').slice(1).map(parseCsvRow)
  assert.equal(monthRows.length, 3, '30d preset includes 10-day, 2-day and 1-minute samples')
  assert.ok(monthRows.some((row) => row[atIdx] === oldAt))
  const week = await fetchCsv('preset=7d')
  assert.equal(week.status, 200)
  const weekRows = week.text.trim().split('\n').slice(1).map(parseCsvRow)
  assert.equal(weekRows.length, 2, '7d preset excludes the 10-day sample')
  assert.ok(weekRows.every((row) => Date.parse(row[atIdx]!) >= now - 7 * 24 * 60 * 60_000))
  assert.equal((await fetchCsv('preset=30d&scopeType=key&scopeName=' + encodeURIComponent(label))).status, 200)

  // ---- 2. UI 30d preset + persistence across reload ----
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
    const authenticateAndOpenCosts = async (): Promise<void> => {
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
    }
    const pointsCount = async (): Promise<number> => {
      const points = await page.locator('[data-forecast-chart^="key:"] [data-forecast-series-history]').first().getAttribute('points')
      return points ? points.trim().split(/\s+/).length : 0
    }

    await authenticateAndOpenCosts()
    await page.waitForFunction(
      () => {
        const line = document.querySelector('[data-forecast-chart^="key:"] [data-forecast-series-history]')
        return line && (line.getAttribute('points') ?? '').trim().split(/\s+/).length === 3
      },
      undefined,
      { timeout: 20_000 },
    )
    assert.ok((await page.locator('[data-forecast-history-preset="30d"]').count()) === 1, '30d preset button exists')
    await page.locator('[data-forecast-history-preset="30d"]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-forecast-history-presets]')?.getAttribute('data-preset-active') === '30d',
      undefined,
      { timeout: 10_000 },
    )
    assert.ok((await page.locator('[data-forecast-history-from]').first().inputValue()).length > 8)
    assert.ok((await page.locator('[data-forecast-history-to]').first().inputValue()).length > 8)
    await page.locator('[data-forecast-history-scope]').first().selectOption('key')
    await page.locator('[data-forecast-history-scope-name]').first().fill(label)
    await page.waitForFunction(
      () => {
        const line = document.querySelector('[data-forecast-chart^="key:"] [data-forecast-series-history]')
        return line && (line.getAttribute('points') ?? '').trim().split(/\s+/).length === 3
      },
      undefined,
      { timeout: 10_000 },
    )
    assert.equal(await pointsCount(), 3, '30d preset chart shows 10-day, 2-day and recent samples')
    const stored = await page.evaluate(() => window.localStorage.getItem('mcp-aio.forecastHistoryFilter.v1'))
    assert.ok(stored && stored.includes('"preset":"30d"') && stored.includes('"scopeType":"key"') && stored.includes(label), 'filter persisted in localStorage')
    // R562: named saved forecast presets survive reset and reload.
    await page.locator('[data-forecast-preset-name]').fill('Month window')
    await page.locator('[data-forecast-preset-save]').click()
    const savedPresets = await page.evaluate(() => window.localStorage.getItem('mcp-aio.forecastHistoryPresets.v1'))
    assert.ok(savedPresets && savedPresets.includes('Month window') && savedPresets.includes('"preset":"30d"'), 'saved preset persisted')
    // R563: rename and reorder saved presets.
    await page.locator('[data-forecast-preset-name]').fill('Second window')
    await page.locator('[data-forecast-preset-save]').click()
    await page.waitForFunction(
      () => document.querySelectorAll('[data-forecast-preset-item]').length === 2,
      undefined,
      { timeout: 10_000 },
    )
    await page.locator('[data-forecast-preset-up="Second window"]').click()
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('[data-forecast-preset-item]')).map((el) => el.getAttribute('data-forecast-preset-item')).join('|') === 'Second window|Month window',
      undefined,
      { timeout: 10_000 },
    )
    await page.locator('[data-forecast-preset-down="Second window"]').click()
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('[data-forecast-preset-item]')).map((el) => el.getAttribute('data-forecast-preset-item')).join('|') === 'Month window|Second window',
      undefined,
      { timeout: 10_000 },
    )
    await page.locator('[data-forecast-preset-rename-input="Month window"]').fill('Renamed window')
    await page.locator('[data-forecast-preset-rename="Month window"]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-forecast-preset-item="Renamed window"]') !== null,
      undefined,
      { timeout: 10_000 },
    )
    const renamedStored = await page.evaluate(() => window.localStorage.getItem('mcp-aio.forecastHistoryPresets.v1'))
    assert.ok(renamedStored && renamedStored.includes('Renamed window') && !renamedStored.includes('Month window'), 'rename persisted in preset storage')
    await page.locator('[data-forecast-history-reset]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-forecast-history-presets]')?.getAttribute('data-preset-active') === 'custom',
      undefined,
      { timeout: 10_000 },
    )
    await page.locator('[data-forecast-preset-apply="Renamed window"]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-forecast-history-presets]')?.getAttribute('data-preset-active') === '30d',
      undefined,
      { timeout: 10_000 },
    )
    assert.equal(await page.locator('[data-forecast-history-scope]').first().inputValue(), 'key', 'saved preset restores scope')
    assert.equal(await page.locator('[data-forecast-history-scope-name]').first().inputValue(), label, 'saved preset restores scope name')

    // Reload page (new entry) and check the filter is restored.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await authenticateAndOpenCosts()
    const restoredPreset = await page.locator('[data-forecast-history-presets]').first().getAttribute('data-preset-active')
    assert.equal(restoredPreset, '30d', 'selected 30d preset restored after reload')
    assert.equal(await page.locator('[data-forecast-history-scope]').first().inputValue(), 'key', 'budget scope restored')
    assert.equal(await page.locator('[data-forecast-history-scope-name]').first().inputValue(), label, 'scope name restored')
    assert.ok((await page.locator('[data-forecast-history-from]').first().inputValue()).length > 8, 'from restored/recomputed')
    assert.ok((await page.locator('[data-forecast-history-to]').first().inputValue()).length > 8, 'to restored/recomputed')
    await page.waitForFunction(
      () => {
        const line = document.querySelector('[data-forecast-chart^="key:"] [data-forecast-series-history]')
        return line && (line.getAttribute('points') ?? '').trim().split(/\s+/).length === 3
      },
      undefined,
      { timeout: 20_000 },
    )
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 })
    await page.locator('[data-forecast-history-export]').click()
    const download = await downloadPromise
    const downloadPath = await download.path()
    assert.ok(downloadPath)
    const downloaded = (await readFile(downloadPath, 'utf8')).trim().split('\n').slice(1).map(parseCsvRow)
    assert.equal(downloaded.length, 3, 'restored 30d key filter exports matching CSV rows')
    assert.ok(downloaded.some((row) => row[atIdx] === oldAt), 'exported 30d CSV includes the 10-day sample')
    assert.ok(downloaded.every((row) => row[header.indexOf('scope_type')] === 'key'), 'exported CSV keeps restored budget scope')
    assert.ok((await page.locator('[data-forecast-preset-item="Renamed window"]').count()) === 1, 'renamed preset survives reload')
    assert.ok((await page.locator('[data-forecast-preset-item="Second window"]').count()) === 1, 'second preset survives reload')
    // R564: export presets to JSON and import them with schema/no-secret validation.
    const exportPromise = page.waitForEvent('download', { timeout: 15_000 })
    await page.locator('[data-forecast-preset-export]').click()
    const exportDownload = await exportPromise
    const exportPath = await exportDownload.path()
    assert.ok(exportPath)
    assert.equal(exportDownload.suggestedFilename(), 'mcp-aio-forecast-presets.json')
    const exportedPresets = JSON.parse(await readFile(exportPath, 'utf8')) as Json
    assert.equal(exportedPresets.schemaVersion, 1)
    assert.equal(exportedPresets.kind, 'mcp-aio.forecastHistoryPresets')
    assert.equal((exportedPresets.presets as Json[]).length, 2)
    assert.ok((exportedPresets.presets as Json[]).every((preset) => typeof preset.id === 'string' && preset.filter && typeof preset.filter === 'object'), 'backup export keeps IDs and filters')
    const filtersPromise = page.waitForEvent('download', { timeout: 15_000 })
    await page.locator('[data-forecast-preset-export-filters]').click()
    const filtersDownload = await filtersPromise
    const filtersPath = await filtersDownload.path()
    assert.ok(filtersPath)
    assert.equal(filtersDownload.suggestedFilename(), 'mcp-aio-forecast-preset-filters.json')
    const exportedFilters = JSON.parse(await readFile(filtersPath, 'utf8')) as Json
    assert.equal(exportedFilters.schemaVersion, 1)
    assert.equal(exportedFilters.kind, 'mcp-aio.forecastFilterPresets')
    assert.ok(Array.isArray(exportedFilters.filters) && exportedFilters.filters.length === 2, 'filters export has one entry per preset')
    assert.ok((exportedFilters.filters as Json[]).every((entry) => Object.keys(entry).sort().join(',') === 'filter,name' && !('id' in entry)), 'filters export keeps only name and filter')
    assert.ok(!JSON.stringify(exportedFilters).includes('secret') && !JSON.stringify(exportedFilters).includes('token'), 'filters export has no secret fields')
    assert.ok(!JSON.stringify(exportedPresets).includes('secret') && !JSON.stringify(exportedPresets).includes('token'), 'export has no secret fields')
    const importPath = join(workspace, 'import-presets.json')
    await writeFile(importPath, JSON.stringify({
      schemaVersion: 1,
      kind: 'mcp-aio.forecastHistoryPresets',
      presets: [{
        id: 'imported_1',
        name: 'Imported window',
        secret: 'SENSITIVE_SECRET',
        filter: { scopeType: 'group', scopeName: 'memory', from: '', to: '', preset: 'all', token: 'SENSITIVE_TOKEN' },
      }],
    }))
    await page.locator('[data-forecast-preset-import-input]').setInputFiles(importPath)
    await page.waitForFunction(
      () => document.querySelector('[data-forecast-preset-item="Imported window"]') !== null,
      undefined,
      { timeout: 10_000 },
    )
    const importedStored = await page.evaluate(() => window.localStorage.getItem('mcp-aio.forecastHistoryPresets.v1'))
    assert.ok(importedStored && importedStored.includes('Imported window') && importedStored.includes('"scopeType":"group"'), 'imported preset stored')
    assert.ok(importedStored && !importedStored.includes('SENSITIVE_SECRET') && !importedStored.includes('SENSITIVE_TOKEN') && !importedStored.includes('"secret"') && !importedStored.includes('"token"'), 'import drops unknown and secret-like fields')
    assert.equal(await page.locator('[data-forecast-preset-item="Renamed window"]').count(), 0, 'import replaces saved presets')
    const filtersImportPath = join(workspace, 'import-preset-filters.json')
    await writeFile(filtersImportPath, JSON.stringify({
      schemaVersion: 1,
      kind: 'mcp-aio.forecastFilterPresets',
      filters: [{ name: 'Filter only', id: 'ignored_id', filter: { scopeType: 'all', scopeName: '', from: '', to: '', preset: '7d', secret: 'SENSITIVE_FILTER_SECRET' } }],
    }))
    await page.locator('[data-forecast-preset-import-input]').setInputFiles(filtersImportPath)
    await page.waitForFunction(
      () => document.querySelector('[data-forecast-preset-item="Filter only"]') !== null,
      undefined,
      { timeout: 10_000 },
    )
    const filterStored = await page.evaluate(() => window.localStorage.getItem('mcp-aio.forecastHistoryPresets.v1'))
    const filterParsed = JSON.parse(filterStored ?? '[]') as Array<{ id?: string; name?: string; filter?: Json }>
    assert.equal(filterParsed.length, 1, 'filters-only import replaces saved presets')
    assert.ok(filterParsed[0]!.id && filterParsed[0]!.id !== 'ignored_id', 'filters-only import assigns a fresh local ID')
    assert.equal(filterParsed[0]!.filter?.preset, '7d')
    assert.ok(!JSON.stringify(filterParsed).includes('SENSITIVE_FILTER_SECRET'), 'filters-only import drops secret fields')
    const badKindPath = join(workspace, 'import-presets-kind.json')
    await writeFile(badKindPath, JSON.stringify({ schemaVersion: 1, kind: 'mcp-aio.unknown', presets: [] }))
    await page.locator('[data-forecast-preset-import-input]').setInputFiles(badKindPath)
    await page.locator('[data-forecast-preset-error]').first().waitFor({ state: 'visible', timeout: 10_000 })
    assert.equal(await page.locator('[data-forecast-preset-item="Filter only"]').count(), 1, 'unsupported kind leaves presets unchanged')
    const badVersionPath = join(workspace, 'import-presets-v99.json')
    await writeFile(badVersionPath, JSON.stringify({ schemaVersion: 99, kind: 'mcp-aio.forecastHistoryPresets', presets: [] }))
    await page.locator('[data-forecast-preset-import-input]').setInputFiles(badVersionPath)
    await page.locator('[data-forecast-preset-error]').first().waitFor({ state: 'visible', timeout: 10_000 })
    assert.equal(await page.locator('[data-forecast-preset-item="Filter only"]').count(), 1, 'unsupported schema version leaves presets unchanged')
    await page.locator('[data-forecast-preset-delete="Filter only"]').click()
    await page.waitForFunction(
      () => document.querySelectorAll('[data-forecast-preset-item]').length === 0,
      undefined,
      { timeout: 10_000 },
    )
    assert.equal(await page.evaluate(() => window.localStorage.getItem('mcp-aio.forecastHistoryPresets.v1')), null, 'deleting the last preset clears storage')
    // R561: reset button clears the saved filter and restores defaults across a reload.
    await page.locator('[data-forecast-history-reset]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-forecast-history-presets]')?.getAttribute('data-preset-active') === 'custom',
      undefined,
      { timeout: 10_000 },
    )
    assert.equal(await page.locator('[data-forecast-history-scope]').first().inputValue(), 'all')
    assert.equal(await page.locator('[data-forecast-history-scope-name]').first().inputValue(), '')
    assert.equal(await page.locator('[data-forecast-history-from]').first().inputValue(), '')
    assert.equal(await page.locator('[data-forecast-history-to]').first().inputValue(), '')
    const cleared = await page.evaluate(() => window.localStorage.getItem('mcp-aio.forecastHistoryFilter.v1'))
    assert.equal(cleared, null, 'reset button removes the stored filter')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await authenticateAndOpenCosts()
    assert.equal(await page.locator('[data-forecast-history-presets]').first().getAttribute('data-preset-active'), 'custom')
    assert.equal(await page.locator('[data-forecast-history-scope]').first().inputValue(), 'all')
    assert.equal(await page.evaluate(() => window.localStorage.getItem('mcp-aio.forecastHistoryFilter.v1')), null)
    console.log('PASS R560 forecast 30d/persistence: CSV 30d vs 7d and Chromium 30d preset + persisted filter + reset + saved presets rename/reorder/import/export across reload verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'TokenBudgetEditor.tsx'), 'utf8')
    assert.ok(source.includes("'30d'"))
    assert.ok(source.includes('FORECAST_FILTER_STORAGE_KEY'))
    assert.ok(source.includes('data-forecast-history-reset'))
    assert.ok(source.includes('FORECAST_PRESETS_STORAGE_KEY'))
    assert.ok(source.includes('data-forecast-preset-save'))
    assert.ok(source.includes('data-forecast-preset-rename'))
    assert.ok(source.includes('data-forecast-preset-up'))
    assert.ok(source.includes('FORECAST_PRESETS_SCHEMA_VERSION'))
    assert.ok(source.includes('data-forecast-preset-export'))
    assert.ok(source.includes('data-forecast-preset-export-filters'))
    assert.ok(source.includes('FORECAST_PRESET_FILTERS_FILE_KIND'))
    assert.ok(source.includes('data-forecast-preset-import'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R560 forecast 30d/persistence: CSV 30d vs 7d and UI source fallback (${reason}) verified`)
  }
} finally {
  if (browser) await browser.close().catch(() => undefined)
  await stopServer()
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}
