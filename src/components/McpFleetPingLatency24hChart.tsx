import * as d3 from 'd3'
import {
  Activity,
  Clock,
  RefreshCw,
  Server,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useMemo, useState } from 'react'

import { formatTimestamp } from '../lib/api'
import type {
  McpFleetPingLatency24hPoint,
  McpFleetPingLatency24hReport,
  McpFleetServerPingLatency24hSeries,
} from '../types'

interface McpFleetPingLatency24hChartProps {
  report: McpFleetPingLatency24hReport | null | undefined
  selectedServerId: string
  onSelectServer: (serverId: string) => void
  onRefresh?: () => void
  refreshing?: boolean
}

const SERVER_LINE_PALETTE: Array<{
  stroke: string
  fill: string
  badgeBg: string
  badgeText: string
  dotClass: string
}> = [
  {
    stroke: '#10b981',
    fill: 'rgba(16, 185, 129, 0.14)',
    badgeBg: 'bg-emerald-500/15 border-emerald-500/30',
    badgeText: 'text-emerald-700 dark:text-emerald-300',
    dotClass: 'bg-emerald-500',
  },
  {
    stroke: '#3b82f6',
    fill: 'rgba(59, 130, 246, 0.14)',
    badgeBg: 'bg-blue-500/15 border-blue-500/30',
    badgeText: 'text-blue-700 dark:text-blue-300',
    dotClass: 'bg-blue-500',
  },
  {
    stroke: '#8b5cf6',
    fill: 'rgba(139, 92, 246, 0.14)',
    badgeBg: 'bg-purple-500/15 border-purple-500/30',
    badgeText: 'text-purple-700 dark:text-purple-300',
    dotClass: 'bg-purple-500',
  },
  {
    stroke: '#f59e0b',
    fill: 'rgba(245, 158, 11, 0.14)',
    badgeBg: 'bg-amber-500/15 border-amber-500/30',
    badgeText: 'text-amber-700 dark:text-amber-300',
    dotClass: 'bg-amber-500',
  },
  {
    stroke: '#06b6d4',
    fill: 'rgba(6, 182, 212, 0.14)',
    badgeBg: 'bg-cyan-500/15 border-cyan-500/30',
    badgeText: 'text-cyan-700 dark:text-cyan-300',
    dotClass: 'bg-cyan-500',
  },
  {
    stroke: '#ec4899',
    fill: 'rgba(236, 72, 153, 0.14)',
    badgeBg: 'bg-pink-500/15 border-pink-500/30',
    badgeText: 'text-pink-700 dark:text-pink-300',
    dotClass: 'bg-pink-500',
  },
]

