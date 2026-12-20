import { __t } from '../lib/i18n'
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
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { useModalFocus } from '../lib/modal-focus'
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
  duplicate_call: __t('duplikat-wywolania-05ktfi'),
  repeated_sequence: __t('powtarzalna-sekwencja-889izt'),
  retry_loop: __t('petla-ponowien-76croo'),
  latency_bottleneck: __t('waskie-gardlo-ob1byu'),
}

const SUGGESTION_KIND_LABEL: Record<ProfilerSuggestionKind, string> = {
  extract_skill: __t('wydzielenie-nowego-skilla-c9x4vr'),
  refactor_skill: __t('refaktoryzacja-skilla-y7t2ph'),
  cache_memory_rule: __t('regula-cache-deduplikacji-rll6o3'),
  retry_guard: __t('straznik-bledow-i-backoff-g9eqjv'),
}

const SEVERITY_STYLE: Record<ProfilerSeverity, { label: string; textClass: string }> = {
  high: { label: __t('wysoki-priorytet-g3n8wd'), textClass: 'text-danger' },
  medium: { label: __t('sredni-priorytet-9qdk39'), textClass: 'text-warn' },
  low: { label: __t('niski-priorytet-r5k1mv'), textClass: 'text-ink' },
}

const ESTIMATOR_MODEL_OPTIONS = [
  { value: 'gemini-4-hydrogen', label: __t('gemini-4-hydrogen-zbalansowany-x2w7bc') },
  { value: 'gemini-3.1-flash-lite-preview', label: __t('gemini-3-1-flash-lite-niski-koszt-q4f6vt') },
  { value: 'gemini-4-neon', label: __t('gemini-4-neon-zlozone-rozumowanie-uqkdcs') },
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
  const estimatorRef = useRef<HTMLDivElement>(null)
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
  useModalFocus(estimatorOpen, () => setEstimatorOpen(false), estimatorRef)
  const [estSkills, setEstSkills] = useState<SkillMeta[]>([])
  const [estToolGroups, setEstToolGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [estPrompt, setEstPrompt] = useState(
    __t('przeprowadz-audyt-architektury-modulow-mcp-tnkz63'),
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
        setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-raportu-ftrlgy'))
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
      setEstError(__t('opisz-proponowane-zadanie-min-4-02b5fs'))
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
      setEstError(err instanceof Error ? err.message : __t('nie-udalo-sie-obliczyc-estymacji-4mklgi'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zastosowac-propozycji-41q9y6'))
    } finally {
      setApplyingId(null)
    }
  }

  function renderPatternIcon(kind: ProfilerPattern['kind']) {
    if (kind === 'duplicate_call') return <Repeat className="w-4 h-4 text-warn shrink-0" />
    if (kind === 'repeated_sequence') return <Layers className="w-4 h-4 text-accent shrink-0" />
    if (kind === 'retry_loop') return <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
    return <Cpu className="w-4 h-4 text-accent shrink-0" />
  }

  const summary = report?.summary

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="bg-surface border border-line rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-accent shrink-0" />
              <h2 className="text-sm font-semibold">{__t('agent-profiler-analiza-wzorcow-wykonania-u0r3c9')}</h2>
            </div>
            <p className="text-xs text-ink">
              {__t('obserwuje-slady-wywolan-mcp-w-jb6qxf')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="profiler-scope" className="sr-only">
              {__t('zakres-analizy-g694ih')}</label>
            <select aria-label={__t('wysoki-priorytet-g3n8wd')}
              id="profiler-scope"
              value={scopedRunId}
              onChange={(e) => setScopedRunId(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-md bg-raised border border-line max-w-xs"
            >
              <option value="">{__t('wszystkie-uruchomienia-dojo-rbe475')}</option>
              {(report?.recentRuns ?? []).map((run) => (
                <option key={run.id} value={run.id}>
                  {run.title.slice(0, 42)} ({run.status} · {run.stepsUsed} {__t('r130.stepsShort')})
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer whitespace-nowrap shrink-0"
            >
              <Calculator className="w-3.5 h-3.5" />
              {__t('estymator-kosztow-zadania-mddpt4')}{' '}</button>

            <button
              type="button"
              onClick={() => void loadReport()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {__t('odswiez-analize-ww2erm')}{' '}</button>
          </div>
        </div>

        {report && (
          <p className="mt-3 pt-3 border-t border-line text-xs font-mono tabular-nums text-muted-ink">
            {__t('zaktualizowano-0-przebiegi-1-dq7k3v', { 0: formatTimestamp(report.generatedAt), 1: report.summary.runsAnalyzed })} {__t('sesje-uob2dc')}{' '}{report.summary.sessionsAnalyzed} {__t('wywolania-narzedzi-uyd5ya')}{' '}{report.summary.totalToolCalls}
            {report.summary.activeRunsCount > 0
              ? __t('aktywne-przebiegi-na-zywo-0-rlg8pl', { 0: report.summary.activeRunsCount })
              : ''}
          </p>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink">
          {error}
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface border border-line rounded-lg p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-ink">
            {__t('wykryte-redundancje-lclkwp')}</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-ink">
            {summary ? summary.redundantCalls : '—'}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-muted-ink">
            z {summary?.totalToolCalls ?? 0} {__t('wywolan-16doa7')}{' '}{summary?.retryLoopsCount ?? 0} {__t('petli-bledow-u2s8qw')}{' '}</p>
        </div>

        <div className="bg-surface border border-line rounded-lg p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-ink">
            {__t('oszczedzalne-tokeny-mcr5hx')}</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-warn">
            {summary ? summary.wastedTokens.toLocaleString('pl-PL') : '—'}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-muted-ink">
            {__t('czas-nadmiarowy-k0criz')}{' '}{summary ? `${summary.wastedDurationMs.toLocaleString('pl-PL')} ms` : '—'}
          </p>
        </div>

        <div className="bg-surface border border-line rounded-lg p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-ink">
            {__t('powtarzalne-sekwencje-2btr7d')}</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-accent">
            {summary ? summary.repeatedSequencesCount : '—'}
          </p>
          <p className="mt-1 text-xs text-muted-ink">
            {__t('kandydaci-do-wydzielenia-jako-skill-329qpe')}</p>
        </div>

        <div className="bg-surface border border-line rounded-lg p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-ink">
            {__t('wskaznik-efektywnosci-p2ph42')}</p>
          <p
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              summary?.efficiencyScore === null || summary?.efficiencyScore === undefined
                ? 'text-muted-ink'
                : summary.efficiencyScore >= 85
                  ? 'text-ok'
                  : summary.efficiencyScore >= 65
                    ? 'text-warn'
                    : 'text-danger'
            }`}
          >
            {summary?.efficiencyScore !== null && summary?.efficiencyScore !== undefined ? `${summary.efficiencyScore}%` : __t('brak-danych-vqlggi')}
          </p>
          <p className="mt-1 text-xs text-muted-ink">
            {__t('udzial-niepowtarzalnych-operacji-mcp-f0ln65')}</p>
        </div>
      </div>

      {/* Main Two-Column Workbench: Detected Patterns (Left) & Refactoring Proposals (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Detected Execution Patterns */}
        <section className="lg:col-span-6 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
              {__t('wykryte-wzorce-i-redundancje-0jzs4m')}{report?.patterns.length ?? 0})
            </h3>
            <span className="text-xs font-mono tabular-nums text-muted-ink">
              {__t('realne-slady-mcp-33dt65')}</span>
          </div>

          {loading && !report ? (
            <div className="p-6 text-xs text-muted-ink">{__t('analizuje-slady-wykonania-b6o1tg')}</div>
          ) : !report || report.patterns.length === 0 ? (
            <div className="p-6 space-y-2 text-xs text-muted-ink">
              <p className="font-medium text-ink">
                {__t('brak-wykrytych-redundancji-w-wybranym-ccurqu')}</p>
              <p>
                {__t('uruchom-scenariusze-w-poligonie-ai-0wss15')}</p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {report.patterns.map((pattern) => {
                const sev = SEVERITY_STYLE[pattern.severity]
                return (
                  <div key={pattern.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="mt-0.5">{renderPatternIcon(pattern.kind)}</div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-ink break-words">
                            {pattern.title}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
                            {PATTERN_KIND_LABEL[pattern.kind]} · <span className={sev.textClass}>{sev.label}</span> {__t('wystapienia-xmr7og')}{' '}{pattern.occurrences}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums text-xs">
                        <p className="font-semibold text-warn">
                          -{pattern.wastedTokens} tok
                        </p>
                        <p className="text-muted-ink">{pattern.wastedDurationMs} ms</p>
                      </div>
                    </div>

                    <p className="text-xs text-ink leading-relaxed">
                      {pattern.description}
                    </p>

                    <div className="p-2.5 rounded-md bg-raised border border-line font-mono text-xs text-ink break-all">
                      {pattern.evidenceSample}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-ink">
                      <span className="font-mono tabular-nums">
                        {__t('narzedzia-b1huiz')}{' '}{pattern.tools.join(', ')} {__t('sesje-uob2dc')}{' '}{pattern.affectedSessionIds.length}
                      </span>
                      {pattern.affectedRunIds[0] && (
                        <button
                          type="button"
                          onClick={() => onSelectRun(pattern.affectedRunIds[0])}
                          className="inline-flex items-center gap-1 font-medium text-accent hover:underline cursor-pointer"
                        >
                          {__t('otworz-przebieg-w-dojo-kr4sen')}{' '}<ArrowUpRight className="w-3 h-3" />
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
        <section className="lg:col-span-6 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-ink flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-accent" />
              {__t('propozycje-optymalizacji-i-refaktoryzacji-f54nq5')}{report?.suggestions.length ?? 0})
            </h3>
            <span className="text-xs text-muted-ink">{__t('1-klik-wdrozenie-f9gc4d')}</span>
          </div>

          {!report || report.suggestions.length === 0 ? (
            <div className="p-6 text-xs text-muted-ink">
              {__t('brak-oczekujacych-rekomendacji-refaktoryzacji-dl-oucirn')}</div>
          ) : (
            <div className="divide-y divide-line">
              {report.suggestions.map((suggestion) => {
                const sev = SEVERITY_STYLE[suggestion.impact]
                const isExpanded = expandedSuggestionId === suggestion.id
                const applied = appliedMap[suggestion.id]
                const isSkillTarget = suggestion.kind === 'extract_skill' || suggestion.kind === 'refactor_skill'
                return (
                  <div key={suggestion.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs font-semibold text-ink break-words">
                          {suggestion.title}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-muted-ink">
                          {SUGGESTION_KIND_LABEL[suggestion.kind]} · <span className={sev.textClass}>{sev.label}</span> {__t('cel-fvatww')}{' '}{suggestion.targetName}
                        </p>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-ok shrink-0 flex items-center gap-1">
                        <Zap className="w-3 h-3" /> ~{suggestion.estimatedTokenSavings} tok
                      </span>
                    </div>

                    <p className="text-xs text-ink leading-relaxed">
                      {suggestion.rationale}
                    </p>

                    <div>
                      <button
                        type="button"
                        onClick={() => setExpandedSuggestionId(isExpanded ? null : suggestion.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-ink hover:text-accent cursor-pointer"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        {isExpanded ? __t('ukryj-podglad-proponowanej-tresci-rbp993') : __t('podglad-proponowanej-tresci-skill-md-yjp68l')}
                      </button>

                      {isExpanded && (
                        <pre tabIndex={0} className="mt-2 p-3 rounded-md bg-raised border border-line text-xs font-mono text-ink whitespace-pre-wrap break-words max-h-64 overflow-y-auto">
                          {suggestion.proposedContent}
                        </pre>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      {applied ? (
                        <div className="flex flex-wrap items-center gap-3 text-xs text-ok">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {__t('zastosowano-01e759')}{applied.versionId ?? __t('zapisano-w-pamieci-l6z2dp')})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate(applied.appliedKind === 'skill' ? 'skills' : 'graph', applied.target)
                            }
                            className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                          >
                            {applied.appliedKind === 'skill' ? __t('otworz-w-skillach-b82o0w') : __t('otworz-w-pamieci-igbqc5')}
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={applyingId === suggestion.id}
                          onClick={() => void handleApplySuggestion(suggestion)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          {applyingId === suggestion.id
                            ? __t('zapisywanie-ara9b5')
                            : isSkillTarget
                              ? suggestion.alreadyExists
                                ? __t('zastosuj-refaktoryzacje-skilla-8hb63e')
                                : __t('zapisz-jako-nowy-skill-fu4z21')
                              : __t('zapisz-regule-optymalizacji-nhlk72')}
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
          className="fixed inset-0 z-50 bg-bg/60 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setEstimatorOpen(false)}
        >
          <div
            ref={estimatorRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="cost-estimator-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl max-h-[90vh] overflow-y-auto bg-surface border border-line rounded-lg shadow-xl flex flex-col"
          >
            <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-4 sticky top-0 bg-surface z-10">
              <div className="flex items-center gap-2.5 min-w-0">
                <Calculator className="w-4 h-4 text-accent shrink-0" />
                <div>
                  <h2 id="cost-estimator-title" className="text-sm font-semibold">
                    {__t('estymator-tokenow-i-kosztow-zadania-342po2')}</h2>
                  <p className="text-xs text-muted-ink">
                    {__t('prognoza-oparta-na-rozmiarze-kontekstu-pqmr75')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEstimatorOpen(false)}
                aria-label={__t('zamknij-estymator-kosztow-78e2ps')}
                className="p-1.5 rounded-md text-muted-ink hover:text-ink hover:bg-raised cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              <form onSubmit={handleRunCostEstimate} className="space-y-4">
                <div>
                  <label htmlFor="est-prompt" className="block text-xs font-medium text-ink mb-1">
                    {__t('proponowane-zadanie-zlozone-prompt-wejsciowy-89z73p')}</label>
                  <textarea aria-label={__t('wystapienia-xmr7og')}
                    id="est-prompt"
                    rows={3}
                    value={estPrompt}
                    onChange={(e) => setEstPrompt(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="est-skill" className="block text-xs font-medium text-ink mb-1">
                      {__t('przypiety-skill-skill-md-90va7p')}</label>
                    <select aria-label={__t('przypiety-skill-skill-md-90va7p')}
                      id="est-skill"
                      value={estSkillSlug}
                      onChange={(e) => setEstSkillSlug(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs rounded-md bg-raised border border-line"
                    >
                      <option value="">{__t('brak-skilla-zugtzs')}</option>
                      {estSkills.map((sk) => (
                        <option key={sk.slug} value={sk.slug}>
                          {sk.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="est-model" className="block text-xs font-medium text-ink mb-1">
                      {__t('docelowy-model-ai-lhm0m6')}</label>
                    <select aria-label={__t('docelowy-model-ai-lhm0m6')}
                      id="est-model"
                      value={estModel}
                      onChange={(e) => setEstModel(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                    >
                      {ESTIMATOR_MODEL_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="est-steps" className="block text-xs font-medium text-ink mb-1">
                      {__t('limit-krokow-maxsteps-44qkcv')}</label>
                    <input aria-label={__t('limit-krokow-maxsteps-44qkcv')}
                      id="est-steps"
                      type="number"
                      min={1}
                      max={30}
                      value={estMaxSteps}
                      onChange={(e) => setEstMaxSteps(Number.parseInt(e.target.value, 10) || 8)}
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                    />
                  </div>

                  <div>
                    <label htmlFor="est-budget" className="block text-xs font-medium text-ink mb-1">
                      {__t('budzet-tokenow-zadania-4hik68')}</label>
                    <input aria-label={__t('budzet-tokenow-zadania-4hik68')}
                      id="est-budget"
                      type="number"
                      min={1000}
                      max={250000}
                      step={2000}
                      value={estMaxBudget}
                      onChange={(e) => setEstMaxBudget(Number.parseInt(e.target.value, 10) || 32000)}
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                    />
                  </div>
                </div>

                {estToolGroups.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-ink mb-1.5">
                      {__t('aktywne-grupy-narzedzi-mcp-kazdy-h3i7kq')}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {estToolGroups.map((grp) => {
                        const active = estSelectedGroups.includes(grp.group)
                        return (
                          <button
                            key={grp.group}
                            type="button"
                            onClick={() => toggleEstimatorGroup(grp.group)}
                            className={`px-2.5 py-1 text-xs font-mono rounded border transition-colors cursor-pointer ${
                              active
                                ? 'bg-accent/15 border-accent text-accent'
                                : 'bg-raised border-line text-muted-ink'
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
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    {estLoading ? __t('obliczanie-prognozy-0nuftj') : __t('przelicz-estymacje-tokenow-i-kosztu-0hiqxp')}
                  </button>
                </div>
              </form>

              {estError && (
                <div role="alert" className="p-3 rounded-md bg-danger-soft border border-danger-soft text-xs text-ink">
                  {estError}
                </div>
              )}

              {estResult && (
                <div className="space-y-5 pt-4 border-t border-line">
                  {/* Context & Historical Calibration Line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-ink">
                    <span>
                      {__t('kontekst-staly-ture-883doa')}{' '}{estResult.staticContextBreakdown.perTurnBaseInputTokens.toLocaleString('pl-PL')} tok (prompt {estResult.staticContextBreakdown.promptTokens} + skill {estResult.staticContextBreakdown.skillTokens} {__t('schematy-mcp-61u48a')}{' '}{estResult.staticContextBreakdown.systemAndSchemaTokens})
                    </span>
                    <span>
                      {__t('kalibracja-c0e7sb')}{' '}{estResult.historicalBasis.matchedRunsCount}/{estResult.historicalBasis.totalRunsCount} {__t('przebiegow-redundancja-xla0e5')}{' '}{(estResult.historicalBasis.historicalRedundancyRate * 100).toFixed(1)}{__t('ufnosc-7nfluh')}{' '}{estResult.historicalBasis.confidence}
                    </span>
                  </div>

                  {/* 3-Tier Forecast Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono tabular-nums">
                    {[
                      {
                        title: __t('wariant-oczekiwany-p50-yksg1h'),
                        tier: estResult.expected,
                        accent: 'text-ok',
                      },
                      {
                        title: __t('wariant-konserwatywny-p90-mao9g2'),
                        tier: estResult.conservativeP90,
                        accent: 'text-warn',
                      },
                      {
                        title: __t('sufit-budzetowy-maxsteps-8tyxg7'),
                        tier: estResult.worstCaseCeiling,
                        accent: 'text-ink',
                      },
                    ].map(({ title, tier, accent }) => (
                      <div
                        key={title}
                        className="p-4 rounded-lg bg-raised border border-line space-y-2 text-xs"
                      >
                        <p className="font-sans font-semibold text-ink">{title}</p>
                        <p className={`text-2xl font-semibold ${accent}`}>{formatUsd(tier.estimatedCostUsd)}</p>
                        <p className="text-ink">
                          {__t('lacznie-yr1ad4')}{' '}<strong>{tier.totalTokens.toLocaleString('pl-PL')}</strong> tok · {tier.steps} {__t('r130.stepsShort')} · ~{(tier.estimatedDurationMs / 1000).toFixed(1)} s
                        </p>
                        <p className="text-xs text-muted-ink">
                          {__t('wejscie-50l6q5')}{' '}{tier.inputTokens.toLocaleString('pl-PL')} {__t('wyjscie-rol0oe')}{' '}{tier.outputTokens.toLocaleString('pl-PL')} {__t('narzedzia-g1ovi4')}{' '}{tier.toolResultTokens.toLocaleString('pl-PL')} {__t('narzut-powtorzen-0konee')}{' '}{tier.redundancyOverheadTokens.toLocaleString('pl-PL')}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Budget Fit Bar */}
                  <div className="p-3.5 rounded-md bg-raised border border-line space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-ink">
                        {__t('ocena-dopasowania-do-budzetu-svkb8f')}{estResult.budgetAssessment.maxTokenBudget.toLocaleString('pl-PL')} tok):{' '}
                        <strong
                          className={
                            estResult.budgetAssessment.fitsP90
                              ? 'text-ok'
                              : estResult.budgetAssessment.fitsExpected
                                ? 'text-warn'
                                : 'text-danger'
                          }
                        >
                          {estResult.budgetAssessment.fitsP90
                            ? __t('bezpieczny-zapas-dla-p50-i-tg4rqj')
                            : estResult.budgetAssessment.fitsExpected
                              ? __t('miesci-p50-ale-wariant-p90-g1acjd')
                              : __t('przekracza-zadeklarowany-budzet-tokenow-u6jbb3')}
                        </strong>
                      </span>
                      <span className="font-mono tabular-nums text-muted-ink">
                        {__t('wykorzystanie-p50-ggpzf1')}{' '}{estResult.budgetAssessment.utilizationExpectedPct}%
                      </span>
                    </div>
                    <div className="h-2 rounded bg-raised overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          estResult.budgetAssessment.fitsP90
                            ? 'bg-ok'
                            : estResult.budgetAssessment.fitsExpected
                              ? 'bg-warn'
                              : 'bg-danger'
                        }`}
                        style={{ width: `${Math.min(100, estResult.budgetAssessment.utilizationExpectedPct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Multi-Model Cost Comparison Matrix */}
                  <div tabIndex={0} className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-line text-muted-ink font-sans">
                          <th className="py-2 pr-4 font-medium">{__t('porownanie-modeli-ai-x5i089')}</th>
                          <th className="py-2 px-4 font-medium text-right">{__t('stawka-input-1m-ag3der')}</th>
                          <th className="py-2 px-4 font-medium text-right">{__t('stawka-output-1m-wclz0o')}</th>
                          <th className="py-2 px-4 font-medium text-right">{__t('koszt-oczekiwany-p50-weye8c')}</th>
                          <th className="py-2 pl-4 font-medium text-right">{__t('koszt-konserwatywny-p90-9ljjy5')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {estResult.modelComparison.map((row) => {
                          const isCurrent = row.model === estResult.selectedPricing.model
                          return (
                            <tr
                              key={row.model}
                              className={isCurrent ? 'bg-accent-soft/60 font-semibold' : ''}
                            >
                              <td className="py-2 pr-4 font-sans">
                                {row.label} {isCurrent ? __t('wybrany-cztnxi') : ''}
                              </td>
                              <td className="py-2 px-4 text-right">${row.inputUsdPer1M.toFixed(2)}</td>
                              <td className="py-2 px-4 text-right">${row.outputUsdPer1M.toFixed(2)}</td>
                              <td className="py-2 px-4 text-right text-ok">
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
                      <p className="font-semibold text-ink">
                        {__t('rekomendacje-redukcji-kosztu-przed-uruchomieniem-1xrph1')}</p>
                      <ul className="list-disc pl-5 space-y-1 text-ink">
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

