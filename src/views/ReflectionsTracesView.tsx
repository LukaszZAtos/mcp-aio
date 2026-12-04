import {
  CheckCircle2,
  FileWarning,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  InferenceProvidersResponse,
  InferenceProviderView,
  NavSection,
  ReflectionReport,
  TraceAnalysis,
  TraceEvent,
} from '../types'

interface ReflectionsTracesViewProps {
  initialReportId: string | null
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

export function ReflectionsTracesView({ initialReportId, refreshSignal, onNavigate }: ReflectionsTracesViewProps) {
  const [subTab, setSubTab] = useState<'reflections' | 'traces'>('reflections')
  const [reports, setReports] = useState<ReflectionReport[]>([])
  const [selectedReportId, setSelectedReportId] = useState<string | null>(initialReportId)
  const [traces, setTraces] = useState<TraceEvent[]>([])
  const [analysis, setAnalysis] = useState<TraceAnalysis | null>(null)

  const [sessionFilter, setSessionFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'ok' | 'error'>('all')
  const [traceSearch, setTraceSearch] = useState('')

  const [inferenceProviders, setInferenceProviders] = useState<InferenceProviderView[]>([])
  const [selectedProviderId, setSelectedProviderId] = useState<string>('')
  const [generatingSessionId, setGeneratingSessionId] = useState<string | null>(null)
  const [decidingProposalKey, setDecidingProposalKey] = useState<string | null>(null)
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
      const [repRes, trRes, infRes] = await Promise.all([
        apiRequest<{ reports: ReflectionReport[] }>('/api/reflections'),
        apiRequest<{ events: TraceEvent[]; analysis: TraceAnalysis }>('/api/traces?limit=250'),
        apiRequest<InferenceProvidersResponse>('/api/inference/providers').catch(() => null),
      ])
      setReports(repRes.reports)
      setTraces(trRes.events)
      setAnalysis(trRes.analysis)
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

  const selectedReport = reports.find((r) => r.id === selectedReportId) ?? null

  const filteredTraces = useMemo(() => {
    const q = traceSearch.trim().toLowerCase()
    return traces.filter((t) => {
      if (sessionFilter && t.sessionId !== sessionFilter) return false
      if (statusFilter !== 'all' && t.status !== statusFilter) return false
      if (!q) return true
      return (
        (t.tool ?? '').toLowerCase().includes(q) ||
        t.sessionId.toLowerCase().includes(q) ||
        (t.error ?? '').toLowerCase().includes(q) ||
        (t.args ?? '').toLowerCase().includes(q)
      )
    })
  }, [traces, sessionFilter, statusFilter, traceSearch])

  async function handleGenerateReflection(sessionId: string) {
    setGeneratingSessionId(sessionId)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ report: ReflectionReport }>('/api/reflections/generate', {
        method: 'POST',
        body: { sessionId, providerId: selectedProviderId || undefined },
      })
      await loadData()
      setSelectedReportId(res.report.id)
      setSubTab('reflections')
      setFeedback(`Wygenerowano strukturalny raport refleksji dla sesji ${sessionId} (${res.report.evidence.length} dowodów ze śladów).`)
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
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
            {inferenceProviders.length > 0 && (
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
                    {!p.configured ? ' [brak klucza]' : ''}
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
          {/* Reports list */}
          <aside className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold">Analizy po sesjach ({reports.length})</h2>
            </div>
            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2].map((n) => (
                  <div key={n} className="h-16 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : reports.length === 0 ? (
              <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
                Brak wygenerowanych raportów refleksji. Wybierz sesję u góry i uruchom analizę śladów.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {reports.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => setSelectedReportId(rep.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      selectedReportId === rep.id ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <p className="text-xs font-semibold line-clamp-2">{rep.title}</p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                      waga: {rep.severity} · pewność: {rep.confidence} · status: {rep.verificationStatus}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </aside>

          {/* Selected Report Detail: Explicitly separated Evidence vs Observations vs AI Hypothesis vs Proposals */}
          <div className="lg:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
            {!selectedReport ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Wybierz raport refleksji, aby przejrzeć materiał dowodowy i kandydatów na reguły.</p>
            ) : (
              <div className="space-y-5">
                <div className="pb-4 border-b border-slate-200 dark:border-slate-800 space-y-1.5">
                  <h2 className="text-base font-semibold">{selectedReport.title}</h2>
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
                      <span className="text-slate-500 block">Sesja źródłowa</span>
                      <span className="font-mono font-semibold truncate block">{selectedReport.sessionId}</span>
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
                      {selectedReport.evidence.map((ev) => (
                        <div key={ev.traceId} className="p-3 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-slate-500">
                            <span>
                              {ev.traceId} · narzędzie: <strong className="text-slate-900 dark:text-slate-100">{ev.tool}</strong> · status: {ev.status}
                            </span>
                            <span className="tabular-nums">{formatTimestamp(ev.ts)}</span>
                          </div>
                          <pre className="p-2 rounded bg-slate-900 text-slate-200 whitespace-pre-wrap break-all">
                            {ev.rawExcerpt}
                          </pre>
                        </div>
                      ))}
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
      ) : (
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

          {/* Filterable Traces Table */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2 pointer-events-none" />
                <input
                  type="search"
                  value={traceSearch}
                  onChange={(e) => setTraceSearch(e.target.value)}
                  placeholder="Szukaj po nazwie narzędzia, błędzie lub argumentach…"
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

            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Czas</th>
                    <th className="py-2.5 px-3 font-medium">Narzędzie / Zdarzenie</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">Czas (ms)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Tokeny</th>
                    <th className="py-2.5 px-4 font-medium">Argumenty / Błąd</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                  {filteredTraces.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 px-4 text-center font-sans text-slate-500">
                        Brak śladów pasujących do aktualnych filtrów.
                      </td>
                    </tr>
                  ) : (
                    filteredTraces.map((ev) => (
                      <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 align-top">
                        <td className="py-2.5 px-4 tabular-nums whitespace-nowrap text-slate-500">
                          {ev.ts.slice(11, 19)}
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
                          {ev.error ? <span className="text-red-600 dark:text-red-400">{ev.error}</span> : (ev.args || '—')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
