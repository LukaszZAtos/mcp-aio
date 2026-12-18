/**
 * Budget envelopes: one limit in USD and one in tokens, for a task (`taskId`)
 * or an agent. The snapshot lives in `budgets.json`, so a restart reads the same
 * limits; the journal in `budgets.jsonl` records every set, degrade and refusal
 * with the numbers behind it. Spend is never guessed: it is the sum of the C6
 * receipts that carry the same task or agent.
 */
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'

import { appendJsonlLine, journalMaxBytes, type JournalLimit } from '../lib/append-log.js'
import { FileTooLargeError, readTextFileCapped } from '../lib/bounded-read.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { CorruptStateFileError, readJsonStateFile } from '../lib/json-store.js'
import type { Receipt } from './routing.js'

export const BUDGETS_JOURNAL_LIMIT: JournalLimit = {
  envName: 'AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES',
  defaultBytes: 16 * 1024 * 1024,
}

export type BudgetScope = 'task' | 'agent' | 'run' | 'project'
export type BudgetState = 'ok' | 'degrade' | 'stop'

export interface BudgetEnvelope {
  version: 1
  id: string
  scope: BudgetScope
  ref: string
  limitUsd: number
  limitTokens: number
  degradeAtPct: number
  hardStopPct: number
  note: string
  createdAt: string
  updatedAt: string
}

export interface BudgetCatalog {
  version: 1
  envelopes: Record<string, BudgetEnvelope>
  updatedAt: string
}

export interface BudgetEvent {
  version: 1
  id: string
  at: string
  type: 'set' | 'degrade' | 'stop' | 'refusal'
  envelopeId: string | null
  taskId: string | null
  agent: string | null
  spendUsd: number | null
  limitUsd: number | null
  estimateUsd: number | null
  reason: string
  ledgerId: string | null
}

export interface EnvelopeStatus {
  envelope: BudgetEnvelope
  calls: number
  spendUsd: number
  spendTokens: number
  usedPct: number | null
  remainingUsd: number
  remainingTokens: number
  state: BudgetState
}

export class BudgetStore {
  readonly journalMaxBytes: number

  constructor(
    readonly filePath: string,
    readonly journalPath: string,
    options?: { maxJournalBytes?: number },
  ) {
    this.journalMaxBytes = journalMaxBytes(BUDGETS_JOURNAL_LIMIT, options?.maxJournalBytes)
  }

  async init(): Promise<void> {
    await this.read().catch((error) => {
      if (!(error instanceof CorruptStateFileError)) throw error
    })
  }

