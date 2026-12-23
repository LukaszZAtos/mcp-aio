import { Plus } from '../components/icons-extra'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { ISSUES } from '../content'
import { useLazyCopy } from '../i18n/useLazyCopy'

/* Layout: faq. Ten questions folded into two ruled columns, four and six with the issue note. */
export function Faq() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="faq" className="scroll-mt-24 band-page rhythm-mid" aria-busy="true" />
  const f = lazy.faq
  return (
    <section id="faq" className="scroll-mt-24 band-page rhythm-mid" aria-labelledby="faq-title">
      <Container>
        <SectionHeading id="faq-title" eyebrow={f.heading.eyebrow} title={f.heading.title} sub={f.heading.sub} />

        <div className="col-span-12 mt-10 grid gap-x-12 lg:grid-cols-2 lg:items-start">
          <div>
            {f.items.slice(0, 4).map((item, i) => (
              <details key={item.q} open={i === 0} className="group border-t border-line">
                <summary className="flex list-none items-center justify-between gap-6 py-3.5 t-body-sm font-semibold text-fg transition-colors [&::-webkit-details-marker]:hidden">
                  <span className="text-pretty">{item.q}</span>
                  <Plus aria-hidden className="size-4 shrink-0 text-brand-text transition-transform group-open:rotate-45" />
                </summary>
                <p className="max-w-[72ch] pb-4 t-body-sm leading-[1.5] text-muted">{item.a}</p>
              </details>
            ))}
          </div>
          <div>
            {f.items.slice(4).map((item) => (
              <details key={item.q} className="group border-t border-line">
                <summary className="flex list-none items-center justify-between gap-6 py-3.5 t-body-sm font-semibold text-fg transition-colors [&::-webkit-details-marker]:hidden">
                  <span className="text-pretty">{item.q}</span>
                  <Plus aria-hidden className="size-4 shrink-0 text-brand-text transition-transform group-open:rotate-45" />
                </summary>
                <p className="max-w-[72ch] pb-4 t-body-sm leading-[1.5] text-muted">{item.a}</p>
              </details>
            ))}
            <p className="mt-4 border-t border-line pt-4 t-body-sm leading-[1.5] text-muted">
              {f.noAnswerPrefix}{' '}
              <a href={ISSUES} target="_blank" rel="noreferrer" className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
                {f.issueLabel}
              </a>{' '}
              {f.noAnswerSuffix}
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
