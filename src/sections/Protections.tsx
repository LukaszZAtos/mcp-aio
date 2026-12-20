import { Container } from '../components/Container'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { SectionHeading } from '../components/SectionHeading'

const SOURCES = [
  'console/docs/proof/r304-t84-context-cost-ci.md',
  'console/docs/proof/r340-registry-hosted-probe.md',
  'console/docs/proof/r343-registry-contract-u2-u3.md',
  'console/docs/registry-ledger.md',
  'console/docs/proof/r307-t87-sweep-identity-preflight.md',
]

/*
  Layout: list. Six host and visitor protections as compact ruled cards, then
  two sentences about the pinned cost report and the registry preflight. Every
  count comes from src/facts.ts and the copy is shared with the lazy language
  chunk.
*/
export function Protections() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="protections" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const p = lazy.protections
  return (
    <section id="protections" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="protections-title">
      <Container>
        <SectionHeading id="protections-title" eyebrow={p.heading.eyebrow} title={p.heading.title} sub={p.heading.sub} />

        <ul className="col-span-12 mt-10 grid gap-4 border-t border-line pt-6 sm:grid-cols-2">
          {([0, 3, 1, 2, 4, 5] as const).map((index) => {
            const card = p.cards[index]
            if (!card) return null
            return (
              <li key={card.tag} className="min-w-0 rounded-[12px] bg-page p-5 ring-1 ring-inset ring-line">
                <p className="font-mono text-[12px] leading-[1.4] tracking-[0.14em] uppercase text-brand-text">{card.tag}</p>
                <h3 className="mt-2 t-h3 text-fg">{card.title}</h3>
                <p className="mt-2 t-body-sm leading-[1.5] break-words text-muted">{card.body}</p>
              </li>
            )
          })}
        </ul>

        <div className="col-span-12 mt-6 grid gap-2 border-t border-line pt-5">
          {p.notes.map((note) => (
            <p key={note} className="max-w-[90ch] t-body-sm leading-[1.5] text-faint">
              {note}
            </p>
          ))}
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[12px] leading-[1.5] text-faint">
            <span>{t.ui.source}</span>
            {SOURCES.map((path) => (
              <a key={path} href={`${REPO}/blob/main/${path}`} target="_blank" rel="noreferrer" className="break-words underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                {path}
              </a>
            ))}
          </p>
        </div>
      </Container>
    </section>
  )
}
