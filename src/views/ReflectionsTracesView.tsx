import {
  ArrowUpDown,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  FileWarning,
  History,
  Play,
  Search,
  Sparkles,
  Wand2,
  XCircle,
  Zap,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  extractArtifactIdsFromText,
  TechnicalEvidenceModal,
  type TechnicalEvidenceSubject,
} from '../components/TechnicalEvidenceModal'
import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  DojoRunPrefillDraft,
  InferenceProvidersResponse,
  InferenceProviderView,
  NavSection,
  OptimizePromptResult,
  ReflectionReport,
  TraceAnalysis,
  TraceEvent,
  TracePromptOptimizerReport,
} from '../types'

interface ReflectionsTracesViewProps {
  initialReportId: string | null
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string, draft?: DojoRunPrefillDraft) => void
}

export function ReflectionsTracesView({ initialReportId, refreshSignal, onNavigate }: ReflectionsTracesViewProps) {
  const [subTab, setSubTab] = useState<'reflections' | 'traces' | 'optimizer'>('reflections')
  const [reports, setReports] = useState<ReflectionReport[]>([])
  const [selectedReportId, setSelectedReportId] = useState<string | null>(initialReportId)
  const [traces, setTraces] = useState<TraceEvent[]>([])
  const [analysis, setAnalysis] = useState<TraceAnalysis | null>(null)

  const [sessionFilter, setSessionFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'ok' | 'error'>('all')
  const [traceSearch, setTraceSearch] = useState('')
  const [traceSortBy, setTraceSortBy] = useState<'ts' | 'durationMs' | 'tokens'>('ts')
  const [traceSortDir, setTraceSortDir] = useState<'desc' | 'asc'>('desc')

  // Reflection report filters
  const [reportSearch, setReportSearch] = useState('')
  const [severityFilter, setSeverityFilter] = useState<'all' | ReflectionReport['severity']>('all')
  const [verificationFilter, setVerificationFilter] = useState<'all' | ReflectionReport['verificationStatus']>('all')
  const [generationMode, setGenerationMode] = useState<'auto' | 'deterministic'>('auto')

  const [evidenceSubject, setEvidenceSubject] = useState<TechnicalEvidenceSubject | null>(null)
  const [copiedIdKey, setCopiedIdKey] = useState<string | null>(null)

  const [inferenceProviders, setInferenceProviders] = useState<InferenceProviderView[]>([])
  const [selectedProviderId, setSelectedProviderId] = useState<string>('')
  const [generatingSessionId, setGeneratingSessionId] = useState<string | null>(null)
  const [decidingProposalKey, setDecidingProposalKey] = useState<string | null>(null)
  const [optimizerReport, setOptimizerReport] = useState<TracePromptOptimizerReport | null>(null)
  const [optPromptInput, setOptPromptInput] = useState(
    'Przeanalizuj strukturę workspace, sprawdź dostępne skille i pamięć architektoniczną oraz zweryfikuj poprawność zmian w izolowanym sandboxie.',
  )
  const [optMaxSteps, setOptMaxSteps] = useState(8)
  const [optSaveSlug, setOptSaveSlug] = useState('')
  const [optResult, setOptResult] = useState<OptimizePromptResult | null>(null)
  const [optimizing, setOptimizing] = useState(false)
  const [copiedOptPrompt, setCopiedOptPrompt] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  useEffect(() => {
    if (initialReportId) {
      setSelectedReportId(initialReportId)
      setSubTab('reflections')
    }
  }, [initialReportId])

  const loadData = useCallback(async () => {
    try {
      const [repRes, trRes, infRes, optRes] = await Promise.all([
        apiRequest<{ reports: ReflectionReport[] }>('/api/reflections'),
        apiRequest<{ events: TraceEvent[]; analysis: TraceAnalysis }>('/api/traces?limit=250'),
        apiRequest<InferenceProvidersResponse>('/api/inference/providers').catch(() => null),
        apiRequest<TracePromptOptimizerReport>('/api/traces/prompt-optimizer').catch(() => null),
      ])
      setReports(repRes.reports)
      setTraces(trRes.events)
      setAnalysis(trRes.analysis)
      if (optRes) {
        setOptimizerReport(optRes)
      }
      if (infRes) {
        setInferenceProviders(infRes.providers.filter((p) => p.enabled))
      }
      setSelectedReportId((prev) => prev ?? repRes.reports[0]?.id ?? null)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać śladów i raportów refleksji.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  const filteredReports = useMemo(() => {
    const q = reportSearch.trim().toLowerCase()
    return reports.filter((rep) => {
      if (severityFilter !== 'all' && rep.severity !== severityFilter) return false
      if (verificationFilter !== 'all' && rep.verificationStatus !== verificationFilter) return false
      if (!q) return true
      return (
        rep.title.toLowerCase().includes(q) ||
        rep.id.toLowerCase().includes(q) ||
        rep.sessionId.toLowerCase().includes(q) ||
        rep.rootCauseHypothesis.toLowerCase().includes(q) ||
        rep.observations.some((o) => o.toLowerCase().includes(q))
      )
    })
  }, [reports, reportSearch, severityFilter, verificationFilter])

  const selectedReport =
    filteredReports.find((r) => r.id === selectedReportId) ??
    reports.find((r) => r.id === selectedReportId) ??
    filteredReports[0] ??
    null

  const filteredTraces = useMemo(() => {
    const q = traceSearch.trim().toLowerCase()
    const base = traces.filter((t) => {
      if (sessionFilter && t.sessionId !== sessionFilter) return false
      if (statusFilter !== 'all' && t.status !== statusFilter) return false
      if (!q) return true
      return (
        t.id.toLowerCase().includes(q) ||
        (t.tool ?? '').toLowerCase().includes(q) ||
        t.sessionId.toLowerCase().includes(q) ||
        (t.error ?? '').toLowerCase().includes(q) ||
        (t.args ?? '').toLowerCase().includes(q)
      )
    })
    return [...base].sort((a, b) => {
      let cmp = 0
      if (traceSortBy === 'durationMs') {
        cmp = (a.durationMs ?? 0) - (b.durationMs ?? 0)
      } else if (traceSortBy === 'tokens') {
        cmp = (a.tokens ?? 0) - (b.tokens ?? 0)
      } else {
        cmp = a.ts.localeCompare(b.ts)
      }
      return traceSortDir === 'desc' ? -cmp : cmp
    })
  }, [traces, sessionFilter, statusFilter, traceSearch, traceSortBy, traceSortDir])

  function toggleTraceSort(field: 'ts' | 'durationMs' | 'tokens') {
    if (traceSortBy === field) {
      setTraceSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    } else {
      setTraceSortBy(field)
      setTraceSortDir('desc')
    }
  }

  async function handleGenerateReflection(sessionId: string) {
    setGeneratingSessionId(sessionId)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ report: ReflectionReport }>('/api/reflections/generate', {
        method: 'POST',
        body: {
          sessionId,
          providerId: selectedProviderId || undefined,
          mode: generationMode,
        },
      })
      await loadData()
      setSelectedReportId(res.report.id)
      setSubTab('reflections')
      setFeedback(
        `Wygenerowano strukturalny raport refleksji (${res.report.generatedBy}) dla sesji ${sessionId} (${res.report.evidence.length} dowodów ze śladów).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wygenerować refleksji.')
    } finally {
      setGeneratingSessionId(null)
    }
  }

  async function handleProposalDecision(reportId: string, proposalId: string, decision: 'apply' | 'reject') {
    const key = `${reportId}:${proposalId}`
    setDecidingProposalKey(key)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ report: ReflectionReport; appliedVersionId?: string | null }>(
        `/api/reflections/${encodeURIComponent(reportId)}/proposals/${encodeURIComponent(proposalId)}/decide`,
        {
          method: 'POST',
          body: { decision },
        },
      )
      await loadData()
      setFeedback(
        decision === 'apply'
          ? `Zastosowano propozycję${res.appliedVersionId ? ` (utworzono ${res.appliedVersionId})` : ''} i zapisano krawędź proweniencji w grafie.`
          : 'Odrzucono propozycję zmiany.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać decyzji dotyczącej propozycji.')
    } finally {
      setDecidingProposalKey(null)
    }
  }

  async function handleOptimizePrompt(e: React.FormEvent) {
    e.preventDefault()
    if (!optPromptInput.trim()) return
    setOptimizing(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<OptimizePromptResult>('/api/traces/prompt-optimizer/optimize', {
        method: 'POST',
        body: {
          prompt: optPromptInput.trim(),
          maxSteps: optMaxSteps,
          includeMemoryHints: true,
          saveAsTemplateSlug: optSaveSlug.trim() || null,
        },
      })
      setOptResult(res)
      await loadData()
      setFeedback(
        `Zoptymalizowano prompt na podstawie ${optimizerReport?.telemetrySummary.totalTraceEvents ?? traces.length} śladów: -${res.optimization.tokenSavingsPct}% tokenów, +${res.optimization.speedupPct}% krótszy czas wykonania.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zoptymalizować promptu.')
    } finally {
      setOptimizing(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-200/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('reflections')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'reflections'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Raporty refleksji i reguły ({reports.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('traces')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'traces'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Rejestr śladów i budżet kontekstu ({traces.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('optimizer')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'optimizer'
                ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            Optymalizator Promptów ze Śladów ({optimizerReport?.learnedDirectives.length ?? 6})
          </button>
        </div>

        {analysis && analysis.sessions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Wybierz sesję do wygenerowania refleksji"
              value={sessionFilter || analysis.sessions[0]!.sessionId}
              onChange={(e) => setSessionFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
            >
              {analysis.sessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionId} ({s.calls} wyw., {s.errors} błędów)
                </option>
              ))}
            </select>
            <select
              aria-label="Wybierz tryb analizy refleksyjnej"
              value={generationMode}
              onChange={(e) => setGenerationMode(e.target.value as 'auto' | 'deterministic')}
              className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
            >
              <option value="auto">Tryb: AI + fallback deterministyczny</option>
              <option value="deterministic">Tryb: Analizator deterministyczny (bez LLM)</option>
            </select>
            {generationMode === 'auto' && inferenceProviders.length > 0 && (
              <select
                aria-label="Wybierz dostawcę AI do refleksji"
                value={selectedProviderId}
                onChange={(e) => setSelectedProviderId(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
              >
                <option value="">AI: domyślny dostawca</option>
                {inferenceProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.defaultModel})
                    {!p.configured ? ' [brak klucza — fallback deterministyczny]' : ''}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={Boolean(generatingSessionId)}
              onClick={() => handleGenerateReflection(sessionFilter || analysis.sessions[0]!.sessionId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {generatingSessionId ? 'Analizowanie śladów…' : 'Generuj refleksję z sesji'}
            </button>
          </div>
        )}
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

      {subTab === 'reflections' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Reports list with search, severity & verification status filters */}
          <aside className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  Analizy po sesjach ({filteredReports.length}/{reports.length})
                </h2>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                <input
                  type="search"
                  value={reportSearch}
                  onChange={(e) => setReportSearch(e.target.value)}
                  placeholder="Szukaj po tytule, ID lub sesji…"
                  className="w-full pl-8 pr-3 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Filtruj według wagi (severity)"
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value as 'all' | ReflectionReport['severity'])}
                  className="px-2 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="all">Waga: wszystkie</option>
                  <option value="critical">critical</option>
                  <option value="high">high</option>
                  <option value="medium">medium</option>
                  <option value="low">low</option>
                </select>
                <select
                  aria-label="Filtruj według statusu weryfikacji"
                  value={verificationFilter}
                  onChange={(e) =>
                    setVerificationFilter(e.target.value as 'all' | ReflectionReport['verificationStatus'])
                  }
                  className="px-2 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="all">Status: wszystkie</option>
                  <option value="observation_only">observation_only</option>
                  <option value="hypothesis">hypothesis</option>
                  <option value="verified_by_eval">verified_by_eval</option>
                  <option value="applied_to_skill">applied_to_skill</option>
                </select>
              </div>
            </div>
            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2].map((n) => (
                  <div key={n} className="h-16 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : reports.length === 0 ? (
              <div className="p-5 text-xs text-slate-500 dark:text-slate-400 space-y-2.5">
                <p>Brak wygenerowanych raportów refleksji. Wybierz sesję u góry i uruchom analizę śladów.</p>
                {analysis && analysis.sessions.length > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(generatingSessionId)}
                    onClick={() => void handleGenerateReflection(analysis.sessions[0]!.sessionId)}
                    className="px-3 py-1.5 rounded-md bg-blue-600 text-white font-medium cursor-pointer"
                  >
                    Generuj pierwszy raport z sesji {analysis.sessions[0]!.sessionId}
                  </button>
                )}
              </div>
            ) : filteredReports.length === 0 ? (
              <div className="p-5 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <p>Brak raportów pasujących do wybranych filtrów wagi i statusu weryfikacji.</p>
                <button
                  type="button"
                  onClick={() => {
                    setReportSearch('')
                    setSeverityFilter('all')
                    setVerificationFilter('all')
                  }}
                  className="text-blue-600 dark:text-blue-400 underline cursor-pointer"
                >
                  Wyczyść filtry raportów
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
                {filteredReports.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => setSelectedReportId(rep.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      selectedReport?.id === rep.id
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <p className="text-xs font-semibold line-clamp-2">{rep.title}</p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                      waga: {rep.severity} · pewność: {rep.confidence} · status: {rep.verificationStatus}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                      {rep.id} · sesja: {rep.sessionId} · dowody: {rep.evidence.length}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </aside>

          {/* Selected Report Detail: Explicitly separated Evidence vs Observations vs AI Hypothesis vs Proposals */}
          <div className="lg:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
            {!selectedReport ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Wybierz raport refleksji, aby przejrzeć materiał dowodowy i kandydatów na reguły.
              </p>
            ) : (
              <div className="space-y-5">
                <div className="pb-4 border-b border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <h2 className="text-base font-semibold break-words">{selectedReport.title}</h2>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span className="break-all">Raport: {selectedReport.id}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyTextSafe(selectedReport.id)) {
                              setCopiedIdKey('reportId')
                              setTimeout(() => setCopiedIdKey(null), 1500)
                            }
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {copiedIdKey === 'reportId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedIdKey === 'reportId' ? 'Skopiowano' : 'Kopiuj ID'}
                        </button>
                        <span aria-hidden="true">·</span>
                        <span>Źródło: {selectedReport.generatedBy}</span>
                        <span aria-hidden="true">·</span>
                        <span>Utworzono: {formatTimestamp(selectedReport.createdAt)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onNavigate('timeline', selectedReport.sessionId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        Oś czasu sesji
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSessionFilter(selectedReport.sessionId)
                          setSubTab('traces')
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        Pokaż wszystkie ślady sesji
                      </button>
                    </div>
                  </div>

                  {/* Separated Severity, Confidence, and Verification Status (never collapsed into one badge) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                    <div className="p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                      <span className="text-slate-500 block">Waga (Severity)</span>
                      <span className="font-mono font-semibold">{selectedReport.severity}</span>
                    </div>
                    <div className="p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                      <span className="text-slate-500 block">Pewność (Confidence)</span>
                      <span className="font-mono font-semibold">{selectedReport.confidence}</span>
                    </div>
                    <div className="p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                      <span className="text-slate-500 block">Status weryfikacji</span>
                      <span className="font-mono font-semibold">{selectedReport.verificationStatus}</span>
                    </div>
                    <div className="p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-slate-500">Sesja źródłowa</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyTextSafe(selectedReport.sessionId)) {
                              setCopiedIdKey('reportSessionId')
                              setTimeout(() => setCopiedIdKey(null), 1500)
                            }
                          }}
                          className="inline-flex items-center gap-0.5 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          {copiedIdKey === 'reportSessionId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedIdKey === 'reportSessionId' ? 'OK' : 'Kopiuj'}
                        </button>
                      </div>
                      <span className="font-mono font-semibold break-all block mt-0.5">{selectedReport.sessionId}</span>
                    </div>
                  </div>
                </div>

                {/* 1. Raw Trace Evidence */}
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    1. Surowy materiał dowodowy ze śladów ({selectedReport.evidence.length})
                  </h3>
                  {selectedReport.evidence.length === 0 ? (
                    <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                      <FileWarning className="w-4 h-4 shrink-0" />
                      <span>Brak przypiętego dowodu ze śladu narzędziowego — wpis ma status wyłącznie obserwacji.</span>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md text-xs font-mono">
                      {selectedReport.evidence.map((ev) => {
                        const matchedTrace = traces.find((t) => t.id === ev.traceId) ?? null
                        const artIds = extractArtifactIdsFromText(ev.rawExcerpt, matchedTrace?.args, matchedTrace?.error)
                        return (
                          <div key={ev.traceId} className="p-3 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                              <span>
                                {ev.traceId} · narzędzie:{' '}
                                <strong className="text-slate-900 dark:text-slate-100">{ev.tool}</strong> · status:{' '}
                                <span
                                  className={
                                    ev.status === 'error'
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }
                                >
                                  {ev.status}
                                </span>
                                {ev.durationMs !== null ? ` · ${ev.durationMs} ms` : ''}
                                {ev.tokens !== null ? ` · ${ev.tokens} tok` : ''}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="tabular-nums">{formatTimestamp(ev.ts)}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEvidenceSubject({
                                      title: `Dowód ze śladu ${ev.traceId} (${ev.tool})`,
                                      sessionId: selectedReport.sessionId,
                                      traceId: ev.traceId,
                                      trace: matchedTrace,
                                      tool: ev.tool,
                                      status: ev.status,
                                      ts: ev.ts,
                                      durationMs: ev.durationMs,
                                      tokens: ev.tokens,
                                      argsText: matchedTrace?.args ?? null,
                                      rawOutputOrExcerpt: ev.rawExcerpt,
                                      errorText: ev.status === 'error' ? ev.rawExcerpt : matchedTrace?.error ?? null,
                                      artifactId: artIds[0] ?? null,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 font-sans text-xs text-blue-600 dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" /> Pełny dowód
                                </button>
                              </div>
                            </div>
                            <pre className="p-2 rounded bg-slate-900 text-slate-200 whitespace-pre-wrap break-all select-text">
                              {ev.rawExcerpt}
                            </pre>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>

                {/* 2. Factual Observations vs 3. Root-Cause Hypothesis */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <section className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <h3 className="text-xs font-semibold">2. Obserwacje (fakty z wykonania)</h3>
                    <ul className="list-disc pl-4 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                      {selectedReport.observations.map((obs, idx) => (
                        <li key={idx}>{obs}</li>
                      ))}
                    </ul>
                  </section>

                  <section className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <h3 className="text-xs font-semibold">
                      3. Hipoteza przyczyny źródłowej (interpretacja: {selectedReport.generatedBy})
                    </h3>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {selectedReport.rootCauseHypothesis}
                    </p>
                  </section>
                </div>

                {/* 4. Candidate Skill Patches & Memory Rules */}
                <section className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <h3 className="text-xs font-semibold">4. Propozycje ulepszeń wymagające akceptacji operatora</h3>
                  {selectedReport.proposals.length === 0 ? (
                    <p className="text-xs text-slate-500">Brak kandydujących zmian do zastosowania.</p>
                  ) : (
                    selectedReport.proposals.map((prop) => {
                      const busy = decidingProposalKey === `${selectedReport.id}:${prop.id}`
                      return (
                        <div
                          key={prop.id}
                          className="p-4 rounded-md border border-slate-200 dark:border-slate-800 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-semibold">{prop.title}</p>
                              <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                                Typ: {prop.kind} · Cel: {prop.targetName} · Stan: {prop.status}
                                {prop.appliedVersionId ? ` (${prop.appliedVersionId})` : ''}
                              </p>
                            </div>
                            {prop.status === 'pending' ? (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleProposalDecision(selectedReport.id, prop.id, 'apply')}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Zastosuj zmianę
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleProposalDecision(selectedReport.id, prop.id, 'reject')}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                                >
                                  <XCircle className="w-3.5 h-3.5" /> Odrzuć
                                </button>
                              </div>
                            ) : prop.kind === 'skill_patch' && prop.status === 'applied' ? (
                              <button
                                type="button"
                                onClick={() => onNavigate('skills')}
                                className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                              >
                                Zweryfikuj w benchmarkach →
                              </button>
                            ) : null}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400">{prop.rationale}</p>
                          <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto max-h-56 whitespace-pre-wrap">
                            {prop.proposedContent}
                          </pre>
                        </div>
                      )
                    })
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      ) : subTab === 'traces' ? (
        <div className="space-y-5">
          {/* Context Budget & Latency Summary */}
          {analysis && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500">Wywołania / Błędy</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">
                  {analysis.totals.calls} / {analysis.totals.errors}
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                  Odsetek błędów: {(analysis.totals.errorRate * 100).toFixed(1)}%
                </p>
              </div>
              <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500">Szacowany koszt wyjść</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">
                  {analysis.totals.tokens.toLocaleString('pl-PL')} tok
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                  Średnio {analysis.totals.averageTokens} tok / wywołanie
                </p>
              </div>
              <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500">Opóźnienia p50 / p95</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">
                  {analysis.totals.p50Ms} / {analysis.totals.p95Ms} ms
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                  Maksymalny czas: {analysis.totals.maxMs} ms
                </p>
              </div>
              <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500">Wykryte duplikaty argumentów</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">{analysis.duplicates.length}</p>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                  Tokeny stracone na błędy: {analysis.totals.errorTokens}
                </p>
              </div>
            </div>
          )}

          {/* Filterable & Sortable Traces Table with Dedicated Evidence Inspector */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2 pointer-events-none" />
                <input
                  type="search"
                  value={traceSearch}
                  onChange={(e) => setTraceSearch(e.target.value)}
                  placeholder="Szukaj po ID śladu, nazwie narzędzia, błędzie lub argumentach…"
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <select
                aria-label="Filtruj według sesji"
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="">Wszystkie sesje</option>
                {analysis?.sessions.map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>{s.sessionId}</option>
                ))}
              </select>
              <div className="flex gap-1">
                {(['all', 'ok', 'error'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                      statusFilter === st
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleTraceSort('ts')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        <span>Czas</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 font-medium">Narzędzie / Zdarzenie</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => toggleTraceSort('durationMs')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        <span>Czas (ms)</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => toggleTraceSort('tokens')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        <span>Tokeny</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-4 font-medium">Argumenty / Błąd</th>
                    <th className="py-2.5 px-4 font-medium text-right">Dowód</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                  {filteredTraces.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 px-4 text-center font-sans text-slate-500 space-y-2">
                        <p>Brak śladów pasujących do aktualnych filtrów.</p>
                        {(traceSearch || sessionFilter || statusFilter !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setTraceSearch('')
                              setSessionFilter('')
                              setStatusFilter('all')
                            }}
                            className="text-blue-600 dark:text-blue-400 underline cursor-pointer"
                          >
                            Wyczyść filtry śladów
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredTraces.map((ev) => (
                      <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 align-top">
                        <td className="py-2.5 px-4 tabular-nums whitespace-nowrap text-slate-500">
                          <span className="block">{ev.ts.slice(11, 19)}</span>
                          <span className="text-[11px] text-slate-400">{ev.id}</span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{ev.tool ?? ev.kind}</span>
                          <span className="block text-[11px] text-slate-500">{ev.sessionId} · {ev.agent}</span>
                        </td>
                        <td className={`py-2.5 px-3 whitespace-nowrap ${ev.status === 'error' ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {ev.status}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{ev.durationMs ?? '—'}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{ev.tokens ?? '—'}</td>
                        <td className="py-2.5 px-4 max-w-md break-all text-slate-600 dark:text-slate-300">
                          {ev.error ? (
                            <span className="text-red-600 dark:text-red-400 line-clamp-2">{ev.error}</span>
                          ) : (
                            <span className="line-clamp-2">{ev.args || '—'}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap font-sans">
                          <button
                            type="button"
                            onClick={() =>
                              setEvidenceSubject({
                                title: `Ślad protokołu ${ev.id} (${ev.tool ?? ev.kind})`,
                                sessionId: ev.sessionId,
                                traceId: ev.id,
                                trace: ev,
                                tool: ev.tool ?? ev.kind,
                                status: ev.status,
                                ts: ev.ts,
                                durationMs: ev.durationMs ?? null,
                                tokens: ev.tokens ?? null,
                                argsText: ev.args ?? null,
                                errorText: ev.error ?? null,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs text-blue-600 dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" /> Inspekcja
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Trace Auto-Optimizer Overview Banner */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-semibold">
                  Analizator Śladów &amp; Optymalizator Przyszłych Promptów MCP
                </h2>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Każde wywołanie narzędzia MCP (<code className="font-mono">installToolTracing</code>) automatycznie rejestruje czas trwania, tokeny, błędy oraz argumenty w <code className="font-mono">.agent-env/traces</code>. Silnik <code className="font-mono">TracePromptOptimizer</code> analizuje te dane, wykrywa duplikaty, pętle retry i nadmiarowe grupy narzędzi, a następnie przepisuje przyszłe prompty z pre-iniekcją kotwic pamięci i przycięciem schematu.
              </p>
            </div>

            {optimizerReport && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-[11px] text-slate-500">Zebrane zdarzenia śladów</p>
                  <p className="text-lg font-bold font-mono tabular-nums">
                    {optimizerReport.telemetrySummary.totalTraceEvents}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Duplikaty / Pętle błędów</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                    {optimizerReport.telemetrySummary.duplicateCallsDetected} / {optimizerReport.telemetrySummary.retryLoopsDetected}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Zmarnowane tokeny w śladach</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                    {optimizerReport.telemetrySummary.totalWastedTokensInTraces.toLocaleString('pl-PL')} tok
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Średnia redukcja tokenów</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    -{optimizerReport.telemetrySummary.avgProjectedTokenReductionPct}%
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Przyspieszenie wykonania</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                    -{optimizerReport.telemetrySummary.avgProjectedSpeedupPct}% czasu
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Interactive Prompt Optimizer Workbench */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={(e) => void handleOptimizePrompt(e)}
              className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
            >
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Optymalizuj przyszły prompt na bazie zebranych śladów
              </h3>

              <div className="space-y-1">
                <label htmlFor="opt-prompt-input" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Surowy prompt zadania
                </label>
                <textarea
                  id="opt-prompt-input"
                  rows={4}
                  value={optPromptInput}
                  onChange={(e) => setOptPromptInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="opt-max-steps" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Początkowy limit kroków
                  </label>
                  <input
                    id="opt-max-steps"
                    type="number"
                    min={2}
                    max={30}
                    value={optMaxSteps}
                    onChange={(e) => setOptMaxSteps(Number.parseInt(e.target.value, 10) || 8)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="opt-save-slug" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Zapisz jako szablon MCP Prompt (opcjonalnie)
                  </label>
                  <input
                    id="opt-save-slug"
                    type="text"
                    value={optSaveSlug}
                    onChange={(e) => setOptSaveSlug(e.target.value)}
                    placeholder="np. fast-workspace-audit"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={optimizing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                {optimizing ? 'Analizowanie śladów i przepisywanie…' : 'Przeanalizuj ślady i zoptymalizuj prompt'}
              </button>
            </form>

            {/* Optimized Prompt Output */}
            <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Wynikowy Prompt Zoptymalizowany
                </h3>
                {optResult && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (await copyTextSafe(optResult.optimization.optimizedPrompt)) {
                        setCopiedOptPrompt(true)
                        window.setTimeout(() => setCopiedOptPrompt(false), 1800)
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {copiedOptPrompt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedOptPrompt ? 'Skopiowano' : 'Kopiuj prompt'}
                  </button>
                )}
              </div>

              {optResult ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 p-3 rounded-md bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-[10px] text-slate-500 block">Tokeny (Przed ➔ Po)</span>
                      <strong>
                        {optResult.optimization.estimatedTokensBefore} ➔ {optResult.optimization.estimatedTokensAfter} (-{optResult.optimization.tokenSavingsPct}%)
                      </strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Czas (Przed ➔ Po)</span>
                      <strong>
                        {optResult.optimization.estimatedDurationMsBefore} ➔ {optResult.optimization.estimatedDurationMsAfter} ms (-{optResult.optimization.speedupPct}%)
                      </strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Kroki &amp; Skill</span>
                      <strong>
                        max {optResult.optimization.recommendedMaxSteps} · {optResult.matchedSkill?.slug ?? 'auto'}
                      </strong>
                    </div>
                  </div>
                  <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 text-xs font-mono whitespace-pre-wrap break-words max-h-64 overflow-y-auto">
                    {optResult.optimization.optimizedPrompt}
                  </pre>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {optResult.optimization.qualityGainSummary}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('dojo', undefined, {
                          title: `Zoptymalizowany run (${optResult.matchedSkill?.slug ?? 'auto'})`,
                          prompt: optResult.optimization.optimizedPrompt,
                          skillSlug: optResult.optimization.recommendedSkillSlug,
                          skillVersion: optResult.optimization.recommendedSkillVersion,
                          allowedToolGroups: optResult.optimization.recommendedToolGroups,
                          maxSteps: optResult.optimization.recommendedMaxSteps,
                          sourceLabel: `Trace Auto-Optimizer (-${optResult.optimization.tokenSavingsPct}% tok)`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Uruchom w Poligonie AI
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Kliknij „Przeanalizuj ślady i zoptymalizuj prompt”, aby automatycznie dobrać pasującego skilla wektorowo, wstrzyknąć kotwice z pamięci MCP, przyciąć nieużywane schematy narzędzi i zastosować wyuczone reguły przyspieszania.
                </p>
              )}
            </section>
          </div>

          {/* Top Slow or Noisy Tools Telemetry Table */}
          {optimizerReport && optimizerReport.topSlowOrNoisyTools.length > 0 && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Najbardziej kosztowne lub zawodne narzędzia ze śladów ({optimizerReport.topSlowOrNoisyTools.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4 font-medium">Narzędzie</th>
                      <th className="py-2.5 px-4 font-medium">Wywołania</th>
                      <th className="py-2.5 px-4 font-medium">Błędy</th>
                      <th className="py-2.5 px-4 font-medium">Śr. tokeny</th>
                      <th className="py-2.5 px-4 font-medium">p95 ms</th>
                      <th className="py-2.5 px-4 font-medium">Rekomendacja optymalizatora</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {optimizerReport.topSlowOrNoisyTools.map((tool) => (
                      <tr key={tool.tool} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {tool.tool}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums">{tool.calls}</td>
                        <td
                          className={`py-2.5 px-4 font-mono tabular-nums ${
                            tool.errors > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''
                          }`}
                        >
                          {tool.errors}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums">{tool.avgTokens} tok</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums">{tool.p95Ms} ms</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{tool.recommendation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Learned Directives Table */}
          {optimizerReport && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Wyuczone Dyrektywy Optymalizacji na Podstawie Zebranych Śladów ({optimizerReport.learnedDirectives.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {optimizerReport.learnedDirectives.map((dir) => (
                  <div key={dir.id} className="p-4 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{dir.title}</span>
                      <span className="font-mono tabular-nums text-[11px] text-emerald-600 dark:text-emerald-400">
                        -{dir.estimatedTokenSavingsPerRun} tok/run · -{dir.estimatedLatencySavingsMs} ms · Dowody: {dir.evidenceTracesCount} śladów · Pewność: {dir.confidencePct}%
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">{dir.ruleText}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{dir.rationale}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Historical Optimizations Log */}
          {optimizerReport && optimizerReport.recentOptimizations.length > 0 && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Historia Zoptymalizowanych Promptów ({optimizerReport.recentOptimizations.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {optimizerReport.recentOptimizations.map((entry) => (
                  <div key={entry.id} className="p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100 line-clamp-1">
                          {entry.originalPrompt}
                        </p>
                        <p className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          {formatTimestamp(entry.createdAt)} · {entry.estimatedTokensBefore} ➔ {entry.estimatedTokensAfter} tok (-{entry.tokenSavingsPct}%) · maxSteps: {entry.recommendedMaxSteps} · skill: {entry.recommendedSkillSlug ?? 'auto'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate('dojo', undefined, {
                            title: `Optymalizacja #${entry.id.slice(-6)}`,
                            prompt: entry.optimizedPrompt,
                            skillSlug: entry.recommendedSkillSlug,
                            skillVersion: entry.recommendedSkillVersion,
                            allowedToolGroups: entry.recommendedToolGroups,
                            maxSteps: entry.recommendedMaxSteps,
                            sourceLabel: `Historia Optymalizatora (-${entry.tokenSavingsPct}% tok)`,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-blue-300 dark:border-blue-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 cursor-pointer shrink-0"
                      >
                        <Play className="w-3 h-3" />
                        Użyj w Poligonie
                      </button>
                    </div>
                    <details>
                      <summary className="cursor-pointer text-[11px] text-slate-500 hover:underline">
                        Podgląd przepisanej instrukcji ({entry.appliedDirectiveIds.length} dyrektyw, {entry.injectedMemoryKeys.length} kotwic pamięci)
                      </summary>
                      <pre className="mt-2 p-3 rounded bg-slate-900 text-slate-100 text-[11px] font-mono whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                        {entry.optimizedPrompt}
                      </pre>
                    </details>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <TechnicalEvidenceModal
        subject={evidenceSubject}
        onClose={() => setEvidenceSubject(null)}
        onOpenTimeline={(sid) => onNavigate('timeline', sid)}
      />
    </div>
  )
}
