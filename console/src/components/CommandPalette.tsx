import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { t } from '../lib/i18n'

export interface PaletteItem {
  id: string
  label: string
  short: string
}

interface CommandPaletteProps {
  open: boolean
  showKeys: boolean
  items: PaletteItem[]
  onSelect: (id: string) => void
  onClose: () => void
}

/**
 * One palette for the whole console: Cmd/Ctrl+K opens it, typing filters the 38
 * routes, arrow keys move and Enter opens. `?` opens the same dialog on its
 * shortcut list, so a user never has to remember both.
 */
export function CommandPalette({ open, showKeys, items, onSelect, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return items
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(needle) || item.short.toLowerCase().includes(needle),
    )
  }, [items, query])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open, showKeys])

  useEffect(() => {
    setActive((current) => (current >= matches.length ? 0 : current))
  }, [matches.length])

  if (!open) return null

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (showKeys) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((current) => (current + 1) % Math.max(matches.length, 1))
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((current) => (current - 1 + matches.length) % Math.max(matches.length, 1))
    }
    if (event.key === 'Enter' && matches[active]) {
      event.preventDefault()
      onSelect(matches[active]!.id)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-void/70 p-4 pt-[12vh]"
      onKeyDown={onKeyDown}
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={showKeys ? t('palette.keysTitle') : t('palette.title')}
        className="w-full max-w-lg overflow-hidden rounded-lg border-2 border-ph-faint bg-surface shadow-glow"
        onClick={(event) => event.stopPropagation()}
      >
        {showKeys ? (
          <div className="p-4">
            <h2 className="text-h2 font-medium text-ink">{t('palette.keysTitle')}</h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
              <dt><kbd className="rounded border border-line px-1 text-micro">Cmd/Ctrl + K</kbd></dt>
              <dd>{t('palette.keyPalette')}</dd>
              <dt><kbd className="rounded border border-line px-1 text-micro">?</kbd></dt>
              <dd>{t('palette.keyHelp')}</dd>
              <dt><kbd className="rounded border border-line px-1 text-micro">g</kbd></dt>
              <dd>{t('palette.keyGo')}</dd>
              <dt><kbd className="rounded border border-line px-1 text-micro">Esc</kbd></dt>
              <dd>{t('palette.keyClose')}</dd>
            </dl>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 h-7 rounded-sm border border-line px-3 text-label font-medium text-ink hover:border-accent"
            >
              {t('palette.close')}
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-line px-3 py-2">
              <Search className="h-4 w-4 shrink-0 text-muted-ink" aria-hidden="true" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('palette.placeholder')}
                aria-label={t('palette.placeholder')}
                className="h-7 w-full bg-transparent text-body text-ink outline-none placeholder:text-muted-ink"
              />
              <kbd className="shrink-0 rounded border border-line px-1 text-micro">Esc</kbd>
            </div>
            <ul className="max-h-[50vh] overflow-y-auto py-1" role="listbox" aria-label={t('palette.title')}>
              {matches.map((item, index) => (
                <li key={item.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === active}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => onSelect(item.id)}
                    className={`flex h-[30px] w-full items-center justify-between gap-3 px-3 text-left text-body ${
                      index === active ? 'bg-ph text-ph-ink [text-shadow:none]' : 'text-ink hover:bg-ph/15'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="shrink-0 text-micro opacity-70">{item.short}</span>
                  </button>
                </li>
              ))}
              {matches.length === 0 && (
                <li className="px-3 py-2 text-body text-muted-ink">{t('palette.noMatch')}</li>
              )}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
