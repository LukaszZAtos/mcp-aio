import { SectionMark } from '../components/Art'
import { Card } from '../components/Card'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { COORDINATION, KNOWLEDGE } from '../content'

/** Memory, skills and handovers: the store that survives the window. */
export function Knowledge() {
  return (
    <section id="knowledge" className="relative scroll-mt-24 band-panel rhythm-tall overflow-hidden" aria-labelledby="knowledge-title">
      <SectionMark shape="stack" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={KNOWLEDGE.eyebrow} title={KNOWLEDGE.title} sub={KNOWLEDGE.sub} />

        <div className="mt-16 grid gap-6 sm:grid-cols-2">
          {KNOWLEDGE.features.map((f, i) => (
            <Reveal key={f.title} delay={Math.min(i, 3) * 120}>
              <Card className="lift h-full p-6">
                <h3 className="t-body font-semibold">{f.title}</h3>
                <p className="mt-2 t-body-sm text-muted">{f.body}</p>
              </Card>
            </Reveal>
          ))}
        </div>

        <Reveal>
          <div className="depth mt-6 min-w-0 rounded-card bg-raised p-8 sm:p-10">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="t-body font-semibold">{KNOWLEDGE.bench.title}</h3>
              <span className="t-mono text-faint">bench:memory</span>
            </div>
            <div className="mt-5 w-full min-w-0 overflow-x-auto">
              <table className="w-full border-collapse text-left t-body-sm">
                <thead>
                  <tr className="text-faint">
                    <th scope="col" className="pb-3 pr-4 font-normal">Store</th>
                    <th scope="col" className="pb-3 pr-4 font-normal">p50</th>
                    <th scope="col" className="pb-3 font-normal">p95</th>
                  </tr>
                </thead>
                <tbody className="text-soft">
                  {KNOWLEDGE.bench.rows.map((r) => (
                    <tr key={r.notes}>
                      <td className="py-3 pr-4 t-mono text-fg">{r.notes}</td>
                      <td className="py-3 pr-4 t-mono text-brand-text">{r.p50}</td>
                      <td className="py-3 t-mono text-muted">{r.p95}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 t-body-sm text-faint">{KNOWLEDGE.bench.note}</p>
          </div>
        </Reveal>

        <div className="mt-16">
          <SectionHeading as="h2" align="left" eyebrow={COORDINATION.eyebrow} title={COORDINATION.title} sub={COORDINATION.sub} />
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {COORDINATION.cards.map((c, i) => (
              <Reveal key={c.title} delay={Math.min(i, 3) * 120}>
                <div className="depth lift h-full rounded-card-sm bg-raised p-6">
                  <h3 className="t-body font-semibold">{c.title}</h3>
                  <p className="mt-2 t-body-sm text-muted">{c.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </Container>
    </section>
  )
}
