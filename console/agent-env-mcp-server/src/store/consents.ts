/**
 * Consent for irreversible actions, one append-only line per grant or revoke.
 *
 * A consent names one action from the registry, who gave it, when it ends and
 * optionally one exact parameter hash. It is reusable until it expires, because
 * an operator who allows a deploy allows the deploy, not the first of its five
 * calls. A revoke is a new line for the same id, so history stays readable and
 * a torn line cannot hide the rest of the file.
 */
import { randomBytes } from 'node:crypto'
import { dirname } from 'node:path'

import { appendJsonlLine, journalMaxBytes, type JournalLimit } from '../lib/append-log.js'
import { FileTooLargeError, readTextFileCapped } from '../lib/bounded-read.js'
import { ensureDir } from '../lib/fsx.js'

export const CONSENTS_JOURNAL_LIMIT: JournalLimit = {
  envName: 'AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES',
  defaultBytes: 16 * 1024 * 1024,
}

export const CONSENT_MIN_TTL_MS = 1_000
export const CONSENT_MAX_TTL_MS = 7 * 24 * 60 * 60_000
export const CONSENT_DEFAULT_TTL_MS = 15 * 60_000

export type ConsentState = 'active' | 'expired' | 'revoked'

export interface ConsentRecord {
  version: 1
  id: string
  action: string
  grantedBy: string
  grantedAt: string
  expiresAt: string
  ttlMs: number
  /** Bound to one exact call when set; `null` means "any call of this action". */
  paramsHash: string | null
  note: string | null
  revokedAt?: string | null
  revokedBy?: string | null
}

export interface ConsentView extends ConsentRecord {
  state: ConsentState
  active: boolean
  remainingMs: number
}

export type ConsentRefusalReason = 'no_consent' | 'expired' | 'revoked' | 'params_mismatch' | 'second_eye_required'

export interface ConsentDecision {
  ok: boolean
  action: string
  reason?: ConsentRefusalReason
  consents: ConsentView[]
  /** Distinct operators behind the active consents, which is what four eyes counts. */
  grantedBy: string[]
  skippedLines: number
  checkedAt: string
}

export function parseConsentDuration(raw: string): number | null {
  const text = raw.trim().toLowerCase()
  if (!text) return null
  const match = /^(\d+)\s*(ms|s|m|h|d)?$/.exec(text)
  if (!match) return null
  const value = Number(match[1])
  const unit = match[2] ?? 'ms'
  const factor = unit === 'ms' ? 1 : unit === 's' ? 1_000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000
  return value * factor
}

export function clampConsentTtl(ttlMs: number | undefined): number {
  if (!Number.isFinite(ttlMs ?? NaN)) return CONSENT_DEFAULT_TTL_MS
  return Math.max(CONSENT_MIN_TTL_MS, Math.min(Math.round(ttlMs as number), CONSENT_MAX_TTL_MS))
}

export class ConsentStore {
  readonly maxBytes: number

  constructor(
    readonly filePath: string,
    options?: { maxBytes?: number },
  ) {
    this.maxBytes = journalMaxBytes(CONSENTS_JOURNAL_LIMIT, options?.maxBytes)
  }

