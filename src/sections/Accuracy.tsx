import { TriangleAlert } from '../components/icons'

import { AccuracyChart } from '../components/charts/AccuracyChart'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { ACCURACY_FACTS, ACCURACY_SETS } from '../accuracy-data'
import { REPO } from '../content'
import { formatNumber, useI18n, type Lang } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const LOCALE: Record<Lang, string> = {
  en: 'en-US',
  pl: 'pl-PL',
  de: 'de-DE',
  es: 'es-ES',
  fr: 'fr-FR',
  uk: 'uk-UA',
}

function formatDate(iso: string, lang: Lang) {
  const date = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString(LOCALE[lang], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/*
  Search accuracy on fresh questions. Every value in the chart, the highlights
  and the table comes from src/accuracy-data.ts, which check-facts regenerates
  from the committed first-run reports and the frozen query files. The section
  never shows after-fix reruns as if they were first-run results.
*/
export function Accuracy() {
  const { lang, t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="accuracy" className="scroll-mt-24 band-page rhythm-mid" aria-busy="true" />
  const a = lazy.accuracy
  const num = (value: number, digits = 0) => formatNumber(value, lang, digits)

  const rows = ACCURACY_SETS.map((set) => ({
    id: set.id,
    style: a.styles[set.id],
    value: set.top1,
    display: num(set.top1, 3),
    queries: a.queriesLabel(num(set.queries)),
    queriesCount: num(set.queries),
    noTool: a.noToolLabel(num(set.noTool)),
    date: formatDate(set.date, lang),
  }))
  const latest = ACCURACY_SETS[ACCURACY_SETS.length - 1]!
  const latestRow = rows[rows.length - 1]!
  const chartDesc = rows
    .map((row) => `${row.id} (${row.style}): ${row.display}, ${row.queries}, ${row.noTool}, ${row.date}`)
    .join('; ')
  const measuredDate = formatDate(ACCURACY_FACTS.measuredAt, lang)

  return (
    <section id="accuracy" className="scroll-mt-24 band-page rhythm-mid" aria-labelledby="accuracy-title">
      <Container>
        <SectionHeading id="accuracy-title" eyebrow={a.eyebrow} title={a.title} sub={a.sub} />

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-10 border-t border-line pt-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <div className="rounded-card border border-line-strong bg-panel p-5 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="t-body font-semibold text-fg">{a.chartTitle}</h3>
                <p className="t-mono text-faint">{a.axisLabel}</p>
              </div>
              <AccuracyChart className="mt-4" data={rows} title={a.chartTitle} desc={chartDesc} />
            </div>

            <div className="mt-5 hidden max-w-full overflow-x-auto md:block">
              <table className="w-full min-w-[520px] border-collapse text-left">
                <caption className="sr-only">{a.tableCaption}</caption>
                <thead>
                  <tr className="t-mono text-faint">
                    <th scope="col" className="pb-2 pr-2 font-normal whitespace-nowrap">{a.columns.set}</th>
                    <th scope="col" className="pb-2 pr-3 font-normal">{a.columns.style}</th>
                    <th scope="col" className="pb-2 pr-5 text-right font-normal whitespace-nowrap">{a.columns.queries}</th>
                    <th scope="col" className="pb-2 pr-3 font-normal whitespace-nowrap">{a.columns.date}</th>
                    <th scope="col" className="pb-2 text-right font-normal whitespace-nowrap">{a.columns.accuracy}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-t border-line">
                      <th scope="row" className="py-2.5 pr-2 text-left align-top font-normal t-mono whitespace-nowrap text-fg">{row.id}</th>
                      <td className="py-2.5 pr-3 align-top t-body-sm leading-[1.4] text-muted">{row.style}</td>
                      <td className="py-2.5 pr-5 text-right align-top t-mono tabular-nums whitespace-nowrap text-fg">{row.queriesCount}</td>
                      <td className="py-2.5 pr-3 align-top t-mono whitespace-nowrap text-muted">{row.date}</td>
                      <td className="py-2.5 text-right align-top t-mono tabular-nums whitespace-nowrap text-brand-text">{row.display}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="mt-3 t-mono leading-[1.5] break-words text-faint">
              {t.ui.source} ·{' '}
              <a href={`${REPO}/blob/main/console/docs/agent-ux.md`} target="_blank" rel="noreferrer" className={LINK}>
                console/docs/agent-ux.md
              </a>{' '}
              ·{' '}
              <a href={`${REPO}/blob/main/console/docs/proof-agent-ux/control.json`} target="_blank" rel="noreferrer" className={LINK}>
                console/docs/proof-agent-ux/control.json
              </a>{' '}
              · <code className="font-mono text-[12px] text-soft">src/accuracy-data.ts</code> · {measuredDate}
            </p>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <ul className="grid gap-6 border-t border-line pt-5 sm:grid-cols-2 lg:border-t-0 lg:pt-0">
              <li className="min-w-0">
                <p className="t-h2 tabular-nums text-brand-text">{latestRow.display}</p>
                <p className="mt-1.5 t-body-sm font-semibold text-fg">{a.latestLabel}</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">
                  {a.latestNote(num(latest.hits), num(latest.queries))}
                </p>
              </li>
              <li className="min-w-0">
                <p className="t-h2 tabular-nums text-proof">+{num(ACCURACY_FACTS.gain, 3)}</p>
                <p className="mt-1.5 t-body-sm font-semibold text-fg">{a.gainLabel}</p>
                <p className="mt-1 max-w-[24ch] t-body-sm leading-[1.4] text-muted">{a.gainNote}</p>
              </li>
            </ul>

            <div className="mt-8 border-t border-line pt-6">
              <h3 className="flex items-center gap-2 t-body font-semibold text-fg">
                <TriangleAlert aria-hidden className="size-4 shrink-0 text-warn" />
                {a.notesTitle}
              </h3>
              <ul className="mt-3 grid border-t border-line">
                {a.notes.map((note) => (
                  <li key={note} className="border-b border-line py-2.5 t-body-sm leading-[1.45] text-muted">
                    {note}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
