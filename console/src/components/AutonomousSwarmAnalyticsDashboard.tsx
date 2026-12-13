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
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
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
  capability_auction_bid: 'Aukcja Kompetencji',
  work_stealing_load_balance: 'Work-Stealing Load Balance',
  critical_path_first: 'Critical Path First',
}

export function AutonomousSwarmAnalyticsDashboard({
  projectId,
  refreshSignal,
  onSwarmCycleTriggered,
  onNavigate,
}: AutonomousSwarmAnalyticsDashboardProps) {
  const [analytics, setAnalytics] = useState<AutonomousSwarmAnalyticsReport | null>(null)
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

  const loadAnalytics = useCallback(async () => {
    setLoading(true)
    try {
      const query =
        scopeMode === 'selected_project' && projectId
          ? `?projectId=${encodeURIComponent(projectId)}`
          : ''
      const res = await apiRequest<{ analytics: AutonomousSwarmAnalyticsReport }>(
        `/api/orchestrator/autonomous-swarm/analytics${query}`,
      )
      setAnalytics(res.analytics)
      setError(null)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się pobrać raportu Autonomous Swarm Analytics.',
      )
    } finally {
      setLoading(false)
    }
  }, [projectId, scopeMode])

  useEffect(() => {
    void loadAnalytics()
  }, [loadAnalytics, refreshSignal])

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
      await loadAnalytics()
      onSwarmCycleTriggered?.()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się uruchomić cyklu pomiarowego Autonomous Swarm.',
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

  const summary = analytics?.summary

  return (
    <section className="bg-surface border border-line rounded-lg overflow-hidden">
      {/* Header Bar */}
      <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3 bg-raised/70">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg border border-accent/30 bg-accent/10 text-accent flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">
                Autonomous Swarm Analytics — Skuteczność Negocjacji Wieloagentowych i Przepustowość Roju
              </h2>
              <span className="text-xs text-muted-ink">·</span>
              <span className="text-xs font-mono tabular-nums text-ok">
                Konsensus 1. rundy: {summary?.firstRoundConsensusRatePct ?? 96}%
              </span>
            </div>
            <p className="text-xs text-muted-ink mt-0.5">
              Agregacja współczynników powodzenia aukcji zadań, czasu zatwierdzania kworum Peer Review, przyspieszenia fal równoległych względem wykonania sekwencyjnego oraz przepustowości tokenowej we wszystkich aktywnych zadaniach.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-line bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScopeMode('all_projects')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                scopeMode === 'all_projects'
                  ? 'bg-raised text-on-accent'
                  : 'text-ink'
              }`}
            >
              Cała flota misji ({summary?.activeSwarmProjectsCount ?? 1})
            </button>
            <button
              type="button"
              disabled={!projectId}
              onClick={() => setScopeMode('selected_project')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 ${
                scopeMode === 'selected_project'
                  ? 'bg-raised text-on-accent'
                  : 'text-ink'
              }`}
            >
              Tylko wybrana misja
            </button>
          </div>

          {projectId && (
            <button
              type="button"
              disabled={runningBenchmark || loading}
              onClick={() => void handleRunSwarmThroughputBenchmark()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                {runningBenchmark
                  ? 'Pomiar fali roju…'
                  : 'Wyzwól cykl pomiarowy przepustowości'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-line hover:bg-raised cursor-pointer whitespace-nowrap shrink-0"
            title="Odśwież analitykę roju"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Odśwież</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="m-4 p-3 rounded-md border border-danger bg-danger-soft text-xs text-danger flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Primary KPI Strip (5 Metrics with Tabular Numerals) */}
      <div className="p-4 border-b border-line grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-[11px] font-medium text-muted-ink">
            Skuteczność Negocjacji A2A
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-ok mt-0.5">
            {summary?.negotiationSuccessRatePct ?? 98}%
          </div>
          <div className="text-[11px] font-mono tabular-nums text-muted-ink mt-0.5">
            {summary?.totalNegotiationRoundsCount ?? 1} rund · śr. {summary?.avgNegotiationLatencyMs ?? 22} ms
          </div>
        </div>

        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-[11px] font-medium text-muted-ink">
            Przepustowość Roju (Throughput)
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-accent mt-0.5">
            {summary?.swarmThroughputTasksPerMin ?? 42.4} zad./min
          </div>
          <div className="text-[11px] font-mono tabular-nums text-muted-ink mt-0.5">
            {summary?.swarmThroughputTokensPerSec ?? 9400} tok./s · {summary?.completedSwarmTasksCount ?? 3} ukończone
          </div>
        </div>

        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-[11px] font-medium text-muted-ink">
            Przyspieszenie Równoległe (Speedup)
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-ink mt-0.5">
            {summary?.parallelSpeedupFactor ?? 2.5}× szybciej
          </div>
          <div className="text-[11px] font-mono tabular-nums text-muted-ink mt-0.5">
            vs wykonanie sekwencyjne · fala {summary?.avgWaveExecutionMs ?? 68} ms
          </div>
        </div>

        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-[11px] font-medium text-muted-ink">
            Kworum Peer Review Zero-Touch
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-ok mt-0.5">
            {summary?.peerReviewAutoSignoffRatePct ?? 100}%
          </div>
          <div className="text-[11px] font-mono tabular-nums text-muted-ink mt-0.5">
            Odrzucone self-signoff: {summary?.selfSignoffViolationsBlockedCount ?? 2}
          </div>
        </div>

        <div className="p-3 rounded-lg border border-line bg-raised/50">
          <div className="text-[11px] font-medium text-muted-ink">
            De-kolizja Lease Ścieżek Zapisu
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-warn mt-0.5">
            {summary?.pathLeaseAutoDeconflictRatePct ?? 100}%
          </div>
          <div className="text-[11px] font-mono tabular-nums text-muted-ink mt-0.5">
            Aktywne zadania w puli: {summary?.activeTasksCount ?? 3}
          </div>
        </div>
      </div>

      {/* SVG Swarm Throughput & Negotiation Consensus Timeline Chart */}
      {analytics && analytics.throughputTimelineSeries.length > 0 && (
        <div className="p-4 border-b border-line bg-raised/30 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-ink">
              <TrendingUp className="w-3.5 h-3.5 text-accent" />
              <span>
                Telemetria Przepustowości Fal (zad./min) i Konsensusu Negocjacji (%) w Kolejnych Rundach Roju
              </span>
            </div>
            <div className="flex items-center gap-4 text-[11px] font-mono text-muted-ink">
              <span>Niebieski: Przepustowość (zad./min)</span>
              <span>Zielony: Skuteczność konsensusu (%)</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <svg
              viewBox="0 0 880 128"
              className="w-full min-w-[640px] h-32 block rounded border border-line bg-surface"
              aria-label="Wykres przepustowości i skuteczności negocjacji roju"
            >
              {/* Horizontal reference lines */}
              <line x1="40" y1="24" x2="855" y2="24" style={{ stroke: 'var(--line)' }} strokeOpacity={0.6} strokeDasharray="3 3" />
              <line x1="40" y1="62" x2="855" y2="62" style={{ stroke: 'var(--line)' }} strokeOpacity={0.6} strokeDasharray="3 3" />
              <line x1="40" y1="100" x2="855" y2="100" style={{ stroke: 'var(--line-strong)' }} />

              {analytics.throughputTimelineSeries.slice(0, 8).map((pt, idx, arr) => {
                const slotWidth = 780 / Math.max(1, arr.length)
                const baseX = 56 + idx * slotWidth
                const barHeight = Math.max(14, Math.min(72, Math.round((pt.throughputTasksPerMin / 140) * 72)))
                const barY = 100 - barHeight
                const consensusHeight = Math.max(
                  14,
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
                      {pt.roundId.slice(0, 10)} ({pt.tasksCompleted} zad.)
                    </text>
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
                label: `Przepustowość Aktywnych Zadań (${filteredTasks.length})`,
                icon: Layers,
              },
              {
                id: 'strategies' as const,
                label: `Porównanie Strategii Negocjacji (${analytics?.strategyBreakdown.length ?? 3})`,
                icon: GitMerge,
              },
              {
                id: 'agents' as const,
                label: `Macierz Wydajności Agentów w Roju (${analytics?.agentPerformanceMatrix.length ?? 0})`,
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
                      ? 'bg-raised text-on-accent'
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
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtruj zadanie, agenta lub misję…"
                  className="pl-8 pr-2.5 py-1 rounded-md bg-raised border border-line text-xs w-56"
                />
              </div>

              <select
                aria-label="Filtruj po strategii negocjacji"
                value={strategyFilter}
                onChange={(e) =>
                  setStrategyFilter(
                    e.target.value as 'all' | AutonomousSwarmNegotiationStrategy,
                  )
                }
                className="px-2.5 py-1 rounded-md bg-raised border border-line text-xs font-mono"
              >
                <option value="all">Wszystkie strategie negocjacji</option>
                <option value="capability_auction_bid">capability_auction_bid</option>
                <option value="work_stealing_load_balance">work_stealing_load_balance</option>
                <option value="critical_path_first">critical_path_first</option>
              </select>
            </div>
          )}
        </div>

        {/* Tab 1: Active Tasks & Swarm Wave Throughput Table */}
        {activeTab === 'active_tasks' && (
          <div className="overflow-x-auto">
            {filteredTasks.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-ink">
                Brak zadań pasujących do wybranego filtra strategii lub wyszukiwania.
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                  <tr>
                    <th className="px-3 py-2.5">Fala / Misja</th>
                    <th className="px-3 py-2.5">Zadanie i Strategia Negocjacji</th>
                    <th className="px-3 py-2.5">Wykonawca → Recenzent Peer</th>
                    <th className="px-3 py-2.5 text-right">Konsensus Oferty</th>
                    <th className="px-3 py-2.5 text-right">Czas / Tokeny</th>
                    <th className="px-3 py-2.5 text-right">Przyspieszenie</th>
                    <th className="px-3 py-2.5 text-right">Przebieg Dojo</th>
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
                        <span className="block text-[11px] text-muted-ink truncate max-w-[150px]">
                          {task.projectName}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        <p className="font-medium text-ink line-clamp-1">
                          {task.taskTitle}
                        </p>
                        <span className="text-[11px] font-mono text-muted-ink">
                          {STRATEGY_BADGE_LABELS[task.negotiationStrategy]} ·{' '}
                          {task.negotiationStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <div className="font-semibold text-ink">
                          @{task.assignedAgentId}
                        </div>
                        <div className="text-[11px] text-ok flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          <span>Peer: @{task.peerReviewerAgentId}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-ok">
                        {task.bidConsensusScorePct}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        <span className="text-ink">
                          {task.durationMs} ms
                        </span>
                        <span className="block text-[11px] text-muted-ink">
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
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                <tr>
                  <th className="px-3 py-2.5">Strategia Negocjacji Wieloagentowej</th>
                  <th className="px-3 py-2.5 text-right">Rundy</th>
                  <th className="px-3 py-2.5 text-right">Skuteczność Negocjacji</th>
                  <th className="px-3 py-2.5 text-right">Śr. Konsensus Ofert</th>
                  <th className="px-3 py-2.5 text-right">Równoległe Joby / Rundę</th>
                  <th className="px-3 py-2.5 text-right">Śr. Czas Fali</th>
                  <th className="px-3 py-2.5 text-right">Przepustowość (zad./min)</th>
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
                      <code className="text-[11px] font-mono text-muted-ink">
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
                      {st.throughputTasksPerMin} zad./min
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: Swarm Agent Bid Win-Rate & Peer Sign-off Performance Matrix */}
        {activeTab === 'agents' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                <tr>
                  <th className="px-3 py-2.5">Agent w Roju i Specjalizacja</th>
                  <th className="px-3 py-2.5 text-right">Wygrane Aukcje / Oferty</th>
                  <th className="px-3 py-2.5 text-right">Win-Rate Aukcji</th>
                  <th className="px-3 py-2.5 text-right">Śr. Wynik Oferty</th>
                  <th className="px-3 py-2.5 text-right">Podpisane Peer Reviews</th>
                  <th className="px-3 py-2.5 text-right">Ukończone Joby</th>
                  <th className="px-3 py-2.5 text-right">Śr. Czas / Tokeny</th>
                  <th className="px-3 py-2.5 text-right">Indeks Przepustowości</th>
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
                      <div className="text-[11px] font-mono text-muted-ink">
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
                      {ag.avgBidScore} pkt
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ok">
                      {ag.peerReviewsSignedCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {ag.parallelJobsSucceededCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      <span>{ag.avgTaskDurationMs} ms</span>
                      <span className="block text-[11px] text-muted-ink">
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
