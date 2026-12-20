import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { __t, t, tr } from '../lib/i18n'
import {
  buildPaletteResults,
  type PaletteCall,
  type PaletteGroup,
  type PaletteOption,
  type PaletteRoute,
  type PaletteSetting,
  type PaletteSource,
  type PaletteTool,
} from '../lib/palette-search'
import { formatTimestamp } from '../lib/api'

interface CommandPaletteProps {
  open: boolean
  showKeys: boolean
  routes: PaletteRoute[]
  tools: PaletteTool[]
  calls: PaletteCall[]
  settings?: PaletteSetting[]
  recent?: string[]
  toolsLoading?: boolean
  callsLoading?: boolean
  toolsError?: boolean
  callsError?: boolean
  onSelect: (option: PaletteOption) => void
  onClose: () => void
}

const GROUP_LABEL_KEYS: Record<PaletteSource, string> = {
  recent: 'palette.group.recent',
  routes: 'palette.group.routes',
  tools: 'palette.group.tools',
  profiles: 'palette.group.profiles',
  groups: 'palette.group.groups',
  settings: 'palette.group.settings',
  calls: 'palette.group.calls',
}

function destinationLabel(option: PaletteOption): string {
  if (option.kind === 'tool') return tr('palette.leads.tool', { name: option.id })
  if (option.kind === 'profile') return tr('palette.leads.profile', { name: option.id })
  if (option.kind === 'group') return tr('palette.leads.group', { name: option.id })
  if (option.kind === 'setting') return tr('palette.leads.setting', { name: option.label })
  if (option.kind === 'call') return tr('palette.leads.call', { name: option.label })
  return tr('palette.leads.route', { name: option.label })
}

function groupLabel(source: PaletteSource): string {
  return tr(GROUP_LABEL_KEYS[source])
}

/**
 * One palette for the whole console: Cmd/Ctrl+K opens it, typing filters the
 * routes, the real tool registry and recent audit calls, arrow keys move and
 * Enter opens. No hits names the query and offers the two nearest routes. `?`
 * opens the same dialog on its shortcut list, so a user never has to remember
 * both.
 */
