import { MessageSquareText, RefreshCw, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { __t, formatNumber } from '../lib/i18n'
import {
  classifyFeedbackError,
  composeFeedbackFiltersUrl,
  FEEDBACK_RANGES,
  FEEDBACK_TYPES,
  feedbackRequestPath,
  hasActiveFeedbackFilters,
  normalizeFeedbackFilters,
  parseFeedbackFilters,
  parseFeedbackPage,
  type FeedbackErrorState,
  type FeedbackFilters,
  type FeedbackPageView,
  type FeedbackRange,
  type FeedbackType,
} from '../lib/feedback'
import { replaceSearch } from '../lib/view-state'

const TYPE_KEYS: Record<FeedbackType, string> = {
  missing_capability: 'feedback.type.missing_capability',
  bug: 'feedback.type.bug',
  unclear_documentation: 'feedback.type.unclear_documentation',
  unexpected_response: 'feedback.type.unexpected_response',
  unhelpful_error: 'feedback.type.unhelpful_error',
  performance: 'feedback.type.performance',
  other: 'feedback.type.other',
}

const RANGE_KEYS: Record<FeedbackRange, string> = {
  all: 'feedback.range.all',
  hour: 'feedback.range.hour',
  day: 'feedback.range.day',
  week: 'feedback.range.week',
  month: 'feedback.range.month',
  custom: 'feedback.range.custom',
}

const RANGE_OPTIONS: FeedbackRange[] = ['all', 'hour', 'day', 'week', 'month', 'custom']

const ERROR_KEYS: Record<FeedbackErrorState, { title: string; help: string }> = {
  forbidden: {
    title: 'feedback.error.forbidden.title',
    help: 'feedback.error.forbidden.help',
  },
  missing: {
    title: 'feedback.error.missing.title',
    help: 'feedback.error.missing.help',
  },
  invalid: {
    title: 'feedback.error.invalid.title',
    help: 'feedback.error.invalid.help',
  },
  failed: {
    title: 'feedback.error.failed.title',
    help: 'feedback.error.failed.help',
  },
}

function typeLabel(type: FeedbackType): string {
  return __t(TYPE_KEYS[type])
}

function rangeLabel(range: FeedbackRange): string {
  return __t(RANGE_KEYS[range])
}

function toolCountLabel(tool: string): string {
  return tool === 'unspecified' ? __t('feedback.counts.unspecified') : tool
}

function localInputValue(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function localInputToIso(value: string): string | null {
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function mergeToolOptions(current: string[], page: FeedbackPageView): string[] {
  const next = new Set(current)
  for (const row of page.byTool) {
    if (row.tool && row.tool !== 'unspecified') next.add(row.tool)
  }
  return Array.from(next)
}

function FilterSection({
  filters,
  toolOptions,
  loading,
  onChange,
  onClear,
}: {
  filters: FeedbackFilters
  toolOptions: string[]
  loading: boolean
  onChange: (patch: Partial<FeedbackFilters>) => void
  onClear: () => void
}) {
  const active = hasActiveFeedbackFilters(filters)
  const options = filters.tool && !toolOptions.includes(filters.tool) ? [...toolOptions, filters.tool] : toolOptions
  return (
    <section
      className="border border-line bg-surface p-4"
      aria-labelledby="feedback-filters-heading"
      aria-busy={loading}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 id="feedback-filters-heading" className="min-w-0 text-sm font-semibold text-ink">
          {__t('feedback.filters.title')}
        </h3>
        {active && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-[34px] shrink-0 items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {__t('feedback.filters.clear')}
          </button>
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0">
          <label htmlFor="feedback-filter-type" className="block text-xs font-semibold text-ink">
            {__t('feedback.filters.type')}
          </label>
          <select
            id="feedback-filter-type"
            name="type"
            value={filters.type ?? ''}
            onChange={(event) => onChange({ type: event.target.value ? (event.target.value as FeedbackType) : null })}
            className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            <option value="">{__t('feedback.filters.allTypes')}</option>
            {FEEDBACK_TYPES.map((type) => (
              <option key={type} value={type}>
                {typeLabel(type)}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="feedback-filter-tool" className="block text-xs font-semibold text-ink">
            {__t('feedback.filters.tool')}
          </label>
          <select
            id="feedback-filter-tool"
            name="tool"
            value={filters.tool ?? ''}
            onChange={(event) => onChange({ tool: event.target.value || null })}
            className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            <option value="">{__t('feedback.filters.allTools')}</option>
            {options.map((tool) => (
              <option key={tool} value={tool}>
                {toolCountLabel(tool)}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="feedback-filter-range" className="block text-xs font-semibold text-ink">
            {__t('feedback.filters.range')}
          </label>
          <select
            id="feedback-filter-range"
            name="range"
            value={filters.range}
            onChange={(event) => onChange({ range: event.target.value as FeedbackRange })}
            className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {RANGE_OPTIONS.map((range) => (
              <option key={range} value={range}>
                {rangeLabel(range)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {filters.range === 'custom' && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor="feedback-filter-from" className="block text-xs font-semibold text-ink">
              {__t('feedback.filters.from')}
            </label>
            <input
              id="feedback-filter-from"
              name="from"
              type="datetime-local"
              value={localInputValue(filters.from)}
              onChange={(event) => {
                const iso = localInputToIso(event.target.value)
                if (iso) onChange({ from: iso })
              }}
              className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="feedback-filter-to" className="block text-xs font-semibold text-ink">
              {__t('feedback.filters.to')}
            </label>
            <input
              id="feedback-filter-to"
              name="to"
              type="datetime-local"
              value={localInputValue(filters.to)}
              onChange={(event) => {
                const iso = localInputToIso(event.target.value)
                if (iso) onChange({ to: iso })
              }}
              className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
            />
          </div>
        </div>
      )}
    </section>
  )
}

function SummarySection({ page }: { page: FeedbackPageView }) {
  return (
    <section className="border border-line bg-surface p-4" aria-labelledby="feedback-counts-heading">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <h3 id="feedback-counts-heading" className="min-w-0 text-sm font-semibold text-ink">
          {__t('feedback.counts.byType')}
        </h3>
        <p className="font-mono text-[11px] tabular-nums text-muted-ink">
          {__t('feedback.summary.shown', {
            shown: formatNumber(page.items.length),
            total: formatNumber(page.total),
          })}
        </p>
      </div>
      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        {FEEDBACK_TYPES.map((type) => (
          <li
            key={type}
            className="flex min-w-0 items-baseline justify-between gap-2 border border-line bg-raised px-2.5 py-1.5"
          >
            <span className="min-w-0 break-words text-xs text-ink">{typeLabel(type)}</span>
            <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink">
              {formatNumber(page.countsByType[type])}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-4" role="group" aria-labelledby="feedback-tools-heading">
        <h4 id="feedback-tools-heading" className="text-sm font-semibold text-ink">
          {__t('feedback.counts.byTool')}
        </h4>
        {page.byTool.length === 0 ? (
          <p className="mt-2 text-xs text-muted-ink">{__t('feedback.counts.toolsNone')}</p>
        ) : (
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
            {page.byTool.map((row) => (
              <li
                key={row.tool}
                className="flex min-w-0 items-baseline justify-between gap-2 border border-line bg-raised px-2.5 py-1.5"
              >
                <span className="min-w-0 break-all font-mono text-xs text-ink">
                  {toolCountLabel(row.tool)}
                </span>
                <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink">
                  {formatNumber(row.count)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

export function FeedbackView({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [filters, setFilters] = useState<FeedbackFilters>(() =>
    parseFeedbackFilters(typeof window !== 'undefined' ? window.location.search : ''),
  )
  const [page, setPage] = useState<FeedbackPageView | null>(null)
  const [toolOptions, setToolOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<FeedbackErrorState | null>(null)
  const [reload, setReload] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const requestSeq = useRef(0)

  useEffect(() => {
    const onPopState = () => {
      const next = parseFeedbackFilters(window.location.search)
      setFilters((current) =>
        current.type === next.type &&
        current.tool === next.tool &&
        current.range === next.range &&
        current.from === next.from &&
        current.to === next.to
          ? current
          : next,
      )
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    let live = true
    const seq = ++requestSeq.current
    setLoading(true)
    setError(null)
    setPage(null)
    setLoadingMore(false)
    setMoreFailed(false)
    void (async () => {
      try {
        const raw = await apiRequest<unknown>(feedbackRequestPath(null, filters))
        if (!live || seq !== requestSeq.current) return
        const parsed = parseFeedbackPage(raw)
        if (!parsed) {
          setError('invalid')
          return
        }
        setPage(parsed)
        setToolOptions((current) => mergeToolOptions(current, parsed))
      } catch (caught) {
        if (live && seq === requestSeq.current) setError(classifyFeedbackError(caught))
      } finally {
        if (live && seq === requestSeq.current) setLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [filters, refreshSignal, reload])

  const loadMore = useCallback(async () => {
    if (!page?.nextCursor || loadingMore) return
    const seq = requestSeq.current
    setLoadingMore(true)
    setMoreFailed(false)
    try {
      const raw = await apiRequest<unknown>(feedbackRequestPath(page.nextCursor, filters))
      if (seq !== requestSeq.current) return
      const next = parseFeedbackPage(raw)
      if (!next) {
        setMoreFailed(true)
        return
      }
      setPage((current) => {
        if (!current) return next
        const seen = new Set(current.items.map((item) => item.id))
        const extra = next.items.filter((item) => !seen.has(item.id))
        return { ...next, items: [...current.items, ...extra] }
      })
      setToolOptions((current) => mergeToolOptions(current, next))
    } catch {
      if (seq === requestSeq.current) setMoreFailed(true)
    } finally {
      if (seq === requestSeq.current) setLoadingMore(false)
    }
  }, [filters, loadingMore, page])

  const changeFilters = (patch: Partial<FeedbackFilters>) => {
    const nextPatch = { ...patch }
    if (patch.range === 'custom' && (filters.range !== 'custom' || !filters.from || !filters.to)) {
      const to = new Date()
      const from = new Date(to.getTime() - 86_400_000)
      nextPatch.from = filters.from ?? from.toISOString()
      nextPatch.to = filters.to ?? to.toISOString()
    } else if (patch.range && patch.range !== 'custom') {
      nextPatch.from = null
      nextPatch.to = null
    }
    const next = normalizeFeedbackFilters({ ...filters, ...nextPatch })
    setFilters(next)
    replaceSearch(composeFeedbackFiltersUrl(window.location.search, next))
  }

  const clearFilters = () => {
    const next = normalizeFeedbackFilters({})
    setFilters(next)
    replaceSearch(composeFeedbackFiltersUrl(window.location.search, next))
  }

  const triggerRefresh = () => setReload((value) => value + 1)
  const errorKeys = error ? ERROR_KEYS[error] : null
  const activeFilters = hasActiveFeedbackFilters(filters)

  return (
    <div className="space-y-4">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-3 p-5">
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
                <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('feedback.title')}</h2>
                <span className="inline-flex min-w-0 items-center gap-1 border border-line bg-raised px-2 py-0.5 font-mono text-micro text-muted-ink">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {__t('feedback.badge')}
                </span>
              </div>
              <p className="text-body text-ink">{__t('feedback.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={triggerRefresh}
              disabled={loading}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-2 self-start border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {__t('feedback.refresh')}
            </button>
          </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {page && !errorKeys
          ? __t('feedback.live.count', {
              shown: formatNumber(page.items.length),
              total: formatNumber(page.total),
            })
          : ''}
      </p>

      {!errorKeys && (
        <FilterSection
          filters={filters}
          toolOptions={toolOptions}
          loading={loading}
          onChange={changeFilters}
          onClear={clearFilters}
        />
      )}

      {loading && (
        <section className="border border-line bg-surface p-4" role="status">
          <p className="text-sm text-ink">{__t('feedback.loading')}</p>
        </section>
      )}

      {!loading && errorKeys && (
        <section className="border border-line bg-surface p-4" role="alert">
          <h3 className="text-sm font-semibold text-ink">{__t(errorKeys.title)}</h3>
          <p className="mt-1 text-xs text-ink">{__t(errorKeys.help)}</p>
          <button
            type="button"
            onClick={triggerRefresh}
            className="mt-3 inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {__t('feedback.error.retry')}
          </button>
        </section>
      )}

      {!loading && !errorKeys && page && page.items.length === 0 && (
        <section className="border border-line bg-surface p-4">
          {activeFilters ? (
            <>
              <h3 id="feedback-filtered-empty-heading" className="text-sm font-semibold text-ink">
                {__t('feedback.filteredEmpty.title')}
              </h3>
              <p className="mt-1 text-xs text-muted-ink">{__t('feedback.filteredEmpty.help')}</p>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-3 inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
              >
                {__t('feedback.filters.clear')}
              </button>
            </>
          ) : (
            <>
              <h3 className="text-sm font-semibold text-ink">{__t('feedback.empty.title')}</h3>
              <p className="mt-1 text-xs text-muted-ink">{__t('feedback.empty.help')}</p>
            </>
          )}
        </section>
      )}

      {!loading && !errorKeys && page && (
        <>
          <section className="border border-line bg-surface p-4" aria-labelledby="feedback-summary-heading">
            <h3 id="feedback-summary-heading" className="text-sm font-semibold text-ink">
              {__t('feedback.summary.title')}
            </h3>
            <p id="feedback-scope-note" className="mt-1 text-xs text-muted-ink">
              {filters.type !== null || filters.tool !== null
                ? __t('feedback.summary.filteredScope')
                : __t('feedback.summary.rangeScope')}
            </p>
            <dl className="mt-3 grid gap-3 sm:grid-cols-3">
              <div className="min-w-0 border border-line bg-raised p-3">
                <dt className="text-xs text-muted-ink">{__t('feedback.summary.totalLabel')}</dt>
                <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                  {formatNumber(page.total)}
                </dd>
              </div>
              <div className="min-w-0 border border-line bg-raised p-3">
                <dt className="text-xs text-muted-ink">{__t('feedback.summary.shownLabel')}</dt>
                <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                  {formatNumber(page.items.length)}
                </dd>
              </div>
              <div className="min-w-0 border border-line bg-raised p-3">
                <dt className="text-xs text-muted-ink">{__t('feedback.summary.generatedLabel')}</dt>
                <dd className="mt-1 break-words font-mono text-xs font-semibold text-ink">
                  {page.generatedAt ? formatTimestamp(page.generatedAt) : __t('feedback.summary.unknown')}
                </dd>
              </div>
            </dl>
          </section>

          {page.items.length > 0 && <SummarySection page={page} />}

          {page.items.length > 0 && (
            <section className="border border-line bg-surface p-4" aria-labelledby="feedback-list-heading">
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                <h3 id="feedback-list-heading" className="min-w-0 text-sm font-semibold text-ink">
                  {__t('feedback.list.title')}
                </h3>
                <p className="font-mono text-[11px] tabular-nums text-muted-ink">
                  {__t('feedback.summary.shown', {
                    shown: formatNumber(page.items.length),
                    total: formatNumber(page.total),
                  })}
                </p>
              </div>
              <p className="mt-1 text-xs text-muted-ink">{__t('feedback.note')}</p>
              <ol className="mt-3 space-y-3">
                {page.items.map((item) => (
                  <li key={item.id} className="min-w-0 border border-line bg-raised p-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="border border-line bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-ink">
                        {typeLabel(item.type)}
                      </span>
                      <span className="min-w-0 break-all font-mono text-xs text-muted-ink">
                        {item.tool
                          ? __t('feedback.item.tool', { tool: item.tool })
                          : __t('feedback.item.noTool')}
                      </span>
                      <time
                        dateTime={item.ts}
                        className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-muted-ink"
                      >
                        {formatTimestamp(item.ts)}
                      </time>
                    </div>
                    <p className="mt-2 break-words text-sm text-ink">{item.message}</p>
                  </li>
                ))}
              </ol>
              {page.nextCursor && (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => void loadMore()}
                    disabled={loadingMore}
                    className="inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
                  >
                    {loadingMore ? __t('feedback.more.loading') : __t('feedback.more')}
                  </button>
                </div>
              )}
              {moreFailed && (
                <p className="mt-2 text-xs text-ink" role="alert">
                  {__t('feedback.more.failed')}
                </p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
