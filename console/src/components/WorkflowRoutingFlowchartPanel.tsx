import { __t } from '../lib/i18n'
import {
  Activity,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  ExternalLink,
  GitBranch,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  FlowchartRoutingEdge,
  FlowchartRoutingNode,
  FlowchartRoutingNodeKind,
  FlowchartRoutingNodeStatus,
  NavSection,
  WorkflowDojoRoutingFlowchartReport,
} from '../types'

interface WorkflowRoutingFlowchartPanelProps {
  workflowId: string | null
  refreshSignal: number
  isWorkflowRunning: boolean
  onNavigate: (section: NavSection, entityId?: string) => void
}

function getNodeStatusClasses(status: FlowchartRoutingNodeStatus, isCurrentActiveHop: boolean) {
  // Node cards use a tinted surface plus the theme ink for text. The state is
  // carried by the border, badge and dot, so text never sits on its own colour.
  if (isCurrentActiveHop || status === 'active_routing') {
    return {
      rectFill: 'fill-accent/20',
      rectStroke: 'stroke-accent',
      badgeBg: 'fill-accent',
      badgeText: 'fill-on-accent',
      titleFill: 'fill-ink',
      subFill: 'fill-ink',
      statusFill: 'fill-ink',
      statusLabel: __t('aktywny-routing-6i2tpk'),
    }
  }
  if (status === 'completed') {
    return {
      rectFill: 'fill-ok/15',
      rectStroke: 'stroke-ok',
      badgeBg: 'fill-ok',
      badgeText: 'fill-on-accent',
      titleFill: 'fill-ink',
      subFill: 'fill-ink',
      statusFill: 'fill-ink',
      statusLabel: __t('przekazano-bdjjao'),
    }
  }
  if (status === 'failed') {
    return {
      rectFill: 'fill-danger/15',
      rectStroke: 'stroke-danger',
      badgeBg: 'fill-danger',
      badgeText: 'fill-on-accent',
      titleFill: 'fill-ink',
      subFill: 'fill-ink',
      statusFill: 'fill-ink',
      statusLabel: __t('blad-sciezki-c4qjs2'),
    }
  }
  if (status === 'queued') {
    return {
      rectFill: 'fill-raised',
      rectStroke: 'stroke-line-strong',
      badgeBg: 'fill-ink',
      badgeText: 'fill-surface',
      titleFill: 'fill-ink',
      subFill: 'fill-ink',
      statusFill: 'fill-ink',
      statusLabel: __t('w-kolejce-xbp6xf'),
    }
  }
  return {
    rectFill: 'fill-raised',
    rectStroke: 'stroke-line',
    badgeBg: 'fill-ink',
    badgeText: 'fill-surface',
    titleFill: 'fill-ink',
    subFill: 'fill-ink',
    statusFill: 'fill-ink',
    statusLabel: __t('oczekuje-h12qib'),
  }
}

function getKindBadgeLabel(kind: FlowchartRoutingNodeKind): string {
  switch (kind) {
    case 'intake_router':
      return 'INTAKE GATEWAY'
    case 'rag_retrieval':
      return 'RAG VECTOR INDEX'
    case 'mcp_tool_dispatch':
      return 'MCP TOOL DISPATCH'
    case 'dojo_agent_router':
      return 'DOJO AGENT ROUTER'
    case 'sub_agent_step':
      return __t('dojo-step-hop-yvtjgo')
    case 'verification_gate':
      return 'PEER & POLICY GATE'
    case 'synthesis_output':
      return 'FINAL SYNTHESIS'
  }
}

const LANE_TITLES: Array<{ laneIndex: 0 | 1 | 2; title: string; subtitle: string }> = [
  {
    laneIndex: 0,
    title: __t('tor-1-kontrola-pipeline-u-wkv34e'),
    subtitle: __t('intake-gateway-parametry-wejsciowe-zwrot-9k439u'),
  },
  {
    laneIndex: 1,
    title: __t('tor-2-routing-agentow-dojo-wcis8i'),
    subtitle: __t('decyzje-routera-dojo-kroki-pod-k97i85'),
  },
  {
    laneIndex: 2,
    title: __t('tor-3-kontekst-rag-bramka-tvmsjd'),
    subtitle: __t('wyszukiwanie-semantyczne-audyt-polityk-peer-sqg3df'),
  },
]

