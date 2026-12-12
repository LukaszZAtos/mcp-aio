import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Wrench,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatRelativeSeconds } from '../lib/api'
import type {
  AgentExecutiveSummaryReport,
  DojoRunPrefillDraft,
  McpProfilesResponse,
  NavSection,
  OverviewResponse,
} from '../types'

interface OverviewViewProps {
  data: OverviewResponse | null
  loading: boolean
  error: string | null
  onRefresh: () => void
  onNavigate: (section: NavSection, entityId?: string, draft?: DojoRunPrefillDraft) => void
}

interface ToolchainCheckResponse {
  toolchain: {
    ok: boolean
    platform: { os: string; arch: string; node: string }
    browser: { available: boolean; command?: string; version?: string; hint?: string; error?: string }
    tools: Array<{ name: string; available: boolean; version?: string; required: boolean; hint?: string }>
  }
  docker: { available: boolean; serverVersion?: string; clientVersion?: string; error?: string; hint?: string }
}

export function OverviewView({ data, loading, error, onRefresh, onNavigate }: OverviewViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [diagLoading, setDiagLoading] = useState(false)
  const [diagData, setDiagData] = useState<ToolchainCheckResponse | null>(null)
  const [diagError, setDiagError] = useState<string | null>(null)
  const [profilesData, setProfilesData] = useState<McpProfilesResponse | null>(null)
  const [selectedProfileId, setSelectedProfileId] = useState<string>('coding')
  const [customSessionId, setCustomSessionId] = useState<string>('')
  const [execSummary, setExecSummary] = useState<AgentExecutiveSummaryReport | null>(null)

  useEffect(() => {
    let active = true
    apiRequest<McpProfilesResponse>('/api/mcp/profiles')
      .then((res) => {
        if (active) setProfilesData(res)
      })
      .catch(() => {
        // Fallback silently to default endpoints from /api/overview
      })
    apiRequest<AgentExecutiveSummaryReport>('/api/overview/executive-summary')
      .then((res) => {
        if (active) setExecSummary(res)
      })
      .catch(() => {
        // Ignore if summary endpoint is temporarily unavailable
      })
    return () => {
      active = false
    }
  }, [data])

  async function handleCopy(key: string, value: string) {
    const ok = await copyTextSafe(value)
    if (ok) {
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000)
    }
  }

  async function runDiagnostics() {
    setDiagLoading(true)
    setDiagError(null)
    try {
      const res = await apiRequest<ToolchainCheckResponse>('/api/toolchain')
      setDiagData(res)
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Nie udało się wykonać diagnostyki środowiska.')
    } finally {
      setDiagLoading(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    )
  }

  if (error && !data) {
    return (
      <div role="alert" className="p-6 rounded-lg bg-white dark:bg-[#111827] border border-red-300 dark:border-red-900/70">
        <h2 className="text-base font-semibold text-red-700 dark:text-red-400 mb-1">Nie udało się pobrać stanu środowiska</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-500 transition-colors cursor-pointer"
        >
          Ponów próbę pobrania
        </button>
      </div>
    )
  }

  if (!data) return null

  const activeProfile =
    profilesData?.profiles.find((p) => p.id === selectedProfileId) ?? profilesData?.profiles[0] ?? null
  const cleanSessionId = customSessionId.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 64)
  const validSessionId = cleanSessionId.length >= 3 && !cleanSessionId.includes('..') ? cleanSessionId : ''

  const baseHttpUrl = profilesData?.mcpHttpBaseUrl ?? data.endpoints.mcpHttpUrl
  const urlParams = new URLSearchParams()
  if (activeProfile && activeProfile.id !== 'full') {
    urlParams.set('profile', activeProfile.id)
  }
  if (validSessionId) {
    urlParams.set('session', validSessionId)
  }
  const scopedHttpUrl = urlParams.toString() ? `${baseHttpUrl}?${urlParams.toString()}` : baseHttpUrl

  const httpHeaders: Record<string, string> = {
    Authorization: 'Bearer <WYGENERUJ_TOKEN_W_ZAKLADCE_DOSTEP>',
  }
  if (validSessionId) {
    httpHeaders['X-MCP-Session-Id'] = validSessionId
  }

  const httpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        'mcp-aio-remote': {
          url: scopedHttpUrl,
          headers: httpHeaders,
        },
      },
    },
    null,
    2,
  )

  const stdioArgs = ['tsx', profilesData?.stdioEntryPath ?? 'agent-env-mcp-server/src/index.ts']
  if (activeProfile && activeProfile.id !== 'full') {
    stdioArgs.push('--profile', activeProfile.id)
  }
  if (validSessionId) {
    stdioArgs.push('--session', validSessionId)
  }
  const stdioConfigSnippet = profilesData
    ? JSON.stringify(
        {
          mcpServers: {
            'mcp-aio': {
              command: 'npx',
              args: stdioArgs,
              env: {
                AGENT_ENV_WORKSPACE_DIR: '<SCIEZKA_DO_REPOZYTORIUM>',
              },
            },
          },
        },
        null,
        2,
      )
    : data.endpoints.stdioSnippet.trim()

  return (
    <div className="space-y-6">
      {data.demo && (
        <div
          data-testid="overview-demo-badge"
          className="p-4 rounded-lg bg-violet-50/80 dark:bg-violet-950/30 border border-violet-300 dark:border-violet-800/80 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <FlaskConical className="w-5 h-5 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Dane demo — nie Twoja historia pracy</p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Ta instancja pracuje na przykładach bootstrapu (marker <span className="font-mono">_seed_</span>). Wyłącz{' '}
                <span className="font-mono">AGENT_ENV_DEMO</span> i uruchom konsolę na świeżym{' '}
                <span className="font-mono">AGENT_ENV_HOME</span>, aby zacząć od pustego stanu z krokami dalej.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Pending approvals or missing Gemini key operational callouts */}
      {data.counts.pendingApprovals > 0 && (
        <div className="p-4 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/80 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Oczekujące wnioski w Bramce Zgód: <span className="font-mono tabular-nums">{data.counts.pendingApprovals}</span>
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Operacje wysokiego ryzyka zostały wstrzymane do momentu weryfikacji parametrów przez operatora.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="px-3.5 py-2 text-xs font-medium rounded-md bg-amber-600 hover:bg-amber-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Przejrzyj wnioski
          </button>
        </div>
      )}

      {!(data.aiConfigured ?? data.geminiConfigured) && (
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Runner AI nie ma jeszcze skonfigurowanego dostawcy modeli</p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Wszystkie {data.totalTools} narzędzia MCP, wersjonowanie skilli, graf pamięci oraz protokoły HTTP/stdio działają aktywnie. Podłącz OpenRouter, Nous Research, UnoRouter, Mistral, OpenAI, Anthropic lub ustaw klucz Gemini w ustawieniach środowiska.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inference')}
            className="px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Skonfiguruj dostawców AI
          </button>
        </div>
      )}

      {/* Analytical KPI Strip — each answers a concrete operational question */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Zarejestrowane narzędzia MCP</p>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums">{data.totalTools}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {data.toolGroups.length} grup
            </span>
          </div>
          {data.activeInferenceProvider ? (
            <button
              type="button"
              onClick={() => onNavigate('inference')}
              className="mt-2 inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline truncate max-w-full cursor-pointer"
              title={`Aktywny model AI: ${data.activeInferenceProvider.name} (${data.activeInferenceProvider.defaultModel})`}
            >
              AI: {data.activeInferenceProvider.name} · {data.activeInferenceProvider.defaultModel}
            </button>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
              Wspólny rejestr dla stdio, /mcp oraz Dojo
            </p>
          )}
        </div>

        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Biblioteka skilli i skuteczność evali</p>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums">{data.counts.skills}</span>
            <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {data.counts.evalPassRate !== null ? `${data.counts.evalPassRate}% zaliczonych` : `${data.counts.evalSuites} zestawów`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('skills')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Porównaj wersje i benchmarki <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Ślady sesji i błędy wykonania</p>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums">{data.counts.traces.events}</span>
            <span className={`text-xs font-mono tabular-nums ${data.counts.traces.errors > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {data.counts.traces.errors} błędów · {data.counts.reflections} refleksji
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reflections')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Analizuj ślady i post-mortem <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Graf wiedzy i pamięć trwała</p>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums">{data.counts.memories}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {data.counts.graphEdges} krawędzi relacji
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('graph')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Eksploruj graf proweniencji <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Agent Executive Summary Widget (Optimization Journal + Team Skill Matrix Insights) */}
      {execSummary && (
        <section
          aria-label="Podsumowanie Wykonawcze Agentów"
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                <span className="uppercase tracking-wider font-semibold text-blue-600 dark:text-blue-400">
                  Agent Executive Summary
                </span>
                <span aria-hidden="true">·</span>
                <span>Agregacja z Dziennika Optymalizacji i Macierzy Kompetencji</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  Gotowość zespołu: {execSummary.teamSummary.teamReadinessScorePct}%
                </span>
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Podsumowanie Wykonawcze Agentów: Top 3 Zwycięstwa Efektywnościowe i 3 Szanse Rozwoju Skilli
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Synteza potwierdzonych śladami redukcji tokenów/opóźnień oraz priorytetowych luk kompetencyjnych bieżącego zespołu agentów.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('optimization-journal')}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Otwórz Dziennik Optymalizacji →
              </button>
              <button
                type="button"
                onClick={() => onNavigate('skill-matrix')}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Macierz Kompetencji Zespołu →
              </button>
            </div>
          </div>

          {/* Executive Summary KPI Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <span className="text-[11px] text-slate-500 block">Średnia redukcja tokenów</span>
              <span className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                -{execSummary.teamSummary.avgTokenReductionPct}%
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Średnia redukcja latencji</span>
              <span className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                -{execSummary.teamSummary.avgLatencyReductionPct}%
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Wzrost skuteczności (Success Lift)</span>
              <span className="text-base font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                +{execSummary.teamSummary.avgSuccessRateLiftPct}%
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Oszczędność zespołu / 100 uruchomień</span>
              <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {execSummary.teamSummary.estimatedTeamTokensSavedPer100Runs.toLocaleString('pl-PL')} tok
              </span>
            </div>
          </div>

          {/* Two-column Executive Insight Grid: Top 3 Wins vs 3 Immediate Opportunities */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Column 1: Top 3 Efficiency Wins */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Top 3 Zwycięstwa Efektywnościowe ({execSummary.topEfficiencyWins.length})
                </h3>
                <span className="text-[11px] font-mono text-slate-500">
                  Zweryfikowane przed / po w śladach
                </span>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                {execSummary.topEfficiencyWins.map((win) => (
                  <div key={win.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            #{win.rank}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-800 dark:text-slate-200 font-semibold">
                            {win.skillSlug}
                          </span>
                          <span>({win.versionTransition})</span>
                          <span aria-hidden="true">·</span>
                          <span>{win.evidenceTraceCount} śladów dowodowych</span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {win.title}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {win.summary}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono tabular-nums">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          Tokeny: -{win.tokenSavingsPct}% (-{win.tokensSavedPerRun.toLocaleString('pl-PL')} tok/run)
                        </span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          Czas: -{win.latencyReductionPct}% (-{win.latencySavedMs} ms)
                        </span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="text-blue-600 dark:text-blue-400 font-semibold">
                          Skuteczność: +{win.successRateLiftPct}%
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onNavigate('optimization-journal')}
                        className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Dowody →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Column 2: 3 Immediate Skill Improvement Opportunities */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  3 Natychmiastowe Szanse Rozwoju Skilli ({execSummary.immediateSkillOpportunities.length})
                </h3>
                <span className="text-[11px] font-mono text-slate-500">
                  Dla bieżącego zespołu agentów
                </span>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                {execSummary.immediateSkillOpportunities.map((opp) => (
                  <div key={opp.id} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-bold uppercase ${
                            opp.priority === 'critical'
                              ? 'text-red-600 dark:text-red-400'
                              : opp.priority === 'high'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-blue-600 dark:text-blue-400'
                          }`}
                        >
                          [{opp.priority.toUpperCase()} #{opp.rank}]
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          skill: {opp.skillSlug}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          pewność: {Math.round(opp.confidenceScore * 100)}%
                        </span>
                      </div>
                      <span className="text-emerald-600 dark:text-emerald-400 tabular-nums font-semibold">
                        potencjał: -{opp.estimatedTokenSavingsPerRun.toLocaleString('pl-PL')} tok / -{opp.estimatedLatencySavingsMs} ms
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {opp.title}
                    </p>

                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      <strong className="text-slate-700 dark:text-slate-300">Obserwacja:</strong> {opp.observation}
                    </p>

                    <p className="text-xs text-slate-700 dark:text-slate-300">
                      <strong>Rekomendacja:</strong> {opp.recommendedAction}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-xs">
                        Agenci: {opp.targetAgents.join(', ')}
                      </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate('dojo', undefined, {
                              title: opp.dojoDraft.title,
                              prompt: opp.dojoDraft.prompt,
                              skillSlug: opp.dojoDraft.skillSlug,
                              allowedToolGroups: opp.dojoDraft.allowedToolGroups,
                              sourceLabel: `Executive Summary (#${opp.rank}: ${opp.skillSlug})`,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          Wdróż w Poligonie Dojo
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Main 2-column split: Recent Runs & Reflections vs Triple-Transport Connectivity + Real Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* Recent Agent Runs */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold">Ostatnie procesy Poligonu (Agent Runs)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Kliknij wiersz, aby otworzyć pełny dziennik kroków, dowody i kontrolę procesu
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('dojo')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" /> Nowe uruchomienie
              </button>
            </div>

            {data.recentRuns.length === 0 ? (
              <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                Brak zarejestrowanych uruchomień w Poligonie. Przejdź do sekcji Poligon i Zadania, aby uruchomić pierwszy scenariusz lub przetestować dowolne narzędzie MCP.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.recentRuns.map((run) => (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => onNavigate('dojo', run.id)}
                    className="w-full px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{run.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums truncate">
                        {run.id} · stan: {run.status} · kroki: {run.stepsUsed}/{run.maxSteps} · tokeny: {run.tokensUsed}
                      </p>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                      {formatRelativeSeconds(run.updatedAt)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Recent Reflections & Shared Tasks */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold">Ostatnie wnioski z refleksji (Lessons Learned)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Rozdzielona waga, pewność i status weryfikacji dowodowej
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reflections')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Wszystkie raporty
              </button>
            </div>

            {data.recentReflections.length === 0 ? (
              <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                Brak raportów refleksji. Wybierz zakończoną sesję w zakładce Refleksja i Ślady, aby wygenerować analizę.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.recentReflections.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => onNavigate('reflections', rep.id)}
                    className="w-full px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    <p className="text-sm font-medium">{rep.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      <span>Waga: {rep.severity}</span>
                      <span aria-hidden="true"> · </span>
                      <span>Pewność: {rep.confidence}</span>
                      <span aria-hidden="true"> · </span>
                      <span>Status: {rep.verificationStatus}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">Dowody: {rep.evidence.length}</span>
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right column: MCP Triple-Transport Integration & Honest Runtime Diagnostics */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <h2 className="text-sm font-semibold">Konfiguracja klientów MCP (HTTP + stdio)</h2>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('http-url', scopedHttpUrl)}
                className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedKey === 'http-url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'http-url' ? 'Skopiowano URL' : 'Kopiuj URL'}
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Dobierz profil narzędzi, aby ograniczyć narzut schematów w oknie kontekstu i zachować jedną trwałą sesję dla Bramki Zgód, dzierżaw ścieżek oraz śladów.
            </p>

            {/* Profile & Persistent Session Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Profil narzędzi MCP</span>
                <select
                  value={selectedProfileId}
                  onChange={(e) => setSelectedProfileId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  {(profilesData?.profiles ?? []).length > 0 ? (
                    profilesData!.profiles.map((prof) => (
                      <option key={prof.id} value={prof.id}>
                        {prof.name} ({prof.toolCount} narz.)
                      </option>
                    ))
                  ) : (
                    <option value="full">Pełny ({data.totalTools} narz.)</option>
                  )}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Stałe ID sesji (opcjonalne)
                </span>
                <input
                  type="text"
                  value={customSessionId}
                  onChange={(e) => setCustomSessionId(e.target.value)}
                  placeholder="np. cursor-agent-1"
                  maxLength={64}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </label>
            </div>

            {activeProfile && (
              <div className="py-2.5 border-y border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    Narzędzia: {activeProfile.toolCount} · Narzut schematu: ~{activeProfile.estimatedSchemaTokensPerTurn.toLocaleString('pl-PL')} tok/turę
                  </span>
                  <span
                    className={`font-medium ${
                      activeProfile.cursorCompatible
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {activeProfile.cursorCompatible
                      ? `Zgodny z limitem ≤${profilesData?.cursorToolLimit ?? 40} (Cursor)`
                      : `Powyżej limitu ${profilesData?.cursorToolLimit ?? 40} narzędzi`}
                  </span>
                </div>
                <p className="text-slate-500 dark:text-slate-400">
                  {activeProfile.description} Grupy: <span className="font-mono">{activeProfile.groups.join(', ')}</span>
                </p>
                {customSessionId.trim().length > 0 && !validSessionId && (
                  <p className="text-amber-700 dark:text-amber-400">
                    ID sesji musi mieć 3–64 znaki (litery, cyfry, <code className="font-mono">._:-</code> bez <code className="font-mono">..</code>).
                  </p>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  1. Zdalny Streamable HTTP (/mcp)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('http', httpConfigSnippet)}
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedKey === 'http' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'http' ? 'Skopiowano' : 'Kopiuj JSON'}
                </button>
              </div>
              <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
                {httpConfigSnippet}
              </pre>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  2. Lokalny proces CLI (stdio)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('stdio', stdioConfigSnippet)}
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {copiedKey === 'stdio' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'stdio' ? 'Skopiowano' : 'Kopiuj konfigurację'}
                </button>
              </div>
              <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto max-h-40 leading-relaxed">
                {stdioConfigSnippet}
              </pre>
            </div>
          </section>

          {/* Honest Runtime Capabilities & Daemon Probe */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                <h2 className="text-sm font-semibold">Diagnostyka narzędzi systemowych</h2>
              </div>
              <button
                type="button"
                onClick={runDiagnostics}
                disabled={diagLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${diagLoading ? 'animate-spin' : ''}`} />
                {diagLoading ? 'Sprawdzanie…' : 'Sprawdź środowisko'}
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400">
              Rzeczywista weryfikacja binarek maszyny dla <code className="font-mono">sandbox_exec</code>, <code className="font-mono">browser_open</code> oraz <code className="font-mono">app_deploy</code> (bez symulacji brakujących demonów).
            </p>

            {diagError && (
              <p className="text-xs text-red-600 dark:text-red-400">{diagError}</p>
            )}

            {diagData && (
              <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Platforma / Node</span>
                  <span className="font-mono tabular-nums">
                    {diagData.toolchain.platform.os} {diagData.toolchain.platform.arch} · {diagData.toolchain.platform.node}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Silnik Docker (app_*)</span>
                  <span className={`font-mono text-right ${diagData.docker.available ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {diagData.docker.available
                      ? `Dostępny (${diagData.docker.serverVersion ?? 'aktywny'})`
                      : `Brak połączenia z demonem (${diagData.docker.error?.slice(0, 60) ?? 'niedostępny'})`}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Przeglądarka headless</span>
                  <span className={`font-mono text-right ${diagData.toolchain.browser.available ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {diagData.toolchain.browser.available
                      ? `Gotowa (${diagData.toolchain.browser.version ?? diagData.toolchain.browser.command})`
                      : 'Niezainstalowana (użyj web_fetch dla stron statycznych)'}
                  </span>
                </div>
                <div className="pt-1">
                  <p className="text-slate-500 dark:text-slate-400 mb-1">Wykryte narzędzia CLI:</p>
                  <p className="font-mono text-slate-700 dark:text-slate-300 leading-relaxed">
                    {diagData.toolchain.tools
                      .filter((t) => t.available)
                      .map((t) => (
                        <span key={t.name} className="inline-flex items-center gap-1 mr-3">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 inline" />
                          {t.name}
                        </span>
                      ))}
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
