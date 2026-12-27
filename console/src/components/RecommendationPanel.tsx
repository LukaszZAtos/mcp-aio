import { useCallback, useEffect, useRef, useState } from 'react'
import { __t, formatNumber, type CatalogKey } from '../lib/i18n'
import { ApiRequestError, apiRequest } from '../lib/api'
import { ListState, safeErrorMessage } from './ListState'

type Severity = 'high' | 'medium' | 'low'
type EffectStatus = 'IMPROVED' | 'UNCHANGED' | 'WORSE' | 'INSUFFICIENT_DATA'

interface EffectWindowStats { calls: number; errors: number; errorRate: number; p95Ms: number; latencySamples: number }
interface EffectMeasurement {
  status: EffectStatus
  baselineAt: string | null
  windowMinutes: number
  afterMinutes: number
  before: EffectWindowStats
  after: EffectWindowStats
}
interface RecommendationRow {
  id: string
  kind: string
  severity: Severity
  subjectType: string
  subject: string
  group: string
  reason: string
  numbers: Record<string, number | string | null>
  action: string
  impact: number
  rank: number
  effect: EffectMeasurement
}
interface GroupSummary {
  rank: number
  group: string
  total: number
  high: number
  medium: number
  low: number
  impact: number
  calls: number
}
interface RecommendationData {
  windowMinutes: number
  paging: { limit: number; offset: number; total: number; returned: number; hasMore: boolean; nextOffset: number | null }
  summary: {
    total: number
    high: number
    medium: number
    low: number
    neverUsed: { count: number; groups: Record<string, number>; tools?: string[] }
    groups: GroupSummary[]
  }
  recommendations: RecommendationRow[]
}
interface Filters {
  kind: string
  severity: string
  group: string
  dataOnly: boolean
  expandNeverUsed: boolean
  offset: number
}

const REC_LIMIT = 5

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}
function numOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
function parseEffect(value: unknown): EffectMeasurement {
  const root = isRecord(value) ? value : {}
  const before = isRecord(root.before) ? root.before : {}
  const after = isRecord(root.after) ? root.after : {}
  const status: EffectStatus =
    root.status === 'IMPROVED' || root.status === 'UNCHANGED' || root.status === 'WORSE' || root.status === 'INSUFFICIENT_DATA'
      ? root.status : 'INSUFFICIENT_DATA'
  const stats = (source: Record<string, unknown>): EffectWindowStats => ({
    calls: numOrZero(source.calls), errors: numOrZero(source.errors), errorRate: numOrZero(source.errorRate),
    p95Ms: numOrZero(source.p95Ms), latencySamples: numOrZero(source.latencySamples),
  })
  return {
    status, baselineAt: strOrNull(root.baselineAt), windowMinutes: numOrZero(root.windowMinutes) || 60,
    afterMinutes: numOrZero(root.afterMinutes) || 60, before: stats(before), after: stats(after),
  }
}
function parseRecommendations(raw: unknown): RecommendationData {
  const root = isRecord(raw) ? raw : {}
  const windowRec = isRecord(root.window) ? root.window : {}
  const pagingRec = isRecord(root.paging) ? root.paging : {}
  const summaryRec = isRecord(root.summary) ? root.summary : {}
  const neverRec = isRecord(summaryRec.neverUsed) ? summaryRec.neverUsed : {}
  const neverGroups: Record<string, number> = {}
  if (isRecord(neverRec.groups)) {
    for (const [key, value] of Object.entries(neverRec.groups)) if (typeof value === 'number') neverGroups[key] = value
  }
  const groups: GroupSummary[] = []
  if (Array.isArray(summaryRec.groups)) {
    for (const item of summaryRec.groups) {
      if (!isRecord(item) || typeof item.group !== 'string') continue
      groups.push({
        rank: numOrZero(item.rank), group: item.group, total: numOrZero(item.total), high: numOrZero(item.high),
        medium: numOrZero(item.medium), low: numOrZero(item.low), impact: numOrZero(item.impact), calls: numOrZero(item.calls),
      })
    }
  }
  const recommendations: RecommendationRow[] = []
  if (Array.isArray(root.recommendations)) {
    for (const item of root.recommendations) {
      if (!isRecord(item)) continue
      const kind = strOrNull(item.kind)
      const subject = strOrNull(item.subject)
      if (!kind || !subject) continue
      const severity = item.severity === 'high' || item.severity === 'medium' || item.severity === 'low' ? item.severity : 'low'
      const numbersRec = isRecord(item.numbers) ? item.numbers : {}
      const numbers: Record<string, number | string | null> = {}
      for (const [key, value] of Object.entries(numbersRec)) {
        if (typeof value === 'number' || typeof value === 'string' || value === null) numbers[key] = value
      }
      recommendations.push({
        id: strOrNull(item.id) ?? `${kind}:${subject}`, kind, severity,
        subjectType: strOrNull(item.subjectType) ?? 'tool', subject, group: strOrNull(item.group) ?? 'other',
        reason: strOrNull(item.reason) ?? '', numbers, action: strOrNull(item.action) ?? '',
        impact: numOrZero(item.impact), rank: numOrZero(item.rank), effect: parseEffect(item.effect),
      })
    }
  }
  const groupsMeta = Object.fromEntries(Object.entries(neverGroups).sort(([a], [b]) => a.localeCompare(b)))
  return {
    windowMinutes: numOrZero(windowRec.minutes) || 60,
    paging: {
      limit: numOrZero(pagingRec.limit) || 5, offset: numOrZero(pagingRec.offset), total: numOrZero(pagingRec.total),
      returned: numOrZero(pagingRec.returned), hasMore: pagingRec.hasMore === true,
      nextOffset: typeof pagingRec.nextOffset === 'number' ? pagingRec.nextOffset : null,
    },
    summary: {
      total: numOrZero(summaryRec.total), high: numOrZero(summaryRec.high), medium: numOrZero(summaryRec.medium),
      low: numOrZero(summaryRec.low),
      neverUsed: {
        count: numOrZero(neverRec.count), groups: groupsMeta,
        ...(Array.isArray(neverRec.tools) ? { tools: neverRec.tools.filter((tool): tool is string => typeof tool === 'string') } : {}),
      },
      groups,
    },
    recommendations,
  }
}

