import { Check, TriangleAlert } from 'lucide-react'

import { SectionMark } from '../components/Art'
import { StatText } from '../components/CountUp'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { VERIFY } from '../content'

/** The proof: the test suites, what they show, and what the server honestly does not do. */
export function Verify() {
  return (
    <section id="proof" className="relative scroll-mt-24 band-panel rhythm-tall overflow-hidden" aria-labelledby="proof-title">
      <SectionMark shape="check" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={VERIFY.eyebrow} title={VERIFY.title} sub={VERIFY.sub} />

        <ul className="mt-12 grid gap-6 sm:grid-cols-3">
          {VERIFY.checks.map((c) => (
            <li key={c.label} className="border-l border-brand/25 pl-5">
              <p className="t-h2 text-brand-text">
                <StatText text={c.value} />
              </p>
              <p className="mt-2 t-body-sm text-fg">{c.label}</p>
              <p className="mt-1.5 t-body-sm text-faint">{c.note}</p>
            </li>
          ))}
        </ul>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <Reveal>
            <div className="depth h-full rounded-card bg-raised p-6">
              <h3 className="t-body font-semibold">Things the suite actually proves</h3>
              <ul className="mt-4 grid gap-3">
                {VERIFY.proven.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 t-body-sm text-soft">
                    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-proof" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>

          <Reveal delay={120}>
            <div className="depth h-full rounded-card bg-raised p-6">
              <h3 className="flex items-center gap-2 t-body font-semibold">
                <TriangleAlert aria-hidden className="size-4 text-warn" />
                {VERIFY.limits.title}
              </h3>
              <ul className="mt-4 grid gap-3">
                {VERIFY.limits.items.map((l) => (
                  <li key={l} className="t-body-sm text-muted">{l}</li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
