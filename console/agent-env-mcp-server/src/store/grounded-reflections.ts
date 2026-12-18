/**
 * Grounded reflections: a lesson that points at a record that exists.
 *
 * A model can write "the build failed because the cache was stale" in any
 * session, and nothing in the reply proves it. Here a reflection is a record
 * with a claim, a rationale and at least one reference to something real: an
 * outcome line from the ledger, or a trace event. The reference is resolved
 * against those stores at save time; a reference that does not resolve makes
 * the reflection rejected, and the rejection is stored with its reasons so the
 * wrong lesson is visible instead of being quietly accepted or quietly dropped.
 *
 * Lines are appended to one JSONL file. A reader skips a torn or foreign line
 * and counts it, so one bad write cannot hide the rest.
 */
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'

import { appendJsonlLine, journalMaxBytes, type JournalLimit } from '../lib/append-log.js'
import { FileTooLargeError, readTextFileCapped } from '../lib/bounded-read.js'
import { ensureDir } from '../lib/fsx.js'
import { OutcomeStore } from './outcomes.js'
import type { TraceStore } from './traces.js'

export type ReflectionVerdict = 'grounded' | 'rejected'
export type ReflectionKind = 'lesson' | 'failure' | 'improvement'
export type EvidenceKind = 'outcome' | 'trace'
export type ExpectedOutcome = 'success' | 'partial' | 'failed' | 'unknown'

export interface ReflectionEvidenceRef {
  kind: EvidenceKind
  /** An `out_...` ledger id. */
  id?: string
  /** A `trun_...` run id from the ledger, which is what `test_run` returns. */
  runId?: string
  /** Optional: the verdict this evidence must carry for the claim to hold. */
  expectOutcome?: ExpectedOutcome
  note?: string
}

export interface ReflectionCheck {
  name: string
  ok: boolean
  detail: string
}

export interface ResolvedEvidence {
  kind: EvidenceKind
  ref: string
  found: boolean
  id?: string
  at?: string
  outcome?: string
  project?: string
  runId?: string
  tool?: string
  status?: string
  excerpt?: string
}

export interface GroundedReflection {
  version: 1
  id: string
  at: string
  kind: ReflectionKind
  claim: string
  rationale: string
  evidence: ReflectionEvidenceRef[]
  status: ReflectionVerdict
  checks: ReflectionCheck[]
  reasons: string[]
  resolvedEvidence: ResolvedEvidence[]
  sessionId?: string
  agent?: string
}

export interface ReflectionInput {
  kind: ReflectionKind
  claim: string
  rationale: string
  evidence: ReflectionEvidenceRef[]
  sessionId?: string
  agent?: string
  at?: string
}

export interface ReflectionFilter {
  status?: ReflectionVerdict
  kind?: ReflectionKind
  sessionId?: string
  runId?: string
  since?: string
  limit?: number
  order?: 'newest' | 'oldest'
}

export interface ReflectionVerification {
  status: ReflectionVerdict
  checks: ReflectionCheck[]
  reasons: string[]
  resolvedEvidence: ResolvedEvidence[]
}

export const REFLECTIONS_JOURNAL_LIMIT: JournalLimit = {
  envName: 'AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES',
  defaultBytes: 16 * 1024 * 1024,
}

const MIN_CLAIM = 10
const MIN_RATIONALE = 20
const MAX_EVIDENCE = 10

function refLabel(ref: ReflectionEvidenceRef): string {
  return ref.id ?? ref.runId ?? '(no id)'
}

export class GroundedReflectionStore {
  private writeQueue: Promise<void> = Promise.resolve()
  readonly maxBytes: number

