import type { BudgetHistoryForecast, BudgetHistoryPoint } from '../lib/budget-history'
import { __t } from '../lib/i18n'

export interface ScopeForecastTrendEntry {
  scopeType: 'key' | 'group' | 'model' | 'tool'
  scopeName: string
  history: BudgetHistoryPoint[]
  historyForecast?: BudgetHistoryForecast | null
  forecastThresholdPct?: number
  limitCalls?: number | null
  limitTokens?: number | null
  limitUsd?: number | null
}

/** R556: one trend view with group, model and tool scope forecasts side by side. */
export default function ScopeForecastTrend({ entries }: { entries: ScopeForecastTrendEntry[] }) {
  if (entries.length === 0) return null
  const visible = entries.slice(0, 6)
  const maxCalls = Math.max(1, ...visible.flatMap((entry) => entry.history.map((point) => point.calls)))
  const width = 100
  const height = 36
  return (
    <section className="space-y-2 rounded-md border border-line bg-canvas/40 p-3" data-scope-forecast-trend>
      <div>
        <h4 className="text-body font-medium text-ink">{__t('r556.budget.trendTitle')}</h4>
        <p className="text-micro text-muted-ink">{__t('r556.budget.trendHint')}</p>
      </div>
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={__t('r556.budget.trendTitle')}>
        {visible.map((entry, index) => {
          const points = entry.history
            .filter((point) => Number.isFinite(Date.parse(point.at)))
            .map((point, pointIndex, list) => {
              const x = list.length <= 1 ? 0 : (pointIndex / (list.length - 1)) * (width - 2) + 1
              const y = height - 3 - (point.calls / maxCalls) * (height - 6)
              return `${x.toFixed(1)},${y.toFixed(1)}`
            })
          const strokeClass = index % 3 === 0 ? 'stroke-accent' : index % 3 === 1 ? 'stroke-ok' : 'stroke-warn'
          return (
            <g key={`${entry.scopeType}:${entry.scopeName}`} data-forecast-trend-series={`${entry.scopeType}:${entry.scopeName}`}>
              {points.length > 1 ? (
                <polyline points={points.join(' ')} fill="none" strokeWidth="1.4" className={strokeClass} />
              ) : (
                <circle cx={1} cy={height - 3} r={1.2} className={`${strokeClass} fill-current`} />
              )}
            </g>
          )
        })}
      </svg>
      <div className="flex flex-wrap gap-2">
        {visible.map((entry) => {
          const forecast = entry.historyForecast
          const threshold = entry.forecastThresholdPct ?? 80
          return (
            <div
              key={`${entry.scopeType}:${entry.scopeName}`}
              data-scope-forecast-trend-item={`${entry.scopeType}:${entry.scopeName}`}
              data-forecast-status={forecast?.status ?? 'insufficient-data'}
              className="min-w-[9rem] flex-1 rounded border border-line bg-surface px-2 py-1 text-micro"
            >
              <p className="font-mono text-ink">
                {entry.scopeType}:{entry.scopeName}
              </p>
              <p className="text-muted-ink">
                {forecast?.sufficientData
                  ? `${__t('r556.budget.trendProjected')}: ${Math.round(forecast.projectedPct ?? 0)}% / ${threshold}%`
                  : `${__t('r556.budget.trendInsufficient')} (${forecast?.sampleCount ?? 0}/2)`}
              </p>
              {(() => {
                const metric = forecast?.limitKind ?? 'calls'
                const limit =
                  metric === 'calls'
                    ? entry.limitCalls ?? forecast?.limit ?? null
                    : metric === 'tokens'
                      ? entry.limitTokens ?? forecast?.limit ?? null
                      : entry.limitUsd ?? forecast?.limit ?? null
                const points = entry.history
                  .filter((point) => Number.isFinite(Date.parse(point.at)))
                  .map((point) => ({ atMs: Date.parse(point.at), value: Number(point[metric] ?? 0) }))
                if (points.length === 0) return null
                const projectedValue = Number(forecast?.projected?.[metric] ?? points[points.length - 1]!.value)
                const endRaw = forecast?.windowEnd ? Date.parse(forecast.windowEnd) : Number.NaN
                const endMs = Number.isFinite(endRaw) ? endRaw : points[points.length - 1]!.atMs + 60 * 60_000
                const startMs = points[0]!.atMs
                const span = Math.max(1, endMs - startMs)
                const maxY = Math.max(1e-9, limit ?? 0, projectedValue, ...points.map((point) => point.value)) * 1.1
                const width = 160
                const height = 64
                const x = (ms: number): number => 2 + Math.max(0, Math.min(1, (ms - startMs) / span)) * (width - 4)
                const y = (value: number): number => height - 2 - Math.max(0, Math.min(1, value / maxY)) * (height - 4)
                const historyLine = points.map((point) => `${x(point.atMs).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ')
                const last = points[points.length - 1]!
                const projectionLine = `${x(last.atMs).toFixed(1)},${y(last.value).toFixed(1)} ${x(endMs).toFixed(1)},${y(projectedValue).toFixed(1)}`
                return (
                  <svg
                    data-forecast-chart={`${entry.scopeType}:${entry.scopeName}`}
                    width="100%"
                    height={height}
                    viewBox={`0 0 ${width} ${height}`}
                    role="img"
                    aria-label={`${entry.scopeType}:${entry.scopeName} forecast`}
                    className="mt-1"
                  >
                    {limit !== null && limit > 0 && (
                      <>
                        <line
                          data-forecast-limit-line
                          x1={2}
                          x2={width - 2}
                          y1={y(limit)}
                          y2={y(limit)}
                          className="stroke-danger"
                          strokeWidth="1"
                          strokeDasharray="4 2"
                        />
                        <line
                          data-forecast-threshold-line
                          x1={2}
                          x2={width - 2}
                          y1={y((limit * threshold) / 100)}
                          y2={y((limit * threshold) / 100)}
                          className="stroke-warn"
                          strokeWidth="1"
                          strokeDasharray="2 2"
                        />
                      </>
                    )}
                    <polyline
                      data-forecast-series-history
                      points={historyLine}
                      fill="none"
                      strokeWidth="1.4"
                      className="stroke-accent"
                    />
                    <polyline
                      data-forecast-series-projection
                      points={projectionLine}
                      fill="none"
                      strokeWidth="1.4"
                      strokeDasharray="3 2"
                      className="stroke-warn"
                    />
                  </svg>
                )
              })()}
            </div>
          )
        })}
      </div>
    </section>
  )
}
