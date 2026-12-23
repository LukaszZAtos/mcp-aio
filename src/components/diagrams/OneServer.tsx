import { CLIENT_PROFILES } from '../../profile-data'
import { useLazyCopy } from '../../i18n/useLazyCopy'
import { RichText } from '../RichText'
import { DIAGRAM_FONT, DIAGRAM_TITLE_FONT, drawStyle, fadeStyle, useDraw } from './useDraw'

/*
  Seven client profiles are seven ways in, not seven servers. Every line lands
  on the same process, and the process answers with the one catalogue count.
  The names come from src/profile-data.ts, the counts from src/facts.ts.
*/
export function OneServer({ className }: { className?: string }) {
  const lazy = useLazyCopy()
  const { ref, drawn } = useDraw<SVGSVGElement>(820)
  if (!lazy) return null
  const d = lazy.diagrams.oneServer
  const profiles = CLIENT_PROFILES
  const step = 70
  const top = 34
  const height = top + (profiles.length - 1) * step + 60

  return (
    <figure className={className ?? 'min-w-0'}>
      <div className="rounded-card bg-page px-3 py-4 ring-1 ring-inset ring-line sm:px-6 sm:py-6">
        <svg ref={ref} role="img" aria-labelledby="fan-title fan-desc" viewBox={`0 0 720 ${height}`} className="block h-auto w-full">
          <title id="fan-title">{d.title}</title>
          <desc id="fan-desc">{d.desc}</desc>

          <defs>
            <marker id="fan-head" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 L12 6 L0 12 z" fill="var(--color-brand)" />
            </marker>
          </defs>

          {profiles.map((p, i) => {
            const y = top + i * step
            return (
              <g key={p.id}>
                <circle cx="26" cy={y} r="7" fill="var(--color-brand)" style={fadeStyle(drawn, i)} />
                <text x="46" y={y + 9} fill="var(--color-fg)" fontFamily={DIAGRAM_FONT} fontSize="30" style={fadeStyle(drawn, i)}>
                  {p.id}
                </text>
                <path
                  d={`M280 ${y} C 360 ${y}, 380 ${height / 2}, 454 ${height / 2}`}
                  stroke="var(--color-brand)"
                  strokeWidth="1.6"
                  strokeOpacity="0.55"
                  fill="none"
                  markerEnd="url(#fan-head)"
                  pathLength={1}
                  style={drawStyle(drawn, i + 2, 720)}
                />
              </g>
            )
          })}

          <g>
            <rect x="458" y={height / 2 - 92} width="252" height="184" rx="16" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
            <rect x="458" y={height / 2 - 92} width="5" height="184" rx="2.5" fill="var(--color-brand)" />
            <text x="486" y={height / 2 - 40} fill="var(--color-fg)" fontFamily={DIAGRAM_TITLE_FONT} fontSize={d.server.length > 10 ? 28 : 34} fontWeight="500">
              {d.server}
            </text>
            <text
              x="486"
              y={height / 2 + 8}
              fill="var(--color-brand-text)"
              fontFamily={DIAGRAM_FONT}
              fontSize={d.tools.length > 14 ? 22 : d.tools.length > 11 ? 26 : 34}
            >
              {d.tools}
            </text>
            <text x="486" y={height / 2 + 44} fill="var(--color-muted)" fontFamily={DIAGRAM_FONT} fontSize={d.groups.length > 12 ? 26 : 30}>
              {d.groups}
            </text>
            <text x="486" y={height / 2 + 76} fill="var(--color-faint)" fontFamily={DIAGRAM_FONT} fontSize="30">
              {d.folder}
            </text>
          </g>
        </svg>
      </div>
      <figcaption className="mt-2.5 t-body-sm text-faint">
        <RichText text={d.caption} codeClassName="t-mono" />
      </figcaption>
    </figure>
  )
}
