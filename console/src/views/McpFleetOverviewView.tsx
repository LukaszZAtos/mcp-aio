import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  BellRing,
  CheckCircle2,
  Clock,
  FileDown,
  Globe,
  HeartPulse,
  Network,
  Pause,
  Play,
  PlugZap,
  Radio,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  TrendingUp,
  WifiOff,
  Zap,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { McpFleetAuditExportModal } from '../components/McpFleetAuditExportModal'
import { McpJsonRpcTelemetryDrawer } from '../components/McpJsonRpcTelemetryDrawer'
import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  McpFleetDisconnectAlert,
  McpFleetHeartbeatMonitorReport,
  McpFleetHeartbeatSample,
  McpFleetOverviewReport,
  McpFleetServerAnalyticsEntry,
  McpFleetServerAnalyticsReport,
  NavSection,
} from '../types'

interface McpFleetOverviewViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

function getSampleBarHeightClass(sample: McpFleetHeartbeatSample): string {
  if (sample.status === 'disconnected' || sample.rttMs === null) {
    return 'h-7'
  }
  const rtt = sample.rttMs
  if (rtt <= 10) return 'h-2'
  if (rtt <= 25) return 'h-3'
  if (rtt <= 60) return 'h-4'
  if (rtt <= 150) return 'h-5'
  if (rtt <= 350) return 'h-6'
  return 'h-8'
}

function getSampleBarColorClass(sample: McpFleetHeartbeatSample): string {
  if (sample.status === 'disconnected' || sample.rttMs === null) {
    return 'bg-red-500 dark:bg-red-500'
  }
  if (sample.status === 'high_latency') {
    return 'bg-amber-500 dark:bg-amber-400'
  }
  return 'bg-emerald-500 dark:bg-emerald-400'
}

