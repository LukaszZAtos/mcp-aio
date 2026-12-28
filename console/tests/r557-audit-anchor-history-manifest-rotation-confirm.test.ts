/**
 * R557 audit anchor history CLI verification, signed anchor manifest tamper detection
 * and key rotation with explicit --confirm removal of old keys.
 *
 * Run from console/:
 *   npx tsx tests/r557-audit-anchor-history-manifest-rotation-confirm.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { computeConfigAuditHash, type ConfigAuditEntry } from '../agent-env-mcp-server/src/store/config-audit.js'

type Json = Record<string, any>
const SECRET1 = 'r557-secret-1-0123456789abcdef'
const SECRET2 = 'r557-secret-2-0123456789abcdef'
const SECRET3 = 'r557-secret-3-0123456789abcdef'
const SECRET4 = 'r557-secret-4-0123456789abcdef'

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

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r557-audit-'))
const workspace = await mkdtemp(join(tmpdir(), 'r557-audit-ws-'))
const cliWork = await mkdtemp(join(tmpdir(), 'r557-audit-cli-'))
const adminToken = 'r557-audit-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
const tsxBin = join(process.cwd(), 'node_modules', '.bin', tsx)
let server: ChildProcess | null = null

function runCli(script: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(tsxBin, [script, ...args], {
    cwd: process.cwd(),
    env: { ...process.env },
    encoding: 'utf8',
  })
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

try {
  await writeFile(
    join(home, 'config-audit-keyring.json'),
    `${JSON.stringify(
      {
        version: 1,
        activeKeyId: 'k1',
        keys: [{ id: 'k1', secret: SECRET1 }],
        history: [
          {
            at: new Date(Date.now() - 60_000).toISOString(),
            actor: 'fixture',
            previousActiveKeyId: null,
            activeKeyId: 'k1',
            keyIds: ['k1'],
          },
        ],
        updatedAt: new Date(Date.now() - 60_000).toISOString(),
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

  // ---- 1. Multiple anchors with checkpoint chain ----
  assert.equal(
    (await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 12 }) })).status,
    200,
  )
  const anchor1 = await api<Json>('/api/config-audit/anchor', { method: 'POST', body: JSON.stringify({}) })
  assert.equal(anchor1.status, 200, JSON.stringify(anchor1.body))
  assert.equal(anchor1.body.anchor?.prevAnchorHash, null, 'first anchor has no previous anchor hash')
  assert.equal(anchor1.body.anchorCount, 1)
  assert.equal(
    (await api<Json>('/api/mcp/headers/config', { method: 'PUT', body: JSON.stringify({ alertThresholdPct: 15 }) })).status,
    200,
  )
  const anchor2 = await api<Json>('/api/config-audit/anchor', { method: 'POST', body: JSON.stringify({}) })
  assert.equal(anchor2.status, 200, JSON.stringify(anchor2.body))
  assert.equal(anchor2.body.anchorCount, 2)
  assert.ok(typeof anchor2.body.anchor?.prevAnchorHash === 'string' && anchor2.body.anchor.prevAnchorHash.length === 64)
  assert.equal(anchor2.body.anchor.prevAnchorHash, anchor2.body.previousAnchorHash)

  const anchorsApi = await api<Json>('/api/config-audit/anchors')
  assert.equal(anchorsApi.status, 200)
  assert.equal(anchorsApi.body.count, 2)
  const historyAnchors = anchorsApi.body.anchors as Json[]
  assert.equal(historyAnchors.length, 2)
  assert.equal(historyAnchors[0]?.anchor?.count, anchor1.body.anchor?.count)
  assert.equal(historyAnchors[1]?.anchor?.count, anchor2.body.anchor?.count)
  assert.notEqual(historyAnchors[0]?.anchor?.head, null)
  const historyOnDisk = JSON.parse(await readFile(join(home, 'config-audit-anchors.json'), 'utf8')) as Json
  assert.equal(Array.isArray(historyOnDisk) ? historyOnDisk.length : historyOnDisk.anchors?.length, 2)
  const latestFile = JSON.parse(await readFile(join(home, 'config-audit-anchor.json'), 'utf8')) as Json
  assert.equal(latestFile.anchor?.count, anchor2.body.anchor?.count, 'latest anchor file stays compatible with R556 layout')

  const exportRes = await fetch(`${base}/api/config-audit?limit=100000&format=jsonl`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(exportRes.status, 200)
  const originalJsonl = await exportRes.text()
  const originalEntries = originalJsonl
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Json)
  assert.equal(originalEntries.length, anchor2.body.anchor?.count)

  const cliJsonl = join(cliWork, 'audit.jsonl')
  const cliAnchors = join(cliWork, 'anchors.json')
  const cliManifest = join(cliWork, 'anchor-manifest.json')
  await writeFile(cliJsonl, originalJsonl)
  await writeFile(cliAnchors, JSON.stringify(anchorsApi.body, null, 2))

  // ---- 2. CLI verifies the whole anchor history ----
  const cliAnchorsOk = runCli('scripts/verify-config-audit.mts', [
    '--file',
    cliJsonl,
    '--anchors',
    cliAnchors,
    '--key',
    SECRET1,
    '--key-id',
    'k1',
  ])
  assert.equal(cliAnchorsOk.status, 0, `${cliAnchorsOk.stdout} ${cliAnchorsOk.stderr}`)
  assert.match(cliAnchorsOk.stdout, /^VALID anchors=/)
  assert.match(cliAnchorsOk.stdout, /count=2/)
  assert.match(cliAnchorsOk.stdout, new RegExp(`lastAnchorCount=${anchor2.body.anchor?.count}`))
  assert.match(cliAnchorsOk.stdout, new RegExp(`lastHead=${anchor2.body.anchor?.head}`))

  const cliAnchorsWrongKey = runCli('scripts/verify-config-audit.mts', [
    '--file',
    cliJsonl,
    '--anchors',
    cliAnchors,
    '--key',
    SECRET2,
    '--key-id',
    'k2',
  ])
  assert.equal(cliAnchorsWrongKey.status, 1)
  assert.match(cliAnchorsWrongKey.stdout, /^INVALID anchors=.*error=anchor-signature-invalid/)

  const tamperedAnchors = JSON.parse(JSON.stringify(anchorsApi.body)) as Json
  tamperedAnchors.anchors[1].anchor.prevAnchorHash = '0'.repeat(64)
  const tamperedAnchorsPath = join(cliWork, 'anchors-tampered-link.json')
  await writeFile(tamperedAnchorsPath, JSON.stringify(tamperedAnchors, null, 2))
  const cliAnchorsTampered = runCli('scripts/verify-config-audit.mts', [
    '--file',
    cliJsonl,
    '--anchors',
    tamperedAnchorsPath,
    '--key',
    SECRET1,
    '--key-id',
    'k1',
  ])
  assert.equal(cliAnchorsTampered.status, 1)
  assert.match(cliAnchorsTampered.stdout, /^INVALID anchors=.*error=anchor-signature-invalid/)

  // ---- 3. Signed anchor manifest and substitution detection ----
  const manifestRes = await api<Json>('/api/config-audit/anchor/manifest')
  assert.equal(manifestRes.status, 200, JSON.stringify(manifestRes.body))
  assert.equal(manifestRes.body.manifest?.anchorCount, 2)
  assert.equal(manifestRes.body.manifest?.anchors?.length, 2)
  assert.equal(manifestRes.body.keyId, 'k1')
  assert.ok(typeof manifestRes.body.signature === 'string' && manifestRes.body.signature.length > 16)
  assert.ok(typeof manifestRes.body.manifest?.anchorsDigest === 'string')
  await writeFile(cliManifest, JSON.stringify(manifestRes.body, null, 2))

  const cliManifestOk = runCli('scripts/verify-config-audit.mts', [
    '--file',
    cliJsonl,
    '--anchor-manifest',
    cliManifest,
    '--key',
    SECRET1,
    '--key-id',
    'k1',
  ])
  assert.equal(cliManifestOk.status, 0, `${cliManifestOk.stdout} ${cliManifestOk.stderr}`)
  assert.match(cliManifestOk.stdout, /^VALID anchor-manifest=/)
  assert.match(cliManifestOk.stdout, /anchors=2/)
  assert.match(cliManifestOk.stdout, /keyId=k1/)

  // Substitute one entry and recompute a valid internal chain: manifest must catch the head mismatch.
  const substituted = originalEntries.map((entry) => JSON.parse(JSON.stringify(entry)) as Json)
  substituted[0]!.after = { ...(substituted[0]!.after ?? {}), substituted: true }
  const rehashed = rechain(substituted)
  const substitutedPath = join(cliWork, 'audit-substituted.jsonl')
  await writeFile(substitutedPath, `${rehashed.map((entry) => JSON.stringify(entry)).join('\n')}\n`)
  const cliSubstitutedChain = runCli('scripts/verify-config-audit.mts', ['--file', substitutedPath, '--chain'])
  assert.equal(cliSubstitutedChain.status, 0, 'recomputed chain is internally valid')
  const cliManifestSubstituted = runCli('scripts/verify-config-audit.mts', [
    '--file',
    substitutedPath,
    '--anchor-manifest',
    cliManifest,
    '--key',
    SECRET1,
    '--key-id',
    'k1',
  ])
  assert.equal(cliManifestSubstituted.status, 1, cliManifestSubstituted.stdout)
  assert.match(cliManifestSubstituted.stdout, /^INVALID anchor-manifest=.*error=manifest-anchor-head-mismatch/)

  const badManifest = JSON.parse(JSON.stringify(manifestRes.body)) as Json
  badManifest.manifest.generatedAt = new Date(0).toISOString()
  const badManifestPath = join(cliWork, 'anchor-manifest-tampered.json')
  await writeFile(badManifestPath, JSON.stringify(badManifest, null, 2))
  const cliManifestTampered = runCli('scripts/verify-config-audit.mts', [
    '--file',
    cliJsonl,
    '--anchor-manifest',
    badManifestPath,
    '--key',
    SECRET1,
    '--key-id',
    'k1',
  ])
  assert.equal(cliManifestTampered.status, 1)
  assert.match(cliManifestTampered.stdout, /^INVALID anchor-manifest=.*error=invalid-signature/)

  // ---- 4. CLI key rotation: remove-old without --confirm keeps old keys; --confirm removes them and keeps history ----
  const rotateDir = await mkdtemp(join(tmpdir(), 'r557-rotate-'))
  try {
    const keyringPath = join(rotateDir, 'config-audit-keyring.json')
    await writeFile(keyringPath, await readFile(join(home, 'config-audit-keyring.json'), 'utf8'), { mode: 0o600 })
    const rotateNoConfirm = runCli('scripts/rotate-config-audit-key.mts', [
      '--keyring-file',
      keyringPath,
      '--new-key-id',
      'k2',
      '--new-secret',
      SECRET2,
      '--remove-old',
      '--json',
    ])
    assert.equal(rotateNoConfirm.status, 0, `${rotateNoConfirm.stdout} ${rotateNoConfirm.stderr}`)
    const noConfirmJson = JSON.parse(rotateNoConfirm.stdout.trim().split('\n').pop() ?? '{}') as Json
    assert.equal(noConfirmJson.activeKeyId, 'k2')
    assert.deepEqual(noConfirmJson.keyIds, ['k1', 'k2'], 'without --confirm old key stays')
    assert.deepEqual(noConfirmJson.removedKeyIds, [])
    assert.equal(noConfirmJson.removalSkipped, true)
    assert.equal(noConfirmJson.historyCount, 2)
    const afterNoConfirm = JSON.parse(await readFile(keyringPath, 'utf8')) as Json
    assert.deepEqual(afterNoConfirm.keys.map((key: Json) => key.id), ['k1', 'k2'])

    const rotateConfirm = runCli('scripts/rotate-config-audit-key.mts', [
      '--keyring-file',
      keyringPath,
      '--new-key-id',
      'k3',
      '--new-secret',
      SECRET3,
      '--remove-old',
      '--confirm',
      '--json',
    ])
    assert.equal(rotateConfirm.status, 0, `${rotateConfirm.stdout} ${rotateConfirm.stderr}`)
    const confirmJson = JSON.parse(rotateConfirm.stdout.trim().split('\n').pop() ?? '{}') as Json
    assert.equal(confirmJson.activeKeyId, 'k3')
    assert.deepEqual(confirmJson.keyIds, ['k3'], '--confirm removes old keys immediately')
    assert.deepEqual([...confirmJson.removedKeyIds].sort(), ['k1', 'k2'])
    assert.equal(confirmJson.removalSkipped, false)
    assert.equal(confirmJson.historyCount, 3)
    const afterConfirm = JSON.parse(await readFile(keyringPath, 'utf8')) as Json
    assert.deepEqual(afterConfirm.keys.map((key: Json) => key.id), ['k3'])
    assert.equal(afterConfirm.history.length, 3, 'rotation history is kept after key removal')
    assert.deepEqual(afterConfirm.history[0]?.keyIds, ['k1'])
    assert.deepEqual(afterConfirm.history[1]?.keyIds, ['k1', 'k2'])
    assert.deepEqual(afterConfirm.history[2]?.keyIds, ['k1', 'k2', 'k3'])

    const rotateKeep = runCli('scripts/rotate-config-audit-key.mts', [
      '--keyring-file',
      keyringPath,
      '--new-key-id',
      'k4',
      '--new-secret',
      SECRET4,
      '--json',
    ])
    assert.equal(rotateKeep.status, 0, `${rotateKeep.stdout} ${rotateKeep.stderr}`)
    const keepJson = JSON.parse(rotateKeep.stdout.trim().split('\n').pop() ?? '{}') as Json
    assert.deepEqual(keepJson.keyIds, ['k3', 'k4'], 'rotation without --remove-old keeps previous keys')
    assert.deepEqual(keepJson.removedKeyIds, [])
    assert.equal(keepJson.removalSkipped, false)
  } finally {
    await rm(rotateDir, { recursive: true, force: true })
  }

  // ---- 5. API rotation removal also requires confirm: true ----
  const apiNoConfirm = await api<Json>('/api/config-audit/rotate-key', {
    method: 'POST',
    body: JSON.stringify({ newKeyId: 'k2', newSecret: SECRET2, removeOldKeys: true }),
  })
  assert.equal(apiNoConfirm.status, 400)
  assert.equal(apiNoConfirm.body.error, 'confirmation-required')
  const keysUnchanged = await api<Json>('/api/config-audit/signing-keys')
  assert.deepEqual(keysUnchanged.body.keyIds, ['k1'], 'API rotate without confirm leaves keys unchanged')

  const apiConfirm = await api<Json>('/api/config-audit/rotate-key', {
    method: 'POST',
    body: JSON.stringify({ newKeyId: 'k2', newSecret: SECRET2, removeOldKeys: true, confirm: true }),
  })
  assert.equal(apiConfirm.status, 200, JSON.stringify(apiConfirm.body))
  assert.equal(apiConfirm.body.activeKeyId, 'k2')
  assert.deepEqual(apiConfirm.body.keyIds, ['k2'])
  assert.deepEqual(apiConfirm.body.removedKeyIds, ['k1'])
  const keysAfter = await api<Json>('/api/config-audit/signing-keys')
  assert.equal(keysAfter.body.activeKeyId, 'k2')
  assert.deepEqual(keysAfter.body.keyIds, ['k2'])
  assert.ok((keysAfter.body.history as Json[]).length >= 2, 'API rotation history is kept')
  assert.deepEqual((keysAfter.body.history as Json[]).at(-1)?.keyIds, ['k1', 'k2'])
  const rotateAudit = await api<Json>('/api/config-audit?limit=40&category=key&target=config-audit.signing-key')
  assert.ok((rotateAudit.body.entries as Json[]).some((entry) => entry.action === 'rotate'))

  console.log(
    'PASS R557 audit anchors/manifest/rotation: anchor history CLI verified, signed anchor manifest detects substitution, CLI/API rotation requires --confirm/confirm to remove old keys',
  )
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
