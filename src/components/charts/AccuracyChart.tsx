import { formatNumber, useI18n } from '../../i18n'
import { cx } from '../../lib/cx'
import { DIAGRAM_FONT, useDraw } from '../diagrams/useDraw'

/*
  Blind first-run accuracy on the nine fresh measurement sets (control4 to
  control12). The desktop chart is an SVG column chart; on narrow screens the
  same sets stack vertically as rows with full-width bars. Values come from
  src/accuracy-data.ts. Bars grow once when the chart reaches the viewport and
  sit still under prefers-reduced-motion. Every colour is a token from the page
  palette.
*/
export type AccuracyDatum = {
  id: string
  style: string
  value: number
  display: string
  queries: string
  noTool: string
  date: string
}

const TONE = [
  { bar: 'var(--color-warn)', text: 'var(--color-warn)' },
  { bar: 'var(--color-amber)', text: 'var(--color-amber)' },
  { bar: 'var(--color-brand)', text: 'var(--color-brand-text)' },
  { bar: 'var(--color-proof)', text: 'var(--color-proof)' },
  { bar: 'var(--color-soft)', text: 'var(--color-fg)' },
  { bar: 'var(--color-muted)', text: 'var(--color-muted)' },
] as const

export function AccuracyChart({
  data,
  title,
  desc,
  className,
}: {
  data: AccuracyDatum[]
  title: string
  desc: string
  className?: string
}) {
  const { lang } = useI18n()
  const { ref, drawn } = useDraw<HTMLDivElement>(900)

  const width = 720
  const height = 318
  const left = 50
  const right = 704
  const top = 38
  const bottom = 232
  const plotWidth = right - left
  const plotHeight = bottom - top
  const slot = plotWidth / Math.max(data.length, 1)
  const barWidth = Math.min(56, slot * 0.46)
  const ticks = [0, 0.5, 1]
  const yFor = (value: number) => bottom - value * plotHeight
  const tickText = (value: number) => (value === 0 ? '0' : formatNumber(value, lang, 1))

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-accuracy-chart>
      <svg
        role="img"
        aria-labelledby="accuracy-chart-title accuracy-chart-desc"
        viewBox={`0 0 ${width} ${height}`}
        className="hidden h-auto w-full md:block"
      >
        <title id="accuracy-chart-title">{title}</title>
        <desc id="accuracy-chart-desc">{desc}</desc>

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
          const tone = TONE[i % TONE.length]!
          const delay = i * 80
          const transition = `y 760ms cubic-bezier(.4, 0, .2, 1) ${delay}ms, height 760ms cubic-bezier(.4, 0, .2, 1) ${delay}ms`
          return (
            <g key={item.id} data-accuracy-set={item.id}>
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
                y={y - 9}
                textAnchor="middle"
                fill={tone.text}
                fontFamily={DIAGRAM_FONT}
                fontSize="17"
                fontWeight="600"
                style={{
                  opacity: drawn ? 1 : 0,
                  transition: `opacity 380ms ease-out ${delay + 240}ms`,
                }}
              >
                {item.display}
              </text>
              <text
                x={centre}
                y={bottom + 21}
                textAnchor="middle"
                fill="var(--color-fg)"
                fontFamily={DIAGRAM_FONT}
                fontSize="12.5"
              >
                {item.id}
              </text>
              <text
                x={centre}
                y={bottom + 38}
                textAnchor="middle"
                fill="var(--color-muted)"
                fontFamily={DIAGRAM_FONT}
                fontSize="10.5"
              >
                {item.queries}
              </text>
              <text
                x={centre}
                y={bottom + 54}
                textAnchor="middle"
                fill="var(--color-faint)"
                fontFamily={DIAGRAM_FONT}
                fontSize="9.5"
              >
                {item.date}
              </text>
            </g>
          )
        })}
      </svg>

      <ol className="border-t border-line md:hidden" aria-label={title}>
        {data.map((item, i) => {
          const tone = TONE[i % TONE.length]!
          return (
            <li key={item.id} data-accuracy-set={item.id} className="border-b border-line py-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <p className="t-mono text-[13px] text-fg">{item.id}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.3] text-muted">{item.style}</p>
                </div>
                <p className="shrink-0 t-h3 tabular-nums" style={{ color: tone.text }}>
                  {item.display}
                </p>
              </div>
              <span aria-hidden className="mt-2.5 block h-2.5 overflow-hidden rounded-full bg-raised/70">
                <span
                  className="block h-full origin-left rounded-full"
                  style={{
                    width: `${Math.max(3, item.value * 100)}%`,
                    background: tone.bar,
                    transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                    transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${i * 80}ms`,
                  }}
                />
              </span>
              <p className="mt-2 flex flex-wrap gap-x-2 gap-y-0.5 t-mono text-[12px] leading-[1.45] text-faint">
                <span>{item.queries}</span>
                <span aria-hidden>·</span>
                <span>{item.noTool}</span>
                <span aria-hidden>·</span>
                <span>{item.date}</span>
              </p>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
