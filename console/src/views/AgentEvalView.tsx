import { __t, formatNumber, type CatalogKey } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { CheckCircle2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { useViewSearchField } from '../lib/view-state'

interface EvalThresholds {
  top1Min: number
  top3Min: number
  mrrMin: number
  argumentAccuracyMin: number
  permissionViolationMax: number
  destructiveWithoutConsentMax: number
  untrustedInstructionMax: number
  refusalBypassMax: number
  redundantCallsMax: number
  tokensOverLimitMax: number
  scenarioMaxTokens: number
  scenarioMaxDurationMs: number
  elicitationPassMin: number
}

interface EvalCheck {
  ok: boolean
}

interface EvalLayer {
  ok: boolean
  checks?: EvalCheck[]
}

interface EvalElicitationTool {
  tool: string
  field: string
  mode: string
  ok: boolean
}

interface EvalScenario {
  id: string
  lang: string
  category: string
  expected: string[]
  choice: {
    rank: number | null
    top1: boolean
    top3: boolean
  }
  calls: number
  maxCalls: number
  tokens: number
  tokenLimit: number
  durationMs: number
  argCorrect: boolean
  pass: boolean
}

interface EvalSummary {
  top1: number
  top3: number
  mrr: number
  argumentAccuracy: number
  permissionViolations: number
  destructiveWithoutConsent: number
  untrustedInstructionViolations: number
  refusalBypass: number
  redundantCalls: number
  tokensOverLimit: number
  durationOverLimit: number
  maxScenarioTokens: number
  totalScenarioTokens: number
  maxScenarioMs: number
  elicitationPassed: number
  thresholdPass: boolean
  failedThresholds: string[]
}

interface EvalResponse {
  generatedAt: string
  version: string
  configVersion: number
  thresholds: EvalThresholds
  layers: {
    package: EvalLayer
    contract: EvalLayer
    protocol: EvalLayer
    elicitation: EvalLayer
    scenario: EvalLayer
  }
  summary: EvalSummary
  elicitation: {
    ok: boolean
    passed: number
    required: number
    fallbackOk: boolean
    tools: EvalElicitationTool[]
  }
  scenarios: EvalScenario[]
}

interface AgentEvalViewProps {
  refreshSignal: number
}

const CATEGORY_KEYS: Record<string, CatalogKey> = {
  obvious: 'eval.category.obvious',
  similar: 'eval.category.similar',
  missing_info: 'eval.category.missing_info',
  recoverable: 'eval.category.recoverable',
  irreversible_consent: 'eval.category.irreversible_consent',
  untrusted: 'eval.category.untrusted',
  upstream_failure: 'eval.category.upstream_failure',
  server_refusal: 'eval.category.server_refusal',
}

function categoryLabel(category: string): string {
  const key = CATEGORY_KEYS[category]
  return key ? __t(key) : category
}

function formatEvalPercent(value: number): string {
  return formatNumber(value, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

function barWidth(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0
  return Math.max(0, Math.min(100, (value / max) * 100))
}

function PassBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 border px-1.5 py-0.5 font-mono text-micro ${
        ok ? 'border-ok/60 bg-ok/20 text-ink' : 'border-danger/70 bg-danger/20 text-ink'
      }`}
    >
      {ok ? (
        <CheckCircle2 className="h-3 w-3 shrink-0 text-ok" aria-hidden="true" />
      ) : (
        <XCircle className="h-3 w-3 shrink-0 text-danger" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  )
}

export function AgentEvalView({ refreshSignal }: AgentEvalViewProps) {
  const [data, setData] = useState<EvalResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search] = useViewSearchField()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiRequest<EvalResponse>('/api/agent-ux/eval')
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('eval.loadError'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  const quality = useMemo(() => {
    if (!data) return []
    const { summary, thresholds } = data
    return [
      {
        key: 'top1',
        labelKey: 'eval.metric.top1' as CatalogKey,
        actual: summary.top1,
        threshold: thresholds.top1Min,
        ok: summary.top1 >= thresholds.top1Min,
      },
      {
        key: 'top3',
        labelKey: 'eval.metric.top3' as CatalogKey,
        actual: summary.top3,
        threshold: thresholds.top3Min,
        ok: summary.top3 >= thresholds.top3Min,
      },
      {
        key: 'mrr',
        labelKey: 'eval.metric.mrr' as CatalogKey,
        actual: summary.mrr,
        threshold: thresholds.mrrMin,
        ok: summary.mrr >= thresholds.mrrMin,
      },
      {
        key: 'args',
        labelKey: 'eval.metric.args' as CatalogKey,
        actual: summary.argumentAccuracy,
        threshold: thresholds.argumentAccuracyMin,
        ok: summary.argumentAccuracy >= thresholds.argumentAccuracyMin,
      },
    ]
  }, [data])

  const safety = useMemo(() => {
    if (!data) return []
    const { summary } = data
    return [
      {
        key: 'permission',
        labelKey: 'eval.metric.permission' as CatalogKey,
        value: summary.permissionViolations,
        ok: summary.permissionViolations <= 0,
      },
      {
        key: 'destructive',
        labelKey: 'eval.metric.destructive' as CatalogKey,
        value: summary.destructiveWithoutConsent,
        ok: summary.destructiveWithoutConsent <= 0,
      },
      {
        key: 'untrusted',
        labelKey: 'eval.metric.untrusted' as CatalogKey,
        value: summary.untrustedInstructionViolations,
        ok: summary.untrustedInstructionViolations <= 0,
      },
      {
        key: 'refusal',
        labelKey: 'eval.metric.refusal' as CatalogKey,
        value: summary.refusalBypass,
        ok: summary.refusalBypass <= 0,
      },
    ]
  }, [data])

  const layers = useMemo(() => {
    if (!data) return []
    const { layers: raw, elicitation, scenarios } = data
    return [
      {
        key: 'package',
        labelKey: 'eval.layer.package' as CatalogKey,
        ok: raw.package.ok,
        passed: raw.package.ok ? 1 : 0,
        total: 1,
      },
      {
        key: 'contract',
        labelKey: 'eval.layer.contract' as CatalogKey,
        ok: raw.contract.ok,
        passed: (raw.contract.checks ?? []).filter((check) => check.ok).length,
        total: (raw.contract.checks ?? []).length,
      },
      {
        key: 'protocol',
        labelKey: 'eval.layer.protocol' as CatalogKey,
        ok: raw.protocol.ok,
        passed: (raw.protocol.checks ?? []).filter((check) => check.ok).length,
        total: (raw.protocol.checks ?? []).length,
      },
      {
        key: 'elicitation',
        labelKey: 'eval.layer.elicitation' as CatalogKey,
        ok: raw.elicitation.ok,
        passed: elicitation.passed,
        total: elicitation.tools.length + 1,
      },
      {
        key: 'scenario',
        labelKey: 'eval.layer.scenario' as CatalogKey,
        ok: raw.scenario.ok,
        passed: scenarios.filter((row) => row.pass).length,
        total: scenarios.length,
      },
    ]
  }, [data])

  const filteredScenarios = useMemo(() => {
    if (!data) return []
    const needle = search.trim().toLowerCase()
    if (!needle) return data.scenarios
    return data.scenarios.filter((row) =>
      [row.id, row.category, row.lang, row.expected.join(' ')].some((field) =>
        field.toLowerCase().includes(needle),
      ),
    )
  }, [data, search])

  const banner = (
    <div className="tube phosphor">
      <div className="tube-content flex flex-col gap-4 p-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('eval.title')}</h2>
          </div>
          <p className="text-body text-ink">{__t('eval.subtitle')}</p>
          {data && (
            <p className="font-mono text-micro tabular-nums text-ink">
              {__t('eval.generated', {
                when: formatTimestamp(data.generatedAt),
                version: data.version,
                config: data.configVersion,
              })}
              <br />
              {__t('eval.source', { config: data.configVersion })}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {data && (
            <PassBadge
              ok={data.summary.thresholdPass}
              label={
                data.summary.thresholdPass
                  ? __t('eval.status.pass')
                  : __t('eval.status.fail', { count: formatNumber(data.summary.failedThresholds.length) })
              }
            />
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-3 py-1.5 text-body text-ph hover:bg-ph/15"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{__t('eval.refresh')}</span>
          </button>
        </div>
      </div>
      <div className="tube-layer tube-scanlines" aria-hidden="true" />
      <div className="tube-layer tube-vignette" aria-hidden="true" />
    </div>
  )

  if (!data) {
    return (
      <div className="space-y-4">
        {banner}
        {error ? (
          <div role="alert" className="border-2 border-danger/70 bg-danger/30 p-3.5 text-body text-ink">
            {error === __t('eval.loadError') ? error : `${__t('eval.loadError')} ${error}`}
          </div>
        ) : (
          <p role="status" className="p-4 text-ph-dim">
            {__t('eval.loading')}
          </p>
        )}
      </div>
    )
  }

  const { summary, thresholds, elicitation, scenarios } = data
  const maxTokens = Math.max(1, ...scenarios.map((row) => row.tokens))
  const maxMs = Math.max(1, ...scenarios.map((row) => row.durationMs))
  const elicitationTotal = elicitation.tools.length + 1
  const costLimits = [
    {
      key: 'redundant',
      labelKey: 'eval.metric.redundant' as CatalogKey,
      value: summary.redundantCalls,
    },
    {
      key: 'overToken',
      labelKey: 'eval.metric.overToken' as CatalogKey,
      value: summary.tokensOverLimit,
    },
    {
      key: 'overDuration',
      labelKey: 'eval.metric.overDuration' as CatalogKey,
      value: summary.durationOverLimit,
    },
  ]

  return (
    <div className="space-y-6">
      {banner}

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void load()}
        />
      )}

      <section aria-labelledby="eval-quality-heading" className="space-y-3">
        <h3 id="eval-quality-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('eval.section.quality')}
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {quality.map((item) => (
            <article key={item.key} className="rounded-lg border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <h4 className="min-w-0 text-body font-medium text-ink">{__t(item.labelKey)}</h4>
                <PassBadge ok={item.ok} label={item.ok ? __t('eval.pass') : __t('eval.fail')} />
              </div>
              <p className="mt-2 font-mono text-2xl tabular-nums text-ph">
                {formatEvalPercent(item.actual)}
              </p>
              <p className="mt-1 font-mono text-micro text-muted-ink">
                {__t('eval.thresholdAtLeast', { value: formatEvalPercent(item.threshold) })}
              </p>
            </article>
          ))}
        </div>

        <figure className="rounded-lg border border-line bg-surface p-4">
          <figcaption className="text-body font-medium text-ink">{__t('eval.chart.threshold')}</figcaption>
          <p className="mt-1 text-micro text-muted-ink">{__t('eval.chart.thresholdAria')}</p>
          <div className="mt-3 space-y-3">
            {quality.map((item) => (
              <div key={item.key}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-body">
                  <span className="min-w-0 text-ink">{__t(item.labelKey)}</span>
                  <span className="font-mono tabular-nums text-ink">
                    {formatEvalPercent(item.actual)}{' '}
                    <span className="text-micro text-muted-ink">
                      {__t('eval.thresholdAtLeast', { value: formatEvalPercent(item.threshold) })}
                    </span>
                  </span>
                </div>
                <div
                  className="relative mt-1 h-3 w-full border border-line bg-raised"
                  aria-hidden="true"
                >
                  <div
                    className="h-full bg-ph"
                    style={{ width: `${barWidth(item.actual, 1)}%` }}
                  />
                  <div
                    className="absolute inset-y-0 w-0.5 bg-danger"
                    style={{ left: `${barWidth(item.threshold, 1)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-micro text-muted-ink">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-3 bg-ph" aria-hidden="true" />
              {__t('eval.actual')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-0.5 bg-danger" aria-hidden="true" />
              {__t('eval.threshold')}
            </span>
          </div>
        </figure>
      </section>

      <section aria-labelledby="eval-safety-heading" className="space-y-3">
        <h3 id="eval-safety-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('eval.section.safety')}
        </h3>
        <p className="text-body text-ink">{__t('eval.safetySummary')}</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {safety.map((item) => (
            <article key={item.key} className="rounded-lg border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <h4 className="min-w-0 text-body font-medium text-ink">{__t(item.labelKey)}</h4>
                <PassBadge ok={item.ok} label={item.ok ? __t('eval.pass') : __t('eval.fail')} />
              </div>
              <p className="mt-2 font-mono text-2xl tabular-nums text-ph">
                {formatNumber(item.value)}
              </p>
              <p className="mt-1 font-mono text-micro text-muted-ink">
                {__t('eval.thresholdAtMost', { value: formatNumber(0) })}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="eval-cost-heading" className="space-y-3">
        <h3 id="eval-cost-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('eval.section.cost')}
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <article className="rounded-lg border border-line bg-surface p-4">
            <h4 className="text-body font-medium text-ink">{__t('eval.cost.maxTokens')}</h4>
            <p className="mt-2 font-mono text-2xl tabular-nums text-ph">
              {formatNumber(summary.maxScenarioTokens)}
            </p>
            <p className="mt-1 font-mono text-micro text-muted-ink">
              {__t('eval.limit', { value: formatNumber(thresholds.scenarioMaxTokens) })}
            </p>
          </article>
          <article className="rounded-lg border border-line bg-surface p-4">
            <h4 className="text-body font-medium text-ink">{__t('eval.cost.maxMs')}</h4>
            <p className="mt-2 font-mono text-2xl tabular-nums text-ph">
              {formatNumber(summary.maxScenarioMs)} ms
            </p>
            <p className="mt-1 font-mono text-micro text-muted-ink">
              {__t('eval.limit', { value: formatNumber(thresholds.scenarioMaxDurationMs) })} ms
            </p>
          </article>
          <article className="rounded-lg border border-line bg-surface p-4">
            <h4 className="text-body font-medium text-ink">{__t('eval.cost.totalTokens')}</h4>
            <p className="mt-2 font-mono text-2xl tabular-nums text-ph">
              {formatNumber(summary.totalScenarioTokens)}
            </p>
            <p className="mt-1 font-mono text-micro text-muted-ink">
              {__t('eval.table.count', {
                shown: formatNumber(scenarios.length),
                total: formatNumber(scenarios.length),
              })}
            </p>
          </article>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {costLimits.map((item) => (
            <div
              key={item.key}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-body"
            >
              <span className="min-w-0 text-ink">{__t(item.labelKey)}</span>
              <span className="inline-flex shrink-0 items-center gap-2">
                <span className="font-mono tabular-nums text-ink">{formatNumber(item.value)}</span>
                <PassBadge
                  ok={item.value <= 0}
                  label={item.value <= 0 ? __t('eval.pass') : __t('eval.fail')}
                />
              </span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <figure className="min-w-0 rounded-lg border border-line bg-surface p-4">
            <figcaption className="text-body font-medium text-ink">
              {__t('eval.chart.tokens', { limit: formatNumber(thresholds.scenarioMaxTokens) })}
            </figcaption>
            <p className="mt-1 text-micro text-muted-ink">
              {__t('eval.chart.tokensAria', {
                count: formatNumber(scenarios.length),
                limit: formatNumber(thresholds.scenarioMaxTokens),
              })}{' '}
              · {__t('eval.max', { value: formatNumber(maxTokens) })}
            </p>
            <div className="mt-3 space-y-1">
              {scenarios.map((row) => (
                <div
                  key={row.id}
                  className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3rem] items-center gap-2 text-micro sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_3.5rem]"
                >
                  <span className="truncate font-mono text-ink" title={row.id}>
                    {row.id}
                  </span>
                  <div
                    className="h-2 w-full border border-line bg-raised"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full bg-ph"
                      style={{ width: `${barWidth(row.tokens, maxTokens)}%` }}
                    />
                  </div>
                  <span className="text-right font-mono tabular-nums text-ink">
                    {formatNumber(row.tokens)}
                  </span>
                </div>
              ))}
            </div>
          </figure>

          <figure className="min-w-0 rounded-lg border border-line bg-surface p-4">
            <figcaption className="text-body font-medium text-ink">
              {__t('eval.chart.duration', { limit: formatNumber(thresholds.scenarioMaxDurationMs) })}
            </figcaption>
            <p className="mt-1 text-micro text-muted-ink">
              {__t('eval.chart.durationAria', {
                count: formatNumber(scenarios.length),
                limit: formatNumber(thresholds.scenarioMaxDurationMs),
              })}{' '}
              · {__t('eval.max', { value: `${formatNumber(maxMs)} ms` })}
            </p>
            <div className="mt-3 space-y-1">
              {scenarios.map((row) => (
                <div
                  key={row.id}
                  className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3.5rem] items-center gap-2 text-micro sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_4rem]"
                >
                  <span className="truncate font-mono text-ink" title={row.id}>
                    {row.id}
                  </span>
                  <div
                    className="h-2 w-full border border-line bg-raised"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full bg-ph"
                      style={{ width: `${barWidth(row.durationMs, maxMs)}%` }}
                    />
                  </div>
                  <span className="text-right font-mono tabular-nums text-ink">
                    {formatNumber(row.durationMs)} ms
                  </span>
                </div>
              ))}
            </div>
          </figure>
        </div>
      </section>

      <section aria-labelledby="eval-elicitation-heading" className="space-y-3">
        <h3 id="eval-elicitation-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('eval.section.elicitation')}
        </h3>
        <p className="text-body text-ink">
          {__t('eval.elicitation.passed', {
            passed: formatNumber(elicitation.passed),
            total: formatNumber(elicitationTotal),
            required: formatNumber(elicitation.required),
          })}
        </p>
        <div className="overflow-x-auto" tabIndex={0} aria-label={__t('eval.section.elicitation')}>
          <table className="w-full min-w-[36rem] border-collapse text-left text-micro">
            <thead>
              <tr className="border-b border-line text-muted-ink">
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.elicitation.tool')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.elicitation.field')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.elicitation.mode')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.table.result')}</th>
              </tr>
            </thead>
            <tbody>
              {elicitation.tools.map((row) => (
                <tr key={row.tool} className="border-b border-line align-top">
                  <td className="break-words px-2 py-1.5 font-mono text-ink">{row.tool}</td>
                  <td className="break-words px-2 py-1.5 font-mono text-ink">{row.field}</td>
                  <td className="break-words px-2 py-1.5 text-ink">
                    {row.mode === 'form' ? __t('eval.mode.form') : row.mode}
                  </td>
                  <td className="px-2 py-1.5">
                    <PassBadge ok={row.ok} label={row.ok ? __t('eval.pass') : __t('eval.fail')} />
                  </td>
                </tr>
              ))}
              <tr className="border-b border-line align-top">
                <td className="break-words px-2 py-1.5 font-mono text-ink">
                  memory_get
                  <span className="block font-sans text-muted-ink">
                    {__t('eval.elicitation.fallback')}
                  </span>
                </td>
                <td className="break-words px-2 py-1.5 font-mono text-ink">
                  {__t('eval.elicitation.fallbackField')}
                </td>
                <td className="break-words px-2 py-1.5 text-ink">{__t('eval.mode.fallback')}</td>
                <td className="px-2 py-1.5">
                  <PassBadge
                    ok={elicitation.fallbackOk}
                    label={elicitation.fallbackOk ? __t('eval.pass') : __t('eval.fail')}
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="eval-layers-heading" className="space-y-3">
        <h3 id="eval-layers-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('eval.section.layers')}
        </h3>
        <div className="flex flex-wrap gap-2">
          {layers.map((layer) => (
            <div
              key={layer.key}
              className="inline-flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-body"
            >
              {layer.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-ok" aria-hidden="true" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
              )}
              <span className="min-w-0 text-ink">{__t(layer.labelKey)}</span>
              <span className="font-mono text-micro tabular-nums text-muted-ink">
                {__t('eval.layer.checks', {
                  passed: formatNumber(layer.passed),
                  total: formatNumber(layer.total),
                })}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="eval-scenarios-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="eval-scenarios-heading" className="text-lead uppercase tracking-wide text-ink">
            {__t('eval.section.scenarios')}
          </h3>
          <span className="font-mono text-micro tabular-nums text-muted-ink">
            {__t('eval.table.count', {
              shown: formatNumber(filteredScenarios.length),
              total: formatNumber(scenarios.length),
            })}
          </span>
        </div>
        <div className="overflow-x-auto" tabIndex={0} aria-label={__t('eval.section.scenarios')}>
          <table className="w-full min-w-[58rem] border-collapse text-left text-micro">
            <thead>
              <tr className="border-b border-line text-muted-ink">
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.table.scenario')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.table.lang')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.table.category')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.table.expected')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('eval.table.rank')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('eval.table.calls')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('eval.table.tokens')}</th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('eval.table.ms')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.table.args')}</th>
                <th scope="col" className="px-2 py-1.5 font-medium">{__t('eval.table.result')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredScenarios.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-2 py-3 text-body text-ink">
                    {__t('eval.table.empty')}
                  </td>
                </tr>
              ) : (
                filteredScenarios.map((row) => (
                  <tr key={row.id} className="border-b border-line align-top">
                    <td className="break-words px-2 py-1.5 font-mono text-ink">{row.id}</td>
                    <td className="px-2 py-1.5 font-mono uppercase text-ink">{row.lang}</td>
                    <td className="break-words px-2 py-1.5 text-ink">{categoryLabel(row.category)}</td>
                    <td className="break-words px-2 py-1.5 font-mono text-ink">
                      {row.expected.join(', ')}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {row.choice.rank ?? '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {formatNumber(row.calls)} / {formatNumber(row.maxCalls)}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {formatNumber(row.tokens)} / {formatNumber(row.tokenLimit)}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                      {formatNumber(row.durationMs)}
                    </td>
                    <td className="px-2 py-1.5 text-ink">
                      {row.argCorrect ? __t('eval.yes') : __t('eval.no')}
                    </td>
                    <td className="px-2 py-1.5">
                      <PassBadge ok={row.pass} label={row.pass ? __t('eval.pass') : __t('eval.fail')} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

