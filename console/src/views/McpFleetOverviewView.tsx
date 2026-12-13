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
    return 'bg-danger'
  }
  if (sample.status === 'high_latency') {
    return 'bg-warn'
  }
  return 'bg-ok'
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
      <div className="p-5 rounded-lg bg-surface border border-line flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <Globe className="w-5 h-5 text-accent" />
            <h1 className="text-base font-semibold text-ink">
              Przegląd Floty Serwerów MCP (MCP Fleet Overview)
            </h1>
            <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-accent/15 text-accent border border-accent/30">
              Stdio + Streamable HTTP + Mostek MCP
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono rounded border ${
                livePollingEnabled
                  ? 'bg-ok/15 text-ok border-ok/30'
                  : 'bg-raised text-ink border-line'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  livePollingEnabled ? 'bg-ok animate-ping' : 'bg-raised'
                }`}
              />
              {livePollingEnabled
                ? `Real-Time Heartbeat Monitor: ON (co ${Math.round(pollIntervalMs / 1000)}s)`
                : 'Real-Time Heartbeat Monitor: PAUSED'}
            </span>
          </div>
          <p className="text-xs text-ink leading-relaxed">
            Centralny widok operacyjny agregujący aktywne połączenia z serwerami MCP, monitorujący w czasie rzeczywistym opóźnienie pulsu (Heartbeat RTT Latency), automatycznie alarmujący o rozłączeniu dowolnego serwera MCP oraz zestawiający Success Rate (%) i latencję dla każdego narzędzia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={pollingHeartbeat}
            onClick={() => void executeHeartbeatPoll(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-ok hover:bg-ok text-on-accent disabled:opacity-50 cursor-pointer"
          >
            <HeartPulse className={`w-3.5 h-3.5 ${pollingHeartbeat ? 'animate-ping' : ''}`} />
            {pollingHeartbeat ? 'Odpytywanie Heartbeat…' : 'Odpytaj Heartbeat Teraz'}
          </button>

          <button
            type="button"
            disabled={probing}
            onClick={() => void handleProbeFleet(selectedServerId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border border-accent/40 bg-accent/10 text-accent hover:bg-accent/20 cursor-pointer whitespace-nowrap"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Eksportuj Raport Audytowy PDF</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('mcp-catalog')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
          >
            <Server className="w-3.5 h-3.5 text-accent" />
            Katalog, Mostek i Scaffolder MCP
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadFleetOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:opacity-50 cursor-pointer"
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
          className="p-4 rounded-lg bg-danger-soft border-2 border-danger/80 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertOctagon className="w-5 h-5 text-danger shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wide text-danger">
                    Automatyczny Alarm Monitora Floty MCP: Wykryto Rozłączenie lub Degradację Serwera ({activeAlerts.length})
                  </h2>
                  <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-danger text-on-accent">
                    ROZŁĄCZONE SERWERY: {disconnectedCount}
                  </span>
                </div>
                <p className="text-xs text-danger">
                  Monitor Heartbeat w czasie rzeczywistym wykrył utratę połączenia lub przekroczenie progu SLA RTT dla serwerów MCP. Wywołania narzędzi na rozłączonych węzłach są zagrożone do czasu ponownego zestawienia sesji.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={alertActionBusyId === 'all:reconnect_and_resolve'}
              onClick={() => void handleAlertAction('all', 'reconnect_and_resolve')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-danger hover:bg-danger text-on-accent disabled:opacity-50 cursor-pointer shrink-0"
            >
              <PlugZap className="w-3.5 h-3.5" />
              {alertActionBusyId === 'all:reconnect_and_resolve'
                ? 'Przywracanie floty…'
                : 'Wymuś Reconnect Wszystkich Serwerów'}
            </button>
          </div>

          <div className="divide-y divide-danger-soft/80 border-t border-danger-soft pt-2 space-y-2">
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
                          ? 'bg-danger text-on-accent'
                          : 'bg-warn text-ink'
                      }`}
                    >
                      {alert.alertKind === 'server_disconnected' ? 'DISCONNECTED' : 'HIGH LATENCY'}
                    </span>
                    <span className="font-semibold text-danger">
                      {alert.serverName}
                    </span>
                    <span className="font-mono text-[11px] text-danger">
                      ({alert.serverId} · {alert.transport})
                    </span>
                    {alert.status === 'acknowledged' && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-warn/20 text-warn border border-warn/40">
                        POTWIERDZONY (ACKNOWLEDGED)
                      </span>
                    )}
                  </div>
                  <p className="text-danger font-mono text-[11px]">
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
                      className="px-2.5 py-1 text-[11px] font-medium rounded border border-danger text-danger hover:bg-danger-soft disabled:opacity-50 cursor-pointer"
                    >
                      Potwierdź Alert (Acknowledge)
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={alertActionBusyId === `${alert.alertId}:reconnect_and_resolve`}
                    onClick={() => void handleAlertAction(alert.alertId, 'reconnect_and_resolve')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-ok hover:bg-ok text-on-accent disabled:opacity-50 cursor-pointer"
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
          className="p-4 rounded-lg bg-danger-soft border border-danger-soft text-xs text-danger"
        >
          {error}
        </div>
      )}

      {probeBanner && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ok flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-ok" />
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
              <div key={n} className="h-24 rounded-lg bg-raised animate-pulse" />
            ))}
          </div>
          <div className="h-80 rounded-lg bg-raised animate-pulse" />
        </div>
      ) : overview ? (
        <>
          {/* Fleet KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-lg bg-surface border border-line space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>Zarejestrowane Serwery MCP</span>
                <Server className="w-4 h-4 text-accent" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-ink">
                {overview.fleetSummary.onlineServersCount} / {overview.fleetSummary.totalRegisteredServers}{' '}
                <span
                  className={`text-xs font-normal ${
                    disconnectedCount > 0
                      ? 'text-danger font-semibold'
                      : 'text-ok'
                  }`}
                >
                  {disconnectedCount > 0 ? `(${disconnectedCount} rozłączony)` : 'online'}
                </span>
              </p>
              <p className="text-[11px] font-mono text-muted-ink">
                Narzędzia w katalogu floty: {overview.fleetSummary.totalRegisteredToolsCount} ({overview.fleetSummary.activeToolsCalledCount} aktywnych)
              </p>
            </div>

            <div className="p-4 rounded-lg bg-surface border border-line space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>Średni Puls Heartbeat RTT</span>
                <HeartPulse className="w-4 h-4 text-ok" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-ink">
                {overview.heartbeatMonitor?.fleetAvgHeartbeatRttMs ?? 0} ms{' '}
                <span className="text-xs font-normal text-muted-ink">
                  (max {overview.heartbeatMonitor?.fleetMaxHeartbeatRttMs ?? 0} ms)
                </span>
              </p>
              <p className="text-[11px] font-mono text-muted-ink">
                Cykle pollingu: {overview.heartbeatMonitor?.totalPollCyclesCount ?? 0} · Aktywne alerty:{' '}
                <strong className={activeAlerts.length > 0 ? 'text-danger' : 'text-ok'}>
                  {activeAlerts.length}
                </strong>
              </p>
            </div>

            <div className="p-4 rounded-lg bg-surface border border-line space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>Skuteczność Wywołań Narzędzi</span>
                <ShieldCheck className="w-4 h-4 text-ok" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-ok">
                {overview.fleetSummary.fleetSuccessRatePct}%
              </p>
              <p className="text-[11px] font-mono tabular-nums text-muted-ink">
                {overview.fleetSummary.totalSuccessCalls} OK / {overview.fleetSummary.totalToolCalls} wywołań ({overview.fleetSummary.totalErrorCalls} błędów)
              </p>
            </div>

            <div className="p-4 rounded-lg bg-surface border border-line space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>Średnie Opóźnienie na Narzędzie</span>
                <Clock className="w-4 h-4 text-warn" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-ink">
                {overview.fleetSummary.fleetAvgLatencyMs} ms
              </p>
              <p className="text-[11px] font-mono tabular-nums text-muted-ink">
                Mediana p50: {overview.fleetSummary.fleetP50LatencyMs} ms · p95: {overview.fleetSummary.fleetP95LatencyMs} ms
              </p>
            </div>
          </div>

          {/* Real-Time MCP Server Analytics Panel (Tool Invocation Frequency & Error Rates per MCP Server) */}
          {overview.serverAnalytics && (
            <div className="p-5 rounded-lg bg-surface border border-line space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-accent" />
                    <h2 className="text-sm font-semibold text-ink">
                      Analityka Serwerów MCP w Czasie Rzeczywistym (Tool Invocation Frequency & Error Rates per Server)
                    </h2>
                    <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-accent/15 text-accent border border-accent/30">
                      Okno: {overview.serverAnalytics.windowMinutes} min · Live Sync
                    </span>
                  </div>
                  <p className="text-xs text-muted-ink">
                    Rozbicie częstotliwości wywołań narzędzi (invocations/min, udział we flocie, rozkład czasowy i najaktywniejsze narzędzia) oraz wskaźników błędów (JSON-RPC protocol, timeout, policy block) dla każdego serwera MCP.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={analyticsServerFilter}
                    onChange={(e) => setAnalyticsServerFilter(e.target.value)}
                    aria-label="Filtruj analitykę według serwera MCP"
                    className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line font-mono"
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:opacity-50 cursor-pointer"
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Eksportuj PDF z Analityką i JSON-RPC
                  </button>
                </div>
              </div>

              {/* Fleet Analytics Totals Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3 rounded-lg bg-raised border border-line text-xs">
                <div className="space-y-0.5">
                  <span className="text-[11px] text-muted-ink">Łączna Częstotliwość Floty</span>
                  <div className="font-mono font-bold text-base text-accent">
                    {overview.serverAnalytics.fleetTotals.fleetInvocationsPerMin} wyw./min
                  </div>
                  <div className="text-[11px] font-mono text-muted-ink">
                    Suma wywołań: {overview.serverAnalytics.fleetTotals.totalInvocations}
                  </div>
                </div>

                <div className="space-y-0.5">
                  <span className="text-[11px] text-muted-ink">Wskaźnik Błędów Floty (Error Rate)</span>
                  <div
                    className={`font-mono font-bold text-base ${
                      overview.serverAnalytics.fleetTotals.fleetErrorRatePct > 10
                        ? 'text-danger'
                        : 'text-ok'
                    }`}
                  >
                    {overview.serverAnalytics.fleetTotals.fleetErrorRatePct}%
                  </div>
                  <div className="text-[11px] font-mono text-muted-ink">
                    Łącznie błędów: {overview.serverAnalytics.fleetTotals.totalErrors}
                  </div>
                </div>

                <div className="space-y-0.5">
                  <span className="text-[11px] text-muted-ink">Najwyższa Częstotliwość Wywołań</span>
                  <div className="font-semibold text-ink truncate">
                    {overview.serverAnalytics.fleetTotals.highestFrequencyServerName}
                  </div>
                  <div className="text-[11px] font-mono text-muted-ink">
                    ID: {overview.serverAnalytics.fleetTotals.highestFrequencyServerId}
                  </div>
                </div>

                <div className="space-y-0.5">
                  <span className="text-[11px] text-muted-ink">Najwyższy Wskaźnik Błędów</span>
                  <div className="font-semibold text-ink truncate">
                    {overview.serverAnalytics.fleetTotals.highestErrorRateServerName}
                  </div>
                  <div className="text-[11px] font-mono text-muted-ink">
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
                      className="p-4 rounded-lg bg-raised/70 border border-line space-y-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-ink">
                              {srv.serverName}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-raised text-ink">
                              {srv.transport}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded uppercase ${
                                srv.healthStatus === 'healthy'
                                  ? 'bg-ok/15 text-ok'
                                  : srv.healthStatus === 'degraded'
                                    ? 'bg-warn/15 text-warn'
                                    : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {srv.healthStatus}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-muted-ink">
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono font-semibold rounded border border-accent/40 bg-accent/10 text-accent hover:bg-accent/20 cursor-pointer"
                          >
                            <FileDown className="w-3 h-3" />
                            <span>Audyt PDF</span>
                          </button>
                        </div>
                      </div>

                      {/* Frequency & Error Rate KPI Row */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                        <div className="p-2 rounded bg-surface border border-line">
                          <div className="text-[10px] text-muted-ink">Wywołania (Share)</div>
                          <div className="font-bold text-ink">
                            {srv.totalInvocations}{' '}
                            <span className="text-[10px] font-normal text-accent">
                              ({srv.fleetInvocationSharePct}%)
                            </span>
                          </div>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line">
                          <div className="text-[10px] text-muted-ink">Częstotliwość / Peak</div>
                          <div className="font-bold text-accent">
                            {srv.invocationsPerMin}/m{' '}
                            <span className="text-[10px] font-normal text-muted-ink">
                              (max {srv.peakInvocationsPerMin})
                            </span>
                          </div>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line">
                          <div className="text-[10px] text-muted-ink">Error Rate (%)</div>
                          <div
                            className={`font-bold ${
                              srv.errorRatePct > 10
                                ? 'text-danger'
                                : srv.errorRatePct > 0
                                  ? 'text-warn'
                                  : 'text-ok'
                            }`}
                          >
                            {srv.errorRatePct}% ({srv.failedInvocations} err)
                          </div>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line">
                          <div className="text-[10px] text-muted-ink">Latencja Śr / p95</div>
                          <div className="font-bold text-ink">
                            {srv.avgLatencyMs} / {srv.p95LatencyMs} ms
                          </div>
                        </div>
                      </div>

                      {/* Error Rate Classification Breakdown */}
                      <div className="p-2.5 rounded bg-surface border border-line space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-ink">
                            Rozkład Błędów Serwera (Error Breakdown):
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-danger/15 text-danger">
                              JSON-RPC Protocol: {srv.errorBreakdown.rpcProtocolErrorsCount}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-warn/15 text-warn">
                              Timeouts: {srv.errorBreakdown.timeoutErrorsCount}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent">
                              Policy Blocks: {srv.errorBreakdown.policyBlockErrorsCount}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-raised text-ink">
                              Validation: {srv.errorBreakdown.validationErrorsCount}
                            </span>
                          </div>
                        </div>

                        {/* Invocation Timeline Buckets */}
                        <div className="pt-1 flex items-center justify-between gap-1.5">
                          {srv.invocationTimelineBuckets.map((bucket) => (
                            <div
                              key={bucket.bucketLabel}
                              className="flex-1 p-1.5 rounded bg-raised border border-line/70 text-center font-mono"
                            >
                              <div className="text-[9px] text-muted-ink">{bucket.bucketLabel}</div>
                              <div className="text-[11px] font-semibold text-ink">
                                {bucket.invocationsCount} wyw.
                              </div>
                              <div
                                className={`text-[9px] ${
                                  bucket.errorCallsCount > 0
                                    ? 'text-danger font-semibold'
                                    : 'text-ok'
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
                        <div className="flex items-center justify-between text-[11px] text-muted-ink">
                          <span className="font-semibold flex items-center gap-1">
                            <TrendingUp className="w-3 h-3 text-accent" />
                            Najczęściej Wywoływane Narzędzia na Serwerze ({srv.topInvokedTools.length})
                          </span>
                          <span className="font-mono text-[10px]">
                            Kliknij narzędzie, aby zbadać ramki JSON-RPC 2.0
                          </span>
                        </div>
                        <div className="divide-y divide-line rounded border border-line bg-surface">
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
                                  className="font-semibold text-accent hover:underline truncate cursor-pointer"
                                >
                                  {tool.toolName}
                                </button>
                                <span className="text-[10px] text-muted-ink">({tool.toolGroup})</span>
                              </div>
                              <div className="flex items-center gap-3 text-[11px] tabular-nums">
                                <span className="text-ink font-semibold">
                                  {tool.invocationsCount} wyw. ({tool.serverInvocationSharePct}%)
                                </span>
                                <span className="text-accent">
                                  {tool.invocationsPerMin}/m
                                </span>
                                <span
                                  className={
                                    tool.errorRatePct > 0
                                      ? 'text-danger font-semibold'
                                      : 'text-ok'
                                  }
                                >
                                  {tool.errorRatePct}% err
                                </span>
                                <span className="text-muted-ink">{tool.avgLatencyMs} ms</span>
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
            <div className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <HeartPulse className="w-4 h-4 text-ok" />
                    <h2 className="text-xs font-semibold text-ink">
                      Monitor Pulsu w Czasie Rzeczywistym (Real-Time Server Heartbeat Latency & Disconnect Monitor)
                    </h2>
                    <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-raised text-ink">
                      Cykl #{overview.heartbeatMonitor.totalPollCyclesCount} · Ostatni puls:{' '}
                      {overview.heartbeatMonitor.lastPollAt
                        ? formatTimestamp(overview.heartbeatMonitor.lastPollAt)
                        : '—'}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-ink">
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
                        ? 'bg-ok/15 border-ok/40 text-ok'
                        : 'bg-raised border-line text-ink'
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

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-ink">
                    <span>Interwał:</span>
                    <select
                      value={pollIntervalMs}
                      onChange={(e) =>
                        void handleUpdateHeartbeatConfig({
                          pollIntervalMs: Number(e.target.value),
                        })
                      }
                      aria-label="Interwał odpytywania Heartbeat"
                      className="px-2 py-1 text-xs font-mono rounded bg-raised border border-line text-ink"
                    >
                      <option value={3000}>co 3 s</option>
                      <option value={5000}>co 5 s</option>
                      <option value={10000}>co 10 s</option>
                      <option value={30000}>co 30 s</option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-ink">
                    <span>Próg alertu RTT:</span>
                    <select
                      value={latencyThresholdInput}
                      onChange={(e) =>
                        void handleUpdateHeartbeatConfig({
                          latencyAlertThresholdMs: Number(e.target.value),
                        })
                      }
                      aria-label="Próg alertu opóźnienia Heartbeat RTT"
                      className="px-2 py-1 text-xs font-mono rounded bg-raised border border-line text-ink"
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
                          ? 'bg-danger-soft/60 border-danger'
                          : isHighLatency
                            ? 'bg-warn-soft/50 border-warn'
                            : 'bg-raised/70 border-line'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                isDisconnected
                                  ? 'bg-danger animate-ping'
                                  : isHighLatency
                                    ? 'bg-warn'
                                    : 'bg-ok'
                              }`}
                            />
                            <span className="text-xs font-semibold text-ink truncate">
                              {series.serverName}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-raised/80 text-ink">
                              {series.transport}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-muted-ink truncate">
                            {series.serverId} · {series.endpointOrCommand}
                          </p>
                        </div>

                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono font-bold rounded uppercase shrink-0 ${
                            isDisconnected
                              ? 'bg-danger text-on-accent'
                              : isHighLatency
                                ? 'bg-warn/20 text-warn border border-warn/40'
                                : 'bg-ok/15 text-ok border border-ok/30'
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
                        <div className="p-2 rounded bg-surface border border-line/80">
                          <span className="text-[10px] text-muted-ink block">Ostatni RTT</span>
                          <strong
                            className={
                              isDisconnected
                                ? 'text-danger'
                                : isHighLatency
                                  ? 'text-warn'
                                  : 'text-ok'
                            }
                          >
                            {series.lastRttMs !== null ? `${series.lastRttMs} ms` : 'TIMEOUT'}
                          </strong>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line/80">
                          <span className="text-[10px] text-muted-ink block">Min / Śr / Max</span>
                          <strong className="text-ink">
                            {series.minRttMs}/{series.avgRttMs}/{series.maxRttMs}ms
                          </strong>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line/80">
                          <span className="text-[10px] text-muted-ink block">Jitter RTT</span>
                          <strong className="text-ink">
                            ±{series.jitterMs} ms
                          </strong>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line/80">
                          <span className="text-[10px] text-muted-ink block">Uptime Pulsu</span>
                          <strong
                            className={
                              series.uptimePct >= 95
                                ? 'text-ok'
                                : 'text-warn'
                            }
                          >
                            {series.uptimePct}%
                          </strong>
                        </div>
                      </div>

                      {/* Rolling Heartbeat Latency Sparkbars */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono text-muted-ink">
                          <span>Historia próbek Heartbeat RTT ({series.recentSamples.length} ostatnich cykli)</span>
                          <span>
                            Błędy z rzędu: {series.consecutiveFailures}
                          </span>
                        </div>
                        <div className="h-9 px-2 py-1 rounded bg-surface border border-line/80 flex items-end gap-1 overflow-hidden">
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
                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-line/80 text-[11px]">
                        <span className="font-mono text-[10px] text-muted-ink">
                          Test automatycznego wykrywania awarii połączenia:
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isDisconnected || series.simulatedDisconnectActive ? (
                            <button
                              type="button"
                              disabled={faultActionBusyId === `${series.serverId}:reconnect`}
                              onClick={() => void handleSimulateFault(series.serverId, 'reconnect')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-ok hover:bg-ok text-on-accent disabled:opacity-50 cursor-pointer"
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
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-warn/80 text-warn hover:bg-warn-soft disabled:opacity-50 cursor-pointer"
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
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-danger text-danger hover:bg-danger-soft disabled:opacity-50 cursor-pointer"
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
                <div className="px-4 py-3 border-t border-line bg-raised/50 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-muted-ink">
                    <span className="font-semibold flex items-center gap-1.5 text-ink">
                      <BellRing className="w-3.5 h-3.5 text-warn" />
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
                        className="p-2 rounded bg-surface border border-line flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 text-[9px] font-mono font-bold rounded uppercase ${
                                hist.status === 'resolved'
                                  ? 'bg-ok/15 text-ok'
                                  : hist.status === 'acknowledged'
                                    ? 'bg-warn/15 text-warn'
                                    : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {hist.status}
                            </span>
                            <span className="font-semibold text-ink truncate">
                              {hist.serverName}
                            </span>
                          </div>
                          <p className="text-[10px] font-mono text-muted-ink truncate">
                            {hist.reason}
                          </p>
                        </div>
                        <span className="font-mono text-[10px] text-muted-ink shrink-0">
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
            <div className="lg:col-span-5 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-4 py-3.5 border-b border-line flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-ink">
                    Zarejestrowane Serwery MCP ({overview.servers.length})
                  </h2>
                  <p className="text-[11px] text-muted-ink">
                    Kliknij węzeł serwera, aby przefiltrować połączenia i telemetrię narzędzi
                  </p>
                </div>
                {selectedServerId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedServerId('all')}
                    className="px-2 py-1 text-[11px] font-medium rounded bg-raised hover:bg-raised cursor-pointer"
                  >
                    Pokaż wszystkie
                  </button>
                )}
              </div>

              <div className="divide-y divide-line">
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
                          ? 'bg-accent-soft/70'
                          : 'hover:bg-raised'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                srv.healthStatus === 'healthy'
                                  ? 'bg-ok'
                                  : srv.healthStatus === 'degraded'
                                    ? 'bg-warn'
                                    : 'bg-danger'
                              }`}
                            />
                            <span className="text-xs font-semibold text-ink truncate">
                              {srv.serverName}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-muted-ink truncate">
                            {srv.endpointOrCommand}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                          <span className="px-1.5 py-0.5 rounded bg-raised text-ink">
                            {srv.transport}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold ${
                              srv.healthStatus === 'healthy'
                                ? 'bg-ok/15 text-ok'
                                : srv.healthStatus === 'degraded'
                                  ? 'bg-warn/15 text-warn'
                                  : 'bg-danger/15 text-danger'
                            }`}
                          >
                            {srv.healthStatus}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-2 pt-1 text-[11px] font-mono tabular-nums">
                        <div className="p-1.5 rounded bg-raised border border-line/70">
                          <span className="text-[10px] text-muted-ink block">Połączenia</span>
                          <strong className="text-ink">
                            {srv.activeConnectionsCount} sesji
                          </strong>
                        </div>
                        <div className="p-1.5 rounded bg-raised border border-line/70">
                          <span className="text-[10px] text-muted-ink block">Narzędzia</span>
                          <strong className="text-ink">
                            {srv.registeredToolsCount}
                          </strong>
                        </div>
                        <div className="p-1.5 rounded bg-raised border border-line/70">
                          <span className="text-[10px] text-muted-ink block">Skuteczność</span>
                          <strong className="text-ok">
                            {srv.successRatePct}%
                          </strong>
                        </div>
                        <div className="p-1.5 rounded bg-raised border border-line/70">
                          <span className="text-[10px] text-muted-ink block">Śr. / p95</span>
                          <strong className="text-ink">
                            {srv.avgLatencyMs} / {srv.p95LatencyMs}ms
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] font-mono text-muted-ink">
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
            <div className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-4 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold text-ink">
                    Aktywne Połączenia Sesji Agentów ({filteredConnections.length})
                  </h2>
                  <p className="text-[11px] text-muted-ink">
                    Połączenia utrzymywane przez agentów przez Streamable HTTP (/mcp), procesy Stdio oraz sesje Dojo
                  </p>
                </div>
                <span className="text-[11px] font-mono text-muted-ink">
                  Filtr serwera: {selectedServerId === 'all' ? 'Wszystkie serwery' : selectedServerId}
                </span>
              </div>

              {filteredConnections.length === 0 ? (
                <div className="p-6 text-xs text-muted-ink">
                  Brak aktywnych połączeń dla wybranego serwera MCP.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line bg-raised/70 text-[11px] text-muted-ink">
                        <th className="py-2.5 px-3">Sesja / Klient Agenta</th>
                        <th className="py-2.5 px-3">Serwer MCP & Transport</th>
                        <th className="py-2.5 px-3 font-mono">Profil</th>
                        <th className="py-2.5 px-3 font-mono text-right">Wywołania</th>
                        <th className="py-2.5 px-3 font-mono text-right">Skuteczność</th>
                        <th className="py-2.5 px-3 font-mono text-right">Śr. Latencja</th>
                        <th className="py-2.5 px-3 font-mono">Ostatnie Narzędzie</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {filteredConnections.map((conn) => (
                        <tr
                          key={conn.connectionId}
                          className="hover:bg-raised/70"
                        >
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-ink">
                              {conn.agentLabel}
                            </div>
                            <div className="text-[11px] font-mono text-muted-ink">
                              {conn.sessionId}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-ink truncate max-w-[190px]">
                              {conn.serverName}
                            </div>
                            <span className="text-[10px] font-mono text-muted-ink">
                              {conn.transport}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            <span className="px-1.5 py-0.5 rounded bg-raised">
                              {conn.profileId}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                            {conn.toolCallCount}
                            {conn.errorCount > 0 && (
                              <span className="text-danger ml-1">({conn.errorCount} err)</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right text-ok font-semibold">
                            {conn.successRatePct}%
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                            {conn.avgLatencyMs} ms
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-accent">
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
          <div className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-semibold text-ink flex items-center gap-2">
                  <Activity className="w-4 h-4 text-accent" />
                  <span>
                    Skuteczność Wywołań i Średnie Opóźnienia na Narzędzie MCP ({filteredTools.length} narzędzi)
                  </span>
                </h2>
                <p className="text-[11px] text-muted-ink">
                  Zestawienie Success Rate (%), średniego opóźnienia (avg ms), percentyli p50/p95 oraz zużycia tokenów dla każdego narzędzia we flocie
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2 pointer-events-none" />
                  <input
                    type="search"
                    value={toolSearch}
                    onChange={(e) => setToolSearch(e.target.value)}
                    placeholder="Szukaj narzędzia lub grupy…"
                    className="pl-8 pr-3 py-1 text-xs rounded-md bg-raised border border-line"
                  />
                </div>

                <select
                  value={selectedGroup}
                  onChange={(e) => setSelectedGroup(e.target.value)}
                  aria-label="Filtruj po grupie narzędzi"
                  className="px-2.5 py-1 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="all">Wszystkie grupy ({availableGroups.length})</option>
                  {availableGroups.map((g) => (
                    <option key={g} value={g}>
                      Grupa: {g}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center gap-1 text-xs">
                  <ArrowUpDown className="w-3.5 h-3.5 text-muted-ink" />
                  <select
                    value={sortBy}
                    onChange={(e) =>
                      setSortBy(
                        e.target.value as 'calls' | 'latency_desc' | 'latency_asc' | 'success_asc',
                      )
                    }
                    aria-label="Sortuj tabelę narzędzi"
                    className="px-2.5 py-1 text-xs rounded-md bg-raised border border-line"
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
              <div className="p-8 text-center text-xs text-muted-ink">
                Brak narzędzi pasujących do wybranego filtra floty MCP.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[540px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line bg-raised text-[11px] text-muted-ink sticky top-0">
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
                  <tbody className="divide-y divide-line">
                    {filteredTools.map((tool) => (
                      <tr
                        key={`${tool.serverId}:${tool.toolName}`}
                        className="hover:bg-raised/70"
                      >
                        <td className="py-2.5 px-3 font-mono font-semibold text-accent">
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
                          <div className="text-ink truncate max-w-[210px]">
                            {tool.serverName}
                          </div>
                          <span className="text-[10px] font-mono text-muted-ink">
                            {tool.transport}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-ink">
                          {tool.toolGroup}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          <span className="font-semibold text-ink">
                            {tool.totalCalls}
                          </span>{' '}
                          <span className="text-[11px] text-muted-ink">
                            ({tool.successCount} ok / {tool.errorCount} err)
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          <div className="inline-flex items-center gap-2">
                            <div className="w-16 h-1.5 rounded-full bg-raised overflow-hidden">
                              <div
                                className={`h-full ${
                                  tool.successRatePct >= 95
                                    ? 'w-full bg-ok'
                                    : tool.successRatePct >= 80
                                      ? 'w-4/5 bg-ok'
                                      : tool.successRatePct >= 60
                                        ? 'w-3/5 bg-warn'
                                        : 'w-2/5 bg-danger'
                                }`}
                              />
                            </div>
                            <span
                              className={`font-semibold ${
                                tool.successRatePct >= 92
                                  ? 'text-ok'
                                  : tool.successRatePct >= 75
                                    ? 'text-warn'
                                    : 'text-danger'
                              }`}
                            >
                              {tool.successRatePct}%
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-ink">
                          {tool.avgLatencyMs} ms
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-[11px] text-muted-ink">
                          {tool.p50LatencyMs} / {tool.p95LatencyMs} / {tool.maxLatencyMs} ms
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-ink">
                          {tool.avgTokens} tok
                        </td>
                        <td className="py-2.5 px-3 font-mono text-right">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              tool.healthStatus === 'optimal'
                                ? 'bg-ok/15 text-ok'
                                : tool.healthStatus === 'warning'
                                  ? 'bg-warn/15 text-warn'
                                  : tool.healthStatus === 'critical'
                                    ? 'bg-danger/15 text-danger'
                                    : 'bg-raised text-muted-ink'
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
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-line hover:bg-raised text-ink cursor-pointer whitespace-nowrap"
                          >
                            <Terminal className="w-3 h-3 text-accent" />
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
