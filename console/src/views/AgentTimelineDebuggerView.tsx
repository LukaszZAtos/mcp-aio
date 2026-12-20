import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useViewSearchField } from '../lib/view-state'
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

  const [sessionFilter, setSessionFilter] = useViewSearchField()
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-listy-ew0ilh'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-osi-meerb2'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wygenerowac-raportu-kxo3ub'))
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
    setForkBranchTitle(__t('fork-od-kroku-0-optymalizacja-iysf2p', { 0: frameNum }))
    setForkPrompt(
      detail.run?.prompt ??
        detail.frames[0]?.argsText ??
        __t('przeanalizuj-sesje-0-od-kroku-1yvavg', { 0: detail.sessionId, 1: frameNum }),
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
        __t('uruchomiono-galaz-dojo-replay-0-yu3512', { 0: res.fork.replaySessionId, 1: res.fork.comparison.statusTransition, 2: res.fork.comparison.tokenDelta, 3: res.fork.comparison.tokenSavingsPct >= 0 ? `-${res.fork.comparison.tokenSavingsPct}%` : `+${Math.abs(res.fork.comparison.tokenSavingsPct)}%` }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-symulacji-2gdwf2'))
    } finally {
      setReplayRunning(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Session Selector & Context Controls */}
      <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-accent shrink-0" />
              <h2 className="text-sm font-semibold">{__t('agent-timeline-debugger-poklatkowa-inspekcja-xzc19f')}</h2>
            </div>
            <p className="text-xs text-ink">
              {__t('przewijaj-os-czasu-kroku-po-25soa8')}</p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {detail && currentFrame && (
              <button
                type="button"
                onClick={openDojoReplayAtCurrentFrame}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent whitespace-nowrap cursor-pointer"
              >
                <GitBranch className="w-3.5 h-3.5" />
                {__t('dojo-replay-fork-od-kroku-0r3478')}{safeFrameIdx + 1}
              </button>
            )}
            {detail && (
              <button
                type="button"
                onClick={() => onNavigate('graph', detail.sessionId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
              >
                <Network className="w-3.5 h-3.5 text-ok" />
                {__t('graf-pamieci-timeline-hocm77')}{' '}</button>
            )}
            {detail?.run && (
              <button
                type="button"
                onClick={() => onNavigate('dojo', detail.run!.id)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
              >
                {__t('otworz-w-poligonie-sse2sp')}{' '}<ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadSessions()
                if (selectedSessionId) void loadDetail(selectedSessionId, false)
              }}
              disabled={loadingSessions || loadingDetail}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSessions || loadingDetail ? 'animate-spin' : ''}`} />
              {__t('odswiez-os-czasu-my1qg4')}{' '}</button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-line">
          <div className="md:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-muted-ink absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              placeholder={__t('filtruj-sesje-po-nazwie-id-b5p1kk')}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-raised border border-line"
            />
          </div>
          <div className="md:col-span-8">
            <label htmlFor="timeline-session-select" className="sr-only">
              {__t('wybierz-sesje-agenta-v6ablx')}</label>
            <select aria-label={__t('wybierz-sesje-agenta-v6ablx')}
              id="timeline-session-select"
              value={selectedSessionId}
              onChange={(e) => {
                setPlaying(false)
                setSelectedSessionId(e.target.value)
              }}
              className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
            >
              {filteredSessions.length === 0 ? (
                <option value="">{__t('brak-sesji-pasujacych-do-filtra-wu2bn9')}</option>
              ) : (
                filteredSessions.map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>
                    [{s.status}] {s.title.slice(0, 56)} — {s.sessionId} ({s.stepsCount} {__t('r130.stepsShort')} · {s.totalTokens} {__t('tok-ref-x7c5dh')}{' '}
                    {s.reflectionsCount})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadSessions()}
        />
      )}

      {loadingSessions && !detail ? (
        <div className="bg-surface border border-line rounded-lg p-6 space-y-3">
          <div className="h-10 rounded bg-raised animate-pulse" />
          <div className="h-48 rounded bg-raised animate-pulse" />
        </div>
      ) : !detail || frames.length === 0 ? (
        <div className="bg-surface border border-line rounded-lg p-8 text-center space-y-3">
          <p className="text-sm font-medium text-ink">
            {__t('brak-zarejestrowanych-klatek-wykonania-dla-w3lsz6')}</p>
          <p className="text-xs text-muted-ink">
            {__t('uruchom-zadanie-w-poligonie-ai-g0i7kx')}</p>
          <button
            type="button"
            onClick={() => onNavigate('dojo')}
            className="px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
          >
            {__t('przejdz-do-poligonu-ai-spvc0i')}</button>
        </div>
      ) : (
        <>
          {/* Interactive Scrubber Deck */}
          <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* Transport Controls */}
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false)
                    setFrameIndex(0)
                  }}
                  disabled={safeFrameIdx === 0}
                  aria-label={__t('pierwsza-klatka-09y0yc')}
                  className="p-2 rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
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
                  aria-label={__t('poprzedni-krok-k3kg5v')}
                  className="p-2 rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {playing ? __t('pauza-eoh9zw') : __t('odtwarzaj-kroki-gfqmk3')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false)
                    setFrameIndex((i) => Math.min(frames.length - 1, i + 1))
                  }}
                  disabled={safeFrameIdx >= frames.length - 1}
                  aria-label={__t('nastepny-krok-pkf1e6')}
                  className="p-2 rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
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
                  aria-label={__t('ostatnia-klatka-tnvr0y')}
                  className="p-2 rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Scrubber Position Metrics */}
              {currentFrame && (
                <div className="text-xs font-mono tabular-nums text-ink flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    {__t('klatka-ou73vj')}{' '}<strong>{safeFrameIdx + 1}</strong> / {frames.length}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{__t('czas-od-startu-x1dm1d')}{currentFrame.elapsedMs.toLocaleString('pl-PL')} ms</span>
                  <span aria-hidden="true">·</span>
                  <span>{__t('skumulowane-tokeny-pkhe8q')}{' '}{currentFrame.cumulativeTokens.toLocaleString('pl-PL')}</span>
                  <span aria-hidden="true">·</span>
                  <span className={currentFrame.cumulativeErrors > 0 ? 'text-danger' : ''}>
                    {__t('bledy-do-tego-kroku-eepgvb')}{' '}{currentFrame.cumulativeErrors}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{__t('klucze-w-pamieci-2to4kw')}{' '}{currentFrame.memorySnapshot.length}</span>
                </div>
              )}
            </div>

            {/* Range Slider */}
            <div className="space-y-2">
              <label htmlFor="timeline-scrubber-range" className="sr-only">
                {__t('os-czasu-krokow-wykonania-agenta-uffh27')}</label>
              <input aria-label={__t('pierwsza-klatka-09y0yc')}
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
                      className={`px-2 py-1 text-xs font-mono tabular-nums rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-accent border-accent text-on-accent font-semibold'
                          : isErr
                            ? 'bg-danger-soft border-danger text-danger'
                            : hasMemChange
                              ? 'bg-ok-soft border-ok text-ok'
                              : 'bg-raised border-line text-ink hover:border-line'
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
              <section className="lg:col-span-4 bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="pb-3 border-b border-line space-y-1">
                  <p className="text-xs font-mono uppercase tracking-wider text-muted-ink">
                    {__t('krok-d5oxt3')}{safeFrameIdx + 1} · {FRAME_KIND_LABEL[currentFrame.kind]}
                  </p>
                  <h3 className="text-sm font-semibold text-ink break-words">
                    {currentFrame.title}
                  </h3>
                  <p className="text-xs font-mono tabular-nums text-muted-ink">
                    {__t('czas-k7yvpi')}{' '}{formatTimestamp(currentFrame.ts)} {__t('aktor-qqar77')}{' '}{currentFrame.actor} {__t('status-d5q1nm')}{' '}
                    <strong
                      className={
                        currentFrame.status === 'error'
                          ? 'text-danger'
                          : currentFrame.status === 'pending'
                            ? 'text-warn'
                            : 'text-ok'
                      }
                    >
                      {currentFrame.status}
                    </strong>
                  </p>
                  <p className="text-xs font-mono tabular-nums text-muted-ink">
                    {currentFrame.tool ? __t('narzedzie-0-89l45w', { 0: currentFrame.tool }) : ''}
                    {currentFrame.durationMs !== null ? __t('czas-trwania-0-ms-oh2tvp', { 0: currentFrame.durationMs }) : ''}
                    {__t('tokeny-kroku-pypxpz')}{' '}{currentFrame.stepTokens}
                  </p>
                </div>

                {linkedApproval && (
                  <div className="p-3 rounded-md bg-warn-soft border border-warn text-xs space-y-1">
                    <p className="font-semibold">{__t('powiazany-wniosek-bramki-zgod-avbo7f')}{linkedApproval.id})</p>
                    <p className="font-mono text-xs">
                      {__t('stan-op6x5p')}{' '}{linkedApproval.status} {__t('ryzyko-afwyn2')}{' '}{linkedApproval.riskLevel} · sha256:
                      {linkedApproval.paramsHash.slice(0, 12)}
                    </p>
                    <p className="text-ink">{linkedApproval.reason}</p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink">
                      {__t('argumenty-wejsciowe-kontekst-kroku-b4f2ep')}</span>
                    {currentFrame.argsText && (
                      <button
                        type="button"
                        onClick={() => void handleCopyText('args', currentFrame.argsText)}
                        className="inline-flex items-center gap-1 text-xs text-muted-ink hover:text-ink cursor-pointer"
                      >
                        {copiedBlock === 'args' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedBlock === 'args' ? __t('skopiowano-qkqmur') : __t('kopiuj-wvoq9f')}
                      </button>
                    )}
                  </div>
                  <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-48 whitespace-pre-wrap break-words">
                    {currentFrame.argsText || __t('brak-argumentow-dla-tego-kroku-v5i8ep')}
                  </pre>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink">
                      {__t('zwrocone-wyjscie-narzedzia-odpowiedz-avfbdm')}</span>
                    {currentFrame.outputText && (
                      <button
                        type="button"
                        onClick={() => void handleCopyText('output', currentFrame.outputText)}
                        className="inline-flex items-center gap-1 text-xs text-muted-ink hover:text-ink cursor-pointer"
                      >
                        {copiedBlock === 'output' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedBlock === 'output' ? __t('skopiowano-qkqmur') : __t('kopiuj-wvoq9f')}
                      </button>
                    )}
                  </div>
                  <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-64 whitespace-pre-wrap break-words">
                    {currentFrame.outputText || __t('brak-wyjscia-tekstowego-na-tym-lx8h9t')}
                  </pre>
                </div>
              </section>

              {/* Column 2: Reconstructed Working Memory Snapshot at Frame k */}
              <section className="lg:col-span-4 bg-surface border border-line rounded-lg overflow-hidden">
                <div className="p-4 border-b border-line space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Database className="w-4 h-4 text-ok shrink-0" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                        {__t('stan-pamieci-w-kroku-1650qj')}{safeFrameIdx + 1} ({currentFrame.memorySnapshot.length})
                      </h3>
                    </div>
                  </div>
                  <input
                    type="search"
                    value={memoryFilter}
                    onChange={(e) => setMemoryFilter(e.target.value)}
                    placeholder={__t('szukaj-klucza-lub-tresci-w-ph7dy2')}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                </div>

                {filteredMemorySnapshot.length === 0 ? (
                  <div className="p-6 text-xs text-muted-ink">
                    {__t('w-chwili-wykonania-kroku-5dp1pw')}{safeFrameIdx + 1} {__t('pamiec-robocza-nie-zawiera-wpisow-v0sfot')}{' '}</div>
                ) : (
                  <div tabIndex={0} className="divide-y divide-line max-h-[520px] overflow-y-auto">
                    {filteredMemorySnapshot.map((mem) => {
                      const tagsText = Array.isArray(mem.tags) ? mem.tags.join(', ') : ''
                      return (
                        <div
                          key={mem.key}
                          className={`p-4 space-y-1.5 text-xs ${
                            mem.changedInCurrentStep
                              ? mem.changeKind === 'deleted'
                                ? 'bg-danger-soft/60'
                                : 'bg-ok-soft/60'
                              : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-ink break-all">
                              {mem.key}
                            </span>
                            {mem.changedInCurrentStep && (
                              <span
                                className={`font-mono text-xs font-semibold shrink-0 ${
                                  mem.changeKind === 'deleted'
                                    ? 'text-danger'
                                    : 'text-ok'
                                }`}
                              >
                                {mem.changeKind === 'deleted' ? __t('usunieto-teraz-cvnhfy') : __t('zapisano-teraz-clk26o')}
                              </span>
                            )}
                          </div>
                          <p className="text-ink whitespace-pre-wrap break-words font-mono text-xs">
                            {mem.valuePreview}
                          </p>
                          <p className="text-xs text-muted-ink font-mono tabular-nums">
                            {__t('zrodlo-28ytmk')}{' '}{mem.source === 'trace_mutation' ? __t('mutacja-w-sesji-imhkw5') : __t('magazyn-trwaly-5plkmf')}
                            {tagsText ? __t('tagi-0-c95xut', { 0: tagsText }) : ''}
                          </p>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Column 3: Cumulative Tool History (0..k) & Session Reflection Logs */}
              <section className="lg:col-span-4 bg-surface border border-line rounded-lg overflow-hidden">
                <div className="p-3 border-b border-line flex items-center justify-between gap-2">
                  <div className="inline-flex p-0.5 rounded-md bg-raised border border-line">
                    <button
                      type="button"
                      onClick={() => setRightTab('history')}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                        rightTab === 'history'
                          ? 'bg-surface text-ink'
                          : 'text-muted-ink'
                      }`}
                    >
                      {__t('historia-1-p9zomi')}{safeFrameIdx + 1}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightTab('reflections')}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                        rightTab === 'reflections'
                          ? 'bg-surface text-ink'
                          : 'text-muted-ink'
                      }`}
                    >
                      {__t('refleksje-eikfky')}{detail.reflections.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={generatingReflection}
                    onClick={() => void handleGenerateReflection()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-accent" />
                    {generatingReflection ? __t('analiza-z56q5n') : __t('nowa-refleksja-5pz38r')}
                  </button>
                </div>

                {rightTab === 'history' ? (
                  <div className="divide-y divide-line max-h-[520px] overflow-y-auto">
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
                              ? 'bg-accent-soft/80'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                            <span className="font-semibold text-ink">
                              #{item.frameIndex + 1} {item.tool ?? FRAME_KIND_LABEL[item.kind]}
                            </span>
                            <span
                              className={
                                item.status === 'error'
                                  ? 'text-danger'
                                  : 'text-muted-ink'
                              }
                            >
                              +{item.elapsedMs} ms
                            </span>
                          </div>
                          <p className="text-ink line-clamp-1 mt-0.5">{item.title}</p>
                          {item.outputText && (
                            <p className="font-mono text-xs text-muted-ink line-clamp-2 mt-1 break-all">
                              {item.outputText}
                            </p>
                          )}
                        </button>
                      )
                    })}
                  </div>
                ) : detail.reflections.length === 0 ? (
                  <div className="p-6 space-y-3 text-xs text-muted-ink">
                    <p>{__t('brak-zapisanych-raportow-refleksji-dla-c6ynnn')}{' '}<code className="font-mono">{detail.sessionId}</code>.</p>
                    <p>
                      {__t('kliknij-nowa-refleksja-powyzej-aby-7cje6l')}</p>
                  </div>
                ) : (
                  <div className="divide-y divide-line max-h-[520px] overflow-y-auto">
                    {detail.reflections.map((ref) => (
                      <div key={ref.id} className="p-4 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold text-ink">{ref.title}</p>
                          <button
                            type="button"
                            onClick={() => onNavigate('reflections', ref.id)}
                            className="inline-flex items-center gap-0.5 text-accent hover:underline shrink-0 cursor-pointer"
                          >
                            {__t('szczegoly-6bhmfz')}{' '}<ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="font-mono text-xs text-muted-ink">
                          {__t('waga-qs5nkt')}{' '}{ref.severity} {__t('pewnosc-mraaqj')}{' '}{ref.confidence} {__t('weryfikacja-ufftsk')}{' '}{ref.verificationStatus}
                        </p>
                        <div className="p-2.5 rounded bg-raised border border-line">
                          <p className="font-medium text-ink mb-1">{__t('hipoteza-przyczyny-glownej-mkhlrh')}</p>
                          <p className="text-ink">{ref.rootCauseHypothesis}</p>
                        </div>
                        {ref.observations.length > 0 && (
                          <ul className="list-disc pl-4 space-y-1 text-ink">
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
            <section className="bg-surface border border-line rounded-lg p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-line">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <GitBranch className="w-4 h-4 text-ok" />
                    <h3 className="text-sm font-semibold">
                      {__t('dojo-replay-rozwidlanie-fork-galezi-0zfi0n')}</h3>
                  </div>
                  <p className="text-xs text-ink">
                    {__t('rozwidlij-historie-w-dowolnym-kroku-o0ny7n')}{safeFrameIdx + 1} · {currentFrame.title}{__t('zmien-parametry-prompt-lub-przypietego-ct5dbm')}{' '}</p>
                </div>
                <button
                  type="button"
                  onClick={() => (replayOpen ? setReplayOpen(false) : openDojoReplayAtCurrentFrame())}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                >
                  {replayOpen ? __t('ukryj-konfigurator-forka-cyuk0s') : __t('nowy-fork-od-kroku-0-9rw5q0', { 0: safeFrameIdx + 1 })}
                </button>
              </div>

              {replayFeedback && (
                <div role="status" className="p-3 rounded-md bg-ok-soft border border-ok text-xs text-ink">
                  {replayFeedback}
                </div>
              )}

              {replayOpen && (
                <form onSubmit={(e) => void handleRunDojoReplay(e)} className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 rounded-lg bg-raised border border-line">
                  <div className="lg:col-span-6 space-y-3">
                    <div className="space-y-1">
                      <label htmlFor="replay-branch-title" className="block text-xs font-medium text-ink">
                        {__t('nazwa-galezi-dojo-replay-punkt-fzwcc7')}{safeFrameIdx + 1})
                      </label>
                      <input
                        id="replay-branch-title"
                        type="text"
                        value={forkBranchTitle}
                        onChange={(e) => setForkBranchTitle(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-md bg-surface border border-line"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="replay-prompt" className="block text-xs font-medium text-ink">
                        {__t('zmodyfikowany-prompt-wejsciowy-dla-nowej-9jlg6y')}</label>
                      <textarea aria-label={__t('zmodyfikowany-prompt-wejsciowy-dla-nowej-9jlg6y')}
                        id="replay-prompt"
                        rows={3}
                        value={forkPrompt}
                        onChange={(e) => setForkPrompt(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md bg-surface border border-line"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="replay-context" className="block text-xs font-medium text-ink">
                        {__t('dodatkowy-kontekst-wskazowka-wstrzyknieta-w-mlgheu')}</label>
                      <input aria-label={__t('dodatkowy-kontekst-wskazowka-wstrzyknieta-w-mlgheu')}
                        id="replay-context"
                        type="text"
                        value={forkInjectedContext}
                        onChange={(e) => setForkInjectedContext(e.target.value)}
                        placeholder={__t('np-uzyj-knowledge-context-i-krafuj')}
                        className="w-full px-3 py-1.5 text-xs rounded-md bg-surface border border-line"
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-6 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="replay-skill" className="block text-xs font-medium text-ink">
                          {__t('przypiety-skill-qxkekq')}</label>
                        <select aria-label={__t('przypiety-skill-qxkekq')}
                          id="replay-skill"
                          value={forkSkillSlug}
                          onChange={(e) => setForkSkillSlug(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                        >
                          <option value="">{__t('bez-przypietego-skilla-zs1wxh')}</option>
                          {skillsCatalog.map((sk) => (
                            <option key={sk.slug} value={sk.slug}>
                              {sk.slug} ({sk.latestVersion ?? 'v1'})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="replay-skill-ver" className="block text-xs font-medium text-ink">
                          {__t('wersja-skilla-kpy5f1')}</label>
                        <input aria-label={__t('wersja-skilla-kpy5f1')}
                          id="replay-skill-ver"
                          type="text"
                          value={forkSkillVersion}
                          onChange={(e) => setForkSkillVersion(e.target.value)}
                          placeholder={__t('np-v2-lub-latest-nk5bwx')}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="replay-max-steps" className="block text-xs font-medium text-ink">
                          {__t('limit-krokow-maxsteps-44qkcv')}</label>
                        <input aria-label={__t('limit-krokow-maxsteps-44qkcv')}
                          id="replay-max-steps"
                          type="number"
                          min={1}
                          max={20}
                          value={forkMaxSteps}
                          onChange={(e) => {
                            const val = Number.parseInt(e.target.value, 10)
                            setForkMaxSteps(Number.isFinite(val) ? Math.min(20, Math.max(1, val)) : 5)
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="replay-token-budget" className="block text-xs font-medium text-ink">
                          {__t('budzet-tokenow-yvnj6i')}</label>
                        <input aria-label={__t('budzet-tokenow-yvnj6i')}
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
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="replay-tool-groups" className="block text-xs font-medium text-ink">
                        {__t('dostepne-grupy-narzedzi-mcp-oddzielone-1djuaq')}</label>
                      <input aria-label={__t('dostepne-grupy-narzedzi-mcp-oddzielone-1djuaq')}
                        id="replay-tool-groups"
                        type="text"
                        value={forkToolGroupsText}
                        onChange={(e) => setForkToolGroupsText(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={forkAutoOptimizePrompt}
                          onChange={(e) => setForkAutoOptimizePrompt(e.target.checked)}
                          className="rounded border-line"
                        />
                        <span>{__t('uzyj-dyrektyw-trace-auto-optimizera-xhr23h')}</span>
                      </label>
                      <button
                        type="submit"
                        disabled={replayRunning}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {replayRunning ? __t('symulacja-galezi-ai84fa') : __t('uruchom-symulacje-dojo-replay-kfh7a8')}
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
                              ? 'bg-ok border-ok text-on-accent font-semibold'
                              : 'bg-raised border-line hover:border-line'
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
                        <div className="p-4 rounded-lg border border-line bg-raised space-y-2 text-xs">
                          <p className="font-semibold text-ink">
                            {__t('oryginalna-galaz-przed-forkiem-po-eql3y7')}{activeFork.forkFrameIndex + 1})
                          </p>
                          <p className="font-mono tabular-nums text-xs text-muted-ink">
                            {__t('status-k6dje7')}{' '}<strong>{activeFork.originalBranchOutcome.status}</strong> {__t('kroki-jr2xbe')}{' '}
                            {activeFork.originalBranchOutcome.totalStepsCount} {__t('tokeny-7hykz4')}{' '}
                            {activeFork.originalBranchOutcome.totalTokens} {__t('bledy-sqhgdg')}{' '}
                            {activeFork.originalBranchOutcome.errorsCount}
                          </p>
                          <p className="text-ink">
                            {activeFork.originalBranchOutcome.finalSummary}
                          </p>
                        </div>

                        <div className="p-4 rounded-lg border border-ok bg-ok-soft/40 space-y-2 text-xs">
                          <p className="font-semibold text-ok">
                            {__t('nowa-galaz-dojo-replay-afsrhy')}{activeFork.replaySessionId})
                          </p>
                          <p className="font-mono tabular-nums text-xs text-ok">
                            {__t('status-k6dje7')}{' '}<strong>{activeFork.replayBranchOutcome.status}</strong> {__t('kroki-jr2xbe')}{' '}
                            {activeFork.replayBranchOutcome.totalStepsCount} {__t('tokeny-7hykz4')}{' '}
                            {activeFork.replayBranchOutcome.totalTokens} ({activeFork.comparison.tokenSavingsPct >= 0 ? `-${activeFork.comparison.tokenSavingsPct}%` : `+${Math.abs(activeFork.comparison.tokenSavingsPct)}%`}{__t('bledy-xtluil')}{' '}
                            {activeFork.replayBranchOutcome.errorsCount}
                          </p>
                          <p className="text-ink">
                            {activeFork.replayBranchOutcome.finalSummary}
                          </p>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-lg border border-line text-xs space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold">
                            {__t('analiza-rozbieznosci-67ywlg')}{activeFork.comparison.statusTransition})
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            {activeFork.liveDojoRunId ? (
                              <button
                                type="button"
                                onClick={() => onNavigate('dojo', activeFork.liveDojoRunId!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-accent hover:bg-accent text-on-accent text-xs font-mono cursor-pointer"
                              >
                                <ArrowUpRight className="w-3 h-3" />
                                {__t('powiazany-run-dojo-9b6adq')}{' '}{activeFork.liveDojoRunId.slice(0, 14)}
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
                                    sourceLabel: __t('dojo-replay-0-bqnvgq', { 0: activeFork.branchTitle }),
                                    sourceForkId: activeFork.id,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-3 py-1 rounded bg-accent hover:bg-accent text-on-accent text-xs font-medium cursor-pointer"
                              >
                                <Play className="w-3 h-3" />
                                {__t('uruchom-ten-fork-na-zywo-k6qy9c')}{' '}</button>
                            )}
                          </div>
                        </div>

                        <p className="text-ink">
                          {activeFork.comparison.divergenceAnalysis}
                        </p>
                        <p className="font-mono text-xs text-muted-ink">
                          {__t('zmiany-parametrow-62yry9')}{' '}{activeFork.comparison.parameterChangesSummary.join(' · ')}
                        </p>

                        {Array.isArray(activeFork.inheritedMemoryKeys) && activeFork.inheritedMemoryKeys.length > 0 && (
                          <div className="pt-1">
                            <span className="text-xs font-medium text-muted-ink block mb-1">
                              {__t('odziedziczone-klucze-pamieci-w-punkcie-b3kh6x')}{activeFork.inheritedMemoryKeys.length}):
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {activeFork.inheritedMemoryKeys.map((k) => (
                                <code
                                  key={k}
                                  className="px-1.5 py-0.5 rounded bg-raised text-xs font-mono text-ink"
                                >
                                  {k}
                                </code>
                              ))}
                            </div>
                          </div>
                        )}

                        {activeFork.modifiedConfig.optimizedPromptUsed && (
                          <details className="pt-1">
                            <summary className="cursor-pointer text-xs font-medium text-ok hover:underline">
                              {__t('pokaz-zoptymalizowany-prompt-uzyty-przez-w2lj31')}</summary>
                            <pre tabIndex={0} className="mt-2 p-3 rounded bg-raised text-ink text-xs font-mono whitespace-pre-wrap break-words max-h-52 overflow-y-auto">
                              {activeFork.modifiedConfig.optimizedPromptUsed}
                            </pre>
                          </details>
                        )}
                      </div>

                      <div className="border border-line rounded-lg divide-y divide-line">
                        {activeFork.simulatedSteps.map((st) => (
                          <div key={st.stepNumber} className="p-3 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                              <span className="font-semibold">
                                {__t('krok-replay-3pg6xk')}{st.frameIndex + 1} · {st.tool ?? st.kind} — {st.title}
                              </span>
                              <span className="text-muted-ink">
                                {st.durationMs} ms · {st.tokens} tok
                              </span>
                            </div>
                            <p className="font-mono text-xs text-ink whitespace-pre-wrap break-words">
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
