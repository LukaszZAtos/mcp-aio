import { Check } from '../components/icons'

import { Container } from '../components/Container'
import { Fold } from '../components/Fold'
import { SectionHeading } from '../components/SectionHeading'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'

const OPEN = 5

/*
  Layout: list. The newest releases as ruled rows with their note, and the
  rest folded behind one summary. Every version keeps its title, and the
  changelog link stays. On a phone the notes fold as well.
*/
export function Releases() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="whats-new" className="scroll-mt-24 band-page rhythm-short" aria-busy="true" />
  const r = lazy.releases
  const recent = r.items.slice(0, OPEN)
  const older = r.items.slice(OPEN)
  const first = older[0]?.version ?? ''
  const last = older[older.length - 1]?.version ?? ''

  return (
    <section id="whats-new" className="scroll-mt-24 band-page rhythm-short" aria-labelledby="whats-new-title">
      <Container>
        <SectionHeading id="whats-new-title" eyebrow={r.eyebrow} title={r.title} sub={r.sub(recent.length, older.length)} />

        <div className="col-span-12 mt-10 grid gap-x-12 gap-y-8 lg:grid-cols-12">
          <Fold open title={r.recentFold(recent.length)}>
            <ol className="lg:col-span-7">
              {recent.map((item) => (
                <li key={item.version} className="grid gap-x-6 gap-y-1 border-t border-line py-4 sm:grid-cols-[4.5rem_minmax(0,1fr)]">
                  <span className="t-mono leading-6 text-brand-text">v{item.version}</span>
                  <div className="min-w-0">
                    <h3 className="t-body-sm font-semibold text-fg">{item.title}</h3>
                    <p className="mt-0.5 t-body-sm leading-[1.45] text-muted">{item.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Fold>

          <div className="lg:col-span-5">
            <div className="border-t border-line pt-4">
              <p className="flex items-center gap-2 t-mono text-brand-text">
                <span aria-hidden className="size-1.5 rounded-full bg-brand" />
                {r.currentLabel}
              </p>
              <h3 className="mt-2 t-h3 text-fg">{r.guarantee.title}</h3>
              <ul className="mt-4 grid">
                {r.guarantee.items.map((g) => (
                  <li key={g.title} className="flex items-start gap-2.5 border-t border-line py-3">
                    <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                    <div>
                      <p className="t-body-sm text-fg">{g.title}</p>
                      <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">{g.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-2 t-body-sm leading-[1.4] text-faint">{r.guarantee.honest}</p>
            </div>
          </div>
        </div>

        <details className="col-span-12 mt-8 border-t border-line pt-4">
          <summary className="t-mono text-brand-text">{r.olderSummary(older.length, first, last)}</summary>
          <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">
            {older.map((item) => (
              <li key={item.version} className="grid grid-cols-[3.6rem_minmax(0,1fr)] gap-2 border-t border-line py-2">
                <span className="t-mono text-muted">v{item.version}</span>
                <span className="t-body-sm leading-[1.4] text-soft">{item.title}</span>
              </li>
            ))}
          </ul>
        </details>

        <p className="col-span-12 mt-4 t-mono text-faint">
          {t.ui.source} ·{' '}
          <a
            href={r.guarantee.source.href}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-line-strong underline-offset-4 hover:text-brand-text"
          >
            {r.guarantee.source.label}
          </a>
        </p>
      </Container>
    </section>
  )
}
