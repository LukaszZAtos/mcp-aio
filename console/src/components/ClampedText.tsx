import { useState } from 'react'

import { t } from '../lib/i18n'

interface ClampedTextProps {
  children: React.ReactNode
  /** Lines shown before the toggle. An observation or a recommendation uses 3. */
  lines?: 2 | 3
  className?: string
}

/**
 * Long operator copy stays at three lines and offers "show more" instead of
 * pushing the next card off the screen. The toggle is a plain button, so it is
 * reachable by Tab and it says its state out loud.
 */
export function ClampedText({ children, lines = 3, className = '' }: ClampedTextProps) {
  const [open, setOpen] = useState(false)
  return (
    <span className={className}>
      <span className={open ? 'block' : lines === 2 ? 'line-clamp-2' : 'line-clamp-3'}>{children}</span>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="mt-1 text-micro font-medium text-accent underline-offset-2 hover:underline"
      >
        {open ? t('ui.showLess') : t('ui.showMore')}
      </button>
    </span>
  )
}
