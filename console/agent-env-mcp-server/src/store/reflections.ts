import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { redactText } from '../lib/redact.js'
import { ReflectionTargetChanged } from './reflection-write.js'
import { withLock } from '../lib/lock.js'

export type FindingVerificationStatus = 'observation_only' | 'hypothesis' | 'verified_by_eval' | 'applied_to_skill'

export type FindingSeverity = 'low' | 'medium' | 'high' | 'critical'
export type FindingConfidence = 'low' | 'medium' | 'high'

export interface ReflectionEvidenceItem {
  traceId: string
  tool: string
  ts: string
  status: 'ok' | 'error'
  rawExcerpt: string
  durationMs: number | null
  tokens: number | null
}

interface PendingEffects {
  targetId: string
  versionId: string
  author: string
}

interface PreparedWrite extends PendingEffects {
  before: string
  after?: string
  contentHash: string
}

export interface CandidateRuleProposal {
  id: string
  kind: 'skill_patch' | 'memory_rule'
  targetName: string
  title: string
  rationale: string
  /** Full candidate instructions (for skill_patch) or rule note body (for memory_rule). */
  proposedContent: string
  proposedDescription?: string
  tags?: string[]
  status: 'pending' | 'applied' | 'rejected'
  appliedAt: string | null
  appliedVersionId: string | null
  preparedWrite?: PreparedWrite
  pendingEffects?: PendingEffects
}

export interface ReflectionReport {
  id: string
  sessionId: string
  title: string
  severity: FindingSeverity
  confidence: FindingConfidence
  verificationStatus: FindingVerificationStatus
  /** Factual, measurable events observed in traces (never speculative). */
  observations: string[]
  /** AI or operator root-cause interpretation, explicitly separated from raw evidence. */
  rootCauseHypothesis: string
  /** Concrete trace evidence backing the observations. Empty array means no trace evidence! */
  evidence: ReflectionEvidenceItem[]
  proposals: CandidateRuleProposal[]
  generatedBy: 'deterministic-analyzer' | 'gemini-reflection' | 'operator'
  createdAt: string
  updatedAt: string
}

interface ReflectionsFile {
  version: 1
  reports: ReflectionReport[]
}

function isReflectionsFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<ReflectionsFile>).reports)
}

export class ReflectionStore {
  private readonly file: string

  constructor(file: string) {
    this.file = file
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    await readJsonStateFile(this.file, { store: 'reflections', validate: isReflectionsFile })
  }