  constructor(
    readonly filePath: string,
    private readonly outcomes: OutcomeStore,
    private readonly traces: TraceStore,
    options?: { maxBytes?: number },
  ) {
    this.maxBytes = journalMaxBytes(REFLECTIONS_JOURNAL_LIMIT, options?.maxBytes)
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  /**
   * Resolve every reference against the real stores. A reference to a record
   * that was never written, or an expectation the record does not carry, fails
   * the check with a reason that names the reference.
   */
  async verify(input: Pick<ReflectionInput, 'claim' | 'rationale' | 'evidence'>): Promise<ReflectionVerification> {
    const checks: ReflectionCheck[] = []
    const reasons: string[] = []
    const resolvedEvidence: ResolvedEvidence[] = []

    const claim = (input.claim ?? '').trim()
    const rationale = (input.rationale ?? '').trim()
    const evidence = Array.isArray(input.evidence) ? input.evidence.slice(0, MAX_EVIDENCE) : []

    if (claim.length >= MIN_CLAIM) {
      checks.push({ name: 'claim_present', ok: true, detail: `${claim.length} characters` })
    } else {
      checks.push({ name: 'claim_present', ok: false, detail: `shorter than ${MIN_CLAIM} characters` })
      reasons.push(`claim_too_short: a claim needs at least ${MIN_CLAIM} characters, got ${claim.length}`)
    }

    if (rationale.length >= MIN_RATIONALE) {
      checks.push({ name: 'rationale_present', ok: true, detail: `${rationale.length} characters` })
    } else {
      checks.push({ name: 'rationale_present', ok: false, detail: `shorter than ${MIN_RATIONALE} characters` })
      reasons.push(`rationale_too_short: say why the evidence supports the claim, at least ${MIN_RATIONALE} characters`)
    }

    if (evidence.length === 0) {
      checks.push({ name: 'evidence_present', ok: false, detail: 'no evidence reference' })
      reasons.push('evidence_missing: a reflection needs at least one outcome or trace reference')
    } else {
      checks.push({ name: 'evidence_present', ok: true, detail: `${evidence.length} reference(s)` })
    }

    for (const ref of evidence) {
      const label = `${ref.kind}:${refLabel(ref)}`
      let resolved: ResolvedEvidence
      if (ref.kind === 'outcome') {
        const record = ref.id ? await this.outcomes.get(ref.id) : ref.runId ? await this.outcomes.findByRunId(ref.runId) : null
        resolved = record
          ? {
              kind: 'outcome',
              ref: label,
              found: true,
              id: record.id,
              at: record.at,
              outcome: record.outcome,
              ...(record.evidence.project ? { project: record.evidence.project } : {}),
              ...(record.evidence.runId ? { runId: record.evidence.runId } : {}),
              excerpt: `${record.kind} ${record.outcome}${record.evidence.project ? ` in ${record.evidence.project}` : ''}`,
            }
          : { kind: 'outcome', ref: label, found: false }
      } else {
        const event = (await this.traces.read({})).find((trace) => trace.id === ref.id)
        resolved = event
          ? {
              kind: 'trace',
              ref: label,
              found: true,
              id: event.id,
              at: event.ts,
              ...(event.tool ? { tool: event.tool } : {}),
              status: event.status,
              excerpt: `${event.tool ?? event.kind} ${event.status}${event.error ? `: ${event.error.slice(0, 200)}` : ''}`,
            }
          : { kind: 'trace', ref: label, found: false }
      }
      resolvedEvidence.push(resolved)

      if (!resolved.found) {
        checks.push({ name: 'evidence_resolved', ok: false, detail: `${label} is not in its store` })
        reasons.push(`evidence_not_found: ${label} does not exist in ${ref.kind === 'outcome' ? 'the outcome ledger' : 'the trace log'}`)
        continue
      }

      if (ref.expectOutcome && resolved.outcome && ref.expectOutcome !== resolved.outcome) {
        checks.push({
          name: 'expectation_matches',
          ok: false,
          detail: `${label} is ${resolved.outcome}, not ${ref.expectOutcome}`,
        })
        reasons.push(
          `evidence_mismatch: ${label} carries outcome "${resolved.outcome}", but the reflection expects "${ref.expectOutcome}"`,
        )
      }
    }

    if (evidence.length > 0 && reasons.length === 0) {
      checks.push({ name: 'evidence_resolved', ok: true, detail: `${resolvedEvidence.length} reference(s) resolved` })
    }
    if (evidence.some((ref) => ref.expectOutcome) && reasons.length === 0) {
      checks.push({ name: 'expectation_matches', ok: true, detail: 'every expected outcome matched its record' })
    }

    return {
      status: reasons.length === 0 ? 'grounded' : 'rejected',
      checks,
      reasons,
      resolvedEvidence,
    }
  }

  /**
   * Verify and store. A rejected reflection is stored too: the wrong lesson and
   * the reason it was refused are part of the audit trail, and the caller is
   * told with an error.
   */
  async save(input: ReflectionInput): Promise<{
    record: GroundedReflection
    stored: boolean
    error?: string
  }> {
    const verification = await this.verify(input)
    const record: GroundedReflection = {
      version: 1,
      id: `grf_${randomBytes(8).toString('hex')}`,
      at: input.at ?? new Date().toISOString(),
      kind: input.kind,
      claim: input.claim.trim().slice(0, 2000),
      rationale: input.rationale.trim().slice(0, 4000),
      evidence: input.evidence.slice(0, MAX_EVIDENCE),
      status: verification.status,
      checks: verification.checks,
      reasons: verification.reasons,
      resolvedEvidence: verification.resolvedEvidence,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.agent ? { agent: input.agent } : {}),
    }

    let error: string | undefined
    this.writeQueue = this.writeQueue.catch(() => undefined).then(async () => {
      await appendJsonlLine(this.filePath, JSON.stringify(record), {
        lockName: 'grounded-reflections',
        envName: REFLECTIONS_JOURNAL_LIMIT.envName,
        defaultBytes: REFLECTIONS_JOURNAL_LIMIT.defaultBytes,
        maxBytes: this.maxBytes,
      })
    })
    try {
      await this.writeQueue
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
    return { record, stored: !error, ...(error ? { error } : {}) }
  }

  private async parseAll(): Promise<{ records: GroundedReflection[]; skippedLines: number }> {
    await this.writeQueue.catch(() => undefined)
    let raw = ''
    try {
      raw = (await readTextFileCapped(
        this.filePath,
        this.maxBytes,
        'AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES',
      )) ?? ''
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      return { records: [], skippedLines: 0 }
    }
    const records: GroundedReflection[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as Partial<GroundedReflection>
        if (typeof parsed.id !== 'string' || typeof parsed.claim !== 'string' || typeof parsed.at !== 'string') {
          skippedLines += 1
          continue
        }
        records.push({
          version: 1,
          id: parsed.id,
          at: parsed.at,
          kind: parsed.kind ?? 'lesson',
          claim: parsed.claim,
          rationale: parsed.rationale ?? '',
          evidence: Array.isArray(parsed.evidence) ? parsed.evidence : [],
          status: parsed.status === 'grounded' ? 'grounded' : 'rejected',
          checks: Array.isArray(parsed.checks) ? parsed.checks : [],
          reasons: Array.isArray(parsed.reasons) ? parsed.reasons : [],
          resolvedEvidence: Array.isArray(parsed.resolvedEvidence) ? parsed.resolvedEvidence : [],
          ...(typeof parsed.sessionId === 'string' ? { sessionId: parsed.sessionId } : {}),
          ...(typeof parsed.agent === 'string' ? { agent: parsed.agent } : {}),
        })
      } catch {
        skippedLines += 1
      }
    }
    return { records, skippedLines }
  }

