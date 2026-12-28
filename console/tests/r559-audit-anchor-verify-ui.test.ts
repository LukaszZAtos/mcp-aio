/**
 * R559 audit anchor verification in UI: ok/mismatch result and audit entry for each verification.
 *
 * Run from console/:
 *   npx tsx tests/r559-audit-anchor-verify-ui.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, any>
const SECRET1 = 'r559-secret-1-0123456789abcdef'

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
const home = await mkdtemp(join(tmpdir(), 'r559-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r559-audit-ws-'))
const adminToken = 'r559-audit-admin'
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
  const verifyEntries = async (): Promise<Json[]> => {
    const audit = await api<Json>('/api/config-audit?limit=200&category=other')
    return (audit.body.entries as Json[]).filter((entry) => entry.action === 'verify_anchor')
  }

  assert.equal(
    (await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 11 }) })).status,
    200,
  )
  assert.equal((await api<Json>('/api/config-audit/anchor', { method: 'POST', body: JSON.stringify({}) })).status, 200)
  assert.equal(
    (await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 14 }) })).status,
    200,
  )
  assert.equal((await api<Json>('/api/config-audit/anchor', { method: 'POST', body: JSON.stringify({}) })).status, 200)

  // ---- 1. API verification ok + audit entry ----
  const apiOk = await api<Json>('/api/config-audit/anchor/verify', { method: 'POST', body: JSON.stringify({}) })
  assert.equal(apiOk.status, 200, JSON.stringify(apiOk.body))
  assert.equal(apiOk.body.status, 'ok')
  assert.equal(apiOk.body.verified, true)
  assert.equal(apiOk.body.reason, null)
  assert.equal(apiOk.body.anchorCount, 2)
  assert.ok(apiOk.body.chainCount >= 2)
  const entriesAfterApi = await verifyEntries()
  assert.equal(entriesAfterApi.length, 1, 'API verification writes one audit entry')
  assert.equal(entriesAfterApi[0]?.after?.status, 'ok')
  assert.equal(entriesAfterApi[0]?.after?.reason, null)

  // ---- 2. Browser verify: ok, then mismatch after tampering the latest anchor file ----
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 1600 }, reducedMotion: 'reduce', locale: 'en' })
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
    const panel = page.locator('[data-audit-anchor-panel]').first()
    await panel.waitFor({ state: 'attached', timeout: 20_000 })
    const verifyButton = page.locator('[data-audit-anchor-verify]').first()
    await verifyButton.waitFor({ state: 'attached', timeout: 20_000 })
    await verifyButton.click()
    const okResult = page.locator('[data-audit-anchor-verify-result][data-anchor-verify-status="ok"]').first()
    await okResult.waitFor({ state: 'attached', timeout: 20_000 })
    const okText = await okResult.innerText()
    assert.match(okText, /Chain verification: ok/, 'UI shows ok result')
    assert.match(okText, /Anchors: 2, audit entries: \d+/, 'UI shows verified anchors and entries')
    const entriesAfterUiOk = await verifyEntries()
    assert.equal(entriesAfterUiOk.length, 2, 'UI verification adds one audit entry')
    assert.equal(entriesAfterUiOk[0]?.after?.status, 'ok')

    // Tamper the latest anchor signature input: keep JSON valid but change head.
    const anchorPath = join(home, 'config-audit-anchor.json')
    const latest = JSON.parse(await readFile(anchorPath, 'utf8')) as Json
    latest.anchor = { ...(latest.anchor ?? {}), head: '0'.repeat(64) }
    await writeFile(anchorPath, `${JSON.stringify(latest, null, 2)}\n`)

    await page.waitForFunction(() => {
      const button = document.querySelector('[data-audit-anchor-verify]') as HTMLButtonElement | null
      return button !== null && !button.disabled
    })
    await verifyButton.click()
    const mismatchResult = page.locator('[data-audit-anchor-verify-result][data-anchor-verify-status="mismatch"]').first()
    await mismatchResult.waitFor({ state: 'attached', timeout: 20_000 })
    const mismatchText = await mismatchResult.innerText()
    assert.match(mismatchText, /Chain verification: mismatch \(anchor-file-signature-invalid\)/, 'UI shows mismatch reason')
    const entriesAfterUiMismatch = await verifyEntries()
    assert.equal(entriesAfterUiMismatch.length, 3, 'mismatch verification adds another audit entry')
    assert.equal(entriesAfterUiMismatch[0]?.after?.status, 'mismatch')
    assert.equal(entriesAfterUiMismatch[0]?.after?.reason, 'anchor-file-signature-invalid')
    assert.ok(
      entriesAfterUiMismatch.every((entry) => entry.target === 'config-audit.anchor'),
      'verification audit entries target the audit anchor',
    )
    console.log('PASS R559 audit anchor verify UI: API ok, Chromium ok result, tampered anchor mismatch result and verify_anchor audit entries verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'ConfigAuditPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-audit-anchor-verify'))
    assert.ok(source.includes('data-audit-anchor-verify-result'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R559 audit anchor verify UI: API ok and UI source fallback (${reason}) verified`)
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
