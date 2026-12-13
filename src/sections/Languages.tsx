import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { LANGUAGES } from '../content'

/* Polish and English: the catalogs, the routes, what is migrated and what is left. */
export function Languages() {
  return (
    <section id="languages" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="languages-title">
      <Container>
        <SectionHeading as="h2" eyebrow={LANGUAGES.eyebrow} title={LANGUAGES.title} sub={LANGUAGES.sub} />

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {LANGUAGES.stats.map((s) => (
            <Reveal key={s.label}>
              <div className="depth h-full rounded-card bg-raised p-6">
                <p className="t-h2 text-brand-text">{s.value}</p>
                <p className="mt-2 t-body-sm text-fg">{s.label}</p>
                <p className="mt-1.5 t-body-sm text-muted">{s.note}</p>
              </div>
            </Reveal>
          ))}
        </div>

        <div className="mt-6 rounded-card bg-raised p-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="t-body-sm text-fg">Screens read from the catalog</p>
            <p className="t-mono text-brand-text">20 of 38 routes</p>
          </div>
          <div
            role="img"
            aria-label="Twenty of the thirty-eight console routes read their words from the catalog; eighteen still carry Polish literals."
            className="mt-3 h-[9px] overflow-hidden rounded-full bg-page"
          >
            <span className="block h-full rounded-full bg-brand" style={{ width: '52.6%' }} />
          </div>
          <p className="mt-3 t-body-sm text-muted">
            The shell, the login screen, Settings and the modals of every migrated route follow the switch too. The other
            eighteen views still read Polish with English selected, and the backlog file counts the letters that are left.
          </p>
        </div>

        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          {LANGUAGES.points.map((p, i) => (
            <Reveal key={p.title} delay={Math.min(i, 3) * 120}>
              <div className="depth h-full rounded-card-sm bg-raised p-6">
                <h3 className="t-body font-semibold text-fg">{p.title}</h3>
                <p className="mt-1.5 t-body-sm text-muted">{p.body}</p>
              </div>
            </Reveal>
          ))}
        </div>

        <p className="mt-6 text-center t-mono text-faint">
          source ·{' '}
          <a href={LANGUAGES.source.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
            {LANGUAGES.source.label}
          </a>{' '}
          ·{' '}
          <a href={LANGUAGES.backlog.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
            {LANGUAGES.backlog.label}
          </a>
        </p>
      </Container>
    </section>
  )
}
