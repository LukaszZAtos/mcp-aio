import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useViewSearchField } from '../lib/view-state'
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

import { FederationPanel } from '../components/FederationPanel'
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
  const [toolSearch, setToolSearch] = useViewSearchField()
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
          : __t('nie-udalo-sie-odswiezyc-analityki-g3wbcg'),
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
          : __t('nie-udalo-sie-pobrac-agregacji-ot4dmb'),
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
            : __t('blad-podczas-odpytywania-pulsu-heartbeat-wjuppq'),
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
          : __t('nie-udalo-sie-zapisac-konfiguracji-9sopmd'),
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
          __t('wykryto-rozlaczenie-serwera-mcp-0-bk4p48', { 0: serverId }),
        )
      } else if (mode === 'reconnect') {
        setProbeBanner(
          __t('polaczenie-z-serwerem-mcp-0-63u3fj', { 0: serverId }),
        )
      } else {
        setProbeBanner(
          __t('wykryto-skok-opoznienia-heartbeat-rtt-xvods2', { 0: serverId }),
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : __t('nie-udalo-sie-przelaczyc-stanu-mytnge'),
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
          __t('wymuszono-ponowne-polaczenie-reconnect-serwera-gu2cuh'),
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : __t('nie-udalo-sie-wykonac-akcji-1t4yje'),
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
        __t('sondowanie-floty-mcp-zakonczone-0-bfet3s', { 0: res.probeReceipt.probeId, 1: res.probeReceipt.probedServersCount, 2: res.probeReceipt.healthyServersCount, 3: res.probeReceipt.avgProbeRttMs }),
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : __t('blad-podczas-aktywnego-sondowania-serwerow-1c8vu6'),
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
      <FederationPanel />

      {/* Header */}
      <div className="p-5 rounded-lg bg-surface border border-line flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <Globe className="w-5 h-5 text-accent" />
            <h1 className="text-base font-semibold text-ink">
              {__t('przeglad-floty-serwerow-mcp-mcp-wk9pl4')}</h1>
            <span className="px-2 py-0.5 text-xs font-mono rounded bg-accent/15 text-ink border border-accent/30">
              {__t('stdio-streamable-http-mostek-mcp-r8zbkh')}</span>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-mono rounded border ${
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
                ? __t('real-time-heartbeat-monitor-on-2by3v8', { 0: Math.round(pollIntervalMs / 1000) })
                : __t('real-time-heartbeat-monitor-paused-xw4b7r')}
            </span>
          </div>
          <p className="text-xs text-ink leading-relaxed">
            {__t('centralny-widok-operacyjny-agregujacy-aktywne-czq7co')}</p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={pollingHeartbeat}
            onClick={() => void executeHeartbeatPoll(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
          >
            <HeartPulse className={`w-3.5 h-3.5 ${pollingHeartbeat ? 'animate-ping' : ''}`} />
            {pollingHeartbeat ? __t('odpytywanie-heartbeat-svzcrc') : __t('odpytaj-heartbeat-teraz-i93nkk')}
          </button>

          <button
            type="button"
            disabled={probing}
            onClick={() => void handleProbeFleet(selectedServerId)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
          >
            <Radio className={`w-3.5 h-3.5 ${probing ? 'animate-ping' : ''}`} />
            {probing ? __t('sondowanie-floty-qd1ros') : __t('sondowanie-zdrowia-floty-health-probe-qko2eh')}
          </button>

          <button
            type="button"
            onClick={() => {
              const firstTool = filteredTools[0] ?? overview?.toolMetrics[0]
              setTracedToolName((prev) => prev ?? firstTool?.toolName ?? 'memory_search')
              setTracedToolServerId((prev) => prev ?? firstTool?.serverId)
              setTelemetryDrawerOpen(true)
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border border-accent/40 bg-accent/10 text-ink hover:bg-accent/20 cursor-pointer whitespace-nowrap"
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
            <span>{__t('eksportuj-raport-audytowy-pdf-k7tidu')}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('mcp-catalog')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
          >
            <Server className="w-3.5 h-3.5 text-accent" />
            {__t('katalog-mostek-i-scaffolder-mcp-t1lbzd')}{' '}</button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadFleetOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {__t('odswiez-rx68qi')}{' '}</button>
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
                    {__t('automatyczny-alarm-monitora-floty-mcp-1xkcm4')}{activeAlerts.length})
                  </h2>
                  <span className="px-2 py-0.5 text-micro font-mono font-bold rounded bg-danger text-on-accent">
                    {__t('rozlaczone-serwery-3h45uv')}{' '}{disconnectedCount}
                  </span>
                </div>
                <p className="text-xs text-danger">
                  {__t('monitor-heartbeat-w-czasie-rzeczywistym-6h2e59')}</p>
              </div>
            </div>

            <button
              type="button"
              disabled={alertActionBusyId === 'all:reconnect_and_resolve'}
              onClick={() => void handleAlertAction('all', 'reconnect_and_resolve')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-danger hover:bg-danger text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              <PlugZap className="w-3.5 h-3.5" />
              {alertActionBusyId === 'all:reconnect_and_resolve'
                ? __t('przywracanie-floty-d4fxd0')
                : __t('wymus-reconnect-wszystkich-serwerow-ff62zq')}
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
                      className={`px-1.5 py-0.5 text-micro font-mono font-bold rounded uppercase ${
                        alert.severity === 'critical'
                          ? 'bg-danger text-on-accent'
                          : 'bg-warn text-ink'
                      }`}
                    >
                      {alert.alertKind === 'server_disconnected' ? 'DISCONNECTED' : __t('high-latency-pjsnyv')}
                    </span>
                    <span className="font-semibold text-danger">
                      {alert.serverName}
                    </span>
                    <span className="font-mono text-xs text-danger">
                      ({alert.serverId} · {alert.transport})
                    </span>
                    {alert.status === 'acknowledged' && (
                      <span className="px-1.5 py-0.5 text-micro font-mono rounded bg-warn/20 text-ink border border-warn/40">
                        {__t('potwierdzony-acknowledged-rdea5e')}</span>
                    )}
                  </div>
                  <p className="text-danger font-mono text-xs">
                    {__t('przyczyna-uc2fa3')}{' '}{alert.reason} {__t('utracone-cykle-heartbeat-j5izlr')}{' '}
                    <strong>{alert.consecutiveMissedHeartbeats}</strong> {__t('wykryto-ytgchf')}{' '}
                    {formatTimestamp(alert.triggeredAt)}
                  </p>
                </div>

                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {alert.status === 'active' && (
                    <button
                      type="button"
                      disabled={alertActionBusyId === `${alert.alertId}:acknowledge`}
                      onClick={() => void handleAlertAction(alert.alertId, 'acknowledge')}
                      className="px-2.5 py-1 text-xs font-medium rounded border border-danger text-ink hover:bg-danger/10 disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                    >
                      {__t('potwierdz-alert-acknowledge-u8gnz4')}</button>
                  )}
                  <button
                    type="button"
                    disabled={alertActionBusyId === `${alert.alertId}:reconnect_and_resolve`}
                    onClick={() => void handleAlertAction(alert.alertId, 'reconnect_and_resolve')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                  >
                    <PlugZap className="w-3 h-3" />
                    {__t('wymus-reconnect-i-przywroc-lu0uqi')}{' '}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadFleetOverview()}
        />
      )}

      {probeBanner && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-ok" />
            <span>{probeBanner}</span>
          </div>
          {overview?.lastProbeReceipt && (
            <span className="font-mono text-xs shrink-0">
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
                <span>{__t('zarejestrowane-serwery-mcp-qnjm1m')}</span>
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
                  {disconnectedCount > 0 ? __t('0-rozlaczony-322id3', { 0: disconnectedCount }) : 'online'}
                </span>
              </p>
              <p className="text-xs font-mono text-muted-ink">
                {__t('narzedzia-w-katalogu-floty-x3v6mm')}{' '}{overview.fleetSummary.totalRegisteredToolsCount} ({overview.fleetSummary.activeToolsCalledCount} {__t('aktywnych-hf5b4o')}{' '}</p>
            </div>

            <div className="p-4 rounded-lg bg-surface border border-line space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>{__t('sredni-puls-heartbeat-rtt-6h08r3')}</span>
                <HeartPulse className="w-4 h-4 text-ok" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-ink">
                {overview.heartbeatMonitor?.fleetAvgHeartbeatRttMs ?? 0} ms{' '}
                <span className="text-xs font-normal text-muted-ink">
                  (max {overview.heartbeatMonitor?.fleetMaxHeartbeatRttMs ?? 0} ms)
                </span>
              </p>
              <p className="text-xs font-mono text-muted-ink">
                {__t('cykle-pollingu-rwlxuh')}{' '}{overview.heartbeatMonitor?.totalPollCyclesCount ?? 0} {__t('aktywne-alerty-baf652')}{' '}
                <strong className={activeAlerts.length > 0 ? 'text-danger' : 'text-ok'}>
                  {activeAlerts.length}
                </strong>
              </p>
            </div>

            <div className="p-4 rounded-lg bg-surface border border-line space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>{__t('skutecznosc-wywolan-narzedzi-g6mfll')}</span>
                <ShieldCheck className="w-4 h-4 text-ok" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-ok">
                {overview.fleetSummary.fleetSuccessRatePct}%
              </p>
              <p className="text-xs font-mono tabular-nums text-muted-ink">
                {overview.fleetSummary.totalSuccessCalls} OK / {overview.fleetSummary.totalToolCalls} {__t('wywolan-xn36fy')}{overview.fleetSummary.totalErrorCalls} {__t('bledow-onhbh5')}{' '}</p>
            </div>

            <div className="p-4 rounded-lg bg-surface border border-line space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>{__t('srednie-opoznienie-na-narzedzie-mvc5yz')}</span>
                <Clock className="w-4 h-4 text-warn" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-ink">
                {overview.fleetSummary.fleetAvgLatencyMs} ms
              </p>
              <p className="text-xs font-mono tabular-nums text-muted-ink">
                {__t('mediana-p50-z5ug3j')}{' '}{overview.fleetSummary.fleetP50LatencyMs} ms · p95: {overview.fleetSummary.fleetP95LatencyMs} ms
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
                      {__t('analityka-serwerow-mcp-w-czasie-ejfdzj')}</h2>
                    <span className="px-2 py-0.5 text-micro font-mono rounded bg-accent/15 text-ink border border-accent/30">
                      {__t('okno-pxeoh6')}{' '}{overview.serverAnalytics.windowMinutes} min · Live Sync
                    </span>
                  </div>
                  <p className="text-xs text-muted-ink">
                    {__t('rozbicie-czestotliwosci-wywolan-narzedzi-invocat-dgtvhy')}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={analyticsServerFilter}
                    onChange={(e) => setAnalyticsServerFilter(e.target.value)}
                    aria-label={__t('filtruj-analityke-wedlug-serwera-mcp-yb4yp0')}
                    className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line font-mono"
                  >
                    <option value="all">
                      {__t('wszystkie-serwery-mcp-86u4ef')}{overview.serverAnalytics.servers.length})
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshingAnalytics ? 'animate-spin' : ''}`}
                    />
                    {__t('odswiez-analityke-w54jds')}{' '}</button>

                  <button
                    type="button"
                    onClick={() => {
                      setAuditExportServerScope(analyticsServerFilter)
                      setAuditExportModalOpen(true)
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    {__t('eksportuj-pdf-z-analityka-i-xpn2uh')}{' '}</button>
                </div>
              </div>

              {/* Fleet Analytics Totals Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3 rounded-lg bg-raised border border-line text-xs">
                <div className="space-y-0.5">
                  <span className="text-xs text-muted-ink">{__t('laczna-czestotliwosc-floty-g6lm5w')}</span>
                  <div className="font-mono font-bold text-base text-accent">
                    {overview.serverAnalytics.fleetTotals.fleetInvocationsPerMin} {__t('ui.callsPerMin')}
                  </div>
                  <div className="text-xs font-mono text-muted-ink">
                    {__t('suma-wywolan-d40q4g')}{' '}{overview.serverAnalytics.fleetTotals.totalInvocations}
                  </div>
                </div>

                <div className="space-y-0.5">
                  <span className="text-xs text-muted-ink">{__t('wskaznik-bledow-floty-error-rate-hghmhx')}</span>
                  <div
                    className={`font-mono font-bold text-base ${
                      overview.serverAnalytics.fleetTotals.fleetErrorRatePct > 10
                        ? 'text-danger'
                        : 'text-ok'
                    }`}
                  >
                    {overview.serverAnalytics.fleetTotals.fleetErrorRatePct}%
                  </div>
                  <div className="text-xs font-mono text-muted-ink">
                    {__t('lacznie-bledow-cjc6wh')}{' '}{overview.serverAnalytics.fleetTotals.totalErrors}
                  </div>
                </div>

                <div className="space-y-0.5">
                  <span className="text-xs text-muted-ink">{__t('najwyzsza-czestotliwosc-wywolan-v21cbo')}</span>
                  <div className="font-semibold text-ink truncate" title={overview.serverAnalytics.fleetTotals.highestFrequencyServerName}>
                    {overview.serverAnalytics.fleetTotals.highestFrequencyServerName}
                  </div>
                  <div className="text-xs font-mono text-muted-ink">
                    ID: {overview.serverAnalytics.fleetTotals.highestFrequencyServerId}
                  </div>
                </div>

                <div className="space-y-0.5">
                  <span className="text-xs text-muted-ink">{__t('najwyzszy-wskaznik-bledow-513qsb')}</span>
                  <div className="font-semibold text-ink truncate" title={overview.serverAnalytics.fleetTotals.highestErrorRateServerName}>
                    {overview.serverAnalytics.fleetTotals.highestErrorRateServerName}
                  </div>
                  <div className="text-xs font-mono text-muted-ink">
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
                            <span className="px-1.5 py-0.5 text-micro font-mono rounded bg-raised text-ink">
                              {srv.transport}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 text-micro font-mono font-bold rounded uppercase ${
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
                          <div className="text-xs font-mono text-muted-ink">
                            {srv.serverId} {__t('aktywne-narzedzia-ggtpo3')}{' '}{srv.activeToolsInvokedCount}/
                            {srv.registeredToolsCount} ({srv.toolUtilizationPct}{__t('uzycia-n66bn2')}{' '}</div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAuditExportServerScope(srv.serverId)
                              setAuditExportModalOpen(true)
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-semibold rounded border border-accent/40 bg-accent/10 text-ink hover:bg-accent/20 cursor-pointer"
                          >
                            <FileDown className="w-3 h-3" />
                            <span>{__t('audyt-pdf-k009za')}</span>
                          </button>
                        </div>
                      </div>

                      {/* Frequency & Error Rate KPI Row */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                        <div className="p-2 rounded bg-surface border border-line">
                          <div className="text-micro text-muted-ink">{__t('wywolania-share-xih15w')}</div>
                          <div className="font-bold text-ink">
                            {srv.totalInvocations}{' '}
                            <span className="text-micro font-normal text-accent">
                              ({srv.fleetInvocationSharePct}%)
                            </span>
                          </div>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line">
                          <div className="text-micro text-muted-ink">{__t('czestotliwosc-peak-cmxw60')}</div>
                          <div className="font-bold text-accent">
                            {srv.invocationsPerMin}/m{' '}
                            <span className="text-micro font-normal text-muted-ink">
                              (max {srv.peakInvocationsPerMin})
                            </span>
                          </div>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line">
                          <div className="text-micro text-muted-ink">{__t('error-rate-75lz47')}</div>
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
                          <div className="text-micro text-muted-ink">{__t('latencja-sr-p95-as8mhy')}</div>
                          <div className="font-bold text-ink">
                            {srv.avgLatencyMs} / {srv.p95LatencyMs} ms
                          </div>
                        </div>
                      </div>

                      {/* Error Rate Classification Breakdown */}
                      <div className="p-2.5 rounded bg-surface border border-line space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-ink">
                            {__t('rozklad-bledow-serwera-error-breakdown-au6ryq')}</span>
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-micro">
                            <span className="px-1.5 py-0.5 rounded bg-danger/15 text-ink">
                              {__t('json-rpc-protocol-mkbihz')}{' '}{srv.errorBreakdown.rpcProtocolErrorsCount}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-warn/15 text-ink">
                              {__t('timeouts-2t8gwx')}{' '}{srv.errorBreakdown.timeoutErrorsCount}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-accent/15 text-ink">
                              {__t('policy-blocks-gp3eoj')}{' '}{srv.errorBreakdown.policyBlockErrorsCount}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-raised text-ink">
                              {__t('validation-ikw44g')}{' '}{srv.errorBreakdown.validationErrorsCount}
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
                              <div className="text-micro text-muted-ink">{bucket.bucketLabel}</div>
                              <div className="text-xs font-semibold text-ink">
                                {bucket.invocationsCount} {__t('wyw-y0j72o')}{' '}</div>
                              <div
                                className={`text-micro ${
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
                        <div className="flex items-center justify-between text-xs text-muted-ink">
                          <span className="font-semibold flex items-center gap-1">
                            <TrendingUp className="w-3 h-3 text-accent" />
                            {__t('najczesciej-wywolywane-narzedzia-na-serwerze-jz1zug')}{srv.topInvokedTools.length})
                          </span>
                          <span className="font-mono text-micro">
                            {__t('kliknij-narzedzie-aby-zbadac-ramki-2lvw10')}</span>
                        </div>
                        <div className="divide-y divide-line rounded border border-line bg-surface">
                          {srv.topInvokedTools.slice(0, 4).map((tool) => (
                            <div
                              key={tool.toolName}
                              className="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                            >
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  title={tool.toolName}
                                  onClick={() => {
                                    setTracedToolName(tool.toolName)
                                    setTracedToolServerId(srv.serverId)
                                    setTelemetryDrawerOpen(true)
                                  }}
                                  className="font-semibold text-accent hover:underline cursor-pointer text-left break-words"
                                >
                                  {tool.toolName}
                                </button>
                                <span className="text-micro text-muted-ink">({tool.toolGroup})</span>
                              </div>
                              <div className="flex items-center gap-3 text-xs tabular-nums">
                                <span className="text-ink font-semibold">
                                  {tool.invocationsCount} {__t('wyw-1zbc4o')}{tool.serverInvocationSharePct}%)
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
                      {__t('monitor-pulsu-w-czasie-rzeczywistym-6g0n5m')}</h2>
                    <span className="px-2 py-0.5 text-micro font-mono rounded bg-raised text-ink">
                      {__t('cykl-n0i1k3')}{overview.heartbeatMonitor.totalPollCyclesCount} {__t('ostatni-puls-fkvk3w')}{' '}
                      {overview.heartbeatMonitor.lastPollAt
                        ? formatTimestamp(overview.heartbeatMonitor.lastPollAt)
                        : '—'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-ink">
                    {__t('ciagle-odpytywanie-polling-opoznienia-rtt-9owgac')}{latencyThresholdInput} ms).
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
                        {__t('wstrzymaj-live-polling-zfc7sp')}{' '}</>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        {__t('wznow-live-polling-cml04h')}{' '}</>
                    )}
                  </button>

                  <label className="inline-flex items-center gap-1.5 text-xs text-ink">
                    <span>{__t('interwal-gym55l')}</span>
                    <select
                      value={pollIntervalMs}
                      onChange={(e) =>
                        void handleUpdateHeartbeatConfig({
                          pollIntervalMs: Number(e.target.value),
                        })
                      }
                      aria-label={__t('interwal-odpytywania-heartbeat-vqqork')}
                      className="px-2 py-1 text-xs font-mono rounded bg-raised border border-line text-ink"
                    >
                      <option value={3000}>{__t('co-3-s-tf5vgv')}</option>
                      <option value={5000}>{__t('co-5-s-mzvtfd')}</option>
                      <option value={10000}>{__t('co-10-s-a3z97x')}</option>
                      <option value={30000}>{__t('co-30-s-8e2qcj')}</option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs text-ink">
                    <span>{__t('prog-alertu-rtt-dlsb3a')}</span>
                    <select
                      value={latencyThresholdInput}
                      onChange={(e) =>
                        void handleUpdateHeartbeatConfig({
                          latencyAlertThresholdMs: Number(e.target.value),
                        })
                      }
                      aria-label={__t('prog-alertu-opoznienia-heartbeat-rtt-ftzyfu')}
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
                            <span className="text-xs font-semibold text-ink truncate" title={series.serverName}>
                              {series.serverName}
                            </span>
                            <span className="px-1.5 py-0.5 text-micro font-mono rounded bg-raised/80 text-ink">
                              {series.transport}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-muted-ink truncate" title={`${series.serverId} · ${series.endpointOrCommand}`}>
                            {series.serverId} · {series.endpointOrCommand}
                          </p>
                        </div>

                        <span
                          className={`px-2 py-0.5 text-micro font-mono font-bold rounded uppercase shrink-0 ${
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
                              ? __t('high-latency-pjsnyv')
                              : 'CONNECTED'}
                        </span>
                      </div>

                      {/* Heartbeat RTT Metrics */}
                      <div className="grid grid-cols-4 gap-2 text-xs font-mono tabular-nums">
                        <div className="p-2 rounded bg-surface border border-line/80">
                          <span className="text-micro text-muted-ink block">{__t('ostatni-rtt-lc4xg7')}</span>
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
                          <span className="text-micro text-muted-ink block">{__t('min-sr-max-8vh709')}</span>
                          <strong className="text-ink">
                            {series.minRttMs}/{series.avgRttMs}/{series.maxRttMs}ms
                          </strong>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line/80">
                          <span className="text-micro text-muted-ink block">{__t('jitter-rtt-qz05up')}</span>
                          <strong className="text-ink">
                            ±{series.jitterMs} ms
                          </strong>
                        </div>

                        <div className="p-2 rounded bg-surface border border-line/80">
                          <span className="text-micro text-muted-ink block">{__t('uptime-pulsu-9wz644')}</span>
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
                        <div className="flex items-center justify-between text-micro font-mono text-muted-ink">
                          <span>{__t('historia-probek-heartbeat-rtt-fpc1q7')}{series.recentSamples.length} {__t('ostatnich-cykli-oxj8wj')}</span>
                          <span>
                            {__t('bledy-z-rzedu-3jn7rd')}{' '}{series.consecutiveFailures}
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
                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-line/80 text-xs">
                        <span className="font-mono text-micro text-muted-ink">
                          {__t('test-automatycznego-wykrywania-awarii-polaczenia-wyg4fw')}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isDisconnected || series.simulatedDisconnectActive ? (
                            <button
                              type="button"
                              disabled={faultActionBusyId === `${series.serverId}:reconnect`}
                              onClick={() => void handleSimulateFault(series.serverId, 'reconnect')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                            >
                              <PlugZap className="w-3 h-3" />
                              {__t('przywroc-polaczenie-reconnect-qnmjrj')}{' '}</button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={faultActionBusyId === `${series.serverId}:latency_spike`}
                                onClick={() =>
                                  void handleSimulateFault(series.serverId, 'latency_spike')
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-warn/80 text-ink hover:bg-warn-soft disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Zap className="w-3 h-3" />
                                {__t('test-skoku-latencji-wugulc')}{' '}</button>
                              <button
                                type="button"
                                disabled={faultActionBusyId === `${series.serverId}:disconnect`}
                                onClick={() =>
                                  void handleSimulateFault(series.serverId, 'disconnect')
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-danger text-ink hover:bg-danger/10 disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                              >
                                <WifiOff className="w-3 h-3" />
                                {__t('symuluj-rozlaczenie-4oub80')}{' '}</button>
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
                  <div className="flex items-center justify-between text-xs text-muted-ink">
                    <span className="font-semibold flex items-center gap-1.5 text-ink">
                      <BellRing className="w-3.5 h-3.5 text-warn" />
                      {__t('dziennik-zdarzen-alertow-rozlaczenia-i-gldcpe')}{overview.heartbeatMonitor.recentAlertsHistory.length})
                    </span>
                    <span className="font-mono text-micro">
                      {__t('automatyczne-sledzenie-incydentow-polaczen-mcp-vo59zq')}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {overview.heartbeatMonitor.recentAlertsHistory.slice(0, 4).map((hist) => (
                      <div
                        key={hist.alertId}
                        className="p-2 rounded bg-surface border border-line flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 text-micro font-mono font-bold rounded uppercase ${
                                hist.status === 'resolved'
                                  ? 'bg-ok/15 text-ok'
                                  : hist.status === 'acknowledged'
                                    ? 'bg-warn/15 text-warn'
                                    : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {hist.status}
                            </span>
                            <span className="font-semibold text-ink truncate" title={hist.serverName}>
                              {hist.serverName}
                            </span>
                          </div>
                          <p className="text-micro font-mono text-muted-ink truncate" title={hist.reason}>
                            {hist.reason}
                          </p>
                        </div>
                        <span className="font-mono text-micro text-muted-ink shrink-0">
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
                    {__t('zarejestrowane-serwery-mcp-n1cyxe')}{overview.servers.length})
                  </h2>
                  <p className="text-xs text-muted-ink">
                    {__t('kliknij-wezel-serwera-aby-przefiltrowac-mu3f5p')}</p>
                </div>
                {selectedServerId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedServerId('all')}
                    className="px-2 py-1 text-xs font-medium rounded bg-raised hover:bg-raised cursor-pointer"
                  >
                    {__t('pokaz-wszystkie-9447vj')}</button>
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
                            <span className="text-xs font-semibold text-ink truncate" title={srv.serverName}>
                              {srv.serverName}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-muted-ink truncate" title={srv.endpointOrCommand}>
                            {srv.endpointOrCommand}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 font-mono text-micro">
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

                      <div className="grid grid-cols-4 gap-2 pt-1 text-xs font-mono tabular-nums">
                        <div className="p-1.5 rounded bg-raised border border-line/70">
                          <span className="text-micro text-muted-ink block">{__t('polaczenia-al0w6h')}</span>
                          <strong className="text-ink">
                            {srv.activeConnectionsCount} {__t('sesji-5mecpv')}{' '}</strong>
                        </div>
                        <div className="p-1.5 rounded bg-raised border border-line/70">
                          <span className="text-micro text-muted-ink block">{__t('narzedzia-ge2tw3')}</span>
                          <strong className="text-ink">
                            {srv.registeredToolsCount}
                          </strong>
                        </div>
                        <div className="p-1.5 rounded bg-raised border border-line/70">
                          <span className="text-micro text-muted-ink block">{__t('skutecznosc-4xhu35')}</span>
                          <strong className="text-ok">
                            {srv.successRatePct}%
                          </strong>
                        </div>
                        <div className="p-1.5 rounded bg-raised border border-line/70">
                          <span className="text-micro text-muted-ink block">{__t('sr-p95-g1vj72')}</span>
                          <strong className="text-ink">
                            {srv.avgLatencyMs} / {srv.p95LatencyMs}ms
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-micro font-mono text-muted-ink">
                        <span>
                          Pin SHA-256: {srv.pinnedFingerprint ? `${srv.pinnedFingerprint}…` : 'unpinned'} ({srv.pinStatus})
                        </span>
                        <span>{__t('wywolania-p3bb9g')}{' '}{srv.totalToolCalls}</span>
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
                    {__t('aktywne-polaczenia-sesji-agentow-u5s2f9')}{filteredConnections.length})
                  </h2>
                  <p className="text-xs text-muted-ink">
                    {__t('polaczenia-utrzymywane-przez-agentow-przez-2wufgt')}</p>
                </div>
                <span className="text-xs font-mono text-muted-ink">
                  {__t('filtr-serwera-i6ird9')}{' '}{selectedServerId === 'all' ? __t('wszystkie-serwery-ywmfar') : selectedServerId}
                </span>
              </div>

              {filteredConnections.length === 0 ? (
                <div className="p-4">
                  <ListState
                    kind="empty"
                    message={__t('r352.empty.none')}
                    actionLabel={__t('r352.action.refresh')}
                    onAction={() => void loadFleetOverview()}
                  />
                </div>
              ) : (
                <div tabIndex={0} className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line bg-raised/70 text-xs text-muted-ink">
                        <th className="py-2.5 px-3">{__t('sesja-klient-agenta-t0xce7')}</th>
                        <th className="py-2.5 px-3">{__t('serwer-mcp-transport-iigb22')}</th>
                        <th className="py-2.5 px-3 font-mono">{__t('profil-2khfa7')}</th>
                        <th className="py-2.5 px-3 font-mono text-right">{__t('wywolania-w5kfx2')}</th>
                        <th className="py-2.5 px-3 font-mono text-right">{__t('skutecznosc-4xhu35')}</th>
                        <th className="py-2.5 px-3 font-mono text-right">{__t('sr-latencja-q4pytx')}</th>
                        <th className="py-2.5 px-3 font-mono">{__t('ostatnie-narzedzie-1woj5o')}</th>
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
                            <div className="text-xs font-mono text-muted-ink">
                              {conn.sessionId}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-ink truncate max-w-[190px]" title={conn.serverName}>
                              {conn.serverName}
                            </div>
                            <span className="text-micro font-mono text-muted-ink">
                              {conn.transport}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs">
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
                          <td className="py-2.5 px-3 font-mono text-xs text-accent">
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
                    {__t('skutecznosc-wywolan-i-srednie-opoznienia-cwvy53')}{filteredTools.length} {__t('narzedzi-1oktsb')}{' '}</span>
                </h2>
                <p className="text-xs text-muted-ink">
                  {__t('zestawienie-success-rate-sredniego-opoznienia-twbf3k')}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2 pointer-events-none" />
                  <input aria-label={__t('prog-alertu-opoznienia-heartbeat-rtt-ftzyfu')}
                    type="search"
                    value={toolSearch}
                    onChange={(e) => setToolSearch(e.target.value)}
                    placeholder={__t('szukaj-narzedzia-lub-grupy-szx5kj')}
                    className="pl-8 pr-3 py-1 text-xs rounded-md bg-raised border border-line"
                  />
                </div>

                <select
                  value={selectedGroup}
                  onChange={(e) => setSelectedGroup(e.target.value)}
                  aria-label={__t('filtruj-po-grupie-narzedzi-4ho2td')}
                  className="px-2.5 py-1 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="all">{__t('wszystkie-grupy-oa268f')}{availableGroups.length})</option>
                  {availableGroups.map((g) => (
                    <option key={g} value={g}>
                      {__t('grupa-a33u5q')}{' '}{g}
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
                    aria-label={__t('sortuj-tabele-narzedzi-tzze68')}
                    className="px-2.5 py-1 text-xs rounded-md bg-raised border border-line"
                  >
                    <option value="calls">{__t('sortuj-liczba-wywolan-malejaco-tc3jkr')}</option>
                    <option value="latency_desc">{__t('sortuj-sr-opoznienie-od-najwolniejszych-rre1nc')}</option>
                    <option value="latency_asc">{__t('sortuj-sr-opoznienie-od-najszybszych-h0a40i')}</option>
                    <option value="success_asc">{__t('sortuj-skutecznosc-od-najnizszej-vudb8g')}</option>
                  </select>
                </div>
              </div>
            </div>

            {filteredTools.length === 0 ? (
              <div className="p-4">
                <ListState
                  kind="empty"
                  message={__t('r352.empty.none')}
                  actionLabel={__t('r352.action.refresh')}
                  onAction={() => void loadFleetOverview()}
                />
              </div>
            ) : (
              <div tabIndex={0} className="overflow-x-auto max-h-[540px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line bg-raised text-xs text-muted-ink sticky top-0">
                      <th className="py-2.5 px-3 font-mono">{__t('narzedzie-mcp-kw3ijv')}</th>
                      <th className="py-2.5 px-3">{__t('serwer-we-flocie-89q663')}</th>
                      <th className="py-2.5 px-3 font-mono">{__t('grupa-bruhsw')}</th>
                      <th className="py-2.5 px-3 font-mono text-right">{__t('wywolania-ok-err-gisqm9')}</th>
                      <th className="py-2.5 px-3 font-mono text-right">{__t('success-rate-5qqmng')}</th>
                      <th className="py-2.5 px-3 font-mono text-right">{__t('sr-latencja-q4pytx')}</th>
                      <th className="py-2.5 px-3 font-mono text-right">p50 / p95 / Max</th>
                      <th className="py-2.5 px-3 font-mono text-right">{__t('sr-tokeny-1yueyb')}</th>
                      <th className="py-2.5 px-3 font-mono text-right">{__t('stan-pwzp85')}</th>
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
                            title={tool.toolName}
                            onClick={() => {
                              setTracedToolName(tool.toolName)
                              setTracedToolServerId(tool.serverId)
                              setTelemetryDrawerOpen(true)
                            }}
                            className="inline-flex min-h-8 items-center break-words text-left hover:underline cursor-pointer"
                          >
                            {tool.toolName}
                          </button>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-ink truncate max-w-[210px]" title={tool.serverName}>
                            {tool.serverName}
                          </div>
                          <span className="text-micro font-mono text-muted-ink">
                            {tool.transport}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-ink">
                          {tool.toolGroup}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          <span className="font-semibold text-ink">
                            {tool.totalCalls}
                          </span>{' '}
                          <span className="text-xs text-muted-ink">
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
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-xs text-muted-ink">
                          {tool.p50LatencyMs} / {tool.p95LatencyMs} / {tool.maxLatencyMs} ms
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-ink">
                          {tool.avgTokens} tok
                        </td>
                        <td className="py-2.5 px-3 font-mono text-right">
                          <span
                            className={`px-2 py-0.5 rounded text-micro font-semibold ${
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
                            className="inline-flex min-h-8 items-center gap-1 px-2 py-1 text-xs font-mono rounded border border-line hover:bg-raised text-ink cursor-pointer whitespace-nowrap"
                          >
                            <Terminal className="w-3 h-3 text-accent" />
                            <span>{__t('trace-rpc-kvbjld')}</span>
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
