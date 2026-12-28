/**
 * R551 configuration audit export, retention and remaining route hooks.
 *
 * Covers:
 * - configurable TTL retention with startup pruning, log count and default 90 days;
 * - JSONL export on GET /api/config-audit?format=jsonl with filters and headers;
 * - remaining configuration routes writing recordConfigAudit entries with
 *   before/after values (guards, ROI, resource governor, memory sweeper,
 *   compliance auditor, behavior audit, fleet heartbeat, resource notifications,
 *   cost attribution budgets, loop guard, provenance keys, output guardrail,
 *   snapshots, hooks, retention schedule).
 *
 * Run from console/:
 *   npx tsx tests/r551-config-audit.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ConfigAuditStore, DEFAULT_CONFIG_AUDIT_TTL_MS } from '../agent-env-mcp-server/src/store/config-audit.js'

type Json = Record<string, any>

// ---- 1. Store unit: retention, startup cleanup log and JSONL source ----
{
  const dir = await mkdtemp(join(tmpdir(), 'r551-audit-unit-'))
  const previousMs = process.env.AGENT_ENV_CONFIG_AUDIT_TTL_MS
  const previousDays = process.env.AGENT_ENV_CONFIG_AUDIT_TTL_DAYS
  try {
    delete process.env.AGENT_ENV_CONFIG_AUDIT_TTL_MS
    delete process.env.AGENT_ENV_CONFIG_AUDIT_TTL_DAYS
    const fresh = new ConfigAuditStore(join(dir, 'config-audit.jsonl'))
    assert.equal(fresh.effectiveTtlMs(), DEFAULT_CONFIG_AUDIT_TTL_MS, 'default retention is 90 days')
    process.env.AGENT_ENV_CONFIG_AUDIT_TTL_DAYS = '2'
    assert.equal(fresh.effectiveTtlMs(), 2 * 24 * 60 * 60 * 1000, 'TTL in days is configurable')
    process.env.AGENT_ENV_CONFIG_AUDIT_TTL_MS = String(60 * 60 * 1000)
    assert.equal(fresh.effectiveTtlMs(), 60 * 60 * 1000, 'TTL in milliseconds wins')
    delete process.env.AGENT_ENV_CONFIG_AUDIT_TTL_DAYS
    await fresh.init()
    const makeEntry = (id: string, target: string, at: string): Json => ({
      id,
      at,
      actor: 'tester',
      actorRole: 'admin',
      category: 'flag',
      action: 'update',
      target,
      before: false,
      after: true,
      note: null,
    })
    await writeFile(
      join(dir, 'config-audit.jsonl'),
      `${JSON.stringify(makeEntry('cfa_old', 'old.setting', new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()))}\n${JSON.stringify(makeEntry('cfa_new', 'new.setting', new Date().toISOString()))}\n`,
    )
    const captured: string[] = []
    const originalWrite = process.stderr.write.bind(process.stderr)
    process.stderr.write = ((chunk: string | Uint8Array, ...rest: any[]) => {
      captured.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
      return originalWrite(chunk as any, ...rest)
    }) as typeof process.stderr.write
    try {
      const restarted = new ConfigAuditStore(join(dir, 'config-audit.jsonl'))
      await restarted.init()
      const remaining = await restarted.list({ limit: 20 })
      assert.equal(remaining.length, 1, 'expired audit row is removed at startup')
      assert.equal(remaining[0]?.target, 'new.setting')
      assert.ok(restarted.lastPrunedCount() >= 1)
      const raw = await readFile(join(dir, 'config-audit.jsonl'), 'utf8')
      assert.equal(raw.includes('old.setting'), false, 'old row is gone from the file')
      assert.ok(raw.includes('new.setting'))
      const logText = captured.join('')
      assert.ok(
        logText.includes('config audit: pruned 1 expired entries during startup'),
        `startup log contains removed count; got ${logText.slice(-800)}`,
      )
      const exported = await restarted.exportEntries({})
      assert.equal(exported.length, 1)
    } finally {
      process.stderr.write = originalWrite
    }
  } finally {
    if (previousMs === undefined) delete process.env.AGENT_ENV_CONFIG_AUDIT_TTL_MS
    else process.env.AGENT_ENV_CONFIG_AUDIT_TTL_MS = previousMs
    if (previousDays === undefined) delete process.env.AGENT_ENV_CONFIG_AUDIT_TTL_DAYS
    else process.env.AGENT_ENV_CONFIG_AUDIT_TTL_DAYS = previousDays
    await rm(dir, { recursive: true, force: true })
  }
}

// ---- 2. Real server: remaining routes + JSONL export ----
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
const home = await mkdtemp(join(tmpdir(), 'r551-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r551-audit-ws-'))
const adminToken = 'r551-audit-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
try {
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
      AGENT_ENV_CONFIG_AUDIT_TTL_MS: String(24 * 60 * 60 * 1000),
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

  // Create a token for loop-guard target id.
  const created = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r551-audit-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201)
  const tokenId = String(created.body.record.id)

  const configure = async (label: string, path: string, method: string, body: Json, expected = 200): Promise<Json> => {
    const res = await api<Json>(path, { method, body: JSON.stringify(body) })
    assert.equal(res.status, expected, `${label}: expected ${expected}, got ${res.status}: ${JSON.stringify(res.body)}`)
    return res.body
  }

  await configure('resource governor', '/api/batches/resource-governor/config', 'PATCH', { targetP95LatencyMs: 2500 })
  await configure('mcp guards', '/api/mcp/guards/config', 'PATCH', { readCacheEnabled: false })
  await configure('roi', '/api/roi/config', 'PATCH', { cacheTtlSeconds: 180 })
  await configure('memory sweeper', '/api/workspace/memory-sweeper/config', 'PATCH', { idleWindowSeconds: 12 })
  await configure('compliance auditor', '/api/dojo/compliance-auditor/config', 'PATCH', { intervalSeconds: 120 })
  await configure('behavior audit', '/api/behavior-audit/config', 'PATCH', { intervalSeconds: 30 })
  await configure('fleet heartbeat', '/api/mcp/fleet-overview/heartbeat-config', 'PATCH', { pollIntervalMs: 5000 })
  await configure('resource notifications', '/api/resource-notifications/config', 'PATCH', { thresholdPct: 85 })
  await configure('cost attribution', '/api/cost-attribution/budgets', 'PATCH', {
    targetType: 'agent',
    targetId: 'r551-agent',
    allocatedBudgetUsd: 2.5,
  })
  await configure('loop guard', `/api/operator/loop-guard/${tokenId}`, 'PUT', { enabled: false })
  await configure('output guardrail', '/api/operator/output-guardrail', 'PUT', { mode: 'observe' })
  await configure('snapshots', '/api/snapshots/config', 'PUT', { enabled: false })

  const { publicKey } = generateKeyPairSync('ed25519')
  const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const keyCreated = await configure('provenance key create', '/api/skills/provenance/keys', 'POST', {
    label: 'r551-provenance',
    publicKeyPem: pem,
  }, 201)
  const keyId = String(keyCreated.key.keyId)
  await configure('provenance key revoke', `/api/skills/provenance/keys/${keyId}`, 'DELETE', undefined as unknown as Json)

  const hookCreated = await configure('hooks upsert', '/api/hooks', 'PUT', {
    name: 'R551 audit hook',
    phase: 'pre_tool_call',
    when: { tool: 'memory_list' },
    action: 'observe',
    reason: 'R551 audit test',
  })
  const hookId = String(hookCreated.rule.id)
  await configure('hooks delete', `/api/hooks/${hookId}`, 'DELETE', undefined as unknown as Json)
  await configure('retention schedule', '/api/observability/retention/schedule/config', 'PUT', {
    enabled: false,
    comment: 'R551 audit test',
  })

  const all = await api<Json>('/api/config-audit?limit=200')
  assert.equal(all.status, 200)
  assert.equal(all.body.retentionTtlMs, 24 * 60 * 60 * 1000)
  const entries = all.body.entries as Json[]
  const targets = new Set(entries.map((entry) => String(entry.target)))
  for (const expected of [
    'resource-governor.config',
    'mcp-guards.config',
    'roi.config',
    `provenance-key/${keyId}`,
    'resource-notifications.config',
    'cost-attribution:agent:r551-agent',
    'memory-sweeper.config',
    'compliance-auditor.config',
    'mcp-fleet.heartbeat-config',
    'behavior-audit.config',
    `loop-guard:${tokenId}`,
    'output-guardrail.config',
    'snapshots.config',
    `hook:${hookId}`,
    'observability.retention-schedule.config',
  ]) {
    assert.ok(targets.has(expected), `audit target ${expected} is present; got ${[...targets].join(', ')}`)
  }
  for (const entry of entries) {
    assert.equal(typeof entry.actor, 'string')
    assert.equal(typeof entry.at, 'string')
    assert.ok('before' in entry && 'after' in entry)
  }
  assert.ok(entries.some((entry) => entry.target === `provenance-key/${keyId}` && entry.action === 'create' && entry.after?.label === 'r551-provenance'))
  assert.ok(entries.some((entry) => entry.target === `provenance-key/${keyId}` && entry.action === 'revoke'))
  assert.ok(entries.some((entry) => entry.target === `hook:${hookId}` && entry.action === 'create'))
  assert.ok(entries.some((entry) => entry.target === `hook:${hookId}` && entry.action === 'delete'))

  // JSONL export: headers, one JSON object per line, filters, chronological order.
  const exportRes = await fetch(`${base}/api/config-audit?format=jsonl&category=limit&limit=50`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(exportRes.status, 200)
  assert.equal(exportRes.headers.get('content-type')?.split(';')[0], 'application/x-ndjson')
  assert.match(exportRes.headers.get('content-disposition') ?? '', /attachment; filename="config-audit-\d{4}-\d{2}-\d{2}\.jsonl"/)
  const jsonl = await exportRes.text()
  const lines = jsonl.split('\n').filter((line) => line.trim())
  assert.ok(lines.length >= 6, `expected JSONL limit entries, got ${lines.length}`)
  const parsed = lines.map((line) => JSON.parse(line) as Json)
  for (const entry of parsed) {
    assert.equal(entry.category, 'limit')
    assert.equal(typeof entry.id, 'string')
    assert.ok(!JSON.stringify(entry).includes('aenv_'), 'export never contains a plaintext token')
  }
  assert.ok(parsed.some((entry) => entry.target === 'cost-attribution:agent:r551-agent'))
  const allExport = await fetch(`${base}/api/config-audit?format=jsonl`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(allExport.status, 200)
  const allLines = (await allExport.text()).split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line) as Json)
  assert.ok(allLines.length >= parsed.length)
  assert.equal(allLines.some((entry) => entry.target === 'mcp-guards.config'), true)
  console.log('PASS R551 config audit: TTL cleanup, JSONL export and remaining config route hooks')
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
