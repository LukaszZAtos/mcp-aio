import { ArrowUpRight } from '../components/icons'

import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { DOCS, REPO } from '../content'
import { useLazyCopy } from '../i18n/useLazyCopy'

/* The close: one raised panel, the display face, no glow and no gradient. */
export function Cta() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="cta" className="band-panel rhythm-short" aria-busy="true" />
  const t = { cta: lazy.cta }
  return (
    <section id="cta" className="band-panel rhythm-short">
      <Container>
        <div className="depth col-span-12 rounded-card bg-raised px-6 py-12 sm:px-12 sm:py-16">
          <h2 className="t-h2 mx-auto max-w-[18ch] text-center text-fg">{t.cta.title}</h2>
          <p className="t-body mx-auto mt-6 max-w-[52ch] text-center text-soft text-pretty">{t.cta.sub}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink href={REPO} size="lg" target="_blank" rel="noreferrer" iconRight={<ArrowUpRight aria-hidden className="size-4" />}>
              {t.cta.primaryLabel}
            </ButtonLink>
            <ButtonLink href={DOCS} variant="dark" size="lg" target="_blank" rel="noreferrer">
              {t.cta.secondaryLabel}
            </ButtonLink>
          </div>
        </div>
      </Container>
    </section>
  )
}
