import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { KNOWLEDGE } from '../content'

/* The bench p50 values, as milliseconds, for the bar widths. */
const MS = [97, 1010, 851]

/*
  Layout: figure. One measured figure carries the section: the search bench,
  drawn as three bars. The four properties of the store sit beside it, one
  sentence each, no cards.
*/
export function Knowledge() {
  return (
    <section id="knowledge" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="knowledge-title">
      <Container>
        <SectionHeading
          id="knowledge-title"
          eyebrow="Memory and skills"
          title="A memory that outlives the window"
          sub="Notes, skills and handovers as plain files in one folder, shared by every agent."
        />

        <div className="col-span-12 mt-12 grid gap-x-6 gap-y-10 lg:grid-cols-12">
          <figure className="min-w-0 lg:col-span-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line pt-4">
              <h3 className="t-body font-semibold text-fg">{KNOWLEDGE.bench.title}</h3>
              <span className="t-mono text-faint">bench:memory</span>
            </div>
            <ul className="mt-5 grid gap-4">
              {KNOWLEDGE.bench.rows.map((r, i) => (
                <li key={r.notes}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="t-mono text-fg">{r.notes}</span>
                    <span className="t-mono tabular-nums text-muted">
                      p50 <span className="text-brand-text">{r.p50}</span> · p95 {r.p95}
                    </span>
                  </div>
                  <span aria-hidden className="mt-1.5 block h-[6px] overflow-hidden rounded-full bg-page">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max((MS[i] ?? 0) / MS[1]! * 100, 2)}%` }} />
                  </span>
                </li>
              ))}
            </ul>
            <figcaption className="mt-4 t-body-sm text-faint">{KNOWLEDGE.bench.note}</figcaption>
          </figure>

          <div className="lg:col-span-5">
            <ul className="grid gap-0">
              {KNOWLEDGE.features.map((f) => (
                <li key={f.title} className="border-t border-line py-4 first:pt-0 first:border-t-0">
                  <h3 className="t-body font-semibold text-fg">{f.title}</h3>
                  <p className="mt-1 t-body-sm leading-[1.45] text-muted">{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  )
}
