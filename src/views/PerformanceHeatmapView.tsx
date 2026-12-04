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
  { id: 'hotspot', label: 'Indeks Hotspotu', unit: 'pkt' },
  { id: 'p95', label: 'Opóźnienie p95', unit: 'ms' },
  { id: 'avg', label: 'Średnie opóźnienie', unit: 'ms' },
  { id: 'error_rate', label: 'Wskaźnik błędów', unit: '%' },
]

const WINDOW_OPTIONS: Array<{ days: number; label: string }> = [
  { days: 7, label: '7 dni' },
  { days: 30, label: '30 dni' },
  { days: 90, label: '90 dni' },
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
  return `${cell.hotspotScore.toFixed(0)} pkt`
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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać danych mapy ciepła wydajności.')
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
      description: `Grupa narzędzi MCP: ${tc.group}`,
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

  const selectedCell = selectedCellKey ? cellByKey.get(selectedCellKey) ?? null : null
  const activeInspectCell = hoveredCellKey ? cellByKey.get(hoveredCellKey) ?? selectedCell : selectedCell

  // D3 layout scales & color interpolation for SVG heatmap
  const d3Matrix = useMemo(() => {
    const rowCount = Math.max(1, filteredSkills.length)
    const colCount = Math.max(1, columns.length)
    const margin = { top: 54, right: 20, bottom: 20, left: 224 }
    const cellWidth = dimensionMode === 'stage' ? 128 : 108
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

    // Calibrated 4-stop analytical heat ramp (low cool slate-blue -> amber warning -> crimson hotspot)
    const colorScale = d3
      .scaleLinear<string>()
      .domain([0, domainMax * 0.35, domainMax * 0.7, domainMax])
      .range(['#1e3a5f', '#0284c7', '#d97706', '#dc2626'])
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
  }, [filteredSkills, columns, activeCells, metricMode, dimensionMode])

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
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold tracking-tight flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-500 shrink-0" />
              Mapa Ciepła Wydajności i Błędów Skilli (D3.js)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Agregacja opóźnień wykonania (p50, średnia, p95) oraz wskaźnika błędów pomiędzy procedurami skilli a etapami przepływu logiki agenta i narzędziami MCP. Kliknij dowolną komórkę macierzy, aby zbadać ślady źródłowe.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Time window segmented control */}
            <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {WINDOW_OPTIONS.map((w) => (
                <button
                  key={w.days}
                  type="button"
                  onClick={() => setDays(w.days)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                    days === w.days
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Odśwież
            </button>
          </div>
        </div>

        {/* Summary Quantitative Strip */}
        {report && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <p className="text-slate-500 dark:text-slate-400">Wywołania narzędzi</p>
              <p className="text-base font-semibold font-mono tabular-nums mt-0.5">
                {report.totals.totalCalls}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Aktywne skille</p>
              <p className="text-base font-semibold font-mono tabular-nums mt-0.5">
                {report.totals.skillsActive} / {report.skills.length}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Opóźnienie p50 / p95</p>
              <p className="text-base font-semibold font-mono tabular-nums mt-0.5">
                {report.totals.p50LatencyMs} ms · {report.totals.p95LatencyMs} ms
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Wskaźnik błędów</p>
              <p
                className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${
                  report.totals.overallErrorRate >= 15
                    ? 'text-red-600 dark:text-red-400'
                    : report.totals.overallErrorRate > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {report.totals.overallErrorRate.toFixed(1)}% ({report.totals.totalErrors})
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Zużycie tokenów</p>
              <p className="text-base font-semibold font-mono tabular-nums mt-0.5">
                {report.totals.totalTokens.toLocaleString('pl-PL')}
              </p>
            </div>
          </div>
        )}

        {/* Dimension, Metric & Skill Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            {/* Dimension Mode: Logic Stages vs Top MCP Tools */}
            <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDimensionMode('stage')}
                className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                  dimensionMode === 'stage'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Oś X: Etapy przepływu logiki
              </button>
              <button
                type="button"
                onClick={() => setDimensionMode('tool')}
                className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                  dimensionMode === 'tool'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Oś X: Najczęstsze narzędzia MCP
              </button>
            </div>

            {/* Metric Mode */}
            <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {METRIC_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMetricMode(m.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                    metricMode === m.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyActiveSkills}
                onChange={(e) => setOnlyActiveSkills(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Tylko skille z ruchem</span>
            </label>

            <input
              type="search"
              value={skillSearch}
              onChange={(e) => setSkillSearch(e.target.value)}
              placeholder="Filtruj skille…"
              className="px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 min-w-[180px]"
            />
          </div>
        </div>
      </section>

      {/* Main Split: D3 Heatmap Canvas (Left 8 cols) + Hotspot Evidence Inspector (Right 4 cols) */}
      {loading && !report ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div className="bg-white dark:bg-[#111827] border border-red-300 dark:border-red-900 rounded-lg p-6 space-y-3 text-xs">
          <p className="font-semibold text-red-600 dark:text-red-400 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Błąd ładowania mapy ciepła
          </p>
          <p className="text-slate-600 dark:text-slate-400">{error}</p>
          <button
            type="button"
            onClick={() => void loadReport()}
            className="px-3 py-1.5 rounded-md bg-blue-600 text-white font-medium cursor-pointer"
          >
            Spróbuj ponownie
          </button>
        </div>
      ) : report && report.totals.totalCalls === 0 ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-3">
          <p className="text-sm font-semibold">Brak zarejestrowanych wywołań narzędzi w wybranym oknie ({days} dni)</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Uruchom scenariusz ze skillem w Poligonie Dojo albo wywołaj narzędzia MCP w Toolbenchu, aby wygenerować macierz opóźnień i błędów D3.js.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('dojo')}
            className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
          >
            Przejdź do Poligonu Dojo
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column: D3 SVG Heatmap + Stage Flow Profile */}
          <div className="xl:col-span-8 space-y-6">
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold">
                    Macierz D3: Skille × {dimensionMode === 'stage' ? 'Etapy Logiki Agenta' : 'Narzędzia MCP'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Skala koloru: {activeMetricMeta.label} ({activeMetricMeta.unit}) · każda komórka zawiera wartość liczbową i liczbę wywołań
                  </p>
                </div>

                {/* D3 Continuous Legend */}
                <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>0 {activeMetricMeta.unit}</span>
                  <svg width={132} height={14} aria-label="Skala kolorów D3" className="rounded overflow-hidden shrink-0">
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
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  Brak wierszy pasujących do filtra skilli.{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setSkillSearch('')
                      setOnlyActiveSkills(false)
                    }}
                    className="text-blue-600 dark:text-blue-400 underline cursor-pointer"
                  >
                    Wyczyść filtr
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto pb-1">
                  <svg
                    width={d3Matrix.svgWidth}
                    height={d3Matrix.svgHeight}
                    role="grid"
                    aria-label="Mapa ciepła opóźnień i błędów agenta wygenerowana przez D3.js"
                    className="select-none"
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
                              className="fill-slate-700 dark:fill-slate-200 text-[11px] font-semibold font-mono"
                            >
                              {col.label.length > 16 ? `${col.label.slice(0, 15)}…` : col.label}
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
                          skill.skillName.length > 27 ? `${skill.skillName.slice(0, 26)}…` : skill.skillName

                        return (
                          <g key={skill.skillSlug} transform={`translate(0, ${y})`} role="row">
                            {/* Row Label */}
                            <g transform={`translate(-12, ${bh / 2})`}>
                              <text
                                textAnchor="end"
                                dominantBaseline="middle"
                                className="fill-slate-800 dark:fill-slate-200 text-[11px] font-medium"
                              >
                                {labelText}
                              </text>
                              <title>{`${skill.skillName} (${skill.skillSlug}) — ${skill.totalCalls} wywołań, p95 ${skill.p95LatencyMs} ms, błędy ${skill.errorRate}%`}</title>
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
                                  aria-label={`${skill.skillName} w kolumnie ${col.label}: ${formatMetricCellLabel(cell, metricMode)}, wywołania ${cell?.callCount ?? 0}, błędy ${cell?.errorRate ?? 0}%`}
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
                                          ? 'stroke-slate-950 dark:stroke-white stroke-2'
                                          : 'stroke-slate-300/40 dark:stroke-slate-700/60 stroke-1 hover:opacity-90'
                                        : 'fill-slate-100/80 dark:fill-slate-900/60 stroke-slate-200 dark:stroke-slate-800/80 stroke-1'
                                    }
                                  />

                                  {hasCalls && cell ? (
                                    <>
                                      <text
                                        x={bw / 2}
                                        y={bh / 2 - 5}
                                        textAnchor="middle"
                                        dominantBaseline="middle"
                                        className="fill-white text-[11px] font-semibold font-mono"
                                      >
                                        {formatMetricCellLabel(cell, metricMode)}
                                      </text>
                                      <text
                                        x={bw / 2}
                                        y={bh / 2 + 9}
                                        textAnchor="middle"
                                        dominantBaseline="middle"
                                        className="fill-slate-100/90 text-[10px] font-mono"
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
                                      className="fill-slate-400 dark:fill-slate-600 text-[11px] font-mono"
                                    >
                                      —
                                    </text>
                                  )}

                                  <title>
                                    {hasCalls && cell
                                      ? `${skill.skillName} × ${col.label}\nWywołania: ${cell.callCount} (błędy: ${cell.errorCount}, ${cell.errorRate}%)\nOpóźnienie śr.: ${cell.avgLatencyMs} ms · p50: ${cell.p50LatencyMs} ms · p95: ${cell.p95LatencyMs} ms\nIndeks Hotspotu: ${cell.hotspotScore}`
                                      : `${skill.skillName} × ${col.label}: brak wywołań`}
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
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
              <div>
                <h3 className="text-sm font-semibold">Profil Wąskich Gardeł w Przepływie Logiki Agenta</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Rozkład opóźnień p95 oraz przejść między etapami rozumowania agenta (wyliczony skalą liniową D3).
                </p>
              </div>

              <div className="space-y-2.5">
                {stageBottlenecks.rows.map((row) => {
                  const barW = Math.max(row.calls > 0 ? 4 : 0, stageBottlenecks.xScale(row.p95LatencyMs))
                  const avgW = Math.max(row.calls > 0 ? 2 : 0, stageBottlenecks.xScale(row.avgLatencyMs))
                  return (
                    <div
                      key={row.stage.id}
                      className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3 py-1.5 border-b border-slate-100 dark:border-slate-800/70 last:border-b-0 text-xs"
                    >
                      <div className="sm:col-span-4 min-w-0">
                        <p className="font-medium truncate">{row.stage.label}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {row.calls} wywołań · błędy {row.errorRate}% ({row.errors})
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
                            className="fill-slate-100 dark:fill-slate-800"
                          />
                          <rect
                            x={0}
                            y={4}
                            width={barW}
                            height={12}
                            rx={3}
                            fill={row.errorRate >= 15 ? '#dc2626' : row.p95LatencyMs >= 600 ? '#d97706' : '#2563eb'}
                            opacity={0.85}
                          />
                          {avgW > 0 && (
                            <line
                              x1={avgW}
                              x2={avgW}
                              y1={2}
                              y2={18}
                              stroke="#ffffff"
                              strokeWidth={2}
                            />
                          )}
                        </svg>
                      </div>

                      <div className="sm:col-span-3 text-right font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                        śr. {row.avgLatencyMs} ms · p95 {row.p95LatencyMs} ms
                      </div>
                    </div>
                  )
                })}
              </div>

              {report && report.flowTransitions.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="text-xs font-semibold">Najczęstsze przejścia w łańcuchu kroków agenta</p>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {report.flowTransitions.slice(0, 6).map((tr) => (
                      <div
                        key={`${tr.fromStageId}->${tr.toStageId}`}
                        className="py-2 flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                          <span>{tr.fromStageLabel}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                          <span>{tr.toStageLabel}</span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                          {tr.transitionCount}x · p95 {tr.p95NextLatencyMs} ms · błędy {tr.errorRate}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Synchronized Hotspot Cell Inspector & Trace Proof */}
          <aside className="xl:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            {!activeInspectCell ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <p className="font-semibold text-slate-800 dark:text-slate-200">Inspektor Hotspotu</p>
                <p>Kliknij dowolną aktywną komórkę na mapie ciepła D3 po lewej stronie, aby zobaczyć rozkład narzędzi i dowody ze śladów wykonania.</p>
              </div>
            ) : (
              <>
                <div className="space-y-1 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Wybrany punkt przepływu
                  </p>
                  <h3 className="text-sm font-semibold break-words">{activeInspectCell.skillName}</h3>
                  <p className="text-xs font-mono text-blue-600 dark:text-blue-400">
                    {activeInspectCell.columnLabel}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 font-sans">Wywołania / Błędy</p>
                    <p className="font-semibold mt-0.5">
                      {activeInspectCell.callCount} / {activeInspectCell.errorCount} ({activeInspectCell.errorRate}%)
                    </p>
                  </div>
                  <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 font-sans">Indeks Hotspotu</p>
                    <p className="font-semibold mt-0.5">{activeInspectCell.hotspotScore} / 100</p>
                  </div>
                  <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 font-sans">Opóźnienie p50 / śr.</p>
                    <p className="font-semibold mt-0.5">
                      {activeInspectCell.p50LatencyMs} ms · {activeInspectCell.avgLatencyMs} ms
                    </p>
                  </div>
                  <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <p className="text-[11px] text-slate-500 font-sans">Opóźnienie p95 / max</p>
                    <p className="font-semibold mt-0.5">
                      {activeInspectCell.p95LatencyMs} ms · {activeInspectCell.maxLatencyMs} ms
                    </p>
                  </div>
                </div>

                {/* Constituent Tools Breakdown */}
                {activeInspectCell.topTools.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <p className="text-xs font-semibold">Składowe narzędzia MCP w komórce</p>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {activeInspectCell.topTools.map((t) => (
                        <div key={t.tool} className="py-1.5 flex items-center justify-between gap-2 font-mono tabular-nums">
                          <span className="truncate text-slate-800 dark:text-slate-200">{t.tool}</span>
                          <span className="text-[11px] text-slate-500 shrink-0">
                            {t.calls}x · p95 {t.p95LatencyMs} ms{t.errors > 0 ? ` · ${t.errors} err` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Trace Samples Proof */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-semibold">Dowody ze śladów wykonania ({activeInspectCell.samples.length})</p>
                  <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                    {activeInspectCell.samples.map((sample) => (
                      <div
                        key={sample.traceId}
                        className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono tabular-nums text-[11px]">
                          <span
                            className={
                              sample.status === 'error'
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            }
                          >
                            {sample.status === 'error' ? 'ERROR' : 'OK'} · {sample.tool}
                          </span>
                          <span className="text-slate-500 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {sample.durationMs} ms
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 break-words line-clamp-3">
                          {sample.excerpt}
                        </p>
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 font-mono">
                          <span>{formatTimestamp(sample.ts)}</span>
                          <button
                            type="button"
                            onClick={() => onNavigate('timeline', sample.sessionId)}
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            <History className="w-3 h-3" /> Oś czasu sesji
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Contextual Next Actions */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
                  {activeInspectCell.skillSlug !== '__unassigned__' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('skills', activeInspectCell.skillSlug)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Edytuj / oceń skill
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('dojo')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
