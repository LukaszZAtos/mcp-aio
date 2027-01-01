import { AlertForecastChart } from '../components/charts/AlertForecastChart'
import { ContextPackChart } from '../components/charts/ContextPackChart'
import { ImprovementDeltaChart } from '../components/charts/ImprovementDeltaChart'
import { MetricFamiliesChart } from '../components/charts/MetricFamiliesChart'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import {
  ALERT_FACTS,
  FORECAST_SAMPLES,
  IMPROVEMENT_FACTS,
  IMPROVEMENT_TOOLS,
  type ImprovementKpi,
  type ImprovementKpiId,
} from '../improvement-data'
import { CONTEXT_OPTIMIZER_FACTS, CONTEXT_PACK_BENCHMARK_R598, CONTEXT_PACK_BENCHMARK_R599, CONTEXT_PACK_MEASUREMENT } from '../context-optimizer-data'
import { PROMETHEUS_FACTS } from '../observability-data'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CODE = 'inline-block max-w-full break-all rounded border border-line px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft'

function blob(path: string) {
  return `${REPO}/blob/main/${path}`
}

const r598Benchmark = CONTEXT_PACK_BENCHMARK_R598
const r598After = r598Benchmark.comparison.pack.after
const r599Benchmark = CONTEXT_PACK_BENCHMARK_R599
const r599Full = r599Benchmark.after.variants.find((variant) => variant.id === 'full')!
const r599Clipped = r599Benchmark.after.variants.find((variant) => variant.id === 'clipped')!
const r599Before = r599Benchmark.comparison.pack.before
const r599After = r599Benchmark.comparison.pack.after
const packRow = (
  id: string,
  round: string,
  labelKey: string,
  metrics: typeof r599After,
) => ({
  id,
  round,
  labelKey,
  inputTokens: { mean: metrics.inputMean, median: metrics.inputMedian, p95: metrics.inputP95 },
  outputTokens: { mean: metrics.outputMean },
  timeMs: { mean: metrics.timeMean },
  relevance: { mean: metrics.relevancePct / 100 },
  missedCriticalSections: metrics.missedCriticalSections,
  traceCoverage: { passed: metrics.tracePassed, total: metrics.traceTotal },
  savingsPct: {
    inputTokens: { mean: metrics.savingsMean, median: metrics.savingsMedian, p95: metrics.savingsP95 },
  },
})
const BENCHMARK_ROWS = [
  { ...r599Full, round: 'R599', labelKey: 'full' },
  { ...r599Clipped, round: 'R599', labelKey: 'clipped' },
  packRow('pack-before', 'R593', 'pack-before', r599Before),
  packRow('pack-after', 'R598', 'pack-after', r598After),
  packRow('pack-after-r599', 'R599', 'pack-after-r599', r599After),
]

