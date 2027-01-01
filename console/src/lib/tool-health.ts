import type { CatalogKey } from './i18n'

/*
  R609: shared read model for the per-tool observability table.

  The data comes from GET /api/observability/tools (buildToolObservability in
  console/agent-env-mcp-server/src/lib/tool-observability.ts). The Quality panel
  and the Call health view both parse the same envelope and build the same
  query string here, so a change in the API shape has one place to update.
*/

export type ToolHealthSeverity = 'high' | 'medium' | 'low'

export interface ToolHealthAlert {
  id: string
  kind: string
  severity: ToolHealthSeverity
  subject: string
  summary: string
}

export interface ToolHealthTrend {
  previousCalls: number
  callsDeltaPct: number | null
  errorRateDeltaPts: number | null
  p95DeltaPct: number | null
  avgPayloadDeltaPct: number | null
}

export interface ToolHealthRow {
  tool: string
  group: string
  calls: number
  errors: number
  errorRate: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  avgPayloadBytes: number
  maxPayloadBytes: number
  lastCallAt: string
  trend: ToolHealthTrend
  alerts: ToolHealthAlert[]
}

export interface ToolHealthPaging {
  limit: number
  offset: number
  total: number
  returned: number
  hasMore: boolean
  nextOffset: number | null
}

export interface ToolHealthReport {
  windowMinutes: number
  paging: ToolHealthPaging
  facets: { groups: string[] }
  alerts: ToolHealthAlert[]
  tools: ToolHealthRow[]
}

export interface ToolHealthFilters {
  name?: string
  group?: string
  sort?: string
  order?: 'asc' | 'desc'
  offset?: number
}

export const TOOL_HEALTH_WINDOW_MINUTES = 60
export const TOOL_HEALTH_LIMIT = 10

export const TOOL_HEALTH_SORTS: Array<{ value: string; labelKey: CatalogKey }> = [
  { value: 'p95Ms', labelKey: 'toolObs.sort.p95Ms' },
  { value: 'calls', labelKey: 'toolObs.sort.calls' },
  { value: 'errors', labelKey: 'toolObs.sort.errors' },
  { value: 'errorRate', labelKey: 'toolObs.sort.errorRate' },
  { value: 'avgPayloadBytes', labelKey: 'toolObs.sort.avgPayloadBytes' },
  { value: 'lastCallAt', labelKey: 'toolObs.sort.lastCallAt' },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function numOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function numOrNullOr(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function parseToolAlert(value: unknown): ToolHealthAlert | null {
  if (!isRecord(value)) return null
  const subject = strOrNull(value.subject)
  const summary = strOrNull(value.summary)
  const severity = value.severity === 'high' || value.severity === 'medium' || value.severity === 'low'
    ? value.severity
    : 'low'
  if (!subject || !summary) return null
  return {
    id: strOrNull(value.id) ?? `${severity}:${subject}`,
    kind: strOrNull(value.kind) ?? 'anomaly',
    severity,
    subject,
    summary,
  }
}

export function parseToolHealth(raw: unknown): ToolHealthReport {
  const root = isRecord(raw) ? raw : {}
  const windowRec = isRecord(root.window) ? root.window : {}
  const pagingRec = isRecord(root.paging) ? root.paging : {}
  const facetsRec = isRecord(root.facets) ? root.facets : {}
  const alerts = Array.isArray(root.alerts)
    ? (root.alerts.map(parseToolAlert).filter((item) => item !== null) as ToolHealthAlert[])
    : []
  const tools: ToolHealthRow[] = []
  if (Array.isArray(root.tools)) {
    for (const item of root.tools) {
      if (!isRecord(item)) continue
      const tool = strOrNull(item.tool)
      if (!tool) continue
      const trendRec = isRecord(item.trend) ? item.trend : {}
      const rowAlerts = Array.isArray(item.alerts)
        ? (item.alerts.map(parseToolAlert).filter((alert) => alert !== null) as ToolHealthAlert[])
        : []
      tools.push({
        tool,
        group: strOrNull(item.group) ?? 'other',
        calls: numOrZero(item.calls),
        errors: numOrZero(item.errors),
        errorRate: numOrZero(item.errorRate),
        p50Ms: numOrZero(item.p50Ms),
        p95Ms: numOrZero(item.p95Ms),
        p99Ms: numOrZero(item.p99Ms),
        avgPayloadBytes: numOrZero(item.avgPayloadBytes),
        maxPayloadBytes: numOrZero(item.maxPayloadBytes),
        lastCallAt: strOrNull(item.lastCallAt) ?? '',
        trend: {
          previousCalls: numOrZero(trendRec.previousCalls),
          callsDeltaPct: numOrNullOr(trendRec.callsDeltaPct),
          errorRateDeltaPts: numOrNullOr(trendRec.errorRateDeltaPts),
          p95DeltaPct: numOrNullOr(trendRec.p95DeltaPct),
          avgPayloadDeltaPct: numOrNullOr(trendRec.avgPayloadDeltaPct),
        },
        alerts: rowAlerts,
      })
    }
  }
  return {
    windowMinutes: numOrZero(windowRec.minutes) || TOOL_HEALTH_WINDOW_MINUTES,
    paging: {
      limit: numOrZero(pagingRec.limit) || TOOL_HEALTH_LIMIT,
      offset: numOrZero(pagingRec.offset),
      total: numOrZero(pagingRec.total),
      returned: numOrZero(pagingRec.returned),
      hasMore: pagingRec.hasMore === true,
      nextOffset: numOrNullOr(pagingRec.nextOffset),
    },
    facets: {
      groups: Array.isArray(facetsRec.groups)
        ? facetsRec.groups.filter((group): group is string => typeof group === 'string')
        : [],
    },
    alerts,
    tools,
  }
}

export function toolHealthRequest(
  filters: ToolHealthFilters,
  limit: number = TOOL_HEALTH_LIMIT,
  windowMinutes: number = TOOL_HEALTH_WINDOW_MINUTES,
): string {
  const params = new URLSearchParams({
    windowMinutes: String(windowMinutes),
    limit: String(limit),
    offset: String(filters.offset ?? 0),
    sort: filters.sort ?? 'p95Ms',
    order: filters.order ?? 'desc',
  })
  const name = filters.name?.trim()
  if (name) params.set('name', name)
  if (filters.group) params.set('group', filters.group)
  return `/api/observability/tools?${params.toString()}`
}
