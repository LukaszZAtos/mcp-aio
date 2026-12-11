import * as d3 from 'd3'
import {
  ArrowRight,
  GitMerge,
  Network,
  RefreshCw,
  Search,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  MemoryFusionEdge,
  MemoryFusionNamespaceMeta,
  MemoryFusionNode,
  MemoryFusionOverviewResponse,
  NavSection,
} from '../types'

interface MemoryFusionViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

interface SimNode extends d3.SimulationNodeDatum, MemoryFusionNode {
  x: number
  y: number
  fx?: number | null
  fy?: number | null
}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  id: string
  relation: string
  isCrossNamespace: boolean
  isCrossPollinationBridge: boolean
  note: string | null
}

type FusionMode = 'clone_and_link' | 'synthesize_rule' | 'move'

const FUSION_MODE_LABELS: Record<FusionMode, string> = {
  clone_and_link: 'Klonuj i połącz krawędzią (zachowaj oryginał)',
  synthesize_rule: 'Syntetyzuj wspólną regułę między-agentową',
  move: 'Przenieś własność do docelowej przestrzeni',
}

interface ZoneAnchor {
  id: string
  cx: number
  cy: number
  rx: number
  ry: number
  meta: MemoryFusionNamespaceMeta
}

function computeZoneLayout(namespaces: MemoryFusionNamespaceMeta[], width: number, height: number): ZoneAnchor[] {
  const count = Math.max(1, namespaces.length)
  const centerX = width / 2
  const centerY = height / 2
  const orbitRx = Math.max(210, width * 0.31)
  const orbitRy = Math.max(155, height * 0.30)

  const sharedIdx = namespaces.findIndex((n) => n.id === 'shared-core')
  const outer = namespaces.filter((_, idx) => idx !== sharedIdx)

  const anchors: ZoneAnchor[] = []
  if (sharedIdx >= 0) {
    anchors.push({
      id: namespaces[sharedIdx]!.id,
      cx: centerX,
      cy: centerY,
      rx: 120,
      ry: 86,
      meta: namespaces[sharedIdx]!,
    })
  }

  outer.forEach((ns, idx) => {
    const totalOuter = Math.max(1, outer.length)
    const angle = (idx / totalOuter) * Math.PI * 2 - Math.PI / 2
    anchors.push({
      id: ns.id,
      cx: centerX + Math.cos(angle) * orbitRx,
      cy: centerY + Math.sin(angle) * orbitRy,
      rx: Math.min(138, width / Math.max(3, count) * 0.72),
      ry: 92,
      meta: ns,
    })
  })

  return anchors
}

