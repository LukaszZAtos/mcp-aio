// R574: task and observability helper functions moved out of server-core.ts.
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import {
  buildFeedbackReadModel,
  buildToolRecommendations,
  parseRecommendationCursor,
  recommendationCursorMatchesContext,
  RECOMMENDATION_KINDS,
  type ToolObservabilityCsvEffectRow,
  type ToolSchemaInfo,
} from '../../agent-env-mcp-server/src/lib/tool-learning.js'
import { buildToolObservability, toolGroupFor, type ToolObservabilityRow } from '../../agent-env-mcp-server/src/lib/tool-observability.js'
import { EFFECT_STATUSES } from '../../agent-env-mcp-server/src/lib/observability-effect.js'
import { emitOtelObservabilityEvent, otelConfigFrom, type OtelObservabilityEventInput } from '../../agent-env-mcp-server/src/lib/otel.js'
import { readSurfacePin } from '../../agent-env-mcp-server/src/lib/surface-pin.js'
import { consoleRoot } from '../../agent-env-mcp-server/src/lib/asset-paths.js'
import { REGRESSION_TRIGGERS, buildTaskRegression, buildTaskTrend, buildTaskVerification, taskQueueSla, type TaskTrend } from '../../agent-env-mcp-server/src/lib/task-trend.js'
import { TOOL_GROUPS } from '../../agent-env-mcp-server/src/tools/env.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type { ObservabilityTask, TaskRegressionInput, TaskSurfacePin } from '../../agent-env-mcp-server/src/store/observability-tasks.js'

export interface R569Deps {
  stores: UnifiedStores
  ownerAccessFor: (req: import('express').Request) => { ownerId: string | null; operator: boolean }
}

