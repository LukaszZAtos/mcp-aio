/**
 * R556 header compatibility: new mismatching client alert once, histogram data, compliance CSV.
 *
 * Run from console/:
 *   npx tsx tests/r556-headers-new-client-histogram-csv.test.ts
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

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r556-headers-'))
const workspace = await mkdtemp(join(tmpdir(), 'r556-headers-ws-'))
const adminToken = 'r556-headers-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
let serverOutput = ''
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
  server.stdout?.on('data', (chunk: Buffer) => {
    serverOutput += chunk.toString('utf8')
  })
  server.stderr?.on('data', (chunk: Buffer) => {
    serverOutput += chunk.toString('utf8')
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

  // Matching request creates no alert.
  assert.equal(await mcp({ client: 'client-good', bodyMethod: 'tools/list', headerMethod: 'tools/list' }), 200)
  let metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.deepEqual(metrics.clientAlerts, [])
  assert.deepEqual(metrics.alertedClients, [])
  // R557 default threshold is 3 mismatches; set 1 here to exercise the single-mismatch alert path.
  assert.equal(
    (await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ newClientDiscrepancyThreshold: 1 }) })).status,
    200,
  )

  // First mismatch from a new client: alert once, log once, dedupe repeated mismatches.
  assert.equal(await mcp({ client: 'new-bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  assert.equal(await mcp({ client: 'new-bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.clientAlerts.length, 1, 'new client alert fires once')
  assert.equal(metrics.clientAlerts[0]?.client, 'new-bad')
  assert.equal(metrics.clientAlerts[0]?.method, 'tools/call')
  assert.equal(metrics.clientAlerts[0]?.tool, 'memory_list')
  assert.ok(metrics.clientAlerts[0]?.at)
  assert.deepEqual(metrics.alertedClients, ['new-bad'])
  const newBadRow = (metrics.clients as Json[]).find((client) => client.client === 'new-bad')
  assert.equal(newBadRow?.requests, 2)
  assert.equal(newBadRow?.mismatches, 2)
  await new Promise((resolve) => setTimeout(resolve, 100))
  assert.equal(
    (serverOutput.match(/new client alert client=new-bad /g) ?? []).length,
    1,
    'new client alert log line appears once',
  )

  // Another mismatching client alerts separately; formula-like client name is protected in CSV.
  assert.equal(await mcp({ client: '=formula-bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  assert.equal(await mcp({ client: 'new-bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.clientAlerts.length, 2)
  assert.deepEqual((metrics.clientAlerts as Json[]).map((alert) => alert.client).sort(), ['=formula-bad', 'new-bad'])
  assert.equal(metrics.alertedClients.length, 2)
  assert.equal(
    (serverOutput.match(/new client alert client=new-bad /g) ?? []).length,
    1,
    'dedupe keeps one log line for repeated new-bad mismatch',
  )
  assert.equal(
    (serverOutput.match(/new client alert client==formula-bad /g) ?? []).length,
    1,
    'second client logs one alert line',
  )

  // Breakdown and trend histogram data are consistent with requests.
  assert.equal(metrics.requests, 5)
  assert.equal(metrics.mismatches, 4)
  assert.equal(metrics.alert.active, true)
  const callMethod = (metrics.byMethod as Json[]).find((row) => row.method === 'tools/call')
  const listMethod = (metrics.byMethod as Json[]).find((row) => row.method === 'tools/list')
  assert.equal(callMethod?.requests, 4)
  assert.equal(callMethod?.mismatches, 4)
  assert.equal(listMethod?.requests, 1)
  assert.equal(listMethod?.mismatches, 0)
  const toolRow = (metrics.byTool as Json[]).find((row) => row.tool === 'memory_list')
  assert.equal(toolRow?.requests, 4)
  assert.equal(toolRow?.mismatches, 4)
  const trend = metrics.trend as Json[]
  assert.ok(trend.length >= 1)
  let trendRequests = 0
  let trendMismatches = 0
  for (const bucket of trend) {
    assert.ok(bucket.requests >= bucket.mismatches, 'bucket mismatches never exceed requests')
    assert.ok(bucket.mismatches >= 0)
    trendRequests += Number(bucket.requests)
    trendMismatches += Number(bucket.mismatches)
  }
  assert.equal(trendRequests, metrics.requests, 'trend buckets sum all requests')
  assert.equal(trendMismatches, metrics.mismatches, 'trend buckets sum all mismatches')

  // Compliance CSV: header, summary/method/client rows, RFC4180/formula protection, invalid mode.
  const csvRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=compliance`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(csvRes.status, 200)
  assert.ok(String(csvRes.headers.get('content-type')).includes('text/csv'))
  assert.match(String(csvRes.headers.get('content-disposition')), /attachment; filename="mcp-header-compliance-\d{4}-\d{2}-\d{2}\.csv"/)
  const csvText = await csvRes.text()
  const lines = csvText.trim().split('\n')
  const header = parseCsvRow(lines[0]!)
  assert.equal(
    lines[0],
    'scope,key,requests,with_headers,headerless,mismatches,method_mismatches,name_mismatches,log_only_allowed,rejected,mismatch_rate_pct,alert_threshold_pct,alert_active,suggestion,last_seen_at,last_mismatch_at',
  )
  const rows = lines.slice(1).map(parseCsvRow)
  const getCell = (row: string[], name: string): string => row[header.indexOf(name)] ?? ''
  const summaryRow = rows.find((row) => getCell(row, 'scope') === 'summary' && getCell(row, 'key') === 'all')
  assert.ok(summaryRow, 'summary row present')
  assert.equal(getCell(summaryRow!, 'requests'), '5')
  assert.equal(getCell(summaryRow!, 'mismatches'), '4')
  assert.equal(getCell(summaryRow!, 'alert_active'), 'true')
  assert.equal(getCell(summaryRow!, 'suggestion'), 'log-only')
  assert.ok(Number(getCell(summaryRow!, 'mismatch_rate_pct')) > 0)
  const methodCsvRow = rows.find((row) => getCell(row, 'scope') === 'method' && getCell(row, 'key') === 'tools/call')
  assert.ok(methodCsvRow, 'method row present')
  assert.equal(getCell(methodCsvRow!, 'requests'), '4')
  assert.equal(getCell(methodCsvRow!, 'mismatches'), '4')
  const clientCsvRow = rows.find((row) => getCell(row, 'scope') === 'client' && getCell(row, 'key').includes('=formula-bad'))
  assert.ok(clientCsvRow, 'formula-like client row present')
  assert.equal(getCell(clientCsvRow!, 'key'), "'=formula-bad", 'formula-like client cell prefixed with apostrophe')
  assert.ok(csvText.includes("'=formula-bad"), 'raw CSV has formula protection')
  const badModeRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=wrong`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(badModeRes.status, 400)
  assert.equal(((await badModeRes.json()) as Json).error, 'invalid-header-metrics-mode')
  const complianceAlias = await fetch(`${base}/api/mcp/headers/metrics?mode=compliance`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(complianceAlias.status, 200)
  assert.ok(String(complianceAlias.headers.get('content-type')).includes('text/csv'))

  // ---- Real Chromium UI: histogram matches API trend, export downloads CSV ----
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

    const histogram = page.locator('[data-header-trend-histogram]').first()
    await histogram.waitFor({ state: 'attached', timeout: 20_000 })
    const latestMetrics = (await api<Json>('/api/mcp/headers/metrics')).body
    const expectedBuckets = (latestMetrics.trend as Json[]).slice(-12)
    const bars = await page
      .locator('[data-header-trend-histogram] [data-histogram-bar]')
      .evaluateAll((nodes) =>
        nodes.map((node) => ({
          bucket: node.getAttribute('data-histogram-bar'),
          requests: Number(node.getAttribute('data-requests')),
          mismatches: Number(node.getAttribute('data-mismatches')),
        })),
      )
    assert.equal(bars.length, expectedBuckets.length, 'histogram bar count matches trend buckets')
    assert.deepEqual(
      bars.map((bar) => ({ bucket: bar.bucket, requests: bar.requests, mismatches: bar.mismatches })),
      expectedBuckets.map((bucket) => ({
        bucket: bucket.bucketStart,
        requests: bucket.requests,
        mismatches: bucket.mismatches,
      })),
      'histogram bar data matches API trend buckets',
    )
    const exportButton = page.locator('[data-header-export-csv]').first()
    await exportButton.waitFor({ state: 'attached', timeout: 20_000 })
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 })
    await exportButton.click()
    const download = await downloadPromise
    assert.match(download.suggestedFilename(), /^mcp-header-compliance-.*\.csv$/)
    const downloadPath = await download.path()
    assert.ok(downloadPath)
    const downloaded = await readFile(downloadPath, 'utf8')
    assert.ok(downloaded.startsWith('scope,key,requests,'), 'downloaded compliance CSV has header')
    assert.ok(downloaded.includes('summary,all,'), 'downloaded compliance CSV has summary row')
    console.log('PASS R556 headers new-client/histogram/CSV: new client alert once with log, histogram data matches trend, compliance CSV valid and Chromium panel verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'HeaderMismatchSettingsPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-header-trend-histogram'))
    assert.ok(source.includes('data-header-export-csv'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R556 headers new-client/histogram/CSV: new client alert once with log, histogram data matches trend, compliance CSV valid and UI source fallback (${reason})`)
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
