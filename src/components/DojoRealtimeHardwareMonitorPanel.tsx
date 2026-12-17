import * as d3 from 'd3'
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Cpu,
  Flame,
  Gauge,
  HardDrive,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  PieChart,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  Sliders,
  Thermometer,
  TrendingUp,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { DojoVramBreachHistoryView } from './DojoVramBreachHistoryView'
import { DojoVramUsageTrendChart } from './DojoVramUsageTrendChart'
import { apiRequest, formatTimestamp } from '../lib/api'
import {
  isWebAudioSupported,
  playDojoGpuOverloadChime,
  playDojoVramOverloadChime,
  unlockGpuAlertAudioContext,
} from '../lib/gpuAlertAudio'
import type {
  DojoCpuLoadTrendReport,
  DojoCpuTrendBucketPoint,
  DojoCpuTrendTimeRange,
  DojoGpuAlertNotificationMode,
  DojoHardwareMonitorConfig,
  DojoHardwareTelemetrySample,
  DojoRamTrendBucketPoint,
  DojoRamTrendTimeRange,
  DojoRamUsageTrendReport,
  DojoRealtimeHardwareMonitorReport,
  DojoVramAllocationHistoryPoint,
  DojoVramAllocationSummary,
  DojoVramModelAllocationReport,
  DojoVramModelInstanceAllocation,
} from '../types'

export type DojoHardwareAnimationMode = 'fluid_d3_and_pulse' | 'fluid_d3_only' | 'instant'
export type DojoHardwareFullscreenChartTarget =
  | 'all_charts'
  | 'realtime_telemetry'
  | 'cpu_trend'
  | 'ram_trend'
  | 'vram_pie'
  | 'vram_animated'
  | 'vram_trend'
type ResourcePressureTier = 'nominal' | 'warning' | 'critical'

interface DojoRealtimeHardwareMonitorPanelProps {
  refreshSignal?: number
  onSelectRun?: (runId: string) => void
}

interface AnimatedLiveMetricsState {
  cpuUtilizationPct: number
  cpuUserPct: number
  cpuSystemPct: number
  cpuCoreLoadsPct: number[]
  gpuUtilizationPct: number
  gpuVramUsedMb: number
  gpuVramUtilizationPct: number
  gpuTemperatureCelsius: number
  gpuPowerDrawWatts: number
  ramUtilizationPct: number
  ramUsedMb: number
}

interface ResourcePulseBeaconProps {
  tier: ResourcePressureTier
  baseColor: string
  pulseActive: boolean
  label: string
}

function detectPrefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => detectPrefersReducedMotion())
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (evt: MediaQueryListEvent) => setReduced(evt.matches)
    setReduced(mql.matches)
    mql.addEventListener('change', onChange)
    return () => {
      mql.removeEventListener('change', onChange)
    }
  }, [])
  return reduced
}

function classifyPressureTier(
  valuePct: number,
  warningThresholdPct: number,
  criticalThresholdPct: number,
  strictCriticalComparison = false,
): ResourcePressureTier {
  const isCrit = strictCriticalComparison
    ? valuePct > criticalThresholdPct
    : valuePct >= criticalThresholdPct
  if (isCrit) return 'critical'
  if (valuePct >= warningThresholdPct) return 'warning'
  return 'nominal'
}

function formatSignedDeltaPct(delta: number): string {
  const rounded = Number(delta.toFixed(1))
  if (Math.abs(rounded) < 0.1) return '0.0%'
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}%`
}

function ResourcePulseBeacon({
  tier,
  baseColor,
  pulseActive,
  label,
}: ResourcePulseBeaconProps) {
  const activeColor =
    tier === 'critical' ? '#dc2626' : tier === 'warning' ? '#f59e0b' : baseColor
  const ringClass =
    tier === 'critical'
      ? 'dojo-hw-pulse-ring-critical'
      : tier === 'warning'
        ? 'dojo-hw-pulse-ring-warning'
        : 'dojo-hw-pulse-ring-nominal'
  const textToneClass =
    tier === 'critical'
      ? 'text-red-600 dark:text-red-400 font-semibold'
      : tier === 'warning'
        ? 'text-amber-600 dark:text-amber-400 font-semibold'
        : 'text-slate-500 dark:text-slate-400'

  return (
    <span
      className="inline-flex items-center gap-1.5"
      title={`Stan wskaźnika: ${label}`}
    >
      <svg
        viewBox="0 0 22 22"
        className="w-4 h-4 shrink-0 overflow-visible"
        aria-hidden="true"
      >
        {pulseActive && (
          <circle
            cx={11}
            cy={11}
            r={4.2}
            fill="none"
            stroke={activeColor}
            strokeWidth={tier === 'critical' ? 1.8 : 1.4}
            className={ringClass}
          />
        )}
        {pulseActive && tier !== 'nominal' && (
          <circle
            cx={11}
            cy={11}
            r={4.2}
            fill="none"
            stroke={activeColor}
            strokeWidth={1.3}
            className={
              tier === 'critical'
                ? 'dojo-hw-pulse-ring-critical-delayed'
                : 'dojo-hw-pulse-ring-warning'
            }
          />
        )}
        <circle
          cx={11}
          cy={11}
          r={4}
          fill={activeColor}
          className={pulseActive ? 'dojo-hw-beacon-core-live' : ''}
        />
        <circle cx={11} cy={11} r={1.6} fill="#ffffff" fillOpacity={0.85} />
      </svg>
      <span className={`text-[11px] font-mono whitespace-nowrap ${textToneClass}`}>
        {label}
      </span>
    </span>
  )
}

function SeriesLegendPulseDot({
  tier,
  baseColor,
  pulseActive,
}: {
  tier: ResourcePressureTier
  baseColor: string
  pulseActive: boolean
}) {
  const activeColor =
    tier === 'critical' ? '#dc2626' : tier === 'warning' ? '#f59e0b' : baseColor
  const ringClass =
    tier === 'critical'
      ? 'dojo-hw-pulse-ring-critical'
      : tier === 'warning'
        ? 'dojo-hw-pulse-ring-warning'
        : 'dojo-hw-pulse-ring-nominal'

  return (
    <svg
      viewBox="0 0 16 16"
      className="w-3.5 h-3.5 shrink-0 overflow-visible"
      aria-hidden="true"
    >
      {pulseActive && (
        <circle
          cx={8}
          cy={8}
          r={3.2}
          fill="none"
          stroke={activeColor}
          strokeWidth={1.4}
          className={ringClass}
        />
      )}
      <circle
        cx={8}
        cy={8}
        r={2.9}
        fill={activeColor}
        className={pulseActive ? 'dojo-hw-beacon-core-live' : ''}
      />
    </svg>
  )
}

interface UsageRadialPulseGaugeProps {
  valuePct: number
  tier: ResourcePressureTier
  baseColor: string
  pulseActive: boolean
  spikeSeq: number
  ariaLabel: string
}

function UsageRadialPulseGauge({
  valuePct,
  tier,
  baseColor,
  pulseActive,
  spikeSeq,
  ariaLabel,
}: UsageRadialPulseGaugeProps) {
  const clamped = Math.max(0, Math.min(100, valuePct))
  const radius = 18
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - clamped / 100)
  const activeColor =
    tier === 'critical' ? '#dc2626' : tier === 'warning' ? '#f59e0b' : baseColor
  const haloClass =
    tier === 'critical'
      ? 'dojo-hw-usage-ring-pulse-critical'
      : tier === 'warning'
        ? 'dojo-hw-usage-ring-pulse-warning'
        : 'dojo-hw-usage-ring-pulse-nominal'
  const secondaryHaloClass =
    tier === 'critical'
      ? 'dojo-hw-usage-ring-pulse-critical-delayed'
      : tier === 'warning'
        ? 'dojo-hw-usage-ring-pulse-warning-delayed'
        : 'dojo-hw-usage-ring-pulse-nominal-delayed'
  const auraClass =
    tier === 'critical'
      ? 'dojo-hw-radial-aura-critical'
      : tier === 'warning'
        ? 'dojo-hw-radial-aura-warning'
        : 'dojo-hw-radial-aura-nominal'

  const tipAngleRad = ((clamped / 100) * 360 - 90) * (Math.PI / 180)
  const arcTipX = Number((26 + radius * Math.cos(tipAngleRad)).toFixed(2))
  const arcTipY = Number((26 + radius * Math.sin(tipAngleRad)).toFixed(2))

  return (
    <svg
      viewBox="0 0 52 52"
      role="img"
      aria-label={ariaLabel}
      className="w-12 h-12 shrink-0 overflow-visible select-none"
    >
      {pulseActive && (
        <circle
          cx={26}
          cy={26}
          r={19}
          fill={activeColor}
          className={auraClass}
        />
      )}
      {pulseActive && (
        <circle
          cx={26}
          cy={26}
          r={20.5}
          fill="none"
          stroke={activeColor}
          strokeWidth={tier === 'critical' ? 2.1 : 1.55}
          className={haloClass}
        />
      )}
      {pulseActive && (
        <circle
          cx={26}
          cy={26}
          r={20.5}
          fill="none"
          stroke={activeColor}
          strokeWidth={tier === 'critical' ? 1.5 : 1.15}
          className={secondaryHaloClass}
        />
      )}
      {pulseActive && spikeSeq > 0 && (
        <circle
          key={spikeSeq}
          cx={26}
          cy={26}
          r={19.5}
          fill="none"
          stroke={activeColor}
          strokeWidth={2}
          className="dojo-hw-spike-burst-ring"
        />
      )}
      <circle
        cx={26}
        cy={26}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.14}
        strokeWidth={3.6}
      />
      <circle
        cx={26}
        cy={26}
        r={radius}
        fill="none"
        stroke={activeColor}
        strokeWidth={3.9}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        transform="rotate(-90 26 26)"
        className="dojo-hw-gauge-rect-smooth"
      />
      {pulseActive && clamped > 1 && (
        <circle
          cx={arcTipX}
          cy={arcTipY}
          r={tier === 'critical' ? 3 : 2.5}
          fill="#ffffff"
          stroke={activeColor}
          strokeWidth={1.3}
          className="dojo-hw-arc-tip-pulse"
        />
      )}
      <text
        x={26}
        y={29.5}
        textAnchor="middle"
        fill="currentColor"
        fontSize="10.5"
        fontFamily="monospace"
        fontWeight="700"
      >
        {Math.round(clamped)}%
      </text>
    </svg>
  )
}

interface MonotoneXYPoint {
  x: number
  y: number
}

function signNum(v: number): number {
  return v < 0 ? -1 : 1
}

function calcMonotoneSlope2(h0: number, h1: number, d0: number, m1: number): number {
  const denom = h0 + h1
  if (denom === 0) return d0
  const p = ((2 * h0 + h1) * d0 - h0 * m1) / denom
  if (signNum(p) !== signNum(d0)) return 0
  if (signNum(d0) !== signNum(m1) && Math.abs(p) > Math.abs(3 * d0)) {
    return 3 * d0
  }
  return p
}

function evaluateMonotoneAtX(points: MonotoneXYPoint[], targetX: number): number {
  const n = points.length
  if (n === 0) return 0
  if (n === 1) return points[0]!.y
  if (targetX <= points[0]!.x) return points[0]!.y
  if (targetX >= points[n - 1]!.x) return points[n - 1]!.y

  const hs = new Array<number>(n - 1)
  const ds = new Array<number>(n - 1)
  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(1e-6, points[i + 1]!.x - points[i]!.x)
    hs[i] = h
    ds[i] = (points[i + 1]!.y - points[i]!.y) / h
  }

  const ms = new Array<number>(n).fill(0)
  if (n === 2) {
    ms[0] = ds[0]!
    ms[1] = ds[0]!
  } else {
    for (let i = 1; i < n - 1; i++) {
      const dPrev = ds[i - 1]!
      const dCurr = ds[i]!
      if (dPrev * dCurr <= 0) {
        ms[i] = 0
      } else {
        const hPrev = hs[i - 1]!
        const hCurr = hs[i]!
        const p = (dPrev * hCurr + dCurr * hPrev) / (hPrev + hCurr)
        ms[i] =
          (signNum(dPrev) + signNum(dCurr)) *
          Math.min(Math.abs(dPrev), Math.abs(dCurr), 0.5 * Math.abs(p))
      }
    }
    ms[0] = calcMonotoneSlope2(hs[0]!, hs[1]!, ds[0]!, ms[1]!)
    ms[n - 1] = calcMonotoneSlope2(hs[n - 2]!, hs[n - 3]!, ds[n - 2]!, ms[n - 2]!)
  }

  let seg = n - 2
  for (let i = 0; i < n - 1; i++) {
    if (targetX >= points[i]!.x && targetX <= points[i + 1]!.x) {
      seg = i
      break
    }
  }

  const h = hs[seg]!
  const s = Math.max(0, Math.min(1, (targetX - points[seg]!.x) / h))
  const s2 = s * s
  const s3 = s2 * s
  const y0 = points[seg]!.y
  const y1 = points[seg + 1]!.y
  const m0 = ms[seg]! * h
  const m1 = ms[seg + 1]! * h

  return (
    (2 * s3 - 3 * s2 + 1) * y0 +
    (s3 - 2 * s2 + s) * m0 +
    (-2 * s3 + 3 * s2) * y1 +
    (s3 - s2) * m1
  )
}

interface ResourceMiniLineSparklineProps {
  resourceKey: 'cpu' | 'gpu' | 'ram'
  instanceSuffix?: string
  samples: DojoHardwareTelemetrySample[]
  thresholdPct: number
  baseColor: string
  tier: ResourcePressureTier
  shouldAnimateD3: boolean
  pulseActive: boolean
  pollingIntervalMs: number
  transitionPacing: 'initial' | 'live_tick' | 'manual_action'
}

function getResourceSampleValue(
  sample: DojoHardwareTelemetrySample,
  key: 'cpu' | 'gpu' | 'ram',
): number {
  if (key === 'cpu') return sample.cpuUtilizationPct
  if (key === 'gpu') return sample.gpuUtilizationPct
  return sample.ramUtilizationPct
}

function ensureMiniSparklineStage(
  svg: d3.Selection<SVGSVGElement, unknown, null, undefined>,
  defsKey: string,
  padX: number,
  plotW: number,
  height: number,
): d3.Selection<SVGGElement, unknown, null, undefined> {
  const clipId = `dojo-hw-mini-clip-${defsKey}`
  const gradId = `dojo-hw-mini-grad-${defsKey}`
  let stage = svg.select<SVGGElement>('g.dojo-hw-mini-stage')
  if (stage.empty()) {
    stage = svg.append('g').attr('class', 'dojo-hw-mini-stage')
    const defs = stage.append('defs')
    defs
      .append('clipPath')
      .attr('id', clipId)
      .append('rect')
      .attr('class', 'mini-plot-clip-rect')
      .attr('x', padX)
      .attr('y', 0)
      .attr('width', plotW)
      .attr('height', height)

    const grad = defs
      .append('linearGradient')
      .attr('id', gradId)
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%')
    grad.append('stop').attr('class', 'mini-stop-top').attr('offset', '0%').attr('stop-opacity', 0.3)
    grad.append('stop').attr('class', 'mini-stop-bot').attr('offset', '100%').attr('stop-opacity', 0.01)

    stage.append('line').attr('class', 'mini-thresh-line')
    const clipped = stage
      .append('g')
      .attr('class', 'mini-plot-clipped')
      .attr('clip-path', `url(#${clipId})`)
    const slider = clipped.append('g').attr('class', 'mini-wave-slider')
    slider.append('path').attr('class', 'mini-area-path')
    slider.append('path').attr('class', 'mini-line-path').attr('fill', 'none')
    slider.append('path').attr('class', 'mini-signal-wave').attr('fill', 'none')

    const tipG = stage.append('g').attr('class', 'mini-tip-beacon')
    tipG.append('circle').attr('class', 'mini-tip-aura')
    tipG.append('circle').attr('class', 'mini-tip-ring').attr('fill', 'none')
    tipG.append('circle').attr('class', 'mini-tip-ring-delayed').attr('fill', 'none')
    tipG.append('circle').attr('class', 'mini-tip-core')
  }
  return stage
}

function ResourceMiniLineSparkline({
  resourceKey,
  instanceSuffix,
  samples,
  thresholdPct,
  baseColor,
  tier,
  shouldAnimateD3,
  pulseActive,
  pollingIntervalMs,
  transitionPacing,
}: ResourceMiniLineSparklineProps) {
  const defsKey = instanceSuffix ? `${resourceKey}-${instanceSuffix}` : resourceKey
  const miniSvgRef = useRef<SVGSVGElement | null>(null)
  const prevMiniSamplesRef = useRef<DojoHardwareTelemetrySample[]>([])
  const latestSamplesRef = useRef<DojoHardwareTelemetrySample[]>(samples)
  latestSamplesRef.current = samples

  const signature = useMemo(
    () =>
      samples
        .map((s) => `${s.sampleId}:${getResourceSampleValue(s, resourceKey)}`)
        .join('|'),
    [samples, resourceKey],
  )

  // Non-interrupting visual tier, threshold & pulse update effect (safe during 60fps metric interpolation)
  useEffect(() => {
    const el = miniSvgRef.current
    if (!el || latestSamplesRef.current.length < 2) return

    const width = 280
    const height = 46
    const padX = 4
    const padY = 5
    const plotW = width - padX * 2
    const plotH = height - padY * 2

    const activeColor =
      tier === 'critical' ? '#dc2626' : tier === 'warning' ? '#f59e0b' : baseColor
    const gradId = `dojo-hw-mini-grad-${defsKey}`

    const svg = d3.select(el)
    const stage = ensureMiniSparklineStage(svg, defsKey, padX, plotW, height)
    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([padY + plotH, padY])

    stage.select('stop.mini-stop-top').attr('stop-color', activeColor)
    stage.select('stop.mini-stop-bot').attr('stop-color', activeColor)

    const threshY = yScale(Math.max(5, Math.min(98, thresholdPct)))
    stage
      .select<SVGLineElement>('line.mini-thresh-line')
      .attr('x1', padX)
      .attr('x2', padX + plotW)
      .attr('y1', threshY)
      .attr('y2', threshY)
      .attr('stroke', tier === 'critical' ? '#dc2626' : '#f59e0b')
      .attr('stroke-width', 1)
      .attr('stroke-opacity', 0.45)
      .attr('stroke-dasharray', '3 3')

    const slider = stage.select<SVGGElement>('g.mini-wave-slider')
    slider.select<SVGPathElement>('path.mini-area-path').attr('fill', `url(#${gradId})`)
    slider
      .select<SVGPathElement>('path.mini-line-path')
      .attr('stroke', activeColor)
      .attr('stroke-width', tier === 'critical' ? 2.25 : 1.9)
      .attr('stroke-linecap', 'round')

    slider
      .select<SVGPathElement>('path.mini-signal-wave')
      .attr('stroke', '#ffffff')
      .attr('stroke-opacity', pulseActive ? (tier === 'critical' ? 0.74 : 0.48) : 0)
      .attr('stroke-width', tier === 'critical' ? 1.8 : 1.35)
      .attr('stroke-linecap', 'round')
      .attr(
        'class',
        pulseActive
          ? tier === 'critical'
            ? 'mini-signal-wave dojo-hw-signal-wave-flow-fast'
            : 'mini-signal-wave dojo-hw-signal-wave-flow'
          : 'mini-signal-wave',
      )

    const tipG = stage.select<SVGGElement>('g.mini-tip-beacon')
    const auraClass =
      tier === 'critical'
        ? 'mini-tip-aura dojo-hw-radial-aura-critical'
        : tier === 'warning'
          ? 'mini-tip-aura dojo-hw-radial-aura-warning'
          : 'mini-tip-aura dojo-hw-radial-aura-nominal'
    const ringClass =
      tier === 'critical'
        ? 'mini-tip-ring dojo-hw-pulse-ring-critical'
        : tier === 'warning'
          ? 'mini-tip-ring dojo-hw-pulse-ring-warning'
          : 'mini-tip-ring dojo-hw-pulse-ring-nominal'

    tipG
      .select<SVGCircleElement>('circle.mini-tip-aura')
      .attr('r', tier === 'critical' ? 7 : 5.5)
      .attr('fill', activeColor)
      .attr('opacity', pulseActive ? 1 : 0)
      .attr('class', pulseActive ? auraClass : 'mini-tip-aura')

    tipG
      .select<SVGCircleElement>('circle.mini-tip-ring')
      .attr('r', tier === 'critical' ? 4.6 : 3.8)
      .attr('stroke', activeColor)
      .attr('stroke-width', 1.4)
      .attr('opacity', pulseActive ? 1 : 0)
      .attr('class', pulseActive ? ringClass : 'mini-tip-ring')

    tipG
      .select<SVGCircleElement>('circle.mini-tip-ring-delayed')
      .attr('r', 4.6)
      .attr('stroke', activeColor)
      .attr('stroke-width', 1.15)
      .attr('opacity', pulseActive && tier !== 'nominal' ? 1 : 0)
      .attr(
        'class',
        pulseActive && tier !== 'nominal'
          ? 'mini-tip-ring-delayed dojo-hw-pulse-ring-critical-delayed'
          : 'mini-tip-ring-delayed',
      )

    tipG
      .select<SVGCircleElement>('circle.mini-tip-core')
      .attr('r', 3)
      .attr('fill', activeColor)
      .attr('stroke', '#0f172a')
      .attr('stroke-width', 1.1)
      .attr('class', pulseActive ? 'mini-tip-core dojo-hw-beacon-core-live' : 'mini-tip-core')
  }, [signature, defsKey, thresholdPct, baseColor, tier, pulseActive])

  // Dedicated D3 curve geometry transition effect (never interrupted by mid-frame tier crossings)
  useEffect(() => {
    const el = miniSvgRef.current
    const currSamples = latestSamplesRef.current
    if (!el || currSamples.length < 2) return

    const width = 280
    const height = 46
    const padX = 4
    const padY = 5
    const plotW = width - padX * 2
    const plotH = height - padY * 2

    const svg = d3.select(el)
    const stage = ensureMiniSparklineStage(svg, defsKey, padX, plotW, height)

    const xScale = d3
      .scaleLinear()
      .domain([0, Math.max(1, currSamples.length - 1)])
      .range([padX, padX + plotW])
    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([padY + plotH, padY])

    const rawPrev = prevMiniSamplesRef.current
    const firstCurrentId = currSamples[0]?.sampleId
    const rawShift =
      rawPrev.length === currSamples.length && firstCurrentId
        ? rawPrev.findIndex((p) => p.sampleId === firstCurrentId)
        : -1
    const shiftCount = rawShift > 0 && rawShift <= 6 ? rawShift : 0

    const durationMs = shouldAnimateD3
      ? rawPrev.length === 0
        ? 580
        : transitionPacing === 'manual_action'
          ? 450
          : Math.min(2300, Math.max(640, Math.round(pollingIntervalMs * 0.78)))
      : 0

    const easeFn =
      rawPrev.length === 0 || transitionPacing === 'manual_action'
        ? d3.easeCubicOut
        : d3.easeSinInOut

    const clipRect = stage.select<SVGRectElement>('rect.mini-plot-clip-rect')
    if (shouldAnimateD3 && rawPrev.length === 0) {
      clipRect
        .interrupt()
        .attr('width', 0)
        .transition()
        .duration(durationMs)
        .ease(d3.easeCubicOut)
        .attr('width', plotW)
    } else {
      clipRect.interrupt().attr('width', plotW)
    }

    const slider = stage.select<SVGGElement>('g.mini-wave-slider')
    const areaPath = slider.select<SVGPathElement>('path.mini-area-path')
    const linePath = slider.select<SVGPathElement>('path.mini-line-path')
    const signalWavePath = slider.select<SVGPathElement>('path.mini-signal-wave')
    const tipG = stage.select<SVGGElement>('g.mini-tip-beacon')

    const latestVal = getResourceSampleValue(currSamples[currSamples.length - 1]!, resourceKey)
    const prevLatestVal =
      rawPrev.length > 0
        ? getResourceSampleValue(rawPrev[rawPrev.length - 1]!, resourceKey)
        : 0
    const tipX = xScale(currSamples.length - 1)

    const pointLineGen = d3
      .line<MonotoneXYPoint>()
      .x((pt) => pt.x)
      .y((pt) => pt.y)
      .curve(d3.curveMonotoneX)
    const pointAreaGen = d3
      .area<MonotoneXYPoint>()
      .x((pt) => pt.x)
      .y0(padY + plotH)
      .y1((pt) => pt.y)
      .curve(d3.curveMonotoneX)

    if (durationMs > 0 && shiftCount > 0) {
      slider.interrupt().attr('transform', 'translate(0, 0)')
      const extended = [...rawPrev.slice(0, shiftCount), ...currSamples]
      const prevN = rawPrev.length
      const prevTail = getResourceSampleValue(rawPrev[prevN - 1]!, resourceKey)
      const prevPrev =
        prevN >= 2 ? getResourceSampleValue(rawPrev[prevN - 2]!, resourceKey) : prevTail
      const slopeStep = prevTail - prevPrev

      const extValInterps = extended.map((s, extIdx) => {
        const targetV = getResourceSampleValue(s, resourceKey)
        if (extIdx < prevN) {
          return () => targetV
        }
        const stepsAhead = extIdx - (prevN - 1)
        const tangentContinuation = Math.max(
          0,
          Math.min(100, prevTail + slopeStep * stepsAhead),
        )
        const vInterp = d3.interpolateNumber(tangentContinuation, targetV)
        return (t: number) => vInterp(Math.min(1, t * 1.25))
      })

      const buildSlidingPts = (t: number): MonotoneXYPoint[] =>
        extended.map((_s, extIdx) => ({
          x: xScale(extIdx - t * shiftCount),
          y: yScale(extValInterps[extIdx]!(t)),
        }))

      areaPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => pointAreaGen(buildSlidingPts(t)) ?? '')
      linePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => pointLineGen(buildSlidingPts(t)) ?? '')
      signalWavePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => pointLineGen(buildSlidingPts(t)) ?? '')

      tipG
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('transform', () => (t) => {
          const pts = buildSlidingPts(t)
          const tipY = evaluateMonotoneAtX(pts, tipX)
          return `translate(${tipX}, ${tipY})`
        })
    } else if (durationMs > 0) {
      slider.interrupt().attr('transform', 'translate(0, 0)')

      const prevXScale = d3
        .scaleLinear()
        .domain([0, Math.max(1, rawPrev.length - 1)])
        .range([padX, padX + plotW])
      const prevById = new Map(
        rawPrev.map((p, idx) => [
          p.sampleId,
          { x: prevXScale(idx), v: getResourceSampleValue(p, resourceKey) },
        ]),
      )

      const pointInterps = currSamples.map((s, idx) => {
        const toX = xScale(idx)
        const toV = getResourceSampleValue(s, resourceKey)
        if (rawPrev.length === 0) {
          return {
            xFn: d3.interpolateNumber(toX, toX),
            vFn: d3.interpolateNumber(0, toV),
          }
        }
        const matched = prevById.get(s.sampleId)
        if (matched) {
          return {
            xFn: d3.interpolateNumber(matched.x, toX),
            vFn: d3.interpolateNumber(matched.v, toV),
          }
        }
        return {
          xFn: d3.interpolateNumber(padX + plotW, toX),
          vFn: d3.interpolateNumber(prevLatestVal, toV),
        }
      })

      const buildPoints = (t: number): MonotoneXYPoint[] =>
        pointInterps.map((p) => ({ x: p.xFn(t), y: yScale(p.vFn(t)) }))

      areaPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => pointAreaGen(buildPoints(t)) ?? '')
      linePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => pointLineGen(buildPoints(t)) ?? '')
      signalWavePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => pointLineGen(buildPoints(t)) ?? '')

      const lastPt = pointInterps[pointInterps.length - 1]!
      tipG
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('transform', () => (t) => `translate(${lastPt.xFn(t)}, ${yScale(lastPt.vFn(t))})`)
    } else {
      slider.interrupt().attr('transform', 'translate(0, 0)')
      const vals = currSamples.map((s) => getResourceSampleValue(s, resourceKey))
      const lineGen = d3
        .line<number>()
        .x((_v, idx) => xScale(idx))
        .y((v) => yScale(v))
        .curve(d3.curveMonotoneX)
      const areaGen = d3
        .area<number>()
        .x((_v, idx) => xScale(idx))
        .y0(padY + plotH)
        .y1((v) => yScale(v))
        .curve(d3.curveMonotoneX)

      const lineD = lineGen(vals) ?? ''
      areaPath.interrupt().attr('d', areaGen(vals) ?? '')
      linePath.interrupt().attr('d', lineD)
      signalWavePath.interrupt().attr('d', lineD)
      tipG.interrupt().attr('transform', `translate(${tipX}, ${yScale(latestVal)})`)
    }

    prevMiniSamplesRef.current = currSamples
  }, [
    signature,
    resourceKey,
    shouldAnimateD3,
    pollingIntervalMs,
    transitionPacing,
  ])

  if (samples.length < 2) return null

  return (
    <div className="pt-1">
      <svg
        ref={miniSvgRef}
        viewBox="0 0 280 46"
        aria-label={`Trend liniowy ${resourceKey.toUpperCase()} w czasie rzeczywistym`}
        className="w-full h-11 overflow-visible select-none"
      />
    </div>
  )
}

function snapshotToAnimatedMetrics(s: DojoHardwareTelemetrySample): AnimatedLiveMetricsState {
  return {
    cpuUtilizationPct: s.cpuUtilizationPct,
    cpuUserPct: s.cpuUserPct,
    cpuSystemPct: s.cpuSystemPct,
    cpuCoreLoadsPct: [...s.cpuCoreLoadsPct],
    gpuUtilizationPct: s.gpuUtilizationPct,
    gpuVramUsedMb: s.gpuVramUsedMb,
    gpuVramUtilizationPct: s.gpuVramUtilizationPct,
    gpuTemperatureCelsius: s.gpuTemperatureCelsius,
    gpuPowerDrawWatts: s.gpuPowerDrawWatts,
    ramUtilizationPct: s.ramUtilizationPct,
    ramUsedMb: s.ramUsedMb,
  }
}

const DEFAULT_GPU_WARNING_PCT = 85
const DEFAULT_GPU_CRITICAL_PCT = 90
const DEFAULT_RAM_WARNING_PCT = 85

interface ThresholdValidationResult {
  gpuWarnValue: number | null
  ramWarnValue: number | null
  gpuCritValue: number | null
  gpuWarnError: string | null
  ramWarnError: string | null
  gpuCritError: string | null
  isValid: boolean
}

function validateDojoThresholdDraft(
  gpuWarnRaw: string,
  ramWarnRaw: string,
  gpuCritRaw: string,
): ThresholdValidationResult {
  const parseWholePct = (raw: string): number | null => {
    const trimmed = raw.trim()
    if (!/^-?\d+$/.test(trimmed)) return null
    const parsed = Number.parseInt(trimmed, 10)
    return Number.isFinite(parsed) ? parsed : null
  }

  const gpuWarnValue = parseWholePct(gpuWarnRaw)
  const ramWarnValue = parseWholePct(ramWarnRaw)
  const gpuCritValue = parseWholePct(gpuCritRaw)

  let gpuWarnError: string | null = null
  let ramWarnError: string | null = null
  let gpuCritError: string | null = null

  if (gpuWarnValue === null || gpuWarnValue < 40 || gpuWarnValue > 98) {
    gpuWarnError = 'Podaj liczbę całkowitą z zakresu 40%–98%.'
  }
  if (ramWarnValue === null || ramWarnValue < 40 || ramWarnValue > 98) {
    ramWarnError = 'Podaj liczbę całkowitą z zakresu 40%–98%.'
  }
  if (gpuCritValue === null || gpuCritValue < 70 || gpuCritValue > 99) {
    gpuCritError = 'Podaj liczbę całkowitą z zakresu 70%–99%.'
  }

  if (
    gpuWarnError === null &&
    gpuCritError === null &&
    gpuWarnValue !== null &&
    gpuCritValue !== null &&
    gpuWarnValue >= gpuCritValue
  ) {
    gpuWarnError = `Próg ostrzegawczy GPU (${gpuWarnValue}%) musi być niższy od progu krytycznego (${gpuCritValue}%).`
  }

  return {
    gpuWarnValue,
    ramWarnValue,
    gpuCritValue,
    gpuWarnError,
    ramWarnError,
    gpuCritError,
    isValid: gpuWarnError === null && ramWarnError === null && gpuCritError === null,
  }
}

interface DojoGpuRamThresholdEditorSectionProps {
  config: DojoHardwareMonitorConfig
  currentGpuPct: number
  currentRamPct: number
  gpuInputRef: React.RefObject<HTMLInputElement | null>
  ramInputRef: React.RefObject<HTMLInputElement | null>
  onSaveThresholds: (patch: {
    gpuWarningThresholdPct: number
    ramWarningThresholdPct: number
    gpuCriticalAlertThresholdPct: number
  }) => Promise<boolean>
}

