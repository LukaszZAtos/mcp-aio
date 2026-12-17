import * as d3 from 'd3'
import {
  AlertTriangle,
  Clock,
  HardDrive,
  Maximize2,
  Minimize2,
  RefreshCw,
  TrendingUp,
} from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  DojoHardwareTelemetrySample,
  DojoVramTrendBucketPoint,
  DojoVramTrendTimeRange,
  DojoVramUsageTrendReport,
} from '../types'

type VramTrendFocusedSeries = 'all' | 'total_vram' | 'weights' | 'kv_cache'

const TIME_RANGE_OPTIONS: ReadonlyArray<{
  id: DojoVramTrendTimeRange
  label: string
  stepHint: string
}> = [
  { id: '15m', label: '15 min', stepHint: 'co 37.5 s' },
  { id: '1h', label: '1 godz.', stepHint: 'co 2.5 min' },
  { id: '6h', label: '6 godz.', stepHint: 'co 15 min' },
  { id: '24h', label: '24 godz.', stepHint: 'co 1 godz.' },
]

function detectReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function ensureVramTrendStage(
  svg: d3.Selection<SVGSVGElement, unknown, null, undefined>,
  width: number,
  height: number,
  gradPrefix: string,
): d3.Selection<SVGGElement, unknown, null, undefined> {
  svg.attr('viewBox', `0 0 ${width} ${height}`)

  let defs = svg.select<SVGDefsElement>('defs.dojo-vram-trend-defs')
  if (defs.empty()) {
    defs = svg.append('defs').attr('class', 'dojo-vram-trend-defs')

    const avgGrad = defs
      .append('linearGradient')
      .attr('id', `${gradPrefix}-avg-fill`)
      .attr('x1', '0')
      .attr('y1', '0')
      .attr('x2', '0')
      .attr('y2', '1')
    avgGrad
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', '#8b5cf6')
      .attr('stop-opacity', 0.28)
    avgGrad
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', '#8b5cf6')
      .attr('stop-opacity', 0.02)

    const peakGrad = defs
      .append('linearGradient')
      .attr('id', `${gradPrefix}-peak-band`)
      .attr('x1', '0')
      .attr('y1', '0')
      .attr('x2', '0')
      .attr('y2', '1')
    peakGrad
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', '#f43f5e')
      .attr('stop-opacity', 0.22)
    peakGrad
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', '#8b5cf6')
      .attr('stop-opacity', 0.05)
  }

  let root = svg.select<SVGGElement>('g.dojo-vram-trend-stage')
  if (root.empty()) {
    root = svg.append('g').attr('class', 'dojo-vram-trend-stage')
    root.append('g').attr('class', 'dojo-vram-trend-grid')
    root.append('g').attr('class', 'dojo-vram-trend-xaxis')

    root
      .append('path')
      .attr('class', 'dojo-vram-trend-peak-band')
      .attr('fill', `url(#${gradPrefix}-peak-band)`)
    root
      .append('path')
      .attr('class', 'dojo-vram-trend-avg-area')
      .attr('fill', `url(#${gradPrefix}-avg-fill)`)

    root
      .append('line')
      .attr('class', 'dojo-vram-trend-crit-line')
      .attr('stroke', '#f43f5e')
      .attr('stroke-width', 1.35)
      .attr('stroke-dasharray', '5 4')
      .attr('stroke-opacity', 0.85)
    root
      .append('text')
      .attr('class', 'dojo-vram-trend-crit-label font-mono text-[9.5px] font-semibold')
      .attr('text-anchor', 'end')
      .attr('fill', '#f43f5e')

    root
      .append('path')
      .attr('class', 'dojo-vram-trend-weights-line')
      .attr('fill', 'none')
      .attr('stroke', '#0ea5e9')
      .attr('stroke-width', 1.65)
      .attr('stroke-dasharray', '4 3')
      .attr('stroke-linecap', 'round')

    root
      .append('path')
      .attr('class', 'dojo-vram-trend-kv-line')
      .attr('fill', 'none')
      .attr('stroke', '#f59e0b')
      .attr('stroke-width', 1.75)
      .attr('stroke-linecap', 'round')

    root
      .append('path')
      .attr('class', 'dojo-vram-trend-avg-line')
      .attr('fill', 'none')
      .attr('stroke', '#8b5cf6')
      .attr('stroke-width', 2.35)
      .attr('stroke-linecap', 'round')
      .attr('stroke-linejoin', 'round')

    root.append('g').attr('class', 'dojo-vram-trend-points')
    root.append('g').attr('class', 'dojo-vram-trend-live-beacon')
    root.append('g').attr('class', 'dojo-vram-trend-crosshair pointer-events-none')
  }

  return root
}

