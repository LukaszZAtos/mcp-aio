import { __t } from '../lib/i18n'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Cpu,
  Gauge,
  GitMerge,
  Layers,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { apiRequest } from '../lib/api'
import type {
  AutonomousSwarmAnalyticsReport,
  AutonomousSwarmNegotiationStrategy,
  NavSection,
} from '../types'

interface AutonomousSwarmAnalyticsDashboardProps {
  projectId: string | null
  refreshSignal: number
  onSwarmCycleTriggered?: () => void
  onNavigate: (section: NavSection, entityId?: string) => void
}

const STRATEGY_BADGE_LABELS: Record<AutonomousSwarmNegotiationStrategy, string> = {
  capability_auction_bid: __t('aukcja-kompetencji-0vhmwj'),
  work_stealing_load_balance: 'Work-Stealing Load Balance',
  critical_path_first: 'Critical Path First',
}

export function AutonomousSwarmAnalyticsDashboard({
  projectId,
  refreshSignal,
  onSwarmCycleTriggered,
  onNavigate,
}: AutonomousSwarmAnalyticsDashboardProps) {
  const [report, setAnalytics] = useState<AutonomousSwarmAnalyticsReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [runningBenchmark, setRunningBenchmark] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scopeMode, setScopeMode] = useState<'all_projects' | 'selected_project'>('all_projects')
  const [activeTab, setActiveTab] = useState<'active_tasks' | 'strategies' | 'agents'>(
    'active_tasks',
  )
  const [strategyFilter, setStrategyFilter] = useState<
    'all' | AutonomousSwarmNegotiationStrategy
  >('all')
  const [searchQuery, setSearchQuery] = useState('')

  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(n => n + 1)
  const scope = scopeMode === 'selected_project' ? projectId : null
  const [loadedScope, setLoadedScope] = useState<typeof scope>(null)
  const analytics = loadedScope === scope ? report : null

  useEffect(() => {
    if (scopeMode === 'selected_project' && !scope) {
      setScopeMode('all_projects')
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const query = scope ? `?projectId=${encodeURIComponent(scope)}` : ''
    setLoading(true)
    setError(null)
    void apiRequest<{ analytics: AutonomousSwarmAnalyticsReport }>(
      `/api/orchestrator/autonomous-swarm/analytics${query}`, { signal },
    ).then(res => {
      if (signal.aborted) return
      setLoadedScope(scope)
      setAnalytics(res.analytics)
    }).catch(err => {
      if (!signal.aborted) setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-raportu-wu87pj'))
    }).finally(() => {
      if (!signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [scope, scopeMode, refreshSignal, revision])

  async function handleRunSwarmThroughputBenchmark() {
    if (!projectId) return
    setRunningBenchmark(true)
    setError(null)
    try {
      await apiRequest(
        `/api/orchestrator/projects/${encodeURIComponent(projectId)}/autonomous-swarm/execute`,
        {
          method: 'POST',
          body: {
            action: 'run_autonomous_cycle',
            enabled: true,
            negotiationStrategy:
              strategyFilter === 'all' ? 'capability_auction_bid' : strategyFilter,
            maxParallelJobs: 4,
            autoResolvePathLeases: true,
            autoPeerReviewQuorum: true,
          },
        },
      )
      refresh()
      onSwarmCycleTriggered?.()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : __t('nie-udalo-sie-uruchomic-cyklu-8p302d'),
      )
    } finally {
      setRunningBenchmark(false)
    }
  }

  const filteredTasks = useMemo(() => {
    const items = analytics?.activeTaskThroughputItems ?? []
    const q = searchQuery.trim().toLowerCase()
    return items.filter((item) => {
      if (strategyFilter !== 'all' && item.negotiationStrategy !== strategyFilter) {
        return false
      }
      if (!q) return true
      return (
        item.taskTitle.toLowerCase().includes(q) ||
        item.assignedAgentId.toLowerCase().includes(q) ||
        item.assignedAgentName.toLowerCase().includes(q) ||
        item.projectName.toLowerCase().includes(q) ||
        item.peerReviewerAgentId.toLowerCase().includes(q)
      )
    })
  }, [analytics, strategyFilter, searchQuery])

  const summary = analytics?.summary.totalNegotiationRoundsCount ? analytics.summary : null

  return (
    <section className="bg-surface border border-line rounded-lg overflow-hidden">
      {/* Header Bar */}
      <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3 bg-raised/70">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg border border-accent/30 bg-accent/10 text-ink flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">
                {__t('autonomous-swarm-analytics-skutecznosc-negocjacj-k7gv3s')}</h2>
              <span className="text-xs text-muted-ink">·</span>
              <span className="text-xs font-mono tabular-nums text-ok">
                {analytics?.metricSource === 'simulation' && __t('learning.sim.badge')}
              </span>
            </div>
            <p className="text-xs text-muted-ink mt-0.5">
              {__t('agregacja-wspolczynnikow-powodzenia-aukcji-zadan-r8geuz')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex max-w-full flex-wrap rounded-md border border-line bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScopeMode('all_projects')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                scopeMode === 'all_projects'
                  ? 'bg-raised text-ink'
                  : 'text-ink'
              }`}
            >
              {__t('cala-flota-misji-wqkqmu')}{analytics?.summary.activeSwarmProjectsCount ?? '—'})
            </button>
            <button
              type="button"
              disabled={!projectId}
              onClick={() => setScopeMode('selected_project')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer whitespace-nowrap shrink-0 disabled:grayscale disabled:cursor-not-allowed ${
                scopeMode === 'selected_project'
                  ? 'bg-raised text-ink'
                  : 'text-ink'
              }`}
            >
              {__t('tylko-wybrana-misja-i1krq0')}</button>
          </div>

          {projectId && (
            <button
              type="button"
              disabled={runningBenchmark || loading}
              onClick={() => void handleRunSwarmThroughputBenchmark()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                {runningBenchmark
                  ? __t('pomiar-fali-roju-wv2luh')
                  : __t('symulacja-dry-run-x7m2wp')}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={refresh}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-line hover:bg-raised cursor-pointer whitespace-nowrap shrink-0"
            title={__t('odswiez-analityke-roju-u1tyyq')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{__t('odswiez-rx68qi')}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="m-4 p-3 rounded-md border border-danger bg-danger-soft text-xs text-ink flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!summary ? (
        <p role="status" className="p-4 text-muted-ink">{loading ? __t('app.connecting') : __t('callHealth.noData')}</p>
      ) : (
      <div className="p-4 border-b border-line grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-xs font-medium text-muted-ink">
            {__t('skutecznosc-negocjacji-a2a-kb296q')}</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-ok mt-0.5">
            {summary?.negotiationSuccessRatePct ?? '—'}%
          </div>
          <div className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
            {summary?.totalNegotiationRoundsCount ?? '—'} {__t('rund-sr-j1cupq')}{' '}{summary?.avgNegotiationLatencyMs ?? '—'} ms
          </div>
        </div>

        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-xs font-medium text-muted-ink">
            {__t('przepustowosc-roju-throughput-os5f2w')}</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-accent mt-0.5">
            {summary?.swarmThroughputTasksPerMin ?? '—'} {__t('ui.tasksPerMin')}
          </div>
          <div className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
            {summary?.swarmThroughputTokensPerSec ?? '—'} tok./s · {summary?.completedSwarmTasksCount ?? '—'} {__t('ukonczone-f3hu69')}{' '}</div>
        </div>

        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-xs font-medium text-muted-ink">
            {__t('przyspieszenie-rownolegle-speedup-4c32sw')}</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-ink mt-0.5">
            {summary?.parallelSpeedupFactor ?? '—'}× {__t('ui.faster')}
          </div>
          <div className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
            {__t('vs-wykonanie-sekwencyjne-fala-pn3qvs')}{' '}{summary?.avgWaveExecutionMs ?? '—'} ms
          </div>
        </div>

        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-xs font-medium text-muted-ink">
            {__t('kworum-peer-review-zero-touch-1cn8a4')}</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-ok mt-0.5">
            {summary?.peerReviewAutoSignoffRatePct ?? '—'}%
          </div>
          <div className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
            {__t('odrzucone-self-signoff-u2erf3')}{' '}{summary?.selfSignoffViolationsBlockedCount ?? '—'}
          </div>
        </div>

        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-xs font-medium text-muted-ink">
            {__t('de-kolizja-lease-sciezek-zapisu-24a014')}</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-warn mt-0.5">
            {summary?.pathLeaseAutoDeconflictRatePct ?? '—'}%
          </div>
          <div className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
            {__t('aktywne-zadania-w-puli-vi5h7f')}{' '}{summary?.activeTasksCount ?? '—'}
          </div>
        </div>
      </div>

      )}
      {analytics && analytics.throughputTimelineSeries.length > 0 && (
        <div className="p-4 border-b border-line bg-raised/30 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-ink">
              <TrendingUp className="w-3.5 h-3.5 text-accent" />
              <span>
                {__t('telemetria-przepustowosci-fal-zad-min-v6bs07')}</span>
            </div>
            <div className="flex items-center gap-4 text-xs font-mono text-muted-ink">
              <span>{__t('niebieski-przepustowosc-zad-min-0b8svr')}</span>
              <span>{__t('zielony-skutecznosc-konsensusu-cexmjr')}</span>
            </div>
          </div>

          <div tabIndex={0} className="overflow-x-auto">
            <svg
              viewBox="0 0 880 128"
              className="w-full min-w-[640px] h-32 block rounded border border-line bg-surface"
              aria-label={__t('wykres-przepustowosci-i-skutecznosci-negocjacji-w35c96')}
            >
              {/* Horizontal reference lines */}
              <line x1="40" y1="24" x2="855" y2="24" style={{ stroke: 'var(--line)' }} strokeOpacity={0.6} strokeDasharray="3 3" />
              <line x1="40" y1="62" x2="855" y2="62" style={{ stroke: 'var(--line)' }} strokeOpacity={0.6} strokeDasharray="3 3" />
              <line x1="40" y1="100" x2="855" y2="100" style={{ stroke: 'var(--line-strong)' }} />

              {analytics.throughputTimelineSeries.slice(0, 8).map((pt, idx, arr) => {
                const slotWidth = 780 / Math.max(1, arr.length)
                const baseX = 56 + idx * slotWidth
                const barHeight = Math.round((pt.throughputTasksPerMin / Math.max(1, ...arr.map(p => p.throughputTasksPerMin))) * 72)
                const barY = 100 - barHeight
                const consensusHeight = Math.max(
                  0,
                  Math.min(72, Math.round((pt.negotiationSuccessPct / 100) * 72)),
                )
                const consensusY = 100 - consensusHeight

                return (
                  <g key={pt.roundId}>
                    {/* Throughput bar */}
                    <rect
                      x={baseX}
                      y={barY}
                      width="22"
                      height={barHeight}
                      rx="3"
                      style={{ fill: 'var(--chart-1)' }}
                      fillOpacity="0.85"
                    />
                    {/* Consensus bar */}
                    <rect
                      x={baseX + 26}
                      y={consensusY}
                      width="16"
                      height={consensusHeight}
                      rx="3"
                      style={{ fill: 'var(--chart-3)' }}
                      fillOpacity="0.85"
                    />
                    {/* Value labels */}
                    <text
                      x={baseX + 11}
                      y={Math.max(14, barY - 4)}
                      textAnchor="middle"
                      fontSize="9"
                      style={{ fill: 'var(--chart-1)' }}
                      fontFamily="monospace"
                    >
                      {pt.throughputTasksPerMin}
                    </text>
                    <text
                      x={baseX + 34}
                      y={Math.max(14, consensusY - 4)}
                      textAnchor="middle"
                      fontSize="9"
                      style={{ fill: 'var(--chart-3)' }}
                      fontFamily="monospace"
                    >
                      {pt.negotiationSuccessPct}%
                    </text>
                    {/* X-axis label */}
                    <text
                      x={baseX + 21}
                      y="116"
                      textAnchor="middle"
                      fontSize="9"
                      style={{ fill: 'var(--muted)' }}
                      fontFamily="monospace"
                    >
                      {pt.roundId.slice(0, 10)} ({pt.tasksCompleted} {__t('zad-cbu5h5')}{' '}</text>
                  </g>
                )
              })}
            </svg>
          </div>
        </div>
      )}

      {/* Navigation Tabs + Filters */}
      <div className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              {
                id: 'active_tasks' as const,
                label: __t('przepustowosc-aktywnych-zadan-0-gk67du', { 0: filteredTasks.length }),
                icon: Layers,
              },
              {
                id: 'strategies' as const,
                label: __t('porownanie-strategii-negocjacji-0-4389kr', { 0: analytics?.strategyBreakdown.length ?? 0 }),
                icon: GitMerge,
              },
              {
                id: 'agents' as const,
                label: __t('macierz-wydajnosci-agentow-w-roju-0r36os', { 0: analytics?.agentPerformanceMatrix.length ?? 0 }),
                icon: Users,
              },
            ].map((tab) => {
              const Icon = tab.icon
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-raised text-ink'
                      : 'text-ink hover:bg-raised'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>

          {activeTab === 'active_tasks' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2" />
                <input aria-label={__t('wykres-przepustowosci-i-skutecznosci-negocjacji-w35c96')}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={__t('filtruj-zadanie-agenta-lub-misje-wr8p78')}
                  className="pl-8 pr-2.5 py-1 rounded-md bg-raised border border-line text-xs w-56"
                />
              </div>

              <select
                aria-label={__t('filtruj-po-strategii-negocjacji-g2l37x')}
                value={strategyFilter}
                onChange={(e) =>
                  setStrategyFilter(
                    e.target.value as 'all' | AutonomousSwarmNegotiationStrategy,
                  )
                }
                className="px-2.5 py-1 rounded-md bg-raised border border-line text-xs font-mono"
              >
                <option value="all">{__t('wszystkie-strategie-negocjacji-qcv5i7')}</option>
                <option value="capability_auction_bid">capability_auction_bid</option>
                <option value="work_stealing_load_balance">work_stealing_load_balance</option>
                <option value="critical_path_first">critical_path_first</option>
              </select>
            </div>
          )}
        </div>

        {/* Tab 1: Active Tasks & Swarm Wave Throughput Table */}
        {activeTab === 'active_tasks' && (
          <div tabIndex={0} className="overflow-x-auto">
            {filteredTasks.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-ink">
                {__t('brak-zadan-pasujacych-do-wybranego-ljkzxy')}</div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                  <tr>
                    <th className="px-3 py-2.5">{__t('fala-misja-ct5hb8')}</th>
                    <th className="px-3 py-2.5">{__t('zadanie-i-strategia-negocjacji-nahamt')}</th>
                    <th className="px-3 py-2.5">{__t('wykonawca-recenzent-peer-rnhoq9')}</th>
                    <th className="px-3 py-2.5 text-right">{__t('konsensus-oferty-7ad28l')}</th>
                    <th className="px-3 py-2.5 text-right">{__t('czas-tokeny-ncc1br')}</th>
                    <th className="px-3 py-2.5 text-right">{__t('przyspieszenie-pvng7b')}</th>
                    <th className="px-3 py-2.5 text-right">{__t('przebieg-dojo-f119k3')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredTasks.map((task) => (
                    <tr
                      key={`${task.taskId}-${task.workstreamId}`}
                      className="hover:bg-raised/70 align-top"
                    >
                      <td className="px-3 py-2.5 font-mono tabular-nums">
                        <span className="font-semibold text-accent">
                          Wave #{task.batchWave}
                        </span>
                        <span className="block text-xs text-muted-ink truncate max-w-[150px]">
                          {task.projectName}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        <p className="font-medium text-ink line-clamp-1">
                          {task.taskTitle}
                        </p>
                        <span className="text-xs font-mono text-muted-ink">
                          {STRATEGY_BADGE_LABELS[task.negotiationStrategy]} ·{' '}
                          {task.negotiationStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <div className="font-semibold text-ink">
                          @{task.assignedAgentId}
                        </div>
                        <div className="text-xs text-ok flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          {task.peerReviewerAgentId && <span>Peer: @{task.peerReviewerAgentId}</span>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-ok">
                        {task.bidConsensusScorePct}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        <span className="text-ink">
                          {task.durationMs} ms
                        </span>
                        <span className="block text-xs text-muted-ink">
                          {task.tokensUsed} tok
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-accent">
                        {task.speedupVsSequentialRatio}×
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {task.linkedDojoRunId ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('dojo', task.linkedDojoRunId!)}
                            className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                          >
                            <span>{task.linkedDojoRunId}</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="text-muted-ink">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 2: Multi-Agent Negotiation Strategy Comparison */}
        {activeTab === 'strategies' && (
          <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                <tr>
                  <th className="px-3 py-2.5">{__t('strategia-negocjacji-wieloagentowej-3xqvok')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('rundy-ahkh6x')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('skutecznosc-negocjacji-tlct64')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('sr-konsensus-ofert-v2ck6o')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('rownolegle-joby-runde-2gmyh6')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('sr-czas-fali-muf2m4')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('przepustowosc-zad-min-qfll5q')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(analytics?.strategyBreakdown ?? []).map((st) => (
                  <tr
                    key={st.strategy}
                    className="hover:bg-raised/70"
                  >
                    <td className="px-3 py-3">
                      <div className="font-semibold text-ink">
                        {st.label}
                      </div>
                      <code className="text-xs font-mono text-muted-ink">
                        {st.strategy}
                      </code>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {st.roundsCount}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-ok">
                      {st.negotiationSuccessRatePct}%
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {st.avgConsensusScorePct}%
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {st.avgParallelJobsPerRound}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {st.avgWaveLatencyMs} ms
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-accent">
                      {st.throughputTasksPerMin} {__t('ui.tasksPerMin')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: Swarm Agent Bid Win-Rate & Peer Sign-off Performance Matrix */}
        {activeTab === 'agents' && (
          <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                <tr>
                  <th className="px-3 py-2.5">{__t('agent-w-roju-i-specjalizacja-sytdp0')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('wygrane-aukcje-oferty-eugchf')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('win-rate-aukcji-2jd32r')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('sr-wynik-oferty-fg8i2w')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('podpisane-peer-reviews-sb3gk3')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('ukonczone-joby-pvw72x')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('sr-czas-tokeny-obn9p9')}</th>
                  <th className="px-3 py-2.5 text-right">{__t('indeks-przepustowosci-tz4wjy')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(analytics?.agentPerformanceMatrix ?? []).map((ag) => (
                  <tr
                    key={ag.agentId}
                    className="hover:bg-raised/70"
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-ink">
                        {ag.agentName}
                      </div>
                      <div className="text-xs font-mono text-muted-ink">
                        @{ag.agentId} · {ag.role}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {ag.bidsWonCount} / {ag.bidsSubmittedCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-accent">
                      {ag.winRatePct}%
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {ag.avgBidScore} {__t('pkt-s37xrc')}{' '}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ok">
                      {ag.peerReviewsSignedCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {ag.parallelJobsSucceededCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      <span>{ag.avgTaskDurationMs} ms</span>
                      <span className="block text-xs text-muted-ink">
                        {ag.totalTokensProcessed} tok
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-ok">
                      {ag.throughputScorePct}/100
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
