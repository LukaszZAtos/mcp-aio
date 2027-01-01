/**
 * R89: durable event log for the Events extension (SEP-3415,
 * `io.modelcontextprotocol/events`).
 *
 * One bounded JSON file under `$AGENT_ENV_HOME/events/` holds a monotonic
 * sequence and the recent events. Events are lightweight triage records: a
 * name, a timestamp, the owning token id, a short data object and a one-line
 * description. Free text is redacted and shortened before it reaches the
 * file. The buffer has a TTL and an entry cap, and writes are atomic under a
 * lock, so a crash never leaves half a record.
 */
import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { access, appendFile, readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'
import { eventsExtensionEnabled } from '../lib/server-identity.js'

export const EVENT_NAMES = [
  'feedback.created',
  'task.finished',
  'artifact.created',
  'artifact.deleted',
  'file.changed',
  'skill.promoted',
  // R223 (G4): optional operator alert types. They fire only for tokens with
  // a per-token budget or when an SLO alert changes severity.
  'budget.warning',
  'budget.exceeded',
  // R557: exhaustion forecast alert per scope, at most once per window.
  'budget.forecast_trend',
  'slo.warning',
  'slo.critical',
  // R402: out-of-band approval lifecycle for human-in-the-loop agents.
  'approval.requested',
  'approval.decided',
  'approval.expired',
  // R557: approval expiry notice before the deadline, once per entry.
  'approval.expiring',
  // Round 43: memory note changes, scoped by key namespace profile.
  'memory.changed',
  // R526: an automatic regression reopened a resolved or verified task.
  'observability.regression.opened',
  // R527: an open regressed task passed its SLA target or reached escalation.
  'observability.sla.breached',
  // R528: catalog diff, second-level SLA escalation and daily SLA digest.
  'skills.sync.diff',
  'observability.sla.escalated',
  'observability.sla.digest',
  // R529: sustained decline of recommendation effectiveness and osiris loop.
  'observability.effectiveness.decline',
  // R531: an accepted osiris_* task waits for verification past the stall threshold.
  'observability.osiris.task.stalled',
  // R536: operator-triggered retention prune (dry-run or applied) audit.
  'observability.retention.pruned',
  // R537: task archive segment split or oldest-file rotation.
  'observability.retention.archive.rotated',
  // R539: archive manifest signature/anchor integrity failure during prune/restore.
  'observability.retention.archive.integrity',
  // R540: signing key rotation and schedule configuration changes.
  'observability.retention.archive.key.rotated',
  'observability.retention.archive.resigned',
  'observability.retention.schedule.updated',
  'observability.retention.schedule.restored',
  'observability.retention.schedule.alarm',
  // R542: bulk schedule approval and saved retention audit filter views.
  'observability.retention.schedule.bulk_approved',
  'observability.retention.audit.view.saved',
  'observability.retention.audit.view.deleted',
  'observability.retention.audit.view.shared',
  // R544: alarm acknowledgement, dual approval, annotations and signed share links.
  'observability.retention.schedule.alarm.acked',
  'observability.retention.schedule.dual_approval_requested',
  'observability.retention.schedule.dual_approved',
  'observability.retention.schedule.dual_rejected',
  'observability.retention.audit.annotation.created',
  'observability.retention.audit.annotation.updated',
  'observability.retention.audit.annotation.deleted',
  'observability.retention.audit.view.link_created',
  'observability.task-archive.trust-store.auto_rotated',
  // R610: per-tool anomaly alerts and their resolution from the scheduler evaluator.
  'tool.alert',
  'tool.alert.resolved',
] as const

export type EventName = (typeof EVENT_NAMES)[number]

export const DEFAULT_EVENTS_TTL_MS = 24 * 3600_000
export const DEFAULT_EVENTS_MAX_ENTRIES = 500
export const DEFAULT_EVENTS_MAX_BYTES = 512 * 1024

export interface EventRecord {
  id: string
  seq: number
  name: EventName
  ts: string
  /** Token that owns the event; null marks a shared system event. */
  ownerId: string | null
  data: Record<string, unknown>
  description: string
}

export interface EventStoreOptions {
  ttlMs?: number
  maxEntries?: number
  maxBytes?: number
  now?: () => number
}

export interface EventAccess {
  ownerId?: string | null
  operator?: boolean
}

export interface EventRecordInput {
  name: EventName
  ownerId?: string | null
  data?: Record<string, unknown>
  ts?: string
}

export interface EventListQuery {
  access: EventAccess
  /** Match one event name (the type filter). */
  name?: EventName
  /** Keep events at or after this ISO timestamp (a `since` filter). */
  since?: string
  /** Opaque client cursor; null means "start from now" unless `since` is set. */
  cursor?: string | null
  limit?: number
  /** Optional filter on the event data, applied per name. */
  filter?: (event: EventRecord) => boolean
}

export interface EventStoreWarning {
  code: string
  message: string
}

export interface EventRetentionSummary {
  maxEntries: number
  maxBytes: number
  ttlMs: number
  retainedEvents: number
  retainedBytes: number
}

export interface EventDroppedSummary {
  events: number
  bytes: number
  reason: string | null
}

export interface EventGap {
  detected: boolean
  reason: string
  count: number
  bytes: number
  fromSeq?: number
  toSeq?: number
}

export interface EventListPage {
  events: EventRecord[]
  cursor: string
  hasMore: boolean
  truncated: boolean
  total: number
  /** Events removed by TTL/count/byte retention, cumulative in the store. */
  droppedEvents: number
  droppedBytes: number
  dropped: EventDroppedSummary
  /** True when the caller's cursor/since window is no longer fully retained. */
  gap: EventGap | null
  warning: string | null
  warnings: string[]
  retention: EventRetentionSummary
}

interface EventMetaFile {
  version: 1
  nextSeq: number
  droppedEvents: number
  droppedBytes: number
}

interface EventReadIssue {
  code: string
  message: string
  count: number
  bytes: number
}

interface LoadedEventLog {
  events: EventRecord[]
  nextSeq: number
  droppedEvents: number
  droppedBytes: number
  issues: EventReadIssue[]
  legacy: boolean
  rawEmpty: boolean
  rawEndsWithNewline: boolean
}

function isValidEventRecord(value: unknown): value is EventRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value as Partial<EventRecord>
  return typeof item.id === 'string' && typeof item.seq === 'number' && Number.isInteger(item.seq) && item.seq > 0 &&
    typeof item.name === 'string' && typeof item.ts === 'string' && typeof item.description === 'string' &&
    (item.ownerId === null || typeof item.ownerId === 'string') &&
    Boolean(item.data) && typeof item.data === 'object'
}

function eventLine(event: EventRecord): string {
  return `${JSON.stringify(event)}\n`
}

function eventLineBytes(event: EventRecord): number {
  return Buffer.byteLength(JSON.stringify(event), 'utf8') + 1
}

function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  return redactText(raw).replace(/\s+/g, ' ').trim().slice(0, 240)
}

export interface WatchSnapshot {
  exists: boolean
  sizeBytes: number
  sha256Prefix: string
}

