import { useLazyCopy } from '../../i18n/useLazyCopy'
import { DIAGRAM_FONT, DIAGRAM_TITLE_FONT, drawStyle, fadeStyle, useDraw } from './useDraw'

/*
  What control looks like when it is not a promise: a request, a policy check,
  an action or a refusal, and a receipt either way. The fourth row is the point
  — a blocked call is written down as well.
*/
const TONES = ['muted', 'muted', 'accent', 'proof'] as const
const isCyrillic = (text: string) => [...text].some((ch) => {
  const code = ch.charCodeAt(0)
  return code >= 0x400 && code <= 0x4ff
})

export function ConsentTrace({ className }: { className?: string }) {
  const lazy = useLazyCopy()
  const { ref, drawn } = useDraw<SVGSVGElement>(760)
  if (!lazy) return null
  const d = lazy.diagrams.consent

  return (
    <figure className={className ?? 'min-w-0'}>
      <div className="rounded-card bg-page px-3 py-4 ring-1 ring-inset ring-line sm:px-6 sm:py-6">
        <svg ref={ref} role="img" aria-labelledby="consent-title consent-desc" viewBox="0 0 720 470" className="block h-auto w-full">
          <title id="consent-title">{d.title}</title>
          <desc id="consent-desc">{d.desc}</desc>

          <defs>
            <marker id="consent-head" viewBox="0 0 12 12" refX="8" refY="6" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 L12 6 L0 12 z" fill="var(--color-line-strong)" />
            </marker>
          </defs>

          {d.steps.map((s, i) => {
            const y = 12 + i * 114
            const tone = TONES[i] ?? 'muted'
            const edge = tone === 'accent' ? 'var(--color-amber)' : tone === 'proof' ? 'var(--color-proof)' : 'var(--color-brand)'
            const allowWidth = d.allow.length * (isCyrillic(d.allow) ? 0.63 : 0.57) * 34
            const titleFit = (676 - allowWidth - 14 - 104) / (s.title.length * (isCyrillic(s.title) ? 0.62 : 0.54))
            const titleSize = Math.min(34, Math.floor(titleFit))
            const bodyBase = s.body.length > 36 ? 24 : 30
            const bodyFactor = isCyrillic(s.body) ? 0.66 : 0.62
            const bodySize = Math.min(bodyBase, Math.floor(582 / (Math.max(1, [...s.body].length) * bodyFactor)))
            return (
              <g key={s.n}>
                <rect x="16" y={y} width="688" height="92" rx="14" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
                <rect x="16" y={y} width="5" height="92" rx="2.5" fill={edge} style={fadeStyle(drawn, i + 1)} />
                <text x="48" y={y + 40} fill="var(--color-faint)" fontFamily={DIAGRAM_FONT} fontSize="30">
                  {s.n}
                </text>
                <text x="104" y={y + 40} fill="var(--color-fg)" fontFamily={DIAGRAM_TITLE_FONT} fontSize={titleSize} fontWeight="500">
                  {s.title}
                </text>
                <text x="104" y={y + 74} fill="var(--color-muted)" fontFamily={DIAGRAM_FONT} fontSize={bodySize}>
                  {s.body}
                </text>
                {i < d.steps.length - 1 && (
                  <path d={`M60 ${y + 92} V${y + 114}`} stroke="var(--color-line-strong)" strokeWidth="2" fill="none" markerEnd="url(#consent-head)" pathLength={1} style={drawStyle(drawn, i + 2, 500)} />
                )}
                {tone === 'accent' && (
                  <text x="676" y={y + 40} textAnchor="end" fill="var(--color-proof)" fontFamily={DIAGRAM_FONT} fontSize="34" style={fadeStyle(drawn, 5)}>
                    {d.allow}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </div>
      <figcaption className="mt-2.5 t-body-sm text-faint">{d.caption}</figcaption>
    </figure>
  )
}