const ALERT_BOX: Record<Severity, string> = {
  high: 'border-danger/70 bg-danger/20 text-danger',
  medium: 'border-warn/60 bg-warn/20 text-warn',
  low: 'border-ph-faint bg-ph/10 text-ph',
}
const ALERT_LABEL: Record<Severity, CatalogKey> = {
  high: 'toolObs.alert.high', medium: 'toolObs.alert.medium', low: 'toolObs.alert.low',
}
const REC_KINDS: Array<{ value: string; labelKey: CatalogKey }> = [
  { value: '', labelKey: 'learn.filter.all' },
  { value: 'high_error_rate', labelKey: 'learn.kind.high_error_rate' },
  { value: 'p95_regression', labelKey: 'learn.kind.p95_regression' },
  { value: 'large_schema_low_usage', labelKey: 'learn.kind.large_schema_low_usage' },
  { value: 'validation_error_group', labelKey: 'learn.kind.validation_error_group' },
  { value: 'feedback_error_pattern', labelKey: 'learn.kind.feedback_error_pattern' },
  { value: 'open_regressions', labelKey: 'learn.kind.open_regressions' },
  { value: 'never_used', labelKey: 'learn.kind.never_used' },
]
const REC_KIND_LABEL: Record<string, CatalogKey> = {
  high_error_rate: 'learn.kind.high_error_rate', p95_regression: 'learn.kind.p95_regression',
  large_schema_low_usage: 'learn.kind.large_schema_low_usage', never_used: 'learn.kind.never_used',
  validation_error_group: 'learn.kind.validation_error_group', feedback_error_pattern: 'learn.kind.feedback_error_pattern',
  open_regressions: 'learn.kind.open_regressions',
}
const REC_REASON_KEYS: Record<string, CatalogKey> = {
  high_error_rate: 'learn.reason.high_error_rate', p95_regression: 'learn.reason.p95_regression',
  large_schema_low_usage: 'learn.reason.large_schema_low_usage', never_used: 'learn.reason.never_used',
  validation_error_group: 'learn.reason.validation_error_group', feedback_error_pattern: 'learn.reason.feedback_error_pattern',
  open_regressions: 'learn.reason.open_regressions',
}
const REC_ACTION_KEYS: Record<string, CatalogKey> = {
  high_error_rate: 'learn.action.high_error_rate', p95_regression: 'learn.action.p95_regression',
  large_schema_low_usage: 'learn.action.large_schema_low_usage', never_used: 'learn.action.never_used',
  validation_error_group: 'learn.action.validation_error_group', feedback_error_pattern: 'learn.action.feedback_error_pattern',
  open_regressions: 'learn.action.open_regressions',
}
const EFFECT_LABEL: Record<EffectStatus, CatalogKey> = {
  IMPROVED: 'learn.effect.improved', UNCHANGED: 'learn.effect.unchanged', WORSE: 'learn.effect.worse',
  INSUFFICIENT_DATA: 'learn.effect.insufficient',
}
const EFFECT_BOX: Record<EffectStatus, string> = {
  IMPROVED: 'border-ok/70 bg-ok/15 text-ok', UNCHANGED: 'border-ph-faint bg-ph/10 text-ph',
  WORSE: 'border-danger/70 bg-danger/20 text-danger', INSUFFICIENT_DATA: 'border-line bg-raised text-muted-ink',
}
const SEVERITIES = ['high', 'medium', 'low'] as const