interface EventLogFile {
  version: 1
  nextSeq: number
  events: EventRecord[]
}

interface WatchFile {
  version: 1
  watches: Record<string, WatchSnapshot>
}

function isEventLogFile(value: unknown): value is EventLogFile {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<EventLogFile>).events)
}

function isWatchFile(value: unknown): value is WatchFile {
  const watches = (value as Partial<WatchFile> | null)?.watches
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Boolean(watches) && typeof watches === 'object' && !Array.isArray(watches)
}

function envInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export function encodeEventCursor(seq: number): string {
  return Buffer.from(JSON.stringify({ v: 1, seq }), 'utf8').toString('base64url')
}

export function decodeEventCursor(raw: string): number | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Record<string, unknown>
    if (parsed.v === 1 && typeof parsed.seq === 'number' && Number.isInteger(parsed.seq) && parsed.seq >= 0) {
      return parsed.seq
    }
  } catch {
    // A malformed cursor is rejected by the caller.
  }
  return null
}

function shorten(value: string, max = 160): string {
  const clean = redactText(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return Array.from(clean).slice(0, max).join('')
}

/** Redact and bound event data. Events never carry free-form payloads. */
export function sanitizeEventData(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return shorten(value, 200)
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
  if (depth >= 2) return undefined
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeEventData(item, depth + 1)).filter((item) => item !== undefined)
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
      if (key === 'message' || key === 'intent' || key === 'content' || key === 'text' || key === 'secret' || key === 'token' || key === 'note' || key === 'value') continue
      const clean = sanitizeEventData(entry, depth + 1)
      if (clean !== undefined) out[key] = clean
    }
    return out
  }
  return undefined
}

/** Shared `arguments` filter for poll, stream and webhook subscriptions. */
export function eventArgumentsFilter(name: EventName, args: Record<string, unknown>): (event: EventRecord) => boolean {
  const str = (key: string): string | undefined => {
    const value = args[key]
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
  }
  const tool = str('tool')
  if (name === 'feedback.created') {
    const type = str('type')
    return (event) => (!type || event.data.feedbackType === type) && (!tool || event.data.tool === tool)
  }
  if (
    name === 'task.finished' ||
    name === 'approval.requested' ||
    name === 'approval.decided' ||
    name === 'approval.expired'
  ) {
    const status = str('status')
    return (event) => (!tool || event.data.tool === tool) && (!status || event.data.status === status)
  }
  if (name === 'artifact.created' || name === 'artifact.deleted') {
    return (event) => !tool || event.data.tool === tool
  }
  if (name === 'observability.regression.opened' || name === 'observability.sla.breached' || name === 'observability.sla.escalated') {
    const trigger = str('trigger')
    const taskId = str('taskId')
    return (event) => (!trigger || event.data.trigger === trigger) && (!taskId || event.data.taskId === taskId)
  }
  if (name === 'skills.sync.diff') {
    const sourceId = str('sourceId')
    const change = str('change')
    return (event) => {
      if (sourceId && event.data.sourceId !== sourceId) return false
      if (!change) return true
      if (change !== 'added' && change !== 'removed' && change !== 'changed') return false
      const count = event.data[change]
      return typeof count === 'number' && count > 0
    }
  }
  if (name === 'observability.sla.digest') {
    const date = str('date')
    const team = str('team')
    return (event) => {
      if (date && event.data.date !== date) return false
      if (!team) return true
      const groups = Array.isArray(event.data.groups) ? event.data.groups : []
      return groups.some((group) => group && typeof group === 'object' && (group as Record<string, unknown>).team === team)
    }
  }
  if (name === 'observability.effectiveness.decline') {
    const reason = str('reason')
    const date = str('date')
    return (event) => (!reason || event.data.reason === reason) && (!date || event.data.date === date)
  }
  if (name === 'observability.osiris.task.stalled') {
    const taskId = str('taskId')
    const status = str('status')
    const date = str('date')
    return (event) =>
      (!taskId || event.data.taskId === taskId) &&
      (!status || event.data.status === status) &&
      (!date || event.data.date === date)
  }
  if (name === 'memory.changed') {
    const profile = str('profile')
    const key = str('key')
    const action = str('action')
    return (event) =>
      (!profile || event.data.profile === profile) &&
      (!key || event.data.key === key) &&
      (!action || event.data.action === action)
  }
  if (name === 'budget.warning' || name === 'budget.exceeded') {
    const tokenRef = str('tokenRef')
    const period = str('period')
    return (event) =>
      (!tokenRef || event.data.tokenRef === tokenRef) && (!period || event.data.period === period)
  }
  if (name === 'slo.warning' || name === 'slo.critical') {
    const metric = str('metric')
    const code = str('code')
    const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])
    return (event) =>
      (!metric || list(event.data.metrics).includes(metric)) &&
      (!code || list(event.data.codes).includes(code))
  }
  if (name === 'tool.alert' || name === 'tool.alert.resolved') {
    const rule = str('rule')
    const severity = str('severity')
    return (event) =>
      (!tool || event.data.tool === tool) &&
      (!rule || event.data.rule === rule) &&
      (!severity || event.data.severity === severity)
  }
  return () => true
}

