import { ArrowUpRight, Gauge, Timer, Wrench } from 'lucide-react'

import { formatTimestamp } from '../lib/api'
import type {
  InteractionExecutionTimeBucket,
  InteractionExecutionTimeSummary,
  InteractionLatencyBucketId,
  InteractionLogSortBy,
} from '../types'

interface InteractionExecutionTimeWidgetProps {
  executionTime: InteractionExecutionTimeSummary
  totalMatched: number
  activeMinDurationMs: string
  activeMaxDurationMs: string
  activeTool: string
  selectedEntryId: string | null
  sortBy: InteractionLogSortBy
  onSelectBucket: (bucket: InteractionExecutionTimeBucket) => void
  onSelectTool: (tool: string) => void
  onSelectEntry: (entryId: string) => void
  onSortSlowest: () => void
  onClearDurationFilter: () => void
}

const BUCKET_STYLES: Record<
  InteractionLatencyBucketId,
  { fillClass: string; textClass: string; activeClass: string }
> = {
  fast: {
    fillClass: 'fill-emerald-500 dark:fill-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    activeClass:
      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200',
  },
  normal: {
    fillClass: 'fill-blue-500 dark:fill-blue-500',
    textClass: 'text-blue-700 dark:text-blue-400',
    activeClass:
      'bg-blue-50 dark:bg-blue-950/50 border-blue-400 dark:border-blue-700 text-blue-800 dark:text-blue-200',
  },
  slow: {
    fillClass: 'fill-amber-500 dark:fill-amber-400',
    textClass: 'text-amber-700 dark:text-amber-300',
    activeClass:
      'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200',
  },
  critical: {
    fillClass: 'fill-red-500 dark:fill-red-500',
    textClass: 'text-red-700 dark:text-red-400',
    activeClass:
      'bg-red-50 dark:bg-red-950/50 border-red-400 dark:border-red-700 text-red-800 dark:text-red-200',
  },
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—'
  if (ms >= 60_000) {
    const mins = Math.floor(ms / 60_000)
    const secs = ((ms % 60_000) / 1000).toFixed(1)
    return `${mins}m ${secs}s`
  }
  if (ms >= 10_000) {
    return `${(ms / 1000).toFixed(1)} s`
  }
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(2)} s`
  }
  return `${Math.round(ms)} ms`
}

export function InteractionExecutionTimeWidget({
  executionTime,
  totalMatched,
  activeMinDurationMs,
  activeMaxDurationMs,
  activeTool,
  selectedEntryId,
  sortBy,
  onSelectBucket,
  onSelectTool,
  onSelectEntry,
  onSortSlowest,
  onClearDurationFilter,
}: InteractionExecutionTimeWidgetProps) {
  const hasDurationBounds = Boolean(activeMinDurationMs.trim() || activeMaxDurationMs.trim())

  const isBucketSelected = (bucket: InteractionExecutionTimeBucket): boolean => {
    const minStr = String(bucket.minMs)
    const maxStr = bucket.maxMs === null ? '' : String(bucket.maxMs)
    return activeMinDurationMs.trim() === minStr && activeMaxDurationMs.trim() === maxStr
  }

  return (
    <section
      aria-label="Podsumowanie czasu wykonania operacji"
      className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Timer className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Podsumowanie czasu wykonania (latencja operacji)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
            Zmierzono {executionTime.measuredCount} / {totalMatched} wpisów ({executionTime.coveragePct.toFixed(1)}%)
            {executionTime.unmeasuredCount > 0 ? ` · ${executionTime.unmeasuredCount} bez pomiaru` : ''}
          </span>

          {executionTime.measuredCount > 0 && (
            <button
              type="button"
              onClick={onSortSlowest}
              aria-pressed={sortBy === 'duration_desc'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap cursor-pointer transition-colors ${
                sortBy === 'duration_desc'
                  ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Gauge className="w-3 h-3" aria-hidden="true" />
              Sortuj od najwolniejszych
            </button>
          )}
        </div>
      </div>

      {executionTime.measuredCount === 0 ? (
        <div className="py-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Brak wpisów ze zmierzonym czasem wykonania (`durationMs`) w bieżącym zakresie filtrów. Pomiary czasu są rejestrowane dla wywołań narzędzi MCP i aktywnych tur agentów.
          </span>
          {hasDurationBounds && (
            <button
              type="button"
              onClick={onClearDurationFilter}
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium whitespace-nowrap cursor-pointer"
            >
              Usuń filtr czasu (ms)
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Core Latency KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="space-y-0.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Łączny czas</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatDurationMs(executionTime.totalDurationMs)}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Średnia</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatDurationMs(executionTime.avgDurationMs)}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Mediana (P50)</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatDurationMs(executionTime.p50DurationMs)}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Percentyl P95</div>
              <div
                className={`text-sm font-semibold font-mono tabular-nums ${
                  (executionTime.p95DurationMs ?? 0) >= 2000
                    ? 'text-red-600 dark:text-red-400'
                    : (executionTime.p95DurationMs ?? 0) >= 500
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {formatDurationMs(executionTime.p95DurationMs)}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Maksimum</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatDurationMs(executionTime.maxDurationMs)}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Minimum</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {formatDurationMs(executionTime.minDurationMs)}
              </div>
            </div>
          </div>

          {/* Interactive Latency Buckets & Proportional SVG Distribution */}
          <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Rozkład przedziałów czasu (kliknij, aby zawęzić)
              </span>
              {hasDurationBounds && (
                <button
                  type="button"
                  onClick={onClearDurationFilter}
                  className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Wyczyść zakres czasu
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Przedziały czasu wykonania">
              {executionTime.buckets.map((bucket) => {
                const st = BUCKET_STYLES[bucket.id]
                const selected = isBucketSelected(bucket)
                return (
                  <button
                    key={bucket.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectBucket(bucket)}
                    className={`inline-flex items-center gap-2 px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      selected
                        ? st.activeClass
                        : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    <span className={`font-mono font-medium ${selected ? '' : st.textClass}`}>
                      {bucket.label}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] opacity-85">
                      {bucket.count} ({bucket.pct.toFixed(0)}%)
                    </span>
                  </button>
                )
              })}
            </div>

            {(() => {
              let offsetX = 0
              return (
                <svg
                  role="img"
                  aria-label="Proporcjonalny rozkład przedziałów czasu wykonania"
                  viewBox="0 0 100 5"
                  preserveAspectRatio="none"
                  className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden block"
                >
                  {executionTime.buckets.map((bucket) => {
                    if (bucket.count <= 0) return null
                    const pct = (bucket.count / executionTime.measuredCount) * 100
                    const x = offsetX
                    offsetX += pct
                    const st = BUCKET_STYLES[bucket.id]
                    return (
                      <rect
                        key={bucket.id}
                        x={x}
                        y={0}
                        width={pct}
                        height={5}
                        className={st.fillClass}
                      >
                        <title>{`${bucket.label}: ${bucket.count} (${pct.toFixed(1)}%)`}</title>
                      </rect>
                    )
                  })}
                </svg>
              )
            })()}
          </div>

          {/* Slowest Tools & Slowest Entries Split */}
          {(executionTime.byTool.length > 0 || executionTime.slowestEntries.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-3 border-t border-slate-200 dark:border-slate-800">
              {/* Slowest Tools */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <Wrench className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Najwolniejsze narzędzia MCP (wg P95)</span>
                </div>
                {executionTime.byTool.length === 0 ? (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Brak zmierzonych wywołań narzędzi w bieżącym filtrze.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {executionTime.byTool.slice(0, 4).map((item) => {
                      const isFiltered = activeTool.trim().toLowerCase() === item.tool.toLowerCase()
                      return (
                        <div
                          key={item.tool}
                          className="py-1.5 flex items-center justify-between gap-3"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectTool(isFiltered ? '' : item.tool)}
                            className={`font-mono text-left truncate hover:underline cursor-pointer ${
                              isFiltered
                                ? 'text-blue-600 dark:text-blue-400 font-semibold'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                            title={`Filtruj logi dla narzędzia ${item.tool}`}
                          >
                            {item.tool}
                          </button>
                          <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
                            {item.count}× · śr. {formatDurationMs(item.avgDurationMs)} · P95{' '}
                            <span className="text-slate-900 dark:text-slate-100 font-medium">
                              {formatDurationMs(item.p95DurationMs)}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Slowest Individual Operations */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Najwolniejsze pojedyncze wpisy
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {executionTime.slowestEntries.map((item) => {
                    const isSelected = selectedEntryId === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectEntry(item.id)}
                        className={`w-full py-1.5 px-1.5 -mx-1.5 rounded flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50/70 dark:bg-blue-950/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-slate-900 dark:text-slate-100 font-medium truncate">
                            {item.fromAgent}
                            {item.tool ? (
                              <span className="font-mono font-normal text-slate-500 dark:text-slate-400">
                                {' '}
                                · {item.tool}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {formatTimestamp(item.ts)} · {item.tokens.toLocaleString()} tok.
                          </div>
                        </div>
                        <div className="inline-flex items-center gap-1 font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                          <span>{formatDurationMs(item.durationMs)}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
