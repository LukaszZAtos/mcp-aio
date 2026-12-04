import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Layers,
  RefreshCw,
  Repeat,
  Wrench,
  X,
  Zap,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  AgentProfilerReport,
  NavSection,
  ProfilerPattern,
  ProfilerPatternKind,
  ProfilerSeverity,
  ProfilerSuggestion,
  ProfilerSuggestionKind,
  SkillMeta,
  TaskCostEstimateReport,
} from '../types'

interface AgentProfilerProps {
  initialRunId: string | null
  refreshSignal: number
  onSelectRun: (runId: string) => void
  onNavigate: (section: NavSection, entityId?: string) => void
}

const PATTERN_KIND_LABEL: Record<ProfilerPatternKind, string> = {
  duplicate_call: 'Duplikat wywołania',
  repeated_sequence: 'Powtarzalna sekwencja',
  retry_loop: 'Pętla ponowień',
  latency_bottleneck: 'Wąskie gardło',
}

const SUGGESTION_KIND_LABEL: Record<ProfilerSuggestionKind, string> = {
  extract_skill: 'Wydzielenie nowego skilla',
  refactor_skill: 'Refaktoryzacja skilla',
  cache_memory_rule: 'Reguła cache / deduplikacji',
  retry_guard: 'Strażnik błędów i backoff',
}

const SEVERITY_STYLE: Record<ProfilerSeverity, { label: string; textClass: string }> = {
  high: { label: 'WYSOKI PRIORYTET', textClass: 'text-red-600 dark:text-red-400' },
  medium: { label: 'ŚREDNI PRIORYTET', textClass: 'text-amber-600 dark:text-amber-400' },
  low: { label: 'NISKI PRIORYTET', textClass: 'text-slate-600 dark:text-slate-400' },
}

