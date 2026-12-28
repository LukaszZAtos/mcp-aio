/**
 * R555 config audit hash chain, signed export manifest CLI and old-key expiry audit.
 *
 * Run from console/:
 *   npx tsx tests/r555-audit-chain-manifest-expiry.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ConfigAuditStore } from '../agent-env-mcp-server/src/store/config-audit.js'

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

const SECRET1 = 'r555-old-secret-0123456789'
const SECRET2 = 'r555-new-secret-9876543210'

// ---- 1. Store hash chain, tamper and reorder detection ----
{
  const dir = await mkdtemp(join(tmpdir(), 'r555-audit-chain-'))
  try {
    const file = join(dir, 'config-audit.jsonl')
    const store = new ConfigAuditStore(file)
    await store.init()
    const e1 = await store.record({ actor: 'alice', actorRole: 'admin', category: 'flag', action: 'update', target: 'a', before: 1, after: 2, note: 'first' })
    const e2 = await store.record({ actor: 'bob', actorRole: 'operator', category: 'flag', action: 'update', target: 'b', before: 2, after: 3 })
    const e3 = await store.record({ actor: 'carol', actorRole: 'admin', category: 'key', action: 'rotate', target: 'c', before: null, after: 4 })
    assert.equal(e1.prevHash, null)
    assert.match(String(e1.hash), /^[a-f0-9]{64}$/)
    assert.equal(e2.prevHash, e1.hash)
    assert.equal(e3.prevHash, e2.hash)
    const raw = await readFile(file, 'utf8')
    const lines = raw.trim().split('\n')
    assert.equal(lines.length, 3)
    const valid = await store.verifyChain()
    assert.equal(valid.valid, true)
    assert.equal(valid.count, 3)
    assert.equal(valid.head, e3.hash)
    assert.equal(valid.reason, null)

    const parsed = lines.map((line) => JSON.parse(line) as Json)
    const tampered = parsed.map((entry, index) => (index === 1 ? { ...entry, after: 999 } : entry))
    await writeFile(file, `${tampered.map((entry) => JSON.stringify(entry)).join('\n')}\n`)
    const invalidHash = await store.verifyChain()
    assert.equal(invalidHash.valid, false)
    assert.equal(invalidHash.reason, 'invalid-hash')
    assert.equal(invalidHash.brokenIndex, 1)
    assert.equal(invalidHash.brokenAt, e2.id)

    const reordered = [parsed[0], parsed[2], parsed[1]]
    await writeFile(file, `${reordered.map((entry) => JSON.stringify(entry)).join('\n')}\n`)
    const order = await store.verifyChain()
    assert.equal(order.valid, false)
    assert.equal(order.reason, 'broken-link')
    assert.equal(order.brokenIndex, 1)
    assert.equal(order.brokenAt, e3.id)
    assert.equal(order.expectedPrevHash, e1.hash)
    assert.equal(order.actualPrevHash, e2.hash)

    const missingMiddle = [parsed[0], parsed[2]]
    await writeFile(file, `${missingMiddle.map((entry) => JSON.stringify(entry)).join('\n')}\n`)
    const breakResult = await store.verifyChain()
    assert.equal(breakResult.valid, false)
    assert.equal(breakResult.reason, 'broken-link')
    assert.equal(breakResult.brokenIndex, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// ---- 2. Server: old key expiry audit once + signed manifest CLI ----
const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r555-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r555-audit-ws-'))
const cliWork = await mkdtemp(join(tmpdir(), 'r555-audit-cli-'))
const adminToken = 'r555-audit-admin'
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
  const exportRaw = async (format: 'jsonl' | 'csv' | 'xlsx'): Promise<Buffer> => {
    const res = await fetch(`${base}/api/config-audit?limit=100000&format=${format}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(res.status, 200)
    return Buffer.from(await res.arrayBuffer())
  }

  // First read of signing keys audits expired old keys once, not on every read/export.
  const keys1 = await api<Json>('/api/config-audit/signing-keys')
  assert.equal(keys1.status, 200)
  assert.equal(keys1.body.activeKeyId, 'k2')
  assert.equal(keys1.body.keyIds.includes('k1'), false, 'expired old key is removed from the keyring')
  assert.deepEqual(keys1.body.keyIds, ['k2'])
  assert.equal(keys1.body.transitionActive, false)
  const expiryAudit = await api<Json>('/api/config-audit?limit=60&category=key&target=config-audit.signing-key')
  let expiryRows = (expiryAudit.body.entries as Json[]).filter((entry) => entry.action === 'expire_old_keys')
  assert.equal(expiryRows.length, 1, 'old key expiry audited once')
  assert.equal(expiryRows[0].actor, 'system:config-audit-keyring')
  assert.equal(expiryRows[0].before?.transitionUntil, pastTransition)
  assert.deepEqual(expiryRows[0].after?.expiredKeyIds, ['k1'])
  assert.equal(expiryRows[0].after?.transitionExpired, true)
  await api<Json>('/api/config-audit/signing-keys')
  await api<Json>('/api/config-audit/signing-keys')
  await exportRaw('jsonl')
  const expiryAfter = await api<Json>('/api/config-audit?limit=60&category=key&target=config-audit.signing-key')
  expiryRows = (expiryAfter.body.entries as Json[]).filter((entry) => entry.action === 'expire_old_keys')
  assert.equal(expiryRows.length, 1, 'repeated reads and exports do not repeat the expiry audit')
  const keyringFile = JSON.parse(await readFile(join(home, 'config-audit-keyring.json'), 'utf8')) as Json
  assert.equal(keyringFile.oldKeyExpiryAuditedFor, pastTransition, 'expiry marker persisted in keyring')

  // Add two more audit entries through the header threshold route.
  assert.equal((await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 12 }) })).status, 200)
  assert.equal((await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 15 }) })).status, 200)
  const chain = await api<Json>('/api/config-audit/chain')
  assert.equal(chain.status, 200)
  assert.equal(chain.body.valid, true)
  assert.ok(chain.body.count >= 3)
  assert.match(String(chain.body.head), /^[a-f0-9]{64}$/)

  // Package manifest built from the same entries and verified by CLI with all files.
  const pkg = await api<Json>('/api/config-audit/package')
  assert.equal(pkg.status, 200)
  assert.equal(pkg.body.keyId, 'k2')
  assert.equal(pkg.body.manifest.chain?.valid, true)
  assert.equal(pkg.body.manifest.files?.jsonl?.name, 'config-audit.jsonl')
  assert.ok(pkg.body.manifest.files?.csv?.sha256)
  assert.ok(pkg.body.manifest.files?.xlsx?.sha256)
  const manifestPath = join(cliWork, 'package.json')
  await writeFile(manifestPath, JSON.stringify({ manifest: pkg.body.manifest, signature: pkg.body.signature }))
  const jsonl = await exportRaw('jsonl')
  const csv = await exportRaw('csv')
  const xlsx = await exportRaw('xlsx')
  await writeFile(join(cliWork, 'config-audit.jsonl'), jsonl)
  await writeFile(join(cliWork, 'config-audit.csv'), csv)
  await writeFile(join(cliWork, 'config-audit.xlsx'), xlsx)
  const entries = jsonl
    .toString('utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Json)
  assert.ok(entries.length >= 3)
  assert.equal(entries[0].prevHash, null)
  for (let index = 1; index < entries.length; index += 1) {
    assert.equal(entries[index].prevHash, entries[index - 1].hash, `JSONL entry ${index} links to previous hash`)
  }
  assert.equal(entries[entries.length - 1].hash, chain.body.head, 'chain head matches exported last entry')

  const validManifest = runCli(['--manifest', manifestPath, '--dir', cliWork, '--key', SECRET2, '--key-id', 'k2'])
  assert.equal(validManifest.status, 0, `${validManifest.stdout} ${validManifest.stderr}`)
  assert.match(validManifest.stdout, /^VALID manifest=/)
  assert.match(validManifest.stdout, /files=3/)
  assert.match(validManifest.stdout, /chain=valid/)

  // Wrong key rejects the manifest signature.
  const wrongKey = runCli(['--manifest', manifestPath, '--key', SECRET1, '--key-id', 'k1'])
  assert.equal(wrongKey.status, 1, `${wrongKey.stdout} ${wrongKey.stderr}`)
  assert.match(wrongKey.stdout, /^INVALID manifest=/)
  assert.match(wrongKey.stdout, /error=invalid-signature/)

  // Tampered file body is caught by the manifest hash; missing file is reported.
  const tamperedJsonl = Buffer.from(jsonl)
  tamperedJsonl[tamperedJsonl.length - 2] = tamperedJsonl[tamperedJsonl.length - 2] === 0x20 ? 0x21 : 0x20
  await writeFile(join(cliWork, 'config-audit.jsonl'), tamperedJsonl)
  const hashMismatch = runCli(['--manifest', manifestPath, '--dir', cliWork, '--key', SECRET2, '--key-id', 'k2'])
  assert.equal(hashMismatch.status, 1, `${hashMismatch.stdout} ${hashMismatch.stderr}`)
  assert.match(hashMismatch.stdout, /^INVALID manifest=/)
  assert.match(hashMismatch.stdout, /error=file-hash-mismatch/)
  await writeFile(join(cliWork, 'config-audit.jsonl'), jsonl)
  await unlink(join(cliWork, 'config-audit.csv'))
  const missingFile = runCli(['--manifest', manifestPath, '--dir', cliWork, '--key', SECRET2, '--key-id', 'k2'])
  assert.equal(missingFile.status, 1, `${missingFile.stdout} ${missingFile.stderr}`)
  assert.match(missingFile.stdout, /^INVALID manifest=/)
  assert.match(missingFile.stdout, /error=missing-file/)

  // Restart server: expiry marker persists, no second expiry audit row is written.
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
  const restartDeadline = Date.now() + 60_000
  while (Date.now() < restartDeadline) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) break
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  await api<Json>('/api/config-audit/signing-keys')
  const expiryRestart = await api<Json>('/api/config-audit?limit=60&category=key&target=config-audit.signing-key')
  assert.equal(
    (expiryRestart.body.entries as Json[]).filter((entry) => entry.action === 'expire_old_keys').length,
    1,
    'expiry audit stays single across restart',
  )
  const chainRestart = await api<Json>('/api/config-audit/chain')
  assert.equal(chainRestart.body.valid, true, 'hash chain remains valid after restart')
  console.log('PASS R555 audit chain/manifest/expiry: valid chain, tamper/reorder detected, manifest CLI verifies files and catches tamper, old-key expiry audited once across reads+restart')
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
