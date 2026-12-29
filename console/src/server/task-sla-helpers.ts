// R573: osiris task sync and task SLA watch helpers moved out of server-core.ts.
import { join } from 'node:path'
import { buildOsirisFeedbackReadModel, buildOsirisTaskLoop } from '../../agent-env-mcp-server/src/lib/osiris-feedback.js'
import { resolveSlaRoute } from '../../agent-env-mcp-server/src/lib/sla-routing.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type { SlaDeliveryService } from '../../agent-env-mcp-server/src/lib/sla-delivery.js'
import type { ObservabilityTask, TaskSurfacePin } from '../../agent-env-mcp-server/src/store/observability-tasks.js'
import type { OtelObservabilityEventInput } from '../../agent-env-mcp-server/src/lib/otel.js'

type ObservabilityHelpers = ReturnType<typeof import('./observability-helpers.js').createObservabilityHelpers>
type TaskStallHelpers = ReturnType<typeof import('./task-stall-helpers.js').createTaskStallHelpers>

export interface R569Deps {
  stores: UnifiedStores
  slaDelivery: SlaDeliveryService
  currentTaskSurfacePin: (nowMs?: number) => Promise<TaskSurfacePin | null>
  emitTaskOtel: (input: Omit<OtelObservabilityEventInput, 'taskId' | 'ownerLabel'>, task: ObservabilityTask) => void
  maybeEmitSlaDigest: ObservabilityHelpers['maybeEmitSlaDigest']
  maybeEmitEffectivenessAlert: ObservabilityHelpers['maybeEmitEffectivenessAlert']
  maybeEmitOsirisStalled: TaskStallHelpers['maybeEmitOsirisStalled']
}

