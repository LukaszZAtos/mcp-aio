import { formatNumber, useI18n } from '../../i18n'
import { cx } from '../../lib/cx'
import { DIAGRAM_FONT, useDraw } from '../diagrams/useDraw'

/*
  First-result accuracy of tool_search on successive chunks of the R54 local
  usage-learning simulation. The desktop chart is an SVG column chart; on narrow
  screens the same chunks stack as compact rows with full-width bars. Values
  come from src/learning-data.ts. Bars grow once when the chart reaches the
  viewport and sit still under prefers-reduced-motion. Every colour is a token
  from the page palette, and the bar colour follows the accuracy level.
*/
export type LearningDatum = {
  chunk: number
  label: string
  value: number
  display: string
}

const toneFor = (value: number) => {
  if (value >= 0.9) return { bar: 'var(--color-proof)', text: 'var(--color-proof)' }
  if (value >= 0.8) return { bar: 'var(--color-brand)', text: 'var(--color-brand-text)' }
  if (value >= 0.7) return { bar: 'var(--color-amber)', text: 'var(--color-amber)' }
  return { bar: 'var(--color-warn)', text: 'var(--color-warn)' }
}

export function LearningChart({
  data,
  title,
  desc,
  className,
}: {
  data: LearningDatum[]
  title: string
  desc: string
  className?: string
}) {
  const { lang } = useI18n()
  const { ref, drawn } = useDraw<HTMLDivElement>(900)

  const width = 720
  const height = 300
  const left = 46
  const right = 704
  const top = 36
  const bottom = 230
  const plotWidth = right - left
  const plotHeight = bottom - top
  const slot = plotWidth / Math.max(data.length, 1)
  const barWidth = Math.min(38, slot * 0.56)
  const ticks = [0, 0.5, 1]
  const yFor = (value: number) => bottom - value * plotHeight
  const tickText = (value: number) => `${formatNumber(value * 100, lang)}%`

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-learning-chart>
      <svg
        role="img"
        aria-labelledby="learning-chart-title learning-chart-desc"
        viewBox={`0 0 ${width} ${height}`}
        className="hidden h-auto w-full md:block"
      >
        <title id="learning-chart-title">{title}</title>
        <desc id="learning-chart-desc">{desc}</desc>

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
              <text
                x={left - 10}
                y={y + 4}
                textAnchor="end"
                fill="var(--color-faint)"
                fontFamily={DIAGRAM_FONT}
                fontSize="12"
              >
                {tickText(tick)}
              </text>
            </g>
          )
        })}

        {data.map((item, i) => {
          const centre = left + slot * (i + 0.5)
          const x = centre - barWidth / 2
          const fullHeight = Math.max(4, item.value * plotHeight)
          const y = bottom - fullHeight
          const tone = toneFor(item.value)
          const delay = i * 60
          const transition = `y 700ms cubic-bezier(.4, 0, .2, 1) ${delay}ms, height 700ms cubic-bezier(.4, 0, .2, 1) ${delay}ms`
          return (
            <g key={item.chunk} data-learning-chunk={item.chunk}>
              <rect
                x={x}
                y={top}
                width={barWidth}
                height={plotHeight}
                rx="4"
                fill="var(--color-raised)"
                opacity="0.55"
              />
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
                y={y - 10}
                textAnchor="middle"
                fill={tone.text}
                fontFamily={DIAGRAM_FONT}
                fontSize="13.5"
                fontWeight="600"
                style={{
                  opacity: drawn ? 1 : 0,
                  transition: `opacity 340ms ease-out ${delay + 220}ms`,
                }}
              >
                {item.display}
              </text>
              <text
                x={centre}
                y={bottom + 22}
                textAnchor="middle"
                fill="var(--color-muted)"
                fontFamily={DIAGRAM_FONT}
                fontSize="12.5"
              >
                {item.chunk}
              </text>
            </g>
          )
        })}
      </svg>

      <ol className="border-t border-line md:hidden" aria-label={title}>
        {data.map((item, i) => {
          const tone = toneFor(item.value)
          return (
            <li key={item.chunk} data-learning-chunk={item.chunk} className="flex items-center gap-3 border-b border-line py-2">
              <span className="w-[5.2rem] shrink-0 t-mono text-[12px] leading-[1.3] text-muted">{item.label}</span>
              <span aria-hidden className="block h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-raised/70">
                <span
                  className="block h-full origin-left rounded-full"
                  style={{
                    width: `${Math.max(3, item.value * 100)}%`,
                    background: tone.bar,
                    transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                    transition: `transform 700ms cubic-bezier(.4, 0, .2, 1) ${i * 60}ms`,
                  }}
                />
              </span>
              <span className="w-11 shrink-0 text-right t-mono text-[13px] tabular-nums" style={{ color: tone.text }}>
                {item.display}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
