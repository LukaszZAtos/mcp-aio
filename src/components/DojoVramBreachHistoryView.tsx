import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Filter,
  History,
  Layers,
  RefreshCw,
  Search,
  X,
  Zap,
} from 'lucide-react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { unlockGpuAlertAudioContext } from '../lib/gpuAlertAudio'
import type {
  DojoRealtimeHardwareMonitorReport,
  DojoVramBreachHistoryReport,
  DojoVramBreachInstanceFacet,
  DojoVramBreachMatchScope,
  DojoVramBreachModelSnapshot,
  DojoVramBreachSeverity,
  DojoVramModelInstanceRole,
  DojoVramOverloadAlertEvent,
} from '../types'

const BREACH_SLICE_COLORS = [
  '#6366f1',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#14b8a6',
] as const

type VramBreachSortMode = 'newest' | 'highest_vram_pct' | 'highest_exceeded_mb'

export interface DojoVramBreachHistoryViewProps {
  refreshToken?: number
  externalFilterInstanceId?: string | null
  onClearExternalFilterInstance?: () => void
  onSelectRun?: (runId: string) => void
  onHardwareReportUpdated?: (report: DojoRealtimeHardwareMonitorReport) => void
  compactEmbedded?: boolean
}

function formatRoleLabel(role: DojoVramModelInstanceRole): string {
  switch (role) {
    case 'dojo_active_worker':
      return 'Worker Ewaluacji Dojo'
    case 'warm_inference_pool':
      return 'Pula Inferencji Warm'
    case 'embedding_rag_index':
      return 'Indeks Wektorowy RAG'
    case 'safety_guardrail':
      return 'Strażnik Bezpieczeństwa'
    case 'cuda_runtime_context':
      return 'Kontekst Runtime CUDA'
  }
}

function formatInstanceStatusLabel(
  status: DojoVramBreachModelSnapshot['status'],
): string {
  switch (status) {
    case 'active_inference':
      return 'Aktywna inferencja'
    case 'kv_pinned':
      return 'Przypięty KV-Cache'
    case 'warm_standby':
      return 'Gotowość Warm-Standby'
  }
}

function formatTriggerSourceLabel(
  src: DojoVramOverloadAlertEvent['triggerSource'],
): string {
  switch (src) {
    case 'vram_overload_simulation':
      return 'Symulacja szczytu >90%'
    case 'stress_burst':
      return 'Impuls obciążenia tensorowego'
    default:
      return 'Telemetria ciągła Dojo'
  }
}

