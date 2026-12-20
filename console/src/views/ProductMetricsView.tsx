import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Gauge, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'

interface ProductAlertView {
  code: string
  metric: string
  severity: 'warning' | 'critical'
  observed: number
  target: number
  message: string
  days?: number
}

interface ProductMetricView {
  id: string
  label: string
  unit: string
  direction: 'lower_is_better' | 'higher_is_better' | 'measure'
  value: number | null
  state: 'ok' | 'warning' | 'critical' | 'no_slo' | 'no_data'
  target: number | null
  stretch: number | null
  targetScope: '0.7' | '1.0' | 'none'
  samples: number
  sources: Record<string, number>
  note: string | null
}

interface ProductWindowView {
  days: number
  since: string
  until: string
  metrics: ProductMetricView[]
  alerts: ProductAlertView[]
}

interface ProductMetricsResponse {
  version: number
  generatedAt: string
  windows: ProductWindowView[]
  slo: Record<string, { target: number | null; stretch: number | null; direction: string; unit: string; scope: string }>
  sources: {
    traces: { events: number; skipped: number }
    outcomes: { records: number; skipped: number }
    receipts: { records: number; skipped: number }
    approvals: number
    reflections: { total: number; skipped: number }
    promotions: { total: number; skipped: number }
  }
  firstRecordAt: string | null
  windowIndependent: string[]
  deferred: Array<{ id: string; needs: string }>
}

interface ProductMetricsViewProps {
  refreshSignal: number
}

// Resolved on every render: a module-level `__t` would freeze the language that
// was selected when the bundle was loaded.
function stateLabel(state: ProductMetricView['state']): string {
  if (state === 'ok') return __t('state.ok')
  if (state === 'warning') return __t('state.warning')
  if (state === 'critical') return __t('state.critical')
  if (state === 'no_slo') return __t('pomiar-bez-progu-v3oy43')
  return __t('brak-danych-4bkj8y')
}

function stateClass(state: ProductMetricView['state']): string {
  if (state === 'ok') return 'border-ok/60 text-ok'
  if (state === 'warning') return 'border-warn/60 text-warn'
  if (state === 'critical') return 'border-danger/70 text-danger'
  return 'border-ph-faint text-ink'
}

function formatValue(metric: ProductMetricView): string {
  if (metric.value === null) return '—'
  if (metric.unit === 'ratio') return `${(metric.value * 100).toFixed(1)}%`
  if (metric.unit === 'minutes') return `${metric.value.toFixed(1)} min`
  if (metric.unit === 'usd') return `$${metric.value.toFixed(6)}`
  return String(metric.value)
}

function formatTarget(metric: ProductMetricView, value: number | null): string {
  if (value === null) return '—'
  if (metric.unit === 'ratio') return `${(value * 100).toFixed(0)}%`
  if (metric.unit === 'minutes') return `${value} min`
  return String(value)
}

