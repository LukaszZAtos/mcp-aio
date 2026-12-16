import { Container } from '../components/Container'
import { AgentLoop } from '../components/diagrams/AgentLoop'
import { SectionHeading } from '../components/SectionHeading'
import { useLazyCopy } from '../i18n/useLazyCopy'

/* The bench p50 values, as milliseconds, for the bar widths. */
const MS = [97, 1010, 851]

/*
  Layout: figure. The turn itself is the figure now: model, tools, environment,
  result, and the return path. The four properties of the store and the bench
  sit beside it, so the drawing explains and the numbers still prove.
*/
export function Knowledge() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="knowledge" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const k = lazy.knowledge
  return (
    <section id="knowledge" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="knowledge-title">
      <Container>
        <SectionHeading id="knowledge-title" eyebrow={k.heading.eyebrow} title={k.heading.title} sub={k.heading.sub} />

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-10 lg:grid-cols-12">
          <AgentLoop className="min-w-0 lg:col-span-7" />

          <div className="min-w-0 lg:col-span-5">
            <ul className="grid gap-0">
              {k.features.map((f) => (
                <li key={f.title} className="border-t border-line py-3.5 first:border-t-0 first:pt-0">
                  <h3 className="t-body font-semibold text-fg">{f.title}</h3>
                  <p className="mt-1 t-body-sm leading-[1.45] text-muted">{f.body}</p>
                </li>
              ))}
            </ul>

            <figure className="mt-6 border-t border-line pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="t-body font-semibold text-fg">{k.bench.title}</h3>
                <span className="t-mono text-faint">bench:memory</span>
              </div>
              <ul className="mt-4 grid gap-3">
                {k.bench.rows.map((r, i) => (
                  <li key={r.notes}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="t-mono text-fg">{r.notes}</span>
                      <span className="t-mono tabular-nums text-muted">
                        p50 <span className="text-brand-text">{r.p50}</span> · p95 {r.p95}
                      </span>
                    </div>
                    <span aria-hidden className="mt-1.5 block h-[6px] overflow-hidden rounded-full bg-page">
                      <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(((MS[i] ?? 0) / MS[1]!) * 100, 2)}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
              <figcaption className="mt-3 t-body-sm leading-[1.4] text-faint">{k.bench.note}</figcaption>
            </figure>
          </div>
        </div>
      </Container>
    </section>
  )
}
