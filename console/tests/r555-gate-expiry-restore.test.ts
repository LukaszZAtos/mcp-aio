/**
 * R555 description gate approval expiry and one-click restore.
 *
 * Run from console/:
 *   npx tsx tests/r555-gate-expiry-restore.test.ts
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
function toolBody(payload: Json): Json {
  const text = ((payload.result?.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n')
  try {
    return JSON.parse(text) as Json
  } catch {
    return { text }
  }
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r555-gate-'))
const workspace = await mkdtemp(join(tmpdir(), 'r555-gate-ws-'))
const adminToken = 'r555-gate-admin'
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
  async function callTool(tool: string, args: Json): Promise<Json> {
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${adminToken}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': tool,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: tool,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r555-gate-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    return payloadOf(res.headers.get('content-type') ?? '', await res.text())
  }

  // Bootstrap the gate with tools/list.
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
          'io.modelcontextprotocol/clientInfo': { name: 'r555-gate-test', version: '1.0.0' },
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

  // ---- 1. Invalid/non-expiring approval behavior ----
  const unapproveMemorySet = await api<Json>('/api/tool-description-gate/unapprove', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_set', kind: 'tool' }),
  })
  assert.equal(unapproveMemorySet.status, 200, JSON.stringify(unapproveMemorySet.body))
  const badExpiry = await api<Json>('/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_set', kind: 'tool', expiresAt: new Date(Date.now() - 60_000).toISOString() }),
  })
  assert.equal(badExpiry.status, 400)
  assert.equal(badExpiry.body.error, 'invalid-tool-description-expires-at')
  const badStringExpiry = await api<Json>('/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_set', kind: 'tool', expiresAt: 'not-a-date' }),
  })
  assert.equal(badStringExpiry.status, 400)
  assert.equal(badStringExpiry.body.error, 'invalid-tool-description-expires-at')
  const noExpiryApprove = await api<Json>('/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_set', kind: 'tool', note: 'no expiry stays like before' }),
  })
  assert.equal(noExpiryApprove.status, 200, JSON.stringify(noExpiryApprove.body))
  assert.equal(noExpiryApprove.body.approved?.expiresAt, null)
  const approvedNoExpiry = await api<Json>('/api/tool-description-gate/approved')
  const memorySetEntry = (approvedNoExpiry.body.approved as Json[]).find((item) => (item.subject ?? item.tool) === 'memory_set')
  assert.ok(memorySetEntry, 'approved entry without expiry remains approved')
  assert.equal(memorySetEntry?.expiresAt, null)

  // ---- 2. Scheduled approval expires into pending and writes one audit row ----
  const unapproveMemoryGet = await api<Json>('/api/tool-description-gate/unapprove', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool' }),
  })
  assert.equal(unapproveMemoryGet.status, 200)
  const expiresAt = new Date(Date.now() + 1200).toISOString()
  const approveTimed = await api<Json>('/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', expiresAt, note: 'short approval' }),
  })
  assert.equal(approveTimed.status, 200, JSON.stringify(approveTimed.body))
  assert.equal(approveTimed.body.approved?.expiresAt, expiresAt)
  const afterTimed = await api<Json>('/api/tool-description-gate/approved')
  const timedEntry = (afterTimed.body.approved as Json[]).find((item) => (item.subject ?? item.tool) === 'memory_get')
  assert.equal(timedEntry?.expiresAt, expiresAt)
  const beforeExpiryCall = await callTool('memory_get', { key: 'r555-expiry-before' })
  assert.notEqual(toolBody(beforeExpiryCall).code, 'TOOL_DESCRIPTION_APPROVAL_REQUIRED')

  await new Promise((resolve) => setTimeout(resolve, 1600))
  const afterExpiryStatus = await api<Json>('/api/tool-description-gate')
  assert.equal(afterExpiryStatus.status, 200)
  const pendingExpired = (afterExpiryStatus.body.pending as Json[]).find(
    (item) => (item.subject ?? item.tool) === 'memory_get' && (item.subjectKind ?? 'tool') === 'tool',
  )
  assert.ok(pendingExpired, 'expired approval returns to pending')
  assert.equal(pendingExpired?.kind, 'changed')
  const approvedAfterExpiry = await api<Json>('/api/tool-description-gate/approved')
  assert.equal(
    (approvedAfterExpiry.body.approved as Json[]).some((item) => (item.subject ?? item.tool) === 'memory_get'),
    false,
    'expired entry removed from approved list',
  )
  const blocked = await callTool('memory_get', { key: 'r555-expiry-blocked' })
  assert.equal(toolBody(blocked).code, 'TOOL_DESCRIPTION_APPROVAL_REQUIRED', 'expired description blocks the tool')
  const auditExpire = await api<Json>('/api/config-audit?limit=60&category=trusted_description&target=memory_get')
  const expireRows = (auditExpire.body.entries as Json[]).filter((entry) => entry.action === 'expire')
  assert.equal(expireRows.length, 1, 'one expire audit row written')
  assert.equal(expireRows[0].actor, 'system:tool-description-expiry')
  assert.equal(expireRows[0].before?.expiresAt, expiresAt)
  assert.equal(expireRows[0].after?.pendingKind, 'changed')
  assert.equal(expireRows[0].after?.approved, false)
  await api<Json>('/api/tool-description-gate')
  await api<Json>('/api/config-audit?limit=60&category=trusted_description')
  const auditExpireAgain = await api<Json>('/api/config-audit?limit=60&category=trusted_description&target=memory_get')
  assert.equal(
    (auditExpireAgain.body.entries as Json[]).filter((entry) => entry.action === 'expire').length,
    1,
    'expiry audit is not repeated',
  )

  // ---- 3. Restore one click unblocks and audits ----
  const restore = await api<Json>('/api/tool-description-gate/restore', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', note: 'R555 restore' }),
  })
  assert.equal(restore.status, 200, JSON.stringify(restore.body))
  assert.equal(restore.body.approved?.source, 'restore')
  assert.equal(restore.body.approved?.hash, expireRows[0].before?.hash)
  const restoredStatus = await api<Json>('/api/tool-description-gate')
  assert.equal(
    (restoredStatus.body.pending as Json[]).some((item) => (item.subject ?? item.tool) === 'memory_get'),
    false,
    'restore removes pending entry',
  )
  const auditRestore = await api<Json>('/api/config-audit?limit=60&category=trusted_description&target=memory_get')
  const restoreRows = (auditRestore.body.entries as Json[]).filter((entry) => entry.action === 'restore')
  assert.equal(restoreRows.length, 1, 'restore writes audit row')
  assert.equal(restoreRows[0].after?.approved, true)
  assert.equal(restoreRows[0].after?.source, 'restore')
  assert.equal(restoreRows[0].before?.pendingKind, 'changed')
  const afterRestoreCall = await callTool('memory_get', { key: 'r555-restore-allowed' })
  const afterBody = toolBody(afterRestoreCall)
  assert.notEqual(afterBody.code, 'TOOL_DESCRIPTION_APPROVAL_REQUIRED', 'restore unblocks the tool')
  assert.ok(!JSON.stringify(afterRestoreCall).includes('TOOL_DESCRIPTION_APPROVAL_REQUIRED'))

  // ---- 4. Real Chromium UI: expiry input and restore button ----
  const executablePath = findChromium()
  const distIndex = join(process.cwd(), 'dist', 'index.html')
  if (executablePath && existsSync(distIndex)) {
    // Prepare a pending changed entry for memory_set so the panel shows Restore.
    const unapproveForUi = await api<Json>('/api/tool-description-gate/unapprove', {
      method: 'POST',
      body: JSON.stringify({ tool: 'memory_set', kind: 'tool' }),
    })
    assert.equal(unapproveForUi.status, 200, JSON.stringify(unapproveForUi.body))
    const { chromium } = await import('playwright-core')
    const launchEnv: Record<string, string | undefined> = { ...process.env }
    const localLibs = '/tmp/pwlibs/usr/lib/x86_64-linux-gnu'
    if (existsSync(localLibs)) launchEnv.LD_LIBRARY_PATH = launchEnv.LD_LIBRARY_PATH ? `${localLibs}:${launchEnv.LD_LIBRARY_PATH}` : localLibs
    if (existsSync('/tmp/pwfonts/fonts.conf')) {
      launchEnv.FONTCONFIG_FILE = '/tmp/pwfonts/fonts.conf'
      launchEnv.FONTCONFIG_PATH = '/tmp/pwfonts'
    }
    browser = await chromium.launch({ executablePath, env: launchEnv })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1300 }, reducedMotion: 'reduce', locale: 'en' })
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
    await page.locator('[data-gate-expiry]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const restoreButton = page.locator('[data-gate-restore="tool:memory_set"]').first()
    await restoreButton.waitFor({ state: 'attached', timeout: 20_000 })
    await restoreButton.click()
    await page.waitForFunction(() => document.body.innerText.includes('Restored previous approval: memory_set'))
    const afterUi = await api<Json>('/api/tool-description-gate/approved')
    const restoredUi = (afterUi.body.approved as Json[]).find((item) => (item.subject ?? item.tool) === 'memory_set')
    assert.equal(restoredUi?.source, 'restore', 'panel restore writes restored approval')
    const uiAudit = await api<Json>('/api/config-audit?limit=60&category=trusted_description&target=memory_set')
    assert.ok(
      (uiAudit.body.entries as Json[]).some((entry) => entry.action === 'restore' && entry.after?.source === 'restore'),
      'panel restore writes audit row',
    )
    const uiCall = await callTool('memory_set', { key: 'r555-ui-restore', value: 'ok' })
    assert.notEqual(toolBody(uiCall).code, 'TOOL_DESCRIPTION_APPROVAL_REQUIRED', 'panel restore unblocks the tool')
    console.log('PASS R555 gate expiry/restore: expiry returns to pending+blocks+audits once, no-expiry unchanged, restore unblocks+audits, Chromium expiry input and restore verified')
  } else {
    const panelSource = await readFile(join(process.cwd(), 'src', 'components', 'ConfigAuditPanel.tsx'), 'utf8')
    assert.ok(panelSource.includes('data-gate-expiry'))
    assert.ok(panelSource.includes('data-gate-restore'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R555 gate expiry/restore: expiry returns to pending+blocks+audits once, no-expiry unchanged, restore unblocks+audits, UI source fallback (${reason})`)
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
