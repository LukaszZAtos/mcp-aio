/**
 * R522: owner-scoped tasks created from tool recommendations, with an
 * evidence-gated resolve step. A task cannot be resolved without a non-empty
 * commit, SHA or description. An operator sees every owner; a token sees only
 * its own tasks. Nothing is mixed with TraceStore or the feedback store.
 */
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import {
  appendTaskArchive,
  normalizeTaskArchiveLimits,
  TASK_ARCHIVE_DIR_NAME,
  TaskArchiveIntegrityError,
  verifyTaskArchive,
  type TaskArchiveLimits,
  type TaskArchiveRotationEvent,
  type TaskArchiveTrustOptions,
} from '../lib/task-archive.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'
import { canAccessOwner, type OwnerAccess } from './access.js'
import { TASK_SLA_TARGET_MINUTES, taskQueueSla, type TaskSla } from '../lib/task-trend.js'
import { resolveSlaRoute, type SlaRouteMap, type SlaRouteResolution } from '../lib/sla-routing.js'

import { TASK_MAX_AGE_DAYS, TASK_MAX_AGE_MS, TASK_MAX_STORED } from './observability-task-constants.js'
export { TASK_MAX_AGE_DAYS, TASK_MAX_AGE_MS, TASK_MAX_STORED }

export const TASK_STATUSES = ['open', 'accepted', 'resolved', 'verified', 'dismissed'] as const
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
  numbers: Record<string, number | string | boolean | null> | null
  link: string | null
}

export const REGRESSION_TRIGGER_VALUES = ['error_rate', 'pattern_recurrence', 'p95_latency'] as const
export type RegressionTrigger = (typeof REGRESSION_TRIGGER_VALUES)[number]

export interface TaskSurfacePin {
  toolDescriptionsDigest: string
  skillsDigest: string
  toolCount: number
  skillCount: number
  capturedAt: string
}

export interface TaskRegression {
  at: string
  actor: string
  reason: 'REGRESSED'
  fromStatus: 'resolved' | 'verified'
  measurementId: string
  link: string
  trigger: RegressionTrigger
  triggers: RegressionTrigger[]
  surfacePin?: TaskSurfacePin | null
  surfaceChangedSinceAccept?: boolean | null
  windowLabel: string | null
  windowStatus: string | null
  calls: number
  errors: number
  originalCount: number | null
  patternErrors: number | null
  patternRecurrence: boolean
  p95Ms: number | null
  baselineP95Ms: number | null
  p95Regression: boolean
  detail: string
}

export type TaskRegressionInput = Omit<TaskRegression, 'at' | 'actor' | 'reason' | 'fromStatus' | 'surfacePin' | 'surfaceChangedSinceAccept'> & {
  reason?: 'REGRESSED'
  fromStatus?: 'resolved' | 'verified'
  surfacePin?: TaskSurfacePin | null
  surfaceChangedSinceAccept?: boolean | null
}

export interface TaskVerification {
  at: string
  actor: string
  action: 'verified'
  measurementId: string
  link: string
  windowLabel: '4x'
  windowStatus: string
  calls: number
  errors: number
  baselineCalls: number
  baselineErrors: number
  baselineErrorRate: number
  errorRate: number
  reductionPct: number
  detail: string
}

export type TaskVerificationInput = Omit<TaskVerification, 'at' | 'actor' | 'action'>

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
  regressedFrom: 'resolved' | 'verified' | null
  lastRegression: TaskRegression | null
  verified: boolean
  verifiedAt: string | null
  verifyMeasurementId: string | null
  lastVerification: TaskVerification | null
  assignee: string | null
  team: string | null
  onCall: string | null
  acknowledged: boolean
  acknowledgedAt: string | null
  snoozedUntil: string | null
  slaBreachedAt: string | null
  escalationLevel: 0 | 1 | 2
  escalationTarget: string | null
  secondLevelTarget: string | null
  secondEscalatedAt: string | null
  lastReminderAt: string | null
  acceptedSurfacePin: TaskSurfacePin | null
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
  surfacePin?: TaskSurfacePin | null
}

export type TaskMutationResult =
  | { ok: true; task: ObservabilityTask; created?: boolean }
  | { ok: false; code: 'TASK_NOT_FOUND' | 'TASK_ALREADY_RESOLVED' | 'TASK_NOT_ACTIVE' }

export interface TaskQueueInput {
  assignee?: string | null
  team?: string | null
  onCall?: string | null
  acknowledge?: boolean
  snoozeMinutes?: number | null
}

export type TaskEvidenceValidation =
  | { ok: true; evidence: { commit?: string; sha?: string; description?: string; recordedAt?: string } }
  | { ok: false; code: 'EVIDENCE_REQUIRED' | 'EVIDENCE_INVALID'; message: string }

interface TaskState {
  version: 1
  tasks: ObservabilityTask[]
  trimmedStart?: boolean
  trimmedAt?: string | null
}

