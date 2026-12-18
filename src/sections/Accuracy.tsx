import { TriangleAlert } from '../components/icons'

import { AccuracyChart } from '../components/charts/AccuracyChart'
import { Control12Chart } from '../components/charts/Control12Chart'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { ACCURACY_COMBINED, ACCURACY_CONTROL12, ACCURACY_FACTS, ACCURACY_SETS } from '../accuracy-data'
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
  Search quality on fresh questions. Every value in the charts, the highlights
  and the table comes from src/accuracy-data.ts, which check-facts regenerates
  and validates from the committed reports, control.json, control12.json and
  the frozen query files. The main chart shows only blind first-run baselines;
  control12's after-fix rerun and the informational combined row are separated
  and labelled so a regression rerun is never presented as a baseline.
*/
export function Accuracy() {
  const { lang, t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) {
    return (
      <section id="quality" className="scroll-mt-24 band-page rhythm-mid" aria-busy="true">
        <span id="accuracy" />
      </section>
    )
  }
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
  const chartDesc = rows
    .map((row) => `${row.id} (${row.style}): ${row.display}, ${row.queries}, ${row.noTool}, ${row.date}`)
    .join('; ')
  const measuredDate = formatDate(ACCURACY_FACTS.measuredAt, lang)

  const c12 = ACCURACY_CONTROL12
  const ratio = (correct: number, total: number) => (total > 0 ? correct / total : 0)
  const afterFixHits = Math.round(c12.afterFix.top1 * c12.queries)
  const control12Metrics = [
    {
      key: 'top1',
      label: a.control12Metrics.top1,
      baseline: c12.baseline.top1,
      baselineDisplay: num(c12.baseline.top1, 3),
      afterFix: c12.afterFix.top1,
      afterFixDisplay: num(c12.afterFix.top1, 3),
    },
    {
      key: 'top3',
      label: a.control12Metrics.top3,
      baseline: c12.baseline.top3,
      baselineDisplay: num(c12.baseline.top3, 3),
      afterFix: c12.afterFix.top3,
      afterFixDisplay: num(c12.afterFix.top3, 3),
    },
    {
      key: 'mrr',
      label: a.control12Metrics.mrr,
      baseline: c12.baseline.mrr,
      baselineDisplay: num(c12.baseline.mrr, 3),
      afterFix: c12.afterFix.mrr,
      afterFixDisplay: num(c12.afterFix.mrr, 3),
    },
    {
      key: 'noTool',
      label: a.control12Metrics.noTool,
      baseline: ratio(c12.baseline.noToolCorrect, c12.baseline.noToolTotal),
      baselineDisplay: `${num(c12.baseline.noToolCorrect)}/${num(c12.baseline.noToolTotal)}`,
      afterFix: ratio(c12.afterFix.noToolCorrect, c12.afterFix.noToolTotal),
      afterFixDisplay: `${num(c12.afterFix.noToolCorrect)}/${num(c12.afterFix.noToolTotal)}`,
    },
  ]

  return (
    <section id="quality" className="scroll-mt-24 band-page rhythm-mid" aria-labelledby="quality-title">
      <span id="accuracy" />
      <Container>
        <SectionHeading id="quality-title" eyebrow={a.eyebrow} title={a.title} sub={a.sub} />

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-10 border-t border-line pt-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <div className="rounded-card border border-line-strong bg-panel p-5 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="t-body font-semibold text-fg">{a.chartTitle}</h3>
                <p className="t-mono text-faint">{a.axisLabel}</p>
              </div>
              <AccuracyChart className="mt-4" data={rows} title={a.chartTitle} desc={chartDesc} />
            </div>

            <div className="mt-5 hidden max-w-full overflow-x-auto md:block" tabIndex={0} role="region" aria-label={a.tableCaption}>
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
                      <th scope="row" className="py-2 pr-2 text-left align-top font-normal t-mono whitespace-nowrap text-fg">{row.id}</th>
                      <td className="py-2 pr-3 align-top t-body-sm leading-[1.4] text-muted">{row.style}</td>
                      <td className="py-2 pr-5 text-right align-top t-mono tabular-nums whitespace-nowrap text-fg">{row.queriesCount}</td>
                      <td className="py-2 pr-3 align-top t-mono whitespace-nowrap text-muted">{row.date}</td>
                      <td className="py-2 text-right align-top t-mono tabular-nums whitespace-nowrap text-brand-text">{row.display}</td>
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
              ·{' '}
              <a href={`${REPO}/blob/main/console/docs/proof-agent-ux/control12.json`} target="_blank" rel="noreferrer" className={LINK}>
                control12.json
              </a>{' '}
              · <code className="font-mono text-[12px] text-soft">src/accuracy-data.ts</code> · {measuredDate}
            </p>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <div className="rounded-card border border-line-strong bg-panel p-5 sm:p-6" data-control12>
              <Control12Chart
                metrics={control12Metrics}
                baselineLabel={a.control12Legend.baseline}
                afterFixLabel={a.control12Legend.afterFix}
                title={a.control12Title}
                desc={a.control12Note}
              />
            </div>

            <ul className="mt-6 grid gap-5 border-t border-line pt-5 sm:grid-cols-2">
              <li className="min-w-0" data-accuracy-control12-baseline>
                <p className="t-h2 tabular-nums text-warn">{num(c12.baseline.top1, 3)}</p>
                <p className="mt-1.5 t-body-sm font-semibold text-fg">{a.baselineLabel}</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">
                  {a.baselineNote(num(c12.hits), num(c12.queries), num(c12.baseline.top3, 3), num(c12.baseline.mrr, 3))}
                </p>
              </li>
              <li className="min-w-0" data-accuracy-control12-after-fix>
                <p className="t-h2 tabular-nums text-proof">{num(c12.afterFix.top1, 3)}</p>
                <p className="mt-1.5 t-body-sm font-semibold text-fg">{a.afterFixLabel}</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">
                  {a.afterFixNote(
                    num(afterFixHits),
                    num(c12.queries),
                    num(c12.afterFix.top3, 3),
                    num(c12.afterFix.mrr, 3),
                    num(c12.afterFix.noToolCorrect),
                    num(c12.afterFix.noToolTotal),
                  )}
                </p>
              </li>
              <li className="min-w-0 sm:col-span-2" data-accuracy-control12-gain>
                <p className="t-h3 tabular-nums text-proof">+{num(ACCURACY_FACTS.gain, 3)}</p>
                <p className="mt-1 t-body-sm font-semibold text-fg">{a.gainLabel}</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">{a.gainNote}</p>
              </li>
            </ul>

            <div className="mt-6 rounded-card border border-line-strong bg-panel p-4" data-accuracy-combined>
              <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-brand-text">{a.combinedLabel}</p>
              <p className="mt-1.5 t-body font-semibold tabular-nums text-fg">
                {num(ACCURACY_COMBINED.top1, 3)} / {num(ACCURACY_COMBINED.top3, 3)} / {num(ACCURACY_COMBINED.mrr, 3)}
              </p>
              <p className="mt-1.5 t-body-sm leading-[1.45] text-muted">
                {a.combinedNote(
                  num(ACCURACY_COMBINED.sets),
                  num(ACCURACY_COMBINED.queries),
                  num(ACCURACY_COMBINED.top1, 3),
                  num(ACCURACY_COMBINED.top3, 3),
                  num(ACCURACY_COMBINED.mrr, 3),
                  num(ACCURACY_COMBINED.noToolCorrect),
                  num(ACCURACY_COMBINED.noToolTotal),
                )}
              </p>
            </div>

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
