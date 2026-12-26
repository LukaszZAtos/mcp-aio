/**
 * R522: owner-scoped tasks created from tool recommendations, with an
 * evidence-gated resolve step. A task cannot be resolved without a non-empty
 * commit, SHA or description. An operator sees every owner; a token sees only
 * its own tasks. Nothing is mixed with TraceStore or the feedback store.
 */
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'
import { canAccessOwner, type OwnerAccess } from './access.js'

export const TASK_MAX_STORED = 500

export const TASK_STATUSES = ['open', 'accepted', 'resolved', 'dismissed'] as const
export type ObservabilityTaskStatus = (typeof TASK_STATUSES)[number]

export interface ObservabilityTaskEvidence {
  commit?: string
  sha?: string
  description?: string
  recordedAt: string
}

export interface TaskHistoryEntry {
  at: string
  actor: string
  action: string
  statusFrom: string | null
  statusTo: string | null
  reason: string | null
  measurementId: string | null
  detail: string | null
}

export interface TaskRegression {
  at: string
  actor: string
  reason: 'REGRESSED'
  measurementId: string
  link: string
  windowLabel: string | null
  windowStatus: string | null
  calls: number
  errors: number
  originalCount: number | null
  patternErrors: number | null
  patternRecurrence: boolean
  detail: string
}

export type TaskRegressionInput = Omit<TaskRegression, 'at' | 'actor' | 'reason'> & { reason?: 'REGRESSED' }

export interface ObservabilityTask {
  id: string
  ownerTokenId: string | null
  owner: string | null
  recommendationId: string
  kind: string
  severity: string
  subjectType: string
  subject: string
  group: string
  reason: string
  numbers: Record<string, number | string | null>
  action: string
  status: ObservabilityTaskStatus
  createdAt: string
  updatedAt: string
  acceptedAt: string | null
  resolvedAt: string | null
  dismissedAt: string | null
  evidence: ObservabilityTaskEvidence | null
  windowMinutes: number
  afterMinutes: number
  history: TaskHistoryEntry[]
  regressions: TaskRegression[]
  regressed: boolean
  regressionCount: number
  regressedAt: string | null
  regressedReason: 'REGRESSED' | null
  reopenedAt: string | null
  reopenReason: 'REGRESSED' | null
  reopenMeasurementId: string | null
  lastRegression: TaskRegression | null
}

export interface ObservabilityTaskInput {
  recommendationId: string
  kind: string
  severity: string
  subjectType: string
  subject: string
  group: string
  reason: string
  numbers: Record<string, number | string | null>
  action: string
  windowMinutes?: number
  afterMinutes?: number
}

export type TaskMutationResult =
  | { ok: true; task: ObservabilityTask; created?: boolean }
  | { ok: false; code: 'TASK_NOT_FOUND' | 'TASK_ALREADY_RESOLVED' | 'TASK_NOT_ACTIVE' }

export type TaskEvidenceValidation =
  | { ok: true; evidence: { commit?: string; sha?: string; description?: string; recordedAt?: string } }
  | { ok: false; code: 'EVIDENCE_REQUIRED' | 'EVIDENCE_INVALID'; message: string }

interface TaskState {
  version: 1
  tasks: ObservabilityTask[]
}

function validStatus(value: unknown): value is ObservabilityTaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value)
}

function sanitizeEvidence(raw: unknown): ObservabilityTaskEvidence | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const evidence: ObservabilityTaskEvidence = {
    recordedAt: typeof row.recordedAt === 'string' && Number.isFinite(Date.parse(row.recordedAt))
      ? row.recordedAt
      : new Date().toISOString(),
  }
  if (typeof row.commit === 'string' && row.commit.trim()) evidence.commit = row.commit.trim().slice(0, 200)
  if (typeof row.sha === 'string' && row.sha.trim()) evidence.sha = row.sha.trim().slice(0, 200)
  if (typeof row.description === 'string' && row.description.trim()) evidence.description = row.description.trim().slice(0, 2000)
  return evidence.commit || evidence.sha || evidence.description ? evidence : null
}

function sanitizeHistory(raw: unknown): TaskHistoryEntry[] {
  if (!Array.isArray(raw)) return []
  const entries: TaskHistoryEntry[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    const at = typeof row.at === 'string' && Number.isFinite(Date.parse(row.at)) ? row.at : null
    if (!at) continue
    entries.push({
      at,
      actor: typeof row.actor === 'string' ? row.actor : 'unknown',
      action: typeof row.action === 'string' ? row.action : 'changed',
      statusFrom: typeof row.statusFrom === 'string' ? row.statusFrom : null,
      statusTo: typeof row.statusTo === 'string' ? row.statusTo : null,
      reason: typeof row.reason === 'string' ? row.reason : null,
      measurementId: typeof row.measurementId === 'string' ? row.measurementId : null,
      detail: typeof row.detail === 'string' ? row.detail : null,
    })
  }
  return entries
}

