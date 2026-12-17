import { formatNumber, useI18n } from '../../i18n'
import { cx } from '../../lib/cx'
import { useDraw } from '../diagrams/useDraw'

/*
  control12 comparison: the blind baseline first run and the after-fix rerun
  side by side. Each metric gets two bars (baseline in warn, after fix in
  proof). Values come from src/accuracy-data.ts, which check-facts validates
  against control12.json and the committed reports.
*/
export type Control12Metric = {
  key: string
  label: string
  baseline: number
  baselineDisplay: string
  afterFix: number
  afterFixDisplay: string
}

export function Control12Chart({
  metrics,
  baselineLabel,
  afterFixLabel,
  title,
  desc,
  className,
}: {
  metrics: Control12Metric[]
  baselineLabel: string
  afterFixLabel: string
  title: string
  desc: string
  className?: string
}) {
  const { lang } = useI18n()
  const { ref, drawn } = useDraw<HTMLDivElement>(900)
  const pct = (value: number) => `${formatNumber(value * 100, lang, 1)}%`

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-control12-chart>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h4 className="t-body font-semibold text-fg">{title}</h4>
        <p className="t-mono text-[11px] text-faint">0 – 100%</p>
      </div>
      <p className="mt-2 t-body-sm leading-[1.45] text-muted">{desc}</p>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 t-mono text-[11px] text-muted">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-warn" />
          {baselineLabel}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-proof" />
          {afterFixLabel}
        </li>
      </ul>
      <ul className="mt-4 grid gap-4">
        {metrics.map((metric, i) => {
          const delay = i * 100
          return (
            <li key={metric.key} data-control12-metric={metric.key}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="t-mono text-[12px] uppercase tracking-[0.06em] text-fg">{metric.label}</p>
                <p className="t-mono text-[12px] tabular-nums text-muted">
                  {metric.baselineDisplay} <span aria-hidden>→</span>{' '}
                  <span className="text-proof">{metric.afterFixDisplay}</span>
                </p>
              </div>
              <p className="sr-only">
                {baselineLabel}: {metric.baselineDisplay} ({pct(metric.baseline)}); {afterFixLabel}:{' '}
                {metric.afterFixDisplay} ({pct(metric.afterFix)}).
              </p>
              <div aria-hidden className="mt-1.5 grid gap-1.5">
                <span className="block h-2.5 overflow-hidden rounded-full bg-raised/70">
                  <span
                    className="block h-full origin-left rounded-full bg-warn/80"
                    style={{
                      width: `${Math.max(3, metric.baseline * 100)}%`,
                      transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                      transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${delay}ms`,
                    }}
                  />
                </span>
                <span className="block h-2.5 overflow-hidden rounded-full bg-raised/70">
                  <span
                    className="block h-full origin-left rounded-full bg-proof"
                    style={{
                      width: `${Math.max(3, metric.afterFix * 100)}%`,
                      transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                      transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${delay + 80}ms`,
                    }}
                  />
                </span>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
