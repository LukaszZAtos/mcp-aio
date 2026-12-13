import { __t } from '../lib/i18n'
import * as d3 from 'd3'
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  ExternalLink,
  Flame,
  History,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { chartPalette } from '../lib/chart-colors'
import type {
  HeatmapCellRecord,
  NavSection,
  PerformanceHeatmapResponse,
} from '../types'

interface PerformanceHeatmapViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

type HeatmapDimensionMode = 'stage' | 'tool'
type HeatmapMetricMode = 'hotspot' | 'p95' | 'avg' | 'error_rate'

const METRIC_OPTIONS: Array<{ id: HeatmapMetricMode; label: string; unit: string }> = [
  { id: 'hotspot', label: __t('indeks-hotspotu-9gsmy3'), unit: __t('pkt-s37xrc') },
  { id: 'p95', label: __t('opoznienie-p95-cnql5p'), unit: 'ms' },
  { id: 'avg', label: __t('srednie-opoznienie-lgzi3m'), unit: 'ms' },
  { id: 'error_rate', label: __t('wskaznik-bledow-4vygnu'), unit: '%' },
]

const WINDOW_OPTIONS: Array<{ days: number; label: string }> = [
  { days: 7, label: __t('7-dni-zuk5dz') },
  { days: 30, label: __t('30-dni-460g5j') },
  { days: 90, label: __t('90-dni-iiby8p') },
]

function metricValueOf(cell: HeatmapCellRecord | undefined, metric: HeatmapMetricMode): number {
  if (!cell || cell.callCount === 0) return 0
  if (metric === 'p95') return cell.p95LatencyMs
  if (metric === 'avg') return cell.avgLatencyMs
  if (metric === 'error_rate') return cell.errorRate
  return cell.hotspotScore
}

function formatMetricCellLabel(cell: HeatmapCellRecord | undefined, metric: HeatmapMetricMode): string {
  if (!cell || cell.callCount === 0) return '—'
  if (metric === 'p95') return `${cell.p95LatencyMs} ms`
  if (metric === 'avg') return `${cell.avgLatencyMs} ms`
  if (metric === 'error_rate') return `${cell.errorRate.toFixed(1)}%`
  return __t('0-pkt-bcrbgu', { 0: cell.hotspotScore.toFixed(0) })
}