export function describeEvent(name: EventName, data: Record<string, unknown>): string {
  const text = (key: string): string => (typeof data[key] === 'string' ? shorten(data[key] as string, 80) : '')
  switch (name) {
    case 'feedback.created':
      return `New feedback report${text('feedbackId') ? ` ${text('feedbackId')}` : ''} of type ${text('feedbackType') || 'other'}${text('tool') ? ` about ${text('tool')}` : ''}.`
    case 'task.finished':
      return `Task${text('taskId') ? ` ${text('taskId')}` : ''}${text('tool') ? ` (${text('tool')})` : ''} finished with status ${text('status') || 'unknown'}.`
    case 'artifact.created':
      return `Artifact${text('artifactId') ? ` ${text('artifactId')}` : ''}${text('tool') ? ` from ${text('tool')}` : ''} was stored.`
    case 'artifact.deleted':
      return `Artifact${text('artifactId') ? ` ${text('artifactId')}` : ''} was deleted.`
    case 'file.changed':
      return `Watched file${text('path') ? ` ${text('path')}` : ''} was ${text('change') || 'changed'}.`
    case 'skill.promoted':
      return `Skill${text('slug') ? ` ${text('slug')}` : ''} was promoted.`
    case 'budget.warning':
      return `Token budget warning for ${text('tokenRef') || 'a token'} (${text('period') || 'day'}): ${text('state') || 'warning'} at ${typeof data.usedPct === 'number' ? data.usedPct : 0}%${text('detail') ? `; ${text('detail')}` : ''}.`
    case 'budget.exceeded':
      return `Token budget exceeded for ${text('tokenRef') || 'a token'} (${text('period') || 'day'})${text('detail') ? `: ${text('detail')}` : '.'}`
    case 'budget.forecast_trend':
      return `Budget forecast ${text('status') || 'warning'} for ${text('scope') || 'key'} (${text('limitKind') || 'limit'}): projected ${typeof data.projectedPct === 'number' ? Math.round(data.projectedPct) : 0}%${text('etaAt') ? `, ETA ${text('etaAt')}` : ''}.`
    case 'slo.warning':
    case 'slo.critical':
      return `SLO alert change (${name === 'slo.critical' ? 'critical' : 'warning'}): ${typeof data.changed === 'number' ? data.changed : 0} change(s)${text('detail') ? `; ${text('detail')}` : ''}.`
    case 'approval.requested':
      return `Out-of-band approval${text('approvalId') ? ` ${text('approvalId')}` : ''}${text('tool') ? ` for ${text('tool')}` : ''} is pending.`
    case 'approval.decided':
      return `Out-of-band approval${text('approvalId') ? ` ${text('approvalId')}` : ''}${text('tool') ? ` for ${text('tool')}` : ''} was ${text('status') || 'decided'}.`
    case 'approval.expired':
      return `Out-of-band approval${text('approvalId') ? ` ${text('approvalId')}` : ''}${text('tool') ? ` for ${text('tool')}` : ''} expired.`
    case 'approval.expiring':
      return `Approval for ${text('subjectKind') || 'tool'} ${text('subject') || text('tool') || 'unknown'} expires at ${text('expiresAt') || 'unknown'}.`
    case 'memory.changed':
      return `Memory note${text('key') ? ` ${text('key')}` : ''} in profile ${text('profile') || 'root'} was ${text('action') || 'changed'}.`
    case 'observability.regression.opened':
      return `Regression${text('taskId') ? ` ${text('taskId')}` : ''} reopened${text('subject') ? ` ${text('subject')}` : ''} (${text('trigger') || 'error_rate'}) in window ${text('windowLabel') || 'n/a'}: ${typeof data.errors === 'number' ? data.errors : 0}/${typeof data.calls === 'number' ? data.calls : 0} errors.`
    case 'observability.sla.breached':
      return `SLA breached for${text('taskId') ? ` task ${text('taskId')}` : ' regression'}${text('subject') ? ` (${text('subject')})` : ''} after ${typeof data.ageMinutes === 'number' ? data.ageMinutes : 0} min (target ${typeof data.targetMinutes === 'number' ? data.targetMinutes : 60} min)${text('onCall') ? `; on-call ${text('onCall')}` : text('team') ? `; team ${text('team')}` : ''}.`
    case 'skills.sync.diff':
      return `Skill sync diff for ${text('sourceId') || 'source'}: +${typeof data.added === 'number' ? data.added : 0} added, -${typeof data.removed === 'number' ? data.removed : 0} removed, ~${typeof data.changed === 'number' ? data.changed : 0} changed.`
    case 'observability.sla.escalated':
      return `Second-level SLA escalation for${text('taskId') ? ` task ${text('taskId')}` : ' regression'}${text('subject') ? ` (${text('subject')})` : ''} to ${text('target') || 'sla-lead'} after ${typeof data.secondLevelMinutes === 'number' ? data.secondLevelMinutes : 30} min.`
    case 'observability.sla.digest':
      return `Daily SLA digest for ${text('date') || 'today'}: ${typeof data.openRegressions === 'number' ? data.openRegressions : 0} open regression(s), ${typeof data.breached === 'number' ? data.breached : 0} breached, ${typeof data.secondLevel === 'number' ? data.secondLevel : 0} at second level.`
    case 'observability.effectiveness.decline':
      return `Recommendation effectiveness declined: ${typeof data.dropPct === 'number' ? data.dropPct : 0} pts (recent ${typeof data.recentEffectiveRatePct === 'number' ? data.recentEffectiveRatePct : 0}% vs previous ${typeof data.previousEffectiveRatePct === 'number' ? data.previousEffectiveRatePct : 0}%) for ${typeof data.consecutiveDecliningDays === 'number' ? data.consecutiveDecliningDays : 0} day(s) on ${text('date') || 'today'}.`
    case 'observability.retention.pruned':
      return `Retention prune (${data.dryRun === true ? 'dry-run' : 'applied'}) by ${text('actor') || 'operator'}: changed ${text('changedStates') || 'none'}, dropped ${typeof data.droppedEntries === 'number' ? data.droppedEntries : 0} chain entries, ${typeof data.droppedFiles === 'number' ? data.droppedFiles : 0} files, ${typeof data.droppedTasks === 'number' ? data.droppedTasks : 0} tasks.`
    case 'observability.retention.archive.integrity':
      return `Task archive integrity check failed (${text('codes') || 'TASK_ARCHIVE_MANIFEST_REPLACED'}): ${text('message') || 'manifest verification failed'}${text('trigger') ? ` [${text('trigger')}]` : ''}.`
    case 'observability.retention.archive.key.rotated':
      return `Task archive signing key rotated: ${text('previousKeyId') || 'none'} -> ${text('activeKeyId') || 'unknown'} (${typeof data.keyCount === 'number' ? data.keyCount : 0} key(s) in ring) by ${text('actor') || 'operator'}.`
    case 'observability.retention.archive.resigned':
      return `Task archive manifest re-signed by ${text('actor') || 'system'}: ${text('previousKeyId') || 'none'} -> ${text('activeKeyId') || 'unknown'}, hash ${text('manifestHashBefore') || 'none'} -> ${text('manifestHashAfter') || 'none'}, previous manifest kept as ${text('backupFile') || 'none'}.`
    case 'observability.retention.schedule.restored':
      return `Retention prune schedule restored by ${text('actor') || 'operator'} from audit event ${text('sourceEventId') || 'unknown'}: changed ${text('changed') || 'none'} (intervalMs ${typeof data.intervalMs === 'number' ? data.intervalMs : '?'}, orphanMaxAgeMs ${typeof data.orphanMaxAgeMs === 'number' ? data.orphanMaxAgeMs : '?'}, dryRun ${data.dryRun === true ? 'true' : 'false'}, enabled ${data.enabled === true ? 'true' : 'false'}).`
    case 'observability.retention.schedule.alarm':
      return `Retention prune schedule alarm level ${typeof data.level === 'number' ? data.level : 1} (${text('severity') || 'warn'}): ${text('codes') || 'RETENTION_SCHEDULE_ALARM'} (${text('reasons') || 'unknown'}), last status ${text('lastStatus') || 'never'}; delivered ${typeof data.deliveries === 'number' ? data.deliveries : 0} notification(s)${text('routes') ? ` via ${text('routes')}` : ''}${text('routeFailures') && text('routeFailures') !== 'none' ? `, failures ${text('routeFailures')}` : ''}.`
    case 'observability.retention.schedule.bulk_approved':
      return `Retention prune schedule bulk changes approved by ${text('actor') || 'operator'}: ${typeof data.changeCount === 'number' ? data.changeCount : 0} field(s) changed (${text('changed') || 'none'}), preview ${text('previewHash') || 'none'}.`
    case 'observability.retention.audit.view.saved':
      return `Retention audit filter view ${text('viewId') || 'unknown'} (${text('name') || 'unnamed'}) saved by ${text('actor') || 'operator'}.`
    case 'observability.retention.audit.view.deleted':
      return `Retention audit filter view ${text('viewId') || 'unknown'} deleted by ${text('actor') || 'operator'}.`
    case 'observability.retention.audit.view.shared':
      return `Retention audit filter view ${text('viewId') || 'unknown'} (${text('name') || 'unnamed'}) ${data.shared === 'true' ? 'shared read-only' : 'unshared'} by ${text('actor') || 'operator'} (with ${text('sharedWith') || 'all'}).`
    case 'observability.retention.schedule.alarm.acked':
      return `Retention prune schedule alarm acknowledged by ${text('actor') || 'operator'} at escalation level ${typeof data.escalationLevel === 'number' ? data.escalationLevel : 0} (fingerprint ${text('fingerprint') || 'none'}).`
    case 'observability.retention.schedule.dual_approval_requested':
      return `Retention prune schedule change requested by ${text('actor') || 'operator'} for dual approval (request ${text('requestId') || 'unknown'}, changed ${text('changed') || 'none'}).`
    case 'observability.retention.schedule.dual_approved':
      return `Retention prune schedule change approved by ${text('actor') || 'operator'} as second approver (request ${text('requestId') || 'unknown'}, author ${text('requestedBy') || 'unknown'}, changed ${text('changed') || 'none'}).`
    case 'observability.retention.schedule.dual_rejected':
      return `Retention prune schedule change rejected by ${text('actor') || 'operator'} (request ${text('requestId') || 'unknown'}).`
    case 'observability.retention.audit.annotation.created':
      return `Retention audit annotation ${text('annotationId') || 'unknown'} added by ${text('actor') || 'operator'} to event ${text('eventId') || 'unknown'}.`
    case 'observability.retention.audit.annotation.updated':
      return `Retention audit annotation ${text('annotationId') || 'unknown'} updated by ${text('actor') || 'operator'} on event ${text('eventId') || 'unknown'}.`
    case 'observability.retention.audit.annotation.deleted':
      return `Retention audit annotation ${text('annotationId') || 'unknown'} deleted by ${text('actor') || 'operator'} from event ${text('eventId') || 'unknown'}.`
    case 'observability.retention.audit.view.link_created':
      return `Retention audit view ${text('viewId') || 'unknown'} signed read-only link created by ${text('actor') || 'operator'} (expires ${text('expiresAt') || 'unknown'}).`
    case 'observability.task-archive.trust-store.auto_rotated':
      return `Task archive trust store encryption key auto-rotated by ${text('trigger') || 'schedule'}: ${text('previousKeyId') || 'none'} -> ${text('activeKeyId') || 'unknown'} (next rotation ${text('nextRotationAt') || 'none'}).`
    case 'observability.retention.schedule.updated':
      return `Retention prune schedule updated by ${text('actor') || 'operator'}: changed ${text('changed') || 'none'} (intervalMs ${typeof data.intervalMs === 'number' ? data.intervalMs : '?'}, orphanMaxAgeMs ${typeof data.orphanMaxAgeMs === 'number' ? data.orphanMaxAgeMs : '?'}, dryRun ${data.dryRun === true ? 'true' : 'false'}, enabled ${data.enabled === true ? 'true' : 'false'}).`
    case 'observability.retention.archive.rotated':
      return `Task archive rotation (${text('reason') || 'limits'}): ${typeof data.filesBefore === 'number' ? data.filesBefore : 0} -> ${typeof data.filesAfter === 'number' ? data.filesAfter : 0} files, ${typeof data.bytesBefore === 'number' ? data.bytesBefore : 0} -> ${typeof data.bytesAfter === 'number' ? data.bytesAfter : 0} bytes, removed ${typeof data.removedCount === 'number' ? data.removedCount : 0}${text('removedFileList') ? ` (${text('removedFileList')})` : ''}.`
    case 'tool.alert':
      return `Tool ${text('tool') || 'unknown'} ${text('rule') || 'anomaly'} (${text('severity') || 'low'}) in the last ${typeof data.windowMinutes === 'number' ? data.windowMinutes : 15} min.`
    case 'tool.alert.resolved':
      return `Tool ${text('tool') || 'unknown'} ${text('rule') || 'anomaly'} resolved.`
    case 'observability.osiris.task.stalled':
      return `osiris task${text('taskId') ? ` ${text('taskId')}` : ''}${text('subject') ? ` (${text('subject')})` : ''} is ${text('status') || 'accepted'} for ${typeof data.ageMinutes === 'number' ? data.ageMinutes : 0} min without verification (threshold ${typeof data.thresholdMinutes === 'number' ? data.thresholdMinutes : 0} min).`
    default:
      return 'Event.'
  }
}