export function createTaskObservabilityHelpers(deps: R569Deps) {
  const { stores, ownerAccessFor } = deps

// R519/R520: catalogue schema sizes for recommendations come from the
// committed tools/list snapshot; when it is absent the registry group table
// still gives the 397 tool names so never-used still works.
let toolSchemaCatalogCache: ToolSchemaInfo[] | null = null
function getToolSchemaCatalog(): ToolSchemaInfo[] {
  if (toolSchemaCatalogCache) return toolSchemaCatalogCache
  const byTool = new Map<string, ToolSchemaInfo>()
  try {
    const snapshot = JSON.parse(
      readFileSync(join(consoleRoot(), 'docs', 'proof-agent-ux', 'tools-snapshot.json'), 'utf8'),
    ) as { profiles?: { full?: { tools?: Array<{ name?: unknown; inputSchema?: unknown }> } } }
    const tools = snapshot.profiles?.full?.tools
    if (Array.isArray(tools)) {
      for (const item of tools) {
        const tool = typeof item.name === 'string' ? item.name.trim() : ''
        if (!tool || byTool.has(tool)) continue
        const schemaBytes = Buffer.byteLength(JSON.stringify(item.inputSchema ?? {}), 'utf8')
        byTool.set(tool, { tool, group: toolGroupFor(tool), schemaBytes })
      }
    }
  } catch {
    // Fall back to the registry group table below.
  }
  if (byTool.size === 0) {
    for (const entry of TOOL_GROUPS) {
      for (const tool of entry.tools) {
        if (!byTool.has(tool)) byTool.set(tool, { tool, group: entry.group, schemaBytes: 0 })
      }
    }
  }
  toolSchemaCatalogCache = [...byTool.values()]
  return toolSchemaCatalogCache
}

function parseAfterMinutes(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return undefined
  return Math.max(1, Math.min(1440, Math.round(parsed)))
}

function taskAgeMinutes(task: ObservabilityTask, nowMs = Date.now()): number {
  const created = Date.parse(task.createdAt)
  if (!Number.isFinite(created)) return 0
  return Math.max(0, Math.round((nowMs - created) / 60_000))
}

function withTaskAge(task: ObservabilityTask, nowMs = Date.now()): ObservabilityTask & { ageMinutes: number } {
  return { ...task, ageMinutes: taskAgeMinutes(task, nowMs) }
}

const observabilityOtel = otelConfigFrom(stores.config)
let surfacePinCache: { pin: TaskSurfacePin; readAtMs: number } | null = null

async function currentTaskSurfacePin(nowMs = Date.now()): Promise<TaskSurfacePin | null> {
  if (surfacePinCache && nowMs - surfacePinCache.readAtMs < 60_000) return surfacePinCache.pin
  const pin = await readSurfacePin(join(consoleRoot(), 'surface-pin.json'))
  if (!pin) return null
  const snapshot: TaskSurfacePin = {
    toolDescriptionsDigest: pin.toolDescriptionsDigest,
    skillsDigest: pin.skillsDigest,
    toolCount: pin.toolCount,
    skillCount: pin.skillCount,
    capturedAt: new Date(nowMs).toISOString(),
  }
  surfacePinCache = { pin: snapshot, readAtMs: nowMs }
  return snapshot
}

function ownerLabelForTask(task: ObservabilityTask): string {
  return task.ownerTokenId ? `tok_${task.ownerTokenId.slice(0, 8)}` : 'operator'
}

function emitTaskOtel(input: Omit<OtelObservabilityEventInput, 'taskId' | 'ownerLabel'>, task: ObservabilityTask): void {
  if (!observabilityOtel) return
  void emitOtelObservabilityEvent(
    { ...input, taskId: task.id, ownerLabel: ownerLabelForTask(task), atMs: input.atMs ?? Date.now() },
    observabilityOtel,
  ).catch(() => undefined)
}

async function recordRegressionEvent(
  task: ObservabilityTask,
  regression: TaskRegressionInput,
  nowMs: number,
): Promise<void> {
  await stores.events.record({
    name: 'observability.regression.opened',
    ownerId: task.ownerTokenId,
    ts: new Date(nowMs).toISOString(),
    data: {
      taskId: task.id,
      subject: task.subject,
      trigger: regression.trigger,
      triggers: regression.triggers.join(','),
      windowLabel: regression.windowLabel,
      calls: regression.calls,
      errors: regression.errors,
      surfaceDigest: regression.surfacePin?.toolDescriptionsDigest ?? null,
      surfaceChanged: regression.surfaceChangedSinceAccept,
      measurementId: regression.measurementId,
      link: regression.link,
    },
  }).catch(() => undefined)
  emitTaskOtel({
    name: 'mcp.observability.regression',
    action: 'opened',
    status: 'open',
    trigger: regression.trigger,
    windowLabel: regression.windowLabel ?? undefined,
    surfaceDigest: regression.surfacePin?.toolDescriptionsDigest,
    surfaceChanged: regression.surfaceChangedSinceAccept ?? undefined,
    calls: regression.calls,
    errors: regression.errors,
    atMs: nowMs,
  }, task)
}
function queueSummaryRows(tasks: readonly ObservabilityTask[], nowMs: number): Record<string, number> {
  const open = tasks.filter((task) => task.status === 'open')
  const regressed = open.filter((task) => task.regressed)
  const slas = regressed.map((task) => taskQueueSla(task, nowMs)).filter((sla): sla is NonNullable<typeof sla> => sla !== null)
  return {
    open: open.length,
    openRegressions: regressed.length,
    unassigned: regressed.filter((task) => !task.assignee).length,
    teamAssigned: regressed.filter((task) => Boolean(task.team)).length,
    onCallAssigned: regressed.filter((task) => Boolean(task.onCall)).length,
    escalated: regressed.filter((task) => Boolean(task.slaBreachedAt)).length,
    acknowledged: regressed.filter((task) => task.acknowledged).length,
    snoozed: slas.filter((sla) => sla.snoozeActive).length,
    slaOk: slas.filter((sla) => sla.state === 'ok').length,
    slaAtRisk: slas.filter((sla) => sla.state === 'at_risk').length,
    slaBreached: slas.filter((sla) => sla.state === 'breached').length,
  }
}

async function evaluateTaskRegressions(
  access: ReturnType<typeof ownerAccessFor>,
  tasks: readonly ObservabilityTask[],
  events: Awaited<ReturnType<typeof stores.traces.read>>,
  reports: Awaited<ReturnType<typeof stores.observabilityFeedback.list>>,
  nowMs: number,
  trendCache?: Map<string, TaskTrend | null>,
): Promise<ObservabilityTask[]> {
  const observed = tasks.filter(
    (task) => (task.status === 'resolved' || task.status === 'verified') && task.evidence && task.resolvedAt,
  )
  if (observed.length === 0) return [...tasks]
  let changed = false
  const surfacePin = await currentTaskSurfacePin(nowMs)
  for (const task of observed) {
    let trend: TaskTrend | null
    if (trendCache?.has(task.id)) trend = trendCache.get(task.id) ?? null
    else {
      trend = buildTaskTrend(task, events, reports, { nowMs })
      trendCache?.set(task.id, trend)
    }
    const regression = buildTaskRegression(task, trend, nowMs)
    if (regression) {
      regression.surfacePin = surfacePin
      regression.surfaceChangedSinceAccept = surfacePin && task.acceptedSurfacePin
        ? surfacePin.toolDescriptionsDigest !== task.acceptedSurfacePin.toolDescriptionsDigest
        : null
      const result = await stores.observabilityTasks.reopenResolved(task.id, regression, nowMs)
      if (result.ok) {
        changed = true
        await recordRegressionEvent(result.task, regression, nowMs)
      }
      continue
    }
    if (task.status !== 'resolved') continue
    const verification = buildTaskVerification(task, trend, nowMs)
    if (!verification) continue
    const result = await stores.observabilityTasks.verifyResolved(task.id, verification, nowMs)
    if (result.ok) {
      changed = true
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: 'verified',
        status: 'verified',
        verdict: trend?.verdict,
        effectStatus: trend?.verdict,
        windowLabel: '4x',
        calls: verification.calls,
        errors: verification.errors,
        atMs: nowMs,
      }, result.task)
    }
  }
  return changed ? await stores.observabilityTasks.list(access) : [...tasks]
}

