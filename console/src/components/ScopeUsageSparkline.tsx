import { __t } from '../lib/i18n'

export interface UsageSample {
  at: string
  calls: number
  tokens: number
  usd: number
}

interface ScopeUsageSparklineProps {
  scopeType: 'group' | 'model' | 'tool'
  scopeName: string
  samples: UsageSample[]
  limitCalls?: number | null
  limitTokens?: number | null
  limitUsd?: number | null
}

/** R553: small pure-SVG usage sparkline from sampled scope counters. */
export default function ScopeUsageSparkline({
  scopeType,
  scopeName,
  samples,
  limitCalls,
  limitTokens,
  limitUsd,
}: ScopeUsageSparklineProps) {
  const points = samples.slice(-24)
  const metric = limitCalls !== undefined && limitCalls !== null
    ? 'calls'
    : limitTokens !== undefined && limitTokens !== null
      ? 'tokens'
      : limitUsd !== undefined && limitUsd !== null
        ? 'usd'
        : 'calls'
  const limit = metric === 'calls' ? limitCalls ?? null : metric === 'tokens' ? limitTokens ?? null : limitUsd ?? null
  const values = points.map((sample) => (metric === 'calls' ? sample.calls : metric === 'tokens' ? sample.tokens : sample.usd))
  const maxValue = Math.max(limit ?? 0, ...values, 1)
  const width = 168
  const height = 34
  const gap = 2
  const barWidth = points.length > 0 ? Math.max(2, (width - gap * (points.length - 1)) / points.length) : 0
  const last = values[values.length - 1] ?? 0
  const lastPct = limit && limit > 0 ? Math.min(999, Math.round((last / limit) * 100)) : null
  return (
    <div
      className="flex flex-wrap items-center gap-2"
      data-usage-sparkline={`${scopeType}:${scopeName}`}
      data-sample-count={points.length}
      data-metric={metric}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={__t('r553.budget.sparkline', { 0: `${scopeType}:${scopeName}` })}
        className="shrink-0 overflow-visible"
      >
        {points.length === 0 ? (
          <line x1="0" y1={height - 2} x2={width} y2={height - 2} className="stroke-line" strokeWidth="1" />
        ) : (
          points.map((sample, index) => {
            const value = values[index] ?? 0
            const barHeight = Math.max(1, Math.round((value / maxValue) * (height - 4)))
            const x = index * (barWidth + gap)
            return (
              <rect
                key={`${sample.at}-${index}`}
                data-sample-index={index}
                x={x}
                y={height - barHeight}
                width={barWidth}
                height={barHeight}
                className={limit && value >= limit ? 'fill-danger' : 'fill-accent'}
                opacity={0.55 + 0.45 * ((index + 1) / points.length)}
              >
                <title>{`${sample.at} · ${metric}=${value}`}</title>
              </rect>
            )
          })
        )}
      </svg>
      <span className="font-mono text-micro text-muted-ink">
        {__t('r553.budget.sparklineSummary', {
          0: String(metric),
          1: String(points.length),
          2: lastPct === null ? '-' : `${lastPct}%`,
        })}
      </span>
    </div>
  )
}