export class EventStore {
  readonly dir: string
  /** Append-only JSONL log; each line is one EventRecord. */
  readonly filePath: string
  /** Small metadata sidecar: monotonic next sequence and retention drop totals. */
  readonly metaPath: string
  readonly legacyPath: string
  readonly watchPath: string
  readonly lockDir: string
  readonly ttlMs: number
  readonly maxEntries: number
  readonly maxBytes: number
  readonly now: () => number
  /** R92: open events/stream subscriptions per owner and in total. */
  private readonly activeStreams = new Map<string, number>()
  private activeStreamTotal = 0
  /** R97: change listeners for notifications/events/list_changed, per token id. */
  private readonly listChangedListeners = new Set<(ownerId: string, change: { reason: string; subscriptionId: string; name: string }) => void>()
  /** R474: process-local warnings and degrade state; none of this is written to disk. */
  private readonly warningMap = new Map<string, string>()
  private readonly loggedWarnings = new Set<string>()
  private writeFailures = 0
  private lastWriteError: string | null = null
  private readOnly = false
  private lastKnownNextSeq = 1
  private failureSeq = 1
  /** R474: flag-off fallback stays purely in memory and writes no files. */
  private readonly memoryState = {
    events: [] as EventRecord[],
    nextSeq: 1,
    droppedEvents: 0,
    droppedBytes: 0,
  }
  private readonly memoryWatches = new Map<string, WatchSnapshot>()

  constructor(dir: string, options: EventStoreOptions = {}) {
    this.dir = dir
    this.filePath = join(dir, 'events.jsonl')
    this.metaPath = join(dir, 'events.meta.json')
    this.legacyPath = join(dir, 'events.json')
    this.watchPath = join(dir, 'watches.json')
    this.lockDir = join(dir, '.locks')
    this.ttlMs = Math.max(1, options.ttlMs ?? envInt('AGENT_ENV_EVENTS_TTL_MS', DEFAULT_EVENTS_TTL_MS))
    this.maxEntries = Math.max(1, options.maxEntries ?? envInt('AGENT_ENV_EVENTS_MAX_ENTRIES', DEFAULT_EVENTS_MAX_ENTRIES))
    this.maxBytes = Math.max(1_024, options.maxBytes ?? envInt('AGENT_ENV_EVENTS_MAX_BYTES', DEFAULT_EVENTS_MAX_BYTES))
    this.now = options.now ?? (() => Date.now())
  }

  private enabled(): boolean {
    return eventsExtensionEnabled()
  }

