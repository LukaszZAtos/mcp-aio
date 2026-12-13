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
          : 'Nie udało się załadować zestawu Automated Benchmarking Suite.',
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
        `Zakończono benchmark "${res.benchmarkRun.datasetName}" (${res.benchmarkRun.benchmarkRunId}): śr. Accuracy ${res.benchmarkRun.avgAccuracyScorePct}% · śr. Token Efficiency ${res.benchmarkRun.avgTokenEfficiencyScorePct}% · Lider: ${res.benchmarkRun.topPerformerAgentName}.`,
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Błąd podczas wykonywania standaryzowanego benchmarku AI.',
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
              Automated Benchmarking Suite — Standaryzowane Zbiory Ewaluacyjne AI (Accuracy & Token Efficiency)
            </h2>
          </div>
          <p className="text-xs text-muted-ink mt-0.5">
            Uruchamia standaryzowane zbiory testowe przeciwko zarejestrowanym agentom w celu punktacji dokładności wykonania (Accuracy %) oraz oszczędności tokenów względem linii bazowej.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadBenchmarkOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Odśwież wyniki</span>
          </button>

          <button
            type="button"
            disabled={runningBenchmark || loading}
            onClick={() => void handleRunStandardizedBenchmark()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>
              {runningBenchmark
                ? 'Wykonywanie benchmarku…'
                : 'Uruchom Standaryzowany Benchmark'}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-4 p-3 rounded-md bg-danger/10 border border-danger/30 text-xs text-danger">
          {error}
        </div>
      )}

      {overview && (
        <div className="p-4 space-y-5">
          {/* 4 KPI Summary Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-md border border-line bg-raised/60">
              <div className="text-xs text-muted-ink">
                Średnia Dokładność Floty (Accuracy)
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xl font-bold font-mono tabular-nums text-ok">
                  {overview.summary.fleetAvgAccuracyPct}%
                </span>
                <span className="text-[11px] font-mono text-muted-ink">
                  {overview.summary.standardizedDatasetsCount} zbiory AI · {overview.summary.registeredAgentsCount} agentów
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-line bg-raised/60">
              <div className="text-xs text-muted-ink">
                Wydajność Tokenowa (Token Efficiency)
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xl font-bold font-mono tabular-nums text-accent">
                  {overview.summary.fleetAvgTokenEfficiencyPct}%
                </span>
                <span className="text-[11px] font-mono text-muted-ink">
                  Zaoszczędzono -{overview.summary.totalBaselineTokensSaved} tok
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-line bg-raised/60">
              <div className="text-xs text-muted-ink">
                Złożony Indeks Benchmarku
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xl font-bold font-mono tabular-nums text-ink">
                  {overview.summary.fleetCompositeScore} / 100
                </span>
                <span className="text-[11px] font-mono text-muted-ink">
                  Przebiegi: {overview.summary.totalBenchmarkRunsCount}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-line bg-raised/60">
              <div className="text-xs text-muted-ink">
                Lider Rankingu Dokładności i Tokenów
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-ink truncate">
                  {overview.summary.topRankedAgentName}
                </span>
                <span className="text-[11px] font-mono text-ok shrink-0">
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
                  className="block text-[11px] font-medium text-ink mb-1"
                >
                  Standaryzowany Zbiór Ewaluacyjny AI
                </label>
                <select
                  id="benchmark-dataset-select"
                  value={selectedDatasetId}
                  onChange={(e) => setSelectedDatasetId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                >
                  {overview.datasets.map((ds) => (
                    <option key={ds.datasetId} value={ds.datasetId}>
                      {ds.name} ({ds.testCases.length} przypadki · baza {ds.baselineTokensTotal} tok)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="benchmark-agent-select"
                  className="block text-[11px] font-medium text-ink mb-1"
                >
                  Zakres Testowanych Agentów
                </label>
                <select
                  id="benchmark-agent-select"
                  value={selectedAgentFilter}
                  onChange={(e) => setSelectedAgentFilter(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                >
                  <option value="all">
                    Wszyscy zarejestrowani agenci ({overview.agentLeaderboard.length} agentów)
                  </option>
                  {overview.agentLeaderboard.map((ag) => (
                    <option key={ag.agentId} value={ag.agentId}>
                      Tylko: {ag.agentName} ({ag.agentId})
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
                    Wstrzyknij aktywny skill ({selectedSkillSlug ?? 'brak'}) do kontekstu ewaluacji
                  </span>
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
                <div className="font-mono text-[11px] text-muted-ink shrink-0">
                  Próg Accuracy: {activeDataset.targetAccuracyThresholdPct}% · Budżet bazowy:{' '}
                  {activeDataset.baselineTokensTotal} tok · Rekomendowane skille:{' '}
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
                    Karta Wyników Zarejestrowanych Agentów (Najnowszy Przebieg: {latestRun?.datasetName})
                  </h3>
                </div>
                {latestRun && (
                  <span className="text-[11px] font-mono text-muted-ink">
                    SHA-256: {latestRun.receiptSha256.slice(0, 12)}…
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line text-[11px] text-muted-ink bg-raised/40">
                      <th className="py-2 px-3">Zarejestrowany Agent</th>
                      <th className="py-2 px-3 font-mono text-right">Przypadki</th>
                      <th className="py-2 px-3 font-mono text-right">Accuracy (%)</th>
                      <th className="py-2 px-3 font-mono text-right">Token Efficiency</th>
                      <th className="py-2 px-3 font-mono text-right">Zużyte Tokeny</th>
                      <th className="py-2 px-3 font-mono text-right">Wynik Złożony</th>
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
                            <div className="text-[11px] font-mono text-muted-ink">
                              {card.agentId} · {card.mountedSkillSlugs.length} skille
                            </div>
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
                            <span className="text-[11px] text-ok">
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
                    Dowody Przypadków Testowych: {inspectedScorecard?.agentName ?? '—'}
                  </h3>
                </div>
                {inspectedScorecard && (
                  <span className="text-[11px] font-mono text-muted-ink">
                    {inspectedScorecard.tokensPerAccuracyPoint} tok / pkt acc
                  </span>
                )}
              </div>

              {inspectedScorecard ? (
                <div className="p-3.5 space-y-2.5 flex-1">
                  <div className="text-[11px] font-mono text-muted-ink flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line">
                    <span>
                      Zamontowane skille: {inspectedScorecard.mountedSkillSlugs.join(', ') || 'brak'}
                    </span>
                    <span>
                      Śr. latencja: {inspectedScorecard.avgLatencyMs} ms · Status:{' '}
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
                        <span className="font-mono tabular-nums text-[11px] text-ok shrink-0">
                          Acc: {ce.accuracyScorePct}% · -{ce.tokenSavingsPct}% tok
                        </span>
                      </div>
                      <p className="text-[11px] text-ink">
                        {ce.verificationEvidence}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-muted-ink">
                        <span>Narzędzia: {ce.invokedTools.join(' → ')}</span>
                        <span>
                          {ce.tokensUsed}/{ce.baselineTokens} tok · {ce.latencyMs} ms
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-6 text-xs text-muted-ink">
                  Wybierz agenta z tabeli po lewej stronie, aby wyświetlić szczegółowe dowody wykonania przypadków ewaluacyjnych.
                </div>
              )}
            </div>
          </div>

          {/* Historical Benchmark Runs Footer Log */}
          {overview.runHistory.length > 0 && (
            <div className="pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted-ink">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-ok" />
                <span>
                  Ostatni przebieg: {overview.runHistory[0]!.benchmarkRunId} ({overview.runHistory[0]!.datasetName}) ·{' '}
                  {formatTimestamp(overview.runHistory[0]!.completedAt)}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <Cpu className="w-3 h-3" /> Lider: {overview.runHistory[0]!.topPerformerAgentId}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Zap className="w-3 h-3" /> Zaoszczędzono: -{overview.runHistory[0]!.totalTokensSavedVsBaseline} tok
                </span>
                <span className="inline-flex items-center gap-1">
                  <Layers className="w-3 h-3" /> Historia przebiegów: {overview.runHistory.length}
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