function sanitizeRegression(raw: unknown): TaskRegression | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const at = typeof row.at === 'string' && Number.isFinite(Date.parse(row.at)) ? row.at : null
  const measurementId = typeof row.measurementId === 'string' ? row.measurementId : null
  if (!at || !measurementId) return null
  return {
    at,
    actor: typeof row.actor === 'string' ? row.actor : 'system:effect-watch',
    reason: 'REGRESSED',
    measurementId,
    link: typeof row.link === 'string' ? row.link : '',
    windowLabel: typeof row.windowLabel === 'string' ? row.windowLabel : null,
    windowStatus: typeof row.windowStatus === 'string' ? row.windowStatus : null,
    calls: typeof row.calls === 'number' && Number.isFinite(row.calls) ? row.calls : 0,
    errors: typeof row.errors === 'number' && Number.isFinite(row.errors) ? row.errors : 0,
    originalCount: typeof row.originalCount === 'number' && Number.isFinite(row.originalCount) ? row.originalCount : null,
    patternErrors: typeof row.patternErrors === 'number' && Number.isFinite(row.patternErrors) ? row.patternErrors : null,
    patternRecurrence: row.patternRecurrence === true,
    detail: typeof row.detail === 'string' ? row.detail : '',
  }
}

function sanitizeTask(raw: unknown): ObservabilityTask | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const id = typeof row.id === 'string' && row.id ? row.id : null
  const recommendationId = typeof row.recommendationId === 'string' && row.recommendationId ? row.recommendationId : null
  const status = validStatus(row.status) ? row.status : null
  const createdAt = typeof row.createdAt === 'string' && Number.isFinite(Date.parse(row.createdAt)) ? row.createdAt : null
  if (!id || !recommendationId || !status || !createdAt) return null
  const numbers: Record<string, number | string | null> = {}
  if (row.numbers && typeof row.numbers === 'object' && !Array.isArray(row.numbers)) {
    for (const [key, value] of Object.entries(row.numbers as Record<string, unknown>)) {
      if (typeof value === 'number' || typeof value === 'string' || value === null) numbers[key] = value
    }
  }
  const ownerTokenId = typeof row.ownerTokenId === 'string' && row.ownerTokenId ? row.ownerTokenId : null
  const regressions = Array.isArray(row.regressions)
    ? row.regressions.map(sanitizeRegression).filter((entry): entry is TaskRegression => entry !== null)
    : []
  const history = sanitizeHistory(row.history)
  const regressionCount =
    typeof row.regressionCount === 'number' && Number.isFinite(row.regressionCount)
      ? Math.max(0, Math.round(row.regressionCount))
      : regressions.length
  const lastRegression = sanitizeRegression(row.lastRegression) ?? regressions[regressions.length - 1] ?? null
  const regressed = row.regressed === true || regressionCount > 0
  return {
    id,
    ownerTokenId,
    owner: ownerTokenId,
    recommendationId,
    kind: typeof row.kind === 'string' ? row.kind : '',
    severity: typeof row.severity === 'string' ? row.severity : 'low',
    subjectType: typeof row.subjectType === 'string' ? row.subjectType : 'tool',
    subject: typeof row.subject === 'string' ? row.subject : '',
    group: typeof row.group === 'string' ? row.group : 'other',
    reason: typeof row.reason === 'string' ? row.reason : '',
    numbers,
    action: typeof row.action === 'string' ? row.action : '',
    status,
    createdAt,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : createdAt,
    acceptedAt: typeof row.acceptedAt === 'string' ? row.acceptedAt : null,
    resolvedAt: typeof row.resolvedAt === 'string' ? row.resolvedAt : null,
    dismissedAt: typeof row.dismissedAt === 'string' ? row.dismissedAt : null,
    evidence: sanitizeEvidence(row.evidence),
    windowMinutes: typeof row.windowMinutes === 'number' && Number.isFinite(row.windowMinutes) ? Math.max(1, Math.min(1440, Math.round(row.windowMinutes))) : 60,
    afterMinutes: typeof row.afterMinutes === 'number' && Number.isFinite(row.afterMinutes) ? Math.max(1, Math.min(1440, Math.round(row.afterMinutes))) : 60,
    history,
    regressions,
    regressed,
    regressionCount,
    regressedAt: typeof row.regressedAt === 'string' ? row.regressedAt : lastRegression?.at ?? null,
    regressedReason: regressed ? 'REGRESSED' : null,
    reopenedAt: typeof row.reopenedAt === 'string' ? row.reopenedAt : lastRegression?.at ?? null,
    reopenReason: regressed ? 'REGRESSED' : null,
    reopenMeasurementId: typeof row.reopenMeasurementId === 'string' ? row.reopenMeasurementId : lastRegression?.measurementId ?? null,
    lastRegression,
  }
}

