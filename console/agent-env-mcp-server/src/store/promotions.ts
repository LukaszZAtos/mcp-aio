/**
 * Promotion decisions: the numbers behind "this version is better".
 *
 * A skill version is proposed because someone read it and liked it. That is a
 * judgement, not evidence. This store keeps the decision and the arithmetic it
 * rested on: how many runs carried a verdict, how many of them won, and the
 * lower bound of the Wilson interval for each version. A candidate replaces the
 * active version only when its lower bound is above the previous one and a
 * passing eval exists; otherwise the decision is stored as rejected with the
 * reason, so a refusal is visible and repeated.
 *
 * One JSONL line per decision, appended. A reader skips a torn line and counts
 * it, so a half-written line cannot hide the history.
 */
import { appendFile, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'

import { ensureDir } from '../lib/fsx.js'
import type { OutcomeStatus } from './outcomes.js'

export type PromotionAction = 'promote' | 'demote'
export type PromotionStatus = 'accepted' | 'rejected'

/** Two-sided 95%, the interval the plan names and every bound here reports. */
export const WILSON_Z = 1.959964

/**
 * Lower bound of the Wilson score interval, which behaves at small samples and
 * at 0 or n wins, where the plain win rate says nothing. `null` when there is no
 * sample to judge.
 */
export function wilsonLowerBound(wins: number, runs: number, z = WILSON_Z): number | null {
  if (!Number.isFinite(wins) || !Number.isFinite(runs)) return null
  if (runs <= 0 || wins < 0 || wins > runs) return null
  const p = wins / runs
  const z2 = z * z
  const centre = p + z2 / (2 * runs)
  const margin = z * Math.sqrt((p * (1 - p)) / runs + z2 / (4 * runs * runs))
  return Math.max(0, (centre - margin) / (1 + z2 / runs))
}

/** Upper bound of the same two-sided 95% Wilson interval. */
export function wilsonUpperBound(wins: number, runs: number, z = WILSON_Z): number | null {
  if (!Number.isFinite(wins) || !Number.isFinite(runs)) return null
  if (runs <= 0 || wins < 0 || wins > runs) return null
  const p = wins / runs
  const z2 = z * z
  const centre = p + z2 / (2 * runs)
  const margin = z * Math.sqrt((p * (1 - p)) / runs + z2 / (4 * runs * runs))
  return Math.min(1, (centre + margin) / (1 + z2 / runs))
}

export interface PromotionWindow {
  runs: number
  wins: number
  losses: number
  unknown: number
  /** Null when the sample is empty; 0 is a real bound. */
  lowerBound: number | null
}

/**
 * Count a window from real verdicts. `unknown` runs are counted but kept out of
 * the sample: a run whose result is not known cannot be a win or a loss.
 */
export function summarizeWindow(outcomes: OutcomeStatus[]): PromotionWindow {
  let wins = 0
  let losses = 0
  let unknown = 0
  for (const outcome of outcomes) {
    if (outcome === 'success') wins += 1
    else if (outcome === 'partial' || outcome === 'failed') losses += 1
    else unknown += 1
  }
  const runs = wins + losses
  return { runs, wins, losses, unknown, lowerBound: wilsonLowerBound(wins, runs) }
}

export interface PromotionCheck {
  name: string
  ok: boolean
  detail: string
}

export interface PromotionDecision {
  version: 1
  id: string
  at: string
  action: PromotionAction
  status: PromotionStatus
  skill: string
  slug: string
  fromVersionId: string | null
  toVersionId: string | null
  /** The new snapshot a promotion wrote, when it was accepted. */
  activatedVersionId: string | null
  candidate: PromotionWindow
  baseline: PromotionWindow
  /** Candidate lower bound minus baseline lower bound; null without a baseline. */
  delta: number | null
  z: number
  minRuns: number
  checks: PromotionCheck[]
  reasons: string[]
  evidence: {
    runIds: string[]
    baselineRunIds: string[]
    missingRunIds: string[]
    unknownRunIds: string[]
    evalRunId: string | null
    evalSuiteId: string | null
    evalSource: 'eval_store' | 'outcome_ledger' | null
  }
  note: string | null
  author: string | null
}

export interface PromotionDecisionInput {
  action: PromotionAction
  status: PromotionStatus
  skill: string
  slug: string
  fromVersionId: string | null
  toVersionId: string | null
  activatedVersionId?: string | null
  candidate: PromotionWindow
  baseline: PromotionWindow
  z?: number
  minRuns: number
  checks: PromotionCheck[]
  reasons: string[]
  evidence: PromotionDecision['evidence']
  note?: string | null
  author?: string | null
  at?: string
}

export interface PromotionFilter {
  skill?: string
  slug?: string
  status?: PromotionStatus
  action?: PromotionAction
  limit?: number
}

export class PromotionStore {
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(readonly filePath: string) {}

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  async append(input: PromotionDecisionInput): Promise<{ decision: PromotionDecision; stored: boolean; error?: string }> {
    const candidate = input.candidate
    const baseline = input.baseline
    const delta =
      candidate.lowerBound !== null && baseline.lowerBound !== null ? candidate.lowerBound - baseline.lowerBound : null
    const decision: PromotionDecision = {
      version: 1,
      id: `prm_${randomBytes(8).toString('hex')}`,
      at: input.at ?? new Date().toISOString(),
      action: input.action,
      status: input.status,
      skill: input.skill,
      slug: input.slug,
      fromVersionId: input.fromVersionId,
      toVersionId: input.toVersionId,
      activatedVersionId: input.activatedVersionId ?? null,
      candidate,
      baseline,
      delta,
      z: input.z ?? WILSON_Z,
      minRuns: input.minRuns,
      checks: input.checks,
      reasons: input.reasons,
      evidence: input.evidence,
      note: input.note ?? null,
      author: input.author ?? null,
    }

    let error: string | undefined
    this.writeQueue = this.writeQueue.catch(() => undefined).then(async () => {
      await ensureDir(dirname(this.filePath))
      await appendFile(this.filePath, `${JSON.stringify(decision)}\n`, 'utf8')
    })
    try {
      await this.writeQueue
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
    return { decision, stored: !error, ...(error ? { error } : {}) }
  }

  private async parseAll(): Promise<{ decisions: PromotionDecision[]; skippedLines: number }> {
    await this.writeQueue.catch(() => undefined)
    let raw = ''
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch {
      return { decisions: [], skippedLines: 0 }
    }
    const decisions: PromotionDecision[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as Partial<PromotionDecision>
        if (typeof parsed.id !== 'string' || typeof parsed.skill !== 'string' || typeof parsed.at !== 'string') {
          skippedLines += 1
          continue
        }
        decisions.push({ ...parsed, version: 1 } as PromotionDecision)
      } catch {
        skippedLines += 1
      }
    }
    return { decisions, skippedLines }
  }

  /** Every decision in file order, with the unreadable lines counted. */
  async all(): Promise<{ decisions: PromotionDecision[]; skippedLines: number }> {
    return this.parseAll()
  }

  async get(id: string): Promise<PromotionDecision | null> {
    const { decisions } = await this.parseAll()
    return decisions.find((decision) => decision.id === id) ?? null
  }

  async list(filter: PromotionFilter = {}): Promise<{
    decisions: PromotionDecision[]
    total: number
    skippedLines: number
    byStatus: { accepted: number; rejected: number }
    file: string
  }> {
    const { decisions: all, skippedLines } = await this.parseAll()
    const matched = all.filter((decision) => {
      if (filter.skill && decision.skill !== filter.skill) return false
      if (filter.slug && decision.slug !== filter.slug) return false
      if (filter.status && decision.status !== filter.status) return false
      if (filter.action && decision.action !== filter.action) return false
      return true
    })
    const limit = Math.max(1, Math.min(filter.limit ?? 20, 200))
    return {
      decisions: [...matched].reverse().slice(0, limit),
      total: matched.length,
      skippedLines,
      byStatus: {
        accepted: matched.filter((decision) => decision.status === 'accepted').length,
        rejected: matched.filter((decision) => decision.status === 'rejected').length,
      },
      file: this.filePath,
    }
  }
}
