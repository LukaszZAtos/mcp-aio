import {
  ArrowRight,
  Bot,
  Check,
  Copy,
  Database,
  Eye,
  MessageSquareText,
  Network,
  RefreshCw,
  Search,
  Server,
  Wrench,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, copyTextSafe } from '../lib/api'
import type {
  GlobalSearchCategory,
  GlobalSearchCategoryCounts,
  GlobalSearchEntityCategory,
  GlobalSearchResponse,
  GlobalSearchResultItem,
  NavSection,
} from '../types'

interface GlobalMcpSearchBarProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

interface ResourcePreviewState {
  uri: string
  loading: boolean
  error: string | null
  mimeType: string | null
  text: string | null
  truncated: boolean
}

const CATEGORY_TABS: Array<{ id: GlobalSearchCategory; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'agents', label: 'Agenci' },
  { id: 'swarms', label: 'Roje' },
  { id: 'mcp_resources', label: 'Zasoby MCP' },
  { id: 'mcp_tools', label: 'Narzędzia MCP' },
  { id: 'mcp_servers', label: 'Serwery MCP' },
  { id: 'mcp_prompts', label: 'Prompty MCP' },
]

const EMPTY_COUNTS: GlobalSearchCategoryCounts = {
  all: 0,
  agents: 0,
  swarms: 0,
  mcp_resources: 0,
  mcp_tools: 0,
  mcp_servers: 0,
  mcp_prompts: 0,
}

const MAX_PREVIEW_CHARS = 6000

function categoryLabel(category: GlobalSearchEntityCategory): string {
  switch (category) {
    case 'agents':
      return 'Agent'
    case 'swarms':
      return 'Rój agentów'
    case 'mcp_resources':
      return 'Zasób MCP'
    case 'mcp_tools':
      return 'Narzędzie MCP'
    case 'mcp_servers':
      return 'Serwer MCP'
    case 'mcp_prompts':
      return 'Prompt MCP'
  }
}

function targetSectionLabel(section: NavSection): string {
  switch (section) {
    case 'agent-command-hub':
      return 'Centrum Agentów i Rojów'
    case 'mcp-catalog':
      return 'Katalog i Mostek MCP'
    case 'mcp-fleet':
      return 'Flota Serwerów MCP'
    case 'mcp-protocol-lab':
      return 'Laboratorium MCP 2026'
    case 'collaboration':
      return 'Współpraca Agentów'
    default:
      return section
  }
}

function statusToneTextClass(tone: GlobalSearchResultItem['statusTone']): string {
  switch (tone) {
    case 'nominal':
      return 'text-emerald-700 dark:text-emerald-400'
    case 'active':
      return 'text-blue-700 dark:text-blue-400'
    case 'warning':
      return 'text-amber-700 dark:text-amber-400'
    case 'error':
      return 'text-red-700 dark:text-red-400'
    default:
      return 'text-slate-600 dark:text-slate-400'
  }
}

function CategoryIcon({ category }: { category: GlobalSearchEntityCategory }) {
  const cls = 'w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0'
  switch (category) {
    case 'agents':
      return <Bot className={cls} />
    case 'swarms':
      return <Network className={cls} />
    case 'mcp_resources':
      return <Database className={cls} />
    case 'mcp_tools':
      return <Wrench className={cls} />
    case 'mcp_servers':
      return <Server className={cls} />
    case 'mcp_prompts':
      return <MessageSquareText className={cls} />
  }
}

