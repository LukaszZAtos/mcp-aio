import { DIAGRAM_FONT, DIAGRAM_TITLE_FONT, drawStyle, fadeStyle, useDraw } from './useDraw'

/*
  What control looks like when it is not a promise: a request, a policy check,
  an action or a refusal, and a receipt either way. The fourth row is the point
  — a blocked call is written down as well.
*/
const STEPS = [
  { n: '01', title: 'request', body: 'the agent asks for one tool call', tone: 'muted' },
  { n: '02', title: 'policy', body: 'scope, path and rule are checked', tone: 'muted' },
  { n: '03', title: 'allow or block', body: 'runs with a token', tone: 'accent' },
  { n: '04', title: 'receipt', body: 'the run and the block, both written', tone: 'proof' },
] as const

export function ConsentTrace({ className }: { className?: string }) {
  const { ref, drawn } = useDraw<SVGSVGElement>(760)

  return (
    <figure className={className ?? 'min-w-0'}>
      <div className="rounded-card bg-page px-3 py-4 ring-1 ring-inset ring-line sm:px-6 sm:py-6">
        <svg ref={ref} role="img" aria-labelledby="consent-title consent-desc" viewBox="0 0 720 470" className="block h-auto w-full">
          <title id="consent-title">One call, from request to receipt</title>
          <desc id="consent-desc">
            The agent asks for one tool call. A policy checks the scope, the path root and the rule. The call runs
            with a token or stops with a reason. Either outcome is written to receipts, so consent leaves a trail.
          </desc>

          <defs>
            <marker id="consent-head" viewBox="0 0 12 12" refX="8" refY="6" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 L12 6 L0 12 z" fill="var(--color-line-strong)" />
            </marker>
          </defs>

          {STEPS.map((s, i) => {
            const y = 12 + i * 114
            const edge = s.tone === 'accent' ? 'var(--color-amber)' : s.tone === 'proof' ? 'var(--color-proof)' : 'var(--color-brand)'
            return (
              <g key={s.n}>
                <rect x="16" y={y} width="688" height="92" rx="14" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
                <rect x="16" y={y} width="5" height="92" rx="2.5" fill={edge} style={fadeStyle(drawn, i + 1)} />
                <text x="48" y={y + 40} fill="var(--color-faint)" fontFamily={DIAGRAM_FONT} fontSize="30">
                  {s.n}
                </text>
                <text x="104" y={y + 40} fill="var(--color-fg)" fontFamily={DIAGRAM_TITLE_FONT} fontSize="34" fontWeight="500">
                  {s.title}
                </text>
                <text x="104" y={y + 74} fill="var(--color-muted)" fontFamily={DIAGRAM_FONT} fontSize="30">
                  {s.body}
                </text>
                {i < STEPS.length - 1 && (
                  <path d={`M60 ${y + 92} V${y + 114}`} stroke="var(--color-line-strong)" strokeWidth="2" fill="none" markerEnd="url(#consent-head)" pathLength={1} style={drawStyle(drawn, i + 2, 500)} />
                )}
                {s.tone === 'accent' && (
                  <text x="676" y={y + 40} textAnchor="end" fill="var(--color-proof)" fontFamily={DIAGRAM_FONT} fontSize="28" style={fadeStyle(drawn, 5)}>
                    allow
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </div>
      <figcaption className="mt-2.5 t-body-sm text-faint">
        The consent gate and the receipts log, as the server runs them; the rules behind step 02 are listed beside this
        figure in the six rules.
      </figcaption>
    </figure>
  )
}
