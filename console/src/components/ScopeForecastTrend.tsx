import type { BudgetHistoryForecast, BudgetHistoryPoint } from '../lib/budget-history'
import { __t } from '../lib/i18n'

export interface ScopeForecastTrendEntry {
  scopeType: 'group' | 'model' | 'tool'
  scopeName: string
  history: BudgetHistoryPoint[]
  historyForecast?: BudgetHistoryForecast | null
  forecastThresholdPct?: number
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
            </div>
          )
        })}
      </div>
    </section>
  )
}