  private async loadAll(): Promise<ReflectionReport[]> {
    const read = await readJsonStateFile(this.file, { store: 'reflections', validate: isReflectionsFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    const parsed = read.value as ReflectionsFile
    return parsed.reports.filter(
      (r): r is ReflectionReport => typeof r?.id === 'string' && typeof r?.sessionId === 'string',
    )
  }

  private async saveAll(reports: ReflectionReport[]): Promise<void> {
    await this.init()
    // Only older reports without an outstanding target write can be evicted.
    // Never return success for a newly created report that was dropped at capacity.
    let excess = reports.length - 500
    const retained = excess <= 0 ? reports : reports.filter((report, index) => {
      if (!excess || index === reports.length - 1 || report.proposals?.some(p => p?.pendingEffects || p?.preparedWrite)) return true
      excess--
      return false
    })
    if (excess > 0) throw new Error('Reflection storage full. Resume unfinished decisions before creating a report.')
    const payload: ReflectionsFile = {
      version: 1,
      reports: retained,
    }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(sessionId?: string): Promise<ReflectionReport[]> {
    await this.init()
    const all = await this.loadAll()
    return all
      .filter((r) => (!sessionId ? true : r.sessionId === sessionId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async get(id: string): Promise<ReflectionReport | null> {
    const all = await this.loadAll()
    return all.find((r) => r.id === id) ?? null
  }

  async create(input: {
    sessionId: string
    title: string
    severity: FindingSeverity
    confidence: FindingConfidence
    verificationStatus?: FindingVerificationStatus
    observations: string[]
    rootCauseHypothesis: string
    evidence: ReflectionEvidenceItem[]
    proposals: Array<{
      kind: 'skill_patch' | 'memory_rule'
      targetName: string
      title: string
      rationale: string
      proposedContent: string
      proposedDescription?: string
      tags?: string[]
    }>
    generatedBy: 'deterministic-analyzer' | 'gemini-reflection' | 'operator'
  }): Promise<ReflectionReport> {
    return withLock(this.lockDir, 'reflections', async () => {
      const all = await this.loadAll()
      const now = new Date().toISOString()
      const report: ReflectionReport = {
        id: `rfl_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        sessionId: input.sessionId.trim(),
        title: redactText(input.title.trim()),
        severity: input.severity,
        confidence: input.confidence,
        // Never mark confirmed purely from AI prose; without eval proof, cap at hypothesis/observation
        verificationStatus:
          input.evidence.length === 0 ? 'observation_only' : (input.verificationStatus ?? 'hypothesis'),
        observations: input.observations.map((o) => redactText(o.trim())).filter(Boolean),
        rootCauseHypothesis: redactText(input.rootCauseHypothesis.trim()),
        evidence: input.evidence.map((ev) => ({
          ...ev,
          rawExcerpt: redactText(ev.rawExcerpt).slice(0, 800),
        })),
        proposals: input.proposals.map((prop, index) => ({
          id: `prp_${index + 1}_${randomBytes(2).toString('hex')}`,
          kind: prop.kind,
          targetName: prop.targetName.trim(),
          title: redactText(prop.title.trim()),
          rationale: redactText(prop.rationale.trim()),
          proposedContent: redactText(prop.proposedContent),
          ...(prop.proposedDescription ? { proposedDescription: redactText(prop.proposedDescription) } : {}),
          ...(prop.tags ? { tags: prop.tags } : {}),
          status: 'pending',
          appliedAt: null,
          appliedVersionId: null,
        })),
        generatedBy: input.generatedBy,
        createdAt: now,
        updatedAt: now,
      }
      all.push(report)
      await this.saveAll(all)
      return report
    })
  }

  async updateProposalStatus(
    reportId: string,
    proposalId: string,
    status: 'applied' | 'rejected',
    appliedVersionId?: string | null,
  ): Promise<ReflectionReport | null> {
    const result = await this.decideProposal(reportId, proposalId, status, async () => appliedVersionId ?? null)
    if (result.kind === 'missing_report') return null
    if (result.kind === 'missing_proposal') throw new Error(`No proposal ${proposalId} in report ${reportId} found.`)
    if (result.kind === 'conflict') throw new Error('PROPOSAL_ALREADY_DECIDED')
    return result.report
  }

  // Check and apply under the same cross-process lock. The callback must
  // not call a reflection writer. Optional checkpoints run after commit.
  async decideProposal(
    reportId: string,
    proposalId: string,
    status: 'applied' | 'rejected',
    apply: (report: ReflectionReport, proposal: CandidateRuleProposal, prepare: (write: PreparedWrite) => Promise<void>) => Promise<string | null | PendingEffects>,
    finish?: (report: ReflectionReport, proposal: CandidateRuleProposal, receipt: PendingEffects) => Promise<void>,
  ) {
    return withLock(this.lockDir, 'reflections', async () => {
      const all = await this.loadAll()
      const report = all.find((r) => r.id === reportId)
      if (!report) return { kind: 'missing_report' } as const
      const proposal = report.proposals.find((p) => p.id === proposalId)
      if (!proposal) return { kind: 'missing_proposal' } as const
      if (proposal.status === status) return { kind: 'replay', report, proposal } as const
      if (proposal.status !== 'pending') return { kind: 'conflict' } as const

      // A saved target cannot be rejected or written again while its graph
      // and gate updates are outstanding, even after reopening the store.
      if ((proposal.pendingEffects || proposal.preparedWrite) && (status === 'rejected' || !finish)) return { kind: 'conflict' } as const
      // Called by the target store under its writer lock, before replacing the file.
      const prepare = async (write: PreparedWrite) => {
        const previous = proposal.preparedWrite
        if (previous) {
          if (previous.targetId !== write.targetId || (previous.before !== write.before && previous.after !== write.before) ||
              previous.versionId !== write.versionId || previous.contentHash !== write.contentHash) {
            throw new ReflectionTargetChanged()
          }
          // A retry before the file replacement can generate a different
          // timestamp. Persist the new expected bytes before this attempt.
          if (previous.before !== write.before || previous.after === write.after) return
        }
        proposal.preparedWrite = write
        report.updatedAt = new Date().toISOString()
        await this.saveAll(all)
      }
      const result = status === 'applied' ? proposal.pendingEffects ?? await apply(report, proposal, prepare) : null
      if (result && typeof result === 'object') {
        if (!proposal.pendingEffects) {
          delete proposal.preparedWrite
          proposal.pendingEffects = result
          report.updatedAt = new Date().toISOString()
          await this.saveAll(all)
        }
        if (!finish) throw new Error('Missing reflection effect handler')
        await finish(report, proposal, result)
        proposal.appliedVersionId = result.versionId
        delete proposal.pendingEffects
      } else {
        proposal.appliedVersionId = result
      }
      proposal.status = status
      const now = new Date().toISOString()
      proposal.appliedAt = status === 'applied' ? now : null
      if (status === 'applied') report.verificationStatus = 'applied_to_skill'
      report.updatedAt = now
      await this.saveAll(all)
      return { kind: 'committed', report, proposal } as const
    })
  }

  async markVerifiedByEval(reportId: string): Promise<ReflectionReport | null> {
    return withLock(this.lockDir, 'reflections', async () => {
      const all = await this.loadAll()
      const report = all.find((r) => r.id === reportId)
      if (!report) return null
      report.verificationStatus = 'verified_by_eval'
      report.updatedAt = new Date().toISOString()
      await this.saveAll(all)
      return report
    })
  }
}
