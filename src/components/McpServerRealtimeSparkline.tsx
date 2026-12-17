import * as d3 from 'd3'
import { Activity, ArrowRight, Pin, Sparkles, TrendingDown, TrendingUp } from 'lucide-react'
import { type MouseEvent, useEffect, useMemo, useRef, useState } from 'react'

import { formatTimestamp } from '../lib/api'
import type { McpFleetHeartbeatSample } from '../types'

export type McpPingPulseAnimationMode = 'adaptive' | 'all' | 'off'
export type McpSparklineRenderStyle = 'hybrid_curve_bars' | 'curve_only'
export type McpSparklineTrendDirection = 'improving' | 'stable' | 'degrading' | 'outage'
export type McpSparklineStateTransitionMode =
  | 'morph_with_echo'
  | 'fluid_d3_morph'
  | 'instant'

export interface McpD3LatencyTrendAnalysis {
  direction: McpSparklineTrendDirection
  slopeMsPerSample: number
  recentDeltaMs: number
  recentDeltaPct: number
  p50RttMs: number
  p95RttMs: number
  stdDevJitterMs: number
  minRttMs: number
  maxRttMs: number
  regressionStartRttMs: number
  regressionEndRttMs: number
  summaryLabel: string
}

export interface LiveSparklineStateTransitionEvent {
  transitionKey: number
  fromState: 'connected' | 'high_latency' | 'disconnected'
  toState: 'connected' | 'high_latency' | 'disconnected'
  fromRttMs: number | null
  toRttMs: number | null
  isConnectionStateShift: boolean
  triggeredAt: string
}

export function computeD3LatencyTrendMetrics(
  samples: McpFleetHeartbeatSample[],
  avgRttMs: number,
  connectionState: 'connected' | 'high_latency' | 'disconnected',
): McpD3LatencyTrendAnalysis {
  const validRtts = samples
    .filter((s) => s.status !== 'disconnected' && typeof s.rttMs === 'number' && s.rttMs > 0)
    .map((s) => s.rttMs as number)

  const series =
    validRtts.length >= 2
      ? validRtts
      : [Math.max(4, avgRttMs || 14), Math.max(4, avgRttMs || 14)]
  const sorted = [...series].sort((a, b) => a - b)

  const p50RttMs = Math.round(d3.quantileSorted(sorted, 0.5) ?? avgRttMs ?? 14)
  const p95RttMs = Math.round(d3.quantileSorted(sorted, 0.95) ?? p50RttMs)
  const stdDevJitterMs = Number((d3.deviation(series) ?? 0).toFixed(1))
  const minRttMs = d3.min(sorted) ?? p50RttMs
  const maxRttMs = d3.max(sorted) ?? p95RttMs

  const n = series.length
  const meanX = (n - 1) / 2
  const meanY = d3.mean(series) ?? avgRttMs ?? 14
  let num = 0
  let den = 0
  for (let i = 0; i < n; i++) {
    const dx = i - meanX
    num += dx * (series[i] - meanY)
    den += dx * dx
  }
  const rawSlope = den > 0 ? num / den : 0
  const slopeMsPerSample = Number(rawSlope.toFixed(2))
  const intercept = meanY - rawSlope * meanX
  const regressionStartRttMs = Math.max(2, Math.round(intercept))
  const regressionEndRttMs = Math.max(2, Math.round(intercept + rawSlope * (n - 1)))

  const firstHalf = series.slice(0, Math.max(1, Math.floor(n / 2)))
  const secondHalf = series.slice(Math.max(1, Math.floor(n / 2)))
  const firstAvg = d3.mean(firstHalf) ?? meanY
  const secondAvg = d3.mean(secondHalf) ?? meanY
  const recentDeltaMs = Math.round(secondAvg - firstAvg)
  const recentDeltaPct =
    firstAvg > 0 ? Number((((secondAvg - firstAvg) / firstAvg) * 100).toFixed(1)) : 0

  let direction: McpSparklineTrendDirection = 'stable'
  if (connectionState === 'disconnected') {
    direction = 'outage'
  } else if (
    connectionState === 'high_latency' ||
    slopeMsPerSample >= 1.1 ||
    recentDeltaPct >= 14
  ) {
    direction = 'degrading'
  } else if (slopeMsPerSample <= -0.9 || recentDeltaPct <= -10) {
    direction = 'improving'
  }

  const summaryLabel =
    direction === 'outage'
      ? 'OUTAGE · Utrata pulsu'
      : direction === 'degrading'
        ? `DEGRADING ↑ (${slopeMsPerSample >= 0 ? `+${slopeMsPerSample}` : slopeMsPerSample} ms/cykl)`
        : direction === 'improving'
          ? `IMPROVING ↓ (${slopeMsPerSample} ms/cykl)`
          : `STABLE → (${slopeMsPerSample >= 0 ? `+${slopeMsPerSample}` : slopeMsPerSample} ms/cykl)`

  return {
    direction,
    slopeMsPerSample,
    recentDeltaMs,
    recentDeltaPct,
    p50RttMs,
    p95RttMs,
    stdDevJitterMs,
    minRttMs,
    maxRttMs,
    regressionStartRttMs,
    regressionEndRttMs,
    summaryLabel,
  }
}

