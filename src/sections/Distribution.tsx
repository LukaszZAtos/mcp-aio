import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { DISTRIBUTION } from '../content'

/* The npm archive, the container image and the composite action, with what CI proves. */
export function Distribution() {
  return (
    <section
      id="distribution"
      className="relative scroll-mt-24 band-page rhythm-short overflow-hidden"
      aria-labelledby="distribution-title"
    >
      <Container>
        <SectionHeading as="h2" eyebrow={DISTRIBUTION.eyebrow} title={DISTRIBUTION.title} sub={DISTRIBUTION.sub} />

        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {DISTRIBUTION.tracks.map((t, i) => (
            <Reveal key={t.name} delay={Math.min(i, 3) * 120}>
              <div className="depth flex h-full flex-col rounded-card bg-raised p-6">
                <h3 className="t-body font-semibold text-fg">{t.name}</h3>
                <pre
                  tabIndex={0}
                  aria-label={`${t.name} command`}
                  className="scrollbar-thin mt-3 overflow-x-auto rounded-[10px] bg-page px-3 py-2.5 t-mono text-amber ring-1 ring-inset ring-line"
                >
                  {t.command}
                </pre>
                <p className="mt-3 t-body-sm text-muted">{t.body}</p>
                <ul className="mt-4 grid gap-2 border-t border-line pt-4">
                  {t.points.map((p) => (
                    <li key={p} className="flex items-start gap-2 t-body-sm text-muted">
                      <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" />
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          ))}
        </div>

        <p className="mx-auto mt-8 max-w-[860px] text-center t-body-sm text-muted">{DISTRIBUTION.note}</p>
        <p className="mt-4 text-center t-mono text-faint">
          source ·{' '}
          <a
            href={DISTRIBUTION.source.href}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-line-strong underline-offset-4 hover:text-brand-text"
          >
            {DISTRIBUTION.source.label}
          </a>
        </p>
      </Container>
    </section>
  )
}
