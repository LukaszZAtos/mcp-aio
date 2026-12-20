import { __t, formatNumber, localeId, type CatalogKey } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { AlertTriangle, CheckCircle2, Clock, HeartPulse, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'

interface CallHealthViewProps {
  refreshSignal: number
}

type CircuitState = 'closed' | 'open' | 'half-open'
type MetricKey =
  | 'calls'
  | 'errors'
  | 'timeouts'
  | 'retries'
  | 'circuitOpens'
  | 'idempotentReplays'

interface CallHealthTotals {
  calls: number | null
  errors: number | null
  timeouts: number | null
  retries: number | null
  circuitOpens: number | null
  idempotentReplays: number | null
}

interface CircuitRow {
  dependency: string
  state: CircuitState | null
  opens: number | null
  openUntil: number | null
  lastError: string | null
}

interface ToolMetric {
  tool: string
  errors: number | null
  circuitBlocked: number | null
}

interface CallHealthData {
  totals: CallHealthTotals
  circuits: CircuitRow[] | null
  tools: ToolMetric[] | null
}

interface TracePoint {
  ts: string
  kind: string
  status: string | null
  failure: boolean
}

interface HourBucket {
  start: number
  calls: number
  errors: number
}

interface CircuitTableRow {
  dependency: string
  state: CircuitState | null
  reopenAt: number | null
  seconds: number | null
  errors: number | null
  blocks: number | null
}

const DEPENDENCIES = ['web', 'http', 'browser', 'deploy', 'bridge', 'mail'] as const
const CHART_HOURS = 12
const AUTO_REFRESH_MS = 30_000

const METRICS: Array<{ key: MetricKey; labelKey: CatalogKey }> = [
  { key: 'calls', labelKey: 'callHealth.metric.calls' },
  { key: 'errors', labelKey: 'callHealth.metric.errors' },
  { key: 'timeouts', labelKey: 'callHealth.metric.timeouts' },
  { key: 'retries', labelKey: 'callHealth.metric.retries' },
  { key: 'circuitOpens', labelKey: 'callHealth.metric.circuitOpens' },
  { key: 'idempotentReplays', labelKey: 'callHealth.metric.idempotentReplays' },
]

const STATE_META: Record<
  CircuitState,
  { labelKey: CatalogKey; box: string; icon: typeof CheckCircle2; iconClass: string }
> = {
  closed: {
    labelKey: 'callHealth.state.closed',
    box: 'border-ok/60 bg-ok/20',
    icon: CheckCircle2,
    iconClass: 'text-ok',
  },
  open: {
    labelKey: 'callHealth.state.open',
    box: 'border-danger/70 bg-danger/20',
    icon: AlertTriangle,
    iconClass: 'text-danger',
  },
  'half-open': {
    labelKey: 'callHealth.state.halfOpen',
    box: 'border-warn/60 bg-warn/20',
    icon: Clock,
    iconClass: 'text-warn',
  },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function timestampOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function isCircuitState(value: unknown): value is CircuitState {
  return value === 'closed' || value === 'open' || value === 'half-open'
}

function parseCircuit(value: unknown): CircuitRow | null {
  if (!isRecord(value)) return null
  const dependency = strOrNull(value.dependency)
  if (!dependency) return null
  return {
    dependency,
    state: isCircuitState(value.state) ? value.state : null,
    opens: numOrNull(value.opens),
    openUntil: timestampOrNull(value.openUntil),
    lastError: strOrNull(value.lastError),
  }
}

function parseToolMetric(value: unknown): ToolMetric | null {
  if (!isRecord(value)) return null
  const tool = strOrNull(value.tool)
  if (!tool) return null
  return {
    tool,
    errors: numOrNull(value.errors),
    circuitBlocked: numOrNull(value.circuitBlocked),
  }
}

function parseResilience(raw: unknown): CallHealthData {
  const root = isRecord(raw) ? raw : {}
  const totalsRaw = isRecord(root.totals) ? root.totals : null
  const totals: CallHealthTotals = {
    calls: numOrNull(totalsRaw?.calls),
    errors: numOrNull(totalsRaw?.errors),
    timeouts: numOrNull(totalsRaw?.timeouts),
    retries: numOrNull(totalsRaw?.retries),
    circuitOpens: numOrNull(totalsRaw?.circuitOpens),
    idempotentReplays: numOrNull(totalsRaw?.idempotentReplays),
  }
  const circuits = Array.isArray(root.circuits)
    ? (root.circuits.map(parseCircuit).filter((row) => row !== null) as CircuitRow[])
    : null
  const tools = Array.isArray(root.tools)
    ? (root.tools.map(parseToolMetric).filter((row) => row !== null) as ToolMetric[])
    : null
  return { totals, circuits, tools }
}

function parseTraceEvents(raw: unknown): TracePoint[] {
  if (!isRecord(raw) || !Array.isArray(raw.events)) return []
  const points: TracePoint[] = []
  for (const item of raw.events) {
    if (!isRecord(item)) continue
    const ts = strOrNull(item.ts)
    const kind = strOrNull(item.kind)
    if (!ts || !kind) continue
    const meta = isRecord(item.meta) ? item.meta : null
    points.push({
      ts,
      kind,
      status: strOrNull(item.status),
      failure: meta?.failure === true,
    })
  }
  return points
}

function dependencyOfTool(tool: string): string | null {
  if (tool === 'web_fetch' || tool.startsWith('web_')) return 'web'
  if (tool === 'http_request' || tool.startsWith('http_')) return 'http'
  if (tool.startsWith('browser_')) return 'browser'
  if (tool.startsWith('deploy_') || tool.startsWith('pr_')) return 'deploy'
  if (tool === 'mcp_bridge_call' || tool.startsWith('bridge_')) return 'bridge'
  if (/^(mail|email|imap|gmail)_/.test(tool)) return 'mail'
  return null
}

function sumOrNull(values: Array<number | null>): number | null {
  let total = 0
  for (const value of values) {
    if (value === null) return null
    total += value
  }
  return total
}

function aggregateDependency(
  tools: ToolMetric[] | null,
  dependency: string,
): { errors: number | null; blocks: number | null } {
  if (!tools) return { errors: null, blocks: null }
  const rows = tools.filter((row) => dependencyOfTool(row.tool) === dependency)
  return {
    errors: sumOrNull(rows.map((row) => row.errors)),
    blocks: sumOrNull(rows.map((row) => row.circuitBlocked)),
  }
}

function formatTime(ms: number): string {
  return new Intl.DateTimeFormat(localeId(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(ms))
}

function hourLabel(ms: number): string {
  return String(new Date(ms).getHours()).padStart(2, '0')
}

function signedDelta(delta: number): string {
  return delta > 0 ? `+${formatNumber(delta)}` : formatNumber(delta)
}

export function CallHealthView({ refreshSignal }: CallHealthViewProps) {
  const [data, setData] = useState<CallHealthData | null>(null)
  const [previousTotals, setPreviousTotals] = useState<CallHealthTotals | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastReadAt, setLastReadAt] = useState<string | null>(null)
  const [traceEvents, setTraceEvents] = useState<TracePoint[] | null>(null)
  const [traceError, setTraceError] = useState(false)
  const [chartNow, setChartNow] = useState<number>(() => Date.now())

  const previousRef = useRef<CallHealthTotals | null>(null)
  const inFlightRef = useRef(false)

  const load = useCallback(async () => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    setLoading(true)
    try {
      const [resilienceResult, tracesResult] = await Promise.allSettled([
        apiRequest<unknown>('/api/mcp/resilience'),
        apiRequest<unknown>('/api/traces?limit=1000'),
      ])
      if (resilienceResult.status === 'rejected') throw resilienceResult.reason

      const parsed = parseResilience(resilienceResult.value)
      const previous = previousRef.current
      previousRef.current = parsed.totals
      setPreviousTotals(previous)
      setData(parsed)
      setError(null)
      setLastReadAt(new Date().toISOString())

      if (tracesResult.status === 'fulfilled') {
        setTraceEvents(parseTraceEvents(tracesResult.value))
        setTraceError(false)
      } else {
        setTraceError(true)
      }
      setChartNow(Date.now())
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('callHealth.loadError'))
    } finally {
      inFlightRef.current = false
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  useEffect(() => {
    const timer = window.setInterval(() => {
      void load()
    }, AUTO_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  const circuitRows = useMemo<CircuitTableRow[]>(() => {
    if (!data) return []
    return DEPENDENCIES.map((dependency) => {
      const known = data.circuits !== null
      const circuit = data.circuits?.find((row) => row.dependency === dependency) ?? null
      const state: CircuitState | null = !known
        ? null
        : circuit
          ? circuit.state
          : 'closed'
      const reopenAt = state === 'open' ? circuit?.openUntil ?? null : null
      const seconds = reopenAt !== null ? Math.max(0, Math.ceil((reopenAt - chartNow) / 1000)) : null
      const aggregated = aggregateDependency(data.tools, dependency)
      return {
        dependency,
        state,
        reopenAt,
        seconds,
        errors: aggregated.errors,
        blocks: aggregated.blocks,
      }
    })
  }, [data, chartNow])

  const chart = useMemo(() => {
    if (traceEvents === null) return null
    const endHour = Math.floor(chartNow / 3_600_000)
    const start = (endHour - (CHART_HOURS - 1)) * 3_600_000
    const buckets: HourBucket[] = Array.from({ length: CHART_HOURS }, (_, index) => ({
      start: start + index * 3_600_000,
      calls: 0,
      errors: 0,
    }))
    let totalCalls = 0
    let totalErrors = 0
    for (const point of traceEvents) {
      if (point.kind !== 'tool') continue
      const timestamp = Date.parse(point.ts)
      if (!Number.isFinite(timestamp) || timestamp < start || timestamp >= start + CHART_HOURS * 3_600_000) {
        continue
      }
      const index = Math.min(CHART_HOURS - 1, Math.floor((timestamp - start) / 3_600_000))
      if (index < 0) continue
      buckets[index]!.calls += 1
      totalCalls += 1
      if (point.status === 'error' || point.failure) {
        buckets[index]!.errors += 1
        totalErrors += 1
      }
    }
    const maxValue = Math.max(1, ...buckets.map((bucket) => bucket.calls), ...buckets.map((bucket) => bucket.errors))
    return {
      buckets,
      totalCalls,
      totalErrors,
      maxValue,
      any: totalCalls > 0 || totalErrors > 0,
    }
  }, [traceEvents, chartNow])

  const deltaText = useCallback(
    (key: MetricKey): string => {
      if (!data) return __t('callHealth.noData')
      const value = data.totals[key]
      if (value === null) return __t('callHealth.noData')
      if (!previousTotals) return __t('callHealth.firstRead')
      const previous = previousTotals[key]
      if (previous === null) return __t('callHealth.noData')
      if (value === previous) return __t('callHealth.deltaSame')
      return __t('callHealth.deltaMove', { delta: signedDelta(value - previous) })
    },
    [data, previousTotals],
  )

  const banner = (
    <div className="tube phosphor">
      <div className="tube-content flex flex-col gap-4 p-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2">
            <HeartPulse className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('callHealth.title')}</h2>
          </div>
          <p className="text-body text-ink">{__t('callHealth.subtitle')}</p>
          <p className="font-mono text-micro tabular-nums text-ink">
            {lastReadAt
              ? __t('callHealth.lastRead', { when: formatTimestamp(lastReadAt) })
              : loading
                ? __t('callHealth.loading')
                : __t('callHealth.noData')}
            <br />
            {__t('callHealth.autoRefresh')}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-3 py-1.5 text-body text-ph hover:bg-ph/15"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{__t('callHealth.refresh')}</span>
          </button>
        </div>
      </div>
      <div className="tube-layer tube-scanlines" aria-hidden="true" />
      <div className="tube-layer tube-vignette" aria-hidden="true" />
    </div>
  )

  if (!data) {
    return (
      <div className="space-y-4">
        {banner}
        {error ? (
          <div role="alert" className="border-2 border-danger/70 bg-danger/30 p-3.5 text-body text-ink">
            {error === __t('callHealth.loadError') ? error : `${__t('callHealth.loadError')} ${error}`}
          </div>
        ) : (
          <p role="status" className="p-4 text-ph-dim">
            {__t('callHealth.loading')}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {banner}

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void load()}
        />
      )}

      <section aria-labelledby="call-health-totals-heading" className="space-y-3">
        <h3 id="call-health-totals-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('callHealth.section.totals')}
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {METRICS.map((metric) => {
            const value = data.totals[metric.key]
            return (
              <article key={metric.key} className="rounded-lg border border-line bg-surface p-4">
                <h4 className="text-body font-medium text-ink">{__t(metric.labelKey)}</h4>
                <p className="mt-2 font-mono text-2xl tabular-nums text-ph">
                  {value === null ? __t('callHealth.noData') : formatNumber(value)}
                </p>
                <p className="mt-1 font-mono text-micro text-muted-ink">{deltaText(metric.key)}</p>
              </article>
            )
          })}
        </div>
      </section>

      <section aria-labelledby="call-health-circuits-heading" className="space-y-3">
        <h3 id="call-health-circuits-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('callHealth.section.circuits')}
        </h3>
        <p className="text-body text-ink">{__t('callHealth.circuitsNote')}</p>
        <div className="overflow-x-auto" tabIndex={0} aria-label={__t('callHealth.section.circuits')}>
          <table className="w-full min-w-[44rem] border-collapse text-left text-micro">
            <thead>
              <tr className="border-b border-line text-muted-ink">
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('callHealth.table.dependency')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('callHealth.table.state')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('callHealth.table.reopen')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('callHealth.table.errors')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('callHealth.table.blocks')}</th>
              </tr>
            </thead>
            <tbody>
              {circuitRows.map((row) => {
                const meta = row.state ? STATE_META[row.state] : null
                return (
                  <tr key={row.dependency} className="border-b border-line align-top">
                    <td className="break-words px-2 py-1.5 font-mono text-ink">{row.dependency}</td>
                    <td className="px-2 py-1.5">
                      {meta && row.state ? (
                        <span
                          className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-micro text-ink ${meta.box}`}
                        >
                          <meta.icon className={`h-3 w-3 shrink-0 ${meta.iconClass}`} aria-hidden="true" />
                          <span>{__t(meta.labelKey)}</span>
                        </span>
                      ) : (
                        <span className="text-ink">{__t('callHealth.noData')}</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-ink">
                      {row.state === null ? (
                        __t('callHealth.noData')
                      ) : row.state === 'open' ? (
                        row.reopenAt === null ? (
                          __t('callHealth.noData')
                        ) : (
                          <span className="inline-flex flex-wrap items-baseline gap-x-2">
                            <span className="font-mono tabular-nums">{formatTime(row.reopenAt)}</span>
                            <span className="font-mono text-micro text-muted-ink">
                              {row.seconds !== null && row.seconds > 0
                                ? __t('callHealth.reopenIn', { seconds: formatNumber(row.seconds) })
                                : __t('callHealth.afterCooldown')}
                            </span>
                          </span>
                        )
                      ) : (
                        <span aria-hidden="true">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {row.errors === null ? __t('callHealth.noData') : formatNumber(row.errors)}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {row.blocks === null ? __t('callHealth.noData') : formatNumber(row.blocks)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="call-health-chart-heading" className="space-y-3">
        <h3 id="call-health-chart-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('callHealth.section.chart')}
        </h3>
        <div className="rounded-lg border border-line bg-surface p-4">
          {traceError ? (
            <p className="text-body text-ink">{__t('callHealth.chartError')}</p>
          ) : chart === null ? (
            <p className="text-body text-ink">{__t('callHealth.loading')}</p>
          ) : chart.any ? (
            <>
              <p className="text-body text-ink">
                {__t('callHealth.chartPeriod', {
                  hours: formatNumber(CHART_HOURS),
                  calls: formatNumber(chart.totalCalls),
                  errors: formatNumber(chart.totalErrors),
                })}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-micro text-muted-ink">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-3 bg-ph" aria-hidden="true" />
                  {__t('callHealth.chartCalls')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-3 bg-danger" aria-hidden="true" />
                  {__t('callHealth.chartErrors')}
                </span>
              </div>
              <div
                className="mt-3 flex items-end gap-1"
                role="img"
                aria-label={__t('callHealth.chartPeriod', {
                  hours: formatNumber(CHART_HOURS),
                  calls: formatNumber(chart.totalCalls),
                  errors: formatNumber(chart.totalErrors),
                })}
              >
                {chart.buckets.map((bucket) => (
                  <div
                    key={bucket.start}
                    className="flex min-w-0 flex-1 flex-col items-center gap-1"
                    title={__t('callHealth.chartBucketTitle', {
                      hour: hourLabel(bucket.start),
                      calls: formatNumber(bucket.calls),
                      errors: formatNumber(bucket.errors),
                    })}
                  >
                    <div className="flex h-36 w-full items-end justify-center gap-0.5">
                      <div
                        className="w-2/5 bg-ph"
                        style={{ height: `${(bucket.calls / chart.maxValue) * 100}%` }}
                      />
                      <div
                        className="w-2/5 bg-danger"
                        style={{ height: `${(bucket.errors / chart.maxValue) * 100}%` }}
                      />
                    </div>
                    <span className="font-mono text-micro tabular-nums text-muted-ink">
                      {hourLabel(bucket.start)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-body text-ink">{__t('callHealth.chartEmpty')}</p>
          )}
        </div>
      </section>
    </div>
  )
}
