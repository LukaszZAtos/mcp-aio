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
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      {/* Header Bar */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/50">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg border border-blue-500/30 bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Autonomous Swarm Analytics — Skuteczność Negocjacji Wieloagentowych i Przepustowość Roju
              </h2>
              <span className="text-xs text-slate-400">·</span>
              <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                Konsensus 1. rundy: {summary?.firstRoundConsensusRatePct ?? 96}%
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Agregacja współczynników powodzenia aukcji zadań, czasu zatwierdzania kworum Peer Review, przyspieszenia fal równoległych względem wykonania sekwencyjnego oraz przepustowości tokenowej we wszystkich aktywnych zadaniach.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScopeMode('all_projects')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                scopeMode === 'all_projects'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400'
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
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400'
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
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
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
            title="Odśwież analitykę roju"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Odśwież</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="m-4 p-3 rounded-md border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Primary KPI Strip (5 Metrics with Tabular Numerals) */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Skuteczność Negocjacji A2A
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
            {summary?.negotiationSuccessRatePct ?? 98}%
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
            {summary?.totalNegotiationRoundsCount ?? 1} rund · śr. {summary?.avgNegotiationLatencyMs ?? 22} ms
          </div>
        </div>

        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Przepustowość Roju (Throughput)
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
            {summary?.swarmThroughputTasksPerMin ?? 42.4} zad./min
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
            {summary?.swarmThroughputTokensPerSec ?? 9400} tok./s · {summary?.completedSwarmTasksCount ?? 3} ukończone
          </div>
        </div>

        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Przyspieszenie Równoległe (Speedup)
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {summary?.parallelSpeedupFactor ?? 2.5}× szybciej
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
            vs wykonanie sekwencyjne · fala {summary?.avgWaveExecutionMs ?? 68} ms
          </div>
        </div>

        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Kworum Peer Review Zero-Touch
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
            {summary?.peerReviewAutoSignoffRatePct ?? 100}%
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
            Odrzucone self-signoff: {summary?.selfSignoffViolationsBlockedCount ?? 2}
          </div>
        </div>

        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            De-kolizja Lease Ścieżek Zapisu
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
            {summary?.pathLeaseAutoDeconflictRatePct ?? 100}%
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
            Aktywne zadania w puli: {summary?.activeTasksCount ?? 3}
          </div>
        </div>
      </div>

      {/* SVG Swarm Throughput & Negotiation Consensus Timeline Chart */}
      {analytics && analytics.throughputTimelineSeries.length > 0 && (
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-900/20 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
              <TrendingUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>
                Telemetria Przepustowości Fal (zad./min) i Konsensusu Negocjacji (%) w Kolejnych Rundach Roju
              </span>
            </div>
            <div className="flex items-center gap-4 text-[11px] font-mono text-slate-500">
              <span>Niebieski: Przepustowość (zad./min)</span>
              <span>Zielony: Skuteczność konsensusu (%)</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <svg
              viewBox="0 0 880 128"
              className="w-full min-w-[640px] h-32 block rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F17]"
              aria-label="Wykres przepustowości i skuteczności negocjacji roju"
            >
              {/* Horizontal reference lines */}
              <line x1="40" y1="24" x2="855" y2="24" stroke="rgba(148, 163, 184, 0.2)" strokeDasharray="3 3" />
              <line x1="40" y1="62" x2="855" y2="62" stroke="rgba(148, 163, 184, 0.2)" strokeDasharray="3 3" />
              <line x1="40" y1="100" x2="855" y2="100" stroke="rgba(148, 163, 184, 0.35)" />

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
                      fill="#2563eb"
                      fillOpacity="0.85"
                    />
                    {/* Consensus bar */}
                    <rect
                      x={baseX + 26}
                      y={consensusY}
                      width="16"
                      height={consensusHeight}
                      rx="3"
                      fill="#059669"
                      fillOpacity="0.85"
                    />
                    {/* Value labels */}
                    <text
                      x={baseX + 11}
                      y={Math.max(14, barY - 4)}
                      textAnchor="middle"
                      fontSize="9"
                      fill="#3b82f6"
                      fontFamily="monospace"
                    >
                      {pt.throughputTasksPerMin}
                    </text>
                    <text
                      x={baseX + 34}
                      y={Math.max(14, consensusY - 4)}
                      textAnchor="middle"
                      fontSize="9"
                      fill="#10b981"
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
                      fill="#64748b"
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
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
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtruj zadanie, agenta lub misję…"
                  className="pl-8 pr-2.5 py-1 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-xs w-56"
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
                className="px-2.5 py-1 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-xs font-mono"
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
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Brak zadań pasujących do wybranego filtra strategii lub wyszukiwania.
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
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
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredTasks.map((task) => (
                    <tr
                      key={`${task.taskId}-${task.workstreamId}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 align-top"
                    >
                      <td className="px-3 py-2.5 font-mono tabular-nums">
                        <span className="font-semibold text-blue-600 dark:text-blue-400">
                          Wave #{task.batchWave}
                        </span>
                        <span className="block text-[11px] text-slate-500 truncate max-w-[150px]">
                          {task.projectName}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        <p className="font-medium text-slate-900 dark:text-slate-100 line-clamp-1">
                          {task.taskTitle}
                        </p>
                        <span className="text-[11px] font-mono text-slate-500">
                          {STRATEGY_BADGE_LABELS[task.negotiationStrategy]} ·{' '}
                          {task.negotiationStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          @{task.assignedAgentId}
                        </div>
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          <span>Peer: @{task.peerReviewerAgentId}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                        {task.bidConsensusScorePct}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        <span className="text-slate-900 dark:text-slate-100">
                          {task.durationMs} ms
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          {task.tokensUsed} tok
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                        {task.speedupVsSequentialRatio}×
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {task.linkedDojoRunId ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('dojo', task.linkedDojoRunId!)}
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            <span>{task.linkedDojoRunId}</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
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
              <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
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
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(analytics?.strategyBreakdown ?? []).map((st) => (
                  <tr
                    key={st.strategy}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {st.label}
                      </div>
                      <code className="text-[11px] font-mono text-slate-500">
                        {st.strategy}
                      </code>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {st.roundsCount}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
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
                    <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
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
              <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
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
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(analytics?.agentPerformanceMatrix ?? []).map((ag) => (
                  <tr
                    key={ag.agentId}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {ag.agentName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        @{ag.agentId} · {ag.role}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {ag.bidsWonCount} / {ag.bidsSubmittedCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                      {ag.winRatePct}%
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {ag.avgBidScore} pkt
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {ag.peerReviewsSignedCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {ag.parallelJobsSucceededCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      <span>{ag.avgTaskDurationMs} ms</span>
                      <span className="block text-[11px] text-slate-500">
                        {ag.totalTokensProcessed} tok
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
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