async function listTasksWithTrends(
  access: ReturnType<typeof ownerAccessFor>,
  nowMs: number,
  supplied?: {
    events?: Awaited<ReturnType<typeof stores.traces.read>>
    reports?: Awaited<ReturnType<typeof stores.observabilityFeedback.list>>
  },
): Promise<{ tasks: ObservabilityTask[]; trendByTask: Map<string, TaskTrend | null> }> {
  let tasks = await stores.observabilityTasks.list(access)
  const needsTrend = tasks.some((task) => task.evidence && task.resolvedAt)
  const trendByTask = new Map<string, TaskTrend | null>()
  if (!needsTrend) return { tasks, trendByTask }
  const events = supplied?.events ?? (await stores.traces.read({ limit: 5000, access }))
  const reports = supplied?.reports ?? (await stores.observabilityFeedback.list(access))
  tasks = await evaluateTaskRegressions(access, tasks, events, reports, nowMs, trendByTask)
  for (const task of tasks) {
    if (!task.evidence || !task.resolvedAt || trendByTask.has(task.id)) continue
    trendByTask.set(task.id, buildTaskTrend(task, events, reports, { nowMs }))
  }
  return { tasks, trendByTask }
}

function taskTrendRows(
  tasks: readonly ObservabilityTask[],
  trendByTask: Map<string, TaskTrend | null>,
): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = []
  for (const task of tasks) {
    const trend = trendByTask.get(task.id)
    if (!trend) continue
    rows.push({
      taskId: task.id,
      recommendationId: task.recommendationId,
      kind: task.kind,
      severity: task.severity,
      subjectType: task.subjectType,
      subject: task.subject,
      group: task.group,
      status: task.status,
      regressed: task.regressed,
      regressionCount: task.regressionCount,
      regressedFrom: task.regressedFrom,
      verified: task.verified,
      verifiedAt: task.verifiedAt,
      lastVerification: task.lastVerification,
      evidenceAt: task.evidence?.recordedAt ?? task.resolvedAt,
      trend,
    })
  }
  return rows
}

function taskRegressionRows(tasks: readonly ObservabilityTask[]): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = []
  for (const task of tasks) {
    for (const regression of task.regressions) {
      rows.push({
        taskId: task.id,
        recommendationId: task.recommendationId,
        kind: task.kind,
        subject: task.subject,
        group: task.group,
        status: task.status,
        ...regression,
      })
    }
  }
  return rows
}

function taskSummaryRows(tasks: readonly ObservabilityTask[]): Array<{ status: string; count: number }> {
  return ['open', 'accepted', 'resolved', 'verified', 'dismissed'].map((status) => ({
    status,
    count: tasks.filter((task) => task.status === status).length,
  }))
}