export function createTaskSlaHelpers(deps: R569Deps) {
  const { stores, slaDelivery, currentTaskSurfacePin, emitTaskOtel, maybeEmitSlaDigest, maybeEmitEffectivenessAlert, maybeEmitOsirisStalled } = deps

// R530: turn current osiris_* development recommendations into real MCP
// tasks automatically. Existing tasks for the same recommendation (any
// status) are kept, so the watch never recreates a dismissed or verified
// task; accept -> resolve(evidence) -> verify then runs through the normal
// task loop.
async function syncOsirisTasks(nowMs: number): Promise<{ created: number; total: number; recommendations: number }> {
  const operatorAccess = { operator: true, ownerId: null }
  const events = await stores.traces.read({ limit: 5000, access: operatorAccess })
  const reports = await stores.observabilityFeedback.list(operatorAccess)
  const model = buildOsirisFeedbackReadModel(events, reports, {
    nowMs,
    windowMinutes: 1440,
    costPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
  })
  const existing = await stores.observabilityTasks.list(operatorAccess)
  const existingIds = new Set(existing.map((task) => task.recommendationId))
  const surfacePin = await currentTaskSurfacePin(nowMs)
  let created = 0
  for (const recommendation of model.recommendations) {
    if (existingIds.has(recommendation.id)) continue
    const task = await stores.observabilityTasks.accept({
      recommendationId: recommendation.id,
      kind: recommendation.kind,
      severity: recommendation.severity,
      subjectType: 'tool',
      subject: recommendation.subject,
      group: 'osiris',
      reason: recommendation.reason,
      numbers: { ...recommendation.numbers },
      action: recommendation.action,
      windowMinutes: 1440,
      afterMinutes: 60,
      surfacePin,
    }, null, nowMs)
    created += 1
    existingIds.add(recommendation.id)
    emitTaskOtel({
      name: 'mcp.observability.task',
      action: 'accepted',
      status: task.status,
      effectStatus: 'osiris_auto',
      surfaceDigest: surfacePin?.toolDescriptionsDigest,
      atMs: nowMs,
    }, task)
  }
  return { created, total: existing.length + created, recommendations: model.recommendations.length }
}
async function evaluateTaskSlaWatchUnlocked(nowMs = Date.now()): Promise<Record<string, unknown>> {
  await stores.observabilityTasks.prune(nowMs).catch(() => null)
  const changes = await stores.observabilityTasks.evaluateSla(nowMs, 60, {
    routes: stores.config.slaRoutes,
    secondLevelMinutes: stores.config.slaSecondLevelMinutes,
  })
  let breached = 0
  let reminded = 0
  let escalatedLevel2 = 0
  let queued = 0
  for (const change of changes) {
    const task = change.task
    if (change.action === 'sla_breached') {
      breached += 1
      await stores.events.record({
        name: 'observability.sla.breached',
        ownerId: task.ownerTokenId,
        ts: new Date(nowMs).toISOString(),
        data: {
          taskId: task.id,
          subject: task.subject,
          subjectType: task.subjectType,
          group: task.group,
          trigger: task.lastRegression?.trigger ?? null,
          regressedAt: change.sla?.regressedAt ?? null,
          dueAt: change.sla?.dueAt ?? null,
          ageMinutes: change.sla?.ageMinutes ?? 0,
          targetMinutes: change.sla?.targetMinutes ?? 60,
          assignee: task.assignee,
          team: task.team,
          onCall: task.onCall,
          escalationLevel: 1,
          escalationTarget: change.escalation?.target ?? task.escalationTarget,
          secondLevelTarget: change.escalation?.level2 ?? task.secondLevelTarget,
          routedBy: change.escalation?.routedBy ?? null,
          link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
        },
      }).catch(() => undefined)
      const routeResolution = resolveSlaRoute(task, stores.config.slaRoutes)
      const route = routeResolution.routeKey ? stores.config.slaRoutes[routeResolution.routeKey] : null
      if (routeResolution.routeKey && route && route.channels.length > 0) {
        const enqueued = await slaDelivery.enqueue(routeResolution.routeKey, route, 'sla_breached', {
          event: 'sla_breached',
          taskId: task.id,
          subject: task.subject,
          group: task.group,
          team: task.team ?? undefined,
          onCall: task.onCall ?? undefined,
          assignee: task.assignee ?? undefined,
          level: 1,
          target: change.escalation?.target ?? task.escalationTarget ?? route.level1,
          secondLevelTarget: change.escalation?.level2 ?? task.secondLevelTarget ?? route.level2,
          ageMinutes: change.sla?.ageMinutes ?? 0,
          targetMinutes: change.sla?.targetMinutes ?? 60,
          dueAt: change.sla?.dueAt ?? undefined,
          link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
        }, nowMs)
        queued += enqueued.enqueued.length
      }
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: 'sla_breached',
        status: task.status,
        trigger: task.lastRegression?.trigger,
        atMs: nowMs,
      }, task)
    } else if (change.action === 'escalated_level2') {
      escalatedLevel2 += 1
      await stores.events.record({
        name: 'observability.sla.escalated',
        ownerId: task.ownerTokenId,
        ts: new Date(nowMs).toISOString(),
        data: {
          taskId: task.id,
          subject: task.subject,
          subjectType: task.subjectType,
          group: task.group,
          trigger: task.lastRegression?.trigger ?? null,
          level: 2,
          target: change.escalation?.target ?? task.secondLevelTarget ?? 'sla-lead',
          escalationTarget: change.escalation?.level1 ?? task.escalationTarget ?? 'oncall',
          secondLevelTarget: change.escalation?.level2 ?? task.secondLevelTarget ?? 'sla-lead',
          routedBy: change.escalation?.routedBy ?? 'fallback',
          ageMinutes: change.sla?.ageMinutes ?? 0,
          secondLevelMinutes: stores.config.slaSecondLevelMinutes,
          assignee: task.assignee,
          team: task.team,
          onCall: task.onCall,
          link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
        },
      }).catch(() => undefined)
      const routeResolution = resolveSlaRoute(task, stores.config.slaRoutes)
      const route = routeResolution.routeKey ? stores.config.slaRoutes[routeResolution.routeKey] : null
      if (routeResolution.routeKey && route && route.channels.length > 0) {
        const enqueued = await slaDelivery.enqueue(routeResolution.routeKey, route, 'escalated_level2', {
          event: 'escalated_level2',
          taskId: task.id,
          subject: task.subject,
          group: task.group,
          team: task.team ?? undefined,
          onCall: task.onCall ?? undefined,
          assignee: task.assignee ?? undefined,
          level: 2,
          target: change.escalation?.target ?? change.escalation?.level2 ?? task.secondLevelTarget ?? route.level2,
          secondLevelTarget: change.escalation?.level2 ?? task.secondLevelTarget ?? route.level2,
          ageMinutes: change.sla?.ageMinutes ?? 0,
          targetMinutes: change.sla?.targetMinutes ?? 60,
          dueAt: change.sla?.dueAt ?? undefined,
          link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
        }, nowMs)
        queued += enqueued.enqueued.length
      }
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: 'escalated_level2',
        status: task.status,
        trigger: task.lastRegression?.trigger,
        atMs: nowMs,
      }, task)
    } else {
      reminded += 1
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: 'reminded',
        status: task.status,
        trigger: task.lastRegression?.trigger,
        atMs: nowMs,
      }, task)
    }
  }
  const digest = await maybeEmitSlaDigest(nowMs)
  const effectiveness = await maybeEmitEffectivenessAlert(nowMs)
  const osirisTasks = await syncOsirisTasks(nowMs)
  const osirisLoop = buildOsirisTaskLoop(await stores.observabilityTasks.list(), { nowMs, stallMs: stores.config.osirisStallMs })
  const osirisStalled = await maybeEmitOsirisStalled(osirisLoop, nowMs, stores.config.osirisStallMs, stores.config.osirisStallLevel2Ms)
  const processed = await slaDelivery.processQueue(nowMs, { limit: 10 })
  const processedDelivered = processed.filter((record) => record.outcome === 'delivered').length
  const queue = await slaDelivery.queueStatus(20)
  return {
    ok: true,
    generatedAt: new Date(nowMs).toISOString(),
    breached,
    reminded,
    escalatedLevel2,
    deliveries: processedDelivered + digest.deliveries,
    queued: queued + digest.queued,
    queue: {
      counts: queue.counts,
      limits: queue.limits,
      metrics: queue.metrics,
      deadLetterAging: queue.deadLetterAging,
      history: queue.history.slice(0, 10),
      oldestQueuedAt: queue.queued[0]?.createdAt ?? null,
      deadLetters: queue.deadLetters.slice(0, 10),
    },
    osirisTasks,
    osirisStalled,
    digestEmitted: digest.emitted,
    digest: digest.digest,
    effectivenessAlert: {
      emitted: effectiveness.emitted,
      active: effectiveness.alert?.active ?? false,
      reason: effectiveness.alert?.reason ?? null,
      dropPct: effectiveness.alert?.dropPct ?? 0,
    },
    changes: changes.map((change) => ({
      action: change.action,
      taskId: change.task.id,
      subject: change.task.subject,
      regressedAt: change.sla?.regressedAt ?? null,
      dueAt: change.sla?.dueAt ?? null,
      ageMinutes: change.sla?.ageMinutes ?? 0,
      state: change.sla?.state ?? null,
      assignee: change.task.assignee,
      team: change.task.team,
      onCall: change.task.onCall,
      escalationLevel: change.task.escalationLevel,
      escalationTarget: change.escalation?.target ?? change.task.escalationTarget,
      secondLevelTarget: change.escalation?.level2 ?? change.task.secondLevelTarget,
      routedBy: change.escalation?.routedBy ?? null,
    })),
  }
}

let slaWatchRunning = false

// R530: backpressure for the long-running SLA watch. A second manual or
// timer call while a watch is still running gets SLA_WATCH_BUSY (HTTP 409)
// instead of stacking delivery, digest and task-sync work in parallel.
async function evaluateTaskSlaWatch(nowMs = Date.now()): Promise<Record<string, unknown>> {
  if (slaWatchRunning) {
    return { ok: false, busy: true, code: 'SLA_WATCH_BUSY', generatedAt: new Date(nowMs).toISOString() }
  }
  slaWatchRunning = true
  try {
    return await evaluateTaskSlaWatchUnlocked(nowMs)
  } finally {
    slaWatchRunning = false
  }
}

  return { syncOsirisTasks, evaluateTaskSlaWatchUnlocked, evaluateTaskSlaWatch }
}
