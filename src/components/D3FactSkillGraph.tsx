import * as d3 from 'd3'
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import type { GraphEntityKind, KnowledgeEdge, KnowledgeNode } from '../types'

export type GraphDiagramMode = 'facts-skills' | 'all'

interface D3FactSkillGraphProps {
  nodes: KnowledgeNode[]
  edges: KnowledgeEdge[]
  mode: GraphDiagramMode
  selectedRef: string | null
  onSelectRef: (ref: string) => void
  matchedRefSet: Set<string>
  matchedClusterRefSet: Set<string>
  matchedEdgeIdSet: Set<string>
  searchActive: boolean
  kindColors: Record<GraphEntityKind, string>
}

interface SimNode extends d3.SimulationNodeDatum {
  ref: string
  kind: GraphEntityKind
  id: string
  label: string
  subtitle: string
  degree: number
}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  id: string
  source: string | SimNode
  target: string | SimNode
  relation: string
  note: string | null
  indirect: boolean
  bridgeLabel?: string
}

interface TooltipState {
  x: number
  y: number
  node: SimNode
}

const KIND_LABELS: Record<GraphEntityKind, string> = {
  memory: 'Fakt (pamięć)',
  skill: 'Skill',
  trace: 'Ślad',
  reflection: 'Refleksja',
  eval: 'Ewaluacja',
  task: 'Zadanie',
  run: 'Uruchomienie',
  session: 'Sesja',
  handover: 'Handover',
}

