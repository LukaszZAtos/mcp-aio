import { Plus } from 'lucide-react'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { FAQ, ISSUES } from '../content'

/* Layout: faq. Ten questions folded into one column on a rule, no card. */
export function Faq() {
  return (
    <section id="faq" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="faq-title">
      <Container>
        <SectionHeading
          id="faq-title"
          eyebrow={FAQ.eyebrow}
          title={FAQ.title}
          sub="Keys, cost, data, hosts and limits, answered the way the repository answers them."
        />

        <div className="col-span-12 mt-10 grid gap-x-12 lg:grid-cols-12">
          <div className="lg:col-span-8">
            {FAQ.items.map((item, i) => (
              <details key={item.q} open={i === 0} className="group border-t border-line">
                <summary className="flex list-none items-center justify-between gap-6 py-3.5 t-body-sm font-semibold text-fg transition-colors [&::-webkit-details-marker]:hidden">
                  <span className="text-pretty">{item.q}</span>
                  <Plus aria-hidden className="size-4 shrink-0 text-brand-text transition-transform group-open:rotate-45" />
                </summary>
                <p className="max-w-[72ch] pb-4 t-body-sm leading-[1.5] text-muted">{item.a}</p>
              </details>
            ))}
          </div>
          <p className="mt-4 t-body-sm text-muted lg:col-span-4 lg:mt-0 lg:border-t lg:border-line lg:pt-4">
            No answer here?{' '}
            <a href={ISSUES} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
              Open an issue
            </a>{' '}
            and the answer goes into this list.
          </p>
        </div>
      </Container>
    </section>
  )
}
