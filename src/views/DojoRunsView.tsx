import {
  Activity,
  AlertCircle,
  ArrowDown,
  Check,
  Copy,
  Flame,
  History,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { AgentProfiler } from '../components/AgentProfiler'
import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AgentRunRecord,
  AgentRunStatus,
  ApprovalRequestRecord,
  DojoRunPrefillDraft,
  InferenceProvidersResponse,
  InferenceProviderView,
  NavSection,
  OptimizePromptResult,
  SkillMeta,
  SkillVersionRecord,
  TraceEvent,
  WorkspaceSnapshotSummary,
} from '../types'

interface DojoRunsViewProps {
  initialRunId: string | null
  initialDraft?: DojoRunPrefillDraft | null
  onClearDraft?: () => void
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string, draft?: DojoRunPrefillDraft) => void
}

interface CatalogTool {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
}

const ALL_STATUSES: Array<{ value: 'all' | AgentRunStatus; label: string }> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'running', label: 'W toku' },
  { value: 'awaiting_approval', label: 'Czeka na zgodę' },
  { value: 'succeeded', label: 'Zakończone' },
  { value: 'failed', label: 'Błąd' },
  { value: 'cancelled', label: 'Anulowane' },
]

export function DojoRunsView({
  initialRunId,
  initialDraft,
  onClearDraft,
  refreshSignal,
  onNavigate,
}: DojoRunsViewProps) {
  const [mode, setMode] = useState<'runner' | 'profiler' | 'toolbench'>('runner')
  const [profilerRunId, setProfilerRunId] = useState<string | null>(null)
  const [runs, setRuns] = useState<AgentRunRecord[]>([])
  const [selectedRunId, setSelectedRunId] = useState<string | null>(initialRunId)
  const [selectedDetail, setSelectedDetail] = useState<{
    run: AgentRunRecord
    traces: TraceEvent[]
    approvals: ApprovalRequestRecord[]
    snapshots?: WorkspaceSnapshotSummary[]
  } | null>(null)
  const [skills, setSkills] = useState<SkillMeta[]>([])
  const [skillVersions, setSkillVersions] = useState<SkillVersionRecord[]>([])
  const [toolGroups, setToolGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [catalogTools, setCatalogTools] = useState<CatalogTool[]>([])
  const [inferenceProviders, setInferenceProviders] = useState<InferenceProviderView[]>([])
  const [defaultProviderId, setDefaultProviderId] = useState<string>('gemini-builtin')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Filters
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | AgentRunStatus>('all')
  const [stepSearch, setStepSearch] = useState('')

  // Launch form state with idempotency token per draft
  const [showNewForm, setShowNewForm] = useState(false)
  const [draftIdemKey, setDraftIdemKey] = useState(() => `idem_${Date.now().toString(36)}`)
  const [title, setTitle] = useState('Inspekcja repozytorium i zapis wniosków w pamięci')
  const [prompt, setPrompt] = useState(
    'Sprawdź strukturę projektu przez narzędzia środowiskowe, odczytaj metadata.json oraz zapisz krótką notatkę podsumowującą w pamięci pod kluczem audit/latest.',
  )
  const [chosenSkill, setChosenSkill] = useState<string>('workspace-audit-protocol')
  const [chosenVersion, setChosenVersion] = useState<string>('latest')
  const [selectedGroups, setSelectedGroups] = useState<string[]>([
    'environment',
    'files',
    'memory',
    'skills',
    'graph',
    'tasks',
  ])
  const [selectedProviderId, setSelectedProviderId] = useState<string>('')
  const [selectedModel, setSelectedModel] = useState<string>('')
  const [maxSteps, setMaxSteps] = useState(6)
  const [maxTokenBudget, setMaxTokenBudget] = useState(24000)
  const [launching, setLaunching] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [draftBannerLabel, setDraftBannerLabel] = useState<string | null>(null)
  const [activeSourceForkId, setActiveSourceForkId] = useState<string | null>(null)
  const [optimizingPrompt, setOptimizingPrompt] = useState(false)
  const [inlineOptimization, setInlineOptimization] = useState<{
    result: OptimizePromptResult
    previousPrompt: string
    previousGroups: string[]
    previousMaxSteps: number
    previousSkill: string
  } | null>(null)

  // Direct MCP Tool Tester state
  const [benchTool, setBenchTool] = useState('env_overview')
  const [benchArgsRaw, setBenchArgsRaw] = useState('{}')
  const [benchBypassGate, setBenchBypassGate] = useState(false)
  const [benchRunning, setBenchRunning] = useState(false)
  const [benchOutput, setBenchOutput] = useState<{
    tool: string
    isError: boolean
    durationMs: number
    output: string
    sessionId: string
  } | null>(null)

  // Smart log scroll-lock (never jump scroll while user inspects older entries!)
  const logContainerRef = useRef<HTMLDivElement | null>(null)
  const [stickToBottom, setStickToBottom] = useState(true)
  const [copiedLog, setCopiedLog] = useState(false)
  const [generatingReflection, setGeneratingReflection] = useState(false)

  useEffect(() => {
    if (initialRunId) setSelectedRunId(initialRunId)
  }, [initialRunId])

  useEffect(() => {
    if (!initialDraft) return
    setMode('runner')
    setShowNewForm(true)
    setDraftIdemKey(`idem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)
    setTitle(initialDraft.title)
    setPrompt(initialDraft.prompt)
    if (initialDraft.skillSlug !== undefined) setChosenSkill(initialDraft.skillSlug ?? '')
    if (initialDraft.skillVersion !== undefined) setChosenVersion(initialDraft.skillVersion ?? 'latest')
    if (initialDraft.allowedToolGroups && initialDraft.allowedToolGroups.length > 0) {
      setSelectedGroups(initialDraft.allowedToolGroups)
    }
    if (initialDraft.maxSteps) setMaxSteps(Math.min(20, Math.max(1, initialDraft.maxSteps)))
    if (initialDraft.maxTokenBudget) setMaxTokenBudget(Math.min(150_000, Math.max(500, initialDraft.maxTokenBudget)))
    setDraftBannerLabel(initialDraft.sourceLabel ?? 'Przekazany szkic uruchomienia')
    setActiveSourceForkId(initialDraft.sourceForkId ?? null)
    onClearDraft?.()
  }, [initialDraft, onClearDraft])

  const loadRunsAndCatalog = useCallback(async () => {
    try {
      const [runsRes, skillsRes, catRes, infRes] = await Promise.all([
        apiRequest<{ runs: AgentRunRecord[] }>('/api/runs'),
        apiRequest<{ skills: SkillMeta[] }>('/api/skills'),
        apiRequest<{ groups: Array<{ group: string; tools: string[] }>; tools: CatalogTool[] }>('/api/tools/catalog'),
        apiRequest<InferenceProvidersResponse>('/api/inference/providers').catch(() => null),
      ])
      setRuns(runsRes.runs)
      setSkills(skillsRes.skills)
      setToolGroups(catRes.groups)
      setCatalogTools(catRes.tools)
      if (infRes) {
        setInferenceProviders(infRes.providers)
        setDefaultProviderId(infRes.defaultProviderId)
      }
      setError(null)
      setSelectedRunId((prev) => prev ?? runsRes.runs[0]?.id ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd pobierania danych Poligonu.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadRunsAndCatalog()
  }, [loadRunsAndCatalog, refreshSignal])

  // Load versions when chosenSkill changes
  useEffect(() => {
    if (!chosenSkill) {
      setSkillVersions([])
      return
    }
    apiRequest<{ versions: SkillVersionRecord[] }>(`/api/skills/${encodeURIComponent(chosenSkill)}`)
      .then((res) => setSkillVersions(res.versions))
      .catch(() => setSkillVersions([]))
  }, [chosenSkill])

  const loadRunDetail = useCallback(async (id: string) => {
    try {
      const detail = await apiRequest<{
        run: AgentRunRecord
        traces: TraceEvent[]
        approvals: ApprovalRequestRecord[]
        snapshots?: WorkspaceSnapshotSummary[]
      }>(`/api/runs/${encodeURIComponent(id)}`)
      setSelectedDetail(detail)
    } catch {
      // Keep existing detail on transient poll error
    }
  }, [])

  useEffect(() => {
    if (!selectedRunId) {
      setSelectedDetail(null)
      return
    }
    void loadRunDetail(selectedRunId)
  }, [selectedRunId, refreshSignal, loadRunDetail])

  // Poll active run every 1.5s while non-terminal so fallback works even if SSE disconnects
  useEffect(() => {
    const st = selectedDetail?.run.status
    if (!selectedRunId || !st || ['succeeded', 'failed', 'cancelled', 'timed_out'].includes(st)) {
      return
    }
    const timer = setInterval(() => {
      void loadRunDetail(selectedRunId)
      void apiRequest<{ runs: AgentRunRecord[] }>('/api/runs')
        .then((r) => setRuns(r.runs))
        .catch(() => undefined)
    }, 1500)
    return () => clearInterval(timer)
  }, [selectedRunId, selectedDetail?.run.status, loadRunDetail])

  // Smart auto-scroll when stickToBottom is true
  useEffect(() => {
    if (stickToBottom && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight
    }
  }, [selectedDetail?.run.steps.length, stickToBottom])

  function handleLogScroll() {
    const el = logContainerRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    setStickToBottom(distanceFromBottom < 36)
  }

  const filteredRuns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return runs.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (!q) return true
      return (
        r.title.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.prompt.toLowerCase().includes(q) ||
        (r.skillSlug ?? '').toLowerCase().includes(q)
      )
    })
  }, [runs, searchQuery, statusFilter])

  const filteredSteps = useMemo(() => {
    const steps = selectedDetail?.run.steps ?? []
    const q = stepSearch.trim().toLowerCase()
    if (!q) return steps
    return steps.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.tool ?? '').toLowerCase().includes(q) ||
        (s.outputExcerpt ?? '').toLowerCase().includes(q) ||
        (s.argsSummary ?? '').toLowerCase().includes(q),
    )
  }, [selectedDetail?.run.steps, stepSearch])

  const schemaOverhead = useMemo(() => {
    const selectedToolsCount = toolGroups
      .filter((g) => selectedGroups.includes(g.group))
      .reduce((acc, g) => acc + g.tools.length, 0)
    const estimatedTokensPerTurn = selectedToolsCount * 65
    return {
      selectedToolsCount,
      estimatedTokensPerTurn,
      isHigh: estimatedTokensPerTurn > 4500,
    }
  }, [toolGroups, selectedGroups])

  function applyGroupPreset(targetGroups: string[]) {
    const available = new Set(toolGroups.map((g) => g.group))
    const filtered = available.size > 0 ? targetGroups.filter((g) => available.has(g)) : targetGroups
    setSelectedGroups(filtered.length > 0 ? filtered : targetGroups)
  }

  async function handleOptimizeDraftPrompt() {
    setActionError(null)
    setActionSuccess(null)
    if (!prompt.trim()) {
      setActionError('Wprowadź najpierw treść polecenia zadania, aby zoptymalizować prompt.')
      return
    }
    setOptimizingPrompt(true)
    const prevSnapshot = {
      previousPrompt: prompt,
      previousGroups: selectedGroups,
      previousMaxSteps: maxSteps,
      previousSkill: chosenSkill,
    }
    try {
      const res = await apiRequest<OptimizePromptResult>('/api/traces/prompt-optimizer/optimize', {
        method: 'POST',
        body: {
          prompt: prompt.trim(),
          skillSlug: chosenSkill || null,
          allowedToolGroups: selectedGroups.length > 0 ? selectedGroups : undefined,
          maxSteps,
          includeMemoryHints: true,
        },
      })
      setPrompt(res.optimization.optimizedPrompt)
      if (res.optimization.recommendedToolGroups.length > 0) {
        setSelectedGroups(res.optimization.recommendedToolGroups)
      }
      setMaxSteps(Math.min(20, Math.max(1, res.optimization.recommendedMaxSteps)))
      if (res.matchedSkill?.slug) {
        setChosenSkill(res.matchedSkill.slug)
        setChosenVersion('latest')
      }
      setInlineOptimization({
        result: res,
        ...prevSnapshot,
      })
      setActionSuccess(
        `Zoptymalizowano prompt ze śladów: szacowana redukcja tokenów -${res.optimization.tokenSavingsPct}%, kroków: ${res.optimization.originalMaxSteps} → ${res.optimization.recommendedMaxSteps}.`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się zoptymalizować promptu na podstawie śladów.')
    } finally {
      setOptimizingPrompt(false)
    }
  }

  function handleRevertInlineOptimization() {
    if (!inlineOptimization) return
    setPrompt(inlineOptimization.previousPrompt)
    setSelectedGroups(inlineOptimization.previousGroups)
    setMaxSteps(inlineOptimization.previousMaxSteps)
    setChosenSkill(inlineOptimization.previousSkill)
    setInlineOptimization(null)
  }

  async function handleStartRun(e: FormEvent) {
    e.preventDefault()
    setActionError(null)
    setActionSuccess(null)
    if (!prompt.trim()) {
      setActionError('Wprowadź treść zadania dla agenta.')
      return
    }
    setLaunching(true)
    try {
      const res = await apiRequest<{ created: boolean; run: AgentRunRecord }>('/api/runs', {
        method: 'POST',
        body: {
          idempotencyKey: draftIdemKey,
          title: title.trim() || prompt.trim().slice(0, 80),
          prompt: prompt.trim(),
          skillSlug: chosenSkill || null,
          skillVersion: chosenVersion === 'latest' ? null : chosenVersion,
          allowedToolGroups: selectedGroups,
          providerId: selectedProviderId || undefined,
          model: selectedModel.trim() || undefined,
          maxSteps,
          maxTokenBudget,
          replayForkId: activeSourceForkId ?? undefined,
        },
      })
      setDraftIdemKey(`idem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)
      setActiveSourceForkId(null)
      setDraftBannerLabel(null)
      setShowNewForm(false)
      setSelectedRunId(res.run.id)
      setStickToBottom(true)
      await loadRunsAndCatalog()
      await loadRunDetail(res.run.id)
      setActionSuccess(res.created ? `Uruchomiono proces ${res.run.id}.` : `Zwrócono istniejący proces ${res.run.id} (ochrona przed duplikatem).`)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się uruchomić procesu.')
    } finally {
      setLaunching(false)
    }
  }

  async function handleCancelRun(runId: string) {
    setActionError(null)
    try {
      const res = await apiRequest<{ run: AgentRunRecord }>(`/api/runs/${encodeURIComponent(runId)}/cancel`, {
        method: 'POST',
      })
      setSelectedDetail((prev) => (prev && prev.run.id === runId ? { ...prev, run: res.run } : prev))
      await loadRunsAndCatalog()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się wysłać żądania anulowania.')
    }
  }

  async function handleInlineApproval(approvalId: string, decision: 'approved' | 'rejected') {
    setActionError(null)
    try {
      await apiRequest(`/api/approvals/${encodeURIComponent(approvalId)}/decide`, {
        method: 'POST',
        body: { decision },
      })
      if (selectedRunId) await loadRunDetail(selectedRunId)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Błąd zatwierdzania operacji.')
    }
  }

  async function handleGenerateReflection(sessionId: string) {
    setGeneratingReflection(true)
    setActionError(null)
    try {
      const res = await apiRequest<{ report: { id: string } }>('/api/reflections/generate', {
        method: 'POST',
        body: { sessionId },
      })
      onNavigate('reflections', res.report.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się wygenerować refleksji po sesji.')
    } finally {
      setGeneratingReflection(false)
    }
  }

  async function handleInvokeTool(e: FormEvent) {
    e.preventDefault()
    setActionError(null)
    let parsedArgs: Record<string, unknown> = {}
    try {
      const raw = JSON.parse(benchArgsRaw || '{}') as unknown
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        setActionError('Argumenty narzędzia muszą być obiektem JSON, np. {"key": "value"}.')
        return
      }
      parsedArgs = raw as Record<string, unknown>
    } catch {
      setActionError('Niepoprawny format JSON w polu argumentów.')
      return
    }

    setBenchRunning(true)
    try {
      const res = await apiRequest<{
        tool: string
        sessionId: string
        isError: boolean
        durationMs: number
        output: string
      }>('/api/tools/invoke', {
        method: 'POST',
        body: {
          tool: benchTool,
          args: parsedArgs,
          bypassApprovalGate: benchBypassGate,
        },
      })
      setBenchOutput(res)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Błąd wywołania narzędzia MCP.')
    } finally {
      setBenchRunning(false)
    }
  }

  function toggleGroup(group: string) {
    setSelectedGroups((prev) => (prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group]))
  }

  const activeBenchMeta = useMemo(
    () => catalogTools.find((t) => t.name === benchTool) ?? null,
    [catalogTools, benchTool],
  )

  const activeSelectedProvider = useMemo(() => {
    const targetId = selectedProviderId || defaultProviderId
    return inferenceProviders.find((p) => p.id === targetId) ?? inferenceProviders[0] ?? null
  }, [inferenceProviders, selectedProviderId, defaultProviderId])

  return (
    <div className="space-y-5">
      {/* Segmented interactive mode bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setMode('runner')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'runner'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Scenariusze Agentowe (Poligon AI)
          </button>
          <button
            type="button"
            onClick={() => {
              setProfilerRunId(null)
              setMode('profiler')
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'profiler'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Agent Profiler
          </button>
          <button
            type="button"
            onClick={() => setMode('toolbench')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'toolbench'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Bezpośredni Tester Narzędzi MCP ({catalogTools.length})
          </button>
        </div>

        {mode === 'runner' && (
          <button
            type="button"
            onClick={() => setShowNewForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {showNewForm ? 'Zamknij formularz uruchomienia' : 'Nowy scenariusz w Poligonie'}
          </button>
        )}
      </div>

      {actionError && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-4">
          <span>{actionSuccess}</span>
          <button type="button" onClick={() => setActionSuccess(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {mode === 'profiler' ? (
        <AgentProfiler
          initialRunId={profilerRunId}
          refreshSignal={refreshSignal}
          onSelectRun={(runId) => {
            setSelectedRunId(runId)
            setMode('runner')
          }}
          onNavigate={onNavigate}
        />
      ) : mode === 'toolbench' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleInvokeTool}
            className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold">Wywołaj pojedyncze narzędzie MCP</h2>
            </div>

            <div>
              <label htmlFor="bench-tool" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Narzędzie z rejestru ({catalogTools.length})
              </label>
              <select
                id="bench-tool"
                value={benchTool}
                onChange={(e) => setBenchTool(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
              >
                {toolGroups.map((grp) => (
                  <optgroup key={grp.group} label={`Grupa: ${grp.group}`}>
                    {grp.tools.map((tName) => (
                      <option key={tName} value={tName}>
                        {tName}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {activeBenchMeta && (
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                <p className="font-medium text-slate-800 dark:text-slate-200">{activeBenchMeta.title}</p>
                <p className="text-slate-600 dark:text-slate-400 line-clamp-4 whitespace-pre-line">
                  {activeBenchMeta.description}
                </p>
              </div>
            )}

            <div>
              <label htmlFor="bench-args" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Argumenty wejściowe (JSON)
              </label>
              <textarea
                id="bench-args"
                rows={5}
                value={benchArgsRaw}
                onChange={(e) => setBenchArgsRaw(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={benchBypassGate}
                onChange={(e) => setBenchBypassGate(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Wykonaj bezpośrednio z uprawnieniami operatora (pomiń kolejkę Bramki Zgód)</span>
            </label>

            <button
              type="submit"
              disabled={benchRunning}
              className="w-full py-2 px-4 rounded-md text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              {benchRunning ? 'Wykonywanie narzędzia…' : 'Uruchom narzędzie MCP'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
            <h2 className="text-sm font-semibold mb-3">Surowa odpowiedź protokołu MCP i ślad</h2>
            {!benchOutput ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Wybierz narzędzie po lewej stronie (np. <code className="font-mono">env_overview</code>, <code className="font-mono">skill_list</code>, <code className="font-mono">knowledge_context</code>) i uruchom je, aby zobaczyć dokładny wynik przekazywany do modelu oraz zapisany w rejestrze śladów.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  <span>Narzędzie: {benchOutput.tool}</span>
                  <span aria-hidden="true"> · </span>
                  <span className={benchOutput.isError ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}>
                    Status: {benchOutput.isError ? 'isError=true' : 'ok'}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>Czas: {benchOutput.durationMs} ms</span>
                  <span aria-hidden="true"> · </span>
                  <span>Sesja: {benchOutput.sessionId}</span>
                </div>
                <pre className="p-4 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-auto max-h-[480px] whitespace-pre-wrap break-words">
                  {benchOutput.output}
                </pre>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Launch Form */}
          {showNewForm && (
            <form
              onSubmit={handleStartRun}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold">Konfiguracja procesu agentowego (z kontrolą budżetu i zgód)</h2>
              {draftBannerLabel && (
                <div className="p-2.5 rounded-md border border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between gap-2">
                  <span>
                    Wstępnie wypełniono formularz ze źródła: <strong>{draftBannerLabel}</strong>
                    {activeSourceForkId ? ` (powiązanie z forkiem: ${activeSourceForkId})` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftBannerLabel(null)
                      setActiveSourceForkId(null)
                    }}
                    className="text-[11px] underline cursor-pointer"
                  >
                    Ukryj
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="run-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nazwa zadania
                  </label>
                  <input
                    id="run-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                <div>
                  <label htmlFor="run-skill" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Aktywny skill (procedura)
                  </label>
                  <select
                    id="run-skill"
                    value={chosenSkill}
                    onChange={(e) => {
                      setChosenSkill(e.target.value)
                      setChosenVersion('latest')
                    }}
                    className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="">(Brak przypiętego skilla)</option>
                    {skills.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.name} ({s.latestVersion ?? 'v1'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="run-version" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Przypięta wersja skilla
                  </label>
                  <select
                    id="run-version"
                    value={chosenVersion}
                    disabled={!chosenSkill}
                    onChange={(e) => setChosenVersion(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono disabled:opacity-50"
                  >
                    <option value="latest">Najnowsza aktywna</option>
                    {skillVersions.map((v) => (
                      <option key={v.versionId} value={v.versionId}>
                        {v.versionId} — {v.reason?.slice(0, 45) ?? v.createdAt.slice(0, 10)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="run-provider" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Dostawca AI (Inference API)
                    </label>
                    <button
                      type="button"
                      onClick={() => onNavigate('inference')}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Zarządzaj dostawcami →
                    </button>
                  </div>
                  <select
                    id="run-provider"
                    value={selectedProviderId}
                    onChange={(e) => {
                      setSelectedProviderId(e.target.value)
                      setSelectedModel('')
                    }}
                    className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="">
                      Domyślny dostawca ({inferenceProviders.find((p) => p.id === defaultProviderId)?.name ?? 'Gemini'})
                    </option>
                    {inferenceProviders
                      .filter((p) => p.enabled)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.defaultModel}
                          {!p.configured ? ' [brak klucza]' : p.isDefault ? ' [domyślny]' : ''}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="run-model" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Model (opcjonalne nadpisanie)
                  </label>
                  <input
                    id="run-model"
                    type="text"
                    list="dojo-provider-models"
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    placeholder={activeSelectedProvider?.defaultModel || 'domyślny model dostawcy'}
                    className="w-full px-3 py-2 text-sm font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <datalist id="dojo-provider-models">
                    {activeSelectedProvider && (
                      <>
                        <option value={activeSelectedProvider.defaultModel} />
                        {activeSelectedProvider.models
                          .filter((m) => m !== activeSelectedProvider.defaultModel)
                          .map((m) => (
                            <option key={m} value={m} />
                          ))}
                      </>
                    )}
                  </datalist>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label htmlFor="run-prompt" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Polecenie wejściowe zadania
                  </label>
                  <button
                    type="button"
                    disabled={optimizingPrompt || !prompt.trim()}
                    onClick={() => void handleOptimizeDraftPrompt()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {optimizingPrompt ? 'Analizowanie śladów…' : 'Optymalizuj prompt i grupy ze śladów'}
                  </button>
                </div>
                <textarea
                  id="run-prompt"
                  rows={inlineOptimization ? 6 : 3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                {inlineOptimization && (
                  <div className="mt-2 p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        Zastosowano dyrektywy Trace Auto-Optimizer ({inlineOptimization.result.appliedDirectives.length})
                      </p>
                      <button
                        type="button"
                        onClick={handleRevertInlineOptimization}
                        className="text-[11px] text-slate-600 dark:text-slate-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Cofnij do oryginału
                      </button>
                    </div>
                    <p className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                      Tokeny: {inlineOptimization.result.optimization.estimatedTokensBefore.toLocaleString('pl-PL')} →{' '}
                      {inlineOptimization.result.optimization.estimatedTokensAfter.toLocaleString('pl-PL')} (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        -{inlineOptimization.result.optimization.tokenSavingsPct}%
                      </span>
                      ) · Czas: {inlineOptimization.result.optimization.estimatedDurationMsBefore} →{' '}
                      {inlineOptimization.result.optimization.estimatedDurationMsAfter} ms (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        -{inlineOptimization.result.optimization.speedupPct}%
                      </span>
                      ) · Kotwice pamięci: {inlineOptimization.result.matchedMemories.length}
                      {inlineOptimization.result.matchedSkill
                        ? ` · Skill: ${inlineOptimization.result.matchedSkill.slug} (${inlineOptimization.result.matchedSkill.similarityPct}%)`
                        : ''}
                    </p>
                    {inlineOptimization.result.matchedMemories.length > 0 && (
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        Wstrzyknięte klucze: {inlineOptimization.result.matchedMemories.map((m) => m.key).join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div>
                  <label htmlFor="run-steps" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Maksymalna liczba kroków (1–20)
                  </label>
                  <input
                    id="run-steps"
                    type="number"
                    min={1}
                    max={20}
                    value={maxSteps}
                    onChange={(e) => setMaxSteps(Number.parseInt(e.target.value, 10) || 6)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label htmlFor="run-tokens" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Budżet tokenów wyjść (500–150000)
                  </label>
                  <input
                    id="run-tokens"
                    type="number"
                    min={500}
                    max={150000}
                    step={1000}
                    value={maxTokenBudget}
                    onChange={(e) => setMaxTokenBudget(Number.parseInt(e.target.value, 10) || 24000)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewForm(false)}
                    className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={launching}
                    className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    {launching ? 'Kolejkowanie…' : 'Uruchom proces'}
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Dozwolone grupy narzędzi MCP w tym uruchomieniu
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Aktywne grupy: {selectedGroups.length} · Narzędzia: {schemaOverhead.selectedToolsCount} · Szacowany narzut schematu:{' '}
                      <span
                        className={
                          schemaOverhead.isHigh
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : 'text-slate-700 dark:text-slate-300'
                        }
                      >
                        ~{schemaOverhead.estimatedTokensPerTurn.toLocaleString('pl-PL')} tok/turę
                        {schemaOverhead.isHigh ? ' (wysoki narzut — rozważ zawężenie grup)' : ''}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyGroupPreset(['memory', 'skills', 'evolution'])}
                      className="px-2.5 py-1 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Minimalny (3 grupy)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyGroupPreset(['environment', 'files', 'memory', 'skills', 'sandbox', 'git'])}
                      className="px-2.5 py-1 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Audyt + Sandbox + Git
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyGroupPreset(['memory', 'skills', 'orchestrator', 'graph', 'tasks', 'handovers'])
                      }
                      className="px-2.5 py-1 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Orkiestracja
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {toolGroups.map((g) => {
                    const checked = selectedGroups.includes(g.group)
                    return (
                      <button
                        key={g.group}
                        type="button"
                        onClick={() => toggleGroup(g.group)}
                        className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                          checked
                            ? 'bg-blue-600/15 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-300 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {g.group} ({g.tools.length})
                      </button>
                    )
                  })}
                </div>
              </div>
            </form>
          )}

          {/* Master-Detail Flow: Runs List -> Selected Run Lifecycle, Logs & Evidence */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Szukaj po tytule, ID lub skillu…"
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {ALL_STATUSES.map((st) => (
                    <button
                      key={st.value}
                      type="button"
                      onClick={() => setStatusFilter(st.value)}
                      className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer ${
                        statusFilter === st.value
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <div className="p-4 space-y-2">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-14 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  ))}
                </div>
              ) : error ? (
                <div className="p-5 text-xs text-red-600 dark:text-red-400">{error}</div>
              ) : runs.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-3">
                  <p>Brak uruchomionych procesów w Poligonie.</p>
                  <button
                    type="button"
                    onClick={() => setShowNewForm(true)}
                    className="px-3 py-1.5 rounded-md bg-blue-600 text-white font-medium cursor-pointer"
                  >
                    Uruchom pierwsze zadanie
                  </button>
                </div>
              ) : filteredRuns.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                  <p>Brak procesów pasujących do aktualnego filtra.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('')
                      setStatusFilter('all')
                    }}
                    className="text-blue-600 dark:text-blue-400 underline cursor-pointer"
                  >
                    Wyczyść filtry
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
                  {filteredRuns.map((run) => {
                    const active = run.id === selectedRunId
                    return (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => {
                          setSelectedRunId(run.id)
                          setStickToBottom(true)
                        }}
                        className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                          active ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold line-clamp-1">{run.title}</p>
                          <span className="text-[11px] font-mono tabular-nums shrink-0 text-slate-500 dark:text-slate-400">
                            {run.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-1 truncate">
                          {run.id} · kroki {run.stepsUsed}/{run.maxSteps} · {run.tokensUsed} tok
                          {run.model ? ` · ${run.model}` : ''}
                        </p>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Selected Run Detail */}
            <div className="lg:col-span-7 space-y-4">
              {!selectedDetail ? (
                <div className="p-8 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-sm text-slate-500 dark:text-slate-400">
                  Wybierz uruchomienie z listy po lewej stronie lub skonfiguruj nowy scenariusz w Poligonie.
                </div>
              ) : (
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                    <div className="space-y-1 min-w-0">
                      <h2 className="text-base font-semibold break-words">{selectedDetail.run.title}</h2>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 break-all">
                        ID: {selectedDetail.run.id} · Sesja: {selectedDetail.run.sessionId} · Stan: {selectedDetail.run.status}
                        {selectedDetail.run.skillSlug ? ` · Skill: ${selectedDetail.run.skillSlug}@${selectedDetail.run.skillVersion ?? 'latest'}` : ''}
                        {selectedDetail.run.providerId || selectedDetail.run.model
                          ? ` · AI: ${selectedDetail.run.providerId ?? 'default'}${selectedDetail.run.model ? ` (${selectedDetail.run.model})` : ''}`
                          : ''}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Kroki: {selectedDetail.run.stepsUsed}/{selectedDetail.run.maxSteps} · Tokeny wyjść: {selectedDetail.run.tokensUsed}/{selectedDetail.run.maxTokenBudget} · Start: {formatTimestamp(selectedDetail.run.startedAt ?? selectedDetail.run.createdAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onNavigate('timeline', selectedDetail.run.sessionId)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" /> Oś czasu
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setProfilerRunId(selectedDetail.run.id)
                          setMode('profiler')
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" /> Profiluj przebieg
                      </button>

                      <button
                        type="button"
                        onClick={() => void loadRunDetail(selectedDetail.run.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Synchronizuj
                      </button>

                      {['queued', 'running', 'awaiting_approval', 'cancelling'].includes(selectedDetail.run.status) && (
                        <button
                          type="button"
                          disabled={selectedDetail.run.status === 'cancelling'}
                          onClick={() => handleCancelRun(selectedDetail.run.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white disabled:opacity-60 cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5" />
                          {selectedDetail.run.status === 'cancelling' ? 'Zatrzymywanie (cancelling)…' : 'Anuluj proces'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onNavigate('heatmap')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Flame className="w-3.5 h-3.5 text-amber-500" /> Mapa ciepła
                      </button>

                      {['succeeded', 'failed', 'cancelled', 'timed_out'].includes(selectedDetail.run.status) && (
                        <button
                          type="button"
                          disabled={generatingReflection}
                          onClick={() => handleGenerateReflection(selectedDetail.run.sessionId)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {generatingReflection ? 'Analiza…' : 'Refleksja z sesji'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Signed Auto-Snapshot Checkpoint Banner when milestone recorded */}
                  {selectedDetail.snapshots && selectedDetail.snapshots.length > 0 && (
                    <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate font-mono text-[11px] text-slate-700 dark:text-slate-300">
                          Podpisany Auto-Snapshot Ed25519: {selectedDetail.snapshots[0]!.id} · root{' '}
                          {selectedDetail.snapshots[0]!.envelope.stateRootHash.slice(0, 14)}…
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('workspace', selectedDetail.snapshots![0]!.id)}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Sprawdź podpis / przywróć
                      </button>
                    </div>
                  )}

                  {/* Inline Approval Gate if awaiting_approval */}
                  {selectedDetail.run.status === 'awaiting_approval' && selectedDetail.run.pendingApprovalId && (
                    <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="text-xs space-y-1">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            Proces wstrzymany na Bramce Zgód ({selectedDetail.run.pendingApprovalId})
                          </p>
                          {selectedDetail.approvals
                            .filter((a) => a.id === selectedDetail.run.pendingApprovalId)
                            .map((a) => (
                              <div key={a.id} className="space-y-1 text-slate-700 dark:text-slate-300">
                                <p>{a.reason}</p>
                                <p className="font-mono break-all">
                                  Narzędzie: {a.tool} · Skrót parametrów: {a.paramsHash.slice(0, 16)} · Argumenty: {a.argsSummary}
                                </p>
                              </div>
                            ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleInlineApproval(selectedDetail.run.pendingApprovalId!, 'approved')}
                          className="px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          Zatwierdź i wznów wykonanie
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInlineApproval(selectedDetail.run.pendingApprovalId!, 'rejected')}
                          className="px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                        >
                          Odrzuć wywołanie narzędzia
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Error / Budget Exceeded Notice */}
                  {selectedDetail.run.errorReason && (
                    <div className="p-3.5 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          Przyczyna zatrzymania{selectedDetail.run.budgetExceeded ? ` (przekroczono limit: ${selectedDetail.run.budgetExceeded})` : ''}:
                        </p>
                        <p className="mt-0.5 break-words">{selectedDetail.run.errorReason}</p>
                      </div>
                    </div>
                  )}

                  {/* Prompt */}
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Zadanie wejściowe: </span>
                    <span className="text-slate-600 dark:text-slate-400 whitespace-pre-wrap">{selectedDetail.run.prompt}</span>
                  </div>

                  {/* Searchable & Copyable Step Log Stream */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Dziennik kroków procesu ({filteredSteps.length})
                      </h3>
                      <div className="flex items-center gap-2">
                        <input
                          type="search"
                          value={stepSearch}
                          onChange={(e) => setStepSearch(e.target.value)}
                          placeholder="Filtruj logi…"
                          className="px-2.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const text = filteredSteps
                              .map((s) => `[#${s.index} ${s.ts}] ${s.title}\n${s.argsSummary ?? ''}\n${s.outputExcerpt ?? ''}`)
                              .join('\n---\n')
                            if (await copyTextSafe(text)) {
                              setCopiedLog(true)
                              setTimeout(() => setCopiedLog(false), 2000)
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {copiedLog ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedLog ? 'Skopiowano' : 'Kopiuj log'}
                        </button>
                      </div>
                    </div>

                    <div
                      ref={logContainerRef}
                      onScroll={handleLogScroll}
                      className="max-h-[380px] overflow-y-auto rounded-md bg-slate-900 text-slate-100 p-3.5 space-y-3 font-mono text-xs select-text"
                    >
                      {filteredSteps.length === 0 ? (
                        <p className="text-slate-400">Brak zarejestrowanych kroków dla bieżącego filtra.</p>
                      ) : (
                        filteredSteps.map((step) => (
                          <div key={step.index} className="pb-2.5 border-b border-slate-800 last:border-b-0">
                            <div className="flex items-center justify-between gap-2 text-slate-400">
                              <span>
                                #{step.index} · {step.kind} · <strong className="text-slate-100">{step.title}</strong>
                              </span>
                              <span className="tabular-nums shrink-0">
                                {step.durationMs !== undefined ? `${step.durationMs} ms · ` : ''}
                                {step.ts.slice(11, 19)}
                              </span>
                            </div>
                            {step.argsSummary && (
                              <pre className="mt-1 text-blue-300 whitespace-pre-wrap break-all">
                                args: {step.argsSummary}
                              </pre>
                            )}
                            {step.outputExcerpt && (
                              <pre className="mt-1 text-slate-300 whitespace-pre-wrap break-words">
                                {step.outputExcerpt}
                                {step.truncated ? '\n[wyjście skrócone do bezpiecznego limitu]' : ''}
                              </pre>
                            )}
                          </div>
                        ))
                      )}
                    </div>

                    {!stickToBottom && (
                      <button
                        type="button"
                        onClick={() => {
                          setStickToBottom(true)
                          if (logContainerRef.current) {
                            logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight
                          }
                        }}
                        className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" /> Wróć do najnowszych zdarzeń
                      </button>
                    )}
                  </div>

                  {/* Final AI Synthesis separated from Raw Trace Evidence */}
                  {selectedDetail.run.finalOutput && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Synteza końcowa agenta (interpretacja modelu)
                      </h3>
                      <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs whitespace-pre-wrap leading-relaxed">
                        {selectedDetail.run.finalOutput}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Powiązane surowe ślady protokołu MCP ({selectedDetail.traces.length})
                    </h3>
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md text-xs font-mono">
                      {selectedDetail.traces.map((tr) => (
                        <div key={tr.id} className="px-3 py-1.5 flex items-center justify-between gap-3">
                          <span className="truncate">
                            {tr.id} · {tr.tool ?? tr.kind} · {tr.status}
                          </span>
                          <span className="tabular-nums text-slate-500 shrink-0">
                            {tr.durationMs ?? 0} ms · {tr.tokens ?? 0} tok
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
