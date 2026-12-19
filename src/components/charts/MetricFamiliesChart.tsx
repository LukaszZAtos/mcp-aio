import { formatNumber, useI18n } from '../../i18n'
import { cx } from '../../lib/cx'
import { useDraw } from '../diagrams/useDraw'

/*
  R241 observability chart. Bars show how many Prometheus metric families of
  each type exist in the R230 source and runbook (4 counters, 1 histogram,
  1 gauge). These are counts of repository definitions, not live scrape
  values. Bars grow once on view and sit still under prefers-reduced-motion
  through useDraw; colours are page palette tokens.
*/
export type MetricFamilyDatum = {
  type: 'counter' | 'histogram' | 'gauge'
  label: string
  count: number
}

export function MetricFamiliesChart({
  data,
  title,
  desc,
  className,
}: {
  data: MetricFamilyDatum[]
  title: string
  desc: string
  className?: string
}) {
  const { lang } = useI18n()
  const { ref, drawn } = useDraw<HTMLDivElement>(800)
  const max = Math.max(1, ...data.map((row) => row.count))
  const colours = { counter: 'var(--color-brand)', histogram: 'var(--color-proof)', gauge: 'var(--color-warn)' } as const

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-metrics-chart>
      <div role="img" aria-label={`${title}. ${desc}`} className="grid gap-3">
        {data.map((row, index) => {
          const colour = colours[row.type]
          return (
          <div key={row.type} data-metric-type={row.type} data-metric-count={row.count} className="min-w-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 break-words t-mono text-[12px] leading-[1.3] text-muted">{row.label}</span>
              <span className="shrink-0 t-mono text-[14px] font-semibold tabular-nums" style={{ color: colour }}>
                {formatNumber(row.count, lang)}
              </span>
            </div>
            <div aria-hidden className="relative mt-1.5 h-2.5 overflow-hidden rounded-full bg-raised/70">
              <span
                className="absolute inset-y-0 left-0 rounded-full"
                style={{
                  width: `${(row.count / max) * 100}%`,
                  background: colour,
                  transformOrigin: 'left center',
                  transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                  transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${index * 90}ms`,
                }}
              />
            </div>
          </div>
          )
        })}
      </div>
    </div>
  )
}