/** R535: task retention by age and count; retained tasks keep every stored field. */
export function pruneObservabilityTasks(
  tasks: readonly ObservabilityTask[],
  nowMs: number,
  options: { maxEntries?: number; maxAgeMs?: number } = {},
): { kept: ObservabilityTask[]; dropped: number; droppedTasks: ObservabilityTask[]; trimmed: boolean; oldestAt: string | null; newestAt: string | null } {
  const maxEntries = Math.max(1, Math.trunc(options.maxEntries ?? TASK_MAX_STORED))
  const maxAgeMs = Math.max(1, Math.trunc(options.maxAgeMs ?? TASK_MAX_AGE_MS))
  const timestampOf = (task: ObservabilityTask): number => {
    const updated = Date.parse(task.updatedAt)
    if (Number.isFinite(updated)) return updated
    const created = Date.parse(task.createdAt)
    return Number.isFinite(created) ? created : Number.NaN
  }
  const keptIndexes: number[] = []
  const times: number[] = []
  tasks.forEach((task, index) => {
    const ts = timestampOf(task)
    if (Number.isFinite(ts) && nowMs - ts > maxAgeMs) return
    keptIndexes.push(index)
    times.push(Number.isFinite(ts) ? ts : 0)
  })
  let selected = keptIndexes.map((index, i) => ({ index, time: times[i]! }))
  if (selected.length > maxEntries) {
    selected = [...selected].sort((a, b) => b.time - a.time || b.index - a.index).slice(0, maxEntries)
    selected.sort((a, b) => a.index - b.index)
  }
  const keptIndexSet = new Set(selected.map((item) => item.index))
  const kept = selected.map((item) => tasks[item.index]!)
  const droppedTasks = tasks.filter((_, index) => !keptIndexSet.has(index))
  const keptTimes = kept.map(timestampOf).filter((value) => Number.isFinite(value)) as number[]
  const oldestAt = keptTimes.length > 0 ? new Date(Math.min(...keptTimes)).toISOString() : null
  const newestAt = keptTimes.length > 0 ? new Date(Math.max(...keptTimes)).toISOString() : null
  return { kept, dropped: tasks.length - kept.length, droppedTasks, trimmed: kept.length !== tasks.length, oldestAt, newestAt }
}

function validStatus(value: unknown): value is ObservabilityTaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value)
}

/** Normalize every stored timestamp to UTC ISO; reject unparseable values. */
function isoOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function createdMs(task: ObservabilityTask): number {
  const ms = Date.parse(task.createdAt)
  return Number.isFinite(ms) ? ms : 0
}

function compareCreatedDesc(a: ObservabilityTask, b: ObservabilityTask): number {
  return createdMs(b) - createdMs(a) || b.id.localeCompare(a.id)
}

function sanitizeEvidence(raw: unknown): ObservabilityTaskEvidence | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const evidence: ObservabilityTaskEvidence = {
    recordedAt: isoOrNull(row.recordedAt) ?? new Date().toISOString(),
  }
  if (typeof row.commit === 'string' && row.commit.trim()) evidence.commit = row.commit.trim().slice(0, 200)
  if (typeof row.sha === 'string' && row.sha.trim()) evidence.sha = row.sha.trim().slice(0, 200)
  if (typeof row.description === 'string' && row.description.trim()) evidence.description = row.description.trim().slice(0, 2000)
  return evidence.commit || evidence.sha || evidence.description ? evidence : null
}

function sanitizeNumbers(raw: unknown): Record<string, number | string | boolean | null> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const numbers: Record<string, number | string | boolean | null> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' || value === null) numbers[key] = value
  }
  return Object.keys(numbers).length > 0 ? numbers : null
}

function sanitizeHistory(raw: unknown): TaskHistoryEntry[] {
  if (!Array.isArray(raw)) return []
  const entries: TaskHistoryEntry[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    const at = isoOrNull(row.at)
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
      numbers: sanitizeNumbers(row.numbers),
      link: typeof row.link === 'string' ? row.link : null,
    })
  }
  return entries
}

function sanitizeRegression(raw: unknown): TaskRegression | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const at = isoOrNull(row.at)
  const measurementId = typeof row.measurementId === 'string' ? row.measurementId : null
  if (!at || !measurementId) return null
  return {
    at,
    actor: typeof row.actor === 'string' ? row.actor : 'system:effect-watch',
    reason: 'REGRESSED',
    fromStatus: row.fromStatus === 'verified' ? 'verified' : 'resolved',
    measurementId,
    link: typeof row.link === 'string' ? row.link : '',
    trigger: triggerValue(row.trigger) ?? (row.patternRecurrence === true ? 'pattern_recurrence' : row.p95Regression === true ? 'p95_latency' : 'error_rate'),
    triggers: Array.isArray(row.triggers)
      ? row.triggers.map(triggerValue).filter((value): value is RegressionTrigger => value !== null)
      : [triggerValue(row.trigger) ?? (row.patternRecurrence === true ? 'pattern_recurrence' : row.p95Regression === true ? 'p95_latency' : 'error_rate')],
    surfacePin: sanitizeSurfacePin(row.surfacePin),
    surfaceChangedSinceAccept: typeof row.surfaceChangedSinceAccept === 'boolean' ? row.surfaceChangedSinceAccept : null,
    windowLabel: typeof row.windowLabel === 'string' ? row.windowLabel : null,
    windowStatus: typeof row.windowStatus === 'string' ? row.windowStatus : null,
    calls: typeof row.calls === 'number' && Number.isFinite(row.calls) ? row.calls : 0,
    errors: typeof row.errors === 'number' && Number.isFinite(row.errors) ? row.errors : 0,
    originalCount: typeof row.originalCount === 'number' && Number.isFinite(row.originalCount) ? row.originalCount : null,
    patternErrors: typeof row.patternErrors === 'number' && Number.isFinite(row.patternErrors) ? row.patternErrors : null,
    patternRecurrence: row.patternRecurrence === true,
    p95Ms: typeof row.p95Ms === 'number' && Number.isFinite(row.p95Ms) ? row.p95Ms : null,
    baselineP95Ms: typeof row.baselineP95Ms === 'number' && Number.isFinite(row.baselineP95Ms) ? row.baselineP95Ms : null,
    p95Regression: row.p95Regression === true,
    detail: typeof row.detail === 'string' ? row.detail : '',
  }
}