/*
  R238/R241/R244: Continuous Improvement (R226), operator cost alerts with
  forecast (R223), Prometheus /metrics with OpenTelemetry (R230/R223) and the
  R225 context optimizer. Every fact comes from src/improvement-data.ts,
  src/observability-data.ts and src/context-optimizer-data.ts, checked
  against the repository docs, source and sample payloads by
  console/tests/site-improvement-data.test.ts,
  console/tests/site-observability-data.test.ts and
  console/tests/site-context-optimizer-data.test.ts. The R226 chart is
  explicitly labelled as demo output from example inputs, not a live
  measurement; the R223 chart uses the sample token budgets from
  src/mcp-apps-data.ts and says that no live production alert telemetry is
  committed; the R241 chart shows metric-family counts derived from the R230
  source, not live scrape values; the R244 chart shows the frozen R225
  context-pack measurement (local ceil(chars/4) estimates for context
  selection only, not model answer quality or host token billing).
*/
export function Improvement() {
  const { lang, t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="improvement" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const a = lazy.improvement
  const num = (value: number, digits = 0) => formatNumber(value, lang, digits)
  const signedPct = (value: number) => {
    const digits = Number.isInteger(value) ? 0 : 2
    const sign = value > 0 ? '+' : value < 0 ? '-' : ''
    return `${sign}${formatNumber(Math.abs(value), lang, digits)}%`
  }
  const pct = (value: number) => `${formatNumber(value, lang, Number.isInteger(value) ? 0 : 1)}%`

  const kpiRows = IMPROVEMENT_FACTS.demo.kpis.map((kpi: ImprovementKpi) => {
    const id = kpi.id as ImprovementKpiId
    return {
      id,
      label: a.cycle.kpiNames[id],
      value: kpi.changePct,
      display: signedPct(kpi.changePct),
      good: kpi.improving,
      current: kpi.current,
      previous: kpi.previous,
      digits: kpi.digits,
      unit: kpi.unit,
    }
  })
  const kpiDesc = kpiRows.map((row) => `${row.label}: ${row.display}`).join('; ')

  const forecastRows = FORECAST_SAMPLES.map((row) => ({
    id: row.id,
    label: row.label,
    period: a.alerts.periodNames[row.period],
    usedPct: row.usedPct,
    projectedPct: row.projectedPct,
    usedTokens: row.usedTokens,
    limitTokens: row.limitTokens,
    warningPct: row.warningPct,
    willExceed: row.willExceed,
  }))
  const forecastDesc = forecastRows
    .map(
      (row) =>
        `${row.label} (${row.period}): ${a.alerts.usedLabel} ${pct(row.usedPct)}, ${a.alerts.projectedLabel} ${pct(row.projectedPct)}, ${row.willExceed ? a.alerts.overLabel : a.alerts.okLabel}`,
    )
    .join('; ')

  const metricTypeRows = (['counter', 'histogram', 'gauge'] as const).map((type) => ({
    type,
    label: a.observability.typeNames[type],
    count: PROMETHEUS_FACTS.metrics.filter((metric) => metric.type === type).length,
  }))
  const metricDesc = metricTypeRows.map((row) => `${row.label}: ${num(row.count)}`).join('; ')

  const packRows = [
    {
      id: 'before' as const,
      label: a.contextOptimizer.beforeLabel,
      tokens: CONTEXT_PACK_MEASUREMENT.beforeTokens,
      hits: CONTEXT_PACK_MEASUREMENT.hitsBefore,
    },
    {
      id: 'after' as const,
      label: a.contextOptimizer.afterLabel,
      tokens: CONTEXT_PACK_MEASUREMENT.afterTokens,
      hits: CONTEXT_PACK_MEASUREMENT.hitsAfter,
    },
  ]
  const packDesc = packRows
    .map(
      (row) =>
        `${row.label}: ${num(row.tokens)} ${a.contextOptimizer.unit}, ${a.contextOptimizer.hitsLabel} ${row.hits}/${CONTEXT_PACK_MEASUREMENT.totalTasks}`,
    )
    .join('; ')
  const packReductionPct =
    Math.round((1 - CONTEXT_PACK_MEASUREMENT.afterTokens / CONTEXT_PACK_MEASUREMENT.beforeTokens) * 1000) / 10

  return (
    <section id="improvement" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="improvement-title">
      <Container>
        <SectionHeading id="improvement-title" eyebrow={a.eyebrow} title={a.title} sub={a.sub} />

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-10 border-t border-line pt-10 lg:grid-cols-12">
          <article
            data-improvement-cycle
            className="min-w-0 rounded-card border border-line-strong bg-panel p-5 sm:p-6 lg:col-span-7"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="min-w-0 break-words t-body font-semibold text-fg">{a.cycle.title}</h3>
              <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{a.cycle.badge}</p>
            </div>
            <p className="mt-2 max-w-[86ch] break-words t-body-sm leading-[1.45] text-muted">{a.cycle.body}</p>

            <ol className="mt-5 grid gap-x-5 gap-y-2 border-t border-line pt-4 sm:grid-cols-2">
              {a.cycle.steps.map((step, i) => (
                <li key={step} className="flex min-w-0 gap-2.5 t-body-sm leading-[1.4] text-soft">
                  <span className="shrink-0 t-mono text-[12px] text-brand-text">{String(i + 1).padStart(2, '0')}</span>
                  <span className="min-w-0 break-words">{step}</span>
                </li>
              ))}
            </ol>

            <div className="mt-6 min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.cycle.chartTitle}</h4>
                <p className="t-mono text-[11px] text-faint">{a.cycle.chartAxis}</p>
              </div>
              <ImprovementDeltaChart className="mt-4" data={kpiRows} title={a.cycle.chartTitle} desc={kpiDesc} />
              <p className="mt-4 t-mono text-[11px] uppercase tracking-[0.08em] text-warn">{a.cycle.demoBadge}</p>
              <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">{a.cycle.demoNote}</p>
              <dl className="mt-3 grid gap-x-5 gap-y-1.5 border-t border-line pt-3 sm:grid-cols-2">
                {kpiRows.map((row) => (
                  <div key={row.id} className="flex min-w-0 items-baseline justify-between gap-3">
                    <dt className="min-w-0 break-words t-mono text-[11px] leading-[1.3] text-faint">{row.label}</dt>
                    <dd className="shrink-0 t-mono text-[11px] tabular-nums text-soft">
                      {num(row.previous, row.digits)} → {num(row.current, row.digits)}
                      {row.unit === 'usd' ? ' USD' : ''}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="mt-6 border-t border-line pt-4">
              <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{a.cycle.toolsTitle}</h4>
              <ul className="mt-3 grid border-t border-line">
                {IMPROVEMENT_TOOLS.map((tool) => (
                  <li key={tool.name} className="min-w-0 border-b border-line py-2.5">
                    <code className={`${CODE} text-[12px]`}>{tool.name}</code>
                    <p className="mt-1 break-words t-body-sm leading-[1.4] text-muted">{a.cycle.toolRoles[tool.role]}</p>
                  </li>
                ))}
              </ul>

              <div className="mt-4 grid min-w-0 gap-x-6 gap-y-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{a.cycle.groupLabel}</p>
                  <code className={`${CODE} mt-1.5`}>{IMPROVEMENT_FACTS.group}</code>
                </div>
                <div className="min-w-0">
                  <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{a.cycle.storeLabel}</p>
                  <code className={`${CODE} mt-1.5`}>{IMPROVEMENT_FACTS.store}</code>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{a.cycle.apiLabel}</p>
                  <ul className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
                    {IMPROVEMENT_FACTS.api.map((endpoint) => (
                      <li key={endpoint} className="min-w-0 max-w-full">
                        <code className={CODE}>{endpoint}</code>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <p className="mt-4 break-words t-body-sm leading-[1.45] text-muted">
                <span className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{a.cycle.decisionsLabel}</span>{' '}
                <code className="font-mono text-[12px] text-soft">adopted · reverted · inconclusive</code>. {a.cycle.decisionsNote}
              </p>

              <div className="mt-4 border-t border-line pt-3">
                <h5 className="t-body-sm font-semibold text-fg">{a.cycle.hookTitle}</h5>
                <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">{a.cycle.hookNote}</p>
              </div>

              <p className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[11px] leading-[1.5] text-faint">
                <span>{t.ui.source}</span>
                <span aria-hidden>·</span>
                <a href={blob(IMPROVEMENT_FACTS.docs.guide)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  {IMPROVEMENT_FACTS.docs.guide}
                </a>
                <span aria-hidden>·</span>
                <a href={blob(IMPROVEMENT_FACTS.docs.proof)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  {IMPROVEMENT_FACTS.docs.proof}
                </a>
                <span aria-hidden>·</span>
                <a href={blob(IMPROVEMENT_FACTS.docs.demo)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  {IMPROVEMENT_FACTS.docs.demo}
                </a>
              </p>
            </div>
          </article>

          <article
            data-cost-alerts
            className="min-w-0 rounded-card border border-line-strong bg-panel p-5 sm:p-6 lg:col-span-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="min-w-0 break-words t-body font-semibold text-fg">{a.alerts.title}</h3>
              <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{a.alerts.badge}</p>
            </div>
            <p className="mt-2 max-w-[86ch] break-words t-body-sm leading-[1.45] text-muted">{a.alerts.body}</p>

            <div className="mt-5 min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.alerts.chartTitle}</h4>
                <p className="t-mono text-[11px] text-faint">{a.alerts.chartAxis}</p>
              </div>
              <AlertForecastChart
                className="mt-4"
                data={forecastRows}
                title={a.alerts.chartTitle}
                desc={forecastDesc}
                labels={{
                  used: a.alerts.usedLabel,
                  projected: a.alerts.projectedLabel,
                  limit: a.alerts.limitLabel,
                  warning: a.alerts.warningLabel,
                  over: a.alerts.overLabel,
                  ok: a.alerts.okLabel,
                }}
              />
              <p className="mt-4 t-mono text-[11px] uppercase tracking-[0.08em] text-warn">{a.alerts.sampleBadge}</p>
              <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">{a.alerts.sampleNote}</p>
            </div>

            <div className="mt-6 border-t border-line pt-4">
              <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{a.alerts.eventsTitle}</h4>
              <ul className="mt-3 grid gap-2.5">
                {ALERT_FACTS.eventTypes.map((eventName, i) => (
                  <li key={eventName} className="min-w-0">
                    <code className={`${CODE} text-[12px]`}>{eventName}</code>
                    <p className="mt-1 break-words t-body-sm leading-[1.4] text-muted">{a.alerts.eventNotes[i]}</p>
                  </li>
                ))}
              </ul>

              <div className="mt-4 grid min-w-0 gap-x-5 gap-y-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{a.alerts.resourceLabel}</p>
                  <code className={`${CODE} mt-1.5`}>{ALERT_FACTS.resource}</code>
                </div>
                <div className="min-w-0">
                  <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{a.alerts.endpointLabel}</p>
                  <code className={`${CODE} mt-1.5`}>{ALERT_FACTS.endpoint}</code>
                </div>
              </div>

              <div className="mt-4 border-t border-line pt-3">
                <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{a.alerts.forecastTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.alerts.forecastNote}</p>
              </div>

              <div className="mt-4 border-t border-line pt-3">
                <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{a.alerts.otelTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.alerts.otelNote}</p>
                <p className="mt-2 break-words t-mono text-[11px] leading-[1.5] text-soft">
                  {[...ALERT_FACTS.otel.span, ...ALERT_FACTS.otel.metrics].join(' · ')}
                </p>
              </div>

              <p className="mt-4 break-words t-body-sm leading-[1.45] text-faint">{a.alerts.deferredNote}</p>

              <p className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[11px] leading-[1.5] text-faint">
                <span>{t.ui.source}</span>
                <span aria-hidden>·</span>
                <a href={blob(ALERT_FACTS.docs.runbook)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  {ALERT_FACTS.docs.runbook}
                </a>
                <span aria-hidden>·</span>
                <a href={blob(ALERT_FACTS.docs.proof)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  {ALERT_FACTS.docs.proof}
                </a>
                <span aria-hidden>·</span>
                <a href={blob(ALERT_FACTS.docs.sampleData)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                  {ALERT_FACTS.docs.sampleData}
                </a>
              </p>
            </div>
          </article>

          <article
            data-observability
            className="min-w-0 rounded-card border border-line-strong bg-panel p-5 sm:p-6 lg:col-span-12"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="min-w-0 break-words t-body font-semibold text-fg">{a.observability.title}</h3>
              <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{a.observability.badge}</p>
            </div>
            <p className="mt-2 max-w-[86ch] break-words t-body-sm leading-[1.45] text-muted">{a.observability.body}</p>

            <div className="mt-6 grid gap-x-8 gap-y-7 border-t border-line pt-5 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-5">
                <div className="min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5">
                  <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.observability.chartTitle}</h4>
                  <MetricFamiliesChart
                    className="mt-4"
                    data={metricTypeRows}
                    title={a.observability.chartTitle}
                    desc={metricDesc}
                  />
                  <p className="mt-4 break-words t-body-sm leading-[1.45] text-muted">{a.observability.chartNote}</p>
                </div>
              </div>

              <div className="min-w-0 lg:col-span-7">
                <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{a.observability.metricsTitle}</h4>
                <ul className="mt-3 grid gap-2.5">
                  {PROMETHEUS_FACTS.metrics.map((metric) => (
                    <li
                      key={metric.name}
                      data-metric-family={metric.id}
                      className="min-w-0 rounded-card border border-line bg-page p-3.5"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <code className={`${CODE} text-[12px]`}>{metric.name}</code>
                        <span className="shrink-0 t-mono text-[10px] uppercase tracking-[0.08em] text-brand-text">
                          {a.observability.typeNames[metric.type]}
                        </span>
                      </div>
                      <p className="mt-1.5 break-words t-body-sm leading-[1.4] text-muted">
                        {a.observability.metricMeanings[metric.id]}
                      </p>
                      <div className="mt-2 grid min-w-0 gap-1.5 sm:grid-cols-2">
                        <p className="min-w-0 break-words t-mono text-[10px] leading-[1.45] text-faint">
                          <span className="text-soft">{a.observability.labelsLabel}:</span> {metric.labels.join(' · ')}
                        </p>
                        <p className="min-w-0 break-words t-mono text-[10px] leading-[1.45] text-faint">
                          <span className="text-soft">{a.observability.otelLabel}:</span> {metric.otel}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-7 grid gap-x-8 gap-y-7 border-t border-line pt-5 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-5">
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.observability.accessTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.observability.accessNote}</p>
                <dl className="mt-3 grid gap-2 border-t border-line pt-3">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <dt className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                      {a.observability.endpointLabel}
                    </dt>
                    <dd className="min-w-0 max-w-full">
                      <code className={CODE}>{PROMETHEUS_FACTS.endpoint}</code>
                    </dd>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <dt className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                      {a.observability.formatLabel}
                    </dt>
                    <dd className="min-w-0 max-w-full text-soft">
                      <span className="break-words t-body-sm">{PROMETHEUS_FACTS.format}</span>
                      <code className={`${CODE} mt-1`}>{PROMETHEUS_FACTS.contentType}</code>
                    </dd>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <dt className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                      {a.observability.cacheLabel}
                    </dt>
                    <dd className="min-w-0 max-w-full">
                      <code className={CODE}>{PROMETHEUS_FACTS.cacheControl}</code>
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 min-w-0">
                  <h4 className="min-w-0 break-words t-mono text-[12px] uppercase tracking-[0.08em] text-faint">
                    {a.observability.scrapeTitle}
                  </h4>
                  <pre
                    tabIndex={0}
                    role="region"
                    aria-label={a.observability.scrapeTitle}
                    className="mt-2 max-w-full overflow-x-auto rounded-card border border-line bg-page p-3.5 t-mono text-[11px] leading-[1.5] text-soft"
                  >
                    <code>{PROMETHEUS_FACTS.scrapeExample}</code>
                  </pre>
                  <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">{a.observability.scrapeNote}</p>
                </div>
              </div>

              <div className="min-w-0 lg:col-span-7">
                <div className="min-w-0">
                  <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.observability.labelsTitle}</h4>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.observability.labelsNote}</p>
                  <ul className="mt-2 flex min-w-0 flex-wrap gap-1.5">
                    {PROMETHEUS_FACTS.labels.map((label) => (
                      <li key={label} className="min-w-0 max-w-full">
                        <code className={CODE}>{label}</code>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4 border-t border-line pt-3">
                  <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.observability.histogramTitle}</h4>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.observability.histogramNote}</p>
                  <p className="mt-2 break-words t-mono text-[11px] leading-[1.5] text-soft">
                    {[...PROMETHEUS_FACTS.histogram.suffixes, PROMETHEUS_FACTS.histogram.extraBucket].join(' · ')}
                  </p>
                </div>

                <div className="mt-4 border-t border-line pt-3">
                  <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.observability.otelTitle}</h4>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.observability.otelNote}</p>
                  <p className="mt-2 break-words t-mono text-[11px] leading-[1.5] text-soft">
                    {[...PROMETHEUS_FACTS.otel.span, ...PROMETHEUS_FACTS.otel.metrics].join(' · ')}
                  </p>
                </div>
              </div>
            </div>

            <p className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-4 t-mono text-[11px] leading-[1.5] text-faint">
              <span>{t.ui.source}</span>
              <span aria-hidden>·</span>
              <a href={blob(PROMETHEUS_FACTS.docs.runbook)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {PROMETHEUS_FACTS.docs.runbook}
              </a>
              <span aria-hidden>·</span>
              <a href={blob(PROMETHEUS_FACTS.docs.proof)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {PROMETHEUS_FACTS.docs.proof}
              </a>
              <span aria-hidden>·</span>
              <a href={blob(PROMETHEUS_FACTS.docs.source)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {PROMETHEUS_FACTS.docs.source}
              </a>
            </p>
          </article>

          <article
            id="context-optimizer"
            data-context-optimizer
            className="min-w-0 scroll-mt-24 rounded-card border border-line-strong bg-panel p-5 sm:p-6 lg:col-span-12"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="min-w-0 break-words t-body font-semibold text-fg">{a.contextOptimizer.title}</h3>
              <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{a.contextOptimizer.badge}</p>
            </div>
            <p className="mt-2 max-w-[96ch] break-words t-body-sm leading-[1.45] text-muted">{a.contextOptimizer.body}</p>

            <div className="mt-6 grid gap-x-8 gap-y-7 border-t border-line pt-5 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-5">
                <div className="min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5">
                  <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.contextOptimizer.chartTitle}</h4>
                  <ContextPackChart
                    className="mt-4"
                    data={packRows}
                    title={a.contextOptimizer.chartTitle}
                    desc={packDesc}
                    hitsLabel={a.contextOptimizer.hitsLabel}
                    unitLabel={a.contextOptimizer.unit}
                    totalTasks={CONTEXT_PACK_MEASUREMENT.totalTasks}
                  />
                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3">
                    <div className="min-w-0">
                      <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.reductionLabel}</p>
                      <p className="mt-0.5 t-mono text-[15px] font-semibold tabular-nums text-brand-text">
                        -{formatNumber(packReductionPct, lang, 1)}%
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.tasksLabel}</p>
                      <p className="mt-0.5 t-mono text-[15px] font-semibold tabular-nums text-soft">
                        {CONTEXT_PACK_MEASUREMENT.hitsAfter}/{CONTEXT_PACK_MEASUREMENT.totalTasks}
                      </p>
                    </div>
                  </div>
                  <p className="mt-4 t-mono text-[11px] uppercase tracking-[0.08em] text-warn">{a.contextOptimizer.chartBadge}</p>
                  <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">{a.contextOptimizer.chartNote}</p>
                </div>
              </div>

              <div className="min-w-0 lg:col-span-7">
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.contextOptimizer.budgetTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.contextOptimizer.budgetNote}</p>
                <dl className="mt-3 grid gap-2 border-t border-line pt-3 sm:grid-cols-3">
                  <div className="min-w-0">
                    <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.defaultLabel}</dt>
                    <dd className="mt-0.5 t-mono text-[12px] text-soft">{CONTEXT_OPTIMIZER_FACTS.budget.defaultTokens}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.rangeLabel}</dt>
                    <dd className="mt-0.5 t-mono text-[12px] text-soft">
                      {CONTEXT_OPTIMIZER_FACTS.budget.minTokens}–{CONTEXT_OPTIMIZER_FACTS.budget.maxTokens}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.perCallLabel}</dt>
                    <dd className="mt-0.5 min-w-0 break-words t-mono text-[12px] text-soft">
                      <code className="break-all">{CONTEXT_OPTIMIZER_FACTS.budget.env}</code>
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 border-t border-line pt-4">
                  <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.contextOptimizer.sourcesTitle}</h4>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.contextOptimizer.sourcesNote}</p>
                  <ul className="mt-3 grid min-w-0 gap-x-5 gap-y-2 sm:grid-cols-2">
                    {CONTEXT_OPTIMIZER_FACTS.sources.map((source) => (
                      <li key={source.id} className="min-w-0">
                        <p className="break-words t-body-sm leading-[1.35] text-soft">{a.contextOptimizer.sourceNames[source.id]}</p>
                        <code className={`${CODE} mt-1 text-[10px]`}>{source.citation}</code>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="mt-7 grid gap-x-8 gap-y-7 border-t border-line pt-5 lg:grid-cols-2">
              <div className="min-w-0">
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.contextOptimizer.historyTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.contextOptimizer.historyNote}</p>
                <dl className="mt-3 grid gap-2 border-t border-line pt-3">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                    <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.historyFileLabel}</dt>
                    <dd className="min-w-0 max-w-full"><code className={`${CODE} break-all`}>{CONTEXT_OPTIMIZER_FACTS.promptHistory.file}</code></dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.historyFieldsLabel}</dt>
                    <dd className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
                      {[...CONTEXT_OPTIMIZER_FACTS.promptHistory.fields, ...CONTEXT_OPTIMIZER_FACTS.promptHistory.optionalFields].map((field) => (
                        <code key={field} className={CODE}>{field}</code>
                      ))}
                    </dd>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                    <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.historyFullLabel}</dt>
                    <dd className="break-words t-body-sm text-soft">{a.contextOptimizer.historyFullValue}</dd>
                  </div>
                </dl>
              </div>

              <div className="min-w-0">
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.contextOptimizer.feedbackTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.contextOptimizer.feedbackNote}</p>
                <div className="mt-3 border-t border-line pt-3">
                  <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.feedbackOutcomesLabel}</p>
                  <ul className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
                    {CONTEXT_OPTIMIZER_FACTS.feedback.outcomes.map((outcome) => (
                      <li key={outcome} className="min-w-0 max-w-full"><code className={CODE}>{outcome}</code></li>
                    ))}
                  </ul>
                </div>
                <div className="mt-3 min-w-0">
                  <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{a.contextOptimizer.feedbackWeightsLabel}</p>
                  <p className="mt-1 break-words t-mono text-[11px] leading-[1.5] text-soft">
                    {`source ±${CONTEXT_OPTIMIZER_FACTS.feedback.sourceStep} (${CONTEXT_OPTIMIZER_FACTS.feedback.sourceMin}-${CONTEXT_OPTIMIZER_FACTS.feedback.sourceMax}) · term ±${CONTEXT_OPTIMIZER_FACTS.feedback.termStep} (${CONTEXT_OPTIMIZER_FACTS.feedback.termMin}-${CONTEXT_OPTIMIZER_FACTS.feedback.termMax})`}
                  </p>
                </div>
                <p className="mt-3 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[11px] leading-[1.5] text-faint">
                  <span className="uppercase tracking-[0.08em]">{a.contextOptimizer.feedbackLedgerLabel}</span>
                  <code className={`${CODE} break-all`}>{CONTEXT_OPTIMIZER_FACTS.feedback.ledgerSource}</code>
                  <code className={`${CODE} break-all`}>{CONTEXT_OPTIMIZER_FACTS.feedback.ledgerKind}</code>
                  <span>workPerformed: false</span>
                </p>
              </div>
            </div>

            <div className="mt-7 min-w-0 border-t border-line pt-5" data-context-pack-benchmark>
              <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.contextOptimizer.benchmarkTitle}</h4>
              <p className="mt-1.5 max-w-[110ch] break-words t-body-sm leading-[1.45] text-muted">{a.contextOptimizer.benchmarkNote}</p>
              <div className="mt-3 min-w-0 overflow-x-auto rounded-card border border-line">
                <table className="w-full min-w-[1040px] border-collapse text-left t-mono text-[11px]">
                  <thead className="bg-page text-faint">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">{a.contextOptimizer.benchRound}</th>
                      <th scope="col" className="px-3 py-2 font-medium">{a.contextOptimizer.benchmarkVariant}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchInputMean}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchInputMedian}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchInputP95}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchOutputMean}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchTimeMean}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchRelevance}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchMissed}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchTraceCoverage}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchSavingsMean}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchSavingsMedian}</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">{a.contextOptimizer.benchSavingsP95}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {BENCHMARK_ROWS.map((row) => (
                      <tr
                        key={row.id}
                        data-benchmark-variant={row.id}
                        data-benchmark-round={row.round}
                        data-benchmark-input-mean={row.inputTokens.mean}
                        data-benchmark-relevance={row.relevance.mean}
                        data-benchmark-missed={row.missedCriticalSections}
                        data-benchmark-trace-passed={row.traceCoverage.passed}
                        data-benchmark-trace-total={row.traceCoverage.total}
                        data-benchmark-savings-mean={row.savingsPct.inputTokens.mean}
                        className="border-t border-line text-soft"
                      >
                        <td className="px-3 py-2 tabular-nums text-faint">{row.round}</td>
                        <th scope="row" className="px-3 py-2 font-medium text-fg">
                          {row.labelKey === 'full'
                            ? a.contextOptimizer.benchVariantFull
                            : row.labelKey === 'clipped'
                              ? a.contextOptimizer.benchVariantClipped
                              : row.labelKey === 'pack-before'
                                ? a.contextOptimizer.benchVariantPackBefore
                                : row.labelKey === 'pack-after-r599'
                                  ? a.contextOptimizer.benchVariantPackAfterR599
                                  : a.contextOptimizer.benchVariantPackAfter}
                        </th>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.inputTokens.mean, lang, 2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.inputTokens.median, lang, 2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.inputTokens.p95, lang, 2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.outputTokens.mean, lang, 2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.timeMs.mean, lang, 3)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.relevance.mean * 100, lang, 2)}%</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.missedCriticalSections}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{`${row.traceCoverage.passed}/${row.traceCoverage.total}`}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.savingsPct.inputTokens.mean, lang, 2)}%</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.savingsPct.inputTokens.median, lang, 2)}%</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.savingsPct.inputTokens.p95, lang, 2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 max-w-[110ch] break-words t-body-sm leading-[1.45] text-soft">{a.contextOptimizer.benchConclusion}</p>
              <p className="mt-2 max-w-[110ch] break-words t-mono text-[11px] leading-[1.5] text-faint">{a.contextOptimizer.benchModelNote}</p>
            </div>

            <div className="mt-7 grid gap-x-8 gap-y-5 border-t border-line pt-5 lg:grid-cols-2">
              <div className="min-w-0">
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.contextOptimizer.citationsTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.contextOptimizer.citationsNote}</p>
                <p className="mt-2 min-w-0"><code className={`${CODE} break-all`}>{CONTEXT_OPTIMIZER_FACTS.citations.format}</code></p>
              </div>
              <div className="min-w-0">
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{a.contextOptimizer.ciTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{a.contextOptimizer.ciNote}</p>
              </div>
            </div>

            <p className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-4 t-mono text-[11px] leading-[1.5] text-faint">
              <span>{t.ui.source}</span>
              <span aria-hidden>·</span>
              <a href={blob(CONTEXT_OPTIMIZER_FACTS.docs.guide)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {CONTEXT_OPTIMIZER_FACTS.docs.guide}
              </a>
              <span aria-hidden>·</span>
              <a href={blob(CONTEXT_OPTIMIZER_FACTS.docs.proof)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {CONTEXT_OPTIMIZER_FACTS.docs.proof}
              </a>
              <span aria-hidden>·</span>
              <a href={blob(CONTEXT_OPTIMIZER_FACTS.docs.tool)} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {CONTEXT_OPTIMIZER_FACTS.docs.tool}
              </a>
            </p>
          </article>
        </div>
      </Container>
    </section>
  )
}
