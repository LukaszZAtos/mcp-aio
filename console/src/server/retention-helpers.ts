// R573: retention policy, schedule, alarm and status helpers moved out of server-core.ts.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { lstat, readdir, stat } from 'node:fs/promises'
import { SLA_EXPORT_CHAIN_MAX_AGE_MS, SLA_EXPORT_CHAIN_MAX_ENTRIES, SLA_EXPORT_DIR_MAX_BYTES, SLA_EXPORT_FILE_MAX_COUNT } from '../../agent-env-mcp-server/src/lib/sla-metrics-export-limits.js'
import { SLA_DELIVERY_MAX_RECORDS, SLA_QUEUE_HISTORY_MAX, SLA_QUEUE_MAX_JOBS, SLA_DEAD_LETTER_MAX, SLA_DEAD_LETTER_MAX_AGE_MS, SLA_DELIVERY_DEDUPE_TTL_MS } from '../../agent-env-mcp-server/src/lib/sla-delivery-constants.js'
import { SKILL_SYNC_MAX_RUNS, SKILL_SYNC_MAX_BACKOFFS, SKILL_SYNC_MAX_STATE_BYTES } from '../../agent-env-mcp-server/src/sources/sync-constants.js'
import { TASK_MAX_AGE_DAYS, TASK_MAX_STORED } from '../../agent-env-mcp-server/src/store/observability-task-constants.js'
import type { ObservabilityTask } from '../../agent-env-mcp-server/src/store/observability-tasks.js'
import { describeError } from '../../agent-env-mcp-server/src/lib/result.js'
import { OSIRIS_STALL_ALERTS_MAX, OSIRIS_STALL_DAILY_KEY_MAX_AGE_MS, OSIRIS_STALL_WATCH_MAX_TASKS } from './task-stall-helpers.js'
import type { SlaMetricsChainState } from './sla-metrics-helpers.js'

const loadTaskArchive = () => import('../../agent-env-mcp-server/src/lib/task-archive.js')
const loadObservabilityTasks = () => import('../../agent-env-mcp-server/src/store/observability-tasks.js')

import { join } from 'node:path'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type { SlaDeliveryService } from '../../agent-env-mcp-server/src/lib/sla-delivery.js'

const OSIRIS_STALL_ALERT_MAX_AGE_DAYS = 30
const OSIRIS_STALL_DAILY_KEY_MAX_AGE_DAYS = 2
const SLA_DELIVERY_MAX_AGE_DAYS = 365
const SKILL_SYNC_RUN_MAX_AGE_DAYS = 30
const SKILL_SYNC_BACKOFF_MAX_AGE_DAYS = 7
const RETENTION_PRUNE_SCHEDULE_FILE = 'retention-prune-schedule.json'
const RETENTION_PRUNE_SCHEDULE_CONFIG_FILE = 'retention-prune-schedule-config.json'
const RETENTION_PRUNE_ALARM_STATE_FILE = 'retention-prune-alarm-state.json'
const TASK_ARCHIVE_RESIGN_STATE_FILE = 'task-archive-resign-state.json'
const RETENTION_SCHEDULE_MIN_ALARM_INTERVALS = 1
const RETENTION_SCHEDULE_MAX_ALARM_INTERVALS = 100
const RETENTION_SCHEDULE_MIN_INTERVAL_MS = 100
const RETENTION_SCHEDULE_MAX_INTERVAL_MS = 7 * 24 * 60 * 60_000
const RETENTION_SCHEDULE_MIN_ORPHAN_MS = 60_000
const RETENTION_SCHEDULE_MAX_ORPHAN_MS = 365 * 24 * 60 * 60_000
export type RetentionStateName = 'chain' | 'exports' | 'osirisStallAlerts' | 'slaDeliveries' | 'skillSyncState' | 'tasks'
const RETENTION_STATE_LIMIT_FIELDS = ['maxEntries', 'maxFiles', 'maxBytes', 'maxAlerts', 'maxKeys', 'maxTasks', 'maxRuns', 'maxBackoffs', 'maxJobs', 'maxDeadLetters', 'maxRecords', 'maxHistory', 'maxAgeDays', 'archiveMaxBytes', 'archiveMaxFiles'] as const
export interface RetentionScheduleWindow {
  id: string
  days: number[]
  startMinute: number
  endMinute: number
  timezone?: string
  intervalMs?: number
  states?: RetentionStateName[]
  label?: string
  mode?: 'open' | 'closed'
}
export interface RetentionScheduleMaintenanceWindow {
  id: string
  days: number[]
  startMinute: number
  endMinute: number
  timezone?: string
  reason?: string
}
export interface RetentionScheduleQuietWindow {
  id: string
  channel: 'webhook' | 'paging' | '*'
  routeKey?: string
  days: number[]
  startMinute: number
  endMinute: number
  timezone?: string
}
export interface RetentionScheduleTemplateRule {
  id: string
  channel: 'webhook' | 'paging'
  template: string
  severity?: string[]
  routeKeys?: string[]
  minLevel?: number
  maxLevel?: number
}
export type RetentionStateLimits = Partial<Record<RetentionStateName, Partial<Record<typeof RETENTION_STATE_LIMIT_FIELDS[number], number>>>>
export interface RetentionScheduleConfig {
  enabled: boolean
  intervalMs: number
  orphanMaxAgeMs: number
  dryRun: boolean
  alarmAfterIntervals: number
  alarmEscalationIntervals: number
  alarmLevel3Intervals: number
  alarmChannelTemplates: { webhook: string; paging: string }
  alarmEscalationWindows: RetentionScheduleWindow[]
  alarmQuietWindows: RetentionScheduleQuietWindow[]
  alarmTemplateRules: RetentionScheduleTemplateRule[]
  alarmMaintenanceWindows: RetentionScheduleMaintenanceWindow[]
  alarmLevel3ExtraRoutes: string[]
  windows: RetentionScheduleWindow[]
  exceptionWindows: RetentionScheduleWindow[]
  scheduleDualApproval: boolean
  stateLimits: RetentionStateLimits
  updatedAt: string | null
  updatedBy: string | null
}

export interface RetentionRuntimeState {
  retentionPruneTimer: ReturnType<typeof setInterval> | null
  retentionPruneNextRunAt: string | null
  retentionScheduleStartedAt: number | null
  retentionScheduleRuntime: RetentionScheduleConfig | null
}

export interface R569Deps {
  stores: UnifiedStores
  slaDelivery: SlaDeliveryService
  maxHistoryFileBytes: number
  osirisStallAlertFile: string
  slaMetricsExportsDir: string
  slaMetricsChainFile: string
  readSlaMetricsChainState: () => Promise<SlaMetricsChainState>
  readTaskArchiveResignState: () => Promise<Record<string, unknown>>
  retentionRuntime: RetentionRuntimeState
}

export function createRetentionHelpers(deps: R569Deps) {
  const { stores, slaDelivery, maxHistoryFileBytes: MAX_HISTORY_FILE_BYTES, osirisStallAlertFile, slaMetricsExportsDir, slaMetricsChainFile, readSlaMetricsChainState, readTaskArchiveResignState, retentionRuntime } = deps


function retentionPolicyPreview(policyConfig: RetentionScheduleConfig = getRetentionScheduleConfig()): Record<string, unknown> {
  const limits = policyConfig.stateLimits
  const lim = (state: RetentionStateName, field: typeof RETENTION_STATE_LIMIT_FIELDS[number], fallback: number): number => {
    const value = limits[state]?.[field]
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback
  }
  return {
    version: 1,
    scheduleLimitsApplied: limits,
    slaAuditChain: {
      maxEntries: lim('chain', 'maxEntries', SLA_EXPORT_CHAIN_MAX_ENTRIES),
      maxAgeDays: Math.round(SLA_EXPORT_CHAIN_MAX_AGE_MS / 86_400_000),
      maxFileBytes: MAX_HISTORY_FILE_BYTES,
    },
    slaMetricsExports: {
      maxFiles: lim('exports', 'maxFiles', SLA_EXPORT_FILE_MAX_COUNT),
      maxDirBytes: lim('exports', 'maxBytes', SLA_EXPORT_DIR_MAX_BYTES),
      orphanMaxAgeHours: Math.round((stores.config.slaExportOrphanMaxAgeMs / 3_600_000) * 100) / 100,
      orphanMaxAgeMs: stores.config.slaExportOrphanMaxAgeMs,
    },
    osirisStallAlerts: {
      maxAlerts: lim('osirisStallAlerts', 'maxAlerts', OSIRIS_STALL_ALERTS_MAX),
      maxAlertAgeDays: lim('osirisStallAlerts', 'maxAgeDays', OSIRIS_STALL_ALERT_MAX_AGE_DAYS),
      maxKeys: lim('osirisStallAlerts', 'maxKeys', 500),
      maxTasks: lim('osirisStallAlerts', 'maxTasks', 200),
      dailyKeyMaxAgeDays: OSIRIS_STALL_DAILY_KEY_MAX_AGE_DAYS,
      watchLimit: OSIRIS_STALL_WATCH_MAX_TASKS,
    },
    slaDeliveries: {
      maxRecords: lim('slaDeliveries', 'maxRecords', SLA_DELIVERY_MAX_RECORDS),
      maxHistory: lim('slaDeliveries', 'maxHistory', SLA_QUEUE_HISTORY_MAX),
      maxAgeDays: lim('slaDeliveries', 'maxAgeDays', SLA_DELIVERY_MAX_AGE_DAYS),
      maxJobs: lim('slaDeliveries', 'maxJobs', SLA_QUEUE_MAX_JOBS),
      maxDeadLetters: lim('slaDeliveries', 'maxDeadLetters', SLA_DEAD_LETTER_MAX),
      deadLetterMaxAgeDays: Math.round(SLA_DEAD_LETTER_MAX_AGE_MS / 86_400_000),
      dedupeTtlHours: Math.round(SLA_DELIVERY_DEDUPE_TTL_MS / 3_600_000),
    },
    skillSyncState: {
      maxRuns: lim('skillSyncState', 'maxRuns', SKILL_SYNC_MAX_RUNS),
      maxRunAgeDays: SKILL_SYNC_RUN_MAX_AGE_DAYS,
      maxBackoffs: lim('skillSyncState', 'maxBackoffs', SKILL_SYNC_MAX_BACKOFFS),
      maxBackoffAgeDays: SKILL_SYNC_BACKOFF_MAX_AGE_DAYS,
      maxBytes: SKILL_SYNC_MAX_STATE_BYTES,
    },
    tasks: {
      maxEntries: lim('tasks', 'maxEntries', TASK_MAX_STORED),
      maxAgeDays: TASK_MAX_AGE_DAYS,
      archiveMaxBytes: lim('tasks', 'archiveMaxBytes', stores.config.observabilityTaskArchiveMaxBytes),
      archiveMaxFiles: lim('tasks', 'archiveMaxFiles', stores.config.observabilityTaskArchiveMaxFiles),
    },
  }
}

function timeBounds(values: Array<number | null | undefined>): { oldestAt: string | null; newestAt: string | null } {
  const finite = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  if (finite.length === 0) return { oldestAt: null, newestAt: null }
  return { oldestAt: new Date(Math.min(...finite)).toISOString(), newestAt: new Date(Math.max(...finite)).toISOString() }
}

async function statFileInfo(path: string): Promise<{ exists: boolean; sizeBytes: number; mtimeMs: number | null }> {
  try {
    const info = await stat(path)
    return { exists: info.isFile(), sizeBytes: info.isFile() ? info.size : 0, mtimeMs: info.isFile() ? info.mtimeMs : null }
  } catch {
    return { exists: false, sizeBytes: 0, mtimeMs: null }
  }
}

async function readTasksArchiveStatus(archiveDir: string, limits: { maxBytes: number; maxFiles: number }): Promise<{
  dir: string
  exists: boolean
  files: number
  sizeBytes: number
  entries: number
  oldestAt: string | null
  newestAt: string | null
  limits: { maxBytes: number; maxFiles: number }
  overLimit: boolean
}> {
  const files = await ((await loadTaskArchive()).listTaskArchiveFiles)(archiveDir)
  const sizeBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0)
  const entries = files.reduce((sum, file) => sum + file.entries, 0)
  const times = files.map((file) => file.mtimeMs)
  return {
    dir: 'observability-tasks-archive',
    exists: files.length > 0 || existsSync(archiveDir),
    files: files.length,
    sizeBytes,
    entries,
    limits,
    overLimit: files.length > limits.maxFiles || (files.length > 1 && sizeBytes > limits.maxBytes),
    ...timeBounds(times),
  }
}

function retentionHealthMetric(used: number, limit: number): { status: 'ok' | 'warn' | 'critical'; used: number; limit: number; percent: number } {
  const percent = limit > 0 ? Math.round((used / limit) * 100) : 0
  return { status: percent >= 100 ? 'critical' : percent >= 80 ? 'warn' : 'ok', used, limit, percent }
}

function worstRetentionHealth(statuses: Array<'ok' | 'warn' | 'critical'>): 'ok' | 'warn' | 'critical' {
  return statuses.includes('critical') ? 'critical' : statuses.includes('warn') ? 'warn' : 'ok'
}

