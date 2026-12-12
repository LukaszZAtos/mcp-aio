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

const STATE_LABEL: Record<ProductMetricView['state'], string> = {
  ok: 'w normie',
  warning: 'przekroczone',
  critical: 'krytyczne',
  no_slo: 'pomiar bez progu',
  no_data: 'brak danych',
}

function stateClass(state: ProductMetricView['state']): string {
  if (state === 'ok') return 'border-emerald-400/60 text-emerald-300'
  if (state === 'warning') return 'border-amber-400/60 text-amber-300'
  if (state === 'critical') return 'border-red-400/70 text-red-300'
  return 'border-ph-faint text-ph-dim'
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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać metryk produktu.')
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
              <h2 className="text-lead uppercase tracking-wide">Metryki produktu</h2>
            </div>
            <p className="text-body text-ph-dim">
              Pięć metryk liczonych z plików, które już są: ślad, ledger C1, paragony C6, Bramka Zgód i skille.
              Żadna liczba nie jest wpisana ręcznie.
            </p>
            {data && (
              <p className="font-mono text-micro tabular-nums text-ph-dim">
                Wyliczono {formatTimestamp(data.generatedAt)} · pierwszy zapis w home:{' '}
                {data.firstRecordAt ? formatTimestamp(data.firstRecordAt) : 'brak'}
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
                    days === value ? 'bg-ph text-ph-ink [text-shadow:none]' : 'text-ph-dim hover:text-ph'
                  }`}
                >
                  {value} dni
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-3 py-1.5 text-body text-ph hover:bg-ph/15"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Odśwież</span>
            </button>
          </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      {error && (
        <div role="alert" className="border-2 border-red-500/70 bg-red-950/30 p-3.5 text-body text-red-300">
          {error}
        </div>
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
            aria-label="Alerty SLO"
            className={`border-2 p-4 ${
              alerts.length === 0 ? 'border-emerald-400/50 bg-emerald-950/20' : critical > 0 ? 'border-red-500/70 bg-red-950/20' : 'border-amber-400/60 bg-amber-950/20'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lead uppercase tracking-wide">
                Alerty SLO · ostatnie {days} dni
              </h3>
              <span className="font-mono text-micro tabular-nums text-ph-dim">
                {alerts.length === 0 ? 'brak przekroczeń' : `${alerts.length} przekroczeń (${critical} krytycznych)`}
              </span>
            </div>
            {alerts.length === 0 ? (
              <p className="mt-2 text-body text-ph-dim">
                Każda metryka z progiem jest w normie albo nie ma jeszcze danych. Brak danych nie jest sukcesem —
                karta metryki pokazuje to osobno.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {alerts.map((alert) => (
                  <li
                    key={`${alert.code}-${alert.days ?? days}`}
                    className="flex flex-wrap items-start gap-2 border border-ph-faint bg-glass-2 px-3 py-2"
                  >
                    {alert.severity === 'critical' ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                    )}
                    <span className="font-mono text-micro text-ph">{alert.code}</span>
                    <span className="min-w-0 text-body text-ph-dim">{alert.message}</span>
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
                      <p className="font-mono text-micro uppercase tracking-wide text-ph-dim">{metric.id}</p>
                    </div>
                    <span className={`shrink-0 border px-1.5 py-0.5 font-mono text-micro ${stateClass(metric.state)}`}>
                      {STATE_LABEL[metric.state]}
                    </span>
                  </div>

                  <div className="flex items-end gap-2">
                    <span className="font-mono text-2xl tabular-nums text-ph">{formatValue(metric)}</span>
                    {metric.direction === 'lower_is_better' && (
                      <ArrowDownRight className="mb-1 h-3.5 w-3.5 text-ph-dim" aria-hidden="true" />
                    )}
                    {metric.direction === 'higher_is_better' && (
                      <ArrowUpRight className="mb-1 h-3.5 w-3.5 text-ph-dim" aria-hidden="true" />
                    )}
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-micro">
                    <div>
                      <dt className="text-ph-dim">Cel ({metric.targetScope})</dt>
                      <dd className="font-mono tabular-nums">{formatTarget(metric, metric.target)}</dd>
                    </div>
                    <div>
                      <dt className="text-ph-dim">Cel 1.0</dt>
                      <dd className="font-mono tabular-nums">{formatTarget(metric, metric.stretch)}</dd>
                    </div>
                    <div>
                      <dt className="text-ph-dim">Próby</dt>
                      <dd className="font-mono tabular-nums">{metric.samples}</dd>
                    </div>
                    <div>
                      <dt className="text-ph-dim">Kierunek</dt>
                      <dd className="font-mono">{metric.direction === 'measure' ? 'pomiar' : metric.direction === 'lower_is_better' ? 'mniej = lepiej' : 'więcej = lepiej'}</dd>
                    </div>
                  </dl>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-micro">
                      <caption className="sr-only">Źródła liczby</caption>
                      <tbody>
                        {Object.entries(metric.sources).map(([key, value]) => (
                          <tr key={key} className="border-t border-ph-faint/60">
                            <th scope="row" className="py-1 pr-2 font-normal text-ph-dim">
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

                  {metric.note && <p className="text-micro leading-relaxed text-ph-dim">{metric.note}</p>}
                </div>
                <div className="tube-layer tube-scanlines" aria-hidden="true" />
                <div className="tube-layer tube-vignette" aria-hidden="true" />
              </article>
            ))}
          </div>

          <section className="border-2 border-ph-faint bg-glass p-4">
            <h3 className="text-lead uppercase tracking-wide">Skąd liczby pochodzą</h3>
            {data && (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-left text-micro">
                  <thead>
                    <tr className="border-b border-ph-faint text-ph-dim">
                      <th scope="col" className="py-1.5 pr-3 font-normal">Źródło</th>
                      <th scope="col" className="py-1.5 pr-3 font-normal">Rekordy</th>
                      <th scope="col" className="py-1.5 font-normal">Ucięte wiersze</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['Ślad (traces)', data.sources.traces.events, data.sources.traces.skipped],
                      ['Ledger wyników (C1)', data.sources.outcomes.records, data.sources.outcomes.skipped],
                      ['Paragony kosztów (C6)', data.sources.receipts.records, data.sources.receipts.skipped],
                      ['Zgody (Bramka)', data.sources.approvals, 0],
                      ['Refleksje ugruntowane (C2)', data.sources.reflections.total, data.sources.reflections.skipped],
                      ['Promocje (C3)', data.sources.promotions.total, data.sources.promotions.skipped],
                    ].map(([label, records, skipped]) => (
                      <tr key={String(label)} className="border-b border-ph-faint/50">
                        <th scope="row" className="py-1.5 pr-3 font-normal text-ph-dim">{label}</th>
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
                <p className="text-micro text-ph-dim">
                  Metryki z tabeli 3.8, których to źródło jeszcze nie liczy (nie udają liczby):
                </p>
                <ul className="space-y-0.5 text-micro text-ph-dim">
                  {data.deferred.map((entry) => (
                    <li key={entry.id} className="font-mono">
                      {entry.id} — wymaga: {entry.needs}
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
