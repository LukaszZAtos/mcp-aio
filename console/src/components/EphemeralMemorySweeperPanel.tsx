import { __t } from '../lib/i18n'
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
    label: __t('wysoka-uzytecznosc-kotwica-9blycw'),
    badgeClass: 'border-ok/70 bg-ok/80 text-ok',
  },
  moderate_utility: {
    label: __t('umiarkowana-uzytecznosc-ecpgec'),
    badgeClass: 'border-accent bg-accent text-on-accent',
  },
  low_utility_ephemeral: {
    label: __t('niska-uzytecznosc-do-archiwum-xrmyt7'),
    badgeClass: 'border-warn/70 bg-warn/80 text-warn',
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-stanu-kl5fyy'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wykonac-cyklu-o1r4k8'))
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
        __t('przywrocono-wezel-0-do-aktywnego-letwz7', { 0: res.restored.memoryKey, 1: res.restored.incidentEdgesSnapshot.length }),
      )
      if (onSweeperActionCompleted) {
        onSweeperActionCompleted()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przywrocic-wezla-lkq45g'))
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
          ? __t('wezel-0-przypiety-chroniony-przed-8jd2ny', { 0: memoryKey })
          : __t('wezel-0-odpiety-podlega-ponownej-9s9wgr', { 0: memoryKey }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-statusu-09vs7o'))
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
        __t('zapisano-polityke-sweepera-prog-uzytecznosci-2g0eez', { 0: updated.config.utilityThreshold, 1: updated.config.idleWindowSeconds }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-konfiguracji-o8dprc'))
    }
  }

  if (loading && !overview) {
    return (
      <div className="rounded border border-line-strong bg-raised/50 p-6 text-xs text-muted-ink">
        {__t('analizowanie-grafu-wiedzy-i-obliczanie-g8grra')}</div>
    )
  }

  if (!overview) {
    return (
      <div className="rounded border border-danger/60 bg-danger/30 p-4 text-xs text-ink">
        {error ?? __t('brak-danych-ephemeral-memory-sweeper-m1nphn')}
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
                {__t('ephemeral-memory-sweeper-optymalizator-7jq3mb')}
              </h2>
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs font-semibold ${
                  overview.systemIdleStatus.isIdle
                    ? 'border-ok/70 bg-ok/80 text-ok'
                    : 'border-warn/70 bg-warn/80 text-warn'
                }`}
              >
                <Clock className="h-3 w-3" />
                {overview.systemIdleStatus.isIdle
                  ? __t('idle-0-s-bezczynnosci-gotowy-5pgt84', { 0: overview.systemIdleStatus.secondsSinceLastActivity })
                  : __t('zajety-0-aktywnych-przebiegow-dojo-a4d09k', { 0: overview.systemIdleStatus.activeDojoRunsCount })}
              </span>
            </div>
            <p className="max-w-3xl text-xs text-muted-ink">
              {__t('identyfikuje-i-archiwizuje-wezly-wiedzy-2jw5tt')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={sweeping}
              onClick={() => void handleRunSweep(true)}
              className="inline-flex items-center gap-1.5 rounded border border-line-strong bg-raised/90 px-3 py-1.5 text-xs font-medium text-ink hover:bg-raised disabled:grayscale disabled:cursor-not-allowed"
            >
              <Filter className="h-3.5 w-3.5 text-accent" />
              {__t('symulacja-dry-run-x7m2wp')}
            </button>
            <button
              type="button"
              disabled={sweeping}
              onClick={() => void handleRunSweep(false)}
              className="inline-flex items-center gap-1.5 rounded border border-accent/60 bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent disabled:grayscale disabled:cursor-not-allowed"
            >
              <Archive className="h-3.5 w-3.5" />
              {sweeping
                ? __t('r130.archiving')
                : __t('archiwizuj-niska-uzytecznosc-0-b5gwnt', { 0: overview.activeWindowStats.lowUtilityCandidateCount })}
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1 rounded border border-line-strong bg-raised px-2.5 py-1.5 text-xs text-ink hover:bg-raised"
              title={__t('odswiez-ocene-uzytecznosci-9zmzo8')}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded border border-danger/70 bg-danger/80 px-3 py-2 text-xs text-ink">
            {error}
          </div>
        )}
        {toast && (
          <div className="mt-3 flex items-center justify-between rounded border border-ok/70 bg-ok/40 px-3 py-2 text-xs text-ink">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs text-ok underline hover:text-ok"
            >
              {__t('zamknij-0pdbt5')}</button>
          </div>
        )}

        {/* KPI Metric Strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-xs uppercase tracking-wider text-muted-ink">
              {__t('aktywne-okno-kontekstowe-gfmbfb')}</div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-ink">
              {overview.activeWindowStats.totalActiveMemoryTokens.toLocaleString()}
              <span className="text-xs font-normal text-muted-ink">
                / {overview.config.maxActiveContextTokenTarget.toLocaleString()} tok
              </span>
            </div>
            <div className="mt-1 text-xs text-muted-ink">
              {overview.activeWindowStats.totalActiveNodes} {__t('aktywnych-wezlow-wiedzy-c4yh8v')}{' '}</div>
          </div>

          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-xs uppercase tracking-wider text-muted-ink">
              {__t('kandydaci-niskiej-uzytecznosci-3suzly')}</div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-warn">
              {overview.activeWindowStats.lowUtilityCandidateCount}
              <span className="text-xs font-normal text-muted-ink">
                {__t('wezlow-iryy7d')}{' '}{overview.config.utilityThreshold} {__t('pkt-pxhh5f')}{' '}</span>
            </div>
            <div className="mt-1 text-xs text-warn/90">
              {__t('do-odzyskania-39tyyp')}{' '}{overview.activeWindowStats.potentialReclaimableTokens} tok
            </div>
          </div>

          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-xs uppercase tracking-wider text-muted-ink">
              {__t('sprawnosc-okna-kontekstowego-63si0a')}</div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-accent">
              {overview.activeWindowStats.contextLeanEfficiencyPct}%
              <span className="text-xs font-normal text-muted-ink">lean efficiency</span>
            </div>
            <div className="mt-1 text-xs text-muted-ink">
              {__t('kotwice-wysokiej-uzytecznosci-ir9aby')}{' '}{overview.activeWindowStats.highUtilityCount}
            </div>
          </div>

          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-xs uppercase tracking-wider text-muted-ink">
              {__t('zimne-archiwum-grafu-upd7wh')}</div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono text-lg font-semibold text-ok">
              {overview.activeWindowStats.totalArchivedNodesCount}
              <span className="text-xs font-normal text-muted-ink">{__t('zarchiwizowanych-wezlow-e4y089')}</span>
            </div>
            <div className="mt-1 text-xs text-ok/90">
              {__t('lacznie-odzyskano-q2i5l0')}{' '}{overview.activeWindowStats.cumulativeTokensReclaimed} tok
            </div>
          </div>

          <div className="rounded border border-line-strong bg-raised/70 p-3">
            <div className="text-xs uppercase tracking-wider text-muted-ink">
              {__t('polityka-bezczynnosci-idle-02b1ge')}</div>
            <div className="mt-1.5 flex items-center gap-2">
              <label className="text-xs text-muted-ink">
                {__t('prog-pkt-bpuzys')}{' '}<input aria-label={__t('wysoka-uzytecznosc-kotwica-9blycw')}
                  type="number"
                  min={10}
                  max={85}
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(Number(e.target.value))}
                  className="ml-1 w-14 rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="text-xs text-muted-ink">
                {__t('czas-bezczynnosci-s-alpuvt')}{' '}<input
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
                className="rounded border border-line-strong bg-raised px-2 py-0.5 text-xs font-medium text-ink hover:bg-raised"
              >
                {__t('zapisz-q78giy')}</button>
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
            {__t('macierz-uzytecznosci-wezlow-1wumua')}{overview.evaluatedNodes.length})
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
            {__t('zimne-archiwum-kontekstu-dozmca')}{activeArchivedNodes.length})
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
            {__t('dziennik-cykli-sweepera-yegf3f')}{overview.sweepHistory.length})
          </button>
        </div>

        {subView === 'nodes' && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted-ink">{__t('filtr-warstwy-sduc4b')}</span>
            {(
              [
                ['all', __t('wszystkie-h9h1as')],
                ['low_utility_ephemeral', __t('niska-uzytecznosc-casr6q')],
                ['moderate_utility', __t('umiarkowana-t82pd2')],
                ['high_utility_anchor', __t('wysoka-l22wbr')],
                ['pinned', __t('przypiete-tcc5qn')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTierFilter(val)}
                className={`rounded px-2 py-1 text-xs ${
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
              <div tabIndex={0} className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line-strong bg-raised/70 text-xs uppercase tracking-wider text-muted-ink">
                      <th className="px-3 py-2.5">{__t('wezel-wiedzy-klucz-r73tm4')}</th>
                      <th className="px-3 py-2.5 text-right">{__t('uzytecznosc-8q8t84')}</th>
                      <th className="px-3 py-2.5 text-right">{__t('stopien-grafu-ozciz0')}</th>
                      <th className="px-3 py-2.5 text-right">{__t('ref-wykonan-fh8hc1')}</th>
                      <th className="px-3 py-2.5 text-right">{__t('tokeny-ld3rch')}</th>
                      <th className="px-3 py-2.5">{__t('klasyfikacja-jnxqug')}</th>
                      <th className="px-3 py-2.5 text-right">{__t('ochrona-zmzlij')}</th>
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
                            <div className="mt-0.5 line-clamp-1 text-xs text-muted-ink">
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
                            <span className="text-xs text-muted-ink"> / 100</span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-ink">
                            {node.graphDegree} {__t('kraw-5n8q2w')}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-ink">
                            {node.executionReferencesCount} {__t('ref-4rkbb8')}{' '}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-ink">
                            {node.estimatedTokens}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 font-mono text-micro font-semibold ${badge.badgeClass}`}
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
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs ${
                                isPinned
                                  ? 'border-accent bg-accent text-on-accent hover:bg-accent/80'
                                  : 'border-line-strong bg-raised text-ink hover:bg-raised'
                              }`}
                              title={
                                isPinned
                                  ? __t('odepnij-wezel-zezwol-na-archiwizacje-gwtbnk')
                                  : __t('przypnij-wezel-chron-przed-archiwizacja-1ua2em')
                              }
                            >
                              {isPinned ? (
                                <>
                                  <PinOff className="h-3 w-3" /> {__t('chroniony-e2k7x0')}{' '}</>
                              ) : (
                                <>
                                  <Pin className="h-3 w-3" /> {__t('przypnij-t3v7kd')}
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
                          {__t('brak-wezlow-pamieci-spelniajacych-wybrane-sax9lg')}</td>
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
                    <div className="text-xs uppercase tracking-wider text-muted-ink">
                      {__t('inspektor-uzytecznosci-wezla-grafu-742xoe')}</div>
                    <h3 className="mt-0.5 font-mono text-sm font-semibold text-ink">
                      {selectedNode.memoryKey}
                    </h3>
                  </div>
                  <span className="rounded border border-line-strong bg-raised px-2 py-1 font-mono text-xs font-semibold text-accent">
                    {selectedNode.utilityScore} {__t('pkt-s37xrc')}{' '}</span>
                </div>

                {/* 4-Factor Utility Breakdown */}
                <div className="space-y-2 text-xs">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                    {__t('skladowe-oceny-uzytecznosci-4-factor-6pt49y')}</div>

                  <div>
                    <div className="flex justify-between text-xs">
                      <span className="text-ink">{__t('1-centralnosc-w-grafie-wiedzy-92fm14')}</span>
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
                    <div className="flex justify-between text-xs">
                      <span className="text-ink">{__t('2-swiezosc-czasowa-recency-decay-38orc1')}</span>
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
                    <div className="flex justify-between text-xs">
                      <span className="text-ink">{__t('3-referencje-w-runach-i-abt9j0')}</span>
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
                    <div className="flex justify-between text-xs">
                      <span className="text-ink">{__t('4-gestosc-semantyczna-i-tagi-wl36dv')}</span>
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
                  <div className="text-xs font-semibold text-ink">{__t('uzasadnienie-decyzji-sweepera-8f8hd5')}</div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-ink">
                    {selectedNode.archiveRecommendationReason}
                  </p>
                </div>

                {selectedNode.tags.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-muted-ink">
                      {__t('tagi-wezla-9al7at')}{selectedNode.tags.length}):
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {selectedNode.tags.map((lbl) => (
                        <span
                          key={lbl}
                          className="rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-micro text-ink"
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="text-xs font-semibold text-muted-ink">{__t('podglad-zawartosci-wezla-i9kewe')}</div>
                  <pre tabIndex={0} className="max-h-36 overflow-auto rounded border border-line-strong bg-raised p-2 font-mono text-xs text-ink whitespace-pre-wrap">
                    {selectedNode.valueExcerpt}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="rounded border border-line-strong bg-raised/50 p-4 text-xs text-muted-ink">
                {__t('wybierz-wezel-z-macierzy-aby-yeg7c6')}</div>
            )}
          </div>
        </div>
      )}

      {/* Subview 2: Cold Storage Archive Vault */}
      {subView === 'archive' && (
        <div className="space-y-3">
          {activeArchivedNodes.length === 0 ? (
            <div className="rounded border border-line-strong bg-raised/50 p-6 text-center text-xs text-muted-ink">
              {__t('zimne-archiwum-jest-obecnie-puste-ctt59r')}</div>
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
                        <div className="text-xs text-muted-ink">
                          {__t('archiwum-id-gol4f2')}{' '}<span className="font-mono">{item.archiveId}</span> {__t('odzyskano-7jsoep')}{' '}
                          <span className="font-mono text-ok">{item.reclaimedTokens} tok</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={restoringId === item.archiveId}
                        onClick={() => void handleRestoreNode(item)}
                        className="inline-flex items-center gap-1 rounded border border-ok/70 bg-ok/80 px-2.5 py-1 text-xs font-medium text-ink hover:bg-ok/80 disabled:grayscale disabled:cursor-not-allowed"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {restoringId === item.archiveId ? 'Przywracanie...' : __t('przywroc-do-aktywnej-pamieci-x282gn')}
                      </button>
                    </div>

                    <p className="rounded border border-line-strong bg-raised p-2 font-mono text-xs text-ink line-clamp-3">
                      {item.originalValue}
                    </p>

                    <div className="text-xs text-muted-ink">
                      <span className="font-medium text-ink">{__t('powod-archiwizacji-2p4c22')}</span> {item.archiveReason}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line-strong/80 pt-2 text-micro text-muted-ink">
                    <span>
                      {__t('zachowane-krawedzie-grafu-34erly')}{' '}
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
              <tr className="border-b border-line-strong bg-raised/70 text-xs uppercase tracking-wider text-muted-ink">
                <th className="px-3 py-2.5">{__t('cykl-id-czas-7y0ifb')}</th>
                <th className="px-3 py-2.5">{__t('tryb-wyzwolenia-78d3lh')}</th>
                <th className="px-3 py-2.5 text-right">{__t('wykryto-niskiej-uzyt-e2efrt')}</th>
                <th className="px-3 py-2.5 text-right">{__t('zarchiwizowane-wezly-77flad')}</th>
                <th className="px-3 py-2.5 text-right">{__t('odzyskane-tokeny-ilrpqz')}</th>
                <th className="px-3 py-2.5 text-right">{__t('redukcja-okna-9002zb')}</th>
                <th className="px-3 py-2.5">{__t('podsumowanie-qfyaeg')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-strong/70">
              {overview.sweepHistory.map((cycle) => (
                <tr key={cycle.id} className="hover:bg-raised/40">
                  <td className="px-3 py-2.5 font-mono text-xs text-ink">
                    <div>{cycle.id}</div>
                    <div className="text-micro text-muted-ink">
                      {new Date(cycle.executedAt).toLocaleString()}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-accent">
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
                  <td className="px-3 py-2.5 text-xs text-ink">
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
