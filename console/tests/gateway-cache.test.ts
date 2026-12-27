import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  computeGatewayCacheKey,
  GatewayResponseCache,
  resolveMutationTargetTool,
} from '../agent-env-mcp-server/src/lib/gateway-cache.js'

const tempDir = await mkdtemp(join(tmpdir(), 'gateway-cache-'))
try {
  // 1. Canonical arg ordering produces identical key; identity/profile/scopes isolate strictly.
  const k1 = computeGatewayCacheKey({
    callerIdentity: 'tok_a',
    profile: 'coding',
    scopes: ['admin', 'user'],
    toolName: 'memory_get',
    args: { b: 2, a: 1 },
  })
  const k2 = computeGatewayCacheKey({
    callerIdentity: 'tok_a',
    profile: 'coding',
    scopes: ['user', 'admin'],
    toolName: 'memory_get',
    args: { a: 1, b: 2 },
  })
  assert.equal(k1, k2)
  assert.notEqual(
    k1,
    computeGatewayCacheKey({
      callerIdentity: 'tok_b',
      profile: 'coding',
      scopes: ['admin', 'user'],
      toolName: 'memory_get',
      args: { a: 1, b: 2 },
    }),
  )
  assert.notEqual(
    k1,
    computeGatewayCacheKey({
      callerIdentity: 'tok_a',
      profile: 'research',
      scopes: ['admin', 'user'],
      toolName: 'memory_get',
      args: { a: 1, b: 2 },
    }),
  )
  assert.notEqual(
    k1,
    computeGatewayCacheKey({
      callerIdentity: 'tok_a',
      profile: 'coding',
      scopes: ['user'],
      toolName: 'memory_get',
      args: { a: 1, b: 2 },
    }),
  )

  const cache = new GatewayResponseCache(tempDir)
  let now = 1_000_000

  // 2. Disabled by default.
  const disabledGet = await cache.get({
    callerIdentity: 'tok_a',
    profile: 'coding',
    scopes: ['user'],
    toolName: 'memory_get',
    args: { key: 'x' },
  }, now)
  assert.equal(disabledGet.hit, false)
  if (!disabledGet.hit) assert.equal(disabledGet.reason, 'disabled')

  // 3. Enable cache with tight capacity and entry byte limit.
  await cache.updatePolicy({
    enabled: true,
    defaultTtlMs: 10_000,
    maxEntries: 10,
    maxEntryBytes: 1024,
    toolTtlOverrides: { time_convert: 5_000 },
  })

  const baseReq = {
    callerIdentity: 'tok_a',
    profile: 'coding',
    scopes: ['user'],
    toolName: 'memory_get',
    args: { key: 'alpha', nested: { z: 1, a: 2 } },
  }
  const stored = await cache.set(baseReq, { content: [{ type: 'text', text: 'secret-alpha' }] }, now)
  assert.equal(stored.stored, true)

  // Hit with reordered nested args.
  const hit = await cache.get<{ content: Array<{ type: string; text: string }> }>(
    { ...baseReq, args: { nested: { a: 2, z: 1 }, key: 'alpha' } },
    now + 1000,
  )
  assert.equal(hit.hit, true)
  if (hit.hit) {
    assert.equal(hit.value.content[0]?.text, 'secret-alpha')
    // Mutating returned object must NOT corrupt cached copy.
    hit.value.content[0]!.text = 'mutated'
  }
  const hitAgain = await cache.get<{ content: Array<{ type: string; text: string }> }>(baseReq, now + 1500)
  assert.equal(hitAgain.hit, true)
  if (hitAgain.hit) assert.equal(hitAgain.value.content[0]?.text, 'secret-alpha')

  // Identity isolation: different caller, profile, or scopes MUST miss.
  assert.equal((await cache.get({ ...baseReq, callerIdentity: 'tok_b' }, now + 1600)).hit, false)
  assert.equal((await cache.get({ ...baseReq, profile: 'full' }, now + 1600)).hit, false)
  assert.equal((await cache.get({ ...baseReq, scopes: ['admin'] }, now + 1600)).hit, false)

  // TTL expiration.
  const expired = await cache.get(baseReq, now + 12_000)
  assert.equal(expired.hit, false)
  if (!expired.hit) assert.equal(expired.reason, 'expired')

  // 4. Write-through cross-domain invalidation.
  await cache.set({ ...baseReq, toolName: 'fs_read', args: { path: 'a.ts' } }, { text: 'file' }, now)
  await cache.set({ ...baseReq, toolName: 'symbol_search', args: { q: 'foo' } }, { text: 'sym' }, now)
  await cache.set({ ...baseReq, toolName: 'skill_read', args: { slug: 's' } }, { text: 'skill' }, now)
  const invCount = cache.invalidateForMutation('fs_write')
  assert.equal(invCount, 2)
  assert.equal((await cache.get({ ...baseReq, toolName: 'fs_read', args: { path: 'a.ts' } }, now)).hit, false)
  assert.equal((await cache.get({ ...baseReq, toolName: 'symbol_search', args: { q: 'foo' } }, now)).hit, false)
  assert.equal((await cache.get({ ...baseReq, toolName: 'skill_read', args: { slug: 's' } }, now)).hit, true)

  // 5. Volatile tool bypass (unless overridden in policy) & oversize skip.
  const volatileSkip = await cache.set({ ...baseReq, toolName: 'web_fetch', args: { url: 'https://example.com' } }, { text: 'x' }, now)
  assert.equal(volatileSkip.stored, false)
  assert.equal(volatileSkip.reason, 'volatile')
  const overrideStored = await cache.set({ ...baseReq, toolName: 'time_convert', args: { ts: 1 } }, { text: 'ok' }, now)
  assert.equal(overrideStored.stored, true)
  const oversize = await cache.set({ ...baseReq, toolName: 'fs_read', args: { big: true } }, { text: 'X'.repeat(1100) }, now)
  assert.equal(oversize.stored, false)
  assert.equal(oversize.reason, 'oversize')

  // 6. LRU eviction.
  await cache.updatePolicy({ enabled: true, maxEntries: 10, maxEntryBytes: 1024, defaultTtlMs: 30_000 })
  cache.purge()
  for (let i = 0; i < 12; i += 1) {
    await cache.set({ ...baseReq, toolName: 'fs_read', args: { i } }, { i }, now + i)
  }
  const snap = await cache.snapshot(now + 20)
  assert.equal(snap.stats.activeEntries, 10)
  assert.ok(snap.stats.evictions >= 2)
  assert.equal((await cache.get({ ...baseReq, toolName: 'fs_read', args: { i: 0 } }, now + 25)).hit, false)
  assert.equal((await cache.get({ ...baseReq, toolName: 'fs_read', args: { i: 11 } }, now + 25)).hit, true)

  // 7. Purge by callerIdentity (inserting tok_other evicts 1 LRU fs_read entry, leaving 9).
  await cache.set({ ...baseReq, callerIdentity: 'tok_other', toolName: 'memory_get', args: { k: 1 } }, { ok: 1 }, now + 30)
  assert.equal(cache.purge({ callerIdentity: 'tok_other' }), 1)
  assert.equal(cache.purge({ domain: 'fs' }), 9)

  // 8. Wave 22 regressions: tool_dispatch target resolution, code_mode_exec wildcard purge,
  // multi-workspace roots isolation, and cross-process policyCache TTL refresh.
  assert.equal(resolveMutationTargetTool('tool_dispatch', { tool: 'memory_set' }), 'memory_set')
  assert.equal(resolveMutationTargetTool('fs_write', { path: 'x' }), 'fs_write')
  await cache.set({ ...baseReq, toolName: 'memory_get', args: { key: 'm1' } }, { val: 1 }, now + 40)
  await cache.set({ ...baseReq, toolName: 'fs_read', args: { path: 'f1' } }, { val: 2 }, now + 40)
  await cache.set({ ...baseReq, toolName: 'skill_read', args: { slug: 's1' } }, { val: 3 }, now + 40)
  assert.equal(cache.invalidateForMutation(resolveMutationTargetTool('tool_dispatch', { tool: 'memory_set' })), 1)
  assert.equal((await cache.get({ ...baseReq, toolName: 'memory_get', args: { key: 'm1' } }, now + 41)).hit, false)
  assert.equal((await cache.get({ ...baseReq, toolName: 'fs_read', args: { path: 'f1' } }, now + 41)).hit, true)
  assert.equal(cache.invalidateForMutation('code_mode_exec'), 2)
  assert.equal((await cache.get({ ...baseReq, toolName: 'fs_read', args: { path: 'f1' } }, now + 42)).hit, false)
  assert.equal((await cache.get({ ...baseReq, toolName: 'skill_read', args: { slug: 's1' } }, now + 42)).hit, false)

  const rootA = computeGatewayCacheKey({ ...baseReq, scopes: ['user', 'roots=/ws/a'] })
  const rootB = computeGatewayCacheKey({ ...baseReq, scopes: ['user', 'roots=/ws/b'] })
  assert.notEqual(rootA, rootB)

  const diskPolicy = JSON.parse(await readFile(cache.filePath, 'utf8'))
  diskPolicy.policy.defaultTtlMs = 45_000
  await writeFile(cache.filePath, JSON.stringify(diskPolicy, null, 2) + '\n', 'utf8')
  const tLoad = Date.now()
  assert.equal((await cache.getPolicy(tLoad + 5_000)).defaultTtlMs, 45_000)

  console.log('PASS gateway-cache tests (identity/profile/scopes/roots isolation, canonical keys, deep-clone safety, TTL, cross-domain & code_mode_exec invalidation, tool_dispatch target, policy TTL refresh, volatile bypass, oversize skip, LRU eviction, purge)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
