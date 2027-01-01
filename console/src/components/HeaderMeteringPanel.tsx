import { useCallback, useEffect, useState } from 'react'

import { ApiRequestError, apiRequest, formatTimestamp, getMemoryBearerToken } from '../lib/api'
import { __t, formatNumber, plural } from '../lib/i18n'

type PeriodKey = '24h' | '7d' | '30d' | 'all'

interface HeaderMeteringRow {
  keyId: string
  method: string
  name: string | null
  source: 'header' | 'body-fallback' | 'header-mismatch'
  calls: number
  errors: number
  tokens: number
  costUsd: number
  mismatches: number
  p50Ms: number | null
  p95Ms: number | null
  lastCallAt: string | null
}

interface MethodBucket {
  bucket: string
  requests: number
  calls: number
  errors: number
  tokens: number
  costUsd: number
  missingHeaders: number
  mismatches: number
  rejected: number
  methods: Array<{ method: string; requests: number; missingHeaders: number; mismatches: number; rejected: number }>
}

interface ToolUsageRow {
  name: string
  calls: number
  errors: number
  tokens: number
  costUsd: number
  missingHeaders: number
  mismatches: number
}

interface AuditExample {
  eventId: string | null
  ts: string
  state: 'mismatch' | 'missing-header'
  method: string
  name: string | null
  tool: string | null
  keyId: string
  auditLink: string
}

interface HeaderMeteringOverview {
  ok?: boolean
  format: string
  exportVersion: number
  generatedAt: string
  filters: {
    method: string | null
    name: string | null
    keyId: string | null
    from: string | null
    to: string | null
  }
  summary: {
    eventsAnalyzed: number
    calls: number
    errors: number
    tokens: number
    costUsd: number
    methods: number
    names: number
    missingHeaders: number
    mismatch: { traced: number; rejected: number; total: number }
    overflow: { hit: boolean; limit: number; droppedEvents: number }
  }
  byMethod: Array<{ method: string; calls: number; errors: number; tokens: number; costUsd: number; missingHeaders: number; mismatches: number }>
  byName: Array<{ name: string | null; calls: number; errors: number; tokens: number; costUsd: number; missingHeaders: number; mismatches: number }>
  rows: HeaderMeteringRow[]
  paging: {
    limit: number
    rowLimit: number
    totalRows: number
    returnedRows: number
    truncated: boolean
  }
  period: { key: PeriodKey; from: string | null; to: string | null }
  policy: {
    mode: 'error' | 'log-only'
    baseMode: 'error' | 'log-only'
    logOnlyUntil: string | null
    blocking: boolean
    requests: number
    withHeaders: number
    missingHeaders: number
    missingHeaderPct: number
    mismatches: number
    mismatchPct: number
    methodMismatches: number
    nameMismatches: number
    logOnlyAllowed: number
    rejected: number
    tracedMismatches: number
    missingHeaderCalls: number
    auditLink: string
    errorCountUnchanged: number
  }
  methodBreakdown: MethodBucket[]
  topTools: { byCalls: ToolUsageRow[]; byCost: ToolUsageRow[] }
  auditExamples: AuditExample[]
  auditLink: string
}

const PERIOD_MS: Record<PeriodKey, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
  all: 0,
}

function overviewQuery(method: string, name: string, period: PeriodKey, limit = 200): string {
  const params = new URLSearchParams({ period, limit: String(limit) })
  if (method.trim()) params.set('method', method.trim())
  if (name.trim()) params.set('name', name.trim())
  return params.toString()
}

function exportQuery(method: string, name: string, period: PeriodKey, format: 'json' | 'csv'): string {
  const params = new URLSearchParams({ format, limit: '1000' })
  if (method.trim()) params.set('method', method.trim())
  if (name.trim()) params.set('name', name.trim())
  if (PERIOD_MS[period] > 0) params.set('from', String(Date.now() - PERIOD_MS[period]))
  return params.toString()
}

