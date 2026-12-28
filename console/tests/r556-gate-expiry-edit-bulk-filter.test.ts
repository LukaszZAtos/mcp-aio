/**
 * R556 gate approval expiry edit without unapproval, bulk restore and expiringSoon filter.
 *
 * Run from console/:
 *   npx tsx tests/r556-gate-expiry-edit-bulk-filter.test.ts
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
function toLocalInput(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}
const DAY = 24 * 60 * 60 * 1000

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r556-gate-'))
const workspace = await mkdtemp(join(tmpdir(), 'r556-gate-ws-'))
const adminToken = 'r556-gate-admin'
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
          'io.modelcontextprotocol/clientInfo': { name: 'r556-gate-test', version: '1.0.0' },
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

  // ---- 1. PATCH expiry keeps approval state and audits trusted_description/extend ----
  assert.equal((await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_get', kind: 'tool' }) })).status, 200)
  const twoDays = new Date(Date.now() + 2 * DAY).toISOString()
  const tenDays = new Date(Date.now() + 10 * DAY).toISOString()
  const oneDay = new Date(Date.now() + 1 * DAY).toISOString()
  const approvedTimed = await api<Json>('/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', expiresAt: twoDays }),
  })
  assert.equal(approvedTimed.status, 200, JSON.stringify(approvedTimed.body))
  const originalHash = approvedTimed.body.approved?.hash
  const originalSource = approvedTimed.body.approved?.source

  const extend = await api<Json>('/api/tool-description-gate/approved/expiry', {
    method: 'PATCH',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', expiresAt: tenDays, note: 'extend window' }),
  })
  assert.equal(extend.status, 200, JSON.stringify(extend.body))
  assert.equal(extend.body.direction, 'extended')
  assert.equal(extend.body.previousExpiresAt, twoDays)
  assert.equal(extend.body.approved?.expiresAt, tenDays)
  assert.equal(extend.body.approved?.hash, originalHash, 'expiry edit does not change description hash')
  assert.equal(extend.body.approved?.source, originalSource, 'expiry edit does not change approval source')
  const afterExtendStatus = await api<Json>('/api/tool-description-gate')
  assert.equal(
    (afterExtendStatus.body.pending as Json[]).some((item) => (item.subject ?? item.tool) === 'memory_get'),
    false,
    'expiry edit does not create a pending entry',
  )
  const approvedAfterExtend = await api<Json>('/api/tool-description-gate/approved')
  const entryAfterExtend = (approvedAfterExtend.body.approved as Json[]).find((item) => (item.subject ?? item.tool) === 'memory_get')
  assert.equal(entryAfterExtend?.expiresAt, tenDays, 'entry remains approved with new expiry')
  const auditExtend = await api<Json>('/api/config-audit?limit=60&category=trusted_description&target=memory_get')
  const extendRows = (auditExtend.body.entries as Json[]).filter((entry) => entry.action === 'extend')
  assert.equal(extendRows.length, 1)
  assert.equal(extendRows[0].before?.expiresAt, twoDays)
  assert.equal(extendRows[0].before?.state, 'approved')
  assert.equal(extendRows[0].after?.expiresAt, tenDays)
  assert.equal(extendRows[0].after?.state, 'approved')
  assert.equal(extendRows[0].after?.direction, 'extended')

  const shorten = await api<Json>('/api/tool-description-gate/expiry', {
    method: 'PATCH',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', expiresAt: oneDay }),
  })
  assert.equal(shorten.status, 200, JSON.stringify(shorten.body))
  assert.equal(shorten.body.direction, 'shortened')
  assert.equal(shorten.body.approved?.expiresAt, oneDay)
  const auditShorten = await api<Json>('/api/config-audit?limit=60&category=trusted_description&target=memory_get')
  assert.equal((auditShorten.body.entries as Json[]).filter((entry) => entry.action === 'extend').length, 2, 'shortening is audited as extend too')

  const pastPatch = await api<Json>('/api/tool-description-gate/approved/expiry', {
    method: 'PATCH',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', expiresAt: new Date(Date.now() - 60_000).toISOString() }),
  })
  assert.equal(pastPatch.status, 400)
  assert.equal(pastPatch.body.error, 'invalid-tool-description-expires-at')
  const unknownPatch = await api<Json>('/api/tool-description-gate/approved/expiry', {
    method: 'PATCH',
    body: JSON.stringify({ tool: 'r556_missing', expiresAt: twoDays }),
  })
  assert.equal(unknownPatch.status, 404)
  assert.equal(unknownPatch.body.error, 'no-approved-description')
  const clearedPatch = await api<Json>('/api/tool-description-gate/approved/expiry', {
    method: 'PATCH',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', expiresAt: null }),
  })
  assert.equal(clearedPatch.status, 200)
  assert.equal(clearedPatch.body.direction, 'cleared')
  assert.equal(clearedPatch.body.approved?.expiresAt, null)
  // Set it back to two days for the filter assertions.
  const resetTwoDays = await api<Json>('/api/tool-description-gate/approved/expiry', {
    method: 'PATCH',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', expiresAt: twoDays }),
  })
  assert.equal(resetTwoDays.status, 200)
  assert.equal(resetTwoDays.body.direction, 'set')
  assert.equal(resetTwoDays.body.approved?.expiresAt, twoDays)

  // Second approved entry: 20 days away.
  assert.equal((await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_set', kind: 'tool' }) })).status, 200)
  const twentyDays = new Date(Date.now() + 20 * DAY).toISOString()
  const approvedSet = await api<Json>('/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_set', kind: 'tool', expiresAt: twentyDays }),
  })
  assert.equal(approvedSet.status, 200)

  // ---- 2. expiringSoon filter with configurable days ----
  const soonDefault = await api<Json>('/api/tool-description-gate/approved?filter=expiringSoon')
  assert.equal(soonDefault.status, 200)
  assert.equal(soonDefault.body.filter, 'expiringSoon')
  assert.equal(soonDefault.body.windowDays, 7)
  const soonDefaultNames = (soonDefault.body.approved as Json[]).map((item) => item.subject ?? item.tool)
  assert.ok(soonDefaultNames.includes('memory_get'), '2-day expiry is in the default 7-day window')
  assert.equal(soonDefaultNames.includes('memory_set'), false, '20-day expiry is outside the 7-day window')
  assert.equal(soonDefault.body.count, soonDefaultNames.length)
  const soonTen = await api<Json>('/api/tool-description-gate/approved?filter=expiringSoon&days=30')
  const soonTenNames = (soonTen.body.approved as Json[]).map((item) => item.subject ?? item.tool)
  assert.ok(soonTenNames.includes('memory_get') && soonTenNames.includes('memory_set'), '30-day window includes both')
  assert.equal(soonTen.body.windowDays, 30)
  const soonAlias = await api<Json>('/api/tool-description-gate/approved?expiringSoon=7')
  assert.equal(soonAlias.status, 200)
  assert.equal(soonAlias.body.filter, 'expiringSoon')
  assert.ok((soonAlias.body.approved as Json[]).some((item) => (item.subject ?? item.tool) === 'memory_get'))
  const badDays = await api<Json>('/api/tool-description-gate/approved?filter=expiringSoon&days=0')
  assert.equal(badDays.status, 400)
  assert.equal(badDays.body.error, 'invalid-expiry-window-days')
  const badDaysText = await api<Json>('/api/tool-description-gate/approved?filter=expiringSoon&windowDays=abc')
  assert.equal(badDaysText.status, 400)
  assert.equal(badDaysText.body.error, 'invalid-expiry-window-days')
  const allApproved = await api<Json>('/api/tool-description-gate/approved')
  assert.equal(allApproved.body.filter, 'all')

  // ---- 3. Bulk restore with partial failure ----
  assert.equal((await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_get', kind: 'tool' }) })).status, 200)
  assert.equal((await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_set', kind: 'tool' }) })).status, 200)
  const batchEmpty = await api<Json>('/api/tool-description-gate/restore-batch', {
    method: 'POST',
    body: JSON.stringify({ items: [] }),
  })
  assert.equal(batchEmpty.status, 400)
  const batch = await api<Json>('/api/tool-description-gate/restore-batch', {
    method: 'POST',
    body: JSON.stringify({
      items: [
        { tool: 'memory_get', kind: 'tool' },
        { tool: 'memory_set', kind: 'tool' },
        { tool: 'r556_missing', kind: 'tool' },
      ],
      note: 'R556 bulk restore',
    }),
  })
  assert.equal(batch.status, 200, JSON.stringify(batch.body))
  assert.equal(batch.body.restoredCount, 2)
  assert.equal(batch.body.failedCount, 1)
  assert.deepEqual((batch.body.restored as Json[]).map((item) => item.tool).sort(), ['memory_get', 'memory_set'])
  assert.equal((batch.body.failed as Json[])[0]?.tool, 'r556_missing')
  assert.equal((batch.body.failed as Json[])[0]?.error, 'no-pending-description')
  const approvedAfterBatch = await api<Json>('/api/tool-description-gate/approved')
  for (const name of ['memory_get', 'memory_set']) {
    const entry = (approvedAfterBatch.body.approved as Json[]).find((item) => (item.subject ?? item.tool) === name)
    assert.equal(entry?.source, 'restore', `${name} restored from its previous approval`)
    assert.equal(entry?.expiresAt, null)
  }
  const statusAfterBatch = await api<Json>('/api/tool-description-gate')
  assert.equal(
    (statusAfterBatch.body.pending as Json[]).some((item) => ['memory_get', 'memory_set'].includes(item.tool)),
    false,
    'bulk restore clears pending restored entries',
  )
  const batchAudit = await api<Json>('/api/config-audit?limit=80&category=trusted_description')
  const auditRows = batchAudit.body.entries as Json[]
  assert.equal(auditRows.filter((entry) => entry.action === 'restore' && entry.after?.batch === true).length, 2)
  const batchRow = auditRows.find((entry) => entry.action === 'restore_batch')
  assert.ok(batchRow, 'restore_batch audit row exists')
  assert.equal(batchRow.after?.restoredCount, 2)
  assert.equal(batchRow.after?.failedCount, 1)

  // ---- 4. Chromium UI: expiry edit, expiring filter controls, bulk restore checkboxes ----
  const executablePath = findChromium()
  const distIndex = join(process.cwd(), 'dist', 'index.html')
  if (executablePath && existsSync(distIndex)) {
    // memory_set approved again with 3-day expiry via API for UI filter; two entries pending for UI bulk restore.
    assert.equal((await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_set', kind: 'tool' }) })).status, 200)
    assert.equal(
      (await api<Json>('/api/tool-description-gate/approve', {
        method: 'POST',
        body: JSON.stringify({ tool: 'memory_set', kind: 'tool', expiresAt: new Date(Date.now() + 3 * DAY).toISOString() }),
      })).status,
      200,
    )
    assert.equal((await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_get', kind: 'tool' }) })).status, 200)
    assert.equal((await api<Json>('/api/tool-description-gate/unapprove', { method: 'POST', body: JSON.stringify({ tool: 'memory_list', kind: 'tool' }) })).status, 200)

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

    // Expiry edit control on an approved entry.
    const expiryInput = page.locator('[data-approved-expiry-input="tool:memory_set"]').first()
    await expiryInput.waitFor({ state: 'attached', timeout: 20_000 })
    assert.ok((await expiryInput.inputValue()).length > 8, 'approved entry shows its current expiry')
    const newExpiryMs = Date.now() + 5 * DAY
    await expiryInput.fill(toLocalInput(newExpiryMs))
    await page.locator('[data-approved-expiry-save="tool:memory_set"]').first().click()
    let updatedSet: Json | null = null
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const approvedNow = await api<Json>('/api/tool-description-gate/approved')
      updatedSet = (approvedNow.body.approved as Json[]).find((item) => (item.subject ?? item.tool) === 'memory_set') ?? null
      if (updatedSet?.expiresAt && Math.abs(Date.parse(updatedSet.expiresAt) - newExpiryMs) < 120_000) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    assert.ok(updatedSet?.expiresAt, 'panel expiry edit saved a new expiry')
    assert.ok(Math.abs(Date.parse(updatedSet!.expiresAt) - newExpiryMs) < 120_000)
    assert.equal(updatedSet?.source, 'approval', 'panel expiry edit kept approval source')
    const uiExpiryAudit = await api<Json>('/api/config-audit?limit=60&category=trusted_description&target=memory_set')
    assert.ok((uiExpiryAudit.body.entries as Json[]).some((entry) => entry.action === 'extend'), 'panel expiry edit audited as extend')

    // expiringSoon filter in the panel: 1-day window hides 5-day entry, 7-day window shows it.
    const expiringFilter = page.locator('[data-approved-expiring-filter]').first()
    await expiringFilter.check()
    const daysInput = page.locator('[data-approved-expiring-days]').first()
    await daysInput.fill('1')
    await page.waitForFunction(() => !document.querySelector('[data-approved-item="tool:memory_set"]'))
    await daysInput.fill('7')
    await page.locator('[data-approved-item="tool:memory_set"]').first().waitFor({ state: 'attached', timeout: 20_000 })
    await expiringFilter.uncheck()

    // Bulk restore via checkboxes.
    const getCheckbox = page.locator('[data-pending-restore-checkbox="tool:memory_get"]').first()
    await getCheckbox.waitFor({ state: 'attached', timeout: 20_000 })
    await getCheckbox.check()
    await page.locator('[data-pending-restore-checkbox="tool:memory_list"]').first().check()
    const restoreButton = page.locator('[data-restore-selected]').first()
    assert.equal(await restoreButton.isDisabled(), false, 'bulk restore button enables after selection')
    await restoreButton.click()
    const restoreFeedback = page.locator('[data-restore-batch-feedback]').first()
    await restoreFeedback.waitFor({ state: 'attached', timeout: 20_000 })
    assert.match(await restoreFeedback.innerText(), /Restored: 2, failed: 0/, 'panel shows bulk restore result')
    const afterUiRestore = await api<Json>('/api/tool-description-gate/approved')
    for (const name of ['memory_get', 'memory_list']) {
      const entry = (afterUiRestore.body.approved as Json[]).find((item) => (item.subject ?? item.tool) === name)
      assert.equal(entry?.source, 'restore', `${name} restored from the panel`)
    }
    console.log('PASS R556 gate expiry/restore/filter: PATCH extend keeps approval+audits, expiringSoon filter, partial bulk restore and Chromium expiry edit+filter+bulk restore verified')
  } else {
    const source = await readFile(join(process.cwd(), 'src', 'components', 'ConfigAuditPanel.tsx'), 'utf8')
    assert.ok(source.includes('data-approved-expiry-input'))
    assert.ok(source.includes('data-restore-selected'))
    assert.ok(source.includes('data-approved-expiring-filter'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R556 gate expiry/restore/filter: PATCH extend keeps approval+audits, expiringSoon filter, partial bulk restore and UI source fallback (${reason})`)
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
