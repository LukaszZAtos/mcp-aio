import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { THEMES } from '../content'

/*
  The eight themes with the real accent each one uses and the four contrast
  pairs suite 81 computes. The swatch is the only colour on the card, so the
  palette reads as a choice and not as decoration.
*/
export function Themes() {
  return (
    <section
      id="themes"
      className="relative scroll-mt-24 band-page rhythm-short overflow-hidden"
      aria-labelledby="themes-title"
    >
      <Container>
        <SectionHeading as="h2" eyebrow={THEMES.eyebrow} title={THEMES.title} sub={THEMES.sub} />

        <p className="mt-6 text-center t-mono text-faint">{THEMES.required}</p>

        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {THEMES.items.map((t, i) => (
            <Reveal key={t.id} delay={Math.min(i, 3) * 120}>
              <div className="depth lift flex h-full flex-col rounded-card-sm bg-raised p-6">
                <div className="flex items-center gap-3">
                  <span aria-hidden className="size-6 shrink-0 rounded-full ring-1 ring-inset ring-line-strong" style={{ backgroundColor: t.accent }} />
                  <p className="t-body font-semibold text-fg">{t.name}</p>
                  {t.fallback && (
                    <span className="ml-auto rounded-full bg-brand/15 px-2 py-0.5 t-mono text-brand-text">default</span>
                  )}
                </div>
                <p className="mt-2 t-body-sm text-muted">{t.look}</p>
                <p className="mt-3 t-mono text-faint">{t.accent}</p>
                <dl className="mt-6 grid gap-1 border-t border-line pt-4 t-mono">
                  {['Text on background', 'Muted text on surface', 'Accent on background', 'Accent on surface'].map((label, n) => (
                    <div key={label} className="flex items-baseline justify-between gap-3">
                      <dt className="text-faint">{label}</dt>
                      <dd className="shrink-0 text-muted">{t.contrast[n].toFixed(2)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Reveal>
          ))}
        </div>

        <p className="mx-auto mt-8 max-w-[860px] text-center t-body-sm text-muted">{THEMES.note}</p>
        <p className="mt-4 text-center t-mono text-faint">
          source ·{' '}
          <a
            href={THEMES.source.href}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-line-strong underline-offset-4 hover:text-brand-text"
          >
            {THEMES.source.label}
          </a>
        </p>
      </Container>
    </section>
  )
}