function recParams(rec: RecommendationRow): Record<string, string> {
  const n = rec.numbers
  return {
    subject: rec.subject, group: rec.group,
    rate: formatNumber(numOrZero(n.errorRate) * 100, { maximumFractionDigits: 1 }),
    errors: formatNumber(numOrZero(n.errors)), validationErrors: formatNumber(numOrZero(n.validationErrors)),
    calls: formatNumber(numOrZero(n.calls)), minutes: formatNumber(numOrZero(n.windowMinutes)),
    recent: formatNumber(numOrZero(n.recentP95Ms), { maximumFractionDigits: 1 }),
    baseline: formatNumber(numOrZero(n.baselineP95Ms), { maximumFractionDigits: 1 }),
    ratio: formatNumber(numOrZero(n.ratio), { maximumFractionDigits: 2 }),
    samples: formatNumber(numOrZero(n.recentSamples)), schema: formatNumber(numOrZero(n.schemaBytes)),
    events: formatNumber(numOrZero(n.toolEvents)), tools: formatNumber(numOrZero(n.toolsAffected)),
    count: formatNumber(numOrZero(n.count)), message: typeof n.message === 'string' ? n.message : '',
    sources: typeof n.sourceNames === 'string' ? n.sourceNames : formatNumber(numOrZero(n.sources)),
    open: formatNumber(numOrZero(n.open)), windowLabel: typeof n.windowLabel === 'string' ? n.windowLabel : '',
    windowStatus: typeof n.windowStatus === 'string' ? n.windowStatus : '',
    taskId: typeof n.taskId === 'string' ? n.taskId : '',
  }
}

