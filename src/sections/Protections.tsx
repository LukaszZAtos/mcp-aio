import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  Layout: list. Four host and visitor protections as compact ruled cards, then
  two sentences about the pinned cost report and the registry preflight. Every
  count comes from src/facts.ts and the copy is shared with the lazy language
  chunk.
*/
export function Protections() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="protections" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const p = lazy.protections
  return (
    <section id="protections" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="protections-title">
      <Container>
        <SectionHeading id="protections-title" eyebrow={p.heading.eyebrow} title={p.heading.title} sub={p.heading.sub} />

        <ul className="col-span-12 mt-10 grid gap-4 border-t border-line pt-6 sm:grid-cols-2">
          {([0, 3, 1, 2] as const).map((index) => {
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
        </div>
      </Container>
    </section>
  )
}