function scoreClientItem(item: GlobalSearchResultItem, normalizedQuery: string, tokens: string[]): number {
  if (!normalizedQuery) return item.score
  const titleLower = item.title.toLowerCase()
  const idLower = item.identifier.toLowerCase()
  const subtitleLower = item.subtitle.toLowerCase()
  const descLower = item.description.toLowerCase()
  const statusLower = item.statusLabel.toLowerCase()
  const tagsLower = item.tags.map((t) => t.toLowerCase())

  for (const token of tokens) {
    const hit =
      titleLower.includes(token) ||
      idLower.includes(token) ||
      subtitleLower.includes(token) ||
      descLower.includes(token) ||
      statusLower.includes(token) ||
      tagsLower.some((t) => t.includes(token))
    if (!hit) return -1
  }

  let score = 10
  if (titleLower === normalizedQuery || idLower === normalizedQuery) score += 1000
  else if (titleLower.startsWith(normalizedQuery) || idLower.startsWith(normalizedQuery)) score += 520
  else if (titleLower.includes(normalizedQuery)) score += 310
  else if (idLower.includes(normalizedQuery)) score += 280
  if (subtitleLower.includes(normalizedQuery)) score += 130
  if (descLower.includes(normalizedQuery)) score += 75
  return score
}

export function GlobalMcpSearchBar({ refreshSignal, onNavigate }: GlobalMcpSearchBarProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<GlobalSearchCategory>('all')
  const [activeIndex, setActiveIndex] = useState(0)

  const [cachedCatalog, setCachedCatalog] = useState<GlobalSearchResultItem[]>([])
  const [serverResponse, setServerResponse] = useState<GlobalSearchResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copiedIdentifier, setCopiedIdentifier] = useState<string | null>(null)
  const [resourcePreview, setResourcePreview] = useState<ResourcePreviewState | null>(null)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const requestSeqRef = useRef(0)

  const fetchSearch = useCallback(
    async (searchQuery: string, searchCategory: GlobalSearchCategory, populateBaseCache: boolean, signal?: AbortSignal) => {
      const seq = ++requestSeqRef.current
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (searchQuery.trim().length > 0) {
          params.set('q', searchQuery.trim())
        }
        params.set('category', searchCategory)
        params.set('limit', populateBaseCache ? '100' : '48')

        const res = await apiRequest<GlobalSearchResponse>(`/api/global-search?${params.toString()}`, {
          signal,
        })
        if (signal?.aborted || seq !== requestSeqRef.current) return
        setServerResponse(res)
        if (populateBaseCache && !searchQuery.trim() && searchCategory === 'all') {
          setCachedCatalog(res.items)
        }
        setError(null)
      } catch (err) {
        if (signal?.aborted) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (seq !== requestSeqRef.current) return
        setError(err instanceof Error ? err.message : 'Nie udało się pobrać wyników wyszukiwania globalnego.')
      } finally {
        if (!signal?.aborted && seq === requestSeqRef.current) {
          setLoading(false)
        }
      }
    },
    [],
  )

  // Warm / refresh base snapshot when panel is opened or SSE refreshSignal changes while open
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const trimmed = query.trim()
    const delayMs = trimmed.length > 0 ? 90 : 0
    const timer = setTimeout(() => {
      void fetchSearch(trimmed, category, trimmed.length === 0 && category === 'all', controller.signal)
    }, delayMs)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, query, category, refreshSignal, fetchSearch])

  // Global keyboard shortcut: Ctrl+K / Cmd+K or '/' (when not typing in an input/textarea)
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      const isCmdOrCtrlK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k'
      if (isCmdOrCtrlK) {
        event.preventDefault()
        setOpen(true)
        requestAnimationFrame(() => {
          inputRef.current?.focus()
          inputRef.current?.select()
        })
        return
      }

      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target as HTMLElement | null
        const tag = target?.tagName?.toLowerCase()
        const isEditable =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          Boolean(target?.isContentEditable)
        if (!isEditable) {
          event.preventDefault()
          setOpen(true)
          requestAnimationFrame(() => {
            inputRef.current?.focus()
          })
        }
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [])

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [open])

  // Instant client-side filtering while live server query is in-flight
  const { displayedItems, displayedCounts } = useMemo(() => {
    const trimmed = query.trim()
    const normalized = trimmed.toLowerCase()
    const serverMatchesCurrent =
      serverResponse !== null &&
      serverResponse.query.toLowerCase() === normalized &&
      serverResponse.category === category

    if (serverMatchesCurrent && serverResponse) {
      return {
        displayedItems: serverResponse.items,
        displayedCounts: serverResponse.counts,
      }
    }

    const sourcePool = cachedCatalog.length > 0 ? cachedCatalog : (serverResponse?.items ?? [])
    if (sourcePool.length === 0) {
      return {
        displayedItems: [],
        displayedCounts: serverResponse?.counts ?? EMPTY_COUNTS,
      }
    }

    const tokens = normalized.length > 0 ? normalized.split(/\s+/).filter(Boolean) : []
    const localCounts: GlobalSearchCategoryCounts = { ...EMPTY_COUNTS }
    const filtered: GlobalSearchResultItem[] = []

    for (const item of sourcePool) {
      const score = scoreClientItem(item, normalized, tokens)
      if (score < 0) continue
      localCounts.all += 1
      localCounts[item.category] += 1
      if (category === 'all' || item.category === category) {
        filtered.push({ ...item, score })
      }
    }

    filtered.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.title.localeCompare(b.title, 'pl')))

    return {
      displayedItems: filtered.slice(0, 48),
      displayedCounts: localCounts,
    }
  }, [query, category, serverResponse, cachedCatalog])

  const boundedActiveIndex =
    displayedItems.length === 0 ? 0 : Math.min(activeIndex, displayedItems.length - 1)
  const activeItem = displayedItems[boundedActiveIndex] ?? null

  const handleSelectItem = useCallback(
    (item: GlobalSearchResultItem) => {
      onNavigate(item.targetSection, item.targetEntityId)
      setOpen(false)
    },
    [onNavigate],
  )

  const handleLoadResourcePreview = useCallback(async (uri: string) => {
    setResourcePreview({
      uri,
      loading: true,
      error: null,
      mimeType: null,
      text: null,
      truncated: false,
    })
    try {
      const res = await apiRequest<{
        uri: string
        contents: Array<{ uri: string; mimeType?: string; text?: string }>
      }>('/api/mcp/resources/read', {
        method: 'POST',
        body: { uri },
      })
      const first = res.contents?.[0]
      const rawText = typeof first?.text === 'string' ? first.text : JSON.stringify(res.contents ?? [], null, 2)
      const truncated = rawText.length > MAX_PREVIEW_CHARS
      setResourcePreview({
        uri,
        loading: false,
        error: null,
        mimeType: first?.mimeType ?? 'text/plain',
        text: truncated ? `${rawText.slice(0, MAX_PREVIEW_CHARS)}\n… [ucięto podgląd powyżej ${MAX_PREVIEW_CHARS} znaków]` : rawText,
        truncated,
      })
    } catch (err) {
      setResourcePreview({
        uri,
        loading: false,
        error: err instanceof Error ? err.message : 'Nie udało się odczytać zasobu MCP.',
        mimeType: null,
        text: null,
        truncated: false,
      })
    }
  }, [])

  const handleCopyIdentifier = async (identifier: string) => {
    const ok = await copyTextSafe(identifier)
    if (ok) {
      setCopiedIdentifier(identifier)
      setTimeout(() => {
        setCopiedIdentifier((prev) => (prev === identifier ? null : prev))
      }, 1600)
    }
  }

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      inputRef.current?.blur()
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      if (displayedItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % displayedItems.length)
      }
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      if (displayedItems.length > 0) {
        setActiveIndex((prev) => (prev - 1 + displayedItems.length) % displayedItems.length)
      }
      return
    }
    if (event.key === 'Enter' && open && activeItem) {
      event.preventDefault()
      handleSelectItem(activeItem)
    }
  }

  return (
    <div ref={containerRef} className="relative flex-1 max-w-md min-w-[180px]">
      <div className="relative flex items-center">
        <Search
          className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls="global-mcp-search-listbox"
          aria-activedescendant={open && activeItem ? `global-search-opt-${activeItem.id}` : undefined}
          aria-label="Globalna wyszukiwarka agentów i zasobów MCP"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setActiveIndex(0)
            if (!open) setOpen(true)
          }}
          onKeyDown={handleInputKeyDown}
          placeholder="Szukaj agentów, rojów, zasobów i narzędzi MCP…"
          className="w-full h-9 pl-8 pr-16 rounded-md text-xs bg-slate-50 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
        />
        <div className="absolute right-2 flex items-center gap-1">
          {query.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setActiveIndex(0)
                inputRef.current?.focus()
              }}
              aria-label="Wyczyść zapytanie wyszukiwania"
              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded whitespace-nowrap shrink-0">
              Ctrl+K
            </kbd>
          )}
        </div>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Wyniki globalnego wyszukiwania agentów i zasobów MCP"
          className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-14 sm:top-11 sm:w-[760px] lg:w-[860px] max-w-[calc(100vw-1.5rem)] z-50 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        >
          {/* Category Filter Bar + Status */}
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 flex items-center justify-between gap-2 overflow-x-auto">
            <div className="flex items-center gap-1" role="tablist" aria-label="Kategorie wyszukiwania">
              {CATEGORY_TABS.map((tab) => {
                const isActive = category === tab.id
                const count = displayedCounts[tab.id] ?? 0
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setCategory(tab.id)
                      setActiveIndex(0)
                      inputRef.current?.focus()
                    }}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`ml-1.5 font-mono tabular-nums text-[11px] ${
                        isActive ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={() => void fetchSearch(query.trim(), category, query.trim().length === 0 && category === 'all')}
              title="Odśwież indeks wyszukiwania"
              aria-label="Odśwież wyniki wyszukiwania"
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-500' : ''}`} />
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="px-4 py-2.5 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900/60 flex items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void fetchSearch(query.trim(), category, true)}
                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ponów
              </button>
            </div>
          )}

          {/* Split Master-Detail Operational Flow */}
          <div className="grid grid-cols-1 md:grid-cols-12 min-h-[300px] max-h-[460px]">
            {/* Left List: Matched Agents & MCP Entities */}
            <div
              id="global-mcp-search-listbox"
              role="listbox"
              aria-label="Lista dopasowanych agentów i zasobów MCP"
              className="md:col-span-7 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 max-h-[460px]"
            >
              {loading && displayedItems.length === 0 ? (
                <div className="p-4 space-y-2.5" aria-live="polite">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Indeksowanie agentów, rojów i zasobów MCP na żywo…
                  </div>
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="h-12 rounded bg-slate-100 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-800"
                    />
                  ))}
                </div>
              ) : displayedItems.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    {query.trim().length > 0
                      ? `Brak wyników dla zapytania „${query.trim()}”`
                      : 'Brak zarejestrowanych obiektów w wybranej kategorii'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Spróbuj wyszukać po nazwie agenta, roli, adresie URI agentenv://, nazwie narzędzia lub ID serwera MCP.
                  </p>
                  {(query.trim().length > 0 || category !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('')
                        setCategory('all')
                        setActiveIndex(0)
                        inputRef.current?.focus()
                      }}
                      className="mt-1 inline-flex items-center px-3 py-1.5 rounded text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Wyczyść filtry
                    </button>
                  )}
                </div>
              ) : (
                displayedItems.map((item, index) => {
                  const isSelected = index === boundedActiveIndex
                  return (
                    <div
                      key={item.id}
                      id={`global-search-opt-${item.id}`}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => handleSelectItem(item)}
                      className={`px-3.5 py-2.5 cursor-pointer transition-colors flex items-start justify-between gap-3 ${
                        isSelected
                          ? 'bg-blue-50/90 dark:bg-blue-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <CategoryIcon category={item.category} />
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {item.title}
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500" aria-hidden="true">
                            ·
                          </span>
                          <span className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${statusToneTextClass(item.statusTone)}`}>
                            {item.statusLabel}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          <span className="font-mono truncate">{item.identifier}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{item.subtitle}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-0.5">
                        {item.metricText && (
                          <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {item.metricText}
                          </span>
                        )}
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* Right Detail & Live MCP Resource Evidence Pane */}
            <div className="md:col-span-5 p-4 bg-slate-50/60 dark:bg-slate-900/40 overflow-y-auto max-h-[460px] flex flex-col justify-between gap-3">
              {activeItem ? (
                <>
                  <div className="space-y-3 min-w-0">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{categoryLabel(activeItem.category)}</span>
                        <span aria-hidden="true">·</span>
                        <span className={statusToneTextClass(activeItem.statusTone)}>{activeItem.statusLabel}</span>
                      </div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                        {activeItem.title}
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                        {activeItem.description}
                      </p>
                    </div>

                    {/* Full Un-truncated Technical Identifier */}
                    <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Identyfikator / URI
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyIdentifier(activeItem.identifier)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedIdentifier === activeItem.identifier ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Skopiowano</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Kopiuj</span>
                            </>
                          )}
                        </button>
                      </div>
                      <div className="text-xs font-mono text-slate-800 dark:text-slate-200 break-all select-all">
                        {activeItem.identifier}
                      </div>
                    </div>

                    <div className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <div>
                        <span className="text-slate-500">Kontekst: </span>
                        <span>{activeItem.subtitle}</span>
                      </div>
                      {activeItem.metricText && (
                        <div>
                          <span className="text-slate-500">Telemetria: </span>
                          <span className="font-mono tabular-nums">{activeItem.metricText}</span>
                        </div>
                      )}
                      {activeItem.tags.length > 0 && (
                        <div>
                          <span className="text-slate-500">Atrybuty: </span>
                          <span className="font-mono text-[11px]">{activeItem.tags.join(' · ')}</span>
                        </div>
                      )}
                      <div>
                        <span className="text-slate-500">Widok docelowy: </span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {targetSectionLabel(activeItem.targetSection)}
                        </span>
                      </div>
                    </div>

                    {/* Inline Live MCP Resource Inspection */}
                    {activeItem.resourceUri && (
                      <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            Podgląd zasobu MCP na żywo
                          </span>
                          <button
                            type="button"
                            disabled={resourcePreview?.loading && resourcePreview.uri === activeItem.resourceUri}
                            onClick={() => void handleLoadResourcePreview(activeItem.resourceUri!)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>
                              {resourcePreview?.uri === activeItem.resourceUri && resourcePreview.text
                                ? 'Odśwież treść'
                                : 'Podgląd treści'}
                            </span>
                          </button>
                        </div>

                        {resourcePreview && resourcePreview.uri === activeItem.resourceUri && (
                          <div className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2.5">
                            {resourcePreview.loading ? (
                              <div className="text-xs text-slate-500">Odczytywanie zasobu {resourcePreview.uri}…</div>
                            ) : resourcePreview.error ? (
                              <div className="text-xs text-red-600 dark:text-red-400">{resourcePreview.error}</div>
                            ) : (
                              <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words max-h-36 overflow-y-auto select-text">
                                {resourcePreview.text}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectItem(activeItem)}
                      className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Otwórz w widoku</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Wybierz agenta, rój lub zasób MCP z listy, aby wyświetlić pełny identyfikator, telemetrię i przejść do widoku operacyjnego.
                </div>
              )}
            </div>
          </div>

          {/* Footer Keyboard Hints & Live Latency Telemetry */}
          <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-3 flex-wrap">
              <span>↑↓ wybór pozycji</span>
              <span aria-hidden="true">·</span>
              <span>Enter otwórz</span>
              <span aria-hidden="true">·</span>
              <span>Esc zamknij</span>
            </div>
            <div className="font-mono tabular-nums whitespace-nowrap shrink-0">
              {serverResponse
                ? `${displayedCounts.all} z ${serverResponse.totalCatalogSize} obiektów · ${serverResponse.latencyMs} ms`
                : `${displayedCounts.all} obiektów`}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
