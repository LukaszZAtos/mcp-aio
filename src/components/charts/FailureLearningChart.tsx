import { cx } from '../../lib/cx'
import { useDraw } from '../diagrams/useDraw'

/*
  Two horizontal bars comparing failed calls without and with the R69
  failure-correction hints. Values come from src/learning-data.ts. Bars grow
  once when the chart reaches the viewport and sit still under
  prefers-reduced-motion. The chart is one labelled image for assistive
  technology; the labels and numbers are in its description.
*/
export type FailureLearningBar = {
  key: 'before' | 'after'
  label: string
  value: number
  display: string
  tone: 'warn' | 'proof'
}

const TONE: Record<FailureLearningBar['tone'], string> = {
  warn: 'var(--color-warn)',
  proof: 'var(--color-proof)',
}

export function FailureLearningChart({
  bars,
  title,
  desc,
  className,
}: {
  bars: FailureLearningBar[]
  title: string
  desc: string
  className?: string
}) {
  const { ref, drawn } = useDraw<HTMLDivElement>(700)
  const max = Math.max(...bars.map((bar) => bar.value), 1)

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-failure-learning-chart>
      <div role="img" aria-label={`${title}. ${desc}`} className="grid gap-3">
        {bars.map((bar, i) => (
          <div key={bar.key} data-failure-learning={bar.key} className="min-w-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="t-mono text-[12px] leading-[1.3] text-muted">{bar.label}</span>
              <span className="t-mono text-[15px] font-semibold tabular-nums" style={{ color: TONE[bar.tone] }}>
                {bar.display}
              </span>
            </div>
            <div aria-hidden className="mt-1.5 h-3 overflow-hidden rounded-full bg-raised/70">
              <span
                className="block h-full origin-left rounded-full"
                style={{
                  width: `${Math.max(4, (bar.value / max) * 100)}%`,
                  background: TONE[bar.tone],
                  transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                  transition: `transform 700ms cubic-bezier(.4, 0, .2, 1) ${i * 140}ms`,
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
