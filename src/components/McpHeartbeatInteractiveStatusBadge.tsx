import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Filter,
  PlugZap,
  Radio,
  ShieldCheck,
  Terminal,
  TrendingDown,
  TrendingUp,
  WifiOff,
  Zap,
} from 'lucide-react'
import { useMemo } from 'react'

import { formatTimestamp } from '../lib/api'
import type { McpFleetServerHeartbeatSeries } from '../types'
import {
  computeD3LatencyTrendMetrics,
  type McpPingPulseAnimationMode,
} from './McpServerRealtimeSparkline'

interface McpHeartbeatInteractiveStatusBadgeProps {
  series: McpFleetServerHeartbeatSeries
  slaThresholdMs: number
  pulseMode: McpPingPulseAnimationMode
  isExpanded: boolean
  onToggleExpand: () => void
  onProbeServer: (serverId: string) => void
  onSimulateFault: (
    serverId: string,
    mode: 'disconnect' | 'latency_spike' | 'reconnect',
  ) => void
  onFilterByServer: (serverId: string) => void
  onOpenJsonRpcTrace: (serverId: string) => void
  probing: boolean
  faultActionBusyId: string | null
  isServerFilterActive: boolean
}

export function McpHeartbeatInteractiveStatusBadge({
  series,
  slaThresholdMs,
  pulseMode,
  isExpanded,
  onToggleExpand,
  onProbeServer,
  onSimulateFault,
  onFilterByServer,
  onOpenJsonRpcTrace,
  probing,
  faultActionBusyId,
  isServerFilterActive,
}: McpHeartbeatInteractiveStatusBadgeProps) {
  const isDisconnected = series.connectionState === 'disconnected'
  const isHighLatency = series.connectionState === 'high_latency'

  const trend = useMemo(
    () =>
      computeD3LatencyTrendMetrics(
        series.recentSamples,
        series.avgRttMs,
        series.connectionState,
      ),
    [series.recentSamples, series.avgRttMs, series.connectionState],
  )

  const shouldPulse =
    pulseMode === 'all' ||
    (pulseMode === 'adaptive' &&
      (series.connectionState === 'connected' ||
        series.connectionState === 'high_latency' ||
        series.connectionState === 'disconnected'))

  const slaHeadroomMs =
    series.lastRttMs !== null ? slaThresholdMs - series.lastRttMs : -slaThresholdMs
  const slaUtilizationPct =
    series.lastRttMs !== null && slaThresholdMs > 0
      ? Math.min(200, Math.round((series.lastRttMs / slaThresholdMs) * 100))
      : 100

  const badgeToneClasses = isDisconnected
    ? 'bg-red-600/95 hover:bg-red-500 text-white border-red-400/80'
    : isHighLatency
      ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 border-amber-500/50'
      : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200 border-emerald-500/40'

  const badgePulseClass = !shouldPulse
    ? ''
    : isDisconnected
      ? 'mcp-status-badge-pulse-critical'
      : isHighLatency
        ? 'mcp-status-badge-pulse-warning'
        : 'mcp-status-badge-pulse-connected'

  return (
    <div className="flex flex-col items-end gap-1.5">
      {/* Interactive Status Badge Button with Subtle Live Pulse Animation */}
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={isExpanded}
        aria-label={`Interaktywny status pulsu dla ${series.serverName}: ${series.connectionState}. Kliknij, aby otworzyć diagnostykę SLA i szybkie akcje.`}
        className={`mcp-status-badge-interactive ${badgePulseClass} inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-mono font-bold rounded-md border uppercase shrink-0 cursor-pointer`}
      >
        {/* Multi-Ring Live Pulse Beacon inside Status Badge */}
        <span className="relative inline-flex items-center justify-center w-3 h-3 shrink-0">
          {shouldPulse && (
            <>
              <span
                className={`absolute inset-0 rounded-full mcp-ping-pulse-ring ${
                  isDisconnected
                    ? 'bg-white/75'
                    : isHighLatency
                      ? 'bg-amber-500/60'
                      : 'bg-emerald-500/55'
                }`}
              />
              <span
                className={`absolute inset-0 rounded-full mcp-ping-pulse-ring-delayed ${
                  isDisconnected
                    ? 'bg-white/50'
                    : isHighLatency
                      ? 'bg-amber-400/45'
                      : 'bg-emerald-400/40'
                }`}
              />
            </>
          )}
          <span
            className={`relative w-2 h-2 rounded-full ${
              isDisconnected
                ? 'bg-white'
                : isHighLatency
                  ? 'bg-amber-500'
                  : 'bg-emerald-500'
            } ${shouldPulse ? 'mcp-ping-beacon-core' : ''}`}
          />
        </span>

        {/* Primary Connection State Label */}
        <span>
          {isDisconnected
            ? 'DISCONNECTED'
            : isHighLatency
              ? 'HIGH LATENCY'
              : 'CONNECTED'}
        </span>

        {/* Live RTT & Trend Slope Micro-Indicator */}
        <span
          className={`px-1 py-0.2 rounded text-[9px] font-semibold tabular-nums ${
            isDisconnected
              ? 'bg-red-800/80 text-red-100'
              : isHighLatency
                ? 'bg-amber-500/25 text-amber-900 dark:text-amber-100'
                : 'bg-emerald-500/20 text-emerald-900 dark:text-emerald-100'
          }`}
        >
          {series.lastRttMs !== null ? `${series.lastRttMs}ms` : 'ERR'} ·{' '}
          {trend.direction === 'degrading'
            ? '↑'
            : trend.direction === 'improving'
              ? '↓'
              : '→'}
        </span>

        {isExpanded ? (
          <ChevronUp className="w-3 h-3 opacity-80" />
        ) : (
          <ChevronDown className="w-3 h-3 opacity-80" />
        )}
      </button>

      {/* Expandable Interactive Heartbeat Diagnostic & Quick-Action Inspector */}
      {isExpanded && (
        <div
          role="region"
          aria-label={`Inspektor diagnostyczny statusu Heartbeat dla ${series.serverName}`}
          className="w-full mt-1 p-3 rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 shadow-sm space-y-2.5 text-left text-[11px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            <div className="flex items-center gap-1.5">
              {isDisconnected ? (
                <AlertOctagon className="w-3.5 h-3.5 text-red-500 shrink-0" />
              ) : isHighLatency ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              )}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Diagnostyka Statusu Pulsu: {series.serverName}
              </span>
            </div>
            <span className="font-mono text-[10px] text-slate-500">
              Ostatni odczyt:{' '}
              {series.lastHeartbeatAt ? formatTimestamp(series.lastHeartbeatAt) : '—'}
            </span>
          </div>

          {/* SLA Headroom & D3 Trend Verdict Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[10px]">
            <div className="p-2 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 space-y-0.5">
              <div className="text-slate-500">Budżet SLA RTT ({slaThresholdMs} ms)</div>
              <div
                className={`font-bold tabular-nums ${
                  isDisconnected || slaHeadroomMs < 0
                    ? 'text-red-600 dark:text-red-400'
                    : slaUtilizationPct > 75
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {isDisconnected
                  ? ' PRZEKROCZONY (TIMEOUT)'
                  : slaHeadroomMs >= 0
                    ? `Zapas +${slaHeadroomMs} ms (${slaUtilizationPct}% SLA)`
                    : `Przekroczono o ${Math.abs(slaHeadroomMs)} ms (${slaUtilizationPct}% SLA)`}
              </div>
            </div>

            <div className="p-2 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 space-y-0.5">
              <div className="text-slate-500">Werdykt Trendu D3 (Regresja)</div>
              <div className="font-bold flex items-center gap-1 text-slate-900 dark:text-slate-100 tabular-nums">
                {trend.direction === 'degrading' ? (
                  <TrendingUp className="w-3 h-3 text-amber-500" />
                ) : trend.direction === 'improving' ? (
                  <TrendingDown className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Activity className="w-3 h-3 text-sky-500" />
                )}
                <span>{trend.summaryLabel}</span>
              </div>
            </div>

            <div className="p-2 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 space-y-0.5">
              <div className="text-slate-500">Rozkład Kwantyli D3 & Stabilność</div>
              <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                P50: {trend.p50RttMs}ms · P95: {trend.p95RttMs}ms · Uptime:{' '}
                {series.uptimePct}%
              </div>
            </div>
          </div>

          {/* Interactive Quick Actions inside Status Badge Popover */}
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-slate-500 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-500" />
              <span>Akcje bezpośrednie węzła MCP:</span>
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={probing}
                onClick={() => onProbeServer(series.serverId)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-semibold rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
              >
                <Radio className="w-3 h-3" />
                <span>Sonduj Węzeł (Probe)</span>
              </button>

              <button
                type="button"
                onClick={() => onFilterByServer(series.serverId)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-semibold rounded border cursor-pointer ${
                  isServerFilterActive
                    ? 'bg-indigo-600 text-white border-indigo-500'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Filter className="w-3 h-3" />
                <span>
                  {isServerFilterActive ? 'Wyczyść Filtr Węzła' : 'Filtruj Flotę po Węźle'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onOpenJsonRpcTrace(series.serverId)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-semibold rounded border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 cursor-pointer"
              >
                <Terminal className="w-3 h-3" />
                <span>Trace JSON-RPC</span>
              </button>

              {isDisconnected || series.simulatedDisconnectActive ? (
                <button
                  type="button"
                  disabled={faultActionBusyId === `${series.serverId}:reconnect`}
                  onClick={() => onSimulateFault(series.serverId, 'reconnect')}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-semibold rounded bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  <PlugZap className="w-3 h-3" />
                  <span>Wymuś Reconnect</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={faultActionBusyId === `${series.serverId}:latency_spike`}
                    onClick={() => onSimulateFault(series.serverId, 'latency_spike')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono rounded border border-amber-500/50 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 disabled:opacity-50 cursor-pointer"
                  >
                    <Zap className="w-3 h-3" />
                    <span>Skok RTT</span>
                  </button>
                  <button
                    type="button"
                    disabled={faultActionBusyId === `${series.serverId}:disconnect`}
                    onClick={() => onSimulateFault(series.serverId, 'disconnect')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono rounded border border-red-500/50 text-red-700 dark:text-red-300 hover:bg-red-500/10 disabled:opacity-50 cursor-pointer"
                  >
                    <WifiOff className="w-3 h-3" />
                    <span>Rozłącz</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