export default function RecommendationPanel({ refreshSignal }: { refreshSignal: number }) {
  const [recs, setRecs] = useState<RecommendationData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [localTick, setLocalTick] = useState(0)
  const [filters, setFilters] = useState<Filters>({ kind: '', severity: '', group: '', dataOnly: false, expandNeverUsed: false, offset: 0 })
  const requestSeq = useRef(0)

  const queryParams = useCallback((format?: 'csv' | 'json' | 'ndjson'): URLSearchParams => {
    const params = new URLSearchParams({ windowMinutes: '60' })
    if (format) params.set('format', format)
    else { params.set('limit', String(REC_LIMIT)); params.set('offset', String(filters.offset)) }
    if (filters.kind) params.set('kind', filters.kind)
    if (filters.severity) params.set('severity', filters.severity)
    if (filters.group) params.set('group', filters.group)
    if (filters.dataOnly) params.set('dataOnly', '1')
    if (filters.expandNeverUsed) params.set('expand', 'never_used')
    return params
  }, [filters])

  const loadRecs = useCallback(async () => {
    const seq = ++requestSeq.current
    setLoading(true)
    try {
      const raw = await apiRequest<unknown>(`/api/observability/recommendations?${queryParams().toString()}`)
      if (seq !== requestSeq.current) return
      setRecs(parseRecommendations(raw))
      setError(null)
    } catch (err) {
      if (seq !== requestSeq.current) return
      setError(err instanceof ApiRequestError && err.code === 'INVALID_RECOMMENDATION_CURSOR_CONTEXT'
        ? __t('learn.cursorContextError')
        : err instanceof Error ? err.message : __t('learn.loadError'))
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [queryParams])

  useEffect(() => () => {
    // R534: ignore in-flight responses after unmount/filter change.
    requestSeq.current += 1
  }, [])

  useEffect(() => {
    void loadRecs()
  }, [loadRecs, refreshSignal, localTick])

  useEffect(() => {
    const timer = window.setInterval(() => setLocalTick((value) => value + 1), 30000)
    return () => window.clearInterval(timer)
  }, [])

  const recReason = (rec: RecommendationRow): string => {
    const key = REC_REASON_KEYS[rec.kind]
    return key ? __t(key, recParams(rec)) : rec.reason
  }
  const recAction = (rec: RecommendationRow): string => {
    const key = REC_ACTION_KEYS[rec.kind]
    return key ? __t(key, recParams(rec)) : rec.action
  }
  const update = (patch: Partial<Filters>) => setFilters((current) => ({ ...current, ...patch, offset: 0 }))
  const neverUsed = recs?.summary.neverUsed
  const showNeverToggle = Boolean(neverUsed && neverUsed.count > 0)

  return (
    <div className="space-y-3">
      {error && (
        <ListState kind="error" message={safeErrorMessage(error, __t('learn.loadError'))} onAction={() => void loadRecs()} />
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 font-mono text-micro text-muted-ink">
          <span>{__t('learn.filter.kind')}</span>
          <select value={filters.kind} onChange={(event) => update({ kind: event.target.value })}
            className="min-h-8 border border-ph-faint bg-bg px-2 py-1 font-mono text-micro text-ink">
            {REC_KINDS.map((item) => <option key={item.value || 'all'} value={item.value}>{__t(item.labelKey)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-mono text-micro text-muted-ink">
          <span>{__t('learn.filter.severity')}</span>
          <select value={filters.severity} onChange={(event) => update({ severity: event.target.value })}
            className="min-h-8 border border-ph-faint bg-bg px-2 py-1 font-mono text-micro text-ink">
            <option value="">{__t('learn.filter.allSeverities')}</option>
            {SEVERITIES.map((severity) => <option key={severity} value={severity}>{__t(ALERT_LABEL[severity])}</option>)}
          </select>
        </label>
        <label className="inline-flex min-h-8 items-center gap-1.5 pb-1 font-mono text-micro text-ink">
          <input type="checkbox" checked={filters.dataOnly} onChange={(event) => update({ dataOnly: event.target.checked })} />
          <span>{__t('learn.filter.dataOnly')}</span>
        </label>
        {showNeverToggle && (
          <button type="button" data-rec-never-used-toggle
            onClick={() => update({ expandNeverUsed: !filters.expandNeverUsed })}
            className="min-h-8 border border-ph-faint px-2 py-1 font-mono text-micro text-ph">
            {filters.expandNeverUsed
              ? __t('learn.neverUsed.hide', { count: formatNumber(neverUsed!.count) })
              : __t('learn.neverUsed.show', { count: formatNumber(neverUsed!.count) })}
          </button>
        )}
        {filters.group && (
          <button type="button" data-rec-group-clear onClick={() => update({ group: '' })}
            className="min-h-8 border border-ph/60 bg-ph/10 px-2 py-1 font-mono text-micro text-ph">
            {__t('learn.groups.clear', { group: filters.group })}
          </button>
        )}
        <div className="flex items-center gap-2 pb-1 font-mono text-micro">
          <a href={`/api/observability/recommendations/export?${queryParams('csv').toString()}`} data-rec-export="csv"
            className="text-ph underline">{__t('learn.export.csv')}</a>
          <a href={`/api/observability/recommendations/export?${queryParams('json').toString()}`} data-rec-export="json"
            className="text-ph underline">{__t('learn.export.json')}</a>
          <a href={`/api/observability/recommendations/export?${queryParams('ndjson').toString()}`} data-rec-export="ndjson"
            className="text-ph underline">{__t('learn.export.ndjson')}</a>
        </div>
      </div>

      {neverUsed && neverUsed.count > 0 && (
        <div data-rec-never-used-count={neverUsed.count} className="border border-line bg-raised px-2 py-1.5 font-mono text-micro text-ink">
          {__t('learn.neverUsed.summary', {
            count: formatNumber(neverUsed.count),
            groups: formatNumber(Object.keys(neverUsed.groups).length),
          })}
          {neverUsed.tools && neverUsed.tools.length > 0 && (
            <div className="mt-1 text-muted-ink">{neverUsed.tools.slice(0, 20).join(', ')}{neverUsed.tools.length > 20 ? '…' : ''}</div>
          )}
        </div>
      )}

      {recs && recs.summary.groups.length > 0 && (
        <div data-rec-groups={recs.summary.groups.length} className="space-y-1 border border-line p-2">
          <div className="font-mono text-micro uppercase text-ph">{__t('learn.groups.title', { count: formatNumber(recs.summary.groups.length) })}</div>
          <div className="flex flex-wrap gap-1.5">
            {recs.summary.groups.slice(0, 12).map((group) => {
              const active = filters.group === group.group
              return (
                <button type="button" key={group.group} data-rec-group={group.group}
                  data-rec-group-active={active ? 'true' : undefined} aria-pressed={active}
                  onClick={() => update({ group: active ? '' : group.group })}
                  className={`border px-1.5 py-0.5 font-mono text-micro ${active ? 'border-ph bg-ph/15 text-ph' : 'border-line bg-raised text-ink hover:border-ph/60'}`}>
                  {__t('learn.groups.row', {
                    rank: formatNumber(group.rank), group: group.group, total: formatNumber(group.total),
                    impact: formatNumber(group.impact), high: formatNumber(group.high),
                  })}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {recs && (
          <span className="font-mono text-micro text-muted-ink">
            {__t('learn.summary', {
              total: formatNumber(recs.summary.total), high: formatNumber(recs.summary.high),
              medium: formatNumber(recs.summary.medium), low: formatNumber(recs.summary.low),
            })}
          </span>
        )}
        <span className="font-mono text-micro text-muted-ink">
          {recs ? __t('toolObs.window', { minutes: formatNumber(recs.windowMinutes) }) : __t('callHealth.loading')}
        </span>
      </div>

      <div className="overflow-x-auto border border-line">
        <table className="w-full border-collapse text-left text-micro">
          <thead>
            <tr className="border-b border-line text-muted-ink">
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.rank')}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.impact')}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.severity')}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.kind')}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.subject')}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.reason')}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.effect')}</th>
              <th scope="col" className="px-2 py-1.5 font-medium">{__t('learn.col.action')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && !recs && <tr><td colSpan={8} className="px-2 py-2 text-ink">{__t('learn.loading')}</td></tr>}
            {recs && recs.recommendations.length === 0 && !loading && (
              <tr><td colSpan={8} className="px-2 py-2 text-ink">{__t('learn.none')}</td></tr>
            )}
            {(recs?.recommendations ?? []).map((rec) => (
              <tr key={rec.id} className="border-b border-line align-top">
                <td className="px-2 py-1.5 font-mono tabular-nums text-ink">#{formatNumber(rec.rank)}</td>
                <td className="px-2 py-1.5 font-mono tabular-nums text-ink">{formatNumber(rec.impact)}</td>
                <td className="px-2 py-1.5">
                  <span className={`inline-flex border border-current/40 px-1 font-mono text-micro uppercase ${ALERT_BOX[rec.severity]}`}>
                    {__t(ALERT_LABEL[rec.severity])}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-ink">{REC_KIND_LABEL[rec.kind] ? __t(REC_KIND_LABEL[rec.kind]!) : rec.kind}</td>
                <td className="px-2 py-1.5 font-mono text-ink">{rec.subject}</td>
                <td className="px-2 py-1.5 text-ink">{recReason(rec)}</td>
                <td className="px-2 py-1.5 align-top">
                  <span className={`inline-flex border px-1 font-mono text-micro uppercase ${EFFECT_BOX[rec.effect.status]}`}>
                    {__t(EFFECT_LABEL[rec.effect.status])}
                  </span>
                  <div className="mt-1 font-mono text-micro text-muted-ink">
                    {__t('learn.effect.summary', {
                      beforeErrors: formatNumber(rec.effect.before.errors), afterErrors: formatNumber(rec.effect.after.errors),
                      beforeCalls: formatNumber(rec.effect.before.calls), afterCalls: formatNumber(rec.effect.after.calls),
                      beforeP95: formatNumber(rec.effect.before.p95Ms, { maximumFractionDigits: 1 }),
                      afterP95: formatNumber(rec.effect.after.p95Ms, { maximumFractionDigits: 1 }),
                    })}
                  </div>
                </td>
                <td className="px-2 py-1.5 text-ink">{recAction(rec)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {recs && (
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-micro text-muted-ink">
          <span>
            {__t('toolObs.paging', {
              from: formatNumber(recs.paging.total === 0 ? 0 : recs.paging.offset + 1),
              to: formatNumber(recs.paging.offset + recs.paging.returned),
              total: formatNumber(recs.paging.total),
            })}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={recs.paging.offset <= 0}
              onClick={() => setFilters((current) => ({ ...current, offset: Math.max(0, current.offset - REC_LIMIT) }))}
              className="border border-ph-faint px-2 py-1 text-micro text-ph disabled:opacity-40">
              {__t('toolObs.prev')}
            </button>
            <button type="button" disabled={!recs.paging.hasMore}
              onClick={() => setFilters((current) => ({ ...current, offset: recs.paging.nextOffset ?? current.offset }))}
              className="border border-ph-faint px-2 py-1 text-micro text-ph disabled:opacity-40">
              {__t('toolObs.next')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
