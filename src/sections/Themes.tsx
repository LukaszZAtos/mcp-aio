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
      className="relative scroll-mt-24 overflow-hidden border-t border-white/6 bg-[linear-gradient(180deg,#070f10,#050b0d)] py-24 sm:py-28"
      aria-labelledby="themes-title"
    >
      <Container wide>
        <SectionHeading as="h2" eyebrow={THEMES.eyebrow} title={THEMES.title} sub={THEMES.sub} />

        <p className="mt-6 text-center font-mono text-[12px] text-faint">{THEMES.required}</p>

        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {THEMES.items.map((t, i) => (
            <Reveal key={t.id} delay={Math.min(i, 6) * 40}>
              <div className="depth lift flex h-full flex-col rounded-card-sm bg-surface p-5">
                <div className="flex items-center gap-3">
                  <span aria-hidden className="size-6 shrink-0 rounded-full ring-1 ring-inset ring-white/20" style={{ backgroundColor: t.accent }} />
                  <p className="text-[15.5px] font-medium text-fg">{t.name}</p>
                  {t.fallback && (
                    <span className="ml-auto rounded-full bg-brand/12 px-2 py-0.5 font-mono text-[10.5px] text-brand-text">default</span>
                  )}
                </div>
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{t.look}</p>
                <p className="mt-3 font-mono text-[11.5px] text-faint">{t.accent}</p>
                <dl className="mt-4 grid gap-1 border-t border-white/7 pt-3 font-mono text-[11.5px]">
                  {['Text on background', 'Muted text on surface', 'Accent on background', 'Accent on surface'].map((label, n) => (
                    <div key={label} className="flex items-baseline justify-between gap-3">
                      <dt className="text-faint">{label}</dt>
                      <dd className="shrink-0 text-[#a9bab6]">{t.contrast[n].toFixed(2)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Reveal>
          ))}
        </div>

        <p className="mx-auto mt-8 max-w-[860px] text-center text-[13.5px] leading-relaxed text-muted">{THEMES.note}</p>
        <p className="mt-4 text-center font-mono text-[12px] text-faint">
          source ·{' '}
          <a
            href={THEMES.source.href}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-white/20 underline-offset-4 hover:text-brand-text"
          >
            {THEMES.source.label}
          </a>
        </p>
      </Container>
    </section>
  )
}
