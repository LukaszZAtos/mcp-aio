/**
 * R558 per-method header metrics CSV time filter (RFC 4180 + formula protection) and UI date inputs.
 *
 * Run from console/:
 *   npx tsx tests/r558-header-methods-time-filter.test.ts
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
function toLocalInput(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r558-headers-'))
const workspace = await mkdtemp(join(tmpdir(), 'r558-headers-ws-'))
const adminToken = 'r558-headers-admin'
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

  const startedAt = Date.now() - 1000
  assert.equal(await mcp({ client: 'good', bodyMethod: 'tools/list', headerMethod: 'tools/list' }), 200)
  assert.equal(await mcp({ client: 'bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  assert.equal(await mcp({ client: 'bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  await mcp({ client: 'formula', bodyMethod: '=weird,method', headerMethod: '=weird,method' })
  const endedAt = Date.now() + 1000

  // ---- 1. Unfiltered methods CSV ----
  const allRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=methods`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(allRes.status, 200)
  const allCsv = await allRes.text()
  const allLines = allCsv.trim().split('\n')
  assert.equal(
    allLines[0],
    'method,requests,with_headers,headerless,mismatches,method_mismatches,name_mismatches,log_only_allowed,rejected,mismatch_rate_pct,last_seen_at,last_mismatch_at,trend',
  )
  const header = parseCsvRow(allLines[0]!)
  const cell = (row: string[], name: string): string => row[header.indexOf(name)] ?? ''
  const allRows = allLines.slice(1).map(parseCsvRow)
  const callRow = allRows.find((row) => cell(row, 'method') === 'tools/call')
  const listRow = allRows.find((row) => cell(row, 'method') === 'tools/list')
  assert.equal(cell(callRow!, 'requests'), '2')
  assert.equal(cell(callRow!, 'mismatches'), '2')
  assert.equal(cell(listRow!, 'requests'), '1')
  assert.equal(cell(listRow!, 'mismatches'), '0')
  const formulaRow = allRows.find((row) => cell(row, 'method').includes('weird'))
  assert.ok(formulaRow, 'formula-like method row recorded')
  assert.equal(cell(formulaRow!, 'method'), "'=weird,method", 'formula prefix + RFC 4180 quoting inside comma method')
  assert.ok(allCsv.includes(`"'=weird,method"`), 'raw CSV has quoted formula-protected method cell')

  // ---- 2. Time filter includes / excludes method rows ----
  const fromIso = new Date(startedAt).toISOString()
  const toIso = new Date(endedAt).toISOString()
  const inRangeRes = await fetch(
    `${base}/api/mcp/headers/metrics?format=csv&mode=methods&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  )
  assert.equal(inRangeRes.status, 200)
  const inRangeRows = (await inRangeRes.text()).trim().split('\n').slice(1).map(parseCsvRow)
  assert.equal(inRangeRows.length, allRows.length, 'window covering all requests returns all method rows')
  const inCall = inRangeRows.find((row) => cell(row, 'method') === 'tools/call')
  assert.equal(cell(inCall!, 'requests'), '2')

  const pastFrom = new Date(endedAt + 3_600_000).toISOString()
  const futureRes = await fetch(
    `${base}/api/mcp/headers/metrics?format=csv&mode=methods&from=${encodeURIComponent(pastFrom)}`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  )
  assert.equal(futureRes.status, 200)
  const futureCsv = await futureRes.text()
  assert.equal(futureCsv.trim().split('\n').length, 1, 'future from filter returns header only, no method rows')

  const earlyTo = new Date(startedAt - 3_600_000).toISOString()
  const earlyRes = await fetch(
    `${base}/api/mcp/headers/metrics?format=csv&mode=methods&to=${encodeURIComponent(earlyTo)}`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  )
  assert.equal(earlyRes.status, 200)
  assert.equal((await earlyRes.text()).trim().split('\n').length, 1, 'past to filter returns header only')

  const epochMsRes = await fetch(
    `${base}/api/mcp/headers/metrics?format=csv&mode=methods&from=${startedAt}&to=${endedAt}`,
    { headers: { Authorization: `Bearer ${adminToken}` } },
  )
  assert.equal(epochMsRes.status, 200)
  assert.equal((await epochMsRes.text()).trim().split('\n').length, allRows.length + 1, 'epoch ms bounds are accepted')

  for (const query of ['from=bad-time', `from=${encodeURIComponent(toIso)}&to=${encodeURIComponent(fromIso)}`, 'to=not-iso']) {
    const badRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=methods&${query}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(badRes.status, 400, query)
    assert.equal(((await badRes.json()) as Json).error, 'invalid-header-metrics-time-filter')
  }

  // ---- 3. UI time inputs drive the downloaded methods CSV ----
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
    const methodsRequests: string[] = []
    page.on('request', (req) => {
      if (req.url().includes('/api/mcp/headers/metrics?') && req.url().includes('mode=methods')) methodsRequests.push(req.url())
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
    const fromInput = page.locator('[data-header-methods-from]').first()
    await fromInput.waitFor({ state: 'attached', timeout: 20_000 })
    assert.ok((await page.locator('[data-header-methods-to]').count()) === 1, 'methods to input present')
    await fromInput.fill(toLocalInput(Date.now() + 3_600_000))
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 })
    await page.locator('[data-header-export-methods-csv]').first().click()
    const download = await downloadPromise
    assert.match(download.suggestedFilename(), /^mcp-header-methods-.*\.csv$/)
    const downloadPath = await download.path()
    assert.ok(downloadPath)
    const downloaded = await readFile(downloadPath, 'utf8')
    assert.equal(downloaded.trim().split('\n').length, 1, 'UI future from filter downloads header-only methods CSV')
    assert.ok(
      methodsRequests.some((url) => url.includes('from=') && url.includes('mode=methods')),
      'UI methods download passes from parameter',
    )
    await fromInput.fill(toLocalInput(Date.now() - 60_000))
    const downloadAll = page.waitForEvent('download', { timeout: 15_000 })
    await page.locator('[data-header-export-methods-csv]').first().click()
    const allDownload = await downloadAll
    const allPath = await allDownload.path()
    assert.ok(allPath)
    const allDownloaded = await readFile(allPath, 'utf8')
    assert.ok(allDownloaded.includes('tools/call,'), 'UI unfiltered methods download includes method rows')
    console.log('PASS R558 header methods time filter: CSV from/to filtering, validation, formula+RFC cells and Chromium inputs/download verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'HeaderMismatchSettingsPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-header-methods-from'))
    assert.ok(source.includes('data-header-methods-to'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R558 header methods time filter: CSV from/to filtering, validation, formula+RFC cells and UI source fallback (${reason}) verified`)
  }
  void api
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