export function validateTaskEvidence(raw: unknown): TaskEvidenceValidation {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, code: 'EVIDENCE_REQUIRED', message: 'Evidence with commit, SHA or description is required.' }
  }
  const body = raw as Record<string, unknown>
  const nested = body.evidence
  const evidenceSource: Record<string, unknown> =
    nested && typeof nested === 'object' && !Array.isArray(nested) ? (nested as Record<string, unknown>) : body
  const rawCommit = evidenceSource.commit ?? body.commit
  const rawSha = evidenceSource.sha ?? body.sha
  const rawDescription =
    evidenceSource.description ?? body.description ?? (typeof nested === 'string' ? nested : undefined)
  const rawRecordedAt = evidenceSource.recordedAt ?? body.recordedAt ?? evidenceSource.at ?? body.at
  const readField = (value: unknown, max: number): { ok: true; value?: string } | { ok: false } => {
    if (value === undefined || value === null) return { ok: true }
    if (typeof value !== 'string') return { ok: false }
    const trimmed = redactText(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
    if (!trimmed) return { ok: true }
    if (trimmed.length > max) return { ok: false }
    return { ok: true, value: trimmed }
  }
  const commit = readField(rawCommit, 200)
  const sha = readField(rawSha, 200)
  const description = readField(rawDescription, 2000)
  if (!commit.ok || !sha.ok || !description.ok) {
    return {
      ok: false,
      code: 'EVIDENCE_INVALID',
      message: 'Evidence fields must be strings within 200 (commit/SHA) or 2000 (description) characters.',
    }
  }
  const evidence = { ...(commit.value ? { commit: commit.value } : {}), ...(sha.value ? { sha: sha.value } : {}), ...(description.value ? { description: description.value } : {}) }
  if (!evidence.commit && !evidence.sha && !evidence.description) {
    return { ok: false, code: 'EVIDENCE_REQUIRED', message: 'Evidence with commit, SHA or description is required.' }
  }
  if (rawRecordedAt !== undefined && rawRecordedAt !== null) {
    if (typeof rawRecordedAt !== 'string' && typeof rawRecordedAt !== 'number') {
      return { ok: false, code: 'EVIDENCE_INVALID', message: 'Evidence recordedAt must be an ISO timestamp or epoch milliseconds.' }
    }
    const recordedMs = typeof rawRecordedAt === 'number' ? rawRecordedAt : Date.parse(rawRecordedAt)
    if (!Number.isFinite(recordedMs)) {
      return { ok: false, code: 'EVIDENCE_INVALID', message: 'Evidence recordedAt must be an ISO timestamp or epoch milliseconds.' }
    }
    return { ok: true, evidence: { ...evidence, recordedAt: new Date(recordedMs).toISOString() } }
  }
  return { ok: true, evidence }
}

function actorForAccess(access?: OwnerAccess): string {
  if (!access || access.operator) return 'operator'
  return `token:${access.ownerId ?? 'unknown'}`
}

function actorForOwner(ownerTokenId: string | null): string {
  return ownerTokenId ? `token:${ownerTokenId}` : 'operator'
}

export class ObservabilityTaskStore {
  constructor(readonly filePath: string) {}