function DojoGpuRamThresholdEditorSection({
  config,
  currentGpuPct,
  currentRamPct,
  gpuInputRef,
  ramInputRef,
  onSaveThresholds,
}: DojoGpuRamThresholdEditorSectionProps) {
  const persistedGpuWarn = config.gpuWarningThresholdPct ?? DEFAULT_GPU_WARNING_PCT
  const persistedRamWarn = config.ramWarningThresholdPct ?? DEFAULT_RAM_WARNING_PCT
  const persistedGpuCrit = config.gpuCriticalAlertThresholdPct ?? DEFAULT_GPU_CRITICAL_PCT

  const [gpuWarnDraft, setGpuWarnDraft] = useState<string>(() => String(persistedGpuWarn))
  const [ramWarnDraft, setRamWarnDraft] = useState<string>(() => String(persistedRamWarn))
  const [gpuCritDraft, setGpuCritDraft] = useState<string>(() => String(persistedGpuCrit))
  const [isDirty, setIsDirty] = useState<boolean>(false)
  const [saving, setSaving] = useState<boolean>(false)
  const [localSaveError, setLocalSaveError] = useState<string | null>(null)

  // Keep draft inputs synchronized with backend config whenever operator has no unsaved edits
  useEffect(() => {
    if (isDirty) return
    setGpuWarnDraft(String(persistedGpuWarn))
    setRamWarnDraft(String(persistedRamWarn))
    setGpuCritDraft(String(persistedGpuCrit))
  }, [persistedGpuWarn, persistedRamWarn, persistedGpuCrit, isDirty])

  const validation = useMemo(
    () => validateDojoThresholdDraft(gpuWarnDraft, ramWarnDraft, gpuCritDraft),
    [gpuWarnDraft, ramWarnDraft, gpuCritDraft],
  )

  const hasChangesFromPersisted =
    validation.gpuWarnValue !== persistedGpuWarn ||
    validation.ramWarnValue !== persistedRamWarn ||
    validation.gpuCritValue !== persistedGpuCrit

  const isAlreadyAtDefaults =
    persistedGpuWarn === DEFAULT_GPU_WARNING_PCT &&
    persistedRamWarn === DEFAULT_RAM_WARNING_PCT &&
    persistedGpuCrit === DEFAULT_GPU_CRITICAL_PCT &&
    !isDirty

  const previewGpuWarn = validation.gpuWarnValue ?? persistedGpuWarn
  const previewRamWarn = validation.ramWarnValue ?? persistedRamWarn
  const previewGpuCrit = validation.gpuCritValue ?? persistedGpuCrit

  const gpuMarginPct = Number((previewGpuWarn - currentGpuPct).toFixed(1))
  const ramMarginPct = Number((previewRamWarn - currentRamPct).toFixed(1))

  function updateGpuWarn(nextVal: string) {
    setGpuWarnDraft(nextVal)
    setIsDirty(true)
    setLocalSaveError(null)
  }

  function updateRamWarn(nextVal: string) {
    setRamWarnDraft(nextVal)
    setIsDirty(true)
    setLocalSaveError(null)
  }

  function updateGpuCrit(nextVal: string) {
    setGpuCritDraft(nextVal)
    setIsDirty(true)
    setLocalSaveError(null)
  }

  function stepValue(
    currentRaw: string,
    fallback: number,
    delta: number,
    min: number,
    max: number,
  ): string {
    const parsed = Number.parseInt(currentRaw, 10)
    const base = Number.isFinite(parsed) ? parsed : fallback
    return String(Math.max(min, Math.min(max, base + delta)))
  }

  function handleDiscardDraft() {
    setGpuWarnDraft(String(persistedGpuWarn))
    setRamWarnDraft(String(persistedRamWarn))
    setGpuCritDraft(String(persistedGpuCrit))
    setIsDirty(false)
    setLocalSaveError(null)
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (
      !validation.isValid ||
      validation.gpuWarnValue === null ||
      validation.ramWarnValue === null ||
      validation.gpuCritValue === null
    ) {
      return
    }
    setSaving(true)
    setLocalSaveError(null)
    const ok = await onSaveThresholds({
      gpuWarningThresholdPct: validation.gpuWarnValue,
      ramWarningThresholdPct: validation.ramWarnValue,
      gpuCriticalAlertThresholdPct: validation.gpuCritValue,
    })
    setSaving(false)
    if (ok) {
      setIsDirty(false)
    } else {
      setLocalSaveError(
        'Zapisywanie limitów progów nie powiodło się. Wprowadzone wartości robocze zostały zachowane.',
      )
    }
  }

  async function handleRestoreDefaults() {
    setSaving(true)
    setLocalSaveError(null)
    const ok = await onSaveThresholds({
      gpuWarningThresholdPct: DEFAULT_GPU_WARNING_PCT,
      ramWarningThresholdPct: DEFAULT_RAM_WARNING_PCT,
      gpuCriticalAlertThresholdPct: DEFAULT_GPU_CRITICAL_PCT,
    })
    setSaving(false)
    if (ok) {
      setGpuWarnDraft(String(DEFAULT_GPU_WARNING_PCT))
      setRamWarnDraft(String(DEFAULT_RAM_WARNING_PCT))
      setGpuCritDraft(String(DEFAULT_GPU_CRITICAL_PCT))
      setIsDirty(false)
    } else {
      setLocalSaveError('Nie udało się przywrócić domyślnych progów GPU i RAM.')
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      aria-label="Edytor limitów ostrzegawczych progów GPU i pamięci RAM"
      className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3.5 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Sliders className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Edytor Limitów Ostrzegawczych Progów GPU i Pamięci RAM
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              · Aktywne limity: GPU {persistedGpuWarn}% (alarm &gt;{persistedGpuCrit}%) · RAM{' '}
              {persistedRamWarn}%
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Dostosuj progi ostrzegawcze dla akceleratora Tensor GPU oraz pamięci operacyjnej RAM
            środowiska Dojo. Zmiana aktualizuje alerty presji, linie referencyjne wykresów i stany
            pulsowania.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDirty && hasChangesFromPersisted && (
            <button
              type="button"
              disabled={saving}
              onClick={handleDiscardDraft}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Cofnij Zmiany</span>
            </button>
          )}

          <button
            type="button"
            disabled={saving || isAlreadyAtDefaults}
            title={
              isAlreadyAtDefaults
                ? 'Domyślne progi (GPU 85%, Alarm >90%, RAM 85%) są już aktywne'
                : 'Przywróć wartości domyślne (GPU 85%, Alarm >90%, RAM 85%)'
            }
            onClick={() => void handleRestoreDefaults()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Przywróć Domyślne</span>
          </button>

          <button
            type="submit"
            disabled={saving || !validation.isValid || !hasChangesFromPersisted}
            title={
              !validation.isValid
                ? 'Popraw zaznaczone wartości progów przed zapisem'
                : !hasChangesFromPersisted
                  ? 'Brak niezapisanych zmian limitów'
                  : 'Zapisz nowe progi ostrzegawcze GPU i RAM'
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Zapisywanie…' : 'Zapisz Limity Progów'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
        {/* 1. GPU Warning Threshold Field */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="dojo-gpu-warning-threshold-input"
              className="font-semibold text-slate-800 dark:text-slate-200"
            >
              Próg ostrzegawczy GPU (%)
            </label>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              Zakres: 40%–{Math.max(40, previewGpuCrit - 1)}%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              aria-label="Suwak progu ostrzegawczego GPU"
              type="range"
              min={40}
              max={98}
              step={1}
              value={Math.max(40, Math.min(98, previewGpuWarn))}
              onChange={(e) => updateGpuWarn(e.target.value)}
              className="w-full accent-indigo-600 cursor-pointer"
            />
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Zmniejsz próg ostrzegawczy GPU o 1 procent"
                onClick={() =>
                  updateGpuWarn(stepValue(gpuWarnDraft, persistedGpuWarn, -1, 40, 98))
                }
                className="w-6 h-7 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] font-mono text-xs hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                -
              </button>
              <input
                ref={gpuInputRef}
                id="dojo-gpu-warning-threshold-input"
                type="number"
                min={40}
                max={98}
                step={1}
                value={gpuWarnDraft}
                onChange={(e) => updateGpuWarn(e.target.value)}
                aria-invalid={Boolean(validation.gpuWarnError)}
                className={`w-16 h-7 px-2 rounded bg-white dark:bg-[#111827] border font-mono tabular-nums text-right text-xs ${
                  validation.gpuWarnError
                    ? 'border-red-500 text-red-700 dark:text-red-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                }`}
              />
              <button
                type="button"
                aria-label="Zwiększ próg ostrzegawczy GPU o 1 procent"
                onClick={() =>
                  updateGpuWarn(stepValue(gpuWarnDraft, persistedGpuWarn, 1, 40, 98))
                }
                className="w-6 h-7 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] font-mono text-xs hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
            <span>
              Bieżące GPU: {currentGpuPct.toFixed(1)}% ·{' '}
              <span
                className={
                  gpuMarginPct <= 0
                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              >
                {gpuMarginPct <= 0
                  ? `Przekroczono o ${Math.abs(gpuMarginPct).toFixed(1)}%`
                  : `Zapas ${gpuMarginPct.toFixed(1)}%`}
              </span>
            </span>
            <div className="inline-flex items-center gap-1">
              {[70, 78, 85].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => updateGpuWarn(String(preset))}
                  className={`px-1.5 py-0.5 rounded border text-[10px] whitespace-nowrap shrink-0 cursor-pointer ${
                    validation.gpuWarnValue === preset
                      ? 'border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>

          {validation.gpuWarnError && (
            <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">
              {validation.gpuWarnError}
            </p>
          )}
        </div>

        {/* 2. RAM Warning Threshold Field */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="dojo-ram-warning-threshold-input"
              className="font-semibold text-slate-800 dark:text-slate-200"
            >
              Próg ostrzegawczy pamięci RAM (%)
            </label>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              Zakres: 40%–98%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              aria-label="Suwak progu ostrzegawczego pamięci RAM"
              type="range"
              min={40}
              max={98}
              step={1}
              value={Math.max(40, Math.min(98, previewRamWarn))}
              onChange={(e) => updateRamWarn(e.target.value)}
              className="w-full accent-emerald-600 cursor-pointer"
            />
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Zmniejsz próg ostrzegawczy RAM o 1 procent"
                onClick={() =>
                  updateRamWarn(stepValue(ramWarnDraft, persistedRamWarn, -1, 40, 98))
                }
                className="w-6 h-7 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] font-mono text-xs hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                -
              </button>
              <input
                ref={ramInputRef}
                id="dojo-ram-warning-threshold-input"
                type="number"
                min={40}
                max={98}
                step={1}
                value={ramWarnDraft}
                onChange={(e) => updateRamWarn(e.target.value)}
                aria-invalid={Boolean(validation.ramWarnError)}
                className={`w-16 h-7 px-2 rounded bg-white dark:bg-[#111827] border font-mono tabular-nums text-right text-xs ${
                  validation.ramWarnError
                    ? 'border-red-500 text-red-700 dark:text-red-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                }`}
              />
              <button
                type="button"
                aria-label="Zwiększ próg ostrzegawczy RAM o 1 procent"
                onClick={() =>
                  updateRamWarn(stepValue(ramWarnDraft, persistedRamWarn, 1, 40, 98))
                }
                className="w-6 h-7 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] font-mono text-xs hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
            <span>
              Bieżący RAM: {currentRamPct.toFixed(1)}% ·{' '}
              <span
                className={
                  ramMarginPct <= 0
                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              >
                {ramMarginPct <= 0
                  ? `Przekroczono o ${Math.abs(ramMarginPct).toFixed(1)}%`
                  : `Zapas ${ramMarginPct.toFixed(1)}%`}
              </span>
            </span>
            <div className="inline-flex items-center gap-1">
              {[70, 80, 88].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => updateRamWarn(String(preset))}
                  className={`px-1.5 py-0.5 rounded border text-[10px] whitespace-nowrap shrink-0 cursor-pointer ${
                    validation.ramWarnValue === preset
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>

          {validation.ramWarnError && (
            <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">
              {validation.ramWarnError}
            </p>
          )}
        </div>

        {/* 3. Coupled Critical GPU Overload Ceiling Field */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="dojo-gpu-critical-threshold-input"
              className="font-semibold text-slate-800 dark:text-slate-200"
            >
              Próg krytycznego alarmu GPU (%)
            </label>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              Zakres: {Math.max(70, previewGpuWarn + 1)}%–99%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              aria-label="Suwak progu krytycznego alarmu GPU"
              type="range"
              min={70}
              max={99}
              step={1}
              value={Math.max(70, Math.min(99, previewGpuCrit))}
              onChange={(e) => updateGpuCrit(e.target.value)}
              className="w-full accent-red-600 cursor-pointer"
            />
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Zmniejsz próg krytycznego alarmu GPU o 1 procent"
                onClick={() =>
                  updateGpuCrit(stepValue(gpuCritDraft, persistedGpuCrit, -1, 70, 99))
                }
                className="w-6 h-7 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] font-mono text-xs hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                -
              </button>
              <input
                id="dojo-gpu-critical-threshold-input"
                type="number"
                min={70}
                max={99}
                step={1}
                value={gpuCritDraft}
                onChange={(e) => updateGpuCrit(e.target.value)}
                aria-invalid={Boolean(validation.gpuCritError)}
                className={`w-16 h-7 px-2 rounded bg-white dark:bg-[#111827] border font-mono tabular-nums text-right text-xs ${
                  validation.gpuCritError
                    ? 'border-red-500 text-red-700 dark:text-red-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                }`}
              />
              <button
                type="button"
                aria-label="Zwiększ próg krytycznego alarmu GPU o 1 procent"
                onClick={() =>
                  updateGpuCrit(stepValue(gpuCritDraft, persistedGpuCrit, 1, 70, 99))
                }
                className="w-6 h-7 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] font-mono text-xs hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
            <span>Wyzwalacz Web Audio + banera alarmowego</span>
            <div className="inline-flex items-center gap-1">
              {[88, 90, 95].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => updateGpuCrit(String(preset))}
                  className={`px-1.5 py-0.5 rounded border text-[10px] whitespace-nowrap shrink-0 cursor-pointer ${
                    validation.gpuCritValue === preset
                      ? 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>

          {validation.gpuCritError && (
            <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">
              {validation.gpuCritError}
            </p>
          )}
        </div>
      </div>

      {localSaveError && (
        <div
          role="alert"
          className="p-2.5 rounded-md bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300"
        >
          {localSaveError}
        </div>
      )}
    </form>
  )
}

function ensureCpuTrendStage(
  svg: d3.Selection<SVGSVGElement, unknown, null, undefined>,
  width: number,
  height: number,
) {
  let root = svg.select<SVGGElement>('g.dojo-cpu-trend-stage')
  if (root.empty()) {
    svg.selectAll('*').remove()
    const defs = svg.append('defs')
    const avgGrad = defs
      .append('linearGradient')
      .attr('id', 'dojo-cpu-trend-avg-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%')
    avgGrad.append('stop').attr('offset', '0%').attr('stop-color', '#0ea5e9').attr('stop-opacity', 0.26)
    avgGrad.append('stop').attr('offset', '100%').attr('stop-color', '#0ea5e9').attr('stop-opacity', 0.02)

    const envGrad = defs
      .append('linearGradient')
      .attr('id', 'dojo-cpu-trend-env-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%')
    envGrad.append('stop').attr('offset', '0%').attr('stop-color', '#38bdf8').attr('stop-opacity', 0.16)
    envGrad.append('stop').attr('offset', '100%').attr('stop-color', '#38bdf8').attr('stop-opacity', 0.03)

    root = svg.append('g').attr('class', 'dojo-cpu-trend-stage')
    root.append('g').attr('class', 'dojo-cpu-trend-grid')
    root.append('g').attr('class', 'dojo-cpu-trend-xaxis')
    root
      .append('path')
      .attr('class', 'dojo-cpu-trend-peak-band')
      .attr('fill', 'url(#dojo-cpu-trend-env-grad)')
    root
      .append('path')
      .attr('class', 'dojo-cpu-trend-avg-area')
      .attr('fill', 'url(#dojo-cpu-trend-avg-grad)')
    root
      .append('path')
      .attr('class', 'dojo-cpu-trend-sys-line')
      .attr('fill', 'none')
      .attr('stroke', '#14b8a6')
      .attr('stroke-width', 1.35)
      .attr('stroke-dasharray', '2 3')
      .attr('stroke-opacity', 0.85)
    root
      .append('path')
      .attr('class', 'dojo-cpu-trend-user-line')
      .attr('fill', 'none')
      .attr('stroke', '#6366f1')
      .attr('stroke-width', 1.45)
      .attr('stroke-dasharray', '4 3')
      .attr('stroke-opacity', 0.88)
    root
      .append('path')
      .attr('class', 'dojo-cpu-trend-avg-line')
      .attr('fill', 'none')
      .attr('stroke', '#0ea5e9')
      .attr('stroke-width', 2.4)
      .attr('stroke-linecap', 'round')
    root
      .append('line')
      .attr('class', 'dojo-cpu-trend-warn-line')
      .attr('stroke', '#f59e0b')
      .attr('stroke-width', 1.35)
      .attr('stroke-dasharray', '5 4')
      .attr('stroke-opacity', 0.85)
    root
      .append('text')
      .attr('class', 'dojo-cpu-trend-warn-label font-mono text-[9.5px] font-semibold')
      .attr('text-anchor', 'end')
      .attr('fill', '#d97706')
    root.append('g').attr('class', 'dojo-cpu-trend-points')
    root.append('g').attr('class', 'dojo-cpu-trend-live-beacon')
    root.append('g').attr('class', 'dojo-cpu-trend-crosshair')
  }
  svg.attr('viewBox', `0 0 ${width} ${height}`)
  return root
}

interface DojoCpuLoadTrendChartSectionProps {
  cpuWarnPct: number
  liveLatestSample: DojoHardwareTelemetrySample
  shouldAnimateD3: boolean
  pulseActive: boolean
  burstRefreshToken: number
  layoutMode?: 'inline' | 'fullscreen_dual' | 'fullscreen_single'
  onOpenFullscreen?: (triggerEl: HTMLButtonElement | null) => void
  onExitFullscreen?: () => void
  onSwitchToSingleFullscreen?: () => void
  onSwitchToDualFullscreen?: () => void
}

function DojoCpuLoadTrendChartSection({
  cpuWarnPct,
  liveLatestSample,
  shouldAnimateD3,
  pulseActive,
  burstRefreshToken,
  layoutMode = 'inline',
  onOpenFullscreen,
  onExitFullscreen,
  onSwitchToSingleFullscreen,
  onSwitchToDualFullscreen,
}: DojoCpuLoadTrendChartSectionProps) {
  const [cpuTrendRange, setCpuTrendRange] = useState<DojoCpuTrendTimeRange>('1h')
  const [trendReport, setTrendReport] = useState<DojoCpuLoadTrendReport | null>(null)
  const [trendLoading, setTrendLoading] = useState<boolean>(true)
  const [trendRefreshing, setTrendRefreshing] = useState<boolean>(false)
  const [trendError, setTrendError] = useState<string | null>(null)
  const [inspectedBucketIdx, setInspectedBucketIdx] = useState<number | null>(null)

  const trendSvgRef = useRef<SVGSVGElement | null>(null)
  const prevTrendBucketsRef = useRef<DojoCpuTrendBucketPoint[]>([])
  const prevTrendDimsKeyRef = useRef<string>('860x225')
  const abortRef = useRef<AbortController | null>(null)

  const trendDims = useMemo(() => {
    if (layoutMode === 'fullscreen_single') {
      return { width: 1240, height: 420 }
    }
    if (layoutMode === 'fullscreen_dual') {
      return { width: 1180, height: 280 }
    }
    return { width: 860, height: 225 }
  }, [layoutMode])

  const fetchCpuTrend = useCallback(
    async (targetRange: DojoCpuTrendTimeRange, initial = false) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      if (initial) {
        setTrendLoading(true)
      } else {
        setTrendRefreshing(true)
      }
      setTrendError(null)

      try {
        const data = await apiRequest<DojoCpuLoadTrendReport>(
          `/api/dojo/hardware-monitor/cpu-trend?range=${encodeURIComponent(targetRange)}`,
          { signal: controller.signal },
        )
        if (controller.signal.aborted) return
        setTrendReport(data)
      } catch (err) {
        if (controller.signal.aborted) return
        setTrendError(
          err instanceof Error
            ? err.message
            : 'Nie udało się pobrać szczegółowego trendu obciążenia CPU dla wybranego zakresu.',
        )
      } finally {
        if (!controller.signal.aborted) {
          setTrendLoading(false)
          setTrendRefreshing(false)
        }
      }
    },
    [],
  )

  useEffect(() => {
    void fetchCpuTrend(cpuTrendRange, trendReport === null)
    return () => {
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cpuTrendRange, cpuWarnPct, burstRefreshToken, fetchCpuTrend])

  // Anchor the rightmost ("Teraz") bucket to live telemetry ticks between full range refreshes
  const buckets = useMemo<DojoCpuTrendBucketPoint[]>(() => {
    if (!trendReport || trendReport.buckets.length === 0) return []
    return trendReport.buckets.map((b, idx, arr) => {
      if (idx !== arr.length - 1) {
        return {
          ...b,
          exceededWarning: b.avgCpuPct >= cpuWarnPct,
        }
      }
      const liveAvg = Number(
        ((b.avgCpuPct * 0.35 + liveLatestSample.cpuUtilizationPct * 0.65)).toFixed(1),
      )
      const livePeak = Number(
        Math.max(b.peakCpuPct, liveLatestSample.cpuUtilizationPct).toFixed(1),
      )
      const liveP95 = Number(Math.max(liveAvg, Math.min(livePeak, b.p95CpuPct)).toFixed(1))
      return {
        ...b,
        avgCpuPct: liveAvg,
        p95CpuPct: liveP95,
        peakCpuPct: livePeak,
        userCpuPct: liveLatestSample.cpuUserPct,
        systemCpuPct: liveLatestSample.cpuSystemPct,
        loadAvg1m: liveLatestSample.cpuLoadAvg1m,
        activeRunsCount: Math.max(b.activeRunsCount, liveLatestSample.activeDojoRunsCount),
        exceededWarning: liveAvg >= cpuWarnPct,
      }
    })
  }, [trendReport, liveLatestSample, cpuWarnPct])

  const liveBreachCount = useMemo(
    () => buckets.filter((b) => b.exceededWarning).length,
    [buckets],
  )

  // D3 geometry & smooth transition effect for 1h / 24h CPU load trend
  useEffect(() => {
    if (!trendSvgRef.current || buckets.length < 2) return
    const width = trendDims.width
    const height = trendDims.height
    const dimsKey = `${width}x${height}`
    const dimsChanged = prevTrendDimsKeyRef.current !== dimsKey
    prevTrendDimsKeyRef.current = dimsKey

    const pad = { top: 18, right: 20, bottom: 28, left: 38 }
    const svg = d3.select(trendSvgRef.current)
    const root = ensureCpuTrendStage(svg, width, height)

    const xScale = d3
      .scaleLinear()
      .domain([0, buckets.length - 1])
      .range([pad.left, width - pad.right])
    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([height - pad.bottom, pad.top])

    // Gridlines
    const gridG = root.select<SVGGElement>('g.dojo-cpu-trend-grid')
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

    // X-axis ticks (5 anchors inline, 9 high-granularity anchors in fullscreen)
    const xAxisG = root.select<SVGGElement>('g.dojo-cpu-trend-xaxis')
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

    // Warning threshold reference line
    const warnY = yScale(cpuWarnPct)
    root
      .select<SVGLineElement>('line.dojo-cpu-trend-warn-line')
      .attr('x1', pad.left)
      .attr('x2', width - pad.right)
      .attr('y1', warnY)
      .attr('y2', warnY)
    root
      .select<SVGTextElement>('text.dojo-cpu-trend-warn-label')
      .attr('x', width - pad.right - 4)
      .attr('y', Math.max(pad.top + 9, warnY - 4))
      .text(`Próg ostrzegawczy CPU ${cpuWarnPct}%`)

    const avgLineGen = d3
      .line<DojoCpuTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y((p) => yScale(p.avgCpuPct))
      .curve(d3.curveMonotoneX)

    const userLineGen = d3
      .line<DojoCpuTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y((p) => yScale(p.userCpuPct))
      .curve(d3.curveMonotoneX)

    const sysLineGen = d3
      .line<DojoCpuTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y((p) => yScale(p.systemCpuPct))
      .curve(d3.curveMonotoneX)

    const avgAreaGen = d3
      .area<DojoCpuTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y0(height - pad.bottom)
      .y1((p) => yScale(p.avgCpuPct))
      .curve(d3.curveMonotoneX)

    const peakBandGen = d3
      .area<DojoCpuTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y0((p) => yScale(p.avgCpuPct))
      .y1((p) => yScale(p.peakCpuPct))
      .curve(d3.curveMonotoneX)

    const prevBuckets = prevTrendBucketsRef.current
    const canTween =
      shouldAnimateD3 &&
      !dimsChanged &&
      prevBuckets.length === buckets.length &&
      prevBuckets.length >= 2

    const avgLineSel = root.select<SVGPathElement>('path.dojo-cpu-trend-avg-line')
    const userLineSel = root.select<SVGPathElement>('path.dojo-cpu-trend-user-line')
    const sysLineSel = root.select<SVGPathElement>('path.dojo-cpu-trend-sys-line')
    const avgAreaSel = root.select<SVGPathElement>('path.dojo-cpu-trend-avg-area')
    const peakBandSel = root.select<SVGPathElement>('path.dojo-cpu-trend-peak-band')

    avgLineSel.interrupt()
    userLineSel.interrupt()
    sysLineSel.interrupt()
    avgAreaSel.interrupt()
    peakBandSel.interrupt()

    const interpBucketsAt = (t: number): DojoCpuTrendBucketPoint[] =>
      buckets.map((curr, idx) => {
        const prev = prevBuckets[idx] ?? curr
        return {
          ...curr,
          avgCpuPct: prev.avgCpuPct + (curr.avgCpuPct - prev.avgCpuPct) * t,
          p95CpuPct: prev.p95CpuPct + (curr.p95CpuPct - prev.p95CpuPct) * t,
          peakCpuPct: prev.peakCpuPct + (curr.peakCpuPct - prev.peakCpuPct) * t,
          userCpuPct: prev.userCpuPct + (curr.userCpuPct - prev.userCpuPct) * t,
          systemCpuPct: prev.systemCpuPct + (curr.systemCpuPct - prev.systemCpuPct) * t,
        }
      })

    if (canTween) {
      const dur = 420
      avgLineSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => avgLineGen(interpBucketsAt(t)) ?? '')
      userLineSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => userLineGen(interpBucketsAt(t)) ?? '')
      sysLineSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => sysLineGen(interpBucketsAt(t)) ?? '')
      avgAreaSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => avgAreaGen(interpBucketsAt(t)) ?? '')
      peakBandSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => peakBandGen(interpBucketsAt(t)) ?? '')
    } else {
      avgLineSel.attr('d', avgLineGen(buckets) ?? '')
      userLineSel.attr('d', userLineGen(buckets) ?? '')
      sysLineSel.attr('d', sysLineGen(buckets) ?? '')
      avgAreaSel.attr('d', avgAreaGen(buckets) ?? '')
      peakBandSel.attr('d', peakBandGen(buckets) ?? '')
    }

    // Bucket markers (highlight warning breaches cleanly)
    const pointsG = root.select<SVGGElement>('g.dojo-cpu-trend-points')
    pointsG.selectAll('*').remove()
    buckets.forEach((b, idx) => {
      const cx = xScale(idx)
      const cy = yScale(b.avgCpuPct)
      pointsG
        .append('circle')
        .attr('cx', cx)
        .attr('cy', cy)
        .attr('r', b.exceededWarning ? 3.5 : 2.1)
        .attr('fill', b.exceededWarning ? '#f59e0b' : '#0ea5e9')
        .attr('stroke', b.exceededWarning ? '#78350f' : '#0f172a')
        .attr('stroke-width', b.exceededWarning ? 1.2 : 0.8)
    })

    // Live rightmost beacon
    const beaconG = root.select<SVGGElement>('g.dojo-cpu-trend-live-beacon')
    beaconG.selectAll('*').remove()
    const lastB = buckets[buckets.length - 1]
    if (lastB) {
      const lx = xScale(buckets.length - 1)
      const ly = yScale(lastB.avgCpuPct)
      if (pulseActive) {
        beaconG
          .append('circle')
          .attr('cx', lx)
          .attr('cy', ly)
          .attr('r', 5)
          .attr('fill', 'none')
          .attr('stroke', lastB.exceededWarning ? '#f59e0b' : '#0ea5e9')
          .attr('stroke-width', 1.5)
          .attr(
            'class',
            lastB.exceededWarning ? 'dojo-hw-pulse-ring-warning' : 'dojo-hw-pulse-ring-nominal',
          )
      }
      beaconG
        .append('circle')
        .attr('cx', lx)
        .attr('cy', ly)
        .attr('r', 4)
        .attr('fill', lastB.exceededWarning ? '#f59e0b' : '#0ea5e9')
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 1.4)
    }

    prevTrendBucketsRef.current = buckets
  }, [buckets, cpuWarnPct, shouldAnimateD3, pulseActive, trendDims.width, trendDims.height, layoutMode])

  // Hover / keyboard crosshair overlay
  useEffect(() => {
    if (!trendSvgRef.current) return
    const svg = d3.select(trendSvgRef.current)
    const crosshairG = svg.select<SVGGElement>('g.dojo-cpu-trend-crosshair')
    if (crosshairG.empty()) return
    crosshairG.selectAll('*').remove()

    if (inspectedBucketIdx === null || buckets.length < 2) return
    const clampedIdx = Math.max(0, Math.min(buckets.length - 1, inspectedBucketIdx))
    const pt = buckets[clampedIdx]
    if (!pt) return

    const width = trendDims.width
    const height = trendDims.height
    const pad = { top: 18, right: 20, bottom: 28, left: 38 }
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
      { val: pt.peakCpuPct, color: '#38bdf8', r: 3.4 },
      { val: pt.avgCpuPct, color: pt.exceededWarning ? '#f59e0b' : '#0ea5e9', r: 4.6 },
      { val: pt.userCpuPct, color: '#6366f1', r: 3.4 },
    ]
    for (const d of hoverDots) {
      crosshairG
        .append('circle')
        .attr('cx', cx)
        .attr('cy', yScale(d.val))
        .attr('r', d.r)
        .attr('fill', d.color)
        .attr('stroke', '#0f172a')
        .attr('stroke-width', 1.4)
    }
  }, [inspectedBucketIdx, buckets, trendDims.width, trendDims.height])

  const inspectedBucket =
    inspectedBucketIdx !== null && buckets[inspectedBucketIdx]
      ? buckets[inspectedBucketIdx]!
      : buckets[buckets.length - 1] ?? null

  return (
    <section
      aria-label="Szczegółowy wykres trendu obciążenia CPU z wyborem zakresu 1h i 24h"
      className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp className="w-4 h-4 text-sky-500 shrink-0" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Szczegółowy Wykres Trendu Obciążenia Procesora CPU (1h / 24h)
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              ·{' '}
              {cpuTrendRange === '1h'
                ? 'Ostatnia 1 godzina (25 okien co 2.5 min)'
                : 'Ostatnie 24 godziny (25 okien co 1 godz.)'}
              {trendRefreshing ? ' · Aktualizacja…' : ''}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Rozkład: Średnie CPU, Pasmo P95/Szczyt, User i System</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Próg ostrzegawczy CPU: {cpuWarnPct}%</span>
            {trendReport && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {trendReport.cpuLogicalCores} vCPU
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Wybór zakresu czasowego trendu obciążenia CPU"
            className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              aria-pressed={cpuTrendRange === '1h'}
              onClick={() => {
                setInspectedBucketIdx(null)
                setCpuTrendRange('1h')
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                cpuTrendRange === '1h'
                  ? 'bg-sky-600 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>Zakres 1h</span>
            </button>
            <button
              type="button"
              aria-pressed={cpuTrendRange === '24h'}
              onClick={() => {
                setInspectedBucketIdx(null)
                setCpuTrendRange('24h')
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                cpuTrendRange === '24h'
                  ? 'bg-sky-600 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>Zakres 24h</span>
            </button>
          </div>

          <button
            type="button"
            disabled={trendLoading || trendRefreshing}
            onClick={() => void fetchCpuTrend(cpuTrendRange, false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${trendRefreshing ? 'animate-spin' : ''}`} />
            <span>Odśwież</span>
          </button>

          {layoutMode === 'inline' && onOpenFullscreen && (
            <button
              type="button"
              aria-label="Otwórz szczegółowy wykres trendu obciążenia CPU w trybie pełnoekranowym"
              onClick={(e) => onOpenFullscreen(e.currentTarget)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Pełny Ekran</span>
            </button>
          )}

          {layoutMode === 'fullscreen_dual' && onSwitchToSingleFullscreen && (
            <button
              type="button"
              aria-label="Powiększ wykres trendu obciążenia CPU na cały ekran"
              onClick={onSwitchToSingleFullscreen}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Powiększ Wykres</span>
            </button>
          )}

          {layoutMode === 'fullscreen_single' && (
            <>
              {onSwitchToDualFullscreen && (
                <button
                  type="button"
                  onClick={onSwitchToDualFullscreen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Widok Podwójny</span>
                </button>
              )}
              {onExitFullscreen && (
                <button
                  type="button"
                  onClick={onExitFullscreen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Minimize2 className="w-3 h-3" />
                  <span>Zamknij Pełny Ekran</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Window Summary Metrics Row */}
      {trendReport && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-mono tabular-nums">
          <div className="space-y-0.5">
            <div className="text-[11px] font-sans text-slate-500">
              Średnie Obciążenie ({cpuTrendRange})
            </div>
            <div className="text-sm font-bold text-sky-600 dark:text-sky-400">
              {trendReport.summary.avgCpuPct.toFixed(1)}%{' '}
              <span className="text-[11px] font-normal text-slate-500">
                (min {trendReport.summary.minCpuPct.toFixed(1)}% · Δ{' '}
                {formatSignedDeltaPct(trendReport.summary.deltaFromWindowStartPct)})
              </span>
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-sans text-slate-500">
              Percentyl P95 / Szczyt ({cpuTrendRange})
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {trendReport.summary.p95CpuPct.toFixed(1)}% /{' '}
              <span className="text-sky-600 dark:text-sky-400">
                {trendReport.summary.peakCpuPct.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-sans text-slate-500">
              Rozkład User / System
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              <span className="text-indigo-600 dark:text-indigo-400">
                {trendReport.summary.avgUserPct.toFixed(1)}%
              </span>{' '}
              /{' '}
              <span className="text-teal-600 dark:text-teal-400">
                {trendReport.summary.avgSystemPct.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-sans text-slate-500">
              Śr. Load 1m · Przekroczenia Progu
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {trendReport.summary.avgLoad1m.toFixed(2)} ·{' '}
              <span
                className={
                  liveBreachCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              >
                {liveBreachCount} / {buckets.length}
              </span>
            </div>
          </div>
        </div>
      )}

      {trendError && (
        <div
          role="alert"
          className="p-3 rounded-md bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{trendError}</span>
          <button
            type="button"
            onClick={() => void fetchCpuTrend(cpuTrendRange, false)}
            className="px-2.5 py-1 rounded border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 text-red-800 dark:text-red-200 font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ponów Pobieranie
          </button>
        </div>
      )}

      {trendLoading && !trendReport ? (
        <div className="h-52 rounded bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
      ) : buckets.length < 2 ? (
        <div className="p-6 rounded border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
          Brak próbek historycznych obciążenia CPU w wybranym oknie czasowym.
        </div>
      ) : (
        <div className="space-y-2">
          {/* Interactive Bucket Inspector & Legend Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
            {inspectedBucket ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {inspectedBucketIdx !== null ? 'Inspekcja punktu:' : 'Bieżące okno:'}{' '}
                  {inspectedBucket.relativeLabel} ({inspectedBucket.label} UTC)
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-sky-600 dark:text-sky-400 font-semibold">
                  Śr. CPU: {inspectedBucket.avgCpuPct.toFixed(1)}%
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  P95 / Szczyt: {inspectedBucket.p95CpuPct.toFixed(1)}% /{' '}
                  {inspectedBucket.peakCpuPct.toFixed(1)}%
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  User / Sys: {inspectedBucket.userCpuPct.toFixed(1)}% /{' '}
                  {inspectedBucket.systemCpuPct.toFixed(1)}%
                </span>
                <span aria-hidden="true">·</span>
                <span>Load 1m: {inspectedBucket.loadAvg1m.toFixed(2)}</span>
                <span aria-hidden="true">·</span>
                <span>Sesje Dojo: {inspectedBucket.activeRunsCount}</span>
              </div>
            ) : (
              <span>Najedź kursorem lub użyj strzałek klawiatury na wykresie</span>
            )}

            <div className="flex flex-wrap items-center gap-3 text-[10.5px]">
              <span className="text-sky-600 dark:text-sky-400 font-semibold">— Średnie CPU</span>
              <span className="text-sky-500/80">▒ Pasmo Szczytu</span>
              <span className="text-indigo-500">-- CPU User</span>
              <span className="text-teal-500">·· CPU System</span>
              <span className="text-amber-600 dark:text-amber-400">-- Próg {cpuWarnPct}%</span>
            </div>
          </div>

          <div
            tabIndex={0}
            role="application"
            aria-label={`Interaktywny wykres trendu obciążenia CPU dla zakresu ${cpuTrendRange}. Użyj strzałek w lewo i w prawo, aby sprawdzić punkty czasowe.`}
            onKeyDown={(e) => {
              if (buckets.length < 2) return
              if (e.key === 'ArrowLeft') {
                e.preventDefault()
                setInspectedBucketIdx((prev) =>
                  prev === null ? buckets.length - 2 : Math.max(0, prev - 1),
                )
              } else if (e.key === 'ArrowRight') {
                e.preventDefault()
                setInspectedBucketIdx((prev) =>
                  prev === null ? buckets.length - 1 : Math.min(buckets.length - 1, prev + 1),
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
            className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <svg
              ref={trendSvgRef}
              viewBox={`0 0 ${trendDims.width} ${trendDims.height}`}
              className={`w-full ${
                layoutMode === 'fullscreen_single'
                  ? 'h-[54vh] min-h-[340px] max-h-[640px]'
                  : layoutMode === 'fullscreen_dual'
                    ? 'h-64 xl:h-72'
                    : 'h-52'
              } text-slate-700 dark:text-slate-300 select-none`}
              onMouseMove={(e) => {
                if (buckets.length < 2) return
                const rect = e.currentTarget.getBoundingClientRect()
                const padLeftRatio = 38 / trendDims.width
                const plotWidthRatio = (trendDims.width - 58) / trendDims.width
                const rawRatio = (e.clientX - rect.left) / Math.max(1, rect.width)
                const normalized = Math.max(
                  0,
                  Math.min(1, (rawRatio - padLeftRatio) / plotWidthRatio),
                )
                const idx = Math.min(
                  buckets.length - 1,
                  Math.max(0, Math.round(normalized * (buckets.length - 1))),
                )
                setInspectedBucketIdx(idx)
              }}
              onMouseLeave={() => setInspectedBucketIdx(null)}
            />
          </div>
        </div>
      )}
    </section>
  )
}

interface RamTrendMiniSparklineProps {
  buckets: DojoRamTrendBucketPoint[]
  ramTrendRange: DojoRamTrendTimeRange
  ramWarnPct: number
  shouldAnimateD3: boolean
  pulseActive: boolean
  loading: boolean
  error: string | null
  onRetry: () => void
  instanceSuffix?: string
}

function RamTrendMiniSparkline({
  buckets,
  ramTrendRange,
  ramWarnPct,
  shouldAnimateD3,
  pulseActive,
  loading,
  error,
  onRetry,
  instanceSuffix = 'card',
}: RamTrendMiniSparklineProps) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const prevValsRef = useRef<number[]>([])
  const gradId = `dojo-ram-card-trend-grad-${instanceSuffix}`

  useEffect(() => {
    if (!svgRef.current || buckets.length < 2) return
    const width = 280
    const height = 46
    const pad = { top: 4, right: 6, bottom: 4, left: 2 }
    const svg = d3.select(svgRef.current)

    let stage = svg.select<SVGGElement>('g.dojo-ram-mini-trend-stage')
    if (stage.empty()) {
      svg.selectAll('*').remove()
      const defs = svg.append('defs')
      const grad = defs
        .append('linearGradient')
        .attr('id', gradId)
        .attr('x1', '0%')
        .attr('y1', '0%')
        .attr('x2', '0%')
        .attr('y2', '100%')
      grad.append('stop').attr('offset', '0%').attr('stop-color', '#10b981').attr('stop-opacity', 0.28)
      grad.append('stop').attr('offset', '100%').attr('stop-color', '#10b981').attr('stop-opacity', 0.02)

      stage = svg.append('g').attr('class', 'dojo-ram-mini-trend-stage')
      stage
        .append('line')
        .attr('class', 'dojo-ram-mini-warn-line')
        .attr('stroke', '#f59e0b')
        .attr('stroke-width', 1)
        .attr('stroke-dasharray', '3 3')
        .attr('stroke-opacity', 0.8)
      stage
        .append('path')
        .attr('class', 'dojo-ram-mini-area')
        .attr('fill', `url(#${gradId})`)
      stage
        .append('path')
        .attr('class', 'dojo-ram-mini-peak-line')
        .attr('fill', 'none')
        .attr('stroke', '#34d399')
        .attr('stroke-width', 1.1)
        .attr('stroke-dasharray', '2 2')
        .attr('stroke-opacity', 0.75)
      stage
        .append('path')
        .attr('class', 'dojo-ram-mini-avg-line')
        .attr('fill', 'none')
        .attr('stroke', '#10b981')
        .attr('stroke-width', 1.9)
        .attr('stroke-linecap', 'round')
      stage.append('g').attr('class', 'dojo-ram-mini-tip')
    }

    const xScale = d3
      .scaleLinear()
      .domain([0, buckets.length - 1])
      .range([pad.left, width - pad.right])
    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([height - pad.bottom, pad.top])

    const warnY = yScale(ramWarnPct)
    stage
      .select<SVGLineElement>('line.dojo-ram-mini-warn-line')
      .attr('x1', pad.left)
      .attr('x2', width - pad.right)
      .attr('y1', warnY)
      .attr('y2', warnY)

    const avgVals = buckets.map((b) => b.avgRamPct)
    const peakVals = buckets.map((b) => b.peakRamPct)

    const lineGen = d3
      .line<number>()
      .x((_, i) => xScale(i))
      .y((v) => yScale(v))
      .curve(d3.curveMonotoneX)
    const areaGen = d3
      .area<number>()
      .x((_, i) => xScale(i))
      .y0(height - pad.bottom)
      .y1((v) => yScale(v))
      .curve(d3.curveMonotoneX)

    const areaSel = stage.select<SVGPathElement>('path.dojo-ram-mini-area')
    const peakSel = stage.select<SVGPathElement>('path.dojo-ram-mini-peak-line')
    const avgSel = stage.select<SVGPathElement>('path.dojo-ram-mini-avg-line')
    areaSel.interrupt()
    peakSel.interrupt()
    avgSel.interrupt()

    const prevVals = prevValsRef.current
    if (shouldAnimateD3 && prevVals.length === avgVals.length) {
      const interp = (t: number) =>
        avgVals.map((v, idx) => {
          const pv = prevVals[idx] ?? v
          return pv + (v - pv) * t
        })
      avgSel
        .transition()
        .duration(360)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => lineGen(interp(t)) ?? '')
      areaSel
        .transition()
        .duration(360)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => areaGen(interp(t)) ?? '')
      peakSel.attr('d', lineGen(peakVals) ?? '')
    } else {
      avgSel.attr('d', lineGen(avgVals) ?? '')
      areaSel.attr('d', areaGen(avgVals) ?? '')
      peakSel.attr('d', lineGen(peakVals) ?? '')
    }

    const tipG = stage.select<SVGGElement>('g.dojo-ram-mini-tip')
    tipG.selectAll('*').remove()
    const lastB = buckets[buckets.length - 1]
    if (lastB) {
      const lx = xScale(buckets.length - 1)
      const ly = yScale(lastB.avgRamPct)
      if (pulseActive) {
        tipG
          .append('circle')
          .attr('cx', lx)
          .attr('cy', ly)
          .attr('r', 4.5)
          .attr('fill', 'none')
          .attr('stroke', lastB.exceededWarning ? '#f59e0b' : '#10b981')
          .attr('stroke-width', 1.3)
          .attr(
            'class',
            lastB.exceededWarning ? 'dojo-hw-pulse-ring-warning' : 'dojo-hw-pulse-ring-nominal',
          )
      }
      tipG
        .append('circle')
        .attr('cx', lx)
        .attr('cy', ly)
        .attr('r', 3)
        .attr('fill', lastB.exceededWarning ? '#f59e0b' : '#10b981')
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 1.1)
    }

    prevValsRef.current = avgVals
  }, [buckets, ramWarnPct, shouldAnimateD3, pulseActive, gradId])

  if (loading && buckets.length < 2) {
    return <div className="h-11 rounded bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
  }

  if (error && buckets.length < 2) {
    return (
      <div className="h-11 px-2 rounded border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 flex items-center justify-between gap-2 text-[11px] text-red-700 dark:text-red-300">
        <span className="truncate">Błąd trendu RAM ({ramTrendRange})</span>
        <button
          type="button"
          onClick={onRetry}
          className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Ponów
        </button>
      </div>
    )
  }

  if (buckets.length < 2) return null

  return (
    <div className="pt-1">
      <svg
        ref={svgRef}
        viewBox="0 0 280 46"
        aria-label={`Trend zużycia pamięci RAM dla zakresu ${ramTrendRange}`}
        className="w-full h-11 overflow-visible select-none"
      />
    </div>
  )
}

function ensureRamTrendStage(
  svg: d3.Selection<SVGSVGElement, unknown, null, undefined>,
  width: number,
  height: number,
) {
  let root = svg.select<SVGGElement>('g.dojo-ram-trend-stage')
  if (root.empty()) {
    svg.selectAll('*').remove()
    const defs = svg.append('defs')
    const avgGrad = defs
      .append('linearGradient')
      .attr('id', 'dojo-ram-trend-avg-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%')
    avgGrad.append('stop').attr('offset', '0%').attr('stop-color', '#10b981').attr('stop-opacity', 0.26)
    avgGrad.append('stop').attr('offset', '100%').attr('stop-color', '#10b981').attr('stop-opacity', 0.02)

    const envGrad = defs
      .append('linearGradient')
      .attr('id', 'dojo-ram-trend-env-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%')
    envGrad.append('stop').attr('offset', '0%').attr('stop-color', '#34d399').attr('stop-opacity', 0.16)
    envGrad.append('stop').attr('offset', '100%').attr('stop-color', '#34d399').attr('stop-opacity', 0.03)

    root = svg.append('g').attr('class', 'dojo-ram-trend-stage')
    root.append('g').attr('class', 'dojo-ram-trend-grid')
    root.append('g').attr('class', 'dojo-ram-trend-xaxis')
    root
      .append('path')
      .attr('class', 'dojo-ram-trend-peak-band')
      .attr('fill', 'url(#dojo-ram-trend-env-grad)')
    root
      .append('path')
      .attr('class', 'dojo-ram-trend-avg-area')
      .attr('fill', 'url(#dojo-ram-trend-avg-grad)')
    root
      .append('path')
      .attr('class', 'dojo-ram-trend-rss-line')
      .attr('fill', 'none')
      .attr('stroke', '#0ea5e9')
      .attr('stroke-width', 1.35)
      .attr('stroke-dasharray', '2 3')
      .attr('stroke-opacity', 0.85)
    root
      .append('path')
      .attr('class', 'dojo-ram-trend-v8-line')
      .attr('fill', 'none')
      .attr('stroke', '#14b8a6')
      .attr('stroke-width', 1.45)
      .attr('stroke-dasharray', '4 3')
      .attr('stroke-opacity', 0.88)
    root
      .append('path')
      .attr('class', 'dojo-ram-trend-avg-line')
      .attr('fill', 'none')
      .attr('stroke', '#10b981')
      .attr('stroke-width', 2.4)
      .attr('stroke-linecap', 'round')
    root
      .append('line')
      .attr('class', 'dojo-ram-trend-warn-line')
      .attr('stroke', '#f59e0b')
      .attr('stroke-width', 1.35)
      .attr('stroke-dasharray', '5 4')
      .attr('stroke-opacity', 0.85)
    root
      .append('text')
      .attr('class', 'dojo-ram-trend-warn-label font-mono text-[9.5px] font-semibold')
      .attr('text-anchor', 'end')
      .attr('fill', '#d97706')
    root.append('g').attr('class', 'dojo-ram-trend-points')
    root.append('g').attr('class', 'dojo-ram-trend-live-beacon')
    root.append('g').attr('class', 'dojo-ram-trend-crosshair')
  }
  svg.attr('viewBox', `0 0 ${width} ${height}`)
  return root
}

interface DojoRamUsageTrendChartSectionProps {
  ramTrendRange: DojoRamTrendTimeRange
  onChangeRamTrendRange: (nextRange: DojoRamTrendTimeRange) => void
  trendReport: DojoRamUsageTrendReport | null
  buckets: DojoRamTrendBucketPoint[]
  trendLoading: boolean
  trendRefreshing: boolean
  trendError: string | null
  onRefresh: () => void
  ramWarnPct: number
  shouldAnimateD3: boolean
  pulseActive: boolean
  layoutMode?: 'inline' | 'fullscreen_dual' | 'fullscreen_single'
  onOpenFullscreen?: (triggerEl: HTMLButtonElement | null) => void
  onExitFullscreen?: () => void
  onSwitchToSingleFullscreen?: () => void
  onSwitchToDualFullscreen?: () => void
}

function DojoRamUsageTrendChartSection({
  ramTrendRange,
  onChangeRamTrendRange,
  trendReport,
  buckets,
  trendLoading,
  trendRefreshing,
  trendError,
  onRefresh,
  ramWarnPct,
  shouldAnimateD3,
  pulseActive,
  layoutMode = 'inline',
  onOpenFullscreen,
  onExitFullscreen,
  onSwitchToSingleFullscreen,
  onSwitchToDualFullscreen,
}: DojoRamUsageTrendChartSectionProps) {
  const [inspectedBucketIdx, setInspectedBucketIdx] = useState<number | null>(null)
  const trendSvgRef = useRef<SVGSVGElement | null>(null)
  const prevTrendBucketsRef = useRef<DojoRamTrendBucketPoint[]>([])
  const prevTrendDimsKeyRef = useRef<string>('860x225')

  const trendDims = useMemo(() => {
    if (layoutMode === 'fullscreen_single') {
      return { width: 1240, height: 420 }
    }
    if (layoutMode === 'fullscreen_dual') {
      return { width: 1180, height: 280 }
    }
    return { width: 860, height: 225 }
  }, [layoutMode])

  const liveBreachCount = useMemo(
    () => buckets.filter((b) => b.exceededWarning).length,
    [buckets],
  )

  // D3 geometry & smooth transition effect for 1h / 24h RAM usage trend
  useEffect(() => {
    if (!trendSvgRef.current || buckets.length < 2) return
    const width = trendDims.width
    const height = trendDims.height
    const dimsKey = `${width}x${height}`
    const dimsChanged = prevTrendDimsKeyRef.current !== dimsKey
    prevTrendDimsKeyRef.current = dimsKey

    const pad = { top: 18, right: 20, bottom: 28, left: 38 }
    const svg = d3.select(trendSvgRef.current)
    const root = ensureRamTrendStage(svg, width, height)

    const xScale = d3
      .scaleLinear()
      .domain([0, buckets.length - 1])
      .range([pad.left, width - pad.right])
    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([height - pad.bottom, pad.top])

    // Gridlines
    const gridG = root.select<SVGGElement>('g.dojo-ram-trend-grid')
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

    // X-axis ticks (5 anchors inline, 9 high-granularity anchors in fullscreen)
    const xAxisG = root.select<SVGGElement>('g.dojo-ram-trend-xaxis')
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

    // Warning threshold reference line
    const warnY = yScale(ramWarnPct)
    root
      .select<SVGLineElement>('line.dojo-ram-trend-warn-line')
      .attr('x1', pad.left)
      .attr('x2', width - pad.right)
      .attr('y1', warnY)
      .attr('y2', warnY)
    root
      .select<SVGTextElement>('text.dojo-ram-trend-warn-label')
      .attr('x', width - pad.right - 4)
      .attr('y', Math.max(pad.top + 9, warnY - 4))
      .text(`Próg ostrzegawczy RAM ${ramWarnPct}%`)

    const avgLineGen = d3
      .line<DojoRamTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y((p) => yScale(p.avgRamPct))
      .curve(d3.curveMonotoneX)

    const v8LineGen = d3
      .line<DojoRamTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y((p) => yScale(p.v8HeapUtilizationPct))
      .curve(d3.curveMonotoneX)

    const rssLineGen = d3
      .line<DojoRamTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y((p) => yScale(p.processRssPctOfRam))
      .curve(d3.curveMonotoneX)

    const avgAreaGen = d3
      .area<DojoRamTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y0(height - pad.bottom)
      .y1((p) => yScale(p.avgRamPct))
      .curve(d3.curveMonotoneX)

    const peakBandGen = d3
      .area<DojoRamTrendBucketPoint>()
      .x((_, i) => xScale(i))
      .y0((p) => yScale(p.avgRamPct))
      .y1((p) => yScale(p.peakRamPct))
      .curve(d3.curveMonotoneX)

    const prevBuckets = prevTrendBucketsRef.current
    const canTween =
      shouldAnimateD3 &&
      !dimsChanged &&
      prevBuckets.length === buckets.length &&
      prevBuckets.length >= 2

    const avgLineSel = root.select<SVGPathElement>('path.dojo-ram-trend-avg-line')
    const v8LineSel = root.select<SVGPathElement>('path.dojo-ram-trend-v8-line')
    const rssLineSel = root.select<SVGPathElement>('path.dojo-ram-trend-rss-line')
    const avgAreaSel = root.select<SVGPathElement>('path.dojo-ram-trend-avg-area')
    const peakBandSel = root.select<SVGPathElement>('path.dojo-ram-trend-peak-band')

    avgLineSel.interrupt()
    v8LineSel.interrupt()
    rssLineSel.interrupt()
    avgAreaSel.interrupt()
    peakBandSel.interrupt()

    const interpBucketsAt = (t: number): DojoRamTrendBucketPoint[] =>
      buckets.map((curr, idx) => {
        const prev = prevBuckets[idx] ?? curr
        return {
          ...curr,
          avgRamPct: prev.avgRamPct + (curr.avgRamPct - prev.avgRamPct) * t,
          p95RamPct: prev.p95RamPct + (curr.p95RamPct - prev.p95RamPct) * t,
          peakRamPct: prev.peakRamPct + (curr.peakRamPct - prev.peakRamPct) * t,
          v8HeapUtilizationPct:
            prev.v8HeapUtilizationPct + (curr.v8HeapUtilizationPct - prev.v8HeapUtilizationPct) * t,
          processRssPctOfRam:
            prev.processRssPctOfRam + (curr.processRssPctOfRam - prev.processRssPctOfRam) * t,
        }
      })

    if (canTween) {
      const dur = 420
      avgLineSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => avgLineGen(interpBucketsAt(t)) ?? '')
      v8LineSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => v8LineGen(interpBucketsAt(t)) ?? '')
      rssLineSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => rssLineGen(interpBucketsAt(t)) ?? '')
      avgAreaSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => avgAreaGen(interpBucketsAt(t)) ?? '')
      peakBandSel
        .transition()
        .duration(dur)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => peakBandGen(interpBucketsAt(t)) ?? '')
    } else {
      avgLineSel.attr('d', avgLineGen(buckets) ?? '')
      v8LineSel.attr('d', v8LineGen(buckets) ?? '')
      rssLineSel.attr('d', rssLineGen(buckets) ?? '')
      avgAreaSel.attr('d', avgAreaGen(buckets) ?? '')
      peakBandSel.attr('d', peakBandGen(buckets) ?? '')
    }

    // Bucket markers (highlight RAM warning breaches cleanly)
    const pointsG = root.select<SVGGElement>('g.dojo-ram-trend-points')
    pointsG.selectAll('*').remove()
    buckets.forEach((b, idx) => {
      const cx = xScale(idx)
      const cy = yScale(b.avgRamPct)
      pointsG
        .append('circle')
        .attr('cx', cx)
        .attr('cy', cy)
        .attr('r', b.exceededWarning ? 3.5 : 2.1)
        .attr('fill', b.exceededWarning ? '#f59e0b' : '#10b981')
        .attr('stroke', b.exceededWarning ? '#78350f' : '#0f172a')
        .attr('stroke-width', b.exceededWarning ? 1.2 : 0.8)
    })

    // Live rightmost beacon
    const beaconG = root.select<SVGGElement>('g.dojo-ram-trend-live-beacon')
    beaconG.selectAll('*').remove()
    const lastB = buckets[buckets.length - 1]
    if (lastB) {
      const lx = xScale(buckets.length - 1)
      const ly = yScale(lastB.avgRamPct)
      if (pulseActive) {
        beaconG
          .append('circle')
          .attr('cx', lx)
          .attr('cy', ly)
          .attr('r', 5)
          .attr('fill', 'none')
          .attr('stroke', lastB.exceededWarning ? '#f59e0b' : '#10b981')
          .attr('stroke-width', 1.5)
          .attr(
            'class',
            lastB.exceededWarning ? 'dojo-hw-pulse-ring-warning' : 'dojo-hw-pulse-ring-nominal',
          )
      }
      beaconG
        .append('circle')
        .attr('cx', lx)
        .attr('cy', ly)
        .attr('r', 4)
        .attr('fill', lastB.exceededWarning ? '#f59e0b' : '#10b981')
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 1.4)
    }

    prevTrendBucketsRef.current = buckets
  }, [buckets, ramWarnPct, shouldAnimateD3, pulseActive, trendDims.width, trendDims.height, layoutMode])

  // Hover / keyboard crosshair overlay
  useEffect(() => {
    if (!trendSvgRef.current) return
    const svg = d3.select(trendSvgRef.current)
    const crosshairG = svg.select<SVGGElement>('g.dojo-ram-trend-crosshair')
    if (crosshairG.empty()) return
    crosshairG.selectAll('*').remove()

    if (inspectedBucketIdx === null || buckets.length < 2) return
    const clampedIdx = Math.max(0, Math.min(buckets.length - 1, inspectedBucketIdx))
    const pt = buckets[clampedIdx]
    if (!pt) return

    const width = trendDims.width
    const height = trendDims.height
    const pad = { top: 18, right: 20, bottom: 28, left: 38 }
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
      { val: pt.peakRamPct, color: '#34d399', r: 3.4 },
      { val: pt.avgRamPct, color: pt.exceededWarning ? '#f59e0b' : '#10b981', r: 4.6 },
      { val: pt.v8HeapUtilizationPct, color: '#14b8a6', r: 3.4 },
    ]
    for (const d of hoverDots) {
      crosshairG
        .append('circle')
        .attr('cx', cx)
        .attr('cy', yScale(d.val))
        .attr('r', d.r)
        .attr('fill', d.color)
        .attr('stroke', '#0f172a')
        .attr('stroke-width', 1.4)
    }
  }, [inspectedBucketIdx, buckets, trendDims.width, trendDims.height])

  const inspectedBucket =
    inspectedBucketIdx !== null && buckets[inspectedBucketIdx]
      ? buckets[inspectedBucketIdx]!
      : buckets[buckets.length - 1] ?? null

  return (
    <section
      aria-label="Szczegółowy wykres trendu zużycia pamięci RAM z osobnym wyborem zakresu 1h i 24h"
      className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <HardDrive className="w-4 h-4 text-emerald-500 shrink-0" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Szczegółowy Wykres Trendu Zużycia Pamięci RAM i Sterty V8 (1h / 24h)
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              ·{' '}
              {ramTrendRange === '1h'
                ? 'Ostatnia 1 godzina (25 okien co 2.5 min)'
                : 'Ostatnie 24 godziny (25 okien co 1 godz.)'}
              {trendRefreshing ? ' · Aktualizacja…' : ''}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Rozkład: Średni RAM, Pasmo P95/Szczyt, Sterta V8 i Proces RSS</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Próg ostrzegawczy RAM: {ramWarnPct}%</span>
            {trendReport && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Pojemność: {trendReport.ramTotalMb} MB · Limit V8: {trendReport.v8HeapLimitMb} MB
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Osobny wybór zakresu czasowego 1h lub 24h dla wykresów zużycia pamięci RAM"
            className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              aria-pressed={ramTrendRange === '1h'}
              onClick={() => {
                setInspectedBucketIdx(null)
                onChangeRamTrendRange('1h')
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                ramTrendRange === '1h'
                  ? 'bg-emerald-600 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>RAM 1h</span>
            </button>
            <button
              type="button"
              aria-pressed={ramTrendRange === '24h'}
              onClick={() => {
                setInspectedBucketIdx(null)
                onChangeRamTrendRange('24h')
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                ramTrendRange === '24h'
                  ? 'bg-emerald-600 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>RAM 24h</span>
            </button>
          </div>

          <button
            type="button"
            disabled={trendLoading || trendRefreshing}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${trendRefreshing ? 'animate-spin' : ''}`} />
            <span>Odśwież</span>
          </button>

          {layoutMode === 'inline' && onOpenFullscreen && (
            <button
              type="button"
              aria-label="Otwórz szczegółowy wykres trendu zużycia pamięci RAM w trybie pełnoekranowym"
              onClick={(e) => onOpenFullscreen(e.currentTarget)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Pełny Ekran</span>
            </button>
          )}

          {layoutMode === 'fullscreen_dual' && onSwitchToSingleFullscreen && (
            <button
              type="button"
              aria-label="Powiększ wykres trendu zużycia pamięci RAM na cały ekran"
              onClick={onSwitchToSingleFullscreen}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Powiększ Wykres</span>
            </button>
          )}

          {layoutMode === 'fullscreen_single' && (
            <>
              {onSwitchToDualFullscreen && (
                <button
                  type="button"
                  onClick={onSwitchToDualFullscreen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Widok Podwójny</span>
                </button>
              )}
              {onExitFullscreen && (
                <button
                  type="button"
                  onClick={onExitFullscreen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Minimize2 className="w-3 h-3" />
                  <span>Zamknij Pełny Ekran</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Window Summary Metrics Row */}
      {trendReport && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-mono tabular-nums">
          <div className="space-y-0.5">
            <div className="text-[11px] font-sans text-slate-500">
              Średnie Zużycie RAM ({ramTrendRange})
            </div>
            <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
              {trendReport.summary.avgRamPct.toFixed(1)}%{' '}
              <span className="text-[11px] font-normal text-slate-500">
                ({trendReport.summary.avgRamUsedMb} MB · Δ{' '}
                {formatSignedDeltaPct(trendReport.summary.deltaFromWindowStartPct)})
              </span>
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-sans text-slate-500">
              Percentyl P95 / Szczyt ({ramTrendRange})
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {trendReport.summary.p95RamPct.toFixed(1)}% /{' '}
              <span className="text-emerald-600 dark:text-emerald-400">
                {trendReport.summary.peakRamPct.toFixed(1)}%
              </span>{' '}
              <span className="text-[11px] font-normal text-slate-500">
                ({trendReport.summary.peakRamUsedMb} MB)
              </span>
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-sans text-slate-500">
              Śr. Sterta V8 / Proces RSS
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              <span className="text-teal-600 dark:text-teal-400">
                {trendReport.summary.avgV8HeapUsedMb} MB
              </span>{' '}
              /{' '}
              <span className="text-sky-600 dark:text-sky-400">
                {trendReport.summary.avgProcessRssMb} MB
              </span>
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-sans text-slate-500">
              Min. RAM · Przekroczenia Progu
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {trendReport.summary.minRamPct.toFixed(1)}% ·{' '}
              <span
                className={
                  liveBreachCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              >
                {liveBreachCount} / {buckets.length}
              </span>
            </div>
          </div>
        </div>
      )}

      {trendError && (
        <div
          role="alert"
          className="p-3 rounded-md bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{trendError}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="px-2.5 py-1 rounded border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 text-red-800 dark:text-red-200 font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ponów Pobieranie
          </button>
        </div>
      )}

      {trendLoading && !trendReport ? (
        <div className="h-52 rounded bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
      ) : buckets.length < 2 ? (
        <div className="p-6 rounded border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
          Brak próbek historycznych zużycia pamięci RAM w wybranym oknie czasowym.
        </div>
      ) : (
        <div className="space-y-2">
          {/* Interactive Bucket Inspector & Legend Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
            {inspectedBucket ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {inspectedBucketIdx !== null ? 'Inspekcja punktu:' : 'Bieżące okno:'}{' '}
                  {inspectedBucket.relativeLabel} ({inspectedBucket.label} UTC)
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  Śr. RAM: {inspectedBucket.avgRamPct.toFixed(1)}% ({inspectedBucket.ramUsedMb} MB)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  P95 / Szczyt: {inspectedBucket.p95RamPct.toFixed(1)}% /{' '}
                  {inspectedBucket.peakRamPct.toFixed(1)}%
                  {trendReport
                    ? ` (${Math.round((inspectedBucket.peakRamPct / 100) * trendReport.ramTotalMb)} MB)`
                    : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Sterta V8: {inspectedBucket.v8HeapUsedMb} MB (
                  {inspectedBucket.v8HeapUtilizationPct.toFixed(1)}%)
                </span>
                <span aria-hidden="true">·</span>
                <span>RSS: {inspectedBucket.processRssMb} MB</span>
                <span aria-hidden="true">·</span>
                <span>Sesje Dojo: {inspectedBucket.activeRunsCount}</span>
              </div>
            ) : (
              <span>Najedź kursorem lub użyj strzałek klawiatury na wykresie</span>
            )}

            <div className="flex flex-wrap items-center gap-3 text-[10.5px]">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                — Średni RAM
              </span>
              <span className="text-emerald-500/80">▒ Pasmo Szczytu</span>
              <span className="text-teal-500">-- Sterta V8 (%)</span>
              <span className="text-sky-500">·· Proces RSS (%)</span>
              <span className="text-amber-600 dark:text-amber-400">-- Próg {ramWarnPct}%</span>
            </div>
          </div>

          <div
            tabIndex={0}
            role="application"
            aria-label={`Interaktywny wykres trendu zużycia pamięci RAM dla zakresu ${ramTrendRange}. Użyj strzałek w lewo i w prawo, aby sprawdzić punkty czasowe.`}
            onKeyDown={(e) => {
              if (buckets.length < 2) return
              if (e.key === 'ArrowLeft') {
                e.preventDefault()
                setInspectedBucketIdx((prev) =>
                  prev === null ? buckets.length - 2 : Math.max(0, prev - 1),
                )
              } else if (e.key === 'ArrowRight') {
                e.preventDefault()
                setInspectedBucketIdx((prev) =>
                  prev === null ? buckets.length - 1 : Math.min(buckets.length - 1, prev + 1),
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
            className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <svg
              ref={trendSvgRef}
              viewBox={`0 0 ${trendDims.width} ${trendDims.height}`}
              className={`w-full ${
                layoutMode === 'fullscreen_single'
                  ? 'h-[54vh] min-h-[340px] max-h-[640px]'
                  : layoutMode === 'fullscreen_dual'
                    ? 'h-64 xl:h-72'
                    : 'h-52'
              } text-slate-700 dark:text-slate-300 select-none`}
              onMouseMove={(e) => {
                if (buckets.length < 2) return
                const rect = e.currentTarget.getBoundingClientRect()
                const padLeftRatio = 38 / trendDims.width
                const plotWidthRatio = (trendDims.width - 58) / trendDims.width
                const rawRatio = (e.clientX - rect.left) / Math.max(1, rect.width)
                const normalized = Math.max(
                  0,
                  Math.min(1, (rawRatio - padLeftRatio) / plotWidthRatio),
                )
                const idx = Math.min(
                  buckets.length - 1,
                  Math.max(0, Math.round(normalized * (buckets.length - 1))),
                )
                setInspectedBucketIdx(idx)
              }}
              onMouseLeave={() => setInspectedBucketIdx(null)}
            />
          </div>
        </div>
      )}
    </section>
  )
}

const VRAM_MODEL_SLICE_PALETTE = [
  '#6366f1',
  '#0ea5e9',
  '#10b981',
  '#14b8a6',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
] as const

const FREE_VRAM_SLICE_ID = '__dojo_vram_free_headroom__'
const FREE_VRAM_SLICE_COLOR = '#475569'

type VramPieBasisMode = 'total_capacity' | 'allocated_only'

interface DojoVramPieSliceDatum {
  sliceId: string
  label: string
  shortModelId: string
  vramMb: number
  weightsMb: number
  kvCacheMb: number
  sharePct: number
  color: string
  isFreeHeadroom: boolean
  instance: DojoVramModelInstanceAllocation | null
}

function formatVramRoleLabel(role: DojoVramModelInstanceAllocation['role']): string {
  switch (role) {
    case 'dojo_active_worker':
      return 'Worker Ewaluacji Dojo'
    case 'warm_inference_pool':
      return 'Pula Ciepłej Inferencji'
    case 'embedding_rag_index':
      return 'Indeks Wektorowy RAG'
    case 'safety_guardrail':
      return 'Firewall & Audytor AST'
    case 'cuda_runtime_context':
      return 'Kontekst CUDA / PagedKV'
  }
}

function formatVramStatusLabel(status: DojoVramModelInstanceAllocation['status']): string {
  switch (status) {
    case 'active_inference':
      return 'Aktywna inferencja'
    case 'warm_standby':
      return 'Gotowość w VRAM'
    case 'kv_pinned':
      return 'Przypięty KV-Cache'
  }
}

function ensureVramPieStage(
  svg: d3.Selection<SVGSVGElement, unknown, null, undefined>,
  size: number,
) {
  let root = svg.select<SVGGElement>('g.dojo-vram-pie-stage')
  if (root.empty()) {
    svg.selectAll('*').remove()
    root = svg.append('g').attr('class', 'dojo-vram-pie-stage')
    root.append('g').attr('class', 'dojo-vram-pie-inner-weights')
    root.append('g').attr('class', 'dojo-vram-pie-slices')
    root.append('g').attr('class', 'dojo-vram-pie-center pointer-events-none')
  }
  svg.attr('viewBox', `0 0 ${size} ${size}`)
  root.attr('transform', `translate(${size / 2}, ${size / 2})`)
  return root
}

interface DojoVramModelAllocationPieChartSectionProps {
  instances: DojoVramModelInstanceAllocation[]
  summary: DojoVramAllocationSummary
  shouldAnimateD3: boolean
  refreshing: boolean
  refreshError: string | null
  compactingBusy: boolean
  onRefreshVram: () => void
  onCompactVram: () => void
  onSelectRun?: (runId: string) => void
  onFilterBreachHistoryByInstance?: (instanceId: string) => void
  layoutMode?: 'inline' | 'fullscreen_dual' | 'fullscreen_single'
  onOpenFullscreen?: (triggerEl: HTMLButtonElement | null) => void
  onExitFullscreen?: () => void
  onSwitchToSingleFullscreen?: () => void
  onSwitchToDualFullscreen?: () => void
}

function DojoVramModelAllocationPieChartSection({
  instances,
  summary,
  shouldAnimateD3,
  refreshing,
  refreshError,
  compactingBusy,
  onRefreshVram,
  onCompactVram,
  onSelectRun,
  onFilterBreachHistoryByInstance,
  layoutMode = 'inline',
  onOpenFullscreen,
  onExitFullscreen,
  onSwitchToSingleFullscreen,
  onSwitchToDualFullscreen,
}: DojoVramModelAllocationPieChartSectionProps) {
  const [pieBasisMode, setPieBasisMode] = useState<VramPieBasisMode>('total_capacity')
  const [hoveredSliceId, setHoveredSliceId] = useState<string | null>(null)
  const [pinnedSliceId, setPinnedSliceId] = useState<string | null>(null)

  const pieSvgRef = useRef<SVGSVGElement | null>(null)
  const prevAnglesRef = useRef<
    Map<string, { startAngle: number; endAngle: number; expandPx: number }>
  >(new Map())
  const hoveredSetterRef = useRef(setHoveredSliceId)
  hoveredSetterRef.current = setHoveredSliceId
  const pinnedToggleRef = useRef((sliceId: string) => {
    setPinnedSliceId((prev) => (prev === sliceId ? null : sliceId))
  })

  const chartSize = layoutMode === 'fullscreen_single' ? 340 : 276

  const sliceData = useMemo<DojoVramPieSliceDatum[]>(() => {
    const baseDenominator =
      pieBasisMode === 'total_capacity'
        ? Math.max(1, summary.gpuVramTotalMb)
        : Math.max(1, summary.gpuVramUsedMb)

    const modelSlices: DojoVramPieSliceDatum[] = instances.map((inst, idx) => ({
      sliceId: inst.instanceId,
      label: inst.instanceLabel,
      shortModelId: inst.modelId,
      vramMb: inst.allocatedVramMb,
      weightsMb: inst.weightsVramMb,
      kvCacheMb: inst.kvCacheVramMb,
      sharePct: Number(((inst.allocatedVramMb / baseDenominator) * 100).toFixed(1)),
      color: VRAM_MODEL_SLICE_PALETTE[idx % VRAM_MODEL_SLICE_PALETTE.length] ?? '#6366f1',
      isFreeHeadroom: false,
      instance: inst,
    }))

    if (pieBasisMode === 'total_capacity' && summary.gpuVramFreeMb > 0) {
      modelSlices.push({
        sliceId: FREE_VRAM_SLICE_ID,
        label: 'Wolna pula pamięci VRAM (Headroom)',
        shortModelId: 'Wolny VRAM',
        vramMb: summary.gpuVramFreeMb,
        weightsMb: 0,
        kvCacheMb: 0,
        sharePct: Number(((summary.gpuVramFreeMb / baseDenominator) * 100).toFixed(1)),
        color: FREE_VRAM_SLICE_COLOR,
        isFreeHeadroom: true,
        instance: null,
      })
    }

    return modelSlices
  }, [instances, pieBasisMode, summary.gpuVramFreeMb, summary.gpuVramTotalMb, summary.gpuVramUsedMb])

  const activeSliceId = hoveredSliceId ?? pinnedSliceId
  const activeSlice = useMemo(
    () => sliceData.find((s) => s.sliceId === activeSliceId) ?? null,
    [sliceData, activeSliceId],
  )
  const inspectedInstance = useMemo<DojoVramModelInstanceAllocation | null>(() => {
    if (activeSlice?.instance) return activeSlice.instance
    return instances[0] ?? null
  }, [activeSlice, instances])

  // Render D3 Pie / Donut Chart with smooth arc angle interpolation + inner Weights/KV-Cache ring
  useEffect(() => {
    if (!pieSvgRef.current || sliceData.length === 0) return
    const svg = d3.select(pieSvgRef.current)
    const root = ensureVramPieStage(svg, chartSize)

    const outerRadius = Math.round(chartSize * 0.42)
    const innerRadius = Math.round(chartSize * 0.265)
    const weightsRingOuter = innerRadius - 4
    const weightsRingInner = innerRadius - 10

    const pieGen = d3
      .pie<DojoVramPieSliceDatum>()
      .sort(null)
      .padAngle(0.018)
      .value((d) => Math.max(1, d.vramMb))

    const arcs = pieGen(sliceData)

    const slicesG = root.select<SVGGElement>('g.dojo-vram-pie-slices')
    const slicePaths = slicesG
      .selectAll<SVGPathElement, d3.PieArcDatum<DojoVramPieSliceDatum>>('path.dojo-vram-pie-arc')
      .data(arcs, (d) => d.data.sliceId)

    slicePaths.exit().interrupt().remove()

    const entered = slicePaths
      .enter()
      .append('path')
      .attr('class', 'dojo-vram-pie-arc cursor-pointer')
      .attr('stroke-linejoin', 'round')

    const merged = entered.merge(slicePaths)
    merged
      .attr('fill', (d) => d.data.color)
      .attr('fill-opacity', (d) => {
        if (d.data.isFreeHeadroom) {
          return activeSliceId === FREE_VRAM_SLICE_ID ? 0.55 : 0.24
        }
        if (!activeSliceId) return 0.94
        return d.data.sliceId === activeSliceId ? 1 : 0.48
      })
      .attr('stroke', (d) => (d.data.sliceId === activeSliceId ? '#f8fafc' : '#0f172a'))
      .attr('stroke-width', (d) => (d.data.sliceId === activeSliceId ? 2 : 1.1))
      .on('mouseenter', (_event, d) => {
        hoveredSetterRef.current(d.data.sliceId)
      })
      .on('mouseleave', () => {
        hoveredSetterRef.current(null)
      })
      .on('click', (_event, d) => {
        pinnedToggleRef.current(d.data.sliceId)
      })

    merged.interrupt()

    merged.each(function (d) {
      const targetExpand = d.data.sliceId === activeSliceId ? 6 : 0
      const prev = prevAnglesRef.current.get(d.data.sliceId) ?? {
        startAngle: d.startAngle,
        endAngle: d.endAngle,
        expandPx: targetExpand,
      }
      const nextState = {
        startAngle: d.startAngle,
        endAngle: d.endAngle,
        expandPx: targetExpand,
      }

      const buildPath = (st: { startAngle: number; endAngle: number; expandPx: number }) => {
        const arcGen = d3
          .arc()
          .innerRadius(innerRadius)
          .outerRadius(outerRadius + st.expandPx)
          .cornerRadius(4)
        return (
          arcGen({
            innerRadius,
            outerRadius: outerRadius + st.expandPx,
            startAngle: st.startAngle,
            endAngle: st.endAngle,
          }) ?? ''
        )
      }

      const pathSel = d3.select(this)
      if (
        shouldAnimateD3 &&
        (Math.abs(prev.startAngle - nextState.startAngle) > 0.002 ||
          Math.abs(prev.endAngle - nextState.endAngle) > 0.002 ||
          Math.abs(prev.expandPx - nextState.expandPx) > 0.2)
      ) {
        const interp = d3.interpolate(prev, nextState)
        pathSel
          .transition()
          .duration(360)
          .ease(d3.easeCubicOut)
          .attrTween('d', () => (t) => buildPath(interp(t)))
      } else {
        pathSel.attr('d', buildPath(nextState))
      }

      prevAnglesRef.current.set(d.data.sliceId, nextState)
    })

    // Prune stale keys from angle cache
    const validIds = new Set(sliceData.map((s) => s.sliceId))
    for (const key of Array.from(prevAnglesRef.current.keys())) {
      if (!validIds.has(key)) {
        prevAnglesRef.current.delete(key)
      }
    }

    // Inner concentric ring encoding Model Weights portion within each model instance's angular span
    const innerG = root.select<SVGGElement>('g.dojo-vram-pie-inner-weights')
    innerG.selectAll('*').remove()
    const weightsArcGen = d3
      .arc()
      .innerRadius(weightsRingInner)
      .outerRadius(weightsRingOuter)
      .cornerRadius(2)

    for (const a of arcs) {
      if (a.data.isFreeHeadroom || a.data.vramMb <= 0) continue
      const span = Math.max(0, a.endAngle - a.startAngle - 0.018)
      const weightsRatio = Math.max(0, Math.min(1, a.data.weightsMb / Math.max(1, a.data.vramMb)))
      const weightsEnd = a.startAngle + span * weightsRatio
      // Background track (KV-Cache portion)
      innerG
        .append('path')
        .attr(
          'd',
          weightsArcGen({
            innerRadius: weightsRingInner,
            outerRadius: weightsRingOuter,
            startAngle: a.startAngle,
            endAngle: a.startAngle + span,
          }) ?? '',
        )
        .attr('fill', a.data.color)
        .attr('fill-opacity', 0.22)
      // Foreground arc (Model Weights portion)
      innerG
        .append('path')
        .attr(
          'd',
          weightsArcGen({
            innerRadius: weightsRingInner,
            outerRadius: weightsRingOuter,
            startAngle: a.startAngle,
            endAngle: weightsEnd,
          }) ?? '',
        )
        .attr('fill', a.data.color)
        .attr('fill-opacity', 0.88)
    }

    // Center Donut Readout
    const centerG = root.select<SVGGElement>('g.dojo-vram-pie-center')
    centerG.selectAll('*').remove()

    const titleText = activeSlice
      ? activeSlice.shortModelId.length > 18
        ? `${activeSlice.shortModelId.slice(0, 17)}…`
        : activeSlice.shortModelId
      : 'Alokacja VRAM'
    const primaryValue = activeSlice
      ? `${activeSlice.vramMb} MB`
      : `${summary.gpuVramUsedMb} MB`
    const secondaryValue = activeSlice
      ? `${activeSlice.sharePct.toFixed(1)}% ${
          pieBasisMode === 'total_capacity' ? 'puli GPU' : 'aktywnego VRAM'
        }`
      : `${summary.gpuVramUtilizationPct.toFixed(1)}% z ${summary.gpuVramTotalMb} MB`
    const tertiaryValue = activeSlice
      ? activeSlice.isFreeHeadroom
        ? 'Dostępny zapas GPU'
        : `Wagi ${activeSlice.weightsMb} · KV ${activeSlice.kvCacheMb} MB`
      : `${summary.activeModelInstancesCount} instancji w pamięci`

    centerG
      .append('text')
      .attr('y', -22)
      .attr('text-anchor', 'middle')
      .attr('class', 'font-mono text-[10px] fill-current opacity-65')
      .text(titleText)

    centerG
      .append('text')
      .attr('y', 2)
      .attr('text-anchor', 'middle')
      .attr('class', 'font-mono text-[17px] font-bold fill-current')
      .text(primaryValue)

    centerG
      .append('text')
      .attr('y', 18)
      .attr('text-anchor', 'middle')
      .attr('class', 'font-mono text-[10px] font-semibold')
      .attr('fill', activeSlice ? activeSlice.color : '#6366f1')
      .text(secondaryValue)

    centerG
      .append('text')
      .attr('y', 33)
      .attr('text-anchor', 'middle')
      .attr('class', 'font-mono text-[9px] fill-current opacity-60')
      .text(tertiaryValue)
  }, [
    sliceData,
    activeSliceId,
    activeSlice,
    chartSize,
    shouldAnimateD3,
    pieBasisMode,
    summary.activeModelInstancesCount,
    summary.gpuVramTotalMb,
    summary.gpuVramUsedMb,
    summary.gpuVramUtilizationPct,
  ])

  return (
    <section
      aria-label="Wykres kołowy D3 rozkładu alokacji pamięci VRAM na poszczególne instancje modeli"
      className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <PieChart className="w-4 h-4 text-indigo-500 shrink-0" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Rozkład Alokacji Pamięci VRAM na Poszczególne Instancje Modeli (Wykres Kołowy D3.js)
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              · {summary.gpuVramUsedMb} / {summary.gpuVramTotalMb} MB ({summary.gpuVramUtilizationPct.toFixed(1)}%)
              {refreshing ? ' · Odświeżanie…' : ''}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Akcelerator: {summary.gpuDeviceName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Wagi modeli: {summary.totalWeightsVramMb} MB · PagedAttention KV-Cache:{' '}
              {summary.totalKvCacheVramMb} MB · Wolne: {summary.gpuVramFreeMb} MB
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Podstawa wykresu kołowego alokacji pamięci VRAM"
            className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              aria-pressed={pieBasisMode === 'total_capacity'}
              onClick={() => setPieBasisMode('total_capacity')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                pieBasisMode === 'total_capacity'
                  ? 'bg-indigo-600 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Całkowity VRAM (z wolną pulą)
            </button>
            <button
              type="button"
              aria-pressed={pieBasisMode === 'allocated_only'}
              onClick={() => setPieBasisMode('allocated_only')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                pieBasisMode === 'allocated_only'
                  ? 'bg-indigo-600 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Tylko Instancje Modeli
            </button>
          </div>

          <button
            type="button"
            disabled={compactingBusy}
            onClick={onCompactVram}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Zap className="w-3 h-3" />
            <span>Kompaktuj KV-Cache</span>
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={onRefreshVram}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Odśwież</span>
          </button>

          {layoutMode === 'inline' && onOpenFullscreen && (
            <button
              type="button"
              aria-label="Otwórz wykres kołowy alokacji pamięci VRAM w trybie pełnoekranowym"
              onClick={(e) => onOpenFullscreen(e.currentTarget)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Pełny Ekran</span>
            </button>
          )}

          {layoutMode === 'fullscreen_dual' && onSwitchToSingleFullscreen && (
            <button
              type="button"
              aria-label="Powiększ wykres kołowy alokacji pamięci VRAM na cały ekran"
              onClick={onSwitchToSingleFullscreen}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Powiększ Wykres</span>
            </button>
          )}

          {layoutMode === 'fullscreen_single' && (
            <>
              {onSwitchToDualFullscreen && (
                <button
                  type="button"
                  onClick={onSwitchToDualFullscreen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Wszystkie Wykresy</span>
                </button>
              )}
              {onExitFullscreen && (
                <button
                  type="button"
                  onClick={onExitFullscreen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Minimize2 className="w-3 h-3" />
                  <span>Zamknij Pełny Ekran</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {refreshError && (
        <div
          role="alert"
          className="p-3 rounded-md bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{refreshError}</span>
          <button
            type="button"
            onClick={onRefreshVram}
            className="px-2.5 py-1 rounded border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 text-red-800 dark:text-red-200 font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ponów Pobieranie
          </button>
        </div>
      )}

      {instances.length === 0 ? (
        <div className="p-6 rounded border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
          Brak załadowanych instancji modeli w pamięci VRAM akceleratora Dojo.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
          {/* Left: Interactive D3.js Pie / Donut Chart */}
          <div
            tabIndex={0}
            role="application"
            aria-label="Interaktywny wykres kołowy D3 alokacji pamięci VRAM per instancja modelu. Użyj strzałek w lewo i w prawo, aby przełączać wycinki modeli."
            onKeyDown={(e) => {
              if (sliceData.length === 0) return
              const currIdx = sliceData.findIndex((s) => s.sliceId === activeSliceId)
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault()
                const nextIdx = currIdx < 0 ? 0 : (currIdx + 1) % sliceData.length
                const nextSlice = sliceData[nextIdx]
                if (nextSlice) setPinnedSliceId(nextSlice.sliceId)
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault()
                const prevIdx =
                  currIdx <= 0 ? sliceData.length - 1 : (currIdx - 1) % sliceData.length
                const prevSlice = sliceData[prevIdx]
                if (prevSlice) setPinnedSliceId(prevSlice.sliceId)
              } else if (e.key === 'Home') {
                e.preventDefault()
                if (sliceData[0]) setPinnedSliceId(sliceData[0].sliceId)
              } else if (e.key === 'End') {
                e.preventDefault()
                const last = sliceData[sliceData.length - 1]
                if (last) setPinnedSliceId(last.sliceId)
              } else if (e.key === 'Escape') {
                setPinnedSliceId(null)
                setHoveredSliceId(null)
              }
            }}
            className="xl:col-span-5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3 flex flex-col items-center justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <svg
              ref={pieSvgRef}
              viewBox={`0 0 ${chartSize} ${chartSize}`}
              className={`w-full ${
                layoutMode === 'fullscreen_single'
                  ? 'max-w-[360px] h-80'
                  : 'max-w-[276px] h-64'
              } text-slate-800 dark:text-slate-100 select-none`}
            />

            <div className="w-full pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums text-slate-500">
              <span>Pierścień wewn.: Wagi modelu vs KV-Cache</span>
              <span>
                Największy udział: {summary.largestConsumerModelId} ({summary.largestConsumerVramMb}{' '}
                MB)
              </span>
            </div>
          </div>

          {/* Right: Per-Model Instance Allocation Table + Selected Instance Evidence Bar */}
          <div className="xl:col-span-7 flex flex-col justify-between gap-3">
            <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[10px] font-mono text-slate-500">
                    <th className="py-2 px-3">Instancja Modelu</th>
                    <th className="py-2 px-2">Kwantyzacja · Stan</th>
                    <th className="py-2 px-2 text-right">Wagi / KV-Cache</th>
                    <th className="py-2 px-2 text-right">Alokacja VRAM</th>
                    <th className="py-2 px-3 text-right">
                      {pieBasisMode === 'total_capacity' ? '% Całk. GPU' : '% Użytego'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {instances.map((inst, idx) => {
                    const color =
                      VRAM_MODEL_SLICE_PALETTE[idx % VRAM_MODEL_SLICE_PALETTE.length] ?? '#6366f1'
                    const isSelected = activeSliceId === inst.instanceId
                    const displayedShare =
                      pieBasisMode === 'total_capacity'
                        ? inst.shareOfTotalVramPct
                        : inst.shareOfUsedVramPct
                    return (
                      <tr
                        key={inst.instanceId}
                        onMouseEnter={() => setHoveredSliceId(inst.instanceId)}
                        onMouseLeave={() => setHoveredSliceId(null)}
                        onClick={() =>
                          setPinnedSliceId((prev) =>
                            prev === inst.instanceId ? null : inst.instanceId,
                          )
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-indigo-50/80 dark:bg-indigo-950/35'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            <svg
                              viewBox="0 0 12 12"
                              className="w-3 h-3 shrink-0"
                              aria-hidden="true"
                            >
                              <rect x={0} y={0} width={12} height={12} rx={3} fill={color} />
                            </svg>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[220px]">
                                {inst.instanceLabel}
                              </div>
                              <div className="text-[10.5px] text-slate-500 truncate max-w-[220px]">
                                {formatVramRoleLabel(inst.role)} · okno{' '}
                                <span className="font-mono tabular-nums">
                                  {Math.round(inst.contextWindowTokens / 1024)}k
                                </span>{' '}
                                tok.
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2 px-2 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <span className="font-semibold">{inst.quantization}</span> ·{' '}
                          <span className="font-sans text-slate-500">
                            {formatVramStatusLabel(inst.status)}
                          </span>
                        </td>
                        <td className="py-2 px-2 font-mono tabular-nums text-right text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {inst.weightsVramMb} / {inst.kvCacheVramMb} MB
                        </td>
                        <td className="py-2 px-2 font-mono tabular-nums text-right font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {inst.allocatedVramMb} MB
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                          {displayedShare.toFixed(1)}%
                        </td>
                      </tr>
                    )
                  })}
                  {pieBasisMode === 'total_capacity' && summary.gpuVramFreeMb > 0 && (
                    <tr
                      onMouseEnter={() => setHoveredSliceId(FREE_VRAM_SLICE_ID)}
                      onMouseLeave={() => setHoveredSliceId(null)}
                      onClick={() =>
                        setPinnedSliceId((prev) =>
                          prev === FREE_VRAM_SLICE_ID ? null : FREE_VRAM_SLICE_ID,
                        )
                      }
                      className={`cursor-pointer transition-colors ${
                        activeSliceId === FREE_VRAM_SLICE_ID
                          ? 'bg-slate-100 dark:bg-slate-800/70'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2">
                          <svg
                            viewBox="0 0 12 12"
                            className="w-3 h-3 shrink-0"
                            aria-hidden="true"
                          >
                            <rect
                              x={0}
                              y={0}
                              width={12}
                              height={12}
                              rx={3}
                              fill={FREE_VRAM_SLICE_COLOR}
                            />
                          </svg>
                          <span className="font-medium text-slate-600 dark:text-slate-400">
                            Wolna pamięć VRAM (dostępny zapas alokacji)
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-2 text-[11px] text-slate-500">Rezerwa Hosta GPU</td>
                      <td className="py-2 px-2 font-mono tabular-nums text-right text-[11px] text-slate-500">
                        —
                      </td>
                      <td className="py-2 px-2 font-mono tabular-nums text-right font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {summary.gpuVramFreeMb} MB
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-500 whitespace-nowrap">
                        {((summary.gpuVramFreeMb / Math.max(1, summary.gpuVramTotalMb)) * 100).toFixed(
                          1,
                        )}
                        %
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Selected Model Instance Inspector & Linked Dojo Runs */}
            {inspectedInstance && (
              <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {pinnedSliceId || hoveredSliceId ? 'Wybrana instancja:' : 'Dominująca instancja:'}{' '}
                      {inspectedInstance.instanceLabel}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      ID: {inspectedInstance.instanceId}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                    <span>Alokacja: {inspectedInstance.allocatedVramMb} MB</span>
                    <span aria-hidden="true">·</span>
                    <span>Wagi: {inspectedInstance.weightsVramMb} MB</span>
                    <span aria-hidden="true">·</span>
                    <span>KV-Cache: {inspectedInstance.kvCacheVramMb} MB</span>
                    <span aria-hidden="true">·</span>
                    <span>Udział użytego VRAM: {inspectedInstance.shareOfUsedVramPct.toFixed(1)}%</span>
                    <span aria-hidden="true">·</span>
                    <span>Aktywne sesje: {inspectedInstance.activeSessionsCount}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {onFilterBreachHistoryByInstance && (
                    <button
                      type="button"
                      onClick={() =>
                        onFilterBreachHistoryByInstance(inspectedInstance.instanceId)
                      }
                      className="px-2 py-1 text-[11px] font-medium rounded border border-rose-500/45 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Historia przekroczeń tej instancji
                    </button>
                  )}
                  {inspectedInstance.linkedRunIds.map((rId) => (
                    <button
                      key={rId}
                      type="button"
                      onClick={() => onSelectRun?.(rId)}
                      className="px-2 py-1 text-[11px] font-mono rounded border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Sesja {rId}
                    </button>
                  ))}
                  {pinnedSliceId && (
                    <button
                      type="button"
                      onClick={() => setPinnedSliceId(null)}
                      className="px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Wyczyść wybór
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

type VramAnimatedChartFilterMode = 'active_only' | 'all_instances'
type VramAnimatedChartViewMode = 'combined' | 'stacked_stream' | 'bars_split'

interface VramStackTabularRow {
  sampleIndex: number
  sampleId: string
  timestamp: string
  gpuVramUsedMb: number
  gpuVramTotalMb: number
  gpuVramFreeMb: number
  gpuVramUtilizationPct: number
  exceededCritical90: boolean
  valuesByInstanceId: Record<string, number>
}

interface DojoAnimatedVramModelAllocationChartSectionProps {
  history: DojoVramAllocationHistoryPoint[]
  instances: DojoVramModelInstanceAllocation[]
  summary: DojoVramAllocationSummary
  vramCriticalThresholdPct: number
  shouldAnimateD3: boolean
  pulseActive: boolean
  samplingBusy: boolean
  onSimulateVramOverload90: () => void
  onCompactVram: () => void
  onSelectRun?: (runId: string) => void
  layoutMode?: 'inline' | 'fullscreen_dual' | 'fullscreen_single'
  onOpenFullscreen?: (triggerEl: HTMLButtonElement | null) => void
  onExitFullscreen?: () => void
  onSwitchToSingleFullscreen?: () => void
  onSwitchToDualFullscreen?: () => void
}

function DojoAnimatedVramModelAllocationChartSection({
  history,
  instances,
  summary,
  vramCriticalThresholdPct,
  shouldAnimateD3,
  pulseActive,
  samplingBusy,
  onSimulateVramOverload90,
  onCompactVram,
  onSelectRun,
  layoutMode = 'inline',
  onOpenFullscreen,
  onExitFullscreen,
  onSwitchToSingleFullscreen,
  onSwitchToDualFullscreen,
}: DojoAnimatedVramModelAllocationChartSectionProps) {
  const [filterMode, setFilterMode] = useState<VramAnimatedChartFilterMode>('active_only')
  const [viewMode, setViewMode] = useState<VramAnimatedChartViewMode>('combined')
  const [focusedInstanceId, setFocusedInstanceId] = useState<string | null>(null)
  const [hoveredHistoryIdx, setHoveredHistoryIdx] = useState<number | null>(null)

  const streamSvgRef = useRef<SVGSVGElement | null>(null)
  const barsSvgRef = useRef<SVGSVGElement | null>(null)
  const prevLayerCoordsRef = useRef<Map<string, Array<[number, number]>>>(new Map())
  const prevTopLineRef = useRef<number[]>([])
  const prevBarMetricsRef = useRef<Map<string, { weightsW: number; kvW: number }>>(new Map())

  const colorByInstanceId = useMemo(() => {
    const map = new Map<string, string>()
    instances.forEach((inst, idx) => {
      map.set(
        inst.instanceId,
        VRAM_MODEL_SLICE_PALETTE[idx % VRAM_MODEL_SLICE_PALETTE.length] ?? '#6366f1',
      )
    })
    return map
  }, [instances])

  const filteredInstances = useMemo<DojoVramModelInstanceAllocation[]>(() => {
    if (filterMode === 'all_instances') return instances
    const active = instances.filter(
      (inst) => inst.status === 'active_inference' || inst.status === 'kv_pinned',
    )
    return active.length > 0 ? active : instances
  }, [instances, filterMode])

  useEffect(() => {
    if (
      focusedInstanceId &&
      !filteredInstances.some((inst) => inst.instanceId === focusedInstanceId)
    ) {
      setFocusedInstanceId(null)
    }
  }, [filteredInstances, focusedInstanceId])

  const normalizedHistory = useMemo<DojoVramAllocationHistoryPoint[]>(() => {
    if (history && history.length >= 2) return history
    const fallbackPoint: DojoVramAllocationHistoryPoint = {
      sampleId: 'vram-live-fallback-0',
      timestamp: new Date(Date.now() - 3000).toISOString(),
      gpuVramUsedMb: summary.gpuVramUsedMb,
      gpuVramTotalMb: summary.gpuVramTotalMb,
      gpuVramFreeMb: summary.gpuVramFreeMb,
      gpuVramUtilizationPct: summary.gpuVramUtilizationPct,
      exceededCritical90: summary.gpuVramUtilizationPct > vramCriticalThresholdPct,
      modelSlices: instances.map((inst) => ({
        instanceId: inst.instanceId,
        modelId: inst.modelId,
        instanceLabel: inst.instanceLabel,
        role: inst.role,
        status: inst.status,
        allocatedVramMb: inst.allocatedVramMb,
        weightsVramMb: inst.weightsVramMb,
        kvCacheVramMb: inst.kvCacheVramMb,
        shareOfTotalVramPct: inst.shareOfTotalVramPct,
      })),
    }
    return [
      fallbackPoint,
      {
        ...fallbackPoint,
        sampleId: 'vram-live-fallback-1',
        timestamp: new Date().toISOString(),
      },
    ]
  }, [history, instances, summary, vramCriticalThresholdPct])

  const stackKeys = useMemo(
    () => filteredInstances.map((inst) => inst.instanceId),
    [filteredInstances],
  )

  const tabularRows = useMemo<VramStackTabularRow[]>(() => {
    return normalizedHistory.map((pt, idx) => {
      const valuesByInstanceId: Record<string, number> = {}
      for (const key of stackKeys) {
        const matched = pt.modelSlices.find((s) => s.instanceId === key)
        valuesByInstanceId[key] = matched ? matched.allocatedVramMb : 0
      }
      return {
        sampleIndex: idx,
        sampleId: pt.sampleId,
        timestamp: pt.timestamp,
        gpuVramUsedMb: pt.gpuVramUsedMb,
        gpuVramTotalMb: pt.gpuVramTotalMb,
        gpuVramFreeMb: pt.gpuVramFreeMb,
        gpuVramUtilizationPct: pt.gpuVramUtilizationPct,
        exceededCritical90: pt.gpuVramUtilizationPct > vramCriticalThresholdPct,
        valuesByInstanceId,
      }
    })
  }, [normalizedHistory, stackKeys, vramCriticalThresholdPct])

  const inspectedHistoryIndex =
    hoveredHistoryIdx !== null && tabularRows[hoveredHistoryIdx]
      ? hoveredHistoryIdx
      : Math.max(0, tabularRows.length - 1)
  const inspectedPoint = normalizedHistory[inspectedHistoryIndex] ?? normalizedHistory[0]!
  const isVramOverThreshold = summary.gpuVramUtilizationPct > vramCriticalThresholdPct
  const criticalThresholdMb = Math.round(
    (vramCriticalThresholdPct / 100) * Math.max(1, summary.gpuVramTotalMb),
  )

  const streamDims = useMemo(() => {
    if (layoutMode === 'fullscreen_single') {
      return viewMode === 'stacked_stream'
        ? { width: 1180, height: 360 }
        : { width: 760, height: 320 }
    }
    if (layoutMode === 'fullscreen_dual') {
      return { width: 760, height: 260 }
    }
    return viewMode === 'stacked_stream'
      ? { width: 920, height: 245 }
      : { width: 640, height: 235 }
  }, [layoutMode, viewMode])

  // D3.js Animated Stacked Area & Top Contour Stream by Active Model
  useEffect(() => {
    const svgEl = streamSvgRef.current
    if (!svgEl || tabularRows.length < 2 || stackKeys.length === 0) return
    if (viewMode === 'bars_split') return

    const width = streamDims.width
    const height = streamDims.height
    const margin = { top: 18, right: 20, bottom: 26, left: 52 }
    const innerWidth = width - margin.left - margin.right
    const innerHeight = height - margin.top - margin.bottom
    const totalCapMb = Math.max(1024, summary.gpuVramTotalMb)

    const svg = d3.select(svgEl)
    svg.attr('viewBox', `0 0 ${width} ${height}`)

    let root = svg.select<SVGGElement>('g.dojo-vram-anim-stage')
    if (root.empty()) {
      svg.selectAll('*').remove()
      root = svg.append('g').attr('class', 'dojo-vram-anim-stage')
      root.append('g').attr('class', 'dojo-vram-anim-grid')
      root.append('g').attr('class', 'dojo-vram-anim-layers')
      root.append('path').attr('class', 'dojo-vram-anim-topline').attr('fill', 'none')
      root.append('g').attr('class', 'dojo-vram-anim-threshold')
      root.append('g').attr('class', 'dojo-vram-anim-overload-dots')
      root.append('g').attr('class', 'dojo-vram-anim-beacon')
      root.append('g').attr('class', 'dojo-vram-anim-crosshair pointer-events-none')
      root.append('g').attr('class', 'dojo-vram-anim-xlabels')
    }

    const xScale = d3
      .scaleLinear()
      .domain([0, Math.max(1, tabularRows.length - 1)])
      .range([margin.left, margin.left + innerWidth])

    const yScale = d3
      .scaleLinear()
      .domain([0, totalCapMb])
      .range([margin.top + innerHeight, margin.top])

    // Grid lines (25%, 50%, 75%, 100% of VRAM capacity)
    const gridG = root.select<SVGGElement>('g.dojo-vram-anim-grid')
    gridG.selectAll('*').remove()
    const pctTicks = [0.25, 0.5, 0.75, 1]
    for (const frac of pctTicks) {
      const mbVal = Math.round(totalCapMb * frac)
      const y = yScale(mbVal)
      gridG
        .append('line')
        .attr('x1', margin.left)
        .attr('x2', margin.left + innerWidth)
        .attr('y1', y)
        .attr('y2', y)
        .attr('stroke', 'currentColor')
        .attr('stroke-opacity', 0.12)
        .attr('stroke-dasharray', '2 2')

      gridG
        .append('text')
        .attr('x', margin.left - 6)
        .attr('y', y + 3)
        .attr('text-anchor', 'end')
        .attr('fill', 'currentColor')
        .attr('fill-opacity', 0.62)
        .attr('font-size', '9.5px')
        .attr('font-family', 'monospace')
        .text(`${(mbVal / 1024).toFixed(0)} GB`)
    }

    // Critical >90% VRAM threshold line
    const threshG = root.select<SVGGElement>('g.dojo-vram-anim-threshold')
    threshG.selectAll('*').remove()
    const critY = yScale(criticalThresholdMb)
    threshG
      .append('line')
      .attr('x1', margin.left)
      .attr('x2', margin.left + innerWidth)
      .attr('y1', critY)
      .attr('y2', critY)
      .attr('stroke', '#e11d48')
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', '5 3')
      .attr('stroke-opacity', 0.9)

    threshG
      .append('text')
      .attr('x', margin.left + innerWidth - 4)
      .attr('y', Math.max(margin.top + 10, critY - 4))
      .attr('text-anchor', 'end')
      .attr('fill', '#e11d48')
      .attr('font-size', '9.5px')
      .attr('font-family', 'monospace')
      .attr('font-weight', 'bold')
      .text(`ALARM VRAM >${vramCriticalThresholdPct}% (${criticalThresholdMb} MB)`)

    // D3 Stack generator across active model keys
    const stackGen = d3
      .stack<VramStackTabularRow, string>()
      .keys(stackKeys)
      .value((row, key) => row.valuesByInstanceId[key] ?? 0)
      .order(d3.stackOrderNone)
      .offset(d3.stackOffsetNone)

    const stackedSeries = stackGen(tabularRows)

    const pairAreaGen = d3
      .area<[number, number]>()
      .x((_pair, idx) => xScale(idx))
      .y0((pair) => yScale(pair[0]))
      .y1((pair) => yScale(pair[1]))
      .curve(d3.curveMonotoneX)

    const layersG = root.select<SVGGElement>('g.dojo-vram-anim-layers')
    const layerPaths = layersG
      .selectAll<SVGPathElement, d3.Series<VramStackTabularRow, string>>(
        'path.dojo-vram-stack-layer',
      )
      .data(stackedSeries, (s) => s.key)

    layerPaths.exit().interrupt().remove()

    const enteredLayers = layerPaths
      .enter()
      .append('path')
      .attr('class', 'dojo-vram-stack-layer cursor-pointer')

    const mergedLayers = enteredLayers.merge(layerPaths)
    const durationMs = shouldAnimateD3 ? 440 : 0

    mergedLayers
      .attr('fill', (s) => colorByInstanceId.get(s.key) ?? '#6366f1')
      .attr('fill-opacity', (s) => {
        if (!focusedInstanceId) return 0.72
        return s.key === focusedInstanceId ? 0.92 : 0.2
      })
      .attr('stroke', (s) => colorByInstanceId.get(s.key) ?? '#6366f1')
      .attr('stroke-width', (s) => (s.key === focusedInstanceId ? 1.8 : 0.9))
      .attr('stroke-opacity', (s) => (!focusedInstanceId || s.key === focusedInstanceId ? 0.95 : 0.3))
      .on('click', (_evt, s) => {
        setFocusedInstanceId((prev) => (prev === s.key ? null : s.key))
      })

    mergedLayers.interrupt()

    mergedLayers.each(function (s) {
      const targetCoords: Array<[number, number]> = s.map((pt) => [pt[0], pt[1]])
      const prevCoords = prevLayerCoordsRef.current.get(s.key)
      const fromCoords: Array<[number, number]> =
        prevCoords && prevCoords.length === targetCoords.length
          ? prevCoords
          : targetCoords.map((c) => [c[0], c[0]])

      const pathSel = d3.select(this)
      if (durationMs > 0) {
        const interp = d3.interpolate(fromCoords, targetCoords)
        pathSel
          .transition()
          .duration(durationMs)
          .ease(d3.easeCubicOut)
          .attrTween('d', () => (t) => pairAreaGen(interp(t)) ?? '')
      } else {
        pathSel.attr('d', pairAreaGen(targetCoords) ?? '')
      }
      prevLayerCoordsRef.current.set(s.key, targetCoords)
    })

    // Top total-VRAM contour line across stacked active models
    const topTotals = tabularRows.map((row) =>
      stackKeys.reduce((acc, k) => acc + (row.valuesByInstanceId[k] ?? 0), 0),
    )
    const prevTop =
      prevTopLineRef.current.length === topTotals.length
        ? prevTopLineRef.current
        : topTotals.map(() => 0)

    const topLineGen = d3
      .line<number>()
      .x((_val, idx) => xScale(idx))
      .y((val) => yScale(val))
      .curve(d3.curveMonotoneX)

    const topLineColor = isVramOverThreshold ? '#e11d48' : '#8b5cf6'
    const topLinePath = root.select<SVGPathElement>('path.dojo-vram-anim-topline')
    topLinePath
      .interrupt()
      .attr('stroke', topLineColor)
      .attr('stroke-width', isVramOverThreshold ? 2.5 : 2)

    if (durationMs > 0) {
      const topInterp = d3.interpolateArray(prevTop, topTotals)
      topLinePath
        .transition()
        .duration(durationMs)
        .ease(d3.easeCubicOut)
        .attrTween('d', () => (t) => topLineGen(topInterp(t) as number[]) ?? '')
    } else {
      topLinePath.attr('d', topLineGen(topTotals) ?? '')
    }
    prevTopLineRef.current = topTotals

    // Overload sample markers (>90% VRAM)
    const overloadG = root.select<SVGGElement>('g.dojo-vram-anim-overload-dots')
    overloadG.selectAll('*').remove()
    tabularRows.forEach((row, idx) => {
      const stackSum = topTotals[idx] ?? 0
      if (row.exceededCritical90 && idx < tabularRows.length - 1) {
        overloadG
          .append('circle')
          .attr('cx', xScale(idx))
          .attr('cy', yScale(stackSum))
          .attr('r', 3.4)
          .attr('fill', '#e11d48')
          .attr('stroke', '#ffffff')
          .attr('stroke-width', 1)
      }
    })

    // Live pulsing tip beacon at rightmost point
    const lastIdx = tabularRows.length - 1
    const tipX = xScale(lastIdx)
    const tipY = yScale(topTotals[lastIdx] ?? 0)
    const beaconG = root.select<SVGGElement>('g.dojo-vram-anim-beacon')
    beaconG.selectAll('*').remove()
    beaconG.attr('transform', `translate(${tipX}, ${tipY})`)

    if (pulseActive) {
      beaconG
        .append('circle')
        .attr('r', isVramOverThreshold ? 6.2 : 4.8)
        .attr('fill', 'none')
        .attr('stroke', topLineColor)
        .attr('stroke-width', isVramOverThreshold ? 2 : 1.5)
        .attr(
          'class',
          isVramOverThreshold ? 'dojo-hw-pulse-ring-critical' : 'dojo-hw-pulse-ring-nominal',
        )
    }
    beaconG
      .append('circle')
      .attr('r', isVramOverThreshold ? 4.4 : 3.8)
      .attr('fill', topLineColor)
      .attr('stroke', '#0f172a')
      .attr('stroke-width', 1.4)

    // X-axis timestamps
    const xLabelsG = root.select<SVGGElement>('g.dojo-vram-anim-xlabels')
    xLabelsG.selectAll('*').remove()
    const anchorIndices = Array.from(
      new Set([0, Math.floor(tabularRows.length / 2), tabularRows.length - 1]),
    )
    for (const idx of anchorIndices) {
      const row = tabularRows[idx]
      if (!row) continue
      xLabelsG
        .append('text')
        .attr('x', xScale(idx))
        .attr('y', height - 6)
        .attr(
          'text-anchor',
          idx === 0 ? 'start' : idx === tabularRows.length - 1 ? 'end' : 'middle',
        )
        .attr('fill', 'currentColor')
        .attr('fill-opacity', 0.62)
        .attr('font-size', '10px')
        .attr('font-family', 'monospace')
        .text(row.timestamp.slice(11, 19))
    }
  }, [
    tabularRows,
    stackKeys,
    streamDims.width,
    streamDims.height,
    summary.gpuVramTotalMb,
    criticalThresholdMb,
    vramCriticalThresholdPct,
    colorByInstanceId,
    focusedInstanceId,
    shouldAnimateD3,
    pulseActive,
    isVramOverThreshold,
    viewMode,
  ])

  // Hover / keyboard crosshair on stacked stream
  useEffect(() => {
    const svgEl = streamSvgRef.current
    if (!svgEl || tabularRows.length < 2 || viewMode === 'bars_split') return
    const crosshairG = d3
      .select(svgEl)
      .select<SVGGElement>('g.dojo-vram-anim-crosshair')
    if (crosshairG.empty()) return
    crosshairG.selectAll('*').remove()
    if (hoveredHistoryIdx === null || !tabularRows[hoveredHistoryIdx]) return

    const width = streamDims.width
    const height = streamDims.height
    const margin = { top: 18, right: 20, bottom: 26, left: 52 }
    const innerWidth = width - margin.left - margin.right
    const innerHeight = height - margin.top - margin.bottom

    const xScale = d3
      .scaleLinear()
      .domain([0, Math.max(1, tabularRows.length - 1)])
      .range([margin.left, margin.left + innerWidth])
    const cx = xScale(hoveredHistoryIdx)

    crosshairG
      .append('line')
      .attr('x1', cx)
      .attr('x2', cx)
      .attr('y1', margin.top)
      .attr('y2', margin.top + innerHeight)
      .attr('stroke', 'currentColor')
      .attr('stroke-opacity', 0.45)
      .attr('stroke-dasharray', '3 3')
  }, [hoveredHistoryIdx, tabularRows, streamDims.width, streamDims.height, viewMode])

  // D3.js Animated Horizontal Stacked Bars (Weights + KV-Cache MB per Active Model)
  useEffect(() => {
    const svgEl = barsSvgRef.current
    if (!svgEl || filteredInstances.length === 0 || viewMode === 'stacked_stream') return

    const width = 560
    const rowHeight = 46
    const topPad = 10
    const bottomPad = 10
    const height = topPad + filteredInstances.length * rowHeight + bottomPad
    const barLeft = 12
    const barRight = width - 14
    const maxBarWidth = barRight - barLeft

    const maxModelMb = Math.max(
      4096,
      ...filteredInstances.map((inst) => inst.allocatedVramMb),
      Math.round(summary.gpuVramTotalMb * 0.48),
    )
    const xScale = d3.scaleLinear().domain([0, maxModelMb]).range([0, maxBarWidth])

    const svg = d3.select(svgEl)
    svg.attr('viewBox', `0 0 ${width} ${height}`)

    let root = svg.select<SVGGElement>('g.dojo-vram-bars-stage')
    if (root.empty()) {
      svg.selectAll('*').remove()
      root = svg.append('g').attr('class', 'dojo-vram-bars-stage')
    }

    const rows = root
      .selectAll<SVGGElement, DojoVramModelInstanceAllocation>('g.dojo-vram-bar-row')
      .data(filteredInstances, (d) => d.instanceId)

    rows.exit().interrupt().remove()

    const entered = rows
      .enter()
      .append('g')
      .attr('class', 'dojo-vram-bar-row cursor-pointer')

    entered.append('text').attr('class', 'vram-bar-title')
    entered.append('text').attr('class', 'vram-bar-readout')
    entered.append('rect').attr('class', 'vram-bar-track')
    entered.append('rect').attr('class', 'vram-bar-weights')
    entered.append('rect').attr('class', 'vram-bar-kv')

    const merged = entered.merge(rows)
    const durationMs = shouldAnimateD3 ? 400 : 0

    merged
      .attr('transform', (_d, idx) => `translate(0, ${topPad + idx * rowHeight})`)
      .attr('opacity', (d) =>
        !focusedInstanceId || focusedInstanceId === d.instanceId ? 1 : 0.35,
      )
      .on('click', (_evt, d) => {
        setFocusedInstanceId((prev) => (prev === d.instanceId ? null : d.instanceId))
      })

    merged
      .select<SVGTextElement>('text.vram-bar-title')
      .attr('x', barLeft)
      .attr('y', 13)
      .attr('fill', 'currentColor')
      .attr('font-size', '11px')
      .attr('font-weight', '600')
      .text((d) => `${d.modelId} (${d.quantization} · ${formatVramStatusLabel(d.status)})`)

    merged
      .select<SVGTextElement>('text.vram-bar-readout')
      .attr('x', barRight)
      .attr('y', 13)
      .attr('text-anchor', 'end')
      .attr('fill', 'currentColor')
      .attr('fill-opacity', 0.85)
      .attr('font-size', '10.5px')
      .attr('font-family', 'monospace')
      .text(
        (d) =>
          `${d.allocatedVramMb} MB (${d.shareOfTotalVramPct}%) · W:${d.weightsVramMb} + KV:${d.kvCacheVramMb}`,
      )

    merged
      .select<SVGRectElement>('rect.vram-bar-track')
      .attr('x', barLeft)
      .attr('y', 20)
      .attr('width', maxBarWidth)
      .attr('height', 13)
      .attr('rx', 3)
      .attr('fill', 'currentColor')
      .attr('fill-opacity', 0.09)

    merged.each(function (d) {
      const color = colorByInstanceId.get(d.instanceId) ?? '#6366f1'
      const targetWeightsW = Math.max(2, xScale(d.weightsVramMb))
      const targetKvW = Math.max(0, xScale(d.kvCacheVramMb))
      const prev = prevBarMetricsRef.current.get(d.instanceId) ?? { weightsW: 0, kvW: 0 }

      const rowSel = d3.select(this)
      const weightsRect = rowSel
        .select<SVGRectElement>('rect.vram-bar-weights')
        .interrupt()
        .attr('x', barLeft)
        .attr('y', 20)
        .attr('height', 13)
        .attr('rx', 3)
        .attr('fill', color)
        .attr('fill-opacity', 0.92)

      const kvRect = rowSel
        .select<SVGRectElement>('rect.vram-bar-kv')
        .interrupt()
        .attr('y', 20)
        .attr('height', 13)
        .attr('rx', 2)
        .attr('fill', isVramOverThreshold ? '#f43f5e' : color)
        .attr('fill-opacity', isVramOverThreshold ? 0.85 : 0.52)

      if (durationMs > 0) {
        weightsRect
          .attr('width', prev.weightsW)
          .transition()
          .duration(durationMs)
          .ease(d3.easeCubicOut)
          .attr('width', targetWeightsW)

        kvRect
          .attr('x', barLeft + prev.weightsW)
          .attr('width', prev.kvW)
          .transition()
          .duration(durationMs)
          .ease(d3.easeCubicOut)
          .attr('x', barLeft + targetWeightsW)
          .attr('width', targetKvW)
      } else {
        weightsRect.attr('width', targetWeightsW)
        kvRect.attr('x', barLeft + targetWeightsW).attr('width', targetKvW)
      }

      prevBarMetricsRef.current.set(d.instanceId, {
        weightsW: targetWeightsW,
        kvW: targetKvW,
      })
    })
  }, [
    filteredInstances,
    colorByInstanceId,
    focusedInstanceId,
    shouldAnimateD3,
    summary.gpuVramTotalMb,
    isVramOverThreshold,
    viewMode,
  ])

  const focusedInstance = useMemo(
    () => filteredInstances.find((inst) => inst.instanceId === focusedInstanceId) ?? null,
    [filteredInstances, focusedInstanceId],
  )

  return (
    <section
      aria-label="Animowany wykres alokacji pamięci VRAM z podziałem na aktywne modele Dojo"
      className={`p-4 rounded-lg border space-y-3.5 ${
        isVramOverThreshold
          ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800'
          : layoutMode !== 'inline'
            ? 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800'
            : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Layers
              className={`w-4 h-4 shrink-0 ${
                isVramOverThreshold ? 'text-rose-500' : 'text-violet-500'
              }`}
            />
            <h3 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
              Animowany Wykres Alokacji VRAM z Podziałem na Aktywne Modele (D3.js Live)
            </h3>
            <span
              className={`text-xs font-mono tabular-nums font-semibold ${
                isVramOverThreshold
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-violet-600 dark:text-violet-400'
              }`}
            >
              · {summary.gpuVramUsedMb} / {summary.gpuVramTotalMb} MB (
              {summary.gpuVramUtilizationPct.toFixed(1)}%)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span>Aktywne modele w widoku: {filteredInstances.length}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Wagi: {summary.totalWeightsVramMb} MB · KV-Cache: {summary.totalKvCacheVramMb} MB
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Próg alarmowy VRAM: &gt;{vramCriticalThresholdPct}% ({criticalThresholdMb} MB)
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Active Models vs All Instances Filter */}
          <div
            role="group"
            aria-label="Filtr aktywnych modeli w animowanym wykresie VRAM"
            className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              aria-pressed={filterMode === 'active_only'}
              onClick={() => setFilterMode('active_only')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === 'active_only'
                  ? 'bg-violet-600 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Tylko Aktywne Modele
            </button>
            <button
              type="button"
              aria-pressed={filterMode === 'all_instances'}
              onClick={() => setFilterMode('all_instances')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === 'all_instances'
                  ? 'bg-violet-600 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Wszystkie Instancje ({instances.length})
            </button>
          </div>

          {/* Chart Visualization Mode */}
          <div
            role="group"
            aria-label="Tryb wizualizacji animowanego wykresu VRAM"
            className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'combined'}
              onClick={() => setViewMode('combined')}
              className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'combined'
                  ? 'bg-slate-900 dark:bg-slate-700 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Oba Widoki
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'stacked_stream'}
              onClick={() => setViewMode('stacked_stream')}
              className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'stacked_stream'
                  ? 'bg-slate-900 dark:bg-slate-700 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Strumień D3
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'bars_split'}
              onClick={() => setViewMode('bars_split')}
              className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'bars_split'
                  ? 'bg-slate-900 dark:bg-slate-700 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Paski Wagi + KV
            </button>
          </div>

          <button
            type="button"
            disabled={samplingBusy}
            onClick={onSimulateVramOverload90}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Testuj VRAM &gt;90%</span>
          </button>

          <button
            type="button"
            disabled={samplingBusy}
            onClick={onCompactVram}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Zwolnij KV-Cache</span>
          </button>

          {layoutMode === 'inline' && onOpenFullscreen && (
            <button
              type="button"
              onClick={(e) => onOpenFullscreen(e.currentTarget)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Pełny Ekran</span>
            </button>
          )}

          {layoutMode === 'fullscreen_dual' && onSwitchToSingleFullscreen && (
            <button
              type="button"
              onClick={onSwitchToSingleFullscreen}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Powiększ Wykres</span>
            </button>
          )}

          {layoutMode === 'fullscreen_single' && (
            <>
              {onSwitchToDualFullscreen && (
                <button
                  type="button"
                  onClick={onSwitchToDualFullscreen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Wszystkie Wykresy</span>
                </button>
              )}
              {onExitFullscreen && (
                <button
                  type="button"
                  onClick={onExitFullscreen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Minimize2 className="w-3 h-3" />
                  <span>Zamknij Pełny Ekran</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Interactive Active-Model Spotlight Filter Strip */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setFocusedInstanceId(null)}
          className={`px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap shrink-0 cursor-pointer ${
            focusedInstanceId === null
              ? 'bg-slate-900 dark:bg-slate-800 border-slate-900 dark:border-slate-700 text-white font-semibold'
              : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          Wszystkie w warstwie ({filteredInstances.length})
        </button>
        {filteredInstances.map((inst) => {
          const swatchColor = colorByInstanceId.get(inst.instanceId) ?? '#6366f1'
          const isSelected = focusedInstanceId === inst.instanceId
          return (
            <button
              key={inst.instanceId}
              type="button"
              onClick={() =>
                setFocusedInstanceId((prev) => (prev === inst.instanceId ? null : inst.instanceId))
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono tabular-nums rounded border whitespace-nowrap shrink-0 cursor-pointer ${
                isSelected
                  ? 'bg-violet-600/15 border-violet-500 text-violet-900 dark:text-violet-200 font-semibold'
                  : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <svg viewBox="0 0 10 10" className="w-2.5 h-2.5 shrink-0" aria-hidden="true">
                <rect width={10} height={10} rx={2} fill={swatchColor} />
              </svg>
              <span>{inst.modelId}</span>
              <span className="text-slate-500 dark:text-slate-400">{inst.allocatedVramMb} MB</span>
            </button>
          )
        })}
      </div>

      {/* Main Animated Charts Grid */}
      <div
        className={
          viewMode === 'combined'
            ? 'grid grid-cols-1 xl:grid-cols-12 gap-4 items-start'
            : 'grid grid-cols-1 gap-4'
        }
      >
        {/* 1. Animated D3 Stacked Area Time-Series Stream */}
        {viewMode !== 'bars_split' && (
          <div
            className={`${
              viewMode === 'combined' ? 'xl:col-span-7' : 'col-span-full'
            } p-3 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {hoveredHistoryIdx !== null ? 'Inspekcja próbki:' : 'Bieżąca próbka:'}{' '}
                  {inspectedPoint.timestamp.slice(11, 19)} UTC
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    inspectedPoint.gpuVramUtilizationPct > vramCriticalThresholdPct
                      ? 'text-rose-600 dark:text-rose-400 font-bold'
                      : 'text-violet-600 dark:text-violet-400 font-semibold'
                  }
                >
                  VRAM: {inspectedPoint.gpuVramUsedMb} / {inspectedPoint.gpuVramTotalMb} MB (
                  {inspectedPoint.gpuVramUtilizationPct.toFixed(1)}%)
                </span>
                <span aria-hidden="true">·</span>
                <span>Wolne: {inspectedPoint.gpuVramFreeMb} MB</span>
              </div>
              <span className="text-[10.5px] text-slate-500">
                Okno: {tabularRows.length} próbek
              </span>
            </div>

            <div
              tabIndex={0}
              role="application"
              aria-label="Animowany wykres warstwowy D3 alokacji VRAM na aktywne modele w czasie rzeczywistym. Użyj strzałek lewo i prawo do inspekcji próbek."
              onKeyDown={(e) => {
                if (tabularRows.length < 2) return
                if (e.key === 'ArrowLeft') {
                  e.preventDefault()
                  setHoveredHistoryIdx((prev) =>
                    prev === null ? tabularRows.length - 2 : Math.max(0, prev - 1),
                  )
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault()
                  setHoveredHistoryIdx((prev) =>
                    prev === null
                      ? tabularRows.length - 1
                      : Math.min(tabularRows.length - 1, prev + 1),
                  )
                } else if (e.key === 'Home') {
                  e.preventDefault()
                  setHoveredHistoryIdx(0)
                } else if (e.key === 'End') {
                  e.preventDefault()
                  setHoveredHistoryIdx(tabularRows.length - 1)
                } else if (e.key === 'Escape') {
                  setHoveredHistoryIdx(null)
                }
              }}
              className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B0F17] p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <svg
                ref={streamSvgRef}
                viewBox={`0 0 ${streamDims.width} ${streamDims.height}`}
                className={`w-full ${
                  layoutMode === 'fullscreen_single'
                    ? 'h-[44vh] min-h-[280px] max-h-[520px]'
                    : 'h-56'
                } text-slate-700 dark:text-slate-300 select-none`}
                onMouseMove={(e) => {
                  if (tabularRows.length < 2) return
                  const rect = e.currentTarget.getBoundingClientRect()
                  const padLeftRatio = 52 / streamDims.width
                  const plotWidthRatio = (streamDims.width - 72) / streamDims.width
                  const rawRatio = (e.clientX - rect.left) / Math.max(1, rect.width)
                  const relX = Math.max(
                    0,
                    Math.min(1, (rawRatio - padLeftRatio) / plotWidthRatio),
                  )
                  const idx = Math.min(
                    tabularRows.length - 1,
                    Math.max(0, Math.round(relX * (tabularRows.length - 1))),
                  )
                  setHoveredHistoryIdx(idx)
                }}
                onMouseLeave={() => setHoveredHistoryIdx(null)}
              />
            </div>

            {/* Per-Model Slice Readout at Inspected Sample */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {inspectedPoint.modelSlices
                .filter((ms) => stackKeys.includes(ms.instanceId))
                .map((ms) => {
                  const c = colorByInstanceId.get(ms.instanceId) ?? '#6366f1'
                  return (
                    <span key={ms.instanceId} className="inline-flex items-center gap-1">
                      <svg viewBox="0 0 8 8" className="w-2 h-2 shrink-0" aria-hidden="true">
                        <circle cx={4} cy={4} r={4} fill={c} />
                      </svg>
                      <span className="text-slate-800 dark:text-slate-200 font-semibold">
                        {ms.modelId}:
                      </span>
                      <span>
                        {ms.allocatedVramMb} MB ({ms.shareOfTotalVramPct}%)
                      </span>
                    </span>
                  )
                })}
            </div>
          </div>
        )}

        {/* 2. Animated D3 Horizontal Bars: Weights + KV-Cache per Active Model */}
        {viewMode !== 'stacked_stream' && (
          <div
            className={`${
              viewMode === 'combined' ? 'xl:col-span-5' : 'col-span-full'
            } p-3 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2.5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Podział Wagi + KV-Cache na Aktywne Modele
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                 Pełny kolor = Wagi · Jasny segment = KV-Cache
              </span>
            </div>

            <svg
              ref={barsSvgRef}
              className="w-full h-auto text-slate-800 dark:text-slate-200 select-none"
            />

            {focusedInstance && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Fokus modelu: {focusedInstance.instanceLabel}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    {formatVramRoleLabel(focusedInstance.role)} · Wagi{' '}
                    {focusedInstance.weightsVramMb} MB · KV-Cache {focusedInstance.kvCacheVramMb}{' '}
                    MB · Okno {focusedInstance.contextWindowTokens.toLocaleString('en-US')} tok
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {focusedInstance.linkedRunIds.map((rId) => (
                    <button
                      key={rId}
                      type="button"
                      onClick={() => onSelectRun?.(rId)}
                      className="px-2 py-1 text-[11px] font-mono rounded border border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Sesja {rId}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setFocusedInstanceId(null)}
                    className="px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Wyczyść fokus
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

export function DojoRealtimeHardwareMonitorPanel({
  refreshSignal = 0,
  onSelectRun,
}: DojoRealtimeHardwareMonitorPanelProps) {
  const [report, setReport] = useState<DojoRealtimeHardwareMonitorReport | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [samplingBusy, setSamplingBusy] = useState<boolean>(false)
  const [acknowledgingAlert, setAcknowledgingAlert] = useState<boolean>(false)
  const [acknowledgingVramAlert, setAcknowledgingVramAlert] = useState<boolean>(false)
  const [livePolling, setLivePolling] = useState<boolean>(true)
  const [pollingIntervalMs, setPollingIntervalMs] = useState<number>(3000)
  const [showThresholdEditor, setShowThresholdEditor] = useState<boolean>(true)
  const [showConfigPanel, setShowConfigPanel] = useState<boolean>(false)
  const [burstRefreshToken, setBurstRefreshToken] = useState<number>(0)
  const [hoveredSampleIndex, setHoveredSampleIndex] = useState<number | null>(null)
  const [animationMode, setAnimationMode] = useState<DojoHardwareAnimationMode>(() =>
    detectPrefersReducedMotion() ? 'instant' : 'fluid_d3_and_pulse',
  )
  const [focusedSeries, setFocusedSeries] = useState<'all' | 'cpu' | 'gpu' | 'ram'>('all')
  const [animatedMetrics, setAnimatedMetrics] = useState<AnimatedLiveMetricsState | null>(null)
  const [sampleDeltas, setSampleDeltas] = useState<{
    cpuDeltaPct: number
    gpuDeltaPct: number
    ramDeltaPct: number
  }>({ cpuDeltaPct: 0, gpuDeltaPct: 0, ramDeltaPct: 0 })
  const [spikeBursts, setSpikeBursts] = useState<{
    cpuSeq: number
    gpuSeq: number
    ramSeq: number
  }>({ cpuSeq: 0, gpuSeq: 0, ramSeq: 0 })
  const [transitionPacing, setTransitionPacing] = useState<
    'initial' | 'live_tick' | 'manual_action'
  >('initial')
  const [fullscreenTarget, setFullscreenTarget] =
    useState<DojoHardwareFullscreenChartTarget | null>(null)
  const [isNativeBrowserFullscreen, setIsNativeBrowserFullscreen] = useState<boolean>(false)
  const [ramTrendRange, setRamTrendRange] = useState<DojoRamTrendTimeRange>('1h')
  const [ramCardSparklineSource, setRamCardSparklineSource] = useState<'live' | 'trend'>('live')
  const [ramTrendReport, setRamTrendReport] = useState<DojoRamUsageTrendReport | null>(null)
  const [ramTrendLoading, setRamTrendLoading] = useState<boolean>(true)
  const [ramTrendRefreshing, setRamTrendRefreshing] = useState<boolean>(false)
  const [ramTrendError, setRamTrendError] = useState<string | null>(null)
  const [vramOverrideReport, setVramOverrideReport] =
    useState<DojoVramModelAllocationReport | null>(null)
  const [vramRefreshing, setVramRefreshing] = useState<boolean>(false)
  const [vramRefreshError, setVramRefreshError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionBanner, setActionBanner] = useState<string | null>(null)
  const [audioStatusNote, setAudioStatusNote] = useState<string | null>(null)
  const [vramAudioStatusNote, setVramAudioStatusNote] = useState<string | null>(null)
  const [vramBreachFilterInstanceId, setVramBreachFilterInstanceId] = useState<
    string | null
  >(null)

  const panelRootRef = useRef<HTMLDivElement | null>(null)
  const vramBreachSectionRef = useRef<HTMLDivElement | null>(null)
  const fullscreenWorkspaceRef = useRef<HTMLDivElement | null>(null)
  const fullscreenCloseBtnRef = useRef<HTMLButtonElement | null>(null)
  const lastFullscreenTriggerRef = useRef<HTMLButtonElement | null>(null)
  const enteredNativeFullscreenRef = useRef<boolean>(false)
  const ramTrendAbortRef = useRef<AbortController | null>(null)
  const prevMainDimsKeyRef = useRef<string>('760x215')
  const svgRef = useRef<SVGSVGElement | null>(null)
  const gpuThresholdInputRef = useRef<HTMLInputElement | null>(null)
  const ramThresholdInputRef = useRef<HTMLInputElement | null>(null)
  const inFlightRef = useRef<boolean>(false)
  const hasInitialFetchRef = useRef<boolean>(false)
  const lastLocalMutationAtRef = useRef<number>(0)
  const livePollingRef = useRef<boolean>(livePolling)
  livePollingRef.current = livePolling
  const prevSamplesRef = useRef<DojoHardwareTelemetrySample[]>([])
  const prevGpuStrokeRef = useRef<string>('#6366f1')
  const prevAnimatedMetricsRef = useRef<AnimatedLiveMetricsState | null>(null)
  const prevLiveSampleIdRef = useRef<string | null>(null)

  const enterDojoChartsFullscreen = useCallback(
    (target: DojoHardwareFullscreenChartTarget, triggerEl?: HTMLButtonElement | null) => {
      if (triggerEl) {
        lastFullscreenTriggerRef.current = triggerEl
      }
      setFullscreenTarget(target)
      const wsEl = fullscreenWorkspaceRef.current
      if (wsEl && typeof wsEl.requestFullscreen === 'function' && !document.fullscreenElement) {
        void wsEl
          .requestFullscreen()
          .then(() => {
            enteredNativeFullscreenRef.current = true
            setIsNativeBrowserFullscreen(true)
          })
          .catch(() => {
            // Restricted preview iframe Permissions-Policy fallback: fixed inset-0 z-50 workspace remains active
            setIsNativeBrowserFullscreen(false)
          })
      }
      window.requestAnimationFrame(() => {
        fullscreenCloseBtnRef.current?.focus()
      })
    },
    [],
  )

  const exitDojoChartsFullscreen = useCallback(() => {
    setFullscreenTarget(null)
    setHoveredSampleIndex(null)
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      enteredNativeFullscreenRef.current = false
      void document.exitFullscreen?.().catch(() => undefined)
    }
    setIsNativeBrowserFullscreen(false)
    window.requestAnimationFrame(() => {
      lastFullscreenTriggerRef.current?.focus()
    })
  }, [])

  // Sync with native browser fullscreenchange (e.g. when user exits OS Fullscreen via system Esc key)
  useEffect(() => {
    if (typeof document === 'undefined') return
    const handleNativeFullscreenChange = () => {
      const activeEl = document.fullscreenElement
      const isOurWorkspace = Boolean(activeEl && activeEl === fullscreenWorkspaceRef.current)
      setIsNativeBrowserFullscreen(isOurWorkspace)
      if (!activeEl && enteredNativeFullscreenRef.current) {
        enteredNativeFullscreenRef.current = false
        setFullscreenTarget(null)
        setHoveredSampleIndex(null)
        window.requestAnimationFrame(() => {
          lastFullscreenTriggerRef.current?.focus()
        })
      }
    }
    document.addEventListener('fullscreenchange', handleNativeFullscreenChange)
    return () => {
      document.removeEventListener('fullscreenchange', handleNativeFullscreenChange)
    }
  }, [])

  // Lock background document scroll & support Escape / 1 / 2 / 3 shortcuts while Fullscreen workspace is open
  useEffect(() => {
    if (fullscreenTarget === null) return
    document.body.classList.add('overflow-hidden')

    const handleFullscreenKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        exitDojoChartsFullscreen()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const targetTag = (e.target as HTMLElement | null)?.tagName
      if (targetTag === 'INPUT' || targetTag === 'SELECT' || targetTag === 'TEXTAREA') return
      if (e.key === '1') {
        e.preventDefault()
        setFullscreenTarget('all_charts')
      } else if (e.key === '2') {
        e.preventDefault()
        setFullscreenTarget('realtime_telemetry')
      } else if (e.key === '3') {
        e.preventDefault()
        setFullscreenTarget('cpu_trend')
      } else if (e.key === '4') {
        e.preventDefault()
        setFullscreenTarget('ram_trend')
      } else if (e.key === '5') {
        e.preventDefault()
        setFullscreenTarget('vram_pie')
      } else if (e.key === '6') {
        e.preventDefault()
        setFullscreenTarget('vram_animated')
      } else if (e.key === '7') {
        e.preventDefault()
        setFullscreenTarget('vram_trend')
      }
    }

    window.addEventListener('keydown', handleFullscreenKeyDown)
    return () => {
      document.body.classList.remove('overflow-hidden')
      window.removeEventListener('keydown', handleFullscreenKeyDown)
    }
  }, [fullscreenTarget, exitDojoChartsFullscreen])

  const fetchVramAllocation = useCallback(async () => {
    setVramRefreshing(true)
    setVramRefreshError(null)
    try {
      const data = await apiRequest<DojoVramModelAllocationReport>(
        '/api/dojo/hardware-monitor/vram-allocation',
      )
      setVramOverrideReport(data)
    } catch (err) {
      setVramRefreshError(
        err instanceof Error
          ? err.message
          : 'Nie udało się odświeżyć rozkładu alokacji pamięci VRAM per instancja modelu.',
      )
    } finally {
      setVramRefreshing(false)
    }
  }, [])

  const effectiveRamWarnPct = report?.config.ramWarningThresholdPct ?? 80

  const fetchRamTrend = useCallback(
    async (targetRange: DojoRamTrendTimeRange, initial = false) => {
      ramTrendAbortRef.current?.abort()
      const controller = new AbortController()
      ramTrendAbortRef.current = controller

      if (initial) {
        setRamTrendLoading(true)
      } else {
        setRamTrendRefreshing(true)
      }
      setRamTrendError(null)

      try {
        const data = await apiRequest<DojoRamUsageTrendReport>(
          `/api/dojo/hardware-monitor/ram-trend?range=${encodeURIComponent(targetRange)}`,
          { signal: controller.signal },
        )
        if (controller.signal.aborted) return
        setRamTrendReport(data)
      } catch (err) {
        if (controller.signal.aborted) return
        setRamTrendError(
          err instanceof Error
            ? err.message
            : 'Nie udało się pobrać szczegółowego trendu zużycia pamięci RAM dla wybranego zakresu.',
        )
      } finally {
        if (!controller.signal.aborted) {
          setRamTrendLoading(false)
          setRamTrendRefreshing(false)
        }
      }
    },
    [],
  )

  useEffect(() => {
    void fetchRamTrend(ramTrendRange, ramTrendReport === null)
    return () => {
      ramTrendAbortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ramTrendRange, effectiveRamWarnPct, burstRefreshToken, fetchRamTrend])

  const fetchHardwareReport = useCallback(async (initialLoad = false) => {
    if (initialLoad) {
      setLoading(true)
    }
    setError(null)
    try {
      const res = await apiRequest<DojoRealtimeHardwareMonitorReport>('/api/dojo/hardware-monitor')
      setTransitionPacing(initialLoad ? 'initial' : 'live_tick')
      setReport(res)
      if (res.config) {
        setLivePolling(res.config.enabled)
        setPollingIntervalMs(res.config.pollingIntervalMs)
      }
    } catch (err) {
      if (initialLoad) {
        setError(
          err instanceof Error
            ? err.message
            : 'Nie udało się pobrać telemetrii zasobów sprzętowych środowiska Dojo (CPU/GPU/RAM).',
        )
      }
    } finally {
      if (initialLoad) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    hasInitialFetchRef.current = true
    lastLocalMutationAtRef.current = Date.now()
    void fetchHardwareReport(true)
  }, [fetchHardwareReport])

  // Ignore self-emitted SSE refresh echoes during active streaming or right after manual bursts so D3 transitions play smoothly to completion
  useEffect(() => {
    if (!hasInitialFetchRef.current || refreshSignal <= 0) return
    if (inFlightRef.current || livePollingRef.current) return
    if (Date.now() - lastLocalMutationAtRef.current < 2500) return
    void fetchHardwareReport(false)
  }, [refreshSignal, fetchHardwareReport])

  // Real-time acoustic Web Audio alert whenever live GPU exceeds 90% threshold
  useEffect(() => {
    if (!report) return
    const threshold = report.config?.gpuCriticalAlertThresholdPct ?? 90
    const mode: DojoGpuAlertNotificationMode =
      report.config?.alertNotificationMode ?? 'visual_and_audio'
    const cooldownMs = report.config?.audioAlertCooldownMs ?? 8000
    const gpuExceeded = report.currentSnapshot.gpuUtilizationPct > threshold

    if (gpuExceeded && mode === 'visual_and_audio') {
      const alertKey =
        report.activeGpuOverloadAlert?.alertId ?? report.currentSnapshot.sampleId
      const res = playDojoGpuOverloadChime({
        alertId: alertKey,
        cooldownMs,
      })
      if (res.reason === 'context_suspended') {
        setAudioStatusNote(
          'Sygnał dźwiękowy oczekuje na interakcję — kliknij „Testuj Sygnał Audio”, aby odblokować Web Audio.',
        )
      } else if (res.played) {
        setAudioStatusNote('Wyemitowano ostrzegawczy sygnał dźwiękowy Web Audio (>90% GPU).')
      }
    }
  }, [report])

  // Real-time acoustic Web Audio alert whenever live Dojo VRAM usage exceeds 90% threshold
  useEffect(() => {
    if (!report) return
    const vramThreshold = report.config?.vramCriticalAlertThresholdPct ?? 90
    const mode: DojoGpuAlertNotificationMode =
      report.config?.alertNotificationMode ?? 'visual_and_audio'
    const cooldownMs = report.config?.audioAlertCooldownMs ?? 8000
    const vramExceeded = report.currentSnapshot.gpuVramUtilizationPct > vramThreshold

    if (vramExceeded && mode === 'visual_and_audio') {
      const vramAlertKey =
        report.activeVramOverloadAlert?.alertId ?? report.currentSnapshot.sampleId
      const res = playDojoVramOverloadChime({
        alertId: vramAlertKey,
        cooldownMs,
      })
      if (res.reason === 'context_suspended') {
        setVramAudioStatusNote(
          'Alarm dźwiękowy VRAM oczekuje na interakcję — kliknij „Testuj Sygnał Audio VRAM”, aby odblokować Web Audio.',
        )
      } else if (res.played) {
        setVramAudioStatusNote(
          'Wyemitowano alarmowy sygnał dźwiękowy Web Audio (>90% pamięci VRAM).',
        )
      }
    }
  }, [report])

  const triggerTelemetrySample = useCallback(
    async (
      action:
        | 'sample'
        | 'stress_burst'
        | 'gpu_overload_90'
        | 'vram_overload_90'
        | 'compact_memory' = 'sample',
      silent = false,
    ) => {
      if (inFlightRef.current) return
      inFlightRef.current = true
      lastLocalMutationAtRef.current = Date.now()
      if (!silent) {
        setSamplingBusy(true)
        setError(null)
        if (action === 'gpu_overload_90' || action === 'vram_overload_90') {
          void unlockGpuAlertAudioContext()
        }
      }
      try {
        const res = await apiRequest<DojoRealtimeHardwareMonitorReport>(
          '/api/dojo/hardware-monitor/sample',
          {
            method: 'POST',
            body: { action },
          },
        )
        lastLocalMutationAtRef.current = Date.now()
        setTransitionPacing(silent ? 'live_tick' : 'manual_action')
        setVramOverrideReport(null)
        setReport(res)
        if (!silent) {
          setBurstRefreshToken((n) => n + 1)
        }
        if (!silent && action !== 'sample') {
          setActionBanner(
            action === 'compact_memory'
              ? `Wykonano kompaktowanie sterty V8 i buforów KV-Cache Dojo — VRAM: ${res.currentSnapshot.gpuVramUtilizationPct}% (${res.currentSnapshot.gpuVramUsedMb} MB), RAM: ${res.currentSnapshot.ramUtilizationPct}% (V8 Heap: ${res.currentSnapshot.v8HeapUsedMb} MB).`
              : action === 'vram_overload_90'
                ? `Wyzwolono przekroczenie pamięci VRAM >90% — Zużycie VRAM: ${res.currentSnapshot.gpuVramUtilizationPct}% (${res.currentSnapshot.gpuVramUsedMb} / ${res.currentSnapshot.gpuVramTotalMb} MB, aktywne modele: ${res.vramAllocationSummary.activeModelInstancesCount}).`
                : action === 'gpu_overload_90'
                  ? `Wyzwolono przeciążenie GPU >90% — Akcelerator Tensor GPU: ${res.currentSnapshot.gpuUtilizationPct}% (${res.currentSnapshot.gpuVramUsedMb} MB VRAM, ${res.currentSnapshot.gpuTemperatureCelsius}°C).`
                  : `Zarejestrowano impuls obciążenia tensorowego Dojo — CPU: ${res.currentSnapshot.cpuUtilizationPct}%, GPU: ${res.currentSnapshot.gpuUtilizationPct}%, VRAM: ${res.currentSnapshot.gpuVramUsedMb} MB.`,
          )
        }
      } catch (err) {
        if (!silent) {
          setError(
            err instanceof Error
              ? err.message
              : 'Nie udało się odświeżyć próbki telemetrii sprzętowej Dojo.',
          )
        }
      } finally {
        lastLocalMutationAtRef.current = Date.now()
        inFlightRef.current = false
        if (!silent) {
          setSamplingBusy(false)
        }
      }
    },
    [],
  )

  // Real-time hardware telemetry polling loop
  useEffect(() => {
    if (!livePolling) return
    const safeMs = Math.max(1500, pollingIntervalMs || 3000)
    const timer = window.setInterval(() => {
      void triggerTelemetrySample('sample', true)
    }, safeMs)
    return () => {
      window.clearInterval(timer)
    }
  }, [livePolling, pollingIntervalMs, triggerTelemetrySample])

  async function handleUpdateConfig(patch: {
    enabled?: boolean
    pollingIntervalMs?: number
    cpuWarningThresholdPct?: number
    gpuWarningThresholdPct?: number
    gpuCriticalAlertThresholdPct?: number
    ramWarningThresholdPct?: number
    gpuAccelerationProfile?:
      | 'cuda_tensor_rt'
      | 'apple_metal_mps'
      | 'webgpu_vulkan'
      | 'cpu_avx512_fallback'
    alertNotificationMode?: DojoGpuAlertNotificationMode
    audioAlertCooldownMs?: number
  }) {
    lastLocalMutationAtRef.current = Date.now()
    if (typeof patch.enabled === 'boolean') setLivePolling(patch.enabled)
    if (typeof patch.pollingIntervalMs === 'number') setPollingIntervalMs(patch.pollingIntervalMs)
    if (patch.alertNotificationMode === 'visual_and_audio') {
      void unlockGpuAlertAudioContext()
    }
    try {
      const updated = await apiRequest<DojoRealtimeHardwareMonitorReport>(
        '/api/dojo/hardware-monitor/config',
        {
          method: 'PATCH',
          body: patch,
        },
      )
      lastLocalMutationAtRef.current = Date.now()
      setReport(updated)
      return true
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zaktualizować konfiguracji monitora zasobów sprzętowych Dojo.',
      )
      return false
    }
  }

  async function handleSaveGpuRamThresholds(patch: {
    gpuWarningThresholdPct: number
    ramWarningThresholdPct: number
    gpuCriticalAlertThresholdPct: number
  }): Promise<boolean> {
    setError(null)
    const ok = await handleUpdateConfig(patch)
    if (ok) {
      setActionBanner(
        `Zapisano nowe limity progów ostrzegawczych Dojo — GPU: ${patch.gpuWarningThresholdPct}% (alarm krytyczny: >${patch.gpuCriticalAlertThresholdPct}%), RAM: ${patch.ramWarningThresholdPct}%.`,
      )
    }
    return ok
  }

  function focusThresholdInput(target: 'gpu' | 'ram') {
    setShowThresholdEditor(true)
    window.requestAnimationFrame(() => {
      const el = target === 'gpu' ? gpuThresholdInputRef.current : ramThresholdInputRef.current
      el?.focus()
      el?.select()
    })
  }

  async function handleAcknowledgeGpuAlert(alertId?: string) {
    lastLocalMutationAtRef.current = Date.now()
    setAcknowledgingAlert(true)
    try {
      const updated = await apiRequest<DojoRealtimeHardwareMonitorReport>(
        '/api/dojo/hardware-monitor/alerts/acknowledge',
        {
          method: 'POST',
          body: { alertId },
        },
      )
      lastLocalMutationAtRef.current = Date.now()
      setReport(updated)
      setAudioStatusNote(null)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Nie udało się potwierdzić alarmu przeciążenia GPU.',
      )
    } finally {
      setAcknowledgingAlert(false)
    }
  }

  async function handleTestAudioChime() {
    await unlockGpuAlertAudioContext()
    const outcome = playDojoGpuOverloadChime({
      force: true,
      cooldownMs: report?.config?.audioAlertCooldownMs ?? 8000,
    })
    setAudioStatusNote(
      outcome.played
        ? 'Odtworzono testowy sygnał ostrzegawczy Web Audio (>90% GPU).'
        : isWebAudioSupported()
          ? 'Nie udało się uruchomić wyjścia audio przeglądarki.'
          : 'Web Audio API nie jest wspierane w tym środowisku.',
    )
  }

  async function handleAcknowledgeVramAlert(alertId?: string) {
    lastLocalMutationAtRef.current = Date.now()
    setAcknowledgingVramAlert(true)
    try {
      const updated = await apiRequest<DojoRealtimeHardwareMonitorReport>(
        '/api/dojo/hardware-monitor/vram-alerts/acknowledge',
        {
          method: 'POST',
          body: { alertId },
        },
      )
      lastLocalMutationAtRef.current = Date.now()
      setReport(updated)
      setVramAudioStatusNote(null)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się potwierdzić alarmu przekroczenia pamięci VRAM >90%.',
      )
    } finally {
      setAcknowledgingVramAlert(false)
    }
  }

  async function handleTestVramAudioChime() {
    await unlockGpuAlertAudioContext()
    const outcome = playDojoVramOverloadChime({
      force: true,
      cooldownMs: report?.config?.audioAlertCooldownMs ?? 8000,
    })
    setVramAudioStatusNote(
      outcome.played
        ? 'Odtworzono testowy alarmowy sygnał dźwiękowy Web Audio (>90% VRAM).'
        : isWebAudioSupported()
          ? 'Nie udało się uruchomić wyjścia audio przeglądarki.'
          : 'Web Audio API nie jest wspierane w tym środowisku.',
    )
  }

  const samples = useMemo(() => report?.telemetryHistory ?? [], [report])
  const latestMainSamplesRef = useRef<DojoHardwareTelemetrySample[]>(samples)
  latestMainSamplesRef.current = samples
  const liveLatestSample = useMemo(
    () => (samples.length > 0 ? samples[samples.length - 1]! : report?.currentSnapshot ?? null),
    [samples, report],
  )

  const prefersReducedMotion = usePrefersReducedMotion()
  const shouldAnimateD3 = animationMode !== 'instant' && !prefersReducedMotion
  const pulseModeAllowed = animationMode === 'fluid_d3_and_pulse' && !prefersReducedMotion
  const pulseEffectsEnabled = pulseModeAllowed

  // Smooth D3 frame-by-frame interpolation for CPU/GPU/RAM gauge bars & tabular counters
  useEffect(() => {
    if (!liveLatestSample) return
    const target = snapshotToAnimatedMetrics(liveLatestSample)
    const from = prevAnimatedMetricsRef.current

    if (from && prevLiveSampleIdRef.current !== liveLatestSample.sampleId) {
      const cpuDelta = Number((target.cpuUtilizationPct - from.cpuUtilizationPct).toFixed(1))
      const gpuDelta = Number((target.gpuUtilizationPct - from.gpuUtilizationPct).toFixed(1))
      const ramDelta = Number((target.ramUtilizationPct - from.ramUtilizationPct).toFixed(1))
      setSampleDeltas({
        cpuDeltaPct: cpuDelta,
        gpuDeltaPct: gpuDelta,
        ramDeltaPct: ramDelta,
      })
      if (Math.abs(cpuDelta) >= 3.5 || Math.abs(gpuDelta) >= 3.5 || Math.abs(ramDelta) >= 3.5) {
        setSpikeBursts((prev) => ({
          cpuSeq: Math.abs(cpuDelta) >= 3.5 ? prev.cpuSeq + 1 : prev.cpuSeq,
          gpuSeq: Math.abs(gpuDelta) >= 3.5 ? prev.gpuSeq + 1 : prev.gpuSeq,
          ramSeq: Math.abs(ramDelta) >= 3.5 ? prev.ramSeq + 1 : prev.ramSeq,
        }))
      }
    }
    prevLiveSampleIdRef.current = liveLatestSample.sampleId

    if (!from || !shouldAnimateD3) {
      prevAnimatedMetricsRef.current = target
      setAnimatedMetrics(target)
      return
    }

    const cpuInterp = d3.interpolateNumber(from.cpuUtilizationPct, target.cpuUtilizationPct)
    const cpuUserInterp = d3.interpolateNumber(from.cpuUserPct, target.cpuUserPct)
    const cpuSysInterp = d3.interpolateNumber(from.cpuSystemPct, target.cpuSystemPct)
    const coreInterps = target.cpuCoreLoadsPct.map((toVal, idx) =>
      d3.interpolateNumber(from.cpuCoreLoadsPct[idx] ?? toVal, toVal),
    )
    const gpuInterp = d3.interpolateNumber(from.gpuUtilizationPct, target.gpuUtilizationPct)
    const vramMbInterp = d3.interpolateNumber(from.gpuVramUsedMb, target.gpuVramUsedMb)
    const vramPctInterp = d3.interpolateNumber(
      from.gpuVramUtilizationPct,
      target.gpuVramUtilizationPct,
    )
    const gpuTempInterp = d3.interpolateNumber(
      from.gpuTemperatureCelsius,
      target.gpuTemperatureCelsius,
    )
    const gpuWattInterp = d3.interpolateNumber(from.gpuPowerDrawWatts, target.gpuPowerDrawWatts)
    const ramPctInterp = d3.interpolateNumber(from.ramUtilizationPct, target.ramUtilizationPct)
    const ramMbInterp = d3.interpolateNumber(from.ramUsedMb, target.ramUsedMb)

    const durationMs =
      transitionPacing === 'manual_action'
        ? 450
        : Math.min(1850, Math.max(580, Math.round(pollingIntervalMs * 0.65)))
    const easeFn =
      transitionPacing === 'manual_action' ? d3.easeCubicOut : d3.easeSinInOut
    const startedAt = performance.now()
    let rafId = 0

    const tick = (now: number) => {
      const rawT = Math.min(1, (now - startedAt) / durationMs)
      const eased = easeFn(rawT)
      const frame: AnimatedLiveMetricsState = {
        cpuUtilizationPct: Number(cpuInterp(eased).toFixed(1)),
        cpuUserPct: Number(cpuUserInterp(eased).toFixed(1)),
        cpuSystemPct: Number(cpuSysInterp(eased).toFixed(1)),
        cpuCoreLoadsPct: coreInterps.map((fn) => Number(fn(eased).toFixed(1))),
        gpuUtilizationPct: Number(gpuInterp(eased).toFixed(1)),
        gpuVramUsedMb: Math.round(vramMbInterp(eased)),
        gpuVramUtilizationPct: Number(vramPctInterp(eased).toFixed(1)),
        gpuTemperatureCelsius: Math.round(gpuTempInterp(eased)),
        gpuPowerDrawWatts: Math.round(gpuWattInterp(eased)),
        ramUtilizationPct: Number(ramPctInterp(eased).toFixed(1)),
        ramUsedMb: Math.round(ramMbInterp(eased)),
      }
      prevAnimatedMetricsRef.current = frame
      setAnimatedMetrics(frame)

      if (rawT < 1) {
        rafId = window.requestAnimationFrame(tick)
      } else {
        prevAnimatedMetricsRef.current = target
        setAnimatedMetrics(target)
      }
    }

    rafId = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [liveLatestSample, shouldAnimateD3, pollingIntervalMs, transitionPacing])

  const inspectedSample: DojoHardwareTelemetrySample | null = useMemo(() => {
    if (samples.length === 0) return report?.currentSnapshot ?? null
    if (hoveredSampleIndex !== null && samples[hoveredSampleIndex]) {
      return samples[hoveredSampleIndex]!
    }
    return samples[samples.length - 1] ?? report?.currentSnapshot ?? null
  }, [samples, hoveredSampleIndex, report])

  const criticalGpuThreshold = report?.config?.gpuCriticalAlertThresholdPct ?? 90
  const criticalVramThreshold = report?.config?.vramCriticalAlertThresholdPct ?? 90

  const samplesSignature = useMemo(
    () =>
      samples
        .map(
          (s) =>
            `${s.sampleId}:${s.cpuUtilizationPct}:${s.gpuUtilizationPct}:${s.ramUtilizationPct}`,
        )
        .join('|'),
    [samples],
  )

  const mainChartDims = useMemo(() => {
    if (fullscreenTarget === 'realtime_telemetry') {
      return { width: 1240, height: 420 }
    }
    if (fullscreenTarget === 'all_charts') {
      return { width: 1180, height: 280 }
    }
    return { width: 760, height: 215 }
  }, [fullscreenTarget])

  const ensureMainTelemetryStage = useCallback(
    (
      svg: d3.Selection<SVGSVGElement, unknown, null, undefined>,
      width: number,
      height: number,
      margin: { top: number; right: number; bottom: number; left: number },
      innerWidth: number,
      innerHeight: number,
    ) => {
      let rootLayer = svg.select<SVGGElement>('g.dojo-hw-stage')
      if (rootLayer.empty()) {
        rootLayer = svg.append('g').attr('class', 'dojo-hw-stage')
        const defs = rootLayer.append('defs')
        defs
          .append('clipPath')
          .attr('id', 'dojo-hw-main-plot-clip')
          .append('rect')
          .attr('class', 'dojo-hw-plot-clip-rect')
          .attr('x', margin.left)
          .attr('y', margin.top - 6)
          .attr('width', innerWidth)
          .attr('height', innerHeight + 12)

        const createAreaGrad = (id: string, color: string, topOpacity: number) => {
          const lg = defs
            .append('linearGradient')
            .attr('id', id)
            .attr('x1', '0%')
            .attr('y1', '0%')
            .attr('x2', '0%')
            .attr('y2', '100%')
          lg.append('stop').attr('offset', '0%').attr('stop-color', color).attr('stop-opacity', topOpacity)
          lg.append('stop').attr('offset', '100%').attr('stop-color', color).attr('stop-opacity', 0.01)
        }
        createAreaGrad('dojo-hw-cpu-area-grad', '#0ea5e9', 0.24)
        createAreaGrad('dojo-hw-gpu-area-grad', '#6366f1', 0.26)
        createAreaGrad('dojo-hw-gpu-crit-area-grad', '#dc2626', 0.32)
        createAreaGrad('dojo-hw-ram-area-grad', '#10b981', 0.18)

        rootLayer.append('g').attr('class', 'dojo-hw-grid')
        const threshG = rootLayer.append('g').attr('class', 'dojo-hw-threshold')
        threshG.append('line').attr('class', 'dojo-hw-crit-line')
        threshG.append('text').attr('class', 'dojo-hw-crit-label')

        const plotClipped = rootLayer
          .append('g')
          .attr('class', 'dojo-hw-plot-clipped')
          .attr('clip-path', 'url(#dojo-hw-main-plot-clip)')
        const waveSlider = plotClipped.append('g').attr('class', 'dojo-hw-wave-slider')

        const areasG = waveSlider.append('g').attr('class', 'dojo-hw-areas')
        areasG.append('path').attr('class', 'dojo-hw-ram-area')
        areasG.append('path').attr('class', 'dojo-hw-gpu-area')
        areasG.append('path').attr('class', 'dojo-hw-cpu-area')

        const ghostsG = waveSlider.append('g').attr('class', 'dojo-hw-ghost-trails')
        ghostsG.append('path').attr('class', 'dojo-hw-ghost-cpu').attr('fill', 'none')
        ghostsG.append('path').attr('class', 'dojo-hw-ghost-gpu').attr('fill', 'none')
        ghostsG.append('path').attr('class', 'dojo-hw-ghost-ram').attr('fill', 'none')

        const linesG = waveSlider.append('g').attr('class', 'dojo-hw-lines')
        linesG.append('path').attr('class', 'dojo-hw-ram-line').attr('fill', 'none')
        linesG.append('path').attr('class', 'dojo-hw-gpu-line').attr('fill', 'none')
        linesG.append('path').attr('class', 'dojo-hw-cpu-line').attr('fill', 'none')

        const signalsG = waveSlider.append('g').attr('class', 'dojo-hw-signal-waves')
        signalsG.append('path').attr('class', 'dojo-hw-signal-ram').attr('fill', 'none')
        signalsG.append('path').attr('class', 'dojo-hw-signal-gpu').attr('fill', 'none')
        signalsG.append('path').attr('class', 'dojo-hw-signal-cpu').attr('fill', 'none')

        waveSlider.append('g').attr('class', 'dojo-hw-overload-nodes')

        const beaconsG = rootLayer.append('g').attr('class', 'dojo-hw-live-beacons')
        for (const seriesKey of ['ram', 'gpu', 'cpu'] as const) {
          const bg = beaconsG.append('g').attr('class', `dojo-hw-beacon-${seriesKey}`)
          bg.append('circle').attr('class', 'dojo-hw-tip-aura')
          bg.append('circle').attr('class', 'dojo-hw-tip-ring-outer').attr('fill', 'none')
          bg.append('circle').attr('class', 'dojo-hw-tip-ring-secondary').attr('fill', 'none')
          bg.append('circle').attr('class', 'dojo-hw-tip-core')
        }

        rootLayer.append('g').attr('class', 'dojo-hw-crosshair')
        rootLayer.append('g').attr('class', 'dojo-hw-xlabels')
      }
      svg.attr('viewBox', `0 0 ${width} ${height}`)
      rootLayer
        .select<SVGRectElement>('rect.dojo-hw-plot-clip-rect')
        .attr('x', margin.left)
        .attr('y', margin.top - 6)
        .attr('height', innerHeight + 12)
      return rootLayer
    },
    [],
  )

  // Non-interrupting visual focus, threshold & live pulse beacon styling effect (never cancels running D3 curve transitions)
  useEffect(() => {
    const svgEl = svgRef.current
    const currSamples = latestMainSamplesRef.current
    if (!svgEl || currSamples.length < 2) return

    const width = mainChartDims.width
    const height = mainChartDims.height
    const margin = { top: 16, right: 24, bottom: 26, left: 38 }
    const innerWidth = width - margin.left - margin.right
    const innerHeight = height - margin.top - margin.bottom

    const svg = d3.select(svgEl)
    const rootLayer = ensureMainTelemetryStage(svg, width, height, margin, innerWidth, innerHeight)

    const latestSample = currSamples[currSamples.length - 1]!
    const latestGpuOver90 = latestSample.gpuUtilizationPct > criticalGpuThreshold
    const targetGpuColor = latestGpuOver90 ? '#dc2626' : '#6366f1'

    const ramAreaPath = rootLayer.select<SVGPathElement>('path.dojo-hw-ram-area')
    const gpuAreaPath = rootLayer.select<SVGPathElement>('path.dojo-hw-gpu-area')
    const cpuAreaPath = rootLayer.select<SVGPathElement>('path.dojo-hw-cpu-area')

    const ramLinePath = rootLayer.select<SVGPathElement>('path.dojo-hw-ram-line')
    const gpuLinePath = rootLayer.select<SVGPathElement>('path.dojo-hw-gpu-line')
    const cpuLinePath = rootLayer.select<SVGPathElement>('path.dojo-hw-cpu-line')

    const ramSignalPath = rootLayer.select<SVGPathElement>('path.dojo-hw-signal-ram')
    const gpuSignalPath = rootLayer.select<SVGPathElement>('path.dojo-hw-signal-gpu')
    const cpuSignalPath = rootLayer.select<SVGPathElement>('path.dojo-hw-signal-cpu')

    const isDimmed = (seriesKey: 'cpu' | 'gpu' | 'ram') =>
      focusedSeries !== 'all' && focusedSeries !== seriesKey

    ramAreaPath
      .attr('fill', 'url(#dojo-hw-ram-area-grad)')
      .attr(
        'class',
        `dojo-hw-ram-area dojo-hw-line-series-transition ${isDimmed('ram') ? 'dojo-hw-series-dimmed' : 'dojo-hw-series-highlighted'}`,
      )
    cpuAreaPath
      .attr('fill', 'url(#dojo-hw-cpu-area-grad)')
      .attr(
        'class',
        `dojo-hw-cpu-area dojo-hw-line-series-transition ${isDimmed('cpu') ? 'dojo-hw-series-dimmed' : 'dojo-hw-series-highlighted'}`,
      )
    gpuAreaPath
      .attr(
        'fill',
        latestGpuOver90 ? 'url(#dojo-hw-gpu-crit-area-grad)' : 'url(#dojo-hw-gpu-area-grad)',
      )
      .attr(
        'class',
        `dojo-hw-gpu-area dojo-hw-line-series-transition ${isDimmed('gpu') ? 'dojo-hw-series-dimmed' : 'dojo-hw-series-highlighted'}`,
      )

    const cpuTipTier = classifyPressureTier(
      latestSample.cpuUtilizationPct,
      report?.config?.cpuWarningThresholdPct ?? 75,
      Math.min(95, (report?.config?.cpuWarningThresholdPct ?? 75) + 12),
    )
    const gpuTipTier = classifyPressureTier(
      latestSample.gpuUtilizationPct,
      report?.config?.gpuWarningThresholdPct ?? 78,
      criticalGpuThreshold,
      true,
    )
    const ramTipTier = classifyPressureTier(
      latestSample.ramUtilizationPct,
      report?.config?.ramWarningThresholdPct ?? 80,
      Math.min(95, (report?.config?.ramWarningThresholdPct ?? 80) + 10),
    )

    const isSeriesPulsing = (_tier: ResourcePressureTier) => pulseModeAllowed

    ramLinePath
      .attr('stroke', '#10b981')
      .attr('stroke-width', focusedSeries === 'ram' ? 3 : 2.1)
      .attr('stroke-linecap', 'round')
      .attr(
        'class',
        `dojo-hw-ram-line dojo-hw-line-series-transition ${isSeriesPulsing(ramTipTier) ? 'dojo-hw-ram-dash-flow ' : ''}${isDimmed('ram') ? 'dojo-hw-series-dimmed' : 'dojo-hw-series-highlighted'}`,
      )
      .attr('stroke-dasharray', isSeriesPulsing(ramTipTier) ? null : '4 2')

    cpuLinePath
      .attr('stroke', '#0ea5e9')
      .attr('stroke-width', focusedSeries === 'cpu' ? 3.1 : 2.45)
      .attr('stroke-linecap', 'round')
      .attr(
        'class',
        `dojo-hw-cpu-line dojo-hw-line-series-transition ${isDimmed('cpu') ? 'dojo-hw-series-dimmed' : 'dojo-hw-series-highlighted'}`,
      )

    gpuLinePath
      .attr('stroke-width', focusedSeries === 'gpu' ? 3.2 : latestGpuOver90 ? 2.95 : 2.5)
      .attr('stroke-linecap', 'round')
      .attr(
        'class',
        `dojo-hw-gpu-line dojo-hw-line-series-transition ${isDimmed('gpu') ? 'dojo-hw-series-dimmed' : 'dojo-hw-series-highlighted'}`,
      )

    const configureSignalOverlay = (
      sigPath: d3.Selection<SVGPathElement, unknown, null, undefined>,
      seriesKey: 'cpu' | 'gpu' | 'ram',
      tier: ResourcePressureTier,
    ) => {
      const active = isSeriesPulsing(tier) && !isDimmed(seriesKey)
      sigPath
        .attr('stroke', '#ffffff')
        .attr('stroke-opacity', active ? (tier === 'critical' ? 0.78 : 0.45) : 0)
        .attr('stroke-width', tier === 'critical' ? 2.1 : 1.55)
        .attr('stroke-linecap', 'round')
        .attr(
          'class',
          active
            ? tier === 'critical'
              ? `dojo-hw-signal-${seriesKey} dojo-hw-signal-wave-flow-fast`
              : `dojo-hw-signal-${seriesKey} dojo-hw-signal-wave-flow`
            : `dojo-hw-signal-${seriesKey}`,
        )
    }
    configureSignalOverlay(cpuSignalPath, 'cpu', cpuTipTier)
    configureSignalOverlay(gpuSignalPath, 'gpu', gpuTipTier)
    configureSignalOverlay(ramSignalPath, 'ram', ramTipTier)

    const configureLiveBeacon = (
      seriesKey: 'cpu' | 'gpu' | 'ram',
      color: string,
      tier: ResourcePressureTier,
    ) => {
      const bg = rootLayer.select<SVGGElement>(`g.dojo-hw-beacon-${seriesKey}`)
      const beaconPulse = isSeriesPulsing(tier) && !isDimmed(seriesKey)
      const ringClass =
        tier === 'critical'
          ? 'dojo-hw-tip-ring-outer dojo-hw-pulse-ring-critical'
          : tier === 'warning'
            ? 'dojo-hw-tip-ring-outer dojo-hw-pulse-ring-warning'
            : 'dojo-hw-tip-ring-outer dojo-hw-pulse-ring-nominal'
      const auraClass =
        tier === 'critical'
          ? 'dojo-hw-tip-aura dojo-hw-radial-aura-critical'
          : tier === 'warning'
            ? 'dojo-hw-tip-aura dojo-hw-radial-aura-warning'
            : 'dojo-hw-tip-aura dojo-hw-radial-aura-nominal'

      bg.attr('opacity', isDimmed(seriesKey) ? 0.25 : 1)

      bg.select<SVGCircleElement>('circle.dojo-hw-tip-aura')
        .attr('r', tier === 'critical' ? 9.5 : 7.5)
        .attr('fill', color)
        .attr('opacity', beaconPulse ? 1 : 0)
        .attr('class', beaconPulse ? auraClass : 'dojo-hw-tip-aura')

      bg.select<SVGCircleElement>('circle.dojo-hw-tip-ring-outer')
        .attr('r', tier === 'critical' ? 5.8 : 4.8)
        .attr('stroke', color)
        .attr('stroke-width', tier === 'critical' ? 2 : 1.55)
        .attr('opacity', beaconPulse ? 1 : 0)
        .attr('class', beaconPulse ? ringClass : 'dojo-hw-tip-ring-outer')

      bg.select<SVGCircleElement>('circle.dojo-hw-tip-ring-secondary')
        .attr('r', 5.8)
        .attr('stroke', color)
        .attr('stroke-width', 1.35)
        .attr('opacity', beaconPulse && tier !== 'nominal' ? 1 : 0)
        .attr(
          'class',
          beaconPulse && tier !== 'nominal'
            ? 'dojo-hw-tip-ring-secondary dojo-hw-pulse-ring-critical-delayed'
            : 'dojo-hw-tip-ring-secondary',
        )

      bg.select<SVGCircleElement>('circle.dojo-hw-tip-core')
        .attr('r', tier === 'critical' ? 4.6 : 4)
        .attr('fill', color)
        .attr('stroke', '#0f172a')
        .attr('stroke-width', 1.4)
        .attr(
          'class',
          beaconPulse
            ? 'dojo-hw-tip-core dojo-hw-beacon-core-live'
            : 'dojo-hw-tip-core',
        )
    }

    configureLiveBeacon('cpu', '#0ea5e9', cpuTipTier)
    configureLiveBeacon('gpu', targetGpuColor, gpuTipTier)
    configureLiveBeacon('ram', '#10b981', ramTipTier)
  }, [
    samplesSignature,
    ensureMainTelemetryStage,
    mainChartDims.width,
    mainChartDims.height,
    focusedSeries,
    pulseModeAllowed,
    livePolling,
    criticalGpuThreshold,
    report?.config?.cpuWarningThresholdPct,
    report?.config?.gpuWarningThresholdPct,
    report?.config?.ramWarningThresholdPct,
  ])

  // Persistent D3.js real-time multi-line telemetry chart with C1-continuous cubic spline morphing & curve-locked live pulse beacons
  useEffect(() => {
    const svgEl = svgRef.current
    const currSamples = latestMainSamplesRef.current
    if (!svgEl || currSamples.length < 2) return

    const width = mainChartDims.width
    const height = mainChartDims.height
    const dimsKey = `${width}x${height}`
    const dimsChanged = prevMainDimsKeyRef.current !== dimsKey
    prevMainDimsKeyRef.current = dimsKey

    const margin = { top: 16, right: 24, bottom: 26, left: 38 }
    const innerWidth = width - margin.left - margin.right
    const innerHeight = height - margin.top - margin.bottom

    const svg = d3.select(svgEl)
    const rootLayer = ensureMainTelemetryStage(svg, width, height, margin, innerWidth, innerHeight)

    const xScale = d3
      .scaleLinear()
      .domain([0, Math.max(1, currSamples.length - 1)])
      .range([margin.left, margin.left + innerWidth])

    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([margin.top + innerHeight, margin.top])

    // 1. Static grid lines & Y labels
    const yTicks = [20, 40, 60, 80, 100]
    const gridGroup = rootLayer.select<SVGGElement>('g.dojo-hw-grid')
    gridGroup.selectAll('*').remove()
    for (const tick of yTicks) {
      const y = yScale(tick)
      gridGroup
        .append('line')
        .attr('x1', margin.left)
        .attr('x2', margin.left + innerWidth)
        .attr('y1', y)
        .attr('y2', y)
        .attr('stroke', 'currentColor')
        .attr('stroke-opacity', tick === 80 ? 0.22 : 0.1)
        .attr('stroke-dasharray', tick === 80 ? '4 3' : '2 2')

      gridGroup
        .append('text')
        .attr('x', margin.left - 6)
        .attr('y', y + 3)
        .attr('text-anchor', 'end')
        .attr('fill', 'currentColor')
        .attr('fill-opacity', 0.6)
        .attr('font-size', '10px')
        .attr('font-family', 'monospace')
        .text(`${tick}%`)
    }

    // 2. Dedicated 90% Critical GPU Overload Threshold Line
    const critY = yScale(criticalGpuThreshold)
    rootLayer
      .select<SVGLineElement>('line.dojo-hw-crit-line')
      .attr('x1', margin.left)
      .attr('x2', margin.left + innerWidth)
      .attr('y1', critY)
      .attr('y2', critY)
      .attr('stroke', '#dc2626')
      .attr('stroke-width', 1.4)
      .attr('stroke-opacity', 0.85)
      .attr('stroke-dasharray', '5 3')

    rootLayer
      .select<SVGTextElement>('text.dojo-hw-crit-label')
      .attr('x', margin.left + innerWidth - 4)
      .attr('y', Math.max(margin.top + 9, critY - 4))
      .attr('text-anchor', 'end')
      .attr('fill', '#dc2626')
      .attr('font-size', '9.5px')
      .attr('font-family', 'monospace')
      .attr('font-weight', 'bold')
      .text(`ALARM GPU >${criticalGpuThreshold}%`)

    const latestSample = currSamples[currSamples.length - 1]!
    const latestGpuOver90 = latestSample.gpuUtilizationPct > criticalGpuThreshold
    const targetGpuColor = latestGpuOver90 ? '#dc2626' : '#6366f1'
    const fromGpuColor = prevGpuStrokeRef.current || targetGpuColor

    // Detect sliding-window shift count so streaming ticks glide horizontally without snapping
    const rawPrev = prevSamplesRef.current
    const firstCurrentId = currSamples[0]?.sampleId
    const rawShiftIdx =
      rawPrev.length === currSamples.length && firstCurrentId
        ? rawPrev.findIndex((p) => p.sampleId === firstCurrentId)
        : -1
    const shiftCount = rawShiftIdx > 0 && rawShiftIdx <= 6 ? rawShiftIdx : 0

    // Prepare previous samples aligned by screen index (or 0% baseline on initial mount) for ghost echo trails
    const fromSamples: DojoHardwareTelemetrySample[] =
      rawPrev.length > 0
        ? currSamples.map((targetItem, idx) => {
            if (rawPrev.length === currSamples.length) {
              return rawPrev[idx] ?? rawPrev[rawPrev.length - 1] ?? targetItem
            }
            const mappedIdx = Math.min(
              rawPrev.length - 1,
              Math.round((idx / Math.max(1, currSamples.length - 1)) * (rawPrev.length - 1)),
            )
            return rawPrev[mappedIdx] ?? targetItem
          })
        : currSamples.map((s) => ({
            ...s,
            cpuUtilizationPct: 0,
            gpuUtilizationPct: 0,
            ramUtilizationPct: 0,
          }))

    const cpuLineGen = d3
      .line<DojoHardwareTelemetrySample>()
      .x((_d, idx) => xScale(idx))
      .y((d) => yScale(d.cpuUtilizationPct))
      .curve(d3.curveMonotoneX)

    const gpuLineGen = d3
      .line<DojoHardwareTelemetrySample>()
      .x((_d, idx) => xScale(idx))
      .y((d) => yScale(d.gpuUtilizationPct))
      .curve(d3.curveMonotoneX)

    const ramLineGen = d3
      .line<DojoHardwareTelemetrySample>()
      .x((_d, idx) => xScale(idx))
      .y((d) => yScale(d.ramUtilizationPct))
      .curve(d3.curveMonotoneX)

    const cpuAreaGen = d3
      .area<DojoHardwareTelemetrySample>()
      .x((_d, idx) => xScale(idx))
      .y0(margin.top + innerHeight)
      .y1((d) => yScale(d.cpuUtilizationPct))
      .curve(d3.curveMonotoneX)

    const gpuAreaGen = d3
      .area<DojoHardwareTelemetrySample>()
      .x((_d, idx) => xScale(idx))
      .y0(margin.top + innerHeight)
      .y1((d) => yScale(d.gpuUtilizationPct))
      .curve(d3.curveMonotoneX)

    const ramAreaGen = d3
      .area<DojoHardwareTelemetrySample>()
      .x((_d, idx) => xScale(idx))
      .y0(margin.top + innerHeight)
      .y1((d) => yScale(d.ramUtilizationPct))
      .curve(d3.curveMonotoneX)

    // Ghost echo trail when a sharp utilization jump (>= 6%) occurs
    const prevLast = rawPrev[rawPrev.length - 1]
    if (shouldAnimateD3 && prevLast && rawPrev.length >= 2) {
      const cpuJump = Math.abs(latestSample.cpuUtilizationPct - prevLast.cpuUtilizationPct) >= 6
      const gpuJump = Math.abs(latestSample.gpuUtilizationPct - prevLast.gpuUtilizationPct) >= 6
      const ramJump = Math.abs(latestSample.ramUtilizationPct - prevLast.ramUtilizationPct) >= 6

      const ghostsG = rootLayer.select<SVGGElement>('g.dojo-hw-ghost-trails')
      ghostsG.selectAll('path').remove()

      if (cpuJump) {
        ghostsG
          .append('path')
          .attr('class', 'dojo-hw-ghost-trail')
          .attr('fill', 'none')
          .attr('stroke', '#0ea5e9')
          .attr('stroke-width', 1.5)
          .attr('d', cpuLineGen(fromSamples) ?? '')
      }
      if (gpuJump) {
        ghostsG
          .append('path')
          .attr('class', 'dojo-hw-ghost-trail')
          .attr('fill', 'none')
          .attr('stroke', fromGpuColor)
          .attr('stroke-width', 1.7)
          .attr('d', gpuLineGen(fromSamples) ?? '')
      }
      if (ramJump) {
        ghostsG
          .append('path')
          .attr('class', 'dojo-hw-ghost-trail')
          .attr('fill', 'none')
          .attr('stroke', '#10b981')
          .attr('stroke-width', 1.4)
          .attr('d', ramLineGen(fromSamples) ?? '')
      }
    }

    // Build sample-ID-anchored 2D (x, y) D3 interpolators so both growing windows (12->30) and manual bursts morph without timestamp warping
    const prevXScale = d3
      .scaleLinear()
      .domain([0, Math.max(1, rawPrev.length - 1)])
      .range([margin.left, margin.left + innerWidth])
    const prevSampleById = new Map(
      rawPrev.map((p, idx) => [p.sampleId, { x: prevXScale(idx), sample: p }]),
    )
    const prevTailSample = rawPrev[rawPrev.length - 1] ?? latestSample

    const coordInterps = currSamples.map((toS, idx) => {
      const toX = xScale(idx)
      if (rawPrev.length === 0) {
        return {
          x: d3.interpolateNumber(toX, toX),
          cpu: d3.interpolateNumber(0, toS.cpuUtilizationPct),
          gpu: d3.interpolateNumber(0, toS.gpuUtilizationPct),
          ram: d3.interpolateNumber(0, toS.ramUtilizationPct),
        }
      }
      const matched = prevSampleById.get(toS.sampleId)
      if (matched) {
        return {
          x: d3.interpolateNumber(matched.x, toX),
          cpu: d3.interpolateNumber(matched.sample.cpuUtilizationPct, toS.cpuUtilizationPct),
          gpu: d3.interpolateNumber(matched.sample.gpuUtilizationPct, toS.gpuUtilizationPct),
          ram: d3.interpolateNumber(matched.sample.ramUtilizationPct, toS.ramUtilizationPct),
        }
      }
      return {
        x: d3.interpolateNumber(margin.left + innerWidth, toX),
        cpu: d3.interpolateNumber(prevTailSample.cpuUtilizationPct, toS.cpuUtilizationPct),
        gpu: d3.interpolateNumber(prevTailSample.gpuUtilizationPct, toS.gpuUtilizationPct),
        ram: d3.interpolateNumber(prevTailSample.ramUtilizationPct, toS.ramUtilizationPct),
      }
    })

    const gpuColorInterp = d3.interpolateRgb(fromGpuColor, targetGpuColor)

    const xyLineGen = d3
      .line<MonotoneXYPoint>()
      .x((pt) => pt.x)
      .y((pt) => pt.y)
      .curve(d3.curveMonotoneX)
    const xyAreaGen = d3
      .area<MonotoneXYPoint>()
      .x((pt) => pt.x)
      .y0(margin.top + innerHeight)
      .y1((pt) => pt.y)
      .curve(d3.curveMonotoneX)

    const buildSeriesPoints = (
      t: number,
      seriesKey: 'cpu' | 'gpu' | 'ram',
    ): MonotoneXYPoint[] =>
      coordInterps.map((ci) => ({
        x: ci.x(t),
        y: yScale(ci[seriesKey](t)),
      }))

    const durationMs =
      shouldAnimateD3 && !dimsChanged
        ? rawPrev.length === 0
          ? 680
          : transitionPacing === 'manual_action'
            ? 460
            : Math.min(2350, Math.max(660, Math.round(pollingIntervalMs * 0.78)))
        : 0

    const easeFn =
      rawPrev.length === 0 || transitionPacing === 'manual_action'
        ? d3.easeCubicOut
        : d3.easeSinInOut

    const clipRect = rootLayer.select<SVGRectElement>('rect.dojo-hw-plot-clip-rect')
    if (shouldAnimateD3 && !dimsChanged && rawPrev.length === 0) {
      clipRect
        .interrupt()
        .attr('width', 0)
        .transition()
        .duration(durationMs)
        .ease(d3.easeCubicOut)
        .attr('width', innerWidth)
    } else {
      clipRect.interrupt().attr('width', innerWidth)
    }

    const waveSlider = rootLayer.select<SVGGElement>('g.dojo-hw-wave-slider')
    const ramAreaPath = rootLayer.select<SVGPathElement>('path.dojo-hw-ram-area')
    const gpuAreaPath = rootLayer.select<SVGPathElement>('path.dojo-hw-gpu-area')
    const cpuAreaPath = rootLayer.select<SVGPathElement>('path.dojo-hw-cpu-area')

    const ramLinePath = rootLayer.select<SVGPathElement>('path.dojo-hw-ram-line')
    const gpuLinePath = rootLayer.select<SVGPathElement>('path.dojo-hw-gpu-line')
    const cpuLinePath = rootLayer.select<SVGPathElement>('path.dojo-hw-cpu-line')

    const ramSignalPath = rootLayer.select<SVGPathElement>('path.dojo-hw-signal-ram')
    const gpuSignalPath = rootLayer.select<SVGPathElement>('path.dojo-hw-signal-gpu')
    const cpuSignalPath = rootLayer.select<SVGPathElement>('path.dojo-hw-signal-cpu')

    const cpuBeaconG = rootLayer.select<SVGGElement>('g.dojo-hw-beacon-cpu')
    const gpuBeaconG = rootLayer.select<SVGGElement>('g.dojo-hw-beacon-gpu')
    const ramBeaconG = rootLayer.select<SVGGElement>('g.dojo-hw-beacon-ram')
    const overloadG = rootLayer.select<SVGGElement>('g.dojo-hw-overload-nodes')
    overloadG.selectAll('*').remove()
    const tipX = xScale(currSamples.length - 1)
    const lastIdx = currSamples.length - 1

    if (durationMs > 0 && shiftCount > 0) {
      // C1-continuous Fritsch-Carlson sliding-window glide with sub-pixel curve-locked live beacons
      waveSlider.interrupt().attr('transform', 'translate(0, 0)')
      const extendedSamples = [...rawPrev.slice(0, shiftCount), ...currSamples]
      const prevN = rawPrev.length
      const prevTail = rawPrev[prevN - 1]!
      const prevPrev = prevN >= 2 ? rawPrev[prevN - 2]! : prevTail

      const buildExtSeriesInterps = (
        getter: (s: DojoHardwareTelemetrySample) => number,
      ): Array<(t: number) => number> => {
        const tailV = getter(prevTail)
        const slopeStep = tailV - getter(prevPrev)
        return extendedSamples.map((s, extIdx) => {
          const targetV = getter(s)
          if (extIdx < prevN) return () => targetV
          const stepsAhead = extIdx - (prevN - 1)
          const tangentCont = Math.max(0, Math.min(100, tailV + slopeStep * stepsAhead))
          const fn = d3.interpolateNumber(tangentCont, targetV)
          return (t: number) => fn(Math.min(1, t * 1.25))
        })
      }

      const extCpuFns = buildExtSeriesInterps((s) => s.cpuUtilizationPct)
      const extGpuFns = buildExtSeriesInterps((s) => s.gpuUtilizationPct)
      const extRamFns = buildExtSeriesInterps((s) => s.ramUtilizationPct)

      const buildExtPts = (
        fns: Array<(t: number) => number>,
        t: number,
      ): MonotoneXYPoint[] =>
        extendedSamples.map((_s, extIdx) => ({
          x: xScale(extIdx - t * shiftCount),
          y: yScale(fns[extIdx]!(t)),
        }))

      ramAreaPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyAreaGen(buildExtPts(extRamFns, t)) ?? '')
      cpuAreaPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyAreaGen(buildExtPts(extCpuFns, t)) ?? '')
      gpuAreaPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyAreaGen(buildExtPts(extGpuFns, t)) ?? '')

      ramLinePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildExtPts(extRamFns, t)) ?? '')
      cpuLinePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildExtPts(extCpuFns, t)) ?? '')
      gpuLinePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('stroke', () => (t) => gpuColorInterp(t))
        .attrTween('d', () => (t) => xyLineGen(buildExtPts(extGpuFns, t)) ?? '')

      ramSignalPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildExtPts(extRamFns, t)) ?? '')
      cpuSignalPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildExtPts(extCpuFns, t)) ?? '')
      gpuSignalPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildExtPts(extGpuFns, t)) ?? '')

      extendedSamples.forEach((sampleItem, extIdx) => {
        if (sampleItem.gpuUtilizationPct > criticalGpuThreshold && extIdx < extendedSamples.length - 1) {
          overloadG
            .append('circle')
            .attr('cx', xScale(extIdx))
            .attr('cy', yScale(extGpuFns[extIdx]!(0)))
            .attr('r', 3.4)
            .attr('fill', '#dc2626')
            .attr('stroke', '#ffffff')
            .attr('stroke-width', 1)
            .transition()
            .duration(durationMs)
            .ease(easeFn)
            .attr('cx', xScale(extIdx - shiftCount))
            .attr('cy', yScale(sampleItem.gpuUtilizationPct))
        }
      })

      cpuBeaconG
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('transform', () => (t) => {
          const tipY = evaluateMonotoneAtX(buildExtPts(extCpuFns, t), tipX)
          return `translate(${tipX}, ${tipY})`
        })
      gpuBeaconG
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('transform', () => (t) => {
          const tipY = evaluateMonotoneAtX(buildExtPts(extGpuFns, t), tipX)
          return `translate(${tipX}, ${tipY})`
        })
      ramBeaconG
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('transform', () => (t) => {
          const tipY = evaluateMonotoneAtX(buildExtPts(extRamFns, t), tipX)
          return `translate(${tipX}, ${tipY})`
        })
    } else if (durationMs > 0) {
      waveSlider.interrupt().attr('transform', 'translate(0, 0)')

      ramAreaPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyAreaGen(buildSeriesPoints(t, 'ram')) ?? '')
      cpuAreaPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyAreaGen(buildSeriesPoints(t, 'cpu')) ?? '')
      gpuAreaPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyAreaGen(buildSeriesPoints(t, 'gpu')) ?? '')

      ramLinePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildSeriesPoints(t, 'ram')) ?? '')
      cpuLinePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildSeriesPoints(t, 'cpu')) ?? '')
      gpuLinePath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('stroke', () => (t) => gpuColorInterp(t))
        .attrTween('d', () => (t) => xyLineGen(buildSeriesPoints(t, 'gpu')) ?? '')

      ramSignalPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildSeriesPoints(t, 'ram')) ?? '')
      cpuSignalPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildSeriesPoints(t, 'cpu')) ?? '')
      gpuSignalPath
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('d', () => (t) => xyLineGen(buildSeriesPoints(t, 'gpu')) ?? '')

      currSamples.forEach((sampleItem, idx) => {
        if (sampleItem.gpuUtilizationPct > criticalGpuThreshold && idx < currSamples.length - 1) {
          const ci = coordInterps[idx]!
          overloadG
            .append('circle')
            .attr('cx', ci.x(0))
            .attr('cy', yScale(ci.gpu(0)))
            .attr('r', 3.4)
            .attr('fill', '#dc2626')
            .attr('stroke', '#ffffff')
            .attr('stroke-width', 1)
            .transition()
            .duration(durationMs)
            .ease(easeFn)
            .attr('cx', ci.x(1))
            .attr('cy', yScale(ci.gpu(1)))
        }
      })

      const tailInterp = coordInterps[lastIdx]!
      cpuBeaconG
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('transform', () => (t) => `translate(${tailInterp.x(t)}, ${yScale(tailInterp.cpu(t))})`)
      gpuBeaconG
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('transform', () => (t) => `translate(${tailInterp.x(t)}, ${yScale(tailInterp.gpu(t))})`)
      ramBeaconG
        .interrupt()
        .transition()
        .duration(durationMs)
        .ease(easeFn)
        .attrTween('transform', () => (t) => `translate(${tailInterp.x(t)}, ${yScale(tailInterp.ram(t))})`)
    } else {
      waveSlider.interrupt().attr('transform', 'translate(0, 0)')
      const ramD = ramLineGen(currSamples) ?? ''
      const cpuD = cpuLineGen(currSamples) ?? ''
      const gpuD = gpuLineGen(currSamples) ?? ''

      ramAreaPath.interrupt().attr('d', ramAreaGen(currSamples) ?? '')
      cpuAreaPath.interrupt().attr('d', cpuAreaGen(currSamples) ?? '')
      gpuAreaPath.interrupt().attr('d', gpuAreaGen(currSamples) ?? '')

      ramLinePath.interrupt().attr('d', ramD)
      cpuLinePath.interrupt().attr('d', cpuD)
      gpuLinePath.interrupt().attr('stroke', targetGpuColor).attr('d', gpuD)

      ramSignalPath.interrupt().attr('d', ramD)
      cpuSignalPath.interrupt().attr('d', cpuD)
      gpuSignalPath.interrupt().attr('d', gpuD)

      currSamples.forEach((sampleItem, idx) => {
        if (sampleItem.gpuUtilizationPct > criticalGpuThreshold && idx < currSamples.length - 1) {
          overloadG
            .append('circle')
            .attr('cx', xScale(idx))
            .attr('cy', yScale(sampleItem.gpuUtilizationPct))
            .attr('r', 3.4)
            .attr('fill', '#dc2626')
            .attr('stroke', '#ffffff')
            .attr('stroke-width', 1)
        }
      })

      cpuBeaconG.interrupt().attr('transform', `translate(${tipX}, ${yScale(latestSample.cpuUtilizationPct)})`)
      gpuBeaconG.interrupt().attr('transform', `translate(${tipX}, ${yScale(latestSample.gpuUtilizationPct)})`)
      ramBeaconG.interrupt().attr('transform', `translate(${tipX}, ${yScale(latestSample.ramUtilizationPct)})`)
    }

    // Time labels on X axis (3 inline anchors, 7 high-density timestamps in fullscreen)
    const xLabelsG = rootLayer.select<SVGGElement>('g.dojo-hw-xlabels')
    xLabelsG.selectAll('*').remove()
    const rawLabelIndices =
      fullscreenTarget !== null && currSamples.length >= 7
        ? [
            0,
            Math.floor((currSamples.length - 1) * (1 / 6)),
            Math.floor((currSamples.length - 1) * (2 / 6)),
            Math.floor((currSamples.length - 1) * (3 / 6)),
            Math.floor((currSamples.length - 1) * (4 / 6)),
            Math.floor((currSamples.length - 1) * (5 / 6)),
            currSamples.length - 1,
          ]
        : [0, Math.floor(currSamples.length / 2), currSamples.length - 1]
    const labelIndices = Array.from(new Set(rawLabelIndices))
    for (const idx of labelIndices) {
      const item = currSamples[idx]
      if (!item) continue
      const timeLabel = item.timestamp.slice(11, 19)
      xLabelsG
        .append('text')
        .attr('x', xScale(idx))
        .attr('y', height - 6)
        .attr('text-anchor', idx === 0 ? 'start' : idx === currSamples.length - 1 ? 'end' : 'middle')
        .attr('fill', 'currentColor')
        .attr('fill-opacity', 0.6)
        .attr('font-size', '10px')
        .attr('font-family', 'monospace')
        .text(timeLabel)
    }

    prevSamplesRef.current = currSamples
    prevGpuStrokeRef.current = targetGpuColor
  }, [
    samplesSignature,
    ensureMainTelemetryStage,
    mainChartDims.width,
    mainChartDims.height,
    fullscreenTarget,
    criticalGpuThreshold,
    shouldAnimateD3,
    pollingIntervalMs,
    transitionPacing,
  ])

  // Zero-latency hover crosshair overlay (decoupled from D3 curve transition so mouse scrubbing never lags)
  useEffect(() => {
    const svgEl = svgRef.current
    if (!svgEl || samples.length < 2) return
    const crosshairG = d3.select(svgEl).select<SVGGElement>('g.dojo-hw-crosshair')
    if (crosshairG.empty()) return

    crosshairG.selectAll('*').remove()
    if (hoveredSampleIndex === null || !samples[hoveredSampleIndex]) return

    const width = mainChartDims.width
    const height = mainChartDims.height
    const margin = { top: 16, right: 24, bottom: 26, left: 38 }
    const innerWidth = width - margin.left - margin.right
    const innerHeight = height - margin.top - margin.bottom

    const xScale = d3
      .scaleLinear()
      .domain([0, Math.max(1, samples.length - 1)])
      .range([margin.left, margin.left + innerWidth])
    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([margin.top + innerHeight, margin.top])

    const activeSample = samples[hoveredSampleIndex]!
    const cx = xScale(hoveredSampleIndex)

    crosshairG
      .append('line')
      .attr('class', 'dojo-hw-crosshair-smooth')
      .attr('x1', cx)
      .attr('x2', cx)
      .attr('y1', margin.top)
      .attr('y2', margin.top + innerHeight)
      .attr('stroke', 'currentColor')
      .attr('stroke-opacity', 0.42)
      .attr('stroke-dasharray', '3 3')

    const dots: Array<{ val: number; color: string }> = [
      { val: activeSample.cpuUtilizationPct, color: '#0ea5e9' },
      {
        val: activeSample.gpuUtilizationPct,
        color: activeSample.gpuUtilizationPct > criticalGpuThreshold ? '#dc2626' : '#6366f1',
      },
      { val: activeSample.ramUtilizationPct, color: '#10b981' },
    ]
    for (const dot of dots) {
      crosshairG
        .append('circle')
        .attr('class', 'dojo-hw-crosshair-smooth')
        .attr('cx', cx)
        .attr('cy', yScale(dot.val))
        .attr('r', 4.6)
        .attr('fill', dot.color)
        .attr('stroke', '#0f172a')
        .attr('stroke-width', 1.5)
    }
  }, [hoveredSampleIndex, samples, criticalGpuThreshold, mainChartDims.width, mainChartDims.height])

  // Anchor rightmost ("Teraz") RAM trend bucket to live telemetry ticks between range refreshes
  const ramTrendBuckets = useMemo<DojoRamTrendBucketPoint[]>(() => {
    if (!ramTrendReport || ramTrendReport.buckets.length === 0) return []
    const anchorSample = liveLatestSample ?? inspectedSample
    if (!anchorSample) return ramTrendReport.buckets
    const totalMb = Math.max(1, anchorSample.ramTotalMb || ramTrendReport.ramTotalMb)
    const v8LimMb = Math.max(1, ramTrendReport.v8HeapLimitMb)
    return ramTrendReport.buckets.map((b, idx, arr) => {
      if (idx !== arr.length - 1) {
        return {
          ...b,
          exceededWarning: b.avgRamPct >= effectiveRamWarnPct,
        }
      }
      const liveAvg = Number(
        (b.avgRamPct * 0.35 + anchorSample.ramUtilizationPct * 0.65).toFixed(1),
      )
      const livePeak = Number(
        Math.max(b.peakRamPct, anchorSample.ramUtilizationPct).toFixed(1),
      )
      const liveP95 = Number(Math.max(liveAvg, Math.min(livePeak, b.p95RamPct)).toFixed(1))
      const liveAvgUsedMb = Math.round((liveAvg / 100) * totalMb)
      return {
        ...b,
        avgRamPct: liveAvg,
        p95RamPct: liveP95,
        peakRamPct: livePeak,
        ramUsedMb: liveAvgUsedMb,
        v8HeapUsedMb: anchorSample.v8HeapUsedMb,
        v8HeapUtilizationPct: Number(
          Math.min(100, (anchorSample.v8HeapUsedMb / v8LimMb) * 100).toFixed(1),
        ),
        processRssMb: anchorSample.processRssMb,
        processRssPctOfRam: Number(
          Math.min(100, (anchorSample.processRssMb / totalMb) * 100).toFixed(1),
        ),
        activeRunsCount: Math.max(b.activeRunsCount, anchorSample.activeDojoRunsCount),
        exceededWarning: liveAvg >= effectiveRamWarnPct,
      }
    })
  }, [ramTrendReport, liveLatestSample, inspectedSample, effectiveRamWarnPct])

  if (loading && !report) {
    return (
      <div className="p-5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="h-6 w-72 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-32 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="h-32 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="h-32 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      </div>
    )
  }

  if (!report || !inspectedSample) return null

  const isHoverInspecting = hoveredSampleIndex !== null
  const displayMetrics: AnimatedLiveMetricsState =
    !isHoverInspecting && animatedMetrics
      ? animatedMetrics
      : snapshotToAnimatedMetrics(inspectedSample)

  const snap = inspectedSample
  const spec = report.hardwareSpec
  const notificationMode: DojoGpuAlertNotificationMode =
    report.config.alertNotificationMode ?? 'visual_and_audio'
  const isSnapGpuOver90 = displayMetrics.gpuUtilizationPct > criticalGpuThreshold
  const activeGpuAlert = report.activeGpuOverloadAlert
  const showRealtimeGpuAlert =
    notificationMode !== 'muted' &&
    (snap.gpuUtilizationPct > criticalGpuThreshold || Boolean(activeGpuAlert))

  const isSnapVramOver90 = displayMetrics.gpuVramUtilizationPct > criticalVramThreshold
  const activeVramAlert = report.activeVramOverloadAlert
  const showRealtimeVramAlert =
    notificationMode !== 'muted' &&
    (snap.gpuVramUtilizationPct > criticalVramThreshold || Boolean(activeVramAlert))

  const cpuWarnPct = report.config.cpuWarningThresholdPct ?? 75
  const gpuWarnPct = report.config.gpuWarningThresholdPct ?? 78
  const ramWarnPct = report.config.ramWarningThresholdPct ?? 80

  const cpuTier = classifyPressureTier(
    displayMetrics.cpuUtilizationPct,
    cpuWarnPct,
    Math.min(95, cpuWarnPct + 12),
  )
  const gpuTier = classifyPressureTier(
    displayMetrics.gpuUtilizationPct,
    gpuWarnPct,
    criticalGpuThreshold,
    true,
  )
  const ramTier = classifyPressureTier(
    displayMetrics.ramUtilizationPct,
    ramWarnPct,
    Math.min(95, ramWarnPct + 10),
  )

  const cpuPulseActive = pulseModeAllowed
  const gpuPulseActive = pulseModeAllowed
  const ramPulseActive = pulseModeAllowed

  const cpuCardPulseClass =
    cpuPulseActive && cpuTier === 'critical'
      ? 'dojo-hw-card-pulse-critical'
      : cpuPulseActive && cpuTier === 'warning'
        ? 'dojo-hw-card-pulse-warning'
        : ''
  const gpuCardPulseClass =
    gpuPulseActive && gpuTier === 'critical'
      ? 'dojo-hw-card-pulse-critical'
      : gpuPulseActive && gpuTier === 'warning'
        ? 'dojo-hw-card-pulse-warning'
        : ''
  const ramCardPulseClass =
    ramPulseActive && ramTier === 'critical'
      ? 'dojo-hw-card-pulse-critical'
      : ramPulseActive && ramTier === 'warning'
        ? 'dojo-hw-card-pulse-warning'
        : ''

  const cpuFillWidth = Math.max(4, Math.min(300, (displayMetrics.cpuUtilizationPct / 100) * 300))
  const gpuFillWidth = Math.max(4, Math.min(300, (displayMetrics.gpuUtilizationPct / 100) * 300))
  const ramFillWidth = Math.max(4, Math.min(300, (displayMetrics.ramUtilizationPct / 100) * 300))

  return (
    <div
      ref={panelRootRef}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return
        const targetTag = (e.target as HTMLElement | null)?.tagName
        if (targetTag === 'INPUT' || targetTag === 'SELECT' || targetTag === 'TEXTAREA') return
        if (e.key === 'f' || e.key === 'F') {
          e.preventDefault()
          if (fullscreenTarget !== null) {
            exitDojoChartsFullscreen()
          } else {
            enterDojoChartsFullscreen('all_charts')
          }
        }
      }}
      className="p-5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Monitor Zużycia Zasobów Sprzętowych Środowiska Dojo w Czasie Rzeczywistym (CPU / GPU / RAM)
            </h2>
            <span
              className={`text-xs font-mono font-semibold ${
                report.overallPressureLevel === 'nominal'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : report.overallPressureLevel === 'elevated'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
              }`}
            >
              ·{' '}
              {report.overallPressureLevel === 'nominal'
                ? 'Stan: Nominalny'
                : report.overallPressureLevel === 'elevated'
                  ? 'Stan: Podwyższone Obciążenie'
                  : 'Stan: Krytyczne Przeciążenie'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span>Host: {report.hostPlatform}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{spec.cpuLogicalCores} vCPU</span>
            <span aria-hidden="true">·</span>
            <span>{spec.gpuArchitecture}</span>
            <span aria-hidden="true">·</span>
            <span>
              Alarm GPU/VRAM &gt;{criticalGpuThreshold}%/&gt;{criticalVramThreshold}%:{' '}
              {notificationMode === 'visual_and_audio'
                ? 'Audio + Wizualny'
                : notificationMode === 'visual_only'
                  ? 'Tylko Wizualny'
                  : 'Wyciszony'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleUpdateConfig({ enabled: !livePolling })}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
              livePolling
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            {livePolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>
              {livePolling ? `Live (${Math.round(pollingIntervalMs / 1000)}s)` : 'Wznów Telemetrię'}
            </span>
          </button>

          <button
            type="button"
            disabled={samplingBusy}
            onClick={() => void triggerTelemetrySample('sample', false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${samplingBusy ? 'animate-spin' : ''}`} />
            <span>Próbkuj Teraz</span>
          </button>

          <button
            type="button"
            disabled={samplingBusy}
            onClick={() => void triggerTelemetrySample('stress_burst', false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Impuls Tensorowy</span>
          </button>

          <button
            type="button"
            disabled={samplingBusy}
            onClick={() => void triggerTelemetrySample('gpu_overload_90', false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300 hover:bg-red-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Symuluj GPU &gt;90%</span>
          </button>

          <button
            type="button"
            disabled={samplingBusy}
            onClick={() => void triggerTelemetrySample('vram_overload_90', false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>Symuluj VRAM &gt;90%</span>
          </button>

          <button
            type="button"
            disabled={samplingBusy}
            onClick={() => void triggerTelemetrySample('compact_memory', false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Kompaktuj Stertę V8</span>
          </button>

          <button
            type="button"
            aria-expanded={showThresholdEditor}
            onClick={() => setShowThresholdEditor((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
              showThresholdEditor
                ? 'bg-indigo-500/10 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-semibold'
                : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Limity Progów GPU / RAM</span>
          </button>

          <button
            type="button"
            aria-expanded={showConfigPanel}
            onClick={() => setShowConfigPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Profil i Audio GPU</span>
          </button>

          <button
            type="button"
            aria-expanded={fullscreenTarget !== null}
            aria-label="Otwórz wykresy monitorowania zasobów sprzętowych Dojo w trybie pełnoekranowym"
            onClick={(e) => enterDojoChartsFullscreen('all_charts', e.currentTarget)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-sky-600/50 bg-sky-600 text-white hover:bg-sky-500 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Pełny Ekran Wykresów</span>
          </button>
        </div>
      </div>

      {/* Real-Time Visual & Audio Alert Banner when GPU > 90% */}
      {showRealtimeGpuAlert && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/45 border border-red-300 dark:border-red-800 text-red-950 dark:text-red-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-8 h-8 rounded-md bg-red-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-4 h-4 motion-safe:animate-pulse" />
            </div>
            <div className="space-y-1 min-w-0">
              <p className="text-xs sm:text-sm font-bold tracking-tight">
                ALARM CZASU RZECZYWISTEGO: Użycie GPU środowiska Dojo przekroczyło{' '}
                {criticalGpuThreshold}% (szczyt:{' '}
                <span className="font-mono tabular-nums">
                  {activeGpuAlert?.gpuUtilizationPct ?? snap.gpuUtilizationPct}%
                </span>
                , bieżące:{' '}
                <span className="font-mono tabular-nums">{snap.gpuUtilizationPct}%</span>)
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums text-red-800 dark:text-red-200/90">
                <span>
                  VRAM: {activeGpuAlert?.gpuVramUsedMb ?? snap.gpuVramUsedMb} /{' '}
                  {snap.gpuVramTotalMb} MB
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Temp: {activeGpuAlert?.gpuTemperatureCelsius ?? snap.gpuTemperatureCelsius}°C
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Moc: {activeGpuAlert?.gpuPowerDrawWatts ?? snap.gpuPowerDrawWatts} W
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Wyzwalacz:{' '}
                  {formatTimestamp(activeGpuAlert?.triggeredAt ?? snap.timestamp)}
                </span>
              </div>
              {audioStatusNote && (
                <p className="text-[11px] text-red-700 dark:text-red-300">{audioStatusNote}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleTestAudioChime()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-red-300 dark:border-red-700 text-red-900 dark:text-red-100 hover:bg-red-100 dark:hover:bg-red-900/50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Testuj Sygnał Audio</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void handleUpdateConfig({
                  alertNotificationMode:
                    notificationMode === 'visual_and_audio'
                      ? 'visual_only'
                      : 'visual_and_audio',
                })
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-red-300 dark:border-red-700 text-red-900 dark:text-red-100 hover:bg-red-100 dark:hover:bg-red-900/50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {notificationMode === 'visual_and_audio' ? (
                <>
                  <VolumeX className="w-3.5 h-3.5" />
                  <span>Wycisz Dźwięk</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Włącz Dźwięk</span>
                </>
              )}
            </button>

            {activeGpuAlert && (
              <button
                type="button"
                disabled={acknowledgingAlert}
                onClick={() => void handleAcknowledgeGpuAlert(activeGpuAlert.alertId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{acknowledgingAlert ? 'Potwierdzanie…' : 'Potwierdź Alarm'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Real-Time Visual & Audio Alert Banner when Dojo VRAM > 90% */}
      {showRealtimeVramAlert && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-8 h-8 rounded-md bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <HardDrive className="w-4 h-4 motion-safe:animate-pulse" />
            </div>
            <div className="space-y-1 min-w-0">
              <p className="text-xs sm:text-sm font-bold tracking-tight">
                ALARM CZASU RZECZYWISTEGO: Zużycie pamięci VRAM środowiska Dojo przekroczyło{' '}
                {criticalVramThreshold}% (szczyt:{' '}
                <span className="font-mono tabular-nums">
                  {(activeVramAlert?.vramUtilizationPct ?? snap.gpuVramUtilizationPct).toFixed(1)}%
                </span>
                , bieżące:{' '}
                <span className="font-mono tabular-nums">
                  {snap.gpuVramUtilizationPct.toFixed(1)}%
                </span>
                )
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums text-rose-800 dark:text-rose-200/90">
                <span>
                  VRAM: {activeVramAlert?.gpuVramUsedMb ?? snap.gpuVramUsedMb} /{' '}
                  {snap.gpuVramTotalMb} MB (wolne:{' '}
                  {activeVramAlert?.gpuVramFreeMb ??
                    Math.max(0, snap.gpuVramTotalMb - snap.gpuVramUsedMb)}{' '}
                  MB)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Aktywne modele:{' '}
                  {activeVramAlert?.activeModelsCount ??
                    report.vramAllocationSummary.activeModelInstancesCount}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Dominujący:{' '}
                  {activeVramAlert?.topModelId ??
                    report.vramAllocationSummary.largestConsumerModelId}{' '}
                  ({activeVramAlert?.topModelVramMb ??
                    report.vramAllocationSummary.largestConsumerVramMb}{' '}
                  MB)
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Wyzwalacz:{' '}
                  {formatTimestamp(activeVramAlert?.triggeredAt ?? snap.timestamp)}
                </span>
              </div>
              {vramAudioStatusNote && (
                <p className="text-[11px] text-rose-700 dark:text-rose-300">
                  {vramAudioStatusNote}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleTestVramAudioChime()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-100 hover:bg-rose-100 dark:hover:bg-rose-900/50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Testuj Sygnał Audio VRAM</span>
            </button>

            <button
              type="button"
              disabled={samplingBusy}
              onClick={() => void triggerTelemetrySample('compact_memory', false)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-100 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Kompaktuj KV-Cache</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void handleUpdateConfig({
                  alertNotificationMode:
                    notificationMode === 'visual_and_audio'
                      ? 'visual_only'
                      : 'visual_and_audio',
                })
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-100 hover:bg-rose-100 dark:hover:bg-rose-900/50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {notificationMode === 'visual_and_audio' ? (
                <>
                  <VolumeX className="w-3.5 h-3.5" />
                  <span>Wycisz Dźwięk</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Włącz Dźwięk</span>
                </>
              )}
            </button>

            {activeVramAlert && (
              <button
                type="button"
                disabled={acknowledgingVramAlert}
                onClick={() => void handleAcknowledgeVramAlert(activeVramAlert.alertId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {acknowledgingVramAlert ? 'Potwierdzanie…' : 'Potwierdź Alarm VRAM'}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {actionBanner && (
        <div className="p-2.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{actionBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="underline text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ukryj
          </button>
        </div>
      )}

      {/* Pressure Alerts Strip */}
      {report.pressureAlerts.length > 0 && (
        <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-1.5">
          {report.pressureAlerts.map((alert) => (
            <div key={alert.alertId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="font-semibold text-amber-900 dark:text-amber-200">
                  [{alert.resource} {alert.severity.toUpperCase()}] {alert.message}
                </span>
              </div>
              <span className="text-[11px] font-mono text-amber-800 dark:text-amber-300">
                Rekomendacja: {alert.recommendation}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Direct Inline GPU & RAM Warning Threshold Editor */}
      {showThresholdEditor && (
        <DojoGpuRamThresholdEditorSection
          config={report.config}
          currentGpuPct={displayMetrics.gpuUtilizationPct}
          currentRamPct={displayMetrics.ramUtilizationPct}
          gpuInputRef={gpuThresholdInputRef}
          ramInputRef={ramThresholdInputRef}
          onSaveThresholds={handleSaveGpuRamThresholds}
        />
      )}

      {/* Threshold, GPU Profile & Real-Time Audio/Visual Notification Configurator */}
      {showConfigPanel && (
        <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                <Sliders className="w-3.5 h-3.5 text-sky-500" />
                <span>Konfiguracja Telemetrii i Powiadomień GPU &gt;90%:</span>
              </div>

              <label className="flex items-center gap-1.5">
                <span className="text-slate-500">Profil GPU:</span>
                <select
                  value={report.config.gpuAccelerationProfile}
                  onChange={(e) =>
                    void handleUpdateConfig({
                      gpuAccelerationProfile: e.target
                        .value as DojoRealtimeHardwareMonitorReport['config']['gpuAccelerationProfile'],
                    })
                  }
                  className="px-2 py-1 rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 font-mono text-xs"
                >
                  <option value="cuda_tensor_rt">NVIDIA CUDA TensorRT-LLM (FP8/BF16)</option>
                  <option value="apple_metal_mps">Apple Metal Performance Shaders (MPS)</option>
                  <option value="webgpu_vulkan">WebGPU / Vulkan Compute Pipeline</option>
                  <option value="cpu_avx512_fallback">Host CPU AVX-512 Vector Engine</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5">
                <span className="text-slate-500">Interwał:</span>
                <select
                  value={pollingIntervalMs}
                  onChange={(e) =>
                    void handleUpdateConfig({
                      pollingIntervalMs: Number.parseInt(e.target.value, 10) || 3000,
                    })
                  }
                  className="px-2 py-1 rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 font-mono text-xs"
                >
                  <option value={1500}>1.5 s (Ultra-Fast)</option>
                  <option value={2500}>2.5 s (Standard)</option>
                  <option value={5000}>5.0 s (Eco)</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                role="group"
                aria-label="Tryb powiadomień przeciążenia GPU powyżej 90 procent"
              >
                <button
                  type="button"
                  onClick={() => void handleUpdateConfig({ alertNotificationMode: 'visual_and_audio' })}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                    notificationMode === 'visual_and_audio'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Volume2 className="w-3 h-3" />
                  <span>Audio + Wizualne</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleUpdateConfig({ alertNotificationMode: 'visual_only' })}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                    notificationMode === 'visual_only'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Bell className="w-3 h-3" />
                  <span>Tylko Wizualne</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleUpdateConfig({ alertNotificationMode: 'muted' })}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                    notificationMode === 'muted'
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <VolumeX className="w-3 h-3" />
                  <span>Wyciszone</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleTestAudioChime()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-indigo-500" />
                <span>Testuj Sygnał Audio</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-500">
            <div className="flex flex-wrap items-center gap-3">
              <span>Próg CPU: {report.config.cpuWarningThresholdPct}%</span>
              <span>·</span>
              <span>Próg ostrzegawczy GPU: {report.config.gpuWarningThresholdPct}%</span>
              <span>·</span>
              <span className="text-red-600 dark:text-red-400 font-semibold">
                Próg krytyczny alarmu GPU: &gt;{criticalGpuThreshold}%
              </span>
              <span>·</span>
              <span>Próg RAM: {report.config.ramWarningThresholdPct}%</span>
            </div>
            {audioStatusNote && (
              <span className="text-indigo-600 dark:text-indigo-400">{audioStatusNote}</span>
            )}
          </div>
        </div>
      )}

      {/* 3 Primary Hardware Resource Cards with Live Pulse Indicators & Smooth Interpolated Gauges: CPU, GPU, RAM */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. CPU Card */}
        <div
          className={`dojo-hw-card-shell p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border space-y-3 ${
            cpuTier === 'critical'
              ? 'border-red-400 dark:border-red-700'
              : cpuTier === 'warning'
                ? 'border-amber-400 dark:border-amber-700'
                : 'border-slate-200 dark:border-slate-800'
          } ${cpuCardPulseClass}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Cpu className="w-4 h-4 text-sky-500 shrink-0" />
                <span className="truncate">Procesor CPU ({spec.cpuLogicalCores} rdzeni)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ResourcePulseBeacon
                  tier={cpuTier}
                  baseColor="#0ea5e9"
                  pulseActive={cpuPulseActive}
                  label={
                    cpuTier === 'critical'
                      ? 'Krytyczne obciążenie'
                      : cpuTier === 'warning'
                        ? 'Podwyższone'
                        : 'Puls aktywny'
                  }
                />
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  · Δ {formatSignedDeltaPct(sampleDeltas.cpuDeltaPct)}
                </span>
              </div>
              <p className="text-[11px] font-mono text-slate-500 truncate max-w-[240px]">
                {spec.cpuModel}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="text-right">
                <div
                  className={`text-xl font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400 ${
                    cpuPulseActive && cpuTier === 'critical'
                      ? 'dojo-hw-usage-value-pulse-critical'
                      : cpuPulseActive && cpuTier === 'warning'
                        ? 'dojo-hw-usage-value-pulse-warning'
                        : ''
                  }`}
                >
                  {displayMetrics.cpuUtilizationPct.toFixed(1)}%
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500">
                  Load 1m: {snap.cpuLoadAvg1m} · Peak: {report.rollingSummary.peakCpuPct}%
                </div>
              </div>
              <UsageRadialPulseGauge
                valuePct={displayMetrics.cpuUtilizationPct}
                tier={cpuTier}
                baseColor="#0ea5e9"
                pulseActive={cpuPulseActive}
                spikeSeq={spikeBursts.cpuSeq}
                ariaLabel={`Wskaźnik użycia CPU: ${displayMetrics.cpuUtilizationPct.toFixed(1)} procent`}
              />
            </div>
          </div>

          <svg viewBox="0 0 300 10" className="w-full h-2.5 rounded overflow-hidden bg-slate-200 dark:bg-slate-800">
            <defs>
              <clipPath id="dojo-hw-cpu-bar-clip">
                <rect x={0} y={0} width={cpuFillWidth} height={10} rx={3} />
              </clipPath>
            </defs>
            <rect
              x={0}
              y={0}
              width={cpuFillWidth}
              height={10}
              fill={cpuTier === 'critical' ? '#dc2626' : cpuTier === 'warning' ? '#f59e0b' : '#0ea5e9'}
              rx={3}
              className="dojo-hw-gauge-rect-smooth"
            />
            {cpuPulseActive && (
              <g clipPath="url(#dojo-hw-cpu-bar-clip)">
                <rect
                  x={0}
                  y={0}
                  width={42}
                  height={10}
                  fill="#ffffff"
                  rx={3}
                  className="dojo-hw-gauge-live-sheen"
                />
                <rect
                  x={Math.max(0, cpuFillWidth - 3.5)}
                  y={0}
                  width={3.5}
                  height={10}
                  fill="#ffffff"
                  fillOpacity={0.75}
                  className="dojo-hw-gauge-tip-pulse"
                />
              </g>
            )}
            <line
              x1={Math.round((cpuWarnPct / 100) * 300)}
              x2={Math.round((cpuWarnPct / 100) * 300)}
              y1={0}
              y2={10}
              stroke="#f59e0b"
              strokeWidth={1.5}
              strokeOpacity={0.75}
            />
          </svg>

          <ResourceMiniLineSparkline
            resourceKey="cpu"
            samples={samples}
            thresholdPct={cpuWarnPct}
            baseColor="#0ea5e9"
            tier={cpuTier}
            shouldAnimateD3={shouldAnimateD3}
            pulseActive={cpuPulseActive}
            pollingIntervalMs={pollingIntervalMs}
            transitionPacing={transitionPacing}
          />

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
            <span>User: {displayMetrics.cpuUserPct.toFixed(1)}%</span>
            <span>System: {displayMetrics.cpuSystemPct.toFixed(1)}%</span>
            <span>Średnia 2m: {report.rollingSummary.avgCpuPct}%</span>
          </div>

          <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800">
            <div className="text-[10px] font-mono text-slate-500">
              Obciążenie per rdzeń (Core 0 – Core {displayMetrics.cpuCoreLoadsPct.length - 1}):
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {displayMetrics.cpuCoreLoadsPct.map((corePct, idx) => (
                <div
                  key={idx}
                  className={`p-1.5 rounded bg-white dark:bg-[#111827] border space-y-1 ${
                    corePct > 85
                      ? `border-red-300 dark:border-red-800 ${cpuPulseActive ? 'dojo-hw-core-critical-pulse' : ''}`
                      : corePct > cpuWarnPct
                        ? `border-amber-300 dark:border-amber-800 ${cpuPulseActive ? 'dojo-hw-core-hot-pulse' : ''}`
                        : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                    <span className="text-slate-500">C{idx}</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {Math.round(corePct)}%
                    </span>
                  </div>
                  <svg viewBox="0 0 100 6" className="w-full h-1.5 rounded bg-slate-200 dark:bg-slate-800">
                    <rect
                      x={0}
                      y={0}
                      width={Math.max(4, Math.min(100, corePct))}
                      height={6}
                      fill={corePct > 85 ? '#dc2626' : corePct > 75 ? '#f59e0b' : '#0ea5e9'}
                      rx={2}
                      className="dojo-hw-gauge-rect-smooth"
                    />
                  </svg>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 2. GPU / Tensor Accelerator Card (Highlights & Pulses Crimson when > 90%) */}
        <div
          className={`dojo-hw-card-shell p-4 rounded-lg space-y-3 border ${
            isSnapGpuOver90
              ? 'bg-red-50/60 dark:bg-red-950/25 border-red-400 dark:border-red-700'
              : gpuTier === 'warning'
                ? 'bg-slate-50 dark:bg-[#0B0F17] border-amber-400 dark:border-amber-700'
                : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800'
          } ${gpuCardPulseClass}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Gauge
                  className={`w-4 h-4 shrink-0 ${isSnapGpuOver90 ? 'text-red-500' : 'text-indigo-500'}`}
                />
                <span className="truncate">Akcelerator Tensor GPU &amp; VRAM</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ResourcePulseBeacon
                  tier={gpuTier}
                  baseColor="#6366f1"
                  pulseActive={gpuPulseActive}
                  label={
                    gpuTier === 'critical'
                      ? `Przeciążenie >${criticalGpuThreshold}%`
                      : gpuTier === 'warning'
                        ? 'Wysokie obciążenie'
                        : 'Tensor aktywny'
                  }
                />
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  · Δ {formatSignedDeltaPct(sampleDeltas.gpuDeltaPct)}
                </span>
              </div>
              <p className="text-[11px] font-mono text-slate-500 truncate max-w-[240px]">
                {spec.gpuDeviceName}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="text-right">
                <div
                  className={`text-xl font-bold font-mono tabular-nums ${
                    isSnapGpuOver90
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-indigo-600 dark:text-indigo-400'
                  } ${
                    gpuPulseActive && gpuTier === 'critical'
                      ? 'dojo-hw-usage-value-pulse-critical'
                      : gpuPulseActive && gpuTier === 'warning'
                        ? 'dojo-hw-usage-value-pulse-warning'
                        : ''
                  }`}
                >
                  {displayMetrics.gpuUtilizationPct.toFixed(1)}%
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500">
                  Śr.: {report.rollingSummary.avgGpuPct}% · Peak: {report.rollingSummary.peakGpuPct}%
                </div>
              </div>
              <UsageRadialPulseGauge
                valuePct={displayMetrics.gpuUtilizationPct}
                tier={gpuTier}
                baseColor="#6366f1"
                pulseActive={gpuPulseActive}
                spikeSeq={spikeBursts.gpuSeq}
                ariaLabel={`Wskaźnik użycia GPU: ${displayMetrics.gpuUtilizationPct.toFixed(1)} procent`}
              />
            </div>
          </div>

          {/* SVG Progress Gauge for GPU Compute with 90% Critical Marker */}
          <svg viewBox="0 0 300 10" className="w-full h-2.5 rounded overflow-hidden bg-slate-200 dark:bg-slate-800">
            <defs>
              <clipPath id="dojo-hw-gpu-bar-clip">
                <rect x={0} y={0} width={gpuFillWidth} height={10} rx={3} />
              </clipPath>
            </defs>
            <rect
              x={0}
              y={0}
              width={gpuFillWidth}
              height={10}
              fill={isSnapGpuOver90 ? '#dc2626' : gpuTier === 'warning' ? '#f59e0b' : '#6366f1'}
              rx={3}
              className="dojo-hw-gauge-rect-smooth"
            />
            {gpuPulseActive && (
              <g clipPath="url(#dojo-hw-gpu-bar-clip)">
                <rect
                  x={0}
                  y={0}
                  width={46}
                  height={10}
                  fill="#ffffff"
                  rx={3}
                  className="dojo-hw-gauge-live-sheen"
                />
                <rect
                  x={Math.max(0, gpuFillWidth - 3.5)}
                  y={0}
                  width={3.5}
                  height={10}
                  fill="#ffffff"
                  fillOpacity={0.8}
                  className="dojo-hw-gauge-tip-pulse"
                />
              </g>
            )}
            <line
              x1={Math.round((gpuWarnPct / 100) * 300)}
              x2={Math.round((gpuWarnPct / 100) * 300)}
              y1={0}
              y2={10}
              stroke="#f59e0b"
              strokeWidth={1.5}
              strokeOpacity={0.85}
            />
            <line
              x1={Math.round((criticalGpuThreshold / 100) * 300)}
              x2={Math.round((criticalGpuThreshold / 100) * 300)}
              y1={0}
              y2={10}
              stroke="#dc2626"
              strokeWidth={2}
            />
          </svg>

          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
            <span>
              Próg ostrz. GPU: {gpuWarnPct}% · Alarm: &gt;{criticalGpuThreshold}%
            </span>
            <button
              type="button"
              onClick={() => focusThresholdInput('gpu')}
              className="text-[11px] font-sans font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Edytuj limit GPU
            </button>
          </div>

          <ResourceMiniLineSparkline
            resourceKey="gpu"
            samples={samples}
            thresholdPct={criticalGpuThreshold}
            baseColor="#6366f1"
            tier={gpuTier}
            shouldAnimateD3={shouldAnimateD3}
            pulseActive={gpuPulseActive}
            pollingIntervalMs={pollingIntervalMs}
            transitionPacing={transitionPacing}
          />

          {/* VRAM Usage */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span
                className={
                  isSnapVramOver90
                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                    : 'text-slate-500'
                }
              >
                Pamięć Tensor VRAM {isSnapVramOver90 ? `(ALARM >${criticalVramThreshold}%)` : ''}:
              </span>
              <span
                className={`font-semibold ${
                  isSnapVramOver90
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {displayMetrics.gpuVramUsedMb} / {snap.gpuVramTotalMb} MB (
                {displayMetrics.gpuVramUtilizationPct.toFixed(1)}%)
              </span>
            </div>
            <svg viewBox="0 0 300 8" className="w-full h-2 rounded overflow-hidden bg-slate-200 dark:bg-slate-800">
              <defs>
                <clipPath id="dojo-hw-vram-bar-clip">
                  <rect
                    x={0}
                    y={0}
                    width={Math.max(
                      4,
                      Math.min(300, (displayMetrics.gpuVramUtilizationPct / 100) * 300),
                    )}
                    height={8}
                    rx={2}
                  />
                </clipPath>
              </defs>
              <rect
                x={0}
                y={0}
                width={Math.max(
                  4,
                  Math.min(300, (displayMetrics.gpuVramUtilizationPct / 100) * 300),
                )}
                height={8}
                fill={isSnapVramOver90 ? '#e11d48' : isSnapGpuOver90 ? '#ef4444' : '#8b5cf6'}
                rx={2}
                className="dojo-hw-gauge-rect-smooth"
              />
              {gpuPulseActive && (
                <g clipPath="url(#dojo-hw-vram-bar-clip)">
                  <rect
                    x={0}
                    y={0}
                    width={42}
                    height={8}
                    fill="#ffffff"
                    rx={2}
                    className="dojo-hw-gauge-live-sheen"
                  />
                  <rect
                    x={Math.max(
                      0,
                      Math.min(300, (displayMetrics.gpuVramUtilizationPct / 100) * 300) - 3,
                    )}
                    y={0}
                    width={3}
                    height={8}
                    fill="#ffffff"
                    fillOpacity={0.75}
                    className="dojo-hw-gauge-tip-pulse"
                  />
                </g>
              )}
              <line
                x1={Math.round((criticalVramThreshold / 100) * 300)}
                x2={Math.round((criticalVramThreshold / 100) * 300)}
                y1={0}
                y2={8}
                stroke="#e11d48"
                strokeWidth={1.5}
                strokeOpacity={0.85}
              />
            </svg>
          </div>

          {/* Thermal & Power Strip */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
            <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <Thermometer className="w-3.5 h-3.5 text-amber-500" />
                Temp. GPU
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {displayMetrics.gpuTemperatureCelsius}°C
              </span>
            </div>
            <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <Zap className="w-3.5 h-3.5 text-indigo-500" />
                Pobór mocy
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {displayMetrics.gpuPowerDrawWatts} /{' '}
                {spec.gpuVramTotalMb ? snap.gpuPowerLimitWatts : 350} W
              </span>
            </div>
          </div>
        </div>

        {/* 3. RAM & V8 Sandbox Heap Card */}
        <div
          className={`dojo-hw-card-shell p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border space-y-3 ${
            ramTier === 'critical'
              ? 'border-red-400 dark:border-red-700'
              : ramTier === 'warning'
                ? 'border-amber-400 dark:border-amber-700'
                : 'border-slate-200 dark:border-slate-800'
          } ${ramCardPulseClass}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <HardDrive className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="truncate">Pamięć Operacyjna RAM &amp; Sterta V8</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ResourcePulseBeacon
                  tier={ramTier}
                  baseColor="#10b981"
                  pulseActive={ramPulseActive}
                  label={
                    ramTier === 'critical'
                      ? 'Presja pamięci'
                      : ramTier === 'warning'
                        ? 'Wysoka alokacja'
                        : 'Sterta stabilna'
                  }
                />
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  · Δ {formatSignedDeltaPct(sampleDeltas.ramDeltaPct)}
                </span>
              </div>
              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                {displayMetrics.ramUsedMb} MB używane z {snap.ramTotalMb} MB
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="text-right">
                <div
                  className={`text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 ${
                    ramPulseActive && ramTier === 'critical'
                      ? 'dojo-hw-usage-value-pulse-critical'
                      : ramPulseActive && ramTier === 'warning'
                        ? 'dojo-hw-usage-value-pulse-warning'
                        : ''
                  }`}
                >
                  {displayMetrics.ramUtilizationPct.toFixed(1)}%
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500">
                  Śr.: {report.rollingSummary.avgRamPct}% · Peak: {report.rollingSummary.peakRamPct}%
                </div>
              </div>
              <UsageRadialPulseGauge
                valuePct={displayMetrics.ramUtilizationPct}
                tier={ramTier}
                baseColor="#10b981"
                pulseActive={ramPulseActive}
                spikeSeq={spikeBursts.ramSeq}
                ariaLabel={`Wskaźnik użycia RAM: ${displayMetrics.ramUtilizationPct.toFixed(1)} procent`}
              />
            </div>
          </div>

          <svg viewBox="0 0 300 10" className="w-full h-2.5 rounded overflow-hidden bg-slate-200 dark:bg-slate-800">
            <defs>
              <clipPath id="dojo-hw-ram-bar-clip">
                <rect x={0} y={0} width={ramFillWidth} height={10} rx={3} />
              </clipPath>
            </defs>
            <rect
              x={0}
              y={0}
              width={ramFillWidth}
              height={10}
              fill={ramTier === 'critical' ? '#dc2626' : ramTier === 'warning' ? '#f59e0b' : '#10b981'}
              rx={3}
              className="dojo-hw-gauge-rect-smooth"
            />
            {ramPulseActive && (
              <g clipPath="url(#dojo-hw-ram-bar-clip)">
                <rect
                  x={0}
                  y={0}
                  width={42}
                  height={10}
                  fill="#ffffff"
                  rx={3}
                  className="dojo-hw-gauge-live-sheen"
                />
                <rect
                  x={Math.max(0, ramFillWidth - 3.5)}
                  y={0}
                  width={3.5}
                  height={10}
                  fill="#ffffff"
                  fillOpacity={0.75}
                  className="dojo-hw-gauge-tip-pulse"
                />
              </g>
            )}
            <line
              x1={Math.round((ramWarnPct / 100) * 300)}
              x2={Math.round((ramWarnPct / 100) * 300)}
              y1={0}
              y2={10}
              stroke="#f59e0b"
              strokeWidth={1.5}
              strokeOpacity={0.75}
            />
          </svg>

          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
            <span>Próg ostrzegawczy RAM: {ramWarnPct}%</span>
            <button
              type="button"
              onClick={() => focusThresholdInput('ram')}
              className="text-[11px] font-sans font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Edytuj limit RAM
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
            <span className="text-[10.5px] font-mono tabular-nums text-slate-500">
              {ramCardSparklineSource === 'live'
                ? `Okno: Live (${samples.length} próbek)`
                : ramTrendReport
                  ? `Trend RAM ${ramTrendRange} · Śr. ${ramTrendReport.summary.avgRamPct.toFixed(1)}% · Szczyt ${ramTrendReport.summary.peakRamPct.toFixed(1)}%`
                  : `Trend RAM ${ramTrendRange}`}
            </span>
            <div
              role="group"
              aria-label="Osobny przełącznik zakresu czasowego mini-wykresu zużycia pamięci RAM"
              className="inline-flex items-center p-0.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800"
            >
              <button
                type="button"
                aria-pressed={ramCardSparklineSource === 'live'}
                onClick={() => setRamCardSparklineSource('live')}
                className={`px-1.5 py-0.5 text-[10px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                  ramCardSparklineSource === 'live'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Live
              </button>
              <button
                type="button"
                aria-pressed={ramCardSparklineSource === 'trend' && ramTrendRange === '1h'}
                onClick={() => {
                  setRamCardSparklineSource('trend')
                  setRamTrendRange('1h')
                }}
                className={`px-1.5 py-0.5 text-[10px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                  ramCardSparklineSource === 'trend' && ramTrendRange === '1h'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                1h
              </button>
              <button
                type="button"
                aria-pressed={ramCardSparklineSource === 'trend' && ramTrendRange === '24h'}
                onClick={() => {
                  setRamCardSparklineSource('trend')
                  setRamTrendRange('24h')
                }}
                className={`px-1.5 py-0.5 text-[10px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                  ramCardSparklineSource === 'trend' && ramTrendRange === '24h'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                24h
              </button>
            </div>
          </div>

          {ramCardSparklineSource === 'live' ? (
            <ResourceMiniLineSparkline
              resourceKey="ram"
              samples={samples}
              thresholdPct={ramWarnPct}
              baseColor="#10b981"
              tier={ramTier}
              shouldAnimateD3={shouldAnimateD3}
              pulseActive={ramPulseActive}
              pollingIntervalMs={pollingIntervalMs}
              transitionPacing={transitionPacing}
            />
          ) : (
            <RamTrendMiniSparkline
              buckets={ramTrendBuckets}
              ramTrendRange={ramTrendRange}
              ramWarnPct={ramWarnPct}
              shouldAnimateD3={shouldAnimateD3}
              pulseActive={ramPulseActive}
              loading={ramTrendLoading}
              error={ramTrendError}
              onRetry={() => void fetchRamTrend(ramTrendRange, false)}
              instanceSuffix="card"
            />
          )}

          <div className="grid grid-cols-2 gap-2 pt-1 text-xs font-mono tabular-nums">
            <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-0.5">
              <div className="text-[10px] text-slate-500">V8 Heap (Used / Total)</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {snap.v8HeapUsedMb} / {snap.v8HeapTotalMb} MB
              </div>
            </div>
            <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-0.5">
              <div className="text-[10px] text-slate-500">Dojo Process RSS</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {snap.processRssMb} MB ({snap.activeDojoRunsCount} sesji)
              </div>
            </div>
          </div>

          <div className="pt-1 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
            <span>Limit sterty V8: {spec.v8HeapLimitMb} MB</span>
            <span>Próbka: {formatTimestamp(snap.timestamp)}</span>
          </div>
        </div>
      </div>

      {/* Dual-Layer Native + Viewport Fullscreen Charts Workspace (promotes mounted D3 SVGs in-place without unmounting) */}
      <div
        ref={fullscreenWorkspaceRef}
        role={fullscreenTarget !== null ? 'dialog' : undefined}
        aria-modal={fullscreenTarget !== null ? 'true' : undefined}
        aria-label={
          fullscreenTarget !== null
            ? 'Tryb pełnoekranowy wykresów monitorowania zasobów sprzętowych Dojo w czasie rzeczywistym'
            : undefined
        }
        className={
          fullscreenTarget !== null
            ? 'fixed inset-0 z-50 w-screen h-screen overflow-y-auto bg-slate-50 dark:bg-[#0B0F17] p-4 sm:p-6 flex flex-col gap-4'
            : 'space-y-4'
        }
      >
        {fullscreenTarget !== null && (
          <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
            {/* Fullscreen Command Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Activity className="w-4 h-4 text-sky-500 shrink-0" />
                  <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                    Tryb Pełnoekranowy — Wykresy Zasobów Sprzętowych Dojo (CPU / GPU / RAM)
                  </h2>
                  <span
                    className={`text-xs font-mono font-semibold ${
                      report.overallPressureLevel === 'nominal'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : report.overallPressureLevel === 'elevated'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    ·{' '}
                    {report.overallPressureLevel === 'nominal'
                      ? 'Stan: Nominalny'
                      : report.overallPressureLevel === 'elevated'
                        ? 'Stan: Podwyższone Obciążenie'
                        : 'Stan: Krytyczne Przeciążenie'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span>Host: {report.hostPlatform}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{spec.cpuLogicalCores} vCPU</span>
                  <span aria-hidden="true">·</span>
                  <span>{spec.gpuArchitecture}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {isNativeBrowserFullscreen ? 'Tryb: Natywny Fullscreen' : 'Tryb: Pełny Obszar Widoku'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">Skróty: 1–7 układ wykresów · Esc zamknij</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Segmented Fullscreen Chart Layout Switcher */}
                <div
                  role="group"
                  aria-label="Wybór układu wykresów w trybie pełnoekranowym"
                  className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
                >
                  <button
                    type="button"
                    aria-pressed={fullscreenTarget === 'all_charts'}
                    onClick={() => setFullscreenTarget('all_charts')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      fullscreenTarget === 'all_charts'
                        ? 'bg-sky-600 text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Wszystkie Wykresy (1)
                  </button>
                  <button
                    type="button"
                    aria-pressed={fullscreenTarget === 'realtime_telemetry'}
                    onClick={() => setFullscreenTarget('realtime_telemetry')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      fullscreenTarget === 'realtime_telemetry'
                        ? 'bg-indigo-600 text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Telemetria Live CPU/GPU/RAM (2)
                  </button>
                  <button
                    type="button"
                    aria-pressed={fullscreenTarget === 'cpu_trend'}
                    onClick={() => setFullscreenTarget('cpu_trend')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      fullscreenTarget === 'cpu_trend'
                        ? 'bg-sky-600 text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Trend CPU 1h / 24h (3)
                  </button>
                  <button
                    type="button"
                    aria-pressed={fullscreenTarget === 'ram_trend'}
                    onClick={() => setFullscreenTarget('ram_trend')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      fullscreenTarget === 'ram_trend'
                        ? 'bg-emerald-600 text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Trend RAM 1h / 24h (4)
                  </button>
                  <button
                    type="button"
                    aria-pressed={fullscreenTarget === 'vram_pie'}
                    onClick={() => setFullscreenTarget('vram_pie')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      fullscreenTarget === 'vram_pie'
                        ? 'bg-indigo-600 text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Alokacja VRAM (5)
                  </button>
                  <button
                    type="button"
                    aria-pressed={fullscreenTarget === 'vram_animated'}
                    onClick={() => setFullscreenTarget('vram_animated')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      fullscreenTarget === 'vram_animated'
                        ? 'bg-violet-600 text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Animacja VRAM Modele (6)
                  </button>
                  <button
                    type="button"
                    aria-pressed={fullscreenTarget === 'vram_trend'}
                    onClick={() => setFullscreenTarget('vram_trend')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      fullscreenTarget === 'vram_trend'
                        ? 'bg-violet-600 text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Trend VRAM (7)
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleUpdateConfig({ enabled: !livePolling })}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                    livePolling
                      ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {livePolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>
                    {livePolling
                      ? `Live (${Math.round(pollingIntervalMs / 1000)}s)`
                      : 'Wznów Telemetrię'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={samplingBusy}
                  onClick={() => void triggerTelemetrySample('sample', false)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${samplingBusy ? 'animate-spin' : ''}`} />
                  <span>Próbkuj Teraz</span>
                </button>

                <button
                  type="button"
                  disabled={samplingBusy}
                  onClick={() => void triggerTelemetrySample('stress_burst', false)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>Impuls Tensorowy</span>
                </button>

                <button
                  type="button"
                  disabled={samplingBusy}
                  onClick={() => void triggerTelemetrySample('vram_overload_90', false)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Symuluj VRAM &gt;90%</span>
                </button>

                <button
                  ref={fullscreenCloseBtnRef}
                  type="button"
                  aria-label="Zamknij tryb pełnoekranowy wykresów Dojo (Esc)"
                  onClick={exitDojoChartsFullscreen}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Zamknij Pełny Ekran (Esc)</span>
                </button>
              </div>
            </div>

            {/* Critical >90% GPU Alert Strip inside Fullscreen so operators never miss active alarms */}
            {showRealtimeGpuAlert && (
              <div
                role="alert"
                className="p-3 rounded-md bg-red-50 dark:bg-red-950/45 border border-red-300 dark:border-red-800 text-red-950 dark:text-red-100 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                  <span className="font-sans font-bold">
                    ALARM GPU &gt;{criticalGpuThreshold}%:
                  </span>
                  <span>
                    bieżące {snap.gpuUtilizationPct}% · szczyt{' '}
                    {activeGpuAlert?.gpuUtilizationPct ?? snap.gpuUtilizationPct}% ·{' '}
                    {snap.gpuTemperatureCelsius}°C · {snap.gpuPowerDrawWatts} W
                  </span>
                </div>
                {activeGpuAlert && !activeGpuAlert.acknowledged && (
                  <button
                    type="button"
                    disabled={acknowledgingAlert}
                    onClick={() => void handleAcknowledgeGpuAlert(activeGpuAlert.alertId)}
                    className="px-2.5 py-1 rounded border border-red-400 dark:border-red-700 bg-white dark:bg-slate-900 text-red-900 dark:text-red-100 font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Potwierdź Alarm GPU
                  </button>
                )}
              </div>
            )}

            {/* Critical >90% VRAM Alert Strip inside Fullscreen */}
            {showRealtimeVramAlert && (
              <div
                role="alert"
                className="p-3 rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-100 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  <HardDrive className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span className="font-sans font-bold">
                    ALARM VRAM &gt;{criticalVramThreshold}%:
                  </span>
                  <span>
                    bieżące {snap.gpuVramUtilizationPct.toFixed(1)}% ({snap.gpuVramUsedMb} /{' '}
                    {snap.gpuVramTotalMb} MB) · szczyt{' '}
                    {(activeVramAlert?.vramUtilizationPct ?? snap.gpuVramUtilizationPct).toFixed(1)}%
                  </span>
                </div>
                {activeVramAlert && !activeVramAlert.acknowledged && (
                  <button
                    type="button"
                    disabled={acknowledgingVramAlert}
                    onClick={() => void handleAcknowledgeVramAlert(activeVramAlert.alertId)}
                    className="px-2.5 py-1 rounded border border-rose-400 dark:border-rose-700 bg-white dark:bg-slate-900 text-rose-900 dark:text-rose-100 font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Potwierdź Alarm VRAM
                  </button>
                )}
              </div>
            )}

            {/* Compact 3-Column Live CPU / GPU / RAM Readout & Sparkline Strip */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    CPU · Procesor Hosta ({spec.cpuLogicalCores} vCPU)
                  </span>
                  <span className="font-mono tabular-nums font-bold text-sky-600 dark:text-sky-400">
                    {displayMetrics.cpuUtilizationPct.toFixed(1)}%{' '}
                    <span className="text-[11px] font-normal text-slate-500">
                      ({formatSignedDeltaPct(sampleDeltas.cpuDeltaPct)} · próg {cpuWarnPct}%)
                    </span>
                  </span>
                </div>
                <ResourceMiniLineSparkline
                  resourceKey="cpu"
                  instanceSuffix="fs"
                  samples={samples}
                  thresholdPct={cpuWarnPct}
                  baseColor="#0ea5e9"
                  tier={cpuTier}
                  shouldAnimateD3={shouldAnimateD3}
                  pulseActive={cpuPulseActive}
                  pollingIntervalMs={pollingIntervalMs}
                  transitionPacing={transitionPacing}
                />
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                  <span>
                    User {displayMetrics.cpuUserPct.toFixed(1)}% · Sys{' '}
                    {displayMetrics.cpuSystemPct.toFixed(1)}%
                  </span>
                  <span>Load 1m: {snap.cpuLoadAvg1m.toFixed(2)}</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    GPU · Akcelerator Tensorowy
                  </span>
                  <span
                    className={`font-mono tabular-nums font-bold ${
                      isSnapGpuOver90
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-indigo-600 dark:text-indigo-400'
                    }`}
                  >
                    {displayMetrics.gpuUtilizationPct.toFixed(1)}%{' '}
                    <span className="text-[11px] font-normal text-slate-500">
                      ({formatSignedDeltaPct(sampleDeltas.gpuDeltaPct)} · próg {gpuWarnPct}% / &gt;
                      {criticalGpuThreshold}%)
                    </span>
                  </span>
                </div>
                <ResourceMiniLineSparkline
                  resourceKey="gpu"
                  instanceSuffix="fs"
                  samples={samples}
                  thresholdPct={criticalGpuThreshold}
                  baseColor="#6366f1"
                  tier={gpuTier}
                  shouldAnimateD3={shouldAnimateD3}
                  pulseActive={gpuPulseActive}
                  pollingIntervalMs={pollingIntervalMs}
                  transitionPacing={transitionPacing}
                />
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                  <span>
                    VRAM {displayMetrics.gpuVramUsedMb} / {snap.gpuVramTotalMb} MB
                  </span>
                  <span>
                    {displayMetrics.gpuTemperatureCelsius}°C · {displayMetrics.gpuPowerDrawWatts} W
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    RAM · Pamięć Systemowa i V8
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                      {displayMetrics.ramUtilizationPct.toFixed(1)}%{' '}
                      <span className="text-[11px] font-normal text-slate-500">
                        ({formatSignedDeltaPct(sampleDeltas.ramDeltaPct)} · próg {ramWarnPct}%)
                      </span>
                    </span>
                    <div
                      role="group"
                      aria-label="Osobny przełącznik zakresu czasowego mini-wykresu pamięci RAM w trybie pełnoekranowym"
                      className="inline-flex items-center p-0.5 rounded bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800"
                    >
                      <button
                        type="button"
                        aria-pressed={ramCardSparklineSource === 'live'}
                        onClick={() => setRamCardSparklineSource('live')}
                        className={`px-1.5 py-0.5 text-[10px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                          ramCardSparklineSource === 'live'
                            ? 'bg-emerald-600 text-white font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Live
                      </button>
                      <button
                        type="button"
                        aria-pressed={ramCardSparklineSource === 'trend' && ramTrendRange === '1h'}
                        onClick={() => {
                          setRamCardSparklineSource('trend')
                          setRamTrendRange('1h')
                        }}
                        className={`px-1.5 py-0.5 text-[10px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                          ramCardSparklineSource === 'trend' && ramTrendRange === '1h'
                            ? 'bg-emerald-600 text-white font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        1h
                      </button>
                      <button
                        type="button"
                        aria-pressed={ramCardSparklineSource === 'trend' && ramTrendRange === '24h'}
                        onClick={() => {
                          setRamCardSparklineSource('trend')
                          setRamTrendRange('24h')
                        }}
                        className={`px-1.5 py-0.5 text-[10px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                          ramCardSparklineSource === 'trend' && ramTrendRange === '24h'
                            ? 'bg-emerald-600 text-white font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        24h
                      </button>
                    </div>
                  </div>
                </div>
                {ramCardSparklineSource === 'live' ? (
                  <ResourceMiniLineSparkline
                    resourceKey="ram"
                    instanceSuffix="fs"
                    samples={samples}
                    thresholdPct={ramWarnPct}
                    baseColor="#10b981"
                    tier={ramTier}
                    shouldAnimateD3={shouldAnimateD3}
                    pulseActive={ramPulseActive}
                    pollingIntervalMs={pollingIntervalMs}
                    transitionPacing={transitionPacing}
                  />
                ) : (
                  <RamTrendMiniSparkline
                    buckets={ramTrendBuckets}
                    ramTrendRange={ramTrendRange}
                    ramWarnPct={ramWarnPct}
                    shouldAnimateD3={shouldAnimateD3}
                    pulseActive={ramPulseActive}
                    loading={ramTrendLoading}
                    error={ramTrendError}
                    onRetry={() => void fetchRamTrend(ramTrendRange, false)}
                    instanceSuffix="fs"
                  />
                )}
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                  <span>
                    {displayMetrics.ramUsedMb} / {snap.ramTotalMb} MB
                  </span>
                  <span>
                    V8 {snap.v8HeapUsedMb} MB · RSS {snap.processRssMb} MB
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Detailed CPU Load Trend Chart with 1h / 24h Time-Range Selector */}
        <div
          className={
            fullscreenTarget === 'realtime_telemetry' ||
            fullscreenTarget === 'ram_trend' ||
            fullscreenTarget === 'vram_pie' ||
            fullscreenTarget === 'vram_animated' ||
            fullscreenTarget === 'vram_trend'
              ? 'hidden'
              : 'block'
          }
        >
          <DojoCpuLoadTrendChartSection
            cpuWarnPct={cpuWarnPct}
            liveLatestSample={liveLatestSample ?? snap}
            shouldAnimateD3={shouldAnimateD3}
            pulseActive={cpuPulseActive}
            burstRefreshToken={burstRefreshToken}
            layoutMode={
              fullscreenTarget === 'cpu_trend'
                ? 'fullscreen_single'
                : fullscreenTarget === 'all_charts'
                  ? 'fullscreen_dual'
                  : 'inline'
            }
            onOpenFullscreen={(triggerEl) => enterDojoChartsFullscreen('cpu_trend', triggerEl)}
            onExitFullscreen={exitDojoChartsFullscreen}
            onSwitchToSingleFullscreen={() => setFullscreenTarget('cpu_trend')}
            onSwitchToDualFullscreen={() => setFullscreenTarget('all_charts')}
          />
        </div>

        {/* Detailed RAM & V8 Heap Usage Trend Chart with Separate 1h / 24h Time-Range Switcher */}
        <div
          className={
            fullscreenTarget === 'realtime_telemetry' ||
            fullscreenTarget === 'cpu_trend' ||
            fullscreenTarget === 'vram_pie' ||
            fullscreenTarget === 'vram_animated' ||
            fullscreenTarget === 'vram_trend'
              ? 'hidden'
              : 'block'
          }
        >
          <DojoRamUsageTrendChartSection
            ramTrendRange={ramTrendRange}
            onChangeRamTrendRange={setRamTrendRange}
            trendReport={ramTrendReport}
            buckets={ramTrendBuckets}
            trendLoading={ramTrendLoading}
            trendRefreshing={ramTrendRefreshing}
            trendError={ramTrendError}
            onRefresh={() => void fetchRamTrend(ramTrendRange, false)}
            ramWarnPct={ramWarnPct}
            shouldAnimateD3={shouldAnimateD3}
            pulseActive={ramPulseActive}
            layoutMode={
              fullscreenTarget === 'ram_trend'
                ? 'fullscreen_single'
                : fullscreenTarget === 'all_charts'
                  ? 'fullscreen_dual'
                  : 'inline'
            }
            onOpenFullscreen={(triggerEl) => enterDojoChartsFullscreen('ram_trend', triggerEl)}
            onExitFullscreen={exitDojoChartsFullscreen}
            onSwitchToSingleFullscreen={() => setFullscreenTarget('ram_trend')}
            onSwitchToDualFullscreen={() => setFullscreenTarget('all_charts')}
          />
        </div>

        {/* Historical VRAM Usage Trend Line Chart with Time-Range Selector (15m / 1h / 6h / 24h) */}
        <div
          className={
            fullscreenTarget === 'realtime_telemetry' ||
            fullscreenTarget === 'cpu_trend' ||
            fullscreenTarget === 'ram_trend' ||
            fullscreenTarget === 'vram_pie' ||
            fullscreenTarget === 'vram_animated'
              ? 'hidden'
              : 'block'
          }
        >
          <DojoVramUsageTrendChart
            vramCriticalThresholdPct={criticalVramThreshold}
            liveLatestSample={liveLatestSample ?? snap}
            shouldAnimateD3={shouldAnimateD3}
            pulseActive={gpuPulseActive}
            refreshToken={burstRefreshToken}
            layoutMode={
              fullscreenTarget === 'vram_trend'
                ? 'fullscreen_single'
                : fullscreenTarget === 'all_charts'
                  ? 'fullscreen_dual'
                  : 'inline'
            }
            onOpenFullscreen={(triggerEl) => enterDojoChartsFullscreen('vram_trend', triggerEl)}
            onExitFullscreen={exitDojoChartsFullscreen}
            onSwitchToSingleFullscreen={() => setFullscreenTarget('vram_trend')}
            onSwitchToDualFullscreen={() => setFullscreenTarget('all_charts')}
          />
        </div>

        {/* D3 Pie / Donut Chart of VRAM Allocation Across Individual Model Instances */}
        <div
          className={
            fullscreenTarget === 'realtime_telemetry' ||
            fullscreenTarget === 'cpu_trend' ||
            fullscreenTarget === 'ram_trend' ||
            fullscreenTarget === 'vram_animated' ||
            fullscreenTarget === 'vram_trend'
              ? 'hidden'
              : 'block'
          }
        >
          <DojoVramModelAllocationPieChartSection
            instances={
              vramOverrideReport && vramOverrideReport.sampledAt > report.sampledAt
                ? vramOverrideReport.instances
                : report.vramModelAllocations
            }
            summary={
              vramOverrideReport && vramOverrideReport.sampledAt > report.sampledAt
                ? vramOverrideReport.summary
                : report.vramAllocationSummary
            }
            shouldAnimateD3={shouldAnimateD3}
            refreshing={vramRefreshing}
            refreshError={vramRefreshError}
            compactingBusy={samplingBusy}
            onRefreshVram={() => void fetchVramAllocation()}
            onCompactVram={() => void triggerTelemetrySample('compact_memory', false)}
            onSelectRun={onSelectRun}
            layoutMode={
              fullscreenTarget === 'vram_pie'
                ? 'fullscreen_single'
                : fullscreenTarget === 'all_charts'
                  ? 'fullscreen_dual'
                  : 'inline'
            }
            onFilterBreachHistoryByInstance={(targetInstId) => {
              if (fullscreenTarget !== null) {
                exitDojoChartsFullscreen()
              }
              setVramBreachFilterInstanceId(targetInstId)
              window.requestAnimationFrame(() => {
                vramBreachSectionRef.current?.scrollIntoView({
                  behavior: detectPrefersReducedMotion() ? 'auto' : 'smooth',
                  block: 'start',
                })
              })
            }}
            onOpenFullscreen={(triggerEl) => enterDojoChartsFullscreen('vram_pie', triggerEl)}
            onExitFullscreen={exitDojoChartsFullscreen}
            onSwitchToSingleFullscreen={() => setFullscreenTarget('vram_pie')}
            onSwitchToDualFullscreen={() => setFullscreenTarget('all_charts')}
          />
        </div>

        {/* Animated D3 VRAM Allocation Chart Broken Down by Active Models */}
        <div
          className={
            fullscreenTarget === 'realtime_telemetry' ||
            fullscreenTarget === 'cpu_trend' ||
            fullscreenTarget === 'ram_trend' ||
            fullscreenTarget === 'vram_pie' ||
            fullscreenTarget === 'vram_trend'
              ? 'hidden'
              : 'block'
          }
        >
          <DojoAnimatedVramModelAllocationChartSection
            history={
              vramOverrideReport?.history &&
              vramOverrideReport.sampledAt > report.sampledAt
                ? vramOverrideReport.history
                : report.vramAllocationHistory ?? []
            }
            instances={
              vramOverrideReport && vramOverrideReport.sampledAt > report.sampledAt
                ? vramOverrideReport.instances
                : report.vramModelAllocations
            }
            summary={
              vramOverrideReport && vramOverrideReport.sampledAt > report.sampledAt
                ? vramOverrideReport.summary
                : report.vramAllocationSummary
            }
            vramCriticalThresholdPct={criticalVramThreshold}
            shouldAnimateD3={shouldAnimateD3}
            pulseActive={gpuPulseActive}
            samplingBusy={samplingBusy}
            onSimulateVramOverload90={() => void triggerTelemetrySample('vram_overload_90', false)}
            onCompactVram={() => void triggerTelemetrySample('compact_memory', false)}
            onSelectRun={onSelectRun}
            layoutMode={
              fullscreenTarget === 'vram_animated'
                ? 'fullscreen_single'
                : fullscreenTarget === 'all_charts'
                  ? 'fullscreen_dual'
                  : 'inline'
            }
            onOpenFullscreen={(triggerEl) =>
              enterDojoChartsFullscreen('vram_animated', triggerEl)
            }
            onExitFullscreen={exitDojoChartsFullscreen}
            onSwitchToSingleFullscreen={() => setFullscreenTarget('vram_animated')}
            onSwitchToDualFullscreen={() => setFullscreenTarget('all_charts')}
          />
        </div>

        {/* Real-Time Multi-Line D3 Telemetry Chart + Active Dojo Workloads Allocation Table */}
        <div
          className={
            fullscreenTarget === 'cpu_trend' ||
            fullscreenTarget === 'ram_trend' ||
            fullscreenTarget === 'vram_pie' ||
            fullscreenTarget === 'vram_animated' ||
            fullscreenTarget === 'vram_trend'
              ? 'hidden'
              : fullscreenTarget !== null
                ? 'grid grid-cols-1 gap-4'
                : 'grid grid-cols-1 xl:grid-cols-12 gap-4'
          }
        >
          {/* D3 Real-Time CPU / GPU / RAM Chart */}
          <div
            className={`${
              fullscreenTarget !== null ? 'col-span-full bg-white dark:bg-[#111827]' : 'xl:col-span-7 bg-slate-50 dark:bg-[#0B0F17]'
            } p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2.5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Activity className="w-4 h-4 text-indigo-500 shrink-0" />
                <span>Wykres Telemetrii D3.js w Czasie Rzeczywistym ({samples.length} próbek)</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Segmented D3 Transition & Pulse Mode Selector */}
                <div
                  role="group"
                  aria-label="Tryb płynnych animacji wykresu D3 i pulsowania wskaźników"
                  className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => setAnimationMode('fluid_d3_and_pulse')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      animationMode === 'fluid_d3_and_pulse'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Płynne D3 + Puls
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnimationMode('fluid_d3_only')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      animationMode === 'fluid_d3_only'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Tylko Krzywe D3
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnimationMode('instant')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      animationMode === 'instant'
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Bez Animacji
                  </button>
                </div>

                {/* Interactive Series Focus Legend with Live Pulsing Telemetry Beacons */}
                <div
                  role="group"
                  aria-label="Filtruj serię wykresu liniowego CPU GPU RAM"
                  className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums"
                >
                  <button
                    type="button"
                    onClick={() => setFocusedSeries('all')}
                    className={`px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      focusedSeries === 'all'
                        ? 'bg-slate-900 dark:bg-slate-800 text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Wszystkie
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusedSeries((prev) => (prev === 'cpu' ? 'all' : 'cpu'))}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      focusedSeries === 'cpu'
                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold'
                        : 'text-sky-600 dark:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <SeriesLegendPulseDot
                      tier={cpuTier}
                      baseColor="#0ea5e9"
                      pulseActive={cpuPulseActive}
                    />
                    <span>CPU: {displayMetrics.cpuUtilizationPct.toFixed(1)}%</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusedSeries((prev) => (prev === 'gpu' ? 'all' : 'gpu'))}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      focusedSeries === 'gpu'
                        ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold'
                        : isSnapGpuOver90
                          ? 'text-red-600 dark:text-red-400 font-bold'
                          : 'text-indigo-600 dark:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <SeriesLegendPulseDot
                      tier={gpuTier}
                      baseColor="#6366f1"
                      pulseActive={gpuPulseActive}
                    />
                    <span>GPU: {displayMetrics.gpuUtilizationPct.toFixed(1)}%</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusedSeries((prev) => (prev === 'ram' ? 'all' : 'ram'))}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      focusedSeries === 'ram'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                        : 'text-emerald-600 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <SeriesLegendPulseDot
                      tier={ramTier}
                      baseColor="#10b981"
                      pulseActive={ramPulseActive}
                    />
                    <span>RAM: {displayMetrics.ramUtilizationPct.toFixed(1)}%</span>
                  </button>
                </div>

                {fullscreenTarget === null && (
                  <button
                    type="button"
                    aria-label="Otwórz wykres telemetrii D3 w czasie rzeczywistym w trybie pełnoekranowym"
                    onClick={(e) => enterDojoChartsFullscreen('realtime_telemetry', e.currentTarget)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Pełny Ekran</span>
                  </button>
                )}

                {fullscreenTarget === 'all_charts' && (
                  <button
                    type="button"
                    aria-label="Powiększ wykres telemetrii D3 w czasie rzeczywistym na cały ekran"
                    onClick={() => setFullscreenTarget('realtime_telemetry')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Powiększ Wykres</span>
                  </button>
                )}

                {fullscreenTarget === 'realtime_telemetry' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setFullscreenTarget('all_charts')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Widok Podwójny</span>
                    </button>
                    <button
                      type="button"
                      onClick={exitDojoChartsFullscreen}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Minimize2 className="w-3 h-3" />
                      <span>Zamknij Pełny Ekran</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Live / Hovered Sample Telemetry Readout Line */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {isHoverInspecting ? 'Inspekcja próbki:' : 'Bieżąca próbka:'}{' '}
                  {snap.timestamp.slice(11, 19)} UTC
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-sky-600 dark:text-sky-400 font-semibold">
                  CPU: {snap.cpuUtilizationPct.toFixed(1)}%
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    snap.gpuUtilizationPct > criticalGpuThreshold
                      ? 'text-red-600 dark:text-red-400 font-bold'
                      : 'text-indigo-600 dark:text-indigo-400 font-semibold'
                  }
                >
                  GPU: {snap.gpuUtilizationPct.toFixed(1)}% ({snap.gpuTemperatureCelsius}°C ·{' '}
                  {snap.gpuPowerDrawWatts} W)
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  RAM: {snap.ramUtilizationPct.toFixed(1)}% ({snap.ramUsedMb} MB)
                </span>
                <span aria-hidden="true">·</span>
                <span>Sesje Dojo: {snap.activeDojoRunsCount}</span>
              </div>
              {fullscreenTarget !== null && (
                <span className="text-[10.5px] text-slate-500">
                  Rozdzielczość D3: {mainChartDims.width} × {mainChartDims.height} px
                </span>
              )}
            </div>

            <div
              tabIndex={0}
              role="application"
              aria-label="Interaktywny wykres telemetrii D3 zasobów CPU, GPU i RAM w czasie rzeczywistym. Użyj strzałek w lewo i w prawo do inspekcji próbek."
              onKeyDown={(e) => {
                if (samples.length < 2) return
                if (e.key === 'ArrowLeft') {
                  e.preventDefault()
                  setHoveredSampleIndex((prev) =>
                    prev === null ? samples.length - 2 : Math.max(0, prev - 1),
                  )
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault()
                  setHoveredSampleIndex((prev) =>
                    prev === null ? samples.length - 1 : Math.min(samples.length - 1, prev + 1),
                  )
                } else if (e.key === 'Home') {
                  e.preventDefault()
                  setHoveredSampleIndex(0)
                } else if (e.key === 'End') {
                  e.preventDefault()
                  setHoveredSampleIndex(samples.length - 1)
                } else if (e.key === 'Escape' && fullscreenTarget === null) {
                  setHoveredSampleIndex(null)
                }
              }}
              className="relative rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F17] p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <svg
                ref={svgRef}
                viewBox={`0 0 ${mainChartDims.width} ${mainChartDims.height}`}
                className={`w-full ${
                  fullscreenTarget === 'realtime_telemetry'
                    ? 'h-[54vh] min-h-[340px] max-h-[640px]'
                    : fullscreenTarget === 'all_charts'
                      ? 'h-64 xl:h-72'
                      : 'h-48'
                } text-slate-700 dark:text-slate-300 select-none`}
                onMouseMove={(e) => {
                  if (samples.length < 2) return
                  const rect = e.currentTarget.getBoundingClientRect()
                  const padLeftRatio = 38 / mainChartDims.width
                  const plotWidthRatio = (mainChartDims.width - 62) / mainChartDims.width
                  const rawRatio = (e.clientX - rect.left) / Math.max(1, rect.width)
                  const relX = Math.max(
                    0,
                    Math.min(1, (rawRatio - padLeftRatio) / plotWidthRatio),
                  )
                  const idx = Math.min(
                    samples.length - 1,
                    Math.max(0, Math.round(relX * (samples.length - 1))),
                  )
                  setHoveredSampleIndex(idx)
                }}
                onMouseLeave={() => setHoveredSampleIndex(null)}
              />
            </div>
          </div>

          {/* Active Dojo Workloads Resource Attribution Table (hidden in Fullscreen so charts occupy 100% width) */}
          <div
            className={`${
              fullscreenTarget !== null ? 'hidden' : 'xl:col-span-5'
            } p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2.5`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Layers className="w-4 h-4 text-emerald-500" />
                <span>Alokacja Zasobów per Sesja Dojo ({report.activeDojoWorkloads.length})</span>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Atrybucja CPU / GPU / VRAM
              </span>
            </div>

          <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[10px] font-mono text-slate-500">
                  <th className="py-1.5 px-2.5">Sesja / Skill Dojo</th>
                  <th className="py-1.5 px-2 text-right">CPU</th>
                  <th className="py-1.5 px-2 text-right">GPU</th>
                  <th className="py-1.5 px-2 text-right">VRAM</th>
                  <th className="py-1.5 px-2.5 text-right">RAM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {report.activeDojoWorkloads.map((w) => {
                  const isRunningWorkload = w.status === 'running'
                  return (
                    <tr
                      key={w.runId}
                      onClick={() => onSelectRun?.(w.runId)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                    >
                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-1.5">
                          {isRunningWorkload && (
                            <svg
                              viewBox="0 0 14 14"
                              className="w-3 h-3 shrink-0 overflow-visible"
                              aria-hidden="true"
                            >
                              {pulseEffectsEnabled && (
                                <circle
                                  cx={7}
                                  cy={7}
                                  r={2.8}
                                  fill="none"
                                  stroke="#10b981"
                                  strokeWidth={1.2}
                                  className="dojo-hw-pulse-ring-nominal"
                                />
                              )}
                              <circle cx={7} cy={7} r={2.6} fill="#10b981" />
                            </svg>
                          )}
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[160px]">
                            {w.runTitle}
                          </div>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate max-w-[175px]">
                          {w.runId} · {w.skillSlug ?? 'general-eval'} ({w.status})
                        </div>
                      </td>
                      <td className="py-2 px-2 font-mono tabular-nums text-right text-sky-600 dark:text-sky-400 font-semibold">
                        {w.cpuSharePct}%
                      </td>
                      <td className="py-2 px-2 font-mono tabular-nums text-right text-indigo-600 dark:text-indigo-400 font-semibold">
                        {w.gpuSharePct}%
                      </td>
                      <td className="py-2 px-2 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                        {w.vramAllocatedMb} MB
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums text-right text-emerald-600 dark:text-emerald-400">
                        {w.ramAllocatedMb} MB
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      </div>

      {/* Recent >90% GPU Overload Alert History */}
      {report.recentGpuOverloadAlerts && report.recentGpuOverloadAlerts.length > 0 && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Dziennik Zdarzeń Przeciążenia GPU &gt;{criticalGpuThreshold}% (
              {report.recentGpuOverloadAlerts.length})
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {report.recentGpuOverloadAlerts.slice(0, 3).map((evt) => (
              <div
                key={evt.alertId}
                className="p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                    GPU {evt.gpuUtilizationPct}% · {evt.gpuTemperatureCelsius}°C · {evt.gpuPowerDrawWatts} W
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                    {formatTimestamp(evt.triggeredAt)} ·{' '}
                    {evt.acknowledged ? 'Potwierdzony' : 'Aktywny'}
                  </div>
                </div>
                {!evt.acknowledged && (
                  <button
                    type="button"
                    onClick={() => void handleAcknowledgeGpuAlert(evt.alertId)}
                    className="px-2 py-1 text-[11px] font-medium rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Potwierdź
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Full VRAM Threshold Breach History View with Model-Instance Filtering */}
      <div ref={vramBreachSectionRef}>
        <DojoVramBreachHistoryView
          compactEmbedded
          refreshToken={
            burstRefreshToken +
            (report.recentVramOverloadAlerts?.length ?? 0) * 100 +
            (report.vramOverloadActive ? 1 : 0)
          }
          externalFilterInstanceId={vramBreachFilterInstanceId}
          onClearExternalFilterInstance={() => setVramBreachFilterInstanceId(null)}
          onSelectRun={onSelectRun}
          onHardwareReportUpdated={(updatedHw) => {
            lastLocalMutationAtRef.current = Date.now()
            setReport(updatedHw)
          }}
        />
      </div>
    </div>
  )
}

export { DojoRealtimeHardwareMonitorPanel as DojoRealtimeHardwareMonitor }

