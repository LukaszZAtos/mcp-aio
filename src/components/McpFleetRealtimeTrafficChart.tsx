import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  AreaChart as AreaChartIcon,
  BarChart3,
  Clock,
  Filter,
  Gauge,
  Pause,
  Play,
  RefreshCw,
  Server,
  ShieldAlert,
  X,
} from 'lucide-react'
import {
  Area,
  Bar,
  Brush,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { apiRequest } from '../lib/api'
import type {
  McpFleetRealtimeTrafficLatencyPoint,
  McpFleetRealtimeTrafficLatencyReport,
  McpFleetRealtimeTrafficWindowSeconds,
} from '../types'

interface McpFleetRealtimeTrafficChartProps {
  selectedServerId: string
  onSelectServer: (serverId: string) => void
  livePollingEnabled: boolean
  pollIntervalMs: number
  slaLatencyThresholdMs?: number
  refreshTrigger?: string | number
}

type SeriesKey = 'rpm' | 'avgLatency' | 'p95Latency' | 'heartbeatRtt' | 'slaLine'
type ChartVolumeStyle = 'bars' | 'area'

const WINDOW_OPTIONS: Array<{ value: McpFleetRealtimeTrafficWindowSeconds; label: string }> = [
  { value: 60, label: '1 min' },
  { value: 300, label: '5 min' },
  { value: 900, label: '15 min' },
]

const SERIES_META: Array<{
  key: SeriesKey
  label: string
  swatchClass: string
  unit: string
}> = [
  { key: 'rpm', label: 'Natężenie', swatchClass: 'bg-blue-500', unit: 'req/min' },
  { key: 'avgLatency', label: 'Średnia latencja', swatchClass: 'bg-emerald-500', unit: 'ms' },
  { key: 'p95Latency', label: 'Latencja P95', swatchClass: 'bg-amber-500', unit: 'ms' },
  { key: 'heartbeatRtt', label: 'Heartbeat RTT', swatchClass: 'bg-violet-500', unit: 'ms' },
  { key: 'slaLine', label: 'Próg SLA', swatchClass: 'bg-rose-500', unit: 'ms' },
]

const CHART_MARGIN = { top: 14, right: 18, left: 6, bottom: 8 }
const AXIS_TICK_PROPS = { fontSize: 11, fill: '#64748b' }
const RPM_LABEL_PROPS = {
  value: 'req/min',
  angle: -90,
  position: 'insideLeft' as const,
  offset: 8,
  fontSize: 11,
  fill: '#64748b',
}
const LATENCY_LABEL_PROPS = {
  value: 'ms',
  angle: 90,
  position: 'insideRight' as const,
  offset: 8,
  fontSize: 11,
  fill: '#64748b',
}
const BAR_RADIUS: [number, number, number, number] = [4, 4, 0, 0]
const ACTIVE_DOT_AVG = { r: 4, fill: '#10b981', stroke: '#ffffff', strokeWidth: 1.5 }
const ACTIVE_DOT_P95 = { r: 4, fill: '#f59e0b', stroke: '#ffffff', strokeWidth: 1.5 }
const ACTIVE_DOT_RTT = { r: 4, fill: '#8b5cf6', stroke: '#ffffff', strokeWidth: 1.5 }

function formatMs(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—'
  return `${Math.round(val)} ms`
}

function formatClockTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleTimeString('pl-PL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return '—'
  }
}

interface CustomTooltipPayloadItem {
  payload?: McpFleetRealtimeTrafficLatencyPoint
}

interface CustomTooltipProps {
  active?: boolean
  payload?: CustomTooltipPayloadItem[]
  slaThresholdMs: number
}

