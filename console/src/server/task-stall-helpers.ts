// R572: osiris task stall history and stall alert helpers moved out of
// server-core.ts. The alert file lives under the console home; dependencies are
// explicitly typed in R569Deps.
import { join } from 'node:path'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { resolveSlaRoute } from '../../agent-env-mcp-server/src/lib/sla-routing.js'
import type { buildOsirisTaskLoop } from '../../agent-env-mcp-server/src/lib/osiris-feedback.js'
import type { SlaDeliveryService } from '../../agent-env-mcp-server/src/lib/sla-delivery.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

export const OSIRIS_STALL_WATCH_MAX_TASKS = 100
export const OSIRIS_STALL_ALERTS_MAX = 100
export const OSIRIS_STALL_ALERT_MAX_AGE_MS = 30 * 24 * 60 * 60_000
export const OSIRIS_STALL_DAILY_KEY_MAX_AGE_MS = 2 * 24 * 60 * 60_000

export interface R569Deps {
  stores: UnifiedStores
  slaDelivery: SlaDeliveryService
  maxHistoryFileBytes: number
  osirisStallAlertFile: string
}

export function createTaskStallHelpers(deps: R569Deps) {
  const { stores, slaDelivery, maxHistoryFileBytes: MAX_HISTORY_FILE_BYTES, osirisStallAlertFile } = deps

// R532: read the bounded stall alert history for Call health.
async function readOsirisStallHistory(limit = 20): Promise<Array<Record<string, unknown>>> {
  try {
    const raw = await readTextFile(osirisStallAlertFile)
    if (!raw || raw.length > MAX_HISTORY_FILE_BYTES) return []
    const parsed = JSON.parse(raw) as { alerts?: unknown }
    if (!Array.isArray(parsed.alerts)) return []
    return parsed.alerts
      .filter((row) => Boolean(row) && typeof row === 'object')
      .slice(-Math.max(1, Math.min(100, limit)))
      .reverse() as Array<Record<string, unknown>>
  } catch {
    return []
  }
}


async function readOsirisStallHistoryMeta(): Promise<{ trimmedStart: boolean; trimmedAt: string | null }> {
  try {
    const raw = await readTextFile(osirisStallAlertFile)
    if (!raw || raw.length > MAX_HISTORY_FILE_BYTES) return { trimmedStart: false, trimmedAt: null }
    const parsed = JSON.parse(raw) as { trimmedStart?: unknown; trimmedAt?: unknown }
    return {
      trimmedStart: parsed.trimmedStart === true,
      trimmedAt: typeof parsed.trimmedAt === 'string' ? parsed.trimmedAt : null,
    }
  } catch {
    return { trimmedStart: false, trimmedAt: null }
  }
}

// R531/R532: alert when an accepted/resolved osiris_* task waits for
// verification longer than AGENT_ENV_OSIRIS_STALL_MS (default 24h). The first
// alert goes to the SLA route channels; later UTC days send a daily reminder;
// after AGENT_ENV_OSIRIS_STALL_LEVEL2_MS the second-level target is paged
// once. Webhooks keep SLA quiet hours, paging bypasses them. History is
// bounded and exposed to Call health.
async function maybeEmitOsirisStalled(
  loop: ReturnType<typeof buildOsirisTaskLoop>,
  nowMs: number,
  stallMs: number,
  level2Ms: number,
): Promise<{
  detected: number
  emitted: number
  reminders: number
  escalated: number
  queued: number
  thresholdMinutes: number
  stallThresholdMinutes: number
  level2Minutes: number
  taskIds: string[]
  watched: number
  watchLimit: number
  truncated: boolean
}> {
  const stalled = loop.tasks.filter((row) => row.stalled)
  const thresholdMinutes = Math.max(1, Math.round(stallMs / 60_000))
  const level2Minutes = Math.max(1, Math.round(level2Ms / 60_000))
  if (stalled.length === 0) {
    return { detected: 0, emitted: 0, reminders: 0, escalated: 0, queued: 0, thresholdMinutes, stallThresholdMinutes: thresholdMinutes, level2Minutes, taskIds: [], watched: 0, watchLimit: OSIRIS_STALL_WATCH_MAX_TASKS, truncated: false }
  }
  return withLock(join(stores.config.home, '.locks'), 'osiris-stall-alerts', async () => {
    const date = new Date(nowMs).toISOString().slice(0, 10)
    const nowIso = new Date(nowMs).toISOString()
    let keys: Record<string, string> = {}
    let tasks: Record<string, { firstAlertAt: string; lastAlertDate: string; level2At: string | null }> = {}
    let alerts: Array<Record<string, unknown>> = []
    let trimmedStart = false
    let trimmedAt: string | null = null
    let trimmedNow = false
    try {
      const raw = await readTextFile(osirisStallAlertFile)
      if (raw && raw.length <= MAX_HISTORY_FILE_BYTES) {
        const parsed = JSON.parse(raw) as { keys?: unknown; tasks?: unknown; alerts?: unknown; trimmedStart?: unknown; trimmedAt?: unknown }
        trimmedStart = parsed.trimmedStart === true
        trimmedAt = typeof parsed.trimmedAt === 'string' ? parsed.trimmedAt : null
        if (parsed.keys && typeof parsed.keys === 'object' && !Array.isArray(parsed.keys)) {
          for (const [key, value] of Object.entries(parsed.keys as Record<string, unknown>).slice(-500)) {
            if (typeof value === 'string') keys[key] = value
          }
        }
        if (parsed.tasks && typeof parsed.tasks === 'object' && !Array.isArray(parsed.tasks)) {
          for (const [key, value] of Object.entries(parsed.tasks as Record<string, unknown>).slice(-200)) {
            if (!value || typeof value !== 'object' || Array.isArray(value)) continue
            const row = value as Record<string, unknown>
            if (typeof row.firstAlertAt === 'string' && typeof row.lastAlertDate === 'string') {
              tasks[key] = {
                firstAlertAt: row.firstAlertAt,
                lastAlertDate: row.lastAlertDate,
                level2At: typeof row.level2At === 'string' ? row.level2At : null,
              }
            }
          }
        }
        if (Array.isArray(parsed.alerts)) {
          alerts = parsed.alerts.filter((row) => Boolean(row) && typeof row === 'object').slice(-100) as Array<Record<string, unknown>>
        }
      }
    } catch {
      keys = {}
      tasks = {}
      alerts = []
    }
    // R534: age/count retention for stall history; trimming is recorded in state.
    const alertCutoff = nowMs - OSIRIS_STALL_ALERT_MAX_AGE_MS
    const keptAlerts = alerts.filter((row) => {
      const at = typeof row.at === 'string' ? Date.parse(row.at) : Number.NaN
      return Number.isFinite(at) && at >= alertCutoff
    })
    if (keptAlerts.length !== alerts.length) trimmedNow = true
    alerts = keptAlerts
    if (alerts.length > OSIRIS_STALL_ALERTS_MAX) {
      alerts = alerts.slice(-OSIRIS_STALL_ALERTS_MAX)
      trimmedNow = true
    }
    let emitted = 0
    let reminders = 0
    let escalated = 0
    let queued = 0
    const taskIds: string[] = []
    const watchBatch = stalled.slice(0, OSIRIS_STALL_WATCH_MAX_TASKS)
    for (const row of watchBatch) {
      const baseKey = `${row.id}:${row.status}`
      let taskState = tasks[baseKey]
      const existing = Boolean(taskState)
      if (!taskState) {
        taskState = { firstAlertAt: nowIso, lastAlertDate: '', level2At: null }
        tasks[baseKey] = taskState
      }
      const resolveRoute = () => {
        const resolution = resolveSlaRoute({ team: row.team, onCall: row.onCall, assignee: row.assignee }, stores.config.slaRoutes)
        const route = resolution.routeKey ? stores.config.slaRoutes[resolution.routeKey] ?? null : null
        return { routeKey: resolution.routeKey, route }
      }
      const enqueueStall = async (
        event: 'osiris_stalled' | 'osiris_stalled_reminder' | 'osiris_stalled_level2',
        level: 1 | 2,
      ): Promise<{ routeKey: string | null; queued: number; outcomes: string[] }> => {
        const { routeKey, route } = resolveRoute()
        if (!routeKey || !route || route.channels.length === 0) return { routeKey, queued: 0, outcomes: [] }
        const enqueued = await slaDelivery.enqueue(routeKey, route, event, {
          event,
          taskId: row.id,
          subject: row.subject,
          team: row.team ?? undefined,
          onCall: row.onCall ?? undefined,
          assignee: row.assignee ?? undefined,
          level,
          target: level === 2 ? route.level2 : route.level1,
          secondLevelTarget: route.level2,
          ageMinutes: row.ageMinutes,
          targetMinutes: level === 2 ? level2Minutes : thresholdMinutes,
          date,
          link: row.link,
        }, nowMs)
        return {
          routeKey,
          queued: enqueued.enqueued.length,
          outcomes: [...enqueued.records.map((record) => record.outcome)],
        }
      }
      const dailyKey = `${baseKey}:${date}`
      if (!keys[dailyKey]) {
        const isReminder = existing && taskState.lastAlertDate !== '' && taskState.lastAlertDate !== date
        const alertKind = isReminder ? 'reminder' : 'initial'
        const event = isReminder ? 'osiris_stalled_reminder' : 'osiris_stalled'
        const recorded = await stores.events.record({
          name: 'observability.osiris.task.stalled',
          ownerId: null,
          ts: nowIso,
          data: {
            date,
            taskId: row.id,
            recommendationId: row.recommendationId,
            kind: row.kind,
            subject: row.subject,
            status: row.status,
            ageMinutes: row.ageMinutes,
            stalledForMinutes: row.ageMinutes,
            thresholdMinutes,
            alertKind,
            reminder: isReminder,
            level: 1,
            link: row.link,
          },
        }).catch(() => null)
        const eventId = recorded && typeof recorded === 'object' && typeof (recorded as { id?: unknown }).id === 'string'
          ? (recorded as { id: string }).id
          : null
        const delivery = await enqueueStall(event, 1)
        queued += delivery.queued
        keys[dailyKey] = nowIso
        if (!taskState.firstAlertAt) taskState.firstAlertAt = nowIso
        taskState.lastAlertDate = date
        alerts.push({
          at: nowIso,
          date,
          taskId: row.id,
          status: row.status,
          kind: row.kind,
          subject: row.subject,
          alertKind,
          level: 1,
          ageMinutes: row.ageMinutes,
          thresholdMinutes,
          eventId,
          routeKey: delivery.routeKey,
          queued: delivery.queued,
          outcomes: delivery.outcomes,
        })
        emitted += 1
        if (isReminder) reminders += 1
        if (!taskIds.includes(row.id)) taskIds.push(row.id)
      }
      const level2Key = `${baseKey}:level2`
      const firstMs = Date.parse(taskState.firstAlertAt)
      if (!keys[level2Key] && Number.isFinite(firstMs) && nowMs - firstMs >= level2Ms) {
        const recorded = await stores.events.record({
          name: 'observability.osiris.task.stalled',
          ownerId: null,
          ts: nowIso,
          data: {
            date,
            taskId: row.id,
            recommendationId: row.recommendationId,
            kind: row.kind,
            subject: row.subject,
            status: row.status,
            ageMinutes: row.ageMinutes,
            stalledForMinutes: row.ageMinutes,
            thresholdMinutes,
            level2Minutes,
            alertKind: 'level2',
            reminder: false,
            level: 2,
            escalationLevel: 2,
            secondLevelTarget: resolveRoute().route?.level2 ?? null,
            link: row.link,
          },
        }).catch(() => null)
        const eventId = recorded && typeof recorded === 'object' && typeof (recorded as { id?: unknown }).id === 'string'
          ? (recorded as { id: string }).id
          : null
        const delivery = await enqueueStall('osiris_stalled_level2', 2)
        queued += delivery.queued
        keys[level2Key] = nowIso
        taskState.level2At = nowIso
        alerts.push({
          at: nowIso,
          date,
          taskId: row.id,
          status: row.status,
          kind: row.kind,
          subject: row.subject,
          alertKind: 'level2',
          level: 2,
          ageMinutes: row.ageMinutes,
          thresholdMinutes,
          level2Minutes,
          eventId,
          routeKey: delivery.routeKey,
          queued: delivery.queued,
          outcomes: delivery.outcomes,
        })
        escalated += 1
        if (!taskIds.includes(row.id)) taskIds.push(row.id)
      }
    }
    // R533: drop alert state for tasks that are no longer stalled so a
    // later regression starts a fresh firstAlertAt/level2 episode.
    const activeBases = new Set(stalled.map((row) => `${row.id}:${row.status}`))
    const keptTasks: typeof tasks = {}
    for (const base of activeBases) {
      if (tasks[base]) keptTasks[base] = tasks[base]!
    }
    tasks = keptTasks
    const keptKeys: Record<string, string> = {}
    const todayUtcMs = Date.parse(`${date}T00:00:00.000Z`)
    for (const [key, value] of Object.entries(keys)) {
      let keep = false
      for (const base of activeBases) {
        if (key === `${base}:level2`) {
          keep = true
          break
        }
        if (key.startsWith(`${base}:`)) {
          const keyDate = key.slice(base.length + 1)
          const keyDateMs = /^\d{4}-\d{2}-\d{2}$/.test(keyDate) ? Date.parse(`${keyDate}T00:00:00.000Z`) : Number.NaN
          keep = !Number.isFinite(keyDateMs) || todayUtcMs - keyDateMs <= OSIRIS_STALL_DAILY_KEY_MAX_AGE_MS
          break
        }
      }
      if (keep) keptKeys[key] = value
      else trimmedNow = true
    }
    if (Object.keys(keptKeys).length !== Object.keys(keys).length) trimmedNow = true
    if (Object.keys(tasks).length !== Object.keys(keptTasks).length) trimmedNow = true
    keys = keptKeys
    const trimmedKeys = Object.fromEntries(Object.entries(keys).slice(-500))
    if (Object.keys(trimmedKeys).length !== Object.keys(keys).length) trimmedNow = true
    const trimmedTasks = Object.fromEntries(Object.entries(tasks).slice(-200))
    if (Object.keys(trimmedTasks).length !== Object.keys(tasks).length) trimmedNow = true
    if (alerts.length > OSIRIS_STALL_ALERTS_MAX) {
      alerts = alerts.slice(-OSIRIS_STALL_ALERTS_MAX)
      trimmedNow = true
    }
    if (trimmedNow) {
      trimmedStart = true
      trimmedAt = nowIso
    }
    const persistedAlerts = alerts.slice(-OSIRIS_STALL_ALERTS_MAX)
    await writeFileAtomic(osirisStallAlertFile, `${JSON.stringify({ version: 1, keys: trimmedKeys, tasks: trimmedTasks, alerts: persistedAlerts, trimmedStart, trimmedAt })}\n`, { mode: 0o600 })
    return {
      detected: stalled.length, emitted, reminders, escalated, queued, thresholdMinutes, stallThresholdMinutes: thresholdMinutes, level2Minutes, taskIds,
      watched: watchBatch.length, watchLimit: OSIRIS_STALL_WATCH_MAX_TASKS, truncated: stalled.length > watchBatch.length,
    }
  })
}

  return {
    readOsirisStallHistory,
    readOsirisStallHistoryMeta,
    maybeEmitOsirisStalled,
  }
}
