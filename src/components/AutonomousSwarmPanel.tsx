import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Cpu,
  GitMerge,
  Layers,
  MessageSquare,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  AutonomousSwarmModeReport,
  AutonomousSwarmNegotiationStrategy,
  NavSection,
} from '../types'

interface AutonomousSwarmPanelProps {
  projectId: string | null
  refreshSignal: number
  onSwarmCycleCompleted: () => void
  onNavigate: (section: NavSection, entityId?: string) => void
}

const STRATEGY_LABELS: Record<
  AutonomousSwarmNegotiationStrategy,
  { label: string; description: string }
> = {
  capability_auction_bid: {
    label: 'Aukcja Kompetencji (Capability Auction Bid)',
    description:
      'Agenci licytują strumienie robocze na podstawie dopasowania ról, specjalizacji ścieżek i gotowości zależności.',
  },
  work_stealing_load_balance: {
    label: 'Równoważenie Obciążenia (Work-Stealing Load Balance)',
    description:
      'Nieobciążeni agenci przejmują oczekujące zadania z kolejki, minimalizując czas bezczynności roju.',
  },
  critical_path_first: {
    label: 'Ścieżka Krytyczna (Critical Path First)',
    description:
      'Priorytetyzuje strumienie odblokowujące najwięcej zależnych jednostek i kontraktów API.',
  },
}

