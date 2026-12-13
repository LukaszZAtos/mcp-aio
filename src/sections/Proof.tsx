import { Check, TriangleAlert } from 'lucide-react'

import { Container } from '../components/Container'
import { StatText } from '../components/CountUp'
import { SectionHeading } from '../components/SectionHeading'
import { VERIFY } from '../content'

/*
  Layout: metrics. Three counted numbers across the top, then the claims the
  suite proves and the limits the page states, in two dense columns.
*/
export function Proof() {
  return (
    <section id="proof" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="proof-title">
      <Container>
        <SectionHeading
          id="proof-title"
          eyebrow="Proof"
          title="Verified, not just compiled"
          sub={`${VERIFY.checks[0]?.value} suites, real Docker, real Chromium, and the limits written down.`}
        />

        <ul className="col-span-12 mt-10 grid gap-6 border-t border-line pt-6 sm:grid-cols-3">
          {VERIFY.checks.map((c) => (
            <li key={c.label}>
              <p className="t-h2 text-brand-text">
                <StatText text={c.value} />
              </p>
              <p className="mt-1.5 t-body-sm text-fg">{c.label}</p>
              <p className="mt-1 t-body-sm leading-[1.4] text-faint">{c.note}</p>
            </li>
          ))}
        </ul>

        <div className="col-span-12 mt-10 grid gap-x-12 gap-y-8 lg:grid-cols-2">
          <div>
            <h3 className="t-body font-semibold text-fg">Things the suite actually proves</h3>
            <ul className="mt-3 grid border-t border-line">
              {VERIFY.proven.map((p) => (
                <li key={p} className="flex items-start gap-2.5 border-b border-line py-2.5 t-body-sm leading-[1.45] text-soft">
                  <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="flex items-center gap-2 t-body font-semibold text-fg">
              <TriangleAlert aria-hidden className="size-4 text-warn" />
              {VERIFY.limits.title}
            </h3>
            <ul className="mt-3 grid border-t border-line">
              {VERIFY.limits.items.map((l) => (
                <li key={l} className="border-b border-line py-2.5 t-body-sm leading-[1.45] text-muted">
                  {l}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  )
}
