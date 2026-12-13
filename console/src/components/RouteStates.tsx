import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react'

import { t } from '../lib/i18n'

type StateKind = 'loading' | 'empty' | 'error'

interface RouteStatesProps {
  kind: StateKind
  /** What is being read, for the screen reader and the heading. */
  title?: string
  body?: string | null
  onRetry?: () => void
  /** A route can name its own retry, e.g. "Try the read again". */
  retryLabel?: string
  /** Rows drawn for a loading state, so the shape of the page does not jump. */
  rows?: number
}

/**
 * One component for the empty, loading and error states of every route, so the
 * same words and the same retry button appear wherever a read fails or returns
 * nothing.
 */
export function RouteStates({ kind, title, body, onRetry, retryLabel, rows = 3 }: RouteStatesProps) {
  if (kind === 'loading') {
    return (
      <div role="status" aria-live="polite" className="space-y-2">
        <span className="sr-only">{t('ui.stateLoading')}</span>
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="h-8 animate-pulse rounded-sm bg-surface" aria-hidden="true" />
        ))}
      </div>
    )
  }

  const Icon = kind === 'error' ? AlertTriangle : Inbox
  const heading = title ?? (kind === 'error' ? t('ui.stateErrorTitle') : t('ui.stateEmptyTitle'))
  const text = body ?? (kind === 'error' ? t('ui.stateErrorBody') : t('ui.stateEmptyBody'))

  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={`flex flex-col items-start gap-2 rounded-lg border px-4 py-3 ${
        kind === 'error' ? 'border-danger bg-danger-soft' : 'border-line bg-surface'
      }`}
    >
      <p className={`flex items-center gap-2 text-h2 font-medium ${kind === 'error' ? 'text-danger' : 'text-ink'}`}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {heading}
      </p>
      {text && <p className="max-w-prose text-body text-ink">{text}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-line px-2 text-label font-medium text-ink hover:border-accent"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          {retryLabel ?? t('ui.retry')}
        </button>
      )}
    </div>
  )
}
