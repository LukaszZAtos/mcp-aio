import { __t } from '../lib/i18n'
import React, { useCallback, useEffect, useState } from 'react'
import {
  Flame,
  RefreshCw,
  Tag,
  TrendingUp,
  Zap,
} from 'lucide-react'
import { apiRequest } from '../lib/api'
import type {
  DojoTaskPrioritizerOverview,
  RlArchetypeQEntry,
} from '../types'

interface DojoTaskPrioritizerPanelProps {
  selectedProjectId?: string | null
  onPrioritiesApplied?: () => void
}

export const DojoTaskPrioritizerPanel: React.FC<DojoTaskPrioritizerPanelProps> = ({
  selectedProjectId,
  onPrioritiesApplied,
}) => {
  const [overview, setOverview] = useState<DojoTaskPrioritizerOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [applying, setApplying] = useState(false)
  const [submittingRl, setSubmittingRl] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  // RL Feedback Form State
  const [selectedWorkstreamId, setSelectedWorkstreamId] = useState<string>('')
  const [selectedArchetypeId, setSelectedArchetypeId] = useState<string>('arch_api_contract_unblocker')
  const [outcome, setOutcome] = useState<'succeeded' | 'failed'>('succeeded')
  const [bottleneckResolved, setBottleneckResolved] = useState<boolean>(true)
  const [unblockedCount, setUnblockedCount] = useState<number>(3)
  const [tokensUsed, setTokensUsed] = useState<number>(3100)

  const loadPrioritizer = useCallback(async () => {
    setError(null)
    try {
      const query = selectedProjectId ? `?projectId=${encodeURIComponent(selectedProjectId)}` : ''
      const data = await apiRequest<DojoTaskPrioritizerOverview>(`/api/orchestrator/task-prioritizer${query}`)
      setOverview(data)
      if (!selectedWorkstreamId && data.prioritizedQueue.length > 0) {
        const first = data.prioritizedQueue[0]!
        setSelectedWorkstreamId(first.targetId)
      }
      if (data.qTable.length > 0 && !data.qTable.some((q) => q.archetypeId === selectedArchetypeId)) {
        setSelectedArchetypeId(data.qTable[0]!.archetypeId)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-dojo-hve8x2'))
    } finally {
      setLoading(false)
    }
  }, [selectedProjectId, selectedWorkstreamId, selectedArchetypeId])

  useEffect(() => {
    void loadPrioritizer()
  }, [loadPrioritizer])

  const handleApplyPriorities = async () => {
    setApplying(true)
    setError(null)
    setToast(null)
    try {
      const updated = await apiRequest<DojoTaskPrioritizerOverview>('/api/orchestrator/task-prioritizer/apply', {
        method: 'POST',
        body: {
          projectId: selectedProjectId ?? undefined,
        },
      })
      setOverview(updated)
      setToast(
        __t('zastosowano-priorytety-rl-i-przypisano-f7wyx8', { 0: updated.summaryStats.highPriorityTaggedTasksCount }),
      )
      if (onPrioritiesApplied) {
        onPrioritiesApplied()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zastosowac-priorytetow-06mz19'))
    } finally {
      setApplying(false)
    }
  }

  const handleRecordRlEpisode = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmittingRl(true)
    setError(null)
    setToast(null)
    try {
      const res = await apiRequest<{
        episode: { computedReward: number; previousQValue: number; newQValue: number }
        updatedArchetype: RlArchetypeQEntry
        overview: DojoTaskPrioritizerOverview
      }>('/api/orchestrator/task-prioritizer/rl-feedback', {
        method: 'POST',
        body: {
          projectId: selectedProjectId ?? undefined,
          workstreamId: selectedWorkstreamId || undefined,
          archetypeId: selectedArchetypeId,
          outcome,
          bottleneckResolved,
          downstreamUnblockedCount: unblockedCount,
          tokensUsed,
        },
      })

      setOverview(res.overview)
      setToast(
        __t('zaktualizowano-q-table-dla-archetypu-21p5w5', { 0: res.updatedArchetype.label, 1: res.episode.previousQValue.toFixed(1), 2: res.episode.newQValue.toFixed(1), 3: res.episode.computedReward.toFixed(2) }),
      )
      if (onPrioritiesApplied) {
        onPrioritiesApplied()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-epizodu-yfvh9h'))
    } finally {
      setSubmittingRl(false)
    }
  }

  if (loading && !overview) {
    return (
      <div className="rounded border border-line-strong bg-raised/50 p-5 text-xs text-muted-ink">
        {__t('obliczanie-polityki-q-learning-i-273kms')}</div>
    )
  }

  if (!overview) {
    return (
      <div className="rounded border border-danger/60 bg-danger/40 p-4 text-xs text-ink">
        {error ?? __t('brak-danych-dojo-task-prioritizer-bymgvm')}
      </div>
    )
  }

  return (
    <div className="space-y-4 rounded border border-accent/30 bg-raised/80 p-4">
      {/* Header & Apply CTA */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line-strong pb-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-warn" />
            <h3 className="text-sm font-semibold text-ink">
              {__t('dojo-task-prioritizer-silnik-priorytetyzacji-lrit5x')}</h3>
            <span className="rounded border border-accent bg-accent px-2 py-0.5 font-mono text-xs font-semibold text-on-accent">
              Bellman TD Q-Learning (α={overview.rlHyperparameters.learningRateAlpha}, γ={overview.rlHyperparameters.discountFactorGamma})
            </span>
          </div>
          <p className="max-w-3xl text-xs text-muted-ink">
            {__t('wykorzystuje-sygnaly-nagrody-z-przeszlych-s9d52b')}<span className="font-mono text-warn">rl:high-priority-bottleneck-resolver</span>{__t('zadaniom-ktore-historycznie-rozwiazuja-waskie-tjwfwu')}{' '}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={applying}
            onClick={() => void handleApplyPriorities()}
            className="inline-flex items-center gap-1.5 rounded border border-warn/60 bg-warn px-3.5 py-1.5 text-xs font-semibold text-on-accent hover:bg-warn disabled:grayscale disabled:cursor-not-allowed"
          >
            <Zap className="h-3.5 w-3.5" />
            {applying ? __t('przypisywanie-tagow-rl-i5x709') : __t('zastosuj-priorytety-i-tagi-rl-o28mih')}
          </button>
          <button
            type="button"
            onClick={() => void loadPrioritizer()}
            className="inline-flex items-center gap-1 rounded border border-line-strong bg-raised px-2.5 py-1.5 text-xs text-ink hover:bg-raised"
            title={__t('odswiez-ranking-rl-wvexta')}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded border border-danger/70 bg-danger/80 px-3 py-2 text-xs text-ink">
          {error}
        </div>
      )}
      {toast && (
        <div className="flex items-center justify-between rounded border border-ok/70 bg-ok/40 px-3 py-2 text-xs text-ink">
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs text-ok underline hover:text-ok"
          >
            {__t('zamknij-0pdbt5')}</button>
        </div>
      )}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded border border-line-strong bg-raised/70 p-3">
          <div className="text-xs uppercase tracking-wider text-muted-ink">
            {__t('otagowane-zadania-wysokiego-priorytetu-r91um6')}</div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-warn">
            {overview.summaryStats.highPriorityTaggedTasksCount}
            <span className="text-xs font-normal text-muted-ink">
              / {overview.prioritizedQueue.length} {__t('zadan-w-kolejce-g7xtmd')}{' '}</span>
          </div>
          <div className="mt-1 text-xs text-muted-ink">
            {__t('podniesione-strumienie-ir54vh')}{' '}{overview.summaryStats.elevatedWorkstreamsCount}
          </div>
        </div>

        <div className="rounded border border-line-strong bg-raised/70 p-3">
          <div className="text-xs uppercase tracking-wider text-muted-ink">
            {__t('przeprocesowane-epizody-rl-zpax90')}</div>
          <div className="mt-1 font-mono text-lg font-semibold text-accent">
            {overview.summaryStats.totalRlEpisodesProcessed}
          </div>
          <div className="mt-1 text-xs text-muted-ink">
            {__t('rozwiazane-waskie-gardla-jsjc92')}{' '}{overview.summaryStats.totalBottlenecksResolvedHistorically}
          </div>
        </div>

        <div className="rounded border border-line-strong bg-raised/70 p-3">
          <div className="text-xs uppercase tracking-wider text-muted-ink">
            {__t('redukcja-czasu-oczekiwania-lead-time-3rtwgn')}</div>
          <div className="mt-1 font-mono text-lg font-semibold text-ok">
            -{overview.summaryStats.estimatedLeadTimeReductionPct}%
          </div>
          <div className="mt-1 text-xs text-muted-ink">
            {__t('sr-wynik-rl-czolowki-kolejki-7crwu8')}{' '}{overview.summaryStats.averageTopQueueQValue} {__t('pkt-s37xrc')}{' '}</div>
        </div>

        <div className="rounded border border-line-strong bg-raised/70 p-3">
          <div className="text-xs uppercase tracking-wider text-muted-ink">
            {__t('lider-archetypu-q-table-sbzdl4')}</div>
          <div className="mt-1 font-mono text-sm font-semibold text-accent truncate" title={overview.qTable[0]?.label ?? '—'}>
            {overview.qTable[0]?.label ?? '—'}
          </div>
          <div className="mt-1 font-mono text-xs text-ok">
            Q = {overview.qTable[0]?.qValueScore.toFixed(1) ?? '0.0'} / 100
          </div>
        </div>
      </div>

      {/* Main Content: Prioritized Bottleneck Queue (Left 7 cols) + Q-Table & Feedback Form (Right 5 cols) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Prioritized Execution Queue */}
        <div className="space-y-2 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink">
              {__t('kolejka-wykonawcza-uszeregowana-wg-rl-s071cx')}{overview.prioritizedQueue.length})
            </h4>
            <span className="text-xs text-muted-ink">
              {__t('kolejnosc-wykonania-1-najwyzszy-wplyw-g8mkqx')}</span>
          </div>

          <div className="overflow-hidden rounded border border-line-strong bg-raised/60">
            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line-strong bg-raised text-xs uppercase tracking-wider text-muted-ink">
                    <th className="px-2.5 py-2">#</th>
                    <th className="px-2.5 py-2">{__t('zadanie-strumien-pracy-cquym0')}</th>
                    <th className="px-2.5 py-2">{__t('odblokowania-lpwph5')}</th>
                    <th className="px-2.5 py-2 text-right">{__t('wynik-rl-6ujyzh')}</th>
                    <th className="px-2.5 py-2">{__t('priorytet-tagi-rl-2m89aq')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-strong/70">
                  {overview.prioritizedQueue.map((item, idx) => {
                    const isBottleneck = item.assignedHighPriorityTags.includes(
                      'rl:high-priority-bottleneck-resolver',
                    )
                    return (
                      <tr
                        key={`${item.targetKind}-${item.targetId}`}
                        className={`transition-colors ${
                          isBottleneck ? 'bg-warn/15 hover:bg-warn/30' : 'hover:bg-raised/60'
                        }`}
                      >
                        <td className="px-2.5 py-2.5 font-mono text-xs font-bold text-ink">
                          #{idx + 1}
                        </td>
                        <td className="px-2.5 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-ink">{item.title}</span>
                            <span className="rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-micro text-muted-ink">
                              {item.agentIdOrOwner}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-muted-ink">
                            {item.rationale}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 font-mono text-xs text-ink">
                          <div>{__t('strumienie-rrvfbm')}{' '}{item.downstreamDependentsCount}</div>
                          <div className="text-micro text-muted-ink">
                            {__t('blokery-d58sed')}{' '}{item.unresolvedBlockerMessagesCount}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono">
                          <span
                            className={`text-xs font-bold ${
                              isBottleneck ? 'text-warn' : 'text-ink'
                            }`}
                          >
                            {item.rlPriorityScore}
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-micro text-muted-ink">
                              {item.previousPriority} →{' '}
                              <strong
                                className={
                                  item.recommendedPriority === 'critical'
                                    ? 'text-danger'
                                    : item.recommendedPriority === 'high'
                                      ? 'text-warn'
                                      : 'text-ink'
                                }
                              >
                                {item.recommendedPriority}
                              </strong>
                            </span>
                            {item.assignedHighPriorityTags.map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center gap-0.5 rounded border border-warn bg-warn px-1.5 py-0.5 font-mono text-micro font-semibold text-on-accent"
                              >
                                <Tag className="h-2.5 w-2.5" />
                                {tag}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right: RL Q-Table & Feedback Recorder */}
        <div className="space-y-4 lg:col-span-5">
          {/* Bellman Q-Table */}
          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink">
              {__t('tablica-wartosci-q-archetypy-rozwiazywania-jcj36u')}</h4>
            <div className="mt-2 space-y-2">
              {overview.qTable.map((entry) => (
                <div
                  key={entry.archetypeId}
                  className="rounded border border-line-strong/90 bg-raised/70 p-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-ink">{entry.label}</span>
                    <span className="font-mono text-xs font-bold text-ok">
                      Q = {entry.qValueScore.toFixed(1)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-micro text-muted-ink">
                    <span>
                      {__t('skutecznosc-r8lve9')}{' '}<strong className="text-ink">{entry.historicalSuccessRatePct}%</strong> ({entry.bottlenecksResolvedCount} {__t('odblokowan-s21ie0')}{' '}{entry.historicalRunsCount} {__t('runow-7cezcn')}{' '}</span>
                    <span className="font-mono text-warn">{entry.assignedHighPriorityTag}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* RL Feedback Episode Form */}
          <form
            onSubmit={(e) => void handleRecordRlEpisode(e)}
            className="space-y-2.5 rounded border border-line-strong bg-raised/70 p-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-accent">
                {__t('zarejestruj-sygnal-nagrody-rl-z-l6fyst')}</h4>
              <span className="font-mono text-micro text-muted-ink">TD Update</span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs text-muted-ink">{__t('zadanie-z-kolejki-lbwz0c')}</span>
                <select aria-label={__t('zaktualizowano-q-table-dla-archetypu-21p5w5')}
                  value={selectedWorkstreamId}
                  onChange={(e) => setSelectedWorkstreamId(e.target.value)}
                  className="w-full rounded border border-line-strong bg-raised px-2 py-1 text-xs text-ink"
                >
                  {overview.prioritizedQueue.map((t) => (
                    <option key={t.targetId} value={t.targetId}>
                      {t.title} ({t.targetId})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs text-muted-ink">{__t('archetyp-zadania-6mjdwr')}</span>
                <select
                  value={selectedArchetypeId}
                  onChange={(e) => setSelectedArchetypeId(e.target.value)}
                  className="w-full rounded border border-line-strong bg-raised px-2 py-1 text-xs text-ink"
                >
                  {overview.qTable.map((opt) => (
                    <option key={opt.archetypeId} value={opt.archetypeId}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-xs text-muted-ink">{__t('rezultat-yewrga')}</span>
                <select
                  value={outcome}
                  onChange={(e) => {
                    const val = e.target.value as 'succeeded' | 'failed'
                    setOutcome(val)
                    setBottleneckResolved(val === 'succeeded')
                  }}
                  className="w-full rounded border border-line-strong bg-raised px-2 py-1 text-xs text-ink"
                >
                  <option value="succeeded">{__t('sukces-waskie-gardlo-rozwiazane-lv42md')}</option>
                  <option value="failed">{__t('niepowodzenie-zablokowane-xny3md')}</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs text-muted-ink">{__t('odblokowane-strumienie-ufwk87')}</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={unblockedCount}
                  onChange={(e) => setUnblockedCount(Number(e.target.value))}
                  className="w-full rounded border border-line-strong bg-raised px-2 py-1 font-mono text-xs text-ink"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs text-muted-ink">{__t('zuzyte-tokeny-fy1gme')}</span>
                <input
                  type="number"
                  min={10}
                  max={200000}
                  value={tokensUsed}
                  onChange={(e) => setTokensUsed(Number(e.target.value))}
                  className="w-full rounded border border-line-strong bg-raised px-2 py-1 font-mono text-xs text-ink"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={submittingRl}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-accent/60 bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent disabled:grayscale disabled:cursor-not-allowed"
            >
              <TrendingUp className="h-3.5 w-3.5" />
              {submittingRl
                ? __t('aktualizowanie-q-table-81m9vt')
                : __t('zapisz-epizod-rl-i-przelicz-navpe0')}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
