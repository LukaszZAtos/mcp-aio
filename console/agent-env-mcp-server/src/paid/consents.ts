/**
 * R116 (L5): one-time operator consent for paid tool calls.
 *
 * A consent is bound to the tool, the maximum amount, the currency, the exact
 * parameter fingerprint and the caller (hashed, so a raw token never reaches
 * the file). It expires after a TTL and can be used once: consuming it appends
 * a new line with the same id and a `consumedAt` stamp, and the latest line per
 * id wins. A damaged line is counted and skipped, never fatal.
 */
import { appendFile, readFile } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import { dirname } from 'node:path'

import { ensureDir } from '../lib/fsx.js'

export const PAID_CONSENT_MIN_TTL_MS = 1_000
export const PAID_CONSENT_MAX_TTL_MS = 7 * 24 * 60 * 60_000
export const PAID_CONSENT_DEFAULT_TTL_MS = 10 * 60_000

export type PaidConsentState = 'active' | 'expired' | 'consumed'

export interface PaidConsentRecord {
  version: 1
  id: string
  tool: string
  amount: number
  currency: string
  paramsHash: string
  /** SHA-256 of the caller identity (token id or session id), never the raw token. */
  callerHash: string
  grantedBy: string
  grantedAt: string
  expiresAt: string
  ttlMs: number
  note: string | null
  consumedAt?: string | null
  consumedBy?: string | null
}

export interface PaidConsentView extends PaidConsentRecord {
  state: PaidConsentState
  active: boolean
  remainingMs: number
}

export type PaidConsentRefusalReason =
  | 'no_consent'
  | 'expired'
  | 'consumed'
  | 'params_mismatch'
  | 'amount_mismatch'
  | 'currency_mismatch'

export interface PaidConsentDecision {
  ok: boolean
  reason?: PaidConsentRefusalReason
  consent: PaidConsentView | null
  checkedAt: string
}

export function clampPaidConsentTtl(ttlMs: number | undefined): number {
  if (!Number.isFinite(ttlMs ?? NaN)) return PAID_CONSENT_DEFAULT_TTL_MS
  return Math.max(PAID_CONSENT_MIN_TTL_MS, Math.min(Math.round(ttlMs as number), PAID_CONSENT_MAX_TTL_MS))
}

export function hashPaidCaller(caller: string): string {
  const value = caller.trim()
  if (!value) throw new Error('A paid call needs a caller identity.')
  return createHash('sha256').update(value).digest('hex')
}

function amountsEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-9
}

function view(record: PaidConsentRecord, now: number): PaidConsentView {
  const expiresAt = Date.parse(record.expiresAt)
  const consumed = Boolean(record.consumedAt)
  const state: PaidConsentState = consumed ? 'consumed' : !Number.isFinite(expiresAt) || expiresAt <= now ? 'expired' : 'active'
  return {
    ...record,
    state,
    active: state === 'active',
    remainingMs: state === 'active' ? Math.max(0, expiresAt - now) : 0,
  }
}

function stripView(record: PaidConsentView): PaidConsentRecord {
  const { state: _state, active: _active, remainingMs: _remaining, ...rest } = record
  return rest
}

export class PaidConsentStore {
  private queue: Promise<unknown> = Promise.resolve()

