import { Crosshair, Link2, Loader2, Plus, Search, Trash2, X } from 'lucide-react'
import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { D3FactSkillGraph, type GraphDiagramMode } from '../components/D3FactSkillGraph'
import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  GraphEntityKind,
  GraphFullTextHit,
  GraphFullTextSearchResponse,
  GraphRelation,
  KnowledgeEdge,
  KnowledgeNode,
  MemoryRecord,
} from '../types'

interface GraphMemoryViewProps {
  refreshSignal: number
}

const KIND_COLOR: Record<GraphEntityKind, string> = {
  skill: '#3b82f6',
  memory: '#10b981',
  reflection: '#f59e0b',
  eval: '#8b5cf6',
  trace: '#ef4444',
  task: '#06b6d4',
  run: '#6366f1',
  session: '#64748b',
  handover: '#ec4899',
}

const KIND_LABEL: Record<GraphEntityKind, string> = {
  memory: 'fakt / pamięć',
  trace: 'ślad wykonania',
  skill: 'skill',
  reflection: 'refleksja',
  eval: 'ewaluacja',
  task: 'zadanie',
  run: 'uruchomienie',
  session: 'sesja',
  handover: 'handover',
}

const SEARCH_KIND_ORDER: GraphEntityKind[] = [
  'memory',
  'trace',
  'skill',
  'reflection',
  'task',
  'eval',
  'run',
  'handover',
  'session',
]

function normalizeMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function renderHighlightedText(text: string, terms: string[]): ReactNode {
  if (!text || terms.length === 0) return text
  const normalizedTerms = Array.from(
    new Set(
      terms
        .map((t) => normalizeMatchText(t.trim()))
        .filter((t) => t.length >= 2),
    ),
  ).sort((a, b) => b.length - a.length)

  if (normalizedTerms.length === 0) return text

  // Build normalized string with index mapping back to original characters
  const origChars = Array.from(text)
  const normPieces: string[] = []
  const normToOrig: number[] = []
  let origOffset = 0
  for (const ch of origChars) {
    const norm = normalizeMatchText(ch)
    for (let i = 0; i < norm.length; i++) {
      normPieces.push(norm[i]!)
      normToOrig.push(origOffset)
    }
    origOffset += ch.length
  }
  const normStr = normPieces.join('')
  if (!normStr) return text

  const ranges: Array<[number, number]> = []
  for (const term of normalizedTerms) {
    let idx = 0
    while ((idx = normStr.indexOf(term, idx)) !== -1) {
      const origStart = normToOrig[idx]
      const endNormIdx = idx + term.length - 1
      const lastOrigStart = normToOrig[endNormIdx]
      if (origStart !== undefined && lastOrigStart !== undefined) {
        const nextOrig = normToOrig[endNormIdx + 1] ?? text.length
        ranges.push([origStart, Math.max(origStart + 1, nextOrig)])
      }
      idx += term.length
    }
  }

  if (ranges.length === 0) return text
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1])

  const merged: Array<[number, number]> = []
  for (const [start, end] of ranges) {
    const prev = merged[merged.length - 1]
    if (!prev || start > prev[1]) {
      merged.push([start, end])
    } else if (end > prev[1]) {
      prev[1] = end
    }
  }

  const out: ReactNode[] = []
  let cursor = 0
  merged.forEach(([start, end], i) => {
    if (start > cursor) {
      out.push(text.slice(cursor, start))
    }
    out.push(
      <mark
        key={`${start}-${end}-${i}`}
        className="bg-amber-300/70 dark:bg-amber-500/35 text-slate-950 dark:text-amber-100 rounded-sm px-0.5"
      >
        {text.slice(start, end)}
      </mark>,
    )
    cursor = end
  })
  if (cursor < text.length) {
    out.push(text.slice(cursor))
  }
  return out
}