async function pruneOsirisStallAlerts(nowMs: number, options: { apply?: boolean } = {}): Promise<{
  changed: boolean
  droppedAlerts: number
  droppedKeys: number
  droppedTasks: number
}> {
  const apply = options.apply !== false
  const raw = await readTextFile(osirisStallAlertFile)
  if (!raw) return { changed: false, droppedAlerts: 0, droppedKeys: 0, droppedTasks: 0 }
  const parsed = JSON.parse(raw) as { keys?: unknown; tasks?: unknown; alerts?: unknown; trimmedStart?: unknown; trimmedAt?: unknown }
  const keys = parsed.keys && typeof parsed.keys === 'object' && !Array.isArray(parsed.keys) ? parsed.keys as Record<string, unknown> : {}
  const tasks = parsed.tasks && typeof parsed.tasks === 'object' && !Array.isArray(parsed.tasks) ? parsed.tasks as Record<string, unknown> : {}
  const alerts = Array.isArray(parsed.alerts) ? parsed.alerts.filter((row) => Boolean(row) && typeof row === 'object' && !Array.isArray(row)) as Array<Record<string, unknown>> : []
  const alertCutoff = nowMs - OSIRIS_STALL_ALERT_MAX_AGE_DAYS * 86_400_000
  const keptAlerts = alerts.filter((row) => {
    const at = typeof row.at === 'string' ? Date.parse(row.at) : Number.NaN
    return Number.isFinite(at) && at >= alertCutoff
  }).slice(-OSIRIS_STALL_ALERTS_MAX)
  const todayUtcMs = Date.parse(`${new Date(nowMs).toISOString().slice(0, 10)}T00:00:00.000Z`)
  const dayCutoff = todayUtcMs - OSIRIS_STALL_DAILY_KEY_MAX_AGE_MS
  const keptKeys: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(keys)) {
    const suffix = key.includes(':') ? key.slice(key.indexOf(':') + 1) : ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(suffix)) {
      const keyMs = Date.parse(`${suffix}T00:00:00.000Z`)
      if (!Number.isFinite(keyMs) || keyMs < dayCutoff) continue
    }
    keptKeys[key] = value
  }
  const trimmedKeys = Object.fromEntries(Object.entries(keptKeys).slice(-500))
  const trimmedTasks = Object.fromEntries(Object.entries(tasks).slice(-200))
  const droppedAlerts = alerts.length - keptAlerts.length
  const droppedKeys = Object.keys(keys).length - Object.keys(trimmedKeys).length
  const droppedTasks = Object.keys(tasks).length - Object.keys(trimmedTasks).length
  const changed = droppedAlerts > 0 || droppedKeys > 0 || droppedTasks > 0
  if (changed && apply) {
    const trimmedAt = new Date(nowMs).toISOString()
    await writeFileAtomic(osirisStallAlertFile, `${JSON.stringify({
      version: 1,
      keys: trimmedKeys,
      tasks: trimmedTasks,
      alerts: keptAlerts,
      trimmedStart: true,
      trimmedAt,
    })}\n`, { mode: 0o600 })
  }
  return { changed, droppedAlerts, droppedKeys, droppedTasks }
}


const RETENTION_STATE_NAMES: RetentionStateName[] = ['chain', 'exports', 'osirisStallAlerts', 'slaDeliveries', 'skillSyncState', 'tasks']


function retentionTimezoneValid(timezone: string): boolean {
  if (!timezone || timezone.length > 80) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(0); return true } catch { return false }
}
function retentionZonedParts(ms: number, timezone: string): { year: number; month: number; day: number; hour: number; minute: number; dayOfWeek: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms))
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? '0')
  const year = get('year'); const month = get('month'); const day = get('day')
  const hour = get('hour') % 24; const minute = get('minute')
  return { year, month, day, hour, minute, dayOfWeek: new Date(Date.UTC(year, month - 1, day)).getUTCDay() }
}
function retentionZonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timezone: string): number {
  const target = Date.UTC(year, month - 1, day, hour, minute)
  let guess = target
  for (let i = 0; i < 4; i += 1) {
    const p = retentionZonedParts(guess, timezone)
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
    const diff = target - asUtc
    if (diff === 0) break
    guess += diff
  }
  return guess
}
function retentionWindowAt(window: { id: string; days: number[]; startMinute: number; endMinute: number; timezone?: string }, nowMs: number): boolean {
  const p = retentionZonedParts(nowMs, window.timezone ?? 'UTC')
  const minute = p.hour * 60 + p.minute
  return window.days.includes(p.dayOfWeek) && minute >= window.startMinute && minute < window.endMinute
}
function retentionWindowOccurrences(window: { days: number[]; startMinute: number; endMinute: number; timezone?: string }, nowMs: number, daysAhead: number): Array<{ start: number; end: number }> {
  const tz = window.timezone ?? 'UTC'
  const p = retentionZonedParts(nowMs, tz)
  const base = Date.UTC(p.year, p.month - 1, p.day)
  const occurrences: Array<{ start: number; end: number }> = []
  for (let offset = -1; offset <= daysAhead; offset += 1) {
    const civil = new Date(base + offset * 86_400_000)
    const dow = civil.getUTCDay()
    if (!window.days.includes(dow)) continue
    const start = retentionZonedTimeToUtc(civil.getUTCFullYear(), civil.getUTCMonth() + 1, civil.getUTCDate(), Math.floor(window.startMinute / 60), window.startMinute % 60, tz)
    const end = retentionZonedTimeToUtc(civil.getUTCFullYear(), civil.getUTCMonth() + 1, civil.getUTCDate(), Math.floor(window.endMinute / 60), window.endMinute % 60, tz)
    occurrences.push({ start, end })
  }
  return occurrences
}
function normalizeRetentionQuietWindows(raw: unknown): { ok: true; windows: RetentionScheduleQuietWindow[] } | { ok: false; code: string } {
  const code = 'INVALID_RETENTION_SCHEDULE_QUIET_WINDOWS'
  if (raw === null) return { ok: true, windows: [] }
  if (!Array.isArray(raw) || raw.length > 48) return { ok: false, code }
  const windows: RetentionScheduleQuietWindow[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false, code }
    const value = item as Record<string, unknown>
    const id = typeof value.id === 'string' && value.id.trim() ? value.id.trim() : `quiet-${windows.length + 1}`
    if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(id) || seen.has(id)) return { ok: false, code }
    seen.add(id)
    const channelRaw = value.channel ?? '*'
    if (channelRaw !== 'webhook' && channelRaw !== 'paging' && channelRaw !== '*') return { ok: false, code }
    let routeKey: string | undefined
    if (value.routeKey !== undefined && value.routeKey !== null && value.routeKey !== '') {
      if (typeof value.routeKey !== 'string' || !/^[A-Za-z0-9_.:-]{1,100}$/.test(value.routeKey)) return { ok: false, code }
      routeKey = value.routeKey
    }
    let days: number[] = [0, 1, 2, 3, 4, 5, 6]
    if (value.days !== undefined) {
      if (!Array.isArray(value.days) || value.days.length === 0 || value.days.length > 7) return { ok: false, code }
      const out: number[] = []
      for (const day of value.days) {
        if (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6) return { ok: false, code }
        if (!out.includes(day)) out.push(day)
      }
      days = out.sort((a, b) => a - b)
    }
    const startMinute = value.startMinute
    const endMinute = value.endMinute
    if (typeof startMinute !== 'number' || !Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1439 ||
      typeof endMinute !== 'number' || !Number.isInteger(endMinute) || endMinute < 1 || endMinute > 1440 || startMinute >= endMinute) return { ok: false, code }
    let timezone: string | undefined
    if (value.timezone !== undefined && value.timezone !== null && value.timezone !== '') {
      if (typeof value.timezone !== 'string' || !retentionTimezoneValid(value.timezone)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_TIMEZONE' }
      timezone = value.timezone
    }
    windows.push({ id, channel: channelRaw, ...(routeKey ? { routeKey } : {}), days, startMinute, endMinute, ...(timezone ? { timezone } : {}) })
  }
  return { ok: true, windows }
}
function normalizeRetentionMaintenanceWindows(raw: unknown): { ok: true; windows: RetentionScheduleMaintenanceWindow[] } | { ok: false; code: string } {
  const code = 'INVALID_RETENTION_SCHEDULE_MAINTENANCE_WINDOWS'
  if (raw === null) return { ok: true, windows: [] }
  if (!Array.isArray(raw) || raw.length > 48) return { ok: false, code }
  const windows: RetentionScheduleMaintenanceWindow[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false, code }
    const value = item as Record<string, unknown>
    const id = typeof value.id === 'string' && value.id.trim() ? value.id.trim() : `maintenance-${windows.length + 1}`
    if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(id) || seen.has(id)) return { ok: false, code }
    seen.add(id)
    let days: number[] = [0, 1, 2, 3, 4, 5, 6]
    if (value.days !== undefined) {
      if (!Array.isArray(value.days) || value.days.length === 0 || value.days.length > 7) return { ok: false, code }
      const out: number[] = []
      for (const day of value.days) {
        if (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6) return { ok: false, code }
        if (!out.includes(day)) out.push(day)
      }
      days = out.sort((a, b) => a - b)
    }
    const startMinute = value.startMinute
    const endMinute = value.endMinute
    if (typeof startMinute !== 'number' || !Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1439 ||
      typeof endMinute !== 'number' || !Number.isInteger(endMinute) || endMinute < 1 || endMinute > 1440 || startMinute >= endMinute) return { ok: false, code }
    let timezone: string | undefined
    if (value.timezone !== undefined && value.timezone !== null && value.timezone !== '') {
      if (typeof value.timezone !== 'string' || !retentionTimezoneValid(value.timezone)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_TIMEZONE' }
      timezone = value.timezone
    }
    let reason: string | undefined
    if (value.reason !== undefined && value.reason !== null && value.reason !== '') {
      if (typeof value.reason !== 'string' || value.reason.length > 200 || /[\u0000-\u001f\u007f]/.test(value.reason)) return { ok: false, code }
      reason = value.reason.trim() || undefined
    }
    windows.push({ id, days, startMinute, endMinute, ...(timezone ? { timezone } : {}), ...(reason ? { reason } : {}) })
  }
  return { ok: true, windows }
}
function normalizeRetentionLevel3Routes(raw: unknown): { ok: true; routes: string[] } | { ok: false; code: string } {
  const code = 'INVALID_RETENTION_SCHEDULE_LEVEL3_ROUTES'
  if (raw === null) return { ok: true, routes: [] }
  if (!Array.isArray(raw) || raw.length > 24) return { ok: false, code }
  const routes: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string' || !/^[A-Za-z0-9_.:-]{1,100}$/.test(entry.trim())) return { ok: false, code }
    if (!routes.includes(entry.trim())) routes.push(entry.trim())
  }
  return { ok: true, routes }
}
function normalizeRetentionTemplateRules(raw: unknown): { ok: true; rules: RetentionScheduleTemplateRule[] } | { ok: false; code: string } {
  const code = 'INVALID_RETENTION_SCHEDULE_ALARM_TEMPLATE_RULES'
  if (raw === null) return { ok: true, rules: [] }
  if (!Array.isArray(raw) || raw.length > 48) return { ok: false, code }
  const rules: RetentionScheduleTemplateRule[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false, code }
    const value = item as Record<string, unknown>
    const id = typeof value.id === 'string' && value.id.trim() ? value.id.trim() : `rule-${rules.length + 1}`
    if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(id) || seen.has(id)) return { ok: false, code }
    seen.add(id)
    if (value.channel !== 'webhook' && value.channel !== 'paging') return { ok: false, code }
    if (typeof value.template !== 'string' || value.template.length > 4000) return { ok: false, code }
    const list = (input: unknown): string[] | null => {
      if (input === undefined || input === null || input === '') return null
      const values = Array.isArray(input) ? input : [input]
      const out: string[] = []
      for (const entry of values) {
        if (typeof entry !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(entry)) return null
        if (!out.includes(entry)) out.push(entry)
      }
      return out.length > 0 ? out : null
    }
    const severityInput = value.severity ?? value.severities
    const severity = list(severityInput)
    if (severityInput !== undefined && severityInput !== null && severityInput !== '' && severity === null) return { ok: false, code }
    const routeInput = value.routeKeys ?? value.routes ?? value.routeKey
    const routeKeys = list(routeInput)
    if (routeInput !== undefined && routeInput !== null && routeInput !== '' && routeKeys === null) return { ok: false, code }
    let minLevel: number | undefined; let maxLevel: number | undefined
    for (const key of ['minLevel', 'maxLevel'] as const) {
      const v = value[key]
      if (v === undefined) continue
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 3) return { ok: false, code }
      if (key === 'minLevel') minLevel = v; else maxLevel = v
    }
    if (minLevel !== undefined && maxLevel !== undefined && minLevel > maxLevel) return { ok: false, code }
    rules.push({ id, channel: value.channel, template: value.template, ...(severity ? { severity } : {}), ...(routeKeys ? { routeKeys } : {}), ...(minLevel !== undefined ? { minLevel } : {}), ...(maxLevel !== undefined ? { maxLevel } : {}) })
  }
  return { ok: true, rules }
}

function retentionCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map((entry) => retentionCanonicalJson(entry)).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${retentionCanonicalJson(record[key])}`).join(',')}}`
}

