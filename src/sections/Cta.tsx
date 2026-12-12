import { ArrowUpRight } from 'lucide-react'

import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { CTA } from '../content'

export function Cta() {
  return (
    <section className="border-t border-white/6 py-24">
      <Container>
        <div className="depth relative isolate overflow-hidden rounded-[28px] bg-[radial-gradient(ellipse_60%_120%_at_50%_0%,#3a2208_0%,#171208_55%,#050b0d_100%)] px-6 py-20 text-center sm:px-12">
          <div aria-hidden className="grid-lines absolute inset-0 -z-10" />
          <div aria-hidden className="cta-glow absolute inset-0 -z-10" />
          <h2 className="mx-auto max-w-[680px] text-balance text-[34px] leading-[1.08] font-normal tracking-[-0.025em] text-fg sm:text-[52px]">{CTA.title}</h2>
          <p className="mx-auto mt-4 max-w-[520px] text-[17px] text-[#b4c2bf]">{CTA.sub}</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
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