function sanitizeVerification(raw: unknown): TaskVerification | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const at = isoOrNull(row.at)
  const measurementId = typeof row.measurementId === 'string' ? row.measurementId : null
  if (!at || !measurementId) return null
  return {
    at,
    actor: typeof row.actor === 'string' ? row.actor : 'system:effect-watch',
    action: 'verified',
    measurementId,
    link: typeof row.link === 'string' ? row.link : '',
    windowLabel: '4x',
    windowStatus: typeof row.windowStatus === 'string' ? row.windowStatus : 'IMPROVED',
    calls: typeof row.calls === 'number' && Number.isFinite(row.calls) ? row.calls : 0,
    errors: typeof row.errors === 'number' && Number.isFinite(row.errors) ? row.errors : 0,
    baselineCalls: typeof row.baselineCalls === 'number' && Number.isFinite(row.baselineCalls) ? row.baselineCalls : 0,
    baselineErrors: typeof row.baselineErrors === 'number' && Number.isFinite(row.baselineErrors) ? row.baselineErrors : 0,
    baselineErrorRate: typeof row.baselineErrorRate === 'number' && Number.isFinite(row.baselineErrorRate) ? row.baselineErrorRate : 0,
    errorRate: typeof row.errorRate === 'number' && Number.isFinite(row.errorRate) ? row.errorRate : 0,
    reductionPct: typeof row.reductionPct === 'number' && Number.isFinite(row.reductionPct) ? row.reductionPct : 0,
    detail: typeof row.detail === 'string' ? row.detail : '',
  }
}

function triggerValue(value: unknown): RegressionTrigger | null {
  return typeof value === 'string' && (REGRESSION_TRIGGER_VALUES as readonly string[]).includes(value)
    ? (value as RegressionTrigger)
    : null
}

function sanitizeSurfacePin(raw: unknown): TaskSurfacePin | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  if (typeof row.toolDescriptionsDigest !== 'string' || !row.toolDescriptionsDigest) return null
  return {
    toolDescriptionsDigest: row.toolDescriptionsDigest.slice(0, 128),
    skillsDigest: typeof row.skillsDigest === 'string' ? row.skillsDigest.slice(0, 128) : '',
    toolCount: typeof row.toolCount === 'number' && Number.isFinite(row.toolCount) ? row.toolCount : 0,
    skillCount: typeof row.skillCount === 'number' && Number.isFinite(row.skillCount) ? row.skillCount : 0,
    capturedAt: isoOrNull(row.capturedAt) ?? new Date().toISOString(),
  }
}

function sanitizeTask(raw: unknown): ObservabilityTask | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const id = typeof row.id === 'string' && row.id ? row.id : null
  const recommendationId = typeof row.recommendationId === 'string' && row.recommendationId ? row.recommendationId : null
  const status = validStatus(row.status) ? row.status : null
  const createdAt = isoOrNull(row.createdAt)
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
  const lastVerification = sanitizeVerification(row.lastVerification)
  const verified = row.verified === true || status === 'verified'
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
    updatedAt: isoOrNull(row.updatedAt) ?? createdAt,
    acceptedAt: isoOrNull(row.acceptedAt),
    resolvedAt: isoOrNull(row.resolvedAt),
    dismissedAt: isoOrNull(row.dismissedAt),
    evidence: sanitizeEvidence(row.evidence),
    windowMinutes: typeof row.windowMinutes === 'number' && Number.isFinite(row.windowMinutes) ? Math.max(1, Math.min(1440, Math.round(row.windowMinutes))) : 60,
    afterMinutes: typeof row.afterMinutes === 'number' && Number.isFinite(row.afterMinutes) ? Math.max(1, Math.min(1440, Math.round(row.afterMinutes))) : 60,
    history,
    regressions,
    regressed,
    regressionCount,
    regressedAt: isoOrNull(row.regressedAt) ?? lastRegression?.at ?? null,
    regressedReason: regressed ? 'REGRESSED' : null,
    reopenedAt: isoOrNull(row.reopenedAt) ?? lastRegression?.at ?? null,
    reopenReason: regressed ? 'REGRESSED' : null,
    reopenMeasurementId: typeof row.reopenMeasurementId === 'string' ? row.reopenMeasurementId : lastRegression?.measurementId ?? null,
    regressedFrom: row.regressedFrom === 'verified' || row.regressedFrom === 'resolved'
      ? row.regressedFrom
      : lastRegression?.fromStatus ?? null,
    lastRegression,
    verified,
    verifiedAt: isoOrNull(row.verifiedAt) ?? lastVerification?.at ?? null,
    verifyMeasurementId: typeof row.verifyMeasurementId === 'string' ? row.verifyMeasurementId : lastVerification?.measurementId ?? null,
    lastVerification,
    assignee: cleanTaskOwnerField(row.assignee),
    team: cleanTaskOwnerField(row.team),
    onCall: cleanTaskOwnerField(row.onCall),
    acknowledged: row.acknowledged === true,
    acknowledgedAt: isoOrNull(row.acknowledgedAt),
    snoozedUntil: isoOrNull(row.snoozedUntil),
    slaBreachedAt: isoOrNull(row.slaBreachedAt),
    escalationLevel: row.escalationLevel === 2 ? 2 : row.escalationLevel === 1 || isoOrNull(row.slaBreachedAt) ? 1 : 0,
    escalationTarget: cleanTaskOwnerField(row.escalationTarget),
    secondLevelTarget: cleanTaskOwnerField(row.secondLevelTarget),
    secondEscalatedAt: isoOrNull(row.secondEscalatedAt),
    lastReminderAt: isoOrNull(row.lastReminderAt),
    acceptedSurfacePin: sanitizeSurfacePin(row.acceptedSurfacePin),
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

