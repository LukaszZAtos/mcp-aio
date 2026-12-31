import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp, getMemoryBearerToken } from '../lib/api'
import { __t, formatNumber, plural } from '../lib/i18n'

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

interface HeaderMeteringReport {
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
    mismatch: { traced: number; rejected: number; total: number }
    overflow: { hit: boolean; limit: number; droppedEvents: number }
  }
  byMethod: Array<{ method: string; calls: number; errors: number; tokens: number; costUsd: number; mismatches: number }>
  byName: Array<{ name: string | null; calls: number; errors: number; tokens: number; costUsd: number; mismatches: number }>
  rows: HeaderMeteringRow[]
  paging: {
    limit: number
    rowLimit: number
    totalRows: number
    returnedRows: number
    truncated: boolean
  }
}

function queryFor(method: string, name: string, format: 'json' | 'csv', limit: number): string {
  const params = new URLSearchParams({ format, limit: String(limit) })
  if (method.trim()) params.set('method', method.trim())
  if (name.trim()) params.set('name', name.trim())
  return params.toString()
}

export default function HeaderMeteringPanel() {
  const [methodInput, setMethodInput] = useState('')
  const [nameInput, setNameInput] = useState('')
  const [appliedMethod, setAppliedMethod] = useState('')
  const [appliedName, setAppliedName] = useState('')
  const [report, setReport] = useState<HeaderMeteringReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [exportBusy, setExportBusy] = useState(false)

  const load = useCallback(async (method: string, name: string) => {
    setLoading(true)
    setError(null)
    try {
      const result = await apiRequest<HeaderMeteringReport>(
        `/api/metering/headers?${queryFor(method, name, 'json', 200)}`,
      )
      setReport(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(appliedMethod, appliedName)
  }, [appliedMethod, appliedName, load])

  async function download(format: 'csv' | 'json'): Promise<void> {
    setExportBusy(true)
    setError(null)
    try {
      const token = getMemoryBearerToken()
      const response = await fetch(`/api/metering/headers?${queryFor(appliedMethod, appliedName, format, 1000)}`, {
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

  const summary = report?.summary
  const mismatches = summary?.mismatch.total ?? 0

  return (
    <section aria-labelledby="costs-header-metering-heading" className="space-y-3" data-header-metering>
      <h3 id="costs-header-metering-heading" className="text-lead uppercase tracking-wide text-ink">
        {__t('r583.metering.title')}
      </h3>
      <p className="text-body text-ink">{__t('r583.metering.hint')}</p>
      <div className="rounded-lg border border-line bg-surface p-4 space-y-3">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            applyFilter()
          }}
        >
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
        {!loading && report && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-ink" data-metering-summary>
                {plural('r583.metering.summary', summary?.calls ?? 0, {
                  mismatch: formatNumber(mismatches),
                })}
              </span>
              <span
                data-header-metering-mismatches
                aria-label={__t('r583.metering.mismatchLabel')}
                className={`rounded border px-2 py-0.5 font-mono text-micro ${
                  mismatches > 0 ? 'border-warn/60 bg-warn/10 text-warn' : 'border-line bg-canvas text-muted-ink'
                }`}
              >
                {plural('r583.metering.mismatches', mismatches)}
              </span>
              <span className="font-mono text-micro text-muted-ink" data-metering-export-version>
                {__t('r583.metering.exportVersion', { version: String(report.exportVersion) })}
              </span>
            </div>
            {report.paging.truncated && (
              <p className="font-mono text-micro text-warn" data-metering-truncated>
                {__t('r583.metering.truncated', {
                  returned: formatNumber(report.paging.returnedRows),
                  total: formatNumber(report.paging.totalRows),
                  limit: formatNumber(report.paging.limit),
                })}
              </p>
            )}
            {report.rows.length === 0 ? (
              <p className="text-xs text-muted-ink">{__t('r583.metering.empty')}</p>
            ) : (
              <div className="overflow-x-auto" tabIndex={0} aria-label={__t('r583.metering.title')}>
                <table className="w-full min-w-[54rem] border-collapse text-left text-micro" data-header-metering-table>
                  <thead>
                    <tr className="border-b border-line text-muted-ink">
                      <th scope="col" className="px-2 py-1.5 font-medium">{__t('r583.metering.methodColumn')}</th>
                      <th scope="col" className="px-2 py-1.5 font-medium">{__t('r583.metering.nameColumn')}</th>
                      <th scope="col" className="px-2 py-1.5 font-medium">{__t('r583.metering.sourceColumn')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('r583.metering.callsColumn')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('r583.metering.errorsColumn')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('r583.metering.tokensColumn')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('r583.metering.costColumn')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('r583.metering.mismatchesColumn')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row, index) => (
                      <tr key={`${row.keyId}-${row.method}-${row.name ?? ''}-${row.source}-${index}`} className="border-b border-line align-top">
                        <td className="px-2 py-1.5 font-mono text-ink break-words">{row.method}</td>
                        <td className="px-2 py-1.5 font-mono text-ink break-words">{row.name ?? '-'}</td>
                        <td className="px-2 py-1.5 font-mono text-muted-ink break-words">{row.source}</td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.calls)}</td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.errors)}</td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.tokens)}</td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                          {formatNumber(row.costUsd, { minimumFractionDigits: 4, maximumFractionDigits: 6 })}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">{formatNumber(row.mismatches)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="font-mono text-micro text-muted-ink">
              {formatTimestamp(report.generatedAt)}
              {report.byMethod.length > 0
                ? ` · ${report.byMethod.map((item) => `${item.method}: ${formatNumber(item.calls)}`).join(' · ')}`
                : ''}
            </p>
          </>
        )}
      </div>
    </section>
  )
}
