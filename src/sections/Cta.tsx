import { ArrowUpRight } from 'lucide-react'

import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { CTA } from '../content'

/* The close: one raised panel, the display face, no glow and no gradient. */
export function Cta() {
  return (
    <section className="band-panel rhythm-short">
      <Container>
        <div className="depth col-span-12 rounded-card bg-raised px-6 py-12 sm:px-12 sm:py-16">
          <h2 className="t-h2 mx-auto max-w-[18ch] text-center text-fg">{CTA.title}</h2>
          <p className="t-body mx-auto mt-6 max-w-[52ch] text-center text-soft">{CTA.sub}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink href={CTA.primary.href} size="lg" target="_blank" rel="noreferrer" iconRight={<ArrowUpRight aria-hidden className="size-4" />}>
              {CTA.primary.label}
            </ButtonLink>
            <ButtonLink href={CTA.secondary.href} variant="dark" size="lg" target="_blank" rel="noreferrer">
              {CTA.secondary.label}
            </ButtonLink>
          </div>
        </div>
      </Container>
    </section>
  )
}