export function McpFleetPingLatency24hChart({
  report,
  selectedServerId,
  onSelectServer,
  onRefresh,
  refreshing = false,
}: McpFleetPingLatency24hChartProps) {
  const [windowHours, setWindowHours] = useState<6 | 12 | 24>(24)
  const [showP95Envelope, setShowP95Envelope] = useState<boolean>(true)
  const [showSlaThreshold, setShowSlaThreshold] = useState<boolean>(true)
  const [hoveredHourIndex, setHoveredHourIndex] = useState<number | null>(null)

  const visibleSeries = useMemo(() => {
    if (!report) return []
    const base =
      selectedServerId === 'all'
        ? report.series
        : report.series.filter((s) => s.serverId === selectedServerId)
    return base.map((srv, idx) => {
      const originalIndex = report.series.findIndex((item) => item.serverId === srv.serverId)
      const palette =
        SERVER_LINE_PALETTE[(originalIndex >= 0 ? originalIndex : idx) % SERVER_LINE_PALETTE.length]
      const filteredPoints = srv.points.filter((pt) => pt.hoursAgo <= windowHours)
      return {
        ...srv,
        palette,
        filteredPoints,
      }
    })
  }, [report, selectedServerId, windowHours])

  // D3.js v7 scaleTime, scaleLinear, line and area generators
  const chartGeometry = useMemo(() => {
    const width = 920
    const height = 310
    const margin = { top: 22, right: 28, bottom: 38, left: 54 }
    const innerWidth = width - margin.left - margin.right
    const innerHeight = height - margin.top - margin.bottom

    if (!report || visibleSeries.length === 0) {
      return null
    }

    const allPoints: McpFleetPingLatency24hPoint[] = visibleSeries.flatMap(
      (s) => s.filteredPoints,
    )
    if (allPoints.length === 0) return null

    const timestamps = allPoints.map((p) => new Date(p.timestamp))
    const minDate = d3.min(timestamps) ?? new Date(Date.now() - 24 * 3600_000)
    const maxDate = d3.max(timestamps) ?? new Date()

    const maxDataRtt =
      d3.max(allPoints, (p) => (showP95Envelope ? Math.max(p.rttMs, p.p95RttMs) : p.rttMs)) ?? 100
    const slaMs = report.latencyAlertThresholdMs || 350
    const yUpper = Math.max(
      60,
      Math.ceil(
        Math.max(maxDataRtt * 1.15, showSlaThreshold ? slaMs * 1.12 : maxDataRtt * 1.15) / 10,
      ) * 10,
    )

    const xScale = d3.scaleTime().domain([minDate, maxDate]).range([0, innerWidth])
    const yScale = d3.scaleLinear().domain([0, yUpper]).nice().range([innerHeight, 0])

    const rttLineGenerator = d3
      .line<McpFleetPingLatency24hPoint>()
      .defined((d) => Number.isFinite(d.rttMs))
      .x((d) => xScale(new Date(d.timestamp)))
      .y((d) => yScale(d.rttMs))
      .curve(d3.curveMonotoneX)

    const p95LineGenerator = d3
      .line<McpFleetPingLatency24hPoint>()
      .defined((d) => Number.isFinite(d.p95RttMs))
      .x((d) => xScale(new Date(d.timestamp)))
      .y((d) => yScale(d.p95RttMs))
      .curve(d3.curveMonotoneX)

    const areaGenerator = d3
      .area<McpFleetPingLatency24hPoint>()
      .defined((d) => Number.isFinite(d.rttMs))
      .x((d) => xScale(new Date(d.timestamp)))
      .y0(innerHeight)
      .y1((d) => yScale(d.rttMs))
      .curve(d3.curveMonotoneX)

    const yTicks = yScale.ticks(5).map((val) => ({
      value: val,
      y: yScale(val),
    }))

    const referencePoints = visibleSeries[0]?.filteredPoints ?? []
    const xStep = Math.max(1, Math.floor(referencePoints.length / 6))
    const xTicks = referencePoints
      .filter((_, idx) => idx % xStep === 0 || idx === referencePoints.length - 1)
      .map((pt) => ({
        label: pt.hourLabel,
        hoursAgo: pt.hoursAgo,
        x: xScale(new Date(pt.timestamp)),
      }))

    const renderedSeries = visibleSeries.map((srv) => ({
      ...srv,
      linePath: rttLineGenerator(srv.filteredPoints) ?? '',
      p95Path: p95LineGenerator(srv.filteredPoints) ?? '',
      areaPath: areaGenerator(srv.filteredPoints) ?? '',
      coordinates: srv.filteredPoints.map((pt) => ({
        point: pt,
        x: xScale(new Date(pt.timestamp)),
        y: yScale(pt.rttMs),
        p95Y: yScale(pt.p95RttMs),
      })),
    }))

    const slaY = yScale(slaMs)

    return {
      width,
      height,
      margin,
      innerWidth,
      innerHeight,
      yTicks,
      xTicks,
      renderedSeries,
      referencePoints,
      slaMs,
      slaY: slaY >= 0 && slaY <= innerHeight ? slaY : null,
    }
  }, [report, visibleSeries, showP95Envelope, showSlaThreshold])

  if (!report) {
    return null
  }

  const activeSliceIndex =
    hoveredHourIndex !== null &&
    chartGeometry &&
    hoveredHourIndex >= 0 &&
    hoveredHourIndex < chartGeometry.referencePoints.length
      ? hoveredHourIndex
      : chartGeometry
        ? chartGeometry.referencePoints.length - 1
        : 0

  const activeReferencePoint = chartGeometry?.referencePoints[activeSliceIndex] ?? null

  return (
    <section
      aria-label="Wykres D3 24-godzinnych trendów opóźnienia Ping RTT serwerów MCP"
      className="p-5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Historyczne Trendy Latencji Ping RTT Floty MCP (24-Hour D3 Ping Latency Trends)
            </h2>
            <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
              D3.js v7 Line &amp; P95 Envelope · 24h Rolling Window
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Wieloseryjny wykres liniowy D3 wizualizujący 24-godzinne trendy opóźnień ping (Heartbeat RTT oraz obwiednię P95) dla wszystkich zarejestrowanych serwerów MCP wraz z progiem SLA ({report.latencyAlertThresholdMs} ms).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Time Window Selector */}
          <div
            role="group"
            aria-label="Zakres czasu wykresu D3 Ping RTT"
            className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden text-xs font-mono"
          >
            {([24, 12, 6] as const).map((hrs) => (
              <button
                key={hrs}
                type="button"
                onClick={() => {
                  setWindowHours(hrs)
                  setHoveredHourIndex(null)
                }}
                className={`px-2.5 py-1 cursor-pointer ${
                  windowHours === hrs
                    ? 'bg-blue-600 text-white font-semibold'
                    : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {hrs}h
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowP95Envelope((prev) => !prev)}
            className={`px-2.5 py-1 text-xs font-mono rounded-md border cursor-pointer ${
              showP95Envelope
                ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-semibold'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            Obwiednia P95: {showP95Envelope ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => setShowSlaThreshold((prev) => !prev)}
            className={`px-2.5 py-1 text-xs font-mono rounded-md border cursor-pointer ${
              showSlaThreshold
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            Linia SLA ({report.latencyAlertThresholdMs} ms): {showSlaThreshold ? 'ON' : 'OFF'}
          </button>

          {onRefresh && (
            <button
              type="button"
              disabled={refreshing}
              onClick={onRefresh}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Odśwież 24h
            </button>
          )}
        </div>
      </div>

      {/* 24h Fleet Ping Latency Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs">
        <div className="space-y-0.5">
          <span className="text-[11px] text-slate-500">Średni Ping RTT Floty (24h)</span>
          <div className="font-mono font-bold text-base text-blue-600 dark:text-blue-400">
            {report.fleet24hSummary.fleetAvg24hRttMs} ms
          </div>
          <div className="text-[10px] font-mono text-slate-500">
            Okno: ostatnie {report.windowHours} godziny ({report.fleet24hSummary.totalSamplesAcrossFleet} próbek)
          </div>
        </div>

        <div className="space-y-0.5">
          <span className="text-[11px] text-slate-500">95. Percentyl Floty P95 (24h)</span>
          <div className="font-mono font-bold text-base text-indigo-600 dark:text-indigo-400">
            {report.fleet24hSummary.fleetP9524hRttMs} ms
          </div>
          <div className="text-[10px] font-mono text-slate-500">
            Próg ostrzegawczy SLA: {report.latencyAlertThresholdMs} ms
          </div>
        </div>

        <div className="space-y-0.5">
          <span className="text-[11px] text-slate-500">Szczytowe Opóźnienie Peak (24h)</span>
          <div
            className={`font-mono font-bold text-base ${
              report.fleet24hSummary.fleetPeak24hRttMs > report.latencyAlertThresholdMs
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {report.fleet24hSummary.fleetPeak24hRttMs} ms
          </div>
          <div className="text-[10px] font-mono text-slate-500">
            Dostępność 24h floty: {report.fleet24hSummary.fleetAvailability24hPct}%
          </div>
        </div>

        <div className="space-y-0.5">
          <span className="text-[11px] text-slate-500">Monitorowane Serwery MCP</span>
          <div className="font-mono font-bold text-base text-slate-900 dark:text-slate-100">
            {visibleSeries.length} / {report.series.length} serwerów
          </div>
          <div className="text-[10px] font-mono text-slate-500">
            Aktualizacja: {formatTimestamp(report.generatedAt)}
          </div>
        </div>
      </div>

      {/* Server Series Filter Chips */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onSelectServer('all')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-md border cursor-pointer ${
            selectedServerId === 'all'
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-900 dark:border-slate-100 font-semibold'
              : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
          }`}
        >
          <Server className="w-3 h-3" />
          Wszystkie serwery ({report.series.length})
        </button>

        {report.series.map((srv: McpFleetServerPingLatency24hSeries, idx: number) => {
          const palette = SERVER_LINE_PALETTE[idx % SERVER_LINE_PALETTE.length]
          const isSelected = selectedServerId === srv.serverId
          return (
            <button
              key={srv.serverId}
              type="button"
              onClick={() =>
                onSelectServer(selectedServerId === srv.serverId ? 'all' : srv.serverId)
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-md border cursor-pointer transition-colors ${
                isSelected
                  ? `${palette.badgeBg} ${palette.badgeText} font-bold ring-1 ring-current`
                  : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${palette.dotClass}`} />
              <span>{srv.serverName}</span>
              <span className="text-[10px] opacity-80">({srv.avg24hRttMs} ms śr.)</span>
            </button>
          )
        })}
      </div>

      {/* D3 SVG Line Chart */}
      {chartGeometry && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-9 p-3 rounded-lg bg-slate-50/70 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <svg
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              role="img"
              aria-label="Wykres liniowy D3 trendów opóźnienia Ping RTT serwerów MCP z ostatnich 24 godzin"
              className="w-full h-auto select-none overflow-visible"
            >
              <g transform={`translate(${chartGeometry.margin.left}, ${chartGeometry.margin.top})`}>
                {/* Horizontal Y Grid Lines & Labels */}
                {chartGeometry.yTicks.map((tick) => (
                  <g key={tick.value} transform={`translate(0, ${tick.y})`}>
                    <line
                      x1={0}
                      x2={chartGeometry.innerWidth}
                      y1={0}
                      y2={0}
                      stroke="currentColor"
                      strokeDasharray="3 3"
                      className="text-slate-200 dark:text-slate-800"
                    />
                    <text
                      x={-10}
                      y={4}
                      textAnchor="end"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                    >
                      {tick.value} ms
                    </text>
                  </g>
                ))}

                {/* X Axis Ticks & Hour Labels */}
                {chartGeometry.xTicks.map((tick) => (
                  <g
                    key={`${tick.hoursAgo}-${tick.label}`}
                    transform={`translate(${tick.x}, ${chartGeometry.innerHeight})`}
                  >
                    <line
                      x1={0}
                      x2={0}
                      y1={0}
                      y2={5}
                      stroke="currentColor"
                      className="text-slate-300 dark:text-slate-700"
                    />
                    <text
                      x={0}
                      y={18}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                    >
                      {tick.label} ({tick.hoursAgo === 0 ? 'teraz' : `-${tick.hoursAgo}h`})
                    </text>
                  </g>
                ))}

                {/* SLA Threshold Line */}
                {showSlaThreshold && chartGeometry.slaY !== null && (
                  <g transform={`translate(0, ${chartGeometry.slaY})`}>
                    <line
                      x1={0}
                      x2={chartGeometry.innerWidth}
                      y1={0}
                      y2={0}
                      stroke="#f59e0b"
                      strokeWidth={1.5}
                      strokeDasharray="6 4"
                    />
                    <text
                      x={chartGeometry.innerWidth - 6}
                      y={-6}
                      textAnchor="end"
                      className="fill-amber-500 text-[10px] font-mono font-semibold"
                    >
                      Próg SLA RTT: {chartGeometry.slaMs} ms
                    </text>
                  </g>
                )}

                {/* Area fill when a single server is selected */}
                {chartGeometry.renderedSeries.map((srv) =>
                  chartGeometry.renderedSeries.length === 1 || selectedServerId === srv.serverId ? (
                    <path
                      key={`area-${srv.serverId}`}
                      d={srv.areaPath}
                      fill={srv.palette.fill}
                      className="mcp-sparkline-area-transition"
                    />
                  ) : null,
                )}

                {/* Optional P95 Envelope Dashed Lines */}
                {showP95Envelope &&
                  chartGeometry.renderedSeries.map((srv) => (
                    <path
                      key={`p95-${srv.serverId}`}
                      d={srv.p95Path}
                      fill="none"
                      stroke={srv.palette.stroke}
                      strokeWidth={1.25}
                      strokeDasharray="4 4"
                      strokeOpacity={0.55}
                      className="mcp-sparkline-path-transition"
                    />
                  ))}

                {/* Main D3 Monotone Line Paths */}
                {chartGeometry.renderedSeries.map((srv) => (
                  <path
                    key={`line-${srv.serverId}`}
                    d={srv.linePath}
                    fill="none"
                    stroke={srv.palette.stroke}
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="mcp-sparkline-path-transition"
                  />
                ))}

                {/* Active Hover Vertical Crosshair Line */}
                {chartGeometry.renderedSeries[0]?.coordinates[activeSliceIndex] && (
                  <line
                    x1={chartGeometry.renderedSeries[0].coordinates[activeSliceIndex].x}
                    x2={chartGeometry.renderedSeries[0].coordinates[activeSliceIndex].x}
                    y1={0}
                    y2={chartGeometry.innerHeight}
                    stroke="currentColor"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                    className="text-indigo-500/70"
                  />
                )}

                {/* Data Point Nodes per Server with Subtle Live Pulse Rings on hoursAgo === 0 */}
                {chartGeometry.renderedSeries.map((srv) =>
                  srv.coordinates.map((coord, idx) => {
                    const isHovered = idx === activeSliceIndex
                    const isLiveHead = coord.point.hoursAgo === 0
                    const isAlertPoint =
                      coord.point.status === 'high_latency' ||
                      coord.point.status === 'disconnected'
                    const pointColor =
                      coord.point.status === 'disconnected'
                        ? '#ef4444'
                        : coord.point.status === 'high_latency'
                          ? '#f59e0b'
                          : srv.palette.stroke
                    return (
                      <g key={`${srv.serverId}-${coord.point.hoursAgo}`}>
                        {(isLiveHead || isAlertPoint) && (
                          <>
                            <circle
                              cx={coord.x}
                              cy={coord.y}
                              r={isLiveHead ? 6 : 5}
                              fill="none"
                              stroke={pointColor}
                              strokeWidth={1.4}
                              className="mcp-ping-pulse-ring"
                            />
                            {isLiveHead && (
                              <circle
                                cx={coord.x}
                                cy={coord.y}
                                r={6}
                                fill="none"
                                stroke={pointColor}
                                strokeWidth={1.1}
                                className="mcp-ping-pulse-ring-delayed"
                              />
                            )}
                          </>
                        )}
                        <circle
                          cx={coord.x}
                          cy={coord.y}
                          r={isHovered ? 5.5 : isLiveHead || isAlertPoint ? 4.2 : 2.8}
                          fill={pointColor}
                          stroke="#0f172a"
                          strokeWidth={isHovered || isLiveHead ? 2 : 1}
                          className={`mcp-sparkline-point-transition cursor-pointer ${
                            isLiveHead ? 'mcp-ping-beacon-core' : ''
                          }`}
                          onMouseEnter={() => setHoveredHourIndex(idx)}
                        />
                      </g>
                    )
                  }),
                )}

                {/* Interactive Slice Hit Columns for Smooth Hover Inspection */}
                {chartGeometry.referencePoints.map((pt, idx) => {
                  const xCoord =
                    chartGeometry.renderedSeries[0]?.coordinates[idx]?.x ?? 0
                  const colWidth =
                    chartGeometry.innerWidth /
                    Math.max(1, chartGeometry.referencePoints.length)
                  return (
                    <rect
                      key={`hit-${pt.hoursAgo}`}
                      x={Math.max(0, xCoord - colWidth / 2)}
                      y={0}
                      width={colWidth}
                      height={chartGeometry.innerHeight}
                      fill="transparent"
                      className="cursor-crosshair"
                      onMouseEnter={() => setHoveredHourIndex(idx)}
                    />
                  )
                })}
              </g>
            </svg>
          </div>

          {/* Right column: Interactive Time-Slice Tooltip Inspector & 24h Per-Server Metrics */}
          <div className="lg:col-span-3 space-y-3">
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <Clock className="w-3.5 h-3.5 text-indigo-500" />
                  <span>
                    Punkt Czasowy:{' '}
                    {activeReferencePoint
                      ? `${activeReferencePoint.hourLabel} (${
                          activeReferencePoint.hoursAgo === 0
                            ? 'teraz'
                            : `-${activeReferencePoint.hoursAgo}h`
                        })`
                      : 'Teraz'}
                  </span>
                </div>
                {hoveredHourIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setHoveredHourIndex(null)}
                    className="text-[10px] font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {chartGeometry.renderedSeries.map((srv) => {
                  const slice = srv.coordinates[activeSliceIndex]?.point
                  if (!slice) return null
                  return (
                    <div
                      key={`inspector-${srv.serverId}`}
                      className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1 font-mono"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${srv.palette.dotClass}`} />
                          <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate">
                            {srv.serverName}
                          </span>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 text-[9px] rounded uppercase font-bold ${
                            slice.status === 'connected'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : slice.status === 'high_latency'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-red-500/15 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {slice.status}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                        <span>
                          RTT: <strong className="text-slate-900 dark:text-slate-100">{slice.rttMs} ms</strong>
                        </span>
                        <span>P95: {slice.p95RttMs} ms</span>
                        <span>Jitter: ±{slice.jitterMs} ms</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* 24h Per-Server Aggregate Trend Cards */}
            <div className="space-y-2">
              {visibleSeries.map((srv) => (
                <div
                  key={`summary-${srv.serverId}`}
                  className="p-2.5 rounded-lg bg-slate-50/70 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-[11px] font-mono space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                      {srv.serverName}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px]">
                      {srv.trendDirection === 'improving' ? (
                        <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                          <TrendingDown className="w-3 h-3" />
                          improving
                        </span>
                      ) : srv.trendDirection === 'degrading' ? (
                        <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                          <TrendingUp className="w-3 h-3" />
                          degrading
                        </span>
                      ) : (
                        <span className="text-slate-500">stable</span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                    <span>Min/Śr/Max: {srv.min24hRttMs}/{srv.avg24hRttMs}/{srv.max24hRttMs} ms</span>
                    <span>SLA 24h: {srv.availability24hPct}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
