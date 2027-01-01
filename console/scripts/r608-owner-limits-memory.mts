/**
 * R608 memory measurement for the three per-owner caps.
 *
 * Fills the real helpers with 1k and 10k owners and reports the retained row
 * count and the measured heap growth (process.memoryUsage().heapUsed, after
 * global.gc when Node is started with --expose-gc). The global caps stay 200
 * sessions, 200 elevations and 500 cache entries, so memory is bounded by the
 * same numbers as R607 even when the owner count grows.
 *
 * Run from console/ (one process per table and owner count):
 *   node --expose-gc --import tsx scripts/r608-owner-limits-memory.mts sessions 1000
 *   node --expose-gc --import tsx scripts/r608-owner-limits-memory.mts sessions 10000
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { GatewayResponseCache, type GatewayCacheKeyInput } from '../agent-env-mcp-server/src/lib/gateway-cache.js'
import {
  pruneExternalSessions,
  reserveExternalSession,
  type ExternalSessionRow,
} from '../src/server/external-sessions.js'
import { reserveScopeElevation, type ExpiringGrant } from '../src/server/scope-elevations.js'

type Gc = () => void
const gc = (globalThis as { gc?: Gc }).gc
const heap = (): number => {
  gc?.()
  return process.memoryUsage().heapUsed
}
const mb = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(2)} MB`

async function measureSessions(owners: number): Promise<{ rows: number; heapBytes: number }> {
  const now = Date.parse('2027-01-01T12:00:00.000Z')
  const ttlMs = 1_800_000
  const maxTotal = 200
  const perOwner = 10
  const sessions = new Map<string, ExternalSessionRow>()
  const before = heap()
  for (let o = 0; o < owners; o += 1) {
    const ownerKey = `owner_${o}`
    for (let s = 0; s < perOwner; s += 1) {
      const sessionId = `owner_${o}_session_${s}`
      pruneExternalSessions(sessions, now, { ttlMs })
      reserveExternalSession(sessions, { sessionId, ownerKey, nowMs: now, ttlMs, perOwner, hard: false })
      if (sessions.size >= maxTotal) {
        const oldest = sessions.keys().next().value
        if (oldest) sessions.delete(oldest)
      }
      sessions.set(sessionId, {
        sessionId,
        tokenId: ownerKey,
        ownerKey,
        lastSeenAt: new Date(now).toISOString(),
      })
    }
  }
  const after = heap()
  return { rows: sessions.size, heapBytes: after - before }
}

function measureElevations(owners: number): { rows: number; heapBytes: number } {
  const now = 1_800_000
  const grants = new Map<string, ExpiringGrant & { tokenId: string | null; callerKey: string; grantedAt: string }>()
  const maxTotal = 200
  const perOwner = 5
  const before = heap()
  for (let o = 0; o < owners; o += 1) {
    const agentId = `agent_${o}`
    for (let g = 0; g < perOwner; g += 1) {
      const key = `${agentId}_${g}`
      reserveScopeElevation(
        grants,
        key,
        { tokenId: `tok_${agentId}_${g}`, callerKey: key, grantedAt: new Date(now).toISOString(), expiresAt: now + 900_000 },
        maxTotal,
        now,
        {
          maxPerOwner: perOwner,
          hard: false,
          ownerOf: (grant) => grant.tokenId ?? `tok_${grant.callerKey}`,
          grantedAtOf: (grant) => Date.parse(grant.grantedAt),
        },
      )
    }
  }
  const after = heap()
  return { rows: grants.size, heapBytes: after - before }
}

async function measureCache(callers: number): Promise<{ rows: number; heapBytes: number; retainedBytes: number; valueBytes: number }> {
  const dir = await mkdtemp(join(tmpdir(), 'r608-memory-cache-'))
  try {
    const cache = new GatewayResponseCache(dir)
    const now = 1_000_000
    await cache.updatePolicy({
      enabled: true,
      defaultTtlMs: 60_000,
      maxEntries: 500,
      maxEntriesPerCaller: 100,
      maxEntryBytes: 131_072,
      toolTtlOverrides: {},
    })
    const before = heap()
    for (let c = 0; c < callers; c += 1) {
      const callerIdentity = `caller_${c}`
      for (let i = 0; i < 100; i += 1) {
        const input: GatewayCacheKeyInput = {
          callerIdentity,
          profile: 'coding',
          scopes: ['user'],
          toolName: 'memory_get',
          args: { key: `key_${i}`, caller: c },
        }
        await cache.set(input, { content: [{ type: 'text', text: 'x'.repeat(900) }] }, now + i)
      }
    }
    const snap = await cache.snapshot(now + 200)
    const after = heap()
    // Retained bytes of the 500 entries: heap after the fill minus heap after
    // purging them (the absolute delta above also includes V8 releasing
    // garbage collected during the many evicted writes, so it can go negative).
    cache.purge()
    const afterPurge = heap()
    return {
      rows: snap.stats.activeEntries,
      heapBytes: after - before,
      retainedBytes: after - afterPurge,
      valueBytes: snap.stats.bytesUsed,
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// One scenario and one owner count per process: a fresh process keeps the
// heap delta free of the other tables and of an earlier table's garbage.
const scenario = process.argv[2] ?? 'sessions'
const owners = Number.parseInt(process.argv[3] ?? '1000', 10)
if (scenario === 'sessions') {
  const m = await measureSessions(owners)
  console.log(`sessions owners=${owners} rows=${m.rows} heap=${mb(m.heapBytes)}`)
} else if (scenario === 'elevations') {
  const m = measureElevations(owners)
  console.log(`elevations owners=${owners} rows=${m.rows} heap=${mb(m.heapBytes)}`)
} else if (scenario === 'cache') {
  const m = await measureCache(owners)
  console.log(
    `cache owners=${owners} rows=${m.rows} valueBytes=${(m.valueBytes / 1024).toFixed(0)} KiB retained=${mb(m.retainedBytes)} heapDelta=${mb(m.heapBytes)}`,
  )
} else {
  console.error('usage: r608-owner-limits-memory.mts <sessions|elevations|cache> <owners>')
  process.exitCode = 2
}
