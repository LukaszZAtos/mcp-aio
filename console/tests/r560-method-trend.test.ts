/**
 * R560 per-method trend sparkline in the header panel and trend column in mode=methods CSV.
 *
 * Run from console/:
 *   npx tsx tests/r560-method-trend.test.ts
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
const home = await mkdtemp(join(tmpdir(), 'r560-trend-'))
const workspace = await mkdtemp(join(tmpdir(), 'r560-trend-ws-'))
const adminToken = 'r560-trend-admin'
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
  const mcp = async (options: { client: string; bodyMethod: string; headerMethod: string; name?: string }): Promise<number> => {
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

  assert.equal(await mcp({ client: 'good', bodyMethod: 'tools/list', headerMethod: 'tools/list' }), 200)
  assert.equal(await mcp({ client: 'bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  assert.equal(await mcp({ client: 'bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)

  // ---- 1. Metrics JSON includes per-method trend buckets ----
  const metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  const callRow = (metrics.byMethod as Json[]).find((row) => row.method === 'tools/call')
  const listRow = (metrics.byMethod as Json[]).find((row) => row.method === 'tools/list')
  assert.ok(Array.isArray(callRow?.trend), 'tools/call has a trend bucket array')
  assert.ok(Array.isArray(listRow?.trend), 'tools/list has a trend bucket array')
  assert.ok(callRow!.trend.length >= 1)
  const callTrend = callRow!.trend as Json[]
  assert.ok(callTrend.every((bucket) => typeof bucket.bucketStart === 'string' && typeof bucket.requests === 'number' && typeof bucket.mismatches === 'number'))
  assert.equal(callTrend.reduce((sum, bucket) => sum + Number(bucket.requests), 0), 2, 'tools/call trend sums two requests')
  assert.equal(callTrend.reduce((sum, bucket) => sum + Number(bucket.mismatches), 0), 2, 'tools/call trend sums two mismatches')
  assert.equal((listRow!.trend as Json[]).reduce((sum, bucket) => sum + Number(bucket.requests), 0), 1, 'tools/list trend sums one request')

  // ---- 2. Methods CSV has a trend column with valid JSON buckets ----
  const csvRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=methods`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(csvRes.status, 200)
  const csvText = await csvRes.text()
  const lines = csvText.trim().split('\n')
  const header = parseCsvRow(lines[0]!)
  assert.equal(header[header.length - 1], 'trend', 'methods CSV ends with trend column')
  const rows = lines.slice(1).map(parseCsvRow)
  const csvCall = rows.find((row) => row[header.indexOf('method')] === 'tools/call')
  assert.ok(csvCall, 'methods CSV has tools/call row')
  const csvTrend = JSON.parse(csvCall![header.indexOf('trend')]!) as Json[]
  assert.equal(csvTrend.length, callTrend.length, 'CSV trend bucket count matches API')
  assert.equal(csvTrend.reduce((sum, bucket) => sum + Number(bucket.requests), 0), 2)
  assert.equal(csvTrend.reduce((sum, bucket) => sum + Number(bucket.mismatches), 0), 2)
  assert.ok(lines[0].includes(',trend'))
  assert.ok(csvText.includes('"['), 'CSV trend JSON cell is quoted per RFC 4180')

  const futureFrom = encodeURIComponent(new Date(Date.now() + 3_600_000).toISOString())
  const filteredRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=methods&from=${futureFrom}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(filteredRes.status, 200)
  assert.equal((await filteredRes.text()).trim().split('\n').length, 1, 'empty time filter returns header with trend column')

  // ---- 3. UI sparkline per method ----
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
    const sparkline = page.locator('[data-method-trend="tools/call"]').first()
    await sparkline.waitFor({ state: 'attached', timeout: 20_000 })
    const buckets = await sparkline.locator('[data-method-trend-bucket]').evaluateAll((nodes) =>
      nodes.map((node) => ({
        bucket: node.getAttribute('data-method-trend-bucket'),
        requests: Number(node.getAttribute('data-requests')),
        mismatches: Number(node.getAttribute('data-mismatches')),
      })),
    )
    assert.ok(buckets.length >= 1)
    assert.equal(buckets.reduce((sum, bucket) => sum + bucket.requests, 0), 2, 'tools/call sparkline shows two requests')
    assert.equal(buckets.reduce((sum, bucket) => sum + bucket.mismatches, 0), 2, 'tools/call sparkline shows two mismatches')
    const listSparkline = page.locator('[data-method-trend="tools/list"]').first()
    assert.ok((await listSparkline.locator('[data-method-trend-bucket]').count()) >= 1, 'tools/list sparkline rendered')
    const headersText = await page.locator('[data-header-by-method] thead').innerText()
    assert.match(headersText, /Trend/, 'method table includes Trend column header')
    console.log('PASS R560 method trend: API trend buckets, CSV trend column JSON+RFC quoting, filtered header and Chromium sparkline verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'HeaderMismatchSettingsPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-method-trend'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R560 method trend: API/CSV and UI source fallback (${reason}) verified`)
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
