import { MessageSquareText, RefreshCw, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { __t, formatNumber } from '../lib/i18n'
import {
  classifyFeedbackError,
  FEEDBACK_TYPES,
  feedbackRequestPath,
  parseFeedbackPage,
  type FeedbackErrorState,
  type FeedbackPageView,
  type FeedbackType,
} from '../lib/feedback'

const TYPE_KEYS: Record<FeedbackType, string> = {
  missing_capability: 'feedback.type.missing_capability',
  bug: 'feedback.type.bug',
  unclear_documentation: 'feedback.type.unclear_documentation',
  unexpected_response: 'feedback.type.unexpected_response',
  unhelpful_error: 'feedback.type.unhelpful_error',
  performance: 'feedback.type.performance',
  other: 'feedback.type.other',
}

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

function toolCountLabel(tool: string): string {
  return tool === 'unspecified' ? __t('feedback.counts.unspecified') : tool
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
  const [page, setPage] = useState<FeedbackPageView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<FeedbackErrorState | null>(null)
  const [reload, setReload] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    setPage(null)
    setMoreFailed(false)
    void (async () => {
      try {
        const raw = await apiRequest<unknown>(feedbackRequestPath())
        if (!live) return
        const parsed = parseFeedbackPage(raw)
        if (!parsed) {
          setError('invalid')
          return
        }
        setPage(parsed)
      } catch (caught) {
        if (live) setError(classifyFeedbackError(caught))
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [refreshSignal, reload])

  const loadMore = useCallback(async () => {
    if (!page?.nextCursor || loadingMore) return
    setLoadingMore(true)
    setMoreFailed(false)
    try {
      const raw = await apiRequest<unknown>(feedbackRequestPath(page.nextCursor))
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
    } catch {
      setMoreFailed(true)
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, page])

  const triggerRefresh = () => setReload((value) => value + 1)
  const errorKeys = error ? ERROR_KEYS[error] : null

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
          <h3 className="text-sm font-semibold text-ink">{__t('feedback.empty.title')}</h3>
          <p className="mt-1 text-xs text-muted-ink">{__t('feedback.empty.help')}</p>
        </section>
      )}

      {!loading && !errorKeys && page && (
        <>
          <section className="border border-line bg-surface p-4" aria-labelledby="feedback-summary-heading">
            <h3 id="feedback-summary-heading" className="text-sm font-semibold text-ink">
              {__t('feedback.summary.title')}
            </h3>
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