export function MemoryFusionView({ refreshSignal, onNavigate }: MemoryFusionViewProps) {
  const [data, setData] = useState<MemoryFusionOverviewResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [namespaceFilter, setNamespaceFilter] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [fusionMode, setFusionMode] = useState<FusionMode>('synthesize_rule')
  const [customNote, setCustomNote] = useState('')
  const [targetNsSelect, setTargetNsSelect] = useState<string>('shared-core')

  const [dragHoverNs, setDragHoverNs] = useState<{ nsId: string; nodeKey: string } | null>(null)
  const [pollinating, setPollinating] = useState(false)
  const [autoFusing, setAutoFusing] = useState(false)

  const svgRef = useRef<SVGSVGElement | null>(null)
  const nodeGroupRef = useRef<d3.Selection<SVGGElement, SimNode, SVGGElement, unknown> | null>(null)
  const selectedNodeIdRef = useRef<string | null>(selectedNodeId)
  const fusionModeRef = useRef<FusionMode>(fusionMode)
  const customNoteRef = useRef<string>(customNote)

  useEffect(() => {
    selectedNodeIdRef.current = selectedNodeId
  }, [selectedNodeId])

  useEffect(() => {
    fusionModeRef.current = fusionMode
  }, [fusionMode])

  useEffect(() => {
    customNoteRef.current = customNote
  }, [customNote])

  const loadFusionGraph = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiRequest<MemoryFusionOverviewResponse>('/api/memory-fusion/graph')
      setData(res)
      setError(null)
      setSelectedNodeId((prev) => {
        if (prev && res.nodes.some((n) => n.id === prev)) return prev
        return res.nodes.find((n) => n.kind === 'memory')?.id ?? res.nodes[0]?.id ?? null
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać grafu Memory Fusion.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadFusionGraph()
  }, [loadFusionGraph, refreshSignal])

  const executeCrossPollination = useCallback(
    async (sourceKey: string, targetNamespace: string, modeOverride?: FusionMode, noteOverride?: string) => {
      setPollinating(true)
      setError(null)
      setFeedback(null)
      try {
        const res = await apiRequest<{
          targetMemoryKey: string
          event: { sourceNamespace: string; targetNamespace: string; estimatedTokenSavings: number }
          overview: MemoryFusionOverviewResponse
        }>('/api/memory-fusion/cross-pollinate', {
          method: 'POST',
          body: {
            sourceKey,
            targetNamespace,
            fusionMode: modeOverride ?? fusionModeRef.current,
            customNote: (noteOverride ?? customNoteRef.current).trim() || undefined,
          },
        })
        setData(res.overview)
        setSelectedNodeId(`memory:${res.targetMemoryKey}`)
        setCustomNote('')
        setFeedback(
          `Wykonano zapylenie wiedzy (cross-pollination): ${res.event.sourceNamespace} ➔ ${res.event.targetNamespace} (${res.targetMemoryKey}, szacowana oszczędność ~${res.event.estimatedTokenSavings} tok).`,
        )
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Nie udało się wykonać cross-pollination węzła.')
      } finally {
        setPollinating(false)
      }
    },
    [],
  )

  async function handleAutoFuse() {
    setAutoFusing(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        fusedCount: number
        overview: MemoryFusionOverviewResponse
      }>('/api/memory-fusion/auto-fuse', {
        method: 'POST',
      })
      setData(res.overview)
      setFeedback(
        res.fusedCount > 0
          ? `Automatyczna fuzja przeniosła ${res.fusedCount} kluczowe reguły do wspólnego rdzenia shared-core.`
          : 'Wszystkie wartościowe węzły pamięci są już zsynchronizowane w przestrzeni shared-core.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić automatycznej fuzji wiedzy.')
    } finally {
      setAutoFusing(false)
    }
  }

  const visibleNodes = useMemo(() => {
    if (!data) return []
    const q = searchQuery.trim().toLowerCase()
    return data.nodes.filter((n) => {
      if (namespaceFilter !== 'all' && n.namespace !== namespaceFilter) return false
      if (!q) return true
      const tagsStr = Array.isArray(n.tags) ? n.tags.join(' ') : ''
      return (
        n.key.toLowerCase().includes(q) ||
        n.valuePreview.toLowerCase().includes(q) ||
        n.namespace.toLowerCase().includes(q) ||
        tagsStr.toLowerCase().includes(q)
      )
    })
  }, [data, namespaceFilter, searchQuery])

  const visibleNodeSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes])

  const visibleEdges = useMemo(() => {
    if (!data) return []
    return data.edges.filter((e) => visibleNodeSet.has(e.source) && visibleNodeSet.has(e.target))
  }, [data, visibleNodeSet])

  const selectedNode = useMemo(() => {
    if (!data || !selectedNodeId) return null
    return data.nodes.find((n) => n.id === selectedNodeId) ?? null
  }, [data, selectedNodeId])

  useEffect(() => {
    if (!selectedNode || !data) return
    setTargetNsSelect((prev) => {
      if (prev && prev !== selectedNode.namespace && data.namespaces.some((ns) => ns.id === prev)) {
        return prev
      }
      return data.namespaces.find((ns) => ns.id !== selectedNode.namespace)?.id ?? 'shared-core'
    })
  }, [selectedNode?.id, selectedNode?.namespace, data?.namespaces])

  // D3 Multi-Namespace Force-Directed Graph with Interactive Drag-and-Drop Cross-Pollination
  useEffect(() => {
    const svgEl = svgRef.current
    if (!svgEl || !data || visibleNodes.length === 0) return

    const width = 920
    const height = 580
    const svg = d3.select(svgEl)
    svg.selectAll('*').remove()

    const zones = computeZoneLayout(data.namespaces, width, height)
    const zoneById = new Map(zones.map((z) => [z.id, z]))

    const defs = svg.append('defs')
    defs
      .append('marker')
      .attr('id', 'fusion-arrow-bridge')
      .attr('viewBox', '0 -4 8 8')
      .attr('refX', 15)
      .attr('refY', 0)
      .attr('markerWidth', 6)
      .attr('markerHeight', 6)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M0,-4L8,0L0,4')
      .attr('fill', '#10B981')

    const rootG = svg.append('g').attr('class', 'fusion-canvas-root')

    // 1. Render Agent Memory Namespace Drop Zones
    const zoneGroup = rootG.append('g').attr('class', 'namespace-zones')
    const zoneContainers = zoneGroup
      .selectAll<SVGGElement, ZoneAnchor>('g.ns-zone')
      .data(zones)
      .join('g')
      .attr('class', 'ns-zone')
      .attr('data-namespace', (z) => z.id)

    const zoneEllipses = zoneContainers
      .append('ellipse')
      .attr('cx', (z) => z.cx)
      .attr('cy', (z) => z.cy)
      .attr('rx', (z) => z.rx)
      .attr('ry', (z) => z.ry)
      .attr('fill', (z) => z.meta.color)
      .attr('fill-opacity', 0.08)
      .attr('stroke', (z) => z.meta.color)
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', '5,4')

    zoneContainers
      .append('text')
      .attr('x', (z) => z.cx)
      .attr('y', (z) => z.cy - z.ry + 18)
      .attr('text-anchor', 'middle')
      .attr('fill', 'var(--ph)')
      .attr('stroke', '#000')
      .attr('stroke-width', 3)
      .style('paint-order', 'stroke')
      .style('font-size', '12px')
      .style('font-weight', '700')
      .style('letter-spacing', '0.02em')
      .style('font-family', 'ui-monospace, SFMono-Regular, monospace')
      .style('pointer-events', 'none')
      .text((z) => `${z.meta.id}/* (${z.meta.memoriesCount})`)

    // 2. Prepare D3 Simulation Nodes and Links
    const simNodes: SimNode[] = visibleNodes.map((n, idx) => {
      const anchor = zoneById.get(n.namespace) ?? zones[0]!
      const jitterAngle = (idx * 2.39996) % (Math.PI * 2)
      return {
        ...n,
        x: anchor.cx + Math.cos(jitterAngle) * 28,
        y: anchor.cy + Math.sin(jitterAngle) * 22,
      }
    })
    const nodeMap = new Map(simNodes.map((n) => [n.id, n]))

    const simLinks: SimLink[] = visibleEdges
      .filter((e) => nodeMap.has(e.source) && nodeMap.has(e.target))
      .map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        relation: e.relation,
        isCrossNamespace: e.isCrossNamespace,
        isCrossPollinationBridge: e.isCrossPollinationBridge,
        note: e.note,
      }))

    const linkSelection = rootG
      .append('g')
      .attr('class', 'fusion-links')
      .selectAll<SVGLineElement, SimLink>('line')
      .data(simLinks)
      .join('line')
      .attr('stroke', (l) =>
        l.isCrossPollinationBridge ? '#10B981' : l.isCrossNamespace ? '#3B82F6' : '#64748B',
      )
      .attr('stroke-opacity', (l) => (l.isCrossNamespace ? 0.85 : 0.4))
      .attr('stroke-width', (l) => (l.isCrossPollinationBridge ? 2.4 : l.isCrossNamespace ? 1.6 : 1.1))
      .attr('stroke-dasharray', (l) => (l.isCrossPollinationBridge ? '6,3' : null))
      .attr('marker-end', (l) => (l.isCrossPollinationBridge ? 'url(#fusion-arrow-bridge)' : null))

    function findTargetZoneAt(px: number, py: number): ZoneAnchor | null {
      for (const z of zones) {
        const dx = (px - z.cx) / (z.rx * 1.05)
        const dy = (py - z.cy) / (z.ry * 1.05)
        if (dx * dx + dy * dy <= 1) {
          return z
        }
      }
      return null
    }

    const simulation = d3
      .forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        d3
          .forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance((l) => (l.isCrossNamespace ? 150 : 62))
          .strength((l) => (l.isCrossNamespace ? 0.12 : 0.45)),
      )
      .force('charge', d3.forceManyBody<SimNode>().strength(-140))
      .force(
        'x',
        d3.forceX<SimNode>((d) => zoneById.get(d.namespace)?.cx ?? width / 2).strength(0.32),
      )
      .force(
        'y',
        d3.forceY<SimNode>((d) => zoneById.get(d.namespace)?.cy ?? height / 2).strength(0.32),
      )
      .force('collide', d3.forceCollide<SimNode>(22))

    const nodeGroup = rootG
      .append('g')
      .attr('class', 'fusion-nodes')
      .selectAll<SVGGElement, SimNode>('g.fusion-node')
      .data(simNodes)
      .join('g')
      .attr('class', 'fusion-node focus:outline-none')
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr('aria-label', (d) => `${d.kind === 'skill' ? 'Skill' : 'Węzeł pamięci'} ${d.key} w przestrzeni ${d.namespace}`)
      .style('cursor', (d) => (d.kind === 'memory' ? 'grab' : 'pointer'))
      .on('click', (_ev, d) => {
        setSelectedNodeId(d.id)
      })
      .on('keydown', (ev: KeyboardEvent, d) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault()
          setSelectedNodeId(d.id)
        }
      })

    nodeGroupRef.current = nodeGroup

    nodeGroup
      .append('circle')
      .attr('r', (d) => (d.kind === 'skill' ? 11 : d.isCrossPollinated ? 12 : 9.5))
      .attr('fill', (d) => {
        const z = zoneById.get(d.namespace)
        return z?.meta.color ?? '#2563EB'
      })
      .attr('stroke', (d) => {
        if (d.id === selectedNodeIdRef.current) return '#F59E0B'
        if (d.isCrossPollinated) return '#10B981'
        return '#F8FAFC'
      })
      .attr('stroke-width', (d) => (d.id === selectedNodeIdRef.current ? 3 : d.isCrossPollinated ? 2.4 : 1.5))

    nodeGroup
      .append('text')
      .attr('dy', 21)
      .attr('text-anchor', 'middle')
      .attr('fill', 'var(--ph)')
      .attr('stroke', '#000')
      .attr('stroke-width', 3)
      .style('paint-order', 'stroke')
      .style('font-size', '11px')
      .style('font-family', 'ui-monospace, SFMono-Regular, monospace')
      .style('pointer-events', 'none')
      .text((d) => (d.label.length > 22 ? `${d.label.slice(0, 20)}…` : d.label))

    nodeGroup
      .append('title')
      .text(
        (d) =>
          `${d.key} [${d.namespace}]${
            d.kind === 'memory' ? '\nPrzeciągnij i upuść na inną strefę agenta, aby zapylić wiedzę (Cross-Pollination).' : ''
          }`,
      )

    // Interactive Drag & Drop Cross-Pollination Behavior
    const dragBehavior = d3
      .drag<SVGGElement, SimNode>()
      .on('start', function (event, d) {
        if (!event.active) simulation.alphaTarget(0.28).restart()
        d.fx = d.x
        d.fy = d.y
        setSelectedNodeId(d.id)
        d3.select(this).raise().style('cursor', 'grabbing')
      })
      .on('drag', function (event, d) {
        d.fx = Math.max(24, Math.min(width - 24, event.x))
        d.fy = Math.max(24, Math.min(height - 24, event.y))
        const hoveredZone = d.kind === 'memory' ? findTargetZoneAt(d.fx, d.fy) : null
        const validTarget = hoveredZone && hoveredZone.id !== d.namespace ? hoveredZone : null

        zoneEllipses
          .attr('fill-opacity', (z) => (validTarget?.id === z.id ? 0.24 : 0.08))
          .attr('stroke-width', (z) => (validTarget?.id === z.id ? 3 : 1.5))

        setDragHoverNs(validTarget ? { nsId: validTarget.id, nodeKey: d.key } : null)
      })
      .on('end', function (event, d) {
        if (!event.active) simulation.alphaTarget(0)
        d3.select(this).style('cursor', d.kind === 'memory' ? 'grab' : 'pointer')

        const dropX = d.fx ?? d.x
        const dropY = d.fy ?? d.y
        const dropZone = d.kind === 'memory' ? findTargetZoneAt(dropX, dropY) : null

        d.fx = null
        d.fy = null
        zoneEllipses.attr('fill-opacity', 0.08).attr('stroke-width', 1.5)
        setDragHoverNs(null)

        if (dropZone && dropZone.id !== d.namespace && d.kind === 'memory') {
          void executeCrossPollination(d.key, dropZone.id)
        }
      })

    nodeGroup.call(dragBehavior)

    simulation.on('tick', () => {
      linkSelection
        .attr('x1', (d) => (d.source as SimNode).x)
        .attr('y1', (d) => (d.source as SimNode).y)
        .attr('x2', (d) => (d.target as SimNode).x)
        .attr('y2', (d) => (d.target as SimNode).y)

      nodeGroup.attr('transform', (d) => `translate(${d.x},${d.y})`)
    })

    return () => {
      nodeGroupRef.current = null
      simulation.stop()
    }
  }, [data, visibleNodes, visibleEdges, executeCrossPollination])

  // Update visual selection highlight cleanly without restarting the D3 force simulation
  useEffect(() => {
    const sel = nodeGroupRef.current
    if (!sel) return
    sel
      .attr('aria-pressed', (d) => (d.id === selectedNodeId ? 'true' : 'false'))
      .select('circle')
      .attr('stroke', (d) => {
        if (d.id === selectedNodeId) return '#F59E0B'
        if (d.isCrossPollinated) return '#10B981'
        return '#F8FAFC'
      })
      .attr('stroke-width', (d) => (d.id === selectedNodeId ? 3 : d.isCrossPollinated ? 2.4 : 1.5))
  }, [selectedNodeId])

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex items-center gap-2">
              <GitMerge className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h2 className="text-sm font-semibold">
                Memory Fusion — Między-agentowy Graf Wiedzy i Zapylanie Przestrzeni Nazw (D3.js)
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Wizualizacja współdzielonej pamięci wielu wyspecjalizowanych agentów (<code className="font-mono">architect/*</code>,{' '}
              <code className="font-mono">security-auditor/*</code>, <code className="font-mono">dojo-runner/*</code>,{' '}
              <code className="font-mono">mcp-dogfood/*</code>, <code className="font-mono">shared-core/*</code>). Przeciągnij i upuść dowolny węzeł pamięci na strefę innego agenta na płótnie D3, aby wykonać{' '}
              <strong>cross-pollination wiedzy</strong> i zapisać krawędź proweniencji w Grafie Wiedzy.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleAutoFuse()}
              disabled={autoFusing || loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {autoFusing ? 'Synteza wiedzy…' : 'Auto-Fuzja do Shared Core'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('graph')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Network className="w-3.5 h-3.5" />
              Graf Pamięci
            </button>
            <button
              type="button"
              onClick={() => void loadFusionGraph()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Odśwież
            </button>
          </div>
        </div>

        {/* KPI Summary Row */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Przestrzenie agentów</p>
              <p className="text-lg font-bold font-mono tabular-nums">{data.totals.namespacesCount}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Węzły pamięci / skilli</p>
              <p className="text-lg font-bold font-mono tabular-nums">
                {data.totals.totalMemoryNodes} / {data.totals.totalSkillNodes}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Mosty między-agentowe</p>
              <p className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {data.totals.crossNamespaceBridgesCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Zdarzenia Cross-Pollination</p>
              <p className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {data.totals.totalCrossPollinationsCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Szac. oszczędność kontekstu</p>
              <p className="text-lg font-bold font-mono tabular-nums">
                -{data.totals.estimatedTokensSavedByFusion.toLocaleString('pl-PL')} tok
              </p>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div role="status" className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {/* Filter & Fusion Mode Toolbar */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-4 space-y-1">
          <label htmlFor="fusion-search" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Filtruj węzły pamięci lub skille
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
            <input
              id="fusion-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Klucz, tag, treść lub przestrzeń…"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
          </div>
        </div>

        <div className="md:col-span-3 space-y-1">
          <label htmlFor="fusion-ns-filter" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Przestrzeń agenta
          </label>
          <select
            id="fusion-ns-filter"
            value={namespaceFilter}
            onChange={(e) => setNamespaceFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
          >
            <option value="all">Wszystkie przestrzenie ({data?.namespaces.length ?? 0})</option>
            {data?.namespaces.map((ns) => (
              <option key={ns.id} value={ns.id}>
                {ns.id}/* ({ns.memoriesCount})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-5 space-y-1">
          <label htmlFor="fusion-mode-select" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Tryb operacji po upuszczeniu węzła (Drag &amp; Drop)
          </label>
          <select
            id="fusion-mode-select"
            value={fusionMode}
            onChange={(e) => setFusionMode(e.target.value as FusionMode)}
            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
          >
            {Object.entries(FUSION_MODE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Split: D3 Interactive Drag-and-Drop Canvas + Cross-Pollination Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Płótno Fuzji Pamięci (D3 Force Simulation)
            </span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {dragHoverNs
                ? `Upuść "${dragHoverNs.nodeKey}" w strefie ${dragHoverNs.nsId}/* aby zapylić!`
                : 'Przeciągnij okrągły węzeł pamięci do sąsiedniej strefy agenta'}
            </span>
          </div>

          {loading && !data ? (
            <div className="p-6">
              <div className="h-[520px] rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            </div>
          ) : visibleNodes.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Brak węzłów pamięci pasujących do aktualnego filtra.
            </div>
          ) : (
            <div className="relative bg-slate-50 dark:bg-[#0B0F17]">
              <svg
                ref={svgRef}
                viewBox="0 0 920 580"
                className="w-full h-[540px] select-none text-slate-700 dark:text-slate-300"
                role="img"
                aria-label="Interaktywny graf D3 współdzielonej pamięci między agentami z obsługą drag and drop"
              />
              {dragHoverNs && (
                <div className="absolute bottom-3 left-3 right-3 px-3 py-2 rounded-md bg-emerald-600 text-white text-xs font-medium text-center shadow-sm pointer-events-none">
                  Upuść węzeł „{dragHoverNs.nodeKey}”, aby wykonać cross-pollination do przestrzeni {dragHoverNs.nsId}/*
                </div>
              )}
            </div>
          )}

          {/* Legend */}
          <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Zielona przerywana linia: most cross-pollination</span>
            <span aria-hidden="true">·</span>
            <span>Niebieska linia: relacja między przestrzeniami</span>
            <span aria-hidden="true">·</span>
            <span>Zielona obwódka węzła: wiedza zapylona z innego agenta</span>
          </div>
        </section>

        {/* Right Inspector & Accessible Keyboard Cross-Pollination Panel */}
        <aside className="lg:col-span-4 space-y-5">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            {selectedNode ? (
              <>
                <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {selectedNode.kind === 'skill' ? 'Skill powiązany' : 'Węzeł pamięci'} · {selectedNode.namespace}/*
                  </p>
                  <h3 className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
                    {selectedNode.key}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Autor: {selectedNode.author} · Powiązania: {selectedNode.degree} · {formatTimestamp(selectedNode.updatedAt)}
                  </p>
                </div>

                {selectedNode.isCrossPollinated && (
                  <div className="p-2.5 rounded bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                    Wiedza zapylona między-agentowo
                    {selectedNode.pollinatedFromNamespace ? ` ze strefy ${selectedNode.pollinatedFromNamespace}/*` : ''}.
                  </div>
                )}

                <div className="p-3 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs font-mono whitespace-pre-wrap break-words max-h-44 overflow-y-auto">
                  {selectedNode.valuePreview}
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  Tagi: {Array.isArray(selectedNode.tags) && selectedNode.tags.length > 0 ? selectedNode.tags.join(', ') : 'brak'}
                </p>

                {selectedNode.kind === 'memory' && data && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      void executeCrossPollination(selectedNode.key, targetNsSelect)
                    }}
                    className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      Zapyl wiedzę do przestrzeni innego agenta
                    </p>
                    <div className="space-y-1">
                      <label htmlFor="target-ns-select" className="block text-[11px] text-slate-600 dark:text-slate-400">
                        Docelowa przestrzeń nazw
                      </label>
                      <select
                        id="target-ns-select"
                        value={targetNsSelect}
                        onChange={(e) => setTargetNsSelect(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      >
                        {data.namespaces
                          .filter((ns) => ns.id !== selectedNode.namespace)
                          .map((ns) => (
                            <option key={ns.id} value={ns.id}>
                              {ns.label}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="fusion-custom-note" className="block text-[11px] text-slate-600 dark:text-slate-400">
                        Notatka adaptacyjna dla agenta docelowego (opcjonalnie)
                      </label>
                      <textarea
                        id="fusion-custom-note"
                        rows={2}
                        value={customNote}
                        onChange={(e) => setCustomNote(e.target.value)}
                        placeholder="Np. Stosuj tę regułę podczas walidacji parametrów w Dojo Runner…"
                        className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={pollinating}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                    >
                      <GitMerge className="w-3.5 h-3.5" />
                      {pollinating ? 'Trwa zapylanie wiedzy…' : `Wykonaj Cross-Pollination ➔ ${targetNsSelect}/*`}
                    </button>
                  </form>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Kliknij dowolny węzeł na wykresie D3, aby podejrzeć jego treść lub przenieść go do przestrzeni innego agenta.
              </p>
            )}
          </section>

          {/* Namespace Directory */}
          {data && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Przestrzenie Agentów ({data.namespaces.length})
              </h3>
              <div className="space-y-2">
                {data.namespaces.map((ns) => (
                  <button
                    key={ns.id}
                    type="button"
                    onClick={() => setNamespaceFilter((prev) => (prev === ns.id ? 'all' : ns.id))}
                    className={`w-full text-left p-2.5 rounded border text-xs transition-colors cursor-pointer ${
                      namespaceFilter === ns.id
                        ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-mono font-semibold text-ph">
                        <span
                          aria-hidden="true"
                          className="inline-block h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: ns.color }}
                        />
                        {ns.id}/*
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500">
                        {ns.memoriesCount} mem · +{ns.crossPollinatedInCount}/-{ns.crossPollinatedOutCount}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{ns.agentRole}</p>
                  </button>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>

      {/* Cross-Pollination Audit History */}
      {data && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Historia Zapylania Wiedzy (Cross-Pollination Audit Log · {data.fusionHistory.length})
            </h3>
          </div>
          {data.fusionHistory.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Brak zarejestrowanych transferów między przestrzeniami agentów.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Czas</th>
                    <th className="py-2.5 px-3 font-medium">Kierunek transferu</th>
                    <th className="py-2.5 px-3 font-medium">Klucz docelowy</th>
                    <th className="py-2.5 px-3 font-medium">Tryb</th>
                    <th className="py-2.5 px-3 font-medium text-right">Szac. oszczędność</th>
                    <th className="py-2.5 px-4 font-medium">Notatka</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.fusionHistory.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap text-slate-500">
                        {formatTimestamp(ev.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                        <span className="font-medium">{ev.sourceNamespace}</span>
                        <ArrowRight className="w-3 h-3 inline mx-1.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">{ev.targetNamespace}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] break-all">
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(`memory:${ev.targetKey}`)}
                          className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer text-left"
                        >
                          {ev.targetKey}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">{ev.fusionMode}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        -{ev.estimatedTokenSavings} tok
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 max-w-sm break-words">
                        {ev.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