const ESTIMATOR_MODEL_OPTIONS = [
  { value: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (zbalansowany)' },
  { value: 'gemini-3.1-flash-lite-preview', label: 'Gemini 3.1 Flash Lite (niski koszt)' },
  { value: 'gemini-4-neon', label: 'Gemini 4 Neon (złożone rozumowanie)' },
  { value: 'gpt-4.1', label: 'OpenAI GPT-4.1' },
  { value: 'claude-sonnet-4-20250514', label: 'Anthropic Claude Sonnet 4' },
  { value: 'Hermes-4-70B', label: 'Nous Hermes 4 70B' },
  { value: 'mistral-large-latest', label: 'Mistral Large' },
]

function formatUsd(usd: number): string {
  if (usd === 0) return '$0.0000'
  if (usd < 0.01) return `$${usd.toFixed(5)}`
  return `$${usd.toFixed(4)}`
}

export function AgentProfiler({
  initialRunId,
  refreshSignal,
  onSelectRun,
  onNavigate,
}: AgentProfilerProps) {
  const [scopedRunId, setScopedRunId] = useState<string>(initialRunId ?? '')
  const [report, setReport] = useState<AgentProfilerReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expandedSuggestionId, setExpandedSuggestionId] = useState<string | null>(null)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [appliedMap, setAppliedMap] = useState<
    Record<string, { appliedKind: 'skill' | 'memory'; target: string; versionId: string | null; message: string }>
  >({})
  const [notice, setNotice] = useState<string | null>(null)

  // Cost Estimator Overlay state
  const [estimatorOpen, setEstimatorOpen] = useState(false)
  const [estSkills, setEstSkills] = useState<SkillMeta[]>([])
  const [estToolGroups, setEstToolGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [estPrompt, setEstPrompt] = useState(
    'Przeprowadź audyt architektury modułów MCP, zweryfikuj reguły bezpieczeństwa, uruchom testy regresyjne i zapisz syntezę w pamięci.',
  )
  const [estSkillSlug, setEstSkillSlug] = useState<string>('workspace-audit-protocol')
  const [estModel, setEstModel] = useState<string>('gemini-4-hydrogen')
  const [estMaxSteps, setEstMaxSteps] = useState<number>(8)
  const [estMaxBudget, setEstMaxBudget] = useState<number>(32000)
  const [estSelectedGroups, setEstSelectedGroups] = useState<string[]>([
    'environment',
    'files',
    'memory',
    'skills',
    'graph',
    'tasks',
  ])
  const [estLoading, setEstLoading] = useState(false)
  const [estError, setEstError] = useState<string | null>(null)
  const [estResult, setEstResult] = useState<TaskCostEstimateReport | null>(null)

  useEffect(() => {
    if (initialRunId !== null) {
      setScopedRunId(initialRunId)
    }
  }, [initialRunId])

  const loadReport = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      setError(null)
      try {
        const qs = scopedRunId ? `?runId=${encodeURIComponent(scopedRunId)}` : ''
        const data = await apiRequest<AgentProfilerReport>(`/api/profiler/report${qs}`)
        setReport(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Nie udało się pobrać raportu Agent Profilera.')
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [scopedRunId],
  )

  useEffect(() => {
    void loadReport()
  }, [loadReport, refreshSignal])

  // Real-time auto-refresh while any Dojo run is actively executing
  useEffect(() => {
    if (!report || report.summary.activeRunsCount === 0) return
    const timer = window.setInterval(() => {
      void loadReport(true)
    }, 2500)
    return () => window.clearInterval(timer)
  }, [report?.summary.activeRunsCount, loadReport])

  // Load skills & tool groups when Cost Estimator overlay opens + Escape key handler
  useEffect(() => {
    if (!estimatorOpen) return
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setEstimatorOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)

    if (estSkills.length === 0 || estToolGroups.length === 0) {
      Promise.all([
        apiRequest<{ skills: SkillMeta[] }>('/api/skills').catch(() => ({ skills: [] })),
        apiRequest<{ groups: Array<{ group: string; tools: string[] }> }>('/api/tools/catalog').catch(() => ({ groups: [] })),
      ]).then(([sk, cat]) => {
        setEstSkills(sk.skills)
        setEstToolGroups(cat.groups)
      })
    }

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [estimatorOpen, estSkills.length, estToolGroups.length])

  async function handleRunCostEstimate(e?: FormEvent) {
    e?.preventDefault()
    setEstError(null)
    if (estPrompt.trim().length < 4) {
      setEstError('Opisz proponowane zadanie (min. 4 znaki).')
      return
    }
    setEstLoading(true)
    try {
      const data = await apiRequest<TaskCostEstimateReport>('/api/profiler/estimate-cost', {
        method: 'POST',
        body: {
          prompt: estPrompt.trim(),
          skillSlug: estSkillSlug || null,
          allowedToolGroups: estSelectedGroups,
          maxSteps: estMaxSteps,
          maxTokenBudget: estMaxBudget,
          model: estModel,
        },
      })
      setEstResult(data)
    } catch (err) {
      setEstError(err instanceof Error ? err.message : 'Nie udało się obliczyć estymacji kosztów zadania.')
    } finally {
      setEstLoading(false)
    }
  }

  function toggleEstimatorGroup(group: string) {
    setEstSelectedGroups((prev) => (prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group]))
  }

  async function handleApplySuggestion(suggestion: ProfilerSuggestion) {
    setApplyingId(suggestion.id)
    setError(null)
    setNotice(null)
    try {
      const sourcePattern = report?.patterns.find((p) => p.id === suggestion.sourcePatternId)
      const res = await apiRequest<{
        appliedKind: 'skill' | 'memory'
        target: string
        created: boolean
        versionId: string | null
        message: string
      }>('/api/profiler/apply', {
        method: 'POST',
        body: {
          kind: suggestion.kind,
          targetName: suggestion.targetName,
          title: suggestion.title,
          rationale: suggestion.rationale,
          proposedDescription: suggestion.proposedDescription,
          proposedContent: suggestion.proposedContent,
          sourcePatternId: suggestion.sourcePatternId,
          affectedRunIds: sourcePattern?.affectedRunIds ?? [],
        },
      })
      setAppliedMap((prev) => ({ ...prev, [suggestion.id]: res }))
      setNotice(res.message)
      await loadReport(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zastosować propozycji optymalizacji.')
    } finally {
      setApplyingId(null)
    }
  }

  function renderPatternIcon(kind: ProfilerPattern['kind']) {
    if (kind === 'duplicate_call') return <Repeat className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
    if (kind === 'repeated_sequence') return <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
    if (kind === 'retry_loop') return <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
    return <Cpu className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
  }

  const summary = report?.summary

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold">Agent Profiler — analiza wzorców wykonania w czasie rzeczywistym</h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Obserwuje ślady wywołań MCP w Dojo, wykrywa zduplikowane operacje, pętle ponowień i powtarzalne sekwencje narzędzi oraz proponuje refaktoryzację skilli.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="profiler-scope" className="sr-only">
              Zakres analizy
            </label>
            <select
              id="profiler-scope"
              value={scopedRunId}
              onChange={(e) => setScopedRunId(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 max-w-xs"
            >
              <option value="">Wszystkie uruchomienia Dojo</option>
              {(report?.recentRuns ?? []).map((run) => (
                <option key={run.id} value={run.id}>
                  {run.title.slice(0, 42)} ({run.status} · {run.stepsUsed} kr.)
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setEstimatorOpen(true)
                if (!estResult) {
                  void handleRunCostEstimate()
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <Calculator className="w-3.5 h-3.5" />
              Estymator kosztów zadania
            </button>

            <button
              type="button"
              onClick={() => void loadReport()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Odśwież analizę
            </button>
          </div>
        </div>

        {report && (
          <p className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Zaktualizowano: {formatTimestamp(report.generatedAt)} · Przebiegi: {report.summary.runsAnalyzed} · Sesje: {report.summary.sessionsAnalyzed} · Wywołania narzędzi: {report.summary.totalToolCalls}
            {report.summary.activeRunsCount > 0
              ? ` · Aktywne przebiegi na żywo: ${report.summary.activeRunsCount} (auto-odświeżanie co 2.5s)`
              : ''}
          </p>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Wykryte redundancje
          </p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {summary ? summary.redundantCalls : '—'}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            z {summary?.totalToolCalls ?? 0} wywołań · {summary?.retryLoopsCount ?? 0} pętli błędów
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Oszczędzalne tokeny
          </p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {summary ? summary.wastedTokens.toLocaleString('pl-PL') : '—'}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            czas nadmiarowy: {summary ? `${summary.wastedDurationMs.toLocaleString('pl-PL')} ms` : '—'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Powtarzalne sekwencje
          </p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-blue-600 dark:text-blue-400">
            {summary ? summary.repeatedSequencesCount : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            kandydaci do wydzielenia jako SKILL.md
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Wskaźnik efektywności
          </p>
          <p
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              summary?.efficiencyScore === null || summary?.efficiencyScore === undefined
                ? 'text-slate-500 dark:text-slate-400'
                : summary.efficiencyScore >= 85
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : summary.efficiencyScore >= 65
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
            }`}
          >
            {summary?.efficiencyScore !== null && summary?.efficiencyScore !== undefined ? `${summary.efficiencyScore}%` : 'Brak danych'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            udział niepowtarzalnych operacji MCP
          </p>
        </div>
      </div>

      {/* Main Two-Column Workbench: Detected Patterns (Left) & Refactoring Proposals (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Detected Execution Patterns */}
        <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Wykryte wzorce i redundancje ({report?.patterns.length ?? 0})
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              realne ślady MCP
            </span>
          </div>

          {loading && !report ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">Analizuję ślady wykonania…</div>
          ) : !report || report.patterns.length === 0 ? (
            <div className="p-6 space-y-2 text-xs text-slate-500 dark:text-slate-400">
              <p className="font-medium text-slate-700 dark:text-slate-300">
                Brak wykrytych redundancji w wybranym zakresie.
              </p>
              <p>
                Uruchom scenariusze w Poligonie AI lub wywołaj narzędzia w Testerze MCP — profiler automatycznie wykryje duplikaty, pętle błędów oraz powtarzające się łańcuchy narzędzi.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {report.patterns.map((pattern) => {
                const sev = SEVERITY_STYLE[pattern.severity]
                return (
                  <div key={pattern.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="mt-0.5">{renderPatternIcon(pattern.kind)}</div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {pattern.title}
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                            {PATTERN_KIND_LABEL[pattern.kind]} · <span className={sev.textClass}>{sev.label}</span> · wystąpienia: {pattern.occurrences}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums text-[11px]">
                        <p className="font-semibold text-amber-600 dark:text-amber-400">
                          -{pattern.wastedTokens} tok
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">{pattern.wastedDurationMs} ms</p>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {pattern.description}
                    </p>

                    <div className="p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all">
                      {pattern.evidenceSample}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        Narzędzia: {pattern.tools.join(', ')} · Sesje: {pattern.affectedSessionIds.length}
                      </span>
                      {pattern.affectedRunIds[0] && (
                        <button
                          type="button"
                          onClick={() => onSelectRun(pattern.affectedRunIds[0])}
                          className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Otwórz przebieg w Dojo <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Actionable Optimization & Skill Refactoring Proposals */}
        <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Propozycje optymalizacji i refaktoryzacji ({report?.suggestions.length ?? 0})
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">1-klik wdrożenie</span>
          </div>

          {!report || report.suggestions.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Brak oczekujących rekomendacji refaktoryzacji dla aktualnego zakresu analizy.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {report.suggestions.map((suggestion) => {
                const sev = SEVERITY_STYLE[suggestion.impact]
                const isExpanded = expandedSuggestionId === suggestion.id
                const applied = appliedMap[suggestion.id]
                const isSkillTarget = suggestion.kind === 'extract_skill' || suggestion.kind === 'refactor_skill'
                return (
                  <div key={suggestion.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 break-words">
                          {suggestion.title}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {SUGGESTION_KIND_LABEL[suggestion.kind]} · <span className={sev.textClass}>{sev.label}</span> · cel: {suggestion.targetName}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0 flex items-center gap-1">
                        <Zap className="w-3 h-3" /> ~{suggestion.estimatedTokenSavings} tok
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {suggestion.rationale}
                    </p>

                    <div>
                      <button
                        type="button"
                        onClick={() => setExpandedSuggestionId(isExpanded ? null : suggestion.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        {isExpanded ? 'Ukryj podgląd proponowanej treści' : 'Podgląd proponowanej treści SKILL.md / reguły'}
                      </button>

                      {isExpanded && (
                        <pre className="mt-2 p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-h-64 overflow-y-auto">
                          {suggestion.proposedContent}
                        </pre>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      {applied ? (
                        <div className="flex flex-wrap items-center gap-3 text-xs text-emerald-700 dark:text-emerald-300">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Zastosowano ({applied.versionId ?? 'zapisano w pamięci'})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate(applied.appliedKind === 'skill' ? 'skills' : 'graph', applied.target)
                            }
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            {applied.appliedKind === 'skill' ? 'Otwórz w Skillach' : 'Otwórz w Pamięci'}
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={applyingId === suggestion.id}
                          onClick={() => void handleApplySuggestion(suggestion)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          {applyingId === suggestion.id
                            ? 'Zapisywanie…'
                            : isSkillTarget
                              ? suggestion.alreadyExists
                                ? 'Zastosuj refaktoryzację skilla'
                                : 'Zapisz jako nowy skill'
                              : 'Zapisz regułę optymalizacji'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Pre-Run Task Cost Estimator Overlay */}
      {estimatorOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setEstimatorOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cost-estimator-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl flex flex-col"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 bg-white dark:bg-[#111827] z-10">
              <div className="flex items-center gap-2.5 min-w-0">
                <Calculator className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div>
                  <h2 id="cost-estimator-title" className="text-sm font-semibold">
                    Estymator tokenów i kosztów zadania AI (przed uruchomieniem)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Prognoza oparta na rozmiarze kontekstu skilla, schematów MCP, trójkątnej akumulacji tur oraz historycznej redundancji Dojo
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEstimatorOpen(false)}
                aria-label="Zamknij estymator kosztów"
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              <form onSubmit={handleRunCostEstimate} className="space-y-4">
                <div>
                  <label htmlFor="est-prompt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Proponowane zadanie złożone (prompt wejściowy)
                  </label>
                  <textarea
                    id="est-prompt"
                    rows={3}
                    value={estPrompt}
                    onChange={(e) => setEstPrompt(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="est-skill" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Przypięty skill (SKILL.md)
                    </label>
                    <select
                      id="est-skill"
                      value={estSkillSlug}
                      onChange={(e) => setEstSkillSlug(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    >
                      <option value="">(Brak skilla)</option>
                      {estSkills.map((sk) => (
                        <option key={sk.slug} value={sk.slug}>
                          {sk.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="est-model" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Docelowy model AI
                    </label>
                    <select
                      id="est-model"
                      value={estModel}
                      onChange={(e) => setEstModel(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    >
                      {ESTIMATOR_MODEL_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="est-steps" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Limit kroków (maxSteps)
                    </label>
                    <input
                      id="est-steps"
                      type="number"
                      min={1}
                      max={30}
                      value={estMaxSteps}
                      onChange={(e) => setEstMaxSteps(Number.parseInt(e.target.value, 10) || 8)}
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>

                  <div>
                    <label htmlFor="est-budget" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Budżet tokenów zadania
                    </label>
                    <input
                      id="est-budget"
                      type="number"
                      min={1000}
                      max={250000}
                      step={2000}
                      value={estMaxBudget}
                      onChange={(e) => setEstMaxBudget(Number.parseInt(e.target.value, 10) || 32000)}
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                </div>

                {estToolGroups.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Aktywne grupy narzędzi MCP (każdy schemat JSON zwiększa bazowy kontekst wejściowy co turę):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {estToolGroups.map((grp) => {
                        const active = estSelectedGroups.includes(grp.group)
                        return (
                          <button
                            key={grp.group}
                            type="button"
                            onClick={() => toggleEstimatorGroup(grp.group)}
                            className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                              active
                                ? 'bg-blue-600/15 border-blue-500 text-blue-700 dark:text-blue-300'
                                : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-300 dark:border-slate-700 text-slate-500'
                            }`}
                          >
                            {grp.group} ({grp.tools.length})
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={estLoading}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    {estLoading ? 'Obliczanie prognozy…' : 'Przelicz estymację tokenów i kosztu'}
                  </button>
                </div>
              </form>

              {estError && (
                <div role="alert" className="p-3 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {estError}
                </div>
              )}

              {estResult && (
                <div className="space-y-5 pt-4 border-t border-slate-200 dark:border-slate-800">
                  {/* Context & Historical Calibration Line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    <span>
                      Kontekst stały/turę: {estResult.staticContextBreakdown.perTurnBaseInputTokens.toLocaleString('pl-PL')} tok (prompt {estResult.staticContextBreakdown.promptTokens} + skill {estResult.staticContextBreakdown.skillTokens} + schematy MCP {estResult.staticContextBreakdown.systemAndSchemaTokens})
                    </span>
                    <span>
                      Kalibracja: {estResult.historicalBasis.matchedRunsCount}/{estResult.historicalBasis.totalRunsCount} przebiegów · redundancja {(estResult.historicalBasis.historicalRedundancyRate * 100).toFixed(1)}% · ufność: {estResult.historicalBasis.confidence}
                    </span>
                  </div>

                  {/* 3-Tier Forecast Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono tabular-nums">
                    {[
                      {
                        title: 'Wariant oczekiwany (p50)',
                        tier: estResult.expected,
                        accent: 'text-emerald-600 dark:text-emerald-400',
                      },
                      {
                        title: 'Wariant konserwatywny (p90)',
                        tier: estResult.conservativeP90,
                        accent: 'text-amber-600 dark:text-amber-400',
                      },
                      {
                        title: 'Sufit budżetowy (maxSteps)',
                        tier: estResult.worstCaseCeiling,
                        accent: 'text-slate-900 dark:text-slate-100',
                      },
                    ].map(({ title, tier, accent }) => (
                      <div
                        key={title}
                        className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                      >
                        <p className="font-sans font-semibold text-slate-800 dark:text-slate-200">{title}</p>
                        <p className={`text-2xl font-semibold ${accent}`}>{formatUsd(tier.estimatedCostUsd)}</p>
                        <p className="text-slate-600 dark:text-slate-300">
                          Łącznie: <strong>{tier.totalTokens.toLocaleString('pl-PL')}</strong> tok · {tier.steps} kr. · ~{(tier.estimatedDurationMs / 1000).toFixed(1)} s
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Wejście: {tier.inputTokens.toLocaleString('pl-PL')} · Wyjście: {tier.outputTokens.toLocaleString('pl-PL')} · Narzędzia: {tier.toolResultTokens.toLocaleString('pl-PL')} · Narzut powtórzeń: {tier.redundancyOverheadTokens.toLocaleString('pl-PL')}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Budget Fit Bar */}
                  <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        Ocena dopasowania do budżetu ({estResult.budgetAssessment.maxTokenBudget.toLocaleString('pl-PL')} tok):{' '}
                        <strong
                          className={
                            estResult.budgetAssessment.fitsP90
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : estResult.budgetAssessment.fitsExpected
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {estResult.budgetAssessment.fitsP90
                            ? 'Bezpieczny zapas dla p50 i p90'
                            : estResult.budgetAssessment.fitsExpected
                              ? 'Mieści p50, ale wariant p90 może przekroczyć limit'
                              : 'Przekracza zadeklarowany budżet tokenów'}
                        </strong>
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Wykorzystanie p50: {estResult.budgetAssessment.utilizationExpectedPct}%
                      </span>
                    </div>
                    <div className="h-2 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          estResult.budgetAssessment.fitsP90
                            ? 'bg-emerald-500'
                            : estResult.budgetAssessment.fitsExpected
                              ? 'bg-amber-500'
                              : 'bg-red-500'
                        }`}
                        style={{ width: `${Math.min(100, estResult.budgetAssessment.utilizationExpectedPct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Multi-Model Cost Comparison Matrix */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-sans">
                          <th className="py-2 pr-4 font-medium">Porównanie modeli AI</th>
                          <th className="py-2 px-4 font-medium text-right">Stawka Input / 1M</th>
                          <th className="py-2 px-4 font-medium text-right">Stawka Output / 1M</th>
                          <th className="py-2 px-4 font-medium text-right">Koszt oczekiwany (p50)</th>
                          <th className="py-2 pl-4 font-medium text-right">Koszt konserwatywny (p90)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {estResult.modelComparison.map((row) => {
                          const isCurrent = row.model === estResult.selectedPricing.model
                          return (
                            <tr
                              key={row.model}
                              className={isCurrent ? 'bg-blue-50/60 dark:bg-blue-950/30 font-semibold' : ''}
                            >
                              <td className="py-2 pr-4 font-sans">
                                {row.label} {isCurrent ? '(wybrany)' : ''}
                              </td>
                              <td className="py-2 px-4 text-right">${row.inputUsdPer1M.toFixed(2)}</td>
                              <td className="py-2 px-4 text-right">${row.outputUsdPer1M.toFixed(2)}</td>
                              <td className="py-2 px-4 text-right text-emerald-600 dark:text-emerald-400">
                                {formatUsd(row.expectedCostUsd)}
                              </td>
                              <td className="py-2 pl-4 text-right">{formatUsd(row.p90CostUsd)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Optimization Hints */}
                  {estResult.optimizationHints.length > 0 && (
                    <div className="space-y-1.5 text-xs">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        Rekomendacje redukcji kosztu przed uruchomieniem:
                      </p>
                      <ul className="list-disc pl-5 space-y-1 text-slate-600 dark:text-slate-400">
                        {estResult.optimizationHints.map((hint, idx) => (
                          <li key={idx}>{hint}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

