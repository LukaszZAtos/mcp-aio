import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { useModalFocus } from '../lib/modal-focus'
import { __t, formatNumber } from '../lib/i18n'
import {
  classifyConsentDecisionError,
  classifyConsentsError,
  consentDecisionPath,
  consentsRequestPath,
  DEFAULT_CONSENTS_FILTERS,
  OOB_APPROVAL_STATUSES,
  parseOobApprovalsPage,
  parseOobDecisionResult,
  type ConsentDecisionErrorState,
  type ConsentsErrorState,
  type ConsentsFilters,
  type OobApprovalDecision,
  type OobApprovalStatus,
  type OobApprovalView,
  type OobApprovalsPageView,
} from '../lib/consents'

const STATUS_KEYS: Record<OobApprovalStatus, string> = {
  pending: 'consents.status.pending',
  approved: 'consents.status.approved',
  rejected: 'consents.status.rejected',
  expired: 'consents.status.expired',
  consumed: 'consents.status.consumed',
}

const ERROR_KEYS: Record<ConsentsErrorState, { title: string; help: string }> = {
  forbidden: {
    title: 'consents.error.forbidden.title',
    help: 'consents.error.forbidden.help',
  },
  missing: {
    title: 'consents.error.missing.title',
    help: 'consents.error.missing.help',
  },
  invalid: {
    title: 'consents.error.invalid.title',
    help: 'consents.error.invalid.help',
  },
  network: {
    title: 'consents.error.network.title',
    help: 'consents.error.network.help',
  },
  failed: {
    title: 'consents.error.failed.title',
    help: 'consents.error.failed.help',
  },
}

const DECISION_ERROR_KEYS: Record<ConsentDecisionErrorState, string> = {
  forbidden: 'consents.decision.error.forbidden',
  not_found: 'consents.decision.error.notFound',
  conflict: 'consents.decision.error.conflict',
  invalid: 'consents.decision.error.invalid',
  missing: 'consents.decision.error.missing',
  network: 'consents.decision.error.network',
  failed: 'consents.decision.error.failed',
}

function statusLabel(status: OobApprovalStatus): string {
  return __t(STATUS_KEYS[status])
}

function isExpiredByTime(item: OobApprovalView): boolean {
  if (item.status !== 'pending' || !item.expiresAt) return false
  const expiresMs = Date.parse(item.expiresAt)
  return Number.isFinite(expiresMs) && expiresMs <= Date.now()
}

function timeText(value: string | null): string {
  return value ? formatTimestamp(value) : __t('consents.item.unknownTime')
}

