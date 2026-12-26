import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useViewSearchField } from '../lib/view-state'
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  GitBranch,
  History,
  Layers,
  Link2,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Route,
  Search,
  SkipBack,
  SkipForward,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { type FormEvent, lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'

const TeamMemoryGovernancePanel = lazy(() => import('../components/TeamMemoryGovernancePanel'))

import {
  D3FactSkillGraph,
  KIND_DOT_CLASS,
  computeHierarchicalSemanticClusters,
  type GraphDiagramMode,
} from '../components/D3FactSkillGraph'
import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  AgentTimelineSessionDetail,
  GraphEntityKind,
  GraphFullTextHit,
  GraphFullTextSearchResponse,
  GraphRelation,
  KnowledgeEdge,
  KnowledgeNode,
  MemoryRecord,
  NavSection,
  TimelineFrame,
  TimelineMemoryEntrySnapshot,
  TimelineSessionSummary,
} from '../types'

interface GraphMemoryViewProps {
  initialSessionId?: string | null
  refreshSignal: number
  onNavigate?: (section: NavSection, entityId?: string) => void
}

const KIND_COLOR: Record<GraphEntityKind, string> = {
  skill: 'var(--chart-1)',
  memory: 'var(--chart-3)',
  reflection: 'var(--chart-4)',
  eval: 'var(--chart-2)',
  trace: 'var(--chart-5)',
  task: 'var(--chart-2)',
  run: 'var(--chart-2)',
  session: 'var(--muted)',
  handover: 'var(--chart-6)',
}

