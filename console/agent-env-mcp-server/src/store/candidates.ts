/**
 * Skill candidates: a mined trajectory written down as a procedure, plus the
 * decision that promoted or refused it.
 *
 * A line is a full snapshot of one candidate. Acceptance appends a new snapshot
 * with the new status, so the file stays append-only and the newest line per id
 * wins. A torn line is skipped and counted, never fatal.
 */
import { appendFile, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'

import { ensureDir } from '../lib/fsx.js'

export type CandidateStatus = 'pending' | 'accepted' | 'rejected'

export interface CandidateStep {
  index: number
  tool: string
  note: string
}

export interface SkillCandidate {
  version: 1
  id: string
  at: string
  status: CandidateStatus
  name: string
  slug: string
  description: string
  /** The SKILL.md body a promotion would write. */
  instructions: string
  steps: CandidateStep[]
  conditions: {
    when: string
    toolGroups: string[]
    ngram: number
    minSupport: number
  }
  evidence: {
    traceIds: string[]
    runIds: string[]
    sessions: number
    support: number
  }
  acceptance: {
    at: string
    decisionId: string
    activatedVersionId: string
    reasons: string[]
    window: unknown
  } | null
  rejection: {
    at: string
    reasons: string[]
  } | null
}

export interface CandidateInput {
  name: string
  slug: string
  description: string
  instructions: string
  steps: CandidateStep[]
  conditions: SkillCandidate['conditions']
  evidence: SkillCandidate['evidence']
}

export interface CandidateFilter {
  status?: CandidateStatus
  slug?: string
  limit?: number
}

export class CandidateStore {
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(readonly filePath: string) {}

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  async append(input: CandidateInput | SkillCandidate): Promise<{ candidate: SkillCandidate; stored: boolean; error?: string }> {
    // A snapshot is only a snapshot when it already has an id: a fresh input
    // carries `version: 1` too, and treating it as a snapshot dropped its id.
    const candidate: SkillCandidate =
      typeof (input as Partial<SkillCandidate>).id === 'string'
        ? (input as SkillCandidate)
        : {
            version: 1,
            id: `cand_${randomBytes(8).toString('hex')}`,
            at: new Date().toISOString(),
            status: 'pending',
            ...(input as CandidateInput),
            acceptance: null,
            rejection: null,
          }

    let error: string | undefined
    this.writeQueue = this.writeQueue.catch(() => undefined).then(async () => {
      await ensureDir(dirname(this.filePath))
      await appendFile(this.filePath, `${JSON.stringify(candidate)}\n`, 'utf8')
    })
    try {
      await this.writeQueue
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
    return { candidate, stored: !error, ...(error ? { error } : {}) }
  }

  private async parseAll(): Promise<{ snapshots: SkillCandidate[]; skippedLines: number }> {
    await this.writeQueue.catch(() => undefined)
    let raw = ''
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch {
      return { snapshots: [], skippedLines: 0 }
    }
    const snapshots: SkillCandidate[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as Partial<SkillCandidate>
        if (typeof parsed.id !== 'string' || typeof parsed.name !== 'string' || typeof parsed.at !== 'string') {
          skippedLines += 1
          continue
        }
        snapshots.push({
          version: 1,
          status: 'pending',
          description: '',
          instructions: '',
          steps: [],
          conditions: { when: '', toolGroups: [], ngram: 0, minSupport: 0 },
          evidence: { traceIds: [], runIds: [], sessions: 0, support: 0 },
          acceptance: null,
          rejection: null,
          ...parsed,
        } as SkillCandidate)
      } catch {
        skippedLines += 1
      }
    }
    return { snapshots, skippedLines }
  }

  /** Newest snapshot per candidate id wins; the file keeps every earlier one. */
  private latest(snapshots: SkillCandidate[]): SkillCandidate[] {
    const byId = new Map<string, SkillCandidate>()
    for (const snapshot of snapshots) byId.set(snapshot.id, snapshot)
    return [...byId.values()]
  }

  async list(filter: CandidateFilter = {}): Promise<{
    candidates: SkillCandidate[]
    total: number
    skippedLines: number
    byStatus: { pending: number; accepted: number; rejected: number }
    file: string
  }> {
    const { snapshots, skippedLines } = await this.parseAll()
    const all = this.latest(snapshots).sort((a, b) => b.at.localeCompare(a.at))
    const matched = all.filter((candidate) => {
      if (filter.status && candidate.status !== filter.status) return false
      if (filter.slug && candidate.slug !== filter.slug) return false
      return true
    })
    const limit = Math.max(1, Math.min(filter.limit ?? 20, 200))
    return {
      candidates: matched.slice(0, limit),
      total: matched.length,
      skippedLines,
      byStatus: {
        pending: matched.filter((candidate) => candidate.status === 'pending').length,
        accepted: matched.filter((candidate) => candidate.status === 'accepted').length,
        rejected: matched.filter((candidate) => candidate.status === 'rejected').length,
      },
      file: this.filePath,
    }
  }

  async get(id: string): Promise<SkillCandidate | null> {
    const { snapshots } = await this.parseAll()
    return this.latest(snapshots).find((candidate) => candidate.id === id) ?? null
  }
}
