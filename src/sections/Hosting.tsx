import { Check } from 'lucide-react'

import { SectionMark } from '../components/Art'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { HOSTING } from '../content'

/** Docker, Cloudflare Pages and DNS: the path from a folder to a live URL. */
export function Hosting() {
  return (
    <section id="hosting" className="relative scroll-mt-24 band-page rhythm-mid overflow-hidden" aria-labelledby="hosting-title">
      <SectionMark shape="cloud" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={HOSTING.eyebrow} title={HOSTING.title} sub={HOSTING.sub} />
        <div className="mt-16 grid gap-6 md:grid-cols-3">
          {HOSTING.tracks.map((t, i) => (
            <Reveal key={t.tag} delay={Math.min(i, 3) * 120}>
              <article className="depth lift flex h-full flex-col rounded-card bg-raised p-6">
                <p className="t-mono text-brand-text">{t.tag}</p>
                <h3 className="mt-2 t-h3">{t.title}</h3>
                <p className="mt-2 t-body-sm text-muted">{t.body}</p>
                <ul className="mt-auto grid gap-2 border-t border-line pt-4">
                  {t.points.map((p) => (
                    <li key={p} className="flex items-start gap-2 t-body-sm text-soft">
                      <Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-proof" />
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            </Reveal>
          ))}
        </div>
        <p className="mt-10 text-center t-body-sm text-faint">
          A hosted app lives on this machine and answers while it is on. A Pages project is served by Cloudflare, for anyone, with the machine off.
        </p>
      </Container>
    </section>
  )
}
