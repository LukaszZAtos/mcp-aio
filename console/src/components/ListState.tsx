import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react'

import { t } from '../lib/i18n'

/**
 * Keep a server error readable: one line, no stack frames and no file paths.
 * The full error still goes to the console for an operator who looks there.
 */
export function safeErrorMessage(error: unknown, fallback: string): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : fallback
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^\s*at\s/.test(line) && !/^[A-Za-z]*Error:/.test(line))
  const first = (lines[0] ?? '')
    .replace(/\((?:[A-Za-z]:)?[\\/][^\s)]+:\d+(?::\d+)?\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return (first || fallback).slice(0, 240)
}

interface ListStateProps {
  kind: 'empty' | 'error'
  /** One sentence that says what to do next. */
  message?: string
  /** The action button label; defaults to Refresh / Retry. */
  actionLabel?: string
  onAction: () => void
}

/**
 * Shared empty and error state for list views: one sentence, one action button
 * at 32 px, and an accessible role (`status` for empty, `alert` for an error).
 */
export function ListState({ kind, message, actionLabel, onAction }: ListStateProps) {
  const Icon = kind === 'error' ? AlertTriangle : Inbox
  const text =
    message ??
    (kind === 'error'
      ? t('r352.error.none')
      : t('r352.empty.none'))
  const label =
    actionLabel ??
    (kind === 'error' ? t('ui.retry') : t('r352.action.refresh'))
  return (
    <div
      data-list-state={kind}
      role={kind === 'error' ? 'alert' : 'status'}
      className={`flex flex-col items-start gap-2 rounded-lg border px-4 py-3 ${
        kind === 'error' ? 'border-danger bg-danger-soft' : 'border-line bg-surface'
      }`}
    >
      <p className="flex items-start gap-2 text-body text-ink">
        <Icon
          className={`mt-0.5 h-4 w-4 shrink-0 ${kind === 'error' ? 'text-danger' : 'text-muted-ink'}`}
          aria-hidden="true"
        />
        <span>{text}</span>
      </p>
      <button
        type="button"
        onClick={onAction}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-sm border border-line px-2.5 text-label font-medium text-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </button>
    </div>
  )
}
