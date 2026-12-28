/**
 * R560 anchor manifest verification result in preview + automatic mismatch verification with audit and UI alert.
 *
 * Run from console/:
 *   npx tsx tests/r560-audit-auto-verify.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, any>
const SECRET1 = 'r560-secret-1-0123456789abcdef'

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
const home = await mkdtemp(join(tmpdir(), 'r560-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r560-audit-ws-'))
const adminToken = 'r560-audit-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
let browser: Awaited<ReturnType<typeof import('playwright-core').chromium.launch>> | null = null

try {
  await writeFile(
    join(home, 'config-audit-keyring.json'),
    `${JSON.stringify(
      {
        version: 1,
        activeKeyId: 'k1',
        keys: [{ id: 'k1', secret: SECRET1 }],
        history: [
          {
            at: new Date(Date.now() - 60_000).toISOString(),
            actor: 'fixture',
            previousActiveKeyId: null,
            activeKeyId: 'k1',
            keyIds: ['k1'],
          },
        ],
        updatedAt: new Date(Date.now() - 60_000).toISOString(),
        updatedBy: 'fixture',
      },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  )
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
  const autoEntries = async (): Promise<Json[]> => {
    const audit = await api<Json>('/api/config-audit?limit=200&category=other')
    return (audit.body.entries as Json[]).filter((entry) => entry.action === 'anchor_mismatch_alert')
  }
  assert.equal((await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 12 }) })).status, 200)
  assert.equal((await api<Json>('/api/config-audit/anchor', { method: 'POST', body: JSON.stringify({}) })).status, 200)
  const manifestOk = await api<Json>('/api/config-audit/anchor/manifest')
  assert.equal(manifestOk.status, 200, JSON.stringify(manifestOk.body))
  const anchorPath = join(home, 'config-audit-anchor.json')
  const latest = JSON.parse(await readFile(anchorPath, 'utf8')) as Json
  latest.anchor = { ...(latest.anchor ?? {}), head: '0'.repeat(64) }
  await writeFile(anchorPath, `${JSON.stringify(latest, null, 2)}\n`)
  const manifestBad = await api<Json>('/api/config-audit/anchor/manifest')
  assert.equal(manifestBad.body.verification?.status, 'mismatch')
  await api<Json>('/api/config-audit/anchor/manifest')
  const auto = await autoEntries()
  assert.equal(auto.length, 1, 'one deduplicated anchor_mismatch_alert row')

  const filtered = await api<Json>('/api/config-audit?category=other&action=anchor_mismatch_alert&limit=50')
  assert.equal(filtered.status, 200)
  assert.ok((filtered.body.entries as Json[]).length === 1, 'action filter returns only anchor_mismatch_alert entries')
  assert.ok((filtered.body.entries as Json[]).every((entry) => entry.action === 'anchor_mismatch_alert'))
  const noMatch = await api<Json>('/api/config-audit?action=does_not_exist&limit=50')
  assert.equal((noMatch.body.entries as Json[]).length, 0)

  const csvRes = await fetch(`${base}/api/config-audit?category=other&action=anchor_mismatch_alert&format=csv`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(csvRes.status, 200)
  const csvText = await csvRes.text()
  const csvLines = csvText.trim().split('\n')
  assert.equal(csvLines[0], 'id,at,actor,actorRole,category,action,target,before,after,note')
  assert.equal(csvLines.length, 2, 'filtered CSV has header and one alert row')
  assert.ok(csvLines[1]!.includes('anchor_mismatch_alert'))
  assert.ok(!csvLines[1]!.includes('mcp-headers.alert-threshold'))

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
    const context = await browser.newContext({ viewport: { width: 1440, height: 1600 }, reducedMotion: 'reduce', locale: 'en', acceptDownloads: true })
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
    const filterButton = page.locator('[data-audit-alert-filter]').first()
    await filterButton.waitFor({ state: 'attached', timeout: 20_000 })
    await filterButton.click()
    await page.waitForFunction(
      () => document.querySelector('[data-audit-alert-filter]')?.getAttribute('aria-pressed') === 'true',
      undefined,
      { timeout: 10_000 },
    )
    await page.waitForFunction(
      () => document.querySelectorAll('[data-config-audit-entry]').length === 1,
      undefined,
      { timeout: 15_000 },
    )
    const actions = await page.locator('[data-config-audit-entry]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-config-audit-entry')))
    assert.deepEqual(actions, ['anchor_mismatch_alert'], 'UI filter shows only anchor mismatch alerts')
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 })
    await page.locator('[data-audit-alert-export]').click()
    const download = await downloadPromise
    const downloadPath = await download.path()
    assert.ok(downloadPath)
    const downloaded = await readFile(downloadPath, 'utf8')
    assert.ok(downloaded.includes('anchor_mismatch_alert'))
    assert.ok(downloaded.split('\n').filter(Boolean).length === 2, 'UI export downloads header plus one alert row')
    await page.locator('[data-audit-alert-filter]').click()
    await page.waitForFunction(
      () => document.querySelector('[data-audit-alert-filter]')?.getAttribute('aria-pressed') === 'false',
      undefined,
      { timeout: 10_000 },
    )
    console.log('PASS R561 audit alerts: action filter, CSV export and Chromium filter/export verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'ConfigAuditPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-audit-alert-filter'))
    assert.ok(source.includes('data-audit-alert-export'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R561 audit alerts: API filter/export and UI source fallback (${reason}) verified`)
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
