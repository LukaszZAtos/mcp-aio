import { formatNumber, useI18n } from '../../i18n'
import { cx } from '../../lib/cx'
import { DIAGRAM_FONT, useDraw } from '../diagrams/useDraw'

/*
  R231 / T27 frozen task set: 17 tasks across five categories. Values come
  from src/quality-eval-data.ts, checked against the committed JSON and .sha256.
  Bars grow once when the chart reaches the viewport and sit still under
  prefers-reduced-motion (useDraw). Colours are page palette tokens.
*/
export type TaskSetDatum = {
  id: string
  label: string
  value: number
  display: string
}

const TONE = [
  { bar: 'var(--color-brand)', text: 'var(--color-brand-text)' },
  { bar: 'var(--color-proof)', text: 'var(--color-proof)' },
  { bar: 'var(--color-amber)', text: 'var(--color-amber)' },
  { bar: 'var(--color-warn)', text: 'var(--color-warn)' },
  { bar: 'var(--color-soft)', text: 'var(--color-fg)' },
] as const

export function TaskSetChart({
  data,
  title,
  desc,
  axisLabel,
  className,
}: {
  data: TaskSetDatum[]
  title: string
  desc: string
  axisLabel: string
  className?: string
}) {
  const { lang } = useI18n()
  const { ref, drawn } = useDraw<HTMLDivElement>(900)
  const max = Math.max(1, ...data.map((item) => item.value))
  const top = 34
  const bottom = 228
  const left = 42
  const right = 704
  const width = 720
  const height = 300
  const plotHeight = bottom - top
  const slot = (right - left) / Math.max(data.length, 1)
  const barWidth = Math.min(64, slot * 0.46)
  const yFor = (value: number) => bottom - value * plotHeight
  const ticks = [0, Math.ceil(max / 2), max]

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-task-set-chart>
      <svg
        role="img"
        aria-labelledby="task-set-chart-title task-set-chart-desc"
        viewBox={`0 0 ${width} ${height}`}
        className="hidden h-auto w-full md:block"
      >
        <title id="task-set-chart-title">{title}</title>
        <desc id="task-set-chart-desc">{desc}</desc>

        {ticks.map((tick) => {
          const y = yFor(tick)
          return (
            <g key={tick}>
              <line
                x1={left}
                x2={right}
                y1={y}
                y2={y}
                stroke={tick === 0 ? 'var(--color-line-strong)' : 'var(--color-line)'}
                strokeDasharray={tick === 0 ? undefined : '3 5'}
              />
              <text x={left - 10} y={y + 4} textAnchor="end" fill="var(--color-faint)" fontFamily={DIAGRAM_FONT} fontSize="12">
                {formatNumber(tick, lang)}
              </text>
            </g>
          )
        })}

        <text x={left} y={16} fill="var(--color-faint)" fontFamily={DIAGRAM_FONT} fontSize="11">
          {axisLabel}
        </text>

        {data.map((item, i) => {
          const centre = left + slot * (i + 0.5)
          const x = centre - barWidth / 2
          const fullHeight = Math.max(4, (item.value / max) * plotHeight)
          const y = bottom - fullHeight
          const tone = TONE[i % TONE.length]!
          const delay = i * 80
          const transition = `y 760ms cubic-bezier(.4, 0, .2, 1) ${delay}ms, height 760ms cubic-bezier(.4, 0, .2, 1) ${delay}ms`
          return (
            <g key={item.id} data-task-category={item.id}>
              <rect x={x} y={top} width={barWidth} height={plotHeight} rx="4" fill="var(--color-raised)" opacity="0.55" />
              <rect
                x={x}
                y={drawn ? y : bottom}
                width={barWidth}
                height={drawn ? fullHeight : 0}
                rx="4"
                fill={tone.bar}
                style={{ transition }}
              />
              <text
                x={centre}
                y={y - 9}
                textAnchor="middle"
                fill={tone.text}
                fontFamily={DIAGRAM_FONT}
                fontSize="17"
                fontWeight="600"
                style={{ opacity: drawn ? 1 : 0, transition: `opacity 380ms ease-out ${delay + 240}ms` }}
              >
                {item.display}
              </text>
              <text x={centre} y={bottom + 24} textAnchor="middle" fill="var(--color-fg)" fontFamily={DIAGRAM_FONT} fontSize="12">
                {item.label}
              </text>
            </g>
          )
        })}
      </svg>

      <ol className="border-t border-line md:hidden" aria-label={title}>
        {data.map((item, i) => {
          const tone = TONE[i % TONE.length]!
          return (
            <li key={item.id} data-task-category={item.id} className="border-b border-line py-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 t-body-sm leading-[1.3] text-muted">{item.label}</p>
                <p className="shrink-0 t-h3 tabular-nums" style={{ color: tone.text }}>
                  {item.display}
                </p>
              </div>
              <span aria-hidden className="mt-2.5 block h-2.5 overflow-hidden rounded-full bg-raised/70">
                <span
                  className="block h-full origin-left rounded-full"
                  style={{
                    width: `${Math.max(6, (item.value / max) * 100)}%`,
                    background: tone.bar,
                    transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                    transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${i * 80}ms`,
                  }}
                />
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
