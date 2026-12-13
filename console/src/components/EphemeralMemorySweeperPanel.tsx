import React, { useCallback, useEffect, useState } from 'react'
import {
  Archive,
  Clock,
  Filter,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react'
import { apiRequest } from '../lib/api'
import type {
  ArchivedKnowledgeNodeRecord,
  EphemeralMemorySweeperOverview,
  EphemeralSweeperCycleLog,
  GraphMemoryUtilityEvaluation,
  NodeUtilityClassification,
} from '../types'

interface EphemeralMemorySweeperPanelProps {
  onSweeperActionCompleted?: () => void
}

const CLASSIFICATION_BADGES: Record<
  NodeUtilityClassification,
  { label: string; badgeClass: string }
> = {
  high_utility_anchor: {
    label: 'WYSOKA UŻYTECZNOŚĆ (KOTWICA)',
    badgeClass: 'border-emerald-800/70 bg-emerald-950/60 text-emerald-300',
  },
  moderate_utility: {
    label: 'UMIARKOWANA UŻYTECZNOŚĆ',
    badgeClass: 'border-sky-800/70 bg-sky-950/60 text-sky-300',
  },
  low_utility_ephemeral: {
    label: 'NISKA UŻYTECZNOŚĆ (DO ARCHIWUM)',
    badgeClass: 'border-amber-800/70 bg-amber-950/60 text-amber-300',
  },
}

export const EphemeralMemorySweeperPanel: React.FC<EphemeralMemorySweeperPanelProps> = ({
  onSweeperActionCompleted,
}) => {
  const [overview, setOverview] = useState<EphemeralMemorySweeperOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [sweeping, setSweeping] = useState(false)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [togglingPinKey, setTogglingPinKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const [thresholdInput, setThresholdInput] = useState<number>(38)
  const [idleWindowInput, setIdleWindowInput] = useState<number>(30)
  const [tierFilter, setTierFilter] = useState<'all' | NodeUtilityClassification | 'pinned'>('all')
  const [subView, setSubView] = useState<'nodes' | 'archive' | 'history'>('nodes')
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null)

  const loadOverview = useCallback(async () => {
    setError(null)
    try {
      const data = await apiRequest<EphemeralMemorySweeperOverview>('/api/workspace/memory-sweeper')
      setOverview(data)
      setThresholdInput(data.config.utilityThreshold)
      setIdleWindowInput(data.config.idleWindowSeconds)
      if (!selectedNodeKey && data.evaluatedNodes.length > 0) {
        setSelectedNodeKey(data.evaluatedNodes[0]!.memoryKey)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać stanu Ephemeral Memory Sweeper.')
    } finally {
      setLoading(false)
    }
  }, [selectedNodeKey])

  useEffect(() => {
    void loadOverview()
  }, [loadOverview])

  const handleRunSweep = async (dryRun: boolean) => {
    setSweeping(true)
    setError(null)
    setToast(null)
    try {
      const res = await apiRequest<{
        cycleLog: EphemeralSweeperCycleLog
        archivedInCycle: ArchivedKnowledgeNodeRecord[]
        overview: EphemeralMemorySweeperOverview
      }>('/api/workspace/memory-sweeper/sweep', {
        method: 'POST',
        body: {
          utilityThreshold: thresholdInput,
          forceWhenBusy: true,
          mode: dryRun ? 'dry_run_scan' : 'manual_sweep',
        },
      })
      setOverview(res.overview)
      setToast(res.cycleLog.summary)
      if (!dryRun && onSweeperActionCompleted) {
        onSweeperActionCompleted()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wykonać cyklu Ephemeral Memory Sweeper.')
    } finally {
      setSweeping(false)
    }
  }

  const handleRestoreNode = async (archive: ArchivedKnowledgeNodeRecord) => {
    setRestoringId(archive.archiveId)
    setError(null)
    setToast(null)
    try {
      const res = await apiRequest<{
        restored: ArchivedKnowledgeNodeRecord
        overview: EphemeralMemorySweeperOverview
      }>(`/api/workspace/memory-sweeper/restore/${encodeURIComponent(archive.archiveId)}`, {
        method: 'POST',
        body: {},
      })
      setOverview(res.overview)
      setToast(
        `Przywrócono węzeł "${res.restored.memoryKey}" do aktywnego okna kontekstowego wraz z ${res.restored.incidentEdgesSnapshot.length} krawędziami grafu.`,
      )
      if (onSweeperActionCompleted) {
        onSweeperActionCompleted()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przywrócić węzła z archiwum.')
    } finally {
      setRestoringId(null)
    }
  }

  const handleTogglePin = async (memoryKey: string) => {
    setTogglingPinKey(memoryKey)
    setError(null)
    try {
      const res = await apiRequest<{
        memoryKey: string
        pinnedExempt: boolean
        overview: EphemeralMemorySweeperOverview
      }>('/api/workspace/memory-sweeper/toggle-pin', {
        method: 'POST',
        body: { memoryKey },
      })
      setOverview(res.overview)
      setToast(
        res.pinnedExempt
          ? `Węzeł "${memoryKey}" przypięty — chroniony przed archiwizacją w okresach bezczynności.`
          : `Węzeł "${memoryKey}" odpięty — podlega ponownej ocenie użyteczności.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić statusu przypięcia węzła.')
    } finally {
      setTogglingPinKey(null)
    }
  }

  const handleSaveConfig = async () => {
    setError(null)
    try {
      const updated = await apiRequest<EphemeralMemorySweeperOverview>('/api/workspace/memory-sweeper/config', {
        method: 'PATCH',
        body: {
          utilityThreshold: thresholdInput,
          idleWindowSeconds: idleWindowInput,
        },
      })
      setOverview(updated)
      setToast(
        `Zapisano politykę Sweepera: próg użyteczności < ${updated.config.utilityThreshold} pkt, okno bezczynności >= ${updated.config.idleWindowSeconds}s.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać konfiguracji Sweepera.')
    }
  }

  if (loading && !overview) {
    return (
      <div className="rounded border border-slate-800 bg-slate-900/50 p-6 text-xs text-slate-400">
        Analizowanie grafu wiedzy i obliczanie wieloczynnikowej użyteczności węzłów pamięci...
      </div>
    )
  }

  if (!overview) {
    return (
      <div className="rounded border border-rose-900/60 bg-rose-950/30 p-4 text-xs text-rose-300">
        {error ?? 'Brak danych Ephemeral Memory Sweeper.'}
      </div>
    )
  }

  const filteredNodes = overview.evaluatedNodes.filter((n) => {
    if (tierFilter === 'all') return true
    if (tierFilter === 'pinned') return n.pinnedExempt
    return n.classification === tierFilter
  })

  const selectedNode: GraphMemoryUtilityEvaluation | null =
    overview.evaluatedNodes.find((n) => n.memoryKey === selectedNodeKey) ??
    filteredNodes[0] ??
    null

  const activeArchivedNodes = overview.archivedNodes.filter((a) => !a.restoredAt)

  return (
    <div className="space-y-4">
      {/* Top Banner & Action Bar */}
      <div className="rounded border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                Ephemeral Memory Sweeper — Optymalizator Aktywnego Okna Kontekstowego
              </h2>
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  overview.systemIdleStatus.isIdle
                    ? 'border-emerald-700/70 bg-emerald-950/60 text-emerald-300'
                    : 'border-amber-700/70 bg-amber-950/60 text-amber-300'
                }`}
              >
                <Clock className="h-3 w-3" />
                {overview.systemIdleStatus.isIdle
                  ? `IDLE (${overview.systemIdleStatus.secondsSinceLastActivity}s bezczynności — gotowy do archiwizacji)`
                  : `ZAJĘTY (${overview.systemIdleStatus.activeDojoRunsCount} aktywnych przebiegów Dojo)`}
              </span>
            </div>
            <p className="max-w-3xl text-xs text-slate-400">
              Identyfikuje i archiwizuje węzły wiedzy o niskiej użyteczności (niski stopień grafu, wysoki rozpad
              czasowy, brak referencji w przebiegach Dojo i celach) w okresach bezczynności, utrzymując zwinne
              okno kontekstowe dla szybkiego wnioskowania agentów.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={sweeping}
              onClick={() => void handleRunSweep(true)}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <Filter className="h-3.5 w-3.5 text-sky-400" />
              Symulacja (Dry-Run)
            </button>
            <button
              type="button"
              disabled={sweeping}
              onClick={() => void handleRunSweep(false)}
              className="inline-flex items-center gap-1.5 rounded border border-sky-500/60 bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-500 disabled:opacity-50"
            >
              <Archive className="h-3.5 w-3.5" />
              {sweeping
                ? 'Archiwizowanie...'
                : `Archiwizuj Niską Użyteczność (${overview.activeWindowStats.lowUtilityCandidateCount})`}
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              title="Odśwież ocenę użyteczności"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded border border-rose-800/70 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}
        {toast && (
          <div className="mt-3 flex items-center justify-between rounded border border-emerald-800/70 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-[11px] text-emerald-400 underline hover:text-emerald-200"
            >
              Zamknij
            </button>
          </div>
        )}

        {/* KPI Metric Strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Aktywne Okno Kontekstowe
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-slate-100">
              {overview.activeWindowStats.totalActiveMemoryTokens.toLocaleString()}
              <span className="text-xs font-normal text-slate-400">
                / {overview.config.maxActiveContextTokenTarget.toLocaleString()} tok
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              {overview.activeWindowStats.totalActiveNodes} aktywnych węzłów wiedzy
            </div>
          </div>

          <div className="rounded border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Kandydaci Niskiej Użyteczności
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-amber-300">
              {overview.activeWindowStats.lowUtilityCandidateCount}
              <span className="text-xs font-normal text-slate-400">
                węzłów (&lt; {overview.config.utilityThreshold} pkt)
              </span>
            </div>
            <div className="mt-1 text-[11px] text-amber-400/90">
              Do odzyskania: {overview.activeWindowStats.potentialReclaimableTokens} tok
            </div>
          </div>

          <div className="rounded border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Sprawność Okna Kontekstowego
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-sky-300">
              {overview.activeWindowStats.contextLeanEfficiencyPct}%
              <span className="text-xs font-normal text-slate-400">lean efficiency</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Kotwice wysokiej użyteczności: {overview.activeWindowStats.highUtilityCount}
            </div>
          </div>

          <div className="rounded border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Zimne Archiwum Grafu
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-emerald-300">
              {overview.activeWindowStats.totalArchivedNodesCount}
              <span className="text-xs font-normal text-slate-400">zarchiwizowanych węzłów</span>
            </div>
            <div className="mt-1 text-[11px] text-emerald-400/90">
              Łącznie odzyskano: {overview.activeWindowStats.cumulativeTokensReclaimed} tok
            </div>
          </div>

          <div className="rounded border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Polityka Bezczynności (Idle)
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <label className="text-[11px] text-slate-400">
                Próg pkt:
                <input
                  type="number"
                  min={10}
                  max={85}
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(Number(e.target.value))}
                  className="ml-1 w-14 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-xs text-slate-100"
                />
              </label>
              <label className="text-[11px] text-slate-400">
                Idle(s):
                <input
                  type="number"
                  min={5}
                  max={3600}
                  value={idleWindowInput}
                  onChange={(e) => setIdleWindowInput(Number(e.target.value))}
                  className="ml-1 w-14 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-xs text-slate-100"
                />
              </label>
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
              >
                Zapisz
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubView('nodes')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subView === 'nodes'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
            }`}
          >
            Macierz Użyteczności Węzłów ({overview.evaluatedNodes.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('archive')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subView === 'archive'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
            }`}
          >
            Zimne Archiwum Kontekstu ({activeArchivedNodes.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('history')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subView === 'history'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
            }`}
          >
            Dziennik Cykli Sweepera ({overview.sweepHistory.length})
          </button>
        </div>

        {subView === 'nodes' && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-400">Filtr warstwy:</span>
            {(
              [
                ['all', 'Wszystkie'],
                ['low_utility_ephemeral', 'Niska użyteczność'],
                ['moderate_utility', 'Umiarkowana'],
                ['high_utility_anchor', 'Wysoka'],
                ['pinned', 'Przypięte'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTierFilter(val)}
                className={`rounded px-2 py-1 text-[11px] ${
                  tierFilter === val
                    ? 'bg-slate-800 text-sky-300 font-semibold border border-slate-700'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Subview 1: Active Graph Memory Utility Matrix + Inspector */}
      {subView === 'nodes' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <div className="overflow-hidden rounded border border-slate-800 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="px-3 py-2.5">Węzeł Wiedzy (Klucz)</th>
                      <th className="px-3 py-2.5 text-right">Użyteczność</th>
                      <th className="px-3 py-2.5 text-right">Stopień Grafu</th>
                      <th className="px-3 py-2.5 text-right">Ref. Wykonań</th>
                      <th className="px-3 py-2.5 text-right">Tokeny</th>
                      <th className="px-3 py-2.5">Klasyfikacja</th>
                      <th className="px-3 py-2.5 text-right">Ochrona</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredNodes.map((node) => {
                      const isSelected = selectedNode?.memoryKey === node.memoryKey
                      const isPinned = node.pinnedExempt
                      const badge = CLASSIFICATION_BADGES[node.classification]
                      return (
                        <tr
                          key={node.memoryKey}
                          onClick={() => setSelectedNodeKey(node.memoryKey)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-sky-950/40' : 'hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="px-3 py-2.5">
                            <div className="font-mono text-xs font-medium text-slate-100">
                              {node.memoryKey}
                            </div>
                            <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                              {node.valueExcerpt}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">
                            <span
                              className={`font-semibold ${
                                node.utilityScore < overview.config.utilityThreshold
                                  ? 'text-amber-300'
                                  : 'text-emerald-300'
                              }`}
                            >
                              {node.utilityScore}
                            </span>
                            <span className="text-[11px] text-slate-500"> / 100</span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                            {node.graphDegree} kraw.
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                            {node.executionReferencesCount} ref.
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                            {node.estimatedTokens}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${badge.badgeClass}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td
                            className="px-3 py-2.5 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={togglingPinKey === node.memoryKey}
                              onClick={() => void handleTogglePin(node.memoryKey)}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] ${
                                isPinned
                                  ? 'border-indigo-700/80 bg-indigo-950/60 text-indigo-200 hover:bg-indigo-900/60'
                                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                              }`}
                              title={
                                isPinned
                                  ? 'Odepnij węzeł (zezwól na archiwizację)'
                                  : 'Przypnij węzeł (chroń przed archiwizacją)'
                              }
                            >
                              {isPinned ? (
                                <>
                                  <PinOff className="h-3 w-3" /> Chroniony
                                </>
                              ) : (
                                <>
                                  <Pin className="h-3 w-3" /> Przypnij
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                    {filteredNodes.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-400">
                          Brak węzłów pamięci spełniających wybrane kryterium warstwy użyteczności.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right Inspector: 4-Factor Utility Breakdown */}
          <div className="lg:col-span-4">
            {selectedNode ? (
              <div className="space-y-3 rounded border border-slate-800 bg-slate-900/70 p-4">
                <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">
                      Inspektor Użyteczności Węzła Grafu
                    </div>
                    <h3 className="mt-0.5 font-mono text-sm font-semibold text-slate-100">
                      {selectedNode.memoryKey}
                    </h3>
                  </div>
                  <span className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs font-semibold text-sky-300">
                    {selectedNode.utilityScore} pkt
                  </span>
                </div>

                {/* 4-Factor Utility Breakdown */}
                <div className="space-y-2 text-xs">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Składowe Oceny Użyteczności (4-Factor Utility)
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">1. Centralność w Grafie Wiedzy (max 35)</span>
                      <span className="font-mono text-slate-200">
                        {selectedNode.breakdown.graphDegreeScore} / 35
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-slate-800">
                      <div
                        className="h-full bg-sky-500"
                        style={{
                          width: `${Math.min(100, (selectedNode.breakdown.graphDegreeScore / 35) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">2. Świeżość Czasowa / Recency Decay (max 25)</span>
                      <span className="font-mono text-slate-200">
                        {selectedNode.breakdown.recencyDecayScore} / 25
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-slate-800">
                      <div
                        className="h-full bg-emerald-500"
                        style={{
                          width: `${Math.min(100, (selectedNode.breakdown.recencyDecayScore / 25) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">3. Referencje w Runach i Celach (max 25)</span>
                      <span className="font-mono text-slate-200">
                        {selectedNode.breakdown.executionReferenceScore} / 25
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-slate-800">
                      <div
                        className="h-full bg-indigo-500"
                        style={{
                          width: `${Math.min(100, (selectedNode.breakdown.executionReferenceScore / 25) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">4. Gęstość Semantyczna i Tagi (max 15)</span>
                      <span className="font-mono text-slate-200">
                        {selectedNode.breakdown.semanticDensityScore} / 15
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-slate-800">
                      <div
                        className="h-full bg-amber-500"
                        style={{
                          width: `${Math.min(100, (selectedNode.breakdown.semanticDensityScore / 15) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded border border-slate-800 bg-slate-950/70 p-2.5 text-xs">
                  <div className="text-[11px] font-semibold text-slate-300">Uzasadnienie Decyzji Sweepera:</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                    {selectedNode.archiveRecommendationReason}
                  </p>
                </div>

                {selectedNode.tags.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-400">
                      Tagi węzła ({selectedNode.tags.length}):
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {selectedNode.tags.map((lbl) => (
                        <span
                          key={lbl}
                          className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-slate-400">Podgląd zawartości węzła:</div>
                  <pre tabIndex={0} className="max-h-36 overflow-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-300 whitespace-pre-wrap">
                    {selectedNode.valueExcerpt}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="rounded border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-400">
                Wybierz węzeł z macierzy, aby przejrzeć jego 4-czynnikową ocenę użyteczności.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subview 2: Cold Storage Archive Vault */}
      {subView === 'archive' && (
        <div className="space-y-3">
          {activeArchivedNodes.length === 0 ? (
            <div className="rounded border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-400">
              Zimne archiwum jest obecnie puste. Uruchom cykl Ephemeral Memory Sweeper, aby przenieść węzły o niskiej
              użyteczności poza aktywne okno kontekstowe.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeArchivedNodes.map((item) => (
                <div
                  key={item.archiveId}
                  className="flex flex-col justify-between rounded border border-slate-800 bg-slate-900/70 p-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-semibold text-amber-300">
                          {item.memoryKey}
                        </span>
                        <div className="text-[11px] text-slate-400">
                          Archiwum ID: <span className="font-mono">{item.archiveId}</span> • Odzyskano:{' '}
                          <span className="font-mono text-emerald-300">{item.reclaimedTokens} tok</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={restoringId === item.archiveId}
                        onClick={() => void handleRestoreNode(item)}
                        className="inline-flex items-center gap-1 rounded border border-emerald-700/70 bg-emerald-950/60 px-2.5 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-900/70 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {restoringId === item.archiveId ? 'Przywracanie...' : 'Przywróć do Aktywnej Pamięci'}
                      </button>
                    </div>

                    <p className="rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-300 line-clamp-3">
                      {item.originalValue}
                    </p>

                    <div className="text-[11px] text-slate-400">
                      <span className="font-medium text-slate-300">Powód archiwizacji:</span> {item.archiveReason}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[10px] text-slate-500">
                    <span>
                      Zachowane krawędzie grafu:{' '}
                      <strong className="text-slate-300">{item.incidentEdgesSnapshot.length}</strong>
                    </span>
                    <span className="font-mono">SHA-256: {item.sha256Hash.slice(0, 16)}…</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Subview 3: Sweep Execution Audit Log */}
      {subView === 'history' && (
        <div className="overflow-hidden rounded border border-slate-800 bg-slate-900/60">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="px-3 py-2.5">Cykl ID / Czas</th>
                <th className="px-3 py-2.5">Tryb Wyzwolenia</th>
                <th className="px-3 py-2.5 text-right">Wykryto Niskiej Użyt.</th>
                <th className="px-3 py-2.5 text-right">Zarchiwizowane Węzły</th>
                <th className="px-3 py-2.5 text-right">Odzyskane Tokeny</th>
                <th className="px-3 py-2.5 text-right">Redukcja Okna</th>
                <th className="px-3 py-2.5">Podsumowanie</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {overview.sweepHistory.map((cycle) => (
                <tr key={cycle.id} className="hover:bg-slate-800/40">
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-200">
                    <div>{cycle.id}</div>
                    <div className="text-[10px] text-slate-500">
                      {new Date(cycle.executedAt).toLocaleString()}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-sky-300">
                    {cycle.triggerMode}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                    {cycle.lowUtilityIdentifiedCount}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-amber-300">
                    {cycle.archivedNodesCount} / {cycle.scannedNodesCount}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-emerald-300">
                    +{cycle.reclaimedTokensInCycle} tok
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-sky-300">
                    -{cycle.activeContextReductionPct}%
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-300">
                    {cycle.summary}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
