import { Check } from '../components/icons-extra'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  Layout: list. Three wide rows on a rule instead of three cards: the tag and
  title, the body, then the points that hold. Rules make the rows read as one
  list that ends in a URL or a hash.
*/
export function Hosting() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="hosting" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const h = lazy.hosting
  return (
    <section id="hosting" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="hosting-title">
      <Container>
        <SectionHeading id="hosting-title" eyebrow={h.heading.eyebrow} title={h.heading.title} sub={h.heading.sub} />

        <ol className="col-span-12 mt-12 grid">
          {h.tracks.map((track) => (
            <li key={track.tag} className="grid gap-x-6 gap-y-3 border-t border-line py-6 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-brand-text">{track.tag}</p>
                <h3 className="mt-2 t-h3 text-fg">{track.title}</h3>
              </div>
              <p className="t-body-sm leading-[1.5] text-muted lg:col-span-5">{track.body}</p>
              <ul className="grid gap-1.5 lg:col-span-3">
                {track.points.map((p) => (
                  <li key={p} className="flex items-start gap-2 t-body-sm leading-[1.4] text-soft">
                    <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                    {p}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>

        <p className="col-span-12 border-t border-line pt-4 t-body-sm text-faint">{h.note}</p>
      </Container>
    </section>
  )
}
