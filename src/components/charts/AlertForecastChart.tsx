import { formatNumber, useI18n } from '../../i18n'
import { cx } from '../../lib/cx'
import { useDraw } from '../diagrams/useDraw'

/*
  R223 cost alerts with forecast. The two rows come from the sample token
  budgets already shipped in src/mcp-apps-data.ts (sample data from the R210
  /api/token-budgets payload). Each row shows used percent and linear forecast
  percent of the token limit; the warning marker is the configured warningPct.
  Bars grow once when the chart reaches the viewport and sit still under
  prefers-reduced-motion (useDraw). Colours are page palette tokens.
*/
export type AlertForecastDatum = {
  id: string
  label: string
  period: string
  usedPct: number
  projectedPct: number
  usedTokens: number
  limitTokens: number
  warningPct: number
  willExceed: boolean
}

export function AlertForecastChart({
  data,
  title,
  desc,
  labels,
  className,
}: {
  data: AlertForecastDatum[]
  title: string
  desc: string
  labels: { used: string; projected: string; limit: string; warning: string; over: string; ok: string }
  className?: string
}) {
  const { lang } = useI18n()
  const { ref, drawn } = useDraw<HTMLDivElement>(800)
  const pctText = (value: number) => `${formatNumber(value, lang, Number.isInteger(value) ? 0 : 1)}%`
  const num = (value: number) => formatNumber(value, lang)

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-alert-forecast-chart>
      <div role="img" aria-label={`${title}. ${desc}`} className="grid gap-5">
        {data.map((row, rowIndex) => {
          const colour = row.willExceed ? 'var(--color-warn)' : 'var(--color-proof)'
          return (
            <div key={row.id} data-forecast-sample={row.id} className="min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="min-w-0 break-words t-mono text-[12px] leading-[1.3] text-fg">
                  {row.label} <span className="text-faint">· {row.period}</span>
                </p>
                <span className="shrink-0 t-mono text-[11px] uppercase tracking-[0.06em]" style={{ color: colour }}>
                  {row.willExceed ? labels.over : labels.ok}
                </span>
              </div>

              <div className="mt-2 grid gap-1.5">
                <div className="grid grid-cols-[4.4rem_minmax(0,1fr)_3.8rem] items-center gap-2">
                  <span className="t-mono text-[11px] leading-[1.2] text-faint">{labels.used}</span>
                  <span aria-hidden className="relative block h-2.5 min-w-0 overflow-hidden rounded-full bg-raised/70">
                    <span
                      className="absolute inset-y-0 left-0 rounded-full"
                      style={{
                        width: `${Math.min(100, row.usedPct)}%`,
                        background: 'var(--color-brand)',
                        transformOrigin: 'left center',
                        transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                        transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${rowIndex * 100}ms`,
                      }}
                    />
                  </span>
                  <span className="text-right t-mono text-[11px] tabular-nums text-brand-text">{pctText(row.usedPct)}</span>
                </div>
                <div className="grid grid-cols-[4.4rem_minmax(0,1fr)_3.8rem] items-center gap-2">
                  <span className="t-mono text-[11px] leading-[1.2] text-faint">{labels.projected}</span>
                  <span aria-hidden className="relative block h-2.5 min-w-0 overflow-hidden rounded-full bg-raised/70">
                    <span
                      className="absolute inset-y-0 left-0 rounded-full"
                      style={{
                        width: `${Math.min(100, row.projectedPct)}%`,
                        background: colour,
                        transformOrigin: 'left center',
                        transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                        transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${rowIndex * 100 + 90}ms`,
                      }}
                    />
                    <span
                      className="absolute inset-y-0 w-px bg-fg/70"
                      style={{ left: `${Math.min(100, row.warningPct)}%` }}
                    />
                  </span>
                  <span className="text-right t-mono text-[11px] tabular-nums" style={{ color: colour }}>
                    {pctText(row.projectedPct)}
                  </span>
                </div>
              </div>

              <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 t-mono text-[10px] leading-[1.3] text-faint">
                <span>{labels.limit}: {num(row.limitTokens)}</span>
                <span>{labels.warning}: {pctText(row.warningPct)}</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