export function ProductMetricsView({ refreshSignal }: ProductMetricsViewProps) {
  const [data, setData] = useState<ProductMetricsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [days, setDays] = useState<7 | 30>(7)

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<ProductMetricsResponse>('/api/product/metrics')
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-metryk-wg8mpc'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  const window = data?.windows.find((entry) => entry.days === days) ?? null
  const alerts = window?.alerts ?? []
  const critical = alerts.filter((alert) => alert.severity === 'critical').length

  return (
    <div className="space-y-6">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h2 className="text-lead uppercase tracking-wide">{__t('metryki-produktu-po076u')}</h2>
            </div>
            <p className="text-body text-ink">
              {__t('piec-metryk-liczonych-z-plikow-33x190')}</p>
            {data && (
              <p className="font-mono text-micro tabular-nums text-ink">
                {__t('wyliczono-htdy47')}{' '}{formatTimestamp(data.generatedAt)} {__t('pierwszy-zapis-w-home-3x8vw8')}{' '}
                {data.firstRecordAt ? formatTimestamp(data.firstRecordAt) : __t('brak-vgti7p')}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 border-2 border-ph-faint p-1">
              {[7, 30].map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setDays(value as 7 | 30)}
                  aria-pressed={days === value}
                  className={`cursor-pointer px-2.5 py-1 text-body ${
                    days === value ? 'bg-ph text-ph-ink [text-shadow:none]' : 'text-ink hover:text-ph'
                  }`}
                >
                  {value} {__t('dni-mxs1fu')}{' '}</button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-3 py-1.5 text-body text-ph hover:bg-ph/15"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{__t('odswiez-rx68qi')}</span>
            </button>
          </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void load()}
        />
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4].map((key) => (
            <div key={key} className="h-40 animate-pulse border-2 border-ph-faint bg-glass" />
          ))}
        </div>
      ) : (
        <>
          <section
            aria-label={__t('alerty-slo-vdfguo')}
            className={`border-2 p-4 ${
              alerts.length === 0 ? 'border-ok/50 bg-ok/20' : critical > 0 ? 'border-danger/70 bg-danger/20' : 'border-warn/60 bg-warn/20'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lead uppercase tracking-wide text-ink">
                {__t('alerty-slo-ostatnie-ca24c6')}{' '}{days} {__t('dni-mxs1fu')}{' '}</h3>
              <span className="font-mono text-micro tabular-nums text-ink">
                {alerts.length === 0 ? __t('brak-przekroczen-uwg7kq') : __t('0-przekroczen-1-krytycznych-ni8b3c', { 0: alerts.length, 1: critical })}
              </span>
            </div>
            {alerts.length === 0 ? (
              <p className="mt-2 text-body text-ink">
                {__t('kazda-metryka-z-progiem-jest-2038jt')}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {alerts.map((alert) => (
                  <li
                    key={`${alert.code}-${alert.days ?? days}`}
                    className="flex flex-wrap items-start gap-2 border border-ph-faint bg-glass-2 px-3 py-2"
                  >
                    {alert.severity === 'critical' ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" aria-hidden="true" />
                    )}
                    <span className="font-mono text-micro text-ph">{alert.code}</span>
                    <span className="min-w-0 text-body text-ink">{alert.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {(window?.metrics ?? []).map((metric) => (
              <article key={metric.id} className="tube">
                <div className="tube-content flex h-full flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-lead">{metric.label}</h3>
                      <p className="font-mono text-micro uppercase tracking-wide text-ink">{metric.id}</p>
                    </div>
                    <span className={`shrink-0 border px-1.5 py-0.5 font-mono text-micro ${stateClass(metric.state)}`}>
                      {stateLabel(metric.state)}
                    </span>
                  </div>

                  <div className="flex items-end gap-2">
                    <span className="font-mono text-2xl tabular-nums text-ph">{formatValue(metric)}</span>
                    {metric.direction === 'lower_is_better' && (
                      <ArrowDownRight className="mb-1 h-3.5 w-3.5 text-ink" aria-hidden="true" />
                    )}
                    {metric.direction === 'higher_is_better' && (
                      <ArrowUpRight className="mb-1 h-3.5 w-3.5 text-ink" aria-hidden="true" />
                    )}
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-micro">
                    <div>
                      <dt className="text-ink">{__t('cel-ct8l4b')}{metric.targetScope})</dt>
                      <dd className="font-mono tabular-nums">{formatTarget(metric, metric.target)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink">{__t('cel-1-0-7vswou')}</dt>
                      <dd className="font-mono tabular-nums">{formatTarget(metric, metric.stretch)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink">{__t('proby-qvyo9l')}</dt>
                      <dd className="font-mono tabular-nums">{metric.samples}</dd>
                    </div>
                    <div>
                      <dt className="text-ink">{__t('kierunek-af0rw5')}</dt>
                      <dd className="font-mono">{metric.direction === 'measure' ? __t('pomiar-8ndz6x') : metric.direction === 'lower_is_better' ? __t('mniej-lepiej-9svppk') : __t('wiecej-lepiej-1chtqc')}</dd>
                    </div>
                  </dl>

                  <div tabIndex={0} className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-micro">
                      <caption className="sr-only">{__t('zrodla-liczby-mi25dj')}</caption>
                      <tbody>
                        {Object.entries(metric.sources).map(([key, value]) => (
                          <tr key={key} className="border-t border-ph-faint/60">
                            <th scope="row" className="py-1 pr-2 font-normal text-ink">
                              {key}
                            </th>
                            <td className="py-1 text-right font-mono tabular-nums">
                              {typeof value === 'number' && !Number.isInteger(value) ? value.toFixed(3) : String(value)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {metric.note && <p className="text-micro leading-relaxed text-ink">{metric.note}</p>}
                </div>
                <div className="tube-layer tube-scanlines" aria-hidden="true" />
                <div className="tube-layer tube-vignette" aria-hidden="true" />
              </article>
            ))}
          </div>

          <section className="border-2 border-ph-faint bg-glass p-4">
            <h3 className="text-lead uppercase tracking-wide text-ink">{__t('skad-liczby-pochodza-0gci77')}</h3>
            {data && (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-left text-micro">
                  <thead>
                    <tr className="border-b border-ph-faint text-ink">
                      <th scope="col" className="py-1.5 pr-3 font-normal">{__t('zrodlo-xcky0e')}</th>
                      <th scope="col" className="py-1.5 pr-3 font-normal">{__t('rekordy-jnwcsn')}</th>
                      <th scope="col" className="py-1.5 font-normal">{__t('uciete-wiersze-b9hi7d')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      [__t('slad-traces-qxr64b'), data.sources.traces.events, data.sources.traces.skipped],
                      [__t('ledger-wynikow-c1-rcykab'), data.sources.outcomes.records, data.sources.outcomes.skipped],
                      [__t('paragony-kosztow-c6-l6pk75'), data.sources.receipts.records, data.sources.receipts.skipped],
                      [__t('zgody-bramka-2d1o5x'), data.sources.approvals, 0],
                      [__t('refleksje-ugruntowane-c2-x5v5kx'), data.sources.reflections.total, data.sources.reflections.skipped],
                      [__t('promocje-c3-l1uavt'), data.sources.promotions.total, data.sources.promotions.skipped],
                    ].map(([label, records, skipped]) => (
                      <tr key={String(label)} className="border-b border-ph-faint/50">
                        <th scope="row" className="py-1.5 pr-3 font-normal text-ink">{label}</th>
                        <td className="py-1.5 pr-3 font-mono tabular-nums">{records}</td>
                        <td className="py-1.5 font-mono tabular-nums">{skipped}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data && data.deferred.length > 0 && (
              <div className="mt-4 space-y-1">
                <p className="text-micro text-ink">
                  {__t('metryki-z-tabeli-3-8-jkzmw7')}</p>
                <ul className="space-y-0.5 text-micro text-ink">
                  {data.deferred.map((entry) => (
                    <li key={entry.id} className="font-mono">
                      {entry.id} {__t('wymaga-vzfzob')}{' '}{entry.needs}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
