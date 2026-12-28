/**
 * R557 gate default expiry and templates, expiry notice once per entry and bulk restore from expiringSoon.
 *
 * Run from console/:
 *   npx tsx tests/r557-gate-default-expiry-notice-restore-filter.test.ts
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
const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000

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
const home = await mkdtemp(join(tmpdir(), 'r557-gate-'))
const workspace = await mkdtemp(join(tmpdir(), 'r557-gate-ws-'))
const adminToken = 'r557-gate-admin'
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
          'io.modelcontextprotocol/clientInfo': { name: 'r557-gate-test', version: '1.0.0' },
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
  assert.equal(gateStatus.bootstrapped, true)
  assert.equal(gateStatus.defaultExpiryDays, null, 'default policy starts with no expiry (R555 behaviour)')
  assert.deepEqual(gateStatus.expiryTemplates, [7, 30], 'default expiry templates are 7 and 30 days')
  assert.equal(gateStatus.expiryNoticeLeadMs, DAY, 'default expiry notice lead is 24 hours')

  // ---- 1. Expiry policy config: default days, templates and notice lead ----
  const badDefault = await api<Json>('/api/tool-description-gate/config', {
    method: 'PUT',
    body: JSON.stringify({ defaultExpiryDays: 99999 }),
  })
  assert.equal(badDefault.status, 400)
  assert.equal(badDefault.body.error, 'invalid-tool-description-guard-config')
  assert.equal(
    (await api<Json>('/api/tool-description-gate/config', { method: 'PUT', body: JSON.stringify({ expiryTemplates: [] }) })).status,
    400,
  )
  assert.equal(
    (await api<Json>('/api/tool-description-gate/config', { method: 'PUT', body: JSON.stringify({ expiryNoticeHours: 0 }) })).status,
    400,
  )
  const configured = await api<Json>('/api/tool-description-gate/config', {
    method: 'PUT',
    body: JSON.stringify({ defaultExpiryDays: 7, expiryTemplates: [3, 7, 30], expiryNoticeHours: 2 }),
  })
  assert.equal(configured.status, 200, JSON.stringify(configured.body))
  assert.equal(configured.body.defaultExpiryDays, 7)
  assert.deepEqual(configured.body.expiryTemplates, [3, 7, 30])
  assert.equal(configured.body.expiryNoticeLeadMs, 2 * HOUR)
  const policyAudit = await api<Json>('/api/config-audit?limit=40&category=flag&target=tool-description-gate.expiry-policy')
  const policyRow = (policyAudit.body.entries as Json[]).find((entry) => entry.target === 'tool-description-gate.expiry-policy')
  assert.ok(policyRow, 'expiry policy change is audited')
  assert.equal(policyRow?.after?.defaultExpiryDays, 7)
  assert.deepEqual(policyRow?.after?.expiryTemplates, [3, 7, 30])
  assert.equal(policyRow?.after?.expiryNoticeLeadMs, 2 * HOUR)

  // ---- 2. Default expiry applies when approve omits expiresAt; explicit null keeps no expiry ----
  assert.equal(
    (await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_get', kind: 'tool' }) })).status,
    200,
  )
  const beforeDefault = Date.now()
  const approvedDefault = await api<Json>('/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', note: 'R557 default expiry' }),
  })
  assert.equal(approvedDefault.status, 200, JSON.stringify(approvedDefault.body))
  const defaultExpiry = Date.parse(String(approvedDefault.body.approved?.expiresAt))
  assert.ok(Number.isFinite(defaultExpiry), 'approve without expiresAt gets the default expiry')
  assert.ok(Math.abs(defaultExpiry - (beforeDefault + 7 * DAY)) < 120_000, 'default expiry is 7 days from approval')
  assert.equal(approvedDefault.body.approved?.source, 'approval')

  assert.equal(
    (await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_set', kind: 'tool' }) })).status,
    200,
  )
  const approvedNull = await api<Json>('/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_set', kind: 'tool', expiresAt: null, note: 'R557 explicit no expiry' }),
  })
  assert.equal(approvedNull.status, 200, JSON.stringify(approvedNull.body))
  assert.equal(approvedNull.body.approved?.expiresAt, null, 'explicit null overrides default expiry')

  // ---- 3. Expiry notice once per entry through operator-alerts ----
  const nearExpiry = new Date(Date.now() + HOUR).toISOString()
  const patchedNear = await api<Json>('/api/tool-description-gate/approved/expiry', {
    method: 'PATCH',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', expiresAt: nearExpiry }),
  })
  assert.equal(patchedNear.status, 200, JSON.stringify(patchedNear.body))
  const alerts1 = await api<Json>('/api/operator-alerts')
  assert.equal(alerts1.status, 200)
  const expiring1 = (alerts1.body.alerts as Json[]).filter((event) => event.name === 'approval.expiring')
  const getNotices1 = expiring1.filter((event) => (event.data?.subject ?? event.data?.tool) === 'memory_get')
  assert.equal(getNotices1.length, 1, 'one expiry notice enters the existing operator-alerts channel')
  assert.equal(getNotices1[0]?.data?.subjectKind, 'tool')
  assert.equal(getNotices1[0]?.data?.expiresAt, nearExpiry)
  assert.ok(Number(getNotices1[0]?.data?.msRemaining) > 0 && Number(getNotices1[0]?.data?.msRemaining) <= 2 * HOUR)
  await api<Json>('/api/operator-alerts')
  await api<Json>('/api/operator-alerts')
  await api<Json>('/api/tool-description-gate/approved?filter=expiringSoon')
  const alerts2 = await api<Json>('/api/operator-alerts')
  const getNotices2 = (alerts2.body.alerts as Json[]).filter(
    (event) => event.name === 'approval.expiring' && (event.data?.subject ?? event.data?.tool) === 'memory_get',
  )
  assert.equal(getNotices2.length, 1, 'expiry notice is recorded only once for the same entry and expiry')
  const allNotices = (alerts2.body.alerts as Json[]).filter((event) => event.name === 'approval.expiring')
  assert.equal(
    allNotices.some((event) => (event.data?.subject ?? event.data?.tool) === 'memory_set'),
    false,
    'entry without expiry gets no expiry notice',
  )

  // ---- 4. Bulk restore from expiringSoon filter (partial) ----
  const farExpiry = new Date(Date.now() + 20 * DAY).toISOString()
  const patchedFar = await api<Json>('/api/tool-description-gate/approved/expiry', {
    method: 'PATCH',
    body: JSON.stringify({ tool: 'memory_set', kind: 'tool', expiresAt: farExpiry }),
  })
  assert.equal(patchedFar.status, 200, JSON.stringify(patchedFar.body))
  assert.equal(
    (await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_list', kind: 'tool' }) })).status,
    200,
  )
  for (const tool of ['memory_get', 'memory_set']) {
    assert.equal(
      (await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool, kind: 'tool' }) })).status,
      200,
    )
  }
  const statusBeforeFilter = await api<Json>('/api/tool-description-gate')
  const pendingBefore = statusBeforeFilter.body.pending as Json[]
  const pendingGet = pendingBefore.find((item) => (item.subject ?? item.tool) === 'memory_get')
  const pendingSet = pendingBefore.find((item) => (item.subject ?? item.tool) === 'memory_set')
  const pendingList = pendingBefore.find((item) => (item.subject ?? item.tool) === 'memory_list')
  assert.equal(pendingGet?.expiresAt, nearExpiry, 'pending copy keeps the near expiry')
  assert.equal(pendingSet?.expiresAt, farExpiry, 'pending copy keeps the far expiry')
  assert.equal(pendingList?.expiresAt, null, 'pending copy keeps no expiry')

  const badDays = await api<Json>('/api/tool-description-gate/restore-batch', {
    method: 'POST',
    body: JSON.stringify({ filter: 'expiringSoon', days: 0 }),
  })
  assert.equal(badDays.status, 400)
  assert.equal(badDays.body.error, 'invalid-expiry-window-days')

  const batch = await api<Json>('/api/tool-description-gate/restore-batch', {
    method: 'POST',
    body: JSON.stringify({
      filter: 'expiringSoon',
      days: 1,
      items: [{ tool: 'r557_missing', kind: 'tool' }],
      note: 'R557 restore expiringSoon',
    }),
  })
  assert.equal(batch.status, 200, JSON.stringify(batch.body))
  assert.equal(batch.body.restoredCount, 1, 'only the entry inside the 1-day window is restored')
  assert.equal(batch.body.failedCount, 1)
  assert.deepEqual((batch.body.restored as Json[]).map((item) => item.tool), ['memory_get'])
  assert.equal((batch.body.failed as Json[])[0]?.tool, 'r557_missing')
  assert.equal((batch.body.failed as Json[])[0]?.error, 'no-pending-description')

  const approvedAfter = await api<Json>('/api/tool-description-gate/approved')
  const entries = approvedAfter.body.approved as Json[]
  const restoredGet = entries.find((item) => (item.subject ?? item.tool) === 'memory_get')
  const stillSet = entries.find((item) => (item.subject ?? item.tool) === 'memory_set')
  assert.equal(restoredGet?.source, 'restore', 'filter restore uses restore source')
  assert.equal(stillSet, undefined, 'entry outside the filter window stays pending')
  const pendingAfter = ((await api<Json>('/api/tool-description-gate')).body.pending as Json[]).map(
    (item) => item.subject ?? item.tool,
  )
  assert.ok(pendingAfter.includes('memory_set'), 'far-expiry entry remains pending')
  assert.ok(pendingAfter.includes('memory_list'), 'no-expiry entry remains pending')
  assert.equal(pendingAfter.includes('memory_get'), false, 'restored entry is removed from pending')

  const batchAudit = await api<Json>('/api/config-audit?limit=80&category=trusted_description')
  const restoreBatchRow = (batchAudit.body.entries as Json[]).find((entry) => entry.action === 'restore_batch')
  assert.equal(restoreBatchRow?.before?.filter, 'expiringSoon')
  assert.equal(restoreBatchRow?.before?.days, 1)
  assert.equal(restoreBatchRow?.before?.selectedCount, 2)
  assert.equal(restoreBatchRow?.after?.restoredCount, 1)
  assert.equal(restoreBatchRow?.after?.failedCount, 1)

  // ---- 5. UI controls (Chromium when built) ----
  const policyNow = (await api<Json>('/api/tool-description-gate')).body
  assert.equal(policyNow.defaultExpiryDays, 7, 'gate policy stays configured after restore tests')
  assert.deepEqual(policyNow.expiryTemplates, [3, 7, 30])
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

    const templateSelect = page.locator('[data-gate-expiry-template]').first()
    await templateSelect.waitFor({ state: 'attached', timeout: 20_000 })
    await page.waitForFunction(
      () => {
        const select = document.querySelector('[data-gate-expiry-template]')
        if (!select) return false
        return [...(select as HTMLSelectElement).options].some((option) => (option.textContent ?? '').includes('Default (7 days)'))
      },
      undefined,
      { timeout: 20_000 },
    )
    const optionTexts = await templateSelect.locator('option').allInnerTexts()
    assert.ok(optionTexts.some((text) => /Default \(7 days\)/.test(text)), `default template label: ${optionTexts.join(' | ')}`)
    assert.ok(optionTexts.some((text) => /3 days/.test(text)), 'configured 3-day template is offered')
    assert.ok(optionTexts.some((text) => /30 days/.test(text)), 'configured 30-day template is offered')
    assert.ok(optionTexts.some((text) => /No expiry/.test(text)), 'no-expiry template is offered')
    await templateSelect.selectOption('3d')
    const expiryInput = page.locator('[data-gate-expiry]').first()
    assert.ok((await expiryInput.inputValue()).length > 8, 'selecting a template fills the expiry input')

    const restoreExpiring = page.locator('[data-restore-expiring]').first()
    await restoreExpiring.waitFor({ state: 'attached', timeout: 20_000 })
    assert.equal(await restoreExpiring.isDisabled(), true, 'restore expiring button is disabled without the expiringSoon filter')
    const filterCheckbox = page.locator('[data-approved-expiring-filter]').first()
    if ((await filterCheckbox.count()) > 0) {
      await filterCheckbox.check()
      assert.equal(await restoreExpiring.isDisabled(), false, 'restore expiring button enables with the expiringSoon filter')
      await filterCheckbox.uncheck()
    }
    console.log(
      'PASS R557 gate default expiry/templates/notice/restore-filter: default expiry applied, explicit null kept, expiry notice once, partial expiringSoon restore and Chromium controls verified',
    )
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'ConfigAuditPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-gate-expiry-template'))
    assert.ok(source.includes('data-restore-expiring'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(
      `PASS R557 gate default expiry/templates/notice/restore-filter: default expiry applied, explicit null kept, expiry notice once, partial expiringSoon restore and UI source fallback (${reason})`,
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