export function DojoVramBreachHistoryView({
  refreshToken = 0,
  externalFilterInstanceId = null,
  onClearExternalFilterInstance,
  onSelectRun,
  onHardwareReportUpdated,
  compactEmbedded = false,
}: DojoVramBreachHistoryViewProps) {
  const [selectedInstanceId, setSelectedInstanceId] = useState<string>('all')
  const [matchScope, setMatchScope] =
    useState<DojoVramBreachMatchScope>('primary_culprit')
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'active' | 'acknowledged'
  >('all')
  const [severityFilter, setSeverityFilter] = useState<
    'all' | DojoVramBreachSeverity
  >('all')
  const [searchInput, setSearchInput] = useState<string>('')
  const [debouncedSearch, setDebouncedSearch] = useState<string>('')
  const [sortMode, setSortMode] = useState<VramBreachSortMode>('newest')
  const [simulationTargetInstanceId, setSimulationTargetInstanceId] =
    useState<string>('auto')

  const [historyReport, setHistoryReport] =
    useState<DojoVramBreachHistoryReport | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [mutationBusyId, setMutationBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null)
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null)
  const [copiedAlertId, setCopiedAlertId] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const hasLoadedOnceRef = useRef<boolean>(false)

  // Synchronize external model-instance filter selection (e.g. clicked from VRAM pie/animated chart)
  useEffect(() => {
    if (externalFilterInstanceId && externalFilterInstanceId.trim().length > 0) {
      setSelectedInstanceId(externalFilterInstanceId)
    }
  }, [externalFilterInstanceId])

  // Debounce free-text search so typing stays smooth without spamming network requests
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
    }, 160)
    return () => {
      window.clearTimeout(timer)
    }
  }, [searchInput])

  const fetchBreachHistory = useCallback(
    async (isInitial = false) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      if (isInitial && !hasLoadedOnceRef.current) {
        setLoading(true)
      } else {
        setRefreshing(true)
      }
      setError(null)

      const params = new URLSearchParams()
      if (selectedInstanceId !== 'all') {
        params.set('instanceId', selectedInstanceId)
      }
      params.set('matchScope', matchScope)
      if (statusFilter !== 'all') {
        params.set('status', statusFilter)
      }
      if (severityFilter !== 'all') {
        params.set('severity', severityFilter)
      }
      if (debouncedSearch.length > 0) {
        params.set('search', debouncedSearch)
      }
      params.set('limit', '60')

      try {
        const res = await apiRequest<DojoVramBreachHistoryReport>(
          `/api/dojo/hardware-monitor/vram-alerts/history?${params.toString()}`,
          { signal: controller.signal },
        )
        if (controller.signal.aborted) return
        hasLoadedOnceRef.current = true
        setHistoryReport(res)
      } catch (err) {
        if (controller.signal.aborted) return
        setError(
          err instanceof Error
            ? err.message
            : 'Nie udało się pobrać historii przekroczeń limitu pamięci VRAM z serwera Dojo.',
        )
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    },
    [
      selectedInstanceId,
      matchScope,
      statusFilter,
      severityFilter,
      debouncedSearch,
    ],
  )

  useEffect(() => {
    void fetchBreachHistory(!hasLoadedOnceRef.current)
    return () => {
      abortRef.current?.abort()
    }
  }, [fetchBreachHistory, refreshToken])

  const sortedEvents = useMemo<DojoVramOverloadAlertEvent[]>(() => {
    const list = historyReport?.events ? [...historyReport.events] : []
    if (sortMode === 'highest_vram_pct') {
      list.sort(
        (a, b) =>
          b.vramUtilizationPct - a.vramUtilizationPct ||
          b.gpuVramUsedMb - a.gpuVramUsedMb,
      )
    } else if (sortMode === 'highest_exceeded_mb') {
      list.sort(
        (a, b) =>
          (b.exceededByMb ?? 0) - (a.exceededByMb ?? 0) ||
          b.vramUtilizationPct - a.vramUtilizationPct,
      )
    }
    return list
  }, [historyReport, sortMode])

  const selectedEvent = useMemo<DojoVramOverloadAlertEvent | null>(() => {
    if (sortedEvents.length === 0) return null
    if (selectedAlertId) {
      const found = sortedEvents.find((e) => e.alertId === selectedAlertId)
      if (found) return found
    }
    return sortedEvents[0] ?? null
  }, [sortedEvents, selectedAlertId])

  const availableInstances = useMemo<DojoVramBreachInstanceFacet[]>(
    () => historyReport?.availableModelInstances ?? [],
    [historyReport],
  )

  const selectedFacet = useMemo<DojoVramBreachInstanceFacet | null>(() => {
    if (selectedInstanceId === 'all') return null
    return (
      availableInstances.find((f) => f.instanceId === selectedInstanceId) ?? null
    )
  }, [availableInstances, selectedInstanceId])

  const hasActiveFilters =
    selectedInstanceId !== 'all' ||
    statusFilter !== 'all' ||
    severityFilter !== 'all' ||
    searchInput.trim().length > 0

  function handleResetFilters() {
    setSelectedInstanceId('all')
    setMatchScope('primary_culprit')
    setStatusFilter('all')
    setSeverityFilter('all')
    setSearchInput('')
    setDebouncedSearch('')
    onClearExternalFilterInstance?.()
  }

  function handleSelectInstanceFilter(nextInstanceId: string) {
    setSelectedInstanceId(nextInstanceId)
    if (nextInstanceId === 'all') {
      onClearExternalFilterInstance?.()
    }
  }

  async function handleSimulateBreachForTarget() {
    if (mutationBusyId) return
    setMutationBusyId('simulate_breach')
    setError(null)
    void unlockGpuAlertAudioContext()

    const chosenTarget =
      simulationTargetInstanceId !== 'auto'
        ? simulationTargetInstanceId
        : selectedInstanceId !== 'all'
          ? selectedInstanceId
          : undefined

    try {
      const updatedHw = await apiRequest<DojoRealtimeHardwareMonitorReport>(
        '/api/dojo/hardware-monitor/sample',
        {
          method: 'POST',
          body: {
            action: 'vram_overload_90',
            ...(chosenTarget ? { targetInstanceId: chosenTarget } : {}),
          },
        },
      )
      onHardwareReportUpdated?.(updatedHw)
      await fetchBreachHistory(false)
      if (updatedHw.activeVramOverloadAlert) {
        setSelectedAlertId(updatedHw.activeVramOverloadAlert.alertId)
        setFeedbackMessage(
          `Zarejestrowano przekroczenie VRAM (${updatedHw.activeVramOverloadAlert.vramUtilizationPct.toFixed(1)}% · ${updatedHw.activeVramOverloadAlert.gpuVramUsedMb} MB) — główna instancja: ${updatedHw.activeVramOverloadAlert.topModelLabel}.`,
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się wyzwolić próbki przekroczenia pamięci VRAM >90%.',
      )
    } finally {
      setMutationBusyId(null)
    }
  }

  async function handleAcknowledgeSingle(alertId: string) {
    if (mutationBusyId) return
    setMutationBusyId(alertId)
    setError(null)
    try {
      const updatedHw = await apiRequest<DojoRealtimeHardwareMonitorReport>(
        '/api/dojo/hardware-monitor/vram-alerts/acknowledge',
        {
          method: 'POST',
          body: {
            alertId,
            acknowledgeScope: 'single',
          },
        },
      )
      onHardwareReportUpdated?.(updatedHw)
      await fetchBreachHistory(false)
      setFeedbackMessage(`Potwierdzono incydent przekroczenia VRAM (${alertId}).`)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się potwierdzić wybranego incydentu przekroczenia VRAM.',
      )
    } finally {
      setMutationBusyId(null)
    }
  }

  async function handleAcknowledgeAllActive() {
    if (mutationBusyId) return
    setMutationBusyId('ack_all')
    setError(null)
    try {
      const updatedHw = await apiRequest<DojoRealtimeHardwareMonitorReport>(
        '/api/dojo/hardware-monitor/vram-alerts/acknowledge',
        {
          method: 'POST',
          body: { acknowledgeScope: 'all' },
        },
      )
      onHardwareReportUpdated?.(updatedHw)
      await fetchBreachHistory(false)
      setFeedbackMessage('Potwierdzono wszystkie aktywne incydenty przekroczenia limitu VRAM.')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się potwierdzić aktywnych incydentów przekroczenia VRAM.',
      )
    } finally {
      setMutationBusyId(null)
    }
  }

  async function handleCompactKvCache() {
    if (mutationBusyId) return
    setMutationBusyId('compact_kv')
    setError(null)
    try {
      const updatedHw = await apiRequest<DojoRealtimeHardwareMonitorReport>(
        '/api/dojo/hardware-monitor/sample',
        {
          method: 'POST',
          body: { action: 'compact_memory' },
        },
      )
      onHardwareReportUpdated?.(updatedHw)
      await fetchBreachHistory(false)
      setFeedbackMessage(
        `Wykonano kompaktowanie buforów KV-Cache — bieżące zużycie VRAM spadło do ${updatedHw.currentSnapshot.gpuVramUtilizationPct.toFixed(1)}% (${updatedHw.currentSnapshot.gpuVramUsedMb} MB).`,
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się wykonać kompaktowania buforów KV-Cache.',
      )
    } finally {
      setMutationBusyId(null)
    }
  }

  async function handleCopyEvidenceJson(evt: DojoVramOverloadAlertEvent) {
    try {
      await navigator.clipboard.writeText(JSON.stringify(evt, null, 2))
      setCopiedAlertId(evt.alertId)
      window.setTimeout(() => {
        setCopiedAlertId((prev) => (prev === evt.alertId ? null : prev))
      }, 2000)
    } catch {
      setError('Schowek systemowy jest niedostępny w bieżącym kontekście przeglądarki.')
    }
  }

  const thresholdPct = historyReport?.currentThresholdPct ?? 90
  const gpuVramTotalMb = historyReport?.gpuVramTotalMb ?? 24576
  const summary = historyReport?.summary

  return (
    <section
      aria-label="Historia przekroczeń limitów pamięci VRAM z filtrowaniem po instancji modelu"
      className={`${
        compactEmbedded
          ? 'pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4'
          : 'p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-5'
      }`}
    >
      {/* Header & Primary Operational Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Historia Przekroczeń Limitów Pamięci VRAM
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span>Próg alarmowy: &gt;{thresholdPct}%</span>
            <span aria-hidden="true">·</span>
            <span>
              Limit MB: {Math.round((gpuVramTotalMb * thresholdPct) / 100)} / {gpuVramTotalMb} MB
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Zarejestrowane przekroczenia: {summary?.totalStoredBreaches ?? 0}
            </span>
            <span aria-hidden="true">·</span>
            <span>Monitorowane instancje modeli: {availableInstances.length}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5">
            <label
              htmlFor="vram-breach-sim-target"
              className="sr-only"
            >
              Docelowa instancja modelu dla testu przekroczenia VRAM
            </label>
            <select
              id="vram-breach-sim-target"
              value={simulationTargetInstanceId}
              onChange={(e) => setSimulationTargetInstanceId(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              title="Wybierz instancję modelu, na której chcesz zasymulować skok alokacji KV-Cache >90% VRAM"
            >
              <option value="auto">
                Cel testu: {selectedFacet ? selectedFacet.modelId : 'Domyślna pula aktywna'}
              </option>
              {availableInstances.map((inst) => (
                <option key={inst.instanceId} value={inst.instanceId}>
                  Skok KV: {inst.modelId} ({inst.instanceId})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={mutationBusyId !== null}
              onClick={() => void handleSimulateBreachForTarget()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-rose-500/60 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>
                {mutationBusyId === 'simulate_breach'
                  ? 'Rejestrowanie…'
                  : 'Symuluj przekroczenie >90%'}
              </span>
            </button>
          </div>

          <button
            type="button"
            disabled={
              mutationBusyId !== null || (summary?.unacknowledgedCount ?? 0) === 0
            }
            onClick={() => void handleAcknowledgeAllActive()}
            title={
              (summary?.unacknowledgedCount ?? 0) === 0
                ? 'Brak niepotwierdzonych alarmów VRAM w bieżącym widoku'
                : 'Potwierdź wszystkie aktywne incydenty przekroczenia VRAM'
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>
              Potwierdź aktywne ({summary?.unacknowledgedCount ?? 0})
            </span>
          </button>

          <button
            type="button"
            disabled={mutationBusyId !== null}
            onClick={() => void handleCompactKvCache()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Database className="w-3.5 h-3.5 text-indigo-500" />
            <span>Kompaktuj KV-Cache</span>
          </button>

          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void fetchBreachHistory(false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>Odśwież</span>
          </button>
        </div>
      </div>

      {/* Action Confirmation Feedback */}
      {feedbackMessage && (
        <div className="p-2.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">{feedbackMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="underline text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ukryj
          </button>
        </div>
      )}

      {/* Distinct Error State */}
      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-900 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 font-semibold text-red-800 dark:text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span>Błąd synchronizacji historii przekroczeń limitu VRAM</span>
            </div>
            <p className="font-mono text-[11px] text-red-700 dark:text-red-300">
              {error}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchBreachHistory(false)}
            className="px-3 py-1.5 text-xs font-semibold rounded-md bg-red-600 hover:bg-red-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ponów pobieranie
          </button>
        </div>
      )}

      {/* Decision-Oriented KPI Summary Strip */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-[11px] text-slate-500 block">
              Incydenty w Widoku / Łącznie
            </span>
            <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
              <span className="text-base font-bold text-slate-900 dark:text-slate-100">
                {summary.filteredBreachesCount} / {summary.totalStoredBreaches}
              </span>
              <span className="text-[11px] text-slate-500">
                Aktywne: {summary.unacknowledgedCount} · Potw.: {summary.acknowledgedCount}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-[11px] text-slate-500 block">
              Szczytowe Zużycie VRAM w Wyborze
            </span>
            <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
              <span
                className={`text-base font-bold ${
                  summary.peakVramUtilizationPct > thresholdPct
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {summary.peakVramUtilizationPct > 0
                  ? `${summary.peakVramUtilizationPct.toFixed(1)}%`
                  : '—'}
              </span>
              <span className="text-[11px] text-slate-500">
                {summary.peakVramUsedMb > 0
                  ? `${summary.peakVramUsedMb} / ${gpuVramTotalMb} MB`
                  : `Pojemność ${gpuVramTotalMb} MB`}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-[11px] text-slate-500 block">
              Średnie Przekroczenie Ponad &gt;{thresholdPct}%
            </span>
            <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
              <span className="text-base font-bold text-amber-600 dark:text-amber-400">
                {summary.filteredBreachesCount > 0
                  ? `+${summary.avgExceededByMb} MB`
                  : '0 MB'}
              </span>
              <span className="text-[11px] text-slate-500">
                Krytyczne ≥95%: {summary.criticalBreachCount}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1 min-w-0">
            <span className="text-[11px] text-slate-500 block">
              Dominująca Instancja w Wyborze
            </span>
            <div className="font-mono tabular-nums min-w-0">
              <span
                className="text-xs font-semibold text-slate-900 dark:text-slate-100 block truncate"
                title={summary.mostFrequentTopModelLabel ?? 'Brak przekroczeń'}
              >
                {summary.mostFrequentTopModelLabel ?? 'Brak przekroczeń'}
              </span>
              <span className="text-[10.5px] text-slate-500 block truncate">
                {summary.mostFrequentTopInstanceId ?? 'Brak zarejestrowanego sprawcy'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Filter Bar: Model Instance Selector + Match Scope + Status + Severity + Search & Sort */}
      <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          {/* 1. Primary Filter: Model Instance */}
          <div className="lg:col-span-5">
            <label
              htmlFor="vram-breach-instance-filter"
              className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              <Filter className="w-3.5 h-3.5 text-indigo-500" />
              <span>Filtruj po instancji modelu</span>
            </label>
            <select
              id="vram-breach-instance-filter"
              value={selectedInstanceId}
              onChange={(e) => handleSelectInstanceFilter(e.target.value)}
              className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <option value="all">
                Wszystkie instancje modeli ({summary?.totalStoredBreaches ?? 0} incydentów)
              </option>
              {availableInstances.map((inst) => (
                <option key={inst.instanceId} value={inst.instanceId}>
                  {inst.instanceLabel} [{inst.instanceId}] — sprawca: {inst.primaryCulpritCount} · udział: {inst.totalBreachParticipations}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Match Scope Toggle (Primary Culprit vs Any Participating Allocation) */}
          <div className="lg:col-span-3">
            <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Tryb dopasowania instancji
            </span>
            <div
              role="group"
              aria-label="Tryb dopasowania filtra instancji modelu"
              className="inline-flex w-full p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
            >
              <button
                type="button"
                onClick={() => setMatchScope('primary_culprit')}
                className={`flex-1 px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  matchScope === 'primary_culprit'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Główny sprawca
              </button>
              <button
                type="button"
                onClick={() => setMatchScope('participating')}
                className={`flex-1 px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  matchScope === 'participating'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Dowolny udział
              </button>
            </div>
          </div>

          {/* 3. Free-text Search */}
          <div className="lg:col-span-4">
            <label
              htmlFor="vram-breach-search-input"
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              Wyszukaj incydent, próbkę lub sesję Dojo
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="vram-breach-search-input"
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="ID alarmu, model, instancja, run_..."
                className="w-full pl-8 pr-7 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              />
              {searchInput.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('')
                    setDebouncedSearch('')
                  }}
                  aria-label="Wyczyść wyszukiwanie"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Quick-Select Interactive Model Instance Filter Buttons */}
        {availableInstances.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => handleSelectInstanceFilter('all')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedInstanceId === 'all'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-900 dark:border-slate-100'
                  : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Wszystkie ({summary?.totalStoredBreaches ?? 0})
            </button>
            {availableInstances.map((inst) => {
              const isSelected = selectedInstanceId === inst.instanceId
              const countForScope =
                matchScope === 'primary_culprit'
                  ? inst.primaryCulpritCount
                  : inst.totalBreachParticipations
              return (
                <button
                  key={inst.instanceId}
                  type="button"
                  onClick={() =>
                    handleSelectInstanceFilter(
                      isSelected ? 'all' : inst.instanceId,
                    )
                  }
                  title={`${inst.instanceLabel} (${inst.instanceId}) — główny sprawca: ${inst.primaryCulpritCount}, udział: ${inst.totalBreachParticipations}`}
                  className={`px-2.5 py-1 text-[11px] font-mono tabular-nums rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {inst.modelId} ({countForScope})
                </button>
              )
            })}
          </div>
        )}

        {/* Secondary Filter Row: Status, Severity, Sort & Reset */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filtr statusu potwierdzenia przekroczenia VRAM"
              className="inline-flex p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
            >
              {(
                [
                  { id: 'all', label: 'Wszystkie statusy' },
                  { id: 'active', label: 'Aktywne' },
                  { id: 'acknowledged', label: 'Potwierdzone' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Filtr poziomu przekroczenia limitu VRAM"
              className="inline-flex p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
            >
              {(
                [
                  { id: 'all', label: 'Wszystkie poziomy' },
                  { id: 'critical_breach', label: 'Krytyczne (≥95%)' },
                  { id: 'warning_breach', label: `Ostrzegawcze (>${thresholdPct}%)` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSeverityFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                    severityFilter === tab.id
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              <span>Sortowanie:</span>
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as VramBreachSortMode)}
                className="px-2 py-1 text-xs font-mono rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
              >
                <option value="newest">Najnowsze przekroczenia</option>
                <option value="highest_vram_pct">Najwyższe zużycie VRAM (%)</option>
                <option value="highest_exceeded_mb">Największe przekroczenie (+MB)</option>
              </select>
            </label>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>Wyczyść filtry</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Area: Loading / Empty Store / Empty Filter / Populated Table + Detail Inspector */}
      {loading ? (
        <div
          aria-busy="true"
          aria-label="Ładowanie historii przekroczeń limitu pamięci VRAM"
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] divide-y divide-slate-200 dark:divide-slate-800"
        >
          {[0, 1, 2, 3].map((rowIdx) => (
            <div
              key={rowIdx}
              className="h-11 px-4 flex items-center justify-between gap-4 animate-pulse"
            >
              <div className="h-3 w-40 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-48 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      ) : (summary?.totalStoredBreaches ?? 0) === 0 ? (
        <div className="p-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] text-center space-y-3">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Brak zarejestrowanych przekroczeń limitu pamięci VRAM (&gt;{thresholdPct}%)
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
            Środowisko Dojo pracuje obecnie w bezpiecznym budżecie pamięci Tensor VRAM. Każdy skok alokacji wag modeli oraz buforów KV-Cache powyżej progu &gt;{thresholdPct}% zostanie tutaj zapisany wraz ze zrzutem wszystkich aktywnych instancji modeli.
          </p>
          <div className="pt-1">
            <button
              type="button"
              disabled={mutationBusyId !== null}
              onClick={() => void handleSimulateBreachForTarget()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Symuluj pierwsze przekroczenie VRAM &gt;90%</span>
            </button>
          </div>
        </div>
      ) : sortedEvents.length === 0 ? (
        <div className="p-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] text-center space-y-3">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Brak incydentów spełniających wybrane kryteria filtrowania
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
            {selectedFacet && matchScope === 'primary_culprit'
              ? `Instancja „${selectedFacet.instanceLabel}” (${selectedFacet.instanceId}) nie była głównym sprawcą szczytu w wybranym zakresie, ale uczestniczyła w ${selectedFacet.totalBreachParticipations} przekroczeniach pamięci VRAM.`
              : `W dzienniku znajduje się ${summary?.totalStoredBreaches ?? 0} przekroczeń VRAM, lecz żadne nie pasuje do aktywnego zestawu filtrów.`}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {selectedFacet &&
              matchScope === 'primary_culprit' &&
              selectedFacet.totalBreachParticipations > 0 && (
                <button
                  type="button"
                  onClick={() => setMatchScope('participating')}
                  className="px-3 py-1.5 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Pokaż incydenty z udziałem tej instancji (
                  {selectedFacet.totalBreachParticipations})
                </button>
              )}
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Wyczyść wszystkie filtry
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left 7 Columns: High-Density Operational Breach Table */}
          <div className="xl:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[10.5px] font-mono text-slate-500">
                    <th className="py-2 px-3">Czas i ID Incydentu</th>
                    <th className="py-2 px-2.5 text-right">VRAM / Przekroczenie</th>
                    <th className="py-2 px-2.5">
                      {selectedFacet
                        ? `Instancja: ${selectedFacet.modelId}`
                        : 'Dominująca Instancja Modelu'}
                    </th>
                    <th className="py-2 px-3 text-right">Status i Akcja</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {sortedEvents.map((evt) => {
                    const isSelected = selectedEvent?.alertId === evt.alertId
                    const isCritical = evt.breachSeverity === 'critical_breach'
                    const matchingInst =
                      selectedInstanceId !== 'all'
                        ? (evt.modelInstances ?? []).find(
                            (m) => m.instanceId === selectedInstanceId,
                          ) ?? null
                        : null

                    return (
                      <tr
                        key={evt.alertId}
                        tabIndex={0}
                        aria-selected={isSelected}
                        onClick={() => setSelectedAlertId(evt.alertId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setSelectedAlertId(evt.alertId)
                          }
                        }}
                        className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${
                          isSelected
                            ? 'bg-indigo-50/75 dark:bg-indigo-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="py-2.5 px-3 align-top">
                          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {formatTimestamp(evt.triggeredAt)}
                          </div>
                          <div
                            className="text-[10.5px] font-mono text-slate-500 truncate max-w-[175px]"
                            title={evt.alertId}
                          >
                            {evt.alertId} · {isCritical ? 'Krytyczne' : 'Ostrzegawcze'}
                          </div>
                        </td>

                        <td className="py-2.5 px-2.5 text-right align-top font-mono tabular-nums whitespace-nowrap">
                          <div
                            className={`font-bold ${
                              isCritical
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {evt.vramUtilizationPct.toFixed(1)}% ({evt.gpuVramUsedMb} MB)
                          </div>
                          <div className="text-[10.5px] text-slate-500">
                            +{evt.exceededByMb ?? 0} MB ponad &gt;{evt.thresholdPct}%
                          </div>
                        </td>

                        <td className="py-2.5 px-2.5 align-top">
                          {matchingInst ? (
                            <div className="space-y-0.5 min-w-0">
                              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[220px]">
                                {matchingInst.allocatedVramMb} MB ({matchingInst.shareOfTotalVramPct.toFixed(1)}% GPU)
                              </div>
                              <div className="text-[10.5px] font-mono tabular-nums text-slate-500 truncate max-w-[230px]">
                                Wagi {matchingInst.weightsVramMb} + KV {matchingInst.kvCacheVramMb} MB
                                {evt.topInstanceId === matchingInst.instanceId
                                  ? ' · Sprawca #1'
                                  : ''}
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-0.5 min-w-0">
                              <div
                                className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[230px]"
                                title={evt.topModelLabel}
                              >
                                {evt.topModelLabel}
                              </div>
                              <div
                                className="text-[10.5px] font-mono tabular-nums text-slate-500 truncate max-w-[230px]"
                                title={evt.topInstanceId}
                              >
                                {evt.topModelVramMb} MB · {evt.activeModelsCount} instancji ·{' '}
                                {evt.topInstanceId}
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-right align-top whitespace-nowrap">
                          {evt.acknowledged ? (
                            <div className="space-y-0.5">
                              <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 block">
                                Potwierdzony
                              </span>
                              <span className="text-[10px] font-mono text-slate-500 block truncate max-w-[120px] ml-auto">
                                {evt.acknowledgedBy ?? 'operator'}
                              </span>
                            </div>
                          ) : (
                            <div className="flex flex-col items-end gap-1">
                              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                Aktywny alarm
                              </span>
                              <button
                                type="button"
                                disabled={mutationBusyId !== null}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleAcknowledgeSingle(evt.alertId)
                                }}
                                className="px-2 py-0.5 text-[11px] font-medium rounded border border-rose-400 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                {mutationBusyId === evt.alertId ? 'Zapis…' : 'Potwierdź'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right 5 Columns: Selected Breach Technical Evidence & Per-Instance Breakdown Inspector */}
          {selectedEvent && (
            <div className="xl:col-span-5 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Layers className="w-4 h-4 text-indigo-500 shrink-0" />
                    <span>Szczegóły Incydentu i Rozkład Instancji Modeli</span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 break-all">
                    ID: {selectedEvent.alertId} · Próbka: {selectedEvent.sampleId}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyEvidenceJson(selectedEvent)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedAlertId === selectedEvent.alertId ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Skopiowano JSON</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Kopiuj dowód JSON</span>
                    </>
                  )}
                </button>
              </div>

              {/* Technical Telemetry Metadata Readout */}
              <div className="p-3 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                  <span className="font-bold text-rose-600 dark:text-rose-400">
                    VRAM: {selectedEvent.vramUtilizationPct.toFixed(1)}% (
                    {selectedEvent.gpuVramUsedMb} / {selectedEvent.gpuVramTotalMb} MB)
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">
                    Przekroczenie: +{selectedEvent.exceededByMb ?? 0} MB (+
                    {(selectedEvent.exceededByPct ?? 0).toFixed(1)} pp)
                  </span>
                </div>

                {/* Pure SVG Proportional VRAM Breakdown Bar with 90% Threshold Marker (Zero inline styles) */}
                <div className="space-y-1">
                  <svg
                    viewBox="0 0 100 7"
                    preserveAspectRatio="none"
                    className="w-full h-2.5 rounded overflow-hidden bg-slate-200 dark:bg-slate-800"
                    role="img"
                    aria-label={`Rozkład alokacji VRAM podczas przekroczenia ${selectedEvent.vramUtilizationPct.toFixed(1)}%`}
                  >
                    {(() => {
                      let cursorPct = 0
                      return (selectedEvent.modelInstances ?? []).map(
                        (inst, idx) => {
                          const widthPct = Math.max(
                            0.5,
                            Math.min(
                              100 - cursorPct,
                              (inst.allocatedVramMb /
                                Math.max(1, selectedEvent.gpuVramTotalMb)) *
                                100,
                            ),
                          )
                          const xPos = cursorPct
                          cursorPct += widthPct
                          const fill =
                            BREACH_SLICE_COLORS[
                              idx % BREACH_SLICE_COLORS.length
                            ] ?? '#6366f1'
                          return (
                            <rect
                              key={inst.instanceId}
                              x={xPos}
                              y={0}
                              width={widthPct}
                              height={7}
                              fill={fill}
                            />
                          )
                        },
                      )
                    })()}
                    <line
                      x1={selectedEvent.thresholdPct}
                      y1={0}
                      x2={selectedEvent.thresholdPct}
                      y2={7}
                      stroke="#e11d48"
                      strokeWidth={0.9}
                    />
                  </svg>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums text-slate-500">
                    <span>
                      Wolne VRAM w szczycie: {selectedEvent.gpuVramFreeMb} MB · GPU Core:{' '}
                      {selectedEvent.gpuUtilizationPct.toFixed(1)}%
                    </span>
                    <span className="text-rose-600 dark:text-rose-400 font-semibold">
                      Linia progu: {selectedEvent.thresholdPct}%
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1.5 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-500">
                  <span>Czas: {formatTimestamp(selectedEvent.triggeredAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Źródło: {formatTriggerSourceLabel(selectedEvent.triggerSource)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Aktywne sesje Dojo: {selectedEvent.activeDojoRunsCount}</span>
                  {selectedEvent.acknowledged && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-700 dark:text-emerald-400">
                        Potwierdził: {selectedEvent.acknowledgedBy ?? 'operator'} (
                        {selectedEvent.acknowledgedAt
                          ? formatTimestamp(selectedEvent.acknowledgedAt)
                          : '—'}
                        )
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Per-Model-Instance Snapshot List at the Exact Moment of Breach */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Instancje modeli rezydentne w VRAM ({selectedEvent.modelInstances?.length ?? 0})
                  </span>
                  <span className="text-[10.5px] font-mono text-slate-500">
                    Wagi + KV-Cache MB
                  </span>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                  {(selectedEvent.modelInstances ?? []).map((inst, idx) => {
                    const isFilteredTarget =
                      selectedInstanceId === inst.instanceId
                    const isTopCulprit =
                      selectedEvent.topInstanceId === inst.instanceId
                    const swatchColor =
                      BREACH_SLICE_COLORS[idx % BREACH_SLICE_COLORS.length] ??
                      '#6366f1'

                    return (
                      <div
                        key={inst.instanceId}
                        className={`p-2.5 space-y-1.5 text-xs ${
                          isFilteredTarget
                            ? 'bg-indigo-50/70 dark:bg-indigo-950/25'
                            : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <svg
                              viewBox="0 0 10 10"
                              className="w-2.5 h-2.5 mt-1 shrink-0"
                              aria-hidden="true"
                            >
                              <rect
                                x={0}
                                y={0}
                                width={10}
                                height={10}
                                rx={2}
                                fill={swatchColor}
                              />
                            </svg>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                                {inst.instanceLabel}
                                {isTopCulprit ? ' · Główny sprawca' : ''}
                              </div>
                              <div className="text-[10.5px] font-mono text-slate-500 break-all">
                                {inst.instanceId} · {inst.quantization} ·{' '}
                                {formatRoleLabel(inst.role)} ·{' '}
                                {formatInstanceStatusLabel(inst.status)}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono tabular-nums whitespace-nowrap shrink-0">
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {inst.allocatedVramMb} MB
                            </div>
                            <div className="text-[10.5px] text-indigo-600 dark:text-indigo-400">
                              {inst.shareOfUsedVramPct.toFixed(1)}% użytego VRAM
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pl-4.5">
                          <div className="text-[10.5px] font-mono tabular-nums text-slate-500">
                            Wagi: {inst.weightsVramMb} MB · KV-Cache: {inst.kvCacheVramMb} MB ·
                            Sesje: {inst.activeSessionsCount}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {inst.linkedRunIds.map((runId) => (
                              <button
                                key={runId}
                                type="button"
                                onClick={() => onSelectRun?.(runId)}
                                className="px-2 py-0.5 text-[10.5px] font-mono rounded border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                Sesja {runId}
                              </button>
                            ))}

                            <button
                              type="button"
                              onClick={() =>
                                handleSelectInstanceFilter(
                                  isFilteredTarget ? 'all' : inst.instanceId,
                                )
                              }
                              className="px-2 py-0.5 text-[10.5px] font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {isFilteredTarget
                                ? 'Pokaż wszystkie'
                                : 'Filtruj po tej instancji'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Next Operational Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                {!selectedEvent.acknowledged ? (
                  <button
                    type="button"
                    disabled={mutationBusyId !== null}
                    onClick={() =>
                      void handleAcknowledgeSingle(selectedEvent.alertId)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Potwierdź ten incydent</span>
                  </button>
                ) : (
                  <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                    Incydent został już potwierdzony
                  </span>
                )}

                <button
                  type="button"
                  disabled={mutationBusyId !== null}
                  onClick={() => void handleCompactKvCache()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Zwolnij bufor KV-Cache</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