  private setWarning(code: string, message: string): void {
    const existed = this.warningMap.has(code)
    this.warningMap.set(code, message)
    if (!existed && !this.loggedWarnings.has(code)) {
      this.loggedWarnings.add(code)
      try {
        process.stderr.write(`[agent-env-mcp] events store warning: ${redactText(message)}\n`)
      } catch {
        // A closed stderr must not break Events or any tool.
      }
    }
  }

  private logWarningOnce(key: string, message: string): void {
    const safe = redactText(message)
    this.setWarning(key, safe)
  }

  private reportReadIssues(issues: EventReadIssue[]): void {
    for (const issue of issues) this.logWarningOnce(issue.code, issue.message)
  }

  private warningSummary(): string[] {
    const out = new Set<string>()
    for (const message of this.warningMap.values()) out.add(message)
    if (this.writeFailures > 0) {
      out.add(
        `events store could not persist ${this.writeFailures} event(s)${this.lastWriteError ? ` (${this.lastWriteError})` : ''}; ` +
          'Events is degraded and those events are missing from the log.',
      )
    }
    return [...out]
  }

  /** R474: clear, process-local storage warnings for diagnostics and tests. */
  warnings(): EventStoreWarning[] {
    return [...this.warningMap.entries()].map(([code, message]) => ({ code, message }))
  }

  private async directoryIsReadOnly(): Promise<boolean> {
    try {
      const info = await stat(this.dir)
      if (!info.isDirectory()) return false
      if ((info.mode & 0o222) === 0) return true
    } catch {
      return false
    }
    for (const file of [this.filePath, this.metaPath, this.watchPath]) {
      try {
        const info = await stat(file)
        if ((info.mode & 0o222) === 0) return true
      } catch {
        // Missing files do not make the store read-only.
      }
    }
    return false
  }

  private markReadOnly(): void {
    this.readOnly = true
    this.setWarning(
      'events_dir_read_only',
      `events data directory "${basename(this.dir)}" is read-only; Events can read retained events but cannot persist new ones.`,
    )
  }

  private recordWriteFailure(error: unknown): void {
    this.writeFailures += 1
    this.lastWriteError = errorText(error)
    this.setWarning(
      'events_write_failed',
      `events store cannot write to "${basename(this.dir)}" (${this.lastWriteError}); Events is degraded and a gap is possible.`,
    )
  }

  async init(): Promise<void> {
    if (!this.enabled()) return
    try {
      await ensureDir(this.dir)
      try {
        await access(this.dir, constants.W_OK)
      } catch {
        this.markReadOnly()
      }
      if (await this.directoryIsReadOnly()) this.markReadOnly()
      const state = await this.readStateUnlocked()
      this.lastKnownNextSeq = Math.max(this.lastKnownNextSeq, state.nextSeq)
      this.reportReadIssues(state.issues)
    } catch (error) {
      this.setWarning(
        'events_dir_unavailable',
        `events data directory is not usable (${errorText(error)}); Events is degraded and will report a gap.`,
      )
    }
  }

  /** Reserves one stream slot for a token; returns the reason when full. */
  tryAcquireStream(ownerKey: string, maxPerToken: number, maxTotal: number): { ok: true } | { ok: false; reason: 'token' | 'total'; limit: number } {
    const current = this.activeStreams.get(ownerKey) ?? 0
    if (current >= maxPerToken) return { ok: false, reason: 'token', limit: maxPerToken }
    if (this.activeStreamTotal >= maxTotal) return { ok: false, reason: 'total', limit: maxTotal }
    this.activeStreams.set(ownerKey, current + 1)
    this.activeStreamTotal += 1
    return { ok: true }
  }

  releaseStream(ownerKey: string): void {
    const current = this.activeStreams.get(ownerKey) ?? 0
    if (current <= 1) this.activeStreams.delete(ownerKey)
    else this.activeStreams.set(ownerKey, current - 1)
    this.activeStreamTotal = Math.max(0, this.activeStreamTotal - 1)
  }

  activeStreamCount(): number {
    return this.activeStreamTotal
  }

  /** Subscribes to webhook subscription changes; returns an unsubscribe function. */
  onListChanged(listener: (ownerId: string, change: { reason: string; subscriptionId: string; name: string }) => void): () => void {
    this.listChangedListeners.add(listener)
    return () => {
      this.listChangedListeners.delete(listener)
    }
  }

  emitListChanged(ownerId: string, change: { reason: string; subscriptionId: string; name: string }): void {
    for (const listener of [...this.listChangedListeners]) {
      try {
        listener(ownerId, change)
      } catch {
        // A closed stream must not break another listener.
      }
    }
  }

