/**
 * R554 description gate bulk unapprove and approval/unapproval history.
 *
 * Covers:
 * - POST /api/tool-description-gate/unapprove-batch unapproves selected
 *   approved entries, skips a missing entry, creates pending changed entries
 *   and writes one unapprove_batch audit row with counts and outcomes;
 * - the history API and panel show both approve and unapprove_batch entries
 *   with kind/action filters;
 * - real Chromium UI: checkbox selection, one confirmation modal, result with
 *   unapproved/skipped counts and history entries, or explicit source fallback
 *   when Chromium or the built client is unavailable.
 *
 * Run from console/:
 *   npx tsx tests/r554-gate-bulk-history.test.ts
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

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r554-gate-'))
const workspace = await mkdtemp(join(tmpdir(), 'r554-gate-ws-'))
const adminToken = 'r554-gate-admin'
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

  // Bootstrap the description gate by listing tools once.
  const mcpList = await fetch(`${base}/mcp?profile=full`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${adminToken}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': 'tools/list',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'r554-gate-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  await mcpList.text()
  let gateStatus: Json = {}
  for (let attempt = 0; attempt < 60; attempt += 1) {
    gateStatus = (await api<Json>('/api/tool-description-gate')).body
    if (gateStatus.bootstrapped === true && gateStatus.approvedCount >= 430) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.equal(gateStatus.bootstrapped, true, 'description gate bootstrapped')

  const approvedList = await api<Json>('/api/tool-description-gate/approved')
  assert.equal(approvedList.status, 200)
  const approvedItems = approvedList.body.approved as Json[]
  assert.ok(approvedItems.some((item) => item.subject === 'memory_get' || item.tool === 'memory_get'), 'memory_get is approved')

  // ---- 1. API bulk unapprove: existing + missing -> counts, pending, audit ----
  const bulk = await api<Json>('/api/tool-description-gate/unapprove-batch', {
    method: 'POST',
    body: JSON.stringify({
      items: [
        { tool: 'memory_get', kind: 'tool' },
        { tool: 'r554_missing_tool', kind: 'tool' },
      ],
      note: 'R554 bulk unapprove test',
    }),
  })
  assert.equal(bulk.status, 200, JSON.stringify(bulk.body))
  assert.equal(bulk.body.unapprovedCount, 1, 'one existing approved entry is unapproved')
  assert.equal(bulk.body.skippedCount, 1, 'one missing entry is skipped')
  assert.equal((bulk.body.unapproved as Json[])[0]?.tool, 'memory_get')
  assert.equal((bulk.body.skipped as Json[])[0]?.tool, 'r554_missing_tool')
  const afterBulk = (await api<Json>('/api/tool-description-gate')).body
  assert.ok(
    (afterBulk.pending as Json[]).some((item) => item.tool === 'memory_get' && item.subjectKind === 'tool' && item.kind === 'changed'),
    'bulk unapprove creates pending changed entry',
  )
  const bulkAudit = await api<Json>('/api/config-audit?limit=30&target=tool-description-gate.approved&category=trusted_description')
  const bulkRow = (bulkAudit.body.entries as Json[]).find((entry) => entry.action === 'unapprove_batch')
  assert.ok(bulkRow, 'bulk unapprove audit row exists')
  assert.equal(bulkRow.after?.unapprovedCount, 1)
  assert.equal(bulkRow.after?.skippedCount, 1)
  assert.equal(bulkRow.before?.selectedCount, 2)
  assert.equal(bulkRow.after?.unapproved?.[0]?.tool, 'memory_get')

  // Re-approve memory_get so the browser bulk action has an approved entry.
  const reapprove = await api<Json>('/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', note: 'R554 history approve' }),
  })
  assert.equal(reapprove.status, 200, JSON.stringify(reapprove.body))

  // History shows both approve and unapprove_batch entries.
  const historyApi = await api<Json>('/api/config-audit?limit=60&category=trusted_description')
  const historyEntries = historyApi.body.entries as Json[]
  assert.ok(historyEntries.some((entry) => entry.action === 'approve'), 'history has approve entries')
  assert.ok(historyEntries.some((entry) => entry.action === 'unapprove_batch'), 'history has unapprove_batch entries')
  const approveOnlyClient = historyEntries.filter((entry) => entry.action === 'approve')
  assert.ok(approveOnlyClient.length >= 1, 'client-side action filter finds approve entries')
  assert.ok(approveOnlyClient.every((entry) => entry.action === 'approve'))
  const unapproveOnlyClient = historyEntries.filter((entry) => entry.action === 'unapprove_batch')
  assert.ok(unapproveOnlyClient.length >= 1, 'client-side action filter finds unapprove_batch entries')

  // ---- 2. Real Chromium UI for checkbox bulk unapprove and history ----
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 1200 }, reducedMotion: 'reduce', locale: 'en' })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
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

    const checkbox = page.locator('[data-approved-checkbox="tool:memory_get"]').first()
    await checkbox.waitFor({ state: 'attached', timeout: 20_000 })
    await checkbox.check()
    const open = page.locator('[data-unapprove-selected]').first()
    assert.equal(await open.isDisabled(), false, 'bulk unapprove button enabled after selection')
    await open.click()
    const modal = page.locator('[data-bulk-unapprove-confirm]').first()
    await modal.waitFor({ state: 'visible', timeout: 20_000 })
    assert.match(await modal.innerText(), /memory_get/, 'modal names selected entry')
    await page.locator('[data-bulk-unapprove-confirm-button]').first().click()
    await modal.waitFor({ state: 'detached', timeout: 20_000 })
    const feedback = page.locator('[data-bulk-unapprove-feedback]').first()
    await feedback.waitFor({ state: 'attached', timeout: 20_000 })
    const feedbackText = await feedback.innerText()
    assert.match(feedbackText, /Unapproved: 1,\s*skipped: 0/, `bulk result shows counts: ${feedbackText}`)

    const history = page.locator('[data-gate-history]').first()
    await history.waitFor({ state: 'attached', timeout: 20_000 })
    await page.waitForFunction(() => {
      const actions = [...document.querySelectorAll('[data-gate-history-entry]')].map((node) => node.getAttribute('data-history-action'))
      return actions.includes('approve') && actions.includes('unapprove_batch')
    })
    const historyActions = await page
      .locator('[data-gate-history-entry]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-history-action')))
    assert.ok(historyActions.includes('approve'), `history shows approve: ${historyActions.join(',')}`)
    assert.ok(historyActions.includes('unapprove_batch'), `history shows unapprove_batch: ${historyActions.join(',')}`)
    await page.locator('[data-gate-history] select[data-history-action]').first().selectOption('unapprove_batch')
    await page.waitForFunction(() => {
      const nodes = [...document.querySelectorAll('[data-gate-history-entry]')]
      return nodes.length > 0 && nodes.every((node) => node.getAttribute('data-history-action') === 'unapprove_batch')
    })
    await page.locator('[data-gate-history] select[data-history-action]').first().selectOption('all')
    const pendingAfterBrowser = (await api<Json>('/api/tool-description-gate')).body
    assert.ok((pendingAfterBrowser.pending as Json[]).some((item) => item.tool === 'memory_get'), 'browser bulk unapprove created pending entry')
    const browserAudit = await api<Json>('/api/config-audit?limit=30&target=tool-description-gate.approved&category=trusted_description')
    const browserRows = (browserAudit.body.entries as Json[]).filter((entry) => entry.action === 'unapprove_batch')
    assert.ok(browserRows.length >= 2, 'browser bulk unapprove wrote audit row')
    assert.equal(browserRows[0].after?.unapprovedCount, 1)
    assert.equal(browserRows[0].after?.skippedCount, 0)
    console.log('PASS R554 gate bulk/history: bulk skips missing, audits counts, history shows approve and unapprove_batch, Chromium checkbox+modal+result verified')
  } else {
    const panelSource = await readFile(join(process.cwd(), 'src', 'components', 'ConfigAuditPanel.tsx'), 'utf8')
    assert.ok(panelSource.includes('data-approved-checkbox'), 'approved checkbox markup present')
    assert.ok(panelSource.includes('data-bulk-unapprove-confirm'), 'bulk confirm modal markup present')
    assert.ok(panelSource.includes('data-gate-history-entry'), 'history entries markup present')
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R554 gate bulk/history: bulk skips missing, audits counts, history shows approve and unapprove_batch, UI source fallback (${reason})`)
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