  async get(id: string): Promise<GroundedReflection | null> {
    const { records } = await this.parseAll()
    return records.find((record) => record.id === id) ?? null
  }

  async list(filter: ReflectionFilter = {}): Promise<{
    records: GroundedReflection[]
    total: number
    skippedLines: number
    byStatus: { grounded: number; rejected: number }
    file: string
  }> {
    const { records: all, skippedLines } = await this.parseAll()
    const matched = all.filter((record) => {
      if (filter.status && record.status !== filter.status) return false
      if (filter.kind && record.kind !== filter.kind) return false
      if (filter.sessionId && record.sessionId !== filter.sessionId) return false
      if (filter.runId) {
        const runIds = [
          ...record.evidence.map((ref) => ref.runId),
          ...record.resolvedEvidence.map((resolved) => resolved.runId),
        ]
        if (!runIds.includes(filter.runId)) return false
      }
      if (filter.since && record.at < filter.since) return false
      return true
    })
    const ordered = filter.order === 'oldest' ? matched : [...matched].reverse()
    const limit = Math.max(1, Math.min(filter.limit ?? 20, 500))
    return {
      records: ordered.slice(0, limit),
      total: matched.length,
      skippedLines,
      byStatus: {
        grounded: matched.filter((record) => record.status === 'grounded').length,
        rejected: matched.filter((record) => record.status === 'rejected').length,
      },
      file: this.filePath,
    }
  }
}
