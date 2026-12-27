import { useEffect, useState } from 'react'
import { apiRequest, getMemoryBearerToken } from '../lib/api'
import { __t, formatNumber } from '../lib/i18n'

interface EffectivenessBucket {
  date: string
  recommendations: number
  open: number
  resolved: number
  verified: number
  regressed: number
  dismissed: number
  effective: number
  effectiveRatePct: number
}

interface EffectivenessKindRow {
  kind: string
  recommendations: number
  verified: number
  effective: number
  regressed: number
  effectiveRatePct: number
}

interface EffectivenessAlert {
  active: boolean
  reason: string | null
  recentEffectiveRatePct: number
  previousEffectiveRatePct: number
  dropPct: number
  consecutiveDecliningDays: number
  detail: string
}

interface EffectivenessTimeline {
  days: number
  totals: EffectivenessBucket & { meanResolutionMinutes: number; meanVerificationMinutes: number }
  buckets: EffectivenessBucket[]
  byKind: EffectivenessKindRow[]
  alert: EffectivenessAlert
}

interface OsirisToolRow {
  tool: string
  calls: number
  errors: number
  errorRate: number
  tokens: number
  costUsd: number
  p95DurationMs: number
  lastCallAt: string | null
}

interface OsirisRecommendation {
  id: string
  kind: string
  severity: string
  subject: string
  reason: string
  action: string
}

interface OsirisTaskLoop {
  format: string
  stallThresholdMinutes?: number
  totals: {
    total: number
    open: number
    accepted: number
    resolved: number
    verified: number
    dismissed: number
    effective: number
    regressed: number
    evidenceBacked: number
    stalled: number
    effectiveRatePct: number
    resolutionRatePct: number
  }
  tasks: Array<{
    id: string
    subject: string
    status: string
    ageMinutes: number
    stalled: boolean
  }>
}

interface OsirisStallAlert {
  at: string
  date: string
  taskId: string
  status: string
  kind?: string
  alertKind?: string
  level?: number
  ageMinutes: number
  queued?: number
}

interface OsirisTimeline {
  summary: { calls: number; errors: number; errorRate: number; tokens: number; costUsd: number; tools: number }
  tools: OsirisToolRow[]
  recommendations: OsirisRecommendation[]
  loop?: OsirisTaskLoop
  stallHistory?: OsirisStallAlert[]
}

interface SlaQueueJob {
  id: string
  event: string
  routeKey: string
  type: string
  status: string
  attempts: number
  maxAttempts: number
  nextAttemptAt: string
  lastOutcome: string | null
  lastError: string | null
}

interface SlaQueueData {
  counts: { queued: number; deadLetters: number; due: number }
  limits: { maxJobs: number; maxDeadLetters: number; maxAttempts: number; batchLimit: number; deadLetterMaxAgeMs: number }
  metrics: { enqueued: number; attempts: number; retries: number; delivered: number; deadLettered: number; manualRetries: number; bulkRequeues: number; requeuedJobs: number; expired: number; queueFull: number }
  deadLetterAging: { oldestAgeMs: number | null; maxAgeMs: number; entries: Array<{ id: string; ageMs: number; expiresAt: string }> }
  history: Array<{ at: string; jobId: string | null; action: string; event: string | null; routeKey: string | null; attempts: number | null; detail: string | null }>
  queued: SlaQueueJob[]
  deadLetters: SlaQueueJob[]
}

interface SlaExportVerification {
  ok: boolean
  contentValid: boolean
  signatureValid: boolean
  chainEntryValid: boolean
  reason: string
}
interface SlaExportRow {
  index?: number
  id?: string
  createdAt?: string
  format?: string
  prevHash?: string
  entryHash?: string
  downloadUrl?: string | null
  verification?: SlaExportVerification
}
interface RetentionStateBase {
  file?: string
  exists?: boolean
  sizeBytes?: number
  trimmedStart?: boolean
  oldestAt?: string | null
  newestAt?: string | null
}
interface RetentionOrphan {
  id: string
  sizeBytes: number
  mtimeAt: string
  ageMs: number
  olderThanOrphanMaxAge: boolean
}
interface RetentionHealth {
  status: 'ok' | 'warn' | 'critical'
  warnings: string[]
  states?: Record<string, Record<string, unknown>>
}
interface RetentionAuditEvent {
  id: string
  seq: number
  ts: string
  actor: string
  actorTokenId?: string | null
  dryRun: boolean
  changedStates?: string[]
  counts?: Record<string, number>
  trigger?: string
  archive?: { signed?: boolean; manifestHash?: string | null; keyId?: string | null; errorCodes?: string[] }
  description?: string
}
interface RetentionAuditData {
  events?: RetentionAuditEvent[]
  pagination?: { mode?: string; direction?: 'before' | 'after' | null; page?: number; limit?: number; total?: number; pages?: number; returned?: number; hasMore?: boolean; hasPrevious?: boolean; nextCursor?: string | null; prevCursor?: string | null }
}
interface RetentionPruneResult {
  ok: boolean
  dryRun: boolean
  generatedAt?: string
  actor?: { label?: string; tokenId?: string | null; role?: string }
  actions?: Record<string, Record<string, unknown>>
  orphanPlan?: { thresholdMs?: number; thresholdHours?: number; count?: number; totalBytes?: number; filesToDelete?: Array<{ id: string; file: string; sizeBytes: number; mtimeAt: string; ageMs: number }> } | null
  orphans?: RetentionOrphan[]
  health?: RetentionHealth
  audit?: { recorded?: boolean; eventId?: string | null; event?: string; at?: string; actor?: string; dryRun?: boolean; changedStates?: string[] }
  retention?: RetentionStatus
}
interface RetentionStatus {
  generatedAt?: string
  health?: RetentionHealth
  chain?: RetentionStateBase & { entries?: number }
  exports?: {
    dir?: string
    exists?: boolean
    files?: number
    sizeBytes?: number
    orphanFiles?: number
    orphanBytes?: number
    orphans?: RetentionOrphan[]
    orphanMaxAgeHours?: number
    orphanMaxAgeMs?: number
    orphanPlan?: { thresholdMs?: number; thresholdHours?: number; filesToDelete?: Array<{ id: string; file: string; sizeBytes: number; mtimeAt: string; ageMs: number }>; count?: number; totalBytes?: number }
    oldestAt?: string | null
    newestAt?: string | null
  }
  osirisStallAlerts?: RetentionStateBase & { alerts?: number }
  slaDeliveries?: RetentionStateBase & { deliveries?: number; history?: number }
  skillSyncState?: RetentionStateBase & { runs?: number; backoffs?: number }
  schedule?: {
    file?: string
    enabled?: boolean
    intervalMs?: number
    intervalMinutes?: number
    dryRun?: boolean
    orphanMaxAgeMs?: number
    orphanMaxAgeHours?: number
    active?: boolean
    nextRunAt?: string | null
    runs?: number
    lastRunAt?: string | null
    lastFinishedAt?: string | null
    lastStatus?: string
    lastTrigger?: string | null
    lastEventId?: string | null
    lastError?: string | null
    lastSummary?: { changedStates?: string[]; errorStates?: string[] } | null
    config?: { enabled?: boolean; intervalMs?: number; intervalMinutes?: number; orphanMaxAgeMs?: number; orphanMaxAgeHours?: number; dryRun?: boolean; alarmAfterIntervals?: number; alarmThresholdMs?: number; alarmEscalationIntervals?: number; alarmChannelTemplates?: { webhook?: string; paging?: string }; windows?: Array<Record<string, unknown>>; stateLimits?: Record<string, Record<string, number>>; updatedAt?: string | null; updatedBy?: string | null }
    windows?: Array<Record<string, unknown>>
    stateLimits?: Record<string, Record<string, number>>
    windowActive?: boolean
    nextWindowAt?: string | null
    configUpdatedAt?: string | null
    configUpdatedBy?: string | null
    lastAuditLink?: string | null
    lastManual?: boolean
    alarm?: {
      active?: boolean
      severity?: 'ok' | 'warn' | 'critical'
      reasons?: string[]
      codes?: string[]
      missedIntervals?: number
      thresholdMs?: number
      thresholdIntervals?: number
      notified?: boolean
      notifiedAt?: string | null
      notificationCount?: number
      lastNotificationEventId?: string | null
      deliveryRoutes?: string[]
      escalationLevel?: number
      escalationIntervals?: number
      escalationThresholdIntervals?: number
      level2Notified?: boolean
      level2At?: string | null
      level2EventId?: string | null
      level2Count?: number
      level3Notified?: boolean
      level3Count?: number
      acknowledged?: boolean
      ackedAt?: string | null
      ackedBy?: string | null
      ackNote?: string | null
      maintenanceActive?: boolean
      lastRunAt?: string | null
      lastStatus?: string
      lastError?: string | null
      lastAuditEventId?: string | null
      auditLink?: string | null
    }
  }
  tasks?: RetentionStateBase & {
    tasks?: number
    retainedTasks?: number
    byOwner?: Record<string, number>
    archive?: {
      dir?: string
      exists?: boolean
      files?: number
      sizeBytes?: number
      entries?: number
      oldestAt?: string | null
      newestAt?: string | null
      limits?: { maxBytes?: number; maxFiles?: number }
      overLimit?: boolean
      signing?: { activeKeyId?: string | null; activeKeyFingerprint?: string | null; keyCount?: number; anchorPresent?: boolean }
      resign?: { status?: string; resigned?: boolean; skipped?: string | null; manifestHashBefore?: string | null; manifestHashAfter?: string | null; backupFile?: string | null; activeKeyId?: string | null; lastResignAt?: string | null; lastEventId?: string | null }
    }
  }
}
interface SlaExportsData {
  chainFile?: string
  totalEntries?: number
  chain?: { ok: boolean; checked: number; brokenAt: number | null; reason: string; trimmedStart: boolean; firstIndex: number | null }
  exports?: SlaExportRow[]
  retention?: RetentionStatus
}

