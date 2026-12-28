/**
 * R558 forecast history CSV time/scope filters and the matching Costs UI filter with export.
 *
 * Run from console/:
 *   npx tsx tests/r558-forecast-history-ui-filter.test.ts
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
function toLocalInput(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r558-forecast-'))
const workspace = await mkdtemp(join(tmpdir(), 'r558-forecast-ws-'))
const adminToken = 'r558-forecast-admin'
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
      AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS: '1000',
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
  const created = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r558-forecast-key', role: 'agent', scopes: ['mcp:call'] }),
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
        forecastThresholdPct: 10,
        groupLimits: { memory: { limitCalls: 20, forecastThresholdPct: 20 } },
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
            'io.modelcontextprotocol/clientInfo': { name: 'r558-forecast-test', version: '1.0.0' },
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

  // ---- 1. API CSV time + budget scope filters ----
  const allRes = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast-history`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(allRes.status, 200)
  const allCsv = await allRes.text()
  const allLines = allCsv.trim().split('\n')
  const header = parseCsvRow(allLines[0]!)
  const atIdx = header.indexOf('at')
  assert.ok(atIdx >= 0)
  const allRows = allLines.slice(1).map(parseCsvRow)
  assert.ok(allRows.length >= 4, 'two scopes with two samples each')
  const allTimes = allRows.map((row) => Date.parse(row[atIdx]!)).sort((a, b) => a - b)
  const firstAt = allTimes[0]!
  const lastAt = allTimes[allTimes.length - 1]!
  assert.ok(lastAt > firstAt, 'samples are separated in time')
  const midMs = Math.floor((firstAt + lastAt) / 2)

  const fromMidRes = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast-history&from=${encodeURIComponent(new Date(midMs).toISOString())}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(fromMidRes.status, 200)
  const fromMidLines = (await fromMidRes.text()).trim().split('\n')
  const fromMidRows = fromMidLines.slice(1).map(parseCsvRow)
  assert.ok(fromMidRows.length > 0 && fromMidRows.length < allRows.length, 'from filter returns only later samples')
  assert.ok(fromMidRows.every((row) => Date.parse(row[atIdx]!) >= midMs), 'all rows are at or after from')

  const toFirstRes = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast-history&to=${encodeURIComponent(new Date(firstAt).toISOString())}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const toFirstRows = (await toFirstRes.text()).trim().split('\n').slice(1).map(parseCsvRow)
  assert.ok(toFirstRows.length > 0 && toFirstRows.every((row) => Date.parse(row[atIdx]!) <= firstAt), 'to filter keeps first sample only')

  const scopeRes = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast-history&scopeType=group&scopeName=memory`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const scopeRows = (await scopeRes.text()).trim().split('\n').slice(1).map(parseCsvRow)
  const scopeIdx = header.indexOf('scope_type')
  const scopeNameIdx = header.indexOf('scope_name')
  assert.ok(scopeRows.length > 0)
  assert.ok(scopeRows.every((row) => row[scopeIdx] === 'group' && row[scopeNameIdx] === 'memory'), 'budget scope filter matches scopeType/scopeName')

  const bothRes = await fetch(
    `${base}/api/token-budgets?format=csv&mode=forecast-history&scopeType=group&scopeName=memory&from=${encodeURIComponent(new Date(midMs).toISOString())}`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  )
  const bothRows = (await bothRes.text()).trim().split('\n').slice(1).map(parseCsvRow)
  assert.equal(bothRows.length, 1, 'time + budget scope filters combine')
  assert.equal(bothRows[0]![scopeIdx], 'group')
  assert.ok(Date.parse(bothRows[0]![atIdx]!) >= midMs)

  for (const query of ['from=not-a-time', `from=${encodeURIComponent(new Date(lastAt + 60_000).toISOString())}&to=${encodeURIComponent(new Date(firstAt - 60_000).toISOString())}`]) {
    const bad = await fetch(`${base}/api/token-budgets?format=csv&mode=forecast-history&${query}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(bad.status, 400, query)
    assert.equal(((await bad.json()) as Json).error, 'invalid-budget-history-time-filter')
  }

  // ---- 2. UI filter + matching CSV download ----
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
    const forecastRequests: string[] = []
    page.on('request', (req) => {
      if (req.url().includes('/api/token-budgets?') && req.url().includes('mode=forecast-history')) forecastRequests.push(req.url())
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

    const filter = page.locator('[data-forecast-history-filter]').first()
    await filter.waitFor({ state: 'attached', timeout: 20_000 })
    assert.equal(await page.locator('[data-forecast-chart^="key:"]').count(), 1, 'key scope chart shown by default')
    assert.equal(await page.locator('[data-forecast-chart="group:memory"]').count(), 1, 'group scope chart shown by default')

    const scopeSelect = page.locator('[data-forecast-history-scope]').first()
    await scopeSelect.selectOption('group')
    await page.waitForFunction(() => document.querySelectorAll('[data-forecast-chart^="key:"]').length === 0)
    assert.equal(await page.locator('[data-forecast-chart="group:memory"]').count(), 1, 'group budget scope keeps group chart only')

    const scopeNameInput = page.locator('[data-forecast-history-scope-name]').first()
    await scopeNameInput.fill('missing-scope')
    await page.locator('[data-forecast-history-empty]').first().waitFor({ state: 'attached', timeout: 10_000 })
    await scopeNameInput.fill('memory')

    const fromInput = page.locator('[data-forecast-history-from]').first()
    const toInput = page.locator('[data-forecast-history-to]').first()
    const futureLocal = toLocalInput(Date.now() + 3_600_000)
    await fromInput.fill(futureLocal)
    await page.locator('[data-forecast-history-empty]').first().waitFor({ state: 'attached', timeout: 10_000 })
    await fromInput.fill(toLocalInput(Date.now() - 120_000))
    await toInput.fill(toLocalInput(Date.now() + 120_000))
    await page.locator('[data-forecast-chart="group:memory"]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const historyPoints = await page.locator('[data-forecast-chart="group:memory"] [data-forecast-series-history]').first().getAttribute('points')
    assert.ok(historyPoints && historyPoints.trim().split(/\s+/).length >= 2, 'filtered chart keeps history series points')

    const exportButton = page.locator('[data-forecast-history-export]').first()
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 })
    await exportButton.click()
    const download = await downloadPromise
    assert.match(download.suggestedFilename(), /^token-budget-forecast-history-.*\.csv$/)
    const downloadPath = await download.path()
    assert.ok(downloadPath)
    const downloaded = await readFile(downloadPath, 'utf8')
    const downloadedLines = downloaded.trim().split('\n')
    const downloadedHeader = parseCsvRow(downloadedLines[0]!)
    assert.equal(downloadedHeader[0], 'token_id')
    assert.ok(downloadedHeader.includes('forecast_status'))
    const downloadedRows = downloadedLines.slice(1).map(parseCsvRow)
    assert.ok(downloadedRows.length >= 1)
    const dlScopeType = downloadedHeader.indexOf('scope_type')
    const dlScopeName = downloadedHeader.indexOf('scope_name')
    const dlAt = downloadedHeader.indexOf('at')
    assert.ok(downloadedRows.every((row) => row[dlScopeType] === 'group' && row[dlScopeName] === 'memory'), 'UI export uses the same budget scope filter as the view')
    assert.ok(downloadedRows.every((row) => Date.parse(row[dlAt]!) >= Date.now() - 180_000), 'UI export uses the same time range as the view')
    assert.ok(
      forecastRequests.some((url) => url.includes('scopeType=group') && url.includes('scopeName=memory') && url.includes('from=') && url.includes('to=')),
      'UI download calls forecast-history CSV with scope and time parameters',
    )
    console.log('PASS R558 forecast history filter: CSV time+scope filters, validation, matching UI filter and filtered CSV download verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'TokenBudgetEditor.tsx'), 'utf8')
    assert.ok(source.includes('data-forecast-history-scope'))
    assert.ok(source.includes('data-forecast-history-export'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R558 forecast history filter: CSV time+scope filters, validation and UI source fallback (${reason}) verified`)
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
