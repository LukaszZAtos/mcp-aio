import { RefreshCw, ShieldCheck, Webhook } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { useModalFocus } from '../lib/modal-focus'
import { __t, formatNumber } from '../lib/i18n'
import {
  classifyDeliveriesError,
  classifyReplayError,
  composeDeliveriesFiltersUrl,
  deliveriesRequestPath,
  DELIVERIES_LIMIT_OPTIONS,
  DELIVERIES_REPLAY_PATH,
  DELIVERIES_SUBSCRIPTIONS_PATH,
  hasActiveDeliveryFilters,
  normalizeDeliveryFilters,
  parseDeliveriesFilters,
  parseDeliveriesPage,
  parseDeliverySubscriptions,
  parseReplayResult,
  type DeliveriesErrorState,
  type DeliveriesPageView,
  type DeliveryFilters,
  type DeliveryOutcomeMode,
  type DeliveryRowView,
  type DeliverySubscriptionView,
  type ReplayErrorState,
} from '../lib/deliveries'
import { replaceSearch } from '../lib/view-state'

const ERROR_KEYS: Record<DeliveriesErrorState, { title: string; help: string }> = {
  forbidden: {
    title: 'deliveries.error.forbidden.title',
    help: 'deliveries.error.forbidden.help',
  },
  missing: {
    title: 'deliveries.error.missing.title',
    help: 'deliveries.error.missing.help',
  },
  disabled: {
    title: 'deliveries.error.disabled.title',
    help: 'deliveries.error.disabled.help',
  },
  invalid: {
    title: 'deliveries.error.invalid.title',
    help: 'deliveries.error.invalid.help',
  },
  failed: {
    title: 'deliveries.error.failed.title',
    help: 'deliveries.error.failed.help',
  },
}

const REPLAY_ERROR_KEYS: Record<ReplayErrorState, string> = {
  forbidden: 'deliveries.replay.error.forbidden',
  disabled: 'deliveries.replay.error.disabled',
  rate_limited: 'deliveries.replay.error.rateLimited',
  subscription_unknown: 'deliveries.replay.error.subscriptionUnknown',
  subscription_expired: 'deliveries.replay.error.subscriptionExpired',
  webhook_unknown: 'deliveries.replay.error.webhookUnknown',
  event_gone: 'deliveries.replay.error.eventGone',
  invalid: 'deliveries.replay.error.invalid',
  failed: 'deliveries.replay.error.failed',
}

const OUTCOME_OPTIONS: DeliveryOutcomeMode[] = ['all', 'delivered', 'failed', 'exact']

function outcomeLabel(outcome: string): string {
  if (outcome === 'delivered') return __t('deliveries.outcome.delivered')
  if (outcome === 'failed') return __t('deliveries.outcome.failed')
  return outcome
}

function outcomeFilterLabel(mode: DeliveryOutcomeMode): string {
  if (mode === 'all') return __t('deliveries.filters.outcome.all')
  if (mode === 'delivered') return __t('deliveries.filters.outcome.delivered')
  if (mode === 'failed') return __t('deliveries.filters.outcome.failed')
  return __t('deliveries.filters.outcome.exact')
}

interface ReplayNotice {
  webhookId: string
  replayed: number
  delivered: number
  failed: number
}