function cleanTaskOwnerField(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const next = redactText(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80)
  return next || null
}

export interface SlaEscalationInfo extends SlaRouteResolution {
  level: 1 | 2
  target: string
}

export interface SlaWatchChange {
  action: 'sla_breached' | 'snooze_reminded' | 'escalated_level2'
  task: ObservabilityTask
  sla: TaskSla | null
  escalation?: SlaEscalationInfo
}

export interface TaskArchiveOptions extends Partial<TaskArchiveLimits>, TaskArchiveTrustOptions {
  /** R537: called for every archive segment split or oldest-file rotation. */
  onRotate?: (event: TaskArchiveRotationEvent) => void | Promise<void>
}

export class ObservabilityTaskStore {
  private readonly archiveLimits: TaskArchiveLimits
  private readonly archiveTrust: TaskArchiveTrustOptions
  private readonly onArchiveRotate?: (event: TaskArchiveRotationEvent) => void | Promise<void>

  constructor(readonly filePath: string, options: TaskArchiveOptions = {}) {
    this.archiveLimits = normalizeTaskArchiveLimits(options)
    this.archiveTrust = {
      ...(options.signingKeyFile ? { signingKeyFile: options.signingKeyFile } : {}),
      ...(options.anchorFile ? { anchorFile: options.anchorFile } : {}),
      ...(options.expectedPublicKeyPem ? { expectedPublicKeyPem: options.expectedPublicKeyPem } : {}),
      ...(options.expectedKeyId ? { expectedKeyId: options.expectedKeyId } : {}),
      ...(options.allowEmbeddedKey ? { allowEmbeddedKey: true } : {}),
    }
    this.onArchiveRotate = options.onRotate
  }

