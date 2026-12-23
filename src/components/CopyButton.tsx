import { Check, Copy } from './icons-extra'
import { useEffect, useRef, useState } from 'react'

import { useI18n } from '../i18n'
import { cx } from '../lib/cx'

/** Copies a block of text and says so for a moment. Silent when the browser says no. */
export function CopyButton({ text, label, ariaLabel, className }: { text: string; label?: string; ariaLabel?: string; className?: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return
    }
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1600)
  }

  const visible = copied ? t.ui.copied : (label ?? t.ui.copy)

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={ariaLabel ? `${visible} — ${ariaLabel}` : undefined}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-[8px] bg-page px-2 py-1 t-mono text-muted ring-1 ring-inset ring-line-strong transition-colors hover:bg-page hover:text-fg active:scale-[0.98]',
        className,
      )}
    >
      {copied ? <Check aria-hidden className="size-3.5 text-brand-text" /> : <Copy aria-hidden className="size-3.5" />}
      <span aria-live="polite" aria-atomic="true">{visible}</span>
    </button>
  )
}