  constructor(readonly filePath: string) {}

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async readAll(now: number): Promise<{ consents: PaidConsentView[]; skippedLines: number }> {
    let raw = ''
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch {
      return { consents: [], skippedLines: 0 }
    }
    const latest = new Map<string, PaidConsentRecord>()
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      let parsed: PaidConsentRecord | null = null
      try {
        parsed = JSON.parse(trimmed) as PaidConsentRecord
      } catch {
        parsed = null
      }
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof parsed.id !== 'string' ||
        typeof parsed.tool !== 'string' ||
        typeof parsed.paramsHash !== 'string' ||
        typeof parsed.callerHash !== 'string' ||
        typeof parsed.expiresAt !== 'string'
      ) {
        skippedLines += 1
        continue
      }
      latest.set(parsed.id, { ...parsed, version: 1, note: typeof parsed.note === 'string' ? parsed.note : null })
    }
    return { consents: [...latest.values()].map((record) => view(record, now)), skippedLines }
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.catch(() => undefined).then(work)
    this.queue = run.catch(() => undefined)
    return run
  }

  async grant(input: {
    tool: string
    amount: number
    currency: string
    paramsHash: string
    caller: string
    grantedBy: string
    ttlMs?: number
    note?: string | null
    now?: number
  }): Promise<PaidConsentView> {
    const now = input.now ?? Date.now()
    const tool = input.tool.trim()
    const paramsHash = input.paramsHash.trim()
    const currency = input.currency.trim().toUpperCase()
    const grantedBy = input.grantedBy.trim()
    if (!tool) throw new Error('A paid consent needs a tool name.')
    if (!Number.isFinite(input.amount) || input.amount <= 0) throw new Error('A paid consent needs a positive amount.')
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('A paid consent needs a three-letter currency code.')
    if (!paramsHash) throw new Error('A paid consent needs the parameter fingerprint (--params).')
    if (!grantedBy) throw new Error('A paid consent needs the name of the operator who grants it.')
    const callerHash = hashPaidCaller(input.caller)
    const ttlMs = clampPaidConsentTtl(input.ttlMs)
    const record: PaidConsentRecord = {
      version: 1,
      id: `pcn_${now.toString(36)}${randomBytes(4).toString('hex')}`,
      tool,
      amount: input.amount,
      currency,
      paramsHash,
      callerHash,
      grantedBy,
      grantedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ttlMs).toISOString(),
      ttlMs,
      note: input.note?.trim() || null,
      consumedAt: null,
      consumedBy: null,
    }
    await this.init()
    await appendFile(this.filePath, `${JSON.stringify(record)}\n`, 'utf8')
    return view(record, now)
  }

  async list(
    input: { tool?: string; includeInactive?: boolean; now?: number } = {},
  ): Promise<{ consents: PaidConsentView[]; skippedLines: number; file: string }> {
    const now = input.now ?? Date.now()
    const { consents, skippedLines } = await this.readAll(now)
    const filtered = consents
      .filter((record) => (input.tool ? record.tool === input.tool : true))
      .filter((record) => (input.includeInactive ? true : record.active))
      .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt))
    return { consents: filtered, skippedLines, file: this.filePath }
  }

  /**
   * Check and consume in one serial step. Only an active, unused consent for
   * this tool, amount, currency, exact parameter fingerprint and caller passes.
   */
  async consume(input: {
    tool: string
    amount: number
    currency: string
    paramsHash: string
    caller: string
    consumedBy?: string
    now?: number
  }): Promise<PaidConsentDecision> {
    const now = input.now ?? Date.now()
    const checkedAt = new Date(now).toISOString()
    const callerHash = hashPaidCaller(input.caller)
    const currency = input.currency.trim().toUpperCase()
    return this.serial(async () => {
      const { consents } = await this.readAll(now)
      const forCaller = consents.filter((record) => record.tool === input.tool && record.callerHash === callerHash)
      const exact = forCaller.find(
        (record) =>
          record.state === 'active' &&
          record.paramsHash === input.paramsHash &&
          record.currency === currency &&
          amountsEqual(record.amount, input.amount),
      )
      if (exact) {
        const consumed: PaidConsentRecord = {
          ...stripView(exact),
          consumedAt: new Date(now).toISOString(),
          consumedBy: input.consumedBy?.trim() || callerHash.slice(0, 12),
        }
        await this.init()
        await appendFile(this.filePath, `${JSON.stringify(consumed)}\n`, 'utf8')
        return { ok: true, consent: view(consumed, now), checkedAt }
      }

      let reason: PaidConsentRefusalReason = 'no_consent'
      const sameParamsAndAmount = forCaller.filter(
        (record) =>
          record.paramsHash === input.paramsHash && record.currency === currency && amountsEqual(record.amount, input.amount),
      )
      if (sameParamsAndAmount.some((record) => record.state === 'consumed')) reason = 'consumed'
      else if (sameParamsAndAmount.some((record) => record.state === 'expired')) reason = 'expired'
      else if (forCaller.some((record) => record.state === 'active')) {
        const active = forCaller.filter((record) => record.state === 'active')
        if (!active.some((record) => record.paramsHash === input.paramsHash)) reason = 'params_mismatch'
        else if (!active.some((record) => record.currency === currency)) reason = 'currency_mismatch'
        else reason = 'amount_mismatch'
      } else if (forCaller.some((record) => record.state === 'expired')) reason = 'expired'
      else if (forCaller.some((record) => record.state === 'consumed')) reason = 'consumed'
      return { ok: false, reason, consent: null, checkedAt }
    })
  }
}
