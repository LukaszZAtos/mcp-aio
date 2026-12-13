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
    badgeClass: 'border-ok/70 bg-ok/60 text-ok',
  },
  moderate_utility: {
    label: 'UMIARKOWANA UŻYTECZNOŚĆ',
    badgeClass: 'border-accent/70 bg-accent/60 text-accent',
  },
  low_utility_ephemeral: {
    label: 'NISKA UŻYTECZNOŚĆ (DO ARCHIWUM)',
    badgeClass: 'border-warn/70 bg-warn/60 text-warn',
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
      <div className="rounded border border-line-strong bg-raised/50 p-6 text-xs text-muted-ink">
        Analizowanie grafu wiedzy i obliczanie wieloczynnikowej użyteczności węzłów pamięci...
      </div>
    )
  }

  if (!overview) {
    return (
      <div className="rounded border border-danger/60 bg-danger/30 p-4 text-xs text-danger">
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
      <div className="rounded border border-line-strong bg-raised/70 p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">
                Ephemeral Memory Sweeper — Optymalizator Aktywnego Okna Kontekstowego
              </h2>
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  overview.systemIdleStatus.isIdle
                    ? 'border-ok/70 bg-ok/60 text-ok'
                    : 'border-warn/70 bg-warn/60 text-warn'
                }`}
              >
                <Clock className="h-3 w-3" />
                {overview.systemIdleStatus.isIdle
                  ? `IDLE (${overview.systemIdleStatus.secondsSinceLastActivity}s bezczynności — gotowy do archiwizacji)`
                  : `ZAJĘTY (${overview.systemIdleStatus.activeDojoRunsCount} aktywnych przebiegów Dojo)`}
              </span>
            </div>
            <p className="max-w-3xl text-xs text-muted-ink">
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
              className="inline-flex items-center gap-1.5 rounded border border-line-strong bg-raised/90 px-3 py-1.5 text-xs font-medium text-ink hover:bg-raised disabled:opacity-50"
            >
              <Filter className="h-3.5 w-3.5 text-accent" />
              Symulacja (Dry-Run)
            </button>
            <button
              type="button"
              disabled={sweeping}
              onClick={() => void handleRunSweep(false)}
              className="inline-flex items-center gap-1.5 rounded border border-accent/60 bg-accent px-3.5 py-1.5 text-xs font-semibold text-ink hover:bg-accent disabled:opacity-50"
            >
              <Archive className="h-3.5 w-3.5" />
              {sweeping
                ? 'Archiwizowanie...'
                : `Archiwizuj Niską Użyteczność (${overview.activeWindowStats.lowUtilityCandidateCount})`}
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1 rounded border border-line-strong bg-raised px-2.5 py-1.5 text-xs text-ink hover:bg-raised"
              title="Odśwież ocenę użyteczności"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded border border-danger/70 bg-danger/50 px-3 py-2 text-xs text-danger">
            {error}
          </div>
        )}
        {toast && (
          <div className="mt-3 flex items-center justify-between rounded border border-ok/70 bg-ok/40 px-3 py-2 text-xs text-ok">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-[11px] text-ok underline hover:text-ok"
            >
              Zamknij
            </button>
          </div>
        )}

        {/* KPI Metric Strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-muted-ink">
              Aktywne Okno Kontekstowe
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-ink">
              {overview.activeWindowStats.totalActiveMemoryTokens.toLocaleString()}
              <span className="text-xs font-normal text-muted-ink">
                / {overview.config.maxActiveContextTokenTarget.toLocaleString()} tok
              </span>
            </div>
            <div className="mt-1 text-[11px] text-muted-ink">
              {overview.activeWindowStats.totalActiveNodes} aktywnych węzłów wiedzy
            </div>
          </div>

          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-muted-ink">
              Kandydaci Niskiej Użyteczności
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-warn">
              {overview.activeWindowStats.lowUtilityCandidateCount}
              <span className="text-xs font-normal text-muted-ink">
                węzłów (&lt; {overview.config.utilityThreshold} pkt)
              </span>
            </div>
            <div className="mt-1 text-[11px] text-warn/90">
              Do odzyskania: {overview.activeWindowStats.potentialReclaimableTokens} tok
            </div>
          </div>

          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-muted-ink">
              Sprawność Okna Kontekstowego
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-accent">
              {overview.activeWindowStats.contextLeanEfficiencyPct}%
              <span className="text-xs font-normal text-muted-ink">lean efficiency</span>
            </div>
            <div className="mt-1 text-[11px] text-muted-ink">
              Kotwice wysokiej użyteczności: {overview.activeWindowStats.highUtilityCount}
            </div>
          </div>

          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-muted-ink">
              Zimne Archiwum Grafu
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-ok">
              {overview.activeWindowStats.totalArchivedNodesCount}
              <span className="text-xs font-normal text-muted-ink">zarchiwizowanych węzłów</span>
            </div>
            <div className="mt-1 text-[11px] text-ok/90">
              Łącznie odzyskano: {overview.activeWindowStats.cumulativeTokensReclaimed} tok
            </div>
          </div>

          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-[11px] uppercase tracking-wider text-muted-ink">
              Polityka Bezczynności (Idle)
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <label className="text-[11px] text-muted-ink">
                Próg pkt:
                <input
                  type="number"
                  min={10}
                  max={85}
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(Number(e.target.value))}
                  className="ml-1 w-14 rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="text-[11px] text-muted-ink">
                Idle(s):
                <input
                  type="number"
                  min={5}
                  max={3600}
                  value={idleWindowInput}
                  onChange={(e) => setIdleWindowInput(Number(e.target.value))}
                  className="ml-1 w-14 rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-xs text-ink"
                />
              </label>
              <button
                type="button"
                onClick={() => void handleSaveConfig()}
                className="rounded border border-line-strong bg-raised px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-raised"
              >
                Zapisz
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-strong pb-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubView('nodes')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subView === 'nodes'
                ? 'bg-accent/20 text-accent border border-accent/40'
                : 'text-muted-ink hover:bg-raised/60 hover:text-ink'
            }`}
          >
            Macierz Użyteczności Węzłów ({overview.evaluatedNodes.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('archive')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subView === 'archive'
                ? 'bg-accent/20 text-accent border border-accent/40'
                : 'text-muted-ink hover:bg-raised/60 hover:text-ink'
            }`}
          >
            Zimne Archiwum Kontekstu ({activeArchivedNodes.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('history')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subView === 'history'
                ? 'bg-accent/20 text-accent border border-accent/40'
                : 'text-muted-ink hover:bg-raised/60 hover:text-ink'
            }`}
          >
            Dziennik Cykli Sweepera ({overview.sweepHistory.length})
          </button>
        </div>

        {subView === 'nodes' && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted-ink">Filtr warstwy:</span>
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
                    ? 'bg-raised text-accent font-semibold border border-line-strong'
                    : 'text-muted-ink hover:text-ink'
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
            <div className="overflow-hidden rounded border border-line-strong bg-raised/60">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line-strong bg-raised/70 text-[11px] uppercase tracking-wider text-muted-ink">
                      <th className="px-3 py-2.5">Węzeł Wiedzy (Klucz)</th>
                      <th className="px-3 py-2.5 text-right">Użyteczność</th>
                      <th className="px-3 py-2.5 text-right">Stopień Grafu</th>
                      <th className="px-3 py-2.5 text-right">Ref. Wykonań</th>
                      <th className="px-3 py-2.5 text-right">Tokeny</th>
                      <th className="px-3 py-2.5">Klasyfikacja</th>
                      <th className="px-3 py-2.5 text-right">Ochrona</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-strong/70">
                    {filteredNodes.map((node) => {
                      const isSelected = selectedNode?.memoryKey === node.memoryKey
                      const isPinned = node.pinnedExempt
                      const badge = CLASSIFICATION_BADGES[node.classification]
                      return (
                        <tr
                          key={node.memoryKey}
                          onClick={() => setSelectedNodeKey(node.memoryKey)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-accent/40' : 'hover:bg-raised/40'
                          }`}
                        >
                          <td className="px-3 py-2.5">
                            <div className="font-mono text-xs font-medium text-ink">
                              {node.memoryKey}
                            </div>
                            <div className="mt-0.5 line-clamp-1 text-[11px] text-muted-ink">
                              {node.valueExcerpt}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">
                            <span
                              className={`font-semibold ${
                                node.utilityScore < overview.config.utilityThreshold
                                  ? 'text-warn'
                                  : 'text-ok'
                              }`}
                            >
                              {node.utilityScore}
                            </span>
                            <span className="text-[11px] text-muted-ink"> / 100</span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-ink">
                            {node.graphDegree} kraw.
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-ink">
                            {node.executionReferencesCount} ref.
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-ink">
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
                                  ? 'border-accent/80 bg-accent/60 text-accent hover:bg-accent/60'
                                  : 'border-line-strong bg-raised text-ink hover:bg-raised'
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
                        <td colSpan={7} className="px-4 py-8 text-center text-xs text-muted-ink">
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
              <div className="space-y-3 rounded border border-line-strong bg-raised/70 p-4">
                <div className="flex items-start justify-between gap-2 border-b border-line-strong pb-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-muted-ink">
                      Inspektor Użyteczności Węzła Grafu
                    </div>
                    <h3 className="mt-0.5 font-mono text-sm font-semibold text-ink">
                      {selectedNode.memoryKey}
                    </h3>
                  </div>
                  <span className="rounded border border-line-strong bg-raised px-2 py-1 font-mono text-xs font-semibold text-accent">
                    {selectedNode.utilityScore} pkt
                  </span>
                </div>

                {/* 4-Factor Utility Breakdown */}
                <div className="space-y-2 text-xs">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-ink">
                    Składowe Oceny Użyteczności (4-Factor Utility)
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-ink">1. Centralność w Grafie Wiedzy (max 35)</span>
                      <span className="font-mono text-ink">
                        {selectedNode.breakdown.graphDegreeScore} / 35
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-raised">
                      <div
                        className="h-full bg-accent"
                        style={{
                          width: `${Math.min(100, (selectedNode.breakdown.graphDegreeScore / 35) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-ink">2. Świeżość Czasowa / Recency Decay (max 25)</span>
                      <span className="font-mono text-ink">
                        {selectedNode.breakdown.recencyDecayScore} / 25
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-raised">
                      <div
                        className="h-full bg-ok"
                        style={{
                          width: `${Math.min(100, (selectedNode.breakdown.recencyDecayScore / 25) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-ink">3. Referencje w Runach i Celach (max 25)</span>
                      <span className="font-mono text-ink">
                        {selectedNode.breakdown.executionReferenceScore} / 25
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-raised">
                      <div
                        className="h-full bg-accent"
                        style={{
                          width: `${Math.min(100, (selectedNode.breakdown.executionReferenceScore / 25) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-ink">4. Gęstość Semantyczna i Tagi (max 15)</span>
                      <span className="font-mono text-ink">
                        {selectedNode.breakdown.semanticDensityScore} / 15
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-raised">
                      <div
                        className="h-full bg-warn"
                        style={{
                          width: `${Math.min(100, (selectedNode.breakdown.semanticDensityScore / 15) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded border border-line-strong bg-raised/70 p-2.5 text-xs">
                  <div className="text-[11px] font-semibold text-ink">Uzasadnienie Decyzji Sweepera:</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-ink">
                    {selectedNode.archiveRecommendationReason}
                  </p>
                </div>

                {selectedNode.tags.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-muted-ink">
                      Tagi węzła ({selectedNode.tags.length}):
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {selectedNode.tags.map((lbl) => (
                        <span
                          key={lbl}
                          className="rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-[10px] text-ink"
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-muted-ink">Podgląd zawartości węzła:</div>
                  <pre tabIndex={0} className="max-h-36 overflow-auto rounded border border-line-strong bg-raised p-2 font-mono text-[11px] text-ink whitespace-pre-wrap">
                    {selectedNode.valueExcerpt}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="rounded border border-line-strong bg-raised/50 p-4 text-xs text-muted-ink">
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
            <div className="rounded border border-line-strong bg-raised/50 p-6 text-center text-xs text-muted-ink">
              Zimne archiwum jest obecnie puste. Uruchom cykl Ephemeral Memory Sweeper, aby przenieść węzły o niskiej
              użyteczności poza aktywne okno kontekstowe.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeArchivedNodes.map((item) => (
                <div
                  key={item.archiveId}
                  className="flex flex-col justify-between rounded border border-line-strong bg-raised/70 p-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-semibold text-warn">
                          {item.memoryKey}
                        </span>
                        <div className="text-[11px] text-muted-ink">
                          Archiwum ID: <span className="font-mono">{item.archiveId}</span> • Odzyskano:{' '}
                          <span className="font-mono text-ok">{item.reclaimedTokens} tok</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={restoringId === item.archiveId}
                        onClick={() => void handleRestoreNode(item)}
                        className="inline-flex items-center gap-1 rounded border border-ok/70 bg-ok/60 px-2.5 py-1 text-xs font-medium text-ok hover:bg-ok/70 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {restoringId === item.archiveId ? 'Przywracanie...' : 'Przywróć do Aktywnej Pamięci'}
                      </button>
                    </div>

                    <p className="rounded border border-line-strong bg-raised p-2 font-mono text-[11px] text-ink line-clamp-3">
                      {item.originalValue}
                    </p>

                    <div className="text-[11px] text-muted-ink">
                      <span className="font-medium text-ink">Powód archiwizacji:</span> {item.archiveReason}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line-strong/80 pt-2 text-[10px] text-muted-ink">
                    <span>
                      Zachowane krawędzie grafu:{' '}
                      <strong className="text-ink">{item.incidentEdgesSnapshot.length}</strong>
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
        <div className="overflow-hidden rounded border border-line-strong bg-raised/60">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line-strong bg-raised/70 text-[11px] uppercase tracking-wider text-muted-ink">
                <th className="px-3 py-2.5">Cykl ID / Czas</th>
                <th className="px-3 py-2.5">Tryb Wyzwolenia</th>
                <th className="px-3 py-2.5 text-right">Wykryto Niskiej Użyt.</th>
                <th className="px-3 py-2.5 text-right">Zarchiwizowane Węzły</th>
                <th className="px-3 py-2.5 text-right">Odzyskane Tokeny</th>
                <th className="px-3 py-2.5 text-right">Redukcja Okna</th>
                <th className="px-3 py-2.5">Podsumowanie</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-strong/70">
              {overview.sweepHistory.map((cycle) => (
                <tr key={cycle.id} className="hover:bg-raised/40">
                  <td className="px-3 py-2.5 font-mono text-[11px] text-ink">
                    <div>{cycle.id}</div>
                    <div className="text-[10px] text-muted-ink">
                      {new Date(cycle.executedAt).toLocaleString()}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-accent">
                    {cycle.triggerMode}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-ink">
                    {cycle.lowUtilityIdentifiedCount}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-warn">
                    {cycle.archivedNodesCount} / {cycle.scannedNodesCount}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-ok">
                    +{cycle.reclaimedTokensInCycle} tok
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-accent">
                    -{cycle.activeContextReductionPct}%
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-ink">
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
