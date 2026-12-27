import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useViewSearchField } from '../lib/view-state'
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
import { ApiRequestError, apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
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
  const [traceFilter, setTraceFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'ok' | 'error'>('all')
  const [traceSearch, setTraceSearch] = useViewSearchField()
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
    __t('przeanalizuj-strukture-workspace-sprawdz-dostepn-swzhto'),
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-sladow-1dzhl6'))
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
    const wantedTrace = traceFilter.trim().toLowerCase()
    const base = traces.filter((t) => {
      if (sessionFilter && t.sessionId !== sessionFilter) return false
      if (statusFilter !== 'all' && t.status !== statusFilter) return false
      if (wantedTrace && (t.traceId ?? '').toLowerCase() !== wantedTrace) return false
      if (!q) return true
      return (
        t.id.toLowerCase().includes(q) ||
        (t.tool ?? '').toLowerCase().includes(q) ||
        t.sessionId.toLowerCase().includes(q) ||
        (t.traceId ?? '').toLowerCase().includes(q) ||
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
  }, [traces, sessionFilter, statusFilter, traceFilter, traceSearch, traceSortBy, traceSortDir])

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
        __t('wygenerowano-strukturalny-raport-refleksji-0-2g4blz', { 0: res.report.generatedBy, 1: sessionId, 2: res.report.evidence.length }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wygenerowac-refleksji-yi3jst'))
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
          ? __t('zastosowano-propozycje-0-i-zapisano-45ka56', { 0: res.appliedVersionId ? __t('utworzono-0-vcdsgp', { 0: res.appliedVersionId }) : '' })
          : __t('odrzucono-propozycje-zmiany-gpe9od'),
      )
    } catch (err) {
      await loadData()
      if (err instanceof ApiRequestError && err.status === 409) {
        if (err.code === 'REFLECTION_TARGET_CHANGED') return setError(__t('reflections.targetChanged'))
        if (err.code === 'PROPOSAL_ALREADY_DECIDED') return setError(__t('reflections.decisionConflict'))
      }
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-decyzji-60daxz'))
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
        __t('zoptymalizowano-prompt-na-podstawie-0-by9e7z', { 0: optimizerReport?.telemetrySummary.totalTraceEvents ?? traces.length, 1: res.optimization.tokenSavingsPct, 2: res.optimization.speedupPct }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zoptymalizowac-promptu-z9z6tl'))
    } finally {
      setOptimizing(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap p-1 rounded-lg bg-raised/70 border border-line">
          <button
            type="button"
            data-subtab="reflections"
            onClick={() => setSubTab('reflections')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'reflections'
                ? 'bg-surface text-ink'
                : 'text-ink'
            }`}
          >
            {__t('raporty-refleksji-i-reguly-8pq9gs')}{reports.length})
          </button>
          <button
            type="button"
            data-subtab="traces"
            onClick={() => setSubTab('traces')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'traces'
                ? 'bg-surface text-ink'
                : 'text-ink'
            }`}
          >
            {__t('rejestr-sladow-i-budzet-kontekstu-cspi8r')}{traces.length})
          </button>
          <button
            type="button"
            data-subtab="optimizer"
            onClick={() => setSubTab('optimizer')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'optimizer'
                ? 'bg-surface text-ok'
                : 'text-ink'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            {__t('optymalizator-promptow-ze-sladow-67bzw8')}{optimizerReport?.learnedDirectives.length ?? 6})
          </button>
        </div>

        {analysis && analysis.sessions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={__t('wybierz-sesje-do-wygenerowania-refleksji-7q7olb')}
              value={sessionFilter || analysis.sessions[0]!.sessionId}
              onChange={(e) => setSessionFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
            >
              {analysis.sessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionId} ({s.calls} {__t('wyw-wv2gac')}{' '}{s.errors} {__t('bledow-onhbh5')}{' '}</option>
              ))}
            </select>
            <select
              aria-label={__t('wybierz-tryb-analizy-refleksyjnej-to8358')}
              value={generationMode}
              onChange={(e) => setGenerationMode(e.target.value as 'auto' | 'deterministic')}
              className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
            >
              <option value="auto">{__t('tryb-ai-fallback-deterministyczny-u9p93e')}</option>
              <option value="deterministic">{__t('tryb-analizator-deterministyczny-bez-llm-7rvo6p')}</option>
            </select>
            {generationMode === 'auto' && inferenceProviders.length > 0 && (
              <select
                aria-label={__t('wybierz-dostawce-ai-do-refleksji-gy23rl')}
                value={selectedProviderId}
                onChange={(e) => setSelectedProviderId(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
              >
                <option value="">{__t('ai-domyslny-dostawca-yq2bcu')}</option>
                {inferenceProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.defaultModel})
                    {!p.configured ? __t('brak-klucza-fallback-deterministyczny-f6nfu4') : ''}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={Boolean(generatingSessionId)}
              onClick={() => handleGenerateReflection(sessionFilter || analysis.sessions[0]!.sessionId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {generatingSessionId ? __t('analizowanie-sladow-fjdno1') : __t('generuj-refleksje-z-sesji-677mr6')}
            </button>
          </div>
        )}
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          actionLabel={__t('r352.action.refresh')}
          onAction={() => void loadData()}
        />
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      {subTab === 'reflections' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Reports list with search, severity & verification status filters */}
          <div className="lg:col-span-4 bg-surface border border-line rounded-lg overflow-hidden">
            <div className="p-4 border-b border-line space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {__t('analizy-po-sesjach-9x8s0n')}{filteredReports.length}/{reports.length})
                </h2>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2 pointer-events-none" />
                <input aria-label={__t('wybierz-dostawce-ai-do-refleksji-gy23rl')}
                  type="search"
                  value={reportSearch}
                  onChange={(e) => setReportSearch(e.target.value)}
                  placeholder={__t('szukaj-po-tytule-id-lub-vhyhbt')}
                  className="w-full pl-8 pr-3 py-1 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label={__t('filtruj-wedlug-wagi-severity-x4nz43')}
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value as 'all' | ReflectionReport['severity'])}
                  className="px-2 py-1 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="all">{__t('waga-wszystkie-kigzo6')}</option>
                  <option value="critical">{__t('r130.risk.critical')}</option>
                  <option value="high">{__t('r130.risk.high')}</option>
                  <option value="medium">{__t('r130.risk.medium')}</option>
                  <option value="low">{__t('r130.risk.low')}</option>
                </select>
                <select
                  aria-label={__t('filtruj-wedlug-statusu-weryfikacji-jsalro')}
                  value={verificationFilter}
                  onChange={(e) =>
                    setVerificationFilter(e.target.value as 'all' | ReflectionReport['verificationStatus'])
                  }
                  className="px-2 py-1 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="all">{__t('status-wszystkie-7cxf8c')}</option>
                  <option value="observation_only">{__t('r130.reflections.observation_only')}</option>
                  <option value="hypothesis">{__t('r130.reflections.hypothesis')}</option>
                  <option value="verified_by_eval">{__t('r130.reflections.verified_by_eval')}</option>
                  <option value="applied_to_skill">{__t('r130.reflections.applied_to_skill')}</option>
                </select>
              </div>
            </div>
            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2].map((n) => (
                  <div key={n} className="h-16 rounded bg-raised animate-pulse" />
                ))}
              </div>
            ) : reports.length === 0 ? (
              <div className="p-5 text-xs text-muted-ink space-y-2.5">
                <p>{__t('brak-wygenerowanych-raportow-refleksji-wybierz-vbwdls')}</p>
                {analysis && analysis.sessions.length > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(generatingSessionId)}
                    onClick={() => void handleGenerateReflection(analysis.sessions[0]!.sessionId)}
                    className="px-3 py-1.5 rounded-md bg-accent text-on-accent font-medium cursor-pointer"
                  >
                    {__t('generuj-pierwszy-raport-z-sesji-isu0ik')}{' '}{analysis.sessions[0]!.sessionId}
                  </button>
                )}
              </div>
            ) : filteredReports.length === 0 ? (
              <div className="p-5 text-xs text-muted-ink space-y-2">
                <p>{__t('brak-raportow-pasujacych-do-wybranych-q01qsr')}</p>
                <button
                  type="button"
                  onClick={() => {
                    setReportSearch('')
                    setSeverityFilter('all')
                    setVerificationFilter('all')
                  }}
                  className="text-accent underline cursor-pointer"
                >
                  {__t('wyczysc-filtry-raportow-95ior5')}</button>
              </div>
            ) : (
              <div className="divide-y divide-line max-h-[600px] overflow-y-auto">
                {filteredReports.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => setSelectedReportId(rep.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      selectedReport?.id === rep.id
                        ? 'bg-accent-soft/70'
                        : 'hover:bg-raised'
                    }`}
                  >
                    <p className="text-xs font-semibold line-clamp-2">{rep.title}</p>
                    <p className="text-xs font-mono tabular-nums text-muted-ink mt-1">
                      {__t('waga-ntey9p')}{' '}{rep.severity} {__t('pewnosc-jzrapn')}{' '}{rep.confidence} {__t('status-et0hdu')}{' '}{rep.verificationStatus}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-muted-ink mt-0.5 truncate" title={`${rep.id} ${__t('sesja-gbu7mk')} ${rep.sessionId} ${__t('dowody-wbtpd0')} ${rep.evidence.length}`}>
                      {rep.id} {__t('sesja-gbu7mk')}{' '}{rep.sessionId} {__t('dowody-wbtpd0')}{' '}{rep.evidence.length}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Selected Report Detail: Explicitly separated Evidence vs Observations vs AI Hypothesis vs Proposals */}
          <div className="lg:col-span-8 bg-surface border border-line rounded-lg p-5">
            {!selectedReport ? (
              <p className="text-sm text-muted-ink">
                {__t('wybierz-raport-refleksji-aby-przejrzec-zspq3s')}</p>
            ) : (
              <div className="space-y-5">
                <div className="pb-4 border-b border-line space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <h2 className="text-base font-semibold break-words">{selectedReport.title}</h2>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-muted-ink">
                        <span className="break-all">{__t('raport-hsuphz')}{' '}{selectedReport.id}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyTextSafe(selectedReport.id)) {
                              setCopiedIdKey('reportId')
                              setTimeout(() => setCopiedIdKey(null), 1500)
                            }
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-line text-xs hover:bg-raised cursor-pointer"
                        >
                          {copiedIdKey === 'reportId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedIdKey === 'reportId' ? __t('skopiowano-qkqmur') : __t('kopiuj-id-p3z9f0')}
                        </button>
                        <span aria-hidden="true">·</span>
                        <span>{__t('zrodlo-28ytmk')}{' '}{selectedReport.generatedBy}</span>
                        <span aria-hidden="true">·</span>
                        <span>{__t('utworzono-0eqqum')}{' '}{formatTimestamp(selectedReport.createdAt)}</span>
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate('timeline', selectedReport.sessionId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-accent" />
                        {__t('os-czasu-sesji-9z5yjf')}{' '}</button>
                      <button
                        type="button"
                        onClick={() => {
                          setSessionFilter(selectedReport.sessionId)
                          setSubTab('traces')
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5 text-accent" />
                        {__t('pokaz-wszystkie-slady-sesji-3nm3sa')}{' '}</button>
                    </div>
                  </div>

                  {/* Separated Severity, Confidence, and Verification Status (never collapsed into one badge) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                    <div className="p-2.5 rounded-md bg-raised border border-line">
                      <span className="text-muted-ink block">{__t('waga-severity-orcgw1')}</span>
                      <span className="font-mono font-semibold">{selectedReport.severity}</span>
                    </div>
                    <div className="p-2.5 rounded-md bg-raised border border-line">
                      <span className="text-muted-ink block">{__t('pewnosc-confidence-0i96dd')}</span>
                      <span className="font-mono font-semibold">{selectedReport.confidence}</span>
                    </div>
                    <div className="p-2.5 rounded-md bg-raised border border-line">
                      <span className="text-muted-ink block">{__t('status-weryfikacji-a8pqgr')}</span>
                      <span className="font-mono font-semibold">{selectedReport.verificationStatus}</span>
                    </div>
                    <div className="p-2.5 rounded-md bg-raised border border-line">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-muted-ink">{__t('sesja-zrodlowa-boq69l')}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyTextSafe(selectedReport.sessionId)) {
                              setCopiedIdKey('reportSessionId')
                              setTimeout(() => setCopiedIdKey(null), 1500)
                            }
                          }}
                          className="inline-flex items-center gap-0.5 text-xs text-accent hover:underline cursor-pointer"
                        >
                          {copiedIdKey === 'reportSessionId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedIdKey === 'reportSessionId' ? 'OK' : __t('kopiuj-wvoq9f')}
                        </button>
                      </div>
                      <span className="font-mono font-semibold break-all block mt-0.5">{selectedReport.sessionId}</span>
                    </div>
                  </div>
                </div>

                {/* 1. Raw Trace Evidence */}
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold text-ink">
                    {__t('1-surowy-material-dowodowy-ze-4lzmqh')}{selectedReport.evidence.length})
                  </h3>
                  {selectedReport.evidence.length === 0 ? (
                    <div className="p-3 rounded-md bg-warn-soft border border-warn-soft text-xs text-ink flex items-center gap-2">
                      <FileWarning className="w-4 h-4 shrink-0" />
                      <span>{__t('brak-przypietego-dowodu-ze-sladu-2evzul')}</span>
                    </div>
                  ) : (
                    <div className="divide-y divide-line border border-line rounded-md text-xs font-mono">
                      {selectedReport.evidence.map((ev) => {
                        const matchedTrace = traces.find((t) => t.id === ev.traceId) ?? null
                        const artIds = extractArtifactIdsFromText(ev.rawExcerpt, matchedTrace?.args, matchedTrace?.error)
                        return (
                          <div key={ev.traceId} className="p-3 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-muted-ink">
                              <span>
                                {ev.traceId} {__t('narzedzie-r92c2o')}{' '}
                                <strong className="text-ink">{ev.tool}</strong> {__t('status-et0hdu')}{' '}
                                <span
                                  className={
                                    ev.status === 'error'
                                      ? 'text-danger font-semibold'
                                      : 'text-ok'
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
                                      title: __t('dowod-ze-sladu-0-1-c1sbc6', { 0: ev.traceId, 1: ev.tool }),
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
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-line font-sans text-xs text-accent hover:bg-raised cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" /> {__t('pelny-dowod-2kwxjs')}{' '}</button>
                              </div>
                            </div>
                            <pre tabIndex={0} className="p-2 rounded bg-raised text-ink whitespace-pre-wrap break-all select-text">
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
                  <section className="p-3.5 rounded-md bg-raised border border-line space-y-1.5">
                    <h3 className="text-xs font-semibold">{__t('2-obserwacje-fakty-z-wykonania-fc6fhp')}</h3>
                    <ul className="list-disc pl-4 text-xs text-ink space-y-1">
                      {selectedReport.observations.map((obs, idx) => (
                        <li key={idx}>{obs}</li>
                      ))}
                    </ul>
                  </section>

                  <section className="p-3.5 rounded-md bg-raised border border-line space-y-1.5">
                    <h3 className="text-xs font-semibold">
                      {__t('3-hipoteza-przyczyny-zrodlowej-interpretacja-goxcjk')}{' '}{selectedReport.generatedBy})
                    </h3>
                    <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap">
                      {selectedReport.rootCauseHypothesis}
                    </p>
                  </section>
                </div>

                {/* 4. Candidate Skill Patches & Memory Rules */}
                <section className="space-y-3 pt-2 border-t border-line">
                  <h3 className="text-xs font-semibold">{__t('4-propozycje-ulepszen-wymagajace-akceptacji-vn4ucn')}</h3>
                  {selectedReport.proposals.length === 0 ? (
                    <p className="text-xs text-muted-ink">{__t('brak-kandydujacych-zmian-do-zastosowania-uvvj30')}</p>
                  ) : (
                    selectedReport.proposals.map((prop) => {
                      const busy = decidingProposalKey === `${selectedReport.id}:${prop.id}`
                      return (
                        <div
                          key={prop.id}
                          className="p-4 rounded-md border border-line space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-semibold">{prop.title}</p>
                              <p className="text-xs font-mono text-muted-ink mt-0.5">
                                {__t('typ-vq1fj4')}{' '}{prop.kind} {__t('cel-nbq6ds')}{' '}{prop.targetName} {__t('stan-2um64k')}{' '}{prop.status}
                                {prop.appliedVersionId ? ` (${prop.appliedVersionId})` : ''}
                              </p>
                            </div>
                            {prop.status === 'pending' ? (
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleProposalDecision(selectedReport.id, prop.id, 'apply')}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" /> {prop.pendingEffects || prop.preparedWrite ? __t('ui.retry') : __t('zastosuj-zmiane-sj8f8c')}{' '}</button>
                                <button
                                  type="button"
                                  disabled={busy || !!prop.pendingEffects || !!prop.preparedWrite}
                                  onClick={() => handleProposalDecision(selectedReport.id, prop.id, 'reject')}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                                >
                                  <XCircle className="w-3.5 h-3.5" /> {__t('odrzuc-ygdgqm')}{' '}</button>
                              </div>
                            ) : prop.kind === 'skill_patch' && prop.status === 'applied' ? (
                              <button
                                type="button"
                                onClick={() => onNavigate('skills')}
                                className="text-xs text-accent hover:underline cursor-pointer"
                              >
                                {__t('zweryfikuj-w-benchmarkach-0kn9uv')}</button>
                            ) : null}
                          </div>
                          <p className="text-xs text-ink">{prop.rationale}</p>
                          <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-56 whitespace-pre-wrap">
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
              <div className="p-4 rounded-lg bg-surface border border-line">
                <p className="text-xs text-muted-ink">{__t('wywolania-bledy-0i8f5n')}</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">
                  {analysis.totals.calls} / {analysis.totals.errors}
                </p>
                <p className="text-xs text-muted-ink font-mono tabular-nums mt-1">
                  {__t('odsetek-bledow-6jbdqd')}{' '}{(analysis.totals.errorRate * 100).toFixed(1)}%
                </p>
              </div>
              <div className="p-4 rounded-lg bg-surface border border-line">
                <p className="text-xs text-muted-ink">{__t('szacowany-koszt-wyjsc-8u16p9')}</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">
                  {analysis.totals.tokens.toLocaleString('pl-PL')} tok
                </p>
                <p className="text-xs text-muted-ink font-mono tabular-nums mt-1">
                  {__t('srednio-337i3i')}{' '}{analysis.totals.averageTokens} {__t('tok-wywolanie-ur7had')}{' '}</p>
              </div>
              <div className="p-4 rounded-lg bg-surface border border-line">
                <p className="text-xs text-muted-ink">{__t('opoznienia-p50-p95-wgkh3x')}</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">
                  {analysis.totals.p50Ms} / {analysis.totals.p95Ms} ms
                </p>
                <p className="text-xs text-muted-ink font-mono tabular-nums mt-1">
                  {__t('maksymalny-czas-k1iaem')}{' '}{analysis.totals.maxMs} ms
                </p>
              </div>
              <div className="p-4 rounded-lg bg-surface border border-line">
                <p className="text-xs text-muted-ink">{__t('wykryte-duplikaty-argumentow-mhuoke')}</p>
                <p className="text-xl font-bold font-mono tabular-nums mt-1">{analysis.duplicates.length}</p>
                <p className="text-xs text-muted-ink font-mono tabular-nums mt-1">
                  {__t('tokeny-stracone-na-bledy-uu3amr')}{' '}{analysis.totals.errorTokens}
                </p>
              </div>
            </div>
          )}

          {/* Filterable & Sortable Traces Table with Dedicated Evidence Inspector */}
          <section className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="p-4 border-b border-line flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-muted-ink absolute left-3 top-2 pointer-events-none" />
                <input aria-label={__t('filtruj-wedlug-statusu-weryfikacji-jsalro')}
                  type="search"
                  value={traceSearch}
                  onChange={(e) => setTraceSearch(e.target.value)}
                  placeholder={__t('szukaj-po-id-sladu-nazwie-egzfll')}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <select
                aria-label={__t('filtruj-wedlug-sesji-cagbdx')}
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
              >
                <option value="">{__t('wszystkie-sesje-k1i3vg')}</option>
                {analysis?.sessions.map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>{s.sessionId}</option>
                ))}
              </select>
              <input
                aria-label={__t('trace.filterPlaceholder')}
                data-trace-filter
                type="search"
                value={traceFilter}
                onChange={(e) => setTraceFilter(e.target.value)}
                placeholder={__t('trace.filterPlaceholder')}
                className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line w-[15rem]"
              />
              <div className="flex gap-1">
                {(['all', 'ok', 'error'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                      statusFilter === st
                        ? 'bg-raised text-ink font-medium'
                        : 'text-ink hover:bg-raised'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-raised border-b border-line text-muted-ink">
                  <tr>
                    <th className="py-2.5 px-1 xl:px-2 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleTraceSort('ts')}
                        className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                      >
                        <span>{__t('czas-xlq0t4')}</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-1 xl:px-2 font-medium">{__t('narzedzie-zdarzenie-h83vg2')}</th>
                    <th className="py-2.5 px-1 xl:px-2 font-medium">{__t('status-03pd73')}</th>
                    <th className="py-2.5 px-1 xl:px-2 font-medium w-28 xl:w-44">{__t('trace.column')}</th>
                    <th className="py-2.5 px-1 xl:px-2 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => toggleTraceSort('durationMs')}
                        className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                      >
                        <span>{__t('czas-ms-irgrdr')}</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-1 xl:px-2 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => toggleTraceSort('tokens')}
                        className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                      >
                        <span>{__t('tokeny-ld3rch')}</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-1 xl:px-2 font-medium">{__t('argumenty-blad-5ecgf9')}</th>
                    <th className="py-2.5 px-1 xl:px-2 font-medium text-right">{__t('dowod-zx5yum')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-mono">
                  {filteredTraces.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 px-4 text-center font-sans text-muted-ink space-y-2">
                        <p>{__t('brak-sladow-pasujacych-do-aktualnych-d3qisu')}</p>
                        {(traceSearch || sessionFilter || traceFilter || statusFilter !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setTraceSearch('')
                              setSessionFilter('')
                              setTraceFilter('')
                              setStatusFilter('all')
                            }}
                            className="text-accent underline cursor-pointer"
                          >
                            {__t('wyczysc-filtry-sladow-n6y4m9')}</button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredTraces.map((ev) => (
                      <tr key={ev.id} className="hover:bg-raised align-top">
                        <td className="py-2.5 px-1 xl:px-2 tabular-nums whitespace-nowrap text-muted-ink">
                          <span className="block">{ev.ts.slice(11, 19)}</span>
                          <span className="text-xs text-muted-ink">{ev.id}</span>
                        </td>
                        <td className="py-2.5 px-1 xl:px-2">
                          <span className="font-semibold text-ink">{ev.tool ?? ev.kind}</span>
                          <span className="block text-xs text-muted-ink break-all">
                            {ev.sessionId} · {ev.agent}
                            {typeof ev.meta?.language === 'string' && (
                              <span
                                data-trace-language={ev.meta.language}
                                title={__t('trace.language')}
                                className="ml-1 rounded border border-line px-1 font-mono text-micro text-ph"
                              >
                                {ev.meta.language}
                              </span>
                            )}
                          </span>
                        </td>
                        <td className={`py-2.5 px-1 xl:px-2 whitespace-nowrap ${ev.status === 'error' ? 'text-danger font-semibold' : 'text-ok'}`}>
                          {ev.status}
                        </td>
                        <td className="py-2.5 px-1 xl:px-2 align-top w-28 max-w-28 xl:w-44 xl:max-w-44">
                          {ev.traceId ? (
                            <button
                              type="button"
                              onClick={() => setTraceFilter(ev.traceId!)}
                              title={ev.traceId}
                              className="font-mono text-micro text-accent hover:underline cursor-pointer break-all text-left"
                            >
                              {ev.traceId}
                            </button>
                          ) : (
                            <span className="text-muted-ink">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-1 xl:px-2 text-right tabular-nums whitespace-nowrap">{ev.durationMs ?? '—'}</td>
                        <td className="py-2.5 px-1 xl:px-2 text-right tabular-nums whitespace-nowrap">{ev.tokens ?? '—'}</td>
                        <td className="py-2.5 px-1 xl:px-2 max-w-[9rem] break-all text-ink">
                          {ev.error ? (
                            <span className="text-danger line-clamp-2">{ev.error}</span>
                          ) : (
                            <span className="line-clamp-2">{ev.args || '—'}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-1 xl:px-2 text-right whitespace-nowrap font-sans">
                          <button
                            type="button"
                            onClick={() =>
                              setEvidenceSubject({
                                title: __t('slad-protokolu-0-1-0c1457', { 0: ev.id, 1: ev.tool ?? ev.kind }),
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-line text-xs text-accent hover:bg-raised cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" /> {__t('inspekcja-wapl67')}{' '}</button>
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
          <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-ok" />
                <h2 className="text-sm font-semibold">
                  {__t('analizator-sladow-optymalizator-przyszlych-promp-xj7oty')}</h2>
              </div>
              <p className="text-xs text-ink leading-relaxed">
                {__t('kazde-wywolanie-narzedzia-mcp-4bapn9')}<code className="font-mono">installToolTracing</code>{__t('automatycznie-rejestruje-czas-trwania-tokeny-mjo4xa')}{' '}<code className="font-mono">.agent-env/traces</code>{__t('silnik-hoqw21')}{' '}<code className="font-mono">TracePromptOptimizer</code> {__t('analizuje-te-dane-wykrywa-duplikaty-atwfh9')}{' '}</p>
            </div>

            {optimizerReport && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-line">
                <div>
                  <p className="text-xs text-muted-ink">{__t('zebrane-zdarzenia-sladow-wd87yu')}</p>
                  <p className="text-lg font-bold font-mono tabular-nums">
                    {optimizerReport.telemetrySummary.totalTraceEvents}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-ink">{__t('duplikaty-petle-bledow-ijimd4')}</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-warn">
                    {optimizerReport.telemetrySummary.duplicateCallsDetected} / {optimizerReport.telemetrySummary.retryLoopsDetected}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-ink">{__t('zmarnowane-tokeny-w-sladach-pl7afg')}</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-danger">
                    {optimizerReport.telemetrySummary.totalWastedTokensInTraces.toLocaleString('pl-PL')} tok
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-ink">{__t('srednia-redukcja-tokenow-3lkady')}</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-ok">
                    -{optimizerReport.telemetrySummary.avgProjectedTokenReductionPct}%
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-ink">{__t('przyspieszenie-wykonania-18zeym')}</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-accent">
                    -{optimizerReport.telemetrySummary.avgProjectedSpeedupPct}{__t('czasu-1kfdlo')}{' '}</p>
                </div>
              </div>
            )}
          </section>

          {/* Interactive Prompt Optimizer Workbench */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={(e) => void handleOptimizePrompt(e)}
              className="lg:col-span-6 bg-surface border border-line rounded-lg p-5 space-y-4"
            >
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                {__t('optymalizuj-przyszly-prompt-na-bazie-zh4n3u')}</h3>

              <div className="space-y-1">
                <label htmlFor="opt-prompt-input" className="block text-xs font-medium text-ink">
                  {__t('surowy-prompt-zadania-cqg29a')}</label>
                <textarea aria-label={__t('filtruj-wedlug-sesji-cagbdx')}
                  id="opt-prompt-input"
                  rows={4}
                  value={optPromptInput}
                  onChange={(e) => setOptPromptInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="opt-max-steps" className="block text-xs font-medium text-ink">
                    {__t('poczatkowy-limit-krokow-ptu4x2')}</label>
                  <input aria-label={__t('poczatkowy-limit-krokow-ptu4x2')}
                    id="opt-max-steps"
                    type="number"
                    min={2}
                    max={30}
                    value={optMaxSteps}
                    onChange={(e) => setOptMaxSteps(Number.parseInt(e.target.value, 10) || 8)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="opt-save-slug" className="block text-xs font-medium text-ink">
                    {__t('zapisz-jako-szablon-mcp-prompt-uk68nd')}</label>
                  <input aria-label={__t('zapisz-jako-szablon-mcp-prompt-uk68nd')}
                    id="opt-save-slug"
                    type="text"
                    value={optSaveSlug}
                    onChange={(e) => setOptSaveSlug(e.target.value)}
                    placeholder={__t('r130.example', { example: 'fast-workspace-audit' })}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={optimizing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                {optimizing ? __t('analizowanie-sladow-i-przepisywanie-mvariw') : __t('przeanalizuj-slady-i-zoptymalizuj-prompt-hat3o8')}
              </button>
            </form>

            {/* Optimized Prompt Output */}
            <section className="lg:col-span-6 bg-surface border border-line rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                  {__t('wynikowy-prompt-zoptymalizowany-oe8w4t')}</h3>
                {optResult && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (await copyTextSafe(optResult.optimization.optimizedPrompt)) {
                        setCopiedOptPrompt(true)
                        window.setTimeout(() => setCopiedOptPrompt(false), 1800)
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs text-accent hover:underline cursor-pointer"
                  >
                    {copiedOptPrompt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedOptPrompt ? __t('skopiowano-qkqmur') : __t('kopiuj-prompt-0fp3br')}
                  </button>
                )}
              </div>

              {optResult ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 p-3 rounded-md bg-ok-soft/70 border border-ok-soft text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-micro text-muted-ink block">{__t('tokeny-przed-po-plz1dq')}</span>
                      <strong>
                        {optResult.optimization.estimatedTokensBefore} ➔ {optResult.optimization.estimatedTokensAfter} (-{optResult.optimization.tokenSavingsPct}%)
                      </strong>
                    </div>
                    <div>
                      <span className="text-micro text-muted-ink block">{__t('czas-przed-po-pnicu9')}</span>
                      <strong>
                        {optResult.optimization.estimatedDurationMsBefore} ➔ {optResult.optimization.estimatedDurationMsAfter} ms (-{optResult.optimization.speedupPct}%)
                      </strong>
                    </div>
                    <div>
                      <span className="text-micro text-muted-ink block">{__t('kroki-skill-j53bg6')}</span>
                      <strong>
                        max {optResult.optimization.recommendedMaxSteps} · {optResult.matchedSkill?.slug ?? 'auto'}
                      </strong>
                    </div>
                  </div>
                  <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink text-xs font-mono whitespace-pre-wrap break-words max-h-64 overflow-y-auto">
                    {optResult.optimization.optimizedPrompt}
                  </pre>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-ink">
                      {optResult.optimization.qualityGainSummary}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('dojo', undefined, {
                          title: __t('zoptymalizowany-run-0-bdkfz6', { 0: optResult.matchedSkill?.slug ?? 'auto' }),
                          prompt: optResult.optimization.optimizedPrompt,
                          skillSlug: optResult.optimization.recommendedSkillSlug,
                          skillVersion: optResult.optimization.recommendedSkillVersion,
                          allowedToolGroups: optResult.optimization.recommendedToolGroups,
                          maxSteps: optResult.optimization.recommendedMaxSteps,
                          sourceLabel: __t('trace-auto-optimizer-0-tok-dygvzg', { 0: optResult.optimization.tokenSavingsPct }),
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {__t('uruchom-w-poligonie-ai-8d6g5j')}{' '}</button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-ink">
                  {__t('kliknij-przeanalizuj-slady-i-zoptymalizuj-zfx0os')}</p>
              )}
            </section>
          </div>

          {/* Top Slow or Noisy Tools Telemetry Table */}
          {optimizerReport && optimizerReport.topSlowOrNoisyTools.length > 0 && (
            <section className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-line">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                  {__t('najbardziej-kosztowne-lub-zawodne-narzedzia-85pcsx')}{optimizerReport.topSlowOrNoisyTools.length})
                </h3>
              </div>
              <div tabIndex={0} className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line text-muted-ink">
                      <th className="py-2.5 px-4 font-medium">{__t('narzedzie-hi18nz')}</th>
                      <th className="py-2.5 px-4 font-medium">{__t('wywolania-w5kfx2')}</th>
                      <th className="py-2.5 px-4 font-medium">{__t('bledy-etc18r')}</th>
                      <th className="py-2.5 px-4 font-medium">{__t('sr-tokeny-750bv7')}</th>
                      <th className="py-2.5 px-4 font-medium">p95 ms</th>
                      <th className="py-2.5 px-4 font-medium">{__t('rekomendacja-optymalizatora-x657rl')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {optimizerReport.topSlowOrNoisyTools.map((tool) => (
                      <tr key={tool.tool} className="hover:bg-raised">
                        <td className="py-2.5 px-4 font-mono font-semibold text-ink">
                          {tool.tool}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums">{tool.calls}</td>
                        <td
                          className={`py-2.5 px-4 font-mono tabular-nums ${
                            tool.errors > 0 ? 'text-danger font-semibold' : ''
                          }`}
                        >
                          {tool.errors}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums">{tool.avgTokens} tok</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums">{tool.p95Ms} ms</td>
                        <td className="py-2.5 px-4 text-ink">{tool.recommendation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Learned Directives Table */}
          {optimizerReport && (
            <section className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-line">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                  {__t('wyuczone-dyrektywy-optymalizacji-na-podstawie-w5v9qx')}{optimizerReport.learnedDirectives.length})
                </h3>
              </div>
              <div className="divide-y divide-line">
                {optimizerReport.learnedDirectives.map((dir) => (
                  <div key={dir.id} className="p-4 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{dir.title}</span>
                      <span className="font-mono tabular-nums text-xs text-ok">
                        -{dir.estimatedTokenSavingsPerRun} tok/run · -{dir.estimatedLatencySavingsMs} {__t('ms-dowody-qdn8e2')}{' '}{dir.evidenceTracesCount} {__t('sladow-pewnosc-f8uljp')}{' '}{dir.confidencePct}%
                      </span>
                    </div>
                    <p className="text-ink">{dir.ruleText}</p>
                    <p className="text-xs text-muted-ink">{dir.rationale}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Historical Optimizations Log */}
          {optimizerReport && optimizerReport.recentOptimizations.length > 0 && (
            <section className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-line">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                  {__t('historia-zoptymalizowanych-promptow-ia3wc8')}{optimizerReport.recentOptimizations.length})
                </h3>
              </div>
              <div className="divide-y divide-line">
                {optimizerReport.recentOptimizations.map((entry) => (
                  <div key={entry.id} className="p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-ink line-clamp-1">
                          {entry.originalPrompt}
                        </p>
                        <p className="font-mono tabular-nums text-xs text-muted-ink">
                          {formatTimestamp(entry.createdAt)} · {entry.estimatedTokensBefore} ➔ {entry.estimatedTokensAfter} tok (-{entry.tokenSavingsPct}%) · maxSteps: {entry.recommendedMaxSteps} · skill: {entry.recommendedSkillSlug ?? 'auto'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate('dojo', undefined, {
                            title: __t('optymalizacja-0-w17fug', { 0: entry.id.slice(-6) }),
                            prompt: entry.optimizedPrompt,
                            skillSlug: entry.recommendedSkillSlug,
                            skillVersion: entry.recommendedSkillVersion,
                            allowedToolGroups: entry.recommendedToolGroups,
                            maxSteps: entry.recommendedMaxSteps,
                            sourceLabel: __t('historia-optymalizatora-0-tok-ealkzx', { 0: entry.tokenSavingsPct }),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-accent text-ink hover:bg-accent-soft cursor-pointer shrink-0"
                      >
                        <Play className="w-3 h-3" />
                        {__t('uzyj-w-poligonie-7muz86')}{' '}</button>
                    </div>
                    <details>
                      <summary className="cursor-pointer text-xs text-muted-ink hover:underline">
                        {__t('podglad-przepisanej-instrukcji-i5tu83')}{entry.appliedDirectiveIds.length} {__t('dyrektyw-i99m78')}{' '}{entry.injectedMemoryKeys.length} {__t('kotwic-pamieci-6wg7rd')}{' '}</summary>
                      <pre tabIndex={0} className="mt-2 p-3 rounded bg-raised text-ink text-xs font-mono whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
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
