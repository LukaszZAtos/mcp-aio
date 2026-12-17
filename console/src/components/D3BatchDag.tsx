import { __t } from '../lib/i18n'
import * as d3 from 'd3'
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import type { BatchTaskStatus } from '../types'

export interface BatchDagNodeInput {
  key: string
  title: string
  dependsOn: string[]
  wave: number
  status: BatchTaskStatus
  skillSlug?: string | null
  providerId?: string | null
  stepsUsed?: number
  maxSteps?: number
  tokensUsed?: number
  runId?: string | null
}

interface D3BatchDagProps {
  tasks: BatchDagNodeInput[]
  selectedKey: string | null
  onSelectTask?: (key: string) => void
  height?: number
}

const NODE_W = 212
const NODE_H = 74
const COL_GAP = 72
const ROW_GAP = 24
const PAD_X = 28
const PAD_Y = 44

function statusStyle(status: BatchTaskStatus): {
  stroke: string
  badgeText: string
  accent: string
  label: string
} {
  switch (status) {
    case 'succeeded':
      return { stroke: 'var(--chart-3)', badgeText: 'var(--chart-3)', accent: 'var(--chart-3)', label: __t('sukces-c1rt3f') }
    case 'running':
      return { stroke: 'var(--chart-1)', badgeText: 'var(--chart-1)', accent: 'var(--chart-1)', label: __t('w-toku-9dycib') }
    case 'awaiting_approval':
      return { stroke: 'var(--chart-4)', badgeText: 'var(--chart-4)', accent: 'var(--chart-4)', label: __t('czeka-na-zgode-h2b9nv') }
    case 'failed':
      return { stroke: 'var(--chart-5)', badgeText: 'var(--chart-5)', accent: 'var(--chart-5)', label: __t('blad-nm8izw') }
    case 'blocked':
      return { stroke: 'var(--chart-4)', badgeText: 'var(--chart-4)', accent: 'var(--chart-4)', label: __t('zablokowane-fnzqhk') }
    case 'cancelled':
      return { stroke: 'var(--muted)', badgeText: 'var(--muted)', accent: 'var(--muted)', label: __t('anulowane-mn4s6x') }
    default:
      return { stroke: 'var(--muted)', badgeText: 'var(--muted)', accent: 'var(--muted)', label: __t('w-kolejce-rur5pv') }
  }
}