  private async readMetaUnlocked(): Promise<{ meta: EventMetaFile; issue: EventReadIssue | null }> {
    try {
      const raw = await readFile(this.metaPath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<EventMetaFile>
      if (
        parsed &&
        parsed.version === 1 &&
        typeof parsed.nextSeq === 'number' &&
        Number.isFinite(parsed.nextSeq) &&
        parsed.nextSeq >= 1 &&
        typeof parsed.droppedEvents === 'number' &&
        Number.isFinite(parsed.droppedEvents) &&
        parsed.droppedEvents >= 0 &&
        typeof parsed.droppedBytes === 'number' &&
        Number.isFinite(parsed.droppedBytes) &&
        parsed.droppedBytes >= 0
      ) {
        return { meta: parsed as EventMetaFile, issue: null }
      }
      return {
        meta: { version: 1, nextSeq: 1, droppedEvents: 0, droppedBytes: 0 },
        issue: {
          code: 'events_meta_corrupt',
          message: 'events metadata file is corrupt or has the wrong shape; sequence numbers were rebuilt from the retained log.',
          count: 1,
          bytes: Buffer.byteLength(raw, 'utf8'),
        },
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') return { meta: { version: 1, nextSeq: 1, droppedEvents: 0, droppedBytes: 0 }, issue: null }
      if (error instanceof SyntaxError) {
        return {
          meta: { version: 1, nextSeq: 1, droppedEvents: 0, droppedBytes: 0 },
          issue: {
            code: 'events_meta_corrupt',
            message: 'events metadata file is corrupt; sequence numbers were rebuilt from the retained log.',
            count: 1,
            bytes: 0,
          },
        }
      }
      throw error
    }
  }

  private async readStateUnlocked(): Promise<LoadedEventLog> {
    const issues: EventReadIssue[] = []
    const metaRead = await this.readMetaUnlocked()
    if (metaRead.issue) issues.push(metaRead.issue)
    const meta = metaRead.meta
    let raw: string | null = null
    let missingLog = false
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') missingLog = true
      else throw error
    }
    let events: EventRecord[] = []
    let nextFromEvents = 1
    let legacy = false
    if (missingLog) {
      try {
        const legacyRaw = await readFile(this.legacyPath, 'utf8')
        const parsed = JSON.parse(legacyRaw) as Partial<EventLogFile>
        if (isEventLogFile(parsed)) {
          legacy = true
          for (const item of parsed.events as unknown[]) {
            if (isValidEventRecord(item)) {
              events.push(item)
              nextFromEvents = Math.max(nextFromEvents, item.seq + 1)
            }
          }
          if (typeof parsed.nextSeq === 'number' && Number.isFinite(parsed.nextSeq)) {
            nextFromEvents = Math.max(nextFromEvents, parsed.nextSeq)
          }
        } else {
          issues.push({
            code: 'events_legacy_corrupt',
            message: 'legacy events file is corrupt or has the wrong shape; it was not loaded and a gap may exist.',
            count: 1,
            bytes: Buffer.byteLength(legacyRaw, 'utf8'),
          })
        }
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code
        if (code !== 'ENOENT') {
          if (error instanceof SyntaxError) {
            issues.push({
              code: 'events_legacy_corrupt',
              message: 'legacy events file is corrupt; it was not loaded and a gap may exist.',
              count: 1,
              bytes: 0,
            })
          } else {
            throw error
          }
        }
      }
    } else if (raw !== null && raw.length > 0) {
      const lines = raw.split('\n')
      const endsWithNewline = raw.endsWith('\n')
      if (endsWithNewline) lines.pop()
      let invalidCount = 0
      let invalidBytes = 0
      let trailingPartial = false
      let trailingBytes = 0
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? ''
        if (line.length === 0) continue
        const isLast = index === lines.length - 1
        const lineBytes = Buffer.byteLength(line, 'utf8') + 1
        let parsed: unknown
        try {
          parsed = JSON.parse(line)
        } catch {
          invalidCount += 1
          invalidBytes += lineBytes
          if (isLast && !endsWithNewline) {
            trailingPartial = true
            trailingBytes = Buffer.byteLength(line, 'utf8')
          }
          continue
        }
        if (!isValidEventRecord(parsed)) {
          invalidCount += 1
          invalidBytes += lineBytes
          if (isLast && !endsWithNewline) {
            trailingPartial = true
            trailingBytes = Buffer.byteLength(line, 'utf8')
          }
          continue
        }
        events.push(parsed)
        nextFromEvents = Math.max(nextFromEvents, parsed.seq + 1)
      }
      const nonTrailingInvalid = Math.max(0, invalidCount - (trailingPartial ? 1 : 0))
      const nonTrailingBytes = Math.max(0, invalidBytes - (trailingPartial ? trailingBytes : 0))
      if (nonTrailingInvalid > 0) {
        issues.push({
          code: 'events_log_corrupt',
          message:
            `events log has ${nonTrailingInvalid} corrupt line(s) (${nonTrailingBytes} bytes); valid records were kept and skipped records are part of the gap.`,
          count: nonTrailingInvalid,
          bytes: nonTrailingBytes,
        })
      }
      if (trailingPartial) {
        issues.push({
          code: 'events_log_incomplete_tail',
          message:
            `events log has an incomplete/truncated trailing record (${trailingBytes} bytes); it was skipped and a gap may exist.`,
          count: 1,
          bytes: trailingBytes,
        })
      }
    }
    events.sort((a, b) => a.seq - b.seq)
    const nextSeq = Math.max(meta.nextSeq, nextFromEvents, 1)
    const rawEndsWithNewline = raw !== null ? raw.length === 0 || raw.endsWith('\n') : true
    return {
      events,
      nextSeq,
      droppedEvents: meta.droppedEvents,
      droppedBytes: meta.droppedBytes,
      issues,
      legacy,
      rawEmpty: raw === null || raw.length === 0,
      rawEndsWithNewline,
    }
  }

  private pruneEvents(events: EventRecord[], now: number): { events: EventRecord[]; droppedEvents: number; droppedBytes: number } {
    let droppedEvents = 0
    let droppedBytes = 0
    const kept: EventRecord[] = []
    for (const event of events) {
      const ts = Date.parse(event.ts)
      if (!Number.isFinite(ts) || ts < now - this.ttlMs) {
        droppedEvents += 1
        droppedBytes += eventLineBytes(event)
      } else {
        kept.push(event)
      }
    }
    let bytes = kept.reduce((sum, event) => sum + eventLineBytes(event), 0)
    while (kept.length > this.maxEntries || (kept.length > 1 && bytes > this.maxBytes)) {
      const removed = kept.shift()!
      droppedEvents += 1
      const removedBytes = eventLineBytes(removed)
      droppedBytes += removedBytes
      bytes -= removedBytes
    }
    return { events: kept, droppedEvents, droppedBytes }
  }

  private async recordMemory(template: Omit<EventRecord, 'id' | 'seq'>): Promise<EventRecord> {
    const now = this.now()
    const prunedFirst = this.pruneEvents(this.memoryState.events, Date.parse(template.ts) || now)
    const seq = this.memoryState.nextSeq
    const record: EventRecord = { ...template, seq, id: `evt_${seq.toString(36)}_${randomBytes(4).toString('hex')}` }
    this.memoryState.nextSeq = seq + 1
    const combined = [...prunedFirst.events, record]
    const finalPruned = this.pruneEvents(combined, now)
    let newlyDropped = 0
    let newlyDroppedBytes = 0
    const retainedIds = new Set(finalPruned.events.map((event) => event.id))
    for (const item of combined) {
      if (!retainedIds.has(item.id)) {
        newlyDropped += 1
        newlyDroppedBytes += eventLineBytes(item)
      }
    }
    this.memoryState.events = finalPruned.events
    this.memoryState.droppedEvents += newlyDropped
    this.memoryState.droppedBytes += newlyDroppedBytes
    return record
  }

  async record(input: EventRecordInput): Promise<EventRecord> {
    const ts = input.ts ?? new Date(this.now()).toISOString()
    const data = (sanitizeEventData(input.data ?? {}) as Record<string, unknown>) ?? {}
    const template: Omit<EventRecord, 'id' | 'seq'> = {
      name: input.name,
      ts,
      ownerId: input.ownerId ?? null,
      data,
      description: shorten(describeEvent(input.name, data), 240),
    }
    if (!this.enabled()) {
      return this.recordMemory(template)
    }
    if ((await this.directoryIsReadOnly()) || this.readOnly) {
      this.markReadOnly()
      this.recordWriteFailure(new Error('the events data directory is read-only'))
      const seq = Math.max(this.failureSeq, this.lastKnownNextSeq, 1)
      this.failureSeq = seq + 1
      this.lastKnownNextSeq = seq + 1
      return { ...template, seq, id: `evt_${seq.toString(36)}_${randomBytes(4).toString('hex')}` }
    }
    try {
      return await withLock(
        this.lockDir,
        'events',
        async () => {
          await ensureDir(this.dir)
          if (await this.directoryIsReadOnly()) {
            this.markReadOnly()
            throw new Error('the events data directory is read-only')
          }
          const state = await this.readStateUnlocked()
          this.reportReadIssues(state.issues)
          this.lastKnownNextSeq = Math.max(this.lastKnownNextSeq, state.nextSeq)
          const now = this.now()
          const firstPrune = this.pruneEvents(state.events, Date.parse(template.ts) || now)
          const seq = Math.max(state.nextSeq, 1)
          const record: EventRecord = { ...template, seq, id: `evt_${seq.toString(36)}_${randomBytes(4).toString('hex')}` }
          this.lastKnownNextSeq = seq + 1
          const combined = [...firstPrune.events, record]
          const finalPruned = this.pruneEvents(combined, now)
          const retainedIds = new Set(finalPruned.events.map((event) => event.id))
          let droppedNow = 0
          let droppedBytesNow = 0
          for (const item of [...state.events, record]) {
            if (!retainedIds.has(item.id)) {
              droppedNow += 1
              droppedBytesNow += eventLineBytes(item)
            }
          }
          const nextDroppedEvents = state.droppedEvents + droppedNow
          const nextDroppedBytes = state.droppedBytes + droppedBytesNow
          const meta: EventMetaFile = {
            version: 1,
            nextSeq: seq + 1,
            droppedEvents: nextDroppedEvents,
            droppedBytes: nextDroppedBytes,
          }
          if (droppedNow > 0 || state.legacy) {
            await writeFileAtomic(this.filePath, finalPruned.events.map(eventLine).join(''))
          } else {
            const prefix = state.rawEmpty ? '' : state.rawEndsWithNewline ? '' : '\n'
            await appendFile(this.filePath, `${prefix}${eventLine(record)}`, 'utf8')
          }
          try {
            await writeFileAtomic(this.metaPath, `${JSON.stringify(meta)}\n`)
          } catch (error) {
            this.setWarning(
              'events_meta_write_failed',
              `events metadata could not be saved (${errorText(error)}); sequence numbers are rebuilt from retained events and retention totals may be approximate.`,
            )
          }
          return record
        },
        { timeoutMs: 10_000 },
      )
    } catch (error) {
      this.recordWriteFailure(error)
      const seq = Math.max(this.failureSeq, this.lastKnownNextSeq, 1)
      this.failureSeq = seq + 1
      this.lastKnownNextSeq = seq + 1
      return { ...template, seq, id: `evt_${seq.toString(36)}_${randomBytes(4).toString('hex')}` }
    }
  }