  private get lockDir(): string {
    return `${dirname(this.filePath)}/.locks`
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async load(): Promise<TaskState> {
    let raw: string
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, tasks: [] }
      throw error
    }
    try {
      const parsed = JSON.parse(raw) as { tasks?: unknown }
      const tasks = Array.isArray(parsed?.tasks)
        ? parsed.tasks.map(sanitizeTask).filter((task): task is ObservabilityTask => task !== null)
        : []
      return { version: 1, tasks }
    } catch {
      return { version: 1, tasks: [] }
    }
  }

  private async persist(state: TaskState): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(state)}\n`, { mode: 0o600 })
  }

  async list(access?: OwnerAccess): Promise<ObservabilityTask[]> {
    const state = await this.load()
    return state.tasks
      .filter((task) => canAccessOwner(task.ownerTokenId, access))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  }

  private accessibleForRecommendation(
    tasks: readonly ObservabilityTask[],
    recommendationId: string,
    access?: OwnerAccess,
  ): ObservabilityTask | null {
    const matching = tasks
      .filter((task) => task.recommendationId === recommendationId && canAccessOwner(task.ownerTokenId, access))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    return matching[0] ?? null
  }

  async accept(
    input: ObservabilityTaskInput,
    ownerTokenId: string | null,
    nowMs: number = Date.now(),
  ): Promise<ObservabilityTask> {
    await this.init()
    return withLock(this.lockDir, 'observability-tasks', async () => {
      const state = await this.load()
      const existing = state.tasks.find(
        (task) =>
          task.recommendationId === input.recommendationId &&
          task.ownerTokenId === ownerTokenId &&
          (task.status === 'open' || task.status === 'accepted'),
      )
      if (existing) return existing
      const now = new Date(nowMs).toISOString()
      const windowMinutes = Math.max(1, Math.min(1440, Math.round(input.windowMinutes ?? 60)))
      const afterMinutes = Math.max(1, Math.min(1440, Math.round(input.afterMinutes ?? 60)))
      const task: ObservabilityTask = {
        id: `otk_${nowMs.toString(36)}_${randomBytes(4).toString('hex')}`,
        ownerTokenId,
        owner: ownerTokenId,
        recommendationId: input.recommendationId,
        kind: input.kind,
        severity: input.severity,
        subjectType: input.subjectType,
        subject: input.subject,
        group: input.group,
        reason: input.reason,
        numbers: { ...input.numbers },
        action: input.action,
        status: 'accepted',
        createdAt: now,
        updatedAt: now,
        acceptedAt: now,
        resolvedAt: null,
        dismissedAt: null,
        evidence: null,
        windowMinutes,
        afterMinutes,
        history: [{
          at: now,
          actor: actorForOwner(ownerTokenId),
          action: 'accepted',
          statusFrom: null,
          statusTo: 'accepted',
          reason: null,
          measurementId: null,
          detail: input.action,
        }],
        regressions: [],
        regressed: false,
        regressionCount: 0,
        regressedAt: null,
        regressedReason: null,
        reopenedAt: null,
        reopenReason: null,
        reopenMeasurementId: null,
        lastRegression: null,
      }
      state.tasks.push(task)
      while (state.tasks.length > TASK_MAX_STORED) state.tasks.shift()
      await this.persist(state)
      return task
    })
  }

  async dismiss(
    input: ObservabilityTaskInput,
    access: OwnerAccess | undefined,
    nowMs: number = Date.now(),
  ): Promise<TaskMutationResult> {
    await this.init()
    return withLock(this.lockDir, 'observability-tasks', async () => {
      const state = await this.load()
      const existing = this.accessibleForRecommendation(state.tasks, input.recommendationId, access)
      const now = new Date(nowMs).toISOString()
      const actor = actorForAccess(access)
      if (existing) {
        if (existing.status === 'resolved') return { ok: false, code: 'TASK_ALREADY_RESOLVED' }
        const previous = existing.status
        existing.status = 'dismissed'
        existing.updatedAt = now
        existing.dismissedAt = now
        existing.history.push({
          at: now,
          actor,
          action: 'dismissed',
          statusFrom: previous,
          statusTo: 'dismissed',
          reason: null,
          measurementId: null,
          detail: null,
        })
        await this.persist(state)
        return { ok: true, task: existing }
      }
      const ownerTokenId = access && !access.operator ? (access.ownerId ?? null) : null
      const windowMinutes = Math.max(1, Math.min(1440, Math.round(input.windowMinutes ?? 60)))
      const afterMinutes = Math.max(1, Math.min(1440, Math.round(input.afterMinutes ?? 60)))
      const task: ObservabilityTask = {
        id: `otk_${nowMs.toString(36)}_${randomBytes(4).toString('hex')}`,
        ownerTokenId,
        owner: ownerTokenId,
        recommendationId: input.recommendationId,
        kind: input.kind,
        severity: input.severity,
        subjectType: input.subjectType,
        subject: input.subject,
        group: input.group,
        reason: input.reason,
        numbers: { ...input.numbers },
        action: input.action,
        status: 'dismissed',
        createdAt: now,
        updatedAt: now,
        acceptedAt: null,
        resolvedAt: null,
        dismissedAt: now,
        evidence: null,
        windowMinutes,
        afterMinutes,
        history: [{
          at: now,
          actor,
          action: 'dismissed',
          statusFrom: null,
          statusTo: 'dismissed',
          reason: null,
          measurementId: null,
          detail: null,
        }],
        regressions: [],
        regressed: false,
        regressionCount: 0,
        regressedAt: null,
        regressedReason: null,
        reopenedAt: null,
        reopenReason: null,
        reopenMeasurementId: null,
        lastRegression: null,
      }
      state.tasks.push(task)
      while (state.tasks.length > TASK_MAX_STORED) state.tasks.shift()
      await this.persist(state)
      return { ok: true, task }
    })
  }

  async resolve(
    recommendationId: string,
    access: OwnerAccess | undefined,
    evidenceInput: { commit?: string; sha?: string; description?: string; recordedAt?: string },
    nowMs: number = Date.now(),
  ): Promise<TaskMutationResult> {
    await this.init()
    return withLock(this.lockDir, 'observability-tasks', async () => {
      const state = await this.load()
      const task = this.accessibleForRecommendation(state.tasks, recommendationId, access)
      if (!task) return { ok: false, code: 'TASK_NOT_FOUND' }
      if (task.status === 'resolved') return { ok: true, task }
      if (task.status === 'dismissed') return { ok: false, code: 'TASK_NOT_ACTIVE' }
      const now = new Date(nowMs).toISOString()
      const parsedEvidenceAt = evidenceInput.recordedAt ? Date.parse(evidenceInput.recordedAt) : Number.NaN
      const evidenceAt = Number.isFinite(parsedEvidenceAt) ? new Date(parsedEvidenceAt).toISOString() : now
      const previous = task.status
      task.status = 'resolved'
      task.updatedAt = now
      task.resolvedAt = evidenceAt
      task.evidence = {
        ...(evidenceInput.commit ? { commit: evidenceInput.commit } : {}),
        ...(evidenceInput.sha ? { sha: evidenceInput.sha } : {}),
        ...(evidenceInput.description ? { description: evidenceInput.description } : {}),
        recordedAt: evidenceAt,
      }
      const evidenceDetail = [
        evidenceInput.commit ? `commit=${evidenceInput.commit}` : null,
        evidenceInput.sha ? `sha=${evidenceInput.sha}` : null,
        evidenceInput.description ? evidenceInput.description : null,
      ].filter((part): part is string => Boolean(part)).join(' ')
      task.history.push({
        at: now,
        actor: actorForAccess(access),
        action: 'resolved',
        statusFrom: previous,
        statusTo: 'resolved',
        reason: null,
        measurementId: null,
        detail: evidenceDetail || null,
      })
      await this.persist(state)
      return { ok: true, task }
    })
  }

  async reopenResolved(
    taskId: string,
    regressionInput: TaskRegressionInput,
    nowMs: number = Date.now(),
  ): Promise<TaskMutationResult> {
    await this.init()
    return withLock(this.lockDir, 'observability-tasks', async () => {
      const state = await this.load()
      const task = state.tasks.find((entry) => entry.id === taskId)
      if (!task) return { ok: false, code: 'TASK_NOT_FOUND' }
      if (task.status !== 'resolved') return { ok: false, code: 'TASK_NOT_ACTIVE' }
      const now = new Date(nowMs).toISOString()
      const regression: TaskRegression = {
        at: now,
        actor: 'system:effect-watch',
        reason: 'REGRESSED',
        measurementId: regressionInput.measurementId,
        link: regressionInput.link,
        windowLabel: regressionInput.windowLabel,
        windowStatus: regressionInput.windowStatus,
        calls: regressionInput.calls,
        errors: regressionInput.errors,
        originalCount: regressionInput.originalCount,
        patternErrors: regressionInput.patternErrors,
        patternRecurrence: regressionInput.patternRecurrence,
        detail: regressionInput.detail,
      }
      task.status = 'open'
      task.updatedAt = now
      task.regressed = true
      task.regressionCount += 1
      task.regressedAt = now
      task.regressedReason = 'REGRESSED'
      task.reopenedAt = now
      task.reopenReason = 'REGRESSED'
      task.reopenMeasurementId = regression.measurementId
      task.lastRegression = regression
      task.regressions.push(regression)
      task.history.push({
        at: now,
        actor: regression.actor,
        action: 'regressed',
        statusFrom: 'resolved',
        statusTo: 'open',
        reason: 'REGRESSED',
        measurementId: regression.measurementId,
        detail: regression.detail,
      })
      await this.persist(state)
      return { ok: true, task }
    })
  }
}
