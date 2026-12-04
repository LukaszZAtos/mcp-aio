import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  GitBranch,
  History,
  Network,
  Pause,
  Play,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AgentTimelineSessionDetail,
  DojoReplayForkRecord,
  DojoRunPrefillDraft,
  NavSection,
  SkillMeta,
  TimelineFrame,
  TimelineSessionSummary,
} from '../types'

interface AgentTimelineDebuggerViewProps {
  initialSessionId: string | null
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string, draft?: DojoRunPrefillDraft) => void
}

const FRAME_KIND_LABEL: Record<TimelineFrame['kind'], string> = {
  session_start: 'Start sesji',
  thought: 'Rozumowanie',
  tool_call: 'Wywołanie narzędzia',
  approval_wait: 'Oczekiwanie na zgodę',
  tool_result: 'Wynik narzędzia',
  error: 'Błąd wykonania',
  final_answer: 'Odpowiedź końcowa',
  reflection: 'Raport refleksji',
  session_end: 'Koniec sesji',
}

export function AgentTimelineDebuggerView({
  initialSessionId,
  refreshSignal,
  onNavigate,
}: AgentTimelineDebuggerViewProps) {
  const [sessions, setSessions] = useState<TimelineSessionSummary[]>([])
  const [selectedSessionId, setSelectedSessionId] = useState<string>(initialSessionId ?? '')
  const [detail, setDetail] = useState<AgentTimelineSessionDetail | null>(null)
  const [frameIndex, setFrameIndex] = useState<number>(0)
  const [playing, setPlaying] = useState<boolean>(false)

  const [sessionFilter, setSessionFilter] = useState('')
  const [memoryFilter, setMemoryFilter] = useState('')
  const [rightTab, setRightTab] = useState<'history' | 'reflections'>('history')

  const [loadingSessions, setLoadingSessions] = useState(true)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [generatingReflection, setGeneratingReflection] = useState(false)
  const [copiedBlock, setCopiedBlock] = useState<'args' | 'output' | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Dojo Replay state
  const [replayOpen, setReplayOpen] = useState(false)
  const [skillsCatalog, setSkillsCatalog] = useState<SkillMeta[]>([])
  const [replays, setReplays] = useState<DojoReplayForkRecord[]>([])
  const [activeFork, setActiveFork] = useState<DojoReplayForkRecord | null>(null)
  const [replayRunning, setReplayRunning] = useState(false)
  const [replayFeedback, setReplayFeedback] = useState<string | null>(null)

  const [forkBranchTitle, setForkBranchTitle] = useState('')
  const [forkPrompt, setForkPrompt] = useState('')
  const [forkInjectedContext, setForkInjectedContext] = useState('')
  const [forkSkillSlug, setForkSkillSlug] = useState<string>('')
  const [forkSkillVersion, setForkSkillVersion] = useState<string>('v2')
  const [forkMaxSteps, setForkMaxSteps] = useState<number>(5)
  const [forkTokenBudget, setForkTokenBudget] = useState<number>(16000)
  const [forkToolGroupsText, setForkToolGroupsText] = useState<string>('memory, skills, graph, evolution, sandbox')
  const [forkAutoOptimizePrompt, setForkAutoOptimizePrompt] = useState<boolean>(true)

  useEffect(() => {
    if (initialSessionId) {
      setSelectedSessionId(initialSessionId)
      setPlaying(false)
    }
  }, [initialSessionId])

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true)
    try {
      const res = await apiRequest<{ sessions: TimelineSessionSummary[] }>('/api/timeline/sessions?limit=50')
      setSessions(res.sessions)
      setError(null)
      setSelectedSessionId((prev) => prev || res.sessions[0]?.sessionId || '')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać listy sesji do Timeline Debuggera.')
    } finally {
      setLoadingSessions(false)
    }
  }, [])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions, refreshSignal])

  const loadDetail = useCallback(async (targetId: string, resetScrubber = false) => {
    if (!targetId) {
      setDetail(null)
      return
    }
    setLoadingDetail(true)
    try {
      const res = await apiRequest<AgentTimelineSessionDetail>(
        `/api/timeline/sessions/${encodeURIComponent(targetId)}`,
      )
      setDetail(res)
      setError(null)
      if (resetScrubber) {
        setFrameIndex(Math.max(0, res.frames.length - 1))
      } else {
        setFrameIndex((prev) => Math.min(prev, Math.max(0, res.frames.length - 1)))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować osi czasu wybranej sesji.')
    } finally {
      setLoadingDetail(false)
    }
  }, [])

  const loadReplays = useCallback(async (targetId: string) => {
    if (!targetId) return
    try {
      const res = await apiRequest<{ forks: DojoReplayForkRecord[] }>(
        `/api/timeline/sessions/${encodeURIComponent(targetId)}/replays`,
      )
      setReplays(res.forks)
      setActiveFork((prev) => (prev && res.forks.some((f) => f.id === prev.id) ? prev : res.forks[0] ?? null))
    } catch {
      // ignore optional list errors
    }
  }, [])

  useEffect(() => {
    apiRequest<{ skills: SkillMeta[] }>('/api/skills')
      .then((res) => setSkillsCatalog(res.skills))
      .catch(() => undefined)
  }, [refreshSignal])

  useEffect(() => {
    if (!selectedSessionId) return
    void loadDetail(selectedSessionId, true)
    void loadReplays(selectedSessionId)
  }, [selectedSessionId, loadDetail, loadReplays])

  // Refresh active detail silently when SSE emits without jumping the operator's scrubber position
  useEffect(() => {
    if (!selectedSessionId || refreshSignal === 0) return
    void loadDetail(selectedSessionId, false)
    void loadReplays(selectedSessionId)
  }, [refreshSignal, selectedSessionId, loadDetail, loadReplays])

  const frames = detail?.frames ?? []
  const safeFrameIdx = frames.length > 0 ? Math.min(frameIndex, frames.length - 1) : 0
  const currentFrame = frames[safeFrameIdx] ?? null

  // Playback timer with cleanup
  useEffect(() => {
    if (!playing || frames.length <= 1) return
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => {
        if (prev >= frames.length - 1) {
          setPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, 850)
    return () => window.clearInterval(timer)
  }, [playing, frames.length])

  const filteredSessions = useMemo(() => {
    const q = sessionFilter.trim().toLowerCase()
    if (!q) return sessions
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.sessionId.toLowerCase().includes(q) ||
        s.agent.toLowerCase().includes(q) ||
        (s.skillSlug ?? '').toLowerCase().includes(q),
    )
  }, [sessions, sessionFilter])

  const filteredMemorySnapshot = useMemo(() => {
    const snap = currentFrame?.memorySnapshot ?? []
    const q = memoryFilter.trim().toLowerCase()
    if (!q) return snap
    return snap.filter(
      (m) => {
        const safeTags = Array.isArray(m.tags) ? m.tags : []
        return (
          m.key.toLowerCase().includes(q) ||
          m.valuePreview.toLowerCase().includes(q) ||
          safeTags.some((t) => String(t).toLowerCase().includes(q))
        )
      },
    )
  }, [currentFrame?.memorySnapshot, memoryFilter])

  const historyUpToCurrent = useMemo(() => {
    return frames.slice(0, safeFrameIdx + 1)
  }, [frames, safeFrameIdx])

  const linkedApproval = useMemo(() => {
    if (!currentFrame?.approvalId || !detail) return null
    return detail.approvals.find((a) => a.id === currentFrame.approvalId) ?? null
  }, [currentFrame?.approvalId, detail])

  async function handleGenerateReflection() {
    if (!detail) return
    setGeneratingReflection(true)
    setError(null)
    try {
      await apiRequest('/api/reflections/generate', {
        method: 'POST',
        body: { sessionId: detail.sessionId },
      })
      await loadDetail(detail.sessionId, false)
      setRightTab('reflections')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wygenerować raportu refleksji dla sesji.')
    } finally {
      setGeneratingReflection(false)
    }
  }

  async function handleCopyText(kind: 'args' | 'output', text: string | null) {
    if (!text) return
    if (await copyTextSafe(text)) {
      setCopiedBlock(kind)
      window.setTimeout(() => setCopiedBlock(null), 1800)
    }
  }

  function openDojoReplayAtCurrentFrame() {
    if (!detail) return
    const frameNum = safeFrameIdx + 1
    setForkBranchTitle(`Fork od kroku #${frameNum}: optymalizacja gałęzi`)
    setForkPrompt(
      detail.run?.prompt ??
        detail.frames[0]?.argsText ??
        `Przeanalizuj sesję ${detail.sessionId} od kroku #${frameNum} i zweryfikuj wynik bez zbędnych powtórzeń.`,
    )
    setForkSkillSlug(detail.run?.skillSlug ?? skillsCatalog[0]?.slug ?? '')
    setForkSkillVersion(detail.run?.skillVersion ?? 'v2')
    setForkMaxSteps(Math.min(detail.run?.maxSteps ?? 5, 5))
    setForkTokenBudget(Math.min(detail.run?.maxTokenBudget ?? 16000, 16000))
    setForkToolGroupsText(
      detail.run?.allowedToolGroups?.length
        ? Array.from(new Set([...detail.run.allowedToolGroups, 'sandbox'])).join(', ')
        : 'memory, skills, graph, evolution, sandbox',
    )
    setReplayFeedback(null)
    setReplayOpen(true)
  }

  async function handleRunDojoReplay(e: React.FormEvent) {
    e.preventDefault()
    if (!detail) return
    setReplayRunning(true)
    setError(null)
    setReplayFeedback(null)
    try {
      const toolGroups = forkToolGroupsText
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean)

      const clampedSteps = Math.min(20, Math.max(1, Number.isFinite(forkMaxSteps) ? forkMaxSteps : 5))
      const clampedBudget = Math.min(150_000, Math.max(500, Number.isFinite(forkTokenBudget) ? forkTokenBudget : 16_000))

      const res = await apiRequest<{ fork: DojoReplayForkRecord }>(
        `/api/timeline/sessions/${encodeURIComponent(detail.sessionId)}/replay`,
        {
          method: 'POST',
          body: {
            forkFrameIndex: safeFrameIdx,
            branchTitle: forkBranchTitle.trim() || undefined,
            modifiedPrompt: forkPrompt.trim() || undefined,
            injectedContext: forkInjectedContext.trim() || undefined,
            skillSlug: forkSkillSlug || null,
            skillVersion: forkSkillVersion.trim() || null,
            allowedToolGroups: toolGroups.length > 0 ? toolGroups : undefined,
            maxSteps: clampedSteps,
            maxTokenBudget: clampedBudget,
            autoOptimizePrompt: forkAutoOptimizePrompt,
          },
        },
      )
      setActiveFork(res.fork)
      await loadReplays(detail.sessionId)
      setReplayFeedback(
        `Uruchomiono gałąź Dojo Replay (${res.fork.replaySessionId}): status ${res.fork.comparison.statusTransition}, zmiana tokenów ${res.fork.comparison.tokenDelta} tok (${res.fork.comparison.tokenSavingsPct >= 0 ? `-${res.fork.comparison.tokenSavingsPct}%` : `+${Math.abs(res.fork.comparison.tokenSavingsPct)}%`}).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić symulacji Dojo Replay.')
    } finally {
      setReplayRunning(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Session Selector & Context Controls */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold">Agent Timeline Debugger — poklatkowa inspekcja wykonania i pamięci</h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Przewijaj oś czasu kroku po kroku, sprawdzając dokładny stan pamięci roboczej, wyjścia narzędzi MCP oraz powiązane raporty refleksji w wybranej chwili.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {detail && currentFrame && (
              <button
                type="button"
                onClick={openDojoReplayAtCurrentFrame}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap cursor-pointer"
              >
                <GitBranch className="w-3.5 h-3.5" />
                Dojo Replay: Fork od kroku #{safeFrameIdx + 1}
              </button>
            )}
            {detail && (
              <button
                type="button"
                onClick={() => onNavigate('graph', detail.sessionId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                <Network className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Graf Pamięci (Timeline)
              </button>
            )}
            {detail?.run && (
              <button
                type="button"
                onClick={() => onNavigate('dojo', detail.run!.id)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                Otwórz w Poligonie <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadSessions()
                if (selectedSessionId) void loadDetail(selectedSessionId, false)
              }}
              disabled={loadingSessions || loadingDetail}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSessions || loadingDetail ? 'animate-spin' : ''}`} />
              Odśwież oś czasu
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="md:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              placeholder="Filtruj sesje po nazwie, ID lub agencie…"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
          </div>
          <div className="md:col-span-8">
            <label htmlFor="timeline-session-select" className="sr-only">
              Wybierz sesję agenta
            </label>
            <select
              id="timeline-session-select"
              value={selectedSessionId}
              onChange={(e) => {
                setPlaying(false)
                setSelectedSessionId(e.target.value)
              }}
              className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              {filteredSessions.length === 0 ? (
                <option value="">Brak sesji pasujących do filtra</option>
              ) : (
                filteredSessions.map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>
                    [{s.status}] {s.title.slice(0, 56)} — {s.sessionId} ({s.stepsCount} kr. · {s.totalTokens} tok · ref:{' '}
                    {s.reflectionsCount})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loadingSessions && !detail ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          <div className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="h-48 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : !detail || frames.length === 0 ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            Brak zarejestrowanych klatek wykonania dla wybranej sesji.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Uruchom zadanie w Poligonie AI lub sesję Współpracy Agentów, aby wygenerować pełną oś czasu z migawkami pamięci.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('dojo')}
            className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
          >
            Przejdź do Poligonu AI
          </button>
        </div>
      ) : (
        <>
          {/* Interactive Scrubber Deck */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* Transport Controls */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false)
                    setFrameIndex(0)
                  }}
                  disabled={safeFrameIdx === 0}
                  aria-label="Pierwsza klatka"
                  className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false)
                    setFrameIndex((i) => Math.max(0, i - 1))
                  }}
                  disabled={safeFrameIdx === 0}
                  aria-label="Poprzedni krok"
                  className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (safeFrameIdx >= frames.length - 1) {
                      setFrameIndex(0)
                      setPlaying(true)
                    } else {
                      setPlaying((p) => !p)
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {playing ? 'Pauza' : 'Odtwarzaj kroki'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false)
                    setFrameIndex((i) => Math.min(frames.length - 1, i + 1))
                  }}
                  disabled={safeFrameIdx >= frames.length - 1}
                  aria-label="Następny krok"
                  className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false)
                    setFrameIndex(frames.length - 1)
                  }}
                  disabled={safeFrameIdx >= frames.length - 1}
                  aria-label="Ostatnia klatka"
                  className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Scrubber Position Metrics */}
              {currentFrame && (
                <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    Klatka: <strong>{safeFrameIdx + 1}</strong> / {frames.length}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Czas od startu: +{currentFrame.elapsedMs.toLocaleString('pl-PL')} ms</span>
                  <span aria-hidden="true">·</span>
                  <span>Skumulowane tokeny: {currentFrame.cumulativeTokens.toLocaleString('pl-PL')}</span>
                  <span aria-hidden="true">·</span>
                  <span className={currentFrame.cumulativeErrors > 0 ? 'text-red-600 dark:text-red-400' : ''}>
                    Błędy do tego kroku: {currentFrame.cumulativeErrors}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Klucze w pamięci: {currentFrame.memorySnapshot.length}</span>
                </div>
              )}
            </div>

            {/* Range Slider */}
            <div className="space-y-2">
              <label htmlFor="timeline-scrubber-range" className="sr-only">
                Oś czasu kroków wykonania agenta
              </label>
              <input
                id="timeline-scrubber-range"
                type="range"
                min={0}
                max={Math.max(0, frames.length - 1)}
                value={safeFrameIdx}
                onChange={(e) => {
                  setPlaying(false)
                  setFrameIndex(Number.parseInt(e.target.value, 10) || 0)
                }}
                className="w-full accent-blue-600 cursor-pointer"
              />

              {/* Clickable Step Markers Strip */}
              <div className="flex items-center gap-1 overflow-x-auto pb-1">
                {frames.map((fr, idx) => {
                  const active = idx === safeFrameIdx
                  const hasMemChange = fr.memorySnapshot.some((m) => m.changedInCurrentStep)
                  const isErr = fr.status === 'error' || fr.kind === 'error'
                  return (
                    <button
                      key={fr.frameIndex}
                      type="button"
                      onClick={() => {
                        setPlaying(false)
                        setFrameIndex(idx)
                      }}
                      title={`#${idx + 1}: ${fr.title}`}
                      className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-blue-600 border-blue-600 text-white font-semibold'
                          : isErr
                            ? 'bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300'
                            : hasMemChange
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                              : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                      }`}
                    >
                      #{idx + 1} {fr.tool ? fr.tool.slice(0, 14) : FRAME_KIND_LABEL[fr.kind].slice(0, 12)}
                      {hasMemChange ? ' [M]' : ''}
                      {isErr ? ' [!]' : ''}
                    </button>
                  )
                })}
              </div>
            </div>
          </section>

          {/* 3-Column Synchronized State Inspector */}
          {currentFrame && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Column 1: Active Step & Tool I/O */}
              <section className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Krok #{safeFrameIdx + 1} · {FRAME_KIND_LABEL[currentFrame.kind]}
                  </p>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                    {currentFrame.title}
                  </h3>
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Czas: {formatTimestamp(currentFrame.ts)} · Aktor: {currentFrame.actor} · Status:{' '}
                    <strong
                      className={
                        currentFrame.status === 'error'
                          ? 'text-red-600 dark:text-red-400'
                          : currentFrame.status === 'pending'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }
                    >
                      {currentFrame.status}
                    </strong>
                  </p>
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {currentFrame.tool ? `Narzędzie: ${currentFrame.tool} · ` : ''}
                    {currentFrame.durationMs !== null ? `Czas trwania: ${currentFrame.durationMs} ms · ` : ''}
                    Tokeny kroku: {currentFrame.stepTokens}
                  </p>
                </div>

                {linkedApproval && (
                  <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-xs space-y-1">
                    <p className="font-semibold">Powiązany wniosek Bramki Zgód ({linkedApproval.id})</p>
                    <p className="font-mono text-[11px]">
                      Stan: {linkedApproval.status} · Ryzyko: {linkedApproval.riskLevel} · sha256:
                      {linkedApproval.paramsHash.slice(0, 12)}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">{linkedApproval.reason}</p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Argumenty wejściowe / kontekst kroku
                    </span>
                    {currentFrame.argsText && (
                      <button
                        type="button"
                        onClick={() => void handleCopyText('args', currentFrame.argsText)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        {copiedBlock === 'args' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedBlock === 'args' ? 'Skopiowano' : 'Kopiuj'}
                      </button>
                    )}
                  </div>
                  <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto max-h-48 whitespace-pre-wrap break-words">
                    {currentFrame.argsText || '(Brak argumentów dla tego kroku)'}
                  </pre>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Zwrócone wyjście narzędzia / odpowiedź
                    </span>
                    {currentFrame.outputText && (
                      <button
                        type="button"
                        onClick={() => void handleCopyText('output', currentFrame.outputText)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        {copiedBlock === 'output' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedBlock === 'output' ? 'Skopiowano' : 'Kopiuj'}
                      </button>
                    )}
                  </div>
                  <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto max-h-64 whitespace-pre-wrap break-words">
                    {currentFrame.outputText || '(Brak wyjścia tekstowego na tym etapie)'}
                  </pre>
                </div>
              </section>

              {/* Column 2: Reconstructed Working Memory Snapshot at Frame k */}
              <section className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Stan pamięci w kroku #{safeFrameIdx + 1} ({currentFrame.memorySnapshot.length})
                      </h3>
                    </div>
                  </div>
                  <input
                    type="search"
                    value={memoryFilter}
                    onChange={(e) => setMemoryFilter(e.target.value)}
                    placeholder="Szukaj klucza lub treści w migawce pamięci…"
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                {filteredMemorySnapshot.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                    W chwili wykonania kroku #{safeFrameIdx + 1} pamięć robocza nie zawiera wpisów pasujących do widoku.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
                    {filteredMemorySnapshot.map((mem) => {
                      const tagsText = Array.isArray(mem.tags) ? mem.tags.join(', ') : ''
                      return (
                        <div
                          key={mem.key}
                          className={`p-4 space-y-1.5 text-xs ${
                            mem.changedInCurrentStep
                              ? mem.changeKind === 'deleted'
                                ? 'bg-red-50/60 dark:bg-red-950/30'
                                : 'bg-emerald-50/60 dark:bg-emerald-950/30'
                              : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
                              {mem.key}
                            </span>
                            {mem.changedInCurrentStep && (
                              <span
                                className={`font-mono text-[11px] font-semibold shrink-0 ${
                                  mem.changeKind === 'deleted'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {mem.changeKind === 'deleted' ? 'USUNIĘTO TERAZ' : 'ZAPISANO TERAZ'}
                              </span>
                            )}
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words font-mono text-[11px]">
                            {mem.valuePreview}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            Źródło: {mem.source === 'trace_mutation' ? 'mutacja w sesji' : 'magazyn trwały'}
                            {tagsText ? ` · Tagi: ${tagsText}` : ''}
                          </p>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Column 3: Cumulative Tool History (0..k) & Session Reflection Logs */}
              <section className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setRightTab('history')}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                        rightTab === 'history'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Historia 1–{safeFrameIdx + 1}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightTab('reflections')}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                        rightTab === 'reflections'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Refleksje ({detail.reflections.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={generatingReflection}
                    onClick={() => void handleGenerateReflection()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                    {generatingReflection ? 'Analiza…' : 'Nowa refleksja'}
                  </button>
                </div>

                {rightTab === 'history' ? (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
                    {historyUpToCurrent.map((item) => {
                      const isCurrent = item.frameIndex === safeFrameIdx
                      return (
                        <button
                          key={item.frameIndex}
                          type="button"
                          onClick={() => {
                            setPlaying(false)
                            setFrameIndex(item.frameIndex)
                          }}
                          className={`w-full p-3.5 text-left text-xs transition-colors cursor-pointer ${
                            isCurrent
                              ? 'bg-blue-50/80 dark:bg-blue-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              #{item.frameIndex + 1} {item.tool ?? FRAME_KIND_LABEL[item.kind]}
                            </span>
                            <span
                              className={
                                item.status === 'error'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }
                            >
                              +{item.elapsedMs} ms
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 line-clamp-1 mt-0.5">{item.title}</p>
                          {item.outputText && (
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-1 break-all">
                              {item.outputText}
                            </p>
                          )}
                        </button>
                      )
                    })}
                  </div>
                ) : detail.reflections.length === 0 ? (
                  <div className="p-6 space-y-3 text-xs text-slate-500 dark:text-slate-400">
                    <p>Brak zapisanych raportów refleksji dla sesji <code className="font-mono">{detail.sessionId}</code>.</p>
                    <p>
                      Kliknij „Nowa refleksja” powyżej, aby przeanalizować dowody ze śladów wykonania i zapisać obserwacje oraz hipotezę przyczynową.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
                    {detail.reflections.map((ref) => (
                      <div key={ref.id} className="p-4 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{ref.title}</p>
                          <button
                            type="button"
                            onClick={() => onNavigate('reflections', ref.id)}
                            className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                          >
                            Szczegóły <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Waga: {ref.severity} · Pewność: {ref.confidence} · Weryfikacja: {ref.verificationStatus}
                        </p>
                        <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                          <p className="font-medium text-slate-800 dark:text-slate-200 mb-1">Hipoteza przyczyny głównej:</p>
                          <p className="text-slate-600 dark:text-slate-300">{ref.rootCauseHypothesis}</p>
                        </div>
                        {ref.observations.length > 0 && (
                          <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                            {ref.observations.map((obs, idx) => (
                              <li key={idx}>{obs}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* Dojo Replay Branch Forking & Simulation Deck */}
          {(replayOpen || replays.length > 0) && currentFrame && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <GitBranch className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <h3 className="text-sm font-semibold">
                      Dojo Replay — Rozwidlanie (Fork) Gałęzi Wykonania i Porównanie Wyników
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Rozwidlij historię w dowolnym kroku (aktualnie: klatka #{safeFrameIdx + 1} · {currentFrame.title}), zmień parametry, prompt lub przypiętego skilla i uruchom nową symulację ze zweryfikowanym porównaniem wyniku.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => (replayOpen ? setReplayOpen(false) : openDojoReplayAtCurrentFrame())}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {replayOpen ? 'Ukryj konfigurator forka' : `Nowy fork od kroku #${safeFrameIdx + 1}`}
                </button>
              </div>

              {replayFeedback && (
                <div role="status" className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                  {replayFeedback}
                </div>
              )}

              {replayOpen && (
                <form onSubmit={(e) => void handleRunDojoReplay(e)} className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                  <div className="lg:col-span-6 space-y-3">
                    <div className="space-y-1">
                      <label htmlFor="replay-branch-title" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Nazwa gałęzi Dojo Replay (punkt rozwidlenia: krok #{safeFrameIdx + 1})
                      </label>
                      <input
                        id="replay-branch-title"
                        type="text"
                        value={forkBranchTitle}
                        onChange={(e) => setForkBranchTitle(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="replay-prompt" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Zmodyfikowany prompt wejściowy dla nowej gałęzi
                      </label>
                      <textarea
                        id="replay-prompt"
                        rows={3}
                        value={forkPrompt}
                        onChange={(e) => setForkPrompt(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="replay-context" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Dodatkowy kontekst / wskazówka wstrzyknięta w punkcie rozwidlenia
                      </label>
                      <input
                        id="replay-context"
                        type="text"
                        value={forkInjectedContext}
                        onChange={(e) => setForkInjectedContext(e.target.value)}
                        placeholder="Np. Użyj knowledge_context i zweryfikuj wynik w sandbox_vm_eval…"
                        className="w-full px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-6 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="replay-skill" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Przypięty Skill
                        </label>
                        <select
                          id="replay-skill"
                          value={forkSkillSlug}
                          onChange={(e) => setForkSkillSlug(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        >
                          <option value="">(Bez przypiętego skilla)</option>
                          {skillsCatalog.map((sk) => (
                            <option key={sk.slug} value={sk.slug}>
                              {sk.slug} ({sk.latestVersion ?? 'v1'})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="replay-skill-ver" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Wersja Skilla
                        </label>
                        <input
                          id="replay-skill-ver"
                          type="text"
                          value={forkSkillVersion}
                          onChange={(e) => setForkSkillVersion(e.target.value)}
                          placeholder="np. v2 lub latest"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="replay-max-steps" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Limit kroków (maxSteps)
                        </label>
                        <input
                          id="replay-max-steps"
                          type="number"
                          min={1}
                          max={20}
                          value={forkMaxSteps}
                          onChange={(e) => {
                            const val = Number.parseInt(e.target.value, 10)
                            setForkMaxSteps(Number.isFinite(val) ? Math.min(20, Math.max(1, val)) : 5)
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="replay-token-budget" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Budżet tokenów
                        </label>
                        <input
                          id="replay-token-budget"
                          type="number"
                          min={500}
                          max={150000}
                          step={500}
                          value={forkTokenBudget}
                          onChange={(e) => {
                            const val = Number.parseInt(e.target.value, 10)
                            setForkTokenBudget(Number.isFinite(val) ? Math.min(150000, Math.max(500, val)) : 16000)
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="replay-tool-groups" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Dostępne grupy narzędzi MCP (oddzielone przecinkami)
                      </label>
                      <input
                        id="replay-tool-groups"
                        type="text"
                        value={forkToolGroupsText}
                        onChange={(e) => setForkToolGroupsText(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={forkAutoOptimizePrompt}
                          onChange={(e) => setForkAutoOptimizePrompt(e.target.checked)}
                          className="rounded border-slate-300 dark:border-slate-700"
                        />
                        <span>Użyj dyrektyw Trace Auto-Optimizera</span>
                      </label>
                      <button
                        type="submit"
                        disabled={replayRunning}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {replayRunning ? 'Symulacja gałęzi…' : 'Uruchom symulację Dojo Replay'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Replay Branches Selector & Side-by-Side Comparison */}
              {replays.length > 0 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {replays.map((fk) => {
                      const active = activeFork?.id === fk.id
                      return (
                        <button
                          key={fk.id}
                          type="button"
                          onClick={() => setActiveFork(fk)}
                          className={`px-3 py-1.5 text-xs rounded-md border font-mono transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-600 border-emerald-600 text-white font-semibold'
                              : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 hover:border-slate-400'
                          }`}
                        >
                          {fk.branchTitle.slice(0, 44)} · #{fk.forkFrameIndex + 1}
                        </button>
                      )
                    })}
                  </div>

                  {activeFork && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-2 text-xs">
                          <p className="font-semibold text-slate-700 dark:text-slate-300">
                            Oryginalna gałąź (przed forkiem / po kroku #{activeFork.forkFrameIndex + 1})
                          </p>
                          <p className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            Status: <strong>{activeFork.originalBranchOutcome.status}</strong> · Kroki:{' '}
                            {activeFork.originalBranchOutcome.totalStepsCount} · Tokeny:{' '}
                            {activeFork.originalBranchOutcome.totalTokens} · Błędy:{' '}
                            {activeFork.originalBranchOutcome.errorsCount}
                          </p>
                          <p className="text-slate-600 dark:text-slate-300">
                            {activeFork.originalBranchOutcome.finalSummary}
                          </p>
                        </div>

                        <div className="p-4 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-2 text-xs">
                          <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                            Nowa gałąź Dojo Replay ({activeFork.replaySessionId})
                          </p>
                          <p className="font-mono tabular-nums text-[11px] text-emerald-700 dark:text-emerald-300">
                            Status: <strong>{activeFork.replayBranchOutcome.status}</strong> · Kroki:{' '}
                            {activeFork.replayBranchOutcome.totalStepsCount} · Tokeny:{' '}
                            {activeFork.replayBranchOutcome.totalTokens} ({activeFork.comparison.tokenSavingsPct >= 0 ? `-${activeFork.comparison.tokenSavingsPct}%` : `+${Math.abs(activeFork.comparison.tokenSavingsPct)}%`}) · Błędy:{' '}
                            {activeFork.replayBranchOutcome.errorsCount}
                          </p>
                          <p className="text-slate-700 dark:text-slate-200">
                            {activeFork.replayBranchOutcome.finalSummary}
                          </p>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold">
                            Analiza rozbieżności ({activeFork.comparison.statusTransition})
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            {activeFork.liveDojoRunId ? (
                              <button
                                type="button"
                                onClick={() => onNavigate('dojo', activeFork.liveDojoRunId!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-mono cursor-pointer"
                              >
                                <ArrowUpRight className="w-3 h-3" />
                                Powiązany Run Dojo: {activeFork.liveDojoRunId.slice(0, 14)}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate('dojo', undefined, {
                                    title: activeFork.branchTitle,
                                    prompt:
                                      activeFork.modifiedConfig.optimizedPromptUsed ?? activeFork.modifiedConfig.prompt,
                                    skillSlug: activeFork.modifiedConfig.skillSlug,
                                    skillVersion: activeFork.modifiedConfig.skillVersion,
                                    allowedToolGroups: activeFork.modifiedConfig.allowedToolGroups,
                                    maxSteps: Math.min(20, Math.max(1, activeFork.modifiedConfig.maxSteps)),
                                    maxTokenBudget: Math.min(
                                      150_000,
                                      Math.max(500, activeFork.modifiedConfig.maxTokenBudget),
                                    ),
                                    sourceLabel: `Dojo Replay: ${activeFork.branchTitle}`,
                                    sourceForkId: activeFork.id,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium cursor-pointer"
                              >
                                <Play className="w-3 h-3" />
                                Uruchom ten fork na żywo w Poligonie
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-slate-600 dark:text-slate-300">
                          {activeFork.comparison.divergenceAnalysis}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Zmiany parametrów: {activeFork.comparison.parameterChangesSummary.join(' · ')}
                        </p>

                        {Array.isArray(activeFork.inheritedMemoryKeys) && activeFork.inheritedMemoryKeys.length > 0 && (
                          <div className="pt-1">
                            <span className="text-[11px] font-medium text-slate-500 block mb-1">
                              Odziedziczone klucze pamięci w punkcie forka ({activeFork.inheritedMemoryKeys.length}):
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {activeFork.inheritedMemoryKeys.map((k) => (
                                <code
                                  key={k}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                                >
                                  {k}
                                </code>
                              ))}
                            </div>
                          </div>
                        )}

                        {activeFork.modifiedConfig.optimizedPromptUsed && (
                          <details className="pt-1">
                            <summary className="cursor-pointer text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline">
                              Pokaż zoptymalizowany prompt użyty przez Dojo Replay (Trace Auto-Optimizer)
                            </summary>
                            <pre className="mt-2 p-3 rounded bg-slate-900 text-slate-100 text-[11px] font-mono whitespace-pre-wrap break-words max-h-52 overflow-y-auto">
                              {activeFork.modifiedConfig.optimizedPromptUsed}
                            </pre>
                          </details>
                        )}
                      </div>

                      <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
                        {activeFork.simulatedSteps.map((st) => (
                          <div key={st.stepNumber} className="p-3 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                              <span className="font-semibold">
                                Krok Replay #{st.frameIndex + 1} · {st.tool ?? st.kind} — {st.title}
                              </span>
                              <span className="text-slate-500">
                                {st.durationMs} ms · {st.tokens} tok
                              </span>
                            </div>
                            <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words">
                              {st.outputExcerpt}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