  private visible(event: EventRecord, access: EventAccess): boolean {
    if (access.operator) return true
    if (event.ownerId === null) return true
    return Boolean(access.ownerId) && event.ownerId === access.ownerId
  }

  private buildPage(state: LoadedEventLog, query: EventListQuery): EventListPage {
    const now = this.now()
    const limit = Math.min(Math.max(query.limit ?? 20, 1), 100)
    const sinceMs = query.since ? Date.parse(query.since) : null
    const explicitSince = sinceMs !== null && Number.isFinite(sinceMs)
    const cursorSeq = query.cursor ? decodeEventCursor(query.cursor) : null
    const pruned = this.pruneEvents(state.events, now)
    const events = pruned.events
    const droppedEvents = state.droppedEvents + pruned.droppedEvents
    const droppedBytes = state.droppedBytes + pruned.droppedBytes
    const latestSeq = state.nextSeq - 1
    const oldestSeq = events.length > 0 ? events[0]!.seq : latestSeq + 1
    const fromSeq =
      query.cursor === null || query.cursor === undefined
        ? explicitSince
          ? 0
          : latestSeq
        : cursorSeq ?? latestSeq
    const matching = events.filter((event) => {
      if (event.seq <= fromSeq) return false
      if (!this.visible(event, query.access)) return false
      if (query.name && event.name !== query.name) return false
      if (explicitSince && Date.parse(event.ts) < (sinceMs as number)) return false
      if (query.filter && !query.filter(event)) return false
      return true
    })
    const page = matching.slice(0, limit)
    const hasMore = matching.length > limit
    const lastSeq = page.length > 0 ? page[page.length - 1]!.seq : latestSeq
    const cursorSeqOut = hasMore ? lastSeq : Math.max(lastSeq, fromSeq)
    const warnings = new Set(this.warningSummary())
    for (const issue of state.issues) warnings.add(issue.message)
    let gap: EventGap | null = null
    const missedFromCursor = query.cursor !== null && query.cursor !== undefined ? Math.max(0, oldestSeq - 1 - fromSeq) : 0
    if (missedFromCursor > 0) {
      gap = {
        detected: true,
        reason: 'cursor_older_than_retained',
        count: missedFromCursor,
        bytes:
          droppedEvents > 0
            ? Math.min(droppedBytes, Math.ceil((droppedBytes * missedFromCursor) / droppedEvents))
            : 0,
        fromSeq: fromSeq + 1,
        toSeq: oldestSeq - 1,
      }
    } else if (explicitSince && (query.cursor === null || query.cursor === undefined)) {
      if (droppedEvents > 0 && sinceMs !== null && sinceMs <= now) {
        const oldestTs = events.length > 0 ? Date.parse(events[0]!.ts) : null
        if (oldestTs === null || sinceMs < oldestTs) {
          gap = {
            detected: true,
            reason: 'since_older_than_retained',
            count: Math.max(1, droppedEvents),
            bytes: droppedBytes,
            fromSeq: 1,
            toSeq: Math.max(0, oldestSeq - 1),
          }
        }
      }
    }
    const issueCount = state.issues.reduce((sum, issue) => sum + issue.count, 0)
    const issueBytes = state.issues.reduce((sum, issue) => sum + issue.bytes, 0)
    const persistenceGap =
      issueCount > 0
        ? { count: issueCount, bytes: issueBytes, reason: state.issues[0]!.code }
        : this.writeFailures > 0
          ? { count: this.writeFailures, bytes: 0, reason: 'write_failed' }
          : this.readOnly
            ? { count: 0, bytes: 0, reason: 'events_dir_read_only' }
            : null
    if (persistenceGap) {
      const existing = gap as EventGap | null
      gap = {
        detected: true,
        reason: existing ? `${existing.reason}+${persistenceGap.reason}` : persistenceGap.reason,
        count: (existing?.count ?? 0) + persistenceGap.count,
        bytes: (existing?.bytes ?? 0) + persistenceGap.bytes,
        ...(existing?.fromSeq !== undefined ? { fromSeq: existing.fromSeq } : {}),
        ...(existing?.toSeq !== undefined ? { toSeq: existing.toSeq } : {}),
      }
    }
    const warningList = [...warnings]
    return {
      events: page,
      cursor: encodeEventCursor(cursorSeqOut),
      hasMore,
      truncated: gap !== null,
      total: matching.length,
      droppedEvents,
      droppedBytes,
      dropped: {
        events: droppedEvents,
        bytes: droppedBytes,
        reason: droppedEvents > 0 ? 'ttl_or_retention_cap' : null,
      },
      gap,
      warning: warningList[0] ?? null,
      warnings: warningList,
      retention: {
        maxEntries: this.maxEntries,
        maxBytes: this.maxBytes,
        ttlMs: this.ttlMs,
        retainedEvents: events.length,
        retainedBytes: events.reduce((sum, event) => sum + eventLineBytes(event), 0),
      },
    }
  }