function taskVerifiedRows(tasks: readonly ObservabilityTask[]): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = []
  for (const task of tasks) {
    if (!task.verified && task.status !== 'verified') continue
    const verification = task.lastVerification
    rows.push({
      taskId: task.id,
      recommendationId: task.recommendationId,
      kind: task.kind,
      subjectType: task.subjectType,
      subject: task.subject,
      group: task.group,
      status: task.status,
      verified: true,
      verifiedAt: task.verifiedAt ?? verification?.at ?? null,
      measurementId: verification?.measurementId ?? task.verifyMeasurementId ?? null,
      link: verification?.link ?? null,
      windowLabel: verification?.windowLabel ?? '4x',
      calls: verification?.calls ?? 0,
      errors: verification?.errors ?? 0,
      baselineCalls: verification?.baselineCalls ?? 0,
      baselineErrors: verification?.baselineErrors ?? 0,
      baselineErrorRate: verification?.baselineErrorRate ?? 0,
      errorRate: verification?.errorRate ?? 0,
      reductionPct: verification?.reductionPct ?? null,
      verification,
    })
  }
  return rows
}

function taskRegressionSummary(tasks: readonly ObservabilityTask[], nowMs: number): Record<string, unknown> {
  const openTasks = tasks.filter((task) => task.status === 'open' && task.regressed && task.lastRegression)
  const rows = openTasks.map((task) => {
    const regression = task.lastRegression!
    const calls = regression.calls
    const errors = regression.errors
    return {
      taskId: task.id,
      recommendationId: task.recommendationId,
      kind: task.kind,
      subjectType: task.subjectType,
      subject: task.subject,
      group: task.group,
      status: task.status,
      regressedAt: task.regressedAt ?? regression.at,
      fromStatus: regression.fromStatus ?? task.regressedFrom ?? 'resolved',
      reason: 'REGRESSED' as const,
      trigger: regression.trigger,
      triggers: regression.triggers,
      surfacePin: regression.surfacePin,
      surfaceChangedSinceAccept: regression.surfaceChangedSinceAccept,
      windowLabel: regression.windowLabel,
      windowStatus: regression.windowStatus,
      calls,
      errors,
      errorRate: calls > 0 ? Math.round((errors / calls) * 1000) / 1000 : 0,
      originalCount: regression.originalCount,
      patternErrors: regression.patternErrors,
      patternRecurrence: regression.patternRecurrence,
      p95Ms: regression.p95Ms,
      baselineP95Ms: regression.baselineP95Ms,
      p95Regression: regression.p95Regression,
      measurementId: regression.measurementId,
      link: regression.link,
      verifiedBefore: (regression.fromStatus ?? task.regressedFrom) === 'verified',
    }
  })
  const oldest = [...rows].sort((a, b) => {
    const aMs = Date.parse(a.regressedAt)
    const bMs = Date.parse(b.regressedAt)
    return (Number.isFinite(aMs) ? aMs : 0) - (Number.isFinite(bMs) ? bMs : 0) || a.taskId.localeCompare(b.taskId)
  })[0] ?? null
  const worst = [...rows].sort((a, b) =>
    b.errorRate - a.errorRate ||
    b.errors - a.errors ||
    Number(b.patternRecurrence) - Number(a.patternRecurrence) ||
    b.calls - a.calls ||
    a.taskId.localeCompare(b.taskId),
  )[0] ?? null
  const fromVerified = rows.filter((row) => row.verifiedBefore).length
  const triggerCounts: Record<string, number> = Object.fromEntries(REGRESSION_TRIGGERS.map((trigger) => [trigger, 0]))
  for (const row of rows) triggerCounts[row.trigger] = (triggerCounts[row.trigger] ?? 0) + 1
  return {
    open: rows.length,
    triggerCounts,
    verified: fromVerified,
    fromVerified,
    fromResolved: rows.length - fromVerified,
    verifiedTasks: tasks.filter((task) => task.verified).length,
    oldest,
    worst,
    generatedAt: new Date(nowMs).toISOString(),
  }
}

