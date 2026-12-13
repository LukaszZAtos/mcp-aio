import { ArrowUpRight } from 'lucide-react'

import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { CTA } from '../content'

/* The close: one raised panel, the display face, no glow and no gradient. */
export function Cta() {
  return (
    <section className="band-panel rhythm-mid">
      <Container>
        <div className="depth col-span-12 rounded-card bg-raised px-6 py-16 sm:px-12 sm:py-24">
          <h2 className="t-h2 mx-auto max-w-[18ch] text-center text-fg">{CTA.title}</h2>
          <p className="t-body mx-auto mt-6 max-w-[52ch] text-center text-soft">{CTA.sub}</p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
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
