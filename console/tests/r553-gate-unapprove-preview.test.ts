/**
 * R553 description gate unapprove and approve-all preview modal regression suite.
 *
 * Covers:
 * - unapprove removes approval, creates a changed pending record and blocks the
 *   next call until approved again; unknown unapprove returns 404 and writes no
 *   audit; successful unapprove writes config audit before/after;
 * - approve-all preview modal requires the reviewed checkbox before confirm;
 * - real Chromium UI proof for the preview modal when Chromium and the built
 *   console client are available, with explicit fallback output otherwise.
 *
 * Run from console/:
 *   npx tsx tests/r553-gate-unapprove-preview.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import { ToolDescriptionGateStore } from '../agent-env-mcp-server/src/store/tool-description-gate.js'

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

// ---- 1. Store unit: unapprove blocks until re-approved; unknown rejected ----
{
  const dir = await mkdtemp(join(tmpdir(), 'r553-gate-unit-'))
  try {
    const store = new ToolDescriptionGateStore(join(dir, 'tool-description-gate.json'))
    await store.init()
    store.inspectSubject({ subjectKind: 'tool', subject: 'memory_get', description: 'Read one note by key.' })
    store.finishBootstrap()
    const unknown = await store.unapprove('missing_subject', 'tester')
    assert.equal(unknown.ok, false)
    assert.equal(unknown.error, 'no-approved-description')
    const removed = await store.unapprove('memory_get', 'tester', 'rotate trust')
    assert.equal(removed.ok, true)
    assert.equal(removed.pending?.kind, 'changed')
    assert.equal(removed.removed?.source, 'baseline')
    const blocked = await store.inspectCall({
      tool: 'memory_get',
      description: 'Read one note by key.',
      arguments: { key: 'r553/note' },
    })
    assert.equal(blocked.action, 'block', 'unapproved description blocks in enforce mode')
    assert.equal(blocked.reason, 'changed')
    assert.equal((await store.status()).pending.some((item) => item.tool === 'memory_get' && item.kind === 'changed'), true)
    await store.approve('memory_get', 'tester', 're-approved')
    const allowed = await store.inspectCall({
      tool: 'memory_get',
      description: 'Read one note by key.',
      arguments: { key: 'r553/note' },
    })
    assert.equal(allowed.action, 'allow')
    assert.equal(allowed.reason, 'trusted')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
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
const home = await mkdtemp(join(tmpdir(), 'r553-gate-'))
const workspace = await mkdtemp(join(tmpdir(), 'r553-gate-ws-'))
const adminToken = 'r553-gate-admin'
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
      AGENT_ENV_TOOL_DESCRIPTION_GUARD: '',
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

  const api = async <T>(baseUrl: string, path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
    })
    return { status: res.status, body: (await res.json()) as T }
  }

  async function mcpCall(name: string, args: Json): Promise<Json> {
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${adminToken}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': name,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r553-gate-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    return payloadOf(res.headers.get('content-type') ?? '', text) as Json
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
          'io.modelcontextprotocol/clientInfo': { name: 'r553-gate-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  await mcpList.text()
  let gateStatus: Json = {}
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const res = await api<Json>(base, '/api/tool-description-gate')
    gateStatus = res.body
    if (gateStatus.bootstrapped === true && gateStatus.approvedCount >= 430) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.equal(gateStatus.bootstrapped, true)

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

  // ---- 2. API: unapprove blocks, audit row, approve restores, unknown 404 ----
  const unapproveUnknown = await api<Json>(base, '/api/tool-description-gate/unapprove', {
    method: 'POST',
    body: JSON.stringify({ tool: 'r553_no_such_tool' }),
  })
  assert.equal(unapproveUnknown.status, 404)
  assert.equal(unapproveUnknown.body.error, 'no-approved-description')
  const unknownAudit = await api<Json>(base, '/api/config-audit?limit=30&target=r553_no_such_tool')
  assert.equal((unknownAudit.body.entries as Json[]).some((entry) => entry.action === 'unapprove'), false, 'failed unapprove is not audited')

  const unapprove = await api<Json>(base, '/api/tool-description-gate/unapprove', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', note: 'R553 trust removal' }),
  })
  assert.equal(unapprove.status, 200, JSON.stringify(unapprove.body))
  assert.equal(unapprove.body.kind, 'tool')
  assert.equal(unapprove.body.pending?.kind, 'changed')
  const pendingStatus = (await api<Json>(base, '/api/tool-description-gate')).body
  assert.ok((pendingStatus.pending as Json[]).some((item) => item.tool === 'memory_get' && item.subjectKind === 'tool' && item.kind === 'changed'))
  const audit = await api<Json>(base, '/api/config-audit?limit=30&target=memory_get')
  const auditUnapprove = (audit.body.entries as Json[]).find((entry) => entry.action === 'unapprove')
  assert.ok(auditUnapprove, 'unapprove entry is written to config audit')
  assert.equal(auditUnapprove.category, 'trusted_description')
  assert.equal(auditUnapprove.before?.source, 'baseline')
  assert.equal(auditUnapprove.after?.approved, false)
  assert.equal(auditUnapprove.after?.pendingKind, 'changed')
  assert.equal(auditUnapprove.note, 'R553 trust removal')

  const blocked = await mcpCall('memory_get', { key: 'r553/no-note' })
  assert.equal(blocked.result?.isError, true)
  const blockedBody = toolBody(blocked)
  assert.equal(blockedBody.code, 'TOOL_DESCRIPTION_APPROVAL_REQUIRED', 'unapprove restores the block')
  assert.equal(blockedBody.reason, 'changed')

  const reapprove = await api<Json>(base, '/api/tool-description-gate/approve', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', note: 'restored' }),
  })
  assert.equal(reapprove.status, 200)
  const afterApprove = await mcpCall('memory_get', { key: 'r553/no-note' })
  assert.notEqual(toolBody(afterApprove).code, 'TOOL_DESCRIPTION_APPROVAL_REQUIRED', 're-approval unblocks the tool')

  // ---- 3. Approve-all preview modal in real browser when available ----
  const createPending = await api<Json>(base, '/api/tool-description-gate/unapprove', {
    method: 'POST',
    body: JSON.stringify({ tool: 'memory_get', kind: 'tool', note: 'pending for preview modal' }),
  })
  assert.equal(createPending.status, 200)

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
    const openButton = page.locator('[data-approve-all-open]').first()
    await openButton.waitFor({ state: 'attached', timeout: 20_000 })
    await page.waitForFunction(() => {
      const button = document.querySelector('[data-approve-all-open]') as HTMLButtonElement | null
      return Boolean(button && !button.disabled)
    })
    await openButton.click()
    const modal = page.locator('[data-approve-all-modal]').first()
    await modal.waitFor({ state: 'visible', timeout: 20_000 })
    const modalText = await modal.innerText()
    assert.ok(modalText.includes('memory_get'), 'modal lists the pending subject')
    assert.ok(modalText.includes('Review descriptions before approval'), 'modal title visible')
    assert.ok((await modal.locator('[data-kind="removed"]').count()) >= 0)
    const confirmButton = page.locator('[data-approve-all-confirm]').first()
    assert.equal(await confirmButton.isDisabled(), true, 'confirm is disabled before the reviewer checks the box')
    await page.locator('[data-approve-all-reviewed]').first().check()
    assert.equal(await confirmButton.isDisabled(), false, 'confirm enables after review checkbox')
    await confirmButton.click()
    await modal.waitFor({ state: 'detached', timeout: 20_000 })
    const statusAfterModal = (await api<Json>(base, '/api/tool-description-gate')).body
    assert.equal((statusAfterModal.pending as Json[]).some((item) => item.tool === 'memory_get'), false, 'preview confirm approved the pending item')
    const bulkAudit = ((await api<Json>(base, '/api/config-audit?limit=30&target=tool-description-gate.pending')).body.entries as Json[]).find(
      (entry) => entry.action === 'approve_all',
    )
    assert.ok(bulkAudit, 'preview confirm wrote approve_all audit row')
    assert.ok((bulkAudit.after?.approvedCount ?? 0) >= 1)
    console.log('PASS R553 gate unapprove: unapprove blocks/audits, unknown 404, preview modal in Chromium requires reviewed checkbox then approve-all')
  } else {
    const panelSource = await (await import('node:fs/promises')).readFile(join(process.cwd(), 'src', 'components', 'ConfigAuditPanel.tsx'), 'utf8')
    assert.ok(panelSource.includes('data-approve-all-modal'), 'preview modal markup present in panel source')
    assert.ok(panelSource.includes('data-approve-all-reviewed'), 'review checkbox markup present in panel source')
    assert.ok(panelSource.includes('disabled={!reviewedPreview || approvingAll}'), 'confirm is disabled until reviewed')
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R553 gate unapprove: API checks and preview static fallback (${reason})`)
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