function collectObservabilityRows(
  events: Awaited<ReturnType<typeof stores.traces.read>>,
  options: {
    windowMinutes?: number
    afterMinutes?: number
    name?: string | null
    group?: string | null
    sort?: string | null
    order?: string | null
  },
): { report: ReturnType<typeof buildToolObservability>; rows: ToolObservabilityRow[] } {
  const rows: ToolObservabilityRow[] = []
  let report: ReturnType<typeof buildToolObservability> | null = null
  let offset = 0
  for (let page = 0; page < 50; page += 1) {
    const current = buildToolObservability(events, { ...options, limit: 100, offset })
    if (!report) report = current
    rows.push(...current.tools)
    if (!current.paging.hasMore || current.paging.nextOffset === null) break
    offset = current.paging.nextOffset
  }
  return {
    report: report ?? buildToolObservability(events, { ...options, limit: 100, offset: 0 }),
    rows,
  }
}

// R533/R535/R536: shared validation for recommendation filters, cursor and export.
const RECOMMENDATION_EXPORT_MAX_PAGE_SIZE = 1000
const RECOMMENDATION_CURSOR_CONTEXT_MESSAGE = 'Kursor rekomendacji nie pasuje do bieżących filtrów ani okna. Odśwież listę.'
function parseRecommendationFilterQuery(
  query: Record<string, unknown>,
  paging: { limit?: number; offset?: number } = {},
): {
  ok: boolean
  code?: string
  name: string | null
  group: string | null
  kind: string | null
  severity: string | null
  dataOnly: boolean
  expand: string | null
  after: string | null
  allowPageSizeChange: boolean
} {
  const name = typeof query.name === 'string' ? query.name : null
  const group = typeof query.group === 'string' ? query.group : null
  const kind = typeof query.kind === 'string' ? query.kind : null
  const afterRaw = typeof query.after === 'string' ? query.after.trim() : ''
  const base = { name, group, kind, severity: null as string | null, dataOnly: false, expand: null as string | null, after: null as string | null, allowPageSizeChange: false }
  if (kind && !(RECOMMENDATION_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, code: 'INVALID_RECOMMENDATION_KIND', ...base, kind }
  }
  const rawSeverity = typeof query.severity === 'string' ? query.severity.trim().toLowerCase() : ''
  if (rawSeverity && rawSeverity !== 'high' && rawSeverity !== 'medium' && rawSeverity !== 'low') {
    return { ok: false, code: 'INVALID_RECOMMENDATION_SEVERITY', ...base, severity: null }
  }
  const rawDataOnly = typeof query.dataOnly === 'string' ? query.dataOnly.trim().toLowerCase() : ''
  if (rawDataOnly && rawDataOnly !== '1' && rawDataOnly !== 'true' && rawDataOnly !== '0' && rawDataOnly !== 'false') {
    return { ok: false, code: 'INVALID_RECOMMENDATION_DATA_ONLY', ...base, severity: rawSeverity || null }
  }
  const dataOnly = rawDataOnly === '1' || rawDataOnly === 'true'
  const rawExpand = typeof query.expand === 'string' ? query.expand.trim() : ''
  if (rawExpand && rawExpand !== 'never_used') {
    return { ok: false, code: 'INVALID_RECOMMENDATION_EXPAND', ...base, severity: rawSeverity || null, dataOnly }
  }
  const rawAllowPageSizeChange = typeof query.allowPageSizeChange === 'string' ? query.allowPageSizeChange.trim().toLowerCase() : ''
  if (rawAllowPageSizeChange && rawAllowPageSizeChange !== '1' && rawAllowPageSizeChange !== 'true' && rawAllowPageSizeChange !== '0' && rawAllowPageSizeChange !== 'false') {
    return { ok: false, code: 'INVALID_RECOMMENDATION_ALLOW_PAGE_SIZE_CHANGE', ...base, severity: rawSeverity || null, dataOnly }
  }
  const allowPageSizeChange = rawAllowPageSizeChange === '1' || rawAllowPageSizeChange === 'true'
  let after: string | null = null
  if (afterRaw) {
    const parsed = parseRecommendationCursor(afterRaw)
    if (!parsed.ok) return { ok: false, code: 'INVALID_RECOMMENDATION_CURSOR', ...base, severity: rawSeverity || null, dataOnly }
    // R536/R537: filters and window are always bound; v3 also binds limit/offset
    // unless the caller explicitly opts into allowPageSizeChange.
    const contextOptions = {
      windowMinutes: typeof query.windowMinutes === 'string' ? Number(query.windowMinutes) : undefined,
      afterMinutes: parseAfterMinutes(query.afterMinutes),
      name,
      group,
      kind,
      severity: rawSeverity || null,
      dataOnly,
      expand: rawExpand || null,
      cursorLimit: paging.limit,
      cursorOffset: paging.offset,
    }
    if (!recommendationCursorMatchesContext(parsed.cursor, contextOptions, allowPageSizeChange)) {
      return { ok: false, code: 'INVALID_RECOMMENDATION_CURSOR_CONTEXT', ...base, severity: rawSeverity || null, dataOnly }
    }
    after = afterRaw
  }
  return { ok: true, name, group, kind, severity: rawSeverity || null, dataOnly, expand: rawExpand || null, after, allowPageSizeChange }
}

