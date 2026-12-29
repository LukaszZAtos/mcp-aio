// R572: observability history, effectiveness alerts and daily SLA digest
// helpers moved out of server-core.ts. All state lives under the console home;
// callers pass typed dependencies through R569Deps.
import { join } from 'node:path'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { stat } from 'node:fs/promises'
import { readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { resolveSlaRoute } from '../../agent-env-mcp-server/src/lib/sla-routing.js'
import {
  buildRecommendationEffectivenessTimeline,
  buildSlaDigest,
  type TaskTrend,
} from '../../agent-env-mcp-server/src/lib/task-trend.js'
import type { SlaDeliveryService } from '../../agent-env-mcp-server/src/lib/sla-delivery.js'
import type { ObservabilityTask } from '../../agent-env-mcp-server/src/store/observability-tasks.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

export interface R569Deps {
  stores: UnifiedStores
  slaDelivery: SlaDeliveryService
  maxHistoryFileBytes: number
  listTasksWithTrends: (
    access: { ownerId: string | null; operator: boolean },
    nowMs: number,
  ) => Promise<{ tasks: ObservabilityTask[]; trendByTask: Map<string, TaskTrend | null> }>
}

export function createObservabilityHelpers(deps: R569Deps) {
  const { stores, slaDelivery, maxHistoryFileBytes: MAX_HISTORY_FILE_BYTES, listTasksWithTrends } = deps
  const digestHistoryFile = join(stores.config.home, 'sla-digest-history.json')
  const effectivenessAlertFile = join(stores.config.home, 'effectiveness-alerts.json')

async function readSlaDigestHistory(): Promise<Array<{ digest: ReturnType<typeof buildSlaDigest>; sentAt: string; deliveries: number }>> {
  try {
    const info = await stat(digestHistoryFile)
    if (!info.isFile() || info.size > MAX_HISTORY_FILE_BYTES) return []
    const raw = await readTextFile(digestHistoryFile)
    if (!raw) return []
    const parsed = JSON.parse(raw) as { digests?: unknown }
    if (!Array.isArray(parsed.digests)) return []
    return parsed.digests.filter((entry): entry is { digest: ReturnType<typeof buildSlaDigest>; sentAt: string; deliveries: number } => {
      if (!entry || typeof entry !== 'object') return false
      const row = entry as Record<string, unknown>
      return Boolean(row.digest) && typeof row.digest === 'object' && typeof (row.digest as Record<string, unknown>).date === 'string'
    }).slice(-60)
  } catch {
    return []
  }
}

async function saveSlaDigestHistory(digest: ReturnType<typeof buildSlaDigest>, nowMs: number, deliveries: number): Promise<void> {
  await withLock(join(stores.config.home, '.locks'), 'sla-digest-history', async () => {
    const history = await readSlaDigestHistory()
    const entry = { digest, sentAt: new Date(nowMs).toISOString(), deliveries }
    const next = history.filter((row) => row.digest.date !== digest.date).concat(entry).slice(-60)
    await writeFileAtomic(digestHistoryFile, `${JSON.stringify({ version: 1, digests: next })}\n`, { mode: 0o600 })
  })
}

async function readEffectivenessAlertHistory(): Promise<Array<{ at: string; date: string; eventId: string | null; alert: Record<string, unknown> }>> {
  try {
    const info = await stat(effectivenessAlertFile)
    if (!info.isFile() || info.size > MAX_HISTORY_FILE_BYTES) return []
    const raw = await readTextFile(effectivenessAlertFile)
    if (!raw) return []
    const parsed = JSON.parse(raw) as { alerts?: unknown }
    if (!Array.isArray(parsed.alerts)) return []
    return parsed.alerts.filter((entry): entry is { at: string; date: string; eventId: string | null; alert: Record<string, unknown> } => {
      if (!entry || typeof entry !== 'object') return false
      const row = entry as Record<string, unknown>
      return typeof row.at === 'string' && typeof row.date === 'string' && Boolean(row.alert) && typeof row.alert === 'object'
    }).slice(-50)
  } catch {
    return []
  }
}

// R529: emit observability.effectiveness.decline once per UTC day while the
// sustained-decline alert is active; every emission is kept in bounded history.
async function maybeEmitEffectivenessAlert(nowMs: number): Promise<{ emitted: boolean; alert: ReturnType<typeof buildRecommendationEffectivenessTimeline>['alert'] | null }> {
  return withLock(join(stores.config.home, '.locks'), 'effectiveness-alerts', async () => {
    const date = new Date(nowMs).toISOString().slice(0, 10)
    let lastAlertDate: string | null = null
    try {
      const raw = await readTextFile(effectivenessAlertFile)
      if (raw && raw.length <= MAX_HISTORY_FILE_BYTES) {
        const parsed = JSON.parse(raw) as { lastAlertDate?: unknown }
        if (typeof parsed.lastAlertDate === 'string') lastAlertDate = parsed.lastAlertDate
      }
    } catch {
      lastAlertDate = null
    }
    const { tasks } = await listTasksWithTrends({ ownerId: null, operator: true }, nowMs)
    const timeline = buildRecommendationEffectivenessTimeline(tasks, { nowMs, days: 30 })
    if (!timeline.alert.active || lastAlertDate === date) return { emitted: false, alert: timeline.alert }
    const recorded = await stores.events.record({
      name: 'observability.effectiveness.decline',
      ownerId: null,
      ts: new Date(nowMs).toISOString(),
      data: {
        date,
        reason: timeline.alert.reason ?? 'sustained_decline',
        recentEffectiveRatePct: timeline.alert.recentEffectiveRatePct,
        previousEffectiveRatePct: timeline.alert.previousEffectiveRatePct,
        dropPct: timeline.alert.dropPct,
        consecutiveDecliningDays: timeline.alert.consecutiveDecliningDays,
        recentRecommendations: timeline.alert.recentRecommendations,
        previousRecommendations: timeline.alert.previousRecommendations,
        detail: timeline.alert.detail,
        link: '/api/observability/effectiveness/alerts',
      },
    }).catch(() => null)
    const eventId = recorded && typeof recorded === 'object' && typeof (recorded as { id?: unknown }).id === 'string'
      ? (recorded as { id: string }).id
      : null
    const history = await readEffectivenessAlertHistory()
    history.push({ at: new Date(nowMs).toISOString(), date, eventId, alert: { ...timeline.alert } })
    await writeFileAtomic(effectivenessAlertFile, `${JSON.stringify({ version: 1, lastAlertDate: date, alerts: history.slice(-50) })}\n`, { mode: 0o600 })
    return { emitted: true, alert: timeline.alert }
  })
}

// R527/R528/R529: automatic SLA escalation, snooze reminders, second-level
// escalation, daily digest, channel delivery and skill catalog diff events.
async function maybeEmitSlaDigest(nowMs: number): Promise<{ emitted: boolean; digest: ReturnType<typeof buildSlaDigest> | null; deliveries: number; queued: number }> {
  const now = new Date(nowMs)
  const hour = Math.max(0, Math.min(23, stores.config.slaDigestHourUtc))
  if (now.getUTCHours() < hour) return { emitted: false, digest: null, deliveries: 0, queued: 0 }
  const date = now.toISOString().slice(0, 10)
  const stateFile = join(stores.config.home, 'sla-digest-state.json')
  return withLock(join(stores.config.home, '.locks'), 'sla-digest', async () => {
    let lastDate: string | null = null
    try {
      const raw = await readTextFile(stateFile)
      if (raw && raw.length <= 4096) {
        const parsed = JSON.parse(raw) as { lastDigestDate?: unknown }
        if (typeof parsed.lastDigestDate === 'string') lastDate = parsed.lastDigestDate
      }
    } catch {
      lastDate = null
    }
    if (lastDate === date) return { emitted: false, digest: null, deliveries: 0, queued: 0 }
    const tasks = await stores.observabilityTasks.list()
    const digest = buildSlaDigest(tasks, {
      nowMs,
      targetMinutes: 60,
      routes: stores.config.slaRoutes,
    })
    if (digest.openRegressions > 0) {
      await stores.events.record({
        name: 'observability.sla.digest',
        ownerId: null,
        ts: now.toISOString(),
        data: {
          date: digest.date,
          generatedAt: digest.generatedAt,
          targetMinutes: digest.targetMinutes,
          openRegressions: digest.openRegressions,
          breached: digest.breached,
          secondLevel: digest.secondLevel,
          groups: digest.groups.slice(0, 10).map((group) => ({
            key: group.key,
            team: group.team,
            onCall: group.onCall,
            level1Target: group.level1Target,
            level2Target: group.level2Target,
            routedBy: group.routedBy,
            open: group.open,
            breached: group.breached,
            atRisk: group.atRisk,
            secondLevel: group.secondLevel,
            oldestAgeMinutes: group.oldestAgeMinutes,
          })),
        },
      }).catch(() => undefined)
    }
    let queuedCount = 0
    if (digest.openRegressions > 0) {
      for (const group of digest.groups.slice(0, 20)) {
        const resolution = resolveSlaRoute({ team: group.team, onCall: group.onCall }, stores.config.slaRoutes)
        const route = resolution.routeKey ? stores.config.slaRoutes[resolution.routeKey] : null
        if (!resolution.routeKey || !route || route.channels.length === 0) continue
        const queued = await slaDelivery.enqueue(resolution.routeKey, route, 'sla_digest', {
          event: 'sla_digest',
          date: digest.date,
          team: group.team ?? undefined,
          onCall: group.onCall ?? undefined,
          openRegressions: group.open,
          breached: group.breached,
          secondLevel: group.secondLevel,
          target: group.level1Target,
          secondLevelTarget: group.level2Target,
          link: `/api/observability/sla/digests/${digest.date}?format=md`,
        }, nowMs)
        queuedCount += queued.enqueued.length
      }
      const processed = await slaDelivery.processQueue(nowMs, { limit: 10 })
      const digestDelivered = processed.filter((record) => record.event === 'sla_digest' && record.outcome === 'delivered').length
      await saveSlaDigestHistory(digest, nowMs, digestDelivered)
      await writeFileAtomic(stateFile, `${JSON.stringify({ version: 1, lastDigestDate: date })}\n`, { mode: 0o600 })
      return { emitted: true, digest, deliveries: processed.filter((record) => record.outcome === 'delivered').length, queued: queuedCount }
    }
    await writeFileAtomic(stateFile, `${JSON.stringify({ version: 1, lastDigestDate: date })}\n`, { mode: 0o600 })
    return { emitted: false, digest, deliveries: 0, queued: 0 }
  })
}

  return {
    readSlaDigestHistory,
    saveSlaDigestHistory,
    readEffectivenessAlertHistory,
    maybeEmitEffectivenessAlert,
    maybeEmitSlaDigest,
  }
}
