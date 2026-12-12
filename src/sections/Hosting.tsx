import { Check } from 'lucide-react'

import { SectionMark } from '../components/Art'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { Container } from '../components/Container'
import { HOSTING } from '../content'

/** Docker, Cloudflare Pages and DNS: the path from a folder to a live URL. */
export function Hosting() {
  return (
    <section id="hosting" className="relative scroll-mt-24 overflow-hidden border-t border-white/6 bg-[linear-gradient(180deg,#08100f,#050b0d)] py-24 sm:py-28" aria-labelledby="hosting-title">
      <SectionMark shape="cloud" className="-top-10 right-0 size-[300px]" />
      <Container>
        <SectionHeading as="h2" eyebrow={HOSTING.eyebrow} title={HOSTING.title} sub={HOSTING.sub} />
        <div className="mt-14 grid gap-4 md:grid-cols-3">
          {HOSTING.tracks.map((t, i) => (
            <Reveal key={t.tag} delay={i * 60}>
              <article className="depth lift flex h-full flex-col rounded-card bg-surface p-6">
                <p className="text-[12px] font-medium tracking-[0.01em] text-brand-text">{t.tag}</p>
                <h3 className="mt-2 text-[19px] font-medium tracking-[-0.01em]">{t.title}</h3>
                <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{t.body}</p>
                <ul className="mt-auto grid gap-2 border-t border-white/6 pt-4">
                  {t.points.map((p) => (
                    <li key={p} className="flex items-start gap-2 text-[13.5px] leading-snug text-[#c6d2cf]">
                      <Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-[#7fa39a]" />
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            </Reveal>
          ))}
        </div>
        <p className="mt-10 text-center text-[14px] text-faint">
          A hosted app lives on this machine and answers while it is on. A Pages project is served by Cloudflare, for anyone, with the machine off.
        </p>
      </Container>
    </section>
  )
}