export function CommandPalette({
  open,
  showKeys,
  routes,
  tools,
  calls,
  settings,
  recent,
  toolsLoading = false,
  callsLoading = false,
  toolsError = false,
  callsError = false,
  onSelect,
  onClose,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)

  const result = useMemo(
    () => buildPaletteResults({ routes, tools, calls, settings, recent }, query),
    [routes, tools, calls, settings, recent, query],
  )
  const loading = toolsLoading || callsLoading
  const trimmedQuery = query.trim()
  const showNoResults = trimmedQuery.length > 0 && result.totalMatches === 0 && !loading
  const navOptions = showNoResults ? result.suggestions : result.options
  const activeOption = navOptions[active] ?? null
  const activeId = activeOption ? `palette-option-${activeOption.key}` : undefined

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setQuery('')
    setActive(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => {
      window.clearTimeout(timer)
      if (previous && previous.isConnected) previous.focus()
    }
  }, [open, showKeys])

  useEffect(() => {
    setActive(0)
  }, [query])

  useEffect(() => {
    setActive((current) => (current >= navOptions.length ? 0 : current))
  }, [navOptions.length])

  useEffect(() => {
    if (!open || !activeId) return
    const node = document.getElementById(activeId)
    node?.scrollIntoView?.({ block: 'nearest' })
  }, [open, activeId])

  if (!open) return null

  function choose(option: PaletteOption) {
    onSelect(option)
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key === 'Tab') {
      const focusable = dialogRef.current
        ? Array.from(
            dialogRef.current.querySelectorAll<HTMLElement>(
              'input:not([disabled]),button:not([disabled]),[href],[tabindex]:not([tabindex="-1"])',
            ),
          ).filter((node) => node.offsetParent !== null || node === inputRef.current)
        : []
      if (focusable.length > 0) {
        const first = focusable[0]!
        const last = focusable[focusable.length - 1]!
        const current = document.activeElement
        if (event.shiftKey && (current === first || !dialogRef.current?.contains(current))) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (current === last || !dialogRef.current?.contains(current))) {
          event.preventDefault()
          first.focus()
        }
      }
      return
    }
    if (showKeys) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((current) => (current + 1) % Math.max(navOptions.length, 1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((current) => (current - 1 + navOptions.length) % Math.max(navOptions.length, 1))
      return
    }
    if (event.key === 'Enter' && activeOption) {
      event.preventDefault()
      choose(activeOption)
    }
  }

  function renderOption(option: PaletteOption, index: number) {
    const isActive = index === active
    const profilesText =
      option.kind === 'tool'
        ? tr('palette.profiles', { profiles: (option.profiles ?? []).join(', ') || '—' })
        : ''
    const detail =
      option.kind === 'call' && option.ts ? formatTimestamp(option.ts) : option.detail
    const countText =
      typeof option.count === 'number' && (option.kind === 'profile' || option.kind === 'group')
        ? tr('palette.toolCount', { count: option.count })
        : ''
    const destination = destinationLabel(option)
    const secondaryClass = isActive ? 'text-ph-ink' : 'text-muted-ink'
    return (
      <button
        key={option.key}
        id={`palette-option-${option.key}`}
        type="button"
        role="option"
        aria-selected={isActive}
        tabIndex={-1}
        onMouseEnter={() => setActive(index)}
        onClick={() => choose(option)}
        className={`flex min-h-8 w-full items-center justify-between gap-3 px-3 py-1 text-left text-body focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ph ${
          isActive ? 'bg-ph text-ph-ink [text-shadow:none]' : 'text-ink hover:bg-ph/15'
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className={`block truncate ${option.kind === 'tool' ? 'font-mono text-micro' : ''}`}>
            {option.label}
          </span>
          {option.kind === 'tool' && (
            <span className={`block truncate text-micro ${secondaryClass}`}>
              {option.group} · {profilesText}
            </span>
          )}
          {(option.kind === 'profile' || option.kind === 'group') && countText && (
            <span className={`block truncate text-micro ${secondaryClass}`}>{countText}</span>
          )}
          {option.kind === 'setting' && option.detail && (
            <span className={`block truncate text-micro ${secondaryClass}`}>{option.detail}</span>
          )}
        </span>
        <span className={`flex min-w-0 max-w-[48%] shrink-0 flex-col items-end text-right text-micro ${secondaryClass}`}>
          {option.kind !== 'tool' && option.kind !== 'profile' && option.kind !== 'group' && detail && (
            <span className="block max-w-full truncate">{detail}</span>
          )}
          <span className="block max-w-full truncate" title={destination}>
            {destination}
          </span>
        </span>
      </button>
    )
  }

  function renderGroup(group: PaletteGroup, offset: number) {
    const label = groupLabel(group.source)
    const headingId = `palette-group-${group.source}`
    const hidden = group.total - group.options.length
    return (
      <div
        key={group.source}
        role="group"
        aria-labelledby={headingId}
        aria-label={tr('palette.sourceLabel', { source: label })}
      >
        <div
          id={headingId}
          className="flex items-center justify-between px-3 pb-0.5 pt-1.5 text-micro uppercase tracking-wide text-ph"
        >
          <span>{label}</span>
          <span className="text-muted-ink">{group.total}</span>
        </div>
        {group.options.map((option, index) => renderOption(option, offset + index))}
        {hidden > 0 && (
          <p className="px-3 py-1 text-micro text-muted-ink">
            {tr('palette.more', { count: hidden })}
          </p>
        )}
      </div>
    )
  }

  const suggestionsLabel = tr('palette.suggestions')
  const noResultsText = tr('palette.noResults', { query: trimmedQuery })
  let offset = 0

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-void/70 p-2 pt-[8vh] sm:p-4 sm:pt-[12vh]"
      onKeyDown={onKeyDown}
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="palette-dialog-title"
        className="flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border-2 border-ph-faint bg-surface shadow-glow"
        onClick={(event) => event.stopPropagation()}
      >
        {showKeys ? (
          <div className="p-4">
            <h2 id="palette-dialog-title" className="text-h2 font-medium text-ink">
              {t('palette.keysTitle')}
            </h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
              <dt><kbd className="rounded border border-line px-1 text-micro">Cmd/Ctrl + K</kbd></dt>
              <dd>{t('palette.keyPalette')}</dd>
              <dt><kbd className="rounded border border-line px-1 text-micro">?</kbd></dt>
              <dd>{t('palette.keyHelp')}</dd>
              <dt><kbd className="rounded border border-line px-1 text-micro">g</kbd></dt>
              <dd>{t('palette.keyGo')}</dd>
              <dt><kbd className="rounded border border-line px-1 text-micro">{__t('esc-k7z1pa')}</kbd></dt>
              <dd>{t('palette.keyClose')}</dd>
            </dl>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 min-h-8 rounded-sm border border-line px-3 text-label font-medium text-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
            >
              {t('palette.close')}
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-line px-3 py-2 focus-within:ring-2 focus-within:ring-ph">
              <Search className="h-4 w-4 shrink-0 text-muted-ink" aria-hidden="true" />
              <h2 id="palette-dialog-title" className="sr-only">
                {tr('palette.dialogTitle')}
              </h2>
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tr('palette.searchPlaceholder')}
                role="combobox"
                aria-expanded="true"
                aria-controls="palette-listbox"
                aria-autocomplete="list"
                aria-activedescendant={activeId}
                aria-label={tr('palette.dialogTitle')}
                className="h-8 w-full bg-transparent text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph placeholder:text-muted-ink"
              />
              <kbd className="shrink-0 rounded border border-line px-1 text-micro">{__t('esc-k7z1pa')}</kbd>
            </div>
            <p className="border-b border-line px-3 py-1 text-micro text-muted-ink">
              {tr('palette.keyboardHint')}
            </p>
            <div
              id="palette-listbox"
              role="listbox"
              aria-label={tr('palette.dialogTitle')}
              className="min-h-[60px] overflow-y-auto py-1"
            >
              {showNoResults ? (
                <>
                  <div className="px-3 py-2">
                    <p className="text-body text-ink">{noResultsText}</p>
                    <p className="mt-1 text-micro text-muted-ink">{suggestionsLabel}</p>
                  </div>
                  <div
                    role="group"
                    aria-labelledby="palette-group-suggestions"
                    aria-label={tr('palette.sourceLabel', { source: groupLabel('routes') })}
                  >
                    <div
                      id="palette-group-suggestions"
                      className="px-3 pb-0.5 pt-1.5 text-micro uppercase tracking-wide text-ph"
                    >
                      {groupLabel('routes')}
                    </div>
                    {result.suggestions.map((option, index) => renderOption(option, index))}
                  </div>
                  {toolsError && tools.length === 0 && (
                    <p className="px-3 py-1 text-micro text-muted-ink">
                      {tr('palette.toolsUnavailable')}
                    </p>
                  )}
                  {callsError && calls.length === 0 && (
                    <p className="px-3 py-1 text-micro text-muted-ink">
                      {tr('palette.callsUnavailable')}
                    </p>
                  )}
                </>
              ) : (
                <>
                  {result.groups.map((group) => {
                    const rendered = renderGroup(group, offset)
                    offset += group.options.length
                    return rendered
                  })}
                  {trimmedQuery.length === 0 && toolsLoading && (
                    <p className="px-3 py-2 text-body text-muted-ink">{tr('palette.loadingTools')}</p>
                  )}
                  {trimmedQuery.length === 0 && !toolsLoading && toolsError && tools.length === 0 && (
                    <p className="px-3 py-2 text-body text-muted-ink">{tr('palette.toolsUnavailable')}</p>
                  )}
                  {trimmedQuery.length === 0 && callsLoading && (
                    <p className="px-3 py-2 text-body text-muted-ink">{tr('palette.loadingCalls')}</p>
                  )}
                  {trimmedQuery.length === 0 && !callsLoading && callsError && calls.length === 0 && (
                    <p className="px-3 py-2 text-body text-muted-ink">{tr('palette.callsUnavailable')}</p>
                  )}
                  {trimmedQuery.length > 0 && loading && (
                    <p className="px-3 py-2 text-body text-muted-ink">
                      {toolsLoading ? tr('palette.loadingTools') : tr('palette.loadingCalls')}
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="sr-only" role="status" aria-live="polite">
              {showNoResults
                ? noResultsText
                : tr('palette.resultsCount', { count: result.totalMatches })}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