function collectRecommendationsForExport(
  events: Awaited<ReturnType<typeof stores.traces.read>>,
  reports: Awaited<ReturnType<typeof stores.observabilityFeedback.list>>,
  options: {
    nowMs?: number
    windowMinutes?: number
    afterMinutes?: number
    name?: string | null
    group?: string | null
    kind?: string | null
    dataOnly?: boolean
    severity?: string | null
    expand?: string | null
    tasks?: readonly ObservabilityTask[]
  },
): ReturnType<typeof buildToolRecommendations>['recommendations'] {
  const catalog = getToolSchemaCatalog()
  const all: ReturnType<typeof buildToolRecommendations>['recommendations'] = []
  let offset = 0
  while (true) {
    const current = buildToolRecommendations(events, catalog, {
      ...options,
      expand: options.expand ?? undefined,
      limit: 100,
      offset,
      reports,
      osirisCostPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
    })
    all.push(...current.recommendations)
    if (!current.paging.hasMore || current.paging.nextOffset === null) break
    if (current.paging.nextOffset <= offset) break
    offset = current.paging.nextOffset
  }
  return all
}

function findRecommendationById(
  id: string,
  events: Awaited<ReturnType<typeof stores.traces.read>>,
  reports: Awaited<ReturnType<typeof stores.observabilityFeedback.list>>,
  options: {
    windowMinutes?: number
    afterMinutes?: number
    nowMs?: number
    tasks?: readonly ObservabilityTask[]
  } = {},
): ReturnType<typeof buildToolRecommendations>['recommendations'][number] | null {
  const catalog = getToolSchemaCatalog()
  let offset = 0
  while (true) {
    const current = buildToolRecommendations(events, catalog, {
      ...options,
      expand: 'never_used',
      limit: 100,
      offset,
      reports,
      osirisCostPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
    })
    const found = current.recommendations.find((recommendation) => recommendation.id === id)
    if (found) return found
    if (!current.paging.hasMore || current.paging.nextOffset === null) break
    if (current.paging.nextOffset <= offset) break
    offset = current.paging.nextOffset
  }
  return null
}

