import { useMemo, useState } from 'react'
import { getMemoryBearerToken } from '../lib/api'

import { parseDateTimeLocalMs, summarizeBudgetRange, type BudgetHistoryPoint, type BudgetPeriodSummary } from '../lib/budget-history'
import { __t } from '../lib/i18n'

export interface ScopeHistoryEntry {
  scopeType: 'key' | 'group' | 'model' | 'tool'
  scopeName: string
  history: BudgetHistoryPoint[]
}

interface ScopeUsageComparisonProps {
  entries: ScopeHistoryEntry[]
}

function toInputValue(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatUsd(value: number): string {
  return `$${value.toFixed(4)}`
}

function SeriesBars({ label, summary }: { label: string; summary: BudgetPeriodSummary }) {
  const max = Math.max(1, ...summary.points.map((point) => point.calls))
  const width = 168
  const height = 38
  const gap = 2
  const barWidth = summary.points.length > 0 ? Math.max(2, (width - gap * (summary.points.length - 1)) / summary.points.length) : 0
  return (
    <div className="min-w-0 space-y-1 rounded border border-line bg-canvas/60 p-2" data-comparison-period={label}>
      <p className="font-mono text-micro text-muted-ink">
        {__t('r554.budget.periodLabel', { 0: label })}
      </p>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label} calls`} data-comparison-series={label}>
        {summary.points.length === 0 ? (
          <line x1="0" y1={height - 2} x2={width} y2={height - 2} className="stroke-line" strokeWidth="1" />
        ) : (
          summary.points.map((point, index) => {
            const barHeight = Math.max(1, Math.round((point.calls / max) * (height - 4)))
            return (
              <rect
                key={`${point.at}-${index}`}
                data-point-index={index}
                x={index * (barWidth + gap)}
                y={height - barHeight}
                width={barWidth}
                height={barHeight}
                className={label === 'A' ? 'fill-accent' : 'fill-warn'}
                opacity={0.8}
              />
            )
          })
        )}
      </svg>
      <p className="font-mono text-micro text-ink" data-comparison-sum={label}>
        {__t('r554.budget.periodSum', {
          0: String(summary.calls),
          1: String(summary.tokens),
          2: formatUsd(summary.usd),
        })}
      </p>
    </div>
  )
}

/** R554: pick periods A and B and compare two sampled budget history series. */
export default function ScopeUsageComparison({ entries }: ScopeUsageComparisonProps) {
  const options = useMemo(() => {
    const list: ScopeHistoryEntry[] = []
    for (const entry of entries) {
      list.push({ scopeType: entry.scopeType, scopeName: entry.scopeName, history: Array.isArray(entry.history) ? entry.history : [] })
    }
    return list
  }, [entries])
  const [selectedKey, setSelectedKey] = useState<string>(() => {
    const first = options[0]
    return first ? `${first.scopeType}:${first.scopeName}` : ''
  })
  const now = Date.now()
  const dayMs = 24 * 60 * 60 * 1000
  const todayStart = new Date(now)
  todayStart.setHours(0, 0, 0, 0)
  const [aStart, setAStart] = useState(toInputValue(todayStart.getTime() - dayMs))
  const [aEnd, setAEnd] = useState(toInputValue(todayStart.getTime()))
  const [bStart, setBStart] = useState(toInputValue(todayStart.getTime()))
  const [bEnd, setBEnd] = useState(toInputValue(now))
  const selected = options.find((entry) => `${entry.scopeType}:${entry.scopeName}` === selectedKey) ?? options[0] ?? null
  const history = selected?.history ?? []
  const rangeA = [parseDateTimeLocalMs(aStart), parseDateTimeLocalMs(aEnd)] as const
  const rangeB = [parseDateTimeLocalMs(bStart), parseDateTimeLocalMs(bEnd)] as const
  const summarise = (fromMs: number | null, toMs: number | null): BudgetPeriodSummary =>
    fromMs !== null && toMs !== null && toMs >= fromMs
      ? summarizeBudgetRange(history, fromMs, toMs)
      : { fromMs: 0, toMs: 0, calls: 0, tokens: 0, usd: 0, points: [] }
  const summaryA = summarise(rangeA[0], rangeA[1])
  const summaryB = summarise(rangeB[0], rangeB[1])
  const [exportBusy, setExportBusy] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  async function exportComparisonCsv(): Promise<void> {
    if (!selected || rangeA[0] === null || rangeA[1] === null || rangeB[0] === null || rangeB[1] === null) return
    setExportBusy(true)
    setExportError(null)
    try {
      const params = new URLSearchParams({
        format: 'csv',
        mode: 'comparison',
        scopeType: selected.scopeType,
        scopeName: selected.scopeName,
        aFrom: new Date(rangeA[0]).toISOString(),
        aTo: new Date(rangeA[1]).toISOString(),
        bFrom: new Date(rangeB[0]).toISOString(),
        bTo: new Date(rangeB[1]).toISOString(),
      })
      const token = getMemoryBearerToken()
      const response = await fetch(`/api/token-budgets?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'token-budget-comparison.csv'
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'CSV export failed')
    } finally {
      setExportBusy(false)
    }
  }

  if (options.length === 0) return null
  return (
    <section className="space-y-2 rounded-md border border-line p-3" aria-labelledby="budget-comparison-title" data-budget-comparison>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h4 id="budget-comparison-title" className="text-body font-medium text-ink">
            {__t('r554.budget.comparisonTitle')}
          </h4>
          <p className="text-micro text-muted-ink">{__t('r554.budget.comparisonHint')}</p>
        </div>
        <label className="block space-y-1 text-micro">
          <span className="text-muted-ink">{__t('r551.budget.scopeKind')}</span>
          <select
            data-comparison-scope
            className="rounded-md border border-line bg-panel px-2 py-1 text-body text-ink"
            value={selected ? `${selected.scopeType}:${selected.scopeName}` : ''}
            onChange={(event) => setSelectedKey(event.target.value)}
          >
            {options.map((entry) => (
              <option key={`${entry.scopeType}:${entry.scopeName}`} value={`${entry.scopeType}:${entry.scopeName}`}>
                {entry.scopeType}:{entry.scopeName}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1 text-micro">
            <span className="text-muted-ink">{__t('r554.budget.aStart')}</span>
            <input
              type="datetime-local"
              data-comparison-a-start
              className="w-full rounded-md border border-line bg-panel px-2 py-1 font-mono text-body text-ink"
              value={aStart}
              onChange={(event) => setAStart(event.target.value)}
            />
          </label>
          <label className="block space-y-1 text-micro">
            <span className="text-muted-ink">{__t('r554.budget.aEnd')}</span>
            <input
              type="datetime-local"
              data-comparison-a-end
              className="w-full rounded-md border border-line bg-panel px-2 py-1 font-mono text-body text-ink"
              value={aEnd}
              onChange={(event) => setAEnd(event.target.value)}
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1 text-micro">
            <span className="text-muted-ink">{__t('r554.budget.bStart')}</span>
            <input
              type="datetime-local"
              data-comparison-b-start
              className="w-full rounded-md border border-line bg-panel px-2 py-1 font-mono text-body text-ink"
              value={bStart}
              onChange={(event) => setBStart(event.target.value)}
            />
          </label>
          <label className="block space-y-1 text-micro">
            <span className="text-muted-ink">{__t('r554.budget.bEnd')}</span>
            <input
              type="datetime-local"
              data-comparison-b-end
              className="w-full rounded-md border border-line bg-panel px-2 py-1 font-mono text-body text-ink"
              value={bEnd}
              onChange={(event) => setBEnd(event.target.value)}
            />
          </label>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <SeriesBars label="A" summary={summaryA} />
        <SeriesBars label="B" summary={summaryB} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-comparison-export-csv
          disabled={exportBusy || !selected}
          onClick={() => void exportComparisonCsv()}
          className="rounded-md border border-line bg-panel px-2.5 py-1.5 text-micro text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          {exportBusy ? __t('r555.budget.exporting') : __t('r555.budget.exportComparison')}
        </button>
        {exportError && (
          <span className="text-micro text-danger" role="alert" data-comparison-export-error>
            {__t('r555.budget.exportError')}: {exportError}
          </span>
        )}
      </div>
    </section>
  )
}
