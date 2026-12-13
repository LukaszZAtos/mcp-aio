import { Check } from 'lucide-react'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { HOSTING } from '../content'

/*
  Layout: list. Three wide rows on a rule instead of three cards: the tag and
  title, the body, then the points that hold. Rules make the rows read as one
  list that ends in a URL or a hash.
*/
export function Hosting() {
  return (
    <section id="hosting" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="hosting-title">
      <Container>
        <SectionHeading
          id="hosting-title"
          eyebrow="Shipping"
          title="From a folder to a live URL"
          sub="Docker, Cloudflare Pages and a signed audit bundle, each with a URL or a hash."
        />

        <ol className="col-span-12 mt-12 grid">
          {HOSTING.tracks.map((t) => (
            <li key={t.tag} className="grid gap-x-6 gap-y-3 border-t border-line py-6 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-brand-text">{t.tag}</p>
                <h3 className="mt-2 t-h3 text-fg">{t.title}</h3>
              </div>
              <p className="t-body-sm leading-[1.5] text-muted lg:col-span-5">{t.body}</p>
              <ul className="grid gap-1.5 lg:col-span-3">
                {t.points.map((p) => (
                  <li key={p} className="flex items-start gap-2 t-body-sm leading-[1.4] text-soft">
                    <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                    {p}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>

        <p className="col-span-12 border-t border-line pt-4 t-body-sm text-faint">
          A hosted app lives on this machine and answers while it is on. A Pages project is served by Cloudflare, for anyone, with the machine off.
        </p>
      </Container>
    </section>
  )
}