export function D3FactSkillGraph({
  nodes,
  edges,
  mode,
  selectedRef,
  onSelectRef,
  matchedRefSet,
  matchedClusterRefSet,
  matchedEdgeIdSet,
  searchActive,
  kindColors,
}: D3FactSkillGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const [dimensions, setDimensions] = useState({ width: 720, height: 420 })
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)

  // Observe container width for crisp responsive D3 rendering
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 120) {
        setDimensions({ width: Math.round(rect.width), height: 420 })
      }
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Build graph data for either Facts <-> Skills mode (including 2-hop bridged links) or Full Graph mode
  const graphData = useMemo(() => {
    const nodeByRef = new Map<string, KnowledgeNode>()
    for (const n of nodes) nodeByRef.set(n.ref, n)

    if (mode === 'facts-skills') {
      const factSkillNodes = nodes.filter((n) => n.kind === 'memory' || n.kind === 'skill')
      const allowedRefs = new Set(factSkillNodes.map((n) => n.ref))

      const links: SimLink[] = []
      const seenPair = new Set<string>()

      // 1. Direct edges between memory facts and skills
      for (const e of edges) {
        const from = `${e.fromKind}:${e.fromId}`
        const to = `${e.toKind}:${e.toId}`
        if (allowedRefs.has(from) && allowedRefs.has(to) && from !== to) {
          const pairKey = [from, to, e.relation].sort().join('|')
          if (seenPair.has(pairKey)) continue
          seenPair.add(pairKey)
          links.push({
            id: e.id,
            source: from,
            target: to,
            relation: e.relation,
            note: e.note,
            indirect: false,
          })
        }
      }

      // 2. Indirect 2-hop links bridging a fact (memory) and a skill through an intermediary (reflection/trace/eval/task)
      const adjByMid = new Map<string, Array<{ ref: string; kind: GraphEntityKind; relation: string }>>()
      for (const e of edges) {
        const from = `${e.fromKind}:${e.fromId}`
        const to = `${e.toKind}:${e.toId}`
        if (allowedRefs.has(from) && !allowedRefs.has(to)) {
          const list = adjByMid.get(to) ?? []
          list.push({ ref: from, kind: e.fromKind, relation: e.relation })
          adjByMid.set(to, list)
        } else if (allowedRefs.has(to) && !allowedRefs.has(from)) {
          const list = adjByMid.get(from) ?? []
          list.push({ ref: to, kind: e.toKind, relation: e.relation })
          adjByMid.set(from, list)
        }
      }

      for (const [midRef, endpoints] of adjByMid.entries()) {
        const midNode = nodeByRef.get(midRef)
        const memories = endpoints.filter((x) => x.kind === 'memory')
        const skills = endpoints.filter((x) => x.kind === 'skill')
        for (const m of memories) {
          for (const s of skills) {
            const pairKey = `bridge|${m.ref}|${s.ref}|${midRef}`
            if (seenPair.has(pairKey)) continue
            seenPair.add(pairKey)
            links.push({
              id: `bridge-${midRef}-${m.ref}-${s.ref}`,
              source: m.ref,
              target: s.ref,
              relation: `przez ${midNode?.kind ?? midRef.split(':')[0]}`,
              note: midNode ? `Pośrednik: ${midNode.label}` : midRef,
              indirect: true,
              bridgeLabel: midNode?.label ?? midRef,
            })
          }
        }
      }

      const simNodes: SimNode[] = factSkillNodes.map((n) => ({
        ref: n.ref,
        kind: n.kind,
        id: n.id,
        label: n.label,
        subtitle: n.subtitle,
        degree: n.degree,
      }))

      return { nodes: simNodes, links }
    }

    const allowedRefs = new Set(nodes.map((n) => n.ref))
    const simNodes: SimNode[] = nodes.map((n) => ({
      ref: n.ref,
      kind: n.kind,
      id: n.id,
      label: n.label,
      subtitle: n.subtitle,
      degree: n.degree,
    }))
    const links: SimLink[] = edges
      .filter((e) => {
        const from = `${e.fromKind}:${e.fromId}`
        const to = `${e.toKind}:${e.toId}`
        return allowedRefs.has(from) && allowedRefs.has(to) && from !== to
      })
      .map((e) => ({
        id: e.id,
        source: `${e.fromKind}:${e.fromId}`,
        target: `${e.toKind}:${e.toId}`,
        relation: e.relation,
        note: e.note,
        indirect: false,
      }))

    return { nodes: simNodes, links }
  }, [nodes, edges, mode])

  useEffect(() => {
    const svgEl = svgRef.current
    if (!svgEl) return

    const { width, height } = dimensions
    const svg = d3.select(svgEl)
    svg.selectAll('*').remove()

    // Clone nodes & links so D3 can mutate x/y/vx/vy cleanly without mutating React state
    const simNodes: SimNode[] = graphData.nodes.map((n, idx) => {
      const angle = (idx / Math.max(1, graphData.nodes.length)) * Math.PI * 2
      const radius = Math.min(width, height) * 0.28
      // Gently separate facts (left) and skills (right) in facts-skills mode for immediate legibility
      const xBias =
        mode === 'facts-skills'
          ? n.kind === 'memory'
            ? -width * 0.16
            : width * 0.16
          : 0
      return {
        ...n,
        x: width / 2 + xBias + Math.cos(angle) * radius * 0.55,
        y: height / 2 + Math.sin(angle) * radius * 0.75,
      }
    })

    const simLinks: SimLink[] = graphData.links.map((l) => ({ ...l }))

    // Arrowhead markers
    const defs = svg.append('defs')
    const markerDefs: Array<{ id: string; color: string }> = [
      { id: 'arrow-default', color: '#475569' },
      { id: 'arrow-selected', color: '#60a5fa' },
      { id: 'arrow-search', color: '#f59e0b' },
      { id: 'arrow-indirect', color: '#10b981' },
    ]
    for (const m of markerDefs) {
      defs
        .append('marker')
        .attr('id', m.id)
        .attr('viewBox', '0 -5 10 10')
        .attr('refX', 20)
        .attr('refY', 0)
        .attr('markerWidth', 6)
        .attr('markerHeight', 6)
        .attr('orient', 'auto')
        .append('path')
        .attr('d', 'M0,-4.5L9,0L0,4.5')
        .attr('fill', m.color)
    }

    const viewport = svg.append('g').attr('class', 'd3-viewport')

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.35, 3])
      .on('zoom', (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        viewport.attr('transform', event.transform.toString())
      })
    zoomRef.current = zoom
    svg.call(zoom)

    const linkGroup = viewport.append('g').attr('class', 'links')
    const linkLabelGroup = viewport.append('g').attr('class', 'link-labels')
    const nodeGroup = viewport.append('g').attr('class', 'nodes')

    const getRef = (end: string | SimNode): string => (typeof end === 'string' ? end : end.ref)

    const linkSelection = linkGroup
      .selectAll<SVGLineElement, SimLink>('line')
      .data(simLinks)
      .join('line')
      .attr('stroke', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        if (selectedRef && (s === selectedRef || t === selectedRef)) return '#60a5fa'
        if (searchActive && (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t))) return '#f59e0b'
        if (d.indirect) return '#10b981'
        return '#475569'
      })
      .attr('stroke-width', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        if (selectedRef && (s === selectedRef || t === selectedRef)) return 2.2
        if (searchActive && (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t))) return 1.9
        return 1.3
      })
      .attr('stroke-dasharray', (d) => (d.indirect ? '5 4' : null))
      .attr('stroke-opacity', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
        const isHit = searchActive && (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t))
        if (searchActive && matchedRefSet.size > 0 && !isSel && !isHit) return 0.18
        return isSel || isHit ? 0.95 : 0.65
      })
      .attr('marker-end', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        if (selectedRef && (s === selectedRef || t === selectedRef)) return 'url(#arrow-selected)'
        if (searchActive && (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t))) return 'url(#arrow-search)'
        if (d.indirect) return 'url(#arrow-indirect)'
        return 'url(#arrow-default)'
      })

    const linkLabelSelection = linkLabelGroup
      .selectAll<SVGTextElement, SimLink>('text')
      .data(simLinks)
      .join('text')
      .text((d) => d.relation)
      .attr('text-anchor', 'middle')
      .attr('font-size', '9px')
      .attr('font-family', 'JetBrains Mono, monospace')
      .attr('fill', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        if (selectedRef && (s === selectedRef || t === selectedRef)) return '#93c5fd'
        return '#94a3b8'
      })
      .attr('opacity', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
        return isSel || mode === 'facts-skills' ? 0.9 : 0
      })
      .style('pointer-events', 'none')

    const nodeSelection = nodeGroup
      .selectAll<SVGGElement, SimNode>('g')
      .data(simNodes, (d) => d.ref)
      .join('g')
      .attr('class', 'cursor-pointer')
      .attr('opacity', (d) => {
        const isSel = d.ref === selectedRef
        const isHit = searchActive && matchedRefSet.has(d.ref)
        const isNeighbor = searchActive && !isHit && matchedClusterRefSet.has(d.ref)
        if (searchActive && matchedRefSet.size > 0 && !isSel && !isHit && !isNeighbor) return 0.25
        return 1
      })

    // Search-match dashed halo ring
    nodeSelection
      .filter((d) => searchActive && matchedRefSet.has(d.ref))
      .append('circle')
      .attr('r', (d) => (d.ref === selectedRef ? 18 : 15))
      .attr('fill', 'none')
      .attr('stroke', '#f59e0b')
      .attr('stroke-width', 2)
      .attr('stroke-dasharray', '3 2')

    // Distinct shape for Skills (rounded diamond/square) vs Facts & other nodes (circle)
    nodeSelection.each(function renderNodeShape(d) {
      const g = d3.select(this)
      const isSelected = d.ref === selectedRef
      const isHit = searchActive && matchedRefSet.has(d.ref)
      const color = kindColors[d.kind] ?? '#94a3b8'
      const strokeColor = isSelected ? '#ffffff' : isHit ? '#fde68a' : '#0b0f17'
      const strokeWidth = isSelected ? 2.5 : 1.6

      if (d.kind === 'skill') {
        const size = isSelected ? 20 : isHit ? 17 : 15
        g.append('rect')
          .attr('x', -size / 2)
          .attr('y', -size / 2)
          .attr('width', size)
          .attr('height', size)
          .attr('rx', 3.5)
          .attr('transform', 'rotate(45)')
          .attr('fill', color)
          .attr('stroke', strokeColor)
          .attr('stroke-width', strokeWidth)
      } else {
        const r = isSelected ? 11.5 : isHit ? 9.5 : d.kind === 'memory' ? 8.5 : 7.5
        g.append('circle')
          .attr('r', r)
          .attr('fill', color)
          .attr('stroke', strokeColor)
          .attr('stroke-width', strokeWidth)
      }
    })

    // Crisp node labels
    nodeSelection
      .append('text')
      .attr('y', 22)
      .attr('text-anchor', 'middle')
      .attr('font-size', '10px')
      .attr('font-family', 'JetBrains Mono, monospace')
      .attr('fill', (d) => {
        if (d.ref === selectedRef) return '#f8fafc'
        if (searchActive && matchedRefSet.has(d.ref)) return '#fde68a'
        return '#cbd5e1'
      })
      .text((d) => (d.label.length > 22 ? `${d.label.slice(0, 21)}…` : d.label))
      .style('pointer-events', 'none')

    // Hover tooltip + click selection
    nodeSelection
      .on('click', (event: MouseEvent, d: SimNode) => {
        event.stopPropagation()
        onSelectRef(d.ref)
      })
      .on('mouseenter', (event: MouseEvent, d: SimNode) => {
        const rect = containerRef.current?.getBoundingClientRect()
        if (rect) {
          setTooltip({
            x: Math.min(rect.width - 230, Math.max(12, event.clientX - rect.left + 12)),
            y: Math.min(rect.height - 96, Math.max(12, event.clientY - rect.top - 12)),
            node: d,
          })
        }
        linkLabelSelection.attr('opacity', (l) => {
          const s = getRef(l.source)
          const t = getRef(l.target)
          if (s === d.ref || t === d.ref) return 1
          return mode === 'facts-skills' ? 0.55 : 0
        })
      })
      .on('mousemove', (event: MouseEvent, d: SimNode) => {
        const rect = containerRef.current?.getBoundingClientRect()
        if (!rect) return
        setTooltip({
          x: Math.min(rect.width - 230, Math.max(12, event.clientX - rect.left + 12)),
          y: Math.min(rect.height - 96, Math.max(12, event.clientY - rect.top - 12)),
          node: d,
        })
      })
      .on('mouseleave', () => {
        setTooltip(null)
        linkLabelSelection.attr('opacity', (l) => {
          const s = getRef(l.source)
          const t = getRef(l.target)
          const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
          return isSel || mode === 'facts-skills' ? 0.9 : 0
        })
      })

    // D3 force simulation
    const simulation = d3
      .forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        d3
          .forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.ref)
          .distance((d) => (d.indirect ? 150 : 115)),
      )
      .force('charge', d3.forceManyBody<SimNode>().strength(mode === 'facts-skills' ? -320 : -240))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collision', d3.forceCollide<SimNode>().radius(34))

    if (mode === 'facts-skills') {
      // Gentle bipartite horizontal gravity: Facts (memory) left, Skills right
      simulation.force(
        'x',
        d3
          .forceX<SimNode>((d) => (d.kind === 'memory' ? width * 0.3 : width * 0.7))
          .strength(0.16),
      )
      simulation.force('y', d3.forceY<SimNode>(height / 2).strength(0.08))
    } else {
      simulation.force('x', d3.forceX<SimNode>(width / 2).strength(0.06))
      simulation.force('y', d3.forceY<SimNode>(height / 2).strength(0.06))
    }

    // Drag behavior
    const dragBehavior = d3
      .drag<SVGGElement, SimNode>()
      .on('start', (event: d3.D3DragEvent<SVGGElement, SimNode, SimNode>, d: SimNode) => {
        if (!event.active) simulation.alphaTarget(0.25).restart()
        d.fx = d.x
        d.fy = d.y
      })
      .on('drag', (event: d3.D3DragEvent<SVGGElement, SimNode, SimNode>, d: SimNode) => {
        d.fx = event.x
        d.fy = event.y
      })
      .on('end', (event: d3.D3DragEvent<SVGGElement, SimNode, SimNode>, d: SimNode) => {
        if (!event.active) simulation.alphaTarget(0)
        d.fx = null
        d.fy = null
      })
    nodeSelection.call(dragBehavior)

    simulation.on('tick', () => {
      linkSelection
        .attr('x1', (d) => (d.source as SimNode).x ?? 0)
        .attr('y1', (d) => (d.source as SimNode).y ?? 0)
        .attr('x2', (d) => (d.target as SimNode).x ?? 0)
        .attr('y2', (d) => (d.target as SimNode).y ?? 0)

      linkLabelSelection
        .attr('x', (d) => (((d.source as SimNode).x ?? 0) + ((d.target as SimNode).x ?? 0)) / 2)
        .attr('y', (d) => (((d.source as SimNode).y ?? 0) + ((d.target as SimNode).y ?? 0)) / 2 - 5)

      nodeSelection.attr('transform', (d) => `translate(${d.x ?? 0},${d.y ?? 0})`)
    })

    return () => {
      simulation.stop()
    }
  }, [
    graphData,
    dimensions,
    mode,
    selectedRef,
    onSelectRef,
    matchedRefSet,
    matchedClusterRefSet,
    matchedEdgeIdSet,
    searchActive,
    kindColors,
  ])

  function handleZoom(factor: number) {
    if (!svgRef.current || !zoomRef.current) return
    d3.select(svgRef.current).transition().duration(180).call(zoomRef.current.scaleBy, factor)
  }

  function handleResetZoom() {
    if (!svgRef.current || !zoomRef.current) return
    d3.select(svgRef.current).transition().duration(200).call(zoomRef.current.transform, d3.zoomIdentity)
  }

  return (
    <div ref={containerRef} className="relative bg-slate-950 select-none">
      {/* Zoom & Reset Controls */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-slate-900/90 border border-slate-700/80 rounded-md p-1">
        <button
          type="button"
          onClick={() => handleZoom(1.25)}
          aria-label="Przybliż diagram"
          title="Przybliż"
          className="p-1 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleZoom(0.8)}
          aria-label="Oddal diagram"
          title="Oddal"
          className="p-1 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleResetZoom}
          aria-label="Zresetuj widok"
          title="Zresetuj widok"
          className="p-1 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {graphData.nodes.length === 0 ? (
        <div className="h-[420px] flex items-center justify-center text-xs text-slate-400 px-6 text-center">
          Brak węzłów do wyświetlenia w tym trybie. Dodaj notatki pamięci lub skille, aby zobaczyć połączenia.
        </div>
      ) : (
        <svg
          ref={svgRef}
          width={dimensions.width}
          height={dimensions.height}
          viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
          className="w-full h-[420px] block"
          role="img"
          aria-label="Interaktywny diagram połączeń D3.js między faktami a skillami"
        />
      )}

      {/* Hover Tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-20 max-w-[220px] px-2.5 py-2 rounded-md bg-slate-900/95 border border-slate-700 text-[11px] text-slate-100 shadow-lg"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          <p className="font-mono text-[10px] text-slate-400">
            {KIND_LABELS[tooltip.node.kind]} · {tooltip.node.degree} relacji
          </p>
          <p className="font-semibold font-mono text-slate-100 break-words mt-0.5">{tooltip.node.label}</p>
          {tooltip.node.subtitle && (
            <p className="text-slate-300 mt-0.5 line-clamp-2 break-words">{tooltip.node.subtitle}</p>
          )}
        </div>
      )}

      {/* Clean Legend Bar */}
      <div className="px-4 py-2 bg-slate-900/80 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full inline-block bg-emerald-500" />
            Fakt (pamięć)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rotate-45 rounded-[2px] inline-block bg-blue-500" />
            Skill
          </span>
          {mode === 'facts-skills' && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t border-dashed border-emerald-400 inline-block" />
              Połączenie pośrednie (2-hop)
            </span>
          )}
        </div>
        <span className="text-slate-500">
          Przeciągnij węzeł · Scroll = zoom · Klik = szczegóły
        </span>
      </div>
    </div>
  )
}