export function PerformanceHeatmapView({ refreshSignal, onNavigate }: PerformanceHeatmapViewProps) {
  const [days, setDays] = useState<number>(30)
  const [dimensionMode, setDimensionMode] = useState<HeatmapDimensionMode>('stage')
  const [metricMode, setMetricMode] = useState<HeatmapMetricMode>('hotspot')
  const [skillSearch, setSkillSearch] = useState('')
  const [onlyActiveSkills, setOnlyActiveSkills] = useState(false)

  const [report, setReport] = useState<PerformanceHeatmapResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null)
  const [hoveredCellKey, setHoveredCellKey] = useState<string | null>(null)

  const loadReport = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiRequest<PerformanceHeatmapResponse>(
        `/api/analytics/performance-heatmap?days=${days}`,
      )
      setReport(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-danych-tug0ln'))
    } finally {
      setLoading(false)
    }
  }, [days])

  useEffect(() => {
    void loadReport()
  }, [loadReport, refreshSignal])

  const filteredSkills = useMemo(() => {
    if (!report) return []
    const q = skillSearch.trim().toLowerCase()
    return report.skills.filter((s) => {
      if (onlyActiveSkills && s.totalCalls === 0) return false
      if (!q) return true
      return s.skillName.toLowerCase().includes(q) || s.skillSlug.toLowerCase().includes(q)
    })
  }, [report, skillSearch, onlyActiveSkills])

  const columns = useMemo(() => {
    if (!report) return []
    if (dimensionMode === 'stage') {
      return report.stages.map((st) => ({
        id: st.id,
        label: st.shortLabel,
        subLabel: st.label,
        description: st.description,
      }))
    }
    return report.topToolColumns.map((tc) => ({
      id: tc.id,
      label: tc.label,
      subLabel: `${tc.group} (${tc.totalCalls}x)`,
      description: __t('grupa-narzedzi-mcp-0-xf9d1b', { 0: tc.group }),
    }))
  }, [report, dimensionMode])

  const activeCells = useMemo(() => {
    if (!report) return []
    return dimensionMode === 'stage' ? report.stageCells : report.toolCells
  }, [report, dimensionMode])

  const cellByKey = useMemo(() => {
    const map = new Map<string, HeatmapCellRecord>()
    for (const c of activeCells) {
      map.set(c.cellKey, c)
    }
    return map
  }, [activeCells])

  // Auto-select highest hotspot cell when report or dimension changes
  useEffect(() => {
    if (activeCells.length === 0) {
      setSelectedCellKey(null)
      return
    }
    if (selectedCellKey && cellByKey.has(selectedCellKey)) {
      return
    }
    const sorted = [...activeCells].sort(
      (a, b) => metricValueOf(b, metricMode) - metricValueOf(a, metricMode) || b.callCount - a.callCount,
    )
    setSelectedCellKey(sorted[0]?.cellKey ?? null)
  }, [activeCells, cellByKey, metricMode, selectedCellKey])

  const [viewportWidth, setViewportWidth] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth))
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  // Below 560 px a five-column matrix cannot stay legible, so the same data
  // renders as a one-column list. Between 560 and 1023 px the matrix uses
  // smaller cells and a shorter label gutter, keeping the 11 px type.
  const compactMatrix = viewportWidth < 1024
  const listMode = viewportWidth < 560

  const selectedCell = selectedCellKey ? cellByKey.get(selectedCellKey) ?? null : null
  const activeInspectCell = hoveredCellKey ? cellByKey.get(hoveredCellKey) ?? selectedCell : selectedCell

  // D3 layout scales & color interpolation for SVG heatmap
  const d3Matrix = useMemo(() => {
    const rowCount = Math.max(1, filteredSkills.length)
    const colCount = Math.max(1, columns.length)
    const margin = { top: 54, right: compactMatrix ? 12 : 20, bottom: 20, left: compactMatrix ? 112 : 224 }
    const cellWidth = dimensionMode === 'stage' ? (compactMatrix ? 84 : 128) : (compactMatrix ? 76 : 108)
    const cellHeight = 46
    const innerWidth = colCount * cellWidth
    const innerHeight = rowCount * cellHeight
    const svgWidth = margin.left + innerWidth + margin.right
    const svgHeight = margin.top + innerHeight + margin.bottom

    const xScale = d3
      .scaleBand<string>()
      .domain(columns.map((c) => c.id))
      .range([0, innerWidth])
      .paddingInner(0.08)
      .paddingOuter(0.02)

    const yScale = d3
      .scaleBand<string>()
      .domain(filteredSkills.map((s) => s.skillSlug))
      .range([0, innerHeight])
      .paddingInner(0.12)
      .paddingOuter(0.04)

    const values = activeCells.map((c) => metricValueOf(c, metricMode)).filter((v) => v > 0)
    const rawMax = d3.max(values) ?? 0
    const domainMax =
      metricMode === 'hotspot' || metricMode === 'error_rate'
        ? Math.max(25, Math.min(100, rawMax || 100))
        : Math.max(100, rawMax || 500)

    // Calibrated 4-stop analytical heat ramp (low cool -> warning -> hotspot),
    // read from the theme tokens because d3 interpolates real colours.
    const palette = chartPalette()
    const colorScale = d3
      .scaleLinear<string>()
      .domain([0, domainMax * 0.35, domainMax * 0.7, domainMax])
      .range([palette[1]!, palette[1]!, palette[3]!, palette[4]!])
      .clamp(true)
      .interpolate(d3.interpolateRgb)

    const legendTicks = d3.scaleLinear().domain([0, domainMax]).ticks(5)
    const legendStops = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      offset: `${t * 100}%`,
      color: colorScale(domainMax * t),
    }))

    return {
      margin,
      svgWidth,
      svgHeight,
      innerWidth,
      innerHeight,
      xScale,
      yScale,
      domainMax,
      colorScale,
      legendTicks,
      legendStops,
    }
  }, [filteredSkills, columns, activeCells, metricMode, dimensionMode, compactMatrix])

  // D3 stage-level aggregate bottleneck bar scale
  const stageBottlenecks = useMemo(() => {
    if (!report) return { rows: [], xScale: d3.scaleLinear().domain([0, 100]).range([0, 260]) }
    const rows = report.stages.map((st) => {
      const cells = report.stageCells.filter((c) => c.columnId === st.id)
      const calls = d3.sum(cells, (c) => c.callCount)
      const errors = d3.sum(cells, (c) => c.errorCount)
      const weightedAvg =
        calls > 0 ? Math.round(d3.sum(cells, (c) => c.avgLatencyMs * c.callCount) / calls) : 0
      const maxP95 = d3.max(cells, (c) => c.p95LatencyMs) ?? 0
      const errorRate = calls > 0 ? Number(((errors / calls) * 100).toFixed(1)) : 0
      return {
        stage: st,
        calls,
        errors,
        errorRate,
        avgLatencyMs: weightedAvg,
        p95LatencyMs: maxP95,
      }
    })
    const maxLat = Math.max(100, d3.max(rows, (r) => r.p95LatencyMs) ?? 100)
    const xScale = d3.scaleLinear().domain([0, maxLat]).range([0, 240]).clamp(true)
    return { rows, xScale, maxLat }
  }, [report])

  const activeMetricMeta = METRIC_OPTIONS.find((m) => m.id === metricMode) ?? METRIC_OPTIONS[0]!

  return (
    <div className="space-y-6">
      {/* Control Toolbar & Analytical Context */}
      <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold tracking-tight flex items-center gap-2">
              <Flame className="w-4 h-4 text-warn shrink-0" />
              {__t('mapa-ciepla-wydajnosci-i-bledow-5d74k2')}{' '}</h2>
            <p className="text-xs text-ink">
              {__t('agregacja-opoznien-wykonania-p50-srednia-kp462p')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Time window segmented control */}
            <div className="inline-flex flex-wrap p-0.5 rounded-md bg-raised border border-line">
              {WINDOW_OPTIONS.map((w) => (
                <button
                  key={w.days}
                  type="button"
                  onClick={() => setDays(w.days)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                    days === w.days
                      ? 'bg-surface text-ink'
                      : 'text-muted-ink hover:text-ink'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {__t('odswiez-rx68qi')}{' '}</button>
          </div>
        </div>

        {/* Summary Quantitative Strip */}
        {report && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-3 border-t border-line text-xs">
            <div>
              <p className="text-muted-ink">{__t('wywolania-narzedzi-p6gdiz')}</p>
              <p className="text-base font-semibold font-mono tabular-nums mt-0.5">
                {report.totals.totalCalls}
              </p>
            </div>
            <div>
              <p className="text-muted-ink">{__t('aktywne-skille-kaacve')}</p>
              <p className="text-base font-semibold font-mono tabular-nums mt-0.5">
                {report.totals.skillsActive} / {report.skills.length}
              </p>
            </div>
            <div>
              <p className="text-muted-ink">{__t('opoznienie-p50-p95-wiwkgx')}</p>
              <p className="text-base font-semibold font-mono tabular-nums mt-0.5">
                {report.totals.p50LatencyMs} ms · {report.totals.p95LatencyMs} ms
              </p>
            </div>
            <div>
              <p className="text-muted-ink">{__t('wskaznik-bledow-4vygnu')}</p>
              <p
                className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${
                  report.totals.overallErrorRate >= 15
                    ? 'text-danger'
                    : report.totals.overallErrorRate > 0
                      ? 'text-warn'
                      : 'text-ok'
                }`}
              >
                {report.totals.overallErrorRate.toFixed(1)}% ({report.totals.totalErrors})
              </p>
            </div>
            <div>
              <p className="text-muted-ink">{__t('zuzycie-tokenow-tt2sc1')}</p>
              <p className="text-base font-semibold font-mono tabular-nums mt-0.5">
                {report.totals.totalTokens.toLocaleString('pl-PL')}
              </p>
            </div>
          </div>
        )}

        {/* Dimension, Metric & Skill Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line">
          <div className="flex flex-wrap items-center gap-2">
            {/* Dimension Mode: Logic Stages vs Top MCP Tools */}
            <div className="inline-flex flex-wrap p-0.5 rounded-md bg-raised border border-line">
              <button
                type="button"
                onClick={() => setDimensionMode('stage')}
                className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                  dimensionMode === 'stage'
                    ? 'bg-surface text-ink'
                    : 'text-muted-ink'
                }`}
              >
                {__t('os-x-etapy-przeplywu-logiki-x3e7pd')}</button>
              <button
                type="button"
                onClick={() => setDimensionMode('tool')}
                className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                  dimensionMode === 'tool'
                    ? 'bg-surface text-ink'
                    : 'text-muted-ink'
                }`}
              >
                {__t('os-x-najczestsze-narzedzia-mcp-stc3av')}</button>
            </div>

            {/* Metric Mode */}
            <div className="inline-flex flex-wrap p-0.5 rounded-md bg-raised border border-line">
              {METRIC_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMetricMode(m.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                    metricMode === m.id
                      ? 'bg-accent text-on-accent'
                      : 'text-ink hover:text-ink'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={onlyActiveSkills}
                onChange={(e) => setOnlyActiveSkills(e.target.checked)}
                className="rounded border-line"
              />
              <span>{__t('tylko-skille-z-ruchem-wscp82')}</span>
            </label>

            <input
              type="search"
              value={skillSearch}
              onChange={(e) => setSkillSearch(e.target.value)}
              placeholder={__t('filtruj-skille-jufcqr')}
              className="px-3 py-1.5 text-xs rounded-md bg-raised border border-line min-w-[180px]"
            />
          </div>
        </div>
      </section>

      {/* Main Split: D3 Heatmap Canvas (Left 8 cols) + Hotspot Evidence Inspector (Right 4 cols) */}
      {loading && !report ? (
        <div className="bg-surface border border-line rounded-lg p-6 space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-10 rounded bg-raised animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div className="bg-surface border border-danger rounded-lg p-6 space-y-3 text-xs">
          <p className="font-semibold text-danger flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {__t('blad-ladowania-mapy-ciepla-6z1mcn')}{' '}</p>
          <p className="text-ink">{error}</p>
          <button
            type="button"
            onClick={() => void loadReport()}
            className="px-3 py-1.5 rounded-md bg-accent text-on-accent font-medium cursor-pointer"
          >
            {__t('sprobuj-ponownie-algobr')}</button>
        </div>
      ) : report && report.totals.totalCalls === 0 ? (
        <div className="bg-surface border border-line rounded-lg p-8 text-center space-y-3">
          <p className="text-sm font-semibold">{__t('brak-zarejestrowanych-wywolan-narzedzi-w-pyt8x2')}{days} {__t('dni-ja5t5l')}</p>
          <p className="text-xs text-muted-ink max-w-md mx-auto">
            {__t('uruchom-scenariusz-ze-skillem-w-ckjzb3')}</p>
          <button
            type="button"
            onClick={() => onNavigate('dojo')}
            className="px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
          >
            {__t('przejdz-do-poligonu-dojo-1967xa')}</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column: D3 SVG Heatmap + Stage Flow Profile */}
          <div className="xl:col-span-8 space-y-6">
            <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold">
                    {__t('macierz-d3-skille-xhyf7c')}{' '}{dimensionMode === 'stage' ? __t('etapy-logiki-agenta-6akisr') : __t('narzedzia-mcp-b2gbg7')}
                  </h3>
                  <p className="text-xs text-muted-ink">
                    {__t('skala-koloru-n4kj3t')}{' '}{activeMetricMeta.label} ({activeMetricMeta.unit}{__t('kazda-komorka-zawiera-wartosc-liczbowa-yqfk8q')}{' '}</p>
                </div>

                {/* D3 Continuous Legend */}
                <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-muted-ink">
                  <span>0 {activeMetricMeta.unit}</span>
                  <svg width={132} height={14} aria-label={__t('skala-kolorow-d3-o5i69h')} className="rounded overflow-hidden shrink-0">
                    <defs>
                      <linearGradient id="d3-heatmap-legend-grad" x1="0%" x2="100%" y1="0%" y2="0%">
                        {d3Matrix.legendStops.map((st) => (
                          <stop key={st.offset} offset={st.offset} stopColor={st.color} />
                        ))}
                      </linearGradient>
                    </defs>
                    <rect x={0} y={2} width={132} height={10} rx={3} fill="url(#d3-heatmap-legend-grad)" />
                  </svg>
                  <span>
                    {Math.round(d3Matrix.domainMax)} {activeMetricMeta.unit}
                  </span>
                </div>
              </div>

              {filteredSkills.length === 0 || columns.length === 0 ? (
                <div className="p-6 text-xs text-muted-ink">
                  {__t('brak-wierszy-pasujacych-do-filtra-55tydo')}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setSkillSearch('')
                      setOnlyActiveSkills(false)
                    }}
                    className="text-accent underline cursor-pointer"
                  >
                    {__t('wyczysc-filtr-szujuc')}</button>
                </div>
              ) : listMode ? (
                <ul className="space-y-3">
                  {filteredSkills.map((skill) => (
                    <li key={skill.skillSlug} className="rounded-md border border-line bg-raised/40 p-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-xs font-semibold text-ink">{skill.skillName}</p>
                        <p className="text-[11px] font-mono tabular-nums text-muted-ink">
                          {skill.totalCalls} {__t('wywolan-p95-fjhtal')}{' '}{skill.p95LatencyMs} {__t('ms-bledy-25mwfw')}{' '}{skill.errorRate}%
                        </p>
                      </div>
                      <div className="mt-2 grid grid-cols-1 gap-1">
                        {columns.map((col) => {
                          const cKey = `${skill.skillSlug}::${col.id}`
                          const cell = cellByKey.get(cKey)
                          const val = metricValueOf(cell, metricMode)
                          const hasCalls = Boolean(cell && cell.callCount > 0)
                          return (
                            <button
                              key={col.id}
                              type="button"
                              disabled={!hasCalls}
                              onClick={() => hasCalls && setSelectedCellKey(cKey)}
                              aria-label={__t('0-w-kolumnie-1-2-409kzs', { 0: skill.skillName, 1: col.label, 2: formatMetricCellLabel(cell, metricMode), 3: cell?.callCount ?? 0, 4: cell?.errorRate ?? 0 })}
                              className={`flex min-w-0 items-center gap-2 rounded px-2 py-1 text-left text-[11px] ${
                                hasCalls ? 'cursor-pointer hover:bg-surface' : 'opacity-70'
                              } ${selectedCellKey === cKey ? 'ring-1 ring-accent' : ''}`}
                            >
                              <span
                                aria-hidden="true"
                                className="h-3 w-3 shrink-0 rounded-sm border border-line"
                                style={{ background: hasCalls ? d3Matrix.colorScale(val) : 'transparent' }}
                              />
                              <span className="min-w-0 flex-1 truncate text-muted-ink">{col.label}</span>
                              <span className="shrink-0 font-mono tabular-nums text-ink">
                                {hasCalls && cell ? `${formatMetricCellLabel(cell, metricMode)} · ${cell.callCount}x` : '—'}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="min-w-0 pb-1">
                  <svg
                    width={d3Matrix.svgWidth}
                    height={d3Matrix.svgHeight}
                    viewBox={`0 0 ${d3Matrix.svgWidth} ${d3Matrix.svgHeight}`}
                    className="h-auto max-w-full select-none"
                    role="grid"
                    aria-label={__t('mapa-ciepla-opoznien-i-bledow-85e232')}
                  >
                    <g transform={`translate(${d3Matrix.margin.left},${d3Matrix.margin.top})`}>
                      {/* Column Headers */}
                      {columns.map((col) => {
                        const x = d3Matrix.xScale(col.id) ?? 0
                        const bw = d3Matrix.xScale.bandwidth()
                        return (
                          <g key={col.id} transform={`translate(${x + bw / 2}, -12)`}>
                            <text
                              textAnchor="middle"
                              className="fill-ink text-[11px] font-semibold font-mono"
                            >
                              {col.label.length > (compactMatrix ? 12 : 16)
                                ? `${col.label.slice(0, compactMatrix ? 11 : 15)}…`
                                : col.label}
                            </text>
                            <title>{`${col.subLabel}\n${col.description}`}</title>
                          </g>
                        )
                      })}

                      {/* Skill Rows & Matrix Cells */}
                      {filteredSkills.map((skill) => {
                        const y = d3Matrix.yScale(skill.skillSlug) ?? 0
                        const bh = d3Matrix.yScale.bandwidth()
                        const labelText =
                          skill.skillName.length > (compactMatrix ? 16 : 27)
                            ? `${skill.skillName.slice(0, compactMatrix ? 15 : 26)}…`
                            : skill.skillName

                        return (
                          <g key={skill.skillSlug} transform={`translate(0, ${y})`} role="row">
                            {/* Row Label */}
                            <g transform={`translate(-12, ${bh / 2})`}>
                              <text
                                textAnchor="end"
                                dominantBaseline="middle"
                                className="fill-ink text-[11px] font-medium"
                              >
                                {labelText}
                              </text>
                              <title>{__t('0-1-2-wywolan-p95-tah476', { 0: skill.skillName, 1: skill.skillSlug, 2: skill.totalCalls, 3: skill.p95LatencyMs, 4: skill.errorRate })}</title>
                            </g>

                            {/* Cells across columns */}
                            {columns.map((col) => {
                              const x = d3Matrix.xScale(col.id) ?? 0
                              const bw = d3Matrix.xScale.bandwidth()
                              const cKey = `${skill.skillSlug}::${col.id}`
                              const cell = cellByKey.get(cKey)
                              const val = metricValueOf(cell, metricMode)
                              const hasCalls = Boolean(cell && cell.callCount > 0)
                              const isSelected = selectedCellKey === cKey
                              const fill = hasCalls ? d3Matrix.colorScale(val) : 'transparent'

                              return (
                                <g
                                  key={col.id}
                                  transform={`translate(${x}, 0)`}
                                  role="gridcell"
                                  tabIndex={hasCalls ? 0 : -1}
                                  aria-label={__t('0-w-kolumnie-1-2-409kzs', { 0: skill.skillName, 1: col.label, 2: formatMetricCellLabel(cell, metricMode), 3: cell?.callCount ?? 0, 4: cell?.errorRate ?? 0 })}
                                  onClick={() => {
                                    if (hasCalls) setSelectedCellKey(cKey)
                                  }}
                                  onMouseEnter={() => {
                                    if (hasCalls) setHoveredCellKey(cKey)
                                  }}
                                  onMouseLeave={() => setHoveredCellKey(null)}
                                  onKeyDown={(ev) => {
                                    if (hasCalls && (ev.key === 'Enter' || ev.key === ' ')) {
                                      ev.preventDefault()
                                      setSelectedCellKey(cKey)
                                    }
                                  }}
                                  className={hasCalls ? 'cursor-pointer focus:outline-none' : ''}
                                >
                                  <rect
                                    width={bw}
                                    height={bh}
                                    rx={5}
                                    fill={fill}
                                    className={
                                      hasCalls
                                        ? isSelected
                                          ? 'stroke-ink stroke-2'
                                          : 'stroke-ink/40 stroke-1 hover:opacity-90'
                                        : 'fill-ink/80 stroke-ink stroke-1'
                                    }
                                  />

                                  {hasCalls && cell ? (
                                    <>
                                      <text
                                        x={bw / 2}
                                        y={bh / 2 - 5}
                                        textAnchor="middle"
                                        dominantBaseline="middle"
                                        className="fill-surface text-[11px] font-semibold font-mono"
                                      >
                                        {formatMetricCellLabel(cell, metricMode)}
                                      </text>
                                      <text
                                        x={bw / 2}
                                        y={bh / 2 + 9}
                                        textAnchor="middle"
                                        dominantBaseline="middle"
                                        className="fill-ink/90 text-[10px] font-mono"
                                      >
                                        {cell.callCount}x{cell.errorCount > 0 ? ` · ${cell.errorCount} err` : ''}
                                      </text>
                                    </>
                                  ) : (
                                    <text
                                      x={bw / 2}
                                      y={bh / 2}
                                      textAnchor="middle"
                                      dominantBaseline="middle"
                                      className="fill-muted-ink text-[11px] font-mono"
                                    >
                                      —
                                    </text>
                                  )}

                                  <title>
                                    {hasCalls && cell
                                      ? __t('0-1-wywolania-2-bledy-qsfv1f', { 0: skill.skillName, 1: col.label, 2: cell.callCount, 3: cell.errorCount, 4: cell.errorRate, 5: cell.avgLatencyMs, 6: cell.p50LatencyMs, 7: cell.p95LatencyMs, 8: cell.hotspotScore })
                                      : __t('0-1-brak-wywolan-f1a7nc', { 0: skill.skillName, 1: col.label })}
                                  </title>
                                </g>
                              )
                            })}
                          </g>
                        )
                      })}
                    </g>
                  </svg>
                </div>
              )}
            </section>

            {/* D3 Logic-Flow Stage Bottlenecks & Transitions */}
            <section className="bg-surface border border-line rounded-lg p-5 space-y-5">
              <div>
                <h3 className="text-sm font-semibold">{__t('profil-waskich-gardel-w-przeplywie-rbjenh')}</h3>
                <p className="text-xs text-muted-ink">
                  {__t('rozklad-opoznien-p95-oraz-przejsc-3fjron')}</p>
              </div>

              <div className="space-y-2.5">
                {stageBottlenecks.rows.map((row) => {
                  const barW = Math.max(row.calls > 0 ? 4 : 0, stageBottlenecks.xScale(row.p95LatencyMs))
                  const avgW = Math.max(row.calls > 0 ? 2 : 0, stageBottlenecks.xScale(row.avgLatencyMs))
                  return (
                    <div
                      key={row.stage.id}
                      className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3 py-1.5 border-b border-line last:border-b-0 text-xs"
                    >
                      <div className="sm:col-span-4 min-w-0">
                        <p className="font-medium truncate">{row.stage.label}</p>
                        <p className="text-[11px] text-muted-ink font-mono tabular-nums">
                          {row.calls} {__t('wywolan-bledy-oqz4j7')}{' '}{row.errorRate}% ({row.errors})
                        </p>
                      </div>

                      <div className="sm:col-span-5">
                        <svg width="100%" height={20} viewBox="0 0 250 20" className="overflow-visible">
                          <rect
                            x={0}
                            y={4}
                            width={240}
                            height={12}
                            rx={3}
                            className="fill-ink"
                          />
                          <rect
                            x={0}
                            y={4}
                            width={barW}
                            height={12}
                            rx={3}
                            style={{ fill: row.errorRate >= 15 ? 'var(--chart-5)' : row.p95LatencyMs >= 600 ? 'var(--chart-4)' : 'var(--chart-1)' }}
                            opacity={0.85}
                          />
                          {avgW > 0 && (
                            <line
                              x1={avgW}
                              x2={avgW}
                              y1={2}
                              y2={18}
                              style={{ stroke: 'var(--text)' }}
                              strokeWidth={2}
                            />
                          )}
                        </svg>
                      </div>

                      <div className="sm:col-span-3 text-right font-mono tabular-nums text-[11px] text-ink">
                        {__t('sr-09swn6')}{' '}{row.avgLatencyMs} ms · p95 {row.p95LatencyMs} ms
                      </div>
                    </div>
                  )
                })}
              </div>

              {report && report.flowTransitions.length > 0 && (
                <div className="pt-3 border-t border-line space-y-2">
                  <p className="text-xs font-semibold">{__t('najczestsze-przejscia-w-lancuchu-krokow-k88h7n')}</p>
                  <div className="divide-y divide-line text-xs">
                    {report.flowTransitions.slice(0, 6).map((tr) => (
                      <div
                        key={`${tr.fromStageId}->${tr.toStageId}`}
                        className="py-2 flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                          <span>{tr.fromStageLabel}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-muted-ink" />
                          <span>{tr.toStageLabel}</span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-ink">
                          {tr.transitionCount}x · p95 {tr.p95NextLatencyMs} {__t('ms-bledy-25mwfw')}{' '}{tr.errorRate}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Synchronized Hotspot Cell Inspector & Trace Proof */}
          <aside className="xl:col-span-4 bg-surface border border-line rounded-lg p-5 space-y-4">
            {!activeInspectCell ? (
              <div className="text-xs text-muted-ink space-y-2">
                <p className="font-semibold text-ink">{__t('inspektor-hotspotu-0zf6qg')}</p>
                <p>{__t('kliknij-dowolna-aktywna-komorke-na-qavhms')}</p>
              </div>
            ) : (
              <>
                <div className="space-y-1 pb-3 border-b border-line">
                  <p className="text-[11px] font-mono text-muted-ink">
                    {__t('wybrany-punkt-przeplywu-tai2k9')}</p>
                  <h3 className="text-sm font-semibold break-words">{activeInspectCell.skillName}</h3>
                  <p className="text-xs font-mono text-accent">
                    {activeInspectCell.columnLabel}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-2.5 rounded bg-raised border border-line">
                    <p className="text-[11px] text-muted-ink font-sans">{__t('wywolania-bledy-0i8f5n')}</p>
                    <p className="font-semibold mt-0.5">
                      {activeInspectCell.callCount} / {activeInspectCell.errorCount} ({activeInspectCell.errorRate}%)
                    </p>
                  </div>
                  <div className="p-2.5 rounded bg-raised border border-line">
                    <p className="text-[11px] text-muted-ink font-sans">{__t('indeks-hotspotu-9gsmy3')}</p>
                    <p className="font-semibold mt-0.5">{activeInspectCell.hotspotScore} / 100</p>
                  </div>
                  <div className="p-2.5 rounded bg-raised border border-line">
                    <p className="text-[11px] text-muted-ink font-sans">{__t('opoznienie-p50-sr-mv37n2')}</p>
                    <p className="font-semibold mt-0.5">
                      {activeInspectCell.p50LatencyMs} ms · {activeInspectCell.avgLatencyMs} ms
                    </p>
                  </div>
                  <div className="p-2.5 rounded bg-raised border border-line">
                    <p className="text-[11px] text-muted-ink font-sans">{__t('opoznienie-p95-max-d7x1pi')}</p>
                    <p className="font-semibold mt-0.5">
                      {activeInspectCell.p95LatencyMs} ms · {activeInspectCell.maxLatencyMs} ms
                    </p>
                  </div>
                </div>

                {/* Constituent Tools Breakdown */}
                {activeInspectCell.topTools.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-line">
                    <p className="text-xs font-semibold">{__t('skladowe-narzedzia-mcp-w-komorce-88axre')}</p>
                    <div className="divide-y divide-line text-xs">
                      {activeInspectCell.topTools.map((t) => (
                        <div key={t.tool} className="py-1.5 flex items-center justify-between gap-2 font-mono tabular-nums">
                          <span className="truncate text-ink">{t.tool}</span>
                          <span className="text-[11px] text-muted-ink shrink-0">
                            {t.calls}x · p95 {t.p95LatencyMs} ms{t.errors > 0 ? ` · ${t.errors} err` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Trace Samples Proof */}
                <div className="space-y-2 pt-2 border-t border-line">
                  <p className="text-xs font-semibold">{__t('dowody-ze-sladow-wykonania-f21wuj')}{activeInspectCell.samples.length})</p>
                  <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                    {activeInspectCell.samples.map((sample) => (
                      <div
                        key={sample.traceId}
                        className="p-2.5 rounded bg-raised border border-line space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono tabular-nums text-[11px]">
                          <span
                            className={
                              sample.status === 'error'
                                ? 'text-danger font-semibold'
                                : 'text-ok font-semibold'
                            }
                          >
                            {sample.status === 'error' ? 'ERROR' : 'OK'} · {sample.tool}
                          </span>
                          <span className="text-muted-ink inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {sample.durationMs} ms
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-ink break-words line-clamp-3">
                          {sample.excerpt}
                        </p>
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-muted-ink font-mono">
                          <span>{formatTimestamp(sample.ts)}</span>
                          <button
                            type="button"
                            onClick={() => onNavigate('timeline', sample.sessionId)}
                            className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                          >
                            <History className="w-3 h-3" /> {__t('os-czasu-sesji-9z5yjf')}{' '}</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Contextual Next Actions */}
                <div className="pt-3 border-t border-line flex flex-wrap gap-2">
                  {activeInspectCell.skillSlug !== '__unassigned__' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('skills', activeInspectCell.skillSlug)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> {__t('edytuj-ocen-skill-1xs8mv')}{' '}</button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('dojo')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Profiler Dojo
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
