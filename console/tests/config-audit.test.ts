/**
 * R550 configuration audit trail regression suite.
 *
 * Covers:
 * - keys (token create and revoke, never the plaintext token);
 * - limits (per-key budget create/update/delete);
 * - policies (create and update with before/after);
 * - flags (tool description gate mode toggle);
 * - GET /api/config-audit filters, actor, time and before/after values.
 *
 * Run from console/:
 *   npx tsx tests/config-audit.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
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

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r550-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r550-audit-ws-'))
const adminToken = 'r550-audit-admin'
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

  // Key create + revoke.
  const created = await api<Json>('/api/tokens', {
    method: 'POST',
    // R581: explicit opt-out keeps this fixture unbudgeted so the first budget
    // PUT below exercises the audit 'create' action.
    body: JSON.stringify({ label: 'r550-audit-key', role: 'agent', scopes: ['mcp:call'], useDefaultBudget: false }),
  })
  assert.equal(created.status, 201)
  const tokenId = String(created.body.record.id)
  const plaintextToken = String(created.body.token)
  assert.ok(plaintextToken.startsWith('aenv_'))

  // Limit create -> update -> delete.
  const budget1 = await api<Json>(`/api/tokens/${tokenId}/budget`, {
    method: 'PUT',
    body: JSON.stringify({ period: 'day', limitTokens: 1000 }),
  })
  assert.equal(budget1.status, 200)
  const budget2 = await api<Json>(`/api/tokens/${tokenId}/budget`, {
    method: 'PUT',
    body: JSON.stringify({ period: 'day', limitTokens: 2000, limitCalls: 10 }),
  })
  assert.equal(budget2.status, 200)
  const budgetDelete = await api<Json>(`/api/tokens/${tokenId}/budget`, { method: 'DELETE' })
  assert.equal(budgetDelete.status, 200)

  // Policy create + update.
  const ruleId = 'r550_audit_policy'
  const policyCreate = await api<Json>(`/api/policies/${ruleId}`, {
    method: 'PUT',
    body: JSON.stringify({ toolPattern: 'memory_*', riskLevel: 'medium', action: 'allow', description: 'R550 audit test rule' }),
  })
  assert.equal(policyCreate.status, 200)
  const policyUpdate = await api<Json>(`/api/policies/${ruleId}`, {
    method: 'PUT',
    body: JSON.stringify({ toolPattern: 'memory_*', riskLevel: 'high', action: 'deny', description: 'R550 audit test rule updated' }),
  })
  assert.equal(policyUpdate.status, 200)

  // Flag toggle on the tool description gate.
  const flag = await api<Json>('/api/tool-description-gate/config', {
    method: 'PUT',
    body: JSON.stringify({ mode: 'log-only' }),
  })
  assert.equal(flag.status, 200)

  // Key revoke.
  const revoked = await api<Json>(`/api/tokens/${tokenId}`, { method: 'DELETE' })
  assert.equal(revoked.status, 200)

  const all = await api<Json>('/api/config-audit?limit=100')
  assert.equal(all.status, 200)
  const entries = all.body.entries as Json[]
  assert.ok(Array.isArray(entries) && entries.length >= 8, `expected audit entries, got ${entries.length}`)
  for (const entry of entries) {
    assert.ok(typeof entry.at === 'string' && !Number.isNaN(Date.parse(entry.at)), 'entry has a valid time')
    assert.equal(typeof entry.actor, 'string')
    assert.equal(entry.actor, 'env-admin')
    assert.ok('before' in entry && 'after' in entry, 'entry has before and after')
  }
  const serialized = JSON.stringify(entries)
  assert.equal(serialized.includes(plaintextToken), false, 'audit trail never stores a plaintext token')

  const keyCreate = entries.find((entry) => entry.category === 'key' && entry.action === 'create' && entry.target === tokenId)
  assert.ok(keyCreate, 'key create is recorded')
  assert.equal(keyCreate.before, null)
  assert.equal(keyCreate.after.label, 'r550-audit-key')
  const keyRevoke = entries.find((entry) => entry.category === 'key' && entry.action === 'revoke' && entry.target === tokenId)
  assert.ok(keyRevoke, 'key revoke is recorded')
  assert.equal(keyRevoke.before.active, true)
  assert.equal(keyRevoke.after.active, false)

  const limitEntries = entries.filter((entry) => entry.category === 'limit' && entry.target === tokenId)
  assert.deepEqual(limitEntries.map((entry) => entry.action), ['delete', 'update', 'create'], 'newest first: delete, update, create')
  const limitCreate = limitEntries.find((entry) => entry.action === 'create')
  const limitUpdate = limitEntries.find((entry) => entry.action === 'update')
  const limitDelete = limitEntries.find((entry) => entry.action === 'delete')
  assert.ok(limitCreate)
  assert.equal(limitCreate.before, null)
  assert.ok(limitCreate)
  assert.equal(limitCreate.after.limitTokens, 1000)
  assert.ok(limitUpdate)
  assert.equal(limitUpdate.before.limitTokens, 1000)
  assert.ok(limitUpdate)
  assert.equal(limitUpdate.after.limitTokens, 2000)
  assert.ok(limitUpdate)
  assert.equal(limitUpdate.after.limitCalls, 10)
  assert.ok(limitDelete)
  assert.equal(limitDelete.before.limitTokens, 2000)
  assert.ok(limitDelete)
  assert.equal(limitDelete.after, null)

  const policyEntries = entries.filter((entry) => entry.category === 'policy' && entry.target === ruleId)
  assert.deepEqual(policyEntries.map((entry) => entry.action), ['update', 'create'])
  const policyChange = policyEntries.find((entry) => entry.action === 'update')
  assert.ok(policyChange)
  assert.equal(policyChange.before.action, 'allow')
  assert.equal(policyChange.after.action, 'deny')
  assert.equal(policyChange.before.riskLevel, 'medium')
  assert.equal(policyChange.after.riskLevel, 'high')

  const flagEntry = entries.find((entry) => entry.category === 'flag' && entry.target === 'tool-description-gate.mode')
  assert.ok(flagEntry, 'flag change is recorded')
  assert.equal(flagEntry.action, 'update')
  assert.equal(flagEntry.before.mode, 'enforce')
  assert.equal(flagEntry.after.mode, 'log-only')

  // Filters narrow the trail.
  const filtered = await api<Json>('/api/config-audit?category=policy&target=r550_audit')
  assert.equal(filtered.status, 200)
  assert.ok((filtered.body.entries as Json[]).length >= 2)
  assert.ok((filtered.body.entries as Json[]).every((entry) => entry.category === 'policy'))

  console.log(`PASS config audit: entries=${entries.length} categories=key,limit,policy,flag actor=env-admin`)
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
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
