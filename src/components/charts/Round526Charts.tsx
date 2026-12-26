import { GROUP_COUNTS } from '../../chart-data'
import { useLazyCopy } from '../../i18n/useLazyCopy'
import { ROUND526_EFFECT, ROUND526_LATENCY } from '../../round526-data'
import { useDraw } from '../diagrams/useDraw'

const COLORS = [
  'var(--color-brand)',
  'var(--color-amber)',
  'var(--color-proof)',
  'var(--color-warn)',
  'var(--color-brand-text)',
  'var(--color-soft)',
]
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'
const TRACK = 'mt-1.5 h-2.5 overflow-hidden rounded-full bg-raised/70'

/* Three colorful charts from real data: tool groups, p50/p95 latency by
   concurrency and recommendation effect. Each bar grows once when drawn, using
   palette tokens so every theme keeps its contrast and reduced motion stays
   still. */
export function Round526Charts() {
  const lazy = useLazyCopy()
  const { ref, drawn } = useDraw<HTMLDivElement>(700)
  if (!lazy) return null
  const c = lazy.speed
  const groups = [...GROUP_COUNTS].sort((a, b) => b.tools - a.tools).slice(0, 10)
  const groupMax = Math.max(1, ...groups.map((g) => g.tools))
  const latencyMax = Math.max(...ROUND526_LATENCY.map((r) => r.p95))
  const effectRows = [
    { id: 'baseline', label: c.baselineLabel, value: ROUND526_EFFECT.baseline },
    { id: 'after', label: '4x', value: ROUND526_EFFECT.after },
  ]

  return (
    <div ref={ref} className="col-span-12 mt-10 min-w-0 border-t border-line pt-8" data-round526-charts>
      <h3 className="break-words t-body font-semibold text-fg">{c.round526Title}</h3>
      <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-3">
        <div className={CARD} data-r526-chart="groups">
          <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.round526Groups}</p>
          <div role="img" aria-label={`${c.round526Groups}. ${groups.map((g) => `${g.group}: ${g.tools}`).join('; ')}`} className="mt-3 grid gap-2">
            {groups.map((g, i) => (
              <div key={g.group} data-r526-group={g.group} className="min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate t-mono text-[11px] text-muted">{g.group}</span>
                  <span className="shrink-0 t-mono text-[11px] font-semibold tabular-nums" style={{ color: COLORS[i % COLORS.length] }}>{g.tools}</span>
                </div>
                <div aria-hidden className={TRACK}>
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${Math.max(2, (g.tools / groupMax) * 100)}%`,
                      background: COLORS[i % COLORS.length],
                      transformOrigin: 'left center',
                      transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                      transition: `transform 680ms cubic-bezier(.4, 0, .2, 1) ${i * 45}ms`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className={CARD} data-r526-chart="latency">
          <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.round526Latency}</p>
          <p className="mt-1 t-mono text-[11px] text-soft">
            <span style={{ color: 'var(--color-brand)' }}>■ p50</span>{' '}
            <span style={{ color: 'var(--color-amber)' }}>■ p95</span>
          </p>
          <div role="img" aria-label={`${c.round526Latency}. ${ROUND526_LATENCY.map((r) => `${r.concurrency}: p50 ${r.p50} ms, p95 ${r.p95} ms`).join('; ')}`} className="mt-3 grid gap-4">
            {ROUND526_LATENCY.map((row, r) => (
              <div key={row.concurrency} data-r526-latency={row.concurrency} className="min-w-0">
                <p className="t-mono text-[11px] font-semibold text-fg">{row.concurrency}×</p>
                {([['p50', row.p50, 'var(--color-brand)'], ['p95', row.p95, 'var(--color-amber)']] as const).map(([id, value, color], i) => (
                  <div key={id} className="mt-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="t-mono text-[10px] text-faint">{id}</span>
                      <span className="t-mono text-[11px] tabular-nums" style={{ color }}>{value.toFixed(1)} ms</span>
                    </div>
                    <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-raised/70">
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${Math.max(2, (value / latencyMax) * 100)}%`,
                          background: color,
                          transformOrigin: 'left center',
                          transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                          transition: `transform 680ms cubic-bezier(.4, 0, .2, 1) ${(r * 2 + i) * 80}ms`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className={CARD} data-r526-chart="effect">
          <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.round526Effect}</p>
          <div role="img" aria-label={`${c.round526Effect}. ${effectRows.map((row) => `${row.label}: ${row.value.errorRatePct}% (${row.value.errors}/${row.value.calls})`).join('; ')}`} className="mt-4 grid gap-5">
            {effectRows.map((row, i) => {
              const color = i === 0 ? 'var(--color-warn)' : 'var(--color-proof)'
              return (
                <div key={row.id} data-r526-effect={row.id} className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="t-mono text-[11px] text-muted">{row.label}</span>
                    <span className="t-mono text-[12px] font-semibold tabular-nums" style={{ color }}>{row.value.errorRatePct.toFixed(1)}%</span>
                  </div>
                  <div aria-hidden className="mt-1.5 h-4 overflow-hidden rounded-full bg-raised/70">
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: `${Math.max(2, row.value.errorRatePct)}%`,
                        background: color,
                        transformOrigin: 'left center',
                        transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                        transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${i * 140}ms`,
                      }}
                    />
                  </div>
                  <p className="mt-1 t-mono text-[10px] text-faint">{row.value.errors}/{row.value.calls}</p>
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <p className="mt-4 break-words t-mono text-[10px] leading-[1.5] text-faint" data-r526-source>{c.round526Note}</p>
    </div>
  )
}
