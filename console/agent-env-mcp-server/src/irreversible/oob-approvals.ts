/**
 * R114: out-of-band approval requests (SEP-2848) over the existing consent
 * mechanism and MRTR fingerprint rules.
 *
 * A requestable refusal returns `APPROVAL_PENDING` with an `oob_...` id. An
 * operator approves or rejects it with the CLI (`--consent approve|reject`) or
 * the console API (`/api/consents/oob/:id/decide`). A retry with the same
 * `_meta` approval id, tool, arguments, profile and token consumes the approval
 * exactly once and runs the action. Changing any of those inputs, reusing the
 * id, or waiting past the TTL refuses before the handler runs.
 *
 * The ledger stores only ids, action/tool names, digests, actor and timestamps:
 * no arguments, results, tokens, secrets or paths.
 */
import { createHash, randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import type { Config } from '../config.js'

export const OOB_APPROVALS_FILE = 'approvals.jsonl'
export const OOB_DEFAULT_TTL_MS = 15 * 60_000
export const OOB_MIN_TTL_MS = 1_000
export const OOB_MAX_TTL_MS = 24 * 60 * 60_000

export type OobApprovalDecision = 'approved' | 'rejected'
export type OobApprovalState = 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed'

export interface OobApprovalRecord {
  version: 1
  id: string
  action: string
  tool: string
  digest: string
  profileId: string
  tokenId: string | null
  sessionId: string
  agent: string
  requestedBy: string
  createdAt: string
  expiresAt: string
  status: OobApprovalState
  decidedAt: string | null
  decidedBy: string | null
  decisionNote: string | null
  consumedAt: string | null
}

interface OobApprovalsFile {
  version: 1
  approvals: OobApprovalRecord[]
}

export function oobApprovalsFileFor(consentsFile: string): string {
  return join(dirname(consentsFile), OOB_APPROVALS_FILE)
}

function envFlag(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase()
  if (raw === undefined || raw === '') return fallback
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true
  if (['0', 'false', 'no', 'off'].includes(raw)) return false
  return fallback
}

export function approvalsOutOfBandEnabled(cfg?: Partial<Pick<Config, 'approvalsOutOfBandEnabled'>>): boolean {
  const raw = process.env.AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED?.trim().toLowerCase()
  if (raw !== undefined && raw !== '') return envFlag('AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED', false)
  if (typeof cfg?.approvalsOutOfBandEnabled === 'boolean') return cfg.approvalsOutOfBandEnabled
  return false
}

export function approvalsOutOfBandTtlMs(cfg?: Partial<Pick<Config, 'approvalsOutOfBandTtlMs'>>): number {
  const rawEnv = process.env.AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS?.trim()
  const configured =
    rawEnv !== undefined && rawEnv !== ''
      ? Number.parseInt(rawEnv, 10)
      : typeof cfg?.approvalsOutOfBandTtlMs === 'number'
        ? cfg.approvalsOutOfBandTtlMs
        : OOB_DEFAULT_TTL_MS
  if (!Number.isFinite(configured)) return OOB_DEFAULT_TTL_MS
  return Math.max(OOB_MIN_TTL_MS, Math.min(Math.round(configured), OOB_MAX_TTL_MS))
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const record = value as Record<string, unknown>
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) sorted[key] = canonicalize(record[key])
  return sorted
}