function FilterSection({
  filters,
  subscriptions,
  loading,
  onChange,
  onClear,
}: {
  filters: DeliveryFilters
  subscriptions: DeliverySubscriptionView[]
  loading: boolean
  onChange: (patch: Partial<DeliveryFilters>) => void
  onClear: () => void
}) {
  const active = hasActiveDeliveryFilters(filters)
  const knownSubscriptions = filters.subscriptionId && !subscriptions.some((item) => item.id === filters.subscriptionId)
    ? [
        ...subscriptions,
        {
          id: filters.subscriptionId,
          name: __t('deliveries.filters.unknownSubscription'),
          status: 'active' as const,
          expiresAt: null,
        },
      ]
    : subscriptions
  return (
    <section
      className="border border-line bg-surface p-4"
      aria-labelledby="deliveries-filters-heading"
      aria-busy={loading}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 id="deliveries-filters-heading" className="min-w-0 text-sm font-semibold text-ink">
          {__t('deliveries.filters.title')}
        </h3>
        {active && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-[34px] shrink-0 items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {__t('deliveries.filters.clear')}
          </button>
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0">
          <label htmlFor="deliveries-filter-outcome" className="block text-xs font-semibold text-ink">
            {__t('deliveries.filters.outcome')}
          </label>
          <select
            id="deliveries-filter-outcome"
            name="outcomeMode"
            value={filters.outcomeMode}
            onChange={(event) => onChange({ outcomeMode: event.target.value as DeliveryOutcomeMode })}
            className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {OUTCOME_OPTIONS.map((mode) => (
              <option key={mode} value={mode}>
                {outcomeFilterLabel(mode)}
              </option>
            ))}
          </select>
        </div>
        {filters.outcomeMode === 'exact' && (
          <div className="min-w-0">
            <label htmlFor="deliveries-filter-outcome-exact" className="block text-xs font-semibold text-ink">
              {__t('deliveries.filters.outcomeExact')}
            </label>
            <input
              id="deliveries-filter-outcome-exact"
              name="outcomeExact"
              type="text"
              value={filters.outcomeExact}
              maxLength={80}
              placeholder={__t('deliveries.filters.outcomeExactPlaceholder')}
              onChange={(event) => onChange({ outcomeMode: 'exact', outcomeExact: event.target.value })}
              className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
            />
          </div>
        )}
        <div className="min-w-0">
          <label htmlFor="deliveries-filter-subscription" className="block text-xs font-semibold text-ink">
            {__t('deliveries.filters.subscription')}
          </label>
          <select
            id="deliveries-filter-subscription"
            name="subscriptionId"
            value={filters.subscriptionId ?? ''}
            onChange={(event) => onChange({ subscriptionId: event.target.value || null })}
            className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            <option value="">{__t('deliveries.filters.allSubscriptions')}</option>
            {knownSubscriptions.map((subscription) => (
              <option key={subscription.id} value={subscription.id}>
                {`${subscription.name} (${subscription.id})`}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="deliveries-filter-limit" className="block text-xs font-semibold text-ink">
            {__t('deliveries.filters.limit')}
          </label>
          <select
            id="deliveries-filter-limit"
            name="limit"
            value={filters.limit}
            onChange={(event) => onChange({ limit: Number.parseInt(event.target.value, 10) })}
            className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {DELIVERIES_LIMIT_OPTIONS.map((limit) => (
              <option key={limit} value={limit}>
                {formatNumber(limit)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  )
}

function SummarySection({ page, subscriptions }: { page: DeliveriesPageView; subscriptions: DeliverySubscriptionView[] }) {
  return (
    <section className="border border-line bg-surface p-4" aria-labelledby="deliveries-summary-heading">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <h3 id="deliveries-summary-heading" className="min-w-0 text-sm font-semibold text-ink">
          {__t('deliveries.summary.title')}
        </h3>
        <p className="font-mono text-[11px] tabular-nums text-muted-ink">
          {page.generatedAt ? formatTimestamp(page.generatedAt) : __t('deliveries.summary.unknown')}
        </p>
      </div>
      <p className="mt-1 text-xs text-muted-ink">{__t('deliveries.summary.scope')}</p>
      <dl className="mt-3 grid gap-3 sm:grid-cols-3">
        <div className="min-w-0 border border-line bg-raised p-3">
          <dt className="text-xs text-muted-ink">{__t('deliveries.summary.attempts')}</dt>
          <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
            {formatNumber(page.summary.attempts)}
          </dd>
        </div>
        <div className="min-w-0 border border-line bg-raised p-3">
          <dt className="text-xs text-muted-ink">{__t('deliveries.summary.delivered')}</dt>
          <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
            {formatNumber(page.summary.delivered)}
          </dd>
        </div>
        <div className="min-w-0 border border-line bg-raised p-3">
          <dt className="text-xs text-muted-ink">{__t('deliveries.summary.failed')}</dt>
          <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
            {formatNumber(page.summary.failed)}
          </dd>
        </div>
      </dl>
      <div className="mt-4" role="group" aria-labelledby="deliveries-by-result-heading">
        <h4 id="deliveries-by-result-heading" className="text-sm font-semibold text-ink">
          {__t('deliveries.summary.byResult')}
        </h4>
        {page.summary.byResult.length === 0 ? (
          <p className="mt-2 text-xs text-muted-ink">{__t('deliveries.summary.byResultEmpty')}</p>
        ) : (
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
            {page.summary.byResult.map((row) => (
              <li
                key={row.outcome}
                className="flex min-w-0 items-baseline justify-between gap-2 border border-line bg-raised px-2.5 py-1.5"
              >
                <span className="min-w-0 break-all font-mono text-xs text-ink">{outcomeLabel(row.outcome)}</span>
                <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink">
                  {formatNumber(row.count)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="mt-3 text-xs text-muted-ink">
        {__t('deliveries.summary.loaded', {
          shown: formatNumber(page.deliveries.length),
          total: formatNumber(page.summary.attempts),
          subscriptions: formatNumber(subscriptions.length),
        })}
      </p>
    </section>
  )
}

// ListState exception: this view owns distinct loading, replay-disabled, filtered-empty and error sections,
// each with its own heading, help text and action. ListState is a single list card and cannot preserve
// those separate states; the local role="status"/role="alert" sections keep the retry action.
export function DeliveriesView({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [filters, setFilters] = useState<DeliveryFilters>(() =>
    parseDeliveriesFilters(typeof window !== 'undefined' ? window.location.search : ''),
  )
  const [page, setPage] = useState<DeliveriesPageView | null>(null)
  const [subscriptions, setSubscriptions] = useState<DeliverySubscriptionView[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<DeliveriesErrorState | null>(null)
  const [reload, setReload] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const [replayTarget, setReplayTarget] = useState<DeliveryRowView | null>(null)
  const [replaying, setReplaying] = useState(false)
  const [replayError, setReplayError] = useState<ReplayErrorState | null>(null)
  const [replayNotice, setReplayNotice] = useState<ReplayNotice | null>(null)
  const requestSeq = useRef(0)
  const confirmRef = useRef<HTMLButtonElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const noticeRef = useRef<HTMLHeadingElement | null>(null)

  useEffect(() => {
    const onPopState = () => {
      const next = parseDeliveriesFilters(window.location.search)
      setFilters((current) =>
        current.outcomeMode === next.outcomeMode &&
        current.outcomeExact === next.outcomeExact &&
        current.subscriptionId === next.subscriptionId &&
        current.limit === next.limit
          ? current
          : next,
      )
      setReplayNotice(null)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const raw = await apiRequest<unknown>(DELIVERIES_SUBSCRIPTIONS_PATH)
        if (!live) return
        const parsed = parseDeliverySubscriptions(raw)
        if (parsed) setSubscriptions(parsed.subscriptions)
      } catch {
        // The subscriptions filter is optional; the delivery log stays usable.
      }
    })()
    return () => {
      live = false
    }
  }, [refreshSignal, reload])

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
        const raw = await apiRequest<unknown>(deliveriesRequestPath(null, filters))
        if (!live || seq !== requestSeq.current) return
        const parsed = parseDeliveriesPage(raw)
        if (!parsed) {
          setError('invalid')
          return
        }
        setPage(parsed)
      } catch (caught) {
        if (live && seq === requestSeq.current) setError(classifyDeliveriesError(caught))
      } finally {
        if (live && seq === requestSeq.current) setLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [filters, refreshSignal, reload])

  useEffect(() => {
    if (!replayTarget) return
    setReplayError(null)
    const timer = setTimeout(() => confirmRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [replayTarget])

  useEffect(() => {
    if (!replayNotice) return
    const timer = setTimeout(() => noticeRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [replayNotice])

  const loadMore = useCallback(async () => {
    if (!page?.cursor || !page.hasMore || loadingMore) return
    const seq = requestSeq.current
    setLoadingMore(true)
    setMoreFailed(false)
    try {
      const raw = await apiRequest<unknown>(deliveriesRequestPath(page.cursor, filters))
      if (seq !== requestSeq.current) return
      const next = parseDeliveriesPage(raw)
      if (!next) {
        setMoreFailed(true)
        return
      }
      setPage((current) => {
        if (!current) return next
        const seen = new Set(current.deliveries.map((item) => item.id))
        const extra = next.deliveries.filter((item) => !seen.has(item.id))
        return {
          ...current,
          deliveries: [...current.deliveries, ...extra],
          cursor: next.cursor,
          hasMore: next.hasMore,
          truncated: current.truncated || next.truncated,
          skipped: current.skipped + next.skipped,
        }
      })
    } catch {
      if (seq === requestSeq.current) setMoreFailed(true)
    } finally {
      if (seq === requestSeq.current) setLoadingMore(false)
    }
  }, [filters, loadingMore, page])

  const changeFilters = (patch: Partial<DeliveryFilters>) => {
    const next = normalizeDeliveryFilters({ ...filters, ...patch })
    setFilters(next)
    setReplayNotice(null)
    replaceSearch(composeDeliveriesFiltersUrl(window.location.search, next))
  }

  const clearFilters = () => {
    const next = normalizeDeliveryFilters({})
    setFilters(next)
    setReplayNotice(null)
    replaceSearch(composeDeliveriesFiltersUrl(window.location.search, next))
  }

  const triggerRefresh = () => setReload((value) => value + 1)
  const errorKeys = error ? ERROR_KEYS[error] : null
  const activeFilters = hasActiveDeliveryFilters(filters)
  const disabled = !loading && !errorKeys && page !== null && !page.enabled

  function subscriptionLabel(id: string): string {
    const found = subscriptions.find((item) => item.id === id)
    return found ? found.name : __t('deliveries.filters.unknownSubscription')
  }

  function openReplay(row: DeliveryRowView, trigger: HTMLButtonElement) {
    triggerRef.current = trigger
    setReplayError(null)
    setReplayTarget(row)
  }

  function closeReplay() {
    if (replaying) return
    setReplayTarget(null)
    setReplayError(null)
    const trigger = triggerRef.current
    setTimeout(() => trigger?.focus(), 0)
  }

  useModalFocus(Boolean(replayTarget), closeReplay, dialogRef, confirmRef)

  async function confirmReplay() {
    if (!replayTarget || replaying || !replayTarget.webhookId) return
    setReplaying(true)
    setReplayError(null)
    try {
      const raw = await apiRequest<unknown>(DELIVERIES_REPLAY_PATH, {
        method: 'POST',
        body: {
          subscriptionId: replayTarget.subscriptionId,
          webhookId: replayTarget.webhookId,
        },
      })
      const parsed = parseReplayResult(raw)
      if (!parsed) {
        setReplayError('invalid')
        return
      }
      const replayedRow =
        parsed.deliveries.find((item) => item.replay) ??
        parsed.deliveries.find((item) => item.webhookId.startsWith('msg_replay_')) ??
        parsed.deliveries[0]
      const notice: ReplayNotice = {
        webhookId: replayedRow?.webhookId ?? '',
        replayed: parsed.replayed,
        delivered: parsed.delivered,
        failed: parsed.failed,
      }
      setReplayTarget(null)
      setReplayNotice(notice)
      setReload((value) => value + 1)
    } catch (caught) {
      setReplayError(classifyReplayError(caught))
    } finally {
      setReplaying(false)
    }
  }

  const liveText = replayNotice
    ? __t('deliveries.live.replay', {
        webhookId: replayNotice.webhookId || __t('deliveries.replay.unknownId'),
      })
    : page && page.enabled && !errorKeys
      ? __t('deliveries.live.count', {
          shown: formatNumber(page.deliveries.length),
          total: formatNumber(page.summary.attempts),
        })
      : ''

  return (
    <div className="space-y-4">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-3 p-5">
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Webhook className="h-4 w-4 shrink-0" aria-hidden="true" />
                <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('deliveries.title')}</h2>
                <span className="inline-flex min-w-0 items-center gap-1 border border-line bg-raised px-2 py-0.5 font-mono text-micro text-muted-ink">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {__t('deliveries.badge')}
                </span>
              </div>
              <p className="text-body text-ink">{__t('deliveries.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={triggerRefresh}
              disabled={loading}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-2 self-start border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {__t('deliveries.refresh')}
            </button>
          </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {liveText}
      </p>

      {replayNotice && (
        <section className="border border-line bg-surface p-4" aria-labelledby="deliveries-replay-notice-heading">
          <h3
            id="deliveries-replay-notice-heading"
            ref={noticeRef}
            tabIndex={-1}
            className="text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {__t('deliveries.replay.successTitle')}
          </h3>
          <p className="mt-1 break-words text-xs text-ink">
            {__t('deliveries.replay.success', {
              replayed: formatNumber(replayNotice.replayed),
              delivered: formatNumber(replayNotice.delivered),
              failed: formatNumber(replayNotice.failed),
              webhookId: replayNotice.webhookId || __t('deliveries.replay.unknownId'),
            })}
          </p>
        </section>
      )}

      {!errorKeys && !disabled && (
        <FilterSection
          filters={filters}
          subscriptions={subscriptions}
          loading={loading}
          onChange={changeFilters}
          onClear={clearFilters}
        />
      )}

      {loading && (
        <section className="border border-line bg-surface p-4" role="status">
          <p className="text-sm text-ink">{__t('deliveries.loading')}</p>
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
            {__t('deliveries.error.retry')}
          </button>
        </section>
      )}

      {disabled && page && (
        <section className="border border-line bg-surface p-4" aria-labelledby="deliveries-disabled-heading">
          <h3 id="deliveries-disabled-heading" className="text-sm font-semibold text-ink">
            {__t('deliveries.disabled.title')}
          </h3>
          <p className="mt-1 text-xs text-ink">{__t('deliveries.disabled.help')}</p>
          <button
            type="button"
            onClick={triggerRefresh}
            className="mt-3 inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {__t('deliveries.error.retry')}
          </button>
        </section>
      )}

      {!loading && !errorKeys && page && page.enabled && (
        <>
          <SummarySection page={page} subscriptions={subscriptions} />

          {page.deliveries.length === 0 && (
            <section className="border border-line bg-surface p-4">
              {activeFilters ? (
                <>
                  <h3 id="deliveries-filtered-empty-heading" className="text-sm font-semibold text-ink">
                    {__t('deliveries.filteredEmpty.title')}
                  </h3>
                  <p className="mt-1 text-xs text-muted-ink">{__t('deliveries.filteredEmpty.help')}</p>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-3 inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
                  >
                    {__t('deliveries.filters.clear')}
                  </button>
                </>
              ) : (
                <>
                  <h3 className="text-sm font-semibold text-ink">{__t('deliveries.list.empty')}</h3>
                  <p className="mt-1 text-xs text-muted-ink">{__t('deliveries.list.emptyHelp')}</p>
                </>
              )}
            </section>
          )}

          {page.deliveries.length > 0 && (
            <section className="border border-line bg-surface p-4" aria-labelledby="deliveries-list-heading">
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                <h3 id="deliveries-list-heading" className="min-w-0 text-sm font-semibold text-ink">
                  {__t('deliveries.list.title')}
                </h3>
                <p className="font-mono text-[11px] tabular-nums text-muted-ink">
                  {__t('deliveries.list.loaded', {
                    shown: formatNumber(page.deliveries.length),
                    total: formatNumber(page.summary.attempts),
                  })}
                </p>
              </div>
              <p id="deliveries-list-note" className="mt-1 text-xs text-muted-ink">
                {__t('deliveries.note')}
              </p>
              <div className="mt-3 overflow-x-auto border border-line">
                <table className="w-full min-w-[760px] border-collapse text-left text-xs" aria-describedby="deliveries-list-note">
                  <caption className="sr-only">{__t('deliveries.list.caption')}</caption>
                  <thead>
                    <tr className="bg-raised">
                      <th scope="col" className="px-2.5 py-2 font-semibold text-ink">{__t('deliveries.table.time')}</th>
                      <th scope="col" className="px-2.5 py-2 font-semibold text-ink">{__t('deliveries.table.outcome')}</th>
                      <th scope="col" className="px-2.5 py-2 font-semibold text-ink">{__t('deliveries.table.attempt')}</th>
                      <th scope="col" className="px-2.5 py-2 font-semibold text-ink">{__t('deliveries.table.subscription')}</th>
                      <th scope="col" className="px-2.5 py-2 font-semibold text-ink">{__t('deliveries.table.event')}</th>
                      <th scope="col" className="px-2.5 py-2 font-semibold text-ink">{__t('deliveries.table.id')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {page.deliveries.map((row) => (
                      <tr key={row.id} className="border-t border-line align-top">
                        <td className="px-2.5 py-2 font-mono text-[11px] tabular-nums text-ink">
                          <time dateTime={row.timestamp}>{formatTimestamp(row.timestamp)}</time>
                        </td>
                        <td className="px-2.5 py-2">
                          <span className="inline-block border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                            {outcomeLabel(row.outcome)}
                          </span>
                          {row.httpStatus !== null && (
                            <span className="ml-1 font-mono text-[11px] tabular-nums text-muted-ink">{row.httpStatus}</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 font-mono tabular-nums text-ink">
                          {row.attempt === null ? __t('deliveries.value.unknown') : formatNumber(row.attempt)}
                        </td>
                        <td className="px-2.5 py-2">
                          <span className="block break-words text-ink">{subscriptionLabel(row.subscriptionId)}</span>
                          <code className="block break-all font-mono text-[11px] text-muted-ink">{row.subscriptionId}</code>
                        </td>
                        <td className="px-2.5 py-2">
                          <span className="block break-all text-ink">
                            {row.eventName || __t('deliveries.row.unknownEvent')}
                          </span>
                          {row.eventId && (
                            <code className="block break-all font-mono text-[11px] text-muted-ink">{row.eventId}</code>
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          <code className="block break-all font-mono text-[11px] text-ink">
                            {row.webhookId || __t('deliveries.row.noWebhookId')}
                          </code>
                          <code className="block break-all font-mono text-[11px] text-muted-ink">{row.id}</code>
                          {row.replay && (
                            <span className="mt-1 inline-block border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                              {__t('deliveries.row.replayBadge')}
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={replaying || !row.webhookId}
                            onClick={(event) => openReplay(row, event.currentTarget)}
                            aria-label={__t('deliveries.replay.aria', { id: row.webhookId || row.id })}
                            className="mt-1.5 flex min-h-[30px] items-center border border-line bg-raised px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
                          >
                            {__t('deliveries.replay.button')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {page.hasMore && page.cursor && (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => void loadMore()}
                    disabled={loadingMore}
                    className="inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
                  >
                    {loadingMore ? __t('deliveries.more.loading') : __t('deliveries.more')}
                  </button>
                </div>
              )}
              {moreFailed && (
                <p className="mt-2 text-xs text-ink" role="alert">
                  {__t('deliveries.more.failed')}
                </p>
              )}
            </section>
          )}
        </>
      )}

      {replayTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-bg/60 p-4"
          onKeyDown={(event) => {
            if (event.key === 'Escape') closeReplay()
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="deliveries-replay-title"
            aria-describedby="deliveries-replay-description"
            className="w-full max-w-lg border border-line bg-surface p-4 shadow-xl"
          >
            <h3 id="deliveries-replay-title" className="text-sm font-semibold text-ink">
              {__t('deliveries.replay.title')}
            </h3>
            <p id="deliveries-replay-description" className="mt-2 text-xs text-ink">
              {__t('deliveries.replay.description', {
                event: replayTarget.eventName || __t('deliveries.row.unknownEvent'),
                subscription: subscriptionLabel(replayTarget.subscriptionId),
              })}
            </p>
            <dl className="mt-3 grid gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
              <dt className="text-muted-ink">{__t('deliveries.replay.idLabel')}</dt>
              <dd className="min-w-0 break-all font-mono text-ink">{replayTarget.webhookId}</dd>
            </dl>
            {replayError && (
              <p role="alert" className="mt-3 border border-line bg-raised p-2.5 text-xs text-ink">
                {__t(REPLAY_ERROR_KEYS[replayError])}
              </p>
            )}
            <div className="mt-4 flex min-w-0 flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeReplay}
                disabled={replaying}
                className="inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
              >
                {__t('deliveries.replay.cancel')}
              </button>
              <button
                ref={confirmRef}
                type="button"
                onClick={() => void confirmReplay()}
                disabled={replaying}
                aria-busy={replaying}
                className="inline-flex min-h-[34px] items-center border border-line bg-ph px-3 py-1.5 text-xs font-semibold text-ph-ink hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
              >
                {replaying ? __t('deliveries.replay.sending') : __t('deliveries.replay.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