export function D3BatchDag({ tasks, selectedKey, onSelectTask, height = 340 }: D3BatchDagProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)
  const [viewportWidth, setViewportWidth] = useState(760)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => setViewportWidth(Math.max(320, Math.floor(el.getBoundingClientRect().width)))
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const layout = useMemo(() => {
    const waves = new Map<number, BatchDagNodeInput[]>()
    for (const t of tasks) {
      const w = Math.max(0, t.wave)
      const list = waves.get(w) ?? []
      list.push(t)
      waves.set(w, list)
    }

    const waveNums = Array.from(waves.keys()).sort((a, b) => a - b)
    const maxRows = Math.max(1, ...waveNums.map((w) => waves.get(w)?.length ?? 0))
    const totalW = PAD_X * 2 + Math.max(1, waveNums.length) * NODE_W + Math.max(0, waveNums.length - 1) * COL_GAP
    const totalH = PAD_Y + 24 + maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP

    const positions = new Map<string, { x: number; y: number; node: BatchDagNodeInput }>()
    const waveColumns: Array<{ wave: number; x: number; count: number }> = []

    waveNums.forEach((wave, colIdx) => {
      const colTasks = waves.get(wave) ?? []
      const colH = colTasks.length * NODE_H + Math.max(0, colTasks.length - 1) * ROW_GAP
      const startY = PAD_Y + Math.max(0, (maxRows * NODE_H + (maxRows - 1) * ROW_GAP - colH) / 2)
      const x = PAD_X + colIdx * (NODE_W + COL_GAP)
      waveColumns.push({ wave, x, count: colTasks.length })
      colTasks.forEach((node, rowIdx) => {
        positions.set(node.key, {
          x,
          y: startY + rowIdx * (NODE_H + ROW_GAP),
          node,
        })
      })
    })

    const edges: Array<{ from: string; to: string; fromStatus: BatchTaskStatus }> = []
    for (const t of tasks) {
      for (const dep of t.dependsOn) {
        const src = positions.get(dep)
        if (src && positions.has(t.key)) {
          edges.push({ from: dep, to: t.key, fromStatus: src.node.status })
        }
      }
    }

    return { positions, waveColumns, edges, totalW, totalH }
  }, [tasks])

  const relatedKeys = useMemo(() => {
    const focus = hoveredKey ?? selectedKey
    if (!focus) return null
    const set = new Set<string>([focus])
    for (const e of layout.edges) {
      if (e.from === focus) set.add(e.to)
      if (e.to === focus) set.add(e.from)
    }
    return set
  }, [hoveredKey, selectedKey, layout.edges])

  useEffect(() => {
    const svgEl = svgRef.current
    if (!svgEl) return
    const svg = d3.select(svgEl)
    const g = svg.select<SVGGElement>('g.dag-canvas')
    if (g.empty()) return

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.45, 1.8])
      .on('zoom', (event) => {
        g.attr('transform', event.transform.toString())
      })

    zoomRef.current = zoom
    svg.call(zoom)

    // Fit nicely into viewport on task graph topology change
    const scaleX = (viewportWidth - 20) / Math.max(layout.totalW, 1)
    const scaleY = (height - 16) / Math.max(layout.totalH, 1)
    const initialScale = Math.min(1, Math.max(0.55, Math.min(scaleX, scaleY)))
    const tx = Math.max(8, (viewportWidth - layout.totalW * initialScale) / 2)
    const ty = Math.max(6, (height - layout.totalH * initialScale) / 2)

    svg.call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(initialScale))

    return () => {
      svg.on('.zoom', null)
    }
  }, [layout.totalW, layout.totalH, viewportWidth, height])

  function handleZoomBy(factor: number) {
    const svgEl = svgRef.current
    if (!svgEl || !zoomRef.current) return
    d3.select(svgEl).transition().duration(180).call(zoomRef.current.scaleBy, factor)
  }

  function handleResetZoom() {
    const svgEl = svgRef.current
    if (!svgEl || !zoomRef.current) return
    const scaleX = (viewportWidth - 20) / Math.max(layout.totalW, 1)
    const scaleY = (height - 16) / Math.max(layout.totalH, 1)
    const initialScale = Math.min(1, Math.max(0.55, Math.min(scaleX, scaleY)))
    const tx = Math.max(8, (viewportWidth - layout.totalW * initialScale) / 2)
    const ty = Math.max(6, (height - layout.totalH * initialScale) / 2)
    d3.select(svgEl)
      .transition()
      .duration(200)
      .call(zoomRef.current.transform, d3.zoomIdentity.translate(tx, ty).scale(initialScale))
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden rounded-lg border border-line bg-raised/70"
      style={{ height }}
    >
      {/* Zoom controls */}
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1 rounded-md border border-line bg-surface/95 p-0.5">
        <button
          type="button"
          onClick={() => handleZoomBy(1.2)}
          title={__t('powieksz-dag-r4n9d9')}
          aria-label={__t('powieksz-dag-r4n9d9')}
          className="rounded p-1 text-ink hover:bg-raised cursor-pointer"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleZoomBy(0.82)}
          title={__t('pomniejsz-dag-pjirwc')}
          aria-label={__t('pomniejsz-dag-pjirwc')}
          className="rounded p-1 text-ink hover:bg-raised cursor-pointer"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleResetZoom}
          title={__t('dopasuj-widok-esbfc9')}
          aria-label={__t('dopasuj-widok-esbfc9')}
          className="rounded p-1 text-ink hover:bg-raised cursor-pointer"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {tasks.length === 0 ? (
        <div className="flex h-full items-center justify-center text-xs text-muted-ink">
          {__t('dodaj-zadania-aby-wyswietlic-graf-li76rz')}</div>
      ) : (
        <svg
          ref={svgRef}
          width={viewportWidth}
          height={height}
          role="img"
          aria-label={__t('graf-zaleznosci-zadan-batcha-dag-ivv3iv')}
          className="block h-full w-full cursor-grab active:cursor-grabbing select-none"
        >
          <defs>
            <marker
              id="dag-arrow-default"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" style={{ fill: 'var(--muted)' }} />
            </marker>
            <marker
              id="dag-arrow-active"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" style={{ fill: 'var(--chart-1)' }} />
            </marker>
            <marker
              id="dag-arrow-ok"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" style={{ fill: 'var(--chart-3)' }} />
            </marker>
          </defs>

          <g className="dag-canvas">
            {/* Wave column headers */}
            {layout.waveColumns.map((col) => (
              <g key={`wave-${col.wave}`} transform={`translate(${col.x}, 16)`}>
                <text
                  x={0}
                  y={10}
                  className="fill-muted-ink"
                  style={{ fontFamily: 'var(--font-mono, ui-monospace, monospace)', fontSize: '10px', fontWeight: 600 }}
                >
                  {__t('fala-1qhxbr')}{' '}{col.wave + 1} · {col.count} {col.count === 1 ? __t('zadanie-cldwql') : __t('rownolegle-0l4um1')}
                </text>
              </g>
            ))}

            {/* Directed Bezier dependency paths */}
            {layout.edges.map((edge) => {
              const src = layout.positions.get(edge.from)
              const dst = layout.positions.get(edge.to)
              if (!src || !dst) return null

              const x1 = src.x + NODE_W
              const y1 = src.y + NODE_H / 2
              const x2 = dst.x
              const y2 = dst.y + NODE_H / 2
              const dx = Math.max(28, (x2 - x1) * 0.5)
              const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2 - 2} ${y2}`

              const focus = hoveredKey ?? selectedKey
              const highlighted = focus !== null && (edge.from === focus || edge.to === focus)
              const dimmed = focus !== null && !highlighted
              const isOk = edge.fromStatus === 'succeeded'

              const strokeColor = highlighted ? 'var(--chart-1)' : isOk ? 'var(--chart-3)' : 'var(--muted)'
              const marker = highlighted
                ? 'url(#dag-arrow-active)'
                : isOk
                  ? 'url(#dag-arrow-ok)'
                  : 'url(#dag-arrow-default)'

              return (
                <path
                  key={`${edge.from}->${edge.to}`}
                  d={d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={highlighted ? 2.2 : 1.5}
                  strokeOpacity={dimmed ? 0.22 : 0.85}
                  markerEnd={marker}
                />
              )
            })}

            {/* Task nodes */}
            {Array.from(layout.positions.values()).map(({ x, y, node }) => {
              const st = statusStyle(node.status)
              const isSelected = selectedKey === node.key
              const isDimmed = relatedKeys !== null && !relatedKeys.has(node.key)
              const titleClip = node.title.length > 26 ? `${node.title.slice(0, 25)}…` : node.title
              const metaLine = [
                node.skillSlug ? `skill:${node.skillSlug.slice(0, 14)}` : null,
                node.stepsUsed !== undefined && node.maxSteps ? `${node.stepsUsed}/${node.maxSteps} kr.` : null,
                node.tokensUsed ? `${node.tokensUsed} tok` : null,
              ]
                .filter(Boolean)
                .join(' · ')

              return (
                <g
                  key={node.key}
                  transform={`translate(${x}, ${y})`}
                  opacity={isDimmed ? 0.42 : 1}
                  onMouseEnter={() => setHoveredKey(node.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onClick={() => onSelectTask?.(node.key)}
                  className="cursor-pointer"
                >
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx={8}
                    ry={8}
                    className="fill-surface"
                    style={{ stroke: isSelected ? 'var(--chart-1)' : st.stroke }}
                    strokeWidth={isSelected ? 2.2 : 1.25}
                  />
                  {/* Top status indicator hairline */}
                  <line
                    x1={10}
                    x2={NODE_W - 10}
                    y1={1.5}
                    y2={1.5}
                    stroke={st.accent}
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                  {/* Task key & status label */}
                  <text
                    x={12}
                    y={21}
                    className="fill-muted-ink"
                    style={{ fontFamily: 'var(--font-mono, ui-monospace, monospace)', fontSize: '10px' }}
                  >
                    {node.key}
                  </text>
                  <text
                    x={NODE_W - 12}
                    y={21}
                    textAnchor="end"
                    fill={st.badgeText}
                    style={{ fontSize: '10px', fontWeight: 600 }}
                  >
                    {st.label}
                  </text>
                  {/* Title */}
                  <text
                    x={12}
                    y={42}
                    className="fill-ink"
                    style={{ fontSize: '12px', fontWeight: 600 }}
                  >
                    {titleClip}
                  </text>
                  {/* Sub-meta */}
                  <text
                    x={12}
                    y={60}
                    className="fill-muted-ink"
                    style={{ fontFamily: 'var(--font-mono, ui-monospace, monospace)', fontSize: '10px' }}
                  >
                    {metaLine || (node.dependsOn.length > 0 ? __t('zalezy-od-0-vcmch1', { 0: node.dependsOn.length }) : __t('zadanie-startowe-7horea'))}
                  </text>
                </g>
              )
            })}
          </g>
        </svg>
      )}
    </div>
  )
}
