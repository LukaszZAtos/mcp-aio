/**
 * R553 SEP-2243 header mismatch settings panel and audited API regression suite.
 *
 * Covers:
 * - default mode is error and mismatched headers return HTTP 400 HEADER_MISMATCH;
 * - server validation returns a clear 400 for an invalid mode;
 * - PUT log-only changes effective runtime behavior and writes config audit
 *   before/after; switching back to error restores the 400;
 * - real Chromium UI panel test when Chromium and built client are available,
 *   with explicit source fallback otherwise.
 *
 * Run from console/:
 *   npx tsx tests/r553-headers-panel.test.ts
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
const home = await mkdtemp(join(tmpdir(), 'r553-headers-'))
const workspace = await mkdtemp(join(tmpdir(), 'r553-headers-ws-'))
const adminToken = 'r553-headers-admin'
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
      MCP_HEADER_MISMATCH_MODE: '',
      AGENT_ENV_MCP_HEADER_MISMATCH_MODE: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const deadline = Date.now() + 60_000
  let up = false
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) {
        up = true
        break
      }
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
    })
    return { status: res.status, body: (await res.json()) as T }
  }

  async function mismatchRequest(): Promise<{ status: number; payload: Json }> {
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${adminToken}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r553-headers-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    return { status: res.status, payload: payloadOf(res.headers.get('content-type') ?? '', text) as Json }
  }

  // ---- 1. Default error, validation error and audited mode change ----
  const initial = await api<Json>('/api/mcp/headers/config')
  assert.equal(initial.status, 200)
  assert.equal(initial.body.mode, 'error')
  assert.equal(initial.body.effectiveMode, 'error')
  assert.equal(initial.body.envOverride, null)
  const invalid = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ mode: 'warn' }),
  })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.error, 'invalid-header-mismatch-mode')
  assert.match(String(invalid.body.message), /error.*log-only/)
  const before = await mismatchRequest()
  assert.equal(before.status, 400, 'default mismatch stays 400')
  assert.equal(before.payload.error?.code, -32020)
  assert.equal(before.payload.error?.data?.code, 'HEADER_MISMATCH')

  const toLogOnly = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ mode: 'log-only' }),
  })
  assert.equal(toLogOnly.status, 200)
  assert.equal(toLogOnly.body.mode, 'log-only')
  assert.equal(toLogOnly.body.effectiveMode, 'log-only')
  const afterLogOnly = await mismatchRequest()
  assert.equal(afterLogOnly.status, 200, `log-only stored mode allows mismatch: ${JSON.stringify(afterLogOnly.payload)}`)
  assert.equal(afterLogOnly.payload.error, undefined)

  let audit = await api<Json>('/api/config-audit?limit=30&target=mcp-headers.mode')
  let rows = audit.body.entries as Json[]
  assert.equal(rows.length >= 1, true, 'mode change audited')
  assert.equal(rows[0].category, 'flag')
  assert.equal(rows[0].before?.mode, 'error')
  assert.equal(rows[0].after?.mode, 'log-only')

  const backToError = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ mode: 'error' }),
  })
  assert.equal(backToError.status, 200)
  assert.equal(backToError.body.effectiveMode, 'error')
  const afterError = await mismatchRequest()
  assert.equal(afterError.status, 400, 'switching back to error restores 400')
  assert.equal(afterError.payload.error?.code, -32020)
  audit = await api<Json>('/api/config-audit?limit=30&target=mcp-headers.mode')
  rows = audit.body.entries as Json[]
  assert.ok(rows.length >= 2)
  assert.equal(rows[0].before?.mode, 'log-only')
  assert.equal(rows[0].after?.mode, 'error')

  // ---- 2. Real Chromium UI panel when available ----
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
    if ((await approvalsNav.count()) > 0) {
      await approvalsNav.evaluate((element) => (element as HTMLElement).click())
    } else {
      await page.goto(`${base}/?lang=en&view=approvals`, { waitUntil: 'domcontentloaded' })
    }
    const panel = page.locator('[data-header-mismatch-panel]').first()
    await panel.waitFor({ state: 'visible', timeout: 20_000 })
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-header-mismatch-effective]')
      return el?.getAttribute('data-header-mismatch-effective') === 'error'
    })
    await page.locator('[data-header-mismatch-mode="log-only"]').first().click()
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-header-mismatch-effective]')
      return el?.getAttribute('data-header-mismatch-effective') === 'log-only'
    })
    const feedback = await page.locator('[data-header-mismatch-feedback]').first().innerText()
    assert.ok(feedback.toLowerCase().includes('log-only'), `panel feedback names saved mode: ${feedback}`)
    const afterUi = await api<Json>('/api/mcp/headers/config')
    assert.equal(afterUi.body.mode, 'log-only', 'panel change persisted through API')
    audit = await api<Json>('/api/config-audit?limit=30&target=mcp-headers.mode')
    rows = audit.body.entries as Json[]
    assert.equal(rows[0].after?.mode, 'log-only', 'panel change audited')
    await page.locator('[data-header-mismatch-mode="error"]').first().click()
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-header-mismatch-effective]')
      return el?.getAttribute('data-header-mismatch-effective') === 'error'
    })
    console.log('PASS R553 headers panel: API validation/default/audit and Chromium panel switch error<->log-only with persistence')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'HeaderMismatchSettingsPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-header-mismatch-mode="error"'))
    assert.ok(source.includes('data-header-mismatch-mode="log-only"'))
    assert.ok(source.includes('/api/mcp/headers/config'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R553 headers panel: API checks and panel source fallback (${reason})`)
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