  /** R537: configured archive size/file limits after normalization. */
  get archivePolicy(): TaskArchiveLimits {
    return { ...this.archiveLimits }
  }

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
      const parsed = JSON.parse(raw) as { tasks?: unknown; trimmedStart?: unknown; trimmedAt?: unknown }
      const tasks = Array.isArray(parsed?.tasks)
        ? parsed.tasks.map(sanitizeTask).filter((task): task is ObservabilityTask => task !== null)
        : []
      // R536: never drop tasks during a read; retention runs under the write lock
      // so dropped entries can be archived before the state file shrinks.
      const priorTrimmed = parsed.trimmedStart === true
      return {
        version: 1,
        tasks,
        ...(priorTrimmed ? { trimmedStart: true } : {}),
        ...(typeof parsed.trimmedAt === 'string' ? { trimmedAt: parsed.trimmedAt } : {}),
      }
    } catch {
      return { version: 1, tasks: [] }
    }
  }

  private archiveDir(): string {
    return join(dirname(this.filePath), TASK_ARCHIVE_DIR_NAME)
  }

  private archivePathFor(nowMs: number): string {
    const date = new Date(nowMs).toISOString().slice(0, 10)
    return join(this.archiveDir(), `${date}.jsonl.gz`)
  }

  /** R536/R537: append dropped task objects to a dated JSONL archive and rotate it. */
  private async archiveDroppedTasks(
    dropped: readonly ObservabilityTask[],
    nowMs: number,
  ): Promise<{ archiveFile: string | null; events: TaskArchiveRotationEvent[] }> {
    if (dropped.length === 0) return { archiveFile: null, events: [] }
    const result = await appendTaskArchive(
      this.archiveDir(),
      TASK_ARCHIVE_DIR_NAME,
      dropped,
      nowMs,
      this.archiveLimits,
      new Date(nowMs).toISOString(),
      this.archiveTrust,
    )
    for (const event of result.events) {
      try {
        await this.onArchiveRotate?.(event)
      } catch {
        // The archive rotation already happened; an audit sink failure must not undo it.
      }
    }
    return { archiveFile: result.newestFile, events: result.events }
  }

  private async persist(state: TaskState, nowMs: number = Date.now()): Promise<void> {
    const pruned = pruneObservabilityTasks(state.tasks, nowMs)
    if (pruned.droppedTasks.length > 0) await this.archiveDroppedTasks(pruned.droppedTasks, nowMs)
    const nextState: TaskState = {
      version: 1,
      tasks: pruned.kept,
      ...(state.trimmedStart === true || pruned.trimmed ? { trimmedStart: true } : {}),
      ...(pruned.trimmed ? { trimmedAt: new Date(nowMs).toISOString() } : state.trimmedAt ? { trimmedAt: state.trimmedAt } : {}),
    }
    state.tasks = nextState.tasks
    state.trimmedStart = nextState.trimmedStart
    state.trimmedAt = nextState.trimmedAt
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(nextState)}\n`, { mode: 0o600 })
  }

  /** R535/R536: explicit retention pass; archives dropped tasks before persisting. */
  async prune(
    nowMs: number = Date.now(),
    options: { dryRun?: boolean } = {},
  ): Promise<{
    dropped: number
    trimmed: boolean
    archived: number
    archiveFile: string | null
    archiveRotations: TaskArchiveRotationEvent[]
    archiveIntegrity: { ok: boolean; manifestPresent: boolean; manifestHash: string | null; signed: boolean; keyId: string | null }
  }> {
    await this.init()
    return withLock(this.lockDir, 'observability-tasks', async () => {
      const integrity = await verifyTaskArchive(this.archiveDir(), this.archiveTrust)
      if (integrity.manifestPresent && !integrity.ok) {
        throw new TaskArchiveIntegrityError(integrity.issues)
      }
      const archiveIntegrity = {
        ok: integrity.ok,
        manifestPresent: integrity.manifestPresent,
        manifestHash: integrity.manifestHash,
        signed: integrity.signed,
        keyId: integrity.keyId,
      }
      const state = await this.load()
      const pruned = pruneObservabilityTasks(state.tasks, nowMs)
      const persistedTrim = state.trimmedStart === true
      if (!pruned.trimmed && !persistedTrim) {
        return { dropped: 0, trimmed: false, archived: 0, archiveFile: null, archiveRotations: [], archiveIntegrity }
      }
      if (options.dryRun) {
        return {
          dropped: pruned.dropped,
          trimmed: pruned.trimmed,
          archived: pruned.droppedTasks.length,
          archiveFile: pruned.droppedTasks.length > 0 ? this.archivePathFor(nowMs) : null,
          archiveRotations: [],
          archiveIntegrity,
        }
      }
      const archived = pruned.droppedTasks.length > 0
        ? await this.archiveDroppedTasks(pruned.droppedTasks, nowMs)
        : { archiveFile: null, events: [] }
      state.tasks = pruned.kept
      state.trimmedStart = true
      state.trimmedAt = state.trimmedAt ?? new Date(nowMs).toISOString()
      await this.persist(state, nowMs)
      return {
        dropped: pruned.dropped,
        trimmed: pruned.trimmed,
        archived: pruned.droppedTasks.length,
        archiveFile: archived.archiveFile,
        archiveRotations: archived.events,
        archiveIntegrity,
      }
    })
  }

  /** R537: merge archived task objects back into the active store under the write lock. */
  async restoreArchived(
    candidates: readonly unknown[],
    options: { dryRun?: boolean; refreshUpdatedAt?: boolean; nowMs?: number } = {},
  ): Promise<{
    dryRun: boolean
    restored: number
    skippedExisting: number
    skippedInvalid: number
    restoredIds: string[]
    trimmedStart: boolean
  }> {
    await this.init()
    return withLock(this.lockDir, 'observability-tasks', async () => {
      const state = await this.load()
      const existingIds = new Set(state.tasks.map((task) => task.id))
      const nowIso = new Date(options.nowMs ?? Date.now()).toISOString()
      const restoredIds: string[] = []
      let skippedExisting = 0
      let skippedInvalid = 0
      for (const candidate of candidates) {
        const task = sanitizeTask(candidate)
        if (!task) {
          skippedInvalid += 1
          continue
        }
        if (existingIds.has(task.id)) {
          skippedExisting += 1
          continue
        }
        existingIds.add(task.id)
        const nextTask = options.refreshUpdatedAt ? { ...task, updatedAt: nowIso } : task
        state.tasks = [...state.tasks, nextTask]
        restoredIds.push(task.id)
      }
      const dryRun = options.dryRun === true
      if (!dryRun && restoredIds.length > 0) {
        const nextState: TaskState = {
          version: 1,
          tasks: state.tasks,
          ...(state.trimmedStart === true ? { trimmedStart: true } : {}),
          ...(state.trimmedAt ? { trimmedAt: state.trimmedAt } : {}),
        }
        await ensureDir(dirname(this.filePath))
        await writeFileAtomic(this.filePath, `${JSON.stringify(nextState)}\n`, { mode: 0o600 })
      }
      return {
        dryRun,
        restored: restoredIds.length,
        skippedExisting,
        skippedInvalid,
        restoredIds,
        trimmedStart: state.trimmedStart === true,
      }
    })
  }

  async list(access?: OwnerAccess): Promise<ObservabilityTask[]> {
    const state = await this.load()
    return state.tasks
      .filter((task) => canAccessOwner(task.ownerTokenId, access))
      .sort(compareCreatedDesc)
  }

  private accessibleForRecommendation(
    tasks: readonly ObservabilityTask[],
    recommendationId: string,
    access?: OwnerAccess,
  ): ObservabilityTask | null {
    const matching = tasks
      .filter((task) => task.recommendationId === recommendationId && canAccessOwner(task.ownerTokenId, access))
      .sort(compareCreatedDesc)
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
          numbers: null,
          link: null,
        }],
        regressions: [],
        regressed: false,
        regressionCount: 0,
        regressedAt: null,
        regressedReason: null,
        reopenedAt: null,
        reopenReason: null,
        reopenMeasurementId: null,
        regressedFrom: null,
        lastRegression: null,
        verified: false,
        verifiedAt: null,
        verifyMeasurementId: null,
        lastVerification: null,
        assignee: null,
        team: null,
        onCall: null,
        acknowledged: false,
        acknowledgedAt: null,
        snoozedUntil: null,
        slaBreachedAt: null,
        escalationLevel: 0,
        escalationTarget: null,
        secondLevelTarget: null,
        secondEscalatedAt: null,
        lastReminderAt: null,
        acceptedSurfacePin: input.surfacePin ?? null,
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
        if (existing.status === 'resolved' || existing.status === 'verified') return { ok: false, code: 'TASK_ALREADY_RESOLVED' }
        const previous = existing.status
        existing.status = 'dismissed'
        existing.updatedAt = now
        existing.dismissedAt = now
        existing.verified = false
        existing.history.push({
          at: now,
          actor,
          action: 'dismissed',
          statusFrom: previous,
          statusTo: 'dismissed',
          reason: null,
          measurementId: null,
          detail: null,
          numbers: null,
          link: null,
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
          numbers: null,
          link: null,
        }],
        regressions: [],
        regressed: false,
        regressionCount: 0,
        regressedAt: null,
        regressedReason: null,
        reopenedAt: null,
        reopenReason: null,
        reopenMeasurementId: null,
        regressedFrom: null,
        lastRegression: null,
        verified: false,
        verifiedAt: null,
        verifyMeasurementId: null,
        lastVerification: null,
        assignee: null,
        team: null,
        onCall: null,
        acknowledged: false,
        acknowledgedAt: null,
        snoozedUntil: null,
        slaBreachedAt: null,
        escalationLevel: 0,
        escalationTarget: null,
        secondLevelTarget: null,
        secondEscalatedAt: null,
        lastReminderAt: null,
        acceptedSurfacePin: input.surfacePin ?? null,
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
      if (task.status === 'resolved' || task.status === 'verified') return { ok: true, task }
      if (task.status === 'dismissed') return { ok: false, code: 'TASK_NOT_ACTIVE' }
      const now = new Date(nowMs).toISOString()
      const parsedEvidenceAt = evidenceInput.recordedAt ? Date.parse(evidenceInput.recordedAt) : Number.NaN
      const evidenceAt = Number.isFinite(parsedEvidenceAt) ? new Date(parsedEvidenceAt).toISOString() : now
      const previous = task.status
      task.status = 'resolved'
      task.updatedAt = now
      task.resolvedAt = evidenceAt
      task.verified = false
      task.verifiedAt = null
      task.verifyMeasurementId = null
      task.lastVerification = null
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
        numbers: null,
        link: null,
      })
      await this.persist(state)
      return { ok: true, task }
    })
  }

  async verifyResolved(
    taskId: string,
    verificationInput: TaskVerificationInput,
    nowMs: number = Date.now(),
  ): Promise<TaskMutationResult> {
    await this.init()
    return withLock(this.lockDir, 'observability-tasks', async () => {
      const state = await this.load()
      const task = state.tasks.find((entry) => entry.id === taskId)
      if (!task) return { ok: false, code: 'TASK_NOT_FOUND' }
      if (task.status !== 'resolved') return { ok: false, code: 'TASK_NOT_ACTIVE' }
      const now = new Date(nowMs).toISOString()
      const verification: TaskVerification = {
        at: now,
        actor: 'system:effect-watch',
        action: 'verified',
        measurementId: verificationInput.measurementId,
        link: verificationInput.link,
        windowLabel: '4x',
        windowStatus: verificationInput.windowStatus,
        calls: verificationInput.calls,
        errors: verificationInput.errors,
        baselineCalls: verificationInput.baselineCalls,
        baselineErrors: verificationInput.baselineErrors,
        baselineErrorRate: verificationInput.baselineErrorRate,
        errorRate: verificationInput.errorRate,
        reductionPct: verificationInput.reductionPct,
        detail: verificationInput.detail,
      }
      task.status = 'verified'
      task.updatedAt = now
      task.verified = true
      task.verifiedAt = now
      task.verifyMeasurementId = verification.measurementId
      task.lastVerification = verification
      task.history.push({
        at: now,
        actor: verification.actor,
        action: 'verified',
        statusFrom: 'resolved',
        statusTo: 'verified',
        reason: null,
        measurementId: verification.measurementId,
        detail: verification.detail,
        numbers: {
          windowLabel: verification.windowLabel,
          windowStatus: verification.windowStatus,
          calls: verification.calls,
          errors: verification.errors,
          baselineCalls: verification.baselineCalls,
          baselineErrors: verification.baselineErrors,
          baselineErrorRate: verification.baselineErrorRate,
          errorRate: verification.errorRate,
          reductionPct: verification.reductionPct,
        },
        link: verification.link,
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
      if (task.status !== 'resolved' && task.status !== 'verified') return { ok: false, code: 'TASK_NOT_ACTIVE' }
      const now = new Date(nowMs).toISOString()
      const previous = task.status
      const regression: TaskRegression = {
        at: now,
        actor: 'system:effect-watch',
        reason: 'REGRESSED',
        fromStatus: previous,
        measurementId: regressionInput.measurementId,
        link: regressionInput.link,
        windowLabel: regressionInput.windowLabel,
        windowStatus: regressionInput.windowStatus,
        calls: regressionInput.calls,
        errors: regressionInput.errors,
        originalCount: regressionInput.originalCount,
        patternErrors: regressionInput.patternErrors,
        patternRecurrence: regressionInput.patternRecurrence,
        p95Ms: regressionInput.p95Ms,
        baselineP95Ms: regressionInput.baselineP95Ms,
        p95Regression: regressionInput.p95Regression,
        trigger: regressionInput.trigger,
        triggers: regressionInput.triggers,
        surfacePin: regressionInput.surfacePin ?? null,
        surfaceChangedSinceAccept: regressionInput.surfaceChangedSinceAccept ?? null,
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
      task.regressedFrom = previous
      task.verified = false
      task.acknowledged = false
      task.acknowledgedAt = null
      task.snoozedUntil = null
      task.slaBreachedAt = null
      task.escalationLevel = 0
      task.escalationTarget = null
      task.secondLevelTarget = null
      task.secondEscalatedAt = null
      task.lastReminderAt = null
      task.lastRegression = regression
      task.regressions.push(regression)
      task.history.push({
        at: now,
        actor: regression.actor,
        action: 'regressed',
        statusFrom: previous,
        statusTo: 'open',
        reason: 'REGRESSED',
        measurementId: regression.measurementId,
        detail: regression.detail,
        numbers: {
          calls: regression.calls,
          errors: regression.errors,
          originalCount: regression.originalCount,
          patternErrors: regression.patternErrors,
          patternRecurrence: regression.patternRecurrence,
          p95Ms: regression.p95Ms,
          baselineP95Ms: regression.baselineP95Ms,
          p95Regression: regression.p95Regression,
          trigger: regression.trigger,
          triggers: regression.triggers.join(','),
          surfaceDigest: regression.surfacePin?.toolDescriptionsDigest ?? null,
          surfaceChanged: regression.surfaceChangedSinceAccept ?? null,
        },
        link: regression.link,
      })
      await this.persist(state)
      return { ok: true, task }
    })
  }

  async queueUpdate(
    taskId: string,
    access: OwnerAccess | undefined,
    input: TaskQueueInput,
    nowMs: number = Date.now(),
  ): Promise<TaskMutationResult> {
    await this.init()
    return withLock(this.lockDir, 'observability-tasks', async () => {
      const state = await this.load()
      const task = state.tasks.find((entry) => entry.id === taskId)
      if (!task || !canAccessOwner(task.ownerTokenId, access)) return { ok: false, code: 'TASK_NOT_FOUND' }
      if (task.status === 'dismissed') return { ok: false, code: 'TASK_NOT_ACTIVE' }
      const now = new Date(nowMs).toISOString()
      const actions: string[] = []
      const numbers: Record<string, number | string | boolean | null> = {}
      if (input.assignee !== undefined) {
        task.assignee = cleanTaskOwnerField(input.assignee)
        actions.push('assigned')
        numbers.assignee = task.assignee
      }
      if (input.team !== undefined) {
        task.team = cleanTaskOwnerField(input.team)
        actions.push('team_assigned')
        numbers.team = task.team
      }
      if (input.onCall !== undefined) {
        task.onCall = cleanTaskOwnerField(input.onCall)
        actions.push('oncall_assigned')
        numbers.onCall = task.onCall
      }
      if (input.acknowledge === true) {
        task.acknowledged = true
        task.acknowledgedAt = now
        actions.push('acknowledged')
      } else if (input.acknowledge === false) {
        task.acknowledged = false
        task.acknowledgedAt = null
        actions.push('unacknowledged')
      }
      if (input.snoozeMinutes !== undefined) {
        if (input.snoozeMinutes === null || input.snoozeMinutes <= 0) {
          task.snoozedUntil = null
          actions.push('unsnoozed')
        } else {
          const minutes = Math.max(1, Math.min(10080, Math.round(input.snoozeMinutes)))
          task.snoozedUntil = new Date(nowMs + minutes * 60_000).toISOString()
          actions.push('snoozed')
          numbers.snoozeMinutes = minutes
        }
        task.lastReminderAt = null
        numbers.snoozedUntil = task.snoozedUntil
      }
      if (actions.length === 0) return { ok: true, task }
      task.updatedAt = now
      task.history.push({
        at: now,
        actor: actorForAccess(access),
        action: actions.join('+'),
        statusFrom: task.status,
        statusTo: task.status,
        reason: null,
        measurementId: null,
        detail: actions.join(', '),
        numbers: Object.keys(numbers).length > 0 ? numbers : null,
        link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
      })
      await this.persist(state)
      return { ok: true, task }
    })
  }

  /**
   * R527/R528: periodic SLA watch across all owners. Emits one breach per
   * regression cycle, one reminder per expired snooze and one second-level
   * escalation after the configured delay. Routing follows team, then
   * on-call, then the default route.
   */
  async evaluateSla(
    nowMs: number = Date.now(),
    targetMinutes: number = TASK_SLA_TARGET_MINUTES,
    options: { routes?: SlaRouteMap; secondLevelMinutes?: number } = {},
  ): Promise<SlaWatchChange[]> {
    await this.init()
    return withLock(this.lockDir, 'observability-tasks', async () => {
      const state = await this.load()
      const now = new Date(nowMs).toISOString()
      const changes: SlaWatchChange[] = []
      const routes = options.routes ?? {}
      const secondLevelMs = Math.max(1, Math.min(1440, Math.round(options.secondLevelMinutes ?? 30))) * 60_000
      let dirty = false
      for (const task of state.tasks) {
        if (task.status !== 'open' || !task.regressed) continue
        const route = resolveSlaRoute(task, routes)
        const snoozedMs = task.snoozedUntil ? Date.parse(task.snoozedUntil) : Number.NaN
        const snoozeExpired = Number.isFinite(snoozedMs) && snoozedMs <= nowMs && task.lastReminderAt === null
        let reminded = false
        let breached = false
        if (snoozeExpired) {
          task.lastReminderAt = now
          task.updatedAt = now
          task.history.push({
            at: now,
            actor: 'system:sla-watch',
            action: 'reminded',
            statusFrom: task.status,
            statusTo: task.status,
            reason: 'SNOOZE_EXPIRED',
            measurementId: null,
            detail: 'Snooze expired; regression still open.',
            numbers: {
              snoozedUntil: task.snoozedUntil,
              assignee: task.assignee,
              team: task.team,
              onCall: task.onCall,
              escalationTarget: route.level1,
              secondLevelTarget: route.level2,
              routedBy: route.routedBy,
            },
            link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
          })
          reminded = true
          dirty = true
        }
        const sla = taskQueueSla(task, nowMs, targetMinutes)
        if (sla && sla.state === 'breached' && task.slaBreachedAt === null) {
          task.slaBreachedAt = now
          task.escalationLevel = 1
          task.escalationTarget = route.level1
          task.secondLevelTarget = route.level2
          task.updatedAt = now
          task.history.push({
            at: now,
            actor: 'system:sla-watch',
            action: 'sla_breached',
            statusFrom: task.status,
            statusTo: task.status,
            reason: 'SLA_BREACHED',
            measurementId: task.lastRegression?.measurementId ?? null,
            detail: `SLA breached after ${sla.ageMinutes} min (target ${sla.targetMinutes} min); routed to ${route.level1} (${route.routedBy}).`,
            numbers: {
              targetMinutes: sla.targetMinutes,
              ageMinutes: sla.ageMinutes,
              dueAt: sla.dueAt,
              assignee: task.assignee,
              team: task.team,
              onCall: task.onCall,
              escalationLevel: 1,
              escalationTarget: route.level1,
              secondLevelTarget: route.level2,
              routedBy: route.routedBy,
            },
            link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
          })
          breached = true
          dirty = true
          changes.push({
            action: 'sla_breached',
            task,
            sla,
            escalation: { ...route, level: 1, target: route.level1 },
          })
        } else if (
          task.slaBreachedAt !== null &&
          task.secondEscalatedAt === null &&
          sla &&
          sla.state === 'breached'
        ) {
          const breachedMs = Date.parse(task.slaBreachedAt)
          if (Number.isFinite(breachedMs) && nowMs - breachedMs >= secondLevelMs) {
            task.secondEscalatedAt = now
            task.escalationLevel = 2
            task.escalationTarget = route.level1
            task.secondLevelTarget = route.level2
            task.updatedAt = now
            task.history.push({
              at: now,
              actor: 'system:sla-watch',
              action: 'escalated_level2',
              statusFrom: task.status,
              statusTo: task.status,
              reason: 'SLA_BREACHED_SECOND_LEVEL',
              measurementId: task.lastRegression?.measurementId ?? null,
              detail: `Second-level escalation to ${route.level2} after ${Math.round(secondLevelMs / 60_000)} min past the SLA breach.`,
              numbers: {
                targetMinutes: sla.targetMinutes,
                ageMinutes: sla.ageMinutes,
                assignee: task.assignee,
                team: task.team,
                onCall: task.onCall,
                escalationLevel: 2,
                escalationTarget: route.level1,
                secondLevelTarget: route.level2,
                secondLevelMinutes: Math.round(secondLevelMs / 60_000),
                routedBy: route.routedBy,
              },
              link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
            })
            dirty = true
            changes.push({
              action: 'escalated_level2',
              task,
              sla,
              escalation: { ...route, level: 2, target: route.level2 },
            })
          }
        }
        if (reminded) changes.push({ action: 'snooze_reminded', task, sla })
      }
      if (dirty) await this.persist(state)
      return changes
    })
  }

}
