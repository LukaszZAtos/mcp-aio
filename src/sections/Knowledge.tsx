import { SectionMark } from '../components/Art'
import { Card } from '../components/Card'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { COORDINATION, KNOWLEDGE } from '../content'

/** Memory, skills and handovers: the store that survives the window. */
export function Knowledge() {
  return (
    <section id="knowledge" className="relative scroll-mt-24 overflow-hidden border-t border-white/6 py-24 sm:py-28" aria-labelledby="knowledge-title">
      <SectionMark shape="stack" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={KNOWLEDGE.eyebrow} title={KNOWLEDGE.title} sub={KNOWLEDGE.sub} />

        <div className="mt-14 grid gap-4 sm:grid-cols-2">
          {KNOWLEDGE.features.map((f, i) => (
            <Reveal key={f.title} delay={i * 50}>
              <Card className="lift h-full p-6">
                <h3 className="text-[18px] font-medium tracking-[-0.01em]">{f.title}</h3>
                <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{f.body}</p>
              </Card>
            </Reveal>
          ))}
        </div>

        <Reveal>
          <div className="depth mt-4 min-w-0 rounded-card bg-surface p-6 sm:p-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[18px] font-medium">{KNOWLEDGE.bench.title}</h3>
              <span className="font-mono text-[11.5px] text-faint">bench:memory</span>
            </div>
            <div className="mt-5 w-full min-w-0 overflow-x-auto">
              <table className="w-full border-collapse text-left text-[14px] sm:text-[14.5px]">
                <thead>
                  <tr className="text-faint">
                    <th scope="col" className="pb-3 pr-4 font-normal">Store</th>
                    <th scope="col" className="pb-3 pr-4 font-normal">p50</th>
                    <th scope="col" className="pb-3 font-normal">p95</th>
                  </tr>
                </thead>
                <tbody className="text-[#c6d2cf]">
                  {KNOWLEDGE.bench.rows.map((r) => (
                    <tr key={r.notes} className="border-t border-white/6">
                      <td className="py-3 pr-4 font-mono text-[13px] text-fg">{r.notes}</td>
                      <td className="py-3 pr-4 text-brand-text">{r.p50}</td>
                      <td className="py-3 text-muted">{r.p95}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 text-[13.5px] text-faint">{KNOWLEDGE.bench.note}</p>
          </div>
        </Reveal>

        <div className="mt-20">
          <SectionHeading as="h2" align="left" eyebrow={COORDINATION.eyebrow} title={COORDINATION.title} sub={COORDINATION.sub} />
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {COORDINATION.cards.map((c, i) => (
              <Reveal key={c.title} delay={i * 60}>
                <div className="depth lift h-full rounded-card-sm bg-surface p-5">
                  <h3 className="text-[16.5px] font-medium">{c.title}</h3>
                  <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{c.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </Container>
    </section>
  )
}