function RealtimeTrafficTooltip({
  active,
  payload,
  slaThresholdMs,
}: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  const pt = payload[0]?.payload
  if (!pt) return null

  return (
    <div className="min-w-[240px] max-w-[320px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 p-3 shadow-lg text-xs text-slate-800 dark:text-slate-100">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-1.5 mb-2">
        <span className="font-mono font-semibold text-slate-900 dark:text-white">
          {pt.label} UTC
        </span>
        {pt.slaBreached ? (
          <span className="inline-flex items-center gap-1 rounded bg-rose-100 dark:bg-rose-950/60 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
            <ShieldAlert className="w-3 h-3" />
            Przekroczone SLA (&gt;{slaThresholdMs} ms)
          </span>
        ) : (
          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Przedział #{pt.bucketIndex + 1}
          </span>
        )}
      </div>

      <div className="space-y-1.5 tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2 h-2 rounded-xs bg-blue-500 shrink-0" />
            Natężenie
          </span>
          <span className="font-mono font-semibold text-slate-900 dark:text-white">
            {pt.requestsPerMin} req/min ({pt.requestCount} zap.)
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            Średnia latencja
          </span>
          <span className="font-mono font-medium text-slate-900 dark:text-white">
            {formatMs(pt.avgLatencyMs)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            Latencja P95
          </span>
          <span className="font-mono font-medium text-slate-900 dark:text-white">
            {formatMs(pt.p95LatencyMs)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2 h-2 rounded-full bg-violet-500 shrink-0" />
            Heartbeat RTT
          </span>
          <span className="font-mono font-medium text-slate-900 dark:text-white">
            {formatMs(pt.heartbeatRttMs)}
          </span>
        </div>

        {pt.errorCount > 0 && (
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-200 dark:border-slate-800 text-rose-600 dark:text-rose-400">
            <span>Błędy wywołań</span>
            <span className="font-mono font-semibold">
              {pt.errorCount} ({pt.errorRatePct}%)
            </span>
          </div>
        )}
      </div>

      {pt.perServer.length > 0 && (
        <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
            Aktywne serwery w przedziale (kliknij, aby zbadać):
          </div>
          <div className="space-y-1">
            {pt.perServer.slice(0, 3).map((srv) => (
              <div
                key={srv.serverId}
                className="flex items-center justify-between gap-2 text-[11px] tabular-nums"
              >
                <span className="truncate text-slate-700 dark:text-slate-300 max-w-[165px]">
                  {srv.serverName}
                </span>
                <span className="font-mono text-slate-600 dark:text-slate-400 shrink-0">
                  {srv.requestCount} zap. · {formatMs(srv.avgLatencyMs)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export const McpFleetRealtimeTrafficChart: React.FC<McpFleetRealtimeTrafficChartProps> = ({
  selectedServerId,
  onSelectServer,
  livePollingEnabled,
  pollIntervalMs,
  slaLatencyThresholdMs,
  refreshTrigger,
}) => {
  const [windowSeconds, setWindowSeconds] = useState<McpFleetRealtimeTrafficWindowSeconds>(300)
  const [volumeStyle, setVolumeStyle] = useState<ChartVolumeStyle>('bars')
  const [localLiveEnabled, setLocalLiveEnabled] = useState<boolean>(livePollingEnabled)
  const [visibleSeries, setVisibleSeries] = useState<Record<SeriesKey, boolean>>({
    rpm: true,
    avgLatency: true,
    p95Latency: true,
    heartbeatRtt: true,
    slaLine: true,
  })
  const [report, setReport] = useState<McpFleetRealtimeTrafficLatencyReport | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [selectedBucketIndex, setSelectedBucketIndex] = useState<number | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const hasLoadedRef = useRef<boolean>(false)

  useEffect(() => {
    setLocalLiveEnabled(livePollingEnabled)
  }, [livePollingEnabled])

  const fetchTraffic = useCallback(
    async (mode: 'initial' | 'poll' | 'manual' = 'poll') => {
      if (abortRef.current) {
        abortRef.current.abort()
      }
      const controller = new AbortController()
      abortRef.current = controller

      if (!hasLoadedRef.current || mode === 'initial') {
        setLoading(true)
      } else if (mode === 'manual') {
        setRefreshing(true)
      }

      try {
        const params = new URLSearchParams({
          windowSeconds: String(windowSeconds),
          buckets: '24',
        })
        if (selectedServerId && selectedServerId !== 'all') {
          params.set('serverId', selectedServerId)
        }

        const data = await apiRequest<{ traffic?: McpFleetRealtimeTrafficLatencyReport }>(
          `/api/mcp/fleet-overview/realtime-traffic?${params.toString()}`,
          { signal: controller.signal },
        )
        if (!data.traffic || !Array.isArray(data.traffic.points)) {
          throw new Error('Nieprawidłowy format odpowiedzi telemetrii ruchu MCP.')
        }

        setReport(data.traffic)
        setError(null)
        setLastSyncedAt(data.traffic.generatedAt)
        hasLoadedRef.current = true
      } catch (err) {
        if (controller.signal.aborted) return
        setError(err instanceof Error ? err.message : 'Nie udało się pobrać danych telemetrii.')
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    },
    [selectedServerId, windowSeconds],
  )

  // Initial & filter/window/refreshTrigger fetch
  useEffect(() => {
    void fetchTraffic(hasLoadedRef.current ? 'poll' : 'initial')
    return () => {
      if (abortRef.current) {
        abortRef.current.abort()
      }
    }
  }, [fetchTraffic, refreshTrigger])

  // Real-time live polling timer
  useEffect(() => {
    if (!localLiveEnabled) return
    const effectiveInterval = Math.max(3000, Math.min(30000, pollIntervalMs || 5000))
    const timer = window.setInterval(() => {
      void fetchTraffic('poll')
    }, effectiveInterval)
    return () => window.clearInterval(timer)
  }, [localLiveEnabled, pollIntervalMs, fetchTraffic])

  // Reset selected bucket if window or server scope changes
  useEffect(() => {
    setSelectedBucketIndex(null)
  }, [windowSeconds, selectedServerId])

  const effectiveSlaThresholdMs = useMemo(() => {
    if (
      typeof slaLatencyThresholdMs === 'number' &&
      Number.isFinite(slaLatencyThresholdMs) &&
      slaLatencyThresholdMs > 0
    ) {
      return Math.round(slaLatencyThresholdMs)
    }
    return report?.slaLatencyThresholdMs ?? 350
  }, [slaLatencyThresholdMs, report?.slaLatencyThresholdMs])

  const points = useMemo(() => report?.points ?? [], [report?.points])

  const selectedBucket = useMemo<McpFleetRealtimeTrafficLatencyPoint | null>(() => {
    if (selectedBucketIndex === null) return null
    return points.find((p) => p.bucketIndex === selectedBucketIndex) ?? null
  }, [points, selectedBucketIndex])

  const hasAnyLatencySample = useMemo(
    () =>
      points.some(
        (p) =>
          p.avgLatencyMs !== null || p.p95LatencyMs !== null || p.heartbeatRttMs !== null,
      ),
    [points],
  )

  const latencyAxisMax = useMemo(() => {
    let maxVal = 0
    for (const p of points) {
      if (visibleSeries.avgLatency && p.avgLatencyMs !== null) {
        maxVal = Math.max(maxVal, p.avgLatencyMs)
      }
      if (visibleSeries.p95Latency && p.p95LatencyMs !== null) {
        maxVal = Math.max(maxVal, p.p95LatencyMs)
      }
      if (visibleSeries.heartbeatRtt && p.heartbeatRttMs !== null) {
        maxVal = Math.max(maxVal, p.heartbeatRttMs)
      }
    }
    if (visibleSeries.slaLine) {
      maxVal = Math.max(maxVal, effectiveSlaThresholdMs)
    }
    if (maxVal <= 0) return 100
    return Math.ceil((maxVal * 1.18) / 10) * 10
  }, [points, visibleSeries, effectiveSlaThresholdMs])

  const toggleSeries = useCallback((key: SeriesKey) => {
    setVisibleSeries((prev) => ({ ...prev, [key]: !prev[key] }))
  }, [])

  const handleChartClick = useCallback(
    (state: {
      activeTooltipIndex?: number | string | null
      activePayload?: Array<{ payload?: McpFleetRealtimeTrafficLatencyPoint }>
    }) => {
      const fromPayload = state?.activePayload?.[0]?.payload?.bucketIndex
      if (typeof fromPayload === 'number') {
        setSelectedBucketIndex((prev) => (prev === fromPayload ? null : fromPayload))
        return
      }
      if (typeof state?.activeTooltipIndex === 'number') {
        const pt = points[state.activeTooltipIndex]
        if (pt) {
          setSelectedBucketIndex((prev) => (prev === pt.bucketIndex ? null : pt.bucketIndex))
        }
      }
    },
    [points],
  )

  return (
    <section
      aria-label="Natężenie zapytań i opóźnienia floty MCP w czasie rzeczywistym"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 space-y-4"
    >
      {/* Header + Primary Controls */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Natężenie zapytań i opóźnienia floty MCP (czas rzeczywisty)
            </h2>
            {localLiveEnabled ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Live · co {Math.round(Math.max(3000, pollIntervalMs || 5000) / 1000)}s
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                Wstrzymano
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Rzeczywiste wywołania narzędzi MCP oraz próbki Heartbeat RTT zagregowane w{' '}
            <span className="font-mono text-slate-800 dark:text-slate-200">
              {report?.bucketCount ?? 24}
            </span>{' '}
            przedziałach ({report?.bucketDurationSeconds ?? Number((windowSeconds / 24).toFixed(1))}s).
            Kliknij dowolny punkt wykresu, aby sprawdzić rozbicie na serwery.
          </p>
        </div>

        {/* Right Toolbar: Window, Server Filter, Chart Mode, Live/Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Time Window Segmented Control */}
          <div
            role="group"
            aria-label="Okno czasowe telemetrii"
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-0.5"
          >
            {WINDOW_OPTIONS.map((opt) => {
              const active = windowSeconds === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setWindowSeconds(opt.value)}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          {/* Server Scope Selector */}
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200">
            <Server className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <span className="sr-only">Zakres serwera MCP</span>
            <select
              aria-label="Filtr serwera MCP na wykresie ruchu"
              value={selectedServerId}
              onChange={(e) => onSelectServer(e.target.value)}
              className="bg-transparent text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none max-w-[200px]"
            >
              <option value="all" className="bg-white dark:bg-slate-900">
                Cała flota MCP ({report?.servers.length ?? 0})
              </option>
              {(report?.servers ?? []).map((srv) => (
                <option
                  key={srv.serverId}
                  value={srv.serverId}
                  className="bg-white dark:bg-slate-900"
                >
                  {srv.serverName} ({srv.totalRequestsInWindow})
                </option>
              ))}
            </select>
          </label>

          {/* Bars vs Area Volume Style Toggle */}
          <div
            role="group"
            aria-label="Styl wykresu natężenia"
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-0.5"
          >
            <button
              type="button"
              onClick={() => setVolumeStyle('bars')}
              aria-pressed={volumeStyle === 'bars'}
              title="Słupki natężenia + linie opóźnień"
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                volumeStyle === 'bars'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Słupki</span>
            </button>
            <button
              type="button"
              onClick={() => setVolumeStyle('area')}
              aria-pressed={volumeStyle === 'area'}
              title="Obszar natężenia + linie opóźnień"
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                volumeStyle === 'area'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <AreaChartIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Obszar</span>
            </button>
          </div>

          {/* Live Toggle & Manual Refresh */}
          <button
            type="button"
            onClick={() => setLocalLiveEnabled((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            {localLiveEnabled ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                Pauza
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                Wznów Live
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void fetchTraffic('manual')}
            disabled={refreshing}
            aria-label="Odśwież wykres natężenia i opóźnień"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Odśwież
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3 py-2.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Natężenie (teraz / szczyt)</span>
            <Activity className="w-3.5 h-3.5 text-blue-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-lg font-semibold text-slate-900 dark:text-white font-mono">
              {report ? report.summary.currentRpm : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              / {report ? report.summary.peakRpm : '—'} req/min
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3 py-2.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Zapytania w oknie</span>
            <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-lg font-semibold text-slate-900 dark:text-white font-mono">
              {report ? report.summary.totalRequests : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              (śr. {report ? report.summary.avgRpm : '—'} req/min)
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3 py-2.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Latencja Śr. / P95</span>
            <Gauge className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-lg font-semibold text-slate-900 dark:text-white font-mono">
              {formatMs(report?.summary.avgLatencyMs)}
            </span>
            <span className="text-xs text-amber-600 dark:text-amber-400 font-mono">
              P95: {formatMs(report?.summary.p95LatencyMs)}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3 py-2.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Błędy / Przekroczenia SLA</span>
            <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span
              className={`text-lg font-semibold font-mono ${
                (report?.summary.totalErrors ?? 0) > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {report ? `${report.summary.totalErrors} (${report.summary.errorRatePct}%)` : '—'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              · SLA: {report?.summary.slaBreachBucketsCount ?? 0}
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Series Visibility Toggles + Sync Timestamp */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Widoczność serii na wykresie">
          {SERIES_META.map((item) => {
            const active = visibleSeries[item.key]
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleSeries(item.key)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  active
                    ? 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'border-slate-200 dark:border-slate-800 bg-transparent text-slate-400 dark:text-slate-500 line-through'
                }`}
              >
                <span className={`w-2 h-2 rounded-xs ${item.swatchClass} ${active ? 'opacity-100' : 'opacity-30'}`} />
                {item.label}
              </button>
            )
          })}
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          Zakres: <span className="text-slate-700 dark:text-slate-200">{report?.scopeServerName ?? 'Cała flota MCP'}</span>
          {lastSyncedAt ? ` · Sync ${formatClockTime(lastSyncedAt)}` : ''}
        </div>
      </div>

      {/* Error Alert Banner (preserves last known chart if already loaded) */}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span className="truncate">
              Brak aktualnego połączenia z telemetrią ruchu: {error}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void fetchTraffic('manual')}
            className="inline-flex items-center gap-1 rounded-md border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            Ponów pobieranie
          </button>
        </div>
      )}

      {/* Main Chart Body: Loading Skeleton vs Recharts ComposedChart */}
      {loading && !report ? (
        <div
          aria-busy="true"
          className="h-[330px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400"
        >
          <RefreshCw className="w-5 h-5 animate-spin text-blue-500" />
          <span>Ładowanie strumienia telemetrii zapytań i opóźnień floty MCP…</span>
        </div>
      ) : !report ? (
        <div className="h-[240px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex flex-col items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-400 px-4 text-center">
          <AlertTriangle className="w-5 h-5 text-amber-500" />
          <span>Nie udało się wczytać wykresu ruchu floty MCP.</span>
          <button
            type="button"
            onClick={() => void fetchTraffic('initial')}
            className="mt-1 inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Spróbuj ponownie
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Honest Zero-Traffic Notice (does NOT fabricate fake requests) */}
          {report.summary.totalRequests === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300">
              <span>
                Brak zarejestrowanych wywołań narzędzi MCP w oknie{' '}
                <strong className="font-semibold text-slate-900 dark:text-white">
                  {windowSeconds === 60 ? '1 min' : windowSeconds === 300 ? '5 min' : '15 min'}
                </strong>{' '}
                dla wybranego zakresu.
                {hasAnyLatencySample
                  ? ' Wyświetlane są rzeczywiste próbki Heartbeat RTT.'
                  : ' Wykres zaktualizuje się automatycznie po nadejściu nowych zapytań lub heartbeatów.'}
              </span>
              {selectedServerId !== 'all' && (
                <button
                  type="button"
                  onClick={() => onSelectServer('all')}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <Filter className="w-3 h-3" />
                  Pokaż całą flotę
                </button>
              )}
            </div>
          )}

          {/* Dual-Axis Recharts ComposedChart */}
          <div className="w-full h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={points}
                margin={CHART_MARGIN}
                onClick={handleChartClick}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#94a3b8"
                  strokeOpacity={0.22}
                  vertical={false}
                />

                <XAxis
                  dataKey="label"
                  tick={AXIS_TICK_PROPS}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                  minTickGap={22}
                />

                <YAxis
                  yAxisId="rpm"
                  orientation="left"
                  allowDecimals={false}
                  tick={AXIS_TICK_PROPS}
                  tickLine={false}
                  axisLine={false}
                  width={50}
                  label={RPM_LABEL_PROPS}
                />

                <YAxis
                  yAxisId="latency"
                  orientation="right"
                  allowDecimals={false}
                  domain={[0, latencyAxisMax]}
                  tick={AXIS_TICK_PROPS}
                  tickLine={false}
                  axisLine={false}
                  width={54}
                  label={LATENCY_LABEL_PROPS}
                />

                <Tooltip
                  cursor={{ fill: '#3b82f6', fillOpacity: 0.08 }}
                  content={<RealtimeTrafficTooltip slaThresholdMs={effectiveSlaThresholdMs} />}
                />

                {visibleSeries.slaLine && (
                  <ReferenceLine
                    yAxisId="latency"
                    y={effectiveSlaThresholdMs}
                    stroke="#ef4444"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{
                      value: `SLA ${effectiveSlaThresholdMs} ms`,
                      position: 'insideTopRight',
                      fill: '#ef4444',
                      fontSize: 11,
                    }}
                  />
                )}

                {visibleSeries.rpm && volumeStyle === 'bars' && (
                  <Bar
                    yAxisId="rpm"
                    dataKey="requestsPerMin"
                    name="Natężenie (req/min)"
                    fill="#3b82f6"
                    fillOpacity={0.78}
                    radius={BAR_RADIUS}
                    maxBarSize={26}
                    isAnimationActive={false}
                  />
                )}

                {visibleSeries.rpm && volumeStyle === 'area' && (
                  <Area
                    yAxisId="rpm"
                    type="monotone"
                    dataKey="requestsPerMin"
                    name="Natężenie (req/min)"
                    stroke="#2563eb"
                    strokeWidth={2}
                    fill="#3b82f6"
                    fillOpacity={0.18}
                    isAnimationActive={false}
                  />
                )}

                {visibleSeries.avgLatency && (
                  <Line
                    yAxisId="latency"
                    type="monotone"
                    dataKey="avgLatencyMs"
                    name="Średnia latencja (ms)"
                    stroke="#10b981"
                    strokeWidth={2}
                    dot={false}
                    activeDot={ACTIVE_DOT_AVG}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}

                {visibleSeries.p95Latency && (
                  <Line
                    yAxisId="latency"
                    type="monotone"
                    dataKey="p95LatencyMs"
                    name="Latencja P95 (ms)"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={false}
                    activeDot={ACTIVE_DOT_P95}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}

                {visibleSeries.heartbeatRtt && (
                  <Line
                    yAxisId="latency"
                    type="monotone"
                    dataKey="heartbeatRttMs"
                    name="Heartbeat RTT (ms)"
                    stroke="#8b5cf6"
                    strokeWidth={1.75}
                    dot={false}
                    activeDot={ACTIVE_DOT_RTT}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}

                <Brush
                  dataKey="label"
                  height={24}
                  stroke="#3b82f6"
                  fill="#f8fafc"
                  travellerWidth={8}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Click-to-Inspect Bucket Breakdown Panel */}
          {selectedBucket && (
            <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-slate-900/80 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Inspektor przedziału #{selectedBucket.bucketIndex + 1}
                  </span>
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    {formatClockTime(selectedBucket.ts)} – {formatClockTime(selectedBucket.endTs)}
                  </span>
                  <span className="rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                    {selectedBucket.requestCount} zap. ({selectedBucket.requestsPerMin} req/min)
                  </span>
                  <span className="rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                    Śr. {formatMs(selectedBucket.avgLatencyMs)} · P95 {formatMs(selectedBucket.p95LatencyMs)} · RTT{' '}
                    {formatMs(selectedBucket.heartbeatRttMs)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedBucketIndex(null)}
                  aria-label="Zamknij inspektor przedziału"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                  Zamknij
                </button>
              </div>

              {selectedBucket.perServer.length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  W tym przedziale nie odnotowano wywołań narzędzi na żadnym serwerze MCP.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-1.5 pr-3 font-medium">Serwer MCP</th>
                        <th className="py-1.5 px-2 font-medium">Transport</th>
                        <th className="py-1.5 px-2 font-medium text-right">Zapytania</th>
                        <th className="py-1.5 px-2 font-medium text-right">req/min</th>
                        <th className="py-1.5 px-2 font-medium text-right">Śr. latencja</th>
                        <th className="py-1.5 px-2 font-medium text-right">P95</th>
                        <th className="py-1.5 px-2 font-medium text-right">Błędy</th>
                        <th className="py-1.5 pl-2 font-medium text-right">Akcja</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 tabular-nums">
                      {selectedBucket.perServer.map((srv) => (
                        <tr key={srv.serverId} className="text-slate-800 dark:text-slate-200">
                          <td className="py-1.5 pr-3 font-medium max-w-[220px] truncate" title={srv.serverName}>
                            {srv.serverName}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {srv.transport}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono">{srv.requestCount}</td>
                          <td className="py-1.5 px-2 text-right font-mono">{srv.requestsPerMin}</td>
                          <td className="py-1.5 px-2 text-right font-mono">{formatMs(srv.avgLatencyMs)}</td>
                          <td className="py-1.5 px-2 text-right font-mono">{formatMs(srv.p95LatencyMs)}</td>
                          <td
                            className={`py-1.5 px-2 text-right font-mono ${
                              srv.errorCount > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''
                            }`}
                          >
                            {srv.errorCount}
                          </td>
                          <td className="py-1.5 pl-2 text-right">
                            <button
                              type="button"
                              onClick={() => onSelectServer(srv.serverId)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                            >
                              <Filter className="w-3 h-3" />
                              Filtruj
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
