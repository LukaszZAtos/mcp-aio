import { __t, t } from '../lib/i18n'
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
import { useViewSearch } from '../lib/view-state'
import { matchesSearch } from '../lib/view-url'
import { WorkspaceProbe } from '../components/WorkspaceProbe'
import { ClampedText } from '../components/ClampedText'
import { ListState, safeErrorMessage } from '../components/ListState'
import { RouteStates } from '../components/RouteStates'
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
  const search = useViewSearch()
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
      setDiagError(err instanceof Error ? err.message : __t('nie-udalo-sie-wykonac-diagnostyki-h330vb'))
    } finally {
      setDiagLoading(false)
    }
  }

  if (loading && !data) {
    return <RouteStates kind="loading" rows={6} />
  }

  if (error && !data) {
    return (
      <ListState
        kind="error"
        message={`${__t('nie-udalo-sie-pobrac-stanu-86ja6t')} ${safeErrorMessage(error, __t('r352.error.none'))}`}
        actionLabel={__t('ponow-probe-pobrania-e0ozba')}
        onAction={onRefresh}
      />
    )
  }

  if (!data) return null

  // `?q=` filters the lists on this screen; an empty search shows everything.
  const groups = data.toolGroups.filter((group) => matchesSearch(`${group.group} ${group.tools.join(' ')}`, search))
  const runs = data.recentRuns.filter((run) => matchesSearch(`${run.title} ${run.id} ${run.status}`, search))
  const reflections = data.recentReflections.filter((rep) =>
    matchesSearch(`${rep.title} ${rep.severity} ${rep.verificationStatus}`, search),
  )
  const searching = search.trim().length > 0
  const groupHalf = Math.ceil(groups.length / 2)
  const groupColumns = [groups.slice(0, groupHalf), groups.slice(groupHalf)]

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
    Authorization: __t('bearer-wygeneruj-token-w-zakladce-dmmjaw'),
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
                AGENT_ENV_WORKSPACE_DIR: __t('ui.pathPlaceholder'),
              },
            },
          },
        },
        null,
        2,
      )
    : data.endpoints.stdioSnippet.trim()

  return (
    <div className="flex flex-col gap-2">
      {/* The notices stay first in the document but render last: they are context,
          not data, and the first screen belongs to the KPIs and the table. */}
      <div className="order-last flex flex-wrap items-stretch gap-2">
      {data.demo && (
        <div
          data-testid="overview-demo-badge"
          className="flex min-w-[320px] flex-1 items-start gap-2 rounded-lg border border-accent bg-accent-soft/80 px-2.5 py-1.5"
        >
          <div className="flex items-start gap-2">
            <FlaskConical className="w-4 h-4 text-accent shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="line-clamp-1 text-body font-semibold">{__t('dane-demo-nie-twoja-historia-d13445')}</p>
              <p className="line-clamp-1 text-micro text-ink">
                {__t('ta-instancja-pracuje-na-przykladach-tyfets')}{' '}<span className="font-mono">_seed_</span>{__t('wylacz-qqemgy')}{' '}
                <span className="font-mono">AGENT_ENV_DEMO</span> {__t('i-uruchom-konsole-na-swiezym-zv4szf')}{' '}
                <span className="font-mono">AGENT_ENV_HOME</span>{__t('aby-zaczac-od-pustego-stanu-8n4wr2')}{' '}</p>
            </div>
          </div>
        </div>
      )}

      {/* Pending approvals or missing Gemini key operational callouts */}
      {data.counts.pendingApprovals > 0 && (
        <div data-card="callout" className="flex min-w-[280px] flex-1 items-center gap-2 rounded-lg border border-warn bg-warn-soft/80 px-2.5 py-1.5">
          <ShieldAlert className="w-4 h-4 text-warn shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-body font-semibold text-ink">
              {__t('oczekujace-wnioski-w-bramce-zgod-xxu6fo')}{' '}<span className="font-mono tabular-nums">{data.counts.pendingApprovals}</span>
            </p>
            <p className="line-clamp-1 text-micro text-ink">
              {__t('operacje-wysokiego-ryzyka-zostaly-wstrzymane-n7nr6d')}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="ml-auto shrink-0 cursor-pointer whitespace-nowrap rounded-md bg-warn px-2 py-0.5 text-micro font-medium text-on-accent hover:bg-warn"
          >
            {__t('przejrzyj-wnioski-j9gvtx')}</button>
        </div>
      )}

      {!(data.aiConfigured ?? data.geminiConfigured) && (
        <div className="flex min-w-[280px] flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-warn" aria-hidden="true" />
          <div className="min-w-0">
            <p className="line-clamp-1 text-body font-semibold">{__t('runner-ai-nie-ma-jeszcze-1cyokl')}</p>
            <p className="line-clamp-1 text-micro text-ink">
              {__t('wszystkie-h9h1as')}{' '}{data.totalTools} {__t('narzedzia-mcp-wersjonowanie-skilli-graf-qzdvwh')}{' '}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inference')}
            className="ml-auto shrink-0 cursor-pointer whitespace-nowrap rounded-md bg-accent px-2 py-0.5 text-micro font-medium text-on-accent hover:bg-accent"
          >
            {__t('skonfiguruj-dostawcow-ai-p9hdp1')}</button>
        </div>
      )}
      </div>

      {/* Analytical KPI Strip — each answers a concrete operational question.
          One band with the summary below it: four numbers and four lines fit
          above the fold, so the panels start on the first screen. */}
      {/* One compact band: the four KPIs and the summary share one row, so the
          table and the panels below start on the first screen. */}
      <div className="grid grid-cols-1 items-start gap-1 lg:grid-cols-12">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:col-span-8">
        <div data-card="metric" className="rounded-lg border border-line bg-surface px-3 py-1.5">
          <p className="text-micro text-muted-ink">{__t('zarejestrowane-narzedzia-mcp-yhfsq5')}</p>
                            <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
            <span className="text-xl font-bold font-mono tabular-nums">{data.totalTools}</span>
            <span className="text-xs text-muted-ink font-mono tabular-nums">
              {data.toolGroups.length} {__t('grup-fzzp0h')}{' '}</span>
          </div>
          {data.activeInferenceProvider ? (
            <button
              type="button"
              onClick={() => onNavigate('inference')}
              className="mt-0.5 inline-flex max-w-full cursor-pointer items-center gap-1 truncate text-micro text-accent hover:underline"
              title={__t('aktywny-model-ai-0-1-hjbfif', { 0: data.activeInferenceProvider.name, 1: data.activeInferenceProvider.defaultModel })}
            >
              AI: {data.activeInferenceProvider.name} · {data.activeInferenceProvider.defaultModel}
            </button>
          ) : (
            <p className="text-micro text-muted-ink mt-0.5">
              {__t('wspolny-rejestr-dla-stdio-mcp-abzvu9')}</p>
          )}
        </div>

        <div data-card="metric" className="rounded-lg border border-line bg-surface px-3 py-1.5">
          <p className="text-micro text-muted-ink">{__t('biblioteka-skilli-i-skutecznosc-evali-ouffyn')}</p>
                            <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
            <span className="text-xl font-bold font-mono tabular-nums">{data.counts.skills}</span>
            <span className="text-xs font-mono tabular-nums text-ink">
              {data.counts.evalPassRate !== null ? __t('0-zaliczonych-c564ee', { 0: data.counts.evalPassRate }) : __t('0-zestawow-c9j5cz', { 0: data.counts.evalSuites })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('skills')}
            className="mt-0.5 inline-flex cursor-pointer items-center gap-1 text-micro font-medium text-accent hover:underline"
          >
            {__t('porownaj-wersje-i-benchmarki-mjk5x4')}{' '}<ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div data-card="metric" className="rounded-lg border border-line bg-surface px-3 py-1.5">
          <p className="text-micro text-muted-ink">{__t('slady-sesji-i-bledy-wykonania-lctx1j')}</p>
                            <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
            <span className="text-xl font-bold font-mono tabular-nums">{data.counts.traces.events}</span>
            <span className={`text-xs font-mono tabular-nums ${data.counts.traces.errors > 0 ? 'text-danger' : 'text-ok'}`}>
              {data.counts.traces.errors} {__t('bledow-kl4pu3')}{' '}{data.counts.reflections} {__t('refleksji-l0e6p2')}{' '}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reflections')}
            className="mt-0.5 inline-flex cursor-pointer items-center gap-1 text-micro font-medium text-accent hover:underline"
          >
            {__t('analizuj-slady-i-post-mortem-ybouis')}{' '}<ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div data-card="metric" className="rounded-lg border border-line bg-surface px-3 py-1.5">
          <p className="text-micro text-muted-ink">{__t('graf-wiedzy-i-pamiec-trwala-79m91u')}</p>
                            <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
            <span className="text-xl font-bold font-mono tabular-nums">{data.counts.memories}</span>
            <span className="text-xs text-muted-ink font-mono tabular-nums">
              {data.counts.graphEdges} {__t('krawedzi-relacji-viptr2')}{' '}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('graph')}
            className="mt-0.5 inline-flex cursor-pointer items-center gap-1 text-micro font-medium text-accent hover:underline"
          >
            {__t('eksploruj-graf-proweniencji-e9dxlt')}{' '}<ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Agent Executive Summary Widget (Optimization Journal + Team Skill Matrix Insights) */}
      {execSummary && (
        <section
          aria-label={__t('podsumowanie-wykonawcze-agentow-y3vbb7')}
          data-card="summary"
          className="space-y-0.5 rounded-lg border border-line bg-surface px-2.5 py-1 lg:col-span-4"
        >
          {/* One compact strip: the title, the readiness and the two actions on
              one line; the four team numbers on the next. */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h2 className="min-w-0 text-pretty text-body font-semibold text-ink">
                {__t('podsumowanie-wykonawcze-agentow-top-3-pdcba5')}</h2>
              <span className="shrink-0 whitespace-nowrap text-micro text-muted-ink">
                {__t('gotowosc-zespolu-ajn9b6')}{' '}{execSummary.teamSummary.teamReadinessScorePct}%
              </span>
            </div>

          </div>

          {/* Executive Summary KPI Bar */}
          <div className="grid grid-cols-1 gap-x-3 gap-y-0.5 rounded-md border border-line bg-raised px-2 py-0.5 text-micro leading-[14px] sm:grid-cols-2">
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span title={__t('srednia-redukcja-tokenow-3lkady')} className="min-w-0 text-micro text-muted-ink">{__t('srednia-redukcja-tokenow-3lkady')}</span>
              <span className="shrink-0 text-micro font-bold font-mono tabular-nums text-ok">
                -{execSummary.teamSummary.avgTokenReductionPct}%
              </span>
            </div>
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span title={__t('srednia-redukcja-latencji-ozt6n5')} className="min-w-0 text-micro text-muted-ink">{__t('srednia-redukcja-latencji-ozt6n5')}</span>
              <span className="shrink-0 text-micro font-bold font-mono tabular-nums text-ok">
                -{execSummary.teamSummary.avgLatencyReductionPct}%
              </span>
            </div>
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span title={__t('wzrost-skutecznosci-success-lift-44qg9s')} className="min-w-0 text-micro text-muted-ink">{__t('wzrost-skutecznosci-success-lift-44qg9s')}</span>
              <span className="shrink-0 text-micro font-bold font-mono tabular-nums text-accent">
                +{execSummary.teamSummary.avgSuccessRateLiftPct}%
              </span>
            </div>
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span title={__t('oszczednosc-zespolu-100-uruchomien-wc1dpz')} className="min-w-0 text-micro text-muted-ink">{__t('oszczednosc-zespolu-100-uruchomien-wc1dpz')}</span>
              <span className="shrink-0 text-micro font-bold font-mono tabular-nums text-ink">
                {execSummary.teamSummary.estimatedTeamTokensSavedPer100Runs.toLocaleString('pl-PL')} tok
              </span>
            </div>
          </div>

          {/* The detail stays one click away: collapsed, it costs one line, so
              the panels below start on the first screen. */}
          <details className="rounded-md border border-line">
            <summary className="cursor-pointer text-micro text-accent">
              {__t('summary.details')}
            </summary>
            <div className="space-y-1.5 px-2.5 pt-1.5">
              <p className="text-body text-ink">
                {__t('synteza-potwierdzonych-sladami-redukcji-tokenow-gt4885')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-micro text-muted-ink">
                  {__t('agregacja-z-dziennika-optymalizacji-i-aowdc1')}</span>
                <button
                  type="button"
                  onClick={() => onNavigate('optimization-journal')}
                  className="cursor-pointer rounded-md border border-line px-2 py-0.5 text-micro font-medium hover:bg-raised"
                >
                  {__t('otworz-dziennik-optymalizacji-x6fotm')}</button>
                <button
                  type="button"
                  onClick={() => onNavigate('skill-matrix')}
                  className="cursor-pointer rounded-md border border-line px-2 py-0.5 text-micro font-medium hover:bg-raised"
                >
                  {__t('macierz-kompetencji-zespolu-c3i609')}</button>
              </div>
            </div>
          {/* Two-column Executive Insight Grid: Top 3 Wins vs 3 Immediate Opportunities */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start p-2.5">
            {/* Column 1: Top 3 Efficiency Wins */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ok">
                  {__t('top-3-zwyciestwa-efektywnosciowe-2wxjr1')}{execSummary.topEfficiencyWins.length})
                </h3>
                <span className="text-xs font-mono text-muted-ink">
                  {__t('zweryfikowane-przed-po-w-sladach-j43gwk')}</span>
              </div>

              <div className="divide-y divide-line border border-line rounded-md">
                {execSummary.topEfficiencyWins.map((win) => (
                  <div key={win.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-muted-ink">
                          <span className="font-bold text-ok">
                            #{win.rank}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-ink font-semibold">
                            {win.skillSlug}
                          </span>
                          <span>({win.versionTransition})</span>
                          <span aria-hidden="true">·</span>
                          <span>{win.evidenceTraceCount} {__t('sladow-dowodowych-1zoa12')}</span>
                        </div>
                        <p className="text-sm font-semibold text-ink">
                          {win.title}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-ink">
                      {win.summary}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-mono tabular-nums">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-ok font-semibold">
                          {__t('tokeny-122hca')}{win.tokenSavingsPct}% (-{win.tokensSavedPerRun.toLocaleString('pl-PL')} tok/run)
                        </span>
                        <span aria-hidden="true" className="text-muted-ink">·</span>
                        <span className="text-ok font-semibold">
                          {__t('czas-3prpf1')}{win.latencyReductionPct}% (-{win.latencySavedMs} ms)
                        </span>
                        <span aria-hidden="true" className="text-muted-ink">·</span>
                        <span className="text-accent font-semibold">
                          {__t('skutecznosc-39klyw')}{win.successRateLiftPct}%
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onNavigate('optimization-journal')}
                        className="text-accent hover:underline cursor-pointer"
                      >
                        {__t('dowody-w94d2b')}</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Column 2: 3 Immediate Skill Improvement Opportunities */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-warn">
                  {__t('3-natychmiastowe-szanse-rozwoju-skilli-jkt0zm')}{execSummary.immediateSkillOpportunities.length})
                </h3>
                <span className="text-xs font-mono text-muted-ink">
                  {__t('dla-biezacego-zespolu-agentow-x1smd4')}</span>
              </div>

              <div className="divide-y divide-line border border-line rounded-md">
                {execSummary.immediateSkillOpportunities.map((opp) => (
                  <div key={opp.id} data-card="opportunity" className="space-y-2 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-bold uppercase ${
                            opp.priority === 'critical'
                              ? 'text-danger'
                              : opp.priority === 'high'
                                ? 'text-warn'
                                : 'text-accent'
                          }`}
                        >
                          [{opp.priority.toUpperCase()} #{opp.rank}]
                        </span>
                        <span className="font-semibold text-ink">
                          skill: {opp.skillSlug}
                        </span>
                        <span aria-hidden="true" className="text-muted-ink">·</span>
                        <span className="text-muted-ink">
                          {__t('pewnosc-etpwp4')}{' '}{Math.round(opp.confidenceScore * 100)}%
                        </span>
                      </div>
                      <span className="text-ok tabular-nums font-semibold">
                        {__t('potencjal-jdf642')}{opp.estimatedTokenSavingsPerRun.toLocaleString('pl-PL')} tok / -{opp.estimatedLatencySavingsMs} ms
                      </span>
                    </div>

                    {/* A card title is 16px and never more than two lines. */}
                    <p className="line-clamp-2 text-h2 font-medium text-ink">
                      {opp.title}
                    </p>

                    <p className="text-body text-ink">
                      <strong className="text-ink">{__t('obserwacja-y0kfi8')}</strong>{' '}
                      <ClampedText lines={3}>{opp.observation}</ClampedText>
                    </p>

                    <p className="text-body text-ink">
                      <strong>{__t('rekomendacja-89hpn3')}</strong>{' '}
                      <ClampedText lines={3}>{opp.recommendedAction}</ClampedText>
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs font-mono text-muted-ink truncate max-w-xs">
                        {__t('agenci-6pf5i0')}{' '}{opp.targetAgents.join(', ')}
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
                              sourceLabel: __t('executive-summary-0-1-9u53fw', { 0: opp.rank, 1: opp.skillSlug }),
                            })
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-sm bg-accent px-2 text-label font-medium text-on-accent hover:bg-accent cursor-pointer"
                        >
                          <Play className="h-3 w-3" />
                          {__t('wdroz-w-poligonie-dojo-ag7ouk')}{' '}</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          </details>
        </section>
      )}
      </div>

      {/* Main 2-column split: Recent Runs & Reflections vs Triple-Transport Connectivity + Real Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-3">
          {/* MCP tools by group: the one table on the first screen. It shows
              every group the server exposes, and as many rows as the screen
              holds, so an operator sees the whole registry at a glance. */}
          <section data-card="panel" className="overflow-hidden rounded-lg border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-3 py-1">
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="shrink-0 whitespace-nowrap text-h2 font-semibold">{t('tools.groups.title')}</h2>
                <p className="min-w-0 basis-full text-micro text-muted-ink sm:flex-1 sm:basis-auto sm:truncate" title={`${groups.length} ${__t('grup-fzzp0h')} · ${data.totalTools} ${__t('narzedzia-mcp-wersjonowanie-skilli-graf-qzdvwh')}`}>
                  {groups.length} {__t('grup-fzzp0h')}{' '}· {data.totalTools} {__t('narzedzia-mcp-wersjonowanie-skilli-graf-qzdvwh')}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('mcp-catalog')}
                className="shrink-0 rounded-md border border-line px-2.5 py-1 text-xs font-medium hover:bg-raised cursor-pointer"
              >
                {t('tools.groups.open')}
              </button>
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2 xl:divide-x xl:divide-line">
              {groupColumns.map((column, index) => (
                <div key={index} tabIndex={0} className="overflow-x-auto">
                  {column.length > 0 && (
                    <table className="w-full min-w-[22rem] table-fixed border-collapse text-left">
                      {index === 0 && <caption className="sr-only">{t('tools.groups.caption')}</caption>}
                      <thead>
                        <tr className="border-b border-line bg-raised text-muted-ink">
                          <th scope="col" className="w-36 px-2 font-mono font-medium">{t('tools.groups.column.group')}</th>
                          <th scope="col" className="w-14 px-2 text-right font-mono font-medium">{t('tools.groups.column.count')}</th>
                          <th scope="col" className="px-2 font-mono font-medium">{t('tools.groups.column.tools')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-mono tabular-nums">
                        {column.map((group) => (
                          <tr key={group.group} className="hover:bg-raised">
                            <th scope="row" className="whitespace-nowrap px-2 font-normal text-ink">{group.group}</th>
                            <td className="px-2 text-right">{group.tools.length}</td>
                            <td className="truncate px-2 text-muted-ink" title={group.tools.join(', ')}>{group.tools.slice(0, 6).join(', ')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </div>
            {groups.length === 0 && (
              <div className="p-3">
                <ListState
                  kind="empty"
                  message={__t('search.lists.empty')}
                  actionLabel={__t('r352.action.refresh')}
                  onAction={onRefresh}
                />
              </div>
            )}
          </section>
        </div>

        {/* Right column: Recent runs and reflections, MCP clients, and diagnostics */}
        <div className="lg:col-span-4 space-y-3">
          <section data-card="panel" className="bg-surface border border-line rounded-lg">
            <div className="px-3 py-2 border-b border-line flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">{__t('ostatnie-procesy-poligonu-agent-runs-3z4s9c')}</h2>
                <p className="text-xs text-muted-ink">
                  {__t('kliknij-wiersz-aby-otworzyc-pelny-jw1p3v')}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('dojo')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" /> {__t('nowe-uruchomienie-di4s7n')}{' '}</button>
            </div>

            {runs.length === 0 ? (
              <div className="p-4">
                <ListState
                  kind="empty"
                  message={searching ? __t('search.lists.empty') : __t('brak-zarejestrowanych-uruchomien-w-poligonie-4exgyx')}
                  actionLabel={__t('r352.action.refresh')}
                  onAction={onRefresh}
                />
              </div>
            ) : (
              <div className="divide-y divide-line">
                {runs.map((run) => (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => onNavigate('dojo', run.id)}
                    className="flex min-h-8 w-full items-center justify-between gap-4 px-3 py-1.5 text-left hover:bg-raised transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium break-words">{run.title}</p>
                      <p className="text-xs text-muted-ink mt-0.5 font-mono tabular-nums break-words">
                        {run.id} {__t('stan-6i4084')}{' '}{run.status} {__t('kroki-9f6xje')}{' '}{run.stepsUsed}/{run.maxSteps} {__t('tokeny-lhhcy8')}{' '}{run.tokensUsed}
                      </p>
                    </div>
                    <span className="text-xs text-muted-ink font-mono tabular-nums whitespace-nowrap shrink-0">
                      {formatRelativeSeconds(run.updatedAt)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Recent Reflections & Shared Tasks */}
          <section data-card="panel" className="bg-surface border border-line rounded-lg">
            <div className="px-3 py-2 border-b border-line flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1 basis-60">
                <h2 className="text-sm font-semibold">{__t('ostatnie-wnioski-z-refleksji-lessons-lc1epw')}</h2>
                <p className="text-xs text-muted-ink">
                  {__t('rozdzielona-waga-pewnosc-i-status-f2it6w')}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reflections')}
                className="text-xs font-medium text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {__t('wszystkie-raporty-ag4p0x')}</button>
            </div>

            {reflections.length === 0 ? (
              <div className="p-4">
                <ListState
                  kind="empty"
                  message={searching ? __t('search.lists.empty') : __t('brak-raportow-refleksji-wybierz-zakonczona-8skfe3')}
                  actionLabel={__t('r352.action.refresh')}
                  onAction={onRefresh}
                />
              </div>
            ) : (
              <div className="divide-y divide-line">
                {reflections.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => onNavigate('reflections', rep.id)}
                    className="flex min-h-8 w-full flex-col items-start gap-0.5 px-3 py-1.5 text-left hover:bg-raised transition-colors cursor-pointer"
                  >
                    <p className="text-sm font-medium break-words">{rep.title}</p>
                    <p className="text-xs text-muted-ink">
                      <span>{__t('waga-qs5nkt')}{' '}{rep.severity}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{__t('pewnosc-qht3s8')}{' '}{rep.confidence}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{__t('status-k6dje7')}{' '}{rep.verificationStatus}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">{__t('dowody-b7ctgx')}{' '}{rep.evidence.length}</span>
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section data-card="panel" className="bg-surface border border-line rounded-lg p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-accent shrink-0" />
                <h2 className="text-sm font-semibold">{__t('konfiguracja-klientow-mcp-http-stdio-mtbfnh')}</h2>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('http-url', scopedHttpUrl)}
                className="inline-flex items-center gap-1 text-xs text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedKey === 'http-url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'http-url' ? __t('skopiowano-url-ngs6yi') : __t('kopiuj-url-rwk2gq')}
              </button>
            </div>
            <p className="text-xs text-ink">
              {__t('dobierz-profil-narzedzi-aby-ograniczyc-as1z33')}</p>

            {/* Profile & Persistent Session Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink">{__t('profil-narzedzi-mcp-fddbd8')}</span>
                <select aria-label={__t('podsumowanie-wykonawcze-agentow-y3vbb7')}
                  value={selectedProfileId}
                  onChange={(e) => setSelectedProfileId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  {(profilesData?.profiles ?? []).length > 0 ? (
                    profilesData!.profiles.map((prof) => (
                      <option key={prof.id} value={prof.id}>
                        {prof.name} ({__t('r130.mcpToolCount', { count: prof.toolCount })})
                      </option>
                    ))
                  ) : (
                    <option value="full">{__t('pelny-8mx72d')}{__t('r130.mcpToolCount', { count: data.totalTools })})</option>
                  )}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink">
                  {__t('stale-id-sesji-opcjonalne-2xhjtd')}</span>
                <input
                  type="text"
                  value={customSessionId}
                  onChange={(e) => setCustomSessionId(e.target.value)}
                  placeholder={__t('r130.example', { example: 'cursor-agent-1' })}
                  maxLength={64}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line text-ink focus:outline-none focus:ring-1 focus:ring-accent"
                />
              </label>
            </div>

            {activeProfile && (
              <div className="py-2.5 border-y border-line space-y-1 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono tabular-nums text-ink">
                    {__t('narzedzia-b1huiz')}{' '}{activeProfile.toolCount} {__t('narzut-schematu-ktzalm')}{activeProfile.estimatedSchemaTokensPerTurn.toLocaleString('pl-PL')} {__t('tok-ture-8cocg8')}{' '}</span>
                  <span
                    className={`font-medium ${
                      activeProfile.cursorCompatible
                        ? 'text-ok'
                        : 'text-warn'
                    }`}
                  >
                    {activeProfile.cursorCompatible
                      ? __t('zgodny-z-limitem-0-cursor-5yqoeg', { 0: profilesData?.cursorToolLimit ?? 40 })
                      : __t('powyzej-limitu-0-narzedzi-g0ya3u', { 0: profilesData?.cursorToolLimit ?? 40 })}
                  </span>
                </div>
                <p className="text-muted-ink">
                  {activeProfile.description} {__t('grupy-amv7rq')}{' '}<span className="font-mono">{activeProfile.groups.join(', ')}</span>
                </p>
                {customSessionId.trim().length > 0 && !validSessionId && (
                  <p className="text-warn">
                    {__t('id-sesji-musi-miec-3-ire0cn')}{' '}<code className="font-mono">._:-</code> {__t('bez-shnkpa')}{' '}<code className="font-mono">..</code>).
                  </p>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-ink">
                  {__t('1-zdalny-streamable-http-mcp-iw8ucq')}</span>
                <button
                  type="button"
                  onClick={() => handleCopy('http', httpConfigSnippet)}
                  className="inline-flex items-center gap-1 text-xs text-accent hover:underline cursor-pointer"
                >
                  {copiedKey === 'http' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'http' ? __t('skopiowano-qkqmur') : __t('kopiuj-json-okmdzr')}
                </button>
              </div>
              <pre tabIndex={0} className="p-2 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto leading-snug">
                {httpConfigSnippet}
              </pre>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-ink">
                  {__t('2-lokalny-proces-cli-stdio-0pqqlz')}</span>
                <button
                  type="button"
                  onClick={() => handleCopy('stdio', stdioConfigSnippet)}
                  className="inline-flex items-center gap-1 text-xs text-accent hover:underline cursor-pointer"
                >
                  {copiedKey === 'stdio' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'stdio' ? __t('skopiowano-qkqmur') : __t('kopiuj-konfiguracje-gqmmcl')}
                </button>
              </div>
              <pre tabIndex={0} className="p-2 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto max-h-28 leading-snug">
                {stdioConfigSnippet}
              </pre>
            </div>
          </section>

          <WorkspaceProbe />

          {/* Honest Runtime Capabilities & Daemon Probe */}
          <section data-card="panel" className="bg-surface border border-line rounded-lg p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-ink shrink-0" />
                <h2 className="text-sm font-semibold">{__t('diagnostyka-narzedzi-systemowych-m9yytr')}</h2>
              </div>
              <button
                type="button"
                onClick={runDiagnostics}
                disabled={diagLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${diagLoading ? 'animate-spin' : ''}`} />
                {diagLoading ? __t('r130.checking') : __t('sprawdz-srodowisko-tsw2v4')}
              </button>
            </div>

            <p className="text-xs text-ink">
              {__t('rzeczywista-weryfikacja-binarek-maszyny-dla-v56sho')}{' '}<code className="font-mono">sandbox_exec</code>, <code className="font-mono">browser_open</code> {__t('oraz-u2s4pr')}{' '}<code className="font-mono">app_deploy</code> {__t('bez-symulacji-brakujacych-demonow-ui7my0')}{' '}</p>

            {diagError && (
              <p className="text-xs text-danger">{diagError}</p>
            )}

            {diagData && (
              <div className="space-y-2.5 pt-2 border-t border-line text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-ink">{__t('platforma-node-1bms80')}</span>
                  <span className="font-mono tabular-nums">
                    {diagData.toolchain.platform.os} {diagData.toolchain.platform.arch} · {diagData.toolchain.platform.node}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-muted-ink shrink-0">{__t('silnik-docker-app-akeh3s')}</span>
                  <span className={`font-mono text-right ${diagData.docker.available ? 'text-ok' : 'text-warn'}`}>
                    {diagData.docker.available
                      ? __t('dostepny-0-1wn82u', { 0: diagData.docker.serverVersion ?? __t('aktywny-tu7p0i') })
                      : __t('brak-polaczenia-z-demonem-0-frutd9', { 0: diagData.docker.error?.slice(0, 60) ?? 'unavailable' })}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-muted-ink shrink-0">{__t('przegladarka-headless-3s02f2')}</span>
                  <span className={`font-mono text-right ${diagData.toolchain.browser.available ? 'text-ok' : 'text-warn'}`}>
                    {diagData.toolchain.browser.available
                      ? __t('gotowa-0-ncsevv', { 0: diagData.toolchain.browser.version ?? diagData.toolchain.browser.command })
                      : __t('niezainstalowana-uzyj-web-fetch-dla-xkxhlo')}
                  </span>
                </div>
                <div className="pt-1">
                  <p className="text-muted-ink mb-1">{__t('wykryte-narzedzia-cli-hhviy8')}</p>
                  <p className="font-mono text-ink leading-relaxed">
                    {diagData.toolchain.tools
                      .filter((t) => t.available)
                      .map((t) => (
                        <span key={t.name} className="inline-flex items-center gap-1 mr-3">
                          <CheckCircle2 className="w-3 h-3 text-ok inline" />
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