export function McpFleetOverviewView({
  refreshSignal,
  onNavigate,
}: McpFleetOverviewViewProps) {
  const [overview, setOverview] = useState<McpFleetOverviewReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [probing, setProbing] = useState(false)
  const [pollingHeartbeat, setPollingHeartbeat] = useState(false)
  const [faultActionBusyId, setFaultActionBusyId] = useState<string | null>(null)
  const [alertActionBusyId, setAlertActionBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [probeBanner, setProbeBanner] = useState<string | null>(null)

  const [livePollingEnabled, setLivePollingEnabled] = useState<boolean>(true)
  const [pollIntervalMs, setPollIntervalMs] = useState<number>(5000)
  const [latencyThresholdInput, setLatencyThresholdInput] = useState<number>(350)

  const [selectedServerId, setSelectedServerId] = useState<string>('all')
  const [selectedGroup, setSelectedGroup] = useState<string>('all')
  const [toolSearch, setToolSearch] = useState<string>('')
  const [sortBy, setSortBy] = useState<'calls' | 'latency_desc' | 'latency_asc' | 'success_asc'>('calls')
  const [telemetryDrawerOpen, setTelemetryDrawerOpen] = useState<boolean>(false)
  const [tracedToolName, setTracedToolName] = useState<string | null>(null)
  const [tracedToolServerId, setTracedToolServerId] = useState<string | undefined>(undefined)

  const [auditExportModalOpen, setAuditExportModalOpen] = useState<boolean>(false)
  const [auditExportServerScope, setAuditExportServerScope] = useState<string>('all')
  const [analyticsServerFilter, setAnalyticsServerFilter] = useState<string>('all')
  const [refreshingAnalytics, setRefreshingAnalytics] = useState<boolean>(false)

  const pollInFlightRef = useRef(false)

  const handleRefreshServerAnalytics = useCallback(async () => {
    setRefreshingAnalytics(true)
    try {
      const res = await apiRequest<{ analytics: McpFleetServerAnalyticsReport }>(
        '/api/mcp/fleet-overview/analytics',
      )
      setOverview((prev) => (prev ? { ...prev, serverAnalytics: res.analytics } : prev))
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się odświeżyć analityki częstotliwości i błędów serwerów MCP.',
      )
    } finally {
      setRefreshingAnalytics(false)
    }
  }, [])

  const loadFleetOverview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiRequest<{ overview: McpFleetOverviewReport }>('/api/mcp/fleet-overview')
      setOverview(res.overview)
      if (res.overview.heartbeatMonitor?.config) {
        setLivePollingEnabled(res.overview.heartbeatMonitor.config.pollingEnabled)
        setPollIntervalMs(res.overview.heartbeatMonitor.config.pollIntervalMs)
        setLatencyThresholdInput(res.overview.heartbeatMonitor.config.latencyAlertThresholdMs)
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się pobrać agregacji floty serwerów MCP (MCP Fleet Overview).',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadFleetOverview()
  }, [loadFleetOverview, refreshSignal])

  const executeHeartbeatPoll = useCallback(async (isBackgroundTick = false) => {
    if (pollInFlightRef.current) return
    pollInFlightRef.current = true
    if (!isBackgroundTick) {
      setPollingHeartbeat(true)
      setError(null)
    }
    try {
      const res = await apiRequest<{
        pollId: string
        polledAt: string
        totalPollCyclesCount: number
        newlyTriggeredAlerts: McpFleetDisconnectAlert[]
        resolvedAlertsCount: number
        heartbeatMonitor: McpFleetHeartbeatMonitorReport
        overview: McpFleetOverviewReport
      }>('/api/mcp/fleet-overview/heartbeat-poll', {
        method: 'POST',
        body: {},
      })
      setOverview(res.overview)
    } catch (err) {
      if (!isBackgroundTick) {
        setError(
          err instanceof Error
            ? err.message
            : 'Błąd podczas odpytywania pulsu (Heartbeat Poll) serwerów MCP.',
        )
      }
    } finally {
      pollInFlightRef.current = false
      if (!isBackgroundTick) {
        setPollingHeartbeat(false)
      }
    }
  }, [])

  // Real-time polling monitor loop
  useEffect(() => {
    if (!livePollingEnabled) return
    const safeInterval = Math.max(2000, pollIntervalMs || 5000)
    const timer = window.setInterval(() => {
      void executeHeartbeatPoll(true)
    }, safeInterval)
    return () => {
      window.clearInterval(timer)
    }
  }, [livePollingEnabled, pollIntervalMs, executeHeartbeatPoll])

  async function handleUpdateHeartbeatConfig(patch: {
    pollingEnabled?: boolean
    pollIntervalMs?: number
    latencyAlertThresholdMs?: number
  }) {
    if (typeof patch.pollingEnabled === 'boolean') {
      setLivePollingEnabled(patch.pollingEnabled)
    }
    if (typeof patch.pollIntervalMs === 'number') {
      setPollIntervalMs(patch.pollIntervalMs)
    }
    if (typeof patch.latencyAlertThresholdMs === 'number') {
      setLatencyThresholdInput(patch.latencyAlertThresholdMs)
    }
    try {
      const res = await apiRequest<{
        overview: McpFleetOverviewReport
      }>('/api/mcp/fleet-overview/heartbeat-config', {
        method: 'PATCH',
        body: patch,
      })
      setOverview(res.overview)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zapisać konfiguracji monitora Heartbeat.',
      )
    }
  }

  async function handleSimulateFault(
    serverId: string,
    mode: 'disconnect' | 'latency_spike' | 'reconnect',
  ) {
    setFaultActionBusyId(`${serverId}:${mode}`)
    setError(null)
    try {
      const res = await apiRequest<{
        serverId: string
        mode: 'disconnect' | 'latency_spike' | 'reconnect'
        newlyTriggeredAlerts: McpFleetDisconnectAlert[]
        resolvedAlertsCount: number
        heartbeatMonitor: McpFleetHeartbeatMonitorReport
        overview: McpFleetOverviewReport
      }>('/api/mcp/fleet-overview/simulate-fault', {
        method: 'POST',
        body: {
          serverId,
          mode,
          simulatedRttMs: mode === 'latency_spike' ? Math.max(520, latencyThresholdInput + 220) : undefined,
        },
      })
      setOverview(res.overview)
      if (mode === 'disconnect') {
        setProbeBanner(
          `Wykryto rozłączenie serwera MCP (${serverId}) — automatyczny system alertów wygenerował alarm krytyczny DISCONNECTED.`,
        )
      } else if (mode === 'reconnect') {
        setProbeBanner(
          `Połączenie z serwerem MCP (${serverId}) zostało przywrócone, a powiązane alerty rozłączenia zostały automatycznie zamknięte.`,
        )
      } else {
        setProbeBanner(
          `Wykryto skok opóźnienia Heartbeat RTT dla serwera MCP (${serverId}) powyżej progu ostrzegawczego.`,
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się przełączyć stanu połączenia serwera MCP.',
      )
    } finally {
      setFaultActionBusyId(null)
    }
  }

  async function handleAlertAction(
    alertId: string,
    action: 'acknowledge' | 'reconnect_and_resolve',
  ) {
    setAlertActionBusyId(`${alertId}:${action}`)
    setError(null)
    try {
      const res = await apiRequest<{
        updatedAlert: McpFleetDisconnectAlert | null
        heartbeatMonitor: McpFleetHeartbeatMonitorReport
        overview: McpFleetOverviewReport
      }>(`/api/mcp/fleet-overview/alerts/${encodeURIComponent(alertId)}/action`, {
        method: 'POST',
        body: { action },
      })
      setOverview(res.overview)
      if (action === 'reconnect_and_resolve') {
        setProbeBanner(
          'Wymuszono ponowne połączenie (Reconnect) serwera MCP i zamknięto aktywny alert rozłączenia.',
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się wykonać akcji na alercie rozłączenia serwera MCP.',
      )
    } finally {
      setAlertActionBusyId(null)
    }
  }

  async function handleProbeFleet(targetServerId?: string) {
    setProbing(true)
    setError(null)
    setProbeBanner(null)
    try {
      const res = await apiRequest<{
        probeReceipt: NonNullable<McpFleetOverviewReport['lastProbeReceipt']>
        probedServers: Array<{
          serverId: string
          serverName: string
          status: string
          rttMs: number
          verifiedToolsCount: number
        }>
        overview: McpFleetOverviewReport
      }>('/api/mcp/fleet-overview/probe', {
        method: 'POST',
        body: {
          targetServerId: targetServerId && targetServerId !== 'all' ? targetServerId : null,
        },
      })
      setOverview(res.overview)
      setProbeBanner(
        `Sondowanie floty MCP zakończone (${res.probeReceipt.probeId}): sprawdzono ${res.probeReceipt.probedServersCount} serwerów (${res.probeReceipt.healthyServersCount} zdrowych), średni RTT: ${res.probeReceipt.avgProbeRttMs} ms.`,
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Błąd podczas aktywnego sondowania serwerów MCP we flocie.',
      )
    } finally {
      setProbing(false)
    }
  }

  const availableGroups = useMemo(() => {
    if (!overview) return []
    const set = new Set<string>()
    for (const item of overview.toolMetrics) {
      set.add(item.toolGroup)
    }
    return [...set].sort()
  }, [overview])

  const filteredConnections = useMemo(() => {
    if (!overview) return []
    if (selectedServerId === 'all') return overview.activeConnections
    return overview.activeConnections.filter((c) => c.serverId === selectedServerId)
  }, [overview, selectedServerId])

  const filteredTools = useMemo(() => {
    if (!overview) return []
    const q = toolSearch.trim().toLowerCase()
    const list = overview.toolMetrics.filter((t) => {
      if (selectedServerId !== 'all' && t.serverId !== selectedServerId) return false
      if (selectedGroup !== 'all' && t.toolGroup !== selectedGroup) return false
      if (q) {
        return (
          t.toolName.toLowerCase().includes(q) ||
          t.toolGroup.toLowerCase().includes(q) ||
          t.serverName.toLowerCase().includes(q)
        )
      }
      return true
    })

    return [...list].sort((a, b) => {
      if (sortBy === 'latency_desc') return b.avgLatencyMs - a.avgLatencyMs || b.totalCalls - a.totalCalls
      if (sortBy === 'latency_asc') return a.avgLatencyMs - b.avgLatencyMs || b.totalCalls - a.totalCalls
      if (sortBy === 'success_asc') return a.successRatePct - b.successRatePct || b.totalCalls - a.totalCalls
      return b.totalCalls - a.totalCalls || a.toolName.localeCompare(b.toolName)
    })
  }, [overview, selectedServerId, selectedGroup, toolSearch, sortBy])

  const activeAlerts = overview?.heartbeatMonitor?.activeAlerts ?? []
  const disconnectedCount = overview?.heartbeatMonitor?.disconnectedServersCount ?? 0

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="p-5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <Globe className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Przegląd Floty Serwerów MCP (MCP Fleet Overview)
            </h1>
            <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
              Stdio + Streamable HTTP + Mostek MCP
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono rounded border ${
                livePollingEnabled
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  livePollingEnabled ? 'bg-emerald-500 animate-ping' : 'bg-slate-400'
                }`}
              />
              {livePollingEnabled
                ? `Real-Time Heartbeat Monitor: ON (co ${Math.round(pollIntervalMs / 1000)}s)`
                : 'Real-Time Heartbeat Monitor: PAUSED'}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Centralny widok operacyjny agregujący aktywne połączenia z serwerami MCP, monitorujący w czasie rzeczywistym opóźnienie pulsu (Heartbeat RTT Latency), automatycznie alarmujący o rozłączeniu dowolnego serwera MCP oraz zestawiający Success Rate (%) i latencję dla każdego narzędzia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={pollingHeartbeat}
            onClick={() => void executeHeartbeatPoll(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
          >
            <HeartPulse className={`w-3.5 h-3.5 ${pollingHeartbeat ? 'animate-ping' : ''}`} />
            {pollingHeartbeat ? 'Odpytywanie Heartbeat…' : 'Odpytaj Heartbeat Teraz'}
          </button>

          <button
            type="button"
            disabled={probing}
            onClick={() => void handleProbeFleet(selectedServerId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
          >
            <Radio className={`w-3.5 h-3.5 ${probing ? 'animate-ping' : ''}`} />
            {probing ? 'Sondowanie floty…' : 'Sondowanie Zdrowia Floty (Health Probe)'}
          </button>

          <button
            type="button"
            onClick={() => {
              const firstTool = filteredTools[0] ?? overview?.toolMetrics[0]
              setTracedToolName((prev) => prev ?? firstTool?.toolName ?? 'memory_search')
              setTracedToolServerId((prev) => prev ?? firstTool?.serverId)
              setTelemetryDrawerOpen(true)
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 cursor-pointer whitespace-nowrap"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Live JSON-RPC Telemetry</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAuditExportServerScope(selectedServerId)
              setAuditExportModalOpen(true)
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Eksportuj Raport Audytowy PDF</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('mcp-catalog')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Server className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            Katalog, Mostek i Scaffolder MCP
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadFleetOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Odśwież
          </button>
        </div>
      </div>

      {/* Automatic Disconnect & High-Latency Alert Banner */}
      {(activeAlerts.length > 0 || disconnectedCount > 0) && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-4 rounded-lg bg-red-50 dark:bg-red-950/40 border-2 border-red-500/80 dark:border-red-500/70 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertOctagon className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wide text-red-900 dark:text-red-200">
                    Automatyczny Alarm Monitora Floty MCP: Wykryto Rozłączenie lub Degradację Serwera ({activeAlerts.length})
                  </h2>
                  <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-red-600 text-white">
                    ROZŁĄCZONE SERWERY: {disconnectedCount}
                  </span>
                </div>
                <p className="text-xs text-red-800 dark:text-red-300">
                  Monitor Heartbeat w czasie rzeczywistym wykrył utratę połączenia lub przekroczenie progu SLA RTT dla serwerów MCP. Wywołania narzędzi na rozłączonych węzłach są zagrożone do czasu ponownego zestawienia sesji.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={alertActionBusyId === 'all:reconnect_and_resolve'}
              onClick={() => void handleAlertAction('all', 'reconnect_and_resolve')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 cursor-pointer shrink-0"
            >
              <PlugZap className="w-3.5 h-3.5" />
              {alertActionBusyId === 'all:reconnect_and_resolve'
                ? 'Przywracanie floty…'
                : 'Wymuś Reconnect Wszystkich Serwerów'}
            </button>
          </div>

          <div className="divide-y divide-red-200/80 dark:divide-red-900/60 border-t border-red-200 dark:border-red-900/60 pt-2 space-y-2">
            {activeAlerts.map((alert) => (
              <div
                key={alert.alertId}
                className="pt-2 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded uppercase ${
                        alert.severity === 'critical'
                          ? 'bg-red-600 text-white'
                          : 'bg-amber-500 text-slate-950'
                      }`}
                    >
                      {alert.alertKind === 'server_disconnected' ? 'DISCONNECTED' : 'HIGH LATENCY'}
                    </span>
                    <span className="font-semibold text-red-950 dark:text-red-100">
                      {alert.serverName}
                    </span>
                    <span className="font-mono text-[11px] text-red-700 dark:text-red-300">
                      ({alert.serverId} · {alert.transport})
                    </span>
                    {alert.status === 'acknowledged' && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40">
                        POTWIERDZONY (ACKNOWLEDGED)
                      </span>
                    )}
                  </div>
                  <p className="text-red-800 dark:text-red-200 font-mono text-[11px]">
                    Przyczyna: {alert.reason} · Utracone cykle Heartbeat:{' '}
                    <strong>{alert.consecutiveMissedHeartbeats}</strong> · Wykryto:{' '}
                    {formatTimestamp(alert.triggeredAt)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {alert.status === 'active' && (
                    <button
                      type="button"
                      disabled={alertActionBusyId === `${alert.alertId}:acknowledge`}
                      onClick={() => void handleAlertAction(alert.alertId, 'acknowledge')}
                      className="px-2.5 py-1 text-[11px] font-medium rounded border border-red-400 dark:border-red-700 text-red-900 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40 disabled:opacity-50 cursor-pointer"
                    >
                      Potwierdź Alert (Acknowledge)
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={alertActionBusyId === `${alert.alertId}:reconnect_and_resolve`}
                    onClick={() => void handleAlertAction(alert.alertId, 'reconnect_and_resolve')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <PlugZap className="w-3 h-3" />
                    Wymuś Reconnect i Przywróć
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {probeBanner && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{probeBanner}</span>
          </div>
          {overview?.lastProbeReceipt && (
            <span className="font-mono text-[11px] shrink-0">
              {formatTimestamp(overview.lastProbeReceipt.probedAt)}
            </span>
          )}
        </div>
      )}

      {loading && !overview ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-24 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
          <div className="h-80 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : overview ? (
        <>
          {/* Fleet KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Zarejestrowane Serwery MCP</span>
                <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {overview.fleetSummary.onlineServersCount} / {overview.fleetSummary.totalRegisteredServers}{' '}
                <span
                  className={`text-xs font-normal ${
                    disconnectedCount > 0
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {disconnectedCount > 0 ? `(${disconnectedCount} rozłączony)` : 'online'}
                </span>
              </p>
              <p className="text-[11px] font-mono text-slate-500">
                Narzędzia w katalogu floty: {overview.fleetSummary.totalRegisteredToolsCount} ({overview.fleetSummary.activeToolsCalledCount} aktywnych)
              </p>
            </div>

            <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Średni Puls Heartbeat RTT</span>
                <HeartPulse className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {overview.heartbeatMonitor?.fleetAvgHeartbeatRttMs ?? 0} ms{' '}
                <span className="text-xs font-normal text-slate-500">
                  (max {overview.heartbeatMonitor?.fleetMaxHeartbeatRttMs ?? 0} ms)
                </span>
              </p>
              <p className="text-[11px] font-mono text-slate-500">
                Cykle pollingu: {overview.heartbeatMonitor?.totalPollCyclesCount ?? 0} · Aktywne alerty:{' '}
                <strong className={activeAlerts.length > 0 ? 'text-red-500' : 'text-emerald-500'}>
                  {activeAlerts.length}
                </strong>
              </p>
            </div>

            <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Skuteczność Wywołań Narzędzi</span>
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {overview.fleetSummary.fleetSuccessRatePct}%
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                {overview.fleetSummary.totalSuccessCalls} OK / {overview.fleetSummary.totalToolCalls} wywołań ({overview.fleetSummary.totalErrorCalls} błędów)
              </p>
            </div>

            <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Średnie Opóźnienie na Narzędzie</span>
                <Clock className="w-4 h-4 text-amber-500" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {overview.fleetSummary.fleetAvgLatencyMs} ms
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                Mediana p50: {overview.fleetSummary.fleetP50LatencyMs} ms · p95: {overview.fleetSummary.fleetP95LatencyMs} ms
              </p>
            </div>
          </div>

          {/* Real-Time MCP Server Analytics Panel (Tool Invocation Frequency & Error Rates per MCP Server) */}
          {overview.serverAnalytics && (
            <div className="p-5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Analityka Serwerów MCP w Czasie Rzeczywistym (Tool Invocation Frequency & Error Rates per Server)
                    </h2>
                    <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                      Okno: {overview.serverAnalytics.windowMinutes} min · Live Sync
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Rozbicie częstotliwości wywołań narzędzi (invocations/min, udział we flocie, rozkład czasowy i najaktywniejsze narzędzia) oraz wskaźników błędów (JSON-RPC protocol, timeout, policy block) dla każdego serwera MCP.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={analyticsServerFilter}
                    onChange={(e) => setAnalyticsServerFilter(e.target.value)}
                    aria-label="Filtruj analitykę według serwera MCP"
                    className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
                  >
                    <option value="all">
                      Wszystkie serwery MCP ({overview.serverAnalytics.servers.length})
                    </option>
                    {overview.serverAnalytics.servers.map((srv) => (
                      <option key={srv.serverId} value={srv.serverId}>
                        {srv.serverName} ({srv.invocationsPerMin}/min · {srv.errorRatePct}% err)
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={refreshingAnalytics}
                    onClick={() => void handleRefreshServerAnalytics()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshingAnalytics ? 'animate-spin' : ''}`}
                    />
                    Odśwież Analitykę
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAuditExportServerScope(analyticsServerFilter)
                      setAuditExportModalOpen(true)
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Eksportuj PDF z Analityką i JSON-RPC
                  </button>
                </div>
              </div>

              {/* Fleet Analytics Totals Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs">
                <div className="space-y-0.5">
                  <span className="text-[11px] text-slate-500">Łączna Częstotliwość Floty</span>
                  <div className="font-mono font-bold text-base text-indigo-600 dark:text-indigo-400">
                    {overview.serverAnalytics.fleetTotals.fleetInvocationsPerMin} wyw./min
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    Suma wywołań: {overview.serverAnalytics.fleetTotals.totalInvocations}
                  </div>
                </div>

                <div className="space-y-0.5">
                  <span className="text-[11px] text-slate-500">Wskaźnik Błędów Floty (Error Rate)</span>
                  <div
                    className={`font-mono font-bold text-base ${
                      overview.serverAnalytics.fleetTotals.fleetErrorRatePct > 10
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {overview.serverAnalytics.fleetTotals.fleetErrorRatePct}%
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    Łącznie błędów: {overview.serverAnalytics.fleetTotals.totalErrors}
                  </div>
                </div>

                <div className="space-y-0.5">
                  <span className="text-[11px] text-slate-500">Najwyższa Częstotliwość Wywołań</span>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {overview.serverAnalytics.fleetTotals.highestFrequencyServerName}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    ID: {overview.serverAnalytics.fleetTotals.highestFrequencyServerId}
                  </div>
                </div>

                <div className="space-y-0.5">
                  <span className="text-[11px] text-slate-500">Najwyższy Wskaźnik Błędów</span>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {overview.serverAnalytics.fleetTotals.highestErrorRateServerName}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    ID: {overview.serverAnalytics.fleetTotals.highestErrorRateServerId}
                  </div>
                </div>
              </div>

              {/* Per-Server Analytics Breakdown Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {overview.serverAnalytics.servers
                  .filter(
                    (srv) =>
                      analyticsServerFilter === 'all' || srv.serverId === analyticsServerFilter,
                  )
                  .map((srv: McpFleetServerAnalyticsEntry) => (
                    <div
                      key={srv.serverId}
                      className="p-4 rounded-lg bg-slate-50/70 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {srv.serverName}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {srv.transport}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded uppercase ${
                                srv.healthStatus === 'healthy'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : srv.healthStatus === 'degraded'
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-red-500/15 text-red-700 dark:text-red-300'
                              }`}
                            >
                              {srv.healthStatus}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {srv.serverId} · Aktywne narzędzia: {srv.activeToolsInvokedCount}/
                            {srv.registeredToolsCount} ({srv.toolUtilizationPct}% użycia)
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAuditExportServerScope(srv.serverId)
                              setAuditExportModalOpen(true)
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono font-semibold rounded border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 cursor-pointer"
                          >
                            <FileDown className="w-3 h-3" />
                            <span>Audyt PDF</span>
                          </button>
                        </div>
                      </div>

                      {/* Frequency & Error Rate KPI Row */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                        <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] text-slate-500">Wywołania (Share)</div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {srv.totalInvocations}{' '}
                            <span className="text-[10px] font-normal text-indigo-600 dark:text-indigo-400">
                              ({srv.fleetInvocationSharePct}%)
                            </span>
                          </div>
                        </div>

                        <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] text-slate-500">Częstotliwość / Peak</div>
                          <div className="font-bold text-blue-600 dark:text-blue-400">
                            {srv.invocationsPerMin}/m{' '}
                            <span className="text-[10px] font-normal text-slate-500">
                              (max {srv.peakInvocationsPerMin})
                            </span>
                          </div>
                        </div>

                        <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] text-slate-500">Error Rate (%)</div>
                          <div
                            className={`font-bold ${
                              srv.errorRatePct > 10
                                ? 'text-red-600 dark:text-red-400'
                                : srv.errorRatePct > 0
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {srv.errorRatePct}% ({srv.failedInvocations} err)
                          </div>
                        </div>

                        <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] text-slate-500">Latencja Śr / p95</div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {srv.avgLatencyMs} / {srv.p95LatencyMs} ms
                          </div>
                        </div>
                      </div>

                      {/* Error Rate Classification Breakdown */}
                      <div className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Rozkład Błędów Serwera (Error Breakdown):
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-700 dark:text-red-300">
                              JSON-RPC Protocol: {srv.errorBreakdown.rpcProtocolErrorsCount}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                              Timeouts: {srv.errorBreakdown.timeoutErrorsCount}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-700 dark:text-purple-300">
                              Policy Blocks: {srv.errorBreakdown.policyBlockErrorsCount}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              Validation: {srv.errorBreakdown.validationErrorsCount}
                            </span>
                          </div>
                        </div>

                        {/* Invocation Timeline Buckets */}
                        <div className="pt-1 flex items-center justify-between gap-1.5">
                          {srv.invocationTimelineBuckets.map((bucket) => (
                            <div
                              key={bucket.bucketLabel}
                              className="flex-1 p-1.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/70 dark:border-slate-800 text-center font-mono"
                            >
                              <div className="text-[9px] text-slate-400">{bucket.bucketLabel}</div>
                              <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                                {bucket.invocationsCount} wyw.
                              </div>
                              <div
                                className={`text-[9px] ${
                                  bucket.errorCallsCount > 0
                                    ? 'text-red-500 font-semibold'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {bucket.errorCallsCount} err ({bucket.errorRatePct}%)
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Top Invoked Tools per Server */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="font-semibold flex items-center gap-1">
                            <TrendingUp className="w-3 h-3 text-blue-500" />
                            Najczęściej Wywoływane Narzędzia na Serwerze ({srv.topInvokedTools.length})
                          </span>
                          <span className="font-mono text-[10px]">
                            Kliknij narzędzie, aby zbadać ramki JSON-RPC 2.0
                          </span>
                        </div>
                        <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                          {srv.topInvokedTools.slice(0, 4).map((tool) => (
                            <div
                              key={tool.toolName}
                              className="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTracedToolName(tool.toolName)
                                    setTracedToolServerId(srv.serverId)
                                    setTelemetryDrawerOpen(true)
                                  }}
                                  className="font-semibold text-blue-600 dark:text-blue-400 hover:underline truncate cursor-pointer"
                                >
                                  {tool.toolName}
                                </button>
                                <span className="text-[10px] text-slate-400">({tool.toolGroup})</span>
                              </div>
                              <div className="flex items-center gap-3 text-[11px] tabular-nums">
                                <span className="text-slate-800 dark:text-slate-200 font-semibold">
                                  {tool.invocationsCount} wyw. ({tool.serverInvocationSharePct}%)
                                </span>
                                <span className="text-blue-600 dark:text-blue-400">
                                  {tool.invocationsPerMin}/m
                                </span>
                                <span
                                  className={
                                    tool.errorRatePct > 0
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }
                                >
                                  {tool.errorRatePct}% err
                                </span>
                                <span className="text-slate-500">{tool.avgLatencyMs} ms</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Real-Time Server Heartbeat Latency & Disconnect Polling Monitor */}
          {overview.heartbeatMonitor && (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <HeartPulse className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Monitor Pulsu w Czasie Rzeczywistym (Real-Time Server Heartbeat Latency & Disconnect Monitor)
                    </h2>
                    <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      Cykl #{overview.heartbeatMonitor.totalPollCyclesCount} · Ostatni puls:{' '}
                      {overview.heartbeatMonitor.lastPollAt
                        ? formatTimestamp(overview.heartbeatMonitor.lastPollAt)
                        : '—'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Ciągłe odpytywanie (polling) opóźnienia RTT dla każdego serwera MCP we flocie z automatycznym wyzwalaniem alarmu przy utracie połączenia (DISCONNECTED) lub przekroczeniu progu latencji ({latencyThresholdInput} ms).
                  </p>
                </div>

                {/* Polling Configuration Controls */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdateHeartbeatConfig({
                        pollingEnabled: !livePollingEnabled,
                      })
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium border cursor-pointer ${
                      livePollingEnabled
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {livePollingEnabled ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Wstrzymaj Live Polling
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Wznów Live Polling
                      </>
                    )}
                  </button>

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Interwał:</span>
                    <select
                      value={pollIntervalMs}
                      onChange={(e) =>
                        void handleUpdateHeartbeatConfig({
                          pollIntervalMs: Number(e.target.value),
                        })
                      }
                      aria-label="Interwał odpytywania Heartbeat"
                      className="px-2 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    >
                      <option value={3000}>co 3 s</option>
                      <option value={5000}>co 5 s</option>
                      <option value={10000}>co 10 s</option>
                      <option value={30000}>co 30 s</option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Próg alertu RTT:</span>
                    <select
                      value={latencyThresholdInput}
                      onChange={(e) =>
                        void handleUpdateHeartbeatConfig({
                          latencyAlertThresholdMs: Number(e.target.value),
                        })
                      }
                      aria-label="Próg alertu opóźnienia Heartbeat RTT"
                      className="px-2 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    >
                      <option value={150}>150 ms</option>
                      <option value={250}>250 ms</option>
                      <option value={350}>350 ms</option>
                      <option value={500}>500 ms</option>
                      <option value={1000}>1000 ms</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Per-server heartbeat cards */}
              <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                {overview.heartbeatMonitor.serverHeartbeats.map((series) => {
                  const isDisconnected = series.connectionState === 'disconnected'
                  const isHighLatency = series.connectionState === 'high_latency'
                  return (
                    <div
                      key={series.serverId}
                      className={`p-4 rounded-lg border space-y-3 ${
                        isDisconnected
                          ? 'bg-red-50/60 dark:bg-red-950/25 border-red-400 dark:border-red-700'
                          : isHighLatency
                            ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-400 dark:border-amber-700'
                            : 'bg-slate-50/70 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                isDisconnected
                                  ? 'bg-red-500 animate-ping'
                                  : isHighLatency
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                              }`}
                            />
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {series.serverName}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {series.transport}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-slate-500 truncate">
                            {series.serverId} · {series.endpointOrCommand}
                          </p>
                        </div>

                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono font-bold rounded uppercase shrink-0 ${
                            isDisconnected
                              ? 'bg-red-600 text-white'
                              : isHighLatency
                                ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                          }`}
                        >
                          {isDisconnected
                            ? 'DISCONNECTED'
                            : isHighLatency
                              ? 'HIGH LATENCY'
                              : 'CONNECTED'}
                        </span>
                      </div>

                      {/* Heartbeat RTT Metrics */}
                      <div className="grid grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                        <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 block">Ostatni RTT</span>
                          <strong
                            className={
                              isDisconnected
                                ? 'text-red-600 dark:text-red-400'
                                : isHighLatency
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {series.lastRttMs !== null ? `${series.lastRttMs} ms` : 'TIMEOUT'}
                          </strong>
                        </div>

                        <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 block">Min / Śr / Max</span>
                          <strong className="text-slate-900 dark:text-slate-100">
                            {series.minRttMs}/{series.avgRttMs}/{series.maxRttMs}ms
                          </strong>
                        </div>

                        <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 block">Jitter RTT</span>
                          <strong className="text-slate-900 dark:text-slate-100">
                            ±{series.jitterMs} ms
                          </strong>
                        </div>

                        <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 block">Uptime Pulsu</span>
                          <strong
                            className={
                              series.uptimePct >= 95
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }
                          >
                            {series.uptimePct}%
                          </strong>
                        </div>
                      </div>

                      {/* Rolling Heartbeat Latency Sparkbars */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                          <span>Historia próbek Heartbeat RTT ({series.recentSamples.length} ostatnich cykli)</span>
                          <span>
                            Błędy z rzędu: {series.consecutiveFailures}
                          </span>
                        </div>
                        <div className="h-9 px-2 py-1 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800 flex items-end gap-1 overflow-hidden">
                          {series.recentSamples.map((sample) => (
                            <div
                              key={sample.sampleId}
                              title={`${formatTimestamp(sample.polledAt)} · ${
                                sample.rttMs !== null ? `${sample.rttMs} ms` : 'DISCONNECTED'
                              } (${sample.status})`}
                              className={`flex-1 min-w-[4px] max-w-[12px] rounded-t transition-all ${getSampleBarHeightClass(
                                sample,
                              )} ${getSampleBarColorClass(sample)}`}
                            />
                          ))}
                        </div>
                      </div>

                      {/* Connection Fault Drill & Recovery Controls */}
                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 dark:border-slate-800 text-[11px]">
                        <span className="font-mono text-[10px] text-slate-500">
                          Test automatycznego wykrywania awarii połączenia:
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isDisconnected || series.simulatedDisconnectActive ? (
                            <button
                              type="button"
                              disabled={faultActionBusyId === `${series.serverId}:reconnect`}
                              onClick={() => void handleSimulateFault(series.serverId, 'reconnect')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                            >
                              <PlugZap className="w-3 h-3" />
                              Przywróć Połączenie (Reconnect)
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={faultActionBusyId === `${series.serverId}:latency_spike`}
                                onClick={() =>
                                  void handleSimulateFault(series.serverId, 'latency_spike')
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-amber-400/80 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50 cursor-pointer"
                              >
                                <Zap className="w-3 h-3" />
                                Test Skoku Latencji
                              </button>
                              <button
                                type="button"
                                disabled={faultActionBusyId === `${series.serverId}:disconnect`}
                                onClick={() =>
                                  void handleSimulateFault(series.serverId, 'disconnect')
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer"
                              >
                                <WifiOff className="w-3 h-3" />
                                Symuluj Rozłączenie
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Recent Disconnect Alerts Audit Log */}
              {overview.heartbeatMonitor.recentAlertsHistory.length > 0 && (
                <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B0F17]/60 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-semibold flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <BellRing className="w-3.5 h-3.5 text-amber-500" />
                      Dziennik Zdarzeń Alertów Rozłączenia i Latencji ({overview.heartbeatMonitor.recentAlertsHistory.length})
                    </span>
                    <span className="font-mono text-[10px]">
                      Automatyczne śledzenie incydentów połączeń MCP
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {overview.heartbeatMonitor.recentAlertsHistory.slice(0, 4).map((hist) => (
                      <div
                        key={hist.alertId}
                        className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 text-[9px] font-mono font-bold rounded uppercase ${
                                hist.status === 'resolved'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : hist.status === 'acknowledged'
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-red-500/15 text-red-700 dark:text-red-300'
                              }`}
                            >
                              {hist.status}
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                              {hist.serverName}
                            </span>
                          </div>
                          <p className="text-[10px] font-mono text-slate-500 truncate">
                            {hist.reason}
                          </p>
                        </div>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          {formatTimestamp(hist.resolvedAt ?? hist.triggeredAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Registered Servers Grid + Active Connections Table */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Registered MCP Servers column */}
            <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Zarejestrowane Serwery MCP ({overview.servers.length})
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Kliknij węzeł serwera, aby przefiltrować połączenia i telemetrię narzędzi
                  </p>
                </div>
                {selectedServerId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedServerId('all')}
                    className="px-2 py-1 text-[11px] font-medium rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Pokaż wszystkie
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {overview.servers.map((srv) => {
                  const isSelected = selectedServerId === srv.serverId
                  return (
                    <button
                      key={srv.serverId}
                      type="button"
                      onClick={() =>
                        setSelectedServerId((prev) => (prev === srv.serverId ? 'all' : srv.serverId))
                      }
                      className={`w-full p-4 text-left transition-colors cursor-pointer space-y-2.5 ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                srv.healthStatus === 'healthy'
                                  ? 'bg-emerald-500'
                                  : srv.healthStatus === 'degraded'
                                    ? 'bg-amber-500'
                                    : 'bg-red-500'
                              }`}
                            />
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {srv.serverName}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-slate-500 truncate">
                            {srv.endpointOrCommand}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {srv.transport}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold ${
                              srv.healthStatus === 'healthy'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : srv.healthStatus === 'degraded'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-red-500/15 text-red-700 dark:text-red-300'
                            }`}
                          >
                            {srv.healthStatus}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-2 pt-1 text-[11px] font-mono tabular-nums">
                        <div className="p-1.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/70 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 block">Połączenia</span>
                          <strong className="text-slate-900 dark:text-slate-100">
                            {srv.activeConnectionsCount} sesji
                          </strong>
                        </div>
                        <div className="p-1.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/70 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 block">Narzędzia</span>
                          <strong className="text-slate-900 dark:text-slate-100">
                            {srv.registeredToolsCount}
                          </strong>
                        </div>
                        <div className="p-1.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/70 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 block">Skuteczność</span>
                          <strong className="text-emerald-600 dark:text-emerald-400">
                            {srv.successRatePct}%
                          </strong>
                        </div>
                        <div className="p-1.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/70 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 block">Śr. / p95</span>
                          <strong className="text-slate-900 dark:text-slate-100">
                            {srv.avgLatencyMs} / {srv.p95LatencyMs}ms
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                        <span>
                          Pin SHA-256: {srv.pinnedFingerprint ? `${srv.pinnedFingerprint}…` : 'unpinned'} ({srv.pinStatus})
                        </span>
                        <span>Wywołania: {srv.totalToolCalls}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Active Server Connections column */}
            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Aktywne Połączenia Sesji Agentów ({filteredConnections.length})
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Połączenia utrzymywane przez agentów przez Streamable HTTP (/mcp), procesy Stdio oraz sesje Dojo
                  </p>
                </div>
                <span className="text-[11px] font-mono text-slate-500">
                  Filtr serwera: {selectedServerId === 'all' ? 'Wszystkie serwery' : selectedServerId}
                </span>
              </div>

              {filteredConnections.length === 0 ? (
                <div className="p-6 text-xs text-slate-500">
                  Brak aktywnych połączeń dla wybranego serwera MCP.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] text-[11px] text-slate-500">
                        <th className="py-2.5 px-3">Sesja / Klient Agenta</th>
                        <th className="py-2.5 px-3">Serwer MCP & Transport</th>
                        <th className="py-2.5 px-3 font-mono">Profil</th>
                        <th className="py-2.5 px-3 font-mono text-right">Wywołania</th>
                        <th className="py-2.5 px-3 font-mono text-right">Skuteczność</th>
                        <th className="py-2.5 px-3 font-mono text-right">Śr. Latencja</th>
                        <th className="py-2.5 px-3 font-mono">Ostatnie Narzędzie</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredConnections.map((conn) => (
                        <tr
                          key={conn.connectionId}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        >
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {conn.agentLabel}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {conn.sessionId}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-slate-800 dark:text-slate-200 truncate max-w-[190px]">
                              {conn.serverName}
                            </div>
                            <span className="text-[10px] font-mono text-slate-500">
                              {conn.transport}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                              {conn.profileId}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                            {conn.toolCallCount}
                            {conn.errorCount > 0 && (
                              <span className="text-red-500 ml-1">({conn.errorCount} err)</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-emerald-600 dark:text-emerald-400 font-semibold">
                            {conn.successRatePct}%
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                            {conn.avgLatencyMs} ms
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-blue-600 dark:text-blue-400">
                            {conn.lastTool || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Per-Tool Call Success Rates and Average Latency Table */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>
                    Skuteczność Wywołań i Średnie Opóźnienia na Narzędzie MCP ({filteredTools.length} narzędzi)
                  </span>
                </h2>
                <p className="text-[11px] text-slate-500">
                  Zestawienie Success Rate (%), średniego opóźnienia (avg ms), percentyli p50/p95 oraz zużycia tokenów dla każdego narzędzia we flocie
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                  <input
                    type="search"
                    value={toolSearch}
                    onChange={(e) => setToolSearch(e.target.value)}
                    placeholder="Szukaj narzędzia lub grupy…"
                    className="pl-8 pr-3 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                <select
                  value={selectedGroup}
                  onChange={(e) => setSelectedGroup(e.target.value)}
                  aria-label="Filtruj po grupie narzędzi"
                  className="px-2.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="all">Wszystkie grupy ({availableGroups.length})</option>
                  {availableGroups.map((g) => (
                    <option key={g} value={g}>
                      Grupa: {g}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center gap-1 text-xs">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={sortBy}
                    onChange={(e) =>
                      setSortBy(
                        e.target.value as 'calls' | 'latency_desc' | 'latency_asc' | 'success_asc',
                      )
                    }
                    aria-label="Sortuj tabelę narzędzi"
                    className="px-2.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="calls">Sortuj: Liczba wywołań (malejąco)</option>
                    <option value="latency_desc">Sortuj: Śr. opóźnienie (od najwolniejszych)</option>
                    <option value="latency_asc">Sortuj: Śr. opóźnienie (od najszybszych)</option>
                    <option value="success_asc">Sortuj: Skuteczność (od najniższej)</option>
                  </select>
                </div>
              </div>
            </div>

            {filteredTools.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Brak narzędzi pasujących do wybranego filtra floty MCP.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[540px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[11px] text-slate-500 sticky top-0">
                      <th className="py-2.5 px-3 font-mono">Narzędzie MCP</th>
                      <th className="py-2.5 px-3">Serwer we Flocie</th>
                      <th className="py-2.5 px-3 font-mono">Grupa</th>
                      <th className="py-2.5 px-3 font-mono text-right">Wywołania (OK / Err)</th>
                      <th className="py-2.5 px-3 font-mono text-right">Success Rate (%)</th>
                      <th className="py-2.5 px-3 font-mono text-right">Śr. Latencja</th>
                      <th className="py-2.5 px-3 font-mono text-right">p50 / p95 / Max</th>
                      <th className="py-2.5 px-3 font-mono text-right">Śr. Tokeny</th>
                      <th className="py-2.5 px-3 font-mono text-right">Stan</th>
                      <th className="py-2.5 px-3 font-mono text-right">JSON-RPC 2.0</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredTools.map((tool) => (
                      <tr
                        key={`${tool.serverId}:${tool.toolName}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="py-2.5 px-3 font-mono font-semibold text-blue-600 dark:text-blue-400">
                          <button
                            type="button"
                            onClick={() => {
                              setTracedToolName(tool.toolName)
                              setTracedToolServerId(tool.serverId)
                              setTelemetryDrawerOpen(true)
                            }}
                            className="hover:underline text-left cursor-pointer"
                          >
                            {tool.toolName}
                          </button>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-slate-800 dark:text-slate-200 truncate max-w-[210px]">
                            {tool.serverName}
                          </div>
                          <span className="text-[10px] font-mono text-slate-500">
                            {tool.transport}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          {tool.toolGroup}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {tool.totalCalls}
                          </span>{' '}
                          <span className="text-[11px] text-slate-500">
                            ({tool.successCount} ok / {tool.errorCount} err)
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          <div className="inline-flex items-center gap-2">
                            <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full ${
                                  tool.successRatePct >= 95
                                    ? 'w-full bg-emerald-500'
                                    : tool.successRatePct >= 80
                                      ? 'w-4/5 bg-emerald-500'
                                      : tool.successRatePct >= 60
                                        ? 'w-3/5 bg-amber-500'
                                        : 'w-2/5 bg-red-500'
                                }`}
                              />
                            </div>
                            <span
                              className={`font-semibold ${
                                tool.successRatePct >= 92
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : tool.successRatePct >= 75
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {tool.successRatePct}%
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 dark:text-slate-100">
                          {tool.avgLatencyMs} ms
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-[11px] text-slate-500">
                          {tool.p50LatencyMs} / {tool.p95LatencyMs} / {tool.maxLatencyMs} ms
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400">
                          {tool.avgTokens} tok
                        </td>
                        <td className="py-2.5 px-3 font-mono text-right">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              tool.healthStatus === 'optimal'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : tool.healthStatus === 'warning'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : tool.healthStatus === 'critical'
                                    ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                            }`}
                          >
                            {tool.healthStatus}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setTracedToolName(tool.toolName)
                              setTracedToolServerId(tool.serverId)
                              setTelemetryDrawerOpen(true)
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap"
                          >
                            <Terminal className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                            <span>Trace RPC</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}

      <McpJsonRpcTelemetryDrawer
        isOpen={telemetryDrawerOpen}
        toolName={tracedToolName}
        serverId={tracedToolServerId}
        availableTools={(overview?.toolMetrics ?? []).map((t) => ({
          toolName: t.toolName,
          serverId: t.serverId,
          toolGroup: t.toolGroup,
        }))}
        onSelectTool={(nextTool, nextServerId) => {
          setTracedToolName(nextTool)
          setTracedToolServerId(nextServerId)
        }}
        onClose={() => setTelemetryDrawerOpen(false)}
      />

      <McpFleetAuditExportModal
        isOpen={auditExportModalOpen}
        initialServerId={auditExportServerScope}
        availableServers={overview?.servers ?? []}
        onClose={() => setAuditExportModalOpen(false)}
      />
    </div>
  )
}
