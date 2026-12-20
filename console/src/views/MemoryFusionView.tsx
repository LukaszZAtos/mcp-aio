import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useViewSearchField } from '../lib/view-state'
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
  clone_and_link: __t('klonuj-i-polacz-krawedzia-zachowaj-j1lw6r'),
  synthesize_rule: __t('syntetyzuj-wspolna-regule-miedzy-agentowa-1d0s91'),
  move: __t('przenies-wlasnosc-do-docelowej-przestrzeni-ij7wmu'),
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
  const [searchQuery, setSearchQuery] = useViewSearchField()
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-grafu-ohakwe'))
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
          __t('wykonano-zapylenie-wiedzy-cross-pollination-turcgy', { 0: res.event.sourceNamespace, 1: res.event.targetNamespace, 2: res.targetMemoryKey, 3: res.event.estimatedTokenSavings }),
        )
      } catch (err) {
        setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wykonac-cross-iee194'))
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
          ? __t('automatyczna-fuzja-przeniosla-0-kluczowe-wg995n', { 0: res.fusedCount })
          : __t('wszystkie-wartosciowe-wezly-pamieci-sa-1zpwsq'),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-automatycznej-vbx7j4'))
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
      .style('fill', 'var(--chart-3)')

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
      .style('fill', (z) => z.meta.color)
      .attr('fill-opacity', 0.08)
      .style('stroke', (z) => z.meta.color)
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', '5,4')

    zoneContainers
      .append('text')
      .attr('x', (z) => z.cx)
      .attr('y', (z) => z.cy - z.ry + 18)
      .attr('text-anchor', 'middle')
      .style('fill', 'var(--ph)')
      .style('stroke', 'var(--bg)')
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
      .style('stroke', (l) =>
        l.isCrossPollinationBridge ? 'var(--chart-3)' : l.isCrossNamespace ? 'var(--chart-1)' : 'var(--muted)',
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
      .attr('aria-label', (d) => `${d.label} · ${__t('0-1-w-przestrzeni-2-5yz49t', { 0: d.kind === 'skill' ? __t('skills.table.skill') : __t('wezel-pamieci-ipkwfu'), 1: d.key, 2: d.namespace })}`)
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
      .style('fill', (d) => {
        const z = zoneById.get(d.namespace)
        return z?.meta.color ?? 'var(--chart-1)'
      })
      .style('stroke', (d) => {
        if (d.id === selectedNodeIdRef.current) return 'var(--warn)'
        if (d.isCrossPollinated) return 'var(--chart-3)'
        return 'var(--text)'
      })
      .attr('stroke-width', (d) => (d.id === selectedNodeIdRef.current ? 3 : d.isCrossPollinated ? 2.4 : 1.5))

    nodeGroup
      .append('text')
      .attr('dy', 21)
      .attr('text-anchor', 'middle')
      .style('fill', 'var(--ph)')
      .style('stroke', 'var(--bg)')
      .attr('stroke-width', 3)
      .style('paint-order', 'stroke')
      .style('font-size', '11px')
      .style('font-family', 'ui-monospace, SFMono-Regular, monospace')
      .style('pointer-events', 'none')
      .text((d) => { const max = 34; if (d.label.length <= max) return d.label; const sharedPrefix = simNodes.reduce((best, other) => { if (other.id === d.id) return best; let i = 0; while (i < Math.min(d.label.length, other.label.length) && d.label[i] === other.label[i]) i += 1; return Math.max(best, i) }, 0); if (sharedPrefix >= 12) return `…${d.label.slice(d.label.length - (max - 1))}`; return `${d.label.slice(0, max - 1).replace(/[-/][^-/]*$/, '')}…` })

    nodeGroup
      .append('title')
      .text(
        (d) =>
          `${d.key} [${d.namespace}]${
            d.kind === 'memory' ? __t('przeciagnij-i-upusc-na-inna-npyhvf') : ''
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
      .style('stroke', (d) => {
        if (d.id === selectedNodeId) return 'var(--warn)'
        if (d.isCrossPollinated) return 'var(--chart-3)'
        return 'var(--text)'
      })
      .attr('stroke-width', (d) => (d.id === selectedNodeId ? 3 : d.isCrossPollinated ? 2.4 : 1.5))
  }, [selectedNodeId])

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex items-start gap-2">
              <GitMerge className="mt-0.5 w-4 h-4 shrink-0 text-ok" />
              <h2 className="min-w-0 text-sm font-semibold">
                {__t('memory-fusion-miedzy-agentowy-graf-txm4t0')}</h2>
            </div>
            <p className="text-xs text-ink leading-relaxed">
              {__t('wizualizacja-wspoldzielonej-pamieci-wielu-wyspec-b73hs1')}<code className="font-mono">architect/*</code>,{' '}
              <code className="font-mono">security-auditor/*</code>, <code className="font-mono">dojo-runner/*</code>,{' '}
              <code className="font-mono">mcp-dogfood/*</code>, <code className="font-mono">shared-core/*</code>{__t('przeciagnij-i-upusc-dowolny-wezel-eu7tmd')}{' '}
              <strong>{__t('cross-pollination-wiedzy-cbnic3')}</strong> {__t('i-zapisac-krawedz-proweniencji-w-toyutt')}{' '}</p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleAutoFuse()}
              disabled={autoFusing || loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {autoFusing ? __t('synteza-wiedzy-uolms9') : __t('auto-fuzja-do-shared-core-csz3r4')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('graph')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
            >
              <Network className="w-3.5 h-3.5" />
              {__t('graf-pamieci-ozyi8z')}{' '}</button>
            <button
              type="button"
              onClick={() => void loadFusionGraph()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {__t('odswiez-rx68qi')}{' '}</button>
          </div>
        </div>

        {/* KPI Summary Row */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-line">
            <div>
              <p className="text-xs text-muted-ink">{__t('przestrzenie-agentow-dxp7oj')}</p>
              <p className="text-lg font-bold font-mono tabular-nums">{data.totals.namespacesCount}</p>
            </div>
            <div>
              <p className="text-xs text-muted-ink">{__t('wezly-pamieci-skilli-i8y9yz')}</p>
              <p className="text-lg font-bold font-mono tabular-nums">
                {data.totals.totalMemoryNodes} / {data.totals.totalSkillNodes}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-ink">{__t('mosty-miedzy-agentowe-qhwzfm')}</p>
              <p className="text-lg font-bold font-mono tabular-nums text-accent">
                {data.totals.crossNamespaceBridgesCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-ink">{__t('zdarzenia-cross-pollination-8ac309')}</p>
              <p className="text-lg font-bold font-mono tabular-nums text-ok">
                {data.totals.totalCrossPollinationsCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-ink">{__t('szac-oszczednosc-kontekstu-9zg7p9')}</p>
              <p className="text-lg font-bold font-mono tabular-nums">
                -{data.totals.estimatedTokensSavedByFusion.toLocaleString('pl-PL')} tok
              </p>
            </div>
          </div>
        )}
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadFusionGraph()}
        />
      )}
      {feedback && (
        <div role="status" className="p-3.5 rounded-lg bg-ok-soft border border-ok text-xs text-ink">
          {feedback}
        </div>
      )}

      {/* Filter & Fusion Mode Toolbar */}
      <div className="bg-surface border border-line rounded-lg p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-4 space-y-1">
          <label htmlFor="fusion-search" className="block text-xs font-medium text-ink">
            {__t('filtruj-wezly-pamieci-lub-skille-gwlwar')}</label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2.5 pointer-events-none" />
            <input aria-label={__t('0-1-w-przestrzeni-2-5yz49t')}
              id="fusion-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={__t('klucz-tag-tresc-lub-przestrzen-css639')}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-raised border border-line"
            />
          </div>
        </div>

        <div className="md:col-span-3 space-y-1">
          <label htmlFor="fusion-ns-filter" className="block text-xs font-medium text-ink">
            {__t('przestrzen-agenta-ofrnr4')}</label>
          <select aria-label={__t('przestrzen-agenta-ofrnr4')}
            id="fusion-ns-filter"
            value={namespaceFilter}
            onChange={(e) => setNamespaceFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
          >
            <option value="all">{__t('wszystkie-przestrzenie-xfvi79')}{data?.namespaces.length ?? 0})</option>
            {data?.namespaces.map((ns) => (
              <option key={ns.id} value={ns.id}>
                {ns.id}/* ({ns.memoriesCount})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-5 space-y-1">
          <label htmlFor="fusion-mode-select" className="block text-xs font-medium text-ink">
            {__t('tryb-operacji-po-upuszczeniu-wezla-478nlc')}</label>
          <select aria-label={__t('tryb-operacji-po-upuszczeniu-wezla-478nlc')}
            id="fusion-mode-select"
            value={fusionMode}
            onChange={(e) => setFusionMode(e.target.value as FusionMode)}
            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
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
        <section className="lg:col-span-8 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-ink">
              {__t('plotno-fuzji-pamieci-d3-force-vlum67')}</span>
            <span className="font-mono text-xs text-muted-ink">
              {dragHoverNs
                ? __t('upusc-0-w-strefie-1-ueqfn9', { 0: dragHoverNs.nodeKey, 1: dragHoverNs.nsId })
                : __t('przeciagnij-okragly-wezel-pamieci-do-n2h1ju')}
            </span>
          </div>

          {loading && !data ? (
            <div className="p-6">
              <div className="h-[520px] rounded bg-raised animate-pulse" />
            </div>
          ) : visibleNodes.length === 0 ? (
            <div className="p-4">
              <ListState
                kind="empty"
                message={__t('r352.empty.none')}
                actionLabel={__t('r352.action.refresh')}
                onAction={() => void loadFusionGraph()}
              />
            </div>
          ) : (
            <div className="relative overflow-x-auto bg-raised" tabIndex={0}>
              <svg
                ref={svgRef}
                viewBox="0 0 920 580"
                className="h-[540px] w-full min-w-[760px] select-none text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                role="group"
                tabIndex={0}
                aria-label={__t('interaktywny-graf-d3-wspoldzielonej-pamieci-llscmp')}
              />
              {dragHoverNs && (
                <div className="absolute bottom-3 left-3 right-3 px-3 py-2 rounded-md bg-ok text-on-accent text-xs font-medium text-center shadow-sm pointer-events-none">
                  {__t('upusc-wezel-n1769y')}{dragHoverNs.nodeKey}{__t('aby-wykonac-cross-pollination-do-w40snz')}{' '}{dragHoverNs.nsId}/*
                </div>
              )}
            </div>
          )}

          {/* Legend */}
          <div className="px-4 py-2.5 border-t border-line flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-ink">
            <span>{__t('zielona-przerywana-linia-most-cross-z4vifk')}</span>
            <span aria-hidden="true">·</span>
            <span>{__t('niebieska-linia-relacja-miedzy-przestrzeniami-1lqz8c')}</span>
            <span aria-hidden="true">·</span>
            <span>{__t('zielona-obwodka-wezla-wiedza-zapylona-2vqfkp')}</span>
          </div>
        </section>

        {/* Right Inspector & Accessible Keyboard Cross-Pollination Panel */}
        <div className="lg:col-span-4 space-y-5">
          <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
            {selectedNode ? (
              <>
                <div className="pb-3 border-b border-line space-y-1">
                  <p className="text-xs font-mono uppercase tracking-wider text-muted-ink">
                    {selectedNode.kind === 'skill' ? __t('skill-powiazany-4jpz7y') : __t('wezel-pamieci-ipkwfu')} · {selectedNode.namespace}/*
                  </p>
                  <h3 className="break-words text-xs font-mono font-semibold text-ink">
                    {selectedNode.key}
                  </h3>
                  <p className="text-xs text-muted-ink font-mono tabular-nums">
                    {__t('autor-8waw76')}{' '}{selectedNode.author} {__t('powiazania-nyu4hh')}{' '}{selectedNode.degree} · {formatTimestamp(selectedNode.updatedAt)}
                  </p>
                </div>

                {selectedNode.isCrossPollinated && (
                  <div className="p-2.5 rounded bg-ok-soft border border-ok text-xs text-ink">
                    {__t('wiedza-zapylona-miedzy-agentowo-x9h61g')}{' '}{selectedNode.pollinatedFromNamespace ? __t('ze-strefy-0-1dnbg6', { 0: selectedNode.pollinatedFromNamespace }) : ''}.
                  </div>
                )}

                <div className="p-3 rounded bg-raised border border-line text-xs font-mono whitespace-pre-wrap break-words max-h-44 overflow-y-auto">
                  {selectedNode.valuePreview}
                </div>

                <p className="text-xs text-muted-ink font-mono">
                  {__t('tagi-uqf3zw')}{' '}{Array.isArray(selectedNode.tags) && selectedNode.tags.length > 0 ? selectedNode.tags.join(', ') : __t('brak-vgti7p')}
                </p>

                {selectedNode.kind === 'memory' && data && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      void executeCrossPollination(selectedNode.key, targetNsSelect)
                    }}
                    className="pt-3 border-t border-line space-y-3"
                  >
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-ok" />
                      {__t('zapyl-wiedze-do-przestrzeni-innego-f19dka')}{' '}</p>
                    <div className="space-y-1">
                      <label htmlFor="target-ns-select" className="block text-xs text-ink">
                        {__t('docelowa-przestrzen-nazw-kopa6s')}</label>
                      <select aria-label={__t('interaktywny-graf-d3-wspoldzielonej-pamieci-llscmp')}
                        id="target-ns-select"
                        value={targetNsSelect}
                        onChange={(e) => setTargetNsSelect(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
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
                      <label htmlFor="fusion-custom-note" className="block text-xs text-ink">
                        {__t('notatka-adaptacyjna-dla-agenta-docelowego-impcqx')}</label>
                      <textarea aria-label={__t('notatka-adaptacyjna-dla-agenta-docelowego-impcqx')}
                        id="fusion-custom-note"
                        rows={2}
                        value={customNote}
                        onChange={(e) => setCustomNote(e.target.value)}
                        placeholder={__t('np-stosuj-te-regule-podczas-1bxm6d')}
                        className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={pollinating}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                    >
                      <GitMerge className="w-3.5 h-3.5" />
                      {pollinating ? __t('trwa-zapylanie-wiedzy-3djcxm') : __t('wykonaj-cross-pollination-0-un39cd', { 0: targetNsSelect })}
                    </button>
                  </form>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-ink">
                {__t('kliknij-dowolny-wezel-na-wykresie-m29rda')}</p>
            )}
          </section>

        </div>
      </div>


        {/* Namespace Directory */}
        {data && (
          <section className="bg-surface border border-line rounded-lg p-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
              {__t('przestrzenie-agentow-ufld5v')}{data.namespaces.length})
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.namespaces.map((ns) => (
                <button
                  key={ns.id}
                  type="button"
                  onClick={() => setNamespaceFilter((prev) => (prev === ns.id ? 'all' : ns.id))}
                  className={`w-full text-left p-2.5 rounded border text-xs transition-colors cursor-pointer ${
                    namespaceFilter === ns.id
                      ? 'border-accent bg-accent-soft/60'
                      : 'border-line hover:bg-raised'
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
                    <span className="font-mono text-xs tabular-nums text-muted-ink">
                      {ns.memoriesCount} mem · +{ns.crossPollinatedInCount}/-{ns.crossPollinatedOutCount}
                    </span>
                  </div>
                  <p className="text-xs text-ink mt-0.5">{ns.agentRole}</p>
                </button>
              ))}
            </div>
          </section>
        )}

      {/* Cross-Pollination Audit History */}
      {data && (
        <section className="bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
              {__t('historia-zapylania-wiedzy-cross-pollination-dds6tf')}{' '}{data.fusionHistory.length})
            </h3>
          </div>
          {data.fusionHistory.length === 0 ? (
            <div className="p-6 text-xs text-muted-ink">
              {__t('brak-zarejestrowanych-transferow-miedzy-przestrz-xiv2er')}</div>
          ) : (
            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full min-w-[64rem] text-left border-collapse text-xs">
                <thead className="bg-raised border-b border-line text-muted-ink">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">{__t('czas-xlq0t4')}</th>
                    <th className="py-2.5 px-3 font-medium">{__t('kierunek-transferu-8rmhsj')}</th>
                    <th className="py-2.5 px-3 font-medium">{__t('klucz-docelowy-h0sbro')}</th>
                    <th className="py-2.5 px-3 font-medium">{__t('tryb-pul6hw')}</th>
                    <th className="py-2.5 px-3 font-medium text-right">{__t('szac-oszczednosc-1au7uz')}</th>
                    <th className="py-2.5 px-4 font-medium">{__t('notatka-5ta7mv')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.fusionHistory.map((ev) => (
                    <tr key={ev.id} className="hover:bg-raised">
                      <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap text-muted-ink">
                        {formatTimestamp(ev.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                        <span className="font-medium">{ev.sourceNamespace}</span>
                        <ArrowRight className="w-3 h-3 inline mx-1.5 text-ok" />
                        <span className="font-semibold text-ok">{ev.targetNamespace}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs break-words">
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(`memory:${ev.targetKey}`)}
                          className="inline-flex min-h-8 items-center text-left text-accent hover:underline cursor-pointer"
                        >
                          {ev.targetKey}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">{ev.fusionMode}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-ok whitespace-nowrap">
                        -{ev.estimatedTokenSavings} tok
                      </td>
                      <td className="py-2.5 px-4 text-ink max-w-sm break-words">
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