  async read(): Promise<BudgetCatalog> {
    const read = await readJsonStateFile(this.filePath, {
      store: 'budgets',
      validate: (value) =>
        Boolean(value) &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        typeof (value as Partial<BudgetCatalog>).envelopes === 'object' &&
        (value as Partial<BudgetCatalog>).envelopes !== null &&
        !Array.isArray((value as Partial<BudgetCatalog>).envelopes),
    })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, envelopes: {}, updatedAt: new Date(0).toISOString() }
    const parsed = read.value as Partial<BudgetCatalog>
    const envelopes: Record<string, BudgetEnvelope> = {}
    for (const [key, value] of Object.entries(parsed.envelopes ?? {})) {
      const envelope = normalizeEnvelope(value)
      if (envelope) envelopes[key] = envelope
    }
    return { version: 1, envelopes, updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString() }
  }

  async set(input: {
    scope: BudgetScope
    ref: string
    limitUsd?: number
    limitTokens?: number
    degradeAtPct?: number
    hardStopPct?: number
    note?: string
  }): Promise<BudgetEnvelope> {
    const catalog = await this.read()
    const id = `${input.scope}:${input.ref}`
    const previous = catalog.envelopes[id]
    const now = new Date().toISOString()
    const envelope: BudgetEnvelope = {
      version: 1,
      id,
      scope: input.scope,
      ref: input.ref,
      limitUsd: input.limitUsd ?? previous?.limitUsd ?? 1,
      limitTokens: input.limitTokens ?? previous?.limitTokens ?? 1_000_000,
      degradeAtPct: Math.max(1, Math.min(input.degradeAtPct ?? previous?.degradeAtPct ?? 80, 100)),
      hardStopPct: Math.max(1, Math.min(input.hardStopPct ?? previous?.hardStopPct ?? 100, 200)),
      note: input.note ?? previous?.note ?? '',
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    }
    catalog.envelopes[id] = envelope
    catalog.updatedAt = now
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(catalog, null, 2)}\n`)
    return envelope
  }

  async appendEvent(input: Omit<BudgetEvent, 'version' | 'id' | 'at'>): Promise<BudgetEvent> {
    const event: BudgetEvent = {
      version: 1,
      id: `bgt_${randomBytes(8).toString('hex')}`,
      at: new Date().toISOString(),
      ...input,
    }
    await appendJsonlLine(this.journalPath, JSON.stringify(event), {
      lockName: 'budgets',
      envName: BUDGETS_JOURNAL_LIMIT.envName,
      defaultBytes: BUDGETS_JOURNAL_LIMIT.defaultBytes,
      maxBytes: this.journalMaxBytes,
    })
    return event
  }

  async events(limit = 20): Promise<{ events: BudgetEvent[]; total: number; skippedLines: number; file: string }> {
    let raw = ''
    try {
      raw = (await readTextFileCapped(
        this.journalPath,
        this.journalMaxBytes,
        'AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES',
      )) ?? ''
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      return { events: [], total: 0, skippedLines: 0, file: this.journalPath }
    }
    const events: BudgetEvent[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as BudgetEvent
        if (!parsed || typeof parsed.id !== 'string' || typeof parsed.type !== 'string') {
          skippedLines += 1
          continue
        }
        events.push({ ...parsed, version: 1 })
      } catch {
        skippedLines += 1
      }
    }
    return {
      events: [...events].reverse().slice(0, Math.max(1, Math.min(limit, 200))),
      total: events.length,
      skippedLines,
      file: this.journalPath,
    }
  }
}

function normalizeEnvelope(raw: unknown): BudgetEnvelope | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<BudgetEnvelope>
  if (typeof value.id !== 'string' || typeof value.ref !== 'string') return null
  if (typeof value.limitUsd !== 'number' || typeof value.limitTokens !== 'number') return null
  return {
    version: 1,
    id: value.id,
    scope: (['task', 'agent', 'run', 'project'].includes(String(value.scope)) ? value.scope : 'task') as BudgetScope,
    ref: value.ref,
    limitUsd: value.limitUsd,
    limitTokens: value.limitTokens,
    degradeAtPct: typeof value.degradeAtPct === 'number' ? value.degradeAtPct : 80,
    hardStopPct: typeof value.hardStopPct === 'number' ? value.hardStopPct : 100,
    note: typeof value.note === 'string' ? value.note : '',
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : new Date(0).toISOString(),
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date(0).toISOString(),
  }
}

/** A receipt belongs to an envelope when it names the same task or agent. */
export function receiptsFor(envelope: BudgetEnvelope, receipts: Receipt[]): Receipt[] {
  if (envelope.scope === 'agent') return receipts.filter((receipt) => receipt.agent === envelope.ref)
  if (envelope.scope === 'run') return receipts.filter((receipt) => receipt.taskId === envelope.ref)
  if (envelope.scope === 'project') return receipts.filter((receipt) => receipt.taskClass === envelope.ref)
  return receipts.filter((receipt) => receipt.taskId === envelope.ref)
}

export function statusOf(envelope: BudgetEnvelope, receipts: Receipt[]): EnvelopeStatus {
  const matched = receiptsFor(envelope, receipts)
  const spendUsd = matched.reduce((sum, receipt) => sum + receipt.costUsd, 0)
  const spendTokens = matched.reduce((sum, receipt) => sum + receipt.tokensIn + receipt.tokensOut, 0)
  const usedPct = envelope.limitUsd > 0 ? (spendUsd / envelope.limitUsd) * 100 : null
  const tokenPct = envelope.limitTokens > 0 ? (spendTokens / envelope.limitTokens) * 100 : null
  const worst = Math.max(usedPct ?? 0, tokenPct ?? 0)
  const state: BudgetState =
    worst >= envelope.hardStopPct ? 'stop' : worst >= envelope.degradeAtPct ? 'degrade' : 'ok'
  return {
    envelope,
    calls: matched.length,
    spendUsd,
    spendTokens,
    usedPct,
    remainingUsd: Math.max(0, envelope.limitUsd - spendUsd),
    remainingTokens: Math.max(0, envelope.limitTokens - spendTokens),
    state,
  }
}
