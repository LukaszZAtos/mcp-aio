import { Plus } from 'lucide-react'

import { SectionMark } from '../components/Art'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { FAQ, ISSUES } from '../content'
import { FAQ_ITEMS } from '../faq'

/** Short answers to the questions an install raises, each one answered above. */
export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="relative scroll-mt-24 overflow-hidden border-t border-white/6 py-24 sm:py-28">
      <SectionMark shape="file" className="top-12 right-6 size-[240px]" />
      <Container>
        <SectionHeading as="h2" id="faq-title" eyebrow={FAQ.eyebrow} title={FAQ.title} sub={FAQ.sub} />

        <div className="mx-auto mt-12 max-w-[860px] divide-y divide-white/8 rounded-card bg-surface px-5 sm:px-7">
          {FAQ_ITEMS.map((item, i) => (
            <details key={item.q} open={i === 0} className="group">
              <summary className="flex list-none items-center justify-between gap-4 py-5 text-[16px] font-medium text-fg transition-colors hover:text-white [&::-webkit-details-marker]:hidden">
                <span className="text-pretty">{item.q}</span>
                <Plus
                  aria-hidden
                  className="size-4 shrink-0 text-brand-text transition-transform duration-200 group-open:rotate-45"
                />
              </summary>
              <p className="max-w-[70ch] pb-5 text-[14.5px] leading-relaxed text-muted">{item.a}</p>
            </details>
          ))}
        </div>

        <p className="mt-8 text-center text-[14.5px] text-muted">
          No answer here?{' '}
          <a
            href={ISSUES}
            target="_blank"
            rel="noreferrer"
            className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
          >
            Open an issue
          </a>{' '}
          and the answer goes into this list.
        </p>
      </Container>
    </section>
  )
}
