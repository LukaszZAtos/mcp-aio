import { Bars } from '../components/charts/Bars'
import { Container } from '../components/Container'
import { Fold } from '../components/Fold'
import { SectionHeading } from '../components/SectionHeading'
import { CONSOLE_ROUTES, CONSOLE_VIEWS, LANGUAGE_CATALOGS, LANGUAGE_KEYS, THEMES } from '../content'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/*
  Layout: duo. The eight themes and the language overview with the counts sit
  on the left; the key chart, the routes and views and the language points sit
  on the right, so both columns fill the same height. On a phone the long tables
  sit behind one summary line each.
*/
export function Inside() {
  const { t, lang } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) {
    return (
      <section id="inside" className="scroll-mt-24 band-page rhythm-short" aria-busy="true">
        <span id="themes" className="sr-only" />
        <span id="languages" className="sr-only" />
      </section>
    )
  }
  const inside = lazy.inside
  const themes = inside.themes
  const languages = inside.languages
  const looks = themes.looks as Record<string, string>
  const date = t.ui.date
  const keyRows = [
    ...LANGUAGE_CATALOGS.map((l) => ({ label: languages.keysIn(l.id), value: lang === 'en' ? l.display : formatNumber(l.keys, lang) })),
    { label: languages.consoleRoutes, value: String(CONSOLE_ROUTES) },
    { label: languages.consoleViews, value: String(CONSOLE_VIEWS) },
    { label: languages.polishLetters, value: '14' },
  ]

  return (
    <section id="inside" className="scroll-mt-24 band-page rhythm-short" aria-labelledby="inside-title">
      <span id="themes" className="sr-only" />
      <span id="languages" className="sr-only" />
      <Container>
        <SectionHeading id="inside-title" eyebrow={inside.heading.eyebrow} title={inside.heading.title} sub={inside.heading.sub} />

        <div className="col-span-12 mt-12 grid gap-x-12 gap-y-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{themes.title}</h3>
            <p className="mt-1 t-body-sm text-muted">{themes.sub}</p>
            <Fold title={themes.foldTitle}>
              <table className="mt-4 w-full table-fixed border-collapse text-left">
                <caption className="sr-only">{themes.required}</caption>
                <thead>
                  <tr className="t-mono text-faint">
                    <th scope="col" className="w-[52%] pb-2 pr-2 font-normal">{themes.columns.theme}</th>
                    <th scope="col" className="hidden pb-2 pr-2 font-normal sm:table-cell">{themes.columns.accent}</th>
                    <th scope="col" className="pb-2 font-normal">{themes.columns.contrast}</th>
                  </tr>
                </thead>
                <tbody>
                  {THEMES.map((theme) => (
                    <tr key={theme.id} className="border-t border-line">
                      <th scope="row" className="py-2 pr-2 text-left font-normal">
                        <span className="flex items-center gap-2 t-body-sm text-fg">
                          <span aria-hidden className="size-3 shrink-0 rounded-full ring-1 ring-inset ring-line-strong" style={{ backgroundColor: theme.accent }} />
                          {theme.name}
                          {theme.fallback && <span className="rounded-full bg-brand/15 px-1.5 t-mono text-brand-text">{themes.defaultLabel}</span>}
                        </span>
                        <span className="mt-0.5 block t-body-sm leading-[1.35] text-faint">{looks[theme.id]}</span>
                      </th>
                      <td className="hidden py-2 pr-2 align-top t-mono text-muted sm:table-cell">{theme.accent}</td>
                      <td className="py-2 align-top t-mono tabular-nums break-words text-muted">{theme.contrast.map((c) => (lang === 'en' ? c.toFixed(2) : formatNumber(c, lang, 2))).join(' · ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Fold>
            <p className="mt-3 t-mono leading-[1.4] text-faint">{themes.required}</p>
            <p className="mt-2 t-body-sm leading-[1.4] text-muted">{themes.note}</p>
            <p className="mt-1 t-mono text-faint">
              {t.ui.source} ·{' '}
              <a href={themes.source.href} target="_blank" rel="noreferrer" className={LINK}>
                {themes.source.label}
              </a>
            </p>

            <div className="mt-10 border-t border-line pt-6">
              <h3 className="t-body font-semibold text-fg">{languages.title}</h3>
              <p className="mt-1 t-body-sm text-muted">{languages.subInline}</p>

              <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-4">
                {languages.stats.map((s) => (
                  <li key={s.label}>
                    <p className="t-h3 text-brand-text">{s.value}</p>
                    <p className="mt-0.5 t-body-sm text-fg">{s.label}</p>
                    <p className="mt-0.5 t-body-sm leading-[1.35] break-words text-faint">{s.note}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <div className="border-t border-line pt-4">
              <h4 className="t-body-sm font-semibold text-fg">{languages.keysHeading}</h4>
              <Bars
                className="mt-3"
                titleId="keys-chart"
                title={languages.keysChartTitle}
                unit={t.ui.keysUnit}
                max={LANGUAGE_KEYS}
                bars={LANGUAGE_CATALOGS.map((l) => ({ label: l.id, value: l.keys, display: lang === 'en' ? l.display : formatNumber(l.keys, lang), tone: l.tone }))}
              />
              <p className="mt-2 t-mono leading-[1.4] text-faint">
                {t.ui.source} · console/src/lib/locales/pl.ts · en.ts · de.ts · es.ts · uk.ts · fr.ts · {date}
              </p>
              <Fold title={languages.keysFoldTitle}>
                <table className="mt-3 w-full border-collapse text-left">
                  <caption className="sr-only">{languages.keysTableCaption}</caption>
                  <thead>
                    <tr className="t-mono text-faint">
                      <th scope="col" className="pb-1.5 pr-2 font-normal">{languages.keysTableHeaders.measure}</th>
                      <th scope="col" className="pb-1.5 text-right font-normal">{languages.keysTableHeaders.value}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keyRows.map((r) => (
                      <tr key={r.label} className="border-t border-line">
                        <th scope="row" className="py-1.5 pr-2 text-left font-normal t-body-sm text-muted">{r.label}</th>
                        <td className="py-1.5 text-right t-mono tabular-nums text-fg">{r.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Fold>
            </div>

            <ul className="mt-5 grid border-t border-line">
              {languages.points.map((p) => (
                <li key={p.title} className="border-b border-line py-2.5">
                  <p className="t-body-sm font-semibold text-fg">{p.title}</p>
                  <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">{p.body}</p>
                </li>
              ))}
            </ul>

            <p className="mt-3 t-mono leading-[1.4] text-faint">
              {t.ui.source} ·{' '}
              {languages.sources.map((s, i) => (
                <span key={s.href}>
                  {i > 0 && ' · '}
                  <a href={s.href} target="_blank" rel="noreferrer" className={LINK}>
                    {s.label}
                  </a>
                </span>
              ))}
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
