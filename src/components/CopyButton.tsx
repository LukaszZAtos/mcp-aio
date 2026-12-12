import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { cx } from '../lib/cx'

/** Copies a block of text and says so for a moment. Silent when the browser says no. */
export function CopyButton({ text, label = 'Copy', className }: { text: string; label?: string; className?: string }) {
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

  return (
    <button
      type="button"
      onClick={copy}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-[8px] bg-white/6 px-2 py-1 font-mono text-[11.5px] text-[#a9bab6] ring-1 ring-inset ring-white/10 transition-colors hover:bg-white/10 hover:text-fg active:scale-[0.98]',
        className,
      )}
    >
      {copied ? <Check aria-hidden className="size-3.5 text-brand-text" /> : <Copy aria-hidden className="size-3.5" />}
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </button>
  )
}