function formatBytes(value: number | undefined): string {
  const bytes = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
function retentionTime(value: string | null | undefined): string {
  return value && value.length > 0 ? value : '—'
}
function retentionFlag(value: boolean | undefined): string {
  return value ? __t('retention.yes') : __t('retention.no')
}

interface RecommendationEffectivenessProps {
  taskPaging?: {
    offset: number
    returned: number
    total: number
    hasMore: boolean
    nextOffset: number | null
    loading: boolean
  } | null
  onTasksPrev?: () => void
  onTasksNext?: (nextOffset: number | null) => void
}

export default function RecommendationEffectiveness({ taskPaging, onTasksPrev, onTasksNext }: RecommendationEffectivenessProps = {}) {
  const [data, setData] = useState<EffectivenessTimeline | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [osiris, setOsiris] = useState<OsirisTimeline | null>(null)
  const [osirisError, setOsirisError] = useState<string | null>(null)
  const [slaQueue, setSlaQueue] = useState<SlaQueueData | null>(null)
  const [slaQueueError, setSlaQueueError] = useState<string | null>(null)
  const [retryBusy, setRetryBusy] = useState<string | null>(null)
  const [retryMessage, setRetryMessage] = useState<string | null>(null)
  const [requeueConfirm, setRequeueConfirm] = useState(false)
  const [requeueBusy, setRequeueBusy] = useState(false)
  const [requeueMessage, setRequeueMessage] = useState<string | null>(null)
  const [requeueError, setRequeueError] = useState<string | null>(null)
  const [slaExports, setSlaExports] = useState<SlaExportsData | null>(null)
  const [slaExportsError, setSlaExportsError] = useState<string | null>(null)
  const [slaExportBusy, setSlaExportBusy] = useState(false)
  const [slaExportMessage, setSlaExportMessage] = useState<string | null>(null)
  const [retentionPrune, setRetentionPrune] = useState<RetentionPruneResult | null>(null)
  const [retentionPruneBusy, setRetentionPruneBusy] = useState(false)
  const [retentionPruneMessage, setRetentionPruneMessage] = useState<string | null>(null)
  const [retentionPruneError, setRetentionPruneError] = useState<string | null>(null)
  const [retentionAudit, setRetentionAudit] = useState<RetentionAuditData | null>(null)
  const [retentionAuditLoading, setRetentionAuditLoading] = useState(false)
  const [retentionAuditError, setRetentionAuditError] = useState<string | null>(null)
  const [auditActor, setAuditActor] = useState('')
  const [auditDryRun, setAuditDryRun] = useState('all')
  const [auditFrom, setAuditFrom] = useState('')
  const [auditTo, setAuditTo] = useState('')
  const [auditEventId, setAuditEventId] = useState('')
  const [auditMinCount, setAuditMinCount] = useState('')
  const [auditMaxCount, setAuditMaxCount] = useState('')
  const [auditTrigger, setAuditTrigger] = useState('all')
  const [auditPage, setAuditPage] = useState(1)
  const [scheduleEdit, setScheduleEdit] = useState<{ intervalMinutes: string; orphanMaxAgeHours: string; dryRun: boolean; enabled: boolean; alarmAfterIntervals: string; alarmEscalationIntervals: string; alarmWebhookTemplate: string; alarmPagingTemplate: string; windowsJson: string; stateLimitsJson: string } | null>(null)
  const [r543Form, setR543Form] = useState({ level3: '4', quiet: '[]', rules: '[]', merge: false, comment: '' })
  const [r544Form, setR544Form] = useState({ exceptionWindows: '[]', maintenanceWindows: '[]', l3Routes: '', dualApproval: false })
  const [r544Progress, setR544Progress] = useState<{ offset: number; segmentsCompleted: number; segmentsTotal: number; percent: number } | null>(null)
  const [r544Pending, setR544Pending] = useState<Array<Record<string, unknown>>>([])
  const [r544Ack, setR544Ack] = useState<string | null>(null)
  const [r544AuditExtra, setR544AuditExtra] = useState<{ annotations: Array<Record<string, unknown>>; anomalies: Array<Record<string, unknown>> }>({ annotations: [], anomalies: [] })
  const [r544ShareLink, setR544ShareLink] = useState('')
  const [auditPeriods, setAuditPeriods] = useState('')
  const [scheduleBusy, setScheduleBusy] = useState(false)
  const [scheduleMessage, setScheduleMessage] = useState<string | null>(null)
  const [scheduleError, setScheduleError] = useState<string | null>(null)
  const [scheduleConfirmRun, setScheduleConfirmRun] = useState(false)
  const [scheduleHistory, setScheduleHistory] = useState<Array<{ eventId: string; name?: string; ts: string; actor?: string; comment?: string | null; changed?: string[]; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null; restorable?: boolean; restoredFromEventId?: string | null }>>([])
  const [scheduleRestoreTarget, setScheduleRestoreTarget] = useState<string | null>(null)
  const [scheduleRestoreBusy, setScheduleRestoreBusy] = useState(false)
  const [archiveResignBusy, setArchiveResignBusy] = useState(false)
  const [archiveResignMessage, setArchiveResignMessage] = useState<string | null>(null)
  const [archiveResignError, setArchiveResignError] = useState<string | null>(null)
  const [auditActorTokenId, setAuditActorTokenId] = useState('')
  const [auditCompareFrom, setAuditCompareFrom] = useState('')
  const [auditCompareTo, setAuditCompareTo] = useState('')
  const [auditCursor, setAuditCursor] = useState<{ direction: 'before' | 'after'; token: string } | null>(null)
  const [auditGroup, setAuditGroup] = useState<'actor' | 'trigger' | 'token'>('actor')
  const [auditViewName, setAuditViewName] = useState('')
  const [auditViews, setAuditViews] = useState<Array<Record<string, unknown>>>([])
  const [auditViewMessage, setAuditViewMessage] = useState<string | null>(null)
  const [alarmDeliveries, setAlarmDeliveries] = useState<{ deliveries?: Array<Record<string, unknown>>; queued?: Array<Record<string, unknown>>; deadLetters?: Array<Record<string, unknown>> } | null>(null)
  const [alarmBusy, setAlarmBusy] = useState(false)
  const [alarmMessage, setAlarmMessage] = useState<string | null>(null)
  const [schedulePreview, setSchedulePreview] = useState<{ previewHash: string; diff: Array<{ field: string; before: unknown; after: unknown }> } | null>(null)
  const [scheduleBulkConfirm, setScheduleBulkConfirm] = useState(false)
  const RETENTION_AUDIT_PAGE_SIZE = 5

  const loadSlaExports = async (): Promise<void> => {
    try {
      const result = await apiRequest<SlaExportsData>('/api/observability/sla/queue/metrics/exports?limit=10')
      setSlaExports(result)
      setSlaExportsError(null)
      const schedule = result.retention?.schedule
      if (schedule) {
        setScheduleEdit((prev) => prev ?? {
          intervalMinutes: String(schedule.intervalMinutes ?? Math.round((schedule.intervalMs ?? 21_600_000) / 60_000)),
          orphanMaxAgeHours: String(schedule.orphanMaxAgeHours ?? Math.round(((schedule.orphanMaxAgeMs ?? 86_400_000) / 3_600_000) * 100) / 100),
          dryRun: schedule.dryRun !== false,
          enabled: schedule.enabled !== false,
          alarmAfterIntervals: String(schedule.config?.alarmAfterIntervals ?? schedule.alarm?.thresholdIntervals ?? 2),
          alarmEscalationIntervals: String(schedule.config?.alarmEscalationIntervals ?? 2),
          alarmWebhookTemplate: schedule.config?.alarmChannelTemplates?.webhook ?? '',
          alarmPagingTemplate: schedule.config?.alarmChannelTemplates?.paging ?? '',
          windowsJson: JSON.stringify(schedule.config?.windows ?? [], null, 2),
          stateLimitsJson: JSON.stringify(schedule.config?.stateLimits ?? {}, null, 2),
        })
      }
      try {
        const scheduleData = await apiRequest<{ history?: typeof scheduleHistory; schedule?: NonNullable<RetentionStatus['schedule']>; config?: NonNullable<RetentionStatus['schedule']>['config'] }>('/api/observability/retention/schedule')
        if (Array.isArray(scheduleData.history)) setScheduleHistory(scheduleData.history)
        if (scheduleData.config) {
          const r543cfg = scheduleData.config as unknown as { alarmLevel3Intervals?: number; alarmQuietWindows?: unknown; alarmTemplateRules?: unknown }
          setR543Form((prev) => ({ ...prev, level3: String(r543cfg.alarmLevel3Intervals || prev.level3), quiet: JSON.stringify(r543cfg.alarmQuietWindows ?? [], null, 2), rules: JSON.stringify(r543cfg.alarmTemplateRules ?? [], null, 2) }))
          setScheduleEdit((prev) => ({
            intervalMinutes: prev?.intervalMinutes ?? String(scheduleData.config?.intervalMinutes ?? 360),
            orphanMaxAgeHours: prev?.orphanMaxAgeHours ?? String(scheduleData.config?.orphanMaxAgeHours ?? 24),
            dryRun: prev?.dryRun ?? scheduleData.config?.dryRun !== false,
            enabled: prev?.enabled ?? scheduleData.config?.enabled !== false,
            alarmAfterIntervals: prev?.alarmAfterIntervals ?? String(scheduleData.config?.alarmAfterIntervals ?? 2),
            alarmEscalationIntervals: String(scheduleData.config?.alarmEscalationIntervals ?? prev?.alarmEscalationIntervals ?? 2),
            alarmWebhookTemplate: scheduleData.config?.alarmChannelTemplates?.webhook ?? prev?.alarmWebhookTemplate ?? '',
            alarmPagingTemplate: scheduleData.config?.alarmChannelTemplates?.paging ?? prev?.alarmPagingTemplate ?? '',
            windowsJson: JSON.stringify(scheduleData.config?.windows ?? [], null, 2),
            stateLimitsJson: JSON.stringify(scheduleData.config?.stateLimits ?? {}, null, 2),
          }))
        }
        void loadRetentionAuditViews()
        void loadAlarmDeliveries()
        if (scheduleData.schedule) {
          setSlaExports((prev) => prev?.retention ? { ...prev, retention: { ...prev.retention, schedule: scheduleData.schedule } } : prev)
        }
      } catch { /* schedule history is optional */ }
    } catch {
      setSlaExportsError(__t('slaQueue.exportsError'))
    }
  }

  const loadRetentionAudit = async (
    page = auditPage,
    filters?: { actor?: string; actorTokenId?: string; dryRun?: string; from?: string; to?: string; eventId?: string; minCount?: string; maxCount?: string; trigger?: string },
    cursor: { direction: 'before' | 'after'; token: string } | null = auditCursor,
  ): Promise<void> => {
    setRetentionAuditLoading(true)
    try {
      const params = new URLSearchParams()
      if (cursor?.token) {
        params.set(cursor.direction, cursor.token)
        params.set('limit', String(RETENTION_AUDIT_PAGE_SIZE))
      } else {
        params.set('page', String(Math.max(1, page)))
        params.set('limit', String(RETENTION_AUDIT_PAGE_SIZE))
      }
      const actor = (filters?.actor ?? auditActor).trim()
      const actorTokenId = (filters?.actorTokenId ?? auditActorTokenId).trim()
      const dryRun = filters?.dryRun ?? auditDryRun
      const from = (filters?.from ?? auditFrom).trim()
      const to = (filters?.to ?? auditTo).trim()
      const eventId = (filters?.eventId ?? auditEventId).trim()
      const minCount = (filters?.minCount ?? auditMinCount).trim()
      const maxCount = (filters?.maxCount ?? auditMaxCount).trim()
      const trigger = filters?.trigger ?? auditTrigger
      if (actor) params.set('actor', actor)
      if (actorTokenId) params.set('actorTokenId', actorTokenId)
      if (trigger === 'operator' || trigger === 'schedule') params.set('trigger', trigger)
      if (dryRun === 'true') params.set('dryRun', 'true')
      else if (dryRun === 'false') params.set('dryRun', 'false')
      if (from) params.set('from', from)
      if (to) params.set('to', to)
      if (eventId) params.set('eventId', eventId)
      if (minCount) params.set('minCount', minCount)
      if (maxCount) params.set('maxCount', maxCount)
      if (auditPeriods.trim()) params.set('periods', auditPeriods.trim())
      const result = await apiRequest<RetentionAuditData>(`/api/observability/retention/audit?${params.toString()}`)
      setRetentionAudit(result)
      setRetentionAuditError(null)
    } catch {
      setRetentionAuditError(__t('retention.auditError'))
    } finally {
      setRetentionAuditLoading(false)
    }
  }

  const applyRetentionAuditFilters = (): void => {
    setAuditCursor(null)
    setAuditPage(1)
    void loadRetentionAudit(1, undefined, null)
  }

  const resetRetentionAuditFilters = (): void => {
    setAuditActor('')
    setAuditActorTokenId('')
    setAuditCompareFrom('')
    setAuditCompareTo('')
    setAuditDryRun('all')
    setAuditFrom('')
    setAuditTo('')
    setAuditEventId('')
    setAuditMinCount('')
    setAuditMaxCount('')
    setAuditTrigger('all')
    setAuditCursor(null)
    setAuditPage(1)
    void loadRetentionAudit(1, { actor: '', actorTokenId: '', dryRun: 'all', from: '', to: '', eventId: '', minCount: '', maxCount: '', trigger: 'all' }, null)
  }

  const downloadRetentionAudit = async (format: 'csv' | 'json' | 'ndjson' | 'actor-summary' | 'actor-compare' | 'xlsx' | 'compare-xlsx' | 'compare-json'): Promise<void> => {
    try {
      const token = getMemoryBearerToken()
      const params = new URLSearchParams(
        format === 'actor-summary' ? { format: 'csv', summary: auditGroup }
          : format === 'actor-compare' ? { format: 'csv', summary: auditGroup, compare: 'periods', groupBy: auditGroup }
            : format === 'xlsx' ? { format: 'xlsx', summary: auditGroup }
              : format === 'compare-xlsx' ? { format: 'xlsx', compare: 'periods', groupBy: auditGroup }
                : format === 'compare-json' ? { format: 'json', compare: 'periods', groupBy: auditGroup }
                  : { format },
      )
      const actor = auditActor.trim()
      const actorTokenId = auditActorTokenId.trim()
      const compareFrom = auditCompareFrom.trim()
      const compareTo = auditCompareTo.trim()
      const dryRun = auditDryRun
      const from = auditFrom.trim()
      const to = auditTo.trim()
      const eventId = auditEventId.trim()
      const minCount = auditMinCount.trim()
      const maxCount = auditMaxCount.trim()
      if (auditTrigger === 'operator' || auditTrigger === 'schedule') params.set('trigger', auditTrigger)
      if (actor) params.set('actor', actor)
      if (actorTokenId) params.set('actorTokenId', actorTokenId)
      if (dryRun === 'true') params.set('dryRun', 'true')
      else if (dryRun === 'false') params.set('dryRun', 'false')
      if (from) params.set('from', from)
      if (to) params.set('to', to)
      if (format === 'actor-compare' || format === 'compare-xlsx' || format === 'compare-json') {
        if (compareFrom) params.set('compareFrom', compareFrom)
        if (compareTo) params.set('compareTo', compareTo)
      }
      if (eventId) params.set('eventId', eventId)
      if (minCount) params.set('minCount', minCount)
      if (maxCount) params.set('maxCount', maxCount)
      if (auditPeriods.trim()) params.set('periods', auditPeriods.trim())
      const response = await fetch(`/api/observability/retention/audit?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const ext = format === 'xlsx' || format === 'compare-xlsx' ? 'xlsx' : format === 'compare-json' ? 'json' : 'csv'
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? (format === 'actor-summary' ? 'retention-audit-actors.csv' : format === 'actor-compare' ? 'retention-audit-compare.csv' : `retention-audit.${ext}`)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 0)
    } catch {
      setRetentionAuditError(__t('retention.auditError'))
    }
  }

  type ScheduleForm = { intervalMinutes: string; orphanMaxAgeHours: string; dryRun: boolean; enabled: boolean; alarmAfterIntervals: string; alarmEscalationIntervals: string; alarmWebhookTemplate: string; alarmPagingTemplate: string; windowsJson: string; stateLimitsJson: string }
  const scheduleFormFallback = (): ScheduleForm => {
    const schedule = slaExports?.retention?.schedule
    return {
      intervalMinutes: String(schedule?.intervalMinutes ?? Math.round((schedule?.intervalMs ?? 21_600_000) / 60_000)),
      orphanMaxAgeHours: String(schedule?.orphanMaxAgeHours ?? Math.round(((schedule?.orphanMaxAgeMs ?? 86_400_000) / 3_600_000) * 100) / 100),
      dryRun: schedule?.dryRun !== false,
      enabled: schedule?.enabled !== false,
      alarmAfterIntervals: String(schedule?.config?.alarmAfterIntervals ?? schedule?.alarm?.thresholdIntervals ?? 2),
      alarmEscalationIntervals: String(schedule?.config?.alarmEscalationIntervals ?? 2),
      alarmWebhookTemplate: schedule?.config?.alarmChannelTemplates?.webhook ?? '',
      alarmPagingTemplate: schedule?.config?.alarmChannelTemplates?.paging ?? '',
      windowsJson: JSON.stringify(schedule?.config?.windows ?? [], null, 2),
      stateLimitsJson: JSON.stringify(schedule?.config?.stateLimits ?? {}, null, 2),
    }
  }

  const patchScheduleEdit = (patch: Partial<ScheduleForm>): void => {
    setScheduleEdit({ ...(scheduleEdit ?? scheduleFormFallback()), ...patch })
    setSchedulePreview(null)
    setScheduleBulkConfirm(false)
  }

  const buildSchedulePatch = (form: ScheduleForm): { ok: true; body: Record<string, unknown> } | { ok: false } => {
    const intervalMinutes = Number(form.intervalMinutes)
    const orphanMaxAgeHours = Number(form.orphanMaxAgeHours)
    const alarmAfterIntervals = Number(form.alarmAfterIntervals)
    const alarmEscalationIntervals = Number(form.alarmEscalationIntervals)
    if (!Number.isFinite(intervalMinutes) || intervalMinutes <= 0 || !Number.isFinite(orphanMaxAgeHours) || orphanMaxAgeHours <= 0 ||
      !Number.isInteger(alarmAfterIntervals) || alarmAfterIntervals < 1 || alarmAfterIntervals > 100 ||
      !Number.isInteger(alarmEscalationIntervals) || alarmEscalationIntervals < 1 || alarmEscalationIntervals > 100) return { ok: false }
    let windows: unknown
    let stateLimits: unknown
    let quiet: unknown
    let rules: unknown
    let exceptionWindows: unknown
    let maintenanceWindows: unknown
    const r543Level3 = Number(r543Form.level3)
    if (!Number.isInteger(r543Level3) || r543Level3 < 1 || r543Level3 > 100) return { ok: false }
    const l3Routes = r544Form.l3Routes.split(',').map((entry) => entry.trim()).filter(Boolean)
    try {
      windows = JSON.parse(form.windowsJson || '[]')
      stateLimits = JSON.parse(form.stateLimitsJson || '{}')
      quiet = JSON.parse(r543Form.quiet || '[]')
      rules = JSON.parse(r543Form.rules || '[]')
      exceptionWindows = JSON.parse(r544Form.exceptionWindows || '[]')
      maintenanceWindows = JSON.parse(r544Form.maintenanceWindows || '[]')
      if (!Array.isArray(windows) || !stateLimits || typeof stateLimits !== 'object' || Array.isArray(stateLimits) || !Array.isArray(quiet) || !Array.isArray(rules) || !Array.isArray(exceptionWindows) || !Array.isArray(maintenanceWindows)) return { ok: false }
    } catch { return { ok: false } }
    return {
      ok: true,
      body: {
        intervalMinutes, orphanMaxAgeHours, dryRun: form.dryRun, enabled: form.enabled, alarmAfterIntervals, alarmEscalationIntervals,
        alarmChannelTemplates: { webhook: form.alarmWebhookTemplate, paging: form.alarmPagingTemplate },
        alarmLevel3Intervals: r543Level3, alarmQuietWindows: quiet, alarmTemplateRules: rules, stateLimitsMerge: r543Form.merge,
        exceptionWindows, alarmMaintenanceWindows: maintenanceWindows, alarmLevel3ExtraRoutes: l3Routes, scheduleDualApproval: r544Form.dualApproval,
        windows, stateLimits,
      },
    }
  }

  const saveScheduleConfig = async (): Promise<void> => {
    setScheduleBusy(true)
    setScheduleError(null)
    setScheduleMessage(null)
    try {
      const form = scheduleEdit ?? scheduleFormFallback()
      const built = buildSchedulePatch(form)
      if (!built.ok) {
        setScheduleError(__t('retention.scheduleConfigError'))
        return
      }
      const patch = built.body
      const alarmAfterIntervals = Number(patch.alarmAfterIntervals)
      const result = await apiRequest<{
        ok: boolean
        config: { intervalMinutes: number; orphanMaxAgeHours: number; dryRun: boolean; enabled: boolean; alarmAfterIntervals?: number; alarmEscalationIntervals?: number; alarmChannelTemplates?: { webhook?: string; paging?: string }; windows?: Array<Record<string, unknown>>; stateLimits?: Record<string, Record<string, number>>; updatedAt?: string | null; updatedBy?: string | null }
        schedule: NonNullable<RetentionStatus['schedule']>
        history?: typeof scheduleHistory
      }>('/api/observability/retention/schedule', { method: 'PUT', body: patch })
      setScheduleEdit({
        intervalMinutes: String(result.config.intervalMinutes),
        orphanMaxAgeHours: String(result.config.orphanMaxAgeHours),
        dryRun: result.config.dryRun === true,
        enabled: result.config.enabled === true,
        alarmAfterIntervals: String(result.config.alarmAfterIntervals ?? alarmAfterIntervals),
        alarmEscalationIntervals: String(result.config.alarmEscalationIntervals ?? form.alarmEscalationIntervals),
        alarmWebhookTemplate: result.config.alarmChannelTemplates?.webhook ?? form.alarmWebhookTemplate,
        alarmPagingTemplate: result.config.alarmChannelTemplates?.paging ?? form.alarmPagingTemplate,
        windowsJson: JSON.stringify(result.config.windows ?? [], null, 2),
        stateLimitsJson: JSON.stringify(result.config.stateLimits ?? {}, null, 2),
      })
      setSchedulePreview(null)
      setScheduleBulkConfirm(false)
      if (Array.isArray(result.history)) setScheduleHistory(result.history)
      setSlaExports((prev) => prev?.retention ? { ...prev, retention: { ...prev.retention, schedule: result.schedule } } : prev)
      setScheduleMessage(__t('retention.scheduleConfigSaved'))
    } catch {
      setScheduleError(__t('retention.scheduleConfigError'))
    } finally {
      setScheduleBusy(false)
    }
  }

  const runScheduleNow = async (): Promise<void> => {
    setScheduleBusy(true)
    setScheduleError(null)
    setScheduleMessage(null)
    try {
      const result = await apiRequest<{
        ok: boolean
        status?: string
        eventId?: string | null
        schedule: NonNullable<RetentionStatus['schedule']>
      }>('/api/observability/retention/schedule/run', { method: 'POST', body: { confirm: true } })
      setScheduleConfirmRun(false)
      setSlaExports((prev) => prev?.retention ? { ...prev, retention: { ...prev.retention, schedule: result.schedule } } : prev)
      setScheduleMessage(__t('retention.scheduleRunDone', { status: result.status ?? 'ok', eventId: result.eventId ?? '-' }))
    } catch {
      setScheduleError(__t('retention.scheduleRunError'))
    } finally {
      setScheduleBusy(false)
    }
  }

  const restoreScheduleConfig = async (eventId: string): Promise<void> => {
    setScheduleRestoreBusy(true)
    setScheduleError(null)
    setScheduleMessage(null)
    try {
      const result = await apiRequest<{
        ok: boolean
        restored?: boolean
        eventId?: string | null
        config: { intervalMinutes: number; orphanMaxAgeHours: number; dryRun: boolean; enabled: boolean; alarmAfterIntervals?: number; alarmEscalationIntervals?: number; alarmChannelTemplates?: { webhook?: string; paging?: string }; windows?: Array<Record<string, unknown>>; stateLimits?: Record<string, Record<string, number>> }
        schedule: NonNullable<RetentionStatus['schedule']>
        history?: typeof scheduleHistory
      }>('/api/observability/retention/schedule/restore', { method: 'POST', body: { eventId, confirm: true } })
      setScheduleEdit({
        intervalMinutes: String(result.config.intervalMinutes),
        orphanMaxAgeHours: String(result.config.orphanMaxAgeHours),
        dryRun: result.config.dryRun === true,
        enabled: result.config.enabled === true,
        alarmAfterIntervals: String(result.config.alarmAfterIntervals ?? 2),
        alarmEscalationIntervals: String((result.config as { alarmEscalationIntervals?: number }).alarmEscalationIntervals ?? 2),
        alarmWebhookTemplate: (result.config.alarmChannelTemplates as { webhook?: string } | undefined)?.webhook ?? '',
        alarmPagingTemplate: (result.config.alarmChannelTemplates as { paging?: string } | undefined)?.paging ?? '',
        windowsJson: JSON.stringify((result.config as { windows?: unknown[] }).windows ?? [], null, 2),
        stateLimitsJson: JSON.stringify((result.config as { stateLimits?: unknown }).stateLimits ?? {}, null, 2),
      })
      setSchedulePreview(null)
      setScheduleBulkConfirm(false)
      setSlaExports((prev) => prev?.retention ? { ...prev, retention: { ...prev.retention, schedule: result.schedule } } : prev)
      if (Array.isArray(result.history)) setScheduleHistory(result.history)
      setScheduleRestoreTarget(null)
      setScheduleMessage(__t('retention.scheduleRestoreDone', { eventId: result.eventId ?? '-' }))
    } catch {
      setScheduleError(__t('retention.scheduleRestoreError'))
    } finally {
      setScheduleRestoreBusy(false)
    }
  }

  const loadRetentionAuditViews = async (): Promise<void> => {
    try {
      const result = await apiRequest<{ views?: Array<Record<string, unknown>> }>('/api/observability/retention/audit/views')
      setAuditViews(Array.isArray(result.views) ? result.views : [])
    } catch { /* views are optional */ }
  }

  const saveRetentionAuditView = async (): Promise<void> => {
    const name = auditViewName.trim()
    if (!name) { setAuditViewMessage(__t('retention.auditViewError')); return }
    try {
      await apiRequest('/api/observability/retention/audit/views', {
        method: 'POST',
        body: {
          name, actor: auditActor, actorTokenId: auditActorTokenId, dryRun: auditDryRun === 'all' ? null : auditDryRun === 'true',
          from: auditFrom, to: auditTo, eventId: auditEventId, minCount: auditMinCount, maxCount: auditMaxCount,
          trigger: auditTrigger === 'all' ? null : auditTrigger, summary: auditGroup, groupBy: auditGroup, format: auditGroup === 'actor' ? 'csv' : 'xlsx',
          compareFrom: auditCompareFrom, compareTo: auditCompareTo,
        },
      })
      setAuditViewName('')
      setAuditViewMessage(__t('retention.auditViewSaved'))
      await loadRetentionAuditViews()
    } catch { setAuditViewMessage(__t('retention.auditViewError')) }
  }

  const applyRetentionAuditView = (view: Record<string, unknown>): void => {
    const str = (key: string): string => (typeof view[key] === 'string' ? String(view[key]) : '')
    const next = {
      actor: str('actor'), actorTokenId: str('actorTokenId'), dryRun: typeof view.dryRun === 'boolean' ? String(view.dryRun) : 'all',
      from: str('from'), to: str('to'), eventId: str('eventId'), minCount: typeof view.minCount === 'number' ? String(view.minCount) : '',
      maxCount: typeof view.maxCount === 'number' ? String(view.maxCount) : '', trigger: str('trigger') || 'all',
      compareFrom: str('compareFrom'), compareTo: str('compareTo'),
    }
    setAuditActor(next.actor)
    setAuditActorTokenId(next.actorTokenId)
    setAuditDryRun(next.dryRun)
    setAuditFrom(next.from)
    setAuditTo(next.to)
    setAuditEventId(next.eventId)
    setAuditMinCount(next.minCount)
    setAuditMaxCount(next.maxCount)
    setAuditTrigger(next.trigger)
    setAuditCompareFrom(next.compareFrom)
    setAuditCompareTo(next.compareTo)
    if (view.groupBy === 'actor' || view.groupBy === 'trigger' || view.groupBy === 'token') setAuditGroup(view.groupBy)
    setAuditCursor(null)
    setAuditPage(1)
    void loadRetentionAudit(1, next, null)
  }

  const shareRetentionAuditView = async (view: Record<string, unknown>): Promise<void> => {
    const id = typeof view.id === 'string' ? view.id : ''
    if (!id) return
    try {
      await apiRequest(`/api/observability/retention/audit/views/${encodeURIComponent(id)}/share`, { method: 'POST', body: { shared: view.shared !== true } })
      await loadRetentionAuditViews()
    } catch { setAuditViewMessage(__t('retention.auditViewError')) }
  }

  const deleteRetentionAuditView = async (id: string): Promise<void> => {
    try {
      await apiRequest(`/api/observability/retention/audit/views/${encodeURIComponent(id)}`, { method: 'DELETE' })
      await loadRetentionAuditViews()
    } catch { setAuditViewMessage(__t('retention.auditViewError')) }
  }

  const loadAlarmDeliveries = async (): Promise<void> => {
    try {
      const result = await apiRequest<{ deliveries?: Array<Record<string, unknown>>; queued?: Array<Record<string, unknown>>; deadLetters?: Array<Record<string, unknown>> }>('/api/observability/retention/schedule/alarm/deliveries')
      setAlarmDeliveries(result)
    } catch { setAlarmMessage(__t('retention.alarmDeliveriesError')) }
  }

  const retryAlarmDelivery = async (id: string): Promise<void> => {
    setAlarmBusy(true)
    setAlarmMessage(null)
    try {
      await apiRequest(`/api/observability/retention/schedule/alarm/retry/${encodeURIComponent(id)}`, { method: 'POST', body: {} })
      setAlarmMessage(__t('retention.alarmDeliveriesRetried'))
      await loadAlarmDeliveries()
    } catch { setAlarmMessage(__t('retention.alarmDeliveriesError')) } finally { setAlarmBusy(false) }
  }

  const escalateRetentionAlarm = async (level: 2 | 3 = 2): Promise<void> => {
    setAlarmBusy(true)
    setAlarmMessage(null)
    try {
      const result = await apiRequest<{ schedule?: NonNullable<RetentionStatus['schedule']>; level2Sent?: boolean; level3Sent?: boolean }>('/api/observability/retention/schedule/alarm/escalate', { method: 'POST', body: { level } })
      setSlaExports((prev) => prev?.retention ? { ...prev, retention: { ...prev.retention, schedule: result.schedule ?? prev.retention.schedule } } : prev)
      setAlarmMessage(__t('retention.alarmDeliveriesEscalated', { sent: result.level2Sent || result.level3Sent ? __t('retention.yes') : __t('retention.no') }))
      await loadAlarmDeliveries()
    } catch { setAlarmMessage(__t('retention.alarmDeliveriesError')) } finally { setAlarmBusy(false) }
  }

  const loadArchiveImportProgress = async (): Promise<void> => {
    try {
      const result = await apiRequest<{ latest?: { offset?: number; segmentsCompleted?: number; segmentsTotal?: number; percent?: number } | null }>('/api/observability/retention/tasks-archive/import-progress')
      const latest = result.latest ?? null
      setR544Progress({ offset: Number(latest?.offset ?? 0), segmentsCompleted: Number(latest?.segmentsCompleted ?? 0), segmentsTotal: Number(latest?.segmentsTotal ?? 0), percent: Number(latest?.percent ?? 0) })
    } catch { setR544Progress({ offset: 0, segmentsCompleted: 0, segmentsTotal: 0, percent: 0 }) }
  }
  const ackRetentionAlarm = async (): Promise<void> => {
    try {
      const result = await apiRequest<{ alarm?: Record<string, unknown>; schedule?: NonNullable<RetentionStatus['schedule']> }>('/api/observability/retention/schedule/alarm/ack', { method: 'POST', body: { note: r543Form.comment } })
      setSlaExports((prev) => prev?.retention ? { ...prev, retention: { ...prev.retention, schedule: result.schedule ?? prev.retention.schedule } } : prev)
      setR544Ack(__t('retention.alarmAckDone'))
    } catch { setR544Ack(__t('retention.alarmDeliveriesError')) }
  }
  const loadSchedulePending = async (): Promise<void> => {
    try {
      const result = await apiRequest<{ requests?: Array<Record<string, unknown>> }>('/api/observability/retention/schedule/approvals/pending')
      setR544Pending(Array.isArray(result.requests) ? result.requests : [])
    } catch { setR544Pending([]) }
  }
  const approvePendingSchedule = async (id: string): Promise<void> => {
    try {
      await apiRequest(`/api/observability/retention/schedule/apply/${encodeURIComponent(id)}/approve`, { method: 'POST', body: {} })
      await loadSchedulePending()
    } catch { setScheduleError(__t('retention.scheduleBulkError')) }
  }
  const loadR544AuditExtra = async (): Promise<void> => {
    try {
      const [annotations, anomalies] = await Promise.all([
        apiRequest<{ annotations?: Array<Record<string, unknown>> }>('/api/observability/retention/audit/annotations'),
        apiRequest<{ anomalies?: Array<Record<string, unknown>> }>('/api/observability/retention/audit/anomalies'),
      ])
      setR544AuditExtra({ annotations: annotations.annotations ?? [], anomalies: anomalies.anomalies ?? [] })
    } catch { setR544AuditExtra({ annotations: [], anomalies: [] }) }
  }
  const annotateAuditEvent = async (eventId: string): Promise<void> => {
    try {
      await apiRequest('/api/observability/retention/audit/annotations', { method: 'POST', body: { eventId, note: r543Form.comment || __t('retention.auditAnnotate') } })
      await loadR544AuditExtra()
    } catch { setR544Ack(__t('retention.auditViewError')) }
  }
  const shareAuditViewLink = async (viewId: string): Promise<void> => {
    try {
      const result = await apiRequest<{ url?: string }>(`/api/observability/retention/audit/views/${encodeURIComponent(viewId)}/share-link`, { method: 'POST', body: { ttlSeconds: 3600 } })
      setR544ShareLink(result.url ?? '')
      await loadR544AuditExtra()
    } catch { setR544Ack(__t('retention.auditViewError')) }
  }
  const previewScheduleConfig = async (): Promise<void> => {
    setScheduleBusy(true)
    setScheduleError(null)
    setScheduleMessage(null)
    try {
      const built = buildSchedulePatch(scheduleEdit ?? scheduleFormFallback())
      if (!built.ok) { setScheduleError(__t('retention.scheduleJsonError')); return }
      const result = await apiRequest<{ previewHash: string; diff?: Array<{ field: string; before: unknown; after: unknown }>; changed?: string[] }>('/api/observability/retention/schedule/preview', { method: 'POST', body: { changes: built.body } })
      setSchedulePreview({ previewHash: result.previewHash, diff: Array.isArray(result.diff) ? result.diff : [] })
      setScheduleBulkConfirm(false)
      setScheduleMessage(__t('retention.schedulePreviewReady', { changed: (result.changed ?? []).join(', ') || '-' }))
    } catch { setScheduleError(__t('retention.schedulePreviewError')) } finally { setScheduleBusy(false) }
  }

  const approveScheduleChanges = async (): Promise<void> => {
    if (!schedulePreview) return
    setScheduleBusy(true)
    setScheduleError(null)
    setScheduleMessage(null)
    try {
      const built = buildSchedulePatch(scheduleEdit ?? scheduleFormFallback())
      if (!built.ok) { setScheduleError(__t('retention.scheduleJsonError')); return }
      const result = await apiRequest<{
        applied?: boolean; previewHash?: string; config: NonNullable<RetentionStatus['schedule']>['config']; schedule: NonNullable<RetentionStatus['schedule']>; history?: typeof scheduleHistory
      }>('/api/observability/retention/schedule/apply', { method: 'POST', body: { changes: built.body, previewHash: schedulePreview.previewHash, confirm: true, comment: r543Form.comment } })
      const config = result.config ?? {}
      setScheduleEdit({
        intervalMinutes: String(config.intervalMinutes ?? 360), orphanMaxAgeHours: String(config.orphanMaxAgeHours ?? 24),
        dryRun: config.dryRun === true, enabled: config.enabled === true,
        alarmAfterIntervals: String(config.alarmAfterIntervals ?? 2), alarmEscalationIntervals: String(config.alarmEscalationIntervals ?? 2),
        alarmWebhookTemplate: config.alarmChannelTemplates?.webhook ?? '', alarmPagingTemplate: config.alarmChannelTemplates?.paging ?? '',
        windowsJson: JSON.stringify(config.windows ?? [], null, 2), stateLimitsJson: JSON.stringify(config.stateLimits ?? {}, null, 2),
      })
      if (Array.isArray(result.history)) setScheduleHistory(result.history)
      setSlaExports((prev) => prev?.retention ? { ...prev, retention: { ...prev.retention, schedule: result.schedule } } : prev)
      setSchedulePreview(null)
      setScheduleBulkConfirm(false)
      setScheduleMessage(__t('retention.scheduleBulkDone'))
    } catch { setScheduleError(__t('retention.scheduleBulkError')) } finally { setScheduleBusy(false) }
  }

  const resignTaskArchive = async (): Promise<void> => {
    setArchiveResignBusy(true)
    setArchiveResignError(null)
    setArchiveResignMessage(null)
    try {
      const result = await apiRequest<{ ok: boolean; resigned?: boolean; eventId?: string | null; skipped?: string | null; state?: Record<string, unknown> }>('/api/observability/retention/tasks-archive/resign', { method: 'POST', body: {} })
      setSlaExports((prev) => {
        if (!prev?.retention?.tasks?.archive) return prev
        const archive = { ...prev.retention.tasks.archive, resign: (result.state ?? prev.retention.tasks.archive.resign) as typeof prev.retention.tasks.archive.resign }
        return { ...prev, retention: { ...prev.retention, tasks: { ...prev.retention.tasks, archive } } }
      })
      setArchiveResignMessage(__t('retention.archiveResignDone', { eventId: result.eventId ?? '-' }))
    } catch {
      setArchiveResignError(__t('retention.archiveResignError'))
    } finally {
      setArchiveResignBusy(false)
    }
  }

  const downloadRetentionOrphans = async (format: 'csv' | 'json'): Promise<void> => {
    try {
      const token = getMemoryBearerToken()
      const response = await fetch(`/api/observability/retention/orphans?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `retention-orphans.${format}`
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 0)
    } catch {
      setRetentionPruneError(__t('retention.auditError'))
    }
  }

  const runRetentionPrune = async (dryRun: boolean): Promise<void> => {
    setRetentionPruneBusy(true)
    setRetentionPruneError(null)
    try {
      const result = await apiRequest<RetentionPruneResult>('/api/observability/retention/prune', { method: 'POST', body: { dryRun } })
      setRetentionPrune(result)
      const actions = result.actions ?? {}
      const values = Object.values(actions)
      const num = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0
      const params = {
        states: formatNumber(values.filter((action) => action.changed === true).length),
        entries: formatNumber(num(actions.chain?.droppedEntries)),
        files: formatNumber(num(actions.exports?.droppedFiles)),
        tasks: formatNumber(num(actions.tasks?.dropped)),
        archived: formatNumber(num(actions.tasks?.archived)),
      }
      setRetentionPruneMessage(dryRun ? __t('retention.prunePreview', params) : __t('retention.pruneDone', params))
      setAuditCursor(null)
      setAuditPage(1)
      await loadSlaExports()
      await loadRetentionAudit(1, undefined, null)
    } catch {
      setRetentionPruneError(__t('retention.pruneError'))
    } finally {
      setRetentionPruneBusy(false)
    }
  }

  const createSlaExport = async (): Promise<void> => {
    setSlaExportBusy(true)
    try {
      await apiRequest('/api/observability/sla/queue/metrics/export', { method: 'POST', body: { format: 'json' } })
      setSlaExportMessage(__t('slaQueue.exportDone'))
      await loadSlaExports()
    } catch {
      setSlaExportsError(__t('slaQueue.exportError'))
    } finally {
      setSlaExportBusy(false)
    }
  }

  const loadSlaQueue = async (): Promise<void> => {
    try {
      const result = await apiRequest<SlaQueueData>('/api/observability/sla/queue?limit=20')
      setSlaQueue(result)
      setSlaQueueError(null)
    } catch {
      setSlaQueueError(__t('slaQueue.loadError'))
    }
  }

  const retryJob = async (id: string): Promise<void> => {
    setRetryBusy(id)
    try {
      const result = await apiRequest<{ record: { outcome: string } }>(`/api/observability/sla/queue/${encodeURIComponent(id)}/retry`, {
        method: 'POST',
        body: {},
      })
      setRetryMessage(__t('slaQueue.retried', { outcome: result.record?.outcome ?? 'unknown' }))
      setSlaQueueError(null)
      await loadSlaQueue()
    } catch {
      setSlaQueueError(__t('slaQueue.retryError'))
    } finally {
      setRetryBusy(null)
    }
  }

  const requeueDeadLetters = async (): Promise<void> => {
    setRequeueBusy(true)
    try {
      const result = await apiRequest<{ requested: number; requeued: number; skippedFull: number }>('/api/observability/sla/queue/requeue', {
        method: 'POST',
        body: { confirm: true },
      })
      setRequeueMessage(__t('slaQueue.requeued', {
        requeued: result.requeued,
        requested: result.requested,
        skipped: result.skippedFull,
      }))
      setRequeueError(null)
      setRequeueConfirm(false)
      await loadSlaQueue()
    } catch {
      setRequeueError(__t('slaQueue.requeueError'))
    } finally {
      setRequeueBusy(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void apiRequest<EffectivenessTimeline>('/api/observability/recommendations/effectiveness?days=14')
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch(() => {
        if (!cancelled) setError(__t('learn.effectiveness.loadError'))
      })
    void apiRequest<OsirisTimeline>('/api/observability/osiris?windowMinutes=1440')
      .then((result) => {
        if (!cancelled) setOsiris(result)
      })
      .catch(() => {
        if (!cancelled) setOsirisError(__t('osiris.loadError'))
      })
    void loadSlaQueue()
    void loadSlaExports()
    void loadRetentionAudit(1)
    return () => {
      cancelled = true
    }
  }, [])

  const rows = (data?.buckets ?? []).filter((bucket) => bucket.recommendations > 0)
  return (
    <div data-effectiveness className="border border-line bg-surface px-2 py-2 text-micro">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono uppercase text-ph">{__t('learn.effectiveness.title')}</span>
        <span className="flex flex-wrap items-center gap-2 text-muted-ink">
          <span>{__t('learn.effectiveness.subtitle')}</span>
          <a data-effectiveness-export="csv" className="text-ph underline" href="/api/observability/recommendations/effectiveness?days=14&format=csv">CSV</a>
          <a data-effectiveness-export="md" className="text-ph underline" href="/api/observability/recommendations/effectiveness?days=14&format=md">MD</a>
        </span>
      </div>
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
      {data && (
        <>
          <p className="mt-1 font-mono text-ink">
            {__t('learn.effectiveness.totals', {
              recommendations: data.totals.recommendations,
              verified: data.totals.verified,
              effective: data.totals.effective,
              effectiveRate: data.totals.effectiveRatePct,
              regressed: data.totals.regressed,
            })}
          </p>
          <p className="text-muted-ink">
            {__t('learn.effectiveness.mean', {
              resolve: data.totals.meanResolutionMinutes,
              verify: data.totals.meanVerificationMinutes,
            })}
          </p>
          <p
            data-effectiveness-alert={data.alert?.active ? 'active' : 'inactive'}
            className={data.alert?.active ? 'mt-1 border border-danger/70 bg-danger/15 px-2 py-1 font-mono text-danger' : 'mt-1 text-muted-ink'}
          >
            {data.alert?.active
              ? __t('learn.effectiveness.alert', {
                  previous: data.alert.previousEffectiveRatePct,
                  recent: data.alert.recentEffectiveRatePct,
                  drop: data.alert.dropPct,
                  days: data.alert.consecutiveDecliningDays,
                })
              : __t('learn.effectiveness.alertNone', {
                  previous: data.alert?.previousEffectiveRatePct ?? 0,
                  recent: data.alert?.recentEffectiveRatePct ?? 0,
                })}
          </p>
          {(data.byKind?.length ?? 0) > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-1 font-mono">
              <span className="uppercase text-ph">{__t('learn.effectiveness.byKind')}</span>
              {(data.byKind ?? []).map((row) => (
                <span
                  key={row.kind}
                  data-effectiveness-kind={row.kind}
                  className="border border-line bg-raised px-1 text-ink"
                >
                  {__t('learn.effectiveness.kindRow', {
                    kind: row.kind,
                    recommendations: row.recommendations,
                    effectiveRate: row.effectiveRatePct,
                    regressed: row.regressed,
                  })}
                </span>
              ))}
            </div>
          )}
          {rows.length === 0 ? (
            <p className="mt-1 text-muted-ink">{__t('learn.effectiveness.empty')}</p>
          ) : (
            <div className="mt-1 overflow-x-auto">
              <table className="w-full border-collapse text-left font-mono">
                <thead>
                  <tr className="border-b border-line text-muted-ink">
                    <th scope="col" className="py-1 pr-2 font-medium">{__t('learn.effectiveness.col.day')}</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">{__t('learn.effectiveness.col.recs')}</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">{__t('learn.effectiveness.col.verified')}</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">{__t('learn.effectiveness.col.effective')}</th>
                    <th scope="col" className="py-1 text-right font-medium">{__t('learn.effectiveness.col.regressed')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((bucket) => (
                    <tr key={bucket.date} className="border-b border-line/60">
                      <td className="py-1 pr-2 text-ink">{bucket.date}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{bucket.recommendations}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{bucket.verified}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{bucket.effectiveRatePct}%</td>
                      <td className="py-1 text-right tabular-nums">{bucket.regressed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <div data-osiris className="mt-2 border-t border-line pt-2 text-micro">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-mono uppercase text-ph">{__t('osiris.title')}</span>
          <span className="text-muted-ink">{__t('osiris.subtitle')}</span>
        </div>
        {osirisError && <p role="alert" className="mt-1 text-danger">{osirisError}</p>}
        {osiris && (
          <>
            <p className="mt-1 font-mono text-ink">
              {__t('osiris.summary', {
                calls: osiris.summary.calls,
                errors: osiris.summary.errors,
                tokens: osiris.summary.tokens,
                cost: osiris.summary.costUsd.toFixed(4),
                tools: osiris.summary.tools,
              })}
            </p>
            {osiris.loop && (
              <div data-osiris-loop data-osiris-loop-rate={osiris.loop.totals.effectiveRatePct} className="mt-1 border border-line bg-raised px-2 py-1">
                <p className="font-mono text-ink">
                  {__t('osiris.loopSummary', {
                    total: osiris.loop.totals.total,
                    resolved: osiris.loop.totals.resolved,
                    verified: osiris.loop.totals.verified,
                    effective: osiris.loop.totals.effective,
                    rate: osiris.loop.totals.effectiveRatePct,
                  })}
                </p>
                <p
                  data-osiris-stalled={osiris.loop.totals.stalled}
                  className={osiris.loop.totals.stalled > 0 ? 'font-mono text-danger' : 'font-mono text-muted-ink'}
                >
                  {__t('osiris.stalledTitle', {
                    stalled: osiris.loop.totals.stalled,
                    threshold: osiris.loop.stallThresholdMinutes ?? 1440,
                  })}
                </p>
                {(osiris.loop.tasks ?? []).filter((task) => task.stalled).slice(0, 5).map((task) => (
                  <div key={task.id} data-osiris-stalled-task={task.id} className="font-mono text-danger">
                    {__t('osiris.stalledRow', {
                      id: task.id,
                      subject: task.subject,
                      status: task.status,
                      age: task.ageMinutes,
                    })}
                  </div>
                ))}
                {(osiris.stallHistory ?? []).length > 0 && (
                  <div data-osiris-stall-history={(osiris.stallHistory ?? []).length} className="mt-1 border-t border-line pt-1">
                    <p className="font-mono text-muted-ink">
                      {__t('osiris.stallHistoryTitle', { count: (osiris.stallHistory ?? []).length })}
                    </p>
                    {(osiris.stallHistory ?? []).slice(0, 6).map((alert) => (
                      <div key={`${alert.at}:${alert.taskId}:${alert.alertKind ?? alert.level ?? 1}`} data-osiris-stall-history-row={alert.taskId} className="font-mono text-ink">
                        {__t('osiris.stallHistoryRow', {
                          at: alert.at,
                          taskId: alert.taskId,
                          kind: alert.kind ?? alert.status,
                          level: alert.level ?? 1,
                          age: alert.ageMinutes,
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {osiris.tools.length === 0 ? (
              <p className="mt-1 text-muted-ink">{__t('osiris.empty')}</p>
            ) : (
              <div className="mt-1 flex flex-wrap gap-1 font-mono">
                {osiris.tools.slice(0, 8).map((row) => (
                  <span key={row.tool} data-osiris-tool={row.tool} className="border border-line bg-raised px-1 text-ink">
                    {__t('osiris.toolRow', {
                      tool: row.tool,
                      calls: row.calls,
                      errors: row.errors,
                      cost: row.costUsd.toFixed(4),
                    })}
                  </span>
                ))}
              </div>
            )}
            {osiris.recommendations.length > 0 && (
              <ul className="mt-1 space-y-0.5">
                {osiris.recommendations.slice(0, 5).map((rec) => (
                  <li key={rec.id} data-osiris-rec={rec.kind} className="text-ink">
                    <span className="font-mono uppercase text-ph">{rec.kind}</span> {rec.reason} {rec.action}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <div data-sla-queue className="mt-2 border-t border-line pt-2 text-micro">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-mono uppercase text-ph">{__t('slaQueue.title')}</span>
        </div>
        {slaQueueError && <p role="alert" className="mt-1 text-danger">{slaQueueError}</p>}
        {retryMessage && <p data-sla-queue-retry-message className="mt-1 text-ok">{retryMessage}</p>}
        {slaQueue && (
          <>
            <p className="mt-1 font-mono text-ink">
              {__t('slaQueue.summary', {
                queued: slaQueue.counts.queued,
                due: slaQueue.counts.due,
                dead: slaQueue.counts.deadLetters,
              })}
            </p>
            <p data-sla-metrics className="font-mono text-muted-ink">
              {__t('slaQueue.metrics', {
                delivered: slaQueue.metrics.delivered,
                retries: slaQueue.metrics.retries,
                dead: slaQueue.metrics.deadLettered,
                expired: slaQueue.metrics.expired,
              })}
            </p>
            {slaQueue.deadLetterAging.oldestAgeMs !== null && (
              <p data-sla-aging className="font-mono text-muted-ink">
                {__t('slaQueue.aging', {
                  minutes: Math.round(slaQueue.deadLetterAging.oldestAgeMs / 60_000),
                  days: Math.round(slaQueue.deadLetterAging.maxAgeMs / 86_400_000),
                })}
              </p>
            )}
            {requeueMessage && <p data-sla-requeue-message className="mt-1 text-ok">{requeueMessage}</p>}
            {requeueError && <p role="alert" className="mt-1 text-danger">{requeueError}</p>}
            {slaQueue.deadLetters.length > 0 && (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {!requeueConfirm ? (
                  <button
                    type="button"
                    data-sla-requeue-all
                    disabled={requeueBusy}
                    onClick={() => setRequeueConfirm(true)}
                    className="border border-ph-faint px-2 py-1 font-mono text-micro text-ph disabled:opacity-40"
                  >
                    {__t('slaQueue.requeueAll', { count: slaQueue.deadLetters.length })}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      data-sla-requeue-confirm
                      disabled={requeueBusy}
                      onClick={() => void requeueDeadLetters()}
                      className="border border-danger/70 bg-danger/15 px-2 py-1 font-mono text-micro text-danger disabled:opacity-40"
                    >
                      {__t('slaQueue.requeueConfirm', { count: slaQueue.deadLetters.length })}
                    </button>
                    <button
                      type="button"
                      data-sla-requeue-cancel
                      disabled={requeueBusy}
                      onClick={() => setRequeueConfirm(false)}
                      className="border border-ph-faint px-2 py-1 font-mono text-micro text-ph disabled:opacity-40"
                    >
                      {__t('slaQueue.requeueCancel')}
                    </button>
                  </>
                )}
              </div>
            )}
            {slaQueue.history.length > 0 && (
              <div data-sla-history className="mt-1 font-mono text-muted-ink">
                <span className="uppercase text-ph">{__t('slaQueue.historyTitle')}</span>
                {slaQueue.history.slice(0, 5).map((entry, index) => (
                  <div key={`${entry.at}-${entry.jobId}-${entry.action}-${index}`} data-sla-history-row={entry.action}>
                    {__t('slaQueue.historyRow', {
                      at: entry.at,
                      action: entry.action,
                      job: entry.jobId ?? '-',
                    })}
                  </div>
                ))}
              </div>
            )}
            {slaQueue.queued.length > 0 && (
              <div className="mt-1 space-y-0.5 font-mono">
                {slaQueue.queued.map((job) => (
                  <div key={job.id} data-sla-job={job.id} className="text-ink">
                    {__t('slaQueue.queuedRow', {
                      id: job.id,
                      event: job.event,
                      route: job.routeKey,
                      type: job.type,
                      attempts: job.attempts,
                      max: job.maxAttempts,
                      next: job.nextAttemptAt,
                    })}
                  </div>
                ))}
              </div>
            )}
            {slaQueue.deadLetters.length > 0 && (
              <div className="mt-1 space-y-1 font-mono">
                {slaQueue.deadLetters.map((job) => (
                  <div key={job.id} data-sla-dead-letter={job.id} className="flex flex-wrap items-center gap-2 text-danger">
                    <span>
                      {__t('slaQueue.deadRow', {
                        id: job.id,
                        event: job.event,
                        route: job.routeKey,
                        type: job.type,
                        attempts: job.attempts,
                        max: job.maxAttempts,
                        error: job.lastError ?? job.lastOutcome ?? 'unknown',
                      })}
                    </span>
                    <button
                      type="button"
                      data-sla-retry={job.id}
                      disabled={retryBusy === job.id}
                      onClick={() => void retryJob(job.id)}
                      className="inline-flex min-h-8 cursor-pointer items-center border border-ph-faint px-2 py-1 text-micro text-ph hover:bg-ph/15 disabled:cursor-default disabled:opacity-40"
                    >
                      {__t('slaQueue.retry')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        <div data-sla-metrics-exports className="mt-2 border-t border-line pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono uppercase text-ph">{__t('slaQueue.exportsTitle')}</span>
            <div className="flex flex-wrap items-center gap-2 font-mono text-micro">
              <a data-sla-metrics-export-link="json" className="text-ph underline" href="/api/observability/sla/queue/metrics?format=json">{__t('slaQueue.metricsJson')}</a>
              <a data-sla-metrics-export-link="prometheus" className="text-ph underline" href="/api/observability/sla/queue/metrics?format=prometheus">Prometheus</a>
              <button
                type="button"
                data-sla-export-create
                disabled={slaExportBusy}
                onClick={() => void createSlaExport()}
                className="border border-ph-faint px-2 py-1 text-micro text-ph disabled:opacity-40"
              >
                {__t('slaQueue.exportButton')}
              </button>
            </div>
          </div>
          {slaExportsError && <p role="alert" className="mt-1 text-danger">{slaExportsError}</p>}
          {slaExportMessage && <p data-sla-export-message className="mt-1 text-ok">{slaExportMessage}</p>}
          {slaExports && (
            <div className="mt-1 space-y-1 font-mono text-muted-ink">
              <div data-sla-chain-status={slaExports.chain?.ok ? 'ok' : 'broken'}>
                {__t('slaQueue.chainStatus', {
                  state: slaExports.chain?.ok ? __t('slaQueue.chainOk') : __t('slaQueue.chainBroken'),
                  checked: formatNumber(slaExports.chain?.checked ?? 0),
                  total: formatNumber(slaExports.totalEntries ?? 0),
                  file: slaExports.chainFile ?? 'sla-metrics-audit-chain.json',
                })}
                {slaExports.chain?.trimmedStart ? ` ${__t('slaQueue.chainTrimmed')}` : ''}
              </div>
              {(slaExports.exports ?? []).length === 0 && <div>{__t('slaQueue.exportsEmpty')}</div>}
              {(slaExports.exports ?? []).map((row) => (
                <div key={row.id ?? `${row.index}`} data-sla-export-row={row.id ?? row.index} className="flex flex-wrap items-center gap-2">
                  <span className="text-ink">
                    {__t('slaQueue.exportRow', {
                      index: formatNumber(row.index ?? 0),
                      id: row.id ?? '-',
                      format: row.format ?? '-',
                      at: row.createdAt ?? '-',
                      hash: (row.entryHash ?? '').slice(0, 12),
                      prev: (row.prevHash ?? '').slice(0, 12),
                    })}
                  </span>
                  <span data-sla-export-verified={row.verification?.ok ? 'ok' : 'bad'} className={row.verification?.ok ? 'text-ok' : 'text-danger'}>
                    {row.verification?.ok
                      ? __t('slaQueue.exportVerified')
                      : __t('slaQueue.exportInvalid', { reason: row.verification?.reason ?? 'invalid' })}
                  </span>
                  {row.downloadUrl && (
                    <a data-sla-export-download={row.id ?? ''} className="text-ph underline" href={row.downloadUrl} download>
                      {__t('slaQueue.exportDownload')}
                    </a>
                  )}
                </div>
              ))}
              {slaExports.retention && (
                <div data-retention-status className="mt-2 space-y-1 border-t border-line pt-2 font-mono text-micro text-muted-ink">
                  <div className="uppercase text-ph">{__t('retention.title')}</div>
                  <div data-retention-row="chain">
                    {__t('retention.chain', {
                      entries: formatNumber(slaExports.retention.chain?.entries ?? 0),
                      size: formatBytes(slaExports.retention.chain?.sizeBytes),
                      trimmed: retentionFlag(slaExports.retention.chain?.trimmedStart),
                      oldest: retentionTime(slaExports.retention.chain?.oldestAt),
                      newest: retentionTime(slaExports.retention.chain?.newestAt),
                    })}
                  </div>
                  <div data-retention-row="exports">
                    {__t('retention.exports', {
                      files: formatNumber(slaExports.retention.exports?.files ?? 0),
                      size: formatBytes(slaExports.retention.exports?.sizeBytes),
                      oldest: retentionTime(slaExports.retention.exports?.oldestAt),
                      newest: retentionTime(slaExports.retention.exports?.newestAt),
                    })}
                  </div>
                  <div data-retention-row="osiris">
                    {__t('retention.osiris', {
                      alerts: formatNumber(slaExports.retention.osirisStallAlerts?.alerts ?? 0),
                      size: formatBytes(slaExports.retention.osirisStallAlerts?.sizeBytes),
                      trimmed: retentionFlag(slaExports.retention.osirisStallAlerts?.trimmedStart),
                      oldest: retentionTime(slaExports.retention.osirisStallAlerts?.oldestAt),
                      newest: retentionTime(slaExports.retention.osirisStallAlerts?.newestAt),
                    })}
                  </div>
                  <div data-retention-row="deliveries">
                    {__t('retention.deliveries', {
                      records: formatNumber(slaExports.retention.slaDeliveries?.deliveries ?? 0),
                      history: formatNumber(slaExports.retention.slaDeliveries?.history ?? 0),
                      size: formatBytes(slaExports.retention.slaDeliveries?.sizeBytes),
                      oldest: retentionTime(slaExports.retention.slaDeliveries?.oldestAt),
                      newest: retentionTime(slaExports.retention.slaDeliveries?.newestAt),
                    })}
                  </div>
                  <div data-retention-row="skills">
                    {__t('retention.skills', {
                      runs: formatNumber(slaExports.retention.skillSyncState?.runs ?? 0),
                      backoffs: formatNumber(slaExports.retention.skillSyncState?.backoffs ?? 0),
                      size: formatBytes(slaExports.retention.skillSyncState?.sizeBytes),
                      oldest: retentionTime(slaExports.retention.skillSyncState?.oldestAt),
                      newest: retentionTime(slaExports.retention.skillSyncState?.newestAt),
                    })}
                  </div>
                  <div data-retention-row="tasks">
                    {__t('retention.tasks', {
                      tasks: formatNumber(slaExports.retention.tasks?.tasks ?? 0),
                      retained: formatNumber(slaExports.retention.tasks?.retainedTasks ?? 0),
                      size: formatBytes(slaExports.retention.tasks?.sizeBytes),
                      trimmed: retentionFlag(slaExports.retention.tasks?.trimmedStart),
                      oldest: retentionTime(slaExports.retention.tasks?.oldestAt),
                      newest: retentionTime(slaExports.retention.tasks?.newestAt),
                    })}
                  </div>
                  {slaExports.retention.tasks?.byOwner && (
                    <div data-retention-by-owner>
                      {__t('retention.byOwner', {
                        owners: Object.entries(slaExports.retention.tasks.byOwner).map(([owner, count]) => `${owner}: ${formatNumber(count)}`).join(', ') || '-',
                      })}
                    </div>
                  )}
                  {slaExports.retention.tasks?.archive && (
                    <div data-retention-row="archive">
                      <div>
                        {__t('retention.archive', {
                          files: formatNumber(slaExports.retention.tasks.archive.files ?? 0),
                          entries: formatNumber(slaExports.retention.tasks.archive.entries ?? 0),
                          size: formatBytes(slaExports.retention.tasks.archive.sizeBytes),
                          oldest: retentionTime(slaExports.retention.tasks.archive.oldestAt),
                          newest: retentionTime(slaExports.retention.tasks.archive.newestAt),
                        })}
                      </div>
                      {slaExports.retention.tasks.archive.limits && (
                        <div data-retention-archive-limits={slaExports.retention.tasks.archive.overLimit ? 'over' : 'ok'}>
                          {__t('retention.archivePolicy', {
                            files: formatNumber(slaExports.retention.tasks.archive.files ?? 0),
                            maxFiles: formatNumber(slaExports.retention.tasks.archive.limits.maxFiles ?? 0),
                            size: formatBytes(slaExports.retention.tasks.archive.sizeBytes),
                            maxSize: formatBytes(slaExports.retention.tasks.archive.limits.maxBytes),
                            over: slaExports.retention.tasks.archive.overLimit ? __t('retention.archiveOver') : '',
                          })}
                        </div>
                      )}
                      <div data-retention-archive-import-progress={r544Progress ? `${r544Progress.percent}%` : 'idle'} data-retention-archive-offset={formatNumber(r544Progress?.offset ?? 0)} data-retention-archive-segments={`${formatNumber(r544Progress?.segmentsCompleted ?? 0)}/${formatNumber(r544Progress?.segmentsTotal ?? 0)}`} data-retention-archive-percent={String(r544Progress?.percent ?? 0)} className="flex flex-wrap items-center gap-2 text-micro">
                        <button type="button" data-retention-archive-progress-refresh onClick={() => void loadArchiveImportProgress()} className="border border-line px-1 text-ink hover:bg-bg">{__t('retention.archiveProgressRefresh')}</button>
                        <span>{__t('retention.archiveProgress', { offset: formatNumber(r544Progress?.offset ?? 0), segments: `${formatNumber(r544Progress?.segmentsCompleted ?? 0)}/${formatNumber(r544Progress?.segmentsTotal ?? 0)}`, percent: String(r544Progress?.percent ?? 0) })}</span>
                      </div>
                    </div>
                  )}
                  {slaExports.retention.health && (
                    <div data-retention-health={slaExports.retention.health.status}>
                      {__t('retention.health', {
                        status: slaExports.retention.health.status === 'critical'
                          ? __t('retention.health.critical')
                          : slaExports.retention.health.status === 'warn'
                            ? __t('retention.health.warn')
                            : __t('retention.health.ok'),
                      })}
                      {slaExports.retention.health.warnings.length > 0 && (
                        <div data-retention-warnings>
                          {__t('retention.healthWarnings', { warnings: slaExports.retention.health.warnings.join(', ') })}
                        </div>
                      )}
                    </div>
                  )}
                      {slaExports.retention.schedule && (
                        <div
                          data-retention-schedule={slaExports.retention.schedule.lastStatus ?? 'never'}
                          data-retention-schedule-enabled={slaExports.retention.schedule.enabled ? 'true' : 'false'}
                          data-retention-schedule-event={slaExports.retention.schedule.lastEventId ?? ''}
                          data-retention-schedule-alarm={slaExports.retention.schedule.alarm?.active ? 'active' : 'ok'}
                          data-retention-schedule-alarm-severity={slaExports.retention.schedule.alarm?.severity ?? 'ok'}
                          className="space-y-1 border-t border-line pt-1"
                        >
                          <div className="uppercase text-ph">{__t('retention.scheduleTitle')}</div>
                          {(slaExports.retention.schedule.alarm?.active === true) && (
                            <div
                              role="alert"
                              data-retention-schedule-alarm-box
                              className={slaExports.retention.schedule.alarm.severity === 'critical' ? 'border border-danger px-2 py-1 text-danger' : 'border border-line px-2 py-1 text-ink'}
                            >
                              <div className="font-semibold">{__t('retention.scheduleAlarmTitle')}</div>
                              {(slaExports.retention.schedule.alarm.reasons ?? []).map((reason) => (
                                <div key={reason} data-retention-schedule-alarm-reason={reason}>
                                  {reason === 'last_run_error'
                                    ? __t('retention.scheduleAlarmError', { error: slaExports.retention?.schedule?.lastError ?? slaExports.retention?.schedule?.alarm?.lastError ?? '-' })
                                    : __t('retention.scheduleAlarmStale', {
                                      intervals: formatNumber(Math.max(1, slaExports.retention?.schedule?.alarm?.thresholdIntervals ?? 2)),
                                      minutes: formatNumber(Math.max(1, Math.round((slaExports.retention?.schedule?.intervalMs ?? 0) / 60000))),
                                    })}
                                </div>
                              ))}
                              {slaExports.retention.schedule.alarm.auditLink && (
                                <a
                                  data-retention-schedule-audit-link={slaExports.retention.schedule.alarm.lastAuditEventId ?? ''}
                                  href={slaExports.retention.schedule.alarm.auditLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="underline"
                                >
                                  {__t('retention.scheduleAlarmAuditLink')}
                                </a>
                              )}
                            </div>
                          )}
                          <div data-retention-schedule-summary>
                            {__t('retention.scheduleSummary', {
                              state: slaExports.retention.schedule.enabled ? __t('retention.scheduleEnabled') : __t('retention.scheduleDisabled'),
                              interval: formatNumber(Math.max(1, Math.round((slaExports.retention.schedule.intervalMs ?? 0) / 60000))),
                              dryRun: slaExports.retention.schedule.dryRun ? __t('retention.scheduleDryRunOn') : __t('retention.scheduleDryRunOff'),
                              hours: formatNumber(slaExports.retention.schedule.orphanMaxAgeHours ?? 24),
                            })}
                          </div>
                          <div data-retention-schedule-last-run={slaExports.retention.schedule.lastStatus ?? 'never'}>
                            {__t('retention.scheduleLastRun', {
                              runs: formatNumber(slaExports.retention.schedule.runs ?? 0),
                              at: slaExports.retention.schedule.lastRunAt ? retentionTime(slaExports.retention.schedule.lastRunAt) : __t('retention.scheduleNever'),
                              status: slaExports.retention.schedule.lastStatus === 'ok'
                                ? __t('retention.scheduleStatusOk')
                                : slaExports.retention.schedule.lastStatus === 'warning'
                                  ? __t('retention.scheduleStatusWarning')
                                  : slaExports.retention.schedule.lastStatus === 'error'
                                    ? __t('retention.scheduleStatusError')
                                    : __t('retention.scheduleStatusNever'),
                            })}
                          </div>
                          <div data-retention-schedule-next-run>
                            {__t('retention.scheduleNextRun', {
                              at: slaExports.retention.schedule.nextRunAt ? retentionTime(slaExports.retention.schedule.nextRunAt) : __t('retention.scheduleNever'),
                            })}
                          </div>
                          {slaExports.retention.schedule.lastError && (
                            <div data-retention-schedule-error className="text-danger">{slaExports.retention.schedule.lastError}</div>
                          )}
                          <div data-retention-schedule-config data-retention-schedule-config-updated={slaExports.retention.schedule.configUpdatedAt ?? ''} className="space-y-1 border-t border-line pt-1">
                            <div className="uppercase text-ph">{__t('retention.scheduleConfigTitle')}</div>
                            <div className="flex flex-wrap items-end gap-2">
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleIntervalLabel')}</span>
                                <input
                                  data-retention-schedule-field="intervalMinutes"
                                  type="number"
                                  min={0.01}
                                  max={10080}
                                  step={0.01}
                                  value={scheduleEdit?.intervalMinutes ?? scheduleFormFallback().intervalMinutes}
                                  onChange={(event) => patchScheduleEdit({ intervalMinutes: event.target.value })}
                                  aria-label={__t('retention.scheduleIntervalLabel')}
                                  className="w-24 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleOrphanLabel')}</span>
                                <input
                                  data-retention-schedule-field="orphanMaxAgeHours"
                                  type="number"
                                  min={1}
                                  max={8760}
                                  step={0.1}
                                  value={scheduleEdit?.orphanMaxAgeHours ?? scheduleFormFallback().orphanMaxAgeHours}
                                  onChange={(event) => patchScheduleEdit({ orphanMaxAgeHours: event.target.value })}
                                  aria-label={__t('retention.scheduleOrphanLabel')}
                                  className="w-24 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                                />
                              </label>
                              <label className="flex items-center gap-1 text-micro">
                                <input
                                  data-retention-schedule-field="dryRun"
                                  type="checkbox"
                                  checked={scheduleEdit?.dryRun ?? scheduleFormFallback().dryRun}
                                  onChange={(event) => patchScheduleEdit({ dryRun: event.target.checked })}
                                  aria-label={__t('retention.scheduleDryRunLabel')}
                                />
                                <span>{__t('retention.scheduleDryRunLabel')}</span>
                              </label>
                              <label className="flex items-center gap-1 text-micro">
                                <input
                                  data-retention-schedule-field="enabled"
                                  type="checkbox"
                                  checked={scheduleEdit?.enabled ?? scheduleFormFallback().enabled}
                                  onChange={(event) => patchScheduleEdit({ enabled: event.target.checked })}
                                  aria-label={__t('retention.scheduleEnabledLabel')}
                                />
                                <span>{__t('retention.scheduleEnabledLabel')}</span>
                              </label>
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleAlarmIntervalsLabel')}</span>
                                <input
                                  data-retention-schedule-field="alarmAfterIntervals"
                                  type="number"
                                  min={1}
                                  max={100}
                                  step={1}
                                  value={scheduleEdit?.alarmAfterIntervals ?? scheduleFormFallback().alarmAfterIntervals}
                                  onChange={(event) => patchScheduleEdit({ alarmAfterIntervals: event.target.value })}
                                  aria-label={__t('retention.scheduleAlarmIntervalsLabel')}
                                  className="w-20 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleEscalationLabel')}</span>
                                <input
                                  data-retention-schedule-field="alarmEscalationIntervals"
                                  type="number"
                                  min={1}
                                  max={100}
                                  step={1}
                                  value={scheduleEdit?.alarmEscalationIntervals ?? scheduleFormFallback().alarmEscalationIntervals}
                                  onChange={(event) => patchScheduleEdit({ alarmEscalationIntervals: event.target.value })}
                                  aria-label={__t('retention.scheduleEscalationLabel')}
                                  className="w-20 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleEscalationLabel')} L3</span>
                                <input
                                  data-retention-schedule-field="alarmLevel3Intervals"
                                  type="number" min={1} max={100} step={1}
                                  value={r543Form.level3}
                                  onChange={(event) => { setR543Form({ ...r543Form, level3: event.target.value }); setSchedulePreview(null) }}
                                  aria-label={__t('retention.scheduleEscalationLabel')}
                                  className="w-20 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleWebhookTemplateLabel')}</span>
                                <input
                                  data-retention-schedule-field="alarmWebhookTemplate"
                                  type="text"
                                  value={scheduleEdit?.alarmWebhookTemplate ?? scheduleFormFallback().alarmWebhookTemplate}
                                  onChange={(event) => patchScheduleEdit({ alarmWebhookTemplate: event.target.value })}
                                  aria-label={__t('retention.scheduleWebhookTemplateLabel')}
                                  className="min-w-40 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.schedulePagingTemplateLabel')}</span>
                                <input
                                  data-retention-schedule-field="alarmPagingTemplate"
                                  type="text"
                                  value={scheduleEdit?.alarmPagingTemplate ?? scheduleFormFallback().alarmPagingTemplate}
                                  onChange={(event) => patchScheduleEdit({ alarmPagingTemplate: event.target.value })}
                                  aria-label={__t('retention.schedulePagingTemplateLabel')}
                                  className="min-w-40 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                                />
                              </label>
                            </div>
                            <div className="flex flex-wrap items-start gap-2">
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleWindowsLabel')}</span>
                                <textarea
                                  data-retention-schedule-field="windows"
                                  rows={2}
                                  value={scheduleEdit?.windowsJson ?? scheduleFormFallback().windowsJson}
                                  onChange={(event) => patchScheduleEdit({ windowsJson: event.target.value })}
                                  aria-label={__t('retention.scheduleWindowsLabel')}
                                  className="w-56 border border-line bg-bg px-1 py-0.5 font-mono text-micro text-ink"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleStateLimitsLabel')}</span>
                                <textarea
                                  data-retention-schedule-field="stateLimits"
                                  rows={2}
                                  value={scheduleEdit?.stateLimitsJson ?? scheduleFormFallback().stateLimitsJson}
                                  onChange={(event) => patchScheduleEdit({ stateLimitsJson: event.target.value })}
                                  aria-label={__t('retention.scheduleStateLimitsLabel')}
                                  className="w-56 border border-line bg-bg px-1 py-0.5 font-mono text-micro text-ink"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleWindowsLabel')}</span>
                                <textarea data-retention-schedule-field="alarmQuietWindows" rows={2} value={r543Form.quiet} onChange={(event) => setR543Form({ ...r543Form, quiet: event.target.value })} className="w-56 border border-line bg-bg px-1 py-0.5 font-mono text-micro text-ink" />
                              </label>
                              <label className="flex flex-col gap-0.5 text-micro">
                                <span>{__t('retention.scheduleStateLimitsLabel')}</span>
                                <textarea data-retention-schedule-field="alarmTemplateRules" rows={2} value={r543Form.rules} onChange={(event) => setR543Form({ ...r543Form, rules: event.target.value })} className="w-56 border border-line bg-bg px-1 py-0.5 font-mono text-micro text-ink" />
                              </label>
                              <label className="flex items-center gap-1 text-micro">
                                <input data-retention-schedule-field="stateLimitsMerge" type="checkbox" checked={r543Form.merge} onChange={(event) => { setR543Form({ ...r543Form, merge: event.target.checked }); setSchedulePreview(null) }} />
                                <span>{__t('retention.scheduleMergeLimits')}</span>
                              </label>
                              <textarea data-retention-schedule-field="exceptionWindows" rows={2} value={r544Form.exceptionWindows} onChange={(event) => { setR544Form({ ...r544Form, exceptionWindows: event.target.value }); setSchedulePreview(null) }} className="w-56 border border-line bg-bg px-1 py-0.5 font-mono text-micro text-ink" />
                              <textarea data-retention-schedule-field="alarmMaintenanceWindows" rows={2} value={r544Form.maintenanceWindows} onChange={(event) => { setR544Form({ ...r544Form, maintenanceWindows: event.target.value }); setSchedulePreview(null) }} className="w-56 border border-line bg-bg px-1 py-0.5 font-mono text-micro text-ink" />
                              <input data-retention-schedule-field="alarmLevel3ExtraRoutes" type="text" value={r544Form.l3Routes} onChange={(event) => { setR544Form({ ...r544Form, l3Routes: event.target.value }); setSchedulePreview(null) }} className="min-w-24 border border-line bg-bg px-1 py-0.5 font-mono text-micro text-ink" />
                              <label className="flex items-center gap-1 text-micro">
                                <input data-retention-schedule-field="scheduleDualApproval" type="checkbox" checked={r544Form.dualApproval} onChange={(event) => { setR544Form({ ...r544Form, dualApproval: event.target.checked }); setSchedulePreview(null) }} />
                                <span>{__t('retention.scheduleFieldDualApproval')}</span>
                              </label>
                              <input data-retention-schedule-approval-comment type="text" value={r543Form.comment} onChange={(event) => setR543Form({ ...r543Form, comment: event.target.value })} placeholder={__t('retention.scheduleApprovalComment')} aria-label={__t('retention.scheduleApprovalComment')} className="min-w-40 border border-line bg-bg px-1 py-0.5 text-micro text-ink" />
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                data-retention-schedule-action="save"
                                disabled={scheduleBusy}
                                onClick={() => void saveScheduleConfig()}
                                className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                              >
                                {__t('retention.scheduleSave')}
                              </button>
                              <button
                                type="button"
                                data-retention-schedule-action="preview"
                                disabled={scheduleBusy}
                                onClick={() => void previewScheduleConfig()}
                                className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                              >
                                {__t('retention.schedulePreview')}
                              </button>
                              {schedulePreview && !scheduleBulkConfirm && (
                                <button
                                  type="button"
                                  data-retention-schedule-action="bulk-approve"
                                  disabled={scheduleBusy}
                                  onClick={() => { setScheduleBulkConfirm(true); setScheduleError(null) }}
                                  className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                                >
                                  {__t('retention.scheduleApprove')}
                                </button>
                              )}
                              {schedulePreview && scheduleBulkConfirm && (
                                <span data-retention-schedule-bulk-confirm className="flex flex-wrap items-center gap-1">
                                  <span>{__t('retention.scheduleApproveConfirm')}</span>
                                  <button
                                    type="button"
                                    data-retention-schedule-action="bulk-approve-confirm"
                                    disabled={scheduleBusy}
                                    onClick={() => void approveScheduleChanges()}
                                    className="rounded border border-danger px-2 py-0.5 text-micro text-danger hover:bg-surface disabled:opacity-50"
                                  >
                                    {__t('retention.scheduleApprove')}
                                  </button>
                                  <button
                                    type="button"
                                    data-retention-schedule-action="bulk-approve-cancel"
                                    disabled={scheduleBusy}
                                    onClick={() => setScheduleBulkConfirm(false)}
                                    className="rounded border border-line px-2 py-0.5 text-micro text-muted-ink hover:bg-surface disabled:opacity-50"
                                  >
                                    {__t('retention.scheduleRunCancel')}
                                  </button>
                                </span>
                              )}
                              <button
                                type="button"
                                data-retention-schedule-action="run-now"
                                disabled={scheduleBusy}
                                onClick={() => { setScheduleConfirmRun(true); setScheduleMessage(null); setScheduleError(null) }}
                                className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                              >
                                {__t('retention.scheduleRunNow')}
                              </button>
                            </div>
                            {scheduleConfirmRun && (
                              <div data-retention-schedule-run-confirm className="flex flex-wrap items-center gap-2">
                                <span>{__t('retention.scheduleRunConfirm')}</span>
                                <button
                                  type="button"
                                  data-retention-schedule-action="run-now-confirm"
                                  disabled={scheduleBusy}
                                  onClick={() => void runScheduleNow()}
                                  className="rounded border border-danger px-2 py-1 text-micro text-danger hover:bg-surface disabled:opacity-50"
                                >
                                  {__t('retention.scheduleRunNow')}
                                </button>
                                <button
                                  type="button"
                                  data-retention-schedule-action="run-now-cancel"
                                  disabled={scheduleBusy}
                                  onClick={() => setScheduleConfirmRun(false)}
                                  className="rounded border border-line px-2 py-1 text-micro text-muted-ink hover:bg-surface disabled:opacity-50"
                                >
                                  {__t('retention.scheduleRunCancel')}
                                </button>
                              </div>
                            )}
                            {schedulePreview && (
                              <div data-retention-schedule-diff className="space-y-0.5 border border-line p-1 font-mono text-micro">
                                <div className="uppercase text-ph">{__t('retention.schedulePreviewTitle')} ({schedulePreview.previewHash.slice(0, 12)})</div>
                                {schedulePreview.diff.map((entry) => (
                                  <div key={entry.field} data-retention-schedule-diff-row={entry.field}>
                                    {entry.field}: {JSON.stringify(entry.before)} -&gt; {JSON.stringify(entry.after)}
                                  </div>
                                ))}
                              </div>
                            )}
                            <div data-retention-schedule-approvals className="space-y-0.5 text-micro">
                              {(scheduleHistory ?? []).filter((entry) => typeof entry.comment === 'string' && entry.comment).slice(0, 3).map((entry) => (
                                <div key={`approval-${entry.eventId}`}>{entry.actor ?? '-'} / {entry.comment} / {(entry.changed ?? []).join(',')}</div>
                              ))}
                            </div>
                            <div data-retention-schedule-pending className="space-y-0.5 text-micro">
                              <button type="button" data-retention-schedule-pending-refresh onClick={() => void loadSchedulePending()} className="border border-line px-1 text-micro text-ink hover:bg-bg">{__t('retention.alarmDeliveriesRefresh')}</button>
                              {r544Pending.filter((entry) => entry.status === 'pending').map((entry) => (
                                <div key={`pending-${String(entry.id)}`} data-retention-schedule-pending-row={String(entry.id)}>
                                  {String(entry.actor ?? '-')} / {String(entry.comment ?? '')}
                                  <button type="button" data-retention-schedule-pending-approve={String(entry.id)} onClick={() => void approvePendingSchedule(String(entry.id))} className="ml-1 border border-line px-1 text-micro text-ink hover:bg-bg">{__t('retention.scheduleDualApprove')}</button>
                                </div>
                              ))}
                            </div>
                            {scheduleMessage && <div data-retention-schedule-message>{scheduleMessage}</div>}
                            {scheduleError && <p role="alert" data-retention-schedule-config-error className="text-danger">{scheduleError}</p>}
                          </div>
                          {slaExports.retention.schedule.alarm?.active === true && (
                            <div data-retention-schedule-alarm-notify={slaExports.retention.schedule.alarm.notified ? 'notified' : 'pending'} className="text-micro">
                              {__t('retention.scheduleAlarmNotifyStatus', {
                                notified: slaExports.retention.schedule.alarm.notified ? __t('retention.yes') : __t('retention.no'),
                                count: formatNumber(slaExports.retention.schedule.alarm.notificationCount ?? 0),
                                routes: (slaExports.retention.schedule.alarm.deliveryRoutes ?? []).join(', ') || '-',
                              })}
                            </div>
                          )}
                          <div data-retention-alarm-deliveries className="space-y-1 border-t border-line pt-1 font-mono text-micro">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="uppercase text-ph">{__t('retention.alarmDeliveriesTitle')}</span>
                              <button
                                type="button"
                                data-retention-alarm-refresh
                                disabled={alarmBusy}
                                onClick={() => void loadAlarmDeliveries()}
                                className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                              >
                                {__t('retention.alarmDeliveriesRefresh')}
                              </button>
                              <button
                                type="button"
                                data-retention-alarm-escalate
                                disabled={alarmBusy || slaExports.retention.schedule.alarm?.active !== true}
                                onClick={() => void escalateRetentionAlarm(2)}
                                className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                              >
                                {__t('retention.alarmDeliveriesEscalate')}
                              </button>
                              <button
                                type="button"
                                data-retention-alarm-escalate-level="3"
                                disabled={alarmBusy || slaExports.retention.schedule.alarm?.active !== true}
                                onClick={() => void escalateRetentionAlarm(3)}
                                className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                              >
                                {__t('retention.alarmDeliveriesEscalate')} L3
                              </button>
                              <button
                                type="button"
                                data-retention-alarm-ack
                                data-retention-alarm-acknowledged={slaExports.retention.schedule.alarm?.acknowledged ? 'true' : 'false'}
                                disabled={alarmBusy || slaExports.retention.schedule.alarm?.active !== true || slaExports.retention.schedule.alarm?.acknowledged === true}
                                onClick={() => void ackRetentionAlarm()}
                                className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                              >
                                {slaExports.retention.schedule.alarm?.acknowledged ? __t('retention.alarmAckDone') : __t('retention.alarmAck')}
                              </button>
                              <span data-retention-alarm-acked-by={String(slaExports.retention.schedule.alarm?.ackedBy ?? '')}>{String(slaExports.retention.schedule.alarm?.ackNote ?? '')}</span>
                              {r544Ack && <span data-retention-alarm-ack-message>{r544Ack}</span>}
                              <span data-retention-alarm-level2={slaExports.retention.schedule.alarm?.level2Notified ? 'notified' : 'pending'}>
                                {__t('retention.scheduleAlarmNotifyStatus', {
                                  notified: slaExports.retention.schedule.alarm?.level2Notified ? __t('retention.yes') : __t('retention.no'),
                                  count: formatNumber(slaExports.retention.schedule.alarm?.level2Count ?? 0),
                                  routes: (slaExports.retention.schedule.alarm?.deliveryRoutes ?? []).join(', ') || '-',
                                })}
                              </span>
                            </div>
                            {alarmMessage && <div data-retention-alarm-message>{alarmMessage}</div>}
                            {((alarmDeliveries?.deliveries?.length ?? 0) + (alarmDeliveries?.queued?.length ?? 0) + (alarmDeliveries?.deadLetters?.length ?? 0)) === 0 && (
                              <div data-retention-alarm-deliveries-empty>{__t('retention.alarmDeliveriesEmpty')}</div>
                            )}
                            {[...(alarmDeliveries?.queued ?? []), ...(alarmDeliveries?.deadLetters ?? [])].slice(0, 4).map((job) => {
                              const id = typeof job.id === 'string' ? job.id : ''
                              return (
                                <div key={id} data-retention-alarm-delivery={id} data-retention-alarm-delivery-status={String(job.status ?? 'queued')} className="flex flex-wrap items-center gap-2">
                                  <span>{String(job.event ?? '-')} / {String(job.routeKey ?? '-')} / {String(job.type ?? '-')} / {String(job.status ?? '-')} / {String(job.lastError ?? job.lastOutcome ?? '-')}</span>
                                  {id && (
                                    <button
                                      type="button"
                                      data-retention-alarm-retry={id}
                                      disabled={alarmBusy}
                                      onClick={() => void retryAlarmDelivery(id)}
                                      className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                                    >
                                      {__t('retention.alarmDeliveriesRetry')}
                                    </button>
                                  )}
                                </div>
                              )
                            })}
                            {(alarmDeliveries?.deliveries ?? []).slice(0, 4).map((record, index) => (
                              <div key={`delivery-${index}`} data-retention-alarm-delivery={String(record.dedupeKey ?? index)} data-retention-alarm-delivery-status={String(record.outcome ?? 'unknown')}>
                                {String(record.event ?? '-')} / {String(record.routeKey ?? '-')} / {String(record.type ?? '-')} / {String(record.outcome ?? '-')} / {String(record.error ?? '-')}
                              </div>
                            ))}
                          </div>
                          <div data-retention-schedule-history className="space-y-1 border-t border-line pt-1">
                            <div className="uppercase text-ph">{__t('retention.scheduleHistoryTitle')}</div>
                            {scheduleHistory.length === 0 && <div data-retention-schedule-history-empty>{__t('retention.scheduleHistoryEmpty')}</div>}
                            {scheduleHistory.slice(0, 8).map((entry) => {
                              const summary = (snapshot: Record<string, unknown> | null | undefined): string => {
                                if (!snapshot) return '-'
                                return JSON.stringify({
                                  enabled: snapshot.enabled,
                                  dryRun: snapshot.dryRun,
                                  intervalMs: snapshot.intervalMs,
                                  orphanMaxAgeMs: snapshot.orphanMaxAgeMs,
                                  alarmAfterIntervals: snapshot.alarmAfterIntervals,
                                })
                              }
                              return (
                                <div key={entry.eventId} data-retention-schedule-history-row={entry.eventId} data-retention-schedule-history-event={entry.name ?? 'observability.retention.schedule.updated'} className="flex flex-wrap items-center gap-2 text-micro">
                                  <span>
                                    {__t('retention.scheduleHistoryRow', {
                                      at: retentionTime(entry.ts),
                                      actor: entry.actor ?? '-',
                                      changed: (entry.changed ?? []).join(', ') || '-',
                                      before: summary(entry.before),
                                      after: summary(entry.after),
                                      eventId: entry.eventId,
                                    })}
                                  </span>
                                  {entry.restorable === true && scheduleRestoreTarget !== entry.eventId && (
                                    <button
                                      type="button"
                                      data-retention-schedule-history-restore={entry.eventId}
                                      disabled={scheduleRestoreBusy}
                                      onClick={() => { setScheduleRestoreTarget(entry.eventId); setScheduleMessage(null); setScheduleError(null) }}
                                      className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                                    >
                                      {__t('retention.scheduleRestore')}
                                    </button>
                                  )}
                                  {scheduleRestoreTarget === entry.eventId && (
                                    <span data-retention-schedule-restore-confirm className="flex flex-wrap items-center gap-1">
                                      <span>{__t('retention.scheduleRestoreConfirm')}</span>
                                      <button
                                        type="button"
                                        data-retention-schedule-action="restore-confirm"
                                        disabled={scheduleRestoreBusy}
                                        onClick={() => void restoreScheduleConfig(entry.eventId)}
                                        className="rounded border border-danger px-2 py-0.5 text-micro text-danger hover:bg-surface disabled:opacity-50"
                                      >
                                        {__t('retention.scheduleRestoreConfirmAction')}
                                      </button>
                                      <button
                                        type="button"
                                        data-retention-schedule-action="restore-cancel"
                                        disabled={scheduleRestoreBusy}
                                        onClick={() => setScheduleRestoreTarget(null)}
                                        className="rounded border border-line px-2 py-0.5 text-micro text-muted-ink hover:bg-surface disabled:opacity-50"
                                      >
                                        {__t('retention.scheduleRestoreCancel')}
                                      </button>
                                    </span>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )}
                  {slaExports.retention.tasks?.archive && (
                    <div data-retention-archive-resign={slaExports.retention.tasks.archive.resign?.status ?? 'idle'} className="space-y-1 border-t border-line pt-1">
                      <div className="uppercase text-ph">{__t('retention.archiveResignTitle')}</div>
                      <div data-retention-archive-resign-status={slaExports.retention.tasks.archive.resign?.status ?? 'idle'}>
                        {__t('retention.archiveResignStatus', {
                          status: slaExports.retention.tasks.archive.resign?.status ?? 'idle',
                          before: slaExports.retention.tasks.archive.resign?.manifestHashBefore ?? '-',
                          after: slaExports.retention.tasks.archive.resign?.manifestHashAfter ?? '-',
                          backup: slaExports.retention.tasks.archive.resign?.backupFile ?? '-',
                          key: slaExports.retention.tasks.archive.signing?.activeKeyId ?? slaExports.retention.tasks.archive.resign?.activeKeyId ?? '-',
                        })}
                      </div>
                      <button
                        type="button"
                        data-retention-archive-resign-action="resign"
                        disabled={archiveResignBusy}
                        onClick={() => void resignTaskArchive()}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.archiveResignAction')}
                      </button>
                      {archiveResignMessage && <div data-retention-archive-resign-message>{archiveResignMessage}</div>}
                      {archiveResignError && <p role="alert" className="text-danger">{archiveResignError}</p>}
                    </div>
                  )}
                  <div data-retention-orphans>
                    <div>
                      {__t('retention.orphansTitle', {
                        count: formatNumber(slaExports.retention.exports?.orphanFiles ?? 0),
                        size: formatBytes(slaExports.retention.exports?.orphanBytes),
                      })}
                    </div>
                    <div data-retention-orphan-threshold>
                      {__t('retention.orphanThreshold', {
                        hours: formatNumber(slaExports.retention.exports?.orphanMaxAgeHours ?? 24),
                      })}
                    </div>
                    {(slaExports.retention.exports?.orphans ?? []).map((orphan) => (
                      <div key={orphan.id} data-retention-orphan={orphan.id}>
                        {__t('retention.orphanLine', {
                          id: orphan.id,
                          size: formatBytes(orphan.sizeBytes),
                          mtime: retentionTime(orphan.mtimeAt),
                        })}
                      </div>
                    ))}
                    <div data-retention-orphans-downloads className="flex flex-wrap items-center gap-2 pt-1">
                      <a
                        data-retention-orphans-download="csv"
                        className="text-ph underline"
                        href="/api/observability/retention/orphans?format=csv"
                        download
                        onClick={(event) => { event.preventDefault(); void downloadRetentionOrphans('csv') }}
                      >
                        {__t('retention.orphansDownloadCsv')}
                      </a>
                      <a
                        data-retention-orphans-download="json"
                        className="text-ph underline"
                        href="/api/observability/retention/orphans?format=json"
                        download
                        onClick={(event) => { event.preventDefault(); void downloadRetentionOrphans('json') }}
                      >
                        {__t('retention.orphansDownloadJson')}
                      </a>
                    </div>
                  </div>
                  <div data-retention-prune-controls className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      data-retention-prune="dry-run"
                      disabled={retentionPruneBusy}
                      onClick={() => void runRetentionPrune(true)}
                      className="rounded border border-line px-2 py-1 text-micro text-ink hover:bg-surface disabled:opacity-50"
                    >
                      {retentionPruneBusy ? __t('retention.pruneBusy') : __t('retention.pruneDryRun')}
                    </button>
                    {retentionPrune?.dryRun && (
                      <>
                        <button
                          type="button"
                          data-retention-prune="confirm"
                          disabled={retentionPruneBusy}
                          onClick={() => void runRetentionPrune(false)}
                          className="rounded border border-danger px-2 py-1 text-micro text-danger hover:bg-surface disabled:opacity-50"
                        >
                          {__t('retention.pruneConfirm')}
                        </button>
                        <button
                          type="button"
                          data-retention-prune="cancel"
                          disabled={retentionPruneBusy}
                          onClick={() => { setRetentionPrune(null); setRetentionPruneMessage(null); setRetentionPruneError(null) }}
                          className="rounded border border-line px-2 py-1 text-micro text-muted-ink hover:bg-surface disabled:opacity-50"
                        >
                          {__t('retention.pruneCancel')}
                        </button>
                      </>
                    )}
                  </div>
                  {retentionPruneMessage && (
                    <div data-retention-prune-message>
                      {retentionPruneMessage}
                    </div>
                  )}
                  {retentionPrune?.audit && (
                    <div data-retention-prune-audit={retentionPrune.audit.eventId ?? ''}>
                      {__t('retention.pruneAudit', {
                        actor: retentionPrune.audit.actor ?? '-',
                        at: retentionTime(retentionPrune.audit.at),
                        recorded: retentionPrune.audit.recorded ? __t('retention.yes') : __t('retention.no'),
                      })}
                    </div>
                  )}
                  {retentionPrune?.orphanPlan && typeof retentionPrune.orphanPlan === 'object' && (
                    <div data-retention-orphan-plan className="font-mono text-micro text-muted-ink">
                      {__t('retention.orphanPlan', {
                        files: formatNumber(Number((retentionPrune.orphanPlan as { count?: number }).count ?? 0)),
                        bytes: formatBytes(Number((retentionPrune.orphanPlan as { totalBytes?: number }).totalBytes ?? 0)),
                      })}
                    </div>
                  )}
                  {retentionPruneError && <p role="alert" className="text-danger">{retentionPruneError}</p>}
                  <div data-retention-audit className="space-y-1 border-t border-line pt-2 font-mono text-micro text-muted-ink">
                    <div className="uppercase text-ph">{__t('retention.auditTitle')}</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        data-retention-audit-filter="actor"
                        type="text"
                        value={auditActor}
                        onChange={(event) => setAuditActor(event.target.value)}
                        placeholder={__t('retention.auditFilterActor')}
                        aria-label={__t('retention.auditFilterActor')}
                        className="min-w-24 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <select
                        data-retention-audit-filter="dryRun"
                        value={auditDryRun}
                        onChange={(event) => setAuditDryRun(event.target.value)}
                        aria-label={__t('retention.auditFilterDryRun')}
                        className="border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      >
                        <option value="all">{__t('retention.auditFilterAll')}</option>
                        <option value="true">{__t('retention.auditFilterDryRunOnly')}</option>
                        <option value="false">{__t('retention.auditFilterAppliedOnly')}</option>
                      </select>
                      <select
                        data-retention-audit-filter="trigger"
                        value={auditTrigger}
                        onChange={(event) => setAuditTrigger(event.target.value)}
                        aria-label={__t('retention.auditFilterTrigger')}
                        className="border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      >
                        <option value="all">{__t('retention.auditFilterTriggerAll')}</option>
                        <option value="operator">{__t('retention.auditFilterOperator')}</option>
                        <option value="schedule">{__t('retention.auditFilterSchedule')}</option>
                      </select>
                      <input
                        data-retention-audit-filter="actorTokenId"
                        type="text"
                        value={auditActorTokenId}
                        onChange={(event) => setAuditActorTokenId(event.target.value)}
                        placeholder={__t('retention.auditFilterActorTokenId')}
                        aria-label={__t('retention.auditFilterActorTokenId')}
                        className="min-w-24 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <input
                        data-retention-audit-filter="compareFrom"
                        type="text"
                        value={auditCompareFrom}
                        onChange={(event) => setAuditCompareFrom(event.target.value)}
                        placeholder={__t('retention.auditFilterCompareFrom')}
                        aria-label={__t('retention.auditFilterCompareFrom')}
                        className="min-w-24 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <input
                        data-retention-audit-filter="compareTo"
                        type="text"
                        value={auditCompareTo}
                        onChange={(event) => setAuditCompareTo(event.target.value)}
                        placeholder={__t('retention.auditFilterCompareTo')}
                        aria-label={__t('retention.auditFilterCompareTo')}
                        className="min-w-24 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <input
                        data-retention-audit-filter="from"
                        type="text"
                        value={auditFrom}
                        onChange={(event) => setAuditFrom(event.target.value)}
                        placeholder={__t('retention.auditFilterFrom')}
                        aria-label={__t('retention.auditFilterFrom')}
                        className="min-w-24 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <input
                        data-retention-audit-filter="to"
                        type="text"
                        value={auditTo}
                        onChange={(event) => setAuditTo(event.target.value)}
                        placeholder={__t('retention.auditFilterTo')}
                        aria-label={__t('retention.auditFilterTo')}
                        className="min-w-24 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <input
                        data-retention-audit-filter="eventId"
                        type="text"
                        value={auditEventId}
                        onChange={(event) => setAuditEventId(event.target.value)}
                        placeholder={__t('retention.auditFilterEventId')}
                        aria-label={__t('retention.auditFilterEventId')}
                        className="min-w-28 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <input
                        data-retention-audit-filter="minCount"
                        type="number"
                        min={0}
                        value={auditMinCount}
                        onChange={(event) => setAuditMinCount(event.target.value)}
                        placeholder={__t('retention.auditFilterMinCount')}
                        aria-label={__t('retention.auditFilterMinCount')}
                        className="w-20 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <input
                        data-retention-audit-filter="maxCount"
                        type="number"
                        min={0}
                        value={auditMaxCount}
                        onChange={(event) => setAuditMaxCount(event.target.value)}
                        placeholder={__t('retention.auditFilterMaxCount')}
                        aria-label={__t('retention.auditFilterMaxCount')}
                        className="w-20 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <button
                        type="button"
                        data-retention-audit-action="apply"
                        disabled={retentionAuditLoading}
                        onClick={applyRetentionAuditFilters}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditFilterApply')}
                      </button>
                      <button
                        type="button"
                        data-retention-audit-action="reset"
                        disabled={retentionAuditLoading}
                        onClick={resetRetentionAuditFilters}
                        className="border border-line px-2 py-0.5 text-micro text-muted-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditFilterReset')}
                      </button>
                      <button
                        type="button"
                        data-retention-audit-export="csv"
                        disabled={retentionAuditLoading}
                        onClick={() => void downloadRetentionAudit('csv')}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditExportCsv')}
                      </button>
                      <button
                        type="button"
                        data-retention-audit-export="json"
                        disabled={retentionAuditLoading}
                        onClick={() => void downloadRetentionAudit('json')}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditExportJson')}
                      </button>
                      <button
                        type="button"
                        data-retention-audit-export="ndjson"
                        disabled={retentionAuditLoading}
                        onClick={() => void downloadRetentionAudit('ndjson')}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditExportNdjson')}
                      </button>
                      <button
                        type="button"
                        data-retention-audit-export="actor-summary"
                        disabled={retentionAuditLoading}
                        onClick={() => void downloadRetentionAudit('actor-summary')}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditExportActorSummary')}
                      </button>
                      <button
                        type="button"
                        data-retention-audit-export="actor-compare"
                        disabled={retentionAuditLoading}
                        onClick={() => void downloadRetentionAudit('actor-compare')}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditExportCompare')}
                      </button>
                      <button type="button" data-retention-audit-group="actor" aria-pressed={auditGroup === 'actor'} onClick={() => setAuditGroup('actor')} className={`border px-2 py-0.5 text-micro hover:bg-bg ${auditGroup === 'actor' ? 'border-ink text-ink' : 'border-line text-muted-ink'}`}>{__t('retention.auditGroupActor')}</button>
                      <button type="button" data-retention-audit-group="trigger" aria-pressed={auditGroup === 'trigger'} onClick={() => setAuditGroup('trigger')} className={`border px-2 py-0.5 text-micro hover:bg-bg ${auditGroup === 'trigger' ? 'border-ink text-ink' : 'border-line text-muted-ink'}`}>{__t('retention.auditGroupTrigger')}</button>
                      <button type="button" data-retention-audit-group="token" aria-pressed={auditGroup === 'token'} onClick={() => setAuditGroup('token')} className={`border px-2 py-0.5 text-micro hover:bg-bg ${auditGroup === 'token' ? 'border-ink text-ink' : 'border-line text-muted-ink'}`}>{__t('retention.auditGroupToken')}</button>
                      <input
                        data-retention-audit-periods
                        type="text"
                        value={auditPeriods}
                        onChange={(event) => setAuditPeriods(event.target.value)}
                        placeholder={__t('retention.auditPeriodsLabel')}
                        aria-label={__t('retention.auditPeriodsLabel')}
                        className="min-w-40 border border-line bg-bg px-1 py-0.5 text-micro text-ink"
                      />
                      <button
                        type="button"
                        data-retention-audit-export="xlsx"
                        disabled={retentionAuditLoading}
                        onClick={() => void downloadRetentionAudit('xlsx')}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditExportXlsx')}
                      </button>
                      <button
                        type="button"
                        data-retention-audit-export="compare-xlsx"
                        disabled={retentionAuditLoading}
                        onClick={() => void downloadRetentionAudit('compare-xlsx')}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditExportCompareXlsx')}
                      </button>
                      <button
                        type="button"
                        data-retention-audit-export="compare-json"
                        disabled={retentionAuditLoading}
                        onClick={() => void downloadRetentionAudit('compare-json')}
                        className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-50"
                      >
                        {__t('retention.auditExportCompareJson')}
                      </button>
                    </div>
                    <div data-retention-audit-views className="space-y-1 border-t border-line pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="uppercase text-ph">{__t('retention.auditViewsTitle')}</span>
                        <input
                          data-retention-audit-view-name
                          type="text"
                          value={auditViewName}
                          onChange={(event) => setAuditViewName(event.target.value)}
                          placeholder={__t('retention.auditViewNamePlaceholder')}
                          aria-label={__t('retention.auditViewNamePlaceholder')}
                          className="min-w-32 border border-line bg-bg px-1 py-0.5 font-sans text-micro text-ink"
                        />
                        <button
                          type="button"
                          data-retention-audit-view-save
                          onClick={() => void saveRetentionAuditView()}
                          className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg"
                        >
                          {__t('retention.auditViewSave')}
                        </button>
                        {auditViewMessage && <span data-retention-audit-view-message>{auditViewMessage}</span>}
                      </div>
                      {auditViews.length === 0 && <div data-retention-audit-views-empty>{__t('retention.auditViewsEmpty')}</div>}
                      {auditViews.slice(0, 6).map((view) => {
                        const id = typeof view.id === 'string' ? view.id : ''
                        return (
                          <div key={id} data-retention-audit-view={id} data-retention-audit-view-readonly={view.readOnly ? 'true' : 'false'} className="flex flex-wrap items-center gap-2">
                            <span>{String(view.name ?? '-')} ({String(view.groupBy ?? view.summary ?? 'actor')}){view.readOnly ? ` [${__t('retention.auditViewReadonly')}]` : ''}</span>
                            <button
                              type="button"
                              data-retention-audit-view-apply={id}
                              onClick={() => applyRetentionAuditView(view)}
                              className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg"
                            >
                              {__t('retention.auditViewApply')}
                            </button>
                            {!view.readOnly && (
                              <button
                                type="button"
                                data-retention-audit-view-share={id}
                                onClick={() => void shareRetentionAuditView(view)}
                                className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg"
                              >
                                {__t('retention.auditViewShare')}
                              </button>
                            )}
                            <button
                              type="button"
                              data-retention-audit-view-share-link={id}
                              onClick={() => void shareAuditViewLink(id)}
                              className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg"
                            >
                              {__t('retention.auditViewShareLink')}
                            </button>
                            <button
                              type="button"
                              data-retention-audit-view-delete={id}
                              onClick={() => void deleteRetentionAuditView(id)}
                              className="border border-line px-2 py-0.5 text-micro text-muted-ink hover:bg-bg"
                            >
                              {__t('retention.auditViewDelete')}
                            </button>
                          </div>
                        )
                      })}
                    </div>
                    <div data-retention-audit-extras className="space-y-0.5 text-micro">
                      <button type="button" data-retention-audit-extras-refresh onClick={() => void loadR544AuditExtra()} className="border border-line px-1 text-ink hover:bg-bg">{__t('retention.auditExtrasRefresh')}</button>
                      <span data-retention-audit-annotations-count={String(r544AuditExtra.annotations.length)}>{String(r544AuditExtra.annotations.length)}</span>
                      <span data-retention-audit-anomalies-count={String(r544AuditExtra.anomalies.length)}>{String(r544AuditExtra.anomalies.length)}</span>
                      {r544AuditExtra.anomalies.map((entry) => <div key={`anomaly-${String(entry.actor)}`} data-retention-audit-anomaly={String(entry.actor)}>{String(entry.actor)} z={String(entry.zScore)}</div>)}
                      {r544ShareLink && <div data-retention-audit-share-link={r544ShareLink}>{r544ShareLink}</div>}
                    </div>
                    {retentionAuditLoading && <div data-retention-audit-loading>{__t('retention.auditLoading')}</div>}
                    {retentionAuditError && <p role="alert" className="text-danger">{retentionAuditError}</p>}
                    {!retentionAuditLoading && retentionAudit && (retentionAudit.events ?? []).length === 0 && (
                      <div data-retention-audit-empty>{__t('retention.auditEmpty')}</div>
                    )}
                    {(retentionAudit?.events ?? []).map((event) => (
                      <div key={event.id} data-retention-audit-row={event.id} data-retention-audit-dry-run={event.dryRun ? 'true' : 'false'}>
                        {__t('retention.auditRow', {
                          mode: event.dryRun ? __t('retention.auditFilterDryRunOnly') : __t('retention.auditFilterAppliedOnly'),
                          actor: event.actor || '-',
                          at: retentionTime(event.ts),
                          states: formatNumber((event.changedStates ?? []).length),
                          entries: formatNumber(event.counts?.droppedEntries ?? 0),
                          files: formatNumber(event.counts?.droppedFiles ?? 0),
                          tasks: formatNumber(event.counts?.droppedTasks ?? 0),
                          rotations: formatNumber(event.counts?.archiveRotations ?? 0),
                        })}
                        <button type="button" data-retention-audit-annotate={event.id} onClick={() => void annotateAuditEvent(event.id)} className="ml-1 border border-line px-1 text-micro text-ink hover:bg-bg">{__t('retention.auditAnnotate')}</button>
                      </div>
                    ))}
                    {retentionAudit?.pagination && (
                      <div data-retention-audit-paging className="flex flex-wrap items-center gap-2">
                        <span>
                          {__t('retention.auditPaging', {
                            page: formatNumber(retentionAudit.pagination.page ?? 1),
                            pages: formatNumber(retentionAudit.pagination.pages ?? 1),
                            total: formatNumber(retentionAudit.pagination.total ?? 1),
                          })}
                        </span>
                        <button
                          type="button"
                          data-retention-audit-nav="prev"
                          disabled={!retentionAudit.pagination.hasPrevious || retentionAuditLoading}
                          onClick={() => {
                            const next = Math.max(1, (retentionAudit.pagination?.page ?? auditPage) - 1)
                            const token = retentionAudit.pagination?.prevCursor
                            if (token) {
                              const cursor = { direction: 'after' as const, token }
                              setAuditCursor(cursor)
                              setAuditPage(next)
                              void loadRetentionAudit(next, undefined, cursor)
                            } else {
                              setAuditCursor(null)
                              setAuditPage(next)
                              void loadRetentionAudit(next, undefined, null)
                            }
                          }}
                          className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-40"
                        >
                          {__t('retention.auditPrev')}
                        </button>
                        <button
                          type="button"
                          data-retention-audit-nav="next"
                          disabled={!retentionAudit.pagination.hasMore || retentionAuditLoading}
                          onClick={() => {
                            const next = (retentionAudit.pagination?.page ?? auditPage) + 1
                            const token = retentionAudit.pagination?.nextCursor
                            if (token) {
                              const cursor = { direction: 'before' as const, token }
                              setAuditCursor(cursor)
                              setAuditPage(next)
                              void loadRetentionAudit(next, undefined, cursor)
                            } else {
                              setAuditCursor(null)
                              setAuditPage(next)
                              void loadRetentionAudit(next, undefined, null)
                            }
                          }}
                          className="border border-line px-2 py-0.5 text-micro text-ink hover:bg-bg disabled:opacity-40"
                        >
                          {__t('retention.auditNext')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {taskPaging && (
        <div data-tasks-paging className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-micro text-muted-ink">
          <span>
            {__t('toolObs.paging', {
              from: formatNumber(taskPaging.total === 0 ? 0 : taskPaging.offset + 1),
              to: formatNumber(taskPaging.offset + taskPaging.returned),
              total: formatNumber(taskPaging.total),
            })}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={taskPaging.offset <= 0 || taskPaging.loading}
              onClick={() => onTasksPrev?.()}
              className="inline-flex min-h-8 cursor-pointer items-center border border-ph-faint px-2 py-1 text-micro text-ph hover:bg-ph/15 disabled:cursor-default disabled:opacity-40"
            >
              {__t('toolObs.prev')}
            </button>
            <button
              type="button"
              disabled={!taskPaging.hasMore || taskPaging.loading}
              onClick={() => onTasksNext?.(taskPaging.nextOffset)}
              className="inline-flex min-h-8 cursor-pointer items-center border border-ph-faint px-2 py-1 text-micro text-ph hover:bg-ph/15 disabled:cursor-default disabled:opacity-40"
            >
              {__t('toolObs.next')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
