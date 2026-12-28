/**
 * R554 config audit signing verify CLI and panel key rotation.
 *
 * Covers:
 * - rotation API writes audit rows with before/after key metadata and never
 *   writes secrets (generated secret returned once, audit stays clean);
 * - signing uses the new active key, old key verification is accepted during
 *   the transition window;
 * - CLI scripts/verify-config-audit.mts verifies JSONL and XLSX with a keyring,
 *   reports readable VALID/INVALID output and exit codes (valid=0, bad
 *   signature/unknown keyId=1, usage=2);
 * - real Chromium UI rotates the key from the signing panel and the audit log
 *   records the change, or explicit source fallback without Chromium/dist.
 *
 * Run from console/:
 *   npx tsx tests/r554-audit-cli-rotation.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, any>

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

const SECRET1 = 'r554-secret-one-0123456789'
const SECRET2 = 'r554-secret-two-9876543210'
const SECRET_UI = 'r554-secret-ui-abcdefghij'
const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r554-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r554-audit-ws-'))
const adminToken = 'r554-audit-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
const tsxBin = join(process.cwd(), 'node_modules', '.bin', tsx)
let server: ChildProcess | null = null
let browser: Awaited<ReturnType<typeof import('playwright-core').chromium.launch>> | null = null

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(tsxBin, ['scripts/verify-config-audit.mts', ...args], {
    cwd: process.cwd(),
    env: { ...process.env },
    encoding: 'utf8',
  })
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

try {
  server = spawn(tsxBin, ['server.ts'], {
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
  const exportAudit = async (format: 'jsonl' | 'xlsx' | 'csv'): Promise<{ body: Buffer; signature: string; keyId: string; text?: string }> => {
    const res = await fetch(`${base}/api/config-audit?limit=50&format=${format}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(res.status, 200)
    const body = Buffer.from(await res.arrayBuffer())
    return {
      body,
      signature: String(res.headers.get('x-config-audit-signature') ?? ''),
      keyId: String(res.headers.get('x-config-audit-signature-key-id') ?? ''),
      text: format === 'xlsx' ? undefined : body.toString('utf8'),
    }
  }

  // ---- 1. First rotation and signed export ----
  const initial = await api<Json>('/api/config-audit/signing-keys')
  assert.equal(initial.status, 200)
  assert.equal(initial.body.source, 'none')
  assert.equal(initial.body.activeKeyId, null)
  const rotate1 = await api<Json>('/api/config-audit/rotate-key', {
    method: 'POST',
    body: JSON.stringify({ newKeyId: 'k1', newSecret: SECRET1 }),
  })
  assert.equal(rotate1.status, 200, JSON.stringify(rotate1.body))
  assert.equal(rotate1.body.activeKeyId, 'k1')
  assert.equal(rotate1.body.source, 'store')
  assert.equal(rotate1.body.generatedSecret, undefined, 'explicit secret is not echoed')
  const export1 = await exportAudit('jsonl')
  assert.equal(export1.signature.startsWith('hmac-sha256='), true)
  assert.equal(export1.keyId, 'k1')
  assert.ok((export1.text ?? '').length > 0)

  // ---- 2. Rotation with transition window; new key signs, old key still verifies ----
  const transitionUntil = new Date(Date.now() + 24 * 60 * 60_000).toISOString()
  const rotate2 = await api<Json>('/api/config-audit/rotate-key', {
    method: 'POST',
    body: JSON.stringify({ newKeyId: 'k2', newSecret: SECRET2, transitionUntil }),
  })
  assert.equal(rotate2.status, 200, JSON.stringify(rotate2.body))
  assert.equal(rotate2.body.activeKeyId, 'k2')
  assert.deepEqual(rotate2.body.keyIds, ['k1', 'k2'])
  assert.equal(rotate2.body.transitionUntil, transitionUntil)
  assert.equal(rotate2.body.transitionActive, true)
  const export2 = await exportAudit('jsonl')
  assert.equal(export2.keyId, 'k2', 'new export is signed with active key k2')
  const exportXlsx = await exportAudit('xlsx')
  assert.equal(exportXlsx.keyId, 'k2')
  assert.equal(exportXlsx.body.subarray(0, 2).toString('latin1'), 'PK', 'xlsx body is a zip container')

  const oldVerify = await api<Json>('/api/config-audit/verify', {
    method: 'POST',
    body: JSON.stringify({ body: export1.text, signature: export1.signature, keyId: 'k1' }),
  })
  assert.equal(oldVerify.status, 200)
  assert.equal(oldVerify.body.valid, true, JSON.stringify(oldVerify.body))
  assert.equal(oldVerify.body.acceptedOldKey, true)
  assert.equal(oldVerify.body.usedOldKey, true)
  assert.equal(oldVerify.body.keyId, 'k1')

  // Rotation audit: before/after key metadata, no secrets.
  const auditKeys = await api<Json>('/api/config-audit?limit=60&category=key&target=config-audit.signing-key')
  const rotateRows = (auditKeys.body.entries as Json[]).filter((entry) => entry.action === 'rotate')
  assert.ok(rotateRows.length >= 2, 'rotation audit rows exist')
  const auditText = JSON.stringify(auditKeys.body)
  assert.equal(auditText.includes(SECRET1), false, 'audit does not contain key secret 1')
  assert.equal(auditText.includes(SECRET2), false, 'audit does not contain key secret 2')
  assert.equal(auditText.includes(transitionUntil) || auditKeys.body.entries.some((entry: Json) => entry.after?.transitionUntil === transitionUntil), true)

  // Generated secret rotation: returned once, audited without secret.
  const rotateGen = await api<Json>('/api/config-audit/rotate-key', {
    method: 'POST',
    body: JSON.stringify({ newKeyId: 'kgen' }),
  })
  assert.equal(rotateGen.status, 200, JSON.stringify(rotateGen.body))
  assert.equal(typeof rotateGen.body.generatedSecret, 'string')
  assert.ok(String(rotateGen.body.generatedSecret).length >= 16)
  const auditAfterGen = await api<Json>('/api/config-audit?limit=80&category=key&target=config-audit.signing-key')
  assert.equal(JSON.stringify(auditAfterGen.body).includes(String(rotateGen.body.generatedSecret)), false, 'generated secret never appears in audit')
  // Rotate back to k2 with an explicit secret for deterministic CLI keyring below.
  const rotateBack = await api<Json>('/api/config-audit/rotate-key', {
    method: 'POST',
    body: JSON.stringify({ newKeyId: 'k3', newSecret: SECRET2, transitionUntil }),
  })
  assert.equal(rotateBack.status, 200, JSON.stringify(rotateBack.body))
  // k2 and k3 share SECRET2 for CLI keyring; produce deterministic exports signed k3.
  const exportFinal = await exportAudit('jsonl')
  assert.equal(exportFinal.keyId, 'k3')
  const exportXlsxFinal = await exportAudit('xlsx')
  assert.equal(exportXlsxFinal.keyId, 'k3')

  // ---- 3. CLI verification (JSONL + XLSX, valid/wrong/unknown, exit codes) ----
  const work = await mkdtemp(join(tmpdir(), 'r554-audit-cli-'))
  try {
    const jsonlPath = join(work, 'audit.jsonl')
    const xlsxPath = join(work, 'audit.xlsx')
    const sigPath = join(work, 'audit.sig')
    const keyringPath = join(work, 'keyring.json')
    await writeFile(jsonlPath, exportFinal.body)
    await writeFile(xlsxPath, exportXlsxFinal.body)
    await writeFile(sigPath, `${exportFinal.signature}\n`)
    await writeFile(keyringPath, JSON.stringify({ k3: SECRET2, k2: SECRET2, k1: SECRET1 }))

    const validJsonl = runCli([
      '--file', jsonlPath,
      '--signature-file', sigPath,
      '--keyring-file', keyringPath,
      '--key-id', 'k3',
      '--active-key-id', 'k3',
    ])
    assert.equal(validJsonl.status, 0, `${validJsonl.stdout} ${validJsonl.stderr}`)
    assert.match(validJsonl.stdout, /^VALID /)
    assert.match(validJsonl.stdout, /keyId=k3/)
    assert.match(validJsonl.stdout, /activeKeyId=k3/)

    const validXlsx = runCli([
      '--file', xlsxPath,
      '--signature', exportXlsxFinal.signature,
      '--keyring', JSON.stringify({ k3: SECRET2 }),
      '--key-id', 'k3',
    ])
    assert.equal(validXlsx.status, 0, `${validXlsx.stdout} ${validXlsx.stderr}`)
    assert.match(validXlsx.stdout, /^VALID /)
    assert.match(validXlsx.stdout, /keyId=k3/)

    const oldKeyCli = runCli([
      '--file', join(work, 'old.jsonl'),
      '--signature', export1.signature,
      '--key', SECRET1,
      '--key-id', 'k1',
    ])
    assert.equal(oldKeyCli.status, 2, 'missing file is a usage/file error (exit 2)')
    assert.match(oldKeyCli.stderr, /USAGE/)

    const badSig = exportFinal.signature.replace(/[0-9a-f]$/, (char) => (char === '0' ? '1' : '0'))
    const invalid = runCli(['--file', jsonlPath, '--signature', badSig, '--key', SECRET2, '--key-id', 'k3'])
    assert.equal(invalid.status, 1, `${invalid.stdout} ${invalid.stderr}`)
    assert.match(invalid.stdout, /^INVALID /)
    assert.match(invalid.stdout, /error=invalid-signature/)

    const unknown = runCli([
      '--file', jsonlPath,
      '--signature', exportFinal.signature,
      '--keyring', JSON.stringify({ other: SECRET2 }),
      '--key-id', 'k3',
      '--active-key-id', 'other',
    ])
    assert.equal(unknown.status, 1, `${unknown.stdout} ${unknown.stderr}`)
    assert.match(unknown.stdout, /^INVALID /)
    assert.match(unknown.stdout, /error=unknown-key-id/)

    const wrongXlsx = runCli(['--file', xlsxPath, '--signature', badSig, '--key', SECRET2, '--key-id', 'k3'])
    assert.equal(wrongXlsx.status, 1)
    assert.match(wrongXlsx.stdout, /^INVALID /)
  } finally {
    await rm(work, { recursive: true, force: true })
  }

  // ---- 4. Real Chromium UI: signing panel rotation + audit entry ----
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
    if ((await approvalsNav.count()) > 0) {
      await approvalsNav.evaluate((element) => (element as HTMLElement).click())
    } else {
      await page.goto(`${base}/?lang=en&view=approvals`, { waitUntil: 'domcontentloaded' })
    }
    const panel = page.locator('[data-signing-panel]').first()
    await panel.waitFor({ state: 'attached', timeout: 20_000 })
    await page.locator('[data-signing-active-key="k3"]').first().waitFor({ state: 'attached', timeout: 20_000 })
    await page.locator('[data-signing-new-key-id]').first().fill('k-ui')
    await page.locator('[data-signing-new-secret]').first().fill(SECRET_UI)
    await page.locator('[data-signing-rotate]').first().click()
    await page.locator('[data-signing-active-key="k-ui"]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const feedback = page.locator('[data-signing-feedback]').first()
    await feedback.waitFor({ state: 'attached', timeout: 20_000 })
    assert.match(await feedback.innerText(), /k-ui/, 'panel feedback names the rotated key')
    const keysText = await page.locator('[data-signing-key-ids]').first().innerText()
    assert.match(keysText, /k-ui/, 'panel lists rotated key id')
    const uiAudit = await api<Json>('/api/config-audit?limit=80&category=key&target=config-audit.signing-key')
    const uiRow = (uiAudit.body.entries as Json[]).find((entry) => entry.action === 'rotate' && entry.note === 'k-ui')
    assert.ok(uiRow, 'panel rotation wrote audit row')
    assert.equal(uiRow.after?.activeKeyId, 'k-ui')
    assert.equal(JSON.stringify(uiAudit.body).includes(SECRET_UI), false, 'panel secret is not in audit')
    console.log('PASS R554 audit CLI/rotation: signed JSONL/XLSX verify, bad signature, unknown keyId, old-key transition and Chromium panel rotation+audit verified')
  } else {
    const panelSource = await readFile(join(process.cwd(), 'src', 'components', 'ConfigAuditSigningPanel.tsx'), 'utf8')
    assert.ok(panelSource.includes('data-signing-panel'))
    assert.ok(panelSource.includes('data-signing-rotate'))
    assert.ok(panelSource.includes('data-signing-active-key'))
    const reason = !executablePath ? 'Chromium binary unavailable' : 'console client bundle dist/index.html unavailable'
    console.log(`PASS R554 audit CLI/rotation: signed JSONL/XLSX verify, bad signature, unknown keyId, old-key transition, UI source fallback (${reason})`)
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
