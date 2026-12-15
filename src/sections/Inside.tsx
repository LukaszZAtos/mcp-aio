import { Bars } from '../components/charts/Bars'
import { Container } from '../components/Container'
import { Fold } from '../components/Fold'
import { SectionHeading } from '../components/SectionHeading'
import { LANGUAGE_CATALOGS, LANGUAGE_KEYS, LANGUAGES, THEMES } from '../content'
import { MEASURED } from '../facts'

const KEY_ROWS = [
  ...LANGUAGE_CATALOGS.map((l) => ({ label: `keys in ${l.id}.ts`, value: l.display })),
  { label: 'console routes', value: '38' },
  { label: 'Polish letters left in code', value: '14' },
]

/*
  Layout: duo. The eight themes on the left with their real accent and the four
  contrast pairs suite 81 computes; the six active languages on the right with
  the counts, the audited routes and the links to the catalog sources. On a
  phone the long tables sit behind one summary line each.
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
          title="Eight themes, six languages, one token set"
          sub="No console view names a colour or a word; both come from a store."
        />

        <div className="col-span-12 mt-12 grid gap-x-12 gap-y-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{THEMES.title}</h3>
            <p className="mt-1 t-body-sm text-muted">Eight palettes, four contrast pairs, and suite 81 failing below the floor.</p>
            <Fold title="Theme table · 8 rows">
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
            </Fold>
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
            <p className="mt-1 t-body-sm text-muted">One catalog per language, 6 030 keys, switched without a reload.</p>

            <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-4">
              {LANGUAGES.stats.map((s) => (
                <li key={s.label}>
                  <p className="t-h3 text-brand-text">{s.value}</p>
                  <p className="mt-0.5 t-body-sm text-fg">{s.label}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.35] break-words text-faint">{s.note}</p>
                </li>
              ))}
            </ul>

            <div className="mt-5 border-t border-line pt-4">
              <h4 className="t-body-sm font-semibold text-fg">Keys in each active catalogue</h4>
              <Bars
                className="mt-3"
                titleId="keys-chart"
                title="Translation keys in each active catalogue"
                unit="keys"
                max={LANGUAGE_KEYS}
                bars={LANGUAGE_CATALOGS.map((l) => ({ label: l.id, value: l.keys, display: l.display, tone: l.tone }))}
              />
              <p className="mt-2 t-mono leading-[1.4] text-faint">
                source · console/src/lib/locales/pl.ts · en.ts · de.ts · es.ts · uk.ts · fr.ts · {MEASURED.date}
              </p>
              <Fold title="Keys table · 8 rows">
              <table className="mt-3 w-full border-collapse text-left">
                <caption className="sr-only">Keys per active catalogue and the routes that read them</caption>
                <thead>
                  <tr className="t-mono text-faint">
                    <th scope="col" className="pb-1.5 pr-2 font-normal">
                      Measure
                    </th>
                    <th scope="col" className="pb-1.5 text-right font-normal">
                      Value
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {KEY_ROWS.map((r) => (
                    <tr key={r.label} className="border-t border-line">
                      <th scope="row" className="py-1.5 pr-2 text-left font-normal t-body-sm text-muted">
                        {r.label}
                      </th>
                      <td className="py-1.5 text-right t-mono tabular-nums text-fg">{r.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </Fold>
            </div>

            <ul className="mt-5 grid border-t border-line">
              {LANGUAGES.points.map((p) => (
                <li key={p.title} className="border-b border-line py-2.5">
                  <p className="t-body-sm font-semibold text-fg">{p.title}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">{p.body}</p>
                </li>
              ))}
            </ul>

            <p className="mt-3 t-mono leading-[1.4] text-faint">
              source ·{' '}
              <a href={LANGUAGES.source.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                {LANGUAGES.source.label}
              </a>{' '}
              ·{' '}
              <a href={LANGUAGES.audit.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                {LANGUAGES.audit.label}
              </a>{' '}
              ·{' '}
              <a href={LANGUAGES.auditFr.href} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                {LANGUAGES.auditFr.label}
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