export function GraphMemoryView({ refreshSignal }: GraphMemoryViewProps) {
  const [nodes, setNodes] = useState<KnowledgeNode[]>([])
  const [edges, setEdges] = useState<KnowledgeEdge[]>([])
  const [memories, setMemories] = useState<MemoryRecord[]>([])
  const [selectedRef, setSelectedRef] = useState<string | null>(null)
  const [diagramMode, setDiagramMode] = useState<GraphDiagramMode>('facts-skills')
  const [kindFilter, setKindFilter] = useState<'all' | GraphEntityKind>('all')

  // Full-text + hybrid search state
  const [searchQuery, setSearchQuery] = useState('')
  const [searchKindFilter, setSearchKindFilter] = useState<'all' | GraphEntityKind>('all')
  const [focusMatchesOnGraph, setFocusMatchesOnGraph] = useState(false)
  const [searching, setSearching] = useState(false)
  const [searchResult, setSearchResult] = useState<GraphFullTextSearchResponse | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const searchSeqRef = useRef(0)

  // New Memory Note form
  const [showNewMem, setShowNewMem] = useState(false)
  const [memKey, setMemKey] = useState('')
  const [memValue, setMemValue] = useState('')
  const [memTags, setMemTags] = useState('')

  // New Edge form
  const [showNewEdge, setShowNewEdge] = useState(false)
  const [fromRef, setFromRef] = useState('')
  const [toRef, setToRef] = useState('')
  const [edgeRelation, setEdgeRelation] = useState<GraphRelation>('relates_to')
  const [edgeNote, setEdgeNote] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    try {
      const [gRes, mRes] = await Promise.all([
        apiRequest<{ nodes: KnowledgeNode[]; edges: KnowledgeEdge[] }>('/api/graph'),
        apiRequest<{ items: MemoryRecord[] }>('/api/memory'),
      ])
      setNodes(gRes.nodes)
      setEdges(gRes.edges)
      setMemories(mRes.items)
      setSelectedRef((prev) => prev ?? gRes.nodes[0]?.ref ?? null)
      if (!fromRef && gRes.nodes[0]) setFromRef(gRes.nodes[0].ref)
      if (!toRef && gRes.nodes[1]) setToRef(gRes.nodes[1].ref)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać grafu pamięci.')
    } finally {
      setLoading(false)
    }
  }, [fromRef, toRef])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  // Keyboard shortcut "/" focuses the full-text search input when not typing in another field
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      ) {
        return
      }
      e.preventDefault()
      searchInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const runSearch = useCallback(async (rawQuery: string) => {
    const trimmed = rawQuery.trim()
    const seq = ++searchSeqRef.current
    if (!trimmed) {
      setSearchResult(null)
      setSearching(false)
      setFocusMatchesOnGraph(false)
      setSearchKindFilter('all')
      return
    }
    setSearching(true)
    try {
      const res = await apiRequest<GraphFullTextSearchResponse>('/api/graph/search', {
        method: 'POST',
        body: { query: trimmed, limit: 50 },
      })
      if (seq !== searchSeqRef.current) return
      setSearchResult(res)
      setError(null)
    } catch (err) {
      if (seq !== searchSeqRef.current) return
      setError(err instanceof Error ? err.message : 'Błąd wyszukiwania w grafie pamięci.')
    } finally {
      if (seq === searchSeqRef.current) {
        setSearching(false)
      }
    }
  }, [])

  // Debounced live full-text search as the user types
  useEffect(() => {
    const trimmed = searchQuery.trim()
    if (!trimmed) {
      searchSeqRef.current += 1
      setSearchResult(null)
      setSearching(false)
      setFocusMatchesOnGraph(false)
      setSearchKindFilter('all')
      return
    }
    const timer = window.setTimeout(() => {
      void runSearch(trimmed)
    }, 220)
    return () => window.clearTimeout(timer)
  }, [searchQuery, runSearch, refreshSignal])

  // Merge base graph nodes with any search-matched nodes (e.g. older traces/handovers) so clicks always resolve
  const allNodes = useMemo(() => {
    const map = new Map<string, KnowledgeNode>()
    for (const n of nodes) map.set(n.ref, n)
    if (searchResult?.matchedNodes) {
      for (const n of searchResult.matchedNodes) {
        if (!map.has(n.ref)) map.set(n.ref, n)
      }
    }
    return Array.from(map.values())
  }, [nodes, searchResult])

  const filteredSearchHits = useMemo(() => {
    if (!searchResult) return []
    if (searchKindFilter === 'all') return searchResult.hits
    return searchResult.hits.filter((h) => h.kind === searchKindFilter)
  }, [searchResult, searchKindFilter])

  const searchHitByRef = useMemo(() => {
    const map = new Map<string, GraphFullTextHit>()
    for (const h of searchResult?.hits ?? []) map.set(h.ref, h)
    return map
  }, [searchResult])

  const matchedRefSet = useMemo(() => new Set(filteredSearchHits.map((h) => h.ref)), [filteredSearchHits])

  const matchedClusterRefSet = useMemo(() => {
    const set = new Set<string>(matchedRefSet)
    for (const h of filteredSearchHits) {
      for (const n of h.neighbors) set.add(n.ref)
    }
    return set
  }, [filteredSearchHits, matchedRefSet])

  const matchedEdgeIdSet = useMemo(
    () => new Set(searchResult?.matchedEdgeIds ?? []),
    [searchResult],
  )

  const visibleNodes = useMemo(() => {
    let pool = diagramMode === 'facts-skills' || kindFilter === 'all'
      ? allNodes
      : allNodes.filter((n) => n.kind === kindFilter)
    if (searchResult && focusMatchesOnGraph && matchedClusterRefSet.size > 0) {
      pool = pool.filter((n) => matchedClusterRefSet.has(n.ref))
    }
    if (searchResult && matchedRefSet.size > 0) {
      const matched: KnowledgeNode[] = []
      const neighbors: KnowledgeNode[] = []
      const rest: KnowledgeNode[] = []
      for (const n of pool) {
        if (matchedRefSet.has(n.ref)) matched.push(n)
        else if (matchedClusterRefSet.has(n.ref)) neighbors.push(n)
        else rest.push(n)
      }
      return [...matched, ...neighbors, ...rest].slice(0, 60)
    }
    return pool.slice(0, 60)
  }, [allNodes, diagramMode, kindFilter, searchResult, focusMatchesOnGraph, matchedRefSet, matchedClusterRefSet])

  const selectedNode = allNodes.find((n) => n.ref === selectedRef) ?? null
  const selectedSearchHit = selectedRef ? searchHitByRef.get(selectedRef) ?? null : null
  const selectedMemoryRecord =
    selectedNode?.kind === 'memory' ? memories.find((m) => m.key === selectedNode.id) ?? null : null

  const connectedEdges = useMemo(() => {
    if (!selectedRef) return []
    return edges.filter((e) => `${e.fromKind}:${e.fromId}` === selectedRef || `${e.toKind}:${e.toId}` === selectedRef)
  }, [edges, selectedRef])

  const activeHighlightTerms = useMemo(() => searchResult?.terms ?? [], [searchResult])

  const filteredMemories = useMemo(() => {
    const q = searchQuery.trim()
    if (!q) return memories
    const terms = (searchResult?.terms ?? q.split(/\s+/))
      .map((t) => normalizeMatchText(t))
      .filter(Boolean)
    if (terms.length === 0) return memories
    return memories.filter((m) => {
      const safeTags = Array.isArray(m.tags) ? m.tags : []
      const safeAuthors = Array.isArray(m.authors) ? m.authors : []
      const hay = normalizeMatchText(`${m.key} ${m.value} ${safeTags.join(' ')} ${safeAuthors.join(' ')}`)
      return terms.some((term) => hay.includes(term))
    })
  }, [memories, searchQuery, searchResult])

  function handleHybridSearch(e: FormEvent) {
    e.preventDefault()
    void runSearch(searchQuery)
  }

  function handleClearSearch() {
    setSearchQuery('')
    setSearchResult(null)
    setSearchKindFilter('all')
    setFocusMatchesOnGraph(false)
    searchInputRef.current?.focus()
  }

  function handleSelectFromSearch(ref: string, kind: GraphEntityKind) {
    setSelectedRef(ref)
    if (diagramMode === 'facts-skills' && kind !== 'memory' && kind !== 'skill') {
      setDiagramMode('all')
    }
    if (kindFilter !== 'all' && kindFilter !== kind) {
      setKindFilter('all')
    }
  }

  async function handleSaveMemory(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    if (!memKey.trim() || !memValue.trim()) {
      setError('Podaj klucz oraz treść notatki pamięci.')
      return
    }
    try {
      const tags = memTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
      await apiRequest('/api/memory', {
        method: 'POST',
        body: { key: memKey.trim(), value: memValue.trim(), tags },
      })
      setShowNewMem(false)
      setMemKey('')
      setMemValue('')
      setMemTags('')
      await loadData()
      setFeedback('Zapisano trwałą notatkę pamięci (współdzieloną między wszystkimi agentami).')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać notatki.')
    }
  }

  async function handleDeleteMemory(key: string) {
    try {
      await apiRequest(`/api/memory?key=${encodeURIComponent(key)}`, { method: 'DELETE' })
      await loadData()
      setFeedback(`Usunięto notatkę "${key}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd usuwania notatki.')
    }
  }

  async function handleCreateEdge(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    const [fromKind, ...fromRest] = fromRef.split(':')
    const [toKind, ...toRest] = toRef.split(':')
    if (!fromKind || !toKind || fromRest.length === 0 || toRest.length === 0) {
      setError('Wybierz oba węzły grafu.')
      return
    }
    try {
      await apiRequest('/api/graph/edges', {
        method: 'POST',
        body: {
          fromKind,
          fromId: fromRest.join(':'),
          toKind,
          toId: toRest.join(':'),
          relation: edgeRelation,
          note: edgeNote.trim() || undefined,
        },
      })
      setShowNewEdge(false)
      setEdgeNote('')
      await loadData()
      setFeedback('Dodano krawędź proweniencji w grafie wiedzy.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się dodać powiązania.')
    }
  }

  async function handleDeleteEdge(id: string) {
    try {
      await apiRequest(`/api/graph/edges/${encodeURIComponent(id)}`, { method: 'DELETE' })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd usuwania krawędzi.')
    }
  }

  return (
    <div className="space-y-5">
      {/* Toolbar: Full-Text & Hybrid Search + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={handleHybridSearch} className="flex items-center gap-2 flex-1 min-w-[280px] max-w-2xl">
          <div className="relative flex-1">
            {searching ? (
              <Loader2 className="w-4 h-4 text-blue-500 animate-spin absolute left-3 top-2 pointer-events-none" />
            ) : (
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2 pointer-events-none" />
            )}
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) {
                  e.preventDefault()
                  handleClearSearch()
                }
              }}
              aria-label="Wyszukiwanie pełnotekstowe w grafie pamięci"
              placeholder='Szukaj pełnotekstowo: fakty, ślady wykonań, skille, relacje… ("fraza", skrót /)'
              className="w-full pl-9 pr-8 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Wyczyść wyszukiwanie"
                onClick={handleClearSearch}
                className="absolute right-2 top-1.5 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
          >
            Szukaj
          </button>
        </form>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNewEdge((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" /> Powiąż encje
          </button>
          <button
            type="button"
            onClick={() => setShowNewMem((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Nowa notatka pamięci
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Full-Text & Interconnected Graph Search Results */}
      {searchResult && (
        <section className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">
                Wyniki pełnotekstowe dla „{searchResult.query}” ({searchResult.total})
              </span>
              <span className="text-[11px] font-mono text-slate-500">
                · {searchResult.semanticUsed ? 'pełnotekstowe + embeddingi' : 'indeks pełnotekstowy grafu'}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setFocusMatchesOnGraph((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                  focusMatchesOnGraph
                    ? 'bg-amber-500/15 border-amber-500/60 text-amber-700 dark:text-amber-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                {focusMatchesOnGraph ? 'Pokaż cały graf' : 'Skup graf na trafieniach'}
              </button>
              <button
                type="button"
                onClick={handleClearSearch}
                className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Wyczyść
              </button>
            </div>
          </div>

          {/* Entity-kind facet tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSearchKindFilter('all')}
              className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer border ${
                searchKindFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              wszystkie ({searchResult.hits.length})
            </button>
            {SEARCH_KIND_ORDER.filter((kind) => (searchResult.countsByKind[kind] ?? 0) > 0).map((kind) => {
              const count = searchResult.countsByKind[kind] ?? 0
              const active = searchKindFilter === kind
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setSearchKindFilter(kind)}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer border ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: KIND_COLOR[kind] }}
                  />
                  {KIND_LABEL[kind]} ({count})
                </button>
              )
            })}
          </div>

          {filteredSearchHits.length === 0 ? (
            <p className="text-slate-500 py-2">
              Brak dopasowań pełnotekstowych dla wybranego filtra. Spróbuj krótszej frazy lub przełącz na „wszystkie”.
            </p>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
              {filteredSearchHits.map((hit) => {
                const isSelected = hit.ref === selectedRef
                return (
                  <div
                    key={hit.ref}
                    className={`p-3 rounded-md border transition-colors ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/25'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B0F17]/60 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectFromSearch(hit.ref, hit.kind)}
                        className="text-left min-w-0 flex-1 cursor-pointer group"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: KIND_COLOR[hit.kind] }}
                          />
                          <span className="text-[10px] font-mono uppercase tracking-wide text-slate-500">
                            {KIND_LABEL[hit.kind]}
                          </span>
                          <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 group-hover:underline break-all">
                            {renderHighlightedText(hit.label, activeHighlightTerms)}
                          </span>
                        </div>
                      </button>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                        score {hit.score}
                      </span>
                    </div>

                    {hit.excerpt && (
                      <p className="text-slate-700 dark:text-slate-300 mt-1.5 leading-relaxed break-words">
                        {renderHighlightedText(hit.excerpt, activeHighlightTerms)}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-mono text-slate-500">
                      <span>pola: {hit.matchedFields.join(', ')}</span>
                      <span>· powiązania: {hit.degree}</span>
                      <span>· {formatTimestamp(hit.updatedAt)}</span>
                    </div>

                    {hit.neighbors.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap gap-1.5">
                        {hit.neighbors.slice(0, 4).map((neighbor, idx) => (
                          <button
                            key={`${neighbor.ref}-${neighbor.relation}-${idx}`}
                            type="button"
                            onClick={() => handleSelectFromSearch(neighbor.ref, neighbor.kind)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-blue-500 text-[10px] font-mono text-slate-700 dark:text-slate-300 cursor-pointer"
                            title={neighbor.note ?? `${neighbor.relation} (${neighbor.ref})`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: KIND_COLOR[neighbor.kind] }}
                            />
                            <span className="text-slate-500">{neighbor.direction === 'out' ? '→' : '←'}</span>
                            <span>{neighbor.relation}</span>
                            <span className="text-blue-600 dark:text-blue-400 truncate max-w-[140px]">
                              {neighbor.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {searchResult.semanticUsed && searchResult.semanticHits.length > 0 && (
            <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800">
              <p className="text-slate-500 font-medium mb-1.5">
                Dodatkowe trafienia semantyczne ({searchResult.semanticHits.length}):
              </p>
              <div className="flex flex-wrap gap-2">
                {searchResult.semanticHits.map((h) => (
                  <button
                    key={h.ref}
                    type="button"
                    onClick={() => setSelectedRef(h.ref)}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-800 hover:border-blue-500 text-left cursor-pointer"
                  >
                    <span className="font-mono text-blue-600 dark:text-blue-400">
                      {h.title} ({Math.round(h.similarity * 100)}%)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {showNewMem && (
        <form onSubmit={handleSaveMemory} className="p-5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold">Dodaj lub zaktualizuj notatkę pamięci</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              value={memKey}
              onChange={(e) => setMemKey(e.target.value)}
              placeholder="Klucz, np. architecture/auth-contract"
              className="px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
            <input
              type="text"
              value={memTags}
              onChange={(e) => setMemTags(e.target.value)}
              placeholder="Tagi po przecinku, np. security, api"
              className="px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
          </div>
          <textarea
            rows={4}
            value={memValue}
            onChange={(e) => setMemValue(e.target.value)}
            placeholder="Treść ustalenia lub reguły…"
            className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewMem(false)} className="px-3 py-1.5 text-xs cursor-pointer">Anuluj</button>
            <button type="submit" className="px-4 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white cursor-pointer">Zapisz notatkę</button>
          </div>
        </form>
      )}

      {showNewEdge && (
        <form onSubmit={handleCreateEdge} className="p-5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold">Utwórz relację przyczynową lub wiedzową w grafie</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={fromRef}
              onChange={(e) => setFromRef(e.target.value)}
              className="px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              {allNodes.map((n) => (
                <option key={n.ref} value={n.ref}>[{n.kind}] {n.label}</option>
              ))}
            </select>
            <select
              value={edgeRelation}
              onChange={(e) => setEdgeRelation(e.target.value as GraphRelation)}
              className="px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              <option value="derived_from_trace">derived_from_trace</option>
              <option value="improves_skill">improves_skill</option>
              <option value="validates_skill">validates_skill</option>
              <option value="evidences_finding">evidences_finding</option>
              <option value="relates_to">relates_to</option>
              <option value="blocks_task">blocks_task</option>
              <option value="authored_in_session">authored_in_session</option>
            </select>
            <select
              value={toRef}
              onChange={(e) => setToRef(e.target.value)}
              className="px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              {allNodes.map((n) => (
                <option key={n.ref} value={n.ref}>[{n.kind}] {n.label}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="text"
              value={edgeNote}
              onChange={(e) => setEdgeNote(e.target.value)}
              placeholder="Opcjonalny opis relacji…"
              className="flex-1 px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
            <button type="submit" className="px-4 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white cursor-pointer">
              Dodaj krawędź
            </button>
          </div>
        </form>
      )}

      {/* Interactive D3.js Node-Link Diagram + Selected Node Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                {diagramMode === 'facts-skills'
                  ? 'Diagram połączeń: Fakty ↔ Skille (D3.js)'
                  : `Mapa proweniencji (${allNodes.length} węzłów · ${edges.length} relacji)`}
                {searchResult && matchedRefSet.size > 0 && (
                  <span className="ml-2 text-xs font-mono font-normal text-amber-600 dark:text-amber-400">
                    · {matchedRefSet.size} trafień
                  </span>
                )}
              </h2>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setDiagramMode('facts-skills')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    diagramMode === 'facts-skills'
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Fakty ↔ Skille
                </button>
                <button
                  type="button"
                  onClick={() => setDiagramMode('all')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    diagramMode === 'all'
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Wszystkie encje
                </button>
              </div>
            </div>

            {diagramMode === 'all' && (
              <div className="flex flex-wrap gap-1">
                {(['all', 'skill', 'memory', 'trace', 'reflection', 'eval', 'task', 'handover'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindFilter(k)}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                      kindFilter === k
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            )}
          </div>

          {loading ? (
            <div className="h-[420px] animate-pulse bg-slate-100 dark:bg-slate-800/40" />
          ) : (
            <D3FactSkillGraph
              nodes={visibleNodes}
              edges={edges}
              mode={diagramMode}
              selectedRef={selectedRef}
              onSelectRef={setSelectedRef}
              matchedRefSet={matchedRefSet}
              matchedClusterRefSet={matchedClusterRefSet}
              matchedEdgeIdSet={matchedEdgeIdSet}
              searchActive={searchResult !== null}
              kindColors={KIND_COLOR}
            />
          )}
        </section>

        {/* Selected Node Details & Edges */}
        <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          {!selectedNode ? (
            <p className="text-xs text-slate-500">Kliknij dowolny węzeł na grafie lub wynik wyszukiwania, aby przejrzeć jego relacje przyczynowe.</p>
          ) : (
            <>
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: KIND_COLOR[selectedNode.kind] }}
                  />
                  <p className="text-[11px] font-mono text-slate-500 break-all">
                    {KIND_LABEL[selectedNode.kind]} · {selectedNode.id}
                  </p>
                </div>
                <h3 className="text-sm font-semibold mt-1 break-words">
                  {renderHighlightedText(selectedNode.label, activeHighlightTerms)}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 break-words">
                  {renderHighlightedText(selectedNode.subtitle, activeHighlightTerms)}
                </p>
                {selectedSearchHit && (
                  <div className="mt-2.5 p-2.5 rounded-md bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 text-xs space-y-1">
                    <p className="text-[10px] font-mono text-amber-800 dark:text-amber-300">
                      Dopasowanie pełnotekstowe · pola: {selectedSearchHit.matchedFields.join(', ')} · score {selectedSearchHit.score}
                    </p>
                    <p className="text-slate-800 dark:text-slate-200 break-words">
                      {renderHighlightedText(selectedSearchHit.excerpt, activeHighlightTerms)}
                    </p>
                  </div>
                )}
                {selectedMemoryRecord && (
                  <div className="mt-2.5 p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <p className="text-[10px] font-mono text-slate-500">Pełna treść faktu:</p>
                    <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">
                      {renderHighlightedText(selectedMemoryRecord.value, activeHighlightTerms)}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold">Połączone krawędzie ({connectedEdges.length})</h4>
                {connectedEdges.length === 0 ? (
                  <p className="text-xs text-slate-500">Ten węzeł nie ma jeszcze jawnych krawędzi relacji.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md text-xs">
                    {connectedEdges.map((edge) => {
                      const from = `${edge.fromKind}:${edge.fromId}`
                      const to = `${edge.toKind}:${edge.toId}`
                      const isOutgoing = from === selectedRef
                      const otherRef = isOutgoing ? to : from
                      const otherNode = allNodes.find((n) => n.ref === otherRef)
                      const isMatchedEdge = matchedEdgeIdSet.has(edge.id)
                      return (
                        <div
                          key={edge.id}
                          className={`p-2.5 flex items-start justify-between gap-2 ${
                            isMatchedEdge ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-mono text-[11px] text-slate-500">
                              {isOutgoing ? '→' : '←'} {renderHighlightedText(edge.relation, activeHighlightTerms)}
                            </p>
                            <button
                              type="button"
                              onClick={() => setSelectedRef(otherRef)}
                              className="font-mono text-xs text-blue-600 dark:text-blue-400 hover:underline break-all text-left cursor-pointer"
                            >
                              {otherNode ? `[${otherNode.kind}] ${otherNode.label}` : otherRef}
                            </button>
                            {edge.note && (
                              <p className="text-[11px] text-slate-500 mt-0.5 break-words">
                                {renderHighlightedText(edge.note, activeHighlightTerms)}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            aria-label="Usuń krawędź"
                            onClick={() => handleDeleteEdge(edge.id)}
                            className="p-1 text-slate-400 hover:text-red-500 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Durable Memory Notes Table */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            Współdzielone notatki pamięci trwałej (
            {searchQuery.trim() ? `${filteredMemories.length} z ${memories.length}` : memories.length})
          </h2>
          {searchQuery.trim() && (
            <span className="text-[11px] font-mono text-slate-500">
              Filtr aktywny: „{searchQuery.trim()}”
            </span>
          )}
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {filteredMemories.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              {searchQuery.trim()
                ? 'Brak notatek pamięci pasujących do wyszukiwanej frazy.'
                : 'Brak zapisanych notatek pamięci.'}
            </div>
          ) : (
            filteredMemories.map((m) => (
              <div key={m.key} className="px-5 py-3.5 flex items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedRef(`memory:${m.key}`)}
                    className="text-xs font-semibold font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {renderHighlightedText(m.key, activeHighlightTerms)}
                  </button>
                  <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">
                    {renderHighlightedText(m.value, activeHighlightTerms)}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono">
                    Tagi: {(Array.isArray(m.tags) ? m.tags : []).join(', ') || 'brak'} · Autorzy: {(Array.isArray(m.authors) ? m.authors : []).join(', ') || '—'} · {formatTimestamp(m.updatedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Usuń notatkę ${m.key}`}
                  onClick={() => handleDeleteMemory(m.key)}
                  className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}
