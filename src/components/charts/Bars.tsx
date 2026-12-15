import { cx } from '../../lib/cx'
import { DIAGRAM_FONT, drawStyle, fadeStyle, useDraw } from '../diagrams/useDraw'

/*
  A plain horizontal bar chart, drawn by hand. Real values only: the caller
  passes the numbers and the label it wants printed, and the table under the
  chart carries the same numbers in text. Bars grow once, when the figure
  reaches the viewport; nothing moves under reduced motion. Labels are 31 units
  in a 720 wide box, so they stay readable on a 375 px screen, and the label
  column is wide enough for the longest one.
*/
export type Bar = { label: string; value: number; display: string; tone?: 'brand' | 'proof' | 'amber' | 'faint' }

const COLOUR = {
  brand: 'var(--color-brand)',
  proof: 'var(--color-proof)',
  amber: 'var(--color-amber)',
  faint: 'var(--color-faint)',
} as const

export function Bars({
  bars,
  max,
  titleId,
  title,
  className,
  unit,
  log = false,
}: {
  bars: Bar[]
  max: number
  titleId: string
  title: string
  className?: string
  unit?: string
  /* A log scale, when one profile is two orders of magnitude below another. */
  log?: boolean
}) {
  const { ref, drawn } = useDraw<SVGSVGElement>(820)
  const row = 58
  const height = bars.length * row + 16
  const left = 252
  const span = 292

  return (
    <div className={cx('min-w-0', className)}>
      <svg ref={ref} role="img" aria-labelledby={`${titleId} ${titleId}-desc`} viewBox={`0 0 720 ${height}`} className="block h-auto w-full">
        <title id={titleId}>{title}</title>
        <desc id={`${titleId}-desc`}>
          {bars.map((b) => `${b.label}: ${b.display}${unit ? ` ${unit}` : ''}`).join('. ')}.
        </desc>

        {bars.map((b, i) => {
          const y = 8 + i * row
          const ratio = log ? Math.log10(b.value) / Math.log10(max) : b.value / max
          const w = Math.max(3, ratio * span)
          return (
            <g key={b.label}>
              <text x="0" y={y + 24} fill="var(--color-fg)" fontFamily={DIAGRAM_FONT} fontSize="31">
                {b.label}
              </text>
              <rect x={left} y={y + 5} width={span} height="26" rx="4" fill="var(--color-raised)" opacity="0.7" />
              <rect
                x={left}
                y={y + 5}
                width={drawn ? w : 0}
                height="26"
                rx="4"
                fill={COLOUR[b.tone ?? 'brand']}
                style={{ transition: `width 820ms cubic-bezier(.4, 0, .2, 1) ${i * 90}ms` }}
              />
              <text x="700" y={y + 24} textAnchor="end" fill="var(--color-brand-text)" fontFamily={DIAGRAM_FONT} fontSize="31" style={fadeStyle(drawn, i + 1)}>
                {b.display}
              </text>
            </g>
          )
        })}

        <line x1={left} x2={left + span} y1={height - 6} y2={height - 6} stroke="var(--color-line-strong)" pathLength={1} style={drawStyle(drawn, 0, 500)} />
      </svg>
    </div>
  )
}

/*
  The glowing dots are not decoration: one dot is one suite. Six rows of
  fourteen, then the remaining dots that make the suite count.
*/
export function SuiteMatrix({ count, titleId, className }: { count: number; titleId: string; className?: string }) {
  const { ref, drawn } = useDraw<SVGSVGElement>(900)
  const cols = 14
  const rows = Math.ceil(count / cols)
  const height = rows * 44 + 10

  return (
    <div className={cx('min-w-0', className)}>
      <svg ref={ref} role="img" aria-labelledby={`${titleId} ${titleId}-desc`} viewBox={`0 0 720 ${height}`} className="block h-auto w-full">
        <title id={titleId}>{count} test suites, one dot each</title>
        <desc id={`${titleId}-desc`}>{count} dots, one for each suite the repository runs on every push to main.</desc>
        {Array.from({ length: count }).map((_, i) => {
          const x = 22 + (i % cols) * 50
          const y = 22 + Math.floor(i / cols) * 44
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r="11"
              fill="var(--color-brand)"
              style={{ opacity: drawn ? 1 : 0, transition: `opacity 260ms ease-out ${i * 6}ms` }}
            />
          )
        })}
      </svg>
    </div>
  )
}
