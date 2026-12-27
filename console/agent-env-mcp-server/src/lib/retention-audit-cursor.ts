/**
 * R538: stable before/after cursor for the prune audit history. The token
 * binds the normalized filter context (from, to, actor, dryRun) and an anchor
 * event key (ts, seq, id); changing filters with an old token is a clear
 * INVALID_RETENTION_AUDIT_CURSOR_CONTEXT error.
 */
import { createHash } from 'node:crypto'

export const RETENTION_AUDIT_CURSOR_VERSION = 1

export interface RetentionAuditFilterContext {
  fromMs: number | null
  toMs: number | null
  actor: string | null
  dryRun: boolean | null
  hash: string
}

export interface RetentionAuditCursorAnchor {
  ts: string
  seq: number
  id: string
}

export interface RetentionAuditCursor {
  v: 1
  filtersHash: string
  anchor: RetentionAuditCursorAnchor
}

export interface RetentionAuditCountRange {
  min: number | null
  max: number | null
}

export function retentionAuditFilterContext(input: {
  fromMs?: number | null
  toMs?: number | null
  actor?: string | null
  dryRun?: boolean | null
  eventId?: string | null
  trigger?: 'operator' | 'schedule' | null
  actorTokenId?: string | null
  countFilters?: Record<string, RetentionAuditCountRange> | null
} = {}): RetentionAuditFilterContext {
  const fromMs = typeof input.fromMs === 'number' && Number.isFinite(input.fromMs) ? Math.trunc(input.fromMs) : null
  const toMs = typeof input.toMs === 'number' && Number.isFinite(input.toMs) ? Math.trunc(input.toMs) : null
  const actorRaw = typeof input.actor === 'string' ? input.actor.trim() : ''
  const actor = actorRaw ? actorRaw.slice(0, 120) : null
  const actorTokenIdRaw = typeof input.actorTokenId === 'string' ? input.actorTokenId.trim() : ''
  const actorTokenId = actorTokenIdRaw ? actorTokenIdRaw.slice(0, 200) : null
  const dryRun = input.dryRun === true ? true : input.dryRun === false ? false : null
  const eventIdRaw = typeof input.eventId === 'string' ? input.eventId.trim() : ''
  const eventId = eventIdRaw ? eventIdRaw : null
  const trigger = input.trigger === 'schedule' ? 'schedule' : input.trigger === 'operator' ? 'operator' : null
  const countFilters: Record<string, RetentionAuditCountRange> = {}
  if (input.countFilters && typeof input.countFilters === 'object') {
    for (const key of Object.keys(input.countFilters).sort()) {
      const range = input.countFilters[key]
      if (!range) continue
      const min = typeof range.min === 'number' && Number.isSafeInteger(range.min) && range.min >= 0 ? range.min : null
      const max = typeof range.max === 'number' && Number.isSafeInteger(range.max) && range.max >= 0 ? range.max : null
      if (min === null && max === null) continue
      countFilters[key] = { min, max }
    }
  }
  const hashInput: Record<string, unknown> = {
    v: RETENTION_AUDIT_CURSOR_VERSION,
    fromMs,
    toMs,
    actor,
    dryRun,
    eventId,
    trigger,
    countFilters,
  }
  if (actorTokenId !== null) hashInput.actorTokenId = actorTokenId
  const hash = createHash('sha256').update(JSON.stringify(hashInput), 'utf8').digest('hex')
  return { fromMs, toMs, actor, dryRun, hash, ...(actorTokenId !== null ? { actorTokenId } : {}) }
}

export function encodeRetentionAuditCursor(filtersHash: string, anchor: RetentionAuditCursorAnchor): string {
  const payload: RetentionAuditCursor = {
    v: RETENTION_AUDIT_CURSOR_VERSION,
    filtersHash,
    anchor: { ts: anchor.ts, seq: anchor.seq, id: anchor.id },
  }
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

export function parseRetentionAuditCursor(raw: string): { ok: true; cursor: RetentionAuditCursor } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{8,2048}$/.test(raw)) return { ok: false, error: 'malformed_cursor' }
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<RetentionAuditCursor>
    if (!parsed || typeof parsed !== 'object' || parsed.v !== RETENTION_AUDIT_CURSOR_VERSION) return { ok: false, error: 'invalid_cursor_version' }
    if (typeof parsed.filtersHash !== 'string' || !/^[a-f0-9]{64}$/.test(parsed.filtersHash)) return { ok: false, error: 'invalid_cursor_filters' }
    const anchor = parsed.anchor
    if (
      !anchor || typeof anchor !== 'object' ||
      typeof anchor.ts !== 'string' || !Number.isFinite(Date.parse(anchor.ts)) ||
      typeof anchor.seq !== 'number' || !Number.isSafeInteger(anchor.seq) || anchor.seq < 0 ||
      typeof anchor.id !== 'string' || anchor.id.length < 1 || anchor.id.length > 200
    ) return { ok: false, error: 'invalid_cursor_anchor' }
    return {
      ok: true,
      cursor: {
        v: RETENTION_AUDIT_CURSOR_VERSION,
        filtersHash: parsed.filtersHash,
        anchor: { ts: anchor.ts, seq: anchor.seq, id: anchor.id },
      },
    }
  } catch {
    return { ok: false, error: 'malformed_cursor' }
  }
}

export function compareRetentionAuditNewer(
  a: RetentionAuditCursorAnchor,
  b: RetentionAuditCursorAnchor,
): number {
  const ta = Date.parse(a.ts)
  const tb = Date.parse(b.ts)
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb
  if (a.seq !== b.seq) return a.seq - b.seq
  return a.id.localeCompare(b.id)
}
