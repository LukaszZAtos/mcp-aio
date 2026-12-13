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
      className="relative scroll-mt-24 band-page rhythm-mid overflow-hidden"
      aria-labelledby="whats-new-title"
    >
      <Container>
        <div className="grid items-start gap-12 lg:grid-cols-[1.12fr_0.88fr] lg:gap-6">
          <div className="min-w-0">
            <SectionHeading
              as="h2"
              id="whats-new-title"
              align="left"
              eyebrow={WHATS_NEW.eyebrow}
              title={WHATS_NEW.title}
              sub={WHATS_NEW.sub}
            />

            <ol className="mt-12 grid">
              {WHATS_NEW.releases.map((r) => (
                <li
                  key={r.version}
                  className="grid gap-2 border-t border-line py-5 last:border-b sm:grid-cols-[4.6rem_minmax(0,1fr)] sm:gap-6"
                >
                  <span className="t-mono leading-7 text-brand-text">v{r.version}</span>
                  <div className="min-w-0">
                    <h3 className="t-body font-semibold text-fg">{r.title}</h3>
                    <p className="mt-1 t-body-sm text-muted">{r.body}</p>
                  </div>
                </li>
              ))}
            </ol>

            <p className="mt-6 t-mono text-faint">
              source ·{' '}
              <a
                href={WHATS_NEW.guarantee.source.href}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-line-strong underline-offset-4 hover:text-brand-text"
              >
                {WHATS_NEW.guarantee.source.label}
              </a>
            </p>
          </div>

          <Reveal className="lg:sticky lg:top-28">
            <div className="depth rounded-card bg-raised p-6">
              <p className="flex items-center gap-2 t-mono text-brand-text">
                <span aria-hidden className="round size-1.5 rounded-full bg-brand" />
                v{FACTS.version} · current
              </p>
              <h3 className="mt-3 t-h3 text-fg">{WHATS_NEW.guarantee.title}</h3>
              <ul className="mt-6 grid gap-6">
                {WHATS_NEW.guarantee.items.map((g) => (
                  <li key={g.title} className="flex items-start gap-2.5">
                    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-proof" />
                    <div>
                      <p className="t-body-sm text-fg">{g.title}</p>
                      <p className="mt-0.5 t-body-sm text-muted">{g.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-6 border-t border-line pt-4 t-body-sm text-faint">{WHATS_NEW.guarantee.honest}</p>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
