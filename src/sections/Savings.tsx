import { Check } from 'lucide-react'

import { FeatureGlyph } from '../components/Art'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { SAVINGS } from '../content'

const KINDS = ['time', 'money', 'resources', 'risk'] as const

/** The business case: time, money, resources and risk, each with the fact behind it. */
export function Savings() {
  return (
    <section id="savings" className="scroll-mt-24 band-panel rhythm-short " aria-labelledby="savings-title">
      <Container>
        <SectionHeading as="h2" eyebrow={SAVINGS.eyebrow} title={SAVINGS.title} sub={SAVINGS.sub} />
        <div className="mt-16 grid gap-6 lg:grid-cols-2">
          {SAVINGS.cards.map((c, i) => (
            <Reveal key={c.kicker} delay={Math.min(i, 3) * 120}>
              <article className="depth lift h-full rounded-card bg-raised p-8 sm:p-10">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-brand/10 text-brand-text ring-1 ring-inset ring-brand/20">
                    <FeatureGlyph kind={KINDS[i] ?? 'time'} />
                  </span>
                  <p className="t-mono font-medium tracking-[0.01em] text-muted">{c.kicker}</p>
                </div>
                <h3 className="mt-3 t-h3 text-fg">{c.title}</h3>
                <p className="mt-2.5 t-body-sm text-muted">{c.body}</p>
                <ul className="mt-5 grid gap-2.5 pt-5">
                  {c.points.map((p) => (
                    <li key={p} className="flex items-start gap-2.5 t-body-sm text-soft">
                      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-proof" />
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  )
}
