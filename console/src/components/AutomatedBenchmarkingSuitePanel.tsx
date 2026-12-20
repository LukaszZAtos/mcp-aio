import { __t } from '../lib/i18n'
import {
  Award,
  BarChart3,
  CheckCircle2,
  Cpu,
  Gauge,
  Layers,
  Play,
  RefreshCw,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  AgentBenchmarkScorecard,
  AutomatedBenchmarkingSuiteOverviewReport,
  AutomatedBenchmarkSuiteRunRecord,
  StandardizedBenchmarkDataset,
} from '../types'

interface AutomatedBenchmarkingSuitePanelProps {
  selectedSkillSlug: string | null
  refreshSignal: number
  onBenchmarkCompleted?: (summaryText: string) => void
}

function getBarWidthClass(pct: number): string {
  if (pct >= 96) return 'w-full'
  if (pct >= 90) return 'w-11/12'
  if (pct >= 84) return 'w-5/6'
  if (pct >= 76) return 'w-3/4'
  if (pct >= 65) return 'w-2/3'
  return 'w-1/2'
}

export function AutomatedBenchmarkingSuitePanel({
  selectedSkillSlug,
  refreshSignal,
  onBenchmarkCompleted,
}: AutomatedBenchmarkingSuitePanelProps) {
  const [overview, setOverview] = useState<AutomatedBenchmarkingSuiteOverviewReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [runningBenchmark, setRunningBenchmark] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('ds_mcp_code_refactor_v2')
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>('all')
  const [injectCurrentSkill, setInjectCurrentSkill] = useState<boolean>(true)
  const [inspectedAgentId, setInspectedAgentId] = useState<string | null>(null)

  const loadBenchmarkOverview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiRequest<{ overview: AutomatedBenchmarkingSuiteOverviewReport }>(
        '/api/evals/benchmarks',
      )
      setOverview(res.overview)
      if (res.overview.latestRun?.agentScorecards.length) {
        setInspectedAgentId(
          (prev) => prev ?? res.overview.latestRun?.agentScorecards[0]?.agentId ?? null,
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : __t('nie-udalo-sie-zaladowac-zestawu-vtn8qn'),
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBenchmarkOverview()
  }, [loadBenchmarkOverview, refreshSignal])

  async function handleRunStandardizedBenchmark() {
    setRunningBenchmark(true)
    setError(null)
    try {
      const res = await apiRequest<{
        benchmarkRun: AutomatedBenchmarkSuiteRunRecord
        overview: AutomatedBenchmarkingSuiteOverviewReport
      }>('/api/evals/benchmarks/run', {
        method: 'POST',
        body: {
          datasetId: selectedDatasetId,
          agentIds: selectedAgentFilter === 'all' ? undefined : [selectedAgentFilter],
          skillSlugOverride: injectCurrentSkill ? selectedSkillSlug : null,
        },
      })
      setOverview(res.overview)
      if (res.benchmarkRun.agentScorecards.length > 0) {
        setInspectedAgentId(res.benchmarkRun.agentScorecards[0]!.agentId)
      }
      onBenchmarkCompleted?.(
        __t('zakonczono-benchmark-0-1-sr-ekzgng', { 0: res.benchmarkRun.datasetName, 1: res.benchmarkRun.benchmarkRunId, 2: res.benchmarkRun.avgAccuracyScorePct, 3: res.benchmarkRun.avgTokenEfficiencyScorePct, 4: res.benchmarkRun.topPerformerAgentName }),
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : __t('blad-podczas-wykonywania-standaryzowanego-benchm-4dh463'),
      )
    } finally {
      setRunningBenchmark(false)
    }
  }

  const activeDataset: StandardizedBenchmarkDataset | null =
    overview?.datasets.find((d) => d.datasetId === selectedDatasetId) ??
    overview?.datasets[0] ??
    null

  const latestRun = overview?.latestRun ?? null
  const inspectedScorecard: AgentBenchmarkScorecard | null =
    latestRun?.agentScorecards.find((c) => c.agentId === inspectedAgentId) ??
    latestRun?.agentScorecards[0] ??
    null

  return (
    <section className="bg-surface border border-line rounded-lg overflow-hidden space-y-0">
      {/* Header Bar */}
      <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Gauge className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-semibold text-ink">
              {__t('automated-benchmarking-suite-standaryzowane-zbio-pwok5v')}</h2>
          </div>
          <p className="text-xs text-muted-ink mt-0.5">
            {__t('uruchamia-standaryzowane-zbiory-testowe-przeciwk-4t2jr9')}</p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadBenchmarkOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{__t('odswiez-wyniki-up0g3n')}</span>
          </button>

          <button
            type="button"
            disabled={runningBenchmark || loading}
            onClick={() => void handleRunStandardizedBenchmark()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>
              {runningBenchmark
                ? __t('wykonywanie-benchmarku-lbn61m')
                : __t('uruchom-standaryzowany-benchmark-ezabdh')}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-4 p-3 rounded-md bg-danger/10 border border-danger/30 text-xs text-ink">
          {error}
        </div>
      )}

      {overview && (
        <div className="p-4 space-y-5">
          {/* 4 KPI Summary Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-md border border-line bg-raised/60">
              <div className="text-xs text-muted-ink">
                {__t('srednia-dokladnosc-floty-accuracy-n1wt0w')}</div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xl font-bold font-mono tabular-nums text-ok">
                  {overview.summary.fleetAvgAccuracyPct}%
                </span>
                <span className="text-xs font-mono text-muted-ink">
                  {overview.summary.standardizedDatasetsCount} {__t('zbiory-ai-njbxfz')}{' '}{overview.summary.registeredAgentsCount} {__t('agentow-f9z548')}{' '}</span>
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-line bg-raised/60">
              <div className="text-xs text-muted-ink">
                {__t('wydajnosc-tokenowa-token-efficiency-99melu')}</div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xl font-bold font-mono tabular-nums text-accent">
                  {overview.summary.fleetAvgTokenEfficiencyPct}%
                </span>
                <span className="text-xs font-mono text-muted-ink">
                  {__t('zaoszczedzono-rd4mnb')}{overview.summary.totalBaselineTokensSaved} tok
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-line bg-raised/60">
              <div className="text-xs text-muted-ink">
                {__t('zlozony-indeks-benchmarku-zrdjoq')}</div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xl font-bold font-mono tabular-nums text-ink">
                  {overview.summary.fleetCompositeScore} / 100
                </span>
                <span className="text-xs font-mono text-muted-ink">
                  {__t('przebiegi-jo87p0')}{' '}{overview.summary.totalBenchmarkRunsCount}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-line bg-raised/60">
              <div className="text-xs text-muted-ink">
                {__t('lider-rankingu-dokladnosci-i-tokenow-hzz27t')}</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-ink truncate" title={overview.summary.topRankedAgentName}>
                  {overview.summary.topRankedAgentName}
                </span>
                <span className="text-xs font-mono text-ok shrink-0">
                  {overview.summary.topRankedAgentId}
                </span>
              </div>
            </div>
          </div>

          {/* Benchmark Configuration Bar & Dataset Selector */}
          <div className="p-3.5 rounded-md border border-line bg-raised/50 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="benchmark-dataset-select"
                  className="block text-xs font-medium text-ink mb-1"
                >
                  {__t('standaryzowany-zbior-ewaluacyjny-ai-d0xasl')}</label>
                <select aria-label={__t('standaryzowany-zbior-ewaluacyjny-ai-d0xasl')}
                  id="benchmark-dataset-select"
                  value={selectedDatasetId}
                  onChange={(e) => setSelectedDatasetId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                >
                  {overview.datasets.map((ds) => (
                    <option key={ds.datasetId} value={ds.datasetId}>
                      {ds.name} ({ds.testCases.length} {__t('przypadki-baza-v3zy42')}{' '}{ds.baselineTokensTotal} tok)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="benchmark-agent-select"
                  className="block text-xs font-medium text-ink mb-1"
                >
                  {__t('zakres-testowanych-agentow-av3tnd')}</label>
                <select aria-label={__t('zakres-testowanych-agentow-av3tnd')}
                  id="benchmark-agent-select"
                  value={selectedAgentFilter}
                  onChange={(e) => setSelectedAgentFilter(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                >
                  <option value="all">
                    {__t('wszyscy-zarejestrowani-agenci-39pyik')}{overview.agentLeaderboard.length} {__t('agentow-uh5loz')}{' '}</option>
                  {overview.agentLeaderboard.map((ag) => (
                    <option key={ag.agentId} value={ag.agentId}>
                      {__t('tylko-6t1ggm')}{' '}{ag.agentName} ({ag.agentId})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end">
                <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer pb-1.5">
                  <input
                    type="checkbox"
                    checked={injectCurrentSkill}
                    onChange={(e) => setInjectCurrentSkill(e.target.checked)}
                    className="rounded border-line"
                  />
                  <span>
                    {__t('wstrzyknij-aktywny-skill-x0ggdi')}{selectedSkillSlug ?? __t('brak-vgti7p')}{__t('do-kontekstu-ewaluacji-cned4q')}{' '}</span>
                </label>
              </div>
            </div>

            {activeDataset && (
              <div className="pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs text-ink">
                <div>
                  <span className="font-semibold text-ink">
                    {activeDataset.name}
                  </span>{' '}
                  · {activeDataset.description}
                </div>
                <div className="min-w-0 max-w-full break-words font-mono text-xs text-muted-ink">
                  {__t('prog-accuracy-36anqw')}{' '}{activeDataset.targetAccuracyThresholdPct}{__t('budzet-bazowy-ot6fjf')}{' '}
                  {activeDataset.baselineTokensTotal} {__t('tok-rekomendowane-skille-82ut4n')}{' '}
                  {activeDataset.recommendedSkillSlugs.join(', ')}
                </div>
              </div>
            )}
          </div>

          {/* 2-Column Split: Registered Agents Leaderboard & Case-by-Case Execution Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left Column: Agent Accuracy & Token Efficiency Leaderboard */}
            <div className="lg:col-span-7 border border-line rounded-md overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-line bg-raised/70 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Award className="w-3.5 h-3.5 text-warn" />
                  <h3 className="text-xs font-semibold text-ink">
                    {__t('karta-wynikow-zarejestrowanych-agentow-najnowszy-ozohf7')}{' '}{latestRun?.datasetName})
                  </h3>
                </div>
                {latestRun && (
                  <span className="text-xs font-mono text-muted-ink">
                    SHA-256: {latestRun.receiptSha256.slice(0, 12)}…
                  </span>
                )}
              </div>

              <div tabIndex={0} className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line text-xs text-muted-ink bg-raised/40">
                      <th className="py-2 px-3">{__t('zarejestrowany-agent-ix379w')}</th>
                      <th className="py-2 px-3 font-mono text-right">{__t('ui.cases')}</th>
                      <th className="py-2 px-3 font-mono text-right">{__t('accuracy-bile9y')}</th>
                      <th className="py-2 px-3 font-mono text-right">{__t('token-efficiency-2vfws3')}</th>
                      <th className="py-2 px-3 font-mono text-right">{__t('zuzyte-tokeny-ogipzs')}</th>
                      <th className="py-2 px-3 font-mono text-right">{__t('wynik-zlozony-b0xz4g')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {(latestRun?.agentScorecards ?? []).map((card) => {
                      const isSelected = card.agentId === inspectedScorecard?.agentId
                      return (
                        <tr
                          key={card.agentId}
                          onClick={() => setInspectedAgentId(card.agentId)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-accent-soft/80'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-ink">
                              {card.agentName}
                            </div>
                            <div className="text-xs font-mono text-muted-ink">
                              {card.agentId} · {card.mountedSkillSlugs.length} {__t('skille-w03fs9')}{' '}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                            {card.casesPassedCount}/{card.totalCasesCount}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                            <div className="inline-flex items-center gap-2">
                              <div className="w-12 h-1.5 rounded-full bg-raised overflow-hidden">
                                <div
                                  className={`h-full bg-ok ${getBarWidthClass(
                                    card.accuracyScorePct,
                                  )}`}
                                />
                              </div>
                              <span className="font-semibold text-ok">
                                {card.accuracyScorePct}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                            <div className="inline-flex items-center gap-2">
                              <div className="w-12 h-1.5 rounded-full bg-raised overflow-hidden">
                                <div
                                  className={`h-full bg-accent ${getBarWidthClass(
                                    card.tokenEfficiencyScorePct,
                                  )}`}
                                />
                              </div>
                              <span className="font-semibold text-accent">
                                {card.tokenEfficiencyScorePct}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                            <span className="text-ink font-semibold">
                              {card.totalTokensUsed}
                            </span>{' '}
                            <span className="text-xs text-ok">
                              (-{card.tokensSavedVsBaseline})
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right font-bold text-ink">
                            {card.compositeBenchmarkScore}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right Column: Per-Agent Standardized Test Cases Breakdown */}
            <div className="lg:col-span-5 border border-line rounded-md overflow-hidden flex flex-col">
              <div className="px-3.5 py-2.5 border-b border-line bg-raised/70 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-3.5 h-3.5 text-accent" />
                  <h3 className="text-xs font-semibold text-ink">
                    {__t('dowody-przypadkow-testowych-juuua4')}{' '}{inspectedScorecard?.agentName ?? '—'}
                  </h3>
                </div>
                {inspectedScorecard && (
                  <span className="text-xs font-mono text-muted-ink">
                    {inspectedScorecard.tokensPerAccuracyPoint} {__t('tok-pkt-acc-7lr46i')}{' '}</span>
                )}
              </div>

              {inspectedScorecard ? (
                <div className="p-3.5 space-y-2.5 flex-1">
                  <div className="text-xs font-mono text-muted-ink flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line">
                    <span>
                      {__t('zamontowane-skille-hygpho')}{' '}{inspectedScorecard.mountedSkillSlugs.join(', ') || __t('brak-vgti7p')}
                    </span>
                    <span>
                      {__t('sr-latencja-9sjza5')}{' '}{inspectedScorecard.avgLatencyMs} {__t('ms-status-xd597w')}{' '}
                      {inspectedScorecard.verdict}
                    </span>
                  </div>

                  {inspectedScorecard.caseExecutions.map((ce) => (
                    <div
                      key={ce.caseId}
                      className="p-2.5 rounded border border-line bg-raised/50 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-ink">
                          <CheckCircle2 className="w-3.5 h-3.5 text-ok shrink-0" />
                          <span>{ce.caseTitle}</span>
                        </div>
                        <span className="font-mono tabular-nums text-xs text-ok shrink-0">
                          {__t('acc-y7klq8')}{' '}{ce.accuracyScorePct}% · -{ce.tokenSavingsPct}% tok
                        </span>
                      </div>
                      <p className="text-xs text-ink">
                        {ce.verificationEvidence}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-micro font-mono text-muted-ink">
                        <span>{__t('narzedzia-b1huiz')}{' '}{ce.invokedTools.join(' → ')}</span>
                        <span>
                          {ce.tokensUsed}/{ce.baselineTokens} tok · {ce.latencyMs} ms
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-6 text-xs text-muted-ink">
                  {__t('wybierz-agenta-z-tabeli-po-ffbdf3')}</div>
              )}
            </div>
          </div>

          {/* Historical Benchmark Runs Footer Log */}
          {overview.runHistory.length > 0 && (
            <div className="pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-ink">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-ok" />
                <span>
                  {__t('ostatni-przebieg-ccih9h')}{' '}{overview.runHistory[0]!.benchmarkRunId} ({overview.runHistory[0]!.datasetName}) ·{' '}
                  {formatTimestamp(overview.runHistory[0]!.completedAt)}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <Cpu className="w-3 h-3" /> {__t('lider-k0inox')}{' '}{overview.runHistory[0]!.topPerformerAgentId}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Zap className="w-3 h-3" /> {__t('zaoszczedzono-q2pbjp')}{overview.runHistory[0]!.totalTokensSavedVsBaseline} tok
                </span>
                <span className="inline-flex items-center gap-1">
                  <Layers className="w-3 h-3" /> {__t('historia-przebiegow-xylh1s')}{' '}{overview.runHistory.length}
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
