/**
 * R558 audit anchor history and manifest preview in the console UI: prevAnchorHash list,
 * covered entry ranges, signed manifest preview and digest.
 *
 * Run from console/:
 *   npx tsx tests/r558-audit-anchor-manifest-ui.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, any>
const SECRET1 = 'r558-secret-1-0123456789abcdef'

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
const home = await mkdtemp(join(tmpdir(), 'r558-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r558-audit-ws-'))
const adminToken = 'r558-audit-admin'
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

  assert.equal(
    (await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 11 }) })).status,
    200,
  )
  const anchor1 = await api<Json>('/api/config-audit/anchor', { method: 'POST', body: JSON.stringify({}) })
  assert.equal(anchor1.status, 200, JSON.stringify(anchor1.body))
  assert.equal(anchor1.body.anchor?.prevAnchorHash, null)
  assert.equal(
    (await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 14 }) })).status,
    200,
  )
  const anchor2 = await api<Json>('/api/config-audit/anchor', { method: 'POST', body: JSON.stringify({}) })
  assert.equal(anchor2.status, 200, JSON.stringify(anchor2.body))
  const prevHash = String(anchor2.body.anchor?.prevAnchorHash ?? '')
  assert.equal(prevHash.length, 64)
  const anchorsApi = await api<Json>('/api/config-audit/anchors')
  const anchors = anchorsApi.body.anchors as Json[]
  assert.equal(anchors.length, 2)
  const manifestApi = await api<Json>('/api/config-audit/anchor/manifest')
  assert.equal(manifestApi.status, 200, JSON.stringify(manifestApi.body))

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

    const panel = page.locator('[data-audit-anchor-panel]').first()
    await panel.waitFor({ state: 'attached', timeout: 20_000 })
    await page.waitForFunction(
      () => document.querySelectorAll('[data-audit-anchor-item]').length === 2,
      undefined,
      { timeout: 20_000 },
    )
    const items = page.locator('[data-audit-anchor-item]')
    assert.equal(await items.count(), 2, 'two anchor history items rendered')
    assert.equal(await page.locator('[data-audit-anchor-item="0"]').getAttribute('data-anchor-prev-hash'), 'null')
    assert.equal(await page.locator('[data-audit-anchor-item="1"]').getAttribute('data-anchor-prev-hash'), prevHash)
    const item0Text = await page.locator('[data-audit-anchor-item="0"]').innerText()
    assert.match(item0Text, /prevAnchorHash:\s*null/, 'first item shows null previous anchor hash')
    assert.ok(item0Text.includes(`Covered audit entries 1 to ${Number(anchors[0]?.anchor?.count ?? 0)}`), 'first anchor coverage range shown')
    const item1Text = await page.locator('[data-audit-anchor-item="1"]').innerText()
    assert.ok(item1Text.includes(prevHash), 'second item shows full previous anchor hash')
    assert.ok(
      item1Text.includes(`Covered audit entries ${Number(anchors[0]?.anchor?.count ?? 0) + 1} to ${Number(anchors[1]?.anchor?.count ?? 0)}`),
      'second anchor coverage range starts after previous count',
    )

    assert.equal(await page.locator('[data-audit-anchor-manifest-preview]').count(), 0, 'manifest preview hidden before click')
    await page.locator('[data-audit-anchor-manifest-load]').first().click()
    const preview = page.locator('[data-audit-anchor-manifest-preview]').first()
    await preview.waitFor({ state: 'attached', timeout: 20_000 })
    const previewText = await preview.innerText()
    assert.match(previewText, /Signed manifest: 2 anchors, chain has \d+ entries/, 'manifest summary shows anchors and chain entries')
    assert.ok(
      previewText.includes(String(manifestApi.body.manifest?.anchorsDigest ?? '')),
      'manifest preview shows anchorsDigest from the API',
    )
    assert.equal(await preview.locator('[data-anchor-manifest-item]').count(), 2, 'manifest preview lists both anchors')
    const coverageText = await preview.locator('[data-anchor-manifest-coverage]').innerText()
    assert.ok(
      coverageText.includes(`Manifest covers audit entries 1 to ${Number(manifestApi.body.manifest?.chain?.count ?? 0)}`),
      'manifest coverage states which audit entries it covers',
    )
    assert.match(previewText, /keyId=k1/, 'manifest preview shows signing key')
    console.log(
      'PASS R558 audit anchors UI: already-rendered anchor history with prevAnchorHash, coverage ranges, manifest preview digest and covered entries verified in Chromium',
    )
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'ConfigAuditPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-audit-anchor-panel'))
    assert.ok(source.includes('data-audit-anchor-manifest-load'))
    assert.ok(source.includes('data-anchor-prev-hash-line'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R558 audit anchors UI: anchor history/manifest UI source fallback (${reason}) verified`)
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