export function AutonomousSwarmPanel({
  projectId,
  refreshSignal,
  onSwarmCycleCompleted,
  onNavigate,
}: AutonomousSwarmPanelProps) {
  const [report, setReport] = useState<AutonomousSwarmModeReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [runningCycle, setRunningCycle] = useState(false)
  const [toggling, setToggling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [strategy, setStrategy] = useState<AutonomousSwarmNegotiationStrategy>('capability_auction_bid')
  const [maxParallelJobs, setMaxParallelJobs] = useState<number>(4)
  const [autoResolveLeases, setAutoResolveLeases] = useState<boolean>(true)
  const [autoPeerReview, setAutoPeerReview] = useState<boolean>(true)
  const [activeSubTab, setActiveSubTab] = useState<'assignments' | 'parallel_jobs' | 'bids' | 'transcript'>('assignments')

  const loadSwarmReport = useCallback(async () => {
    if (!projectId) {
      setReport(null)
      return
    }
    setLoading(true)
    try {
      const res = await apiRequest<{ swarm: AutonomousSwarmModeReport }>(
        `/api/orchestrator/projects/${encodeURIComponent(projectId)}/autonomous-swarm`,
      )
      setReport(res.swarm)
      setStrategy(res.swarm.config.negotiationStrategy)
      setMaxParallelJobs(res.swarm.config.maxParallelJobs)
      setAutoResolveLeases(res.swarm.config.autoResolvePathLeases)
      setAutoPeerReview(res.swarm.config.autoPeerReviewQuorum)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać stanu Autonomous Swarm Mode.')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    void loadSwarmReport()
  }, [loadSwarmReport, refreshSignal])

  if (!projectId) return null

  async function handleToggleAutonomousMode(nextEnabled: boolean) {
    if (!projectId) return
    setToggling(true)
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ swarm: AutonomousSwarmModeReport }>(
        `/api/orchestrator/projects/${encodeURIComponent(projectId)}/autonomous-swarm/execute`,
        {
          method: 'POST',
          body: {
            action: 'toggle_autonomous_mode',
            enabled: nextEnabled,
            negotiationStrategy: strategy,
            maxParallelJobs,
            autoResolvePathLeases: autoResolveLeases,
            autoPeerReviewQuorum: autoPeerReview,
          },
        },
      )
      setReport(res.swarm)
      setNotice(
        nextEnabled
          ? 'Włączono tryb Autonomous Swarm Mode — agenci mogą samodzielnie negocjować podział zadań i uruchamiać równoległe pule Dojo.'
          : 'Wyłączono tryb Autonomous Swarm Mode — wymagane ręczne zatwierdzanie przydziałów.',
      )
      onSwarmCycleCompleted()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przełączyć trybu Autonomous Swarm.')
    } finally {
      setToggling(false)
    }
  }

  async function handleExecuteSwarmCycle(action: 'run_autonomous_cycle' | 'renegotiate_distribution') {
    if (!projectId) return
    setRunningCycle(true)
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ swarm: AutonomousSwarmModeReport }>(
        `/api/orchestrator/projects/${encodeURIComponent(projectId)}/autonomous-swarm/execute`,
        {
          method: 'POST',
          body: {
            action,
            enabled: true,
            negotiationStrategy: strategy,
            maxParallelJobs,
            autoResolvePathLeases: autoResolveLeases,
            autoPeerReviewQuorum: autoPeerReview,
          },
        },
      )
      setReport(res.swarm)
      const round = res.swarm.latestNegotiationRound
      if (round) {
        setNotice(
          `Runda roju ${round.roundId} ukończona w ${round.totalSwarmDurationMs} ms: wynegocjowano ${round.assignments.length} przydziałów, automatycznie zatwierdzono ${round.autoApprovedPeerReviewsCount} planów Peer Review i wykonano ${round.parallelJobsSucceededCount}/${round.parallelJobsLaunchedCount} równoległych zadań Dojo bez udziału człowieka.`,
        )
      }
      onSwarmCycleCompleted()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wykonywania cyklu Autonomous Swarm Mode.')
    } finally {
      setRunningCycle(false)
    }
  }

  const latestRound = report?.latestNegotiationRound ?? null
  const isEnabled = report?.config.enabled ?? false

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      {/* Header Bar */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-900/50">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
              isEnabled
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                : 'bg-blue-600/10 border-blue-500/30 text-blue-600 dark:text-blue-400'
            }`}
          >
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Autonomous Swarm Mode — Dynamiczna Negocjacja Zadań i Równoległe Wykonanie Zero-Touch
              </h2>
              <span
                className={`px-2 py-0.5 text-[10px] font-mono rounded border ${
                  isEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {isEnabled ? 'SWARM AUTONOMOUS: ACTIVE' : 'SWARM MODE: STANDBY'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Agenci samodzielnie licytują strumienie robocze, rozstrzygają kolizje blokad zapisu, przeprowadzają krzyżowy Peer Review (<code className="font-mono">SELF_SIGNOFF_FORBIDDEN</code>) i uruchamiają równoległe pule zadań Dojo bez ingerencji operatora.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={toggling || loading}
            onClick={() => void handleToggleAutonomousMode(!isEnabled)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              isEnabled
                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>{isEnabled ? 'Tryb Autonomiczny: WŁĄCZONY' : 'Włącz Tryb Autonomiczny'}</span>
          </button>

          <button
            type="button"
            disabled={runningCycle || loading}
            onClick={() => void handleExecuteSwarmCycle('renegotiate_distribution')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 disabled:opacity-50 cursor-pointer"
          >
            <GitMerge className="w-3.5 h-3.5" />
            <span>Renegocjuj podział</span>
          </button>

          <button
            type="button"
            disabled={runningCycle || loading}
            onClick={() => void handleExecuteSwarmCycle('run_autonomous_cycle')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>
              {runningCycle
                ? 'Negocjacja i równoległe wykonanie…'
                : 'Uruchom autonomiczny cykl roju (Zero-Touch)'}
            </span>
          </button>
        </div>
      </div>

      {/* Controls & Metrics Strip */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 space-y-1">
            <label
              htmlFor="swarm-strategy-select"
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
            >
              Protocół negocjacji i alokacji zadań między agentami
            </label>
            <select
              id="swarm-strategy-select"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as AutonomousSwarmNegotiationStrategy)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              {Object.entries(STRATEGY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {STRATEGY_LABELS[strategy].description}
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="swarm-max-jobs"
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
            >
              Limit równoległych zadań (Wave Pool)
            </label>
            <select
              id="swarm-max-jobs"
              value={maxParallelJobs}
              onChange={(e) => setMaxParallelJobs(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              {[2, 3, 4, 6, 8].map((n) => (
                <option key={n} value={n}>
                  {n} równoległe procesy Dojo / falę
                </option>
              ))}
            </select>
            <div className="flex flex-col gap-1 pt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoResolveLeases}
                  onChange={(e) => setAutoResolveLeases(e.target.checked)}
                />
                <span>Auto-partycjonowanie kolizji ścieżek</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPeerReview}
                  onChange={(e) => setAutoPeerReview(e.target.checked)}
                />
                <span>Autonomiczne kworum Peer Review</span>
              </label>
            </div>
          </div>
        </div>

        {/* Swarm Telemetry Counters */}
        <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Rundy Roju</div>
            <div className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {report?.swarmMetrics.totalAutonomousRounds ?? 0}
            </div>
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
              100% Zero-Touch
            </div>
          </div>

          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Równoległe Joby</div>
            <div className="text-base font-semibold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
              {report?.swarmMetrics.totalParallelJobsCompleted ?? 0}
            </div>
            <div className="text-[10px] text-slate-500 font-mono">
              {latestRound ? `${latestRound.parallelWavesCount} fal(e) wykonania` : 'Gotowość'}
            </div>
          </div>

          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Konsensus Aukcji</div>
            <div className="text-base font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {report?.swarmMetrics.avgNegotiationConsensusPct ?? 94}%
            </div>
            <div className="text-[10px] text-slate-500 font-mono">Dopasowanie ról</div>
          </div>

          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">De-kolizje Lease</div>
            <div className="text-base font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
              {report?.swarmMetrics.pathCollisionsAutoResolved ?? 0}
            </div>
            <div className="text-[10px] text-slate-500 font-mono">Auto-partycje</div>
          </div>
        </div>
      </div>

      {error && (
        <div className="m-4 p-3 rounded-md border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="m-4 p-3 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Latest Negotiation Round Details */}
      {!latestRound ? (
        <div className="p-6 text-center space-y-2">
          <Sparkles className="w-6 h-6 text-blue-500 mx-auto" />
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Brak wykonanych rund autonomicznej negocjacji dla tej misji
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
            Kliknij <strong>„Uruchom autonomiczny cykl roju (Zero-Touch)”</strong> powyżej, aby agenci automatycznie przeprowadzili licytację strumieni roboczych, podpisali plany Peer Review i wykonali równoległe zadania Dojo.
          </p>
        </div>
      ) : (
        <div className="p-4 space-y-4">
          {/* Sub-navigation tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                {
                  id: 'assignments' as const,
                  label: `Wynegocjowany Podział Zadań (${latestRound.assignments.length})`,
                  icon: Layers,
                },
                {
                  id: 'parallel_jobs' as const,
                  label: `Równoległe Zadania Dojo (${latestRound.parallelJobs.length})`,
                  icon: Cpu,
                },
                {
                  id: 'bids' as const,
                  label: `Macierz Ofert Aukcyjnych (${latestRound.bids.length})`,
                  icon: Activity,
                },
                {
                  id: 'transcript' as const,
                  label: `Transkrypcja Negocjacji A2A (${latestRound.negotiationTranscript.length})`,
                  icon: MessageSquare,
                },
              ].map((tab) => {
                const Icon = tab.icon
                const active = activeSubTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveSubTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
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

            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
              <span>Runda: {latestRound.roundId}</span>
              <span>· {latestRound.totalSwarmDurationMs} ms</span>
              <span>· {latestRound.totalSwarmTokens} tok</span>
              <button
                type="button"
                onClick={() => void loadSwarmReport()}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="Odśwież telemetrię roju"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Sub-tab 1: Negotiated Task Distribution */}
          {activeSubTab === 'assignments' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2">Fala</th>
                    <th className="px-3 py-2">Zwycięski Agent i Rola</th>
                    <th className="px-3 py-2">Cel Strumienia Roboczego</th>
                    <th className="px-3 py-2">Wynik Aukcji</th>
                    <th className="px-3 py-2">Wynegocjowane Ścieżki Zapisu</th>
                    <th className="px-3 py-2">Autonomiczny Peer Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {latestRound.assignments.map((asg) => (
                    <tr key={asg.workstreamId} className="align-top">
                      <td className="px-3 py-2.5 font-mono">
                        <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/30 text-[11px]">
                          Wave #{asg.executionBatchWave}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {asg.assignedAgentName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {asg.assignedAgentId} · {asg.role}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        <p className="text-slate-700 dark:text-slate-300">{asg.goal}</p>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {asg.winningBidScore.toFixed(1)} pkt
                        </div>
                        {asg.runnerUpAgentId && (
                          <div className="text-[10px] text-slate-500">
                            2. miejsce: {asg.runnerUpAgentId} ({asg.runnerUpBidScore?.toFixed(1)})
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {asg.negotiatedWritePaths.map((p) => (
                            <code
                              key={p}
                              className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono"
                            >
                              {p}
                            </code>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono">
                          <ShieldCheck className="w-3 h-3" />
                          <span>APPROVED by {asg.peerReviewSignoffAgentId}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Sub-tab 2: Parallel Jobs Execution Monitor */}
          {activeSubTab === 'parallel_jobs' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {latestRound.parallelJobs.map((job) => (
                <div
                  key={job.jobId}
                  className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/30 text-[10px] font-mono">
                        Wave #{job.batchWave}
                      </span>
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {job.agentName} ({job.agentId})
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{job.status.toUpperCase()}</span>
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300">{job.outputSummary}</p>

                  <div className="flex flex-wrap gap-1">
                    {job.targetPaths.map((p) => (
                      <code
                        key={p}
                        className="px-1.5 py-0.5 rounded bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-[10px] font-mono"
                      >
                        {p}
                      </code>
                    ))}
                  </div>

                  <div className="pt-1 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                    <span>
                      {job.durationMs} ms · {job.tokensUsed} tok · SHA-256:{' '}
                      {job.verificationReceiptSha256.slice(0, 10)}…
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('dojo', job.dojoRunId)}
                      className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <span>Dojo Run {job.dojoRunId}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Sub-tab 3: Multi-Agent Bid Matrix */}
          {activeSubTab === 'bids' && (
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2">Agent Licytujący</th>
                    <th className="px-3 py-2">Docelowy Strumień</th>
                    <th className="px-3 py-2 text-right">Dopasowanie Roli</th>
                    <th className="px-3 py-2 text-right">Własność Ścieżek</th>
                    <th className="px-3 py-2 text-right">Gotowość DAG</th>
                    <th className="px-3 py-2 text-right">Wynik Oferty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {latestRound.bids.map((bid, idx) => (
                    <tr key={`${bid.agentId}-${bid.targetWorkstreamId}-${idx}`}>
                      <td className="px-3 py-2 font-mono">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {bid.agentName}
                        </span>{' '}
                        <span className="text-slate-500">({bid.agentId})</span>
                      </td>
                      <td className="px-3 py-2 truncate max-w-xs">{bid.targetGoal}</td>
                      <td className="px-3 py-2 text-right font-mono">{bid.capabilityMatchScorePct}%</td>
                      <td className="px-3 py-2 text-right font-mono">{bid.pathOwnershipScorePct}%</td>
                      <td className="px-3 py-2 text-right font-mono">{bid.dependencyReadinessPct}%</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-blue-600 dark:text-blue-400">
                        {bid.compositeBidScore.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Sub-tab 4: Agent-to-Agent Negotiation Transcript */}
          {activeSubTab === 'transcript' && (
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {latestRound.negotiationTranscript.map((msg) => (
                <div
                  key={msg.id}
                  className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex flex-wrap items-start justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/30">
                        {msg.phase}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {msg.fromAgentId} → {msg.toAgentId}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">{msg.summary}</p>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500">
                    {formatTimestamp(msg.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
