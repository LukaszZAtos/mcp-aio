import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { LANGUAGES, THEMES } from '../content'

/*
  Layout: duo. The eight themes on the left with their real accent and the four
  contrast pairs suite 81 computes; the two languages on the right with the
  counts, the migrated routes and the links to both catalogues.
*/
export function Inside() {
  return (
    <section id="inside" className="scroll-mt-24 band-page rhythm-short" aria-labelledby="inside-title">
      <span id="themes" className="sr-only" />
      <span id="languages" className="sr-only" />
      <Container>
        <SectionHeading
          id="inside-title"
          eyebrow="Inside the console"
          title="Eight themes, two languages, one token set"
          sub="No console view names a colour or a word; both come from a store."
        />

        <div className="col-span-12 mt-12 grid gap-x-12 gap-y-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{THEMES.title}</h3>
            <p className="mt-1 t-body-sm text-muted">Eight palettes, four contrast pairs, and suite 81 failing below the floor.</p>
            <table className="mt-4 w-full table-fixed border-collapse text-left">
              <caption className="sr-only">{THEMES.required}</caption>
              <thead>
                <tr className="t-mono text-faint">
                  <th scope="col" className="w-[52%] pb-2 pr-2 font-normal">Theme</th>
                  <th scope="col" className="hidden pb-2 pr-2 font-normal sm:table-cell">Accent</th>
                  <th scope="col" className="pb-2 font-normal">Contrast</th>
                </tr>
              </thead>
              <tbody>
                {THEMES.items.map((t) => (
                  <tr key={t.id} className="border-t border-line">
                    <th scope="row" className="py-2 pr-2 text-left font-normal">
                      <span className="flex items-center gap-2 t-body-sm text-fg">
                        <span aria-hidden className="size-3 shrink-0 rounded-full ring-1 ring-inset ring-line-strong" style={{ backgroundColor: t.accent }} />
                        {t.name}
                        {t.fallback && <span className="rounded-full bg-brand/15 px-1.5 t-mono text-brand-text">default</span>}
                      </span>
                      <span className="mt-0.5 block t-body-sm leading-[1.35] text-faint">{t.look}</span>
                    </th>
                    <td className="hidden py-2 pr-2 align-top t-mono text-muted sm:table-cell">{t.accent}</td>
                    <td className="py-2 align-top t-mono tabular-nums break-words text-muted">{t.contrast.map((c) => c.toFixed(2)).join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 t-mono leading-[1.4] text-faint">{THEMES.required}</p>
            <p className="mt-2 t-body-sm leading-[1.4] text-muted">{THEMES.note}</p>
            <p className="mt-1 t-mono text-faint">
              source ·{' '}
              <a href={THEMES.source.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                {THEMES.source.label}
              </a>
            </p>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <h3 className="t-body font-semibold text-fg">{LANGUAGES.title}</h3>
            <p className="mt-1 t-body-sm text-muted">One catalog per language, 3 022 keys, switched without a reload.</p>

            <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-4">
              {LANGUAGES.stats.map((s) => (
                <li key={s.label}>
                  <p className="t-h3 text-brand-text">{s.value}</p>
                  <p className="mt-0.5 t-body-sm text-fg">{s.label}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.35] text-faint">{s.note}</p>
                </li>
              ))}
            </ul>

            <div className="mt-5 border-t border-line pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="t-body-sm text-fg">Screens read from the catalog</p>
                <p className="t-mono text-brand-text">20 of 38 routes</p>
              </div>
              <div
                role="img"
                aria-label="Twenty of the thirty-eight console routes read their words from the catalog; eighteen still carry Polish literals."
                className="mt-2 h-[7px] overflow-hidden rounded-full bg-page"
              >
                <span className="block h-full rounded-full bg-brand" style={{ width: '52.6%' }} />
              </div>
            </div>

            <ul className="mt-5 grid border-t border-line">
              {LANGUAGES.points.map((p) => (
                <li key={p.title} className="border-b border-line py-2.5">
                  <p className="t-body-sm font-semibold text-fg">{p.title}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">{p.body}</p>
                </li>
              ))}
            </ul>

            <p className="mt-3 t-mono text-faint">
              source ·{' '}
              <a href={LANGUAGES.source.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                {LANGUAGES.source.label}
              </a>{' '}
              ·{' '}
              <a href={LANGUAGES.backlog.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                {LANGUAGES.backlog.label}
              </a>
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
