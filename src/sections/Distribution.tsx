import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { DISTRIBUTION } from '../content'

/* The npm archive, the container image and the composite action, with what CI proves. */
export function Distribution() {
  return (
    <section
      id="distribution"
      className="relative scroll-mt-24 overflow-hidden border-t border-white/6 bg-[linear-gradient(180deg,#08100f,#050b0d)] py-24 sm:py-28"
      aria-labelledby="distribution-title"
    >
      <Container wide>
        <SectionHeading as="h2" eyebrow={DISTRIBUTION.eyebrow} title={DISTRIBUTION.title} sub={DISTRIBUTION.sub} />

        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          {DISTRIBUTION.tracks.map((t, i) => (
            <Reveal key={t.name} delay={i * 60}>
              <div className="depth flex h-full flex-col rounded-card bg-surface p-5 sm:p-6">
                <h3 className="text-[17px] font-medium text-fg">{t.name}</h3>
                <pre
                  tabIndex={0}
                  aria-label={`${t.name} command`}
                  className="scrollbar-thin mt-3 overflow-x-auto rounded-[10px] bg-black/40 px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-[#ffd166] ring-1 ring-inset ring-white/8"
                >
                  {t.command}
                </pre>
                <p className="mt-3 text-[13.5px] leading-relaxed text-muted">{t.body}</p>
                <ul className="mt-4 grid gap-2 border-t border-white/7 pt-4">
                  {t.points.map((p) => (
                    <li key={p} className="flex items-start gap-2 text-[13px] leading-relaxed text-muted">
                      <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand" />
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          ))}
        </div>

        <p className="mx-auto mt-8 max-w-[860px] text-center text-[13.5px] leading-relaxed text-muted">{DISTRIBUTION.note}</p>
        <p className="mt-4 text-center font-mono text-[12px] text-faint">
          source ·{' '}
          <a
            href={DISTRIBUTION.source.href}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-white/20 underline-offset-4 hover:text-brand-text"
          >
            {DISTRIBUTION.source.label}
          </a>
        </p>
      </Container>
    </section>
  )
}
