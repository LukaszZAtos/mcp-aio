/**
 * R557 headers: new-client discrepancy threshold (default 3, 1..1000), histogram range selection
 * and per-method CSV export (mode=methods).
 *
 * Run from console/:
 *   npx tsx tests/r557-headers-new-client-threshold-histogram-range-methods-csv.test.ts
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

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r557-headers-'))
const workspace = await mkdtemp(join(tmpdir(), 'r557-headers-ws-'))
const adminToken = 'r557-headers-admin'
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
  }): Promise<number> => {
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
    await res.text()
    return res.status
  }

  // ---- 1. Config validation and default threshold 3 ----
  const config0 = await api<Json>('/api/mcp/headers/config')
  assert.equal(config0.status, 200)
  assert.equal(config0.body.newClientDiscrepancyThreshold, 3, 'default threshold is 3')
  for (const bad of [0, 1001, -1, 1.5, 'abc', null]) {
    const res = await api<Json>('/api/mcp/headers/config', {
      method: 'PUT',
      body: JSON.stringify({ newClientDiscrepancyThreshold: bad }),
    })
    assert.equal(res.status, 400, `value ${String(bad)} rejected`)
    assert.equal(res.body.error, 'invalid-new-client-discrepancy-threshold')
  }
  const metrics0 = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics0.newClientDiscrepancyThreshold, 3)
  assert.equal(metrics0.trendRangeMinutes, 60)
  assert.deepEqual(metrics0.clientAlerts, [])

  // Default threshold 3 blocks the alert at one mismatch.
  assert.equal(await mcp({ client: 'default-client', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  let metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal((metrics.clientAlerts as Json[]).length, 0, 'one mismatch does not alert under default threshold 3')
  const defaultRow1 = (metrics.clients as Json[]).find((row) => row.client === 'default-client')
  assert.equal(defaultRow1?.mismatches, 1)
  assert.equal(await mcp({ client: 'default-client', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal((metrics.clientAlerts as Json[]).length, 0, 'two mismatches still below threshold 3')
  const defaultRow2 = (metrics.clients as Json[]).find((row) => row.client === 'default-client')
  assert.equal(defaultRow2?.mismatches, 2)
  assert.equal(await mcp({ client: 'default-client', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal((metrics.clientAlerts as Json[]).length, 1, 'third mismatch reaches threshold 3 and alerts')
  assert.equal(metrics.clientAlerts[0]?.client, 'default-client')
  assert.equal(metrics.clientAlerts[0]?.mismatches, 3)
  assert.equal(metrics.clientAlerts[0]?.threshold, 3)
  assert.deepEqual(metrics.alertedClients, ['default-client'])
  assert.equal(await mcp({ client: 'default-client', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal((metrics.clientAlerts as Json[]).length, 1, 'fourth mismatch keeps a single alert for the client')
  const defaultRow4 = (metrics.clients as Json[]).find((row) => row.client === 'default-client')
  assert.equal(defaultRow4?.mismatches, 4)
  assert.ok((metrics.alertedClients as string[]).includes('default-client'))

  // ---- 2. Configured threshold 2 alerts at second mismatch, not first ----
  const cfg2 = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ newClientDiscrepancyThreshold: 2 }),
  })
  assert.equal(cfg2.status, 200, JSON.stringify(cfg2.body))
  assert.equal(cfg2.body.newClientDiscrepancyThreshold, 2)
  const auditThreshold = await api<Json>('/api/config-audit?limit=40&category=flag&target=mcp-headers.new-client-discrepancy-threshold')
  assert.ok((auditThreshold.body.entries as Json[]).some((entry) => entry.after?.newClientDiscrepancyThreshold === 2))
  assert.equal(await mcp({ client: 'two-client', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal((metrics.clientAlerts as Json[]).length, 1, 'first mismatch does not alert at threshold 2')
  assert.equal((metrics.clients as Json[]).find((row) => row.client === 'two-client')?.mismatches, 1)
  assert.equal(await mcp({ client: 'two-client', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal((metrics.clientAlerts as Json[]).length, 2, 'second mismatch alerts at threshold 2')
  const twoAlert = (metrics.clientAlerts as Json[]).find((alert) => alert.client === 'two-client')
  assert.equal(twoAlert?.mismatches, 2)
  assert.equal(twoAlert?.threshold, 2)
  assert.equal(await mcp({ client: 'two-client', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal((metrics.clientAlerts as Json[]).length, 2, 'further mismatches keep one alert per client')

  // Matching request and a formula-like method name for the methods CSV.
  assert.equal(await mcp({ client: 'client-good', bodyMethod: 'tools/list', headerMethod: 'tools/list' }), 200)
  await mcp({ client: 'proto-client', bodyMethod: '=proto', headerMethod: '=proto' })

  // ---- 3. Histogram range selection and validation ----
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  const totalRequests = Number(metrics.requests)
  const totalMismatches = Number(metrics.mismatches)
  const protoRecorded = (metrics.byMethod as Json[]).some((row) => row.method === '=proto')
  assert.equal(totalRequests, protoRecorded ? 9 : 8, 'all requests counted, including formula-like method when recorded')
  assert.equal(totalMismatches, 7)
  const trend60 = metrics.trend as Json[]
  const trend60Requests = trend60.reduce((sum, bucket) => sum + Number(bucket.requests), 0)
  assert.equal(trend60Requests, totalRequests, 'default 60-minute trend covers all requests')

  const metrics15 = (await api<Json>('/api/mcp/headers/metrics?trendMinutes=15')).body
  assert.equal(metrics15.trendRangeMinutes, 15, 'trendMinutes=15 changes the histogram range')
  assert.equal(Number(metrics15.requests), totalRequests)
  assert.equal(
    (metrics15.trend as Json[]).reduce((sum, bucket) => sum + Number(bucket.requests), 0),
    totalRequests,
    '15-minute trend covers current requests',
  )
  const metrics240 = (await api<Json>('/api/mcp/headers/metrics?trendMinutes=240')).body
  assert.equal(metrics240.trendRangeMinutes, 240, 'trendMinutes=240 changes the histogram range')
  assert.equal(
    (metrics240.trend as Json[]).reduce((sum, bucket) => sum + Number(bucket.requests), 0),
    totalRequests,
    '240-minute trend covers current requests',
  )
  for (const bad of ['0', '1441', 'abc', '-5']) {
    const res = await api<Json>(`/api/mcp/headers/metrics?trendMinutes=${bad}`)
    assert.equal(res.status, 400, `trendMinutes=${bad} rejected`)
    assert.equal(res.body.error, 'invalid-header-trend-minutes')
  }

  // ---- 4. Per-method CSV export (mode=methods) ----
  const methodsRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=methods`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(methodsRes.status, 200)
  assert.ok(String(methodsRes.headers.get('content-type')).includes('text/csv'))
  assert.match(
    String(methodsRes.headers.get('content-disposition')),
    /attachment; filename="mcp-header-methods-\d{4}-\d{2}-\d{2}\.csv"/,
  )
  const methodsCsv = await methodsRes.text()
  const methodLines = methodsCsv.trim().split('\n')
  assert.equal(
    methodLines[0],
    'method,requests,with_headers,headerless,mismatches,method_mismatches,name_mismatches,log_only_allowed,rejected,mismatch_rate_pct,last_seen_at,last_mismatch_at,trend',
  )
  const methodHeader = parseCsvRow(methodLines[0]!)
  const methodRows = methodLines.slice(1).map(parseCsvRow)
  const cell = (row: string[], name: string): string => row[methodHeader.indexOf(name)] ?? ''
  const callRow = methodRows.find((row) => cell(row, 'method') === 'tools/call')
  const listRow = methodRows.find((row) => cell(row, 'method') === 'tools/list')
  assert.ok(callRow, 'methods CSV has a tools/call row')
  assert.ok(listRow, 'methods CSV has a tools/list row')
  assert.equal(cell(callRow!, 'requests'), '7')
  assert.equal(cell(callRow!, 'mismatches'), '7')
  assert.equal(cell(listRow!, 'requests'), '1')
  assert.equal(cell(listRow!, 'mismatches'), '0')
  assert.ok(methodRows.every((row) => !cell(row, 'method').startsWith('scope')), 'methods CSV has only data rows after header')
  const formulaRow = methodRows.find((row) => cell(row, 'method').includes('proto'))
  if (formulaRow) {
    assert.equal(cell(formulaRow, 'method'), "'=proto", 'formula-like method cell is prefixed with apostrophe')
    assert.ok(methodsCsv.includes("'=proto"), 'raw methods CSV has formula protection')
  }
  const aliasRes = await fetch(`${base}/api/mcp/headers/metrics?mode=methods`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(aliasRes.status, 200)
  assert.ok((await aliasRes.text()).startsWith('method,requests,'), 'mode=methods alone returns CSV')
  const badMode = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=wrong`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(badMode.status, 400)
  assert.equal(((await badMode.json()) as Json).error, 'invalid-header-metrics-mode')
  const methodsAudit = await api<Json>('/api/config-audit?limit=40&category=flag&target=mcp-headers.new-client-discrepancy-threshold')
  assert.ok((methodsAudit.body.entries as Json[]).some((entry) => entry.after?.newClientDiscrepancyThreshold === 2))

  // ---- 5. UI: histogram range select, new-client threshold save and methods CSV download ----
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
    const metricsRequests: string[] = []
    page.on('request', (req) => {
      if (req.url().includes('/api/mcp/headers/metrics')) metricsRequests.push(req.url())
    })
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

    const rangeSelect = page.locator('[data-header-histogram-range]').first()
    await rangeSelect.waitFor({ state: 'attached', timeout: 20_000 })
    assert.equal(await rangeSelect.inputValue(), '60', 'histogram range select defaults to 60 minutes')
    const rangeOptions = await rangeSelect.locator('option').evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value))
    assert.deepEqual(rangeOptions, ['15', '60', '240'])
    const range15Response = page.waitForResponse(
      (response) => response.url().includes('/api/mcp/headers/metrics') && response.url().includes('trendMinutes=15'),
    )
    await rangeSelect.selectOption('15')
    const range15 = await range15Response
    assert.equal(range15.ok(), true, 'histogram range 15 metrics response is HTTP 2xx')
    assert.ok(metricsRequests.some((url) => url.includes('trendMinutes=15')), 'histogram range 15 refetches metrics with trendMinutes=15')
    const range240Response = page.waitForResponse(
      (response) => response.url().includes('/api/mcp/headers/metrics') && response.url().includes('trendMinutes=240'),
    )
    await rangeSelect.selectOption('240')
    const range240 = await range240Response
    assert.equal(range240.ok(), true, 'histogram range 240 metrics response is HTTP 2xx')
    assert.ok(metricsRequests.some((url) => url.includes('trendMinutes=240')), 'histogram range 240 refetches metrics with trendMinutes=240')
    await page.locator('[data-header-trend-histogram] [data-histogram-bar]').first().waitFor({ state: 'attached', timeout: 20_000 })
    assert.equal(await page.locator('[data-header-trend-histogram] [data-histogram-bar]').count() > 0, true, 'histogram still renders bars for selected range')

    const thresholdInput = page.locator('[data-header-new-client-threshold]').first()
    await thresholdInput.waitFor({ state: 'attached', timeout: 20_000 })
    assert.equal(await thresholdInput.inputValue(), '2', 'new-client threshold field loads configured value')
    await thresholdInput.fill('5')
    const thresholdSaveResponse = page.waitForResponse(
      (response) => response.url().includes('/api/mcp/headers/config') && response.request().method() === 'PUT' && response.ok(),
    )
    await page.locator('[data-header-new-client-threshold-save]').first().click()
    const thresholdSave = await thresholdSaveResponse
    const savedConfig = (await thresholdSave.json()) as Json
    assert.equal(Number(savedConfig.newClientDiscrepancyThreshold), 5, 'UI save response carries the new-client threshold')
    assert.equal(
      Number((await api<Json>('/api/mcp/headers/config')).body.newClientDiscrepancyThreshold),
      5,
      'UI saves the new-client threshold',
    )

    const methodsButton = page.locator('[data-header-export-methods-csv]').first()
    await methodsButton.waitFor({ state: 'attached', timeout: 20_000 })
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 })
    await methodsButton.click()
    const download = await downloadPromise
    assert.match(download.suggestedFilename(), /^mcp-header-methods-.*\.csv$/)
    const downloadPath = await download.path()
    assert.ok(downloadPath)
    const downloaded = await readFile(downloadPath, 'utf8')
    assert.ok(downloaded.startsWith('method,requests,with_headers,'), 'downloaded methods CSV has the method header')
    assert.ok(downloaded.includes('tools/call,'), 'downloaded methods CSV has tools/call data')
    console.log(
      'PASS R557 headers threshold/histogram/methods-CSV: default 3 blocks one-mismatch alert, threshold 2 alerts at second mismatch, range select refetches, per-method CSV valid and Chromium panel verified',
    )
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'HeaderMismatchSettingsPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-header-histogram-range'))
    assert.ok(source.includes('data-header-new-client-threshold'))
    assert.ok(source.includes('data-header-export-methods-csv'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(
      `PASS R557 headers threshold/histogram/methods-CSV: default 3 blocks one-mismatch alert, threshold 2 alerts at second mismatch, range select refetches, per-method CSV valid and UI source fallback (${reason})`,
    )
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