const KIND_LABEL: Record<GraphEntityKind, string> = {
  memory: __t('fakt-pamiec-jye3g3'),
  trace: __t('slad-wykonania-tmltzy'),
  skill: 'skill',
  reflection: __t('refleksja-n8b08u'),
  eval: __t('ewaluacja-0ganly'),
  task: __t('zadanie-cldwql'),
  run: __t('uruchomienie-1ulb10'),
  session: __t('sesja-7ub69n'),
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

const FRAME_KIND_LABEL: Record<TimelineFrame['kind'], string> = {
  session_start: __t('start-sesji-lsx6hn'),
  thought: __t('rozumowanie-5h2m7h'),
  tool_call: __t('wywolanie-narzedzia-sekdyy'),
  approval_wait: __t('oczekiwanie-na-zgode-1wv7bw'),
  tool_result: __t('wynik-narzedzia-4def0l'),
  error: __t('blad-wykonania-3lutzp'),
  final_answer: __t('odpowiedz-koncowa-cr1vaw'),
  reflection: __t('raport-refleksji-phpnh2'),
  session_end: __t('koniec-sesji-nm4puu'),
}

function normalizeMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function parseSafeTimeMs(iso: string | null | undefined): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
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
        className="bg-warn/80 text-on-accent rounded-sm px-0.5"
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

export function GraphMemoryView({
  initialSessionId = null,
  refreshSignal,
  onNavigate,
}: GraphMemoryViewProps) {
  const [nodes, setNodes] = useState<KnowledgeNode[]>([])
  const [edges, setEdges] = useState<KnowledgeEdge[]>([])
  const [memories, setMemories] = useState<MemoryRecord[]>([])
  const [selectedRef, setSelectedRef] = useState<string | null>(null)
  const [diagramMode, setDiagramMode] = useState<GraphDiagramMode>('facts-skills')
  const [kindFilter, setKindFilter] = useState<'all' | GraphEntityKind>('all')
  const [selectedTagFilters, setSelectedTagFilters] = useState<string[]>([])
  const [tagFilterScope, setTagFilterScope] = useState<'filter' | 'highlight'>('filter')
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null)

  // Timeline Mode state (integrated with AgentTimelineDebuggerView backend contracts)
  const [timelineMode, setTimelineMode] = useState<boolean>(Boolean(initialSessionId))
  const [timelineScope, setTimelineScope] = useState<'session' | 'global'>('session')
  const [sessionNodeScope, setSessionNodeScope] = useState<'cumulative' | 'session-only'>('cumulative')
  const [timelineSessions, setTimelineSessions] = useState<TimelineSessionSummary[]>([])
  const [selectedTimelineSessionId, setSelectedTimelineSessionId] = useState<string>(initialSessionId ?? '')
  const [timelineDetail, setTimelineDetail] = useState<AgentTimelineSessionDetail | null>(null)
  const [timelineFrameIndex, setTimelineFrameIndex] = useState<number>(0)
  const [timelinePlaying, setTimelinePlaying] = useState<boolean>(false)
  const [loadingTimelineSessions, setLoadingTimelineSessions] = useState<boolean>(false)
  const [loadingTimelineDetail, setLoadingTimelineDetail] = useState<boolean>(false)
  const [timelineError, setTimelineError] = useState<string | null>(null)

  // Global chronological cutoff index (when timelineScope === 'global')
  const [globalCutoffIdx, setGlobalCutoffIdx] = useState<number | null>(null)

  // Full-text + hybrid search state
  const [searchQuery, setSearchQuery] = useViewSearchField()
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

  // Activate Timeline Mode automatically if navigated with a session/run ID from AgentTimelineDebuggerView
  useEffect(() => {
    if (initialSessionId) {
      setTimelineMode(true)
      setTimelineScope('session')
      setSelectedTimelineSessionId(initialSessionId)
      setTimelinePlaying(false)
    }
  }, [initialSessionId])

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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-grafu-2r10f9'))
    } finally {
      setLoading(false)
    }
  }, [fromRef, toRef])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  // Load Timeline Debugger sessions when Timeline Mode is active
  const loadTimelineSessions = useCallback(async () => {
    setLoadingTimelineSessions(true)
    try {
      const res = await apiRequest<{ sessions: TimelineSessionSummary[] }>('/api/timeline/sessions?limit=50')
      setTimelineSessions(res.sessions)
      setTimelineError(null)
      if (res.sessions.length > 0) {
        setSelectedTimelineSessionId((prev) => prev || res.sessions[0]!.sessionId)
      }
    } catch (err) {
      setTimelineError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-sesji-36g6uz'))
    } finally {
      setLoadingTimelineSessions(false)
    }
  }, [])

  const loadTimelineDetail = useCallback(async (sessionId: string, jumpToEnd = false) => {
    if (!sessionId) {
      setTimelineDetail(null)
      return
    }
    setLoadingTimelineDetail(true)
    try {
      const res = await apiRequest<AgentTimelineSessionDetail>(
        `/api/timeline/sessions/${encodeURIComponent(sessionId)}`,
      )
      setTimelineDetail(res)
      setTimelineError(null)
      if (jumpToEnd) {
        setTimelineFrameIndex(Math.max(0, res.frames.length - 1))
      } else {
        setTimelineFrameIndex((prev) => Math.min(prev, Math.max(0, res.frames.length - 1)))
      }
    } catch (err) {
      setTimelineError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-klatek-2vxih7'))
    } finally {
      setLoadingTimelineDetail(false)
    }
  }, [])

  useEffect(() => {
    if (!timelineMode) {
      setTimelinePlaying(false)
      return
    }
    void loadTimelineSessions()
  }, [timelineMode, loadTimelineSessions, refreshSignal])

  useEffect(() => {
    if (!timelineMode || timelineScope !== 'session' || !selectedTimelineSessionId) return
    void loadTimelineDetail(selectedTimelineSessionId, true)
  }, [timelineMode, timelineScope, selectedTimelineSessionId, loadTimelineDetail])

  // Silent SSE refresh for active timeline session without resetting scrubber
  useEffect(() => {
    if (!timelineMode || timelineScope !== 'session' || !selectedTimelineSessionId || refreshSignal === 0) return
    void loadTimelineDetail(selectedTimelineSessionId, false)
  }, [refreshSignal, timelineMode, timelineScope, selectedTimelineSessionId, loadTimelineDetail])

  const timelineFrames = timelineDetail?.frames ?? []
  const safeTimelineFrameIdx =
    timelineFrames.length > 0 ? Math.min(timelineFrameIndex, timelineFrames.length - 1) : 0
  const currentTimelineFrame: TimelineFrame | null = timelineFrames[safeTimelineFrameIdx] ?? null

  // Playback timer for Timeline Mode scrubber
  useEffect(() => {
    if (!timelinePlaying || !timelineMode || timelineScope !== 'session' || timelineFrames.length <= 1) return
    const timer = window.setInterval(() => {
      setTimelineFrameIndex((prev) => {
        if (prev >= timelineFrames.length - 1) {
          setTimelinePlaying(false)
          return prev
        }
        return prev + 1
      })
    }, 850)
    return () => window.clearInterval(timer)
  }, [timelinePlaying, timelineMode, timelineScope, timelineFrames.length])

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
      setError(err instanceof Error ? err.message : __t('blad-wyszukiwania-w-grafie-pamieci-fv2v57'))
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

  // Merge base graph nodes with search-matched nodes AND any transient step memory nodes from Timeline Debugger
  const frameMemoryByKey = useMemo(() => {
    const map = new Map<string, TimelineMemoryEntrySnapshot>()
    if (!timelineMode || timelineScope !== 'session' || !currentTimelineFrame) return map
    for (const mem of currentTimelineFrame.memorySnapshot) {
      map.set(mem.key, mem)
    }
    return map
  }, [timelineMode, timelineScope, currentTimelineFrame])

  const allNodes = useMemo(() => {
    const map = new Map<string, KnowledgeNode>()
    for (const n of nodes) map.set(n.ref, n)
    if (searchResult?.matchedNodes) {
      for (const n of searchResult.matchedNodes) {
        if (!map.has(n.ref)) map.set(n.ref, n)
      }
    }
    // Overlay/materialize working-memory entries from the active Timeline Debugger frame
    if (timelineMode && timelineScope === 'session' && currentTimelineFrame) {
      for (const mem of currentTimelineFrame.memorySnapshot) {
        if (mem.changeKind === 'deleted') continue
        const ref = `memory:${mem.key}`
        const existing = map.get(ref)
        map.set(ref, {
          ref,
          kind: 'memory',
          id: mem.key,
          label: mem.key,
          subtitle: mem.valuePreview.replace(/\s+/g, ' ').slice(0, 120),
          updatedAt: mem.updatedAt || currentTimelineFrame.ts,
          degree: existing?.degree ?? 0,
        })
      }
    }
    return Array.from(map.values())
  }, [nodes, searchResult, timelineMode, timelineScope, currentTimelineFrame])

  // Global chronological timestamps across graph nodes & edges for 'global' Timeline Mode
  const globalChronoTimestamps = useMemo(() => {
    const set = new Set<string>()
    for (const n of nodes) {
      if (parseSafeTimeMs(n.updatedAt) !== null) set.add(n.updatedAt)
    }
    for (const e of edges) {
      if (parseSafeTimeMs(e.createdAt) !== null) set.add(e.createdAt)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [nodes, edges])

  const safeGlobalCutoffIdx = useMemo(() => {
    if (globalChronoTimestamps.length === 0) return 0
    if (globalCutoffIdx === null) return globalChronoTimestamps.length - 1
    return Math.max(0, Math.min(globalCutoffIdx, globalChronoTimestamps.length - 1))
  }, [globalChronoTimestamps, globalCutoffIdx])

  const activeTimelineCutoffIso = useMemo(() => {
    if (!timelineMode) return null
    if (timelineScope === 'session') {
      return currentTimelineFrame?.ts ?? null
    }
    return globalChronoTimestamps[safeGlobalCutoffIdx] ?? null
  }, [timelineMode, timelineScope, currentTimelineFrame, globalChronoTimestamps, safeGlobalCutoffIdx])

  const activeTimelineCutoffMs = useMemo(
    () => parseSafeTimeMs(activeTimelineCutoffIso),
    [activeTimelineCutoffIso],
  )

  // Edges visible at the active point on the timeline
  const visibleEdges = useMemo(() => {
    if (!timelineMode || activeTimelineCutoffMs === null) return edges
    return edges.filter((e) => {
      const ms = parseSafeTimeMs(e.createdAt)
      return ms === null || ms <= activeTimelineCutoffMs
    })
  }, [edges, timelineMode, activeTimelineCutoffMs])

  // Session-specific participant node refs up to currentTimelineFrame (from AgentTimelineDebuggerView data)
  const timelineSessionParticipantRefs = useMemo(() => {
    const refs = new Set<string>()
    if (!timelineMode || timelineScope !== 'session' || !timelineDetail || !currentTimelineFrame) {
      return refs
    }
    const frameMs = parseSafeTimeMs(currentTimelineFrame.ts)

    // 1. Working memory keys present at this step (excluding deleted keys)
    for (const mem of currentTimelineFrame.memorySnapshot) {
      if (mem.changeKind !== 'deleted') {
        refs.add(`memory:${mem.key}`)
      }
    }

    // 2. Trace nodes executed in frames [0 .. safeTimelineFrameIdx]
    for (let i = 0; i <= safeTimelineFrameIdx; i += 1) {
      const f = timelineFrames[i]
      if (f?.traceId) {
        refs.add(`trace:${f.traceId}`)
      }
    }

    // 3. Session, Run, and pinned Skill from AgentTimelineSessionDetail
    refs.add(`session:${timelineDetail.sessionId}`)
    if (timelineDetail.run) {
      refs.add(`run:${timelineDetail.run.id}`)
      if (timelineDetail.run.skillSlug) {
        refs.add(`skill:${timelineDetail.run.skillSlug}`)
      }
    }

    // 4. Reflections generated at or before currentTimelineFrame.ts
    for (const refReport of timelineDetail.reflections) {
      const rMs = parseSafeTimeMs(refReport.createdAt)
      if (frameMs === null || rMs === null || rMs <= frameMs) {
        refs.add(`reflection:${refReport.id}`)
      }
    }

    // 5. Include 1-hop connected skills/tasks/memories via visibleEdges so Facts <-> Skills bridges remain intact
    for (const edge of visibleEdges) {
      const from = `${edge.fromKind}:${edge.fromId}`
      const to = `${edge.toKind}:${edge.toId}`
      if (refs.has(from)) refs.add(to)
      else if (refs.has(to)) refs.add(from)
    }

    return refs
  }, [timelineMode, timelineScope, timelineDetail, currentTimelineFrame, safeTimelineFrameIdx, timelineFrames, visibleEdges])

  // Nodes mutated or executed directly in the current timeline step (highlighted with halo ring on D3 graph)
  const timelineCurrentStepRefs = useMemo(() => {
    const refs = new Set<string>()
    if (!timelineMode) return refs
    if (timelineScope === 'session' && currentTimelineFrame) {
      for (const mem of currentTimelineFrame.memorySnapshot) {
        if (mem.changedInCurrentStep && mem.changeKind !== 'deleted') {
          refs.add(`memory:${mem.key}`)
        }
      }
      if (currentTimelineFrame.traceId) {
        refs.add(`trace:${currentTimelineFrame.traceId}`)
      }
      if (currentTimelineFrame.kind === 'session_start' && timelineDetail?.run?.skillSlug) {
        refs.add(`skill:${timelineDetail.run.skillSlug}`)
      }
      return refs
    }
    if (timelineScope === 'global' && activeTimelineCutoffIso) {
      for (const n of allNodes) {
        if (n.updatedAt === activeTimelineCutoffIso) {
          refs.add(n.ref)
        }
      }
    }
    return refs
  }, [timelineMode, timelineScope, currentTimelineFrame, timelineDetail, activeTimelineCutoffIso, allNodes])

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

  const memoriesByKey = useMemo(() => {
    const map = new Map<string, MemoryRecord>()
    for (const m of memories) {
      map.set(m.key, m)
    }
    return map
  }, [memories])

  // Extract available tags across durable memories, timeline step snapshots, and node semantic domains
  const availableTagFacets = useMemo(() => {
    const counts = new Map<string, number>()
    for (const mem of memories) {
      if (Array.isArray(mem.tags)) {
        for (const rawTag of mem.tags) {
          const clean = rawTag.trim().toLowerCase()
          if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1)
        }
      }
    }
    for (const snap of frameMemoryByKey.values()) {
      if (Array.isArray(snap.tags)) {
        for (const rawTag of snap.tags) {
          const clean = rawTag.trim().toLowerCase()
          if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1)
        }
      }
    }
    // Ensure core semantic tags from skills/traces are also available for tag filtering even if few memory tags exist
    const coreDomainTags = ['security', 'mcp', 'memory', 'eval', 'workflow', 'sandbox']
    for (const domTag of coreDomainTags) {
      if (!counts.has(domTag)) {
        const matchCount = allNodes.filter((n) =>
          normalizeMatchText(`${n.id} ${n.label} ${n.subtitle}`).includes(domTag),
        ).length
        if (matchCount > 0) {
          counts.set(domTag, matchCount)
        }
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, 14)
  }, [memories, frameMemoryByKey, allNodes])

  const toggleTagFilter = useCallback((tag: string) => {
    const clean = tag.trim().toLowerCase()
    setSelectedTagFilters((prev) =>
      prev.includes(clean) ? prev.filter((t) => t !== clean) : [...prev, clean],
    )
  }, [])

  // Compute tag-matched nodes and their connected 1-hop/2-hop provenance path highlights
  const tagFilterAnalysis = useMemo(() => {
    const directMatchedRefs = new Set<string>()
    const pathConnectedRefs = new Set<string>()
    const pathEdgeIds = new Set<string>()

    if (selectedTagFilters.length === 0) {
      return { directMatchedRefs, pathConnectedRefs, pathEdgeIds }
    }

    const activeTagsNorm = selectedTagFilters.map((t) => normalizeMatchText(t))

    for (const n of allNodes) {
      let nodeMatchesTag = false
      if (n.kind === 'memory') {
        const memRec = memoriesByKey.get(n.id)
        const snapRec = frameMemoryByKey.get(n.id)
        const tagsList = [
          ...(Array.isArray(memRec?.tags) ? memRec.tags : []),
          ...(Array.isArray(snapRec?.tags) ? snapRec.tags : []),
        ].map((t) => normalizeMatchText(t))
        if (activeTagsNorm.some((tag) => tagsList.some((mt) => mt === tag || mt.includes(tag)))) {
          nodeMatchesTag = true
        }
      }
      if (!nodeMatchesTag) {
        const hay = normalizeMatchText(`${n.id} ${n.label} ${n.subtitle}`)
        if (activeTagsNorm.some((tag) => hay.includes(tag))) {
          nodeMatchesTag = true
        }
      }
      if (nodeMatchesTag) {
        directMatchedRefs.add(n.ref)
        pathConnectedRefs.add(n.ref)
      }
    }

    // 1-hop & 2-hop provenance path expansion across visibleEdges so animated path highlights trace facts <-> traces <-> skills
    const oneHopNeighbors = new Set<string>()
    for (const e of visibleEdges) {
      const from = `${e.fromKind}:${e.fromId}`
      const to = `${e.toKind}:${e.toId}`
      if (directMatchedRefs.has(from) || directMatchedRefs.has(to)) {
        pathEdgeIds.add(e.id)
        pathConnectedRefs.add(from)
        pathConnectedRefs.add(to)
        oneHopNeighbors.add(from)
        oneHopNeighbors.add(to)
      }
    }

    for (const e of visibleEdges) {
      const from = `${e.fromKind}:${e.fromId}`
      const to = `${e.toKind}:${e.toId}`
      if (
        (oneHopNeighbors.has(from) && directMatchedRefs.has(to)) ||
        (oneHopNeighbors.has(to) && directMatchedRefs.has(from)) ||
        (oneHopNeighbors.has(from) && oneHopNeighbors.has(to))
      ) {
        pathEdgeIds.add(e.id)
        pathConnectedRefs.add(from)
        pathConnectedRefs.add(to)
      }
    }

    return { directMatchedRefs, pathConnectedRefs, pathEdgeIds }
  }, [selectedTagFilters, allNodes, memoriesByKey, frameMemoryByKey, visibleEdges])

  // Compute animated path highlight edges for Timeline Mode, Tag Filtering, and Full-Text Search
  const activeAnimatedPathHighlights = useMemo(() => {
    const edgeIds = new Set<string>()
    const nodeRefs = new Set<string>()

    if (selectedTagFilters.length > 0) {
      for (const id of tagFilterAnalysis.pathEdgeIds) edgeIds.add(id)
      for (const ref of tagFilterAnalysis.directMatchedRefs) nodeRefs.add(ref)
    }

    if (timelineMode) {
      for (const ref of timelineCurrentStepRefs) nodeRefs.add(ref)
      for (const e of visibleEdges) {
        const from = `${e.fromKind}:${e.fromId}`
        const to = `${e.toKind}:${e.toId}`
        if (timelineCurrentStepRefs.has(from) || timelineCurrentStepRefs.has(to)) {
          edgeIds.add(e.id)
          nodeRefs.add(from)
          nodeRefs.add(to)
        } else if (
          timelineScope === 'session' &&
          timelineSessionParticipantRefs.has(from) &&
          timelineSessionParticipantRefs.has(to)
        ) {
          edgeIds.add(e.id)
        }
      }
    }

    if (searchResult) {
      for (const id of matchedEdgeIdSet) edgeIds.add(id)
      for (const ref of matchedRefSet) nodeRefs.add(ref)
    }

    return { edgeIds, nodeRefs }
  }, [
    selectedTagFilters.length,
    tagFilterAnalysis,
    timelineMode,
    timelineCurrentStepRefs,
    visibleEdges,
    timelineScope,
    timelineSessionParticipantRefs,
    searchResult,
    matchedEdgeIdSet,
    matchedRefSet,
  ])

  // Combine search highlights with Tag Filter highlights and Timeline Mode step highlights for D3FactSkillGraph
  const effectiveMatchedRefSet = useMemo(() => {
    if (searchResult !== null) return matchedRefSet
    if (selectedTagFilters.length > 0 && tagFilterAnalysis.directMatchedRefs.size > 0) {
      return tagFilterAnalysis.directMatchedRefs
    }
    if (timelineMode && timelineCurrentStepRefs.size > 0) return timelineCurrentStepRefs
    return matchedRefSet
  }, [
    searchResult,
    matchedRefSet,
    selectedTagFilters.length,
    tagFilterAnalysis.directMatchedRefs,
    timelineMode,
    timelineCurrentStepRefs,
  ])

  const effectiveClusterRefSet = useMemo(() => {
    if (searchResult !== null) return matchedClusterRefSet
    if (selectedTagFilters.length > 0 && tagFilterAnalysis.pathConnectedRefs.size > 0) {
      return tagFilterAnalysis.pathConnectedRefs
    }
    if (timelineMode && timelineScope === 'session' && timelineSessionParticipantRefs.size > 0) {
      return timelineSessionParticipantRefs
    }
    if (timelineMode && timelineCurrentStepRefs.size > 0) {
      return timelineCurrentStepRefs
    }
    return matchedClusterRefSet
  }, [
    searchResult,
    matchedClusterRefSet,
    selectedTagFilters.length,
    tagFilterAnalysis.pathConnectedRefs,
    timelineMode,
    timelineScope,
    timelineSessionParticipantRefs,
    timelineCurrentStepRefs,
  ])

  const visibleNodes = useMemo(() => {
    let pool =
      diagramMode === 'facts-skills' || kindFilter === 'all'
        ? allNodes
        : allNodes.filter((n) => n.kind === kindFilter)

    // Apply Timeline Mode filtering
    if (timelineMode) {
      if (timelineScope === 'session' && currentTimelineFrame) {
        const deletedKeysInFrame = new Set(
          currentTimelineFrame.memorySnapshot
            .filter((m) => m.changeKind === 'deleted')
            .map((m) => m.key),
        )
        if (sessionNodeScope === 'session-only') {
          pool = pool.filter(
            (n) =>
              timelineSessionParticipantRefs.has(n.ref) &&
              !(n.kind === 'memory' && deletedKeysInFrame.has(n.id)),
          )
        } else {
          const cutoffMs = parseSafeTimeMs(currentTimelineFrame.ts)
          pool = pool.filter((n) => {
            if (n.kind === 'memory') {
              if (deletedKeysInFrame.has(n.id)) return false
              if (frameMemoryByKey.has(n.id)) return true
            }
            if (timelineSessionParticipantRefs.has(n.ref)) return true
            const nodeMs = parseSafeTimeMs(n.updatedAt)
            return cutoffMs === null || nodeMs === null || nodeMs <= cutoffMs
          })
        }
      } else if (timelineScope === 'global' && activeTimelineCutoffMs !== null) {
        pool = pool.filter((n) => {
          const nodeMs = parseSafeTimeMs(n.updatedAt)
          return nodeMs === null || nodeMs <= activeTimelineCutoffMs
        })
      }
    }

    // Apply Tag filtering when tagFilterScope === 'filter' (triggers smooth D3 enter/exit transitions & animated path highlights)
    if (
      selectedTagFilters.length > 0 &&
      tagFilterScope === 'filter' &&
      tagFilterAnalysis.pathConnectedRefs.size > 0
    ) {
      pool = pool.filter((n) => tagFilterAnalysis.pathConnectedRefs.has(n.ref))
    }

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
  }, [
    allNodes,
    diagramMode,
    kindFilter,
    timelineMode,
    timelineScope,
    currentTimelineFrame,
    sessionNodeScope,
    timelineSessionParticipantRefs,
    frameMemoryByKey,
    activeTimelineCutoffMs,
    selectedTagFilters.length,
    tagFilterScope,
    tagFilterAnalysis.pathConnectedRefs,
    searchResult,
    focusMatchesOnGraph,
    matchedRefSet,
    matchedClusterRefSet,
  ])

  const semanticClusterHierarchy = useMemo(
    () => computeHierarchicalSemanticClusters(visibleNodes, visibleEdges, memoriesByKey),
    [visibleNodes, visibleEdges, memoriesByKey],
  )

  const selectedNode = allNodes.find((n) => n.ref === selectedRef) ?? null
  const selectedSearchHit = selectedRef ? searchHitByRef.get(selectedRef) ?? null : null
  const selectedMemoryRecord =
    selectedNode?.kind === 'memory' ? memoriesByKey.get(selectedNode.id) ?? null : null
  const selectedTimelineMemoryEntry =
    selectedNode?.kind === 'memory' ? frameMemoryByKey.get(selectedNode.id) ?? null : null

  const connectedEdges = useMemo(() => {
    if (!selectedRef) return []
    return visibleEdges.filter(
      (e) => `${e.fromKind}:${e.fromId}` === selectedRef || `${e.toKind}:${e.toId}` === selectedRef,
    )
  }, [visibleEdges, selectedRef])

  const activeHighlightTerms = useMemo(() => searchResult?.terms ?? [], [searchResult])

  const handleQuickLinkFromSelected = useCallback(
    (targetRef: string) => {
      if (selectedRef && selectedRef !== targetRef) {
        setFromRef(selectedRef)
        setToRef(targetRef)
        setShowNewEdge(true)
        setFeedback(__t('przygotowano-formularz-powiazania-0-1-k5otbo', { 0: selectedRef, 1: targetRef }))
      }
    },
    [selectedRef],
  )

  const handleNavigateEntity = useCallback(
    (kind: GraphEntityKind, id: string) => {
      if (!onNavigate) return
      if (kind === 'skill' || kind === 'eval') {
        onNavigate('skills', id)
      } else if (kind === 'session' || kind === 'trace') {
        onNavigate('timeline', id)
      } else if (kind === 'task') {
        onNavigate('orchestrator', id)
      }
    },
    [onNavigate],
  )

  const filteredMemories = useMemo(() => {
    let baseList = memories
    if (timelineMode && activeTimelineCutoffMs !== null) {
      if (timelineScope === 'session' && currentTimelineFrame) {
        const deletedKeys = new Set(
          currentTimelineFrame.memorySnapshot.filter((m) => m.changeKind === 'deleted').map((m) => m.key),
        )
        if (sessionNodeScope === 'session-only') {
          baseList = memories.filter((mem) => frameMemoryByKey.has(mem.key) && !deletedKeys.has(mem.key))
        } else {
          baseList = memories.filter((mem) => {
            if (deletedKeys.has(mem.key)) return false
            if (frameMemoryByKey.has(mem.key)) return true
            const ms = parseSafeTimeMs(mem.updatedAt)
            return ms === null || ms <= activeTimelineCutoffMs
          })
        }
      } else {
        baseList = memories.filter((mem) => {
          const ms = parseSafeTimeMs(mem.updatedAt)
          return ms === null || ms <= activeTimelineCutoffMs
        })
      }
    }

    if (selectedTagFilters.length > 0) {
      const activeTagsNorm = selectedTagFilters.map((t) => normalizeMatchText(t))
      baseList = baseList.filter((mem) => {
        const memTags = Array.isArray(mem.tags)
          ? mem.tags.map((t) => normalizeMatchText(t))
          : []
        const hay = normalizeMatchText(`${mem.key} ${mem.value} ${memTags.join(' ')}`)
        return activeTagsNorm.some(
          (tag) => memTags.some((mt) => mt === tag || mt.includes(tag)) || hay.includes(tag),
        )
      })
    }

    const q = searchQuery.trim()
    if (!q) return baseList
    const terms = (searchResult?.terms ?? q.split(/\s+/))
      .map((t) => normalizeMatchText(t))
      .filter(Boolean)
    if (terms.length === 0) return baseList
    return baseList.filter((mem) => {
      const tagsStr = Array.isArray(mem.tags) ? mem.tags.join(', ') : ''
      const authorsStr = Array.isArray(mem.authors) ? mem.authors.join(', ') : ''
      const hay = normalizeMatchText(`${mem.key} ${mem.value} ${tagsStr} ${authorsStr}`)
      return terms.some((term) => hay.includes(term))
    })
  }, [
    memories,
    timelineMode,
    activeTimelineCutoffMs,
    timelineScope,
    currentTimelineFrame,
    sessionNodeScope,
    frameMemoryByKey,
    selectedTagFilters,
    searchQuery,
    searchResult,
  ])

  function applyGlobalQuickWindow(hoursBack: number | null) {
    if (globalChronoTimestamps.length === 0) return
    if (hoursBack === null) {
      setGlobalCutoffIdx(globalChronoTimestamps.length - 1)
      return
    }
    const latestMs = parseSafeTimeMs(globalChronoTimestamps[globalChronoTimestamps.length - 1]) ?? Date.now()
    const targetMs = latestMs - hoursBack * 3600_000
    let chosenIdx = 0
    for (let i = 0; i < globalChronoTimestamps.length; i += 1) {
      const ms = parseSafeTimeMs(globalChronoTimestamps[i])
      if (ms !== null && ms <= targetMs) {
        chosenIdx = i
      }
    }
    setGlobalCutoffIdx(chosenIdx)
  }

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
      setError(__t('podaj-klucz-oraz-tresc-notatki-4ifx75'))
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
      setFeedback(__t('zapisano-trwala-notatke-pamieci-wspoldzielona-cs2087'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-notatki-5a9qgi'))
    }
  }

  async function handleDeleteMemory(key: string) {
    try {
      await apiRequest(`/api/memory?key=${encodeURIComponent(key)}`, { method: 'DELETE' })
      await loadData()
      setFeedback(__t('usunieto-notatke-0-z4jugr', { 0: key }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-usuwania-notatki-noqqzd'))
    }
  }

  async function handleCreateEdge(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    const [fromKind, ...fromRest] = fromRef.split(':')
    const [toKind, ...toRest] = toRef.split(':')
    if (!fromKind || !toKind || fromRest.length === 0 || toRest.length === 0) {
      setError(__t('wybierz-oba-wezly-grafu-fztfx1'))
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
      setFeedback(__t('dodano-krawedz-proweniencji-w-grafie-hiitnq'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-dodac-powiazania-x751c7'))
    }
  }

  async function handleDeleteEdge(id: string) {
    try {
      await apiRequest(`/api/graph/edges/${encodeURIComponent(id)}`, { method: 'DELETE' })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-usuwania-krawedzi-jab7e8'))
    }
  }

  const changedStepMemories = useMemo(() => {
    if (!currentTimelineFrame) return []
    return currentTimelineFrame.memorySnapshot.filter((m) => m.changedInCurrentStep)
  }, [currentTimelineFrame])

  const selectedMemTagsText = selectedMemoryRecord
    ? Array.isArray(selectedMemoryRecord.tags)
      ? selectedMemoryRecord.tags.join(', ')
      : ''
    : ''
  const selectedMemAuthorsText = selectedMemoryRecord
    ? Array.isArray(selectedMemoryRecord.authors)
      ? selectedMemoryRecord.authors.join(', ')
      : ''
    : ''
  const selectedTimelineMemTagsText = selectedTimelineMemoryEntry
    ? Array.isArray(selectedTimelineMemoryEntry.tags)
      ? selectedTimelineMemoryEntry.tags.join(', ')
      : ''
    : ''

  return (
    <div className="space-y-5">
      {/* Toolbar: Full-Text & Hybrid Search + Timeline Mode Switch + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={handleHybridSearch} className="flex items-center gap-2 flex-1 min-w-[280px] max-w-2xl">
          <div className="relative flex-1">
            {searching ? (
              <Loader2 className="w-4 h-4 text-accent animate-spin absolute left-3 top-2 pointer-events-none" />
            ) : (
              <Search className="w-4 h-4 text-muted-ink absolute left-3 top-2 pointer-events-none" />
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
              aria-label={__t('wyszukiwanie-pelnotekstowe-w-grafie-pamieci-4bluao')}
              placeholder={__t('szukaj-pelnotekstowo-fakty-slady-wykonan-r763m7')}
              className="w-full pl-9 pr-8 py-1.5 text-xs rounded-md bg-surface border border-line focus:outline-none focus:border-accent"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label={__t('wyczysc-wyszukiwanie-k3rxvb')}
                onClick={handleClearSearch}
                className="absolute right-2 top-1.5 p-0.5 text-muted-ink hover:text-ink cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-line bg-surface hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer disabled:grayscale disabled:cursor-not-allowed"
          >
            {__t('szukaj-43ywun')}</button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={timelineMode}
            onClick={() => {
              setTimelineMode((prev) => {
                const next = !prev
                if (!next) setTimelinePlaying(false)
                return next
              })
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              timelineMode
                ? 'bg-warn/15 border-warn/60 text-warn'
                : 'border-line bg-surface hover:bg-raised'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {__t('timeline-mode-yyi9t5')}{' '}</button>
          <button
            type="button"
            onClick={() => setShowNewEdge((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line bg-surface hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" /> {__t('powiaz-encje-ps49vw')}{' '}</button>
          <button
            type="button"
            onClick={() => setShowNewMem((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> {__t('nowa-notatka-pamieci-8ikdce')}{' '}</button>
        </div>
      </div>

      {/* Timeline Mode Panel — integrated with AgentTimelineDebuggerView sessions & frames */}
      {timelineMode && (
        <section
          aria-label={__t('panel-osi-czasu-grafu-pamieci-ivkit5')}
          className="p-4 rounded-lg bg-surface border border-line space-y-3.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-line">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-raised border border-line">
                <button
                  type="button"
                  onClick={() => {
                    setTimelinePlaying(false)
                    setTimelineScope('session')
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    timelineScope === 'session'
                      ? 'bg-surface text-ink'
                      : 'text-ink hover:text-ink'
                  }`}
                >
                  {__t('sesja-timeline-debuggera-fflmj0')}</button>
                <button
                  type="button"
                  onClick={() => {
                    setTimelinePlaying(false)
                    setTimelineScope('global')
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    timelineScope === 'global'
                      ? 'bg-surface text-ink'
                      : 'text-ink hover:text-ink'
                  }`}
                >
                  {__t('os-czasu-calego-grafu-u6vhtr')}</button>
              </div>

              <span className="font-mono tabular-nums text-xs text-muted-ink">
                {__t('aktywne-wezly-f29qo5')}{' '}{visibleNodes.length} z {allNodes.length} {__t('krawedzie-dfmzhw')}{' '}{visibleEdges.length} z {edges.length}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {timelineScope === 'session' && selectedTimelineSessionId && onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('timeline', selectedTimelineSessionId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
                >
                  {__t('otworz-w-timeline-debuggerze-1j4aly')}{' '}<ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void loadTimelineSessions()
                  if (selectedTimelineSessionId) void loadTimelineDetail(selectedTimelineSessionId, false)
                }}
                disabled={loadingTimelineSessions || loadingTimelineDetail}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${loadingTimelineSessions || loadingTimelineDetail ? 'animate-spin' : ''}`} />
                {__t('odswiez-rx68qi')}{' '}</button>
            </div>
          </div>

          {timelineError && (
            <div role="alert" className="p-2.5 rounded border border-danger-soft bg-danger-soft text-ink">
              {timelineError}
            </div>
          )}

          {timelineScope === 'session' ? (
            loadingTimelineSessions && timelineSessions.length === 0 ? (
              <div className="h-16 rounded bg-raised animate-pulse" />
            ) : timelineSessions.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 py-2 text-muted-ink">
                <p>
                  {__t('brak-zarejestrowanych-sesji-wykonawczych-w-q5e6sw')}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTimelineScope('global')}
                    className="px-2.5 py-1 rounded border border-line text-ink hover:bg-raised whitespace-nowrap cursor-pointer"
                  >
                    {__t('os-czasu-calego-grafu-u6vhtr')}</button>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('dojo')}
                      className="px-2.5 py-1 rounded bg-accent text-on-accent hover:bg-accent whitespace-nowrap cursor-pointer"
                    >
                      {__t('otworz-poligon-fgk7e2')}</button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                  <div className="lg:col-span-7">
                    <label htmlFor="graph-timeline-session-select" className="sr-only">
                      {__t('wybierz-sesje-agenta-z-timeline-g37l48')}</label>
                    <select aria-label={__t('wyszukiwanie-pelnotekstowe-w-grafie-pamieci-4bluao')}
                      id="graph-timeline-session-select"
                      value={selectedTimelineSessionId}
                      onChange={(e) => {
                        setTimelinePlaying(false)
                        setSelectedTimelineSessionId(e.target.value)
                      }}
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                    >
                      {timelineSessions.map((s) => (
                        <option key={s.sessionId} value={s.sessionId}>
                          {s.title} · {s.agent} · {s.stepsCount} {__t('r130.stepsShort')} · {s.status} ({formatTimestamp(s.startedAt)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-5 flex flex-wrap items-center justify-end gap-1.5">
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-raised border border-line">
                      <button
                        type="button"
                        onClick={() => setSessionNodeScope('cumulative')}
                        className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                          sessionNodeScope === 'cumulative'
                            ? 'bg-surface text-ink'
                            : 'text-ink'
                        }`}
                      >
                        {__t('stan-wiedzy-do-kroku-stjulr')}{safeTimelineFrameIdx + 1}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSessionNodeScope('session-only')}
                        className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                          sessionNodeScope === 'session-only'
                            ? 'bg-surface text-ink'
                            : 'text-ink'
                        }`}
                      >
                        {__t('tylko-encje-tej-sesji-f0v0mu')}</button>
                    </div>
                  </div>
                </div>

                {loadingTimelineDetail && !timelineDetail ? (
                  <div className="h-14 rounded bg-raised animate-pulse" />
                ) : timelineFrames.length > 0 && currentTimelineFrame ? (
                  <div className="space-y-2.5">
                    {/* Scrubber Controls */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={__t('pierwszy-krok-sesji-q90wa1')}
                          onClick={() => {
                            setTimelinePlaying(false)
                            setTimelineFrameIndex(0)
                          }}
                          disabled={safeTimelineFrameIdx === 0}
                          className="p-1.5 rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <SkipBack className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={__t('poprzedni-krok-k3kg5v')}
                          onClick={() => {
                            setTimelinePlaying(false)
                            setTimelineFrameIndex((i) => Math.max(0, i - 1))
                          }}
                          disabled={safeTimelineFrameIdx === 0}
                          className="p-1.5 rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={timelinePlaying ? __t('zatrzymaj-odtwarzanie-uhq6th') : __t('odtwarzaj-kroki-osi-czasu-py2xv2')}
                          onClick={() => {
                            if (safeTimelineFrameIdx >= timelineFrames.length - 1) {
                              setTimelineFrameIndex(0)
                            }
                            setTimelinePlaying((p) => !p)
                          }}
                          disabled={timelineFrames.length <= 1}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                        >
                          {timelinePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          <span>{timelinePlaying ? __t('pauza-eoh9zw') : __t('odtworz-y71t8s')}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={__t('nastepny-krok-pkf1e6')}
                          onClick={() => {
                            setTimelinePlaying(false)
                            setTimelineFrameIndex((i) => Math.min(timelineFrames.length - 1, i + 1))
                          }}
                          disabled={safeTimelineFrameIdx >= timelineFrames.length - 1}
                          className="p-1.5 rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={__t('ostatni-krok-sesji-dm9du8')}
                          onClick={() => {
                            setTimelinePlaying(false)
                            setTimelineFrameIndex(timelineFrames.length - 1)
                          }}
                          disabled={safeTimelineFrameIdx >= timelineFrames.length - 1}
                          className="p-1.5 rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <SkipForward className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <input
                        type="range"
                        aria-label={__t('suwak-krokow-osi-czasu-sesji-e1ryw6')}
                        min={0}
                        max={Math.max(0, timelineFrames.length - 1)}
                        value={safeTimelineFrameIdx}
                        onChange={(e) => {
                          setTimelinePlaying(false)
                          setTimelineFrameIndex(Number(e.target.value))
                        }}
                        className="flex-1 min-w-[160px] accent-blue-600 cursor-pointer"
                      />

                      <span className="font-mono tabular-nums text-xs text-ink whitespace-nowrap">
                        {__t('krok-7keyi2')}{' '}{safeTimelineFrameIdx + 1}/{timelineFrames.length} · +{currentTimelineFrame.elapsedMs} ms ·{' '}
                        {formatTimestamp(currentTimelineFrame.ts)}
                      </span>
                    </div>

                    {/* Current Step Summary & Reconstructed Memory Mutations */}
                    <div className="p-3 rounded-md bg-raised border border-line flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-mono text-xs text-muted-ink">
                          {FRAME_KIND_LABEL[currentTimelineFrame.kind]} {__t('aktor-n4zjo3')}{' '}{currentTimelineFrame.actor}
                          {currentTimelineFrame.tool ? __t('narzedzie-0-kgfcmo', { 0: currentTimelineFrame.tool }) : ''} {__t('pamiec-w-kroku-if1vf6')}{' '}
                          {currentTimelineFrame.memorySnapshot.filter((m) => m.changeKind !== 'deleted').length} {__t('kluczy-pahsk3')}{' '}</p>
                        <p className="font-medium text-ink truncate">
                          {currentTimelineFrame.title}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {currentTimelineFrame.traceId && (
                          <button
                            type="button"
                            onClick={() => handleSelectFromSearch(`trace:${currentTimelineFrame.traceId}`, 'trace')}
                            className="px-2 py-1 text-xs font-mono rounded border border-line hover:border-accent whitespace-nowrap cursor-pointer"
                          >
                            {__t('slad-lbj9pg')}{' '}{currentTimelineFrame.traceId}
                          </button>
                        )}
                        {changedStepMemories.map((mem) => {
                          const memTagsStr = Array.isArray(mem.tags) ? mem.tags.join(', ') : ''
                          return (
                            <button
                              key={mem.key}
                              type="button"
                              onClick={() => {
                                if (mem.changeKind !== 'deleted') {
                                  handleSelectFromSearch(`memory:${mem.key}`, 'memory')
                                }
                              }}
                              className={`px-2 py-1 text-xs font-mono rounded border whitespace-nowrap cursor-pointer ${
                                mem.changeKind === 'deleted'
                                  ? 'border-danger text-danger'
                                  : 'border-ok text-ok hover:border-ok'
                              }`}
                              title={memTagsStr ? __t('tagi-0-d0sw72', { 0: memTagsStr }) : mem.valuePreview}
                            >
                              {mem.changeKind === 'deleted' ? __t('usunieto-3p7szm') : __t('zapisano-s3fbmc')}: {mem.key}
                              {memTagsStr ? ` (${memTagsStr})` : ''}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-muted-ink">{__t('wybrana-sesja-nie-zawiera-jeszcze-jmg24r')}</p>
                )}
              </div>
            )
          ) : (
            /* Global Graph Chronological Scrubber */
            <div className="space-y-2.5">
              {globalChronoTimestamps.length === 0 ? (
                <p className="text-muted-ink">{__t('brak-znacznikow-czasu-w-wezlach-g0qrou')}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="range"
                      aria-label={__t('globalny-suwak-osi-czasu-calego-5qwwkn')}
                      min={0}
                      max={Math.max(0, globalChronoTimestamps.length - 1)}
                      value={safeGlobalCutoffIdx}
                      onChange={(e) => setGlobalCutoffIdx(Number(e.target.value))}
                      className="flex-1 min-w-[180px] accent-blue-600 cursor-pointer"
                    />
                    <span className="font-mono tabular-nums text-xs text-ink whitespace-nowrap">
                      {__t('punkt-dqj0xr')}{' '}{safeGlobalCutoffIdx + 1}/{globalChronoTimestamps.length} · {__t('r130.until')}{' '}
                      {formatTimestamp(activeTimelineCutoffIso)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink">
                    <span>
                      {__t('zakres-historii-mg4lsi')}{' '}{formatTimestamp(globalChronoTimestamps[0] ?? null)} →{' '}
                      {formatTimestamp(globalChronoTimestamps[globalChronoTimestamps.length - 1] ?? null)}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyGlobalQuickWindow(1)}
                        className="px-2 py-0.5 rounded border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
                      >
                        {__t('sprzed-1h-hilm8w')}</button>
                      <button
                        type="button"
                        onClick={() => applyGlobalQuickWindow(24)}
                        className="px-2 py-0.5 rounded border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
                      >
                        {__t('sprzed-24h-zb6d8l')}</button>
                      <button
                        type="button"
                        onClick={() => applyGlobalQuickWindow(24 * 7)}
                        className="px-2 py-0.5 rounded border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
                      >
                        {__t('sprzed-7d-uuno56')}</button>
                      <button
                        type="button"
                        onClick={() => applyGlobalQuickWindow(null)}
                        className="px-2 py-0.5 rounded border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
                      >
                        {__t('teraz-pelny-graf-gm39km')}</button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadData()}
        />
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      {/* Full-Text & Interconnected Graph Search Results */}
      {searchResult && (
        <section className="p-4 rounded-lg bg-surface border border-line space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-line">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">
                {__t('wyniki-pelnotekstowe-dla-x34tyx')}{searchResult.query}” ({searchResult.total})
              </span>
              <span className="text-xs font-mono text-muted-ink">
                · {searchResult.semanticUsed ? __t('pelnotekstowe-embeddingi-mn5kzm') : __t('indeks-pelnotekstowy-grafu-kgngfm')}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setFocusMatchesOnGraph((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                  focusMatchesOnGraph
                    ? 'bg-warn/15 border-warn/60 text-warn'
                    : 'border-line text-ink hover:bg-raised'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                {focusMatchesOnGraph ? __t('pokaz-caly-graf-s2jlzp') : __t('skup-graf-na-trafieniach-q7vej3')}
              </button>
              <button
                type="button"
                onClick={handleClearSearch}
                className="text-accent hover:underline cursor-pointer"
              >
                {__t('wyczysc-oxf0it')}</button>
            </div>
          </div>

          {/* Entity-kind facet tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSearchKindFilter('all')}
              className={`px-2 py-0.5 text-xs font-mono rounded cursor-pointer border ${
                searchKindFilter === 'all'
                  ? 'bg-raised text-ink border-line-strong'
                  : 'border-line text-ink hover:bg-raised'
              }`}
            >
              {__t('wszystkie-r1yxx8')}{searchResult.hits.length})
            </button>
            {SEARCH_KIND_ORDER.filter((kind) => (searchResult.countsByKind[kind] ?? 0) > 0).map((kind) => {
              const count = searchResult.countsByKind[kind] ?? 0
              const active = searchKindFilter === kind
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setSearchKindFilter(kind)}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-mono rounded cursor-pointer border ${
                    active
                      ? 'bg-raised text-ink border-line-strong'
                      : 'border-line text-ink hover:bg-raised'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${KIND_DOT_CLASS[kind]}`}
                  />
                  {KIND_LABEL[kind]} ({count})
                </button>
              )
            })}
          </div>

          {filteredSearchHits.length === 0 ? (
            <p className="text-muted-ink py-2">
              {__t('brak-dopasowan-pelnotekstowych-dla-wybranego-p8bfgz')}</p>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
              {filteredSearchHits.map((hit) => {
                const isSelected = hit.ref === selectedRef
                const hitMatchedFields = Array.isArray(hit.matchedFields) ? hit.matchedFields.join(', ') : ''
                const hitTags = Array.isArray(hit.tags) ? hit.tags.join(', ') : ''
                return (
                  <div
                    key={hit.ref}
                    className={`p-3 rounded-md border transition-colors ${
                      isSelected
                        ? 'border-accent bg-accent-soft/60'
                        : 'border-line bg-raised/60 hover:border-line'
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
                            className={`w-2 h-2 rounded-full shrink-0 ${KIND_DOT_CLASS[hit.kind]}`}
                          />
                          <span className="text-micro font-mono text-muted-ink">
                            {KIND_LABEL[hit.kind]}
                          </span>
                          <span className="font-mono font-semibold text-accent group-hover:underline break-all">
                            {renderHighlightedText(hit.label, activeHighlightTerms)}
                          </span>
                        </div>
                      </button>
                      <span className="text-micro font-mono tabular-nums text-muted-ink shrink-0">
                        score {hit.score}
                      </span>
                    </div>

                    {hit.excerpt && (
                      <p className="text-ink mt-1.5 leading-relaxed break-words">
                        {renderHighlightedText(hit.excerpt, activeHighlightTerms)}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-micro font-mono text-muted-ink">
                      <span>{__t('pola-6x5llr')}{' '}{hitMatchedFields || '—'}</span>
                      {hitTags && <span>{__t('tagi-rr2rxl')}{' '}{hitTags}</span>}
                      <span>{__t('powiazania-4xgb6d')}{' '}{hit.degree}</span>
                      <span>· {formatTimestamp(hit.updatedAt)}</span>
                    </div>

                    {Array.isArray(hit.neighbors) && hit.neighbors.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-line/80 flex flex-wrap gap-1.5">
                        {hit.neighbors.slice(0, 4).map((neighbor, idx) => (
                          <button
                            key={`${neighbor.ref}-${neighbor.relation}-${idx}`}
                            type="button"
                            onClick={() => handleSelectFromSearch(neighbor.ref, neighbor.kind)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface border border-line hover:border-accent text-micro font-mono text-ink cursor-pointer"
                            title={neighbor.note ?? `${neighbor.relation} (${neighbor.ref})`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${KIND_DOT_CLASS[neighbor.kind]}`}
                            />
                            <span className="text-muted-ink">{neighbor.direction === 'out' ? '→' : '←'}</span>
                            <span>{neighbor.relation}</span>
                            <span className="text-accent truncate max-w-[140px]">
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
            <div className="pt-2.5 border-t border-line">
              <p className="text-muted-ink font-medium mb-1.5">
                {__t('dodatkowe-trafienia-semantyczne-ihrv7d')}{searchResult.semanticHits.length}):
              </p>
              <div className="flex flex-wrap gap-2">
                {searchResult.semanticHits.map((h) => (
                  <button
                    key={h.ref}
                    type="button"
                    onClick={() => setSelectedRef(h.ref)}
                    className="px-2 py-1 rounded border border-line hover:border-accent text-left cursor-pointer"
                  >
                    <span className="font-mono text-accent">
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
        <form onSubmit={handleSaveMemory} className="p-5 rounded-lg bg-surface border border-line space-y-3">
          <h2 className="text-sm font-semibold">{__t('dodaj-lub-zaktualizuj-notatke-pamieci-b2tct4')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input aria-label={__t('globalny-suwak-osi-czasu-calego-5qwwkn')}
              type="text"
              value={memKey}
              onChange={(e) => setMemKey(e.target.value)}
              placeholder={__t('klucz-np-architecture-auth-contract-3z64fj')}
              className="px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
            />
            <input
              type="text"
              value={memTags}
              onChange={(e) => setMemTags(e.target.value)}
              placeholder={__t('tagi-po-przecinku-np-security-9kwvvi')}
              className="px-3 py-2 text-xs rounded-md bg-raised border border-line"
            />
          </div>
          <textarea
            rows={4}
            value={memValue}
            onChange={(e) => setMemValue(e.target.value)}
            placeholder={__t('tresc-ustalenia-lub-reguly-fi9hrt')}
            className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewMem(false)} className="px-3 py-1.5 text-xs cursor-pointer">{__t('anuluj-kr93jw')}</button>
            <button type="submit" className="px-4 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent cursor-pointer">{__t('zapisz-notatke-6obecy')}</button>
          </div>
        </form>
      )}

      {showNewEdge && (
        <form onSubmit={handleCreateEdge} className="p-5 rounded-lg bg-surface border border-line space-y-3">
          <h2 className="text-sm font-semibold">{__t('utworz-relacje-przyczynowa-lub-wiedzowa-qbhsgc')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={fromRef}
              onChange={(e) => setFromRef(e.target.value)}
              className="px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
            >
              {allNodes.map((n) => (
                <option key={n.ref} value={n.ref}>[{n.kind}] {n.label}</option>
              ))}
            </select>
            <select
              value={edgeRelation}
              onChange={(e) => setEdgeRelation(e.target.value as GraphRelation)}
              className="px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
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
              className="px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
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
              placeholder={__t('opcjonalny-opis-relacji-4iaw3f')}
              className="flex-1 px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
            />
            <button type="submit" className="px-4 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent cursor-pointer">
              {__t('dodaj-krawedz-ijds3x')}</button>
          </div>
        </form>
      )}

      {/* Interactive D3.js Node-Link & Semantic Cluster Diagram + Selected Node Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-line space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                {diagramMode === 'facts-skills'
                  ? __t('diagram-polaczen-fakty-skille-d3-kb3o02')
                  : diagramMode === 'semantic-clusters'
                    ? __t('klastry-semantyczne-d3-0-klastrow-38eaqj', { 0: semanticClusterHierarchy.clusters.length, 1: visibleNodes.length })
                    : __t('mapa-proweniencji-0-z-1-0qpwsi', { 0: visibleNodes.length, 1: allNodes.length, 2: visibleEdges.length })}
                {timelineMode && (
                  <span className="ml-2 text-xs font-mono font-normal text-warn">
                    {__t('timeline-mode-0dlcs4')}</span>
                )}
                {selectedTagFilters.length > 0 && (
                  <span className="ml-2 text-xs font-mono font-normal text-accent">
                    {__t('tagi-vxnyxl')}{selectedTagFilters.join(', ')}) · {activeAnimatedPathHighlights.edgeIds.size} {__t('sciezek-a7vapb')}{' '}</span>
                )}
                {searchResult && matchedRefSet.size > 0 && (
                  <span className="ml-2 text-xs font-mono font-normal text-warn">
                    · {matchedRefSet.size} {__t('trafien-umpabu')}{' '}</span>
                )}
              </h2>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-raised border border-line">
                <button
                  type="button"
                  onClick={() => setDiagramMode('facts-skills')}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    diagramMode === 'facts-skills'
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink hover:text-ink'
                  }`}
                >
                  {__t('fakty-skille-fwsah6')}</button>
                <button
                  type="button"
                  onClick={() => setDiagramMode('all')}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    diagramMode === 'all'
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink hover:text-ink'
                  }`}
                >
                  {__t('wszystkie-encje-zb6s7x')}</button>
                <button
                  type="button"
                  onClick={() => setDiagramMode('semantic-clusters')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                    diagramMode === 'semantic-clusters'
                      ? 'bg-accent text-on-accent shadow-xs'
                      : 'text-ink hover:text-ink'
                  }`}
                  title={__t('automatyczne-hierarchiczne-klastry-semantyczne-d-4ysve6')}
                >
                  <Layers className="w-3 h-3" />
                  <span>{__t('klastry-d3-kjsak0')}</span>
                </button>
              </div>
            </div>

            {/* Interactive Tag Filter Bar with Enter/Exit & Animated Path Highlight Mode Switch */}
            {availableTagFacets.length > 0 && (
              <div
                role="region"
                aria-label={__t('filtrowanie-wezlow-grafu-wedlug-tagow-3grf32')}
                className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-line"
              >
                <div className="flex flex-wrap items-center gap-1">
                  <span className="inline-flex items-center gap-1 text-micro font-mono text-muted-ink mr-1">
                    <Tag className="w-3 h-3 text-accent" />
                    <span>{__t('tagi-uqf3zw')}</span>
                  </span>
                  {availableTagFacets.map(({ tag, count }) => {
                    const active = selectedTagFilters.includes(tag)
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleTagFilter(tag)}
                        className={`px-2 py-0.5 text-micro font-mono rounded border cursor-pointer transition-colors ${
                          active
                            ? 'bg-accent/20 border-accent text-accent font-semibold'
                            : 'border-line text-ink hover:border-accent'
                        }`}
                      >
                        #{tag} ({count})
                      </button>
                    )
                  })}
                  {selectedTagFilters.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTagFilters([])}
                      className="inline-flex items-center gap-0.5 px-2 py-0.5 text-micro font-mono rounded bg-raised/70 text-ink hover:bg-raised cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                      <span>{__t('wyczysc-tagi-oa5jx0')}</span>
                    </button>
                  )}
                </div>

                {selectedTagFilters.length > 0 && (
                  <div className="inline-flex items-center gap-1 text-micro font-mono">
                    <Route className="w-3 h-3 text-warn" />
                    <button
                      type="button"
                      onClick={() =>
                        setTagFilterScope((prev) => (prev === 'filter' ? 'highlight' : 'filter'))
                      }
                      className="px-2 py-0.5 rounded border border-accent/40 bg-accent/10 text-ink cursor-pointer"
                      title={__t('przelacz-miedzy-filtrowaniem-wezlow-enter-xd5403')}
                    >
                      {tagFilterScope === 'filter'
                        ? __t('tryb-filtruj-wezly-enter-exit-134qa5')
                        : __t('tryb-tylko-podswietl-sciezki-56ct8i')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {(diagramMode === 'all' || diagramMode === 'semantic-clusters') && (
              <div className="flex flex-wrap gap-1">
                {(['all', 'skill', 'memory', 'trace', 'reflection', 'eval', 'task', 'handover'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindFilter(k)}
                    className={`px-2 py-0.5 text-xs font-mono rounded cursor-pointer ${
                      kindFilter === k
                        ? 'bg-raised text-ink'
                        : 'text-muted-ink hover:bg-raised'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            )}
          </div>

          {loading ? (
            <div className="h-[460px] animate-pulse bg-raised" />
          ) : (
            <div tabIndex={0} className="overflow-x-auto">
            <D3FactSkillGraph
              nodes={visibleNodes}
              edges={visibleEdges}
              mode={diagramMode}
              selectedRef={selectedRef}
              onSelectRef={setSelectedRef}
              matchedRefSet={effectiveMatchedRefSet}
              matchedClusterRefSet={effectiveClusterRefSet}
              matchedEdgeIdSet={matchedEdgeIdSet}
              searchActive={
                searchResult !== null ||
                selectedTagFilters.length > 0 ||
                (timelineMode && effectiveMatchedRefSet.size > 0)
              }
              kindColors={KIND_COLOR}
              memoriesByKey={memoriesByKey}
              searchHitByRef={searchHitByRef}
              timelineStepRefSet={timelineCurrentStepRefs}
              activeFilterTags={selectedTagFilters}
              highlightedPathEdgeIds={activeAnimatedPathHighlights.edgeIds}
              highlightedPathNodeRefs={activeAnimatedPathHighlights.nodeRefs}
              selectedClusterId={selectedClusterId}
              onSelectClusterId={setSelectedClusterId}
              onQuickLinkFromSelected={handleQuickLinkFromSelected}
              onNavigateEntity={onNavigate ? handleNavigateEntity : undefined}
            />
            </div>
          )}

          {/* Hierarchical Semantic Cluster Explorer (visible in Klastry D3 mode or when a cluster is selected) */}
          {(diagramMode === 'semantic-clusters' || selectedClusterId) &&
            semanticClusterHierarchy.clusters.length > 0 && (
              <div
                aria-label={__t('hierarchiczny-eksplorator-klastrow-semantycznych-2x9fkj')}
                className="p-3.5 bg-raised/90 border-t border-line space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-ink">
                    <Layers className="w-3.5 h-3.5 text-accent" />
                    <span>
                      {__t('hierarchiczne-klastry-semantyczne-d3-domena-ge42ak')}</span>
                  </div>
                  {selectedClusterId && (
                    <button
                      type="button"
                      onClick={() => setSelectedClusterId(null)}
                      className="text-xs font-mono text-accent hover:underline cursor-pointer"
                    >
                      {__t('pokaz-wszystkie-klastry-5ro1wf')}{semanticClusterHierarchy.clusters.length})
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {semanticClusterHierarchy.clusters.map((cluster) => {
                    const isClusterSelected = selectedClusterId === cluster.id
                    return (
                      <div
                        key={cluster.id}
                        className={`p-2.5 rounded-md border transition-colors ${
                          isClusterSelected
                            ? 'border-accent bg-accent/10'
                            : 'border-line bg-surface'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (diagramMode !== 'semantic-clusters') {
                                setDiagramMode('semantic-clusters')
                              }
                              setSelectedClusterId(isClusterSelected ? null : cluster.id)
                            }}
                            className="text-left font-semibold text-ink hover:text-accent cursor-pointer"
                          >
                            {cluster.label}
                          </button>
                          <span className="px-1.5 py-0.5 rounded bg-accent/15 border border-accent/30 text-micro font-mono text-ink shrink-0 tabular-nums">
                            {__t('spojnosc-yz44we')}{' '}{cluster.cohesionScore}%
                          </span>
                        </div>

                        <p className="text-xs text-muted-ink mt-0.5">
                          {cluster.description}
                        </p>

                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-micro font-mono text-muted-ink">
                          <span className="text-accent">
                            {cluster.skillsCount} {__t('skilli-zbyo3x')}{' '}</span>
                          <span>·</span>
                          <span className="text-danger">
                            {cluster.tracesCount} {__t('sladow-jj9xw1')}{' '}</span>
                          <span>·</span>
                          <span className="text-ok">
                            {cluster.memoriesCount} {__t('faktow-o3dnkx')}{' '}</span>
                          {cluster.dominantKeywords.length > 0 && (
                            <span>{__t('tokeny-lhhcy8')}{' '}{cluster.dominantKeywords.join(', ')}</span>
                          )}
                        </div>

                        {/* Hierarchical Level-2 Skill -> Execution Trace Tree */}
                        <div className="mt-2 pt-2 border-t border-line/70 space-y-1">
                          {cluster.subClusters.slice(0, 3).map((sub) => (
                            <div
                              key={sub.id}
                              className="flex flex-wrap items-center gap-1 text-micro font-mono"
                            >
                              <GitBranch className="w-3 h-3 text-accent shrink-0" />
                              {sub.skillRef ? (
                                <button
                                  type="button"
                                  onClick={() => setSelectedRef(sub.skillRef)}
                                  className="px-1.5 py-0.5 rounded bg-accent/15 text-ink hover:underline cursor-pointer"
                                >
                                  [skill] {sub.label}
                                </button>
                              ) : (
                                <span className="text-muted-ink">{sub.label}</span>
                              )}
                              {sub.traceRefs.length > 0 && (
                                <span className="text-muted-ink">
                                  → {sub.traceRefs.length} {__t('sladow-0iuoep')}{' '}{sub.traceRefs.slice(0, 2).map((tRef, idx) => (
                                    <button
                                      key={tRef}
                                      type="button"
                                      onClick={() => setSelectedRef(tRef)}
                                      className="text-danger hover:underline cursor-pointer ml-0.5"
                                    >
                                      {tRef.replace('trace:', '')}
                                      {idx < Math.min(2, sub.traceRefs.length) - 1 ? ',' : ''}
                                    </button>
                                  ))}
                                  )
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
        </section>

        {/* Selected Node Details & Edges */}
        <section className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4">
          {!selectedNode ? (
            <p className="text-xs text-muted-ink">{__t('kliknij-dowolny-wezel-na-grafie-8xrzce')}</p>
          ) : (
            <>
              <div className="pb-3 border-b border-line">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${KIND_DOT_CLASS[selectedNode.kind]}`}
                  />
                  <p className="text-xs font-mono text-muted-ink break-all">
                    {KIND_LABEL[selectedNode.kind]} · {selectedNode.id}
                  </p>
                </div>
                <h3 className="text-sm font-semibold mt-1 break-words">
                  {renderHighlightedText(selectedNode.label, activeHighlightTerms)}
                </h3>
                <p className="text-xs text-ink mt-1 break-words">
                  {renderHighlightedText(selectedNode.subtitle, activeHighlightTerms)}
                </p>
                <p className="text-xs font-mono tabular-nums text-muted-ink mt-1">
                  {__t('aktualizacja-vasxxp')}{' '}{formatTimestamp(selectedNode.updatedAt)}
                </p>

                {selectedSearchHit && (
                  <div className="mt-2.5 p-2.5 rounded-md bg-warn-soft/70 border border-warn-soft text-xs space-y-1">
                    <p className="text-micro font-mono text-warn">
                      {__t('dopasowanie-pelnotekstowe-pola-6o3g5m')}{' '}
                      {Array.isArray(selectedSearchHit.matchedFields)
                        ? selectedSearchHit.matchedFields.join(', ')
                        : '—'}{' '}
                      · score {selectedSearchHit.score}
                    </p>
                    <p className="text-ink break-words">
                      {renderHighlightedText(selectedSearchHit.excerpt, activeHighlightTerms)}
                    </p>
                  </div>
                )}

                {timelineMode && timelineScope === 'session' && selectedTimelineMemoryEntry && (
                  <div className="mt-2.5 p-2.5 rounded-md bg-warn-soft/60 border border-warn-soft text-xs space-y-1">
                    <p className="text-micro font-mono text-warn">
                      {__t('stan-w-kroku-6c2z1r')}{safeTimelineFrameIdx + 1} {__t('timeline-mode-9vrdcm')}{' '}
                      {selectedTimelineMemoryEntry.source === 'trace_mutation' ? __t('mutacja-w-sesji-imhkw5') : __t('magazyn-trwaly-5plkmf')})
                    </p>
                    <p className="text-ink whitespace-pre-wrap break-words font-mono text-xs">
                      {selectedTimelineMemoryEntry.valuePreview}
                    </p>
                    {selectedTimelineMemTagsText && (
                      <p className="text-micro font-mono text-muted-ink">
                        {__t('tagi-w-kroku-gvmf2t')}{' '}{selectedTimelineMemTagsText}
                      </p>
                    )}
                  </div>
                )}

                {selectedMemoryRecord && (
                  <div className="mt-2.5 p-2.5 rounded-md bg-raised border border-line text-xs space-y-1">
                    <p className="text-micro font-mono text-muted-ink">{__t('pelna-tresc-faktu-magazyn-biezacy-z6ead2')}</p>
                    <p className="text-ink whitespace-pre-wrap break-words">
                      {renderHighlightedText(selectedMemoryRecord.value, activeHighlightTerms)}
                    </p>
                    <p className="text-micro font-mono text-muted-ink pt-1">
                      {__t('tagi-uqf3zw')}{' '}{selectedMemTagsText || __t('brak-vgti7p')} · {__t('r130.authors')} {selectedMemAuthorsText || '—'}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold">{__t('polaczone-krawedzie-d0el34')}{connectedEdges.length})</h4>
                {connectedEdges.length === 0 ? (
                  <p className="text-xs text-muted-ink">
                    {timelineMode
                      ? __t('brak-krawedzi-dla-tego-wezla-wxwmeb')
                      : __t('ten-wezel-nie-ma-jeszcze-arr63a')}
                  </p>
                ) : (
                  <div className="divide-y divide-line border border-line rounded-md text-xs">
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
                            isMatchedEdge ? 'bg-warn-soft/50' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-mono text-xs text-muted-ink">
                              {isOutgoing ? '→' : '←'} {renderHighlightedText(edge.relation, activeHighlightTerms)}
                            </p>
                            <button
                              type="button"
                              onClick={() => setSelectedRef(otherRef)}
                              className="font-mono text-xs text-accent hover:underline break-all text-left cursor-pointer"
                            >
                              {otherNode ? `[${otherNode.kind}] ${otherNode.label}` : otherRef}
                            </button>
                            {edge.note && (
                              <p className="text-xs text-muted-ink mt-0.5 break-words">
                                {renderHighlightedText(edge.note, activeHighlightTerms)}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            aria-label={__t('usun-krawedz-f5ew46')}
                            onClick={() => handleDeleteEdge(edge.id)}
                            className="p-1 text-muted-ink hover:text-danger cursor-pointer shrink-0"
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
      <section className="bg-surface border border-line rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            {__t('wspoldzielone-notatki-pamieci-trwalej-b3kav3')}{' '}{searchQuery.trim() || timelineMode ? `${filteredMemories.length} z ${memories.length}` : memories.length})
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-muted-ink">
            {timelineMode && activeTimelineCutoffIso && (
              <span>{__t('os-czasu-do-9jhkjw')}{' '}{formatTimestamp(activeTimelineCutoffIso)}</span>
            )}
            {searchQuery.trim() && <span>{__t('filtr-frazy-piamk4')}{searchQuery.trim()}”</span>}
          </div>
        </div>
        <div className="divide-y divide-line">
          {filteredMemories.length === 0 ? (
            <div className="p-6 text-xs text-muted-ink">
              {searchQuery.trim() || timelineMode
                ? __t('brak-notatek-pamieci-pasujacych-do-0p4nwq')
                : __t('brak-zapisanych-notatek-pamieci-isz31n')}
            </div>
          ) : (
            filteredMemories.map((mem) => {
              const tagsText = Array.isArray(mem.tags) ? mem.tags.join(', ') : ''
              const authorsText = Array.isArray(mem.authors) ? mem.authors.join(', ') : ''
              return (
                <div key={mem.key} className="px-5 py-3.5 flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedRef(`memory:${mem.key}`)}
                      className="text-xs font-semibold font-mono text-accent hover:underline cursor-pointer"
                    >
                      {renderHighlightedText(mem.key, activeHighlightTerms)}
                    </button>
                    <p className="text-xs text-ink whitespace-pre-wrap break-words">
                      {renderHighlightedText(mem.value, activeHighlightTerms)}
                    </p>
                    <p className="text-xs text-muted-ink font-mono tabular-nums">
                      {__t('tagi-uqf3zw')}{' '}{tagsText || __t('brak-vgti7p')} · {__t('r130.authors')} {authorsText || '—'} · {formatTimestamp(mem.updatedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={__t('usun-notatke-0-fdqvdi', { 0: mem.key })}
                    onClick={() => handleDeleteMemory(mem.key)}
                    className="p-1.5 text-muted-ink hover:text-danger cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )
            })
          )}
        </div>
      </section>

      <Suspense fallback={null}>
        <TeamMemoryGovernancePanel />
      </Suspense>
    </div>
  )
}
