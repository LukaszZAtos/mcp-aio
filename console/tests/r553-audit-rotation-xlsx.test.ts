/**
 * R553 config audit HMAC key rotation, keyId header, old-key transition
 * verification and XLSX export regression suite.
 *
 * Covers:
 * - export signed with the active key and X-Config-Audit-Signature-Key-Id;
 * - verification endpoint accepts the active key, accepts an old key during
 *   the transition period (with usedOldKey/acceptedOldKey), rejects bad keyId,
 *   bad signature and old key after the transition deadline;
 * - XLSX export is a valid ZIP workbook with config audit rows, signed with
 *   the active key (verified with Python zipfile when available).
 *
 * Run from console/:
 *   npx tsx tests/r553-audit-rotation-xlsx.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { verifyConfigAuditSignature } from '../agent-env-mcp-server/src/lib/config-audit-signing.js'

type Json = Record<string, any>

function sig(secret: string, body: string | Buffer): string {
  return `hmac-sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
}

// ---- 1. Unit: old key rejected after the transition deadline ----
{
  const saved = {
    keys: process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS,
    old: process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEYS,
    id: process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID,
    legacy: process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY,
    transition: process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_TRANSITION_UNTIL,
  }
  try {
    delete process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY
    delete process.env.CONFIG_AUDIT_HMAC_KEY
    delete process.env.AGENT_ENV_CONFIG_AUDIT_SIGNING_KEY
    process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS = JSON.stringify({ 'k-new': 'new-secret' })
    process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEYS = JSON.stringify({ 'k-old': 'old-secret' })
    process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID = 'k-new'
    process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_TRANSITION_UNTIL = new Date(Date.now() - 60_000).toISOString()
    const body = '{"id":"cfa_1"}\n'
    const oldResult = verifyConfigAuditSignature({
      body,
      signature: sig('old-secret', body),
      keyId: 'k-old',
    })
    assert.equal(oldResult.ok, false)
    assert.equal(oldResult.valid, false)
    assert.equal(oldResult.error, 'old-key-expired', 'old key rejected after transition deadline')
    assert.equal(oldResult.usedOldKey, true)
  } finally {
    const entries: Array<[string, string | undefined]> = [
      ['AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS', saved.keys],
      ['AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEYS', saved.old],
      ['AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID', saved.id],
      ['AGENT_ENV_CONFIG_AUDIT_HMAC_KEY', saved.legacy],
      ['AGENT_ENV_CONFIG_AUDIT_HMAC_TRANSITION_UNTIL', saved.transition],
    ]
    for (const [key, value] of entries) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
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

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r553-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r553-audit-ws-'))
const adminToken = 'r553-audit-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
try {
  const now = Date.now()
  const fixture = {
    id: 'cfa_r553_xlsx',
    at: new Date(now - 10 * 60_000).toISOString(),
    actor: 'fixture',
    actorRole: 'admin',
    category: 'flag',
    action: 'update',
    target: 'r553-xlsx-target',
    before: { mode: 'error' },
    after: { mode: 'log-only' },
    note: 'r553 rotation fixture',
  }
  await writeFile(join(home, 'config-audit.jsonl'), `${JSON.stringify(fixture)}\n`)
  const transitionUntil = new Date(now + 24 * 60 * 60_000).toISOString()
  server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_UI_TOKEN: adminToken,
      AGENT_ENV_DEMO: '',
      AGENT_ENV_SKILL_SYNC: '0',
      AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS: JSON.stringify({ 'k-new': 'r553-new-secret' }),
      AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEYS: JSON.stringify({ 'k-old': 'r553-old-secret' }),
      AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID: 'k-new',
      AGENT_ENV_CONFIG_AUDIT_HMAC_TRANSITION_UNTIL: transitionUntil,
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

  const keysMeta = await api<Json>('/api/config-audit/signing-keys')
  assert.equal(keysMeta.status, 200)
  assert.equal(keysMeta.body.activeKeyId, 'k-new')
  assert.deepEqual([...keysMeta.body.keyIds].sort(), ['k-new', 'k-old'])
  assert.equal(keysMeta.body.transitionActive, true)
  assert.equal(JSON.stringify(keysMeta.body).includes('secret'), false, 'signing metadata never exposes secrets')

  // Active key signs JSONL and keyId header is present.
  const res = await fetch(`${base}/api/config-audit?format=jsonl`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(res.status, 200)
  const body = await res.text()
  assert.equal(res.headers.get('x-config-audit-signature-key-id'), 'k-new', 'active keyId header present')
  assert.equal(res.headers.get('x-config-audit-signature'), sig('r553-new-secret', body), 'new key signature valid')
  assert.equal(res.headers.get('x-config-audit-signature') === sig('r553-old-secret', body), false)

  // Verify with active key.
  const verifyNew = await api<Json>('/api/config-audit/verify', {
    method: 'POST',
    body: JSON.stringify({ body, signature: sig('r553-new-secret', body), keyId: 'k-new' }),
  })
  assert.equal(verifyNew.status, 200)
  assert.equal(verifyNew.body.ok, true)
  assert.equal(verifyNew.body.valid, true)
  assert.equal(verifyNew.body.keyId, 'k-new')
  assert.equal(verifyNew.body.usedOldKey, false)
  assert.equal(verifyNew.body.acceptedOldKey, false)

  // Old key is accepted for verification during the transition period.
  const oldSignature = sig('r553-old-secret', body)
  const verifyOld = await api<Json>('/api/config-audit/verify', {
    method: 'POST',
    body: JSON.stringify({ body, signature: oldSignature, keyId: 'k-old' }),
  })
  assert.equal(verifyOld.status, 200)
  assert.equal(verifyOld.body.ok, true, JSON.stringify(verifyOld.body))
  assert.equal(verifyOld.body.valid, true)
  assert.equal(verifyOld.body.keyId, 'k-old')
  assert.equal(verifyOld.body.usedOldKey, true)
  assert.equal(verifyOld.body.acceptedOldKey, true)
  assert.equal(verifyOld.body.transitionUntil, transitionUntil)

  // Bad keyId and bad signature are rejected clearly.
  const badKeyId = await api<Json>('/api/config-audit/verify', {
    method: 'POST',
    body: JSON.stringify({ body, signature: oldSignature, keyId: 'k-missing' }),
  })
  assert.equal(badKeyId.status, 200)
  assert.equal(badKeyId.body.ok, false)
  assert.equal(badKeyId.body.valid, false)
  assert.equal(badKeyId.body.error, 'unknown-key-id')

  const badSignature = await api<Json>('/api/config-audit/verify', {
    method: 'POST',
    body: JSON.stringify({ body: `${body} `, signature: sig('r553-new-secret', body), keyId: 'k-new' }),
  })
  assert.equal(badSignature.status, 200)
  assert.equal(badSignature.body.ok, false)
  assert.equal(badSignature.body.error, 'invalid-signature')

  // ---- XLSX export: signed, valid ZIP workbook, rows readable ----
  const xlsxRes = await fetch(`${base}/api/config-audit?format=xlsx`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(xlsxRes.status, 200)
  assert.ok(String(xlsxRes.headers.get('content-type')).includes('spreadsheetml.sheet'))
  assert.match(String(xlsxRes.headers.get('content-disposition')), /attachment; filename="config-audit-\d{4}-\d{2}-\d{2}\.xlsx"/)
  assert.equal(xlsxRes.headers.get('x-config-audit-signature-key-id'), 'k-new')
  const xlsxBuffer = Buffer.from(await xlsxRes.arrayBuffer())
  assert.equal(xlsxBuffer.subarray(0, 2).toString('latin1'), 'PK', 'XLSX is a ZIP container')
  assert.equal(xlsxRes.headers.get('x-config-audit-signature'), sig('r553-new-secret', xlsxBuffer), 'XLSX bytes signed with active key')

  const xlsxPath = join(home, 'r553-config-audit.xlsx')
  await writeFile(xlsxPath, xlsxBuffer)
  const python = spawnSync(
    'python3',
    [
      '-c',
      [
        'import sys, zipfile',
        'z = zipfile.ZipFile(sys.argv[1])',
        'bad = z.testzip()',
        'assert bad is None, bad',
        'names = set(z.namelist())',
        'for name in ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml"]:',
        '    assert name in names, name',
        'xml = z.read("xl/worksheets/sheet1.xml").decode("utf-8")',
        'assert "r553-xlsx-target" in xml, xml[:400]',
        'assert "before" in xml and "after" in xml',
        'print("xlsx-ok")',
      ].join('\n'),
      xlsxPath,
    ],
    { encoding: 'utf8' },
  )
  if (python.error && (python.error as NodeJS.ErrnoException).code === 'ENOENT') {
    // Portable fallback when python3 is absent: check local ZIP entry names and XML sheet name.
    const raw = xlsxBuffer.toString('latin1')
    assert.ok(raw.includes('xl/worksheets/sheet1.xml'), 'worksheet entry present')
    assert.ok(raw.includes('[Content_Types].xml'), 'content types entry present')
  } else {
    assert.equal(python.status, 0, `python zipfile must open XLSX: ${python.stderr || python.stdout}`)
    assert.ok(python.stdout.includes('xlsx-ok'))
  }
  const sheetRaw = await readFile(xlsxPath)
  assert.ok(sheetRaw.length > 500, 'XLSX file has workbook content')
  console.log('PASS R553 audit rotation: new key signature + keyId, old key accepted in transition, bad keyId/signature errors, valid signed XLSX')
} finally {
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
