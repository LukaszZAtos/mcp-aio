/**
 * R552 config audit streaming CSV/JSONL export, HMAC signature, time filter,
 * retention stats and confirmed prune regression suite.
 *
 * Covers:
 * - JSONL and CSV exports stream chronological entries with correct headers;
 * - HMAC-SHA256 signature over exact response bytes: valid, wrong key and
 *   tampered body;
 * - from/to time filters and invalid filter error;
 * - empty export (empty JSONL body, CSV header only) still signed;
 * - retention stats panel API fields and prune confirmation (missing confirm
 *   rejected, confirmed prune removes expired entries and writes audit row).
 *
 * Run from console/:
 *   npx tsx tests/r552-audit-export.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, any>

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

function sign(body: string, key: string): string {
  return `hmac-sha256=${createHmac('sha256', key).update(body, 'utf8').digest('hex')}`
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r552-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r552-audit-ws-'))
const adminToken = 'r552-audit-admin'
const hmacKey = 'r552-audit-hmac-secret'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
try {
  const now = Date.now()
  const entry = (id: string, at: string, target: string, category: string): Json => ({
    id,
    at,
    actor: 'fixture',
    actorRole: 'admin',
    category,
    action: 'update',
    target,
    before: { value: 'old' },
    after: { value: 'new, "quoted"' },
    note: 'r552 fixture',
  })
  const e1 = entry('cfa_r552_old', new Date(now - 40 * 60_000).toISOString(), 'r552-old', 'flag')
  const e2 = entry('cfa_r552_mid', new Date(now - 20 * 60_000).toISOString(), 'r552-mid', 'flag')
  const e3 = entry('cfa_r552_new', new Date(now - 5 * 60_000).toISOString(), 'r552-new', 'limit')
  await writeFile(join(home, 'config-audit.jsonl'), [e1, e2, e3].map((row) => JSON.stringify(row)).join('\n') + '\n')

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
      AGENT_ENV_CONFIG_AUDIT_HMAC_KEY: hmacKey,
      AGENT_ENV_CONFIG_AUDIT_TTL_MS: String(60 * 60_000),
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

  const exportGet = async (path: string): Promise<Response> =>
    await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${adminToken}` } })

  // ---- JSONL stream + HMAC signature ----
  const jsonlRes = await exportGet('/api/config-audit?format=jsonl')
  assert.equal(jsonlRes.status, 200)
  assert.equal(jsonlRes.headers.get('content-type')?.split(';')[0], 'application/x-ndjson')
  assert.match(jsonlRes.headers.get('content-disposition') ?? '', /attachment; filename="config-audit-\d{4}-\d{2}-\d{2}\.jsonl"/)
  const jsonlBody = await jsonlRes.text()
  const jsonlSig = jsonlRes.headers.get('x-config-audit-signature')
  assert.equal(jsonlRes.headers.get('x-config-audit-signature-algorithm'), 'HMAC-SHA256')
  assert.equal(jsonlSig, sign(jsonlBody, hmacKey), 'valid HMAC signature over the JSONL body')
  assert.notEqual(jsonlSig, sign(jsonlBody, 'wrong-key'), 'wrong key does not match the header signature')
  assert.notEqual(sign(`${jsonlBody}x`, hmacKey), jsonlSig, 'tampered body does not match the header signature')
  const jsonlEntries = jsonlBody
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as Json)
  assert.deepEqual(
    jsonlEntries.map((row) => row.target),
    ['r552-old', 'r552-mid', 'r552-new'],
    'JSONL is chronological and keeps all entries in the window',
  )

  // ---- CSV stream + HMAC signature + RFC4180 escaping ----
  const csvRes = await exportGet('/api/config-audit?format=csv')
  assert.equal(csvRes.status, 200)
  assert.equal(csvRes.headers.get('content-type')?.split(';')[0], 'text/csv')
  assert.match(csvRes.headers.get('content-disposition') ?? '', /attachment; filename="config-audit-\d{4}-\d{2}-\d{2}\.csv"/)
  const csvBody = await csvRes.text()
  const csvSig = csvRes.headers.get('x-config-audit-signature')
  assert.equal(csvSig, sign(csvBody, hmacKey), 'valid HMAC signature over the CSV body')
  assert.notEqual(sign(csvBody, 'wrong-key'), csvSig, 'wrong CSV key mismatch')
  assert.notEqual(sign(csvBody.replace('r552-new', 'r552-tampered'), hmacKey), csvSig, 'tampered CSV body mismatch')
  const csvLines = csvBody.split('\n').filter((line) => line.length > 0)
  assert.equal(csvLines[0], 'id,at,actor,actorRole,category,action,target,before,after,note')
  assert.equal(csvLines.length, 4, 'CSV header plus three rows')
  assert.ok(csvLines[1]?.includes('r552-old'))
  assert.ok(csvLines[3]?.includes('r552-new'))
  assert.ok(csvLines[1]?.includes('""value""'), 'CSV escapes embedded quotes')

  // ---- Time filters (from inclusive, to inclusive) ----
  const from = new Date(now - 30 * 60_000).toISOString()
  const to = new Date(now - 10 * 60_000).toISOString()
  const fromRes = await exportGet(`/api/config-audit?format=jsonl&from=${encodeURIComponent(from)}`)
  const fromBody = await fromRes.text()
  assert.equal(fromRes.headers.get('x-config-audit-signature'), sign(fromBody, hmacKey), 'from-filtered export is signed')
  const fromEntries = fromBody.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Json)
  assert.deepEqual(fromEntries.map((row) => row.target), ['r552-mid', 'r552-new'], 'from filter keeps newer entries')
  const toRes = await exportGet(`/api/config-audit?format=jsonl&to=${encodeURIComponent(to)}`)
  const toBody = await toRes.text()
  assert.equal(toRes.headers.get('x-config-audit-signature'), sign(toBody, hmacKey), 'filtered export is signed')
  const toEntries = toBody.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Json)
  assert.deepEqual(toEntries.map((row) => row.target), ['r552-old', 'r552-mid'], 'to filter keeps older entries')
  const rangeRes = await exportGet(
    `/api/config-audit?format=csv&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  )
  const rangeBody = await rangeRes.text()
  assert.equal(rangeRes.headers.get('x-config-audit-signature'), sign(rangeBody, hmacKey), 'range export is signed')
  assert.equal(rangeBody.split('\n').filter(Boolean).length, 2, 'range CSV has header plus one matching row')
  assert.ok(rangeBody.includes('r552-mid') && !rangeBody.includes('r552-old') && !rangeBody.includes('r552-new'))

  const invalidFrom = await api<Json>('/api/config-audit?from=not-a-date')
  assert.equal(invalidFrom.status, 400)
  assert.equal(invalidFrom.body.error, 'invalid-config-audit-time-filter')

  // ---- Empty export: signed empty JSONL, signed CSV header only ----
  const future = new Date(now + 60 * 60_000).toISOString()
  const emptyJsonl = await exportGet(`/api/config-audit?format=jsonl&from=${encodeURIComponent(future)}`)
  const emptyJsonlBody = await emptyJsonl.text()
  assert.equal(emptyJsonl.status, 200)
  assert.equal(emptyJsonlBody, '')
  assert.equal(emptyJsonl.headers.get('x-config-audit-signature'), sign('', hmacKey), 'empty JSONL is signed')
  const emptyCsv = await exportGet(`/api/config-audit?format=csv&from=${encodeURIComponent(future)}`)
  const emptyCsvBody = await emptyCsv.text()
  assert.equal(emptyCsv.status, 200)
  assert.equal(emptyCsvBody, 'id,at,actor,actorRole,category,action,target,before,after,note\n')
  assert.equal(emptyCsv.headers.get('x-config-audit-signature'), sign(emptyCsvBody, hmacKey), 'empty CSV header is signed')

  // ---- Retention stats + confirmed prune ----
  const statsBefore = await api<Json>('/api/config-audit?limit=1')
  assert.equal(statsBefore.status, 200)
  assert.equal(statsBefore.body.count, 3)
  assert.equal(statsBefore.body.retentionTtlMs, 60 * 60_000)
  assert.equal(statsBefore.body.stats?.ttlMs, 60 * 60_000)
  assert.equal(statsBefore.body.oldest, e1.at)
  assert.equal(statsBefore.body.newest, e3.at)

  // Append an expired entry after startup, then confirm the panel sees it and prune removes it.
  const expired = entry('cfa_r552_expired', new Date(now - 2 * 60 * 60_000).toISOString(), 'r552-expired', 'other')
  await appendFile(join(home, 'config-audit.jsonl'), `${JSON.stringify(expired)}\n`)
  const withExpired = await api<Json>('/api/config-audit?limit=1')
  assert.equal(withExpired.body.count, 4)
  assert.equal(withExpired.body.stats?.expiredCount, 1)
  const noConfirm = await api<Json>('/api/config-audit/prune', { method: 'POST', body: JSON.stringify({}) })
  assert.equal(noConfirm.status, 400)
  assert.equal(noConfirm.body.error, 'confirmation-required')
  const pruned = await api<Json>('/api/config-audit/prune', { method: 'POST', body: JSON.stringify({ confirm: true }) })
  assert.equal(pruned.status, 200, JSON.stringify(pruned.body))
  assert.equal(pruned.body.removed, 1)
  assert.equal(pruned.body.remaining, 3)
  assert.equal(pruned.body.ttlMs, 60 * 60_000)
  const rawAfter = await readFile(join(home, 'config-audit.jsonl'), 'utf8')
  assert.equal(rawAfter.includes('cfa_r552_expired'), false, 'expired entry removed from the file')
  assert.equal(rawAfter.includes('cfa_r552_old'), true, 'fresh entry kept')
  const auditAfterPrune = await api<Json>('/api/config-audit?limit=20&category=other')
  assert.ok(
    (auditAfterPrune.body.entries as Json[]).some((row) => row.action === 'prune' && row.target === 'config-audit' && row.after?.removed === 1),
    'prune action recorded in the audit trail',
  )
  console.log('PASS R552 audit export: signed JSONL/CSV, time filters, empty export, retention stats and confirmed prune')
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
