/**
 * R556 audit chain anchor, offline CLI chain/anchor verification and expired key cleanup with history.
 *
 * Run from console/:
 *   npx tsx tests/r556-audit-anchor-chain-cli-history.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ConfigAuditKeyringStore } from '../agent-env-mcp-server/src/store/config-audit-keyring.js'
import { computeConfigAuditHash, type ConfigAuditEntry } from '../agent-env-mcp-server/src/store/config-audit.js'

type Json = Record<string, any>
const SECRET1 = 'r556-old-secret-0123456789'
const SECRET2 = 'r556-new-secret-9876543210'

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
function rechain(entries: Json[]): Json[] {
  let prev: string | null = null
  return entries.map((raw) => {
    const entry = { ...raw }
    entry.prevHash = prev
    entry.hash = computeConfigAuditHash(entry as ConfigAuditEntry, prev)
    prev = entry.hash
    return entry
  })
}

// ---- 1. Keyring rotation history and pruning expired old keys ----
{
  const dir = await mkdtemp(join(tmpdir(), 'r556-keyring-'))
  try {
    const file = join(dir, 'config-audit-keyring.json')
    const store = new ConfigAuditKeyringStore(file)
    await store.init()
    await store.rotate({ newKeyId: 'k1', newSecret: SECRET1 }, 'alice')
    const future = new Date(Date.now() + 60_000).toISOString()
    await store.rotate({ newKeyId: 'k2', newSecret: SECRET2, transitionUntil: future }, 'bob')
    const state = store.getState()
    assert.equal(state.activeKeyId, 'k2')
    assert.deepEqual(state.keyIds, ['k1', 'k2'])
    assert.equal(state.history.length, 2)
    assert.equal(state.history[0]?.previousActiveKeyId, null)
    assert.equal(state.history[0]?.activeKeyId, 'k1')
    assert.equal(state.history[1]?.previousActiveKeyId, 'k1')
    assert.equal(state.history[1]?.activeKeyId, 'k2')
    assert.deepEqual(state.history[1]?.keyIds, ['k1', 'k2'])
    assert.equal(state.history[1]?.actor, 'bob')
    assert.equal(state.history[1]?.transitionUntil, future)

    const past = new Date(Date.now() - 60_000).toISOString()
    const expiredFixture = {
      version: 1,
      activeKeyId: 'k2',
      keys: [
        { id: 'k1', secret: SECRET1 },
        { id: 'k2', secret: SECRET2 },
      ],
      transitionUntil: past,
      history: [
        {
          at: new Date(Date.now() - 120_000).toISOString(),
          actor: 'alice',
          previousActiveKeyId: 'k1',
          activeKeyId: 'k2',
          keyIds: ['k1', 'k2'],
          transitionUntil: past,
        },
      ],
      updatedAt: new Date(Date.now() - 120_000).toISOString(),
      updatedBy: 'alice',
    }
    const expiredFile = join(dir, 'expired-keyring.json')
    await writeFile(expiredFile, `${JSON.stringify(expiredFixture, null, 2)}\n`)
    const expiredStore = new ConfigAuditKeyringStore(expiredFile)
    await expiredStore.init()
    const audit = await expiredStore.auditOldKeyExpiry(Date.now(), 'system:test')
    assert.equal(audit.expired, true)
    assert.deepEqual(audit.oldKeyIds, ['k1'])
    const after = expiredStore.getState()
    assert.deepEqual(after.keyIds, ['k2'], 'expired old key removed from active keyring')
    assert.equal(after.history.length, 1, 'rotation history preserved after key removal')
    assert.deepEqual(after.history[0]?.keyIds, ['k1', 'k2'])
    assert.equal(expiredStore.snapshot().keys.length, 1)
    const again = await expiredStore.auditOldKeyExpiry(Date.now(), 'system:test')
    assert.equal(again.expired, false)
    assert.equal(again.alreadyAudited, true)
    const persisted = JSON.parse(await readFile(expiredFile, 'utf8')) as Json
    assert.deepEqual(persisted.keys.map((key: Json) => key.id), ['k2'])
    assert.equal(persisted.history.length, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// ---- 2. Server anchor, offline CLI chain/anchor and history API ----
const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r556-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r556-audit-ws-'))
const cliWork = await mkdtemp(join(tmpdir(), 'r556-audit-cli-'))
const adminToken = 'r556-audit-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
const tsxBin = join(process.cwd(), 'node_modules', '.bin', tsx)
let server: ChildProcess | null = null

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(tsxBin, ['scripts/verify-config-audit.mts', ...args], {
    cwd: process.cwd(),
    env: { ...process.env },
    encoding: 'utf8',
  })
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

try {
  const pastTransition = new Date(Date.now() - 60_000).toISOString()
  await writeFile(
    join(home, 'config-audit-keyring.json'),
    `${JSON.stringify(
      {
        version: 1,
        activeKeyId: 'k2',
        keys: [
          { id: 'k1', secret: SECRET1 },
          { id: 'k2', secret: SECRET2 },
        ],
        transitionUntil: pastTransition,
        history: [
          {
            at: new Date(Date.now() - 120_000).toISOString(),
            actor: 'fixture',
            previousActiveKeyId: 'k1',
            activeKeyId: 'k2',
            keyIds: ['k1', 'k2'],
            transitionUntil: pastTransition,
          },
        ],
        updatedAt: new Date(Date.now() - 120_000).toISOString(),
        updatedBy: 'fixture',
      },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  )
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

  // Expired old key is pruned and audited once; history stays available.
  const keys1 = await api<Json>('/api/config-audit/signing-keys')
  assert.equal(keys1.status, 200)
  assert.equal(keys1.body.activeKeyId, 'k2')
  assert.deepEqual(keys1.body.keyIds, ['k2'], 'expired old key removed on first read')
  assert.equal(keys1.body.history?.length, 1, 'signing-keys returns rotation history')
  assert.deepEqual(keys1.body.history?.[0]?.keyIds, ['k1', 'k2'])
  const historyApi = await api<Json>('/api/config-audit/signing-keys/history')
  assert.equal(historyApi.status, 200)
  assert.deepEqual(historyApi.body.keyIds, ['k2'])
  assert.equal(historyApi.body.history?.length, 1)
  assert.equal(historyApi.body.history?.[0]?.activeKeyId, 'k2')
  const expireAudit = await api<Json>('/api/config-audit?limit=60&category=key&target=config-audit.signing-key')
  assert.equal((expireAudit.body.entries as Json[]).filter((entry) => entry.action === 'expire_old_keys').length, 1)
  const keyringPersisted = JSON.parse(await readFile(join(home, 'config-audit-keyring.json'), 'utf8')) as Json
  assert.deepEqual(keyringPersisted.keys.map((key: Json) => key.id), ['k2'])
  assert.equal(keyringPersisted.history.length, 1, 'rotation history persisted after pruning keys')

  // Create a few chained entries and anchor the head.
  assert.equal((await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 12 }) })).status, 200)
  assert.equal((await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 15 }) })).status, 200)
  const chain = await api<Json>('/api/config-audit/chain')
  assert.equal(chain.body.valid, true)
  assert.ok(chain.body.count >= 3)
  const anchorPost = await api<Json>('/api/config-audit/anchor', { method: 'POST', body: JSON.stringify({}) })
  assert.equal(anchorPost.status, 200, JSON.stringify(anchorPost.body))
  assert.equal(anchorPost.body.anchor?.count, chain.body.count)
  assert.equal(anchorPost.body.anchor?.head, chain.body.head)
  assert.equal(anchorPost.body.keyId, 'k2')
  const anchorVerify = await api<Json>('/api/config-audit/anchor/verify')
  assert.equal(anchorVerify.status, 200)
  assert.equal(anchorVerify.body.valid, true, JSON.stringify(anchorVerify.body))
  assert.equal(anchorVerify.body.reason, null)
  assert.equal(anchorVerify.body.anchor?.head, chain.body.head)

  const exportRes = await fetch(`${base}/api/config-audit?limit=100000&format=jsonl`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  const originalJsonl = await exportRes.text()
  const originalEntries = originalJsonl
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Json)
  assert.equal(originalEntries.length, anchorPost.body.anchor?.count)
  const anchorFileContent = await readFile(join(home, 'config-audit-anchor.json'), 'utf8')
  const cliJsonl = join(cliWork, 'audit.jsonl')
  const cliAnchor = join(cliWork, 'anchor.json')
  await writeFile(cliJsonl, originalJsonl)
  await writeFile(cliAnchor, anchorFileContent)

  // Offline CLI verifies chain directly from JSONL without a server/key.
  const cliChain = runCli(['--file', cliJsonl, '--chain'])
  assert.equal(cliChain.status, 0, `${cliChain.stdout} ${cliChain.stderr}`)
  assert.match(cliChain.stdout, /^VALID chain /)
  assert.match(cliChain.stdout, new RegExp(`count=${originalEntries.length}`))
  assert.match(cliChain.stdout, new RegExp(String(chain.body.head)))

  const cliAnchorOk = runCli(['--file', cliJsonl, '--anchor', cliAnchor, '--key', SECRET2, '--key-id', 'k2'])
  assert.equal(cliAnchorOk.status, 0, `${cliAnchorOk.stdout} ${cliAnchorOk.stderr}`)
  assert.match(cliAnchorOk.stdout, /^VALID anchor=/)
  assert.match(cliAnchorOk.stdout, /keyId=k2/)
  assert.match(cliAnchorOk.stdout, new RegExp(`count=${originalEntries.length}`))
  const cliAnchorWrongKey = runCli(['--file', cliJsonl, '--anchor', cliAnchor, '--key', SECRET1, '--key-id', 'k1'])
  assert.equal(cliAnchorWrongKey.status, 1)
  assert.match(cliAnchorWrongKey.stdout, /^INVALID anchor=.*error=invalid-signature/)

  // Tamper one entry: CLI chain and anchor both fail.
  const tampered = originalEntries.map((entry) => JSON.parse(JSON.stringify(entry)) as Json)
  tampered[0]!.after = { ...(tampered[0]!.after ?? {}), tampered: true }
  await writeFile(cliJsonl, `${tampered.map((entry) => JSON.stringify(entry)).join('\n')}\n`)
  const cliTamperedChain = runCli(['--file', cliJsonl, '--chain'])
  assert.equal(cliTamperedChain.status, 1, cliTamperedChain.stdout)
  assert.match(cliTamperedChain.stdout, /^INVALID chain /)
  assert.match(cliTamperedChain.stdout, /error=invalid-hash/)
  const cliTamperedAnchor = runCli(['--file', cliJsonl, '--anchor', cliAnchor, '--key', SECRET2, '--key-id', 'k2'])
  assert.equal(cliTamperedAnchor.status, 1, cliTamperedAnchor.stdout)
  assert.match(cliTamperedAnchor.stdout, /^INVALID anchor=/)
  assert.match(cliTamperedAnchor.stdout, /error=anchor-chain-invalid/)

  // Reorder: CLI chain fails with broken-link.
  const reordered = [...originalEntries]
  ;[reordered[0], reordered[1]] = [reordered[1]!, reordered[0]!]
  await writeFile(cliJsonl, `${reordered.map((entry) => JSON.stringify(entry)).join('\n')}\n`)
  const cliReorder = runCli(['--file', cliJsonl, '--chain'])
  assert.equal(cliReorder.status, 1)
  assert.match(cliReorder.stdout, /error=broken-link/)

  // Substituted entry with a recomputed valid chain: chain passes, anchor head catches it.
  const recomputed = rechain(tampered)
  const recomputedText = `${recomputed.map((entry) => JSON.stringify(entry)).join('\n')}\n`
  await writeFile(cliJsonl, recomputedText)
  const cliRechain = runCli(['--file', cliJsonl, '--chain'])
  assert.equal(cliRechain.status, 0, 'recomputed chain is internally valid')
  const cliRechainAnchor = runCli(['--file', cliJsonl, '--anchor', cliAnchor, '--key', SECRET2, '--key-id', 'k2'])
  assert.equal(cliRechainAnchor.status, 1, cliRechainAnchor.stdout)
  assert.match(cliRechainAnchor.stdout, /^INVALID anchor=/)
  assert.match(cliRechainAnchor.stdout, /error=anchor-head-mismatch/)

  // API anchor verification detects substituted entry even when the chain was recomputed.
  const serverAuditFile = join(home, 'config-audit.jsonl')
  await writeFile(serverAuditFile, recomputedText)
  const apiSubstituted = await api<Json>('/api/config-audit/anchor/verify')
  assert.equal(apiSubstituted.status, 200)
  assert.equal(apiSubstituted.body.valid, false)
  assert.equal(apiSubstituted.body.reason, 'anchor-head-mismatch')
  await writeFile(serverAuditFile, `${reordered.map((entry) => JSON.stringify(entry)).join('\n')}\n`)
  const apiBroken = await api<Json>('/api/config-audit/anchor/verify')
  assert.equal(apiBroken.body.valid, false)
  assert.equal(apiBroken.body.reason, 'chain-invalid')
  await writeFile(serverAuditFile, originalJsonl)
  const apiRestored = await api<Json>('/api/config-audit/anchor/verify')
  assert.equal(apiRestored.body.valid, true, 'original file matches the anchor again')
  console.log('PASS R556 audit anchor/chain/history: expired keys pruned with history kept, anchor detects substitution, CLI verifies chain+anchor offline from JSONL')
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
  await rm(cliWork, { recursive: true, force: true })
}
