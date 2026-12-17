import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Filter,
  HelpCircle,
  Highlighter,
  History,
  MessageSquareText,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Split,
  Tag,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  InteractionExecutionTimeWidget,
  formatDurationMs,
} from '../components/InteractionExecutionTimeWidget'
import { InteractionSavedQueriesBar } from '../components/InteractionSavedQueriesBar'
import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import {
  buildEntryHighlightableHaystack,
  countEntryPhraseHits,
  countPhraseOccurrencesInText,
  getPhraseColorSlot,
  renderMultiHighlightedText,
} from '../lib/interactionHighlight'
import type {
  AgentInteractionEntry,
  InteractionExecutionTimeBucket,
  InteractionLogKind,
  InteractionLogQueryResponse,
  InteractionLogSearchMode,
  InteractionLogSearchScope,
  InteractionLogSortBy,
  InteractionLogStatus,
  InteractionLogTagMode,
  InteractionLogTimeWindow,
  InteractionSpeakerRole,
  NavSection,
  SavedInteractionQuery,
  SavedInteractionQueryFilters,
} from '../types'

interface AgentInteractionLogViewProps {
  initialCollaborationId?: string | null
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

const KIND_LABELS: Record<InteractionLogKind, { label: string; colorClass: string }> = {
  task_partition: { label: 'Podział zadań', colorClass: 'text-blue-600 dark:text-blue-400' },
  reasoning: { label: 'Dialog / Rozumowanie', colorClass: 'text-slate-900 dark:text-slate-100' },
  handoff: { label: 'Handoff', colorClass: 'text-amber-700 dark:text-amber-400' },
  contract_publish: { label: 'Kontrakt API', colorClass: 'text-emerald-700 dark:text-emerald-400' },
  tool_call: { label: 'Wywołanie MCP', colorClass: 'text-indigo-700 dark:text-indigo-400' },
  tool_result: { label: 'Wynik narzędzia', colorClass: 'text-slate-600 dark:text-slate-300' },
  memory_share: { label: 'Pamięć współdzielona', colorClass: 'text-teal-700 dark:text-teal-400' },
  approval_wait: { label: 'Bramka zgód', colorClass: 'text-amber-700 dark:text-amber-300' },
  operator_note: { label: 'Dyrektywa operatora', colorClass: 'text-blue-700 dark:text-blue-300' },
  synthesis: { label: 'Synteza końcowa', colorClass: 'text-emerald-700 dark:text-emerald-300' },
  error: { label: 'Błąd / Bloker', colorClass: 'text-red-700 dark:text-red-400' },
}

const STATUS_META: Record<
  InteractionLogStatus,
  {
    label: string
    shortLabel: string
    textClass: string
    barClass: string
    activeBtnClass: string
  }
> = {
  completed: {
    label: 'Zakończone',
    shortLabel: 'Zakończone',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    barClass: 'fill-emerald-500 dark:fill-emerald-500',
    activeBtnClass:
      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200',
  },
  in_progress: {
    label: 'W toku',
    shortLabel: 'W toku',
    textClass: 'text-blue-700 dark:text-blue-400',
    barClass: 'fill-blue-500 dark:fill-blue-500',
    activeBtnClass:
      'bg-blue-50 dark:bg-blue-950/50 border-blue-400 dark:border-blue-700 text-blue-800 dark:text-blue-200',
  },
  pending_approval: {
    label: 'Oczekuje na zgodę',
    shortLabel: 'Zgoda',
    textClass: 'text-amber-700 dark:text-amber-300',
    barClass: 'fill-amber-500 dark:fill-amber-400',
    activeBtnClass:
      'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200',
  },
  warning: {
    label: 'Ostrzeżenie',
    shortLabel: 'Ostrzeżenie',
    textClass: 'text-orange-700 dark:text-orange-400',
    barClass: 'fill-orange-500 dark:fill-orange-400',
    activeBtnClass:
      'bg-orange-50 dark:bg-orange-950/50 border-orange-400 dark:border-orange-700 text-orange-800 dark:text-orange-200',
  },
  error: {
    label: 'Błąd / Bloker',
    shortLabel: 'Błąd',
    textClass: 'text-red-700 dark:text-red-400',
    barClass: 'fill-red-500 dark:fill-red-500',
    activeBtnClass:
      'bg-red-50 dark:bg-red-950/50 border-red-400 dark:border-red-700 text-red-800 dark:text-red-200',
  },
}

const SOURCE_LABELS: Record<AgentInteractionEntry['source'], string> = {
  collab_runner: 'Współpraca na żywo',
  orchestrator: 'Orkiestrator',
  manual_mcp: 'MCP / Narzędzie',
  collab_backfill: 'Historia współpracy',
}

const SPEAKER_ROLE_LABELS: Record<InteractionSpeakerRole, string> = {
  alpha: 'Agent Alpha',
  beta: 'Agent Beta',
  operator: 'Operator',
  system: 'System',
  orchestrator_agent: 'Agent Orkiestratora',
}

const SEARCH_SYNTAX_EXAMPLES: Array<{ label: string; query: string }> = [
  { label: 'Błędy i blokery', query: 'status:error' },
  { label: 'Kontrakty bez draftów', query: 'tag:contract -draft' },
  { label: 'Pamięć współdzielona', query: 'tag:shared-memory' },
  { label: 'Wywołania memory_*', query: 'tool:memory' },
  { label: 'Rola Beta', query: 'role:beta' },
]

const SEARCH_SCOPE_OPTIONS: ReadonlyArray<{ id: InteractionLogSearchScope; label: string }> = [
  { id: 'all', label: 'Cały rekord' },
  { id: 'content_args', label: 'Treść i argumenty' },
  { id: 'agents_tools', label: 'Agenci i narzędzia' },
  { id: 'artifacts', label: 'Ścieżki i pamięć' },
]

const SEARCH_SCOPE_LABELS: Record<InteractionLogSearchScope, string> = {
  all: 'Cały rekord',
  content_args: 'Treść i argumenty',
  agents_tools: 'Agenci i narzędzia',
  artifacts: 'Ścieżki i pamięć',
}

const TIME_WINDOW_OPTIONS: ReadonlyArray<{ id: InteractionLogTimeWindow; label: string; ms: number }> = [
  { id: 'all', label: 'Wszystko', ms: 0 },
  { id: '1h', label: '1h', ms: 60 * 60 * 1000 },
  { id: '24h', label: '24h', ms: 24 * 60 * 60 * 1000 },
  { id: '7d', label: '7d', ms: 7 * 24 * 60 * 60 * 1000 },
]

function StatusIcon({ status, className = 'w-3.5 h-3.5 shrink-0' }: { status: InteractionLogStatus; className?: string }) {
  switch (status) {
    case 'completed':
      return <CheckCircle2 className={className} aria-hidden="true" />
    case 'in_progress':
      return <Clock className={className} aria-hidden="true" />
    case 'pending_approval':
      return <ShieldAlert className={className} aria-hidden="true" />
    case 'warning':
      return <AlertTriangle className={className} aria-hidden="true" />
    case 'error':
      return <AlertCircle className={className} aria-hidden="true" />
  }
}

export function AgentInteractionLogView({
  initialCollaborationId,
  refreshSignal,
  onNavigate,
}: AgentInteractionLogViewProps) {
  // Primary global filter, full-text search & mode state
  const [searchInput, setSearchInput] = useState<string>('')
  const [debouncedSearch, setDebouncedSearch] = useState<string>('')
  const [searchMode, setSearchMode] = useState<InteractionLogSearchMode>('all_terms')
  const [searchScope, setSearchScope] = useState<InteractionLogSearchScope>('all')
  const [timeWindow, setTimeWindow] = useState<InteractionLogTimeWindow>('all')
  const [sortBy, setSortBy] = useState<InteractionLogSortBy>('newest')
  const [showSyntaxHelp, setShowSyntaxHelp] = useState<boolean>(false)

  // Multi-phrase operator highlighting (non-filtering overlay)
  const [highlightPhrases, setHighlightPhrases] = useState<string[]>([])
  const [highlightInput, setHighlightInput] = useState<string>('')
  const [highlightEnabled, setHighlightEnabled] = useState<boolean>(true)

  // Persistent favorite / saved queries
  const [savedQueries, setSavedQueries] = useState<SavedInteractionQuery[]>([])
  const [savedQueriesLoading, setSavedQueriesLoading] = useState<boolean>(false)
  const [savedQueriesError, setSavedQueriesError] = useState<string | null>(null)
  const [activeSavedQueryId, setActiveSavedQueryId] = useState<string | null>(null)

  // Status & Tag facets
  const [selectedStatuses, setSelectedStatuses] = useState<InteractionLogStatus[]>([])
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [tagMode, setTagMode] = useState<InteractionLogTagMode>('all')
  const [tagFacetSearch, setTagFacetSearch] = useState<string>('')
  const [showAllTags, setShowAllTags] = useState<boolean>(false)

  // Advanced / context & AI operator filters
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(Boolean(initialCollaborationId))
  const [collaborationIdFilter, setCollaborationIdFilter] = useState<string>(initialCollaborationId ?? '')
  const [projectIdFilter, setProjectIdFilter] = useState<string>('')
  const [kindFilter, setKindFilter] = useState<string>('')
  const [sourceFilter, setSourceFilter] = useState<string>('')
  const [speakerFilter, setSpeakerFilter] = useState<string>('')
  const [speakerRoleFilter, setSpeakerRoleFilter] = useState<'' | InteractionSpeakerRole>('')
  const [toolFilter, setToolFilter] = useState<string>('')
  const [minDurationMs, setMinDurationMs] = useState<string>('')
  const [maxDurationMs, setMaxDurationMs] = useState<string>('')
  const [minTokens, setMinTokens] = useState<string>('')
  const [maxTokens, setMaxTokens] = useState<string>('')
  const [onlyWithTool, setOnlyWithTool] = useState<boolean>(false)
  const [onlyWithSharedMemory, setOnlyWithSharedMemory] = useState<boolean>(false)
  const [onlyWithPaths, setOnlyWithPaths] = useState<boolean>(false)
  const [onlyMeasuredDuration, setOnlyMeasuredDuration] = useState<boolean>(false)
  const [dateFrom, setDateFrom] = useState<string>('')
  const [dateTo, setDateTo] = useState<string>('')

  // Data, selection & tag editing
  const [data, setData] = useState<InteractionLogQueryResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const [newTagInput, setNewTagInput] = useState<string>('')
  const [savingTags, setSavingTags] = useState<boolean>(false)
  const [tagEditError, setTagEditError] = useState<string | null>(null)

  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (initialCollaborationId) {
      setCollaborationIdFilter(initialCollaborationId)
      setShowAdvancedFilters(true)
    }
  }, [initialCollaborationId])

  // Debounce full-text search input (220ms) while clearing immediately when emptied
  useEffect(() => {
    if (!searchInput.trim()) {
      setDebouncedSearch('')
      return
    }
    const handle = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
    }, 220)
    return () => window.clearTimeout(handle)
  }, [searchInput])

  // Keyboard shortcut '/' to focus full-text search input
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      if (ev.key === '/' && !isEditable && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const rangeValidationError = useMemo(() => {
    const parseNonNegInt = (val: string): number | null | 'invalid' => {
      const trimmed = val.trim()
      if (!trimmed) return null
      if (!/^\d+$/.test(trimmed)) return 'invalid'
      const n = Number(trimmed)
      return Number.isSafeInteger(n) && n >= 0 ? n : 'invalid'
    }

    const minDur = parseNonNegInt(minDurationMs)
    const maxDur = parseNonNegInt(maxDurationMs)
    if (minDur === 'invalid' || maxDur === 'invalid') {
      return 'Zakres czasu wykonania (ms) musi być nieujemną liczbą całkowitą.'
    }
    if (minDur !== null && maxDur !== null && minDur > maxDur) {
      return 'Minimalny czas wykonania (ms) nie może przekraczać maksymalnego.'
    }

    const minTok = parseNonNegInt(minTokens)
    const maxTok = parseNonNegInt(maxTokens)
    if (minTok === 'invalid' || maxTok === 'invalid') {
      return 'Zakres tokenów musi być nieujemną liczbą całkowitą.'
    }
    if (minTok !== null && maxTok !== null && minTok > maxTok) {
      return 'Minimalna liczba tokenów nie może przekraczać maksymalnej.'
    }
    return null
  }, [minDurationMs, maxDurationMs, minTokens, maxTokens])

  const loadLogs = useCallback(
    async (signal?: AbortSignal) => {
      if (rangeValidationError) {
        setLoading(false)
        return
      }
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (collaborationIdFilter.trim()) params.set('collaborationId', collaborationIdFilter.trim())
        if (projectIdFilter.trim()) params.set('projectId', projectIdFilter.trim())
        if (kindFilter.trim()) params.set('kind', kindFilter.trim())
        if (sourceFilter.trim()) params.set('source', sourceFilter.trim())
        if (speakerFilter.trim()) params.set('speaker', speakerFilter.trim())
        if (speakerRoleFilter) params.set('speakerRole', speakerRoleFilter)
        if (toolFilter.trim()) params.set('tool', toolFilter.trim())
        if (minDurationMs.trim()) params.set('minDurationMs', minDurationMs.trim())
        if (maxDurationMs.trim()) params.set('maxDurationMs', maxDurationMs.trim())
        if (minTokens.trim()) params.set('minTokens', minTokens.trim())
        if (maxTokens.trim()) params.set('maxTokens', maxTokens.trim())
        if (onlyWithTool) params.set('onlyWithTool', 'true')
        if (onlyWithSharedMemory) params.set('onlyWithSharedMemory', 'true')
        if (onlyWithPaths) params.set('onlyWithPaths', 'true')
        if (onlyMeasuredDuration) params.set('onlyMeasuredDuration', 'true')
        if (selectedStatuses.length > 0) params.set('statuses', selectedStatuses.join(','))
        if (selectedTags.length > 0) {
          params.set('tags', selectedTags.join(','))
          params.set('tagMode', tagMode)
        }
        if (debouncedSearch) {
          params.set('q', debouncedSearch)
          params.set('searchMode', searchMode)
          params.set('searchScope', searchScope)
        }
        if (dateFrom) {
          const parsedFrom = new Date(dateFrom)
          if (!Number.isNaN(parsedFrom.getTime())) params.set('dateFrom', parsedFrom.toISOString())
        } else if (timeWindow !== 'all') {
          const winMeta = TIME_WINDOW_OPTIONS.find((w) => w.id === timeWindow)
          if (winMeta && winMeta.ms > 0) {
            params.set('dateFrom', new Date(Date.now() - winMeta.ms).toISOString())
          }
        }
        if (dateTo) {
          const parsedTo = new Date(dateTo)
          if (!Number.isNaN(parsedTo.getTime())) params.set('dateTo', parsedTo.toISOString())
        }
        params.set('sortBy', sortBy)
        params.set('limit', '250')

        const res = await apiRequest<InteractionLogQueryResponse>(
          `/api/interaction-logs?${params.toString()}`,
          { signal },
        )
        if (signal?.aborted) return
        setData(res)
        setError(null)
        setSelectedEntryId((prev) => {
          if (prev && res.entries.some((e) => e.id === prev)) return prev
          return res.entries[0]?.id ?? null
        })
      } catch (err) {
        if (signal?.aborted) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        setError(err instanceof Error ? err.message : 'Nie udało się pobrać logu interakcji agentów.')
      } finally {
        if (!signal?.aborted) {
          setLoading(false)
        }
      }
    },
    [
      rangeValidationError,
      collaborationIdFilter,
      projectIdFilter,
      kindFilter,
      sourceFilter,
      speakerFilter,
      speakerRoleFilter,
      toolFilter,
      minDurationMs,
      maxDurationMs,
      minTokens,
      maxTokens,
      onlyWithTool,
      onlyWithSharedMemory,
      onlyWithPaths,
      onlyMeasuredDuration,
      selectedStatuses,
      selectedTags,
      tagMode,
      debouncedSearch,
      searchMode,
      searchScope,
      timeWindow,
      dateFrom,
      dateTo,
      sortBy,
    ],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadLogs(controller.signal)
    return () => controller.abort()
  }, [loadLogs, refreshSignal])

  const loadSavedQueries = useCallback(async (signal?: AbortSignal) => {
    setSavedQueriesLoading(true)
    try {
      const res = await apiRequest<{ queries: SavedInteractionQuery[]; total: number }>(
        '/api/interaction-logs/saved-queries',
        { signal },
      )
      if (signal?.aborted) return
      setSavedQueries(res.queries ?? [])
      setSavedQueriesError(null)
    } catch (err) {
      if (signal?.aborted) return
      if (err instanceof DOMException && err.name === 'AbortError') return
      setSavedQueriesError(
        err instanceof Error ? err.message : 'Nie udało się pobrać zapisanych zapytań.',
      )
    } finally {
      if (!signal?.aborted) {
        setSavedQueriesLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void loadSavedQueries(controller.signal)
    return () => controller.abort()
  }, [loadSavedQueries, refreshSignal])

  const selectedCollabMeta = useMemo(() => {
    if (!collaborationIdFilter || !data) return null
    return data.collaborations.find((c) => c.id === collaborationIdFilter) ?? null
  }, [collaborationIdFilter, data])

  const selectedEntry: AgentInteractionEntry | null = useMemo(() => {
    if (!data || !selectedEntryId) return null
    return data.entries.find((e) => e.id === selectedEntryId) ?? null
  }, [data, selectedEntryId])

  const totalStatusFacetCount = useMemo(() => {
    if (!data?.facets?.statuses) return 0
    return data.facets.statuses.reduce((acc, s) => acc + s.count, 0)
  }, [data])

  const visibleTagFacets = useMemo(() => {
    const raw = data?.facets?.tags ?? []
    const q = tagFacetSearch.trim().toLowerCase()
    const filtered = q ? raw.filter((t) => t.tag.toLowerCase().includes(q)) : raw
    if (showAllTags || q) return filtered
    return filtered.slice(0, 14)
  }, [data, tagFacetSearch, showAllTags])

  const totalAvailableTagCount = data?.facets?.tags.length ?? 0

  function toggleStatusFilter(status: InteractionLogStatus) {
    setSelectedStatuses((prev) =>
      prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status],
    )
  }

  function toggleTagFilter(tag: string) {
    const clean = tag.trim().toLowerCase()
    if (!clean) return
    setSelectedTags((prev) =>
      prev.includes(clean) ? prev.filter((t) => t !== clean) : [...prev, clean],
    )
  }

  async function handleCopy(value: string) {
    const ok = await copyTextSafe(value)
    if (ok) {
      setCopiedId(value)
      setTimeout(() => setCopiedId((prev) => (prev === value ? null : prev)), 1800)
    }
  }

  async function handleAddCustomTag(ev: React.FormEvent) {
    ev.preventDefault()
    if (!selectedEntry) return
    const raw = newTagInput.trim().toLowerCase().replace(/^#+/, '').replace(/\s+/g, '-')
    if (!raw) return
    const currentCustom = selectedEntry.customTags ?? []
    if (currentCustom.includes(raw)) {
      setNewTagInput('')
      return
    }
    setSavingTags(true)
    setTagEditError(null)
    try {
      await apiRequest(`/api/interaction-logs/${encodeURIComponent(selectedEntry.id)}/tags`, {
        method: 'PATCH',
        body: { tags: [...currentCustom, raw] },
      })
      setNewTagInput('')
      await loadLogs()
    } catch (err) {
      setTagEditError(err instanceof Error ? err.message : 'Nie udało się zapisać tagu.')
    } finally {
      setSavingTags(false)
    }
  }

  async function handleRemoveCustomTag(tagToRemove: string) {
    if (!selectedEntry) return
    const currentCustom = selectedEntry.customTags ?? []
    const next = currentCustom.filter((t) => t !== tagToRemove)
    setSavingTags(true)
    setTagEditError(null)
    try {
      await apiRequest(`/api/interaction-logs/${encodeURIComponent(selectedEntry.id)}/tags`, {
        method: 'PATCH',
        body: { tags: next },
      })
      await loadLogs()
    } catch (err) {
      setTagEditError(err instanceof Error ? err.message : 'Nie udało się usunąć tagu.')
    } finally {
      setSavingTags(false)
    }
  }

  function handleAddHighlightPhrases(ev?: React.FormEvent) {
    ev?.preventDefault()
    const raw = highlightInput.trim()
    if (!raw) return
    const candidates = raw
      .split(/[,;]+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2 && p.length <= 80)
    if (candidates.length === 0) return

    setHighlightPhrases((prev) => {
      const seen = new Set(prev.map((p) => p.toLowerCase()))
      const next = [...prev]
      for (const c of candidates) {
        if (next.length >= 12) break
        const key = c.toLowerCase()
        if (!seen.has(key)) {
          seen.add(key)
          next.push(c)
        }
      }
      return next
    })
    setHighlightEnabled(true)
    setHighlightInput('')
  }

  function handleRemoveHighlightPhrase(phraseToRemove: string) {
    setHighlightPhrases((prev) => prev.filter((p) => p !== phraseToRemove))
  }

  const phraseMatchCounts = useMemo(() => {
    const counts = new Map<string, number>()
    const entries = data?.entries ?? []
    for (const phrase of highlightPhrases) {
      let total = 0
      for (const entry of entries) {
        total += countPhraseOccurrencesInText(buildEntryHighlightableHaystack(entry), phrase)
      }
      counts.set(phrase, total)
    }
    return counts
  }, [data, highlightPhrases])

  const highlightNavigationStats = useMemo(() => {
    if (!highlightEnabled) {
      return { totalHits: 0, matchingEntryIds: [] as string[] }
    }
    const activeTerms = Array.from(
      new Set([...highlightPhrases, ...(data?.queryMeta.parsedTerms ?? [])]),
    ).filter((t) => t.trim().length >= 2)
    if (activeTerms.length === 0) {
      return { totalHits: 0, matchingEntryIds: [] as string[] }
    }
    let totalHits = 0
    const matchingEntryIds: string[] = []
    for (const entry of data?.entries ?? []) {
      const hits = countEntryPhraseHits(entry, activeTerms)
      if (hits > 0) {
        totalHits += hits
        matchingEntryIds.push(entry.id)
      }
    }
    return { totalHits, matchingEntryIds }
  }, [data, highlightEnabled, highlightPhrases])

  function handleJumpHighlight(direction: 'prev' | 'next') {
    const ids = highlightNavigationStats.matchingEntryIds
    if (ids.length === 0) return
    const currentIdx = selectedEntryId ? ids.indexOf(selectedEntryId) : -1
    if (currentIdx === -1) {
      setSelectedEntryId(direction === 'next' ? ids[0]! : ids[ids.length - 1]!)
      return
    }
    const nextIdx =
      direction === 'next'
        ? (currentIdx + 1) % ids.length
        : (currentIdx - 1 + ids.length) % ids.length
    setSelectedEntryId(ids[nextIdx]!)
  }

  const currentFiltersSnapshot = useMemo<SavedInteractionQueryFilters>(() => {
    const parseOptNum = (raw: string): number | undefined => {
      const trimmed = raw.trim()
      if (!trimmed || !/^\d+$/.test(trimmed)) return undefined
      const n = Number(trimmed)
      return Number.isSafeInteger(n) && n >= 0 ? n : undefined
    }
    const filters: SavedInteractionQueryFilters = {}
    const q = searchInput.trim()
    if (q) filters.q = q
    if (searchMode !== 'all_terms') filters.searchMode = searchMode
    if (searchScope !== 'all') filters.searchScope = searchScope
    if (sortBy !== 'newest') filters.sortBy = sortBy
    if (selectedStatuses.length > 0) filters.statuses = [...selectedStatuses]
    if (selectedTags.length > 0) {
      filters.tags = [...selectedTags]
      filters.tagMode = tagMode
    }
    if (collaborationIdFilter.trim()) filters.collaborationId = collaborationIdFilter.trim()
    if (projectIdFilter.trim()) filters.projectId = projectIdFilter.trim()
    if (kindFilter) filters.kind = kindFilter as InteractionLogKind
    if (sourceFilter) filters.source = sourceFilter as AgentInteractionEntry['source']
    if (speakerFilter.trim()) filters.speaker = speakerFilter.trim()
    if (speakerRoleFilter) filters.speakerRole = speakerRoleFilter
    if (toolFilter.trim()) filters.tool = toolFilter.trim()
    const minDur = parseOptNum(minDurationMs)
    const maxDur = parseOptNum(maxDurationMs)
    if (minDur !== undefined) filters.minDurationMs = minDur
    if (maxDur !== undefined) filters.maxDurationMs = maxDur
    const minTok = parseOptNum(minTokens)
    const maxTok = parseOptNum(maxTokens)
    if (minTok !== undefined) filters.minTokens = minTok
    if (maxTok !== undefined) filters.maxTokens = maxTok
    if (onlyWithTool) filters.onlyWithTool = true
    if (onlyWithSharedMemory) filters.onlyWithSharedMemory = true
    if (onlyWithPaths) filters.onlyWithPaths = true
    if (onlyMeasuredDuration) filters.onlyMeasuredDuration = true
    if (timeWindow !== 'all') filters.timeWindow = timeWindow
    if (highlightPhrases.length > 0) filters.highlightPhrases = [...highlightPhrases]
    return filters
  }, [
    searchInput,
    searchMode,
    searchScope,
    sortBy,
    selectedStatuses,
    selectedTags,
    tagMode,
    collaborationIdFilter,
    projectIdFilter,
    kindFilter,
    sourceFilter,
    speakerFilter,
    speakerRoleFilter,
    toolFilter,
    minDurationMs,
    maxDurationMs,
    minTokens,
    maxTokens,
    onlyWithTool,
    onlyWithSharedMemory,
    onlyWithPaths,
    onlyMeasuredDuration,
    timeWindow,
    highlightPhrases,
  ])

  const activeSummaryLabel = useMemo(() => {
    const parts: string[] = []
    if (searchInput.trim()) {
      const scopeSuffix = searchScope !== 'all' ? ` [${SEARCH_SCOPE_LABELS[searchScope]}]` : ''
      parts.push(`q="${searchInput.trim().slice(0, 32)}"${scopeSuffix}`)
    }
    if (timeWindow !== 'all') parts.push(`okno:${timeWindow}`)
    if (selectedStatuses.length > 0) parts.push(`status:${selectedStatuses.join(',')}`)
    if (selectedTags.length > 0) parts.push(`tagi:${selectedTags.map((t) => `#${t}`).join(',')}`)
    if (toolFilter.trim()) parts.push(`tool:${toolFilter.trim()}`)
    if (speakerRoleFilter) parts.push(`rola:${speakerRoleFilter}`)
    if (minDurationMs.trim() || maxDurationMs.trim()) {
      parts.push(`czas:${minDurationMs.trim() || '0'}-${maxDurationMs.trim() || '∞'}ms`)
    }
    if (highlightPhrases.length > 0) parts.push(`podświetlenie:${highlightPhrases.length} fraz`)
    return parts.join(' · ')
  }, [
    searchInput,
    searchScope,
    timeWindow,
    selectedStatuses,
    selectedTags,
    toolFilter,
    speakerRoleFilter,
    minDurationMs,
    maxDurationMs,
    highlightPhrases,
  ])

  function handleApplySavedQuery(sq: SavedInteractionQuery) {
    const f = sq.filters
    setSearchInput(f.q ?? '')
    setDebouncedSearch(f.q ?? '')
    setSearchMode(f.searchMode ?? 'all_terms')
    setSearchScope(f.searchScope ?? 'all')
    setSortBy(f.sortBy ?? 'newest')
    setSelectedStatuses(f.statuses ? [...f.statuses] : [])
    setSelectedTags(f.tags ? [...f.tags] : [])
    setTagMode(f.tagMode ?? 'all')
    setCollaborationIdFilter(f.collaborationId ?? '')
    setProjectIdFilter(f.projectId ?? '')
    setKindFilter(f.kind ?? '')
    setSourceFilter(f.source ?? '')
    setSpeakerFilter(f.speaker ?? '')
    setSpeakerRoleFilter(f.speakerRole ?? '')
    setToolFilter(f.tool ?? '')
    setMinDurationMs(typeof f.minDurationMs === 'number' ? String(f.minDurationMs) : '')
    setMaxDurationMs(typeof f.maxDurationMs === 'number' ? String(f.maxDurationMs) : '')
    setMinTokens(typeof f.minTokens === 'number' ? String(f.minTokens) : '')
    setMaxTokens(typeof f.maxTokens === 'number' ? String(f.maxTokens) : '')
    setOnlyWithTool(Boolean(f.onlyWithTool))
    setOnlyWithSharedMemory(Boolean(f.onlyWithSharedMemory))
    setOnlyWithPaths(Boolean(f.onlyWithPaths))
    setOnlyMeasuredDuration(Boolean(f.onlyMeasuredDuration))
    setTimeWindow(f.timeWindow ?? 'all')
    setDateFrom('')
    setDateTo('')
    setHighlightPhrases(f.highlightPhrases ? [...f.highlightPhrases] : [])
    setHighlightEnabled(true)
    setActiveSavedQueryId(sq.id)

    const hasAdvanced = Boolean(
      f.collaborationId ||
        f.projectId ||
        f.kind ||
        f.source ||
        f.speaker ||
        f.speakerRole ||
        f.tool ||
        typeof f.minDurationMs === 'number' ||
        typeof f.maxDurationMs === 'number' ||
        typeof f.minTokens === 'number' ||
        typeof f.maxTokens === 'number' ||
        f.onlyWithTool ||
        f.onlyWithSharedMemory ||
        f.onlyWithPaths ||
        f.onlyMeasuredDuration,
    )
    if (hasAdvanced) {
      setShowAdvancedFilters(true)
    }

    // Best-effort usage increment on server
    void apiRequest<{ query: SavedInteractionQuery }>(
      `/api/interaction-logs/saved-queries/${encodeURIComponent(sq.id)}`,
      {
        method: 'PATCH',
        body: { incrementUsage: true },
      },
    )
      .then((res) => {
        if (res?.query) {
          setSavedQueries((prev) => prev.map((q) => (q.id === res.query.id ? res.query : q)))
        }
      })
      .catch(() => {
        // Ignore transient usage counter error — filter application already succeeded locally
      })
  }

  async function handleSaveNewQuery(input: {
    name: string
    description: string
    pinned: boolean
    filters: SavedInteractionQueryFilters
  }) {
    const res = await apiRequest<{ query: SavedInteractionQuery }>(
      '/api/interaction-logs/saved-queries',
      {
        method: 'POST',
        body: input,
      },
    )
    setActiveSavedQueryId(res.query.id)
    await loadSavedQueries()
  }

  async function handleUpdateSavedQuery(queryId: string, filters: SavedInteractionQueryFilters) {
    await apiRequest<{ query: SavedInteractionQuery }>(
      `/api/interaction-logs/saved-queries/${encodeURIComponent(queryId)}`,
      {
        method: 'PATCH',
        body: { filters },
      },
    )
    await loadSavedQueries()
  }

  async function handleTogglePinSavedQuery(query: SavedInteractionQuery) {
    await apiRequest<{ query: SavedInteractionQuery }>(
      `/api/interaction-logs/saved-queries/${encodeURIComponent(query.id)}`,
      {
        method: 'PATCH',
        body: { pinned: !query.pinned },
      },
    )
    await loadSavedQueries()
  }

  async function handleDeleteSavedQuery(queryId: string) {
    await apiRequest(`/api/interaction-logs/saved-queries/${encodeURIComponent(queryId)}`, {
      method: 'DELETE',
    })
    if (activeSavedQueryId === queryId) {
      setActiveSavedQueryId(null)
    }
    await loadSavedQueries()
  }

  function resetFilters() {
    setSearchInput('')
    setDebouncedSearch('')
    setSearchMode('all_terms')
    setSearchScope('all')
    setTimeWindow('all')
    setSortBy('newest')
    setSelectedStatuses([])
    setSelectedTags([])
    setTagMode('all')
    setTagFacetSearch('')
    setCollaborationIdFilter('')
    setProjectIdFilter('')
    setKindFilter('')
    setSourceFilter('')
    setSpeakerFilter('')
    setSpeakerRoleFilter('')
    setToolFilter('')
    setMinDurationMs('')
    setMaxDurationMs('')
    setMinTokens('')
    setMaxTokens('')
    setOnlyWithTool(false)
    setOnlyWithSharedMemory(false)
    setOnlyWithPaths(false)
    setOnlyMeasuredDuration(false)
    setDateFrom('')
    setDateTo('')
    setHighlightPhrases([])
    setHighlightInput('')
    setActiveSavedQueryId(null)
  }

  function handleSelectLatencyBucket(bucket: InteractionExecutionTimeBucket) {
    const minStr = String(bucket.minMs)
    const maxStr = bucket.maxMs === null ? '' : String(bucket.maxMs)
    const alreadySelected = minDurationMs.trim() === minStr && maxDurationMs.trim() === maxStr
    if (alreadySelected) {
      setMinDurationMs('')
      setMaxDurationMs('')
      return
    }
    setMinDurationMs(minStr)
    setMaxDurationMs(maxStr)
    setShowAdvancedFilters(true)
  }

  const isSlowPresetActive =
    minDurationMs.trim() === '500' && maxDurationMs.trim() === '' && onlyMeasuredDuration
  const isToolErrorsPresetActive =
    selectedStatuses.length === 1 && selectedStatuses[0] === 'error' && onlyWithTool
  const isHeavyTokensPresetActive = minTokens.trim() === '500' && maxTokens.trim() === ''
  const isMemoryPresetActive = onlyWithSharedMemory
  const isApprovalPresetActive =
    selectedStatuses.length === 1 && selectedStatuses[0] === 'pending_approval'

  function toggleSlowPreset() {
    if (isSlowPresetActive) {
      setMinDurationMs('')
      setMaxDurationMs('')
      setOnlyMeasuredDuration(false)
      if (sortBy === 'duration_desc') setSortBy('newest')
      return
    }
    setMinDurationMs('500')
    setMaxDurationMs('')
    setOnlyMeasuredDuration(true)
    setSortBy('duration_desc')
    setShowAdvancedFilters(true)
  }

  function toggleToolErrorsPreset() {
    if (isToolErrorsPresetActive) {
      setSelectedStatuses([])
      setOnlyWithTool(false)
      return
    }
    setSelectedStatuses(['error'])
    setOnlyWithTool(true)
    setShowAdvancedFilters(true)
  }

  function toggleHeavyTokensPreset() {
    if (isHeavyTokensPresetActive) {
      setMinTokens('')
      setMaxTokens('')
      if (sortBy === 'tokens') setSortBy('newest')
      return
    }
    setMinTokens('500')
    setMaxTokens('')
    setSortBy('tokens')
    setShowAdvancedFilters(true)
  }

  function toggleMemoryPreset() {
    setOnlyWithSharedMemory((prev) => {
      const next = !prev
      if (next) setShowAdvancedFilters(true)
      return next
    })
  }

  function toggleApprovalPreset() {
    if (isApprovalPresetActive) {
      setSelectedStatuses([])
      return
    }
    setSelectedStatuses(['pending_approval'])
  }

  const hasActiveFilter = Boolean(
    debouncedSearch ||
      searchInput.trim() ||
      timeWindow !== 'all' ||
      selectedStatuses.length > 0 ||
      selectedTags.length > 0 ||
      collaborationIdFilter ||
      projectIdFilter ||
      kindFilter ||
      sourceFilter ||
      speakerFilter ||
      speakerRoleFilter ||
      toolFilter.trim() ||
      minDurationMs.trim() ||
      maxDurationMs.trim() ||
      minTokens.trim() ||
      maxTokens.trim() ||
      onlyWithTool ||
      onlyWithSharedMemory ||
      onlyWithPaths ||
      onlyMeasuredDuration ||
      dateFrom ||
      dateTo,
  )

  const hasSaveableCriteria = Boolean(
    hasActiveFilter || sortBy !== 'newest' || highlightPhrases.length > 0,
  )

  const advancedFiltersCount = [
    collaborationIdFilter,
    projectIdFilter,
    kindFilter,
    sourceFilter,
    speakerFilter,
    speakerRoleFilter,
    toolFilter.trim(),
    minDurationMs.trim() || maxDurationMs.trim(),
    minTokens.trim() || maxTokens.trim(),
    onlyWithTool,
    onlyWithSharedMemory,
    onlyWithPaths,
    onlyMeasuredDuration,
    dateFrom || dateTo,
  ].filter(Boolean).length

  return (
    <div className="space-y-6">
      {/* Header, Full-Text Search Bar, Status Breakdown & Tag Facets */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <MessageSquareText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Log Interakcji Agentów — filtr globalny, podświetlanie fraz i ulubione zapytania
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Przeszukuj globalnie treść dialogów, argumenty narzędzi MCP, ścieżki i pamięć współdzieloną, podświetlaj wiele fraz bez ukrywania kontekstu oraz zapisuj ulubione zapytania audytowe.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('collaboration')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              Współpraca Agentów
            </button>
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Odśwież
            </button>
          </div>
        </div>

        {/* Full-Text Search Row */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                id="ilog-search-input"
                type="search"
                aria-label="Wyszukiwanie pełnotekstowe w logach interakcji agentów"
                placeholder='Szukaj pełnotekstowo: fraza, "dokładny ciąg", -wykluczenie, agent:alpha, tool:memory, tag:security… (/)'
                value={searchInput}
                onChange={(e) => {
                  const val = e.target.value
                  setSearchInput(val)
                  if (val.trim() && sortBy === 'newest') {
                    setSortBy('relevance')
                  } else if (!val.trim() && sortBy === 'relevance') {
                    setSortBy('newest')
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    if (searchInput) {
                      setSearchInput('')
                      setDebouncedSearch('')
                    } else {
                      searchInputRef.current?.blur()
                    }
                  }
                }}
                className="w-full pl-9 pr-20 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('')
                      setDebouncedSearch('')
                      searchInputRef.current?.focus()
                    }}
                    aria-label="Wyczyść frazę wyszukiwania"
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSyntaxHelp((prev) => !prev)}
                  aria-expanded={showSyntaxHelp}
                  title="Składnia wyszukiwania pełnotekstowego"
                  className={`p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer ${
                    showSyntaxHelp ? 'text-blue-600 dark:text-blue-400' : ''
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Search Mode Segmented Control */}
            <div
              role="group"
              aria-label="Tryb dopasowania pełnotekstowego"
              className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 shrink-0"
            >
              {(
                [
                  { id: 'all_terms', label: 'Wszystkie słowa' },
                  { id: 'any_term', label: 'Dowolne słowo' },
                  { id: 'exact_phrase', label: 'Dokładna fraza' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={searchMode === m.id}
                  onClick={() => setSearchMode(m.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    searchMode === m.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Sort selector & Advanced toggle */}
            <div className="flex items-center gap-2 shrink-0">
              <select
                aria-label="Sortowanie wyników"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as InteractionLogSortBy)}
                className="px-2.5 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <option value="newest">Sortuj: Najnowsze</option>
                <option value="relevance">Sortuj: Trafność FTS</option>
                <option value="duration_desc">Sortuj: Najwolniejsze (ms)</option>
                <option value="duration_asc">Sortuj: Najszybsze (ms)</option>
                <option value="tokens">Sortuj: Najwięcej tokenów</option>
                <option value="oldest">Sortuj: Najstarsze</option>
              </select>

              <button
                type="button"
                aria-expanded={showAdvancedFilters}
                onClick={() => setShowAdvancedFilters((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border whitespace-nowrap cursor-pointer transition-colors ${
                  showAdvancedFilters || advancedFiltersCount > 0
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filtry</span>
                {advancedFiltersCount > 0 && (
                  <span className="font-mono tabular-nums">({advancedFiltersCount})</span>
                )}
              </button>
            </div>
          </div>

          {/* Search Syntax Help & Quick Examples */}
          {showSyntaxHelp && (
            <div className="px-3.5 py-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs space-y-2">
              <div className="text-slate-600 dark:text-slate-400">
                Obsługiwane operatory:{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">&quot;dokładna fraza&quot;</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">-wykluczenie</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">agent:</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">role:</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">tool:</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">tag:</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">status:</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">kind:</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">path:</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">mem:</code> (wyszukiwanie jest odporne na polskie znaki).
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-slate-500">Przykłady:</span>
                {SEARCH_SYNTAX_EXAMPLES.map((ex) => (
                  <button
                    key={ex.query}
                    type="button"
                    onClick={() => {
                      setSearchInput(ex.query)
                      setDebouncedSearch(ex.query)
                      setSortBy('relevance')
                    }}
                    className="px-2 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {ex.label}: {ex.query}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Global Filter Scope & Quick Time Window Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Zakres filtra globalnego:
              </span>
              <div
                role="group"
                aria-label="Zakres przeszukiwania globalnego"
                className="inline-flex flex-wrap items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
              >
                {SEARCH_SCOPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={searchScope === opt.id}
                    onClick={() => setSearchScope(opt.id)}
                    className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                      searchScope === opt.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Okno czasu:
              </span>
              <div
                role="group"
                aria-label="Szybkie okno czasowe filtra globalnego"
                className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
              >
                {TIME_WINDOW_OPTIONS.map((win) => (
                  <button
                    key={win.id}
                    type="button"
                    aria-pressed={timeWindow === win.id && !dateFrom && !dateTo}
                    onClick={() => {
                      setTimeWindow(win.id)
                      setDateFrom('')
                      setDateTo('')
                    }}
                    className={`px-2 py-1 text-[11px] font-mono rounded whitespace-nowrap cursor-pointer transition-colors ${
                      timeWindow === win.id && !dateFrom && !dateTo
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {win.label}
                  </button>
                ))}
              </div>
              {data && (
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Dopasowano{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {data.summary.totalMatched}
                  </strong>{' '}
                  z {data.summary.totalUnfiltered}
                </span>
              )}
            </div>
          </div>

          {/* Parsed FTS Query Feedback */}
          {data?.queryMeta.searchQuery && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              <span>
                Zakres:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {SEARCH_SCOPE_LABELS[data.queryMeta.searchScope ?? 'all']}
                </strong>
              </span>
              {data.queryMeta.parsedTerms.length > 0 && (
                <span>Słowa: {data.queryMeta.parsedTerms.join(' · ')}</span>
              )}
              {data.queryMeta.excludedTerms.length > 0 && (
                <span className="text-red-600 dark:text-red-400">
                  Wykluczone: {data.queryMeta.excludedTerms.map((t) => `-${t}`).join(' · ')}
                </span>
              )}
              {data.queryMeta.fieldFilters.length > 0 && (
                <span className="text-blue-600 dark:text-blue-400">
                  Operatory: {data.queryMeta.fieldFilters.map((f) => `${f.field}:${f.value}`).join(' · ')}
                </span>
              )}
            </div>
          )}

          {/* Multi-Phrase Highlighting Bar (non-filtering operator overlay) */}
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Highlighter
                  className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0"
                  aria-hidden="true"
                />
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Podświetlanie fraz
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  (bez ukrywania sąsiednich wpisów)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {highlightEnabled && highlightNavigationStats.matchingEntryIds.length > 0 && (
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    <span>
                      {highlightNavigationStats.totalHits} trafień w{' '}
                      {highlightNavigationStats.matchingEntryIds.length} wpisach
                    </span>
                    <div className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => handleJumpHighlight('prev')}
                        aria-label="Poprzedni wpis z podświetloną frazą"
                        title="Poprzednie trafienie"
                        className="px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleJumpHighlight('next')}
                        aria-label="Następny wpis z podświetloną frazą"
                        title="Następne trafienie"
                        className="px-1.5 py-1 border-l border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  aria-pressed={highlightEnabled}
                  onClick={() => setHighlightEnabled((prev) => !prev)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap cursor-pointer transition-colors ${
                    highlightEnabled
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {highlightEnabled ? (
                    <Eye className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <EyeOff className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{highlightEnabled ? 'Podświetlanie: Wł.' : 'Podświetlanie: Wył.'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <form
                onSubmit={handleAddHighlightPhrases}
                className="inline-flex items-center gap-1.5"
              >
                <input
                  id="ilog-highlight-phrase-input"
                  type="text"
                  aria-label="Dodaj frazę do podświetlania w logach"
                  placeholder="Dodaj frazę (np. timeout, retry, auth)…"
                  value={highlightInput}
                  onChange={(e) => setHighlightInput(e.target.value)}
                  disabled={highlightPhrases.length >= 12}
                  className="w-56 px-2.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
                <button
                  type="submit"
                  disabled={highlightInput.trim().length < 2 || highlightPhrases.length >= 12}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  Podświetl
                </button>
              </form>

              {highlightPhrases.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" role="list" aria-label="Aktywne frazy podświetlania">
                  {highlightPhrases.map((phrase, idx) => {
                    const slot = getPhraseColorSlot(idx)
                    const count = phraseMatchCounts.get(phrase) ?? 0
                    return (
                      <span
                        key={phrase}
                        role="listitem"
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] rounded border ${slot.chipClass}`}
                      >
                        <span className={`w-2 h-2 rounded-full shrink-0 ${slot.swatchClass}`} aria-hidden="true" />
                        <span className="font-mono max-w-[140px] truncate">{phrase}</span>
                        <span className="font-mono tabular-nums text-[10px] opacity-80">{count}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveHighlightPhrase(phrase)}
                          aria-label={`Usuń frazę podświetlania ${phrase}`}
                          className="opacity-70 hover:opacity-100 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    )
                  })}
                  <button
                    type="button"
                    onClick={() => setHighlightPhrases([])}
                    className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
                  >
                    Wyczyść frazy
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Quick AI Operator Filter Presets */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1" role="group" aria-label="Szybkie presety operatora AI">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
              Presety operatora AI:
            </span>
            <button
              type="button"
              aria-pressed={isSlowPresetActive}
              onClick={toggleSlowPreset}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                isSlowPresetActive
                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                  : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
              }`}
            >
              Wolne operacje (&gt;= 500 ms)
            </button>
            <button
              type="button"
              aria-pressed={isToolErrorsPresetActive}
              onClick={toggleToolErrorsPreset}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                isToolErrorsPresetActive
                  ? 'bg-red-50 dark:bg-red-950/50 border-red-400 dark:border-red-700 text-red-800 dark:text-red-200'
                  : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
              }`}
            >
              Błędy narzędzi MCP
            </button>
            <button
              type="button"
              aria-pressed={isHeavyTokensPresetActive}
              onClick={toggleHeavyTokensPreset}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                isHeavyTokensPresetActive
                  ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-400 dark:border-blue-700 text-blue-800 dark:text-blue-200'
                  : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
              }`}
            >
              Ciężkie tury (&gt;= 500 tok.)
            </button>
            <button
              type="button"
              aria-pressed={isMemoryPresetActive}
              onClick={toggleMemoryPreset}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                isMemoryPresetActive
                  ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-400 dark:border-teal-700 text-teal-800 dark:text-teal-200'
                  : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
              }`}
            >
              Wymiana pamięci
            </button>
            <button
              type="button"
              aria-pressed={isApprovalPresetActive}
              onClick={toggleApprovalPreset}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                isApprovalPresetActive
                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                  : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
              }`}
            >
              Oczekujące na zgodę
            </button>
          </div>
        </div>

        {/* Favorite & Saved Queries Bar */}
        <InteractionSavedQueriesBar
          savedQueries={savedQueries}
          loading={savedQueriesLoading}
          error={savedQueriesError}
          activeQueryId={activeSavedQueryId}
          hasSaveableCriteria={hasSaveableCriteria}
          activeSummaryLabel={activeSummaryLabel}
          currentFilters={currentFiltersSnapshot}
          onApply={handleApplySavedQuery}
          onSaveNew={handleSaveNewQuery}
          onUpdateActive={handleUpdateSavedQuery}
          onTogglePin={handleTogglePinSavedQuery}
          onDelete={handleDeleteSavedQuery}
        />

        {/* Status Breakdown Filter Bar */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Podział na statusy
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {selectedStatuses.length > 0
                ? `Aktywne statusy: ${selectedStatuses.length} · kliknij ponownie, aby odznaczyć`
                : `Łącznie w bieżącym zakresie: ${totalStatusFacetCount}`}
            </span>
          </div>

          <div
            role="group"
            aria-label="Filtr statusów interakcji"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              aria-pressed={selectedStatuses.length === 0}
              onClick={() => setSelectedStatuses([])}
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                selectedStatuses.length === 0
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                  : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
              }`}
            >
              <span>Wszystkie</span>
              <span className="font-mono tabular-nums opacity-80">{totalStatusFacetCount}</span>
            </button>

            {(data?.facets.statuses ?? [
              { status: 'completed' as const, count: 0 },
              { status: 'in_progress' as const, count: 0 },
              { status: 'pending_approval' as const, count: 0 },
              { status: 'warning' as const, count: 0 },
              { status: 'error' as const, count: 0 },
            ]).map(({ status, count }) => {
              const meta = STATUS_META[status]
              const active = selectedStatuses.includes(status)
              return (
                <button
                  key={status}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleStatusFilter(status)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? meta.activeBtnClass
                      : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
                  }`}
                >
                  <StatusIcon status={status} className={`w-3.5 h-3.5 shrink-0 ${active ? '' : meta.textClass}`} />
                  <span>{meta.label}</span>
                  <span className="font-mono tabular-nums text-[11px] opacity-85">{count}</span>
                </button>
              )
            })}
          </div>

          {/* Proportional Status Distribution Bar (SVG, zero inline styles) */}
          {totalStatusFacetCount > 0 && data && (() => {
            let offsetX = 0
            return (
              <svg
                role="img"
                aria-label="Rozkład procentowy statusów logów"
                viewBox="0 0 100 4"
                preserveAspectRatio="none"
                className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden block"
              >
                {data.facets.statuses.map(({ status, count }) => {
                  if (count <= 0) return null
                  const pct = (count / totalStatusFacetCount) * 100
                  const x = offsetX
                  offsetX += pct
                  const meta = STATUS_META[status]
                  const dimmed = selectedStatuses.length > 0 && !selectedStatuses.includes(status)
                  return (
                    <rect
                      key={status}
                      x={x}
                      y={0}
                      width={pct}
                      height={4}
                      className={`${meta.barClass} transition-opacity ${dimmed ? 'opacity-25' : 'opacity-90'}`}
                    >
                      <title>{`${meta.label}: ${count} (${pct.toFixed(1)}%)`}</title>
                    </rect>
                  )
                })}
              </svg>
            )
          })()}
        </div>

        {/* Tag Facets Filter Bar */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tag className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Podział na tagi ({totalAvailableTagCount})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {totalAvailableTagCount > 8 && (
                <input
                  type="text"
                  aria-label="Filtruj listę dostępnych tagów"
                  placeholder="Filtruj tagi…"
                  value={tagFacetSearch}
                  onChange={(e) => setTagFacetSearch(e.target.value)}
                  className="w-36 px-2 py-1 text-[11px] rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                />
              )}

              <div
                role="group"
                aria-label="Logika łączenia tagów"
                className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
              >
                <button
                  type="button"
                  aria-pressed={tagMode === 'all'}
                  onClick={() => setTagMode('all')}
                  className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer ${
                    tagMode === 'all'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Wszystkie (AND)
                </button>
                <button
                  type="button"
                  aria-pressed={tagMode === 'any'}
                  onClick={() => setTagMode('any')}
                  className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer ${
                    tagMode === 'any'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Dowolny (OR)
                </button>
              </div>
            </div>
          </div>

          {visibleTagFacets.length === 0 ? (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {tagFacetSearch.trim()
                ? `Brak tagów pasujących do „${tagFacetSearch.trim()}”.`
                : 'Brak tagów w bieżącym zbiorze logów.'}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Wybór tagów">
              {visibleTagFacets.map((facet) => {
                const active = selectedTags.includes(facet.tag)
                return (
                  <button
                    key={facet.tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleTagFilter(facet.tag)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600 dark:bg-blue-500 dark:border-blue-500'
                        : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    <span>#{facet.tag}</span>
                    <span className={`tabular-nums ${active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                      {facet.count}
                    </span>
                  </button>
                )
              })}

              {!tagFacetSearch.trim() && totalAvailableTagCount > 14 && (
                <button
                  type="button"
                  onClick={() => setShowAllTags((prev) => !prev)}
                  className="px-2.5 py-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
                >
                  {showAllTags ? 'Pokaż mniej' : `Pokaż wszystkie (${totalAvailableTagCount})`}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Collapsible Advanced Filters Grid */}
        {showAdvancedFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="lg:col-span-4">
              <label
                htmlFor="ilog-collab-select"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Collaboration ID (sesja Alpha ⇄ Beta)
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  id="ilog-collab-select"
                  value={collaborationIdFilter}
                  onChange={(e) => setCollaborationIdFilter(e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="">Wszystkie sesje współpracy ({data?.collaborations.length ?? 0})</option>
                  {(data?.collaborations ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id} · {c.title.slice(0, 48)} ({c.status})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label="Wpisz Collaboration ID"
                  placeholder="col_..."
                  value={collaborationIdFilter}
                  onChange={(e) => setCollaborationIdFilter(e.target.value)}
                  className="w-28 px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="ilog-project-select"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Projekt Orkiestratora
              </label>
              <select
                id="ilog-project-select"
                value={projectIdFilter}
                onChange={(e) => setProjectIdFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="">Wszystkie projekty</option>
                {(data?.projects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="ilog-kind-select"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Typ zdarzenia
              </label>
              <select
                id="ilog-kind-select"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="">Wszystkie typy</option>
                {Object.entries(KIND_LABELS).map(([k, meta]) => (
                  <option key={k} value={k}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="ilog-source-select"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Źródło zdarzenia
              </label>
              <select
                id="ilog-source-select"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="">Wszystkie źródła</option>
                {Object.entries(SOURCE_LABELS).map(([src, label]) => (
                  <option key={src} value={src}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="ilog-speaker-input"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Agent / Nadawca
              </label>
              <input
                id="ilog-speaker-input"
                type="text"
                placeholder="np. Alpha, Beta, operator"
                value={speakerFilter}
                onChange={(e) => setSpeakerFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="ilog-speaker-role-select"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Rola mówcy (operator / agent)
              </label>
              <select
                id="ilog-speaker-role-select"
                value={speakerRoleFilter}
                onChange={(e) => setSpeakerRoleFilter(e.target.value as '' | InteractionSpeakerRole)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="">Wszystkie role</option>
                {(data?.facets.speakerRoles ?? [
                  { role: 'alpha' as const, count: 0 },
                  { role: 'beta' as const, count: 0 },
                  { role: 'operator' as const, count: 0 },
                  { role: 'system' as const, count: 0 },
                  { role: 'orchestrator_agent' as const, count: 0 },
                ]).map((item) => (
                  <option key={item.role} value={item.role}>
                    {SPEAKER_ROLE_LABELS[item.role]} ({item.count})
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="ilog-tool-select"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Narzędzie MCP (tool)
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  id="ilog-tool-select"
                  value={(data?.facets.tools ?? []).some((t) => t.tool === toolFilter) ? toolFilter : ''}
                  onChange={(e) => setToolFilter(e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="">Wszystkie narzędzia ({data?.facets.tools.length ?? 0})</option>
                  {(data?.facets.tools ?? []).map((t) => (
                    <option key={t.tool} value={t.tool}>
                      {t.tool} ({t.count}×
                      {t.avgDurationMs !== null ? `, śr. ${formatDurationMs(t.avgDurationMs)}` : ''})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label="Filtruj nazwę narzędzia MCP"
                  placeholder="memory_…"
                  value={toolFilter}
                  onChange={(e) => setToolFilter(e.target.value)}
                  className="w-28 px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="lg:col-span-3">
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Czas wykonania (ms)
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  id="ilog-min-duration"
                  type="number"
                  min={0}
                  step={50}
                  aria-label="Minimalny czas wykonania w milisekundach"
                  placeholder="min ms"
                  value={minDurationMs}
                  onChange={(e) => setMinDurationMs(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <input
                  id="ilog-max-duration"
                  type="number"
                  min={0}
                  step={50}
                  aria-label="Maksymalny czas wykonania w milisekundach"
                  placeholder="max ms"
                  value={maxDurationMs}
                  onChange={(e) => setMaxDurationMs(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="lg:col-span-3">
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Zakres tokenów
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  id="ilog-min-tokens"
                  type="number"
                  min={0}
                  step={50}
                  aria-label="Minimalna liczba tokenów"
                  placeholder="min tok."
                  value={minTokens}
                  onChange={(e) => setMinTokens(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <input
                  id="ilog-max-tokens"
                  type="number"
                  min={0}
                  step={50}
                  aria-label="Maksymalna liczba tokenów"
                  placeholder="max tok."
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="ilog-date-from"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Zakres czasu od
              </label>
              <input
                id="ilog-date-from"
                type="datetime-local"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value)
                  if (e.target.value) setTimeWindow('all')
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="ilog-date-to"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Zakres czasu do
              </label>
              <input
                id="ilog-date-to"
                type="datetime-local"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value)
                  if (e.target.value) setTimeWindow('all')
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            {/* Evidence & Telemetry Boolean Filters */}
            <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-end gap-x-4 gap-y-2 pb-1">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyWithTool}
                  onChange={(e) => setOnlyWithTool(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                />
                <span>Tylko z narzędziem MCP</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyWithSharedMemory}
                  onChange={(e) => setOnlyWithSharedMemory(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                />
                <span>Tylko z pamięcią współdzieloną</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyWithPaths}
                  onChange={(e) => setOnlyWithPaths(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                />
                <span>Tylko ze ścieżkami roboczymi</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyMeasuredDuration}
                  onChange={(e) => setOnlyMeasuredDuration(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                />
                <span>Tylko ze zmierzonym czasem</span>
              </label>
            </div>

            {rangeValidationError && (
              <div
                role="alert"
                className="sm:col-span-2 lg:col-span-12 px-3 py-2 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
              >
                {rangeValidationError}
              </div>
            )}
          </div>
        )}

        {/* Active Filter Summary Strip */}
        {hasActiveFilter && (
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Aktywne filtry:</span>
              {searchScope !== 'all' && (debouncedSearch || searchInput.trim()) && (
                <button
                  type="button"
                  onClick={() => setSearchScope('all')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>zakres: {SEARCH_SCOPE_LABELS[searchScope]}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {timeWindow !== 'all' && !dateFrom && !dateTo && (
                <button
                  type="button"
                  onClick={() => setTimeWindow('all')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>okno: {timeWindow}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {selectedStatuses.map((st) => (
                <button
                  key={`act-st-${st}`}
                  type="button"
                  onClick={() => toggleStatusFilter(st)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>status: {STATUS_META[st].shortLabel}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
              {selectedTags.map((t) => (
                <button
                  key={`act-tag-${t}`}
                  type="button"
                  onClick={() => toggleTagFilter(t)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                >
                  <span>#{t}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
              {collaborationIdFilter && (
                <button
                  type="button"
                  onClick={() => setCollaborationIdFilter('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>collab: {collaborationIdFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {projectIdFilter && (
                <button
                  type="button"
                  onClick={() => setProjectIdFilter('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>projekt: {projectIdFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {kindFilter && (
                <button
                  type="button"
                  onClick={() => setKindFilter('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>typ: {KIND_LABELS[kindFilter as InteractionLogKind]?.label ?? kindFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {sourceFilter && (
                <button
                  type="button"
                  onClick={() => setSourceFilter('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>źródło: {SOURCE_LABELS[sourceFilter as AgentInteractionEntry['source']] ?? sourceFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {speakerFilter && (
                <button
                  type="button"
                  onClick={() => setSpeakerFilter('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>agent: {speakerFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {speakerRoleFilter && (
                <button
                  type="button"
                  onClick={() => setSpeakerRoleFilter('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>rola: {SPEAKER_ROLE_LABELS[speakerRoleFilter]}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {toolFilter.trim() && (
                <button
                  type="button"
                  onClick={() => setToolFilter('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>tool: {toolFilter.trim()}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {(minDurationMs.trim() || maxDurationMs.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setMinDurationMs('')
                    setMaxDurationMs('')
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono tabular-nums rounded border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                >
                  <span>
                    czas: {minDurationMs.trim() || '0'}–{maxDurationMs.trim() || '∞'} ms
                  </span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {(minTokens.trim() || maxTokens.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setMinTokens('')
                    setMaxTokens('')
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>
                    tokeny: {minTokens.trim() || '0'}–{maxTokens.trim() || '∞'}
                  </span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {onlyWithTool && (
                <button
                  type="button"
                  onClick={() => setOnlyWithTool(false)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>tylko narzędzia MCP</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {onlyWithSharedMemory && (
                <button
                  type="button"
                  onClick={() => setOnlyWithSharedMemory(false)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>tylko pamięć współdzielona</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {onlyWithPaths && (
                <button
                  type="button"
                  onClick={() => setOnlyWithPaths(false)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>tylko ścieżki robocze</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {onlyMeasuredDuration && (
                <button
                  type="button"
                  onClick={() => setOnlyMeasuredDuration(false)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>tylko zmierzony czas</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('')
                    setDateTo('')
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>zakres czasu</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              Wyczyść wszystkie filtry
            </button>
          </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button type="button" onClick={() => void loadLogs()} className="underline cursor-pointer">
            Ponów
          </button>
        </div>
      )}

      {/* Execution Time Summary Widget */}
      {data?.summary.executionTime && (
        <InteractionExecutionTimeWidget
          executionTime={data.summary.executionTime}
          totalMatched={data.summary.totalMatched}
          activeMinDurationMs={minDurationMs}
          activeMaxDurationMs={maxDurationMs}
          activeTool={toolFilter}
          selectedEntryId={selectedEntryId}
          sortBy={sortBy}
          onSelectBucket={handleSelectLatencyBucket}
          onSelectTool={(tool) => {
            setToolFilter(tool)
            if (tool) setShowAdvancedFilters(true)
          }}
          onSelectEntry={(entryId) => setSelectedEntryId(entryId)}
          onSortSlowest={() =>
            setSortBy((prev) => (prev === 'duration_desc' ? 'newest' : 'duration_desc'))
          }
          onClearDurationFilter={() => {
            setMinDurationMs('')
            setMaxDurationMs('')
            setOnlyMeasuredDuration(false)
          }}
        />
      )}

      {/* Selected Collaboration Context & Task Partitioning Audit Strip */}
      {data && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Split className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Audyt podziału zadań i wymiany zasobów
              </h3>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {data.summary.totalMatched} / {data.summary.totalUnfiltered} wpisów ·{' '}
              {data.summary.totalTokens.toLocaleString()} tok. ·{' '}
              {data.summary.uniqueCollaborationsCount} sesji ·{' '}
              {data.summary.sharedMemoryKeys.length} kluczy pamięci
            </div>
          </div>

          {selectedCollabMeta && (
            <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCollabMeta.title}
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {selectedCollabMeta.id} · status: {selectedCollabMeta.status} · runda{' '}
                  {selectedCollabMeta.currentRound}/{selectedCollabMeta.maxRounds} ·{' '}
                  {selectedCollabMeta.tokensUsed.toLocaleString()}/
                  {selectedCollabMeta.maxTokenBudget.toLocaleString()} tok.
                </div>
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Alpha:{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {selectedCollabMeta.agentAlphaName}
                </span>{' '}
                ({selectedCollabMeta.agentAlphaRole}) ⇄ Beta:{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {selectedCollabMeta.agentBetaName}
                </span>{' '}
                ({selectedCollabMeta.agentBetaRole})
              </div>
            </div>
          )}

          {data.summary.agentBreakdown.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
              {data.summary.agentBreakdown.map((ab) => (
                <div key={ab.agent} className="py-2 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSpeakerFilter((prev) => (prev === ab.agent ? '' : ab.agent))
                      setShowAdvancedFilters(true)
                    }}
                    className="text-xs font-semibold truncate text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 text-left max-w-full block cursor-pointer"
                    title={`Filtruj wpisy agenta ${ab.agent}`}
                  >
                    {ab.agent}
                  </button>
                  <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {ab.turns} tur · {ab.toolCalls} narzędzi · {ab.handoffs} handoffów
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {ab.memoryShares} pamięci · {ab.tokens.toLocaleString()} tok.
                    {ab.errors > 0 ? (
                      <span className="text-red-600 dark:text-red-400"> · {ab.errors} błędów</span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}

          {(data.summary.sharedMemoryKeys.length > 0 || data.summary.partitionPaths.length > 0) && (
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
              {data.summary.sharedMemoryKeys.length > 0 && (
                <div className="min-w-0">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Współdzielone klucze pamięci: </span>
                  <span className="font-mono break-all">
                    {data.summary.sharedMemoryKeys.slice(0, 8).join(' · ')}
                  </span>
                </div>
              )}
              {data.summary.partitionPaths.length > 0 && (
                <div className="min-w-0">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Ścieżki podziału pracy: </span>
                  <span className="font-mono break-all">
                    {data.summary.partitionPaths.slice(0, 8).join(' · ')}
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Main Audit Split: Chronological Interaction Table + Selected Evidence Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Chronologia dialogów i przekazania zadań
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {loading
                ? 'Filtrowanie…'
                : data
                  ? `Wyświetlono ${data.entries.length} z ${data.summary.totalMatched}`
                  : ''}
            </span>
          </div>

          {loading && !data ? (
            <div className="p-4 space-y-2.5" aria-busy="true" aria-label="Ładowanie logów interakcji">
              {[0, 1, 2, 3, 4].map((rowIdx) => (
                <div
                  key={rowIdx}
                  className="h-11 rounded bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                />
              ))}
            </div>
          ) : !loading && (!data || data.entries.length === 0) ? (
            <div className="p-8 text-center space-y-3">
              <Filter className="w-5 h-5 text-slate-400 mx-auto" />
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {hasActiveFilter
                  ? 'Brak wpisów interakcji spełniających wybrane kryteria wyszukiwania, statusu lub tagów.'
                  : 'Brak zarejestrowanych dialogów wieloagentowych.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {hasActiveFilter
                  ? 'Zmień tryb wyszukiwania, przełącz logikę tagów na OR lub wyczyść aktywne filtry.'
                  : 'Uruchom sesję we Współpracy Agentów lub handoff w Orkiestratorze Projektów, aby zobaczyć audyt wymiany.'}
              </p>
              {hasActiveFilter ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Wyczyść filtry
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('collaboration')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                >
                  Przejdź do Współpracy Agentów
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[640px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Czas</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium">Przepływ agentów i treść</th>
                    <th className="py-2.5 px-3 font-medium">Zdarzenie i tagi</th>
                    <th className="py-2.5 px-3 font-medium text-right">Tokeny / Czas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(data?.entries ?? []).map((entry, idx) => {
                    const kindMeta = KIND_LABELS[entry.kind] ?? {
                      label: entry.kind,
                      colorClass: 'text-slate-700 dark:text-slate-300',
                    }
                    const statusMeta = STATUS_META[entry.status] ?? STATUS_META.completed
                    const isSelected = entry.id === selectedEntryId
                    const highlightTerms = entry.matchedTerms ?? data?.queryMeta.parsedTerms
                    const customPhraseHits =
                      highlightEnabled && highlightPhrases.length > 0
                        ? countEntryPhraseHits(entry, highlightPhrases)
                        : 0
                    return (
                      <tr
                        key={entry.id}
                        tabIndex={0}
                        aria-selected={isSelected}
                        onClick={() => setSelectedEntryId(entry.id)}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter' || ev.key === ' ') {
                            ev.preventDefault()
                            setSelectedEntryId(entry.id)
                          } else if (ev.key === 'ArrowDown' && data && idx < data.entries.length - 1) {
                            ev.preventDefault()
                            setSelectedEntryId(data.entries[idx + 1]!.id)
                          } else if (ev.key === 'ArrowUp' && data && idx > 0) {
                            ev.preventDefault()
                            setSelectedEntryId(data.entries[idx - 1]!.id)
                          }
                        }}
                        className={`cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                          isSelected
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap align-top">
                          <div>{formatTimestamp(entry.ts)}</div>
                          {typeof entry.relevanceScore === 'number' && entry.relevanceScore > 0 && (
                            <div className="text-[10px] text-blue-600 dark:text-blue-400 mt-0.5">
                              trafność {entry.relevanceScore}
                            </div>
                          )}
                          {customPhraseHits > 0 && (
                            <div className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5">
                              {customPhraseHits} trafień fraz
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top whitespace-nowrap">
                          <div className={`inline-flex items-center gap-1 font-medium ${statusMeta.textClass}`}>
                            <StatusIcon status={entry.status} className="w-3.5 h-3.5 shrink-0" />
                            <span>{statusMeta.shortLabel}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 align-top max-w-[240px]">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {renderMultiHighlightedText(
                              entry.fromAgent,
                              highlightTerms,
                              highlightPhrases,
                              highlightEnabled,
                            )}
                            {entry.toAgent ? (
                              <span className="text-slate-500 dark:text-slate-400 font-normal">
                                {' '}
                                →{' '}
                                {renderMultiHighlightedText(
                                  entry.toAgent,
                                  highlightTerms,
                                  highlightPhrases,
                                  highlightEnabled,
                                )}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 mt-0.5 break-words">
                            {renderMultiHighlightedText(
                              entry.content,
                              highlightTerms,
                              highlightPhrases,
                              highlightEnabled,
                            )}
                          </div>
                          {(entry.collaborationId || entry.projectId) && (
                            <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {entry.collaborationId ? (
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation()
                                    setCollaborationIdFilter(entry.collaborationId!)
                                    setShowAdvancedFilters(true)
                                  }}
                                  className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                  title="Filtruj po tym Collaboration ID"
                                >
                                  {entry.collaborationId}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation()
                                    setProjectIdFilter(entry.projectId!)
                                    setShowAdvancedFilters(true)
                                  }}
                                  className="text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                                >
                                  {entry.projectId}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top max-w-[200px]">
                          <div className={`font-medium whitespace-nowrap ${kindMeta.colorClass}`}>
                            {kindMeta.label}
                          </div>
                          {entry.tool && (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {renderMultiHighlightedText(
                                entry.tool,
                                highlightTerms,
                                highlightPhrases,
                                highlightEnabled,
                              )}
                            </div>
                          )}
                          {entry.tags.length > 0 && (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              {entry.tags.slice(0, 3).map((tag, tagIdx) => (
                                <span key={tag} className="inline-flex items-center gap-1">
                                  {tagIdx > 0 && <span aria-hidden="true">·</span>}
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation()
                                      toggleTagFilter(tag)
                                    }}
                                    className={`hover:underline cursor-pointer ${
                                      selectedTags.includes(tag)
                                        ? 'text-blue-600 dark:text-blue-400 font-semibold'
                                        : 'text-slate-600 dark:text-slate-400'
                                    }`}
                                    title={`Filtruj po tagu #${tag}`}
                                  >
                                    #{tag}
                                  </button>
                                </span>
                              ))}
                              {entry.tags.length > 3 && (
                                <span className="text-slate-400">+{entry.tags.length - 3}</span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <div>{entry.tokens > 0 ? entry.tokens.toLocaleString() : '—'}</div>
                          {entry.durationMs !== null && (
                            <div
                              className={`text-[11px] mt-0.5 ${
                                entry.durationMs >= 2000
                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                  : entry.durationMs >= 500
                                    ? 'text-amber-700 dark:text-amber-300 font-medium'
                                    : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {formatDurationMs(entry.durationMs)}
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right Detail Panel */}
        <section className="xl:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          {!selectedEntry ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Wybierz wpis z listy, aby zbadać pełny dialog, status, tagi, argumenty narzędzi MCP i artefakty podziału pracy.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <span className={`inline-flex items-center gap-1 font-semibold ${STATUS_META[selectedEntry.status].textClass}`}>
                      <StatusIcon status={selectedEntry.status} className="w-3.5 h-3.5" />
                      {STATUS_META[selectedEntry.status].label}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className={`font-semibold ${KIND_LABELS[selectedEntry.kind]?.colorClass ?? ''}`}>
                      {KIND_LABELS[selectedEntry.kind]?.label ?? selectedEntry.kind}
                    </span>
                    {selectedEntry.round !== null && (
                      <>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          Runda {selectedEntry.round}
                        </span>
                      </>
                    )}
                    {selectedEntry.turnIndex !== null && (
                      <>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          Tura #{selectedEntry.turnIndex}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium">{selectedEntry.fromAgent}</span>
                    {selectedEntry.toAgent && (
                      <>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="font-medium">{selectedEntry.toAgent}</span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {SPEAKER_ROLE_LABELS[selectedEntry.speakerRole]}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {SOURCE_LABELS[selectedEntry.source]}
                    </span>
                  </div>
                </div>

                <div className="text-right font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  <div>{formatTimestamp(selectedEntry.ts)}</div>
                  <div>
                    {selectedEntry.tokens > 0 ? `${selectedEntry.tokens.toLocaleString()} tok.` : '0 tok.'}
                    {selectedEntry.durationMs !== null
                      ? ` · ${formatDurationMs(selectedEntry.durationMs)}`
                      : ''}
                  </div>
                  {typeof selectedEntry.relevanceScore === 'number' && selectedEntry.relevanceScore > 0 && (
                    <div className="text-blue-600 dark:text-blue-400">
                      Trafność FTS: {selectedEntry.relevanceScore}
                    </div>
                  )}
                </div>
              </div>

              {/* Identifiers & Quick Actions */}
              <div className="space-y-2 text-[11px] font-mono">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">ID wpisu:</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-slate-900 dark:text-slate-100 truncate">{selectedEntry.id}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(selectedEntry.id)}
                      className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      title="Kopiuj ID wpisu"
                    >
                      {copiedId === selectedEntry.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {selectedEntry.collaborationId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Collaboration ID:</span>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-slate-900 dark:text-slate-100 truncate">
                        {selectedEntry.collaborationId}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(selectedEntry.collaborationId!)}
                        className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        title="Kopiuj Collaboration ID"
                      >
                        {copiedId === selectedEntry.collaborationId ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {selectedEntry.sessionId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Sesja MCP:</span>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-900 dark:text-slate-100">{selectedEntry.sessionId}</span>
                      <button
                        type="button"
                        onClick={() => onNavigate('timeline', selectedEntry.sessionId!)}
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-sans cursor-pointer"
                      >
                        <History className="w-3 h-3" />
                        Timeline
                      </button>
                    </div>
                  </div>
                )}

                {selectedEntry.projectId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Projekt Orkiestratora:</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('orchestrator', selectedEntry.projectId!)}
                      className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {selectedEntry.projectId}
                    </button>
                  </div>
                )}
              </div>

              {/* Tags Display + Inline Custom Tag Editor */}
              <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tagi wpisu ({selectedEntry.tags.length})
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Kliknij tag, aby filtrować
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedEntry.tags.map((tag) => {
                    const isCustom = (selectedEntry.customTags ?? []).includes(tag)
                    const isFiltered = selectedTags.includes(tag)
                    return (
                      <span
                        key={tag}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded border ${
                          isFiltered
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleTagFilter(tag)}
                          className="hover:underline cursor-pointer"
                        >
                          #{tag}
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            disabled={savingTags}
                            onClick={() => void handleRemoveCustomTag(tag)}
                            aria-label={`Usuń własny tag ${tag}`}
                            title="Usuń własny tag"
                            className="opacity-70 hover:opacity-100 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    )
                  })}
                </div>

                <form onSubmit={(ev) => void handleAddCustomTag(ev)} className="flex items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    aria-label="Dodaj własny tag do wpisu"
                    placeholder="Dodaj tag (np. reviewed, incident-p1)…"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    disabled={savingTags}
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={savingTags || !newTagInput.trim()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Dodaj tag
                  </button>
                </form>
                {tagEditError && (
                  <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">
                    {tagEditError}
                  </p>
                )}
              </div>

              {/* Content */}
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Treść komunikatu / dowód źródłowy
                </div>
                <pre className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs whitespace-pre-wrap break-words max-h-72 overflow-y-auto font-sans leading-relaxed text-slate-800 dark:text-slate-200">
                  {renderMultiHighlightedText(
                    selectedEntry.content,
                    selectedEntry.matchedTerms ?? data?.queryMeta.parsedTerms,
                    highlightPhrases,
                    highlightEnabled,
                  )}
                </pre>
              </div>

              {/* Tool args */}
              {selectedEntry.argsSummary && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Parametry narzędzia ({selectedEntry.tool ?? 'MCP'})
                  </div>
                  <pre className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-[11px] font-mono whitespace-pre-wrap break-all max-h-40 overflow-y-auto text-slate-700 dark:text-slate-300">
                    {renderMultiHighlightedText(
                      selectedEntry.argsSummary,
                      selectedEntry.matchedTerms ?? data?.queryMeta.parsedTerms,
                      highlightPhrases,
                      highlightEnabled,
                    )}
                  </pre>
                </div>
              )}

              {/* Shared memory & partition paths */}
              {(selectedEntry.sharedMemoryKeys.length > 0 || selectedEntry.partitionPaths.length > 0) && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  {selectedEntry.sharedMemoryKeys.length > 0 && (
                    <div>
                      <span className="font-medium text-slate-600 dark:text-slate-400">
                        Klucze pamięci współdzielonej:{' '}
                      </span>
                      <span className="font-mono text-slate-900 dark:text-slate-100 break-all">
                        {renderMultiHighlightedText(
                          selectedEntry.sharedMemoryKeys.join(', '),
                          selectedEntry.matchedTerms ?? data?.queryMeta.parsedTerms,
                          highlightPhrases,
                          highlightEnabled,
                        )}
                      </span>
                    </div>
                  )}
                  {selectedEntry.partitionPaths.length > 0 && (
                    <div>
                      <span className="font-medium text-slate-600 dark:text-slate-400">
                        Ścieżki podziału pracy:{' '}
                      </span>
                      <span className="font-mono text-slate-900 dark:text-slate-100 break-all">
                        {renderMultiHighlightedText(
                          selectedEntry.partitionPaths.join(', '),
                          selectedEntry.matchedTerms ?? data?.queryMeta.parsedTerms,
                          highlightPhrases,
                          highlightEnabled,
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