  private writeLine(text: string): Promise<void> {
    return appendJsonlLine(this.filePath, text, {
      lockName: 'consents',
      envName: CONSENTS_JOURNAL_LIMIT.envName,
      defaultBytes: CONSENTS_JOURNAL_LIMIT.defaultBytes,
      maxBytes: this.maxBytes,
    })
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  /** Latest line per id wins, so a revoke replaces the grant it names. */
  private async readAll(now: number): Promise<{ consents: ConsentView[]; skippedLines: number }> {
    let raw = ''
    try {
      raw = (await readTextFileCapped(
        this.filePath,
        this.maxBytes,
        'AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES',
      )) ?? ''
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      return { consents: [], skippedLines: 0 }
    }
    const latest = new Map<string, ConsentRecord>()
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      let parsed: ConsentRecord | null = null
      try {
        parsed = JSON.parse(trimmed) as ConsentRecord
      } catch {
        parsed = null
      }
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof parsed.id !== 'string' ||
        typeof parsed.action !== 'string' ||
        typeof parsed.grantedBy !== 'string' ||
        typeof parsed.expiresAt !== 'string'
      ) {
        skippedLines += 1
        continue
      }
      latest.set(parsed.id, { ...parsed, version: 1 })
    }
    const consents = [...latest.values()].map((record) => view(record, now))
    consents.sort((a, b) => a.grantedAt.localeCompare(b.grantedAt))
    return { consents, skippedLines }
  }

  async list(
    input: { action?: string; includeInactive?: boolean; now?: number } = {},
  ): Promise<{ consents: ConsentView[]; skippedLines: number; file: string }> {
    const now = input.now ?? Date.now()
    const { consents, skippedLines } = await this.readAll(now)
    const filtered = consents
      .filter((record) => (input.action ? record.action === input.action : true))
      .filter((record) => (input.includeInactive ? true : record.active))
      .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt))
    return { consents: filtered, skippedLines, file: this.filePath }
  }

  async grant(input: {
    action: string
    grantedBy: string
    ttlMs?: number
    paramsHash?: string | null
    note?: string | null
    now?: number
  }): Promise<ConsentView> {
    const now = input.now ?? Date.now()
    const ttlMs = clampConsentTtl(input.ttlMs)
    const grantedBy = input.grantedBy.trim()
    if (!grantedBy) throw new Error('A consent needs the name of the operator who grants it.')
    const record: ConsentRecord = {
      version: 1,
      id: `cns_${now.toString(36)}${randomBytes(4).toString('hex')}`,
      action: input.action.trim(),
      grantedBy,
      grantedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlMs).toISOString(),
      ttlMs,
      paramsHash: input.paramsHash?.trim() || null,
      note: input.note?.trim() || null,
      revokedAt: null,
      revokedBy: null,
    }
    await this.init()
    await this.writeLine(JSON.stringify(record))
    return view(record, now)
  }

  async revoke(input: { id: string; revokedBy: string; note?: string | null; now?: number }): Promise<ConsentView> {
    const now = input.now ?? Date.now()
    const { consents } = await this.readAll(now)
    const existing = consents.find((record) => record.id === input.id)
    if (!existing) throw new Error(`Consent ${input.id} does not exist.`)
    const revoked: ConsentRecord = {
      ...stripView(existing),
      revokedAt: new Date(now).toISOString(),
      revokedBy: input.revokedBy.trim() || 'operator',
      note: input.note?.trim() || existing.note,
    }
    await this.init()
    await this.writeLine(JSON.stringify(revoked))
    return view(revoked, now)
  }

  /**
   * Is this call allowed now? An active consent either names no parameters
   * (it allows the action) or names this exact call. With `fourEyes` the active
   * consents must come from two different operators.
   */
  async check(input: {
    action: string
    paramsHash?: string | null
    fourEyes?: boolean
    now?: number
  }): Promise<ConsentDecision> {
    const now = input.now ?? Date.now()
    const { consents, skippedLines } = await this.readAll(now)
    const forAction = consents.filter((record) => record.action === input.action)
    const active = forAction.filter(
      (record) => record.active && (!record.paramsHash || !input.paramsHash || record.paramsHash === input.paramsHash),
    )
    const grantedBy = [...new Set(active.map((record) => record.grantedBy))]
    const base = {
      action: input.action,
      consents: forAction,
      grantedBy,
      skippedLines,
      checkedAt: new Date(now).toISOString(),
    }

    if (active.length === 0) {
      let reason: ConsentRefusalReason = 'no_consent'
      if (forAction.some((record) => record.state === 'revoked')) reason = 'revoked'
      else if (forAction.some((record) => record.state === 'expired')) reason = 'expired'
      else if (forAction.length > 0) reason = 'params_mismatch'
      return { ok: false, reason, ...base }
    }
    if (input.fourEyes && grantedBy.length < 2) {
      return { ok: false, reason: 'second_eye_required', ...base }
    }
    return { ok: true, ...base }
  }
}

function view(record: ConsentRecord, now: number): ConsentView {
  const expiresAt = Date.parse(record.expiresAt)
  const revoked = Boolean(record.revokedAt)
  const state: ConsentState = revoked ? 'revoked' : expiresAt <= now ? 'expired' : 'active'
  return {
    ...record,
    state,
    active: state === 'active',
    remainingMs: state === 'active' ? expiresAt - now : 0,
  }
}

function stripView(record: ConsentView): ConsentRecord {
  const { state: _state, active: _active, remainingMs: _remaining, ...rest } = record
  return rest
}