function FilterSection({
  filters,
  loading,
  onChange,
  onClear,
}: {
  filters: ConsentsFilters
  loading: boolean
  onChange: (next: ConsentsFilters) => void
  onClear: () => void
}) {
  const active = filters.status !== null || filters.showAll
  return (
    <section
      className="border border-line bg-surface p-4"
      aria-labelledby="consents-filters-heading"
      aria-busy={loading}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 id="consents-filters-heading" className="min-w-0 text-sm font-semibold text-ink">
          {__t('consents.filters.title')}
        </h3>
        {active && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-[34px] shrink-0 items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {__t('consents.filters.clear')}
          </button>
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <span id="consents-scope-label" className="block text-xs font-semibold text-ink">
            {__t('consents.filters.scope')}
          </span>
          <div
            className="mt-1 inline-flex min-w-0 flex-wrap border border-line bg-void p-0.5"
            role="group"
            aria-labelledby="consents-scope-label"
          >
            <button
              type="button"
              aria-pressed={!filters.showAll}
              onClick={() => onChange({ ...filters, showAll: false, status: filters.status === 'pending' ? 'pending' : null })}
              className={`inline-flex min-h-[32px] items-center px-3 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph ${
                !filters.showAll ? 'bg-ph text-ph-ink' : 'text-ink hover:bg-ph/15'
              }`}
            >
              {__t('consents.filters.pendingOnly')}
            </button>
            <button
              type="button"
              aria-pressed={filters.showAll}
              onClick={() => onChange({ ...filters, showAll: true })}
              className={`inline-flex min-h-[32px] items-center px-3 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph ${
                filters.showAll ? 'bg-ph text-ph-ink' : 'text-ink hover:bg-ph/15'
              }`}
            >
              {__t('consents.filters.all')}
            </button>
          </div>
        </div>
        <div className="min-w-0">
          <label htmlFor="consents-filter-status" className="block text-xs font-semibold text-ink">
            {__t('consents.filters.status')}
          </label>
          <select
            id="consents-filter-status"
            name="status"
            value={filters.status ?? ''}
            onChange={(event) => {
              const status = event.target.value ? (event.target.value as OobApprovalStatus) : null
              onChange({
                ...filters,
                status,
                showAll: status !== null && status !== 'pending' ? true : filters.showAll,
              })
            }}
            className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            <option value="">{__t('consents.filters.allStatuses')}</option>
            {OOB_APPROVAL_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  )
}

function CountsSection({ page }: { page: OobApprovalsPageView }) {
  return (
    <section className="border border-line bg-surface p-4" aria-labelledby="consents-counts-heading">
      <h3 id="consents-counts-heading" className="text-sm font-semibold text-ink">
        {__t('consents.counts.title')}
      </h3>
      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-5">
        {OOB_APPROVAL_STATUSES.map((status) => (
          <li
            key={status}
            data-consent-count={status}
            className="flex min-w-0 items-baseline justify-between gap-2 border border-line bg-raised px-2.5 py-1.5"
          >
            <span className="min-w-0 break-words text-xs text-ink">{statusLabel(status)}</span>
            <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink">
              {formatNumber(page.statusCounts[status])}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

interface DecisionTarget {
  item: OobApprovalView
  decision: OobApprovalDecision
}

interface ConsentNotice {
  id: string
  status: OobApprovalStatus
}

// ListState exception: this view owns distinct loading, disabled, filtered-empty and error sections,
// each with its own heading, help text and action. ListState is a single list card and cannot preserve
// those separate states; the local role="status"/role="alert" sections keep the retry action.
export function ConsentsView({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [filters, setFilters] = useState<ConsentsFilters>(DEFAULT_CONSENTS_FILTERS)
  const [page, setPage] = useState<OobApprovalsPageView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ConsentsErrorState | null>(null)
  const [reload, setReload] = useState(0)
  const [decisionTarget, setDecisionTarget] = useState<DecisionTarget | null>(null)
  const [dialogError, setDialogError] = useState<ConsentDecisionErrorState | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState<ConsentNotice | null>(null)
  const requestSeq = useRef(0)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const confirmRef = useRef<HTMLButtonElement | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const noticeRef = useRef<HTMLHeadingElement | null>(null)

  useEffect(() => {
    let live = true
    const seq = ++requestSeq.current
    setLoading(true)
    setError(null)
    setPage(null)
    void (async () => {
      try {
        const raw = await apiRequest<unknown>(consentsRequestPath(filters))
        if (!live || seq !== requestSeq.current) return
        const parsed = parseOobApprovalsPage(raw)
        if (!parsed) {
          setError('invalid')
          return
        }
        setPage(parsed)
      } catch (caught) {
        if (live && seq === requestSeq.current) setError(classifyConsentsError(caught))
      } finally {
        if (live && seq === requestSeq.current) setLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [filters, refreshSignal, reload])

  useEffect(() => {
    if (decisionTarget) confirmRef.current?.focus()
  }, [decisionTarget])

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  const triggerRefresh = () => setReload((value) => value + 1)

  const changeFilters = (next: ConsentsFilters) => {
    setFilters(next)
  }

  const clearFilters = () => setFilters(DEFAULT_CONSENTS_FILTERS)

  const openDecision = (
    item: OobApprovalView,
    decision: OobApprovalDecision,
    trigger: HTMLButtonElement,
  ) => {
    if (submitting) return
    triggerRef.current = trigger
    setDialogError(null)
    setDecisionTarget({ item, decision })
  }

  const closeDecision = useCallback(() => {
    if (submitting) return
    setDecisionTarget(null)
    setDialogError(null)
    const trigger = triggerRef.current
    setTimeout(() => trigger?.focus(), 0)
  }, [submitting])
  useModalFocus(Boolean(decisionTarget), closeDecision, dialogRef, confirmRef)

  async function confirmDecision() {
    const target = decisionTarget
    if (!target || submitting) return
    setSubmitting(true)
    setDialogError(null)
    try {
      const raw = await apiRequest<unknown>(consentDecisionPath(target.item.id), {
        method: 'POST',
        body: { decision: target.decision },
      })
      const updated = parseOobDecisionResult(raw)
      if (!updated) {
        setDialogError('failed')
        return
      }
      setNotice({ id: updated.id, status: updated.status })
      setDecisionTarget(null)
      setDialogError(null)
      setReload((value) => value + 1)
    } catch (caught) {
      setDialogError(classifyConsentDecisionError(caught))
    } finally {
      setSubmitting(false)
    }
  }

  const errorKeys = error ? ERROR_KEYS[error] : null
  const disabled = page !== null && !errorKeys && page.enabled === false
  const expiredFiltered = filters.status !== null
  const totalCounts = page
    ? OOB_APPROVAL_STATUSES.reduce((sum, status) => sum + page.statusCounts[status], 0)
    : 0
  const noticeText = notice
    ? __t('consents.notice.success', { id: notice.id, status: statusLabel(notice.status) })
    : ''
  const liveText = noticeText
    ? noticeText
    : page && !errorKeys && !disabled
      ? __t('consents.live.count', {
          shown: formatNumber(page.approvals.length),
          total: formatNumber(totalCounts),
        })
      : ''

  return (
    <div className="space-y-4">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-3 p-5">
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('consents.title')}</h2>
                <span className="inline-flex min-w-0 items-center gap-1 border border-line bg-raised px-2 py-0.5 font-mono text-micro text-muted-ink">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {__t('consents.badge')}
                </span>
              </div>
              <p className="text-body text-ink">{__t('consents.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={triggerRefresh}
              disabled={loading}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-2 self-start border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {__t('consents.refresh')}
            </button>
          </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {liveText}
      </p>

      {notice && (
        <section className="border border-line bg-surface p-4" aria-labelledby="consents-notice-heading">
          <h3
            id="consents-notice-heading"
            ref={noticeRef}
            tabIndex={-1}
            className="text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {__t('consents.notice.title')}
          </h3>
          <p className="mt-1 break-words text-xs text-ink">{noticeText}</p>
        </section>
      )}

      {!errorKeys && (!page || page.enabled !== false) && (
        <FilterSection
          filters={filters}
          loading={loading}
          onChange={changeFilters}
          onClear={clearFilters}
        />
      )}

      {loading && (
        <section className="border border-line bg-surface p-4" role="status">
          <p className="text-sm text-ink">{__t('consents.loading')}</p>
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
            {__t('consents.error.retry')}
          </button>
        </section>
      )}

      {!loading && !errorKeys && disabled && (
        <section
          className="border border-line bg-surface p-4"
          aria-labelledby="consents-disabled-heading"
          data-consents-disabled="true"
        >
          <h3 id="consents-disabled-heading" className="text-sm font-semibold text-ink">
            {__t('consents.disabled.title')}
          </h3>
          <p className="mt-1 break-words text-xs text-ink">{__t('consents.disabled.help')}</p>
        </section>
      )}

      {!loading && !errorKeys && page && !disabled && (
        <>
          <CountsSection page={page} />

          {page.approvals.length === 0 ? (
            <section className="border border-line bg-surface p-4" aria-labelledby="consents-empty-heading">
              {expiredFiltered ? (
                <>
                  <h3 id="consents-empty-heading" className="text-sm font-semibold text-ink">
                    {__t('consents.filteredEmpty.title')}
                  </h3>
                  <p className="mt-1 text-xs text-muted-ink">{__t('consents.filteredEmpty.help')}</p>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-3 inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
                  >
                    {__t('consents.filters.clear')}
                  </button>
                </>
              ) : (
                <>
                  <h3 id="consents-empty-heading" className="text-sm font-semibold text-ink">
                    {__t(filters.showAll ? 'consents.empty.allTitle' : 'consents.empty.title')}
                  </h3>
                  <p className="mt-1 text-xs text-muted-ink">{__t('consents.empty.help')}</p>
                </>
              )}
            </section>
          ) : (
            <section className="border border-line bg-surface p-4" aria-labelledby="consents-list-heading">
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                <h3 id="consents-list-heading" className="min-w-0 text-sm font-semibold text-ink">
                  {__t('consents.list.title')}
                </h3>
                <p className="font-mono text-[11px] tabular-nums text-muted-ink">
                  {__t('consents.live.count', {
                    shown: formatNumber(page.approvals.length),
                    total: formatNumber(totalCounts),
                  })}
                </p>
              </div>
              <p className="mt-1 text-xs text-muted-ink">{__t('consents.note')}</p>
              <ol className="mt-3 space-y-3">
                {page.approvals.map((item) => {
                  const expired = item.status === 'expired' || isExpiredByTime(item)
                  return (
                    <li key={item.id} data-consent-id={item.id} className="min-w-0 border border-line bg-raised p-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span
                          data-consent-status={item.status}
                          className="border border-line bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-ink"
                        >
                          {statusLabel(item.status)}
                        </span>
                        <span className="min-w-0 break-all font-mono text-xs font-semibold text-ink">
                          {item.id}
                        </span>
                      </div>
                      <div className="mt-2 grid min-w-0 gap-1 text-xs text-ink sm:grid-cols-2">
                        <p className="min-w-0 break-words">{__t('consents.item.tool', { tool: item.tool })}</p>
                        {item.action && (
                          <p className="min-w-0 break-words">{__t('consents.item.action', { action: item.action })}</p>
                        )}
                        {item.profileId && (
                          <p className="min-w-0 break-all">
                            {__t('consents.item.profile', { profile: item.profileId })}
                          </p>
                        )}
                        <p className="min-w-0 break-words">
                          {item.expiresAt ? (
                            <time dateTime={item.expiresAt}>
                              {__t('consents.item.expires', { time: timeText(item.expiresAt) })}
                            </time>
                          ) : (
                            __t('consents.item.expires', { time: timeText(null) })
                          )}
                        </p>
                        {item.createdAt && (
                          <p className="min-w-0 break-words">
                            <time dateTime={item.createdAt}>
                              {__t('consents.item.created', { time: formatTimestamp(item.createdAt) })}
                            </time>
                          </p>
                        )}
                        {item.decidedAt && (
                          <p className="min-w-0 break-words">
                            <time dateTime={item.decidedAt}>
                              {__t('consents.item.decided', { time: formatTimestamp(item.decidedAt) })}
                            </time>
                          </p>
                        )}
                      </div>
                      {expired && (
                        <p className="mt-2 border border-line bg-surface p-2.5 text-xs text-ink">
                          {__t('consents.item.expiredNote')}
                        </p>
                      )}
                      {item.status === 'pending' && (
                        <div
                          className="mt-3 flex min-w-0 flex-wrap items-center gap-2"
                          role="group"
                          aria-label={__t('consents.actions.label', { id: item.id })}
                        >
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={(event) => openDecision(item, 'approved', event.currentTarget)}
                            aria-label={__t('consents.actions.ariaApprove', { id: item.id })}
                            className="inline-flex min-h-[30px] items-center border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
                          >
                            {__t('consents.actions.approve')}
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={(event) => openDecision(item, 'rejected', event.currentTarget)}
                            aria-label={__t('consents.actions.ariaReject', { id: item.id })}
                            className="inline-flex min-h-[30px] items-center border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
                          >
                            {__t('consents.actions.reject')}
                          </button>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ol>
            </section>
          )}
        </>
      )}

      {decisionTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-bg/60 p-4"
          onKeyDown={(event) => {
            if (event.key === 'Escape') closeDecision()
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="consents-dialog-title"
            aria-describedby="consents-dialog-description"
            className="w-full max-w-lg border border-line bg-surface p-4 shadow-xl"
          >
            <h3 id="consents-dialog-title" className="text-sm font-semibold text-ink">
              {__t(
                decisionTarget.decision === 'approved'
                  ? 'consents.dialog.approveTitle'
                  : 'consents.dialog.rejectTitle',
              )}
            </h3>
            <p id="consents-dialog-description" className="mt-2 break-words text-xs text-ink">
              {__t(
                decisionTarget.decision === 'approved'
                  ? 'consents.dialog.approveDescription'
                  : 'consents.dialog.rejectDescription',
                { id: decisionTarget.item.id, tool: decisionTarget.item.tool },
              )}
            </p>
            {dialogError && (
              <p role="alert" className="mt-3 border border-line bg-raised p-2.5 text-xs text-ink">
                {__t(DECISION_ERROR_KEYS[dialogError])}
              </p>
            )}
            <div className="mt-4 flex min-w-0 flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeDecision}
                disabled={submitting}
                className="inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
              >
                {__t('consents.dialog.cancel')}
              </button>
              <button
                ref={confirmRef}
                type="button"
                onClick={() => void confirmDecision()}
                disabled={submitting}
                aria-busy={submitting}
                className="inline-flex min-h-[34px] items-center border border-line bg-ph px-3 py-1.5 text-xs font-semibold text-ph-ink hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
              >
                {submitting
                  ? __t('consents.dialog.sending')
                  : __t(
                      decisionTarget.decision === 'approved'
                        ? 'consents.dialog.confirmApprove'
                        : 'consents.dialog.confirmReject',
                    )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