/** Bound to the exact call, profile and caller token, like the MRTR digest. */
export function oobDigest(input: {
  action: string
  tool: string
  args: Record<string, unknown>
  profileId: string
  tokenId: string | null
}): string {
  const canonical = JSON.stringify(
    canonicalize({
      action: input.action,
      tool: input.tool,
      args: input.args,
      profile: input.profileId,
      token: input.tokenId,
    }),
  )
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

export interface OobApprovalEvent {
  name: 'approval.requested' | 'approval.decided' | 'approval.expired'
  ownerId: string | null
  data: Record<string, unknown>
}

export interface OobApprovalStoreOptions {
  /** Best-effort event sink for the Events extension. Errors never change an approval result. */
  onEvent?: (input: OobApprovalEvent) => Promise<void> | void
}

export class OobApprovalStore {
  constructor(
    readonly filePath: string,
    private readonly options: OobApprovalStoreOptions = {},
  ) {}

  private async emit(input: OobApprovalEvent): Promise<void> {
    if (!this.options.onEvent) return
    try {
      await this.options.onEvent(input)
    } catch {
      // Event logging never changes a committed approval transition.
    }
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private get lockDir(): string {
    return join(dirname(this.filePath), '.locks')
  }

  private view(record: OobApprovalRecord, now: number): OobApprovalRecord {
    if ((record.status === 'pending' || record.status === 'approved') && Date.parse(record.expiresAt) <= now) {
      return { ...record, status: 'expired' }
    }
    return record
  }

  private async load(now: number): Promise<OobApprovalRecord[]> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<OobApprovalsFile> | null
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.approvals)) return []
      return parsed.approvals
        .filter(
          (item): item is OobApprovalRecord =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.action === 'string' &&
            typeof item.tool === 'string' &&
            typeof item.digest === 'string' &&
            typeof item.expiresAt === 'string',
        )
        .map((item) => this.view(item, now))
    } catch {
      return []
    }
  }

  private async save(approvals: OobApprovalRecord[]): Promise<void> {
    const payload: OobApprovalsFile = { version: 1, approvals: approvals.slice(-1000) }
    await writeFileAtomic(this.filePath, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async get(id: string, now = Date.now()): Promise<OobApprovalRecord | null> {
    const all = await this.load(now)
    return all.find((item) => item.id === id) ?? null
  }

  async list(
    input: { status?: OobApprovalState; includeInactive?: boolean; now?: number } = {},
  ): Promise<OobApprovalRecord[]> {
    const now = input.now ?? Date.now()
    const all = await this.load(now)
    return all
      .filter((item) => (input.status ? item.status === input.status : input.includeInactive ? true : item.status === 'pending'))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async request(input: {
    action: string
    tool: string
    args: Record<string, unknown>
    profileId: string
    tokenId: string | null
    sessionId: string
    agent: string
    requestedBy?: string
    ttlMs?: number
    now?: number
  }): Promise<OobApprovalRecord> {
    const result = await withLock(this.lockDir, 'oob-approvals', async () => {
      const now = input.now ?? Date.now()
      const approvals = await this.load(now)
      const digest = oobDigest({
        action: input.action,
        tool: input.tool,
        args: input.args,
        profileId: input.profileId,
        tokenId: input.tokenId,
      })
      const existing = approvals.find(
        (item) =>
          item.status === 'pending' &&
          item.action === input.action &&
          item.tool === input.tool &&
          item.digest === digest &&
          item.profileId === input.profileId &&
          item.tokenId === input.tokenId &&
          Date.parse(item.expiresAt) > now,
      )
      if (existing) return { record: existing, created: false }
      const ttl = Math.max(OOB_MIN_TTL_MS, Math.min(Math.round(input.ttlMs ?? OOB_DEFAULT_TTL_MS), OOB_MAX_TTL_MS))
      const record: OobApprovalRecord = {
        version: 1,
        id: `oob_${now.toString(36)}${randomBytes(4).toString('hex')}`,
        action: input.action,
        tool: input.tool,
        digest,
        profileId: input.profileId,
        tokenId: input.tokenId,
        sessionId: input.sessionId,
        agent: input.agent,
        requestedBy: input.requestedBy?.trim() || 'agent',
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + ttl).toISOString(),
        status: 'pending',
        decidedAt: null,
        decidedBy: null,
        decisionNote: null,
        consumedAt: null,
      }
      approvals.push(record)
      await this.save(approvals)
      return { record, created: true }
    })
    if (result.created) {
      await this.emit({
        name: 'approval.requested',
        ownerId: result.record.tokenId ?? null,
        data: {
          approvalId: result.record.id,
          tool: result.record.tool,
          status: 'pending',
          requestedBy: result.record.requestedBy,
          expiresAt: result.record.expiresAt,
        },
      })
    }
    return result.record
  }

  async decide(
    id: string,
    decision: OobApprovalDecision,
    decidedBy: string,
    note?: string | null,
    now = Date.now(),
  ): Promise<
    | { ok: true; record: OobApprovalRecord }
    | { ok: false; reason: 'not_found' | 'not_pending' | 'expired'; record: OobApprovalRecord | null }
  > {
    const result = await withLock(this.lockDir, 'oob-approvals', async () => {
      const approvals = await this.load(now)
      const record = approvals.find((item) => item.id === id)
      if (!record) return { ok: false as const, reason: 'not_found' as const, record: null }
      if (record.status === 'expired' || Date.parse(record.expiresAt) <= now) {
        record.status = 'expired'
        await this.save(approvals)
        return { ok: false as const, reason: 'expired' as const, record }
      }
      if (record.status !== 'pending') return { ok: false as const, reason: 'not_pending' as const, record }
      record.status = decision
      record.decidedAt = new Date(now).toISOString()
      record.decidedBy = decidedBy.trim() || 'operator'
      record.decisionNote = note?.trim() || null
      await this.save(approvals)
      return { ok: true as const, record }
    })
    if (result.ok) {
      await this.emit({
        name: 'approval.decided',
        ownerId: result.record.tokenId ?? null,
        data: {
          approvalId: result.record.id,
          tool: result.record.tool,
          status: result.record.status,
          decidedAt: result.record.decidedAt,
        },
      })
    } else if (result.reason === 'expired' && result.record) {
      await this.emit({
        name: 'approval.expired',
        ownerId: result.record.tokenId ?? null,
        data: {
          approvalId: result.record.id,
          tool: result.record.tool,
          status: 'expired',
          expiresAt: result.record.expiresAt,
        },
      })
    }
    return result
  }

  /**
   * Check a retry bound to one exact call/profile/token and consume it once.
   * A pending, rejected, expired or consumed record never authorizes anything.
   */
  async verifyAndConsume(input: {
    id: string
    action: string
    tool: string
    args: Record<string, unknown>
    profileId: string
    tokenId: string | null
    now?: number
  }): Promise<
    | { ok: true; record: OobApprovalRecord }
    | {
        ok: false
        reason: 'approval_not_found' | 'params_mismatch' | 'approval_pending' | 'consent_rejected' | 'expired' | 'approval_used'
        record: OobApprovalRecord | null
      }
  > {
    return withLock(this.lockDir, 'oob-approvals', async () => {
      const now = input.now ?? Date.now()
      const approvals = await this.load(now)
      const record = approvals.find((item) => item.id === input.id)
      if (!record) return { ok: false, reason: 'approval_not_found', record: null }
      if (record.status === 'expired' || Date.parse(record.expiresAt) <= now) {
        if (record.status !== 'expired') {
          record.status = 'expired'
          await this.save(approvals)
        }
        return { ok: false, reason: 'expired', record }
      }
      const digest = oobDigest({
        action: input.action,
        tool: input.tool,
        args: input.args,
        profileId: input.profileId,
        tokenId: input.tokenId,
      })
      if (
        record.action !== input.action ||
        record.tool !== input.tool ||
        record.profileId !== input.profileId ||
        record.tokenId !== input.tokenId ||
        record.digest !== digest
      ) {
        return { ok: false, reason: 'params_mismatch', record }
      }
      if (record.status === 'pending') return { ok: false, reason: 'approval_pending', record }
      if (record.status === 'rejected') return { ok: false, reason: 'consent_rejected', record }
      if (record.status === 'consumed' || record.consumedAt) return { ok: false, reason: 'approval_used', record }
      record.status = 'consumed'
      record.consumedAt = new Date(now).toISOString()
      await this.save(approvals)
      return { ok: true, record }
    })
  }
}
