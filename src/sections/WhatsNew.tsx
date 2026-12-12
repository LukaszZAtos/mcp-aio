import { Check } from 'lucide-react'

import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { FACTS } from '../facts'
import { WHATS_NEW } from '../whats-new'

/*
  The release notes the repository keeps, and the one promise behind them: the
  tools answer in English, in one error shape, and an empty state is not an
  error. Every line is taken from console/CHANGELOG.md.
*/
export function WhatsNew() {
  return (
    <section
      id="whats-new"
      className="relative scroll-mt-24 overflow-hidden border-t border-white/6 bg-[linear-gradient(180deg,#070f10,#050b0d)] py-24 sm:py-28"
      aria-labelledby="whats-new-title"
    >
      <Container wide>
        <div className="grid items-start gap-10 lg:grid-cols-[1.12fr_0.88fr] lg:gap-16">
          <div className="min-w-0">
            <SectionHeading
              as="h2"
              id="whats-new-title"
              align="left"
              eyebrow={WHATS_NEW.eyebrow}
              title={WHATS_NEW.title}
              sub={WHATS_NEW.sub}
            />

            <ol className="mt-10 grid">
              {WHATS_NEW.releases.map((r) => (
                <li
                  key={r.version}
                  className="grid gap-2 border-t border-white/7 py-4 last:border-b sm:grid-cols-[4.6rem_minmax(0,1fr)] sm:gap-6"
                >
                  <span className="font-mono text-[12.5px] leading-6 text-brand-text">v{r.version}</span>
                  <div className="min-w-0">
                    <h3 className="text-[15.5px] font-medium text-fg">{r.title}</h3>
                    <p className="mt-1 text-[13.5px] leading-relaxed text-muted">{r.body}</p>
                  </div>
                </li>
              ))}
            </ol>

            <p className="mt-6 font-mono text-[12px] text-faint">
              source ·{' '}
              <a
                href={WHATS_NEW.guarantee.source.href}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-white/20 underline-offset-4 hover:text-brand-text"
              >
                {WHATS_NEW.guarantee.source.label}
              </a>
            </p>
          </div>

          <Reveal className="lg:sticky lg:top-24">
            <div className="depth rounded-card bg-surface p-6">
              <p className="flex items-center gap-2 font-mono text-[12px] text-brand-text">
                <span aria-hidden className="round size-1.5 rounded-full bg-brand" />
                v{FACTS.version} · current
              </p>
              <h3 className="mt-3 text-[20px] leading-snug font-normal tracking-[-0.015em] text-fg">{WHATS_NEW.guarantee.title}</h3>
              <ul className="mt-5 grid gap-4">
                {WHATS_NEW.guarantee.items.map((g) => (
                  <li key={g.title} className="flex items-start gap-2.5">
                    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-[#7fa39a]" />
                    <div>
                      <p className="text-[14px] text-fg">{g.title}</p>
                      <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{g.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-5 border-t border-white/7 pt-4 text-[12.5px] leading-relaxed text-faint">{WHATS_NEW.guarantee.honest}</p>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