interface McpServerRealtimeSparklineProps {
  serverId: string
  samples: McpFleetHeartbeatSample[]
  avgRttMs: number
  slaThresholdMs: number
  connectionState: 'connected' | 'high_latency' | 'disconnected'
  pulseMode?: McpPingPulseAnimationMode
  renderStyle?: McpSparklineRenderStyle
  transitionMode?: McpSparklineStateTransitionMode
  compact?: boolean
  syncedHoverIndex?: number | null
  onHoverIndexChange?: (sampleIndex: number | null) => void
}

interface NormalizedSparkSample {
  sampleId: string
  index: number
  polledAt: string
  rttMs: number
  rawRttMs: number | null
  status: 'connected' | 'high_latency' | 'disconnected'
}

export function McpServerRealtimeSparkline({
  serverId,
  samples,
  avgRttMs,
  slaThresholdMs,
  connectionState,
  pulseMode = 'adaptive',
  renderStyle = 'hybrid_curve_bars',
  transitionMode = 'morph_with_echo',
  compact = false,
  syncedHoverIndex = null,
  onHoverIndexChange,
}: McpServerRealtimeSparklineProps) {
  const [localHoveredIndex, setLocalHoveredIndex] = useState<number | null>(null)
  const [pinnedIndex, setPinnedIndex] = useState<number | null>(null)
  const [showTrendOverlay, setShowTrendOverlay] = useState<boolean>(true)
  const [sampleWindowSize, setSampleWindowSize] = useState<'all' | '10' | '6'>('all')
  const svgRef = useRef<SVGSVGElement | null>(null)

  const windowedSamples = useMemo(() => {
    if (sampleWindowSize === '6') return samples.slice(-6)
    if (sampleWindowSize === '10') return samples.slice(-10)
    return samples
  }, [samples, sampleWindowSize])

  const trendMetrics = useMemo(
    () => computeD3LatencyTrendMetrics(windowedSamples, avgRttMs, connectionState),
    [windowedSamples, avgRttMs, connectionState],
  )

  const targetPalette = useMemo(() => {
    if (connectionState === 'disconnected') {
      return {
        stroke: '#ef4444',
        areaFill: 'rgba(239, 68, 68, 0.16)',
        pulseStroke: '#ef4444',
        trendStroke: '#f87171',
        badgeClass: 'text-red-600 dark:text-red-400',
        shellShiftClass: 'mcp-sparkline-state-shift-critical',
      }
    }
    if (connectionState === 'high_latency' || trendMetrics.direction === 'degrading') {
      return {
        stroke: '#f59e0b',
        areaFill: 'rgba(245, 158, 11, 0.16)',
        pulseStroke: '#f59e0b',
        trendStroke: '#fbbf24',
        badgeClass: 'text-amber-600 dark:text-amber-400',
        shellShiftClass: 'mcp-sparkline-state-shift-warning',
      }
    }
    return {
      stroke: '#10b981',
      areaFill: 'rgba(16, 185, 129, 0.15)',
      pulseStroke: '#10b981',
      trendStroke: '#38bdf8',
      badgeClass: 'text-emerald-600 dark:text-emerald-400',
      shellShiftClass: 'mcp-sparkline-state-shift-connected',
    }
  }, [connectionState, trendMetrics.direction])

  const fallbackCeiling = useMemo(
    () => Math.max(slaThresholdMs, avgRttMs * 1.4, 80),
    [slaThresholdMs, avgRttMs],
  )

  const targetNormalizedSamples = useMemo<NormalizedSparkSample[]>(() => {
    if (windowedSamples.length > 0) {
      return windowedSamples.map((s, idx) => ({
        sampleId: s.sampleId || `${serverId}-sample-${idx}`,
        index: idx,
        polledAt: s.polledAt,
        rawRttMs: s.rttMs,
        rttMs:
          s.status === 'disconnected' || s.rttMs === null
            ? fallbackCeiling
            : Math.max(2, s.rttMs),
        status: s.status,
      }))
    }
    return [
      {
        sampleId: `${serverId}-fallback-0`,
        index: 0,
        polledAt: new Date(Date.now() - 10_000).toISOString(),
        rawRttMs: avgRttMs || 14,
        rttMs: Math.max(4, avgRttMs || 14),
        status: connectionState,
      },
      {
        sampleId: `${serverId}-fallback-1`,
        index: 1,
        polledAt: new Date().toISOString(),
        rawRttMs: avgRttMs || 14,
        rttMs: Math.max(4, avgRttMs || 14),
        status: connectionState,
      },
    ]
  }, [windowedSamples, serverId, fallbackCeiling, avgRttMs, connectionState])

  // Real-time D3 interpolation state for smooth curve, bar & color morphing across state transitions
  const [morphedRtts, setMorphedRtts] = useState<number[]>(() =>
    targetNormalizedSamples.map((s) => s.rttMs),
  )
  const [morphedStrokeColor, setMorphedStrokeColor] = useState<string>(targetPalette.stroke)
  const [ghostEchoLinePath, setGhostEchoLinePath] = useState<string>('')
  const [isMorphingActive, setIsMorphingActive] = useState<boolean>(false)
  const [lastTransitionEvent, setLastTransitionEvent] =
    useState<LiveSparklineStateTransitionEvent | null>(null)

  const prevRttsRef = useRef<number[]>(targetNormalizedSamples.map((s) => s.rttMs))
  const prevStrokeRef = useRef<string>(targetPalette.stroke)
  const prevStateRef = useRef<'connected' | 'high_latency' | 'disconnected'>(connectionState)
  const prevLatestRawRttRef = useRef<number | null>(
    targetNormalizedSamples[targetNormalizedSamples.length - 1]?.rawRttMs ?? null,
  )
  const prevRenderedLinePathRef = useRef<string>('')
  const transitionKeyCounterRef = useRef<number>(0)

  const samplesSignature = useMemo(
    () =>
      `${connectionState}|${transitionMode}|${targetNormalizedSamples
        .map((s) => `${s.sampleId}:${s.rttMs}:${s.status}`)
        .join(',')}`,
    [connectionState, transitionMode, targetNormalizedSamples],
  )

  useEffect(() => {
    const targetRtts = targetNormalizedSamples.map((s) => s.rttMs)
    const fromRtts = prevRttsRef.current
    const fromStroke = prevStrokeRef.current
    const toStroke = targetPalette.stroke
    const fromState = prevStateRef.current
    const toState = connectionState
    const fromLatestRtt = prevLatestRawRttRef.current
    const toLatestRtt =
      targetNormalizedSamples[targetNormalizedSamples.length - 1]?.rawRttMs ?? null

    const hasValueDiff =
      fromRtts.length !== targetRtts.length ||
      targetRtts.some((val, idx) => Math.abs((fromRtts[idx] ?? val) - val) > 0.25) ||
      fromState !== toState

    if (!hasValueDiff) {
      return
    }

    transitionKeyCounterRef.current += 1
    setLastTransitionEvent({
      transitionKey: transitionKeyCounterRef.current,
      fromState,
      toState,
      fromRttMs: fromLatestRtt,
      toRttMs: toLatestRtt,
      isConnectionStateShift: fromState !== toState,
      triggeredAt: new Date().toISOString(),
    })

    if (prevRenderedLinePathRef.current && transitionMode === 'morph_with_echo') {
      setGhostEchoLinePath(prevRenderedLinePathRef.current)
    } else {
      setGhostEchoLinePath('')
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (transitionMode === 'instant' || prefersReducedMotion) {
      prevRttsRef.current = targetRtts
      prevStrokeRef.current = toStroke
      prevStateRef.current = toState
      prevLatestRawRttRef.current = toLatestRtt
      setMorphedRtts(targetRtts)
      setMorphedStrokeColor(toStroke)
      setIsMorphingActive(false)
      return
    }

    // Align previous array length with target array length for smooth D3 interpolation
    const alignedFromRtts = targetRtts.map((targetVal, idx) => {
      if (fromRtts.length === targetRtts.length) {
        return fromRtts[idx] ?? targetVal
      }
      // If a new sample shifted the window left, map from index + 1 or nearest
      const mappedIdx = Math.min(fromRtts.length - 1, Math.max(0, idx))
      return fromRtts[mappedIdx] ?? targetVal
    })

    const rttInterpolators = targetRtts.map((targetVal, idx) =>
      d3.interpolateNumber(alignedFromRtts[idx] ?? targetVal, targetVal),
    )
    const colorInterpolator = d3.interpolateRgb(fromStroke, toStroke)

    const durationMs = fromState !== toState ? 520 : 420
    const startTime = performance.now()
    let rafId = 0
    setIsMorphingActive(true)

    const stepFrame = (now: number) => {
      const rawProgress = Math.min(1, Math.max(0, (now - startTime) / durationMs))
      const easedProgress = d3.easeCubicOut(rawProgress)

      const frameRtts = rttInterpolators.map((interp) => Number(interp(easedProgress).toFixed(2)))
      const frameColor = colorInterpolator(easedProgress)

      setMorphedRtts(frameRtts)
      setMorphedStrokeColor(frameColor)

      if (rawProgress < 1) {
        rafId = window.requestAnimationFrame(stepFrame)
      } else {
        prevRttsRef.current = targetRtts
        prevStrokeRef.current = toStroke
        prevStateRef.current = toState
        prevLatestRawRttRef.current = toLatestRtt
        setIsMorphingActive(false)
      }
    }

    rafId = window.requestAnimationFrame(stepFrame)

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId)
      }
    }
  }, [samplesSignature, targetNormalizedSamples, targetPalette.stroke, connectionState, transitionMode])

  const geometry = useMemo(() => {
    const width = compact ? 236 : 468
    const height = compact ? 42 : 76
    const padX = compact ? 8 : 14
    const padY = compact ? 6 : 11
    const innerWidth = width - padX * 2
    const innerHeight = height - padY * 2

    const activeSamples: NormalizedSparkSample[] = targetNormalizedSamples.map((s, idx) => ({
      ...s,
      rttMs: morphedRtts[idx] ?? s.rttMs,
    }))

    const maxRtt = Math.max(
      30,
      d3.max(activeSamples, (d) => d.rttMs) ?? 50,
      d3.max(targetNormalizedSamples, (d) => d.rttMs) ?? 50,
      trendMetrics.p95RttMs * 1.15,
      compact
        ? 45
        : Math.min(
            slaThresholdMs * 1.05,
            (d3.max(targetNormalizedSamples, (d) => d.rttMs) ?? 50) * 1.35,
          ),
    )

    const xScale = d3
      .scaleLinear()
      .domain([0, Math.max(1, activeSamples.length - 1)])
      .range([padX, padX + innerWidth])

    const yScale = d3
      .scaleLinear()
      .domain([0, maxRtt])
      .range([padY + innerHeight, padY])

    const lineGen = d3
      .line<NormalizedSparkSample>()
      .x((d) => xScale(d.index))
      .y((d) => yScale(d.rttMs))
      .curve(d3.curveMonotoneX)

    const areaGen = d3
      .area<NormalizedSparkSample>()
      .x((d) => xScale(d.index))
      .y0(padY + innerHeight)
      .y1((d) => yScale(d.rttMs))
      .curve(d3.curveMonotoneX)

    const linePath = lineGen(activeSamples) ?? ''
    const areaPath = areaGen(activeSamples) ?? ''

    const trendLineGen = d3
      .line<{ x: number; y: number }>()
      .x((d) => xScale(d.x))
      .y((d) => yScale(Math.min(maxRtt, Math.max(2, d.y))))

    const trendLinePath =
      trendLineGen([
        { x: 0, y: trendMetrics.regressionStartRttMs },
        { x: Math.max(1, activeSamples.length - 1), y: trendMetrics.regressionEndRttMs },
      ]) ?? ''

    const p50Y = yScale(Math.min(maxRtt, Math.max(2, trendMetrics.p50RttMs)))
    const p95Y = yScale(Math.min(maxRtt, Math.max(2, trendMetrics.p95RttMs)))

    const barSlotWidth = innerWidth / Math.max(1, activeSamples.length)
    const barWidth = Math.max(3, Math.min(compact ? 6 : 11, barSlotWidth * 0.62))

    const points = activeSamples.map((d) => {
      const cx = xScale(d.index)
      const cy = yScale(d.rttMs)
      const barHeight = Math.max(3, padY + innerHeight - cy)
      return {
        ...d,
        cx,
        cy,
        barX: cx - barWidth / 2,
        barY: cy,
        barWidth,
        barHeight,
      }
    })

    const avgY = yScale(Math.max(2, avgRttMs))
    const slaY = yScale(slaThresholdMs)

    return {
      width,
      height,
      padX,
      padY,
      innerWidth,
      innerHeight,
      linePath,
      areaPath,
      trendLinePath,
      p50Y,
      p95Y,
      points,
      avgY: avgY >= padY && avgY <= padY + innerHeight ? avgY : null,
      slaY: slaY >= padY && slaY <= padY + innerHeight ? slaY : null,
    }
  }, [
    targetNormalizedSamples,
    morphedRtts,
    avgRttMs,
    slaThresholdMs,
    compact,
    trendMetrics,
  ])

  useEffect(() => {
    if (geometry.linePath) {
      prevRenderedLinePathRef.current = geometry.linePath
    }
  }, [geometry.linePath])

  const effectiveHoveredIndex =
    localHoveredIndex !== null
      ? localHoveredIndex
      : syncedHoverIndex !== null &&
          syncedHoverIndex >= 0 &&
          syncedHoverIndex < geometry.points.length
        ? syncedHoverIndex
        : null

  const latestPoint = geometry.points[geometry.points.length - 1] ?? null
  const activePoint =
    effectiveHoveredIndex !== null && geometry.points[effectiveHoveredIndex]
      ? geometry.points[effectiveHoveredIndex]
      : latestPoint

  const pinnedPoint =
    pinnedIndex !== null && geometry.points[pinnedIndex] ? geometry.points[pinnedIndex] : null

  const shouldPulseHead =
    pulseMode === 'all' ||
    (pulseMode === 'adaptive' &&
      (connectionState === 'connected' ||
        connectionState === 'high_latency' ||
        connectionState === 'disconnected'))

  const rttDeltaFromAvg =
    activePoint && activePoint.rawRttMs !== null ? activePoint.rawRttMs - avgRttMs : null

  const rttDeltaFromPinned =
    activePoint &&
    pinnedPoint &&
    activePoint.rawRttMs !== null &&
    pinnedPoint.rawRttMs !== null &&
    activePoint.index !== pinnedPoint.index
      ? activePoint.rawRttMs - pinnedPoint.rawRttMs
      : null

  function handlePointerScrub(e: MouseEvent<SVGSVGElement>) {
    const svgEl = svgRef.current
    if (!svgEl || geometry.points.length === 0) return
    const rect = svgEl.getBoundingClientRect()
    if (rect.width <= 0) return
    const relX = ((e.clientX - rect.left) / rect.width) * geometry.width
    const clampedX = Math.max(
      geometry.padX,
      Math.min(geometry.padX + geometry.innerWidth, relX),
    )
    const ratio =
      geometry.innerWidth > 0 ? (clampedX - geometry.padX) / geometry.innerWidth : 0
    const nearestIdx = Math.round(ratio * Math.max(0, geometry.points.length - 1))
    setLocalHoveredIndex(nearestIdx)
    onHoverIndexChange?.(nearestIdx)
  }

  function handleClearHover() {
    setLocalHoveredIndex(null)
    onHoverIndexChange?.(null)
  }

  function handleTogglePin(index: number) {
    setPinnedIndex((prev) => (prev === index ? null : index))
  }

  return (
    <div className="space-y-1.5">
      {/* Top Interactive D3 Trend & Real-Time State Transition Header */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono text-slate-500">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1">
            <span
              className={`w-2 h-2 rounded-full ${
                connectionState === 'disconnected'
                  ? 'bg-red-500'
                  : connectionState === 'high_latency'
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              } ${shouldPulseHead ? 'mcp-ping-beacon-core' : ''}`}
            />
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {compact ? 'D3 Trend' : `D3 Interactive Sparkline (${geometry.points.length} próbek)`}
            </span>
          </span>

          {/* Instant D3 Latency Trend Direction Pill */}
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-semibold border ${
              trendMetrics.direction === 'outage'
                ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                : trendMetrics.direction === 'degrading'
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  : trendMetrics.direction === 'improving'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
            }`}
            title="Nachylenie regresji liniowej D3 (ms/cykl) oraz kierunek trendu latencji"
          >
            {trendMetrics.direction === 'degrading' ? (
              <TrendingUp className="w-2.5 h-2.5" />
            ) : trendMetrics.direction === 'improving' ? (
              <TrendingDown className="w-2.5 h-2.5" />
            ) : (
              <Activity className="w-2.5 h-2.5" />
            )}
            <span>
              {compact
                ? `${trendMetrics.slopeMsPerSample >= 0 ? `+${trendMetrics.slopeMsPerSample}` : trendMetrics.slopeMsPerSample}ms/c`
                : trendMetrics.summaryLabel}
            </span>
          </span>

          {/* Real-Time State Transition Indicator Pill */}
          {lastTransitionEvent && (
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border tabular-nums ${
                lastTransitionEvent.isConnectionStateShift
                  ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-semibold'
                  : isMorphingActive
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-semibold'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
              title="Ostatnie płynne przejście stanu D3 w czasie rzeczywistym"
            >
              <Sparkles className="w-2.5 h-2.5 shrink-0" />
              {lastTransitionEvent.isConnectionStateShift ? (
                <span className="inline-flex items-center gap-0.5">
                  <span>{lastTransitionEvent.fromState.toUpperCase()}</span>
                  <ArrowRight className="w-2.5 h-2.5" />
                  <span>{lastTransitionEvent.toState.toUpperCase()}</span>
                </span>
              ) : (
                <span>
                  {lastTransitionEvent.fromRttMs !== null
                    ? `${lastTransitionEvent.fromRttMs}ms`
                    : 'ERR'}
                  {' → '}
                  {lastTransitionEvent.toRttMs !== null
                    ? `${lastTransitionEvent.toRttMs}ms`
                    : 'ERR'}
                </span>
              )}
            </span>
          )}

          {!compact && (
            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
              P50: {trendMetrics.p50RttMs}ms · P95: {trendMetrics.p95RttMs}ms · σ: ±
              {trendMetrics.stdDevJitterMs}ms
            </span>
          )}
        </div>

        {/* Interactive Controls & Live Scrubbed Sample Readout */}
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          {!compact && (
            <>
              <button
                type="button"
                onClick={() => setShowTrendOverlay((v) => !v)}
                className={`px-1.5 py-0.5 rounded border text-[9px] cursor-pointer ${
                  showTrendOverlay
                    ? 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300 font-semibold'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500'
                }`}
                title="Przełącz nakładkę regresji liniowej D3 oraz pasma zmienności P50-P95"
              >
                Regresja D3 + P95
              </button>

              <div
                className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-[9px]"
                role="group"
                aria-label="Zakres okna próbek Sparkline"
              >
                {(['all', '10', '6'] as const).map((win) => (
                  <button
                    key={win}
                    type="button"
                    onClick={() => {
                      setSampleWindowSize(win)
                      setPinnedIndex(null)
                    }}
                    className={`px-1.5 py-0.5 cursor-pointer ${
                      sampleWindowSize === win
                        ? 'bg-blue-600 text-white font-semibold'
                        : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {win === 'all' ? 'Full' : `${win}p`}
                  </button>
                ))}
              </div>
            </>
          )}

          {activePoint && (
            <div className="inline-flex items-center gap-1.5">
              <span className={`font-semibold ${targetPalette.badgeClass}`}>
                {activePoint.rawRttMs !== null ? `${activePoint.rawRttMs} ms` : 'DISCONNECTED'}
              </span>
              {rttDeltaFromPinned !== null ? (
                <span className="px-1 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold">
                  ΔPin: {rttDeltaFromPinned >= 0 ? `+${rttDeltaFromPinned}` : rttDeltaFromPinned} ms
                </span>
              ) : (
                rttDeltaFromAvg !== null && (
                  <span
                    className={
                      rttDeltaFromAvg > 10
                        ? 'text-amber-600 dark:text-amber-400'
                        : rttDeltaFromAvg < -5
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400'
                    }
                  >
                    ({rttDeltaFromAvg >= 0 ? `+${rttDeltaFromAvg}` : rttDeltaFromAvg} ms)
                  </span>
                )
              )}
              {!compact && (
                <span className="text-slate-400">
                  {effectiveHoveredIndex !== null
                    ? `#${activePoint.index + 1} · ${formatTimestamp(activePoint.polledAt)}`
                    : 'Live'}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Interactive D3 Sparkline SVG Canvas with Smooth Real-Time State Transitions */}
      <div
        className={`mcp-sparkline-state-shell ${
          isMorphingActive || lastTransitionEvent?.isConnectionStateShift
            ? targetPalette.shellShiftClass
            : ''
        } relative rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800 overflow-hidden ${
          compact ? 'px-1.5 py-0.5' : 'px-2 py-1'
        }`}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          role="img"
          aria-label={`Interaktywny wykres D3 sparkline trendu latencji dla serwera ${serverId}`}
          className="w-full h-auto select-none overflow-visible cursor-crosshair"
          onMouseMove={handlePointerScrub}
          onMouseLeave={handleClearHover}
          onClick={() => {
            if (effectiveHoveredIndex !== null) {
              handleTogglePin(effectiveHoveredIndex)
            }
          }}
        >
          {/* Real-Time State-Transition Traveling Scanline Wave */}
          {lastTransitionEvent && transitionMode !== 'instant' && (
            <rect
              key={`scan-${lastTransitionEvent.transitionKey}`}
              x={geometry.padX}
              y={geometry.padY}
              width={Math.max(18, geometry.innerWidth * 0.22)}
              height={geometry.innerHeight}
              fill={morphedStrokeColor}
              fillOpacity={0.14}
              rx={2}
              className="mcp-sparkline-state-scanline"
            />
          )}

          {/* D3 P50-P95 Volatility Quantile Envelope Band */}
          {showTrendOverlay &&
            geometry.p50Y >= geometry.p95Y &&
            geometry.p50Y - geometry.p95Y >= 1.5 && (
              <rect
                x={geometry.padX}
                y={geometry.p95Y}
                width={geometry.innerWidth}
                height={Math.max(2, geometry.p50Y - geometry.p95Y)}
                fill="#38bdf8"
                fillOpacity={compact ? 0.07 : 0.1}
                rx={2}
                className="pointer-events-none"
              />
            )}

          {/* Baseline Average Reference Line */}
          {geometry.avgY !== null && (
            <line
              x1={geometry.padX}
              x2={geometry.padX + geometry.innerWidth}
              y1={geometry.avgY}
              y2={geometry.avgY}
              stroke="currentColor"
              strokeWidth={1}
              strokeDasharray="2 3"
              className="text-slate-300 dark:text-slate-700 pointer-events-none"
            />
          )}

          {/* SLA Threshold Line when within sparkline domain */}
          {!compact && geometry.slaY !== null && (
            <line
              x1={geometry.padX}
              x2={geometry.padX + geometry.innerWidth}
              y1={geometry.slaY}
              y2={geometry.slaY}
              stroke="#f59e0b"
              strokeWidth={1}
              strokeDasharray="4 3"
              strokeOpacity={0.65}
              className="pointer-events-none"
            />
          )}

          {/* Optional Hybrid Animated Sparkbars */}
          {renderStyle === 'hybrid_curve_bars' &&
            geometry.points.map((pt) => {
              const isPointHovered = effectiveHoveredIndex === pt.index
              const isPointPinned = pinnedIndex === pt.index
              const barColor =
                pt.status === 'disconnected'
                  ? '#ef4444'
                  : pt.status === 'high_latency'
                    ? '#f59e0b'
                    : '#10b981'
              return (
                <rect
                  key={`bar-${pt.sampleId}`}
                  x={pt.barX}
                  y={pt.barY}
                  width={pt.barWidth}
                  height={pt.barHeight}
                  rx={1.5}
                  fill={isPointPinned ? '#6366f1' : barColor}
                  fillOpacity={
                    isPointPinned
                      ? 0.65
                      : isPointHovered
                        ? 0.52
                        : compact
                          ? 0.22
                          : 0.28
                  }
                  className="mcp-sparkline-bar-enter"
                >
                  <title>
                    {`Próbka #${pt.index + 1} · ${formatTimestamp(pt.polledAt)} · ${
                      pt.rawRttMs !== null ? `${pt.rawRttMs} ms` : 'DISCONNECTED'
                    } (${pt.status}) — kliknij, aby przypiąć punkt odniesienia`}
                  </title>
                </rect>
              )
            })}

          {/* Previous-Cycle Ghost Echo Path for Visual State Continuity */}
          {transitionMode === 'morph_with_echo' &&
            ghostEchoLinePath &&
            ghostEchoLinePath !== geometry.linePath && (
              <path
                key={`echo-${lastTransitionEvent?.transitionKey ?? 0}`}
                d={ghostEchoLinePath}
                fill="none"
                stroke={morphedStrokeColor}
                strokeWidth={compact ? 1.15 : 1.4}
                strokeLinecap="round"
                className="mcp-sparkline-ghost-echo"
              />
            )}

          {/* Smooth D3 Area Fill */}
          <path
            d={geometry.areaPath}
            fill={targetPalette.areaFill}
            className="mcp-sparkline-area-transition pointer-events-none"
          />

          {/* D3 Least-Squares Linear Regression Trendline */}
          {showTrendOverlay && geometry.trendLinePath && (
            <path
              d={geometry.trendLinePath}
              fill="none"
              stroke={targetPalette.trendStroke}
              strokeWidth={compact ? 1.1 : 1.35}
              strokeDasharray="3 3"
              strokeOpacity={0.82}
              className="mcp-sparkline-path-transition pointer-events-none"
            />
          )}

          {/* Smooth D3 Monotone Curve Line (Real-Time Interpolated) */}
          <path
            d={geometry.linePath}
            fill="none"
            stroke={morphedStrokeColor}
            strokeWidth={compact ? 1.75 : 2.15}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mcp-sparkline-path-transition pointer-events-none"
          />

          {/* Subtle Animated Signal Flow Overlay */}
          {shouldPulseHead && (
            <path
              d={geometry.linePath}
              fill="none"
              stroke={morphedStrokeColor}
              strokeWidth={compact ? 1.2 : 1.5}
              strokeOpacity={0.55}
              strokeLinecap="round"
              className="mcp-sparkline-live-flow pointer-events-none"
            />
          )}

          {/* Comparison Connector Line between Pinned Anchor Sample and Active Scrubbed Sample */}
          {pinnedPoint && activePoint && pinnedPoint.index !== activePoint.index && (
            <line
              x1={pinnedPoint.cx}
              y1={pinnedPoint.cy}
              x2={activePoint.cx}
              y2={activePoint.cy}
              stroke="#6366f1"
              strokeWidth={1.35}
              strokeDasharray="2 2"
              className="pointer-events-none"
            />
          )}

          {/* Interactive Crosshair Guide Lines on Scrub/Hover */}
          {effectiveHoveredIndex !== null && activePoint && (
            <g className="pointer-events-none">
              <line
                x1={activePoint.cx}
                x2={activePoint.cx}
                y1={geometry.padY}
                y2={geometry.padY + geometry.innerHeight}
                stroke="#38bdf8"
                strokeWidth={1}
                strokeDasharray="2 2"
                strokeOpacity={0.85}
                className="mcp-sparkline-crosshair-transition"
              />
              <line
                x1={geometry.padX}
                x2={geometry.padX + geometry.innerWidth}
                y1={activePoint.cy}
                y2={activePoint.cy}
                stroke="#38bdf8"
                strokeWidth={0.85}
                strokeDasharray="2 3"
                strokeOpacity={0.55}
                className="mcp-sparkline-crosshair-transition"
              />
            </g>
          )}

          {/* Sample Nodes along Sparkline */}
          {geometry.points.map((pt) => {
            const isLatest = pt.index === geometry.points.length - 1
            const isHovered = effectiveHoveredIndex === pt.index
            const isPinned = pinnedIndex === pt.index
            const pointFill = isPinned
              ? '#6366f1'
              : pt.status === 'disconnected'
                ? '#ef4444'
                : pt.status === 'high_latency'
                  ? '#f59e0b'
                  : morphedStrokeColor
            return (
              <g key={`pt-${pt.sampleId}`}>
                {/* Real-Time State-Transition Burst Ring on Latest Node */}
                {isLatest && lastTransitionEvent && transitionMode !== 'instant' && (
                  <circle
                    key={`burst-${lastTransitionEvent.transitionKey}`}
                    cx={pt.cx}
                    cy={pt.cy}
                    r={compact ? 4.5 : 6.2}
                    fill="none"
                    stroke={morphedStrokeColor}
                    strokeWidth={1.8}
                    className="mcp-sparkline-head-burst"
                  />
                )}
                {isLatest && shouldPulseHead && (
                  <>
                    <circle
                      cx={pt.cx}
                      cy={pt.cy}
                      r={compact ? 4.2 : 5.5}
                      fill="none"
                      stroke={targetPalette.pulseStroke}
                      strokeWidth={1.5}
                      className="mcp-ping-pulse-ring"
                    />
                    {!compact && (
                      <circle
                        cx={pt.cx}
                        cy={pt.cy}
                        r={5.5}
                        fill="none"
                        stroke={targetPalette.pulseStroke}
                        strokeWidth={1.2}
                        className="mcp-ping-pulse-ring-delayed"
                      />
                    )}
                  </>
                )}
                {isPinned && (
                  <circle
                    cx={pt.cx}
                    cy={pt.cy}
                    r={compact ? 5 : 6.2}
                    fill="none"
                    stroke="#6366f1"
                    strokeWidth={1.4}
                    strokeDasharray="2 2"
                  />
                )}
                <circle
                  cx={pt.cx}
                  cy={pt.cy}
                  r={
                    isPinned || isHovered
                      ? compact
                        ? 3.6
                        : 4.6
                      : isLatest
                        ? compact
                          ? 2.8
                          : 3.6
                        : compact
                          ? 1.6
                          : 2.2
                  }
                  fill={pointFill}
                  stroke="#0f172a"
                  strokeWidth={isLatest || isHovered || isPinned ? 1.2 : 0.7}
                  className={`mcp-sparkline-point-transition ${
                    isLatest && shouldPulseHead ? 'mcp-ping-beacon-core' : ''
                  }`}
                >
                  <title>
                    {`Próbka #${pt.index + 1} · ${formatTimestamp(pt.polledAt)} · ${
                      pt.rawRttMs !== null ? `${pt.rawRttMs} ms` : 'DISCONNECTED'
                    } (${pt.status})`}
                  </title>
                </circle>
              </g>
            )
          })}
        </svg>

        {/* Pinned Sample Comparison Footer Badge */}
        {!compact && pinnedPoint && (
          <div className="mt-1 pt-1 border-t border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
            <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-semibold">
              <Pin className="w-3 h-3" />
              <span>
                Kotwica #{pinnedPoint.index + 1}:{' '}
                {pinnedPoint.rawRttMs !== null ? `${pinnedPoint.rawRttMs} ms` : 'TIMEOUT'} (
                {formatTimestamp(pinnedPoint.polledAt)})
              </span>
            </span>
            <button
              type="button"
              onClick={() => setPinnedIndex(null)}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
            >
              Odepnij kotwicę
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
