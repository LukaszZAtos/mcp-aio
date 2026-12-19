import { useLazyCopy } from '../../i18n/useLazyCopy'
import { RichText } from '../RichText'
import { DIAGRAM_FONT, DIAGRAM_TITLE_FONT, drawStyle, fadeStyle, useDraw } from './useDraw'

const isCyrillic = (text: string) => [...text].some((ch) => {
  const code = ch.charCodeAt(0)
  return code >= 0x400 && code <= 0x4ff
})

const lineSize = (line: string) =>
  Math.min(30, Math.floor(530 / (Math.max(1, [...line].length) * (isCyrillic(line) ? 0.66 : 0.62))))

/*
  The most important drawing on the page: one turn of the agent, as a loop.
  Model → MCP tools → environment → result → back to the model. Every box is
  text inside the SVG, so a screen reader gets the same words, and each line
  draws itself once when the figure reaches the viewport.
*/
export function AgentLoop({ className }: { className?: string }) {
  const lazy = useLazyCopy()
  const { ref, drawn } = useDraw<SVGSVGElement>(820)
  if (!lazy) return null
  const d = lazy.diagrams.loop

  const node = (y: number, h: number) => ({ x: 70, y, w: 580, h })

  const boxes = [
    { key: 'model', ...node(16, 96), title: d.model, lines: [d.modelLine] },
    { key: 'tools', ...node(172, 96), title: d.tools, lines: [d.toolsLine] },
    { key: 'environment', ...node(328, 132), title: d.environment, lines: d.envLines },
    { key: 'result', ...node(520, 96), title: d.result, lines: [d.resultLine] },
  ]

  return (
    <figure className={className ?? 'min-w-0'}>
      <div className="rounded-card bg-page px-3 py-4 ring-1 ring-inset ring-line sm:px-6 sm:py-6">
        <svg
          ref={ref}
          role="img"
          aria-labelledby="loop-title loop-desc"
          viewBox="-12 0 732 640"
          className="block h-auto w-full"
        >
          <title id="loop-title">{d.title}</title>
          <desc id="loop-desc">{d.desc}</desc>

          <defs>
            <marker id="loop-head" viewBox="0 0 12 12" refX="8" refY="6" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 L12 6 L0 12 z" fill="var(--color-brand)" />
            </marker>
            <marker id="loop-head-dim" viewBox="0 0 12 12" refX="8" refY="6" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 L12 6 L0 12 z" fill="var(--color-line-strong)" />
            </marker>
          </defs>

          {/* The four boxes. */}
          {boxes.map((b) => (
            <g key={b.key}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="14" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
              <rect x={b.x} y={b.y} width="5" height={b.h} rx="2.5" fill="var(--color-brand)" />
              <text x={b.x + 30} y={b.y + 42} fill="var(--color-fg)" fontFamily={DIAGRAM_TITLE_FONT} fontSize="34" fontWeight="500">
                {b.title}
              </text>
              {b.lines.map((line, i) => (
                <text key={line} x={b.x + 30} y={b.y + 78 + i * 30} fill="var(--color-muted)" fontFamily={DIAGRAM_FONT} fontSize={lineSize(line)}>
                  {line}
                </text>
              ))}
            </g>
          ))}

          {/* Down the right side: the call, the work, the answer. */}
          <path d="M686 112 V172" stroke="var(--color-brand)" strokeWidth="2" fill="none" markerEnd="url(#loop-head)" pathLength={1} style={drawStyle(drawn, 0)} />
          <path d="M686 268 V328" stroke="var(--color-brand)" strokeWidth="2" fill="none" markerEnd="url(#loop-head)" pathLength={1} style={drawStyle(drawn, 2)} />
          <path d="M686 460 V520" stroke="var(--color-brand)" strokeWidth="2" fill="none" markerEnd="url(#loop-head)" pathLength={1} style={drawStyle(drawn, 4)} />

          {/* Notes in the gaps, so the arrow does not need a label. */}
          <text x={100} y={150} fill="var(--color-brand-text)" fontFamily={DIAGRAM_FONT} fontSize="30" style={fadeStyle(drawn, 1)}>
            {d.call}
          </text>
          <text x={100} y={306} fill="var(--color-brand-text)" fontFamily={DIAGRAM_FONT} fontSize="30" style={fadeStyle(drawn, 3)}>
            {d.readWrite}
          </text>
          <text x={100} y={498} fill="var(--color-brand-text)" fontFamily={DIAGRAM_FONT} fontSize="30" style={fadeStyle(drawn, 5)}>
            {d.returns}
          </text>

          {/* Home again: the loop closes on the left. */}
          <path
            d="M70 568 H56 Q34 568 34 544 V72 Q34 48 56 48 H70"
            stroke="var(--color-line-strong)"
            strokeWidth="2"
            strokeDasharray="6 7"
            fill="none"
            markerEnd="url(#loop-head-dim)"
            pathLength={1}
            style={drawStyle(drawn, 6)}
          />
          <text
            x="20"
            y="318"
            fill="var(--color-faint)"
            fontFamily={DIAGRAM_FONT}
            fontSize="30"
            textAnchor="middle"
            transform="rotate(-90 20 318)"
            style={fadeStyle(drawn, 7)}
          >
            {d.nextTurn}
          </text>
        </svg>
      </div>
      <figcaption className="mt-2.5 t-body-sm text-faint">
        <RichText text={d.caption} codeClassName="t-mono" />
      </figcaption>
    </figure>
  )
}