export interface DojoVramUsageTrendChartProps {
  defaultRange?: DojoVramTrendTimeRange
  vramCriticalThresholdPct?: number
  liveLatestSample?: DojoHardwareTelemetrySample | null
  shouldAnimateD3?: boolean
  pulseActive?: boolean
  refreshToken?: number
  layoutMode?: 'inline' | 'fullscreen_dual' | 'fullscreen_single'
  standaloneCard?: boolean
  onOpenFullscreen?: (triggerEl: HTMLButtonElement | null) => void
  onExitFullscreen?: () => void
  onSwitchToSingleFullscreen?: () => void
  onSwitchToDualFullscreen?: () => void
}

export function DojoVramUsageTrendChart({
  defaultRange = '1h',
  vramCriticalThresholdPct,
  liveLatestSample = null,
  shouldAnimateD3 = true,
  pulseActive = true,
  refreshToken = 0,
  layoutMode = 'inline',
  standaloneCard = false,
  onOpenFullscreen,
  onExitFullscreen,
  onSwitchToSingleFullscreen,
  onSwitchToDualFullscreen,
}: DojoVramUsageTrendChartProps) {
  const rawUid = useId()
  const gradPrefix = useMemo(
    () => `dojo-vram-tr-${rawUid.replace(/[^a-zA-Z0-9_-]/g, '')}`,
    [rawUid],
  )

  const [selectedRange, setSelectedRange] =
    useState<DojoVramTrendTimeRange>(defaultRange)
  const [focusedSeries, setFocusedSeries] =
    useState<VramTrendFocusedSeries>('all')
  const [trendReport, setTrendReport] =
    useState<DojoVramUsageTrendReport | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [inspectedBucketIdx, setInspectedBucketIdx] = useState<number | null>(
    null,
  )

  const abortRef = useRef<AbortController | null>(null)
  const hasLoadedOnceRef = useRef<boolean>(false)
  const trendSvgRef = useRef<SVGSVGElement | null>(null)
  const prevBucketsRef = useRef<DojoVramTrendBucketPoint[]>([])
  const prevDimsKeyRef = useRef<string>('860x230')

  const fetchVramTrend = useCallback(
    async (targetRange: DojoVramTrendTimeRange, initial = false) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      if (initial && !hasLoadedOnceRef.current) {
        setLoading(true)
      } else {
        setRefreshing(true)
      }
      setError(null)

      try {
        const res = await apiRequest<DojoVramUsageTrendReport>(
          `/api/dojo/hardware-monitor/vram-trend?range=${encodeURIComponent(targetRange)}`,
          { signal: controller.signal },
        )
        if (controller.signal.aborted) return
        hasLoadedOnceRef.current = true
        setTrendReport(res)
      } catch (err) {
        if (controller.signal.aborted) return
        setError(
          err instanceof Error
            ? err.message
            : 'Nie udało się pobrać historycznego trendu zużycia pamięci VRAM.',
        )
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    },
    [],
  )

  useEffect(() => {
    void fetchVramTrend(selectedRange, !hasLoadedOnceRef.current)
    return () => {
      abortRef.current?.abort()
    }
  }, [selectedRange, refreshToken, fetchVramTrend])

  const effectiveThresholdPct =
    vramCriticalThresholdPct ?? trendReport?.vramCriticalThresholdPct ?? 90
  const gpuVramTotalMb =
    liveLatestSample?.gpuVramTotalMb ?? trendReport?.gpuVramTotalMb ?? 24576

  // Anchor the rightmost "Teraz" bucket to liveLatestSample when streaming live ticks
  const buckets = useMemo<DojoVramTrendBucketPoint[]>(() => {
    const base = trendReport?.buckets ?? []
    if (base.length === 0) return []
    if (!liveLatestSample) return base

    const copy = [...base]
    const lastIdx = copy.length - 1
    const last = copy[lastIdx]
    if (!last) return base

    const livePct = liveLatestSample.gpuVramUtilizationPct
    const liveUsedMb = liveLatestSample.gpuVramUsedMb
    const blendedAvgPct = Number(
      (last.avgVramPct * 0.45 + livePct * 0.55).toFixed(1),
    )
    const nextPeakPct = Number(Math.max(last.peakVramPct, livePct).toFixed(1))
    const nextP95Pct = Number(
      Math.min(nextPeakPct, Math.max(blendedAvgPct, last.p95VramPct)).toFixed(1),
    )
    const blendedUsedMb = Math.max(
      128,
      Math.min(gpuVramTotalMb, Math.round((blendedAvgPct / 100) * gpuVramTotalMb)),
    )
    const weightsShare = Math.min(
      0.76,
      Math.max(0.38, 0.66 - Math.max(0, (blendedAvgPct - 45) / 55) * 0.22),
    )
    const weightsVramMb = Math.max(
      96,
      Math.min(blendedUsedMb - 32, Math.round(blendedUsedMb * weightsShare)),
    )
    const kvCacheVramMb = Math.max(0, blendedUsedMb - weightsVramMb)

    copy[lastIdx] = {
      ...last,
      avgVramPct: blendedAvgPct,
      p95VramPct: nextP95Pct,
      peakVramPct: nextPeakPct,
      vramUsedMb: blendedUsedMb,
      peakVramUsedMb: Math.max(last.peakVramUsedMb, liveUsedMb),
      weightsVramMb,
      kvCacheVramMb,
      weightsPctOfTotal: Number(
        Math.min(100, (weightsVramMb / gpuVramTotalMb) * 100).toFixed(1),
      ),
      kvCachePctOfTotal: Number(
        Math.min(100, (kvCacheVramMb / gpuVramTotalMb) * 100).toFixed(1),
      ),
      exceededCriticalThreshold:
        last.exceededCriticalThreshold ||
        nextPeakPct > effectiveThresholdPct ||
        blendedAvgPct > effectiveThresholdPct,
    }
    return copy
  }, [trendReport, liveLatestSample, gpuVramTotalMb, effectiveThresholdPct])

  const trendDims = useMemo(() => {
    if (layoutMode === 'fullscreen_single') {
      return { width: 1240, height: 420 }
    }
    if (layoutMode === 'fullscreen_dual') {
      return { width: 1180, height: 280 }
    }
    return { width: 860, height: 230 }
  }, [layoutMode])

  const breachBucketsCount = useMemo(
    () => buckets.filter((b) => b.exceededCriticalThreshold).length,
    [buckets],
  )

  const allowAnimate = shouldAnimateD3 && !detectReducedMotion()
  const allowPulse = pulseActive && !detectReducedMotion()

  // Main D3 Line & Envelope Geometry Effect
  useEffect(() => {
    if (!trendSvgRef.current || buckets.length < 2) return
    const width = trendDims.width
    const height = trendDims.height
    const dimsKey = `${width}x${height}`
    const dimsChanged = prevDimsKeyRef.current !== dimsKey
    prevDimsKeyRef.current = dimsKey

    const pad = { top: 18, right: 20, bottom: 28, left: 40 }
    const svg = d3.select(trendSvgRef.current)
    const root = ensureVramTrendStage(svg, width, height, gradPrefix)

    const xScale = d3
      .scaleLinear()
      .domain([0, buckets.length - 1])
      .range([pad.left, width - pad.right])
    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([height - pad.bottom, pad.top])

    // Horizontal gridlines (% + equivalent GB/MB context)
    const gridG = root.select<SVGGElement>('g.dojo-vram-trend-grid')
    gridG.selectAll('*').remove()
    for (const tick of [0, 25, 50, 75, 100]) {
      const y = yScale(tick)
      gridG
        .append('line')
        .attr('x1', pad.left)
        .attr('x2', width - pad.right)
        .attr('y1', y)
        .attr('y2', y)
        .attr('stroke', 'currentColor')
        .attr('stroke-opacity', 0.1)
        .attr('stroke-dasharray', tick === 0 ? '' : '3 3')

      gridG
        .append('text')
        .attr('x', pad.left - 7)
        .attr('y', y + 3)
        .attr('text-anchor', 'end')
        .attr('class', 'font-mono text-[9.5px] fill-current opacity-55')
        .text(`${tick}%`)
    }

    // X-axis time ticks (5 inline, 9 fullscreen)
    const xAxisG = root.select<SVGGElement>('g.dojo-vram-trend-xaxis')
    xAxisG.selectAll('*').remove()
    const rawTickIndices =
      layoutMode !== 'inline'
        ? [
            0,
            Math.floor((buckets.length - 1) * 0.125),
            Math.floor((buckets.length - 1) * 0.25),
            Math.floor((buckets.length - 1) * 0.375),
            Math.floor((buckets.length - 1) * 0.5),
            Math.floor((buckets.length - 1) * 0.625),
            Math.floor((buckets.length - 1) * 0.75),
            Math.floor((buckets.length - 1) * 0.875),
            buckets.length - 1,
          ]
        : [
            0,
            Math.floor((buckets.length - 1) * 0.25),
            Math.floor((buckets.length - 1) * 0.5),
            Math.floor((buckets.length - 1) * 0.75),
            buckets.length - 1,
          ]
    const tickIndices = Array.from(new Set(rawTickIndices))
    for (const tIdx of tickIndices) {
      const pt = buckets[tIdx]
      if (!pt) continue
      const x = xScale(tIdx)
      xAxisG
        .append('text')
        .attr('x', x)
        .attr('y', height - 8)
        .attr(
          'text-anchor',
          tIdx === 0 ? 'start' : tIdx === buckets.length - 1 ? 'end' : 'middle',
        )
        .attr('class', 'font-mono text-[9.5px] fill-current opacity-65')
        .text(
          pt.relativeLabel === 'Teraz'
            ? `Teraz (${pt.label})`
            : `${pt.relativeLabel} (${pt.label})`,
        )
    }

    // Critical >90% VRAM threshold reference line
    const critY = yScale(effectiveThresholdPct)
    const critMb = Math.round((gpuVramTotalMb * effectiveThresholdPct) / 100)
    root
      .select<SVGLineElement>('line.dojo-vram-trend-crit-line')
      .attr('x1', pad.left)
      .attr('x2', width - pad.right)
      .attr('y1', critY)
      .attr('y2', critY)
    root
      .select<SVGTextElement>('text.dojo-vram-trend-crit-label')
      .attr('x', width - pad.right - 4)
      .attr('y', Math.max(pad.top + 9, critY - 4))
      .text(`ALARM VRAM >${effectiveThresholdPct}% (${critMb} MB)`)

    const avgLineGen = d3
      .line<DojoVramTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y((p) => yScale(p.avgVramPct))
      .curve(d3.curveMonotoneX)

    const weightsLineGen = d3
      .line<DojoVramTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y((p) => yScale(p.weightsPctOfTotal))
      .curve(d3.curveMonotoneX)

    const kvLineGen = d3
      .line<DojoVramTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y((p) => yScale(p.kvCachePctOfTotal))
      .curve(d3.curveMonotoneX)

    const avgAreaGen = d3
      .area<DojoVramTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y0(height - pad.bottom)
      .y1((p) => yScale(p.avgVramPct))
      .curve(d3.curveMonotoneX)

    const peakBandGen = d3
      .area<DojoVramTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y0((p) => yScale(p.avgVramPct))
      .y1((p) => yScale(p.peakVramPct))
      .curve(d3.curveMonotoneX)

    const avgLineSel = root.select<SVGPathElement>('path.dojo-vram-trend-avg-line')
    const weightsLineSel = root.select<SVGPathElement>(
      'path.dojo-vram-trend-weights-line',
    )
    const kvLineSel = root.select<SVGPathElement>('path.dojo-vram-trend-kv-line')
    const avgAreaSel = root.select<SVGPathElement>('path.dojo-vram-trend-avg-area')
    const peakBandSel = root.select<SVGPathElement>(
      'path.dojo-vram-trend-peak-band',
    )

    // Apply series focus opacity cleanly without unmounting paths
    const showTotal = focusedSeries === 'all' || focusedSeries === 'total_vram'
    const showWeights = focusedSeries === 'all' || focusedSeries === 'weights'
    const showKv = focusedSeries === 'all' || focusedSeries === 'kv_cache'

    avgLineSel.attr('stroke-opacity', showTotal ? 1 : 0.16)
    avgAreaSel.attr('opacity', showTotal ? 1 : 0.12)
    peakBandSel.attr('opacity', showTotal ? 1 : 0.1)
    weightsLineSel.attr('stroke-opacity', showWeights ? 0.95 : 0.16)
    kvLineSel.attr('stroke-opacity', showKv ? 0.95 : 0.16)

    avgLineSel.interrupt()
    weightsLineSel.interrupt()
    kvLineSel.interrupt()
    avgAreaSel.interrupt()
    peakBandSel.interrupt()

    const prevBuckets = prevBucketsRef.current
    const canTween =
      allowAnimate &&
      !dimsChanged &&
      prevBuckets.length === buckets.length &&
      prevBuckets.length >= 2

    const interpAt = (t: number): DojoVramTrendBucketPoint[] =>
      buckets.map((curr, idx) => {
        const prev = prevBuckets[idx] ?? curr
        return {
          ...curr,
          avgVramPct: prev.avgVramPct + (curr.avgVramPct - prev.avgVramPct) * t,
          p95VramPct: prev.p95VramPct + (curr.p95VramPct - prev.p95VramPct) * t,
          peakVramPct:
            prev.peakVramPct + (curr.peakVramPct - prev.peakVramPct) * t,
          weightsPctOfTotal:
            prev.weightsPctOfTotal +
            (curr.weightsPctOfTotal - prev.weightsPctOfTotal) * t,
          kvCachePctOfTotal:
            prev.kvCachePctOfTotal +
            (curr.kvCachePctOfTotal - prev.kvCachePctOfTotal) * t,
        }
      })

    if (canTween) {
      const dur = 400
      avgLineSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => avgLineGen(interpAt(t)) ?? '')
      weightsLineSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => weightsLineGen(interpAt(t)) ?? '')
      kvLineSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => kvLineGen(interpAt(t)) ?? '')
      avgAreaSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => avgAreaGen(interpAt(t)) ?? '')
      peakBandSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => peakBandGen(interpAt(t)) ?? '')
    } else {
      avgLineSel.attr('d', avgLineGen(buckets) ?? '')
      weightsLineSel.attr('d', weightsLineGen(buckets) ?? '')
      kvLineSel.attr('d', kvLineGen(buckets) ?? '')
      avgAreaSel.attr('d', avgAreaGen(buckets) ?? '')
      peakBandSel.attr('d', peakBandGen(buckets) ?? '')
    }

    // Data point markers (highlight >90% critical breaches distinctly)
    const pointsG = root.select<SVGGElement>('g.dojo-vram-trend-points')
    pointsG.selectAll('*').remove()
    if (showTotal) {
      buckets.forEach((b, idx) => {
        const cx = xScale(idx)
        const cy = yScale(b.avgVramPct)
        pointsG
          .append('circle')
          .attr('cx', cx)
          .attr('cy', cy)
          .attr('r', b.exceededCriticalThreshold ? 3.8 : 2.1)
          .attr('fill', b.exceededCriticalThreshold ? '#f43f5e' : '#8b5cf6')
          .attr('stroke', b.exceededCriticalThreshold ? '#881337' : '#0f172a')
          .attr('stroke-width', b.exceededCriticalThreshold ? 1.25 : 0.8)
      })
    }

    // Rightmost live point beacon
    const beaconG = root.select<SVGGElement>('g.dojo-vram-trend-live-beacon')
    beaconG.selectAll('*').remove()
    const lastB = buckets[buckets.length - 1]
    if (lastB && showTotal) {
      const lx = xScale(buckets.length - 1)
      const ly = yScale(lastB.avgVramPct)
      if (allowPulse) {
        beaconG
          .append('circle')
          .attr('cx', lx)
          .attr('cy', ly)
          .attr('r', 5.2)
          .attr('fill', 'none')
          .attr(
            'stroke',
            lastB.exceededCriticalThreshold ? '#f43f5e' : '#8b5cf6',
          )
          .attr('stroke-width', 1.5)
          .attr(
            'class',
            lastB.exceededCriticalThreshold
              ? 'dojo-hw-pulse-ring-critical'
              : 'dojo-hw-pulse-ring-nominal',
          )
      }
      beaconG
        .append('circle')
        .attr('cx', lx)
        .attr('cy', ly)
        .attr('r', 4)
        .attr('fill', lastB.exceededCriticalThreshold ? '#f43f5e' : '#8b5cf6')
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 1.4)
    }

    prevBucketsRef.current = buckets
  }, [
    buckets,
    effectiveThresholdPct,
    gpuVramTotalMb,
    focusedSeries,
    allowAnimate,
    allowPulse,
    trendDims.width,
    trendDims.height,
    layoutMode,
    gradPrefix,
  ])

  // Crosshair overlay on pointer hover or keyboard arrow navigation
  useEffect(() => {
    if (!trendSvgRef.current) return
    const svg = d3.select(trendSvgRef.current)
    const crosshairG = svg.select<SVGGElement>('g.dojo-vram-trend-crosshair')
    if (crosshairG.empty()) return
    crosshairG.selectAll('*').remove()

    if (inspectedBucketIdx === null || buckets.length < 2) return
    const clampedIdx = Math.max(
      0,
      Math.min(buckets.length - 1, inspectedBucketIdx),
    )
    const pt = buckets[clampedIdx]
    if (!pt) return

    const width = trendDims.width
    const height = trendDims.height
    const pad = { top: 18, right: 20, bottom: 28, left: 40 }
    const xScale = d3
      .scaleLinear()
      .domain([0, buckets.length - 1])
      .range([pad.left, width - pad.right])
    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([height - pad.bottom, pad.top])

    const cx = xScale(clampedIdx)
    crosshairG
      .append('line')
      .attr('x1', cx)
      .attr('x2', cx)
      .attr('y1', pad.top)
      .attr('y2', height - pad.bottom)
      .attr('stroke', 'currentColor')
      .attr('stroke-width', 1.2)
      .attr('stroke-opacity', 0.45)
      .attr('stroke-dasharray', '3 3')

    const hoverDots: Array<{ val: number; color: string; r: number }> = [
      { val: pt.peakVramPct, color: '#f43f5e', r: 3.3 },
      {
        val: pt.avgVramPct,
        color: pt.exceededCriticalThreshold ? '#f43f5e' : '#8b5cf6',
        r: 4.5,
      },
      { val: pt.weightsPctOfTotal, color: '#0ea5e9', r: 3.3 },
      { val: pt.kvCachePctOfTotal, color: '#f59e0b', r: 3.3 },
    ]
    for (const d of hoverDots) {
      crosshairG
        .append('circle')
        .attr('cx', cx)
        .attr('cy', yScale(d.val))
        .attr('r', d.r)
        .attr('fill', d.color)
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 1.3)
    }
  }, [inspectedBucketIdx, buckets, trendDims.width, trendDims.height])

  const inspectedBucket = useMemo<DojoVramTrendBucketPoint | null>(() => {
    if (buckets.length === 0) return null
    if (inspectedBucketIdx !== null) {
      const idx = Math.max(0, Math.min(buckets.length - 1, inspectedBucketIdx))
      return buckets[idx] ?? null
    }
    return buckets[buckets.length - 1] ?? null
  }, [buckets, inspectedBucketIdx])

  const summary = trendReport?.summary
  const activeRangeMeta =
    TIME_RANGE_OPTIONS.find((opt) => opt.id === selectedRange) ??
    TIME_RANGE_OPTIONS[1]

  return (
    <section
      aria-label="Wykres liniowy trendu historycznego zużycia pamięci VRAM z wyborem przedziału czasowego"
      className={
        standaloneCard || layoutMode !== 'inline'
          ? 'p-4 sm:p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3.5'
          : 'p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3'
      }
    >
      {/* Header Row: Title + Metadata + Time-Range Selector + Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp className="w-4 h-4 text-violet-500 shrink-0" />
            <h3 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
              Trend Historyczny Zużycia Pamięci VRAM ({activeRangeMeta.label})
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              · 25 punktów ({activeRangeMeta.stepHint}) · Pojemność {gpuVramTotalMb} MB
            </span>
          </div>
          {summary && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                Średnio: <strong className="text-slate-800 dark:text-slate-200">{summary.avgVramPct.toFixed(1)}%</strong> ({summary.avgVramUsedMb} MB)
              </span>
              <span aria-hidden="true">·</span>
              <span>
                P95: <strong className="text-slate-800 dark:text-slate-200">{summary.p95VramPct.toFixed(1)}%</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Szczyt:{' '}
                <strong
                  className={
                    summary.peakVramPct > effectiveThresholdPct
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-800 dark:text-slate-200'
                  }
                >
                  {summary.peakVramPct.toFixed(1)}%
                </strong>{' '}
                ({summary.peakVramUsedMb} MB)
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Wagi śr. {summary.avgWeightsVramMb} MB / KV-Cache śr. {summary.avgKvCacheVramMb} MB
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Zmiana okna:{' '}
                <strong
                  className={
                    summary.deltaFromWindowStartPct > 4
                      ? 'text-amber-600 dark:text-amber-400'
                      : summary.deltaFromWindowStartPct < -4
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-700 dark:text-slate-300'
                  }
                >
                  {summary.deltaFromWindowStartPct >= 0 ? '+' : ''}
                  {summary.deltaFromWindowStartPct.toFixed(1)} pp
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  breachBucketsCount > 0
                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                    : ''
                }
              >
                Przekroczenia &gt;{effectiveThresholdPct}%: {breachBucketsCount} okien
              </span>
            </div>
          )}
        </div>

        {/* Right Controls: Time Range Selector (15m | 1h | 6h | 24h) + Series Focus + Refresh + Fullscreen */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            id="dojo-vram-trend-range-selector"
            role="group"
            aria-label="Wybór przedziału czasowego trendu historycznego zużycia VRAM"
            className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
          >
            {TIME_RANGE_OPTIONS.map((opt) => {
              const active = selectedRange === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setInspectedBucketIdx(null)
                    setSelectedRange(opt.id)
                  }}
                  title={`Przedział ${opt.label} (${opt.stepHint})`}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    active
                      ? 'bg-violet-600 text-white font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {active && <Clock className="w-3 h-3 shrink-0" />}
                  <span>{opt.id}</span>
                </button>
              )
            })}
          </div>

          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void fetchVramTrend(selectedRange, false)}
            title="Odśwież trend historyczny zużycia VRAM"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>Odśwież</span>
          </button>

          {layoutMode === 'inline' && onOpenFullscreen && (
            <button
              type="button"
              onClick={(e) => onOpenFullscreen(e.currentTarget)}
              title="Otwórz wykres trendu historycznego VRAM na pełnym ekranie"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <Maximize2 className="w-3.5 h-3.5 text-violet-500" />
              <span>Pełny ekran</span>
            </button>
          )}

          {layoutMode === 'fullscreen_dual' && onSwitchToSingleFullscreen && (
            <button
              type="button"
              onClick={onSwitchToSingleFullscreen}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-violet-500/50 bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Tylko ten wykres</span>
            </button>
          )}

          {layoutMode === 'fullscreen_single' && (
            <div className="inline-flex items-center gap-1.5">
              {onSwitchToDualFullscreen && (
                <button
                  type="button"
                  onClick={onSwitchToDualFullscreen}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Wszystkie wykresy
                </button>
              )}
              {onExitFullscreen && (
                <button
                  type="button"
                  onClick={onExitFullscreen}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Zamknij</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Series Filter Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Filtruj serie wykresu liniowego trendu VRAM"
          className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums"
        >
          {(
            [
              { id: 'all', label: 'Wszystkie serie' },
              { id: 'total_vram', label: 'Całkowity VRAM (Śr. + Szczyt)' },
              { id: 'weights', label: 'Wagi Modeli' },
              { id: 'kv_cache', label: 'Bufor KV-Cache' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={focusedSeries === s.id}
              onClick={() => setFocusedSeries(s.id)}
              className={`px-2 py-0.5 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                focusedSeries === s.id
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block w-3 h-0.5 bg-violet-500 rounded" />
            <span>Średnie VRAM %</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block w-3 h-1.5 bg-rose-500/25 border border-rose-500/40 rounded-xs" />
            <span>Pasmo Szczytu</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block w-3 h-0.5 bg-sky-500 rounded" />
            <span>Wagi Modeli %</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block w-3 h-0.5 bg-amber-500 rounded" />
            <span>KV-Cache %</span>
          </span>
        </div>
      </div>

      {/* Distinct Error, Loading, Empty, or Populated D3 SVG Line Chart */}
      {error ? (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-900 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 font-semibold text-red-800 dark:text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span>Błąd pobierania historycznego trendu zużycia VRAM</span>
            </div>
            <p className="font-mono text-[11px] text-red-700 dark:text-red-300">
              {error}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchVramTrend(selectedRange, false)}
            className="px-3 py-1.5 text-xs font-semibold rounded-md bg-red-600 hover:bg-red-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ponów pobieranie
          </button>
        </div>
      ) : loading && buckets.length === 0 ? (
        <div
          aria-busy="true"
          aria-label="Ładowanie wykresu liniowego trendu historycznego zużycia VRAM"
          className="h-56 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 flex flex-col justify-between animate-pulse"
        >
          <div className="h-3 w-56 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-32 w-full rounded bg-slate-100 dark:bg-slate-800/60" />
          <div className="flex items-center justify-between">
            <div className="h-2.5 w-20 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-2.5 w-20 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-2.5 w-20 rounded bg-slate-200 dark:bg-slate-800" />
          </div>
        </div>
      ) : buckets.length < 2 ? (
        <div className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-center space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <HardDrive className="w-4 h-4 text-violet-500" />
            <span>Brak wystarczającej liczby próbek historycznych VRAM</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Odśwież telemetrię środowiska Dojo, aby zbudować oś czasu zużycia pamięci Tensor VRAM.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-2">
            <svg
              ref={trendSvgRef}
              tabIndex={0}
              role="img"
              aria-label={`Wykres liniowy D3 trendu historycznego zużycia pamięci VRAM w przedziale ${activeRangeMeta.label}. Użyj strzałek lewo i prawo do inspekcji punktów czasowych.`}
              className={`w-full ${
                layoutMode === 'fullscreen_single'
                  ? 'h-[360px] sm:h-[420px]'
                  : layoutMode === 'fullscreen_dual'
                    ? 'h-[250px] sm:h-[280px]'
                    : 'h-[205px] sm:h-[230px]'
              } text-slate-700 dark:text-slate-300 select-none cursor-crosshair focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded`}
              onMouseMove={(e) => {
                if (buckets.length < 2) return
                const rect = e.currentTarget.getBoundingClientRect()
                if (rect.width <= 0) return
                const relX =
                  ((e.clientX - rect.left) / rect.width) * trendDims.width
                const padLeft = 40
                const padRight = 20
                const usableW = Math.max(1, trendDims.width - padLeft - padRight)
                const ratio = Math.max(
                  0,
                  Math.min(1, (relX - padLeft) / usableW),
                )
                const idx = Math.round(ratio * (buckets.length - 1))
                setInspectedBucketIdx(idx)
              }}
              onMouseLeave={() => setInspectedBucketIdx(null)}
              onKeyDown={(e) => {
                if (buckets.length === 0) return
                if (e.key === 'ArrowLeft') {
                  e.preventDefault()
                  setInspectedBucketIdx((prev) =>
                    prev === null
                      ? Math.max(0, buckets.length - 2)
                      : Math.max(0, prev - 1),
                  )
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault()
                  setInspectedBucketIdx((prev) =>
                    prev === null
                      ? buckets.length - 1
                      : Math.min(buckets.length - 1, prev + 1),
                  )
                } else if (e.key === 'Home') {
                  e.preventDefault()
                  setInspectedBucketIdx(0)
                } else if (e.key === 'End') {
                  e.preventDefault()
                  setInspectedBucketIdx(buckets.length - 1)
                } else if (e.key === 'Escape') {
                  setInspectedBucketIdx(null)
                }
              }}
            />
          </div>

          {/* Interactive Bucket Telemetry Inspector Bar */}
          {inspectedBucket && (
            <div className="px-3 py-2 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {inspectedBucketIdx !== null ? 'Inspekcja punktu:' : 'Ostatni punkt:'}{' '}
                  {inspectedBucket.relativeLabel} ({inspectedBucket.label})
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatTimestamp(inspectedBucket.timestamp)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Śr. VRAM:{' '}
                  <strong className="text-violet-600 dark:text-violet-400">
                    {inspectedBucket.avgVramPct.toFixed(1)}%
                  </strong>{' '}
                  ({inspectedBucket.vramUsedMb} MB)
                </span>
                <span aria-hidden="true">·</span>
                <span>P95: {inspectedBucket.p95VramPct.toFixed(1)}%</span>
                <span aria-hidden="true">·</span>
                <span>
                  Szczyt:{' '}
                  <strong
                    className={
                      inspectedBucket.peakVramPct > effectiveThresholdPct
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }
                  >
                    {inspectedBucket.peakVramPct.toFixed(1)}%
                  </strong>{' '}
                  ({inspectedBucket.peakVramUsedMb} MB)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-500 dark:text-slate-400">
                <span>
                  Wagi:{' '}
                  <strong className="text-sky-600 dark:text-sky-400">
                    {inspectedBucket.weightsVramMb} MB
                  </strong>{' '}
                  ({inspectedBucket.weightsPctOfTotal.toFixed(1)}%)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  KV-Cache:{' '}
                  <strong className="text-amber-600 dark:text-amber-400">
                    {inspectedBucket.kvCacheVramMb} MB
                  </strong>{' '}
                  ({inspectedBucket.kvCachePctOfTotal.toFixed(1)}%)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Sesje Dojo: {inspectedBucket.activeRunsCount} · Instancje:{' '}
                  {inspectedBucket.activeModelInstancesCount}
                </span>
                {inspectedBucket.exceededCriticalThreshold && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      Przekroczono próg &gt;{effectiveThresholdPct}%
                      {inspectedBucket.recordedBreachesCount > 0
                        ? ` (${inspectedBucket.recordedBreachesCount} alarm)`
                        : ''}
                    </span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