  private defectPage(query: EventListQuery, warning: string): EventListPage {
    const warnings = new Set(this.warningSummary())
    warnings.add(warning)
    const warningList = [...warnings]
    const latestSeq = Math.max(0, this.lastKnownNextSeq - 1)
    const cursorSeq = query.cursor ? decodeEventCursor(query.cursor) : null
    const fromSeq =
      query.cursor === null || query.cursor === undefined
        ? query.since
          ? 0
          : latestSeq
        : cursorSeq ?? latestSeq
    return {
      events: [],
      cursor: encodeEventCursor(Math.max(fromSeq, latestSeq)),
      hasMore: false,
      truncated: true,
      total: 0,
      droppedEvents: this.writeFailures,
      droppedBytes: 0,
      dropped: { events: this.writeFailures, bytes: 0, reason: this.writeFailures > 0 ? 'write_failed' : null },
      gap: {
        detected: true,
        reason: this.writeFailures > 0 ? 'write_failed' : 'read_failed',
        count: Math.max(1, this.writeFailures),
        bytes: 0,
      },
      warning: warningList[0] ?? warning,
      warnings: warningList,
      retention: {
        maxEntries: this.maxEntries,
        maxBytes: this.maxBytes,
        ttlMs: this.ttlMs,
        retainedEvents: 0,
        retainedBytes: 0,
      },
    }
  }

  private async loadDiskState(): Promise<LoadedEventLog> {
    if (this.readOnly || (await this.directoryIsReadOnly())) {
      this.markReadOnly()
      const state = await this.readStateUnlocked()
      this.lastKnownNextSeq = Math.max(this.lastKnownNextSeq, state.nextSeq)
      this.reportReadIssues(state.issues)
      return state
    }
    try {
      return await withLock(
        this.lockDir,
        'events',
        async () => {
          const state = await this.readStateUnlocked()
          this.lastKnownNextSeq = Math.max(this.lastKnownNextSeq, state.nextSeq)
          this.reportReadIssues(state.issues)
          return state
        },
        { timeoutMs: 5_000 },
      )
    } catch (error) {
      this.setWarning(
        'events_lock_unavailable',
        `events store lock is unavailable (${errorText(error)}); reading the retained log without cross-process locking and reporting a gap.`,
      )
      try {
        const state = await this.readStateUnlocked()
        this.lastKnownNextSeq = Math.max(this.lastKnownNextSeq, state.nextSeq)
        this.reportReadIssues(state.issues)
        return state
      } catch (readError) {
        throw readError
      }
    }
  }

  /** Current sequence position, used for `cursor: null` ("start from now"). */
  async latestCursor(): Promise<string> {
    if (!this.enabled()) return encodeEventCursor(this.memoryState.nextSeq - 1)
    try {
      const state = await this.loadDiskState()
      return encodeEventCursor(state.nextSeq - 1)
    } catch (error) {
      this.setWarning(
        'events_read_failed',
        `events store could not be read (${errorText(error)}); the cursor is based on the last known position and a gap is possible.`,
      )
      return encodeEventCursor(Math.max(0, this.lastKnownNextSeq - 1))
    }
  }

  async list(query: EventListQuery): Promise<EventListPage> {
    if (!this.enabled()) {
      return this.buildPage(
        {
          events: this.memoryState.events,
          nextSeq: this.memoryState.nextSeq,
          droppedEvents: this.memoryState.droppedEvents,
          droppedBytes: this.memoryState.droppedBytes,
          issues: [],
          legacy: false,
          rawEmpty: true,
          rawEndsWithNewline: true,
        },
        query,
      )
    }
    try {
      const state = await this.loadDiskState()
      return this.buildPage(state, query)
    } catch (error) {
      const message = `events store could not be read (${errorText(error)}); retained events are unavailable and a gap is possible.`
      this.setWarning('events_read_failed', message)
      return this.defectPage(query, message)
    }
  }

  private async readWatches(): Promise<WatchFile> {
    if (this.readOnly) return { version: 1, watches: Object.fromEntries(this.memoryWatches) }
    try {
      const raw = await readFile(this.watchPath, 'utf8')
      const parsed = JSON.parse(raw) as WatchFile
      if (!isWatchFile(parsed)) {
        this.setWarning('events_watches_corrupt', 'events watch baseline file is corrupt; file.changed baselines were reset.')
        return { version: 1, watches: {} }
      }
      return { version: 1, watches: parsed.watches }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') return { version: 1, watches: {} }
      if (error instanceof SyntaxError) {
        this.setWarning('events_watches_corrupt', 'events watch baseline file is corrupt; file.changed baselines were reset.')
        return { version: 1, watches: {} }
      }
      throw error
    }
  }

  async getWatch(key: string): Promise<WatchSnapshot | null> {
    if (!this.enabled()) return this.memoryWatches.get(key) ?? null
    try {
      if (this.readOnly || (await this.directoryIsReadOnly())) {
        this.markReadOnly()
        const disk: WatchFile = await this.readWatches().catch(() => ({ version: 1, watches: {} }))
        return this.memoryWatches.get(key) ?? disk.watches[key] ?? null
      }
      return await withLock(
        this.lockDir,
        'events',
        async () => {
          const watch = (await this.readWatches()).watches[key]
          return watch && typeof watch === 'object' ? watch : null
        },
        { timeoutMs: 5_000 },
      )
    } catch (error) {
      this.setWarning(
        'events_watch_read_failed',
        `events watch baselines could not be read (${errorText(error)}); file.changed uses a degraded in-memory baseline.`,
      )
      return this.memoryWatches.get(key) ?? null
    }
  }

  async setWatch(key: string, snapshot: WatchSnapshot, replaceKeyPrefix?: string): Promise<void> {
    if (!this.enabled()) {
      if (replaceKeyPrefix) {
        for (const existing of [...this.memoryWatches.keys()]) {
          if (existing.startsWith(replaceKeyPrefix)) this.memoryWatches.delete(existing)
        }
      }
      this.memoryWatches.set(key, snapshot)
      return
    }
    if (this.readOnly || (await this.directoryIsReadOnly())) {
      this.markReadOnly()
      if (replaceKeyPrefix) {
        for (const existing of [...this.memoryWatches.keys()]) {
          if (existing.startsWith(replaceKeyPrefix)) this.memoryWatches.delete(existing)
        }
      }
      this.memoryWatches.set(key, snapshot)
      return
    }
    try {
      await withLock(
        this.lockDir,
        'events',
        async () => {
          const file = await this.readWatches()
          if (replaceKeyPrefix) {
            for (const existing of Object.keys(file.watches)) {
              if (existing.startsWith(replaceKeyPrefix)) delete file.watches[existing]
            }
          }
          file.watches[key] = snapshot
          const keys = Object.keys(file.watches)
          if (keys.length > 500) for (const old of keys.slice(0, keys.length - 500)) delete file.watches[old]
          await writeFileAtomic(this.watchPath, `${JSON.stringify(file)}\n`)
        },
        { timeoutMs: 5_000 },
      )
    } catch (error) {
      this.setWarning(
        'events_watch_write_failed',
        `events watch baselines could not be persisted (${errorText(error)}); file.changed keeps a degraded in-memory baseline.`,
      )
      if (replaceKeyPrefix) {
        for (const existing of [...this.memoryWatches.keys()]) {
          if (existing.startsWith(replaceKeyPrefix)) this.memoryWatches.delete(existing)
        }
      }
      this.memoryWatches.set(key, snapshot)
    }
  }
}
