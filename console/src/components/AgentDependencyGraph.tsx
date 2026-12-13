import { __t } from '../lib/i18n'
import * as d3 from 'd3'
import { AlertOctagon, AlertTriangle, CheckCircle2, GitBranch, Link2, ShieldAlert, Unlink } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import type {
  AgentWorkstream,
  DependencyBottleneckInfo,
  DependencyCircularChain,
  OrchestrationProjectView,
  WorkstreamResourceUsage,
} from '../types'

interface AgentDependencyGraphProps {
  project: OrchestrationProjectView
  resourceUsageByWsId: Record<string, WorkstreamResourceUsage>
  busyKey: string | null
  onToggleDependency: (targetWorkstream: AgentWorkstream, upstreamWorkstreamId: string, enable: boolean) => Promise<void>
  onBreakCycleEdge: (fromWorkstreamId: string, toWorkstreamId: string) => Promise<void>
  onOpenWorkstreamEdit: (ws: AgentWorkstream) => void
}

interface PositionedNode {
  ws: AgentWorkstream
  x: number
  y: number
  wave: number
  isBottleneck: boolean
  inCycle: boolean
  inCriticalPath: boolean
  tokensUsed: number
  memoryBytes: number
}

const NODE_W = 204
const NODE_H = 88

export function AgentDependencyGraph({
  project,
  resourceUsageByWsId,
  busyKey,
  onToggleDependency,
  onBreakCycleEdge,
  onOpenWorkstreamEdit,
}: AgentDependencyGraphProps) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [selectedWsId, setSelectedWsId] = useState<string>(project.workstreams[0]?.id ?? '')
  const [addUpstreamId, setAddUpstreamId] = useState<string>('')

  const analysis = project.dependencyAnalysis

  useEffect(() => {
    if (!project.workstreams.some((w) => w.id === selectedWsId)) {
      setSelectedWsId(project.workstreams[0]?.id ?? '')
    }
  }, [project.workstreams, selectedWsId])

  const layout = useMemo(() => {
    const waveBuckets = new Map<number, AgentWorkstream[]>()
    for (const ws of project.workstreams) {
      const m = analysis.nodeMetrics[ws.id]
      const w = m?.waveIndex ?? 0
      const list = waveBuckets.get(w) ?? []
      list.push(ws)
      waveBuckets.set(w, list)
    }

    const sortedWaves = Array.from(waveBuckets.keys()).sort((a, b) => a - b)
    const maxRows = sortedWaves.reduce((acc, w) => Math.max(acc, waveBuckets.get(w)?.length ?? 0), 1)
    const colGap = 276
    const rowGap = 122
    const padX = 36
    const padY = 44

    const width = Math.max(760, padX * 2 + Math.max(1, sortedWaves.length - 1) * colGap + NODE_W)
    const height = Math.max(330, padY * 2 + (maxRows - 1) * rowGap + NODE_H)

    const criticalSet = new Set(analysis.criticalPathIds)
    const nodes: PositionedNode[] = []
    const nodeById = new Map<string, PositionedNode>()

    sortedWaves.forEach((wave, colIdx) => {
      const bucket = waveBuckets.get(wave) ?? []
      const colHeight = (bucket.length - 1) * rowGap + NODE_H
      const startY = (height - colHeight) / 2
      bucket.forEach((ws, rowIdx) => {
        const m = analysis.nodeMetrics[ws.id]
        const res = resourceUsageByWsId[ws.id]
        const pn: PositionedNode = {
          ws,
          x: padX + colIdx * colGap,
          y: startY + rowIdx * rowGap,
          wave,
          isBottleneck: Boolean(m?.isBottleneck),
          inCycle: Boolean(m?.inCycle),
          inCriticalPath: criticalSet.has(ws.id),
          tokensUsed: res?.tokensUsed ?? 0,
          memoryBytes: res?.memoryBytes ?? 0,
        }
        nodes.push(pn)
        nodeById.set(ws.id, pn)
      })
    })

    return { width, height, nodes, nodeById }
  }, [analysis, project.workstreams, resourceUsageByWsId])

  useEffect(() => {
    const svgEl = svgRef.current
    if (!svgEl) return

    const svg = d3.select(svgEl)
    svg.selectAll('*').remove()

    const { width, height, nodes, nodeById } = layout
    svg.attr('viewBox', `0 0 ${width} ${height}`)

    const defs = svg.append('defs')
    const markers: Array<{ id: string; color: string }> = [
      { id: 'dep-arrow-normal', color: 'var(--muted)' },
      { id: 'dep-arrow-contract', color: 'var(--chart-1)' },
      { id: 'dep-arrow-bottleneck', color: 'var(--chart-4)' },
      { id: 'dep-arrow-cycle', color: 'var(--chart-5)' },
    ]
    for (const m of markers) {
      defs
        .append('marker')
        .attr('id', m.id)
        .attr('viewBox', '0 -5 10 10')
        .attr('refX', 9)
        .attr('refY', 0)
        .attr('markerWidth', 6.5)
        .attr('markerHeight', 6.5)
        .attr('orient', 'auto')
        .append('path')
        .attr('d', 'M0,-5L10,0L0,5')
        .style('fill', m.color)
    }

    const rootG = svg.append('g').attr('class', 'dep-zoom-layer')

    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.55, 1.85])
      .on('zoom', (event) => {
        rootG.attr('transform', event.transform.toString())
      })
    svg.call(zoomBehavior)

    // Render edges with orthogonal/curved Bezier splines
    const edgesG = rootG.append('g').attr('class', 'dep-edges')
    for (const edge of analysis.edges) {
      const from = nodeById.get(edge.fromWorkstreamId)
      const to = nodeById.get(edge.toWorkstreamId)
      if (!from || !to) continue

      const isBackward = from.x >= to.x
      const x1 = from.x + NODE_W
      const y1 = from.y + NODE_H / 2
      const x2 = to.x
      const y2 = to.y + NODE_H / 2

      let pathD: string
      let labelX: number
      let labelY: number

      if (!isBackward) {
        const dx = Math.max(48, (x2 - x1) * 0.5)
        pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
        labelX = (x1 + x2) / 2
        labelY = (y1 + y2) / 2 - 7
      } else {
        // Loop back cleanly above/below the nodes for backward / circular dependencies
        const arcOffset = Math.max(54, Math.abs(from.x - to.x) * 0.25 + 48)
        const topY = Math.min(from.y, to.y) - arcOffset
        const sx = from.x + NODE_W / 2
        const sy = from.y
        const tx = to.x + NODE_W / 2
        const ty = to.y
        pathD = `M ${sx} ${sy} C ${sx} ${topY}, ${tx} ${topY}, ${tx} ${ty}`
        labelX = (sx + tx) / 2
        labelY = topY + 14
      }

      const stroke = edge.inCycle
        ? 'var(--chart-5)'
        : edge.kind === 'active_blocker' || edge.isBottleneckEdge
          ? 'var(--chart-4)'
          : edge.kind === 'contract_flow'
            ? 'var(--chart-1)'
            : 'var(--muted)'

      const markerId = edge.inCycle
        ? 'url(#dep-arrow-cycle)'
        : edge.kind === 'active_blocker' || edge.isBottleneckEdge
          ? 'url(#dep-arrow-bottleneck)'
          : edge.kind === 'contract_flow'
            ? 'url(#dep-arrow-contract)'
            : 'url(#dep-arrow-normal)'

      edgesG
        .append('path')
        .attr('d', pathD)
        .style('fill', 'none')
        .style('stroke', stroke)
        .attr('stroke-width', edge.inCycle ? 2.4 : edge.isBottleneckEdge ? 2 : 1.5)
        .attr('stroke-dasharray', edge.inCycle ? '6,4' : edge.kind === 'contract_flow' ? '4,3' : '')
        .attr('marker-end', markerId)
        .attr('opacity', 0.92)

      edgesG
        .append('text')
        .attr('x', labelX)
        .attr('y', labelY)
        .attr('text-anchor', 'middle')
        .attr('font-size', '10px')
        .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
        .style('fill', stroke)
        .text(edge.inCycle ? __t('cykl-0-4uki5y', { 0: edge.label }) : edge.label)
    }

    // Render workstream nodes
    const nodesG = rootG.append('g').attr('class', 'dep-nodes')
    for (const node of nodes) {
      const isSelected = node.ws.id === selectedWsId
      const g = nodesG
        .append('g')
        .attr('transform', `translate(${node.x}, ${node.y})`)
        .attr('class', 'dep-node')
        .attr('data-ws-id', node.ws.id)
        .attr('tabindex', '0')
        .attr(__t('role-4fsdg9'), 'button')
        .attr('aria-label', __t('wezel-zaleznosci-0-1-blg820', { 0: node.ws.agentName, 1: node.ws.agentId }))
        .style('cursor', 'pointer')
        .on('click', () => setSelectedWsId(node.ws.id))
        .on('keydown', (event: KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setSelectedWsId(node.ws.id)
          }
        })

      const strokeColor = node.inCycle
        ? 'var(--chart-5)'
        : node.isBottleneck
          ? 'var(--chart-4)'
          : isSelected
            ? 'var(--chart-1)'
            : node.ws.isCollaborativeWorkflow
              ? 'var(--chart-1)'
              : 'var(--muted)'

      const fillColor = node.inCycle
        ? 'var(--surface-2)'
        : node.ws.governorAction === 'paused_by_governor'
          ? 'var(--surface)'
          : 'var(--surface)'

      if (isSelected || node.inCycle || node.isBottleneck) {
        g.append('rect')
          .attr('x', -4)
          .attr('y', -4)
          .attr('width', NODE_W + 8)
          .attr('height', NODE_H + 8)
          .attr('rx', 10)
          .style('fill', 'none')
          .style('stroke', strokeColor)
          .attr('stroke-width', isSelected ? 2 : 1.5)
          .attr('stroke-dasharray', node.inCycle ? '5,3' : '')
          .attr('opacity', 0.85)
      }

      g.append('rect')
        .attr('width', NODE_W)
        .attr('height', NODE_H)
        .attr('rx', 8)
        .style('fill', fillColor)
        .style('stroke', strokeColor)
        .attr('stroke-width', 1.5)

      // Top metadata line (status + flag — text, no hue-only)
      const flagText = node.inCycle
        ? __t('cykl-bhqyue')
        : node.isBottleneck
          ? __t('waskie-gardlo-61zhuw')
          : node.ws.governorAction === 'paused_by_governor'
            ? __t('pauza-gov-d65u3w')
            : node.ws.governorAction === 'throttled_low_priority'
              ? __t('priorytet-s1mfo6')
              : node.ws.isCollaborativeWorkflow
                ? 'COLLAB'
                : node.ws.priority.toUpperCase()

      const flagColor = node.inCycle
        ? 'var(--error)'
        : node.isBottleneck
          ? 'var(--warn)'
          : node.ws.isCollaborativeWorkflow
            ? 'var(--chart-1)'
            : 'var(--muted)'

      g.append('text')
        .attr('x', 10)
        .attr('y', 18)
        .attr('font-size', '10px')
        .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
        .style('fill', flagColor)
        .text(__t('fala-0-1-rxq3g3', { 0: node.wave + 1, 1: flagText }))

      g.append('text')
        .attr('x', NODE_W - 10)
        .attr('y', 18)
        .attr('text-anchor', 'end')
        .attr('font-size', '10px')
        .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
        .style('fill', node.ws.status === 'done' ? 'var(--success)' : node.ws.status === 'blocked' ? 'var(--error)' : 'var(--muted)')
        .text(node.ws.status)

      g.append('text')
        .attr('x', 10)
        .attr('y', 39)
        .attr('font-size', '12px')
        .attr('font-weight', '600')
        .style('fill', 'var(--text)')
        .text(node.ws.agentName.length > 23 ? `${node.ws.agentName.slice(0, 22)}…` : node.ws.agentName)

      g.append('text')
        .attr('x', 10)
        .attr('y', 55)
        .attr('font-size', '10.5px')
        .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
        .style('fill', 'var(--muted)')
        .text(`@${node.ws.agentId}`)

      const kb = (node.memoryBytes / 1024).toFixed(1)
      g.append('text')
        .attr('x', 10)
        .attr('y', 74)
        .attr('font-size', '10px')
        .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
        .style('fill', 'var(--muted)')
        .text(`Tok: ${node.tokensUsed.toLocaleString('pl-PL')} · Mem: ${kb} KB`)
    }
  }, [analysis.edges, layout, selectedWsId])

  const selectedWs = project.workstreams.find((w) => w.id === selectedWsId) ?? null
  const availableUpstreams = project.workstreams.filter(
    (w) => w.id !== selectedWs?.id && !(selectedWs?.dependsOnWorkstreams.includes(w.id) ?? false),
  )

  return (
    <div className="space-y-4">
      {/* Cycle & Bottleneck Alert Banners */}
      {analysis.hasCycles && (
        <div className="p-3.5 rounded-md border border-danger bg-danger-soft space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-danger">
            <AlertOctagon className="w-4 h-4 shrink-0" />
            <span>{__t('wykryto-99kbly')}{' '}{analysis.cycles.length} {__t('zaleznosc-cykliczna-grozi-zakleszczeniem-deadloc-h8d1qy')}</span>
          </div>
          <div className="space-y-1.5">
            {analysis.cycles.map((cycle: DependencyCircularChain, idx: number) => {
              const breakFrom = cycle.workstreamIds[cycle.workstreamIds.length - 2]
              const breakTo = cycle.workstreamIds[cycle.workstreamIds.length - 1]
              return (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-danger bg-surface/70 px-2.5 py-1.5 rounded border border-danger-soft"
                >
                  <span>{cycle.description}</span>
                  {breakFrom && breakTo && (
                    <button
                      type="button"
                      disabled={busyKey === `break-cycle:${breakFrom}:${breakTo}`}
                      onClick={() => void onBreakCycleEdge(breakFrom, breakTo)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-sans font-medium rounded bg-danger hover:bg-danger text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                    >
                      <Unlink className="w-3 h-3" />
                      {__t('przerwij-cykl-gw4r0p')}{' '}</button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {!analysis.hasCycles && analysis.bottlenecks.length === 0 && (
        <div className="p-3 rounded-md border border-ok-soft bg-ok-soft/50 flex items-center gap-2 text-xs text-ink">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{__t('graf-zaleznosci-jest-acykliczny-dag-nsxzko')}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* D3 Graph Canvas */}
        <div className="xl:col-span-8 border border-line rounded-lg bg-[var(--bg)] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-line-strong flex flex-wrap items-center justify-between gap-2 text-xs text-ink">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <GitBranch className="w-3.5 h-3.5 text-accent" />
              {__t('agent-dependency-graph-d3-dag-eiqrs6')}{' '}</span>
            <span className="font-mono text-muted-ink">
              {project.workstreams.length} {__t('wezlow-7aln6m')}{' '}{analysis.edges.length} {__t('krawedzi-i91utx')}{' '}{analysis.bottlenecks.length} {__t('waskich-gardel-v4sbp6')}{' '}</span>
          </div>
          {project.workstreams.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-ink">
              {__t('dodaj-co-najmniej-2-workstreamy-taloj8')}</div>
          ) : (
            <svg
              ref={svgRef}
              className="w-full h-[360px] select-none block"
              aria-label={__t('interaktywny-graf-zaleznosci-pomiedzy-agentami-uym2fd')}
            />
          )}
        </div>

        {/* Side Bottleneck & Dependency Editor Inspector */}
        <div className="xl:col-span-4 space-y-3">
          {/* Bottlenecks List */}
          <div className="p-3.5 rounded-lg border border-line bg-raised/70 space-y-2">
            <h4 className="text-xs font-semibold flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-warn" />
              {__t('wykryte-waskie-gardla-ohy27v')}{analysis.bottlenecks.length})
            </h4>
            {analysis.bottlenecks.length === 0 ? (
              <p className="text-xs text-muted-ink">
                {__t('brak-aktywnych-waskich-gardel-w-vj06da')}</p>
            ) : (
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {analysis.bottlenecks.map((bn: DependencyBottleneckInfo) => (
                  <button
                    key={`${bn.workstreamId}-${bn.kind}`}
                    type="button"
                    onClick={() => setSelectedWsId(bn.workstreamId)}
                    className={`w-full text-left p-2.5 rounded border text-xs space-y-1 cursor-pointer ${
                      bn.severity === 'high'
                        ? 'border-warn/60 bg-warn-soft/80 text-warn'
                        : 'border-line bg-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono">
                      <span className="font-semibold">@{bn.agentId}</span>
                      <span>{bn.severity === 'high' ? __t('krytyczne-vvdeyc') : __t('srednie-1hv80w')}</span>
                    </div>
                    <p className="leading-snug">{bn.reason}</p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Selected Workstream Dependency Controls */}
          {selectedWs && (
            <div className="p-3.5 rounded-lg border border-line bg-raised/70 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold truncate">{selectedWs.agentName}</h4>
                  <p className="text-xs font-mono text-muted-ink">
                    @{selectedWs.agentId} {__t('priorytet-wbqx80')}{' '}{selectedWs.priority}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenWorkstreamEdit(selectedWs)}
                  className="px-2 py-1 text-xs rounded border border-line hover:bg-raised cursor-pointer shrink-0"
                >
                  {__t('edytuj-3g3i3m')}</button>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-ink block">
                  {__t('wymaga-wczesniejszego-zakonczenia-upstream-cmgfey')}</span>
                {selectedWs.dependsOnWorkstreams.length === 0 ? (
                  <p className="text-xs text-muted-ink">{__t('brak-jawnych-zaleznosci-upstream-fala-mw5cbk')}</p>
                ) : (
                  <div className="space-y-1">
                    {selectedWs.dependsOnWorkstreams.map((depId) => {
                      const up = project.workstreams.find((w) => w.id === depId || w.agentId === depId)
                      return (
                        <div
                          key={depId}
                          className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-surface border border-line text-xs font-mono"
                        >
                          <span className="truncate">
                            ← {up ? `${up.agentName} (@${up.agentId})` : depId}
                          </span>
                          <button
                            type="button"
                            disabled={busyKey === `dep:${selectedWs.id}:${depId}`}
                            onClick={() => void onToggleDependency(selectedWs, depId, false)}
                            className="text-danger hover:underline cursor-pointer shrink-0"
                          >
                            {__t('usun-t27asg')}</button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {availableUpstreams.length > 0 && (
                <div className="flex items-center gap-1.5 pt-1">
                  <select
                    aria-label={__t('dodaj-zaleznosc-upstream-o6lp21')}
                    value={addUpstreamId}
                    onChange={(e) => setAddUpstreamId(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1 text-xs rounded bg-surface border border-line"
                  >
                    <option value="">{__t('wybierz-agenta-upstream-peqsqg')}</option>
                    {availableUpstreams.map((up) => (
                      <option key={up.id} value={up.id}>
                        {up.agentName} (@{up.agentId})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!addUpstreamId || busyKey === `dep:${selectedWs.id}:${addUpstreamId}`}
                    onClick={() => {
                      if (!addUpstreamId) return
                      const target = addUpstreamId
                      setAddUpstreamId('')
                      void onToggleDependency(selectedWs, target, true)
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer shrink-0"
                  >
                    <Link2 className="w-3 h-3" />
                    {__t('powiaz-u9jd0t')}{' '}</button>
                </div>
              )}

              {analysis.edges.some((e) => e.fromWorkstreamId === selectedWs.id && e.kind === 'active_blocker') && (
                <p className="text-xs text-warn flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  {__t('ten-agent-wstrzymuje-otwarta-prosbe-3skp4i')}{' '}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
