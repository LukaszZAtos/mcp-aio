import { TriangleAlert } from '../components/icons'

import { AccuracyChart } from '../components/charts/AccuracyChart'
import { Control12Chart } from '../components/charts/Control12Chart'
import { TaskSetChart } from '../components/charts/TaskSetChart'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { ACCURACY_COMBINED, ACCURACY_CONTROL12, ACCURACY_FACTS, ACCURACY_SETS } from '../accuracy-data'
import { QUALITY_EVAL } from '../quality-eval-data'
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
  const qe = a.eval
  const shortHash = `${QUALITY_EVAL.sha256.slice(0, 12)}…${QUALITY_EVAL.sha256.slice(-8)}`
  const evalRows = QUALITY_EVAL.categories.map((category) => ({
    id: category.id,
    label: qe.categories[category.id],
    value: category.count,
    display: num(category.count),
  }))
  const evalDesc = evalRows.map((row) => `${row.label}: ${row.display}`).join('; ')
  const ruleKeys = qe.rules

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

        <div className="col-span-12 mt-10 border-t border-line pt-10" data-quality-eval aria-labelledby="quality-eval-title">
          <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-brand-text">{qe.eyebrow}</p>
          <h3 id="quality-eval-title" className="mt-2 t-h2 text-fg">{qe.title}</h3>
          <p className="mt-2 max-w-[82ch] t-body-sm leading-[1.5] text-muted">{qe.sub}</p>

          <div className="mt-7 grid gap-x-10 gap-y-8 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7">
              <div className="rounded-card border border-line-strong bg-panel p-5 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h4 className="t-body font-semibold text-fg">{qe.chartTitle}</h4>
                  <p className="t-mono text-faint">{qe.axisLabel}</p>
                </div>
                <TaskSetChart className="mt-4" data={evalRows} title={qe.chartTitle} desc={evalDesc} axisLabel={qe.axisLabel} />
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="min-w-0 rounded-card border border-line-strong bg-panel p-5" data-quality-eval-pending>
                  <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-warn">{qe.firstResultLabel}</p>
                  <p className="mt-1.5 t-h2 tabular-nums text-warn" data-quality-eval-status>{QUALITY_EVAL.firstResult.label}</p>
                  <p className="mt-1 t-body-sm font-semibold text-fg">{qe.firstResultTitle}</p>
                  <p className="mt-1.5 t-body-sm leading-[1.45] text-muted">{qe.firstResultNote}</p>
                  <p className="mt-3 t-mono text-[11px] leading-[1.5] text-faint">
                    {num(QUALITY_EVAL.firstResult.tasks)} {qe.tasksUnit}
                  </p>
                </div>
                <div className="min-w-0 rounded-card border border-dashed border-line-strong bg-panel p-5" data-quality-eval-fixture>
                  <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-muted">{qe.fixtureBadge}</p>
                  <p className="mt-1.5 t-h2 tabular-nums text-muted">
                    {num(QUALITY_EVAL.fixture.passed)}/{num(QUALITY_EVAL.fixture.tasks)}
                  </p>
                  <p className="mt-1 t-body-sm font-semibold text-fg">{qe.fixtureTitle}</p>
                  <p className="mt-1.5 t-body-sm leading-[1.45] text-muted">{qe.fixtureNote}</p>
                </div>
              </div>

              <div className="mt-5 rounded-card border border-line-strong bg-panel p-5">
                <h4 className="t-body font-semibold text-fg">{qe.settingsLabel}</h4>
                <p className="mt-2 break-words t-mono text-[12px] leading-[1.6] text-soft">
                  {QUALITY_EVAL.settings.provider} · {QUALITY_EVAL.settings.model} · temp {num(QUALITY_EVAL.settings.temperature)} · maxTokens {num(QUALITY_EVAL.settings.maxTokens)} · maxTurns {num(QUALITY_EVAL.settings.maxTurns)} · {QUALITY_EVAL.settings.modes.join(' / ')}
                </p>
                <p className="mt-2 t-body-sm leading-[1.45] text-muted">{qe.settingsNote}</p>
                <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line pt-3">
                  <span className="t-mono text-[11px] uppercase tracking-[0.08em] text-brand-text">{qe.hashLabel}</span>
                  <code className="break-all font-mono text-[12px] text-fg" title={QUALITY_EVAL.sha256}>{shortHash}</code>
                </div>
                <p className="mt-1.5 t-body-sm leading-[1.45] text-muted">{qe.hashNote}</p>
                <details className="mt-2">
                  <summary className="cursor-pointer t-body-sm font-semibold text-brand-text">{qe.hashFullLabel}</summary>
                  <code className="mt-2 block break-all rounded border border-line bg-raised/40 p-2 font-mono text-[11px] leading-[1.5] text-soft">
                    {QUALITY_EVAL.sha256}
                  </code>
                </details>
              </div>

              <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[12px] leading-[1.5] text-faint">
                <span>{t.ui.source}</span>
                <span aria-hidden>·</span>
                <a href={`${REPO}/blob/main/${QUALITY_EVAL.taskSetUrl}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  {QUALITY_EVAL.taskSetUrl}
                </a>
                <span aria-hidden>·</span>
                <a href={`${REPO}/blob/main/${QUALITY_EVAL.hashUrl}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  .sha256
                </a>
                <span aria-hidden>·</span>
                <a href={`${REPO}/blob/main/${QUALITY_EVAL.proofUrl}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  {QUALITY_EVAL.proofUrl}
                </a>
                <span aria-hidden>·</span>
                <code className="font-mono text-[12px] text-soft">src/quality-eval-data.ts</code>
                <span aria-hidden>·</span>
                <span className="whitespace-nowrap">{formatDate(QUALITY_EVAL.frozenAt, lang)}</span>
              </p>
            </div>

            <div className="min-w-0 lg:col-span-5">
              <div className="border-t border-line pt-5 lg:border-t-0 lg:pt-0">
                <h4 className="t-body font-semibold text-fg">{qe.rulesTitle}</h4>
                <ul className="mt-3 grid gap-2.5">
                  {ruleKeys.map((item) => (
                    <li key={item} className="flex gap-2.5 t-body-sm leading-[1.5] text-muted">
                      <span aria-hidden className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-brand" />
                      <span className="min-w-0">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
