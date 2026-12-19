import { cx } from '../../lib/cx'
import { useDraw } from '../diagrams/useDraw'

/*
  R226 demo KPI change percent. Values come from src/improvement-data.ts and
  the committed R226 demo output; the inputs are example values and the tool
  computes every delta. Bars grow once when the chart reaches the viewport and
  sit still under prefers-reduced-motion (useDraw). Colours are page palette
  tokens, and the text labels repeat every value so the image is not the only
  source of the numbers.
*/
export type ImprovementDeltaDatum = {
  id: string
  label: string
  value: number
  display: string
  good: boolean
}

export function ImprovementDeltaChart({
  data,
  title,
  desc,
  className,
}: {
  data: ImprovementDeltaDatum[]
  title: string
  desc: string
  className?: string
}) {
  const { ref, drawn } = useDraw<HTMLDivElement>(800)
  const max = Math.max(1, ...data.map((item) => Math.abs(item.value)))

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-improvement-chart>
      <div role="img" aria-label={`${title}. ${desc}`} className="grid gap-3">
        {data.map((item, i) => {
          const negative = item.value < 0
          const half = (Math.abs(item.value) / max) * 50
          const colour = item.good ? 'var(--color-proof)' : 'var(--color-warn)'
          return (
            <div key={item.id} data-improvement-kpi={item.id} className="min-w-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words t-mono text-[12px] leading-[1.3] text-muted">{item.label}</span>
                <span className="shrink-0 t-mono text-[14px] font-semibold tabular-nums" style={{ color: colour }}>
                  {item.display}
                </span>
              </div>
              <div aria-hidden className="relative mt-1.5 h-2.5 overflow-hidden rounded-full bg-raised/70">
                <span className="absolute inset-y-0 left-1/2 w-px bg-line-strong" />
                <span
                  className="absolute inset-y-0 rounded-full"
                  style={{
                    left: negative ? `${50 - half}%` : '50%',
                    width: `${Math.max(1.5, half)}%`,
                    background: colour,
                    transformOrigin: negative ? 'right center' : 'left center',
                    transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                    transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${i * 90}ms`,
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