export function WorkflowRoutingFlowchartPanel({
  workflowId,
  refreshSignal,
  isWorkflowRunning,
  onNavigate,
}: WorkflowRoutingFlowchartPanelProps) {
  const [report, setReport] = useState<WorkflowDojoRoutingFlowchartReport | null>(null)
  const [selectedDojoRunId, setSelectedDojoRunId] = useState<string>('')
  const [inspectedNodeId, setInspectedNodeId] = useState<string | null>(null)
  const [autoPlayActive, setAutoPlayActive] = useState(false)
  const [stepIntervalMs, setStepIntervalMs] = useState<number>(1300)
  const [loading, setLoading] = useState(false)
  const [stepping, setStepping] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadFlowchart = useCallback(
    async (overrideDojoRunId?: string) => {
      try {
        setLoading(true)
        const query = new URLSearchParams()
        if (workflowId) query.set('workflowId', workflowId)
        const runParam = overrideDojoRunId !== undefined ? overrideDojoRunId : selectedDojoRunId
        if (runParam) query.set('dojoRunId', runParam)
        const res = await apiRequest<{ flowchart: WorkflowDojoRoutingFlowchartReport }>(
          `/api/workflows/routing-flowchart?${query.toString()}`,
        )
        setReport(res.flowchart)
        setError(null)
      } catch (err) {
        setError(
          err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-grafu-qqw49t'),
        )
      } finally {
        setLoading(false)
      }
    },
    [workflowId, selectedDojoRunId],
  )

  useEffect(() => {
    void loadFlowchart()
  }, [loadFlowchart, refreshSignal, isWorkflowRunning])

  const triggerStepAction = useCallback(
    async (
      action: 'start_live_dojo_trace' | 'advance_step' | 'jump_to_step' | 'reset_trace',
      targetHopIndex?: number,
    ) => {
      if (!report && !workflowId) return
      setStepping(true)
      try {
        const res = await apiRequest<{ flowchart: WorkflowDojoRoutingFlowchartReport }>(
          '/api/workflows/routing-flowchart/step-trace',
          {
            method: 'POST',
            body: {
              action,
              workflowId: workflowId ?? report?.workflowId,
              dojoRunId: selectedDojoRunId || report?.dojoRunId || undefined,
              targetHopIndex,
            },
          },
        )
        setReport(res.flowchart)
        if (action === 'start_live_dojo_trace' && res.flowchart.dojoRunId) {
          setSelectedDojoRunId(res.flowchart.dojoRunId)
        }
        if (res.flowchart.currentActiveNodeId) {
          setInspectedNodeId(res.flowchart.currentActiveNodeId)
        }
        if (
          action === 'advance_step' &&
          res.flowchart.activeHopIndex >= res.flowchart.totalHopsCount &&
          autoPlayActive
        ) {
          setAutoPlayActive(false)
        }
        setError(null)
      } catch (err) {
        setAutoPlayActive(false)
        setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wykonac-kroku-jh6o7m'))
      } finally {
        setStepping(false)
      }
    },
    [report, workflowId, selectedDojoRunId, autoPlayActive],
  )

  // Real-time auto-play step timer or live polling during active Dojo / Workflow execution
  useEffect(() => {
    if (autoPlayActive) {
      const timer = window.setInterval(() => {
        void triggerStepAction('advance_step')
      }, stepIntervalMs)
      return () => window.clearInterval(timer)
    }
    if (isWorkflowRunning || report?.dojoRunStatus === 'running') {
      const pollTimer = window.setInterval(() => {
        void loadFlowchart()
      }, 950)
      return () => window.clearInterval(pollTimer)
    }
    return undefined
  }, [autoPlayActive, stepIntervalMs, isWorkflowRunning, report?.dojoRunStatus, triggerStepAction, loadFlowchart])

  if (!report) {
    return (
      <section className="bg-surface border border-line rounded-lg p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-muted-ink">
            <RefreshCw className="w-4 h-4 animate-spin text-accent" />
            <span>{__t('inicjalizacja-interaktywnego-grafu-przeplywu-rou-1d8rcd')}</span>
          </div>
        </div>
      </section>
    )
  }

  const nodes = report.nodes
  const edges = report.edges

  // Compute SVG layout coordinates from columnIndex and laneIndex
  const NODE_WIDTH = 224
  const NODE_HEIGHT = 104
  const COL_STEP_X = 278
  const LEFT_PAD_X = 36
  const LANE_TOP_Y: Record<0 | 1 | 2, number> = {
    0: 46,
    1: 186,
    2: 326,
  }

  const maxColumnIndex = nodes.reduce((max, n) => Math.max(max, n.columnIndex), 1)
  const svgWidth = Math.max(960, LEFT_PAD_X * 2 + (maxColumnIndex + 1) * COL_STEP_X)
  const svgHeight = 456

  const nodeCoords = new Map<
    string,
    { x: number; y: number; cx: number; cy: number; rightX: number; leftX: number; node: FlowchartRoutingNode }
  >()
  for (const node of nodes) {
    const x = LEFT_PAD_X + node.columnIndex * COL_STEP_X
    const y = LANE_TOP_Y[node.laneIndex] ?? LANE_TOP_Y[1]
    nodeCoords.set(node.nodeId, {
      x,
      y,
      cx: x + NODE_WIDTH / 2,
      cy: y + NODE_HEIGHT / 2,
      leftX: x,
      rightX: x + NODE_WIDTH,
      node,
    })
  }

  function buildEdgeBezierPath(edge: FlowchartRoutingEdge): string {
    const from = nodeCoords.get(edge.fromNodeId)
    const to = nodeCoords.get(edge.toNodeId)
    if (!from || !to) return 'M 0 0 L 0 0'
    const startX = from.rightX
    const startY = from.cy
    const endX = to.leftX
    const endY = to.cy
    const deltaX = Math.max(48, (endX - startX) * 0.5)
    return `M ${startX} ${startY} C ${startX + deltaX} ${startY}, ${endX - deltaX} ${endY}, ${endX} ${endY}`
  }

  const activeNode =
    nodes.find((n) => n.nodeId === (inspectedNodeId ?? report.currentActiveNodeId)) ??
    nodes.find((n) => n.isCurrentActiveHop) ??
    nodes[0] ??
    null

  const activeIncomingEdge = activeNode
    ? edges.find((e) => e.toNodeId === activeNode.nodeId) ?? null
    : null
  const activeOutgoingEdge = activeNode
    ? edges.find((e) => e.fromNodeId === activeNode.nodeId) ?? null
    : null

  const isLiveRunning = isWorkflowRunning || report.dojoRunStatus === 'running' || autoPlayActive

  return (
    <section
      aria-label={__t('interaktywna-animacja-routingu-agentow-dojo-kx2rwm')}
      className="bg-surface border border-line rounded-lg overflow-hidden shadow-xs"
    >
      {/* Top Header & Live Dojo Controls */}
      <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-4 bg-raised/70">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-mono font-semibold bg-accent/15 text-ink border border-accent/30">
              <GitBranch className="w-3.5 h-3.5" />
              LIVE AGENT ROUTING FLOWCHART
            </span>
            <h2 className="text-sm font-semibold text-ink">
              {__t('interaktywna-animacja-sciezek-routingu-agentow-qwkcel')}{report.workflowName})
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-mono ${
                isLiveRunning
                  ? 'bg-ok/15 text-ink border border-ok/40'
                  : 'bg-raised/80 text-ink'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isLiveRunning ? 'bg-ok animate-ping' : 'bg-accent'
                }`}
              />
              {isLiveRunning
                ? __t('routing-na-zywo-active-pulse-y43gl6')
                : __t('krok-0-1-ipgp7q', { 0: report.activeHopIndex, 1: report.totalHopsCount })}
            </span>
          </div>
          <p className="text-xs text-muted-ink">
            {__t('wizualizacja-krok-po-kroku-aktywnych-6xziyd')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={stepping}
            onClick={() => {
              setAutoPlayActive(true)
              void triggerStepAction('start_live_dojo_trace')
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            {__t('uruchom-zywy-przebieg-dojo-z-j101op')}{' '}</button>

          <button
            type="button"
            onClick={() => setAutoPlayActive((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
              autoPlayActive
                ? 'bg-warn/15 border-warn/50 text-ink'
                : 'border-line hover:bg-raised text-ink'
            }`}
          >
            {autoPlayActive ? (
              <>
                <Pause className="w-3.5 h-3.5" /> {__t('wstrzymaj-auto-krok-30tsdt')}{' '}</>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" /> {__t('odtworz-krok-po-kroku-g4sdqy')}{' '}</>
            )}
          </button>

          <div className="inline-flex items-center rounded-md border border-line bg-surface overflow-hidden">
            <button
              type="button"
              disabled={stepping || report.activeHopIndex <= 1}
              onClick={() => {
                setAutoPlayActive(false)
                void triggerStepAction('jump_to_step', Math.max(1, report.activeHopIndex - 1))
              }}
              title={__t('poprzedni-wezel-routingu-14yesm')}
              className="px-2.5 py-1.5 text-xs hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2.5 py-1 text-xs font-mono tabular-nums border-x border-line">
              {__t('hop-pw046g')}{' '}{report.activeHopIndex}/{report.totalHopsCount}
            </span>
            <button
              type="button"
              disabled={stepping}
              onClick={() => {
                setAutoPlayActive(false)
                void triggerStepAction('advance_step')
              }}
              title={__t('nastepny-wezel-routingu-0s0kmn')}
              className="px-2.5 py-1.5 text-xs hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={stepping}
            onClick={() => {
              setAutoPlayActive(false)
              void triggerStepAction('reset_trace')
            }}
            title={__t('resetuj-kursor-sciezki-do-kroku-4wef5q')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> {__t('reset-2zps2o')}{' '}</button>
        </div>
      </div>

      {/* Telemetry & Linked Dojo Execution Selector Bar */}
      <div className="px-5 py-2.5 border-b border-line bg-surface flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="dojo-routing-run-select" className="text-xs font-medium text-muted-ink">
              {__t('powiazany-przebieg-dojo-qyi9d3')}</label>
            <select aria-label={__t('interaktywna-animacja-routingu-agentow-dojo-kx2rwm')}
              id="dojo-routing-run-select"
              value={selectedDojoRunId || report.dojoRunId || ''}
              onChange={(e) => {
                const val = e.target.value
                setSelectedDojoRunId(val)
                void loadFlowchart(val)
              }}
              className="px-2.5 py-1 text-xs font-mono rounded bg-raised border border-line text-ink"
            >
              {report.availableDojoRuns.length === 0 ? (
                <option value="">{__t('brak-przebiegow-dojo-kliknij-uruchom-hvy9nt')}</option>
              ) : (
                report.availableDojoRuns.map((run) => (
                  <option key={run.runId} value={run.runId}>
                    {run.runId} · {run.title.slice(0, 38)} [{run.status.toUpperCase()}] ({run.stepsCount} {__t('krokow-2r2m9j')}{' '}</option>
                ))
              )}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="dojo-routing-speed-select" className="text-xs font-medium text-muted-ink">
              {__t('tempo-animacji-comugy')}</label>
            <select aria-label={__t('tempo-animacji-comugy')}
              id="dojo-routing-speed-select"
              value={stepIntervalMs}
              onChange={(e) => setStepIntervalMs(Number(e.target.value))}
              className="px-2 py-1 text-xs font-mono rounded bg-raised border border-line text-ink"
            >
              <option value={800}>{__t('szybkie-0-8s-hop-r1ql92')}</option>
              <option value={1300}>{__t('standardowe-1-3s-hop-rj7l3l')}</option>
              <option value={2200}>{__t('analiza-2-2s-hop-5qd1vt')}</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
          <span className="inline-flex items-center gap-1 text-ink">
            <Activity className="w-3.5 h-3.5 text-accent" />
            {__t('aktywna-sciezka-r3ym68')}{' '}
            <strong className="text-accent">
              {report.activeRoutingPathIds.length} / {report.totalHopsCount} {__t('wezlow-iuvnvz')}{' '}</strong>
          </span>
          <span className="inline-flex items-center gap-1 text-ink">
            <Clock className="w-3.5 h-3.5 text-ok" />
            {__t('skumulowana-latencja-y1a2ek')}{' '}
            <strong className="tabular-nums">{report.totalRouteLatencyMs} ms</strong>
          </span>
          <span className="inline-flex items-center gap-1 text-ink">
            <Cpu className="w-3.5 h-3.5 text-accent" />
            {__t('tokeny-na-sciezce-cd0op8')}{' '}
            <strong className="tabular-nums">{report.totalRouteTokens} tok</strong>
          </span>
          {report.dojoRunId && (
            <button
              type="button"
              onClick={() => onNavigate('dojo', report.dojoRunId ?? undefined)}
              className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
            >
              {__t('otworz-w-dojo-2mo0mp')}{report.dojoRunId}) <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-5 mt-3 p-3 rounded-md bg-danger-soft border border-danger-soft text-xs text-ink"
        >
          {error}
        </div>
      )}

      {/* Interactive Multi-Lane SVG Flowchart Canvas */}
      <div className="p-4 bg-[var(--bg-deep)] overflow-hidden border-b border-line-strong">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full max-w-full h-auto select-none"
          role="group"
          tabIndex={0}
          aria-label={__t('graf-przeplywu-routingu-dla-workflow-mntxrm', { 0: report.workflowName })}
        >
          <defs>
            <marker
              id="arrow-pending"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-ink" />
            </marker>
            <marker
              id="arrow-traversed"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-ok" />
            </marker>
            <marker
              id="arrow-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-accent" />
            </marker>
          </defs>

          {/* Horizontal Swimlane Backgrounds */}
          {LANE_TITLES.map((lane) => {
            const topY = LANE_TOP_Y[lane.laneIndex] - 26
            return (
              <g key={lane.laneIndex}>
                <rect
                  x={12}
                  y={topY}
                  width={svgWidth - 24}
                  height={132}
                  rx={8}
                  className="fill-surface/70 stroke-line"
                  strokeWidth={1}
                />
                <text x={24} y={topY + 16} className="fill-muted-ink text-micro font-mono font-semibold">
                  {lane.title.toUpperCase()} — {lane.subtitle}
                </text>
              </g>
            )
          })}

          {/* Directed Routing Edges with Animated Packet Pulses */}
          {edges.map((edge) => {
            const pathD = buildEdgeBezierPath(edge)
            const from = nodeCoords.get(edge.fromNodeId)
            const to = nodeCoords.get(edge.toNodeId)
            const midX = from && to ? (from.rightX + to.leftX) / 2 : 0
            const midY = from && to ? (from.cy + to.cy) / 2 - 8 : 0

            const isEdgeActive = edge.status === 'active_pulse' || edge.isAnimatedPulse
            const isEdgeTraversed = edge.status === 'traversed'

            const strokeClass = isEdgeActive
              ? 'stroke-accent'
              : isEdgeTraversed
                ? 'stroke-ok/90'
                : 'stroke-ink'

            const markerUrl = isEdgeActive
              ? 'url(#arrow-active)'
              : isEdgeTraversed
                ? 'url(#arrow-traversed)'
                : 'url(#arrow-pending)'

            return (
              <g key={edge.edgeId}>
                {/* Base glow path for active/traversed routing edges */}
                {(isEdgeActive || isEdgeTraversed) && (
                  <path
                    d={pathD}
                    fill="none"
                    className={isEdgeActive ? 'stroke-accent/30' : 'stroke-ok/20'}
                    strokeWidth={isEdgeActive ? 9 : 6}
                    strokeLinecap="round"
                  />
                )}

                {/* Main directed path */}
                <path
                  d={pathD}
                  fill="none"
                  className={strokeClass}
                  strokeWidth={isEdgeActive ? 3 : isEdgeTraversed ? 2.4 : 1.6}
                  strokeDasharray={edge.status === 'pending' ? '6 5' : undefined}
                  markerEnd={markerUrl}
                />

                {/* Real-time animated packet pulse along active or traversed routing path */}
                {(isEdgeActive || isEdgeTraversed) && (
                  <circle
                    r={isEdgeActive ? 5 : 3.5}
                    className={isEdgeActive ? 'fill-accent stroke-accent' : 'fill-ok'}
                    strokeWidth={1.5}
                  >
                    <animateMotion
                      path={pathD}
                      dur={isEdgeActive ? '1.15s' : '2.2s'}
                      repeatCount="indefinite"
                    />
                  </circle>
                )}

                {/* Secondary trailing packet for active pulse edge */}
                {isEdgeActive && (
                  <circle r={3.5} className="fill-accent">
                    <animateMotion path={pathD} dur="1.15s" begin="0.55s" repeatCount="indefinite" />
                  </circle>
                )}

                {/* Route label badge */}
                {from && to && (
                  <g transform={`translate(${midX}, ${midY})`}>
                    <rect
                      x={-58}
                      y={-11}
                      width={116}
                      height={18}
                      rx={4}
                      className={
                        isEdgeActive
                          ? 'fill-accent stroke-accent'
                          : isEdgeTraversed
                            ? 'fill-ok stroke-ok/70'
                            : 'fill-surface stroke-line'
                      }
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={1}
                      textAnchor="middle"
                      className={`text-micro font-mono ${
                        isEdgeActive
                          ? 'fill-on-accent font-semibold'
                          : isEdgeTraversed
                            ? 'fill-on-accent'
                            : 'fill-muted-ink'
                      }`}
                    >
                      {edge.routeLabel.slice(0, 20)}
                    </text>
                  </g>
                )}
              </g>
            )
          })}

          {/* Flowchart Routing Nodes */}
          {nodes.map((node) => {
            const coords = nodeCoords.get(node.nodeId)
            if (!coords) return null
            const style = getNodeStatusClasses(node.status, node.isCurrentActiveHop)
            const isSelected = activeNode?.nodeId === node.nodeId

            return (
              <g
                key={node.nodeId}
                transform={`translate(${coords.x}, ${coords.y})`}
                onClick={() => {
                  setInspectedNodeId(node.nodeId)
                  void triggerStepAction('jump_to_step', node.stepNumber)
                }}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setInspectedNodeId(node.nodeId)
                    void triggerStepAction('jump_to_step', node.stepNumber)
                  }
                }}
              >
                {/* Pulsing outer ring when active hop */}
                {node.isCurrentActiveHop && (
                  <rect
                    x={-5}
                    y={-5}
                    width={NODE_WIDTH + 10}
                    height={NODE_HEIGHT + 10}
                    rx={12}
                    fill="none"
                    className="stroke-accent/70"
                    strokeWidth={2}
                    strokeDasharray="8 4"
                  />
                )}

                {/* Node Card Body */}
                <rect
                  x={0}
                  y={0}
                  width={NODE_WIDTH}
                  height={NODE_HEIGHT}
                  rx={9}
                  className={`${style.rectFill} ${style.rectStroke}`}
                  strokeWidth={node.isCurrentActiveHop || isSelected ? 2.4 : 1.4}
                />

                {/* Top Header Strip inside Node */}
                <rect
                  x={10}
                  y={9}
                  width={26}
                  height={18}
                  rx={4}
                  className={style.badgeBg}
                />
                <text
                  x={23}
                  y={21}
                  textAnchor="middle"
                  className={`${style.badgeText} text-micro font-mono font-bold`}
                >
                  #{node.stepNumber}
                </text>

                <text x={42} y={21} className="fill-ink text-micro font-mono font-semibold">
                  {getKindBadgeLabel(node.nodeKind)}
                </text>

                {/* Active pulse dot in top-right corner */}
                <circle
                  cx={NODE_WIDTH - 14}
                  cy={18}
                  r={4.5}
                  className={
                    node.isCurrentActiveHop
                      ? 'fill-accent'
                      : node.status === 'completed'
                        ? 'fill-ok'
                        : node.status === 'failed'
                          ? 'fill-danger'
                          : 'fill-ink'
                  }
                />

                {/* Main Node Title */}
                <text x={12} y={43} className={`${style.titleFill} text-xs font-semibold`}>
                  {node.label.length > 27 ? `${node.label.slice(0, 26)}…` : node.label}
                </text>

                {/* SubLabel / Tool or Skill */}
                <text x={12} y={59} className={`${style.subFill} text-micro font-mono`}>
                  {(node.toolOrSkillName ?? node.subLabel).slice(0, 30)}
                </text>

                {/* Divider line */}
                <line
                  x1={10}
                  y1={69}
                  x2={NODE_WIDTH - 10}
                  y2={69}
                  className="stroke-ink/80"
                  strokeWidth={1}
                />

                {/* Bottom Metadata Row: Status + Latency + Tokens */}
                <text x={12} y={84} className={`${style.statusFill} text-micro font-mono font-semibold`}>
                  {style.statusLabel}
                </text>
                <text
                  x={NODE_WIDTH - 12}
                  y={84}
                  textAnchor="end"
                  className="fill-ink text-micro font-mono tabular-nums"
                >
                  {node.durationMs}ms · {node.tokensUsed}tok
                </text>

                {/* Role footer */}
                <text x={12} y={97} className="fill-ink text-micro font-mono">
                  {__t('rola-yw70z1')}{' '}{node.agentRole.slice(0, 26)}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      {/* Step-by-Step Hop Timeline Strip */}
      <div className="px-5 py-3 bg-raised border-b border-line">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
            {__t('os-czasu-przeskokow-routingu-kliknij-1hngn9')}</span>
          <span className="text-xs font-mono text-muted-ink">
            {__t('aktualizacja-vasxxp')}{' '}{formatTimestamp(report.generatedAt)} {loading ? __t('odswiezanie-xl9jtg') : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {nodes.map((node, idx) => {
            const isActive = node.isCurrentActiveHop
            const isCompleted = node.status === 'completed'
            return (
              <div key={node.nodeId} className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAutoPlayActive(false)
                    setInspectedNodeId(node.nodeId)
                    void triggerStepAction('jump_to_step', node.stepNumber)
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono transition-colors cursor-pointer border ${
                    isActive
                      ? 'bg-accent text-on-accent border-accent font-semibold shadow-xs'
                      : isCompleted
                        ? 'bg-ok/15 text-ink border-ok/40 hover:bg-ok/25'
                        : 'bg-surface text-ink border-line hover:bg-raised'
                  }`}
                >
                  <span className="tabular-nums">#{node.stepNumber}</span>
                  <span className="truncate max-w-[150px]">{node.label}</span>
                  {isCompleted && !isActive && <CheckCircle2 className="w-3 h-3 text-ok shrink-0" />}
                </button>
                {idx < nodes.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-muted-ink shrink-0" />}
              </div>
            )
          })}
        </div>
      </div>

      {/* Active Hop Decision & Payload Inspector */}
      {activeNode && (
        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 bg-surface">
          <div className="lg:col-span-5 space-y-2.5 border-b lg:border-b-0 lg:border-r border-line pb-4 lg:pb-0 lg:pr-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                <Bot className="w-4 h-4" />
                {__t('inspektor-wezla-routingu-xpudtn')}{activeNode.stepNumber}
              </span>
              <span className="px-2 py-0.5 text-xs font-mono rounded bg-raised text-ink">
                {getKindBadgeLabel(activeNode.nodeKind)}
              </span>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-ink">{activeNode.label}</h3>
              <p className="text-xs text-muted-ink mt-0.5">
                {__t('rola-agenta-va6en3')}{' '}<span className="font-mono text-ink">{activeNode.agentRole}</span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <div className="p-2.5 rounded bg-raised border border-line">
                <span className="block text-micro uppercase text-muted-ink">{__t('narzedzie-skill-mcp-v378t3')}</span>
                <span className="font-mono font-semibold text-ink inline-flex items-center gap-1 mt-0.5">
                  <Wrench className="w-3 h-3 text-accent" />
                  {activeNode.toolOrSkillName ?? 'router_internal'}
                </span>
              </div>
              <div className="p-2.5 rounded bg-raised border border-line">
                <span className="block text-micro uppercase text-muted-ink">{__t('koszt-i-latencja-wezla-cq1t3u')}</span>
                <span className="font-mono font-semibold text-ink inline-flex items-center gap-1 mt-0.5 tabular-nums">
                  <Sparkles className="w-3 h-3 text-ok" />
                  {activeNode.durationMs} ms · {activeNode.tokensUsed} tok
                </span>
              </div>
            </div>

            <div className="space-y-1 text-xs pt-1">
              {activeIncomingEdge && (
                <div className="flex items-center justify-between text-xs font-mono text-ink">
                  <span>{__t('wejscie-z-krawedzi-2ppaie')}</span>
                  <span className="text-accent">
                    {activeIncomingEdge.fromNodeId} → [{activeIncomingEdge.routeLabel}]
                  </span>
                </div>
              )}
              {activeOutgoingEdge && (
                <div className="flex items-center justify-between text-xs font-mono text-ink">
                  <span>{__t('przekierowanie-dalej-do-9oneo9')}</span>
                  <span className="text-ok">
                    [{activeOutgoingEdge.routeLabel}] → {activeOutgoingEdge.toNodeId}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-md bg-raised border border-line flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-ink">
                    {__t('kontekst-wejsciowy-routingu-input-payload-bkghwa')}</span>
                  <span className="text-micro font-mono text-muted-ink">JSON / Prompt</span>
                </div>
                <pre tabIndex={0} className="text-xs font-mono text-ink whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
                  {activeNode.inputPayloadExcerpt}
                </pre>
              </div>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-ink">
                    {__t('wynik-decyzji-zwrot-wezla-output-kgop9d')}</span>
                  <span className="text-micro font-mono text-ok">{__t('verified-hop-lxj77e')}</span>
                </div>
                <pre tabIndex={0} className="text-xs font-mono text-ink whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
                  {activeNode.outputPayloadExcerpt}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