function normalizeRetentionScheduleWindows(raw: unknown, options: { checkConflicts?: boolean } = {}): { ok: true; windows: RetentionScheduleWindow[] } | { ok: false; code: string; error: string; conflicts?: Array<Record<string, unknown>> } {
  if (!Array.isArray(raw)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
  if (raw.length > 24) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
  const windows: RetentionScheduleWindow[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
    const value = item as Record<string, unknown>
    const idRaw = typeof value.id === 'string' ? value.id.trim() : ''
    const id = idRaw || `window-${windows.length + 1}`
    if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(id) || seen.has(id)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
    seen.add(id)
    let days: number[] = [0, 1, 2, 3, 4, 5, 6]
    if (value.days !== undefined) {
      if (!Array.isArray(value.days) || value.days.length === 0 || value.days.length > 7) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
      const parsedDays: number[] = []
      for (const day of value.days) {
        if (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
        if (!parsedDays.includes(day)) parsedDays.push(day)
      }
      days = parsedDays.sort((a, b) => a - b)
    }
    const startMinute = value.startMinute
    const endMinute = value.endMinute
    if (typeof startMinute !== 'number' || !Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1439 ||
      typeof endMinute !== 'number' || !Number.isInteger(endMinute) || endMinute < 1 || endMinute > 1440 || startMinute >= endMinute) {
      return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
    }
    let intervalMs: number | undefined
    if (value.intervalMs !== undefined || value.intervalMinutes !== undefined) {
      let candidate: number | null = null
      if (value.intervalMs !== undefined) {
        if (typeof value.intervalMs !== 'number' || !Number.isInteger(value.intervalMs)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
        candidate = value.intervalMs
      } else if (typeof value.intervalMinutes === 'number' && Number.isFinite(value.intervalMinutes)) {
        candidate = Math.round(value.intervalMinutes * 60_000)
      }
      if (candidate === null || candidate < RETENTION_SCHEDULE_MIN_INTERVAL_MS || candidate > RETENTION_SCHEDULE_MAX_INTERVAL_MS) {
        return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
      }
      intervalMs = candidate
    }
    let states: RetentionStateName[] | undefined
    if (value.states !== undefined) {
      if (!Array.isArray(value.states) || value.states.length === 0) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
      const parsedStates: RetentionStateName[] = []
      for (const state of value.states) {
        if (typeof state !== 'string' || !(RETENTION_STATE_NAMES as string[]).includes(state)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
        if (!parsedStates.includes(state as RetentionStateName)) parsedStates.push(state as RetentionStateName)
      }
      states = parsedStates
    }
    let timezone: string | undefined
    if (value.timezone !== undefined && value.timezone !== null && value.timezone !== '') {
      if (typeof value.timezone !== 'string' || !retentionTimezoneValid(value.timezone)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_TIMEZONE', error: 'INVALID_RETENTION_SCHEDULE_TIMEZONE' }
      timezone = value.timezone
    }
    let label: string | undefined
    if (value.label !== undefined || value.name !== undefined) {
      const rawLabel = value.label ?? value.name
      if (typeof rawLabel !== 'string' || rawLabel.length > 80 || /[\u0000-\u001f\u007f]/.test(rawLabel)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
      if (rawLabel.trim()) label = rawLabel.trim()
    }
    let mode: 'open' | 'closed' | undefined
    if (value.mode !== undefined) {
      if (value.mode !== 'open' && value.mode !== 'closed') return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
      mode = value.mode
    }
    if (value.open !== undefined) {
      if (typeof value.open !== 'boolean') return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_WINDOWS', error: 'INVALID_RETENTION_SCHEDULE_WINDOWS' }
      mode = value.open ? 'open' : 'closed'
    }
    windows.push({ id, days, startMinute, endMinute, ...(timezone ? { timezone } : {}), ...(intervalMs !== undefined ? { intervalMs } : {}), ...(states ? { states } : {}), ...(label ? { label } : {}), ...(mode ? { mode } : {}) })
  }
  windows.sort((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute || a.id.localeCompare(b.id))
  const conflicts: Array<Record<string, unknown>> = []
  if (options.checkConflicts !== false) {
    const nowMs = Date.now()
    for (let i = 0; i < windows.length; i += 1) {
      for (let j = i + 1; j < windows.length; j += 1) {
        const a = windows[i]!; const b = windows[j]!
        if ((a.timezone ?? 'UTC') === (b.timezone ?? 'UTC')) {
          const sharedDays = a.days.filter((day) => b.days.includes(day))
          if (sharedDays.length === 0) continue
          const overlapStart = Math.max(a.startMinute, b.startMinute)
          const overlapEnd = Math.min(a.endMinute, b.endMinute)
          if (overlapStart < overlapEnd) conflicts.push({ a: a.id, b: b.id, days: sharedDays, overlapStart, overlapEnd })
        } else {
          const occA = retentionWindowOccurrences(a, nowMs, 7)
          const occB = retentionWindowOccurrences(b, nowMs, 7)
          const overlap = occA.find((x) => occB.some((y) => Math.max(x.start, y.start) < Math.min(x.end, y.end)))
          if (overlap) conflicts.push({ a: a.id, b: b.id, overlapStart: overlap.start, overlapEnd: overlap.end, timezoneA: a.timezone ?? 'UTC', timezoneB: b.timezone ?? 'UTC' })
        }
      }
    }
  }
  if (conflicts.length > 0) return { ok: false, code: 'RETENTION_SCHEDULE_WINDOW_CONFLICT', error: 'RETENTION_SCHEDULE_WINDOW_CONFLICT', conflicts }
  return { ok: true, windows }
}

function normalizeRetentionStateLimits(raw: unknown): { ok: true; stateLimits: RetentionStateLimits } | { ok: false; code: string; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS', error: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' }
  const out: RetentionStateLimits = {}
  for (const [state, limitsRaw] of Object.entries(raw as Record<string, unknown>)) {
    if (!(RETENTION_STATE_NAMES as string[]).includes(state)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS', error: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' }
    if (!limitsRaw || typeof limitsRaw !== 'object' || Array.isArray(limitsRaw)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS', error: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' }
    const limits: Partial<Record<typeof RETENTION_STATE_LIMIT_FIELDS[number], number>> = {}
    for (const [field, value] of Object.entries(limitsRaw as Record<string, unknown>)) {
      if (!(RETENTION_STATE_LIMIT_FIELDS as readonly string[]).includes(field)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS', error: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' }
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || (field !== 'maxAgeDays' && !Number.isInteger(value))) {
        return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS', error: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' }
      }
      if (field === 'maxAgeDays' && value > 3650) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS', error: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' }
      limits[field as typeof RETENTION_STATE_LIMIT_FIELDS[number]] = field === 'maxAgeDays' ? Math.round(value * 100) / 100 : Math.trunc(value)
    }
    out[state as RetentionStateName] = limits
  }
  return { ok: true, stateLimits: out }
}

function retentionExceptionWindowAt(config: RetentionScheduleConfig, nowMs: number): RetentionScheduleWindow | null {
  return config.exceptionWindows.find((window) => retentionWindowAt(window, nowMs)) ?? null
}
function retentionCurrentWindow(config: RetentionScheduleConfig, nowMs: number): RetentionScheduleWindow | null {
  const exception = retentionExceptionWindowAt(config, nowMs)
  if (exception) return exception.mode === 'open' ? exception : null
  if (config.windows.length === 0) return null
  const matching = config.windows.filter((window) => retentionWindowAt(window, nowMs))
  if (matching.length === 0) return null
  return [...matching].sort((a, b) => (a.intervalMs ?? config.intervalMs) - (b.intervalMs ?? config.intervalMs))[0] ?? null
}

function retentionScheduleWindowAllows(config: RetentionScheduleConfig, nowMs: number): boolean {
  const exception = retentionExceptionWindowAt(config, nowMs)
  if (exception) return exception.mode === 'open'
  if (config.windows.length === 0) return true
  return retentionCurrentWindow(config, nowMs) !== null
}

function nextRetentionWindowStart(config: RetentionScheduleConfig, nowMs: number): string | null {
  if (config.windows.length === 0 && config.exceptionWindows.length === 0) return null
  let best: number | null = null
  for (const window of config.windows) {
    for (const occurrence of retentionWindowOccurrences(window, nowMs, 9)) {
      if (occurrence.start > nowMs && (best === null || occurrence.start < best)) best = occurrence.start
    }
  }
  return best === null ? null : new Date(best).toISOString()
}
function retentionMaintenanceWindowAt(config: RetentionScheduleConfig, nowMs: number): RetentionScheduleMaintenanceWindow | null {
  return config.alarmMaintenanceWindows.find((window) => retentionWindowAt(window, nowMs)) ?? null
}
function retentionEscalationWindowAllows(config: RetentionScheduleConfig, nowMs: number): boolean {
  if (config.alarmEscalationWindows.length === 0) return true
  return config.alarmEscalationWindows.some((window) => retentionWindowAt(window, nowMs))
}
function retentionChannelQuiet(config: RetentionScheduleConfig, channel: 'webhook' | 'paging', routeKey: string, nowMs: number): RetentionScheduleQuietWindow | null {
  return config.alarmQuietWindows.find((window) => (window.channel === '*' || window.channel === channel) && (!window.routeKey || window.routeKey === routeKey) && retentionWindowAt(window, nowMs)) ?? null
}
function retentionTemplateFor(config: RetentionScheduleConfig, channel: 'webhook' | 'paging', routeKey: string, alarm: Record<string, unknown>, level: number): string {
  const severity = typeof alarm.severity === 'string' ? alarm.severity : 'warn'
  const rule = config.alarmTemplateRules.find((entry) => entry.channel === channel && (!entry.severity || entry.severity.includes(severity)) && (!entry.routeKeys || entry.routeKeys.includes(routeKey)) && (entry.minLevel === undefined || level >= entry.minLevel) && (entry.maxLevel === undefined || level <= entry.maxLevel))
  return rule?.template || config.alarmChannelTemplates[channel] || ''
}
function retentionMergeStateLimits(current: RetentionStateLimits, patch: unknown, mode: unknown): { ok: true; stateLimits: RetentionStateLimits } | { ok: false; code: string } {
  const merge = mode === true || mode === 'merge' || mode === 'patch' || mode === 'delta'
  if (!merge) return normalizeRetentionStateLimits(patch)
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' }
  const merged: Record<string, Record<string, unknown>> = {}
  for (const [state, limits] of Object.entries(current)) merged[state] = { ...limits }
  for (const [state, limitsRaw] of Object.entries(patch as Record<string, unknown>)) {
    if (!(RETENTION_STATE_NAMES as string[]).includes(state) || !limitsRaw || typeof limitsRaw !== 'object' || Array.isArray(limitsRaw)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' }
    const target = merged[state] ?? {}
    for (const [field, value] of Object.entries(limitsRaw as Record<string, unknown>)) {
      if (!(RETENTION_STATE_LIMIT_FIELDS as readonly string[]).includes(field)) return { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' }
      if (value === null) delete target[field]
      else target[field] = value
    }
    if (Object.keys(target).length === 0) delete merged[state]; else merged[state] = target
  }
  return normalizeRetentionStateLimits(merged)
}

function retentionScheduleConfigSnapshot(config: RetentionScheduleConfig): Record<string, unknown> {
  return {
    enabled: config.enabled,
    dryRun: config.dryRun,
    intervalMs: config.intervalMs,
    orphanMaxAgeMs: config.orphanMaxAgeMs,
    alarmAfterIntervals: config.alarmAfterIntervals,
    alarmEscalationIntervals: config.alarmEscalationIntervals,
    alarmLevel3Intervals: config.alarmLevel3Intervals,
    alarmLevel3ThresholdMs: config.intervalMs * (config.alarmAfterIntervals + config.alarmEscalationIntervals + config.alarmLevel3Intervals),
    alarmChannelTemplates: { ...config.alarmChannelTemplates },
    alarmEscalationWindows: config.alarmEscalationWindows.map((window) => ({ ...window, days: [...window.days] })),
    alarmQuietWindows: config.alarmQuietWindows.map((window) => ({ ...window, days: [...window.days] })),
    alarmTemplateRules: config.alarmTemplateRules.map((rule) => ({ ...rule, ...(rule.severity ? { severity: [...rule.severity] } : {}), ...(rule.routeKeys ? { routeKeys: [...rule.routeKeys] } : {}) })),
    windows: config.windows.map((window) => ({ ...window, days: [...window.days], ...(window.states ? { states: [...window.states] } : {}) })),
    exceptionWindows: config.exceptionWindows.map((window) => ({ ...window, days: [...window.days], ...(window.states ? { states: [...window.states] } : {}) })),
    scheduleDualApproval: config.scheduleDualApproval,
    alarmMaintenanceWindows: config.alarmMaintenanceWindows.map((window) => ({ ...window, days: [...window.days] })),
    alarmLevel3ExtraRoutes: [...config.alarmLevel3ExtraRoutes],
    stateLimits: config.stateLimits,
  }
}

function retentionScheduleDiff(before: RetentionScheduleConfig, after: RetentionScheduleConfig, changed: string[]): Array<Record<string, unknown>> {
  const beforeSnap = retentionScheduleConfigSnapshot(before)
  const afterSnap = retentionScheduleConfigSnapshot(after)
  return changed.map((field) => ({ field, before: beforeSnap[field] ?? null, after: afterSnap[field] ?? null }))
}

function retentionSchedulePreviewHash(before: RetentionScheduleConfig, after: RetentionScheduleConfig): string {
  return createHash('sha256').update(retentionCanonicalJson({ current: retentionScheduleConfigSnapshot(before), next: retentionScheduleConfigSnapshot(after) })).digest('hex')
}

function validateRetentionSchedulePatch(current: RetentionScheduleConfig, body: Record<string, unknown>): { ok: true; next: RetentionScheduleConfig; changed: string[] } | { ok: false; code: string; error: string; conflicts?: Array<Record<string, unknown>> } {
  const next: RetentionScheduleConfig = { ...current, alarmChannelTemplates: { ...current.alarmChannelTemplates }, alarmEscalationWindows: current.alarmEscalationWindows.map((window) => ({ ...window, days: [...window.days] })), alarmQuietWindows: current.alarmQuietWindows.map((window) => ({ ...window, days: [...window.days] })), alarmMaintenanceWindows: current.alarmMaintenanceWindows.map((window) => ({ ...window, days: [...window.days] })), alarmLevel3ExtraRoutes: [...current.alarmLevel3ExtraRoutes], alarmTemplateRules: current.alarmTemplateRules.map((rule) => ({ ...rule })), windows: current.windows.map((window) => ({ ...window, days: [...window.days], ...(window.states ? { states: [...window.states] } : {}) })), exceptionWindows: current.exceptionWindows.map((window) => ({ ...window, days: [...window.days], ...(window.states ? { states: [...window.states] } : {}) })), stateLimits: current.stateLimits }
  const fail = (code: string, conflicts?: Array<Record<string, unknown>>) => ({ ok: false as const, code, error: code, ...(conflicts ? { conflicts } : {}) })
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') return fail('INVALID_RETENTION_SCHEDULE_ENABLED')
    next.enabled = body.enabled
  }
  if (body.dryRun !== undefined) {
    if (typeof body.dryRun !== 'boolean') return fail('INVALID_RETENTION_SCHEDULE_DRY_RUN')
    next.dryRun = body.dryRun
  }
  if (body.intervalMs !== undefined || body.intervalMinutes !== undefined) {
    let intervalMs: number | null = null
    if (body.intervalMs !== undefined) {
      if (typeof body.intervalMs !== 'number' || !Number.isFinite(body.intervalMs) || !Number.isInteger(body.intervalMs)) return fail('INVALID_RETENTION_SCHEDULE_INTERVAL')
      intervalMs = body.intervalMs
    } else if (typeof body.intervalMinutes === 'number' && Number.isFinite(body.intervalMinutes)) intervalMs = Math.round(body.intervalMinutes * 60_000)
    if (intervalMs === null || intervalMs < RETENTION_SCHEDULE_MIN_INTERVAL_MS || intervalMs > RETENTION_SCHEDULE_MAX_INTERVAL_MS) return fail('INVALID_RETENTION_SCHEDULE_INTERVAL')
    next.intervalMs = intervalMs
  }
  if (body.orphanMaxAgeMs !== undefined || body.orphanMaxAgeHours !== undefined) {
    let orphanMs: number | null = null
    if (body.orphanMaxAgeMs !== undefined) {
      if (typeof body.orphanMaxAgeMs !== 'number' || !Number.isFinite(body.orphanMaxAgeMs) || !Number.isInteger(body.orphanMaxAgeMs)) return fail('INVALID_RETENTION_SCHEDULE_ORPHAN_MAX_AGE')
      orphanMs = body.orphanMaxAgeMs
    } else if (typeof body.orphanMaxAgeHours === 'number' && Number.isFinite(body.orphanMaxAgeHours)) orphanMs = Math.round(body.orphanMaxAgeHours * 3_600_000)
    if (orphanMs === null || orphanMs < RETENTION_SCHEDULE_MIN_ORPHAN_MS || orphanMs > RETENTION_SCHEDULE_MAX_ORPHAN_MS) return fail('INVALID_RETENTION_SCHEDULE_ORPHAN_MAX_AGE')
    next.orphanMaxAgeMs = orphanMs
  }
  const rawAlarmIntervals = body.alarmAfterIntervals ?? body.alertAfterIntervals ?? body.missedIntervalsThreshold ?? body.alarmIntervals ?? body.staleAfterIntervals
  if (rawAlarmIntervals !== undefined) {
    if (typeof rawAlarmIntervals !== 'number' || !Number.isFinite(rawAlarmIntervals) || !Number.isInteger(rawAlarmIntervals) ||
      rawAlarmIntervals < RETENTION_SCHEDULE_MIN_ALARM_INTERVALS || rawAlarmIntervals > RETENTION_SCHEDULE_MAX_ALARM_INTERVALS) return fail('INVALID_RETENTION_SCHEDULE_ALARM_INTERVALS')
    next.alarmAfterIntervals = rawAlarmIntervals
  }
  const rawEscalation = body.alarmEscalationIntervals ?? body.escalationIntervals ?? body.escalationAfterIntervals
  if (rawEscalation !== undefined) {
    if (typeof rawEscalation !== 'number' || !Number.isFinite(rawEscalation) || !Number.isInteger(rawEscalation) ||
      rawEscalation < RETENTION_SCHEDULE_MIN_ALARM_INTERVALS || rawEscalation > RETENTION_SCHEDULE_MAX_ALARM_INTERVALS) return fail('INVALID_RETENTION_SCHEDULE_ESCALATION_INTERVALS')
    next.alarmEscalationIntervals = rawEscalation
  }
  const rawLevel3 = body.alarmLevel3Intervals ?? body.alarmThirdLevelIntervals ?? body.level3EscalationIntervals ?? body.alarmLevel3AfterIntervals
  if (rawLevel3 !== undefined) {
    if (typeof rawLevel3 !== 'number' || !Number.isFinite(rawLevel3) || !Number.isInteger(rawLevel3) ||
      rawLevel3 < RETENTION_SCHEDULE_MIN_ALARM_INTERVALS || rawLevel3 > RETENTION_SCHEDULE_MAX_ALARM_INTERVALS) return fail('INVALID_RETENTION_SCHEDULE_LEVEL3_INTERVALS')
    next.alarmLevel3Intervals = rawLevel3
  }
  if (body.alarmEscalationWindows !== undefined) {
    const normalized = normalizeRetentionScheduleWindows(body.alarmEscalationWindows ?? [], { checkConflicts: false })
    if (!normalized.ok) return fail(normalized.code === 'INVALID_RETENTION_SCHEDULE_WINDOWS' ? 'INVALID_RETENTION_SCHEDULE_ESCALATION_WINDOWS' : normalized.code, normalized.conflicts)
    next.alarmEscalationWindows = normalized.windows
  }
  if (body.alarmQuietWindows !== undefined) {
    const normalized = normalizeRetentionQuietWindows(body.alarmQuietWindows)
    if (!normalized.ok) return fail(normalized.code)
    next.alarmQuietWindows = normalized.windows
  }
  if (body.alarmTemplateRules !== undefined || body.alarmTemplateConditions !== undefined) {
    const normalized = normalizeRetentionTemplateRules(body.alarmTemplateRules ?? body.alarmTemplateConditions)
    if (!normalized.ok) return fail(normalized.code)
    next.alarmTemplateRules = normalized.rules
  }
  if (body.alarmChannelTemplates !== undefined) {
    if (!body.alarmChannelTemplates || typeof body.alarmChannelTemplates !== 'object' || Array.isArray(body.alarmChannelTemplates)) return fail('INVALID_RETENTION_SCHEDULE_ALARM_TEMPLATES')
    const record = body.alarmChannelTemplates as Record<string, unknown>
    if (Object.keys(record).some((key) => key !== 'webhook' && key !== 'paging') || Object.values(record).some((value) => value !== undefined && (typeof value !== 'string' || value.length > 4000))) return fail('INVALID_RETENTION_SCHEDULE_ALARM_TEMPLATES')
    next.alarmChannelTemplates = {
      webhook: typeof record.webhook === 'string' ? record.webhook : next.alarmChannelTemplates.webhook,
      paging: typeof record.paging === 'string' ? record.paging : next.alarmChannelTemplates.paging,
    }
  }
  if (body.windows !== undefined) {
    const normalized = normalizeRetentionScheduleWindows(body.windows)
    if (!normalized.ok) return fail(normalized.code, normalized.conflicts)
    next.windows = normalized.windows
  }
  if (body.stateLimits !== undefined) {
    const mergeMode = body.stateLimitsMerge ?? body.mergeStateLimits ?? body.stateLimitsMode
    if (mergeMode !== undefined && mergeMode !== false && mergeMode !== true && mergeMode !== 'replace' && mergeMode !== 'merge' && mergeMode !== 'patch' && mergeMode !== 'delta') return fail('INVALID_RETENTION_SCHEDULE_STATE_LIMITS_MERGE')
    const normalized = retentionMergeStateLimits(next.stateLimits, body.stateLimits, mergeMode)
    if (!normalized.ok) return fail(normalized.code)
    next.stateLimits = normalized.stateLimits
  }
  if (body.exceptionWindows !== undefined || body.holidayWindows !== undefined) {
    const normalized = normalizeRetentionScheduleWindows(body.exceptionWindows ?? body.holidayWindows, { checkConflicts: false })
    if (!normalized.ok) return fail(normalized.code === 'INVALID_RETENTION_SCHEDULE_WINDOWS' ? 'INVALID_RETENTION_SCHEDULE_EXCEPTION_WINDOWS' : normalized.code, normalized.conflicts)
    next.exceptionWindows = normalized.windows
  }
  if (body.scheduleDualApproval !== undefined || body.dualApproval !== undefined || body.requireDualApproval !== undefined || body.dualApprovalRequired !== undefined) {
    const rawDual = body.scheduleDualApproval ?? body.dualApproval ?? body.requireDualApproval ?? body.dualApprovalRequired
    if (typeof rawDual !== 'boolean') return fail('INVALID_RETENTION_SCHEDULE_DUAL_APPROVAL')
    next.scheduleDualApproval = rawDual
  }
  if (body.alarmMaintenanceWindows !== undefined) {
    const normalized = normalizeRetentionMaintenanceWindows(body.alarmMaintenanceWindows)
    if (!normalized.ok) return fail(normalized.code)
    next.alarmMaintenanceWindows = normalized.windows
  }
  if (body.alarmLevel3ExtraRoutes !== undefined || body.alarmLevel3Routes !== undefined) {
    const normalized = normalizeRetentionLevel3Routes(body.alarmLevel3ExtraRoutes ?? body.alarmLevel3Routes)
    if (!normalized.ok) return fail(normalized.code)
    next.alarmLevel3ExtraRoutes = normalized.routes
  }
  if (body.comment !== undefined && (typeof body.comment !== 'string' || body.comment.length > 500 || /[\u0000-\u001f\u007f]/.test(body.comment))) return fail('INVALID_RETENTION_SCHEDULE_COMMENT')
  const changed: string[] = []
  const beforeSnap = retentionScheduleConfigSnapshot(current)
  const afterSnap = retentionScheduleConfigSnapshot(next)
  for (const field of Object.keys(afterSnap)) {
    if (retentionCanonicalJson(beforeSnap[field] ?? null) !== retentionCanonicalJson(afterSnap[field] ?? null)) changed.push(field)
  }
  return { ok: true, next, changed }
}


function defaultRetentionScheduleConfig(): RetentionScheduleConfig {
  return {
    enabled: stores.config.retentionPruneScheduleEnabled,
    intervalMs: Math.min(RETENTION_SCHEDULE_MAX_INTERVAL_MS, Math.max(RETENTION_SCHEDULE_MIN_INTERVAL_MS, stores.config.retentionPruneIntervalMs)),
    orphanMaxAgeMs: Math.min(RETENTION_SCHEDULE_MAX_ORPHAN_MS, Math.max(0, stores.config.retentionPruneOrphanMaxAgeMs)),
    dryRun: stores.config.retentionPruneDryRun,
    alarmAfterIntervals: 2,
    alarmEscalationIntervals: 2,
    alarmLevel3Intervals: 0,
    alarmChannelTemplates: { webhook: '', paging: '' },
    alarmEscalationWindows: [],
    alarmQuietWindows: [],
    alarmTemplateRules: [],
    alarmMaintenanceWindows: [],
    alarmLevel3ExtraRoutes: [],
    windows: [],
    exceptionWindows: [],
    scheduleDualApproval: false,
    stateLimits: {},
    updatedAt: null,
    updatedBy: null,
  }
}

function getRetentionScheduleConfig(): RetentionScheduleConfig {
  if (retentionRuntime.retentionScheduleRuntime) return retentionRuntime.retentionScheduleRuntime
  const defaults = defaultRetentionScheduleConfig()
  try {
    const raw = readFileSync(join(stores.config.home, RETENTION_PRUNE_SCHEDULE_CONFIG_FILE), 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const enabled = typeof parsed.enabled === 'boolean' ? parsed.enabled : defaults.enabled
    const intervalMs = typeof parsed.intervalMs === 'number' && Number.isFinite(parsed.intervalMs) &&
      parsed.intervalMs >= RETENTION_SCHEDULE_MIN_INTERVAL_MS && parsed.intervalMs <= RETENTION_SCHEDULE_MAX_INTERVAL_MS
      ? Math.trunc(parsed.intervalMs) : defaults.intervalMs
    const orphanMaxAgeMs = typeof parsed.orphanMaxAgeMs === 'number' && Number.isFinite(parsed.orphanMaxAgeMs) &&
      parsed.orphanMaxAgeMs >= RETENTION_SCHEDULE_MIN_ORPHAN_MS && parsed.orphanMaxAgeMs <= RETENTION_SCHEDULE_MAX_ORPHAN_MS
      ? Math.trunc(parsed.orphanMaxAgeMs) : defaults.orphanMaxAgeMs
    const dryRun = typeof parsed.dryRun === 'boolean' ? parsed.dryRun : defaults.dryRun
    const rawAlarmIntervals = parsed.alarmAfterIntervals ?? parsed.alertAfterIntervals ?? parsed.missedIntervalsThreshold ?? parsed.alarmIntervals ?? parsed.staleAfterIntervals
    const alarmAfterIntervals = typeof rawAlarmIntervals === 'number' && Number.isInteger(rawAlarmIntervals) &&
      rawAlarmIntervals >= RETENTION_SCHEDULE_MIN_ALARM_INTERVALS && rawAlarmIntervals <= RETENTION_SCHEDULE_MAX_ALARM_INTERVALS
      ? rawAlarmIntervals : defaults.alarmAfterIntervals
    const rawEscalation = parsed.alarmEscalationIntervals ?? parsed.escalationIntervals ?? parsed.escalationAfterIntervals
    const alarmEscalationIntervals = typeof rawEscalation === 'number' && Number.isInteger(rawEscalation) &&
      rawEscalation >= RETENTION_SCHEDULE_MIN_ALARM_INTERVALS && rawEscalation <= RETENTION_SCHEDULE_MAX_ALARM_INTERVALS
      ? rawEscalation : defaults.alarmEscalationIntervals
    const rawLevel3 = parsed.alarmLevel3Intervals ?? parsed.alarmThirdLevelIntervals ?? parsed.level3EscalationIntervals ?? parsed.alarmLevel3AfterIntervals
    const alarmLevel3Intervals = typeof rawLevel3 === 'number' && Number.isInteger(rawLevel3) &&
      rawLevel3 >= RETENTION_SCHEDULE_MIN_ALARM_INTERVALS && rawLevel3 <= RETENTION_SCHEDULE_MAX_ALARM_INTERVALS
      ? rawLevel3 : defaults.alarmLevel3Intervals
    const rawEscalationWindows = parsed.alarmEscalationWindows !== undefined ? normalizeRetentionScheduleWindows(parsed.alarmEscalationWindows, { checkConflicts: false }) : null
    const rawQuietWindows = parsed.alarmQuietWindows !== undefined ? normalizeRetentionQuietWindows(parsed.alarmQuietWindows) : null
    const rawTemplateRules = parsed.alarmTemplateRules !== undefined || parsed.alarmTemplateConditions !== undefined ? normalizeRetentionTemplateRules(parsed.alarmTemplateRules ?? parsed.alarmTemplateConditions) : null
    const rawMaintenance = parsed.alarmMaintenanceWindows !== undefined ? normalizeRetentionMaintenanceWindows(parsed.alarmMaintenanceWindows) : null
    const rawLevel3Routes = parsed.alarmLevel3ExtraRoutes !== undefined || parsed.alarmLevel3Routes !== undefined ? normalizeRetentionLevel3Routes(parsed.alarmLevel3ExtraRoutes ?? parsed.alarmLevel3Routes) : null
    const rawException = parsed.exceptionWindows !== undefined || parsed.holidayWindows !== undefined ? normalizeRetentionScheduleWindows(parsed.exceptionWindows ?? parsed.holidayWindows, { checkConflicts: false }) : null
    const rawDual = parsed.scheduleDualApproval ?? parsed.dualApproval ?? parsed.requireDualApproval ?? parsed.dualApprovalRequired
    const rawTemplates = parsed.alarmChannelTemplates && typeof parsed.alarmChannelTemplates === 'object' && !Array.isArray(parsed.alarmChannelTemplates)
      ? parsed.alarmChannelTemplates as Record<string, unknown> : null
    const templateValue = (kind: 'webhook' | 'paging'): string => {
      const value = rawTemplates?.[kind]
      return typeof value === 'string' && value.length <= 4000 ? value : ''
    }
    const parsedWindows = parsed.windows !== undefined ? normalizeRetentionScheduleWindows(parsed.windows) : null
    const parsedLimits = parsed.stateLimits !== undefined ? normalizeRetentionStateLimits(parsed.stateLimits) : null
    retentionRuntime.retentionScheduleRuntime = {
      enabled,
      intervalMs,
      orphanMaxAgeMs,
      dryRun,
      alarmAfterIntervals,
      alarmEscalationIntervals,
      alarmLevel3Intervals,
      alarmChannelTemplates: { webhook: templateValue('webhook'), paging: templateValue('paging') },
      alarmEscalationWindows: rawEscalationWindows && rawEscalationWindows.ok ? rawEscalationWindows.windows : defaults.alarmEscalationWindows,
      alarmQuietWindows: rawQuietWindows && rawQuietWindows.ok ? rawQuietWindows.windows : defaults.alarmQuietWindows,
      alarmTemplateRules: rawTemplateRules && rawTemplateRules.ok ? rawTemplateRules.rules : defaults.alarmTemplateRules,
      alarmMaintenanceWindows: rawMaintenance && rawMaintenance.ok ? rawMaintenance.windows : defaults.alarmMaintenanceWindows,
      alarmLevel3ExtraRoutes: rawLevel3Routes && rawLevel3Routes.ok ? rawLevel3Routes.routes : defaults.alarmLevel3ExtraRoutes,
      windows: parsedWindows && parsedWindows.ok ? parsedWindows.windows : defaults.windows,
      exceptionWindows: rawException && rawException.ok ? rawException.windows : defaults.exceptionWindows,
      scheduleDualApproval: typeof rawDual === 'boolean' ? rawDual : defaults.scheduleDualApproval,
      stateLimits: parsedLimits && parsedLimits.ok ? parsedLimits.stateLimits : defaults.stateLimits,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : null,
    }
  } catch {
    retentionRuntime.retentionScheduleRuntime = defaults
  }
  return retentionRuntime.retentionScheduleRuntime
}

function retentionScheduleConfigView(config: RetentionScheduleConfig): Record<string, unknown> {
  return {
    enabled: config.enabled,
    intervalMs: config.intervalMs,
    intervalMinutes: Math.round((config.intervalMs / 60_000) * 100) / 100,
    orphanMaxAgeMs: config.orphanMaxAgeMs,
    orphanMaxAgeHours: Math.round((config.orphanMaxAgeMs / 3_600_000) * 100) / 100,
    dryRun: config.dryRun,
    alarmAfterIntervals: config.alarmAfterIntervals,
    alertAfterIntervals: config.alarmAfterIntervals,
    missedIntervalsThreshold: config.alarmAfterIntervals,
    alarmThresholdMs: config.intervalMs * config.alarmAfterIntervals,
    alarmEscalationIntervals: config.alarmEscalationIntervals,
    escalationIntervals: config.alarmEscalationIntervals,
    escalationAfterIntervals: config.alarmEscalationIntervals,
    alarmEscalationThresholdMs: config.intervalMs * config.alarmEscalationIntervals,
    alarmLevel3Intervals: config.alarmLevel3Intervals,
    alarmLevel3ThresholdIntervals: config.alarmAfterIntervals + config.alarmEscalationIntervals + config.alarmLevel3Intervals,
    alarmLevel3ThresholdMs: config.intervalMs * (config.alarmAfterIntervals + config.alarmEscalationIntervals + config.alarmLevel3Intervals),
    alarmChannelTemplates: { webhook: config.alarmChannelTemplates.webhook, paging: config.alarmChannelTemplates.paging },
    alarmEscalationWindows: config.alarmEscalationWindows,
    alarmQuietWindows: config.alarmQuietWindows,
    alarmTemplateRules: config.alarmTemplateRules,
    escalationWindowActive: retentionEscalationWindowAllows(config, Date.now()),
    alarmMaintenanceWindows: config.alarmMaintenanceWindows,
    alarmMaintenanceActive: retentionMaintenanceWindowAt(config, Date.now()) !== null,
    alarmLevel3ExtraRoutes: config.alarmLevel3ExtraRoutes,
    windows: config.windows,
    exceptionWindows: config.exceptionWindows,
    activeExceptionWindow: retentionExceptionWindowAt(config, Date.now()),
    scheduleDualApproval: config.scheduleDualApproval,
    dualApprovalRequired: config.scheduleDualApproval,
    stateLimits: config.stateLimits,
    windowActive: retentionScheduleWindowAllows(config, Date.now()),
    currentWindow: retentionCurrentWindow(config, Date.now()),
    nextWindowAt: nextRetentionWindowStart(config, Date.now()),
    updatedAt: config.updatedAt,
    updatedBy: config.updatedBy,
  }
}

async function readRetentionPruneScheduleState(): Promise<Record<string, unknown>> {
  try {
    const raw = await readTextFile(join(stores.config.home, RETENTION_PRUNE_SCHEDULE_FILE))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function buildRetentionScheduleAlarm(
  persisted: Record<string, unknown>,
  config: RetentionScheduleConfig,
  nowMs: number,
): Record<string, unknown> {
  const lastRunAt = typeof persisted.lastRunAt === 'string' ? persisted.lastRunAt : null
  const lastStatus = typeof persisted.lastStatus === 'string' ? persisted.lastStatus : 'never'
  const lastEventId = typeof persisted.lastEventId === 'string' ? persisted.lastEventId : null
  const reasons: string[] = []
  const codes: string[] = []
  let missedIntervals = 0
  const referenceRaw = lastRunAt ?? (typeof persisted.startedAt === 'string' ? persisted.startedAt : null) ??
    (retentionRuntime.retentionScheduleStartedAt ? new Date(retentionRuntime.retentionScheduleStartedAt).toISOString() : null)
  const referenceMs = referenceRaw ? Date.parse(referenceRaw) : Number.NaN
  const thresholdIntervals = config.alarmAfterIntervals
  const thresholdMs = config.intervalMs * thresholdIntervals
  if (config.enabled) {
    if (lastStatus === 'error') {
      reasons.push('last_run_error')
      codes.push('RETENTION_SCHEDULE_ALARM_ERROR')
    }
    if (Number.isFinite(referenceMs) && nowMs - referenceMs > thresholdMs) {
      reasons.push('missed_intervals')
      if (thresholdIntervals === 2) reasons.push('missed_two_intervals')
      codes.push('RETENTION_SCHEDULE_ALARM_STALE')
      missedIntervals = Math.floor((nowMs - referenceMs) / Math.max(1, config.intervalMs))
    }
  }
  return {
    active: reasons.length > 0,
    severity: reasons.includes('last_run_error') ? 'critical' : reasons.length > 0 ? 'warn' : 'ok',
    reasons,
    codes,
    missedIntervals,
    thresholdMs,
    thresholdIntervals,
    alertAfterIntervals: thresholdIntervals,
    escalationIntervals: config.alarmEscalationIntervals,
    escalationThresholdIntervals: thresholdIntervals + config.alarmEscalationIntervals,
    escalationThresholdMs: config.intervalMs * (thresholdIntervals + config.alarmEscalationIntervals),
    escalationAfterMs: config.intervalMs * config.alarmEscalationIntervals,
    level2Intervals: thresholdIntervals + config.alarmEscalationIntervals,
    level3Intervals: config.alarmLevel3Intervals,
    level3ThresholdIntervals: thresholdIntervals + config.alarmEscalationIntervals + config.alarmLevel3Intervals,
    level3ThresholdMs: config.intervalMs * (thresholdIntervals + config.alarmEscalationIntervals + config.alarmLevel3Intervals),
    escalationWindowActive: retentionEscalationWindowAllows(config, nowMs),
    lastRunAt,
    lastStatus,
    lastError: typeof persisted.lastError === 'string' ? persisted.lastError : null,
    lastAuditEventId: lastEventId,
    auditLink: lastEventId ? `/api/observability/retention/audit?eventId=${encodeURIComponent(lastEventId)}` : null,
    auditEventId: lastEventId,
    auditEventLink: lastEventId ? `/api/observability/retention/audit?eventId=${encodeURIComponent(lastEventId)}` : null,
  }
}

function retentionForcedErrorEnv(): boolean {
  return ['AGENT_ENV_RETENTION_PRUNE_FORCE_ERROR', 'AGENT_ENV_RETENTION_SCHEDULE_FORCE_ERROR', 'AGENT_ENV_RETENTION_PRUNE_SIMULATE_ERROR', 'AGENT_ENV_RETENTION_SCHEDULE_SIMULATE_ERROR', 'AGENT_ENV_RETENTION_FORCE_ERROR']
    .some((name) => process.env[name] === '1' || process.env[name] === 'true')
}

function retentionScheduleAlarmFingerprint(alarm: Record<string, unknown>): string | null {
  if (alarm.active !== true) return null
  const codes = Array.isArray(alarm.codes) ? alarm.codes.join('+') : ''
  const reasons = Array.isArray(alarm.reasons) ? alarm.reasons.join('+') : ''
  return [codes, reasons, String(alarm.lastStatus ?? 'never'), String(alarm.thresholdIntervals ?? '')].join('|')
}

async function readRetentionAlarmState(): Promise<Record<string, unknown>> {
  try {
    const raw = await readTextFile(join(stores.config.home, RETENTION_PRUNE_ALARM_STATE_FILE))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function retentionAlarmLevel2Due(alarm: Record<string, unknown>, state: Record<string, unknown>, config: RetentionScheduleConfig, nowMs: number): boolean {
  if (alarm.active !== true) return false
  const thresholdIntervals = typeof alarm.thresholdIntervals === 'number' ? alarm.thresholdIntervals : config.alarmAfterIntervals
  const escalationIntervals = config.alarmEscalationIntervals
  const codes = Array.isArray(alarm.codes) ? alarm.codes as string[] : []
  const missedIntervals = typeof alarm.missedIntervals === 'number' ? alarm.missedIntervals : 0
  if (codes.includes('RETENTION_SCHEDULE_ALARM_STALE') && missedIntervals >= thresholdIntervals + escalationIntervals) return true
  if (codes.includes('RETENTION_SCHEDULE_ALARM_ERROR')) {
    const firstNotifiedAt = typeof state.firstNotifiedAt === 'string' ? Date.parse(state.firstNotifiedAt) : Number.NaN
    const escalationMs = Math.max(1000, config.intervalMs * escalationIntervals)
    if (Number.isFinite(firstNotifiedAt) && nowMs - firstNotifiedAt >= escalationMs) return true
  }
  return false
}

function retentionAlarmLevel3Due(alarm: Record<string, unknown>, state: Record<string, unknown>, config: RetentionScheduleConfig, nowMs: number): boolean {
  if (alarm.active !== true || config.alarmLevel3Intervals <= 0) return false
  const thresholdIntervals = typeof alarm.thresholdIntervals === 'number' ? alarm.thresholdIntervals : config.alarmAfterIntervals
  const level3Intervals = config.alarmLevel3Intervals
  const codes = Array.isArray(alarm.codes) ? alarm.codes as string[] : []
  const missedIntervals = typeof alarm.missedIntervals === 'number' ? alarm.missedIntervals : 0
  if (codes.includes('RETENTION_SCHEDULE_ALARM_STALE') && missedIntervals >= thresholdIntervals + config.alarmEscalationIntervals + level3Intervals) return true
  if (codes.includes('RETENTION_SCHEDULE_ALARM_ERROR')) {
    const firstNotifiedAt = typeof state.firstNotifiedAt === 'string' ? Date.parse(state.firstNotifiedAt) : Number.NaN
    const level3Ms = Math.max(1000, config.intervalMs * (config.alarmEscalationIntervals + level3Intervals))
    if (Number.isFinite(firstNotifiedAt) && nowMs - firstNotifiedAt >= level3Ms) return true
  }
  return false
}

async function deliverRetentionAlarmNotifications(
  alarm: Record<string, unknown>,
  config: RetentionScheduleConfig,
  nowMs: number,
  level: 1 | 2 | 3,
  fingerprint: string | null,
): Promise<{ routes: string[]; deliveries: number; failures: string[]; records: Array<Record<string, unknown>>; suppressed: Array<Record<string, unknown>> }> {
  const nowIso = new Date(nowMs).toISOString()
  const codes = Array.isArray(alarm.codes) ? alarm.codes as string[] : []
  const reasons = Array.isArray(alarm.reasons) ? alarm.reasons as string[] : []
  const auditEventId = typeof alarm.lastAuditEventId === 'string' ? alarm.lastAuditEventId : undefined
  const auditLink = `/api/observability/retention/audit${auditEventId ? `?eventId=${encodeURIComponent(auditEventId)}` : ''}`
  const eventName = level === 3 ? 'retention_schedule_alarm_level3' as const : level === 2 ? 'retention_schedule_alarm_level2' as const : 'retention_schedule_alarm' as const
  const alarmData = {
    event: eventName,
    taskId: `retention-schedule:${codes.join('+') || 'alarm'}:l${level}:${fingerprint ?? 'none'}`,
    subject: `Retention prune schedule alarm level ${level}: ${codes.join('+') || 'unknown'}`,
    alarmFingerprint: fingerprint ?? undefined,
    fingerprint: fingerprint ?? 'none',
    alarmCodes: codes.join(',') || 'RETENTION_SCHEDULE_ALARM',
    codes: codes.join(',') || 'RETENTION_SCHEDULE_ALARM',
    alarmReasons: reasons.join(',') || 'unknown',
    reasons: reasons.join(',') || 'unknown',
    level,
    escalationLevel: level,
    severity: typeof alarm.severity === 'string' ? alarm.severity : 'warn',
    lastStatus: typeof alarm.lastStatus === 'string' ? alarm.lastStatus : 'never',
    lastRunAt: typeof alarm.lastRunAt === 'string' ? alarm.lastRunAt : 'never',
    lastError: typeof alarm.lastError === 'string' ? alarm.lastError : undefined,
    thresholdIntervals: typeof alarm.thresholdIntervals === 'number' ? alarm.thresholdIntervals : config.alarmAfterIntervals,
    thresholdMs: typeof alarm.thresholdMs === 'number' ? alarm.thresholdMs : config.intervalMs * config.alarmAfterIntervals,
    missedIntervals: typeof alarm.missedIntervals === 'number' ? alarm.missedIntervals : 0,
    escalationIntervals: config.alarmEscalationIntervals,
    escalationThresholdIntervals: typeof alarm.escalationThresholdIntervals === 'number' ? alarm.escalationThresholdIntervals : config.alarmAfterIntervals + config.alarmEscalationIntervals,
    level3Intervals: config.alarmLevel3Intervals,
    level3ThresholdIntervals: typeof alarm.level3ThresholdIntervals === 'number' ? alarm.level3ThresholdIntervals : config.alarmAfterIntervals + config.alarmEscalationIntervals + config.alarmLevel3Intervals,
    routeKey: '',
    auditEventId: auditEventId ?? 'none',
    auditLink,
    link: auditLink,
    sentAt: nowIso,
    date: nowIso.slice(0, 10),
  }
  const routes: string[] = []
  const failures: string[] = []
  const records: Array<Record<string, unknown>> = []
  const suppressed: Array<Record<string, unknown>> = []
  let deliveries = 0
  const maintenance = retentionMaintenanceWindowAt(config, nowMs)
  for (const [routeKey, route] of Object.entries(stores.config.slaRoutes)) {
    if (!route || !Array.isArray(route.channels) || route.channels.length === 0) continue
    if (level < 3 && config.alarmLevel3ExtraRoutes.includes(routeKey)) continue
    routes.push(routeKey)
    const activeChannels: Array<(typeof route.channels)[number]> = []
    for (const channel of route.channels) {
      if (maintenance) {
        suppressed.push({ routeKey, type: channel.type, quietWindowId: maintenance.id, quietEndMinute: maintenance.endMinute, kind: 'maintenance', ...(maintenance.reason ? { reason: maintenance.reason } : {}) })
        continue
      }
      const quiet = retentionChannelQuiet(config, channel.type, routeKey, nowMs)
      if (quiet) {
        suppressed.push({ routeKey, type: channel.type, quietWindowId: quiet.id, quietEndMinute: quiet.endMinute, kind: 'quiet' })
        continue
      }
      const template = retentionTemplateFor(config, channel.type, routeKey, alarm, level) || channel.template || undefined
      activeChannels.push(template ? { ...channel, template } : channel)
    }
    if (activeChannels.length === 0) {
      records.push({ routeKey, records: [], suppressed: true })
      continue
    }
    const deliveryRoute = { ...route, channels: activeChannels }
    const routeData = { ...alarmData, routeKey }
    try {
      const outcome = await slaDelivery.deliver(routeKey, deliveryRoute, eventName, routeData, nowMs)
      deliveries += outcome.filter((record) => record.outcome === 'delivered').length
      records.push({
        routeKey,
        records: outcome.map((record) => ({ outcome: record.outcome, type: record.type, httpStatus: record.httpStatus, error: record.error })),
      })
    } catch (error) {
      failures.push(`${routeKey}:${describeError(error)}`)
    }
  }
  return { routes, deliveries, failures, records, suppressed }
}

async function recordRetentionAlarmAudit(
  alarm: Record<string, unknown>,
  config: RetentionScheduleConfig,
  persisted: Record<string, unknown>,
  nowMs: number,
  level: 1 | 2 | 3,
  fingerprint: string,
  send: { routes: string[]; deliveries: number; failures: string[]; suppressed?: Array<Record<string, unknown>> },
  manual: boolean,
  actor: string,
  actorTokenId: string | null,
): Promise<string | null> {
  const nowIso = new Date(nowMs).toISOString()
  const codes = Array.isArray(alarm.codes) ? alarm.codes as string[] : []
  const reasons = Array.isArray(alarm.reasons) ? alarm.reasons as string[] : []
  try {
    const event = await stores.events.record({
      name: 'observability.retention.schedule.alarm',
      ownerId: null,
      ts: nowIso,
      data: {
        actor: manual ? actor : 'scheduler',
        actorTokenId: manual ? actorTokenId : null,
        trigger: manual ? 'operator' : persisted.lastTrigger === 'operator' ? 'operator' : 'schedule',
        level,
        manual: manual ? 'true' : 'false',
        alarmFingerprint: fingerprint,
        active: 'true',
        severity: typeof alarm.severity === 'string' ? alarm.severity : 'warn',
        codes: codes.join(','),
        reasons: reasons.join(','),
        lastStatus: typeof alarm.lastStatus === 'string' ? alarm.lastStatus : 'never',
        lastRunAt: typeof alarm.lastRunAt === 'string' ? alarm.lastRunAt : 'none',
        lastRunAuditEventId: typeof alarm.lastAuditEventId === 'string' ? alarm.lastAuditEventId : 'none',
        thresholdIntervals: typeof alarm.thresholdIntervals === 'number' ? alarm.thresholdIntervals : config.alarmAfterIntervals,
        escalationIntervals: config.alarmEscalationIntervals,
        level3Intervals: config.alarmLevel3Intervals,
        missedIntervals: typeof alarm.missedIntervals === 'number' ? alarm.missedIntervals : 0,
        suppressedCount: (send.suppressed ?? []).length,
        suppressedChannels: (send.suppressed ?? []).map((entry) => `${String(entry.routeKey)}:${String(entry.type)}:${String(entry.quietWindowId)}`).join(';') || 'none',
        routes: send.routes.join(','),
        deliveries: send.deliveries,
        routeFailures: send.failures.join(';') || 'none',
      },
    })
    return typeof event.id === 'string' ? event.id : null
  } catch { return null }
}

async function syncRetentionScheduleAlarm(
  nowMs: number = Date.now(),
  options: { forceLevel2?: boolean; forceLevel3?: boolean; level?: number; actor?: string; actorTokenId?: string | null } = {},
): Promise<Record<string, unknown>> {
  const config = getRetentionScheduleConfig()
  const persisted = await readRetentionPruneScheduleState()
  const alarm = buildRetentionScheduleAlarm(persisted, config, nowMs)
  const fingerprint = retentionScheduleAlarmFingerprint(alarm)
  const previous = await readRetentionAlarmState()
  const nowIso = new Date(nowMs).toISOString()
  const previousCount = typeof previous.notificationCount === 'number' ? previous.notificationCount : 0
  if (!alarm.active) {
    if (previous.active === true) {
      const recovered = {
        version: 1,
        active: false,
        fingerprint: null,
        previousFingerprint: typeof previous.fingerprint === 'string' ? previous.fingerprint : null,
        firstNotifiedAt: typeof previous.firstNotifiedAt === 'string' ? previous.firstNotifiedAt : null,
        notifiedAt: typeof previous.notifiedAt === 'string' ? previous.notifiedAt : null,
        lastRecoveredAt: nowIso,
        notificationCount: previousCount,
        lastNotificationEventId: typeof previous.lastNotificationEventId === 'string' ? previous.lastNotificationEventId : null,
        deliveryRoutes: Array.isArray(previous.deliveryRoutes) ? previous.deliveryRoutes : [],
        level2Notified: false,
        level2Fingerprint: null,
        level2At: typeof previous.level2At === 'string' ? previous.level2At : null,
        level2EventId: typeof previous.level2EventId === 'string' ? previous.level2EventId : null,
        level2Count: typeof previous.level2Count === 'number' ? previous.level2Count : 0,
        level2Deliveries: typeof previous.level2Deliveries === 'number' ? previous.level2Deliveries : 0,
        level3Notified: false,
        level3Fingerprint: null,
        level3At: typeof previous.level3At === 'string' ? previous.level3At : null,
        level3EventId: typeof previous.level3EventId === 'string' ? previous.level3EventId : null,
        level3Count: typeof previous.level3Count === 'number' ? previous.level3Count : 0,
        level3Deliveries: typeof previous.level3Deliveries === 'number' ? previous.level3Deliveries : 0,
        deliveries: typeof previous.deliveries === 'number' ? previous.deliveries : 0,
        routeFailures: Array.isArray(previous.routeFailures) ? previous.routeFailures : [],
        suppressedChannels: Array.isArray(previous.suppressedChannels) ? previous.suppressedChannels : [],
        acknowledged: false,
        ackFingerprint: null,
        ackedAt: null,
        ackedBy: null,
        ackedByTokenId: null,
        ackNote: null,
        ackedEventId: null,
      }
      await writeFileAtomic(join(stores.config.home, RETENTION_PRUNE_ALARM_STATE_FILE), `${JSON.stringify(recovered, null, 2)}\n`, { mode: 0o600 }).catch(() => undefined)
      return {
        active: false, changed: true, notified: false, level2Sent: false, level2Notified: false, level3Sent: false, level3Notified: false, deliveries: 0, fingerprint: null,
        notifiedAt: recovered.notifiedAt, notificationCount: recovered.notificationCount, firstNotifiedAt: recovered.firstNotifiedAt,
        lastNotificationEventId: recovered.lastNotificationEventId, deliveryRoutes: recovered.deliveryRoutes,
        level2At: recovered.level2At, level2EventId: recovered.level2EventId, level2Count: recovered.level2Count,
        level3At: recovered.level3At, level3EventId: recovered.level3EventId, level3Count: recovered.level3Count,
      }
    }
    return {
      active: false, changed: false, notified: false, level2Sent: false, level2Notified: false, level3Sent: false, level3Notified: false, deliveries: 0, fingerprint: null,
      notifiedAt: typeof previous.notifiedAt === 'string' ? previous.notifiedAt : null,
      notificationCount: previousCount,
      firstNotifiedAt: typeof previous.firstNotifiedAt === 'string' ? previous.firstNotifiedAt : null,
      lastNotificationEventId: typeof previous.lastNotificationEventId === 'string' ? previous.lastNotificationEventId : null,
      deliveryRoutes: Array.isArray(previous.deliveryRoutes) ? previous.deliveryRoutes : [],
      level2At: typeof previous.level2At === 'string' ? previous.level2At : null,
      level2EventId: typeof previous.level2EventId === 'string' ? previous.level2EventId : null,
      level2Count: typeof previous.level2Count === 'number' ? previous.level2Count : 0,
      level3At: typeof previous.level3At === 'string' ? previous.level3At : null,
      level3EventId: typeof previous.level3EventId === 'string' ? previous.level3EventId : null,
      level3Count: typeof previous.level3Count === 'number' ? previous.level3Count : 0,
    }
  }
  const sameFingerprint = previous.active === true && typeof previous.fingerprint === 'string' && previous.fingerprint === fingerprint
  const state: Record<string, unknown> = {
    version: 1,
    active: true,
    fingerprint,
    firstNotifiedAt: sameFingerprint && typeof previous.firstNotifiedAt === 'string' ? previous.firstNotifiedAt : nowIso,
    notifiedAt: sameFingerprint && typeof previous.notifiedAt === 'string' ? previous.notifiedAt : null,
    notificationCount: previousCount,
    lastNotificationEventId: sameFingerprint && typeof previous.lastNotificationEventId === 'string' ? previous.lastNotificationEventId : null,
    deliveryRoutes: sameFingerprint && Array.isArray(previous.deliveryRoutes) ? previous.deliveryRoutes : [],
    deliveries: sameFingerprint && typeof previous.deliveries === 'number' ? previous.deliveries : 0,
    routeFailures: sameFingerprint && Array.isArray(previous.routeFailures) ? previous.routeFailures : [],
    level2Notified: sameFingerprint && previous.level2Notified === true && (typeof previous.level2Fingerprint !== 'string' || previous.level2Fingerprint === fingerprint),
    level2Fingerprint: sameFingerprint && typeof previous.level2Fingerprint === 'string' ? previous.level2Fingerprint : null,
    level2At: sameFingerprint && typeof previous.level2At === 'string' ? previous.level2At : null,
    level2EventId: sameFingerprint && typeof previous.level2EventId === 'string' ? previous.level2EventId : null,
    level2Count: sameFingerprint && typeof previous.level2Count === 'number' ? previous.level2Count : 0,
    level2Deliveries: sameFingerprint && typeof previous.level2Deliveries === 'number' ? previous.level2Deliveries : 0,
    level3Notified: sameFingerprint && previous.level3Notified === true && (typeof previous.level3Fingerprint !== 'string' || previous.level3Fingerprint === fingerprint),
    level3Fingerprint: sameFingerprint && typeof previous.level3Fingerprint === 'string' ? previous.level3Fingerprint : null,
    level3At: sameFingerprint && typeof previous.level3At === 'string' ? previous.level3At : null,
    level3EventId: sameFingerprint && typeof previous.level3EventId === 'string' ? previous.level3EventId : null,
    level3Count: sameFingerprint && typeof previous.level3Count === 'number' ? previous.level3Count : 0,
    level3Deliveries: sameFingerprint && typeof previous.level3Deliveries === 'number' ? previous.level3Deliveries : 0,
    suppressedChannels: sameFingerprint && Array.isArray(previous.suppressedChannels) ? previous.suppressedChannels : [],
    acknowledged: sameFingerprint && previous.acknowledged === true && typeof previous.ackFingerprint === 'string' && previous.ackFingerprint === fingerprint,
    ackFingerprint: sameFingerprint && typeof previous.ackFingerprint === 'string' ? previous.ackFingerprint : null,
    ackedAt: sameFingerprint && typeof previous.ackedAt === 'string' ? previous.ackedAt : null,
    ackedBy: sameFingerprint && typeof previous.ackedBy === 'string' ? previous.ackedBy : null,
    ackedByTokenId: sameFingerprint && typeof previous.ackedByTokenId === 'string' ? previous.ackedByTokenId : null,
    ackNote: sameFingerprint && typeof previous.ackNote === 'string' ? previous.ackNote : null,
    ackedEventId: sameFingerprint && typeof previous.ackedEventId === 'string' ? previous.ackedEventId : null,
    lastStatus: typeof alarm.lastStatus === 'string' ? alarm.lastStatus : 'never',
    codes: (Array.isArray(alarm.codes) ? alarm.codes as string[] : []).join(','),
    reasons: (Array.isArray(alarm.reasons) ? alarm.reasons as string[] : []).join(','),
  }
  let changed = false
  let level1Sent = false
  let level2Sent = false
  let level3Sent = false
  let deliveriesDelta = 0
  const manual = options.actor !== undefined
  const actor = options.actor ?? 'scheduler'
  const actorTokenId = options.actorTokenId ?? null
  if (!sameFingerprint) {
    const send = await deliverRetentionAlarmNotifications(alarm, config, nowMs, 1, fingerprint)
    const eventId = await recordRetentionAlarmAudit(alarm, config, persisted, nowMs, 1, fingerprint ?? 'none', send, manual, actor, actorTokenId)
    level1Sent = true
    changed = true
    deliveriesDelta += send.deliveries
    state.firstNotifiedAt = nowIso
    state.notifiedAt = nowIso
    state.notificationCount = previousCount + 1
    state.lastNotificationEventId = eventId
    state.deliveryRoutes = send.routes
    state.deliveries = send.deliveries
    state.routeFailures = send.failures
    state.suppressedChannels = send.suppressed
  }
  const alreadyLevel2 = sameFingerprint && previous.level2Notified === true && (typeof previous.level2Fingerprint !== 'string' || previous.level2Fingerprint === fingerprint)
  const acknowledged = state.acknowledged === true
  const level2Due = options.forceLevel2 === true || options.level === 3 || (!acknowledged && retentionAlarmLevel2Due(alarm, state, config, nowMs))
  if (level2Due && !alreadyLevel2) {
    const send2 = await deliverRetentionAlarmNotifications(alarm, config, nowMs, 2, fingerprint)
    const eventId2 = await recordRetentionAlarmAudit(alarm, config, persisted, nowMs, 2, fingerprint ?? 'none', send2, manual || options.forceLevel2 === true, actor, actorTokenId)
    level2Sent = true
    changed = true
    deliveriesDelta += send2.deliveries
    state.level2Notified = true
    state.level2Fingerprint = fingerprint
    state.level2At = nowIso
    state.level2EventId = eventId2
    state.level2Count = (typeof state.level2Count === 'number' ? state.level2Count : 0) + 1
    state.level2Deliveries = send2.deliveries
    state.deliveryRoutes = [...new Set([...(Array.isArray(state.deliveryRoutes) ? state.deliveryRoutes as string[] : []), ...send2.routes])]
    state.routeFailures = [...(Array.isArray(state.routeFailures) ? state.routeFailures as string[] : []), ...send2.failures]
    state.suppressedChannels = [...(Array.isArray(state.suppressedChannels) ? state.suppressedChannels : []), ...send2.suppressed]
  }
  const alreadyLevel3 = sameFingerprint && previous.level3Notified === true && (typeof previous.level3Fingerprint !== 'string' || previous.level3Fingerprint === fingerprint)
  const manualLevel3 = options.forceLevel3 === true || options.level === 3
  const level3Due = manualLevel3 || (!acknowledged && retentionAlarmLevel3Due(alarm, state, config, nowMs) && retentionEscalationWindowAllows(config, nowMs))
  if (level3Due && !alreadyLevel3) {
    const send3 = await deliverRetentionAlarmNotifications(alarm, config, nowMs, 3, fingerprint)
    const eventId3 = await recordRetentionAlarmAudit(alarm, config, persisted, nowMs, 3, fingerprint ?? 'none', send3, manual || manualLevel3, actor, actorTokenId)
    level3Sent = true
    changed = true
    deliveriesDelta += send3.deliveries
    state.level3Notified = true
    state.level3Fingerprint = fingerprint
    state.level3At = nowIso
    state.level3EventId = eventId3
    state.level3Count = (typeof state.level3Count === 'number' ? state.level3Count : 0) + 1
    state.level3Deliveries = send3.deliveries
    state.deliveryRoutes = [...new Set([...(Array.isArray(state.deliveryRoutes) ? state.deliveryRoutes as string[] : []), ...send3.routes])]
    state.routeFailures = [...(Array.isArray(state.routeFailures) ? state.routeFailures as string[] : []), ...send3.failures]
    state.suppressedChannels = [...(Array.isArray(state.suppressedChannels) ? state.suppressedChannels : []), ...send3.suppressed]
  }
  if (changed) {
    await writeFileAtomic(join(stores.config.home, RETENTION_PRUNE_ALARM_STATE_FILE), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 }).catch(() => undefined)
  }
  return {
    active: true,
    changed,
    notified: level1Sent || level2Sent || level3Sent || (typeof state.notifiedAt === 'string' && state.notifiedAt.length > 0),
    level1Sent,
    level2Sent,
    level2Notified: state.level2Notified === true,
    alreadyLevel2,
    level3Sent,
    level3Notified: state.level3Notified === true,
    alreadyLevel3,
    escalationLevel: state.level3Notified === true ? 3 : state.level2Notified === true ? 2 : state.notifiedAt ? 1 : 0,
    suppressedChannels: state.suppressedChannels,
    deliveries: deliveriesDelta,
    fingerprint,
    notifiedAt: state.notifiedAt,
    firstNotifiedAt: state.firstNotifiedAt,
    notificationCount: state.notificationCount,
    lastNotificationEventId: state.lastNotificationEventId,
    deliveryRoutes: state.deliveryRoutes,
    routeFailures: state.routeFailures,
    acknowledged: state.acknowledged === true,
    ackedAt: state.ackedAt,
    ackedBy: state.ackedBy,
    ackedByTokenId: state.ackedByTokenId,
    ackNote: state.ackNote,
    ackedEventId: state.ackedEventId,
    level2At: state.level2At,
    level2EventId: state.level2EventId,
    level2Count: state.level2Count,
    level2Deliveries: state.level2Deliveries,
    lastLevel2Fingerprint: state.level2Fingerprint,
    level3At: state.level3At,
    level3EventId: state.level3EventId,
    level3Count: state.level3Count,
    level3Deliveries: state.level3Deliveries,
    lastLevel3Fingerprint: state.level3Fingerprint,
  }
}

async function retentionPruneScheduleStatus(nowMs: number = Date.now()): Promise<Record<string, unknown>> {
  const config = getRetentionScheduleConfig()
  const persisted = await readRetentionPruneScheduleState()
  const alarm = buildRetentionScheduleAlarm(persisted, config, nowMs)
  const alarmState = await readRetentionAlarmState()
  const alarmFingerprint = retentionScheduleAlarmFingerprint(alarm)
  alarm.notified = alarm.active === true && alarmState.active === true && alarmState.fingerprint === alarmFingerprint && typeof alarmState.notifiedAt === 'string'
  alarm.notifiedAt = typeof alarmState.notifiedAt === 'string' ? alarmState.notifiedAt : null
  alarm.firstNotifiedAt = typeof alarmState.firstNotifiedAt === 'string' ? alarmState.firstNotifiedAt : null
  alarm.notificationFingerprint = alarm.active === true && alarmState.active === true ? (typeof alarmState.fingerprint === 'string' ? alarmState.fingerprint : null) : null
  alarm.notificationCount = typeof alarmState.notificationCount === 'number' ? alarmState.notificationCount : 0
  alarm.lastNotificationEventId = typeof alarmState.lastNotificationEventId === 'string' ? alarmState.lastNotificationEventId : null
  alarm.deliveryRoutes = Array.isArray(alarmState.deliveryRoutes) ? alarmState.deliveryRoutes : []
  alarm.lastDeliveries = typeof alarmState.deliveries === 'number' ? alarmState.deliveries : 0
  alarm.level2Notified = alarm.active === true && alarmState.active === true && alarmState.level2Notified === true && typeof alarmState.level2Fingerprint === 'string' && alarmState.level2Fingerprint === alarmFingerprint
  alarm.level2At = typeof alarmState.level2At === 'string' ? alarmState.level2At : null
  alarm.level2EventId = typeof alarmState.level2EventId === 'string' ? alarmState.level2EventId : null
  alarm.level2Count = typeof alarmState.level2Count === 'number' ? alarmState.level2Count : 0
  alarm.level2Deliveries = typeof alarmState.level2Deliveries === 'number' ? alarmState.level2Deliveries : 0
  alarm.level3Notified = alarm.active === true && alarmState.active === true && alarmState.level3Notified === true && typeof alarmState.level3Fingerprint === 'string' && alarmState.level3Fingerprint === alarmFingerprint
  alarm.level3At = typeof alarmState.level3At === 'string' ? alarmState.level3At : null
  alarm.level3EventId = typeof alarmState.level3EventId === 'string' ? alarmState.level3EventId : null
  alarm.level3Count = typeof alarmState.level3Count === 'number' ? alarmState.level3Count : 0
  alarm.level3Deliveries = typeof alarmState.level3Deliveries === 'number' ? alarmState.level3Deliveries : 0
  alarm.escalationLevel = alarm.level3Notified ? 3 : alarm.level2Notified ? 2 : alarm.notified ? 1 : 0
  alarm.acknowledged = alarm.active === true && alarmState.active === true && alarmState.acknowledged === true && typeof alarmState.ackFingerprint === 'string' && alarmState.ackFingerprint === alarmFingerprint
  alarm.ackedAt = typeof alarmState.ackedAt === 'string' ? alarmState.ackedAt : null
  alarm.ackedBy = typeof alarmState.ackedBy === 'string' ? alarmState.ackedBy : null
  alarm.ackedByTokenId = typeof alarmState.ackedByTokenId === 'string' ? alarmState.ackedByTokenId : null
  alarm.ackNote = typeof alarmState.ackNote === 'string' ? alarmState.ackNote : null
  alarm.ackedEventId = typeof alarmState.ackedEventId === 'string' ? alarmState.ackedEventId : null
  alarm.maintenanceActive = retentionMaintenanceWindowAt(config, nowMs) !== null
  alarm.maintenanceWindow = retentionMaintenanceWindowAt(config, nowMs)
  alarm.suppressedChannels = Array.isArray(alarmState.suppressedChannels) ? alarmState.suppressedChannels : []
  alarm.routeFailures = Array.isArray(alarmState.routeFailures) ? alarmState.routeFailures : []
  const lastEventId = typeof persisted.lastEventId === 'string' ? persisted.lastEventId : null
  return {
    file: RETENTION_PRUNE_SCHEDULE_FILE,
    configFile: RETENTION_PRUNE_SCHEDULE_CONFIG_FILE,
    enabled: config.enabled,
    intervalMs: config.intervalMs,
    intervalMinutes: Math.round((config.intervalMs / 60_000) * 100) / 100,
    dryRun: config.dryRun,
    orphanMaxAgeMs: config.orphanMaxAgeMs,
    orphanMaxAgeHours: Math.round((config.orphanMaxAgeMs / 3_600_000) * 100) / 100,
    active: retentionRuntime.retentionPruneTimer !== null,
    nextRunAt: retentionRuntime.retentionPruneNextRunAt,
    startedAt: retentionRuntime.retentionScheduleStartedAt ? new Date(retentionRuntime.retentionScheduleStartedAt).toISOString() : null,
    configUpdatedAt: config.updatedAt,
    configUpdatedBy: config.updatedBy,
    config: retentionScheduleConfigView(config),
    windows: config.windows,
    stateLimits: config.stateLimits,
    windowActive: retentionScheduleWindowAllows(config, nowMs),
    currentWindow: retentionCurrentWindow(config, nowMs),
    nextWindowAt: nextRetentionWindowStart(config, nowMs),
    alarmEscalationIntervals: config.alarmEscalationIntervals,
    alarmChannelTemplates: config.alarmChannelTemplates,
    runs: typeof persisted.runs === 'number' && Number.isFinite(persisted.runs) ? persisted.runs : 0,
    lastRunAt: typeof persisted.lastRunAt === 'string' ? persisted.lastRunAt : null,
    lastFinishedAt: typeof persisted.lastFinishedAt === 'string' ? persisted.lastFinishedAt : null,
    lastStatus: typeof persisted.lastStatus === 'string' ? persisted.lastStatus : 'never',
    lastTrigger: typeof persisted.lastTrigger === 'string' ? persisted.lastTrigger : null,
    lastManual: persisted.lastManual === true,
    lastEventId,
    lastAuditLink: lastEventId ? `/api/observability/retention/audit?eventId=${encodeURIComponent(lastEventId)}` : null,
    lastError: typeof persisted.lastError === 'string' ? persisted.lastError : null,
    lastSummary: persisted.lastSummary && typeof persisted.lastSummary === 'object' && !Array.isArray(persisted.lastSummary)
      ? persisted.lastSummary
      : null,
    alarm,
  }
}

async function readRetentionStatus(): Promise<Record<string, unknown>> {
  const nowMs = Date.now()
  const chainState = await readSlaMetricsChainState()
  const chainStat = await statFileInfo(slaMetricsChainFile)
  const chainTimes = chainState.entries.map((entry) => typeof entry.createdAt === 'string' ? Date.parse(entry.createdAt) : Number.NaN)
  const chain = {
    file: 'sla-metrics-audit-chain.json',
    exists: chainStat.exists,
    sizeBytes: chainStat.sizeBytes,
    entries: chainState.entries.length,
    trimmedStart: chainState.trimmedStart,
    trimmedAt: chainState.trimmedAt,
    firstIndex: chainState.firstIndex,
    ...timeBounds(chainTimes),
    ...(chainState.error ? { error: chainState.error } : {}),
  }
  const chainIds = new Set(chainState.entries.map((entry) => typeof entry.id === 'string' ? entry.id : '').filter(Boolean))
  let exportFiles: Array<{ id: string; sizeBytes: number; mtimeMs: number }> = []
  try {
    const names = await readdir(slaMetricsExportsDir)
    for (const name of names) {
      const match = /^(slaexp_[a-f0-9]{16})\.json$/.exec(name)
      if (!match) continue
      try {
        const info = await lstat(join(slaMetricsExportsDir, name))
        if (info.isFile() && !info.isSymbolicLink()) exportFiles.push({ id: match[1], sizeBytes: info.size, mtimeMs: info.mtimeMs })
      } catch { /* vanished */ }
    }
  } catch { /* missing directory */ }
  const orphanThresholdMs = stores.config.slaExportOrphanMaxAgeMs
  const orphanEntries = exportFiles
    .filter((file) => !chainIds.has(file.id))
    .sort((a, b) => a.mtimeMs - b.mtimeMs || a.id.localeCompare(b.id))
    .map((file) => ({
      id: file.id,
      sizeBytes: file.sizeBytes,
      mtimeAt: new Date(file.mtimeMs).toISOString(),
      ageMs: Math.max(0, nowMs - file.mtimeMs),
      olderThanOrphanMaxAge: nowMs - file.mtimeMs > orphanThresholdMs,
    }))
  const orphanPlanEntries = orphanEntries
    .filter((entry) => entry.olderThanOrphanMaxAge)
    .map((entry) => ({
      id: entry.id,
      file: `${entry.id}.json`,
      sizeBytes: entry.sizeBytes,
      mtimeAt: entry.mtimeAt,
      ageMs: entry.ageMs,
    }))
  const exports = {
    dir: 'sla-metrics-exports',
    exists: exportFiles.length > 0 || existsSync(slaMetricsExportsDir),
    files: exportFiles.length,
    sizeBytes: exportFiles.reduce((sum, file) => sum + file.sizeBytes, 0),
    orphanFiles: orphanEntries.length,
    orphanBytes: orphanEntries.reduce((sum, file) => sum + file.sizeBytes, 0),
    orphanMaxAgeMs: orphanThresholdMs,
    orphanMaxAgeHours: Math.round((orphanThresholdMs / 3_600_000) * 100) / 100,
    orphanPlan: {
      thresholdMs: orphanThresholdMs,
      thresholdHours: Math.round((orphanThresholdMs / 3_600_000) * 100) / 100,
      files: orphanEntries,
      filesToDelete: orphanPlanEntries,
      count: orphanPlanEntries.length,
      totalBytes: orphanPlanEntries.reduce((sum, file) => sum + file.sizeBytes, 0),
    },
    orphans: orphanEntries,
    ...timeBounds(exportFiles.map((file) => file.mtimeMs)),
  }
  let osirisState: Record<string, unknown> = {}
  const osirisStat = await statFileInfo(osirisStallAlertFile)
  if (osirisStat.exists) {
    try {
      const raw = await readTextFile(osirisStallAlertFile)
      if (raw) osirisState = JSON.parse(raw) as Record<string, unknown>
    } catch { osirisState = {} }
  }
  const osirisAlerts = Array.isArray(osirisState.alerts) ? osirisState.alerts.filter((row) => Boolean(row) && typeof row === 'object') as Array<Record<string, unknown>> : []
  const osirisStallAlerts = {
    file: 'osiris-stall-alerts.json',
    exists: osirisStat.exists,
    sizeBytes: osirisStat.sizeBytes,
    alerts: osirisAlerts.length,
    keys: osirisState.keys && typeof osirisState.keys === 'object' && !Array.isArray(osirisState.keys) ? Object.keys(osirisState.keys as Record<string, unknown>).length : 0,
    tasks: osirisState.tasks && typeof osirisState.tasks === 'object' && !Array.isArray(osirisState.tasks) ? Object.keys(osirisState.tasks as Record<string, unknown>).length : 0,
    trimmedStart: osirisState.trimmedStart === true,
    trimmedAt: typeof osirisState.trimmedAt === 'string' ? osirisState.trimmedAt : null,
    ...timeBounds(osirisAlerts.map((row) => typeof row.at === 'string' ? Date.parse(row.at) : Number.NaN)),
  }
  const slaDeliveriesFile = join(stores.config.home, 'sla-deliveries.json')
  const slaStat = await statFileInfo(slaDeliveriesFile)
  let slaState: Record<string, unknown> = {}
  if (slaStat.exists) {
    try {
      const raw = await readTextFile(slaDeliveriesFile)
      if (raw) slaState = JSON.parse(raw) as Record<string, unknown>
    } catch { slaState = {} }
  }
  const slaDeliveriesRows = Array.isArray(slaState.deliveries) ? slaState.deliveries as Array<Record<string, unknown>> : []
  const slaHistoryRows = Array.isArray(slaState.history) ? slaState.history as Array<Record<string, unknown>> : []
  const slaDeliveries = {
    file: 'sla-deliveries.json',
    exists: slaStat.exists,
    sizeBytes: slaStat.sizeBytes,
    deliveries: slaDeliveriesRows.length,
    history: slaHistoryRows.length,
    queue: Array.isArray(slaState.queue) ? slaState.queue.length : 0,
    deadLetters: Array.isArray(slaState.deadLetters) ? slaState.deadLetters.length : 0,
    ...timeBounds([...slaDeliveriesRows, ...slaHistoryRows].map((row) => typeof row.at === 'string' ? Date.parse(row.at) : Number.NaN)),
  }
  const skillFile = join(stores.config.home, 'skill-sync-state.json')
  const skillStat = await statFileInfo(skillFile)
  let skillState: Record<string, unknown> = {}
  if (skillStat.exists) {
    try {
      const raw = await readTextFile(skillFile)
      if (raw) skillState = JSON.parse(raw) as Record<string, unknown>
    } catch { skillState = {} }
  }
  const skillRuns = Array.isArray(skillState.runs) ? skillState.runs as Array<Record<string, unknown>> : []
  const skillSyncState = {
    file: 'skill-sync-state.json',
    exists: skillStat.exists,
    sizeBytes: skillStat.sizeBytes,
    runs: skillRuns.length,
    backoffs: skillState.backoffs && typeof skillState.backoffs === 'object' && !Array.isArray(skillState.backoffs) ? Object.keys(skillState.backoffs as Record<string, unknown>).length : 0,
    ...timeBounds(skillRuns.map((run) => typeof run.startedAt === 'string' ? Date.parse(run.startedAt) : Number.NaN)),
  }
  const tasksFile = join(stores.config.home, 'observability-tasks.json')
  const tasksStat = await statFileInfo(tasksFile)
  let tasksState: Record<string, unknown> = {}
  if (tasksStat.exists) {
    try {
      const raw = await readTextFile(tasksFile)
      if (raw) tasksState = JSON.parse(raw) as Record<string, unknown>
    } catch { tasksState = {} }
  }
  const rawTasks = Array.isArray(tasksState.tasks) ? tasksState.tasks.filter((row) => Boolean(row) && typeof row === 'object') as ObservabilityTask[] : []
  const prunedTasks = ((await loadObservabilityTasks()).pruneObservabilityTasks)(rawTasks, nowMs)
  const byOwner: Record<string, number> = {}
  for (const task of prunedTasks.kept) {
    const owner = task.ownerTokenId ?? 'unattributed'
    byOwner[owner] = (byOwner[owner] ?? 0) + 1
  }
  const archiveDir = join(stores.config.home, 'observability-tasks-archive')
  const archiveBase = await readTasksArchiveStatus(archiveDir, {
    maxBytes: stores.config.observabilityTaskArchiveMaxBytes,
    maxFiles: stores.config.observabilityTaskArchiveMaxFiles,
  })
  let archiveSigning: Record<string, unknown> = { anchorPresent: false, keyCount: 0, activeKeyId: null, activeKeyFingerprint: null, keys: [] }
  try {
    const anchorRead = await ((await loadTaskArchive()).readTaskArchiveAnchorFile)(join(archiveDir, 'task-archive-manifest-anchor.json'))
    const ring = await ((await loadTaskArchive()).readTaskArchiveKeyRing)(archiveDir)
    const activeKey = ring.keys.find((key) => key.validUntil === null) ?? null
    archiveSigning = {
      anchorPresent: Boolean(anchorRead.anchor),
      keyCount: ring.keys.length,
      activeKeyId: activeKey?.keyId ?? null,
      activeKeyFingerprint: activeKey?.publicKeyFingerprint ?? null,
      keys: ring.keys.map((key) => ({
        keyId: key.keyId,
        publicKeyFingerprint: key.publicKeyFingerprint,
        validFrom: key.validFrom,
        validUntil: key.validUntil,
        retiredAt: key.retiredAt ?? null,
        status: key.validUntil === null ? 'active' : 'retired',
      })),
    }
  } catch { /* archive not initialised yet */ }
  const resignState = await readTaskArchiveResignState()
  const archive = { ...archiveBase, signing: archiveSigning, resign: resignState }
  const tasks = {
    file: 'observability-tasks.json',
    exists: tasksStat.exists,
    sizeBytes: tasksStat.sizeBytes,
    tasks: rawTasks.length,
    retainedTasks: prunedTasks.kept.length,
    trimmedStart: tasksState.trimmedStart === true || prunedTasks.trimmed,
    trimmedAt: prunedTasks.trimmed ? new Date(nowMs).toISOString() : (typeof tasksState.trimmedAt === 'string' ? tasksState.trimmedAt : null),
    byOwner,
    archive,
    ...timeBounds(prunedTasks.kept.map((task) => Date.parse(task.updatedAt) || Date.parse(task.createdAt))),
  }
  const policy = retentionPolicyPreview() as {
    slaAuditChain: { maxEntries: number }
    slaMetricsExports: { maxFiles: number; maxDirBytes: number }
    osirisStallAlerts: { maxAlerts: number; maxKeys: number; maxTasks: number }
    slaDeliveries: { maxRecords: number; maxHistory: number; maxJobs: number; maxDeadLetters: number }
    skillSyncState: { maxRuns: number; maxBackoffs: number }
    tasks: { maxEntries: number; archiveMaxBytes: number; archiveMaxFiles: number }
  }
  const healthStates = {
    chain: {
      entries: retentionHealthMetric(chainState.entries.length, policy.slaAuditChain.maxEntries),
      error: chainState.error,
    },
    exports: {
      files: retentionHealthMetric(exportFiles.length, policy.slaMetricsExports.maxFiles),
      bytes: retentionHealthMetric(exports.sizeBytes, policy.slaMetricsExports.maxDirBytes),
      orphans: { count: exports.orphanFiles, bytes: exports.orphanBytes, old: orphanEntries.filter((file) => file.olderThanOrphanMaxAge).length },
    },
    osirisStallAlerts: {
      alerts: retentionHealthMetric(osirisAlerts.length, policy.osirisStallAlerts.maxAlerts),
      keys: retentionHealthMetric(osirisStallAlerts.keys, policy.osirisStallAlerts.maxKeys),
      tasks: retentionHealthMetric(osirisStallAlerts.tasks, policy.osirisStallAlerts.maxTasks),
    },
    slaDeliveries: {
      deliveries: retentionHealthMetric(slaDeliveriesRows.length, policy.slaDeliveries.maxRecords),
      history: retentionHealthMetric(slaHistoryRows.length, policy.slaDeliveries.maxHistory),
      queue: retentionHealthMetric(slaDeliveries.queue, policy.slaDeliveries.maxJobs),
      deadLetters: retentionHealthMetric(slaDeliveries.deadLetters, policy.slaDeliveries.maxDeadLetters),
    },
    skillSyncState: {
      runs: retentionHealthMetric(skillRuns.length, policy.skillSyncState.maxRuns),
      backoffs: retentionHealthMetric(skillSyncState.backoffs, policy.skillSyncState.maxBackoffs),
    },
    tasks: {
      entries: retentionHealthMetric(prunedTasks.kept.length, policy.tasks.maxEntries),
      archiveFiles: retentionHealthMetric(archive.files, policy.tasks.archiveMaxFiles),
      archiveBytes: retentionHealthMetric(archive.sizeBytes, policy.tasks.archiveMaxBytes),
    },
  }
  const metricList: Array<{ label: string; metric: { status: 'ok' | 'warn' | 'critical'; used: number; limit: number; percent: number } }> = [
    { label: 'chain:entries', metric: healthStates.chain.entries },
    { label: 'exports:files', metric: healthStates.exports.files },
    { label: 'exports:bytes', metric: healthStates.exports.bytes },
    { label: 'osirisStallAlerts:alerts', metric: healthStates.osirisStallAlerts.alerts },
    { label: 'osirisStallAlerts:keys', metric: healthStates.osirisStallAlerts.keys },
    { label: 'osirisStallAlerts:tasks', metric: healthStates.osirisStallAlerts.tasks },
    { label: 'slaDeliveries:deliveries', metric: healthStates.slaDeliveries.deliveries },
    { label: 'slaDeliveries:history', metric: healthStates.slaDeliveries.history },
    { label: 'slaDeliveries:queue', metric: healthStates.slaDeliveries.queue },
    { label: 'slaDeliveries:deadLetters', metric: healthStates.slaDeliveries.deadLetters },
    { label: 'skillSyncState:runs', metric: healthStates.skillSyncState.runs },
    { label: 'skillSyncState:backoffs', metric: healthStates.skillSyncState.backoffs },
    { label: 'tasks:entries', metric: healthStates.tasks.entries },
    { label: 'tasks:archiveFiles', metric: healthStates.tasks.archiveFiles },
    { label: 'tasks:archiveBytes', metric: healthStates.tasks.archiveBytes },
  ]
  const warnings = metricList
    .filter((entry) => entry.metric.status !== 'ok')
    .map((entry) => `${entry.label}:${entry.metric.percent}%`)
  if (healthStates.exports.orphans.old > 0) warnings.push(`exports:orphans:${exports.orphanFiles}`)
  if (chainState.error) warnings.push(`chain:error:${chainState.error}`)
  await syncRetentionScheduleAlarm(nowMs).catch(() => null)
  const scheduleStatus = await retentionPruneScheduleStatus(nowMs)
  const scheduleAlarm = scheduleStatus.alarm as { active?: boolean; severity?: string; reasons?: string[] } | undefined
  if (scheduleAlarm?.active) warnings.push(`schedule:alarm:${(scheduleAlarm.reasons ?? []).join('+') || 'unknown'}`)
  const baseHealthStatus = chainState.error
    ? 'critical'
    : healthStates.exports.orphans.old > 0 && worstRetentionHealth(metricList.map((entry) => entry.metric.status)) === 'ok'
      ? 'warn'
      : worstRetentionHealth(metricList.map((entry) => entry.metric.status))
  const healthStatus = scheduleAlarm?.severity === 'critical'
    ? 'critical'
    : scheduleAlarm?.severity === 'warn' && baseHealthStatus === 'ok'
      ? 'warn'
      : baseHealthStatus
  const health = {
    status: healthStatus,
    warnings,
    states: healthStates,
  }
  return {
    generatedAt: new Date(nowMs).toISOString(),
    policy,
    health,
    chain,
    exports,
    osirisStallAlerts,
    slaDeliveries,
    skillSyncState,
    tasks,
    schedule: scheduleStatus,
    alarm: scheduleAlarm,
  }
}

  return { OSIRIS_STALL_ALERT_MAX_AGE_DAYS, OSIRIS_STALL_DAILY_KEY_MAX_AGE_DAYS, SLA_DELIVERY_MAX_AGE_DAYS, SKILL_SYNC_RUN_MAX_AGE_DAYS, SKILL_SYNC_BACKOFF_MAX_AGE_DAYS, retentionPolicyPreview, timeBounds, statFileInfo, readTasksArchiveStatus, retentionHealthMetric, worstRetentionHealth, pruneOsirisStallAlerts, RETENTION_PRUNE_SCHEDULE_FILE, RETENTION_PRUNE_SCHEDULE_CONFIG_FILE, RETENTION_PRUNE_ALARM_STATE_FILE, TASK_ARCHIVE_RESIGN_STATE_FILE, RETENTION_SCHEDULE_MIN_ALARM_INTERVALS, RETENTION_SCHEDULE_MAX_ALARM_INTERVALS, RETENTION_SCHEDULE_MIN_INTERVAL_MS, RETENTION_SCHEDULE_MAX_INTERVAL_MS, RETENTION_SCHEDULE_MIN_ORPHAN_MS, RETENTION_SCHEDULE_MAX_ORPHAN_MS, RETENTION_STATE_NAMES, RETENTION_STATE_LIMIT_FIELDS, retentionTimezoneValid, retentionZonedParts, retentionZonedTimeToUtc, retentionWindowAt, retentionWindowOccurrences, normalizeRetentionQuietWindows, normalizeRetentionMaintenanceWindows, normalizeRetentionLevel3Routes, normalizeRetentionTemplateRules, retentionCanonicalJson, normalizeRetentionScheduleWindows, normalizeRetentionStateLimits, retentionExceptionWindowAt, retentionCurrentWindow, retentionScheduleWindowAllows, nextRetentionWindowStart, retentionMaintenanceWindowAt, retentionEscalationWindowAllows, retentionChannelQuiet, retentionTemplateFor, retentionMergeStateLimits, retentionScheduleConfigSnapshot, retentionScheduleDiff, retentionSchedulePreviewHash, validateRetentionSchedulePatch, defaultRetentionScheduleConfig, getRetentionScheduleConfig, retentionScheduleConfigView, readRetentionPruneScheduleState, buildRetentionScheduleAlarm, retentionForcedErrorEnv, retentionScheduleAlarmFingerprint, readRetentionAlarmState, retentionAlarmLevel2Due, retentionAlarmLevel3Due, deliverRetentionAlarmNotifications, recordRetentionAlarmAudit, syncRetentionScheduleAlarm, retentionPruneScheduleStatus, readRetentionStatus }
}