function buildEffectsExport(
  recommendations: ReturnType<typeof buildToolRecommendations>['recommendations'],
  feedbackInsights: ReturnType<typeof buildFeedbackReadModel> | null,
  toolRows: readonly ToolObservabilityRow[],
  windowMinutes: number,
  afterMinutes: number,
): {
  window: { windowMinutes: number; afterMinutes: number }
  summary: { total: number; byStatus: Record<string, number> }
  recommendations: Array<Record<string, unknown>>
  patterns: Array<Record<string, unknown>>
  tools: Array<Record<string, unknown>>
  csv: ToolObservabilityCsvEffectRow[]
} {
  const byStatus: Record<string, number> = Object.fromEntries(EFFECT_STATUSES.map((status) => [status, 0]))
  const csv: ToolObservabilityCsvEffectRow[] = []
  const recommendationRows: Array<Record<string, unknown>> = []
  const patternRows: Array<Record<string, unknown>> = []
  const toolEffectRows: Array<Record<string, unknown>> = []
  for (const recommendation of recommendations) {
    byStatus[recommendation.effect.status] = (byStatus[recommendation.effect.status] ?? 0) + 1
    recommendationRows.push({
      id: recommendation.id,
      kind: recommendation.kind,
      severity: recommendation.severity,
      subjectType: recommendation.subjectType,
      subject: recommendation.subject,
      group: recommendation.group,
      status: recommendation.effect.status,
      baselineAt: recommendation.effect.baselineAt,
      before: recommendation.effect.before,
      after: recommendation.effect.after,
      effect: recommendation.effect,
    })
    csv.push({
      id: recommendation.id,
      scope: 'recommendation',
      kind: recommendation.kind,
      subject: recommendation.subject,
      status: recommendation.effect.status,
      baselineAt: recommendation.effect.baselineAt,
      windowMinutes: recommendation.effect.windowMinutes,
      afterMinutes: recommendation.effect.afterMinutes,
      beforeCalls: recommendation.effect.before.calls,
      beforeErrors: recommendation.effect.before.errors,
      beforeErrorRate: recommendation.effect.before.errorRate,
      beforeP95Ms: recommendation.effect.before.p95Ms,
      afterCalls: recommendation.effect.after.calls,
      afterErrors: recommendation.effect.after.errors,
      afterErrorRate: recommendation.effect.after.errorRate,
      afterP95Ms: recommendation.effect.after.p95Ms,
    })
  }
  for (const pattern of feedbackInsights?.errorPatterns ?? []) {
    byStatus[pattern.effect.status] = (byStatus[pattern.effect.status] ?? 0) + 1
    patternRows.push({
      tool: pattern.tool,
      message: pattern.message,
      count: pattern.count,
      status: pattern.effect.status,
      baselineAt: pattern.effect.baselineAt,
      before: pattern.effect.before,
      after: pattern.effect.after,
      effect: pattern.effect,
    })
    csv.push({
      id: `feedback_error_pattern:${pattern.tool}:${pattern.message}`.slice(0, 180),
      scope: 'pattern',
      kind: 'feedback_error_pattern',
      subject: pattern.tool,
      status: pattern.effect.status,
      baselineAt: pattern.effect.baselineAt,
      windowMinutes: pattern.effect.windowMinutes,
      afterMinutes: pattern.effect.afterMinutes,
      beforeCalls: pattern.effect.before.calls,
      beforeErrors: pattern.effect.before.errors,
      beforeErrorRate: pattern.effect.before.errorRate,
      beforeP95Ms: pattern.effect.before.p95Ms,
      afterCalls: pattern.effect.after.calls,
      afterErrors: pattern.effect.after.errors,
      afterErrorRate: pattern.effect.after.errorRate,
      afterP95Ms: pattern.effect.after.p95Ms,
    })
  }
  for (const row of toolRows) {
    byStatus[row.effect.status] = (byStatus[row.effect.status] ?? 0) + 1
    toolEffectRows.push({
      tool: row.tool,
      group: row.group,
      status: row.effect.status,
      baselineAt: row.effect.baselineAt,
      before: row.effect.before,
      after: row.effect.after,
      effect: row.effect,
    })
    csv.push({
      id: `tool:${row.tool}`,
      scope: 'tool',
      kind: 'tool',
      subject: row.tool,
      status: row.effect.status,
      baselineAt: row.effect.baselineAt,
      windowMinutes: row.effect.windowMinutes,
      afterMinutes: row.effect.afterMinutes,
      beforeCalls: row.effect.before.calls,
      beforeErrors: row.effect.before.errors,
      beforeErrorRate: row.effect.before.errorRate,
      beforeP95Ms: row.effect.before.p95Ms,
      afterCalls: row.effect.after.calls,
      afterErrors: row.effect.after.errors,
      afterErrorRate: row.effect.after.errorRate,
      afterP95Ms: row.effect.after.p95Ms,
    })
  }
  return {
    window: { windowMinutes, afterMinutes },
    summary: { total: recommendations.length + (feedbackInsights?.errorPatterns.length ?? 0) + toolRows.length, byStatus },
    recommendations: recommendationRows,
    patterns: patternRows,
    tools: toolEffectRows,
    csv,
  }
}

  return { getToolSchemaCatalog, parseAfterMinutes, taskAgeMinutes, withTaskAge, currentTaskSurfacePin, ownerLabelForTask, emitTaskOtel, recordRegressionEvent, queueSummaryRows, evaluateTaskRegressions, listTasksWithTrends, taskTrendRows, taskRegressionRows, taskSummaryRows, taskVerifiedRows, taskRegressionSummary, collectObservabilityRows, parseRecommendationFilterQuery, collectRecommendationsForExport, findRecommendationById, buildEffectsExport, observabilityOtel, RECOMMENDATION_EXPORT_MAX_PAGE_SIZE, RECOMMENDATION_CURSOR_CONTEXT_MESSAGE }
}
