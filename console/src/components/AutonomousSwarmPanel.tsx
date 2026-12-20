import { __t } from '../lib/i18n'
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
import { useEffect, useState } from 'react'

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
    label: __t('aukcja-kompetencji-capability-auction-bid-wp2cle'),
    description:
      __t('agenci-licytuja-strumienie-robocze-na-6u7ghr'),
  },
  work_stealing_load_balance: {
    label: __t('rownowazenie-obciazenia-work-stealing-load-ejhq9s'),
    description:
      __t('nieobciazeni-agenci-przejmuja-oczekujace-zadania-14uc76'),
  },
  critical_path_first: {
    label: __t('sciezka-krytyczna-critical-path-first-n8522q'),
    description:
      __t('priorytetyzuje-strumienie-odblokowujace-najwiece-61mi9e'),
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

  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!projectId) return
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    void apiRequest<{ swarm: AutonomousSwarmModeReport }>(
      `/api/orchestrator/projects/${encodeURIComponent(projectId)}/autonomous-swarm`,
      { signal },
    ).then(res => {
      if (signal.aborted) return
      setReport(res.swarm)
      setStrategy(res.swarm.config.negotiationStrategy)
      setMaxParallelJobs(res.swarm.config.maxParallelJobs)
      setAutoResolveLeases(res.swarm.config.autoResolvePathLeases)
      setAutoPeerReview(res.swarm.config.autoPeerReviewQuorum)
      setError(null)
    }).catch(err => {
      if (signal.aborted) return
      setReport(null)
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-stanu-igtwyi'))
    }).finally(() => {
      if (!signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [projectId, refreshSignal, revision])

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
          ? __t('wlaczono-tryb-autonomous-swarm-mode-ap3yl3')
          : __t('wylaczono-tryb-autonomous-swarm-mode-fe21e7'),
      )
      onSwarmCycleCompleted()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przelaczyc-trybu-wclgzk'))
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
          __t('symulacja-dry-run-x7m2wp') + ' · ' + __t('runda-roju-0-ukonczona-w-aw9ct1', { 0: round.roundId, 1: round.totalSwarmDurationMs, 2: round.assignments.length, 3: round.autoApprovedPeerReviewsCount, 4: round.parallelJobsSucceededCount, 5: round.parallelJobsLaunchedCount }),
        )
      }
      onSwarmCycleCompleted()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wykonywania-cyklu-autonomous-swarm-fwwhpa'))
    } finally {
      setRunningCycle(false)
    }
  }

  const latestRound = report?.latestNegotiationRound ?? null
  const isEnabled = report?.config.enabled ?? false

  return (
    <section className="bg-surface border border-line rounded-lg overflow-hidden">
      {/* Header Bar */}
      <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3 bg-raised/60">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
              isEnabled
                ? 'bg-ok/15 border-ok/40 text-ok'
                : 'bg-accent/10 border-accent/30 text-accent'
            }`}
          >
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">
                {__t('autonomous-swarm-mode-dynamiczna-negocjacja-df8vox')}</h2>
              <span
                className={`px-2 py-0.5 text-micro font-mono rounded border ${
                  isEnabled
                    ? 'border-ok/40 bg-ok/10 text-ok'
                    : 'border-line bg-raised text-ink'
                }`}
              >
                {!report ? '—' : isEnabled ? __t('swarm-autonomous-active-uj1qot') : __t('swarm-mode-standby-bdxdvh')}
              </span>
            </div>
            <p className="text-xs text-muted-ink mt-0.5">
              {__t('swarm.simulationNotice')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!report || toggling || runningCycle || loading}
            onClick={() => void handleToggleAutonomousMode(!isEnabled)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              isEnabled
                ? 'border-ok/50 bg-ok/10 text-ok hover:bg-ok/20'
                : 'border-line bg-surface text-ink hover:bg-raised'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>{isEnabled ? __t('tryb-autonomiczny-wlaczony-ci8vsv') : __t('wlacz-tryb-autonomiczny-dnl3rj')}</span>
          </button>

          <button
            type="button"
            disabled={!report || toggling || runningCycle || loading}
            onClick={() => void handleExecuteSwarmCycle('renegotiate_distribution')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-accent/40 bg-accent/10 text-ink hover:bg-accent/20 disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
          >
            <GitMerge className="w-3.5 h-3.5" />
            <span>{__t('renegocjuj-podzial-i5l65o')}</span>
          </button>

          <button
            type="button"
            disabled={!report || toggling || runningCycle || loading}
            onClick={() => void handleExecuteSwarmCycle('run_autonomous_cycle')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>
              {runningCycle
                ? __t('negocjacja-i-rownolegle-wykonanie-vwymgc')
                : __t('symulacja-dry-run-x7m2wp')}
            </span>
          </button>
        </div>
      </div>

      {/* Controls & Metrics Strip */}
      <div className="p-4 border-b border-line grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 space-y-1">
            <label
              htmlFor="swarm-strategy-select"
              className="block text-xs font-medium text-ink"
            >
              {__t('protocol-negocjacji-i-alokacji-zadan-8p228n')}</label>
            <select aria-label={__t('aukcja-kompetencji-capability-auction-bid-wp2cle')}
              id="swarm-strategy-select"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as AutonomousSwarmNegotiationStrategy)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
            >
              {Object.entries(STRATEGY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-ink">
              {STRATEGY_LABELS[strategy].description}
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="swarm-max-jobs"
              className="block text-xs font-medium text-ink"
            >
              {__t('limit-rownoleglych-zadan-wave-pool-rk39l5')}</label>
            <select aria-label={__t('limit-rownoleglych-zadan-wave-pool-rk39l5')}
              id="swarm-max-jobs"
              value={maxParallelJobs}
              onChange={(e) => setMaxParallelJobs(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
            >
              {[2, 3, 4, 6, 8].map((n) => (
                <option key={n} value={n}>
                  {n} {__t('rownolegle-procesy-dojo-fale-235od1')}{' '}</option>
              ))}
            </select>
            <div className="flex flex-col gap-1 pt-0.5 text-xs text-ink">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoResolveLeases}
                  onChange={(e) => setAutoResolveLeases(e.target.checked)}
                />
                <span>{__t('auto-partycjonowanie-kolizji-sciezek-kdho88')}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPeerReview}
                  onChange={(e) => setAutoPeerReview(e.target.checked)}
                />
                <span>{__t('autonomiczne-kworum-peer-review-g3u32k')}</span>
              </label>
            </div>
          </div>
        </div>

        {/* Swarm Telemetry Counters */}
        <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-2.5 rounded-lg border border-line bg-raised/50">
            <div className="text-micro uppercase tracking-wider text-muted-ink">{__t('rundy-roju-ohc8wl')}</div>
            <div className="text-base font-semibold font-mono tabular-nums text-ink mt-0.5">
              {report?.swarmMetrics.totalAutonomousRounds ?? 0}
            </div>
            <div className="text-micro text-ok font-mono">
              100% Zero-Touch
            </div>
          </div>

          <div className="p-2.5 rounded-lg border border-line bg-raised/50">
            <div className="text-micro uppercase tracking-wider text-muted-ink">{__t('rownolegle-joby-oxj3f5')}</div>
            <div className="text-base font-semibold font-mono tabular-nums text-accent mt-0.5">
              {report?.swarmMetrics.totalParallelJobsCompleted ?? 0}
            </div>
            <div className="text-micro text-muted-ink font-mono">
              {latestRound ? __t('0-fal-e-wykonania-erob6h', { 0: latestRound.parallelWavesCount }) : __t('gotowosc-bkhtzy')}
            </div>
          </div>

          <div className="p-2.5 rounded-lg border border-line bg-raised/50">
            <div className="text-micro uppercase tracking-wider text-muted-ink">{__t('konsensus-aukcji-ncr2xt')}</div>
            <div className="text-base font-semibold font-mono tabular-nums text-ok mt-0.5">
              {report?.swarmMetrics.avgNegotiationConsensusPct == null ? '—' : `${report.swarmMetrics.avgNegotiationConsensusPct}%`}
            </div>
            <div className="text-micro text-muted-ink font-mono">{__t('dopasowanie-rol-hwt5py')}</div>
          </div>

          <div className="p-2.5 rounded-lg border border-line bg-raised/50">
            <div className="text-micro uppercase tracking-wider text-muted-ink">{__t('de-kolizje-lease-8cb6m5')}</div>
            <div className="text-base font-semibold font-mono tabular-nums text-warn mt-0.5">
              {report?.swarmMetrics.pathCollisionsAutoResolved ?? 0}
            </div>
            <div className="text-micro text-muted-ink font-mono">Auto-partycje</div>
          </div>
        </div>
      </div>

      {!!report?.legacySimulationWorkstreamIds?.length && (
        <div role="alert" className="m-4 p-3 rounded-md border border-warn text-xs text-ink">
          <p>{__t('swarm.legacyNotice')}</p>
          <ul className="mt-1 list-disc pl-4 font-mono break-all">
            {report.legacySimulationWorkstreamIds.map(id => <li key={id}>{id}</li>)}
          </ul>
        </div>
      )}
      {error && (
        <div className="m-4 p-3 rounded-md border border-danger bg-danger-soft text-xs text-ink flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="m-4 p-3 rounded-md border border-ok bg-ok-soft text-xs text-ink flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Latest Negotiation Round Details */}
      {!latestRound ? (
        <div className="p-6 text-center space-y-2">
          <Sparkles className="w-6 h-6 text-accent mx-auto" />
          <h3 className="text-xs font-semibold text-ink">
            {__t('brak-wykonanych-rund-autonomicznej-negocjacji-rz6x2i')}</h3>
          <p className="text-xs text-muted-ink max-w-xl mx-auto">
            {__t('symulacja-dry-run-x7m2wp')}</p>
        </div>
      ) : (
        <div className="p-4 space-y-4">
          {/* Sub-navigation tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                {
                  id: 'assignments' as const,
                  label: __t('wynegocjowany-podzial-zadan-0-1i41en', { 0: latestRound.assignments.length }),
                  icon: Layers,
                },
                {
                  id: 'parallel_jobs' as const,
                  label: __t('rownolegle-zadania-dojo-0-nui7ia', { 0: latestRound.parallelJobs.length }),
                  icon: Cpu,
                },
                {
                  id: 'bids' as const,
                  label: __t('macierz-ofert-aukcyjnych-0-5wf8a0', { 0: latestRound.bids.length }),
                  icon: Activity,
                },
                {
                  id: 'transcript' as const,
                  label: __t('transkrypcja-negocjacji-a2a-0-ynnw2h', { 0: latestRound.negotiationTranscript.length }),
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

            <div className="flex items-center gap-2 text-xs font-mono text-muted-ink">
              <span>{__t('runda-egob2p')}{' '}{latestRound.roundId}</span>
              <span>· {latestRound.totalSwarmDurationMs} ms</span>
              <span>· {latestRound.totalSwarmTokens} tok</span>
              <button
                type="button"
                disabled={runningCycle || toggling || loading}
                onClick={() => setRevision(n => n + 1)}
                className="p-1 rounded hover:bg-raised cursor-pointer"
                title={__t('odswiez-telemetrie-roju-ox5fmm')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Sub-tab 1: Negotiated Task Distribution */}
          {activeSubTab === 'assignments' && (
            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                  <tr>
                    <th className="px-3 py-2">{__t('fala-1qhxbr')}</th>
                    <th className="px-3 py-2">{__t('zwycieski-agent-i-rola-ug5z2l')}</th>
                    <th className="px-3 py-2">{__t('cel-strumienia-roboczego-jazvqy')}</th>
                    <th className="px-3 py-2">{__t('wynik-aukcji-d369wy')}</th>
                    <th className="px-3 py-2">{__t('wynegocjowane-sciezki-zapisu-7jn0sw')}</th>
                    <th className="px-3 py-2">{__t('autonomiczny-peer-review-y97lk7')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {latestRound.assignments.map((asg) => (
                    <tr key={asg.workstreamId} className="align-top">
                      <td className="px-3 py-2.5 font-mono">
                        <span className="px-2 py-0.5 rounded bg-accent/10 text-ink border border-accent/30 text-xs">
                          Wave #{asg.executionBatchWave}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-ink">
                          {asg.assignedAgentName}
                        </div>
                        <div className="text-xs font-mono text-muted-ink">
                          {asg.assignedAgentId} · {asg.role}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        <p className="text-ink">{asg.goal}</p>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <div className="text-ok font-semibold">
                          {asg.winningBidScore.toFixed(1)} {__t('pkt-s37xrc')}{' '}</div>
                        {asg.runnerUpAgentId && (
                          <div className="text-micro text-muted-ink">
                            {__t('swarm.runnerUpPlace')} {asg.runnerUpAgentId} ({asg.runnerUpBidScore?.toFixed(1)})
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {asg.negotiatedWritePaths.map((p) => (
                            <code
                              key={p}
                              className="px-1.5 py-0.5 rounded bg-raised text-micro font-mono"
                            >
                              {p}
                            </code>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-ok/40 bg-ok/10 text-ink text-xs font-mono">
                          <ShieldCheck className="w-3 h-3" />
                          <span>{asg.peerReviewSignoffAgentId ?? '—'}</span>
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
                  className="p-3.5 rounded-lg border border-line bg-raised/40 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-accent/10 text-ink border border-accent/30 text-micro font-mono">
                        Wave #{job.batchWave}
                      </span>
                      <span className="text-xs font-semibold text-ink">
                        {job.agentName} ({job.agentId})
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-ok/15 text-ink text-micro font-mono">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{job.status.toUpperCase()}</span>
                    </span>
                  </div>

                  <p className="text-xs text-ink">{job.outputSummary}</p>

                  <div className="flex flex-wrap gap-1">
                    {job.targetPaths.map((p) => (
                      <code
                        key={p}
                        className="px-1.5 py-0.5 rounded bg-surface border border-line text-micro font-mono"
                      >
                        {p}
                      </code>
                    ))}
                  </div>

                  <div className="pt-1 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-ink">
                    <span>{job.durationMs} ms · {job.tokensUsed} tok</span>
                    {job.dojoRunId && <button
                      type="button"
                      onClick={() => onNavigate('dojo', job.dojoRunId!)}
                      className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                    >
                      <span>Dojo Run {job.dojoRunId}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Sub-tab 3: Multi-Agent Bid Matrix */}
          {activeSubTab === 'bids' && (
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-left text-xs">
                <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                  <tr>
                    <th className="px-3 py-2">{__t('agent-licytujacy-0tmunj')}</th>
                    <th className="px-3 py-2">{__t('docelowy-strumien-0zya7e')}</th>
                    <th className="px-3 py-2 text-right">{__t('dopasowanie-roli-rgzmxl')}</th>
                    <th className="px-3 py-2 text-right">{__t('wlasnosc-sciezek-ov1ioe')}</th>
                    <th className="px-3 py-2 text-right">{__t('gotowosc-dag-kd88r6')}</th>
                    <th className="px-3 py-2 text-right">{__t('wynik-oferty-ubz1iq')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {latestRound.bids.map((bid, idx) => (
                    <tr key={`${bid.agentId}-${bid.targetWorkstreamId}-${idx}`}>
                      <td className="px-3 py-2 font-mono">
                        <span className="font-semibold text-ink">
                          {bid.agentName}
                        </span>{' '}
                        <span className="text-muted-ink">({bid.agentId})</span>
                      </td>
                      <td className="px-3 py-2 truncate max-w-xs">{bid.targetGoal}</td>
                      <td className="px-3 py-2 text-right font-mono">{bid.capabilityMatchScorePct}%</td>
                      <td className="px-3 py-2 text-right font-mono">{bid.pathOwnershipScorePct}%</td>
                      <td className="px-3 py-2 text-right font-mono">{bid.dependencyReadinessPct}%</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-accent">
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
                  className="p-2.5 rounded border border-line bg-raised/50 flex flex-wrap items-start justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <span className="px-1.5 py-0.5 rounded bg-accent/10 text-ink border border-accent/30">
                        {msg.phase}
                      </span>
                      <span className="font-semibold text-ink">
                        {msg.fromAgentId} → {msg.toAgentId}
                      </span>
                    </div>
                    <p className="text-ink">{msg.summary}</p>
                  </div>
                  <span className="text-micro font-mono text-muted-ink">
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
