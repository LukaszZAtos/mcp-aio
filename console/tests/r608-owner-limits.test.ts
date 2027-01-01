/**
 * R608 per-owner limits suite.
 *
 * Covers, for the three in-memory tables the console bounds:
 * 1. External MCP session table: idle TTL for named rows (default 30 min) and
 *    synthetic `http_*` rows (5 min), per-owner soft eviction of the oldest row,
 *    another owner untouched, hard refusal only with AGENT_ENV_OWNER_LIMITS_HARD=1.
 * 2. Elevation table: per-owner soft eviction of the oldest grant, another owner
 *    untouched, hard refusal (reason 'owner'), TTL expiry, global cap unchanged.
 * 3. Gateway cache: per-caller cap (default 100, env AGENT_ENV_OWNER_CACHE_LIMIT),
 *    LRU of the caller's own entry, another caller untouched, global cap 500 unchanged.
 * 4. Environment parsing: the five variables with their range and default.
 *
 * Run from console/:
 *   npx tsx tests/r608-owner-limits.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ownerLimitConfigFromEnv } from '../agent-env-mcp-server/src/config.js'
import {
  defaultGatewayCachePolicy,
  GatewayResponseCache,
  type GatewayCacheKeyInput,
} from '../agent-env-mcp-server/src/lib/gateway-cache.js'
import {
  HTTP_SESSION_TTL_MS,
  pruneExternalSessions,
  reserveExternalSession,
  type ExternalSessionRow,
} from '../src/server/external-sessions.js'
import { reserveScopeElevation, type ExpiringGrant } from '../src/server/scope-elevations.js'

// ---- 1. External session rows: TTL and per-owner cap ----
{
  const now = Date.parse('2027-01-01T12:00:00.000Z')
  const ttlMs = 1_800_000 // 30 min default
  const rows = new Map<string, ExternalSessionRow>()
  rows.set('named-fresh', { sessionId: 'named-fresh', tokenId: 'tok_a', ownerKey: 'tok_a', lastSeenAt: new Date(now - 29 * 60_000).toISOString() })
  rows.set('named-old', { sessionId: 'named-old', tokenId: 'tok_a', ownerKey: 'tok_a', lastSeenAt: new Date(now - 31 * 60_000).toISOString() })
  rows.set('http_fresh', { sessionId: 'http_fresh', tokenId: 'tok_a', ownerKey: 'tok_a', lastSeenAt: new Date(now - 4 * 60_000).toISOString() })
  rows.set('http_old', { sessionId: 'http_old', tokenId: 'tok_a', ownerKey: 'tok_a', lastSeenAt: new Date(now - 6 * 60_000).toISOString() })
  const removed = pruneExternalSessions(rows, now, { ttlMs })
  assert.equal(removed, 2, 'two idle rows are dropped')
  assert.equal(rows.has('named-fresh'), true, 'a named row inside 30 min stays')
  assert.equal(rows.has('named-old'), false, 'a named row past 30 min is dropped')
  assert.equal(rows.has('http_fresh'), true, 'an http_* row inside 5 min stays')
  assert.equal(rows.has('http_old'), false, 'an http_* row past 5 min is dropped')
  assert.equal(HTTP_SESSION_TTL_MS, 5 * 60_000)
}

{
  const now = Date.parse('2027-01-01T12:00:00.000Z')
  const ttlMs = 1_800_000
  const rows = new Map<string, ExternalSessionRow>()
  // Owner A already holds 2 named rows (limit 2); owner B holds 1.
  rows.set('a1', { sessionId: 'a1', tokenId: 'tok_a', ownerKey: 'tok_a', lastSeenAt: new Date(now - 60_000).toISOString() })
  rows.set('a2', { sessionId: 'a2', tokenId: 'tok_a', ownerKey: 'tok_a', lastSeenAt: new Date(now - 30_000).toISOString() })
  rows.set('b1', { sessionId: 'b1', tokenId: 'tok_b', ownerKey: 'tok_b', lastSeenAt: new Date(now - 10_000).toISOString() })
  // A synthetic http_* row is not counted against the owner cap.
  rows.set('http_x', { sessionId: 'http_x', tokenId: 'tok_a', ownerKey: 'tok_a', lastSeenAt: new Date(now).toISOString() })

  const soft = reserveExternalSession(rows, { sessionId: 'a3', ownerKey: 'tok_a', nowMs: now, ttlMs, perOwner: 2, hard: false })
  assert.equal(soft.ok, true)
  assert.equal(soft.ok && soft.evicted, 1, 'soft limit evicts one oldest row of this owner')
  assert.equal(rows.has('a1'), false, 'the oldest row of owner A is the one removed')
  assert.equal(rows.has('a2'), true, 'the newer row of owner A stays')
  assert.equal(rows.has('b1'), true, 'owner B is untouched')
  assert.equal(rows.has('http_x'), true, 'an http_* row is never evicted by the owner cap')

  // Hard mode refuses instead of evicting.
  const hardRows = new Map<string, ExternalSessionRow>()
  hardRows.set('h1', { sessionId: 'h1', tokenId: 'tok_a', ownerKey: 'tok_a', lastSeenAt: new Date(now - 120_000).toISOString() })
  hardRows.set('h2', { sessionId: 'h2', tokenId: 'tok_a', ownerKey: 'tok_a', lastSeenAt: new Date(now - 30_000).toISOString() })
  const hard = reserveExternalSession(hardRows, { sessionId: 'h3', ownerKey: 'tok_a', nowMs: now, ttlMs, perOwner: 2, hard: true })
  assert.equal(hard.ok, false, 'hard mode refuses a new named session at the cap')
  if (!hard.ok) {
    assert.equal(hard.limit, 2)
    assert.ok(hard.retryAfterSec >= 1, 'hard refusal carries a wait time')
    assert.equal(hard.retryAfterSec, Math.ceil((now - 120_000 + ttlMs - now) / 1000))
  }
  assert.equal(hardRows.has('h1') && hardRows.has('h2'), true, 'hard mode evicts nobody')

  // Existing session id is an update, not a new row.
  const update = reserveExternalSession(hardRows, { sessionId: 'h1', ownerKey: 'tok_a', nowMs: now, ttlMs, perOwner: 2, hard: true })
  assert.equal(update.ok, true, 'an existing session row is updated without a limit check')

  // A synthetic http_* session is always accepted.
  const synthetic = reserveExternalSession(hardRows, { sessionId: 'http_new', ownerKey: 'tok_a', nowMs: now, ttlMs, perOwner: 2, hard: true })
  assert.equal(synthetic.ok, true, 'http_* rows are not limited per owner')
}

// ---- 2. Elevations: per-owner cap beside the global 200 ----
{
  const now = 1_000_000
  type Grant = ExpiringGrant & { tokenId: string | null; callerKey: string; grantedAt: string }
  const make = (tokenId: string | null, callerKey: string, grantedAt: number, ttl = 900_000): Grant => ({
    tokenId,
    callerKey,
    grantedAt: new Date(grantedAt).toISOString(),
    expiresAt: grantedAt + ttl,
  })
  const grants = new Map<string, Grant>()
  const ownerOf = (g: Grant) => g.tokenId ?? `tok_${g.callerKey}`
  const grantedAtOf = (g: Grant) => Date.parse(g.grantedAt)
  // Owner A holds 5 grants (limit 5), owner B holds 1.
  for (let i = 0; i < 5; i += 1) {
    grants.set(`ka${i}`, make('tok_ownerA', `ka${i}`, now - (5 - i) * 60_000))
  }
  grants.set('kb0', make('tok_ownerB', 'kb0', now - 10_000))

  const soft = reserveScopeElevation(grants, 'ka5', make('tok_ownerA', 'ka5', now), 200, now, {
    maxPerOwner: 5,
    hard: false,
    ownerOf,
    grantedAtOf,
  })
  assert.equal(soft.ok, true, 'soft owner cap accepts a new grant')
  assert.equal(grants.has('ka0'), false, 'the oldest grant of owner A is evicted')
  assert.equal(grants.has('ka1'), true, 'the newer grants of owner A stay')
  assert.equal(grants.has('kb0'), true, 'owner B is untouched')

  // Hard mode: refuse with reason 'owner' and evict nobody.
  const hardGrants = new Map<string, Grant>()
  for (let i = 0; i < 5; i += 1) {
    hardGrants.set(`ha${i}`, make('tok_ownerA', `ha${i}`, now - (5 - i) * 60_000))
  }
  const hard = reserveScopeElevation(hardGrants, 'ha5', make('tok_ownerA', 'ha5', now), 200, now, {
    maxPerOwner: 5,
    hard: true,
    ownerOf,
    grantedAtOf,
  })
  assert.equal(hard.ok, false)
  if (!hard.ok) {
    assert.equal(hard.reason, 'owner')
    assert.equal(hard.limit, 5)
    assert.ok(hard.retryAfterSec >= 1)
  }
  assert.equal(hardGrants.size, 5, 'hard refusal evicts no grant')

  // Another owner is accepted in hard mode.
  const other = reserveScopeElevation(hardGrants, 'hb0', make('tok_ownerB', 'hb0', now), 200, now, {
    maxPerOwner: 5,
    hard: true,
    ownerOf,
    grantedAtOf,
  })
  assert.equal(other.ok, true, 'a different owner is not blocked by owner A')

  // TTL expiry frees a slot before the owner cap is checked.
  const ttlGrants = new Map<string, Grant>()
  for (let i = 0; i < 5; i += 1) {
    ttlGrants.set(`ea${i}`, make('tok_ownerA', `ea${i}`, now - 60_000, 30_000))
  }
  const afterTtl = reserveScopeElevation(ttlGrants, 'ea5', make('tok_ownerA', 'ea5', now + 31_000), 200, now + 31_000, {
    maxPerOwner: 5,
    hard: true,
    ownerOf,
    grantedAtOf,
  })
  assert.equal(afterTtl.ok, true, 'expired grants are reclaimed before the owner check')

  // Global cap without owner options is unchanged (R514 behaviour).
  const globalGrants = new Map<string, ExpiringGrant>()
  assert.equal(reserveScopeElevation(globalGrants, 'x', { expiresAt: now + 60_000 }, 2, now).ok, true)
  assert.equal(reserveScopeElevation(globalGrants, 'y', { expiresAt: now + 30_000 }, 2, now).ok, true)
  const refused = reserveScopeElevation(globalGrants, 'z', { expiresAt: now + 60_000 }, 2, now)
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.equal(refused.retryAfterSec, 30)
  assert.equal(globalGrants.has('x') && globalGrants.has('y'), true, 'the global cap still never evicts a live grant')
}

// ---- 3. Gateway cache: per-caller cap, own LRU, global cap unchanged ----
{
  const tempDir = await mkdtemp(join(tmpdir(), 'r608-gateway-cache-'))
  try {
    const cache = new GatewayResponseCache(tempDir)
    let now = 2_000_000
    await cache.updatePolicy({
      enabled: true,
      defaultTtlMs: 60_000,
      maxEntries: 500,
      maxEntriesPerCaller: 3,
      maxEntryBytes: 4096,
      toolTtlOverrides: {},
    })
    const req = (callerIdentity: string, i: number): GatewayCacheKeyInput => ({
      callerIdentity,
      profile: 'coding',
      scopes: ['user'],
      toolName: 'memory_get',
      args: { key: `k${i}` },
    })
    // Caller A stores 4 entries; the 4th evicts A's oldest.
    for (let i = 0; i < 4; i += 1) {
      const stored = await cache.set(req('tok_a', i), { text: `a-${i}` }, now + i * 1000)
      assert.equal(stored.stored, true)
    }
    // Caller B stores 2 entries and must stay untouched.
    for (let i = 0; i < 2; i += 1) {
      await cache.set(req('tok_b', i), { text: `b-${i}` }, now + 5000 + i * 1000)
    }
    const hitA0 = await cache.get(req('tok_a', 0), now + 9000)
    const hitA1 = await cache.get(req('tok_a', 1), now + 9000)
    const hitA3 = await cache.get(req('tok_a', 3), now + 9000)
    assert.equal(hitA0.hit, false, 'the oldest entry of caller A is evicted at the per-caller cap')
    assert.equal(hitA1.hit, true, 'the next entries of caller A stay')
    assert.equal(hitA3.hit, true, 'the newest entry of caller A stays')
    const hitB0 = await cache.get(req('tok_b', 0), now + 9000)
    const hitB1 = await cache.get(req('tok_b', 1), now + 9000)
    assert.equal(hitB0.hit && hitB1.hit, true, 'caller B keeps both entries')
    const snap = await cache.snapshot(now + 9500)
    assert.ok(snap.stats.callerEvictions >= 1, 'the per-caller eviction is counted')
    assert.ok(snap.stats.activeEntries <= 500, 'the global cap is still 500')
    assert.equal(snap.policy.maxEntries, 500, 'the global cap value is unchanged')
    assert.equal(snap.policy.maxEntriesPerCaller, 3)

    // Policy update clamps maxEntriesPerCaller.
    const clamped = await cache.updatePolicy({ maxEntriesPerCaller: 0 })
    assert.equal(clamped.maxEntriesPerCaller, 1, 'zero clamps to 1')
    const huge = await cache.updatePolicy({ maxEntriesPerCaller: 50_000 })
    assert.equal(huge.maxEntriesPerCaller, 10_000, 'a huge value clamps to 10 000')

    // Default policy reads AGENT_ENV_OWNER_CACHE_LIMIT (default 100).
    const previous = process.env.AGENT_ENV_OWNER_CACHE_LIMIT
    try {
      delete process.env.AGENT_ENV_OWNER_CACHE_LIMIT
      assert.equal(defaultGatewayCachePolicy().maxEntriesPerCaller, 100, 'default per-caller cap is 100')
      assert.equal(defaultGatewayCachePolicy().maxEntries, 500, 'default global cap stays 500')
      process.env.AGENT_ENV_OWNER_CACHE_LIMIT = '7'
      assert.equal(defaultGatewayCachePolicy().maxEntriesPerCaller, 7, 'env overrides the per-caller cap')
      process.env.AGENT_ENV_OWNER_CACHE_LIMIT = '0'
      assert.equal(defaultGatewayCachePolicy().maxEntriesPerCaller, 1, 'env zero clamps to 1')
    } finally {
      if (previous === undefined) delete process.env.AGENT_ENV_OWNER_CACHE_LIMIT
      else process.env.AGENT_ENV_OWNER_CACHE_LIMIT = previous
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

// ---- 4. Environment parsing: five variables, defaults, range, hard flag ----
{
  const defaults = ownerLimitConfigFromEnv({})
  assert.deepEqual(defaults, {
    ownerSessionLimit: 10,
    ownerSessionTtlMs: 1_800_000,
    ownerElevationLimit: 5,
    ownerCacheLimit: 100,
    ownerLimitsHard: false,
  })
  const custom = ownerLimitConfigFromEnv({
    AGENT_ENV_OWNER_SESSION_LIMIT: '12',
    AGENT_ENV_OWNER_SESSION_TTL_MS: '600000',
    AGENT_ENV_OWNER_ELEVATION_LIMIT: '3',
    AGENT_ENV_OWNER_CACHE_LIMIT: '50',
    AGENT_ENV_OWNER_LIMITS_HARD: '1',
  })
  assert.deepEqual(custom, {
    ownerSessionLimit: 12,
    ownerSessionTtlMs: 600_000,
    ownerElevationLimit: 3,
    ownerCacheLimit: 50,
    ownerLimitsHard: true,
  })
  const clamped = ownerLimitConfigFromEnv({
    AGENT_ENV_OWNER_SESSION_LIMIT: '999',
    AGENT_ENV_OWNER_SESSION_TTL_MS: '1',
    AGENT_ENV_OWNER_ELEVATION_LIMIT: '0',
    AGENT_ENV_OWNER_CACHE_LIMIT: '999999',
    AGENT_ENV_OWNER_LIMITS_HARD: 'true',
  })
  assert.equal(clamped.ownerSessionLimit, 200, 'session limit clamps to 200')
  assert.equal(clamped.ownerSessionTtlMs, 60_000, 'session TTL clamps to 60 000 ms')
  assert.equal(clamped.ownerElevationLimit, 1, 'elevation limit clamps to 1')
  assert.equal(clamped.ownerCacheLimit, 10_000, 'cache limit clamps to 10 000')
  assert.equal(clamped.ownerLimitsHard, true, '"true" turns the hard flag on')
  const bad = ownerLimitConfigFromEnv({ AGENT_ENV_OWNER_SESSION_LIMIT: 'nope', AGENT_ENV_OWNER_LIMITS_HARD: '0' })
  assert.equal(bad.ownerSessionLimit, 10, 'a non-number keeps the default')
  assert.equal(bad.ownerLimitsHard, false)
}

console.log(
  'PASS R608 owner limits (session TTL 30 min/http 5 min, soft eviction oldest own row, other owner untouched, hard refusal with AGENT_ENV_OWNER_LIMITS_HARD=1, elevation per-owner cap, cache per-caller LRU 100/global 500, env defaults/range)',
)
