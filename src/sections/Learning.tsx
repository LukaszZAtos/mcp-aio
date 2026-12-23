import { TriangleAlert } from '../components/icons-extra'

import { FailureLearningChart } from '../components/charts/FailureLearningChart'
import { LearningChart } from '../components/charts/LearningChart'
import { NextStepHintChart } from '../components/charts/NextStepHintChart'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { formatNumber, useI18n, type Lang } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { FAILURE_LEARNING, LEARNING_CHUNKS, LEARNING_FACTS, NEXT_STEP_HINT } from '../learning-data'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const LOCALE: Record<Lang, string> = {
  en: 'en-US',
  pl: 'pl-PL',
  de: 'de-DE',
  es: 'es-ES',
  fr: 'fr-FR',
  uk: 'uk-UA',
}

function formatDate(date: Date, lang: Lang) {
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(LOCALE[lang], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/*
  Local usage learning. Every value in the chart and the three numbers comes
  from src/learning-data.ts, which check-facts regenerates and validates from
  the committed R54 simulation report. The section labels the numbers as a
  simulation on a local stream, not live user traffic, and never promises that
  the server understands a request.
*/
export function Learning() {
  const { lang, t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="learning" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const a = lazy.learning
  const num = (value: number, digits = 0) => formatNumber(value, lang, digits)
  const pct = (fraction: number, digits = 0) => `${num(fraction * 100, digits)}%`
  const pctPoints = (value: number, digits = 1) => `${num(value, digits)}%`

  const rows = LEARNING_CHUNKS.map((row) => ({
    chunk: row.chunk,
    label: a.chunkLabel(num(row.chunk)),
    value: row.top1,
    display: pct(row.top1),
  }))
  const chartDesc = rows.map((row) => `${row.label}: ${row.display}`).join('; ')
  const generated = formatDate(new Date(LEARNING_FACTS.generatedAt), lang)

  return (
    <section id="learning" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="learning-title">
      <Container>
        <SectionHeading id="learning-title" eyebrow={a.eyebrow} title={a.title} sub={a.sub} />

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-10 border-t border-line pt-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <div className="rounded-card border border-line-strong bg-panel p-5 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="t-body font-semibold text-fg">{a.chartTitle}</h3>
                <p className="t-mono text-faint">{a.axisLabel}</p>
              </div>
              <LearningChart className="mt-4" data={rows} title={a.chartTitle} desc={chartDesc} />
            </div>

            <div className="mt-5 flex items-start gap-3 rounded-card border border-line-strong bg-panel px-4 py-3">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" />
              <div className="min-w-0">
                <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-warn">{a.simulationBadge}</p>
                <p className="mt-1 t-body-sm leading-[1.45] text-muted">{a.simulationNote}</p>
              </div>
            </div>

            <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[12px] leading-[1.5] text-faint">
              <span>{t.ui.source}</span>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/console/docs/usage-learning.md`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                console/docs/usage-learning.md
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/console/docs/proof-agent-ux/usage-learning.md`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                console/docs/proof-agent-ux/usage-learning.md
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/console/docs/proof-agent-ux/usage-learning.json`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                usage-learning.json
              </a>
              <span aria-hidden>·</span>
              <code className="font-mono text-[12px] text-soft">src/learning-data.ts</code>
              {generated ? (
                <>
                  <span aria-hidden>·</span>
                  <span className="whitespace-nowrap">{generated}</span>
                </>
              ) : null}
            </p>

            <div className="mt-6 rounded-card border border-line-strong bg-panel p-5 sm:p-6" data-learning-next-step>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="t-body font-semibold text-fg">{a.nextStepTitle}</h3>
                <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-warn">{a.simulationBadge}</p>
              </div>
              <NextStepHintChart
                className="mt-4"
                title={a.nextStepChartTitle}
                desc={a.nextStepChartDesc(num(NEXT_STEP_HINT.wrongBefore), num(NEXT_STEP_HINT.wrongAfter))}
                bars={[
                  {
                    key: 'before',
                    label: a.nextStepBeforeLabel,
                    value: NEXT_STEP_HINT.wrongBefore,
                    display: num(NEXT_STEP_HINT.wrongBefore),
                    tone: 'warn',
                  },
                  {
                    key: 'after',
                    label: a.nextStepAfterLabel,
                    value: NEXT_STEP_HINT.wrongAfter,
                    display: num(NEXT_STEP_HINT.wrongAfter),
                    tone: 'proof',
                  },
                ]}
              />
              <ul className="mt-5 grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
                <li className="min-w-0">
                  <p className="t-h3 tabular-nums text-proof">{pctPoints(NEXT_STEP_HINT.wrongReductionPct)}</p>
                  <p className="mt-1 t-body-sm font-semibold leading-[1.35] text-fg">{a.nextStepWrongReductionLabel}</p>
                </li>
                <li className="min-w-0">
                  <p className="t-h3 tabular-nums text-brand-text">{pctPoints(NEXT_STEP_HINT.tokensSavedPct)}</p>
                  <p className="mt-1 t-body-sm font-semibold leading-[1.35] text-fg">{a.nextStepTokensReductionLabel}</p>
                </li>
              </ul>
              <p className="mt-4 t-body-sm leading-[1.5] text-muted">{a.nextStepWhat}</p>
              <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[11px] leading-[1.5] text-faint">
                <span>{t.ui.source}</span>
                <span aria-hidden>·</span>
                <a href={`${REPO}/blob/main/console/docs/proof-agent-ux/next-step.md`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  console/docs/proof-agent-ux/next-step.md
                </a>
                <span aria-hidden>·</span>
                <a href={`${REPO}/blob/main/console/docs/proof-agent-ux/next-step.json`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  next-step.json
                </a>
                <span aria-hidden>·</span>
                <code className="font-mono text-[11px] text-soft">src/learning-data.ts</code>
              </p>
            </div>

            <div className="mt-6 rounded-card border border-line-strong bg-panel p-5 sm:p-6" data-learning-failure>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="t-body font-semibold text-fg">{a.failureTitle}</h3>
                <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-warn">{a.simulationBadge}</p>
              </div>
              <FailureLearningChart
                className="mt-4"
                title={a.failureChartTitle}
                desc={a.failureChartDesc(num(FAILURE_LEARNING.failedBefore), num(FAILURE_LEARNING.failedAfter))}
                bars={[
                  {
                    key: 'before',
                    label: a.failureBeforeLabel,
                    value: FAILURE_LEARNING.failedBefore,
                    display: num(FAILURE_LEARNING.failedBefore),
                    tone: 'warn',
                  },
                  {
                    key: 'after',
                    label: a.failureAfterLabel,
                    value: FAILURE_LEARNING.failedAfter,
                    display: num(FAILURE_LEARNING.failedAfter),
                    tone: 'proof',
                  },
                ]}
              />
              <ul className="mt-5 grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
                <li className="min-w-0">
                  <p className="t-h3 tabular-nums text-proof">{pctPoints(FAILURE_LEARNING.failedReductionPct)}</p>
                  <p className="mt-1 t-body-sm font-semibold leading-[1.35] text-fg">{a.failureFailedReductionLabel}</p>
                </li>
                <li className="min-w-0">
                  <p className="t-h3 tabular-nums text-brand-text">{pctPoints(FAILURE_LEARNING.tokensSavedPct)}</p>
                  <p className="mt-1 t-body-sm font-semibold leading-[1.35] text-fg">{a.failureTokensReductionLabel}</p>
                </li>
              </ul>
              <p className="mt-4 t-body-sm leading-[1.5] text-muted">{a.failureWhat}</p>
              <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[11px] leading-[1.5] text-faint">
                <span>{t.ui.source}</span>
                <span aria-hidden>·</span>
                <a href={`${REPO}/blob/main/console/docs/proof-agent-ux/failure-learning.md`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  console/docs/proof-agent-ux/failure-learning.md
                </a>
                <span aria-hidden>·</span>
                <a href={`${REPO}/blob/main/console/docs/proof-agent-ux/failure-learning.json`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  failure-learning.json
                </a>
                <span aria-hidden>·</span>
                <code className="font-mono text-[11px] text-soft">src/learning-data.ts</code>
              </p>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <ul className="grid gap-5 border-t border-line pt-5 sm:grid-cols-2 lg:border-t-0 lg:pt-0">
              <li className="min-w-0 sm:col-span-2">
                <p className="t-h2 tabular-nums text-proof">{pct(LEARNING_FACTS.overall, 1)}</p>
                <p className="mt-1.5 t-body-sm font-semibold leading-[1.35] text-fg">{a.overallLabel}</p>
                <p className="mt-1 max-w-[46ch] t-body-sm leading-[1.4] text-muted">{a.overallNote(num(LEARNING_FACTS.hits), num(LEARNING_FACTS.queries))}</p>
              </li>
              <li className="min-w-0">
                <p className="t-h2 tabular-nums text-fg">{pct(LEARNING_FACTS.baseline)}</p>
                <p className="mt-1.5 t-body-sm font-semibold leading-[1.35] text-fg">{a.baselineLabel}</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">{a.baselineNote}</p>
              </li>
              <li className="min-w-0">
                <p className="t-h2 tabular-nums text-brand-text">{num(0)}</p>
                <p className="mt-1.5 t-body-sm font-semibold leading-[1.35] text-fg">{a.noDropLabel}</p>
                <p className="mt-1 t-body-sm leading-[1.4] text-muted">{a.noDropNote(num(LEARNING_FACTS.controlSets), num(LEARNING_FACTS.hardQueries))}</p>
              </li>
            </ul>

            <div className="mt-8 border-t border-line pt-6">
              <h3 className="t-body font-semibold text-fg">{a.howTitle}</h3>
              <ul className="mt-3 grid gap-2.5">
                {a.how.map((item) => (
                  <li key={item} className="flex gap-2.5 t-body-sm leading-[1.5] text-muted">
                    <span aria-hidden className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-brand" />
                    <span className="min-w-0">{item}</span>
                  </li>
                ))}
              </ul>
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

        <div
          className="col-span-12 mt-10 border-t border-line pt-8"
          role="region"
          data-learning-capabilities
          aria-labelledby="learning-capabilities-title"
        >
          <h3 id="learning-capabilities-title" className="t-body font-semibold text-fg">
            {a.capabilitiesTitle}
          </h3>
          <p className="mt-1.5 max-w-[80ch] t-body-sm leading-[1.45] text-muted">{a.capabilitiesNote}</p>
          <ul className="mt-5 grid min-w-0 gap-4 md:grid-cols-3">
            {a.capabilities.map((item) => (
              <li key={item.tag} className="min-w-0 rounded-card border border-line bg-panel p-4">
                <p className="break-words t-mono text-[11px] uppercase tracking-[0.08em] text-brand-text">{item.tag}</p>
                <h4 className="mt-1.5 break-words t-body font-semibold leading-[1.35] text-fg">{item.title}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{item.body}</p>
                <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5">
                  {item.endpoints.map((endpoint) => (
                    <li key={endpoint} className="min-w-0 max-w-full">
                      <code className="inline-block max-w-full break-all rounded border border-line px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft">
                        {endpoint}
                      </code>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  )
}