function usd(value: number): string {
  return formatNumber(value, { minimumFractionDigits: 4, maximumFractionDigits: 6 })
}

export default function HeaderMeteringPanel() {
  const [period, setPeriod] = useState<PeriodKey>('30d')
  const [methodInput, setMethodInput] = useState('')
  const [nameInput, setNameInput] = useState('')
  const [appliedMethod, setAppliedMethod] = useState('')
  const [appliedName, setAppliedName] = useState('')
  const [data, setData] = useState<HeaderMeteringOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [exportBusy, setExportBusy] = useState(false)

  const load = useCallback(async (method: string, name: string, nextPeriod: PeriodKey) => {
    setLoading(true)
    setError(null)
    try {
      const result = await apiRequest<HeaderMeteringOverview>(
        `/api/metering/headers/overview?${overviewQuery(method, name, nextPeriod)}`,
      )
      setData(result)
      setForbidden(false)
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 403) {
        setForbidden(true)
        setData(null)
      } else {
        setError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(appliedMethod, appliedName, period)
  }, [appliedMethod, appliedName, period, load])

  async function download(format: 'csv' | 'json'): Promise<void> {
    setExportBusy(true)
    setError(null)
    try {
      const token = getMemoryBearerToken()
      const response = await fetch(`/api/metering/headers?${exportQuery(appliedMethod, appliedName, period, format)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filename =
        /filename="([^"]+)"/.exec(disposition)?.[1] ??
        `mcp-metering-headers.${format === 'csv' ? 'csv' : 'json'}`
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setExportBusy(false)
    }
  }

  function applyFilter(): void {
    setAppliedMethod(methodInput.trim())
    setAppliedName(nameInput.trim())
  }

  function resetFilter(): void {
    setMethodInput('')
    setNameInput('')
    setAppliedMethod('')
    setAppliedName('')
  }

  if (forbidden) return null

  const summary = data?.summary
  const policy = data?.policy
  const mismatches = policy?.mismatches ?? summary?.mismatch.total ?? 0
  const missingHeaders = policy?.missingHeaders ?? summary?.missingHeaders ?? 0
  // R601: -32020 rejections count from the real overview API (policy.rejected
  // sums snapshot counters, including fail-closed missing-header rejections).
  const rejected32020 = Math.max(0, Number(policy?.rejected ?? summary?.mismatch.rejected ?? 0) || 0)
  const periodLabel = (key: PeriodKey): string => __t(`r590.metering.period.${key}`)

  return (
    <section aria-labelledby="costs-header-metering-heading" className="space-y-3" data-header-metering>
      <h3 id="costs-header-metering-heading" className="text-lead uppercase tracking-wide text-ink">
        <span className="sr-only">{__t('r583.metering.title')} — </span>
        {__t('r590.metering.title')}
      </h3>
      <p className="text-body text-ink" title={__t('r583.metering.hint')}>{__t('r590.metering.hint')}</p>
      <div className="rounded-lg border border-line bg-surface p-3 space-y-3">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            applyFilter()
          }}
        >
          <label className="flex flex-col gap-1 text-micro text-muted-ink">
            <span>{__t('r590.metering.periodLabel')}</span>
            <select
              data-metering-period
              value={period}
              onChange={(event) => setPeriod(event.target.value as PeriodKey)}
              className="rounded border border-line bg-canvas px-2 py-1 font-mono text-xs text-ink"
            >
              <option value="24h">{__t('r590.metering.period.24h')}</option>
              <option value="7d">{__t('r590.metering.period.7d')}</option>
              <option value="30d">{__t('r590.metering.period.30d')}</option>
              <option value="all">{__t('r590.metering.period.all')}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-micro text-muted-ink">
            <span>{__t('r583.metering.methodFilter')}</span>
            <input
              data-metering-filter-method
              value={methodInput}
              onChange={(event) => setMethodInput(event.target.value)}
              placeholder="tools/call"
              className="rounded border border-line bg-canvas px-2 py-1 font-mono text-xs text-ink"
            />
          </label>
          <label className="flex flex-col gap-1 text-micro text-muted-ink">
            <span>{__t('r583.metering.nameFilter')}</span>
            <input
              data-metering-filter-name
              value={nameInput}
              onChange={(event) => setNameInput(event.target.value)}
              placeholder="memory_list"
              className="rounded border border-line bg-canvas px-2 py-1 font-mono text-xs text-ink"
            />
          </label>
          <button
            type="submit"
            data-metering-filter-apply
            className="rounded border border-line bg-raised px-2.5 py-1 text-xs text-ink cursor-pointer"
          >
            {__t('r583.metering.apply')}
          </button>
          <button
            type="button"
            data-metering-filter-reset
            onClick={resetFilter}
            className="rounded border border-line bg-raised px-2.5 py-1 text-xs text-ink cursor-pointer"
          >
            {__t('r583.metering.reset')}
          </button>
          <button
            type="button"
            data-metering-export-csv
            disabled={exportBusy}
            onClick={() => void download('csv')}
            className="rounded border border-line bg-raised px-2.5 py-1 text-xs text-ink disabled:opacity-50 cursor-pointer"
          >
            {__t('r583.metering.exportCsv')}
          </button>
          <button
            type="button"
            data-metering-export-json
            disabled={exportBusy}
            onClick={() => void download('json')}
            className="rounded border border-line bg-raised px-2.5 py-1 text-xs text-ink disabled:opacity-50 cursor-pointer"
          >
            {__t('r583.metering.exportJson')}
          </button>
        </form>

        {loading && <p className="text-xs text-muted-ink">{__t('costs.loading')}</p>}
        {error && (
          <p className="text-xs text-danger" role="alert">
            {__t('r583.metering.loadError')}: {error}
          </p>
        )}
        {!loading && data && summary && policy && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-ink" data-metering-summary>
                {plural('r583.metering.summary', summary.calls, {
                  mismatch: formatNumber(mismatches),
                })}
              </span>
              <span
                data-header-metering-mismatches
                aria-label={__t('r583.metering.mismatchLabel')}
                title={plural('r583.metering.mismatches', mismatches)}
                className={`rounded border px-2 py-0.5 font-mono text-micro ${
                  mismatches > 0 ? 'border-warn/60 bg-warn/10 text-warn' : 'border-line bg-canvas text-muted-ink'
                }`}
              >
                {plural('r590.metering.mismatches', mismatches)}
              </span>
              <span
                data-header-metering-missing
                className={`rounded border px-2 py-0.5 font-mono text-micro ${
                  missingHeaders > 0 ? 'border-warn/60 bg-warn/10 text-warn' : 'border-line bg-canvas text-muted-ink'
                }`}
              >
                {plural('r590.metering.missing', missingHeaders)}
              </span>
              <span
                data-header-metering-rejected32020={rejected32020}
                title="-32020 HeaderMismatch"
                className={`rounded border px-2 py-0.5 font-mono text-micro ${
                  rejected32020 > 0 ? 'border-danger/60 bg-danger/10 text-danger' : 'border-line bg-canvas text-muted-ink'
                }`}
              >
                -32020 · {__t('r590.metering.rejected')}: {formatNumber(rejected32020)}
              </span>
              <span className="font-mono text-micro text-muted-ink" data-metering-export-version>
                {__t('r583.metering.exportVersion', { version: String(data.exportVersion) })}
              </span>
              <span className="font-mono text-micro text-muted-ink" data-metering-period-applied>
                {periodLabel(data.period.key)}
              </span>
            </div>

            <div className="grid min-w-0 gap-3" data-metering-breakdown>
              <section aria-labelledby="costs-metering-methods-heading" className="min-w-0 space-y-1.5">
                <h4 id="costs-metering-methods-heading" className="font-mono text-xs uppercase text-muted-ink">
                  {__t('r590.metering.methodsTitle')}
                </h4>
                <div className="overflow-x-auto" tabIndex={0} aria-label={__t('r590.metering.methodsTitle')}>
                  <table className="w-full min-w-[34rem] border-collapse text-left text-micro" data-metering-method-breakdown>
                    <thead>
                      <tr className="border-b border-line text-muted-ink">
                        <th scope="col" className="px-2 py-1 font-medium">{__t('r583.metering.methodColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r590.metering.requestsColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r583.metering.errorsColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r583.metering.tokensColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r583.metering.costColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r590.metering.missingShort')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r583.metering.mismatchesColumn')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.methodBreakdown.map((row) => (
                        <tr key={row.bucket} data-method-bucket={row.bucket} className="border-b border-line align-top">
                          <td className="px-2 py-1 font-mono text-ink">
                            {row.bucket === 'other' ? __t('r590.metering.other') : row.bucket}
                          </td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{formatNumber(row.calls)}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{formatNumber(row.errors)}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{formatNumber(row.tokens)}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{usd(row.costUsd)}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{formatNumber(row.missingHeaders)}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{formatNumber(row.mismatches)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section aria-labelledby="costs-metering-tools-heading" className="min-w-0 space-y-1.5">
                <h4 id="costs-metering-tools-heading" className="font-mono text-xs uppercase text-muted-ink">
                  {__t('r590.metering.topToolsTitle')}
                </h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div data-metering-top-calls>
                    <p className="font-mono text-micro text-muted-ink">{__t('r590.metering.topCallsTitle')}</p>
                    {data.topTools.byCalls.length === 0 ? (
                      <p className="text-xs text-muted-ink">{__t('r590.metering.noTools')}</p>
                    ) : (
                      <ul className="space-y-0.5 font-mono text-micro">
                        {data.topTools.byCalls.slice(0, 5).map((tool) => (
                          <li key={tool.name} className="flex items-baseline justify-between gap-2 border-b border-line py-0.5">
                            <span className="min-w-0 truncate text-ink" title={tool.name}>{tool.name}</span>
                            <span className="tabular-nums text-ink">{formatNumber(tool.calls)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div data-metering-top-cost>
                    <p className="font-mono text-micro text-muted-ink">{__t('r590.metering.topCostTitle')}</p>
                    {data.topTools.byCost.length === 0 ? (
                      <p className="text-xs text-muted-ink">{__t('r590.metering.noTools')}</p>
                    ) : (
                      <ul className="space-y-0.5 font-mono text-micro">
                        {data.topTools.byCost.slice(0, 5).map((tool) => (
                          <li key={tool.name} className="flex items-baseline justify-between gap-2 border-b border-line py-0.5">
                            <span className="min-w-0 truncate text-ink" title={tool.name}>{tool.name}</span>
                            <span className="tabular-nums text-ink">{usd(tool.costUsd)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </section>
            </div>

            <section
              aria-labelledby="costs-metering-policy-heading"
              data-metering-policy
              className="rounded border border-line bg-canvas p-2.5 space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 id="costs-metering-policy-heading" className="font-mono text-xs uppercase text-muted-ink">
                  {__t('r590.metering.policyTitle')}
                </h4>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-micro ${
                    policy.mode === 'log-only'
                      ? 'border-warn/60 bg-warn/10 text-warn'
                      : 'border-line bg-surface text-ink'
                  }`}
                  data-metering-policy-mode
                >
                  {__t('r590.metering.policyMode')}:{' '}
                  {policy.mode === 'log-only'
                    ? __t('r590.metering.policyModeLogOnly')
                    : __t('r590.metering.policyModeError')}
                </span>
              </div>
              <p className="text-micro text-ink">{__t('r590.metering.policyHint')}</p>
              <div className="flex flex-wrap items-center gap-2 font-mono text-micro text-ink">
                <span data-policy-missing={policy.missingHeaders}>
                  {plural('r590.metering.missing', policy.missingHeaders)} ({formatNumber(policy.missingHeaderPct)}%)
                </span>
                <span data-policy-mismatches={policy.mismatches}>
                  {plural('r590.metering.mismatches', policy.mismatches)} ({formatNumber(policy.mismatchPct)}%)
                </span>
                <span data-policy-rejected={rejected32020} className="text-muted-ink">
                  -32020 {__t('r590.metering.rejected')}: {formatNumber(rejected32020)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-micro">
                <a
                  href={data.auditLink}
                  data-metering-audit-link
                  className="font-mono text-accent underline"
                >
                  {__t('r590.metering.auditLink')}
                </a>
                {data.auditExamples.length > 0 ? (
                  <span className="font-mono text-muted-ink" data-metering-audit-examples>
                    {__t('r590.metering.examplesTitle')}:{' '}
                    {data.auditExamples.slice(0, 5).map((example) => (
                      <span key={`${example.eventId ?? example.ts}-${example.state}`} className="mr-2 inline-block">
                        <span className="text-ink">
                          {example.state === 'mismatch'
                            ? __t('r590.metering.stateMismatch')
                            : __t('r590.metering.stateMissing')}
                        </span>{' '}
                        {example.method}
                        {example.name ? ` ${example.name}` : ''} · {formatTimestamp(example.ts)}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="font-mono text-muted-ink" data-metering-audit-examples>
                    {__t('r590.metering.examplesEmpty')}
                  </span>
                )}
              </div>
            </section>

            {data.paging.truncated && (
              <p className="font-mono text-micro text-warn" data-metering-truncated>
                {__t('r583.metering.truncated', {
                  returned: formatNumber(data.paging.returnedRows),
                  total: formatNumber(data.paging.totalRows),
                  limit: formatNumber(data.paging.limit),
                })}
              </p>
            )}

            <details data-metering-details className="text-micro text-muted-ink">
              <summary className="cursor-pointer font-mono">{__t('r590.metering.details')}</summary>
              {data.rows.length === 0 ? (
                <p className="mt-1 text-xs text-muted-ink">{__t('r583.metering.empty')}</p>
              ) : (
                <div className="mt-1 overflow-x-auto" tabIndex={0} aria-label={__t('r590.metering.details')}>
                  <table className="w-full min-w-[54rem] border-collapse text-left text-micro" data-header-metering-table>
                    <thead>
                      <tr className="border-b border-line text-muted-ink">
                        <th scope="col" className="px-2 py-1 font-medium">{__t('r583.metering.methodColumn')}</th>
                        <th scope="col" className="px-2 py-1 font-medium">{__t('r583.metering.nameColumn')}</th>
                        <th scope="col" className="px-2 py-1 font-medium">{__t('r583.metering.sourceColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r583.metering.callsColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r583.metering.errorsColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r583.metering.tokensColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r583.metering.costColumn')}</th>
                        <th scope="col" className="px-2 py-1 text-right font-medium">{__t('r583.metering.mismatchesColumn')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((row, index) => (
                        <tr key={`${row.keyId}-${row.method}-${row.name ?? ''}-${row.source}-${index}`} className="border-b border-line align-top">
                          <td className="px-2 py-1 font-mono text-ink break-words">{row.method}</td>
                          <td className="px-2 py-1 font-mono text-ink break-words">{row.name ?? '-'}</td>
                          <td className="px-2 py-1 font-mono text-muted-ink break-words">{row.source}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{formatNumber(row.calls)}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{formatNumber(row.errors)}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{formatNumber(row.tokens)}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{usd(row.costUsd)}</td>
                          <td className="px-2 py-1 text-right font-mono tabular-nums text-ink">{formatNumber(row.mismatches)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>

            <p className="font-mono text-micro text-muted-ink">
              {formatTimestamp(data.generatedAt)}
              {data.period.from ? ` · ${__t('r590.metering.fromLabel')} ${formatTimestamp(data.period.from)}` : ''}
            </p>
          </>
        )}
      </div>
    </section>
  )
}
