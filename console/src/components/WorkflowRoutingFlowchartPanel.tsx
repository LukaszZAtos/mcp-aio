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
  if (isCurrentActiveHop || status === 'active_routing') {
    return {
      rectFill: 'fill-blue-950/90',
      rectStroke: 'stroke-blue-400',
      badgeBg: 'fill-blue-600',
      badgeText: 'fill-white',
      titleFill: 'fill-blue-100',
      subFill: 'fill-blue-300',
      statusLabel: 'AKTYWNY ROUTING',
    }
  }
  if (status === 'completed') {
    return {
      rectFill: 'fill-emerald-950/85',
      rectStroke: 'stroke-emerald-500/80',
      badgeBg: 'fill-emerald-600',
      badgeText: 'fill-white',
      titleFill: 'fill-emerald-100',
      subFill: 'fill-emerald-300/90',
      statusLabel: 'PRZEKAZANO',
    }
  }
  if (status === 'failed') {
    return {
      rectFill: 'fill-red-950/85',
      rectStroke: 'stroke-red-500',
      badgeBg: 'fill-red-600',
      badgeText: 'fill-white',
      titleFill: 'fill-red-100',
      subFill: 'fill-red-300',
      statusLabel: 'BŁĄD ŚCIEŻKI',
    }
  }
  if (status === 'queued') {
    return {
      rectFill: 'fill-slate-900',
      rectStroke: 'stroke-slate-700',
      badgeBg: 'fill-slate-700',
      badgeText: 'fill-slate-200',
      titleFill: 'fill-slate-200',
      subFill: 'fill-slate-400',
      statusLabel: 'W KOLEJCE',
    }
  }
  return {
    rectFill: 'fill-slate-900/90',
    rectStroke: 'stroke-slate-700/80',
    badgeBg: 'fill-slate-800',
    badgeText: 'fill-slate-300',
    titleFill: 'fill-slate-300',
    subFill: 'fill-slate-400',
    statusLabel: 'OCZEKUJE',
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
      return 'DOJO STEP HOP'
    case 'verification_gate':
      return 'PEER & POLICY GATE'
    case 'synthesis_output':
      return 'FINAL SYNTHESIS'
  }
}

const LANE_TITLES: Array<{ laneIndex: 0 | 1 | 2; title: string; subtitle: string }> = [
  {
    laneIndex: 0,
    title: 'Tor 1 · Kontrola Pipeline-u & Synteza Końcowa',
    subtitle: 'Intake Gateway · Parametry Wejściowe · Zwrot Wyników',
  },
  {
    laneIndex: 1,
    title: 'Tor 2 · Routing Agentów Dojo & Wywołania Narzędzi MCP',
    subtitle: 'Decyzje Routera Dojo · Kroki Pod-Agentów · Wykonywanie Skilli',
  },
  {
    laneIndex: 2,
    title: 'Tor 3 · Kontekst RAG & Bramka Weryfikacji Bezpieczeństwa',
    subtitle: 'Wyszukiwanie Semantyczne · Audyt Polityk · Peer Review',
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
          err instanceof Error ? err.message : 'Nie udało się pobrać grafu przepływu routingu agentów Dojo.',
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
        setError(err instanceof Error ? err.message : 'Nie udało się wykonać kroku animacji routingu.')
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
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <RefreshCw className="w-4 h-4 animate-spin text-blue-500" />
            <span>Inicjalizacja interaktywnego grafu przepływu routingu agentów Dojo…</span>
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
      aria-label="Interaktywna animacja routingu agentów Dojo w czasie rzeczywistym"
      className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden shadow-xs"
    >
      {/* Top Header & Live Dojo Controls */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70 dark:bg-[#0D131F]">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-semibold bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
              <GitBranch className="w-3.5 h-3.5" />
              LIVE AGENT ROUTING FLOWCHART
            </span>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Interaktywna Animacja Ścieżek Routingu Agentów ({report.workflowName})
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono ${
                isLiveRunning
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isLiveRunning ? 'bg-emerald-400 animate-ping' : 'bg-blue-400'
                }`}
              />
              {isLiveRunning
                ? 'ROUTING NA ŻYWO (ACTIVE PULSE)'
                : `KROK ${report.activeHopIndex} / ${report.totalHopsCount}`}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Wizualizacja krok po kroku aktywnych decyzji routera Dojo, wywołań narzędzi MCP, zapytań RAG oraz bramek
            weryfikacji w trakcie przebiegu wykonawczego.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={stepping}
            onClick={() => {
              setAutoPlayActive(true)
              void triggerStepAction('start_live_dojo_trace')
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            Uruchom Żywy Przebieg Dojo z Animacją Routingu
          </button>

          <button
            type="button"
            onClick={() => setAutoPlayActive((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
              autoPlayActive
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300'
                : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {autoPlayActive ? (
              <>
                <Pause className="w-3.5 h-3.5" /> Wstrzymaj Auto-Krok
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" /> Odtwórz Krok po Kroku
              </>
            )}
          </button>

          <div className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] overflow-hidden">
            <button
              type="button"
              disabled={stepping || report.activeHopIndex <= 1}
              onClick={() => {
                setAutoPlayActive(false)
                void triggerStepAction('jump_to_step', Math.max(1, report.activeHopIndex - 1))
              }}
              title="Poprzedni węzeł routingu"
              className="px-2.5 py-1.5 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2.5 py-1 text-[11px] font-mono tabular-nums border-x border-slate-200 dark:border-slate-800">
              Hop {report.activeHopIndex}/{report.totalHopsCount}
            </span>
            <button
              type="button"
              disabled={stepping}
              onClick={() => {
                setAutoPlayActive(false)
                void triggerStepAction('advance_step')
              }}
              title="Następny węzeł routingu"
              className="px-2.5 py-1.5 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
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
            title="Resetuj kursor ścieżki do kroku #1"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        </div>
      </div>

      {/* Telemetry & Linked Dojo Execution Selector Bar */}
      <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="dojo-routing-run-select" className="text-[11px] font-medium text-slate-500">
              Powiązany przebieg Dojo:
            </label>
            <select
              id="dojo-routing-run-select"
              value={selectedDojoRunId || report.dojoRunId || ''}
              onChange={(e) => {
                const val = e.target.value
                setSelectedDojoRunId(val)
                void loadFlowchart(val)
              }}
              className="px-2.5 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              {report.availableDojoRuns.length === 0 ? (
                <option value="">(Brak przebiegów Dojo — kliknij Uruchom Żywy Przebieg)</option>
              ) : (
                report.availableDojoRuns.map((run) => (
                  <option key={run.runId} value={run.runId}>
                    {run.runId} · {run.title.slice(0, 38)} [{run.status.toUpperCase()}] ({run.stepsCount} kroków)
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="dojo-routing-speed-select" className="text-[11px] font-medium text-slate-500">
              Tempo animacji:
            </label>
            <select
              id="dojo-routing-speed-select"
              value={stepIntervalMs}
              onChange={(e) => setStepIntervalMs(Number(e.target.value))}
              className="px-2 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              <option value={800}>Szybkie (0.8s / hop)</option>
              <option value={1300}>Standardowe (1.3s / hop)</option>
              <option value={2200}>Analiza (2.2s / hop)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono">
          <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
            <Activity className="w-3.5 h-3.5 text-blue-500" />
            Aktywna ścieżka:{' '}
            <strong className="text-blue-600 dark:text-blue-400">
              {report.activeRoutingPathIds.length} / {report.totalHopsCount} węzłów
            </strong>
          </span>
          <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
            <Clock className="w-3.5 h-3.5 text-emerald-500" />
            Skumulowana latencja:{' '}
            <strong className="tabular-nums">{report.totalRouteLatencyMs} ms</strong>
          </span>
          <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
            <Cpu className="w-3.5 h-3.5 text-purple-500" />
            Tokeny na ścieżce:{' '}
            <strong className="tabular-nums">{report.totalRouteTokens} tok</strong>
          </span>
          {report.dojoRunId && (
            <button
              type="button"
              onClick={() => onNavigate('dojo', report.dojoRunId ?? undefined)}
              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Otwórz w Dojo ({report.dojoRunId}) <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-5 mt-3 p-3 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* Interactive Multi-Lane SVG Flowchart Canvas */}
      <div className="p-4 bg-[#080C14] overflow-x-auto border-b border-slate-800">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full min-w-[860px] h-auto select-none"
          role="img"
          aria-label={`Graf przepływu routingu dla workflow ${report.workflowName}`}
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
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-slate-600" />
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
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-emerald-400" />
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
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-blue-400" />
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
                  className="fill-slate-900/45 stroke-slate-800/90"
                  strokeWidth={1}
                />
                <text x={24} y={topY + 16} className="fill-slate-400 text-[10px] font-mono font-semibold">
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
              ? 'stroke-blue-400'
              : isEdgeTraversed
                ? 'stroke-emerald-400/90'
                : 'stroke-slate-700'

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
                    className={isEdgeActive ? 'stroke-blue-500/30' : 'stroke-emerald-500/20'}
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
                    className={isEdgeActive ? 'fill-blue-300 stroke-blue-500' : 'fill-emerald-300'}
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
                  <circle r={3.5} className="fill-cyan-300">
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
                          ? 'fill-blue-950 stroke-blue-400'
                          : isEdgeTraversed
                            ? 'fill-emerald-950 stroke-emerald-500/70'
                            : 'fill-slate-900 stroke-slate-700'
                      }
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={1}
                      textAnchor="middle"
                      className={`text-[9px] font-mono ${
                        isEdgeActive
                          ? 'fill-blue-200 font-semibold'
                          : isEdgeTraversed
                            ? 'fill-emerald-200'
                            : 'fill-slate-400'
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
                aria-label={`Krok ${node.stepNumber}: ${node.label} (${style.statusLabel})`}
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
                    className="stroke-blue-400/70"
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
                  className={`${style.badgeText} text-[10px] font-mono font-bold`}
                >
                  #{node.stepNumber}
                </text>

                <text x={42} y={21} className="fill-slate-400 text-[9px] font-mono font-semibold">
                  {getKindBadgeLabel(node.nodeKind)}
                </text>

                {/* Active pulse dot in top-right corner */}
                <circle
                  cx={NODE_WIDTH - 14}
                  cy={18}
                  r={4.5}
                  className={
                    node.isCurrentActiveHop
                      ? 'fill-blue-400'
                      : node.status === 'completed'
                        ? 'fill-emerald-400'
                        : node.status === 'failed'
                          ? 'fill-red-400'
                          : 'fill-slate-600'
                  }
                />

                {/* Main Node Title */}
                <text x={12} y={43} className={`${style.titleFill} text-[11px] font-semibold`}>
                  {node.label.length > 27 ? `${node.label.slice(0, 26)}…` : node.label}
                </text>

                {/* SubLabel / Tool or Skill */}
                <text x={12} y={59} className={`${style.subFill} text-[10px] font-mono`}>
                  {(node.toolOrSkillName ?? node.subLabel).slice(0, 30)}
                </text>

                {/* Divider line */}
                <line
                  x1={10}
                  y1={69}
                  x2={NODE_WIDTH - 10}
                  y2={69}
                  className="stroke-slate-700/80"
                  strokeWidth={1}
                />

                {/* Bottom Metadata Row: Status + Latency + Tokens */}
                <text x={12} y={84} className="fill-slate-300 text-[9px] font-mono font-semibold">
                  {style.statusLabel}
                </text>
                <text
                  x={NODE_WIDTH - 12}
                  y={84}
                  textAnchor="end"
                  className="fill-slate-400 text-[9px] font-mono tabular-nums"
                >
                  {node.durationMs}ms · {node.tokensUsed}tok
                </text>

                {/* Role footer */}
                <text x={12} y={97} className="fill-slate-400 text-[9px] font-mono">
                  Rola: {node.agentRole.slice(0, 26)}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      {/* Step-by-Step Hop Timeline Strip */}
      <div className="px-5 py-3 bg-slate-50 dark:bg-[#0D131F] border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Oś Czasu Przeskoków Routingu (Kliknij krok, aby przełączyć aktywną ścieżkę)
          </span>
          <span className="text-[11px] font-mono text-slate-500">
            Aktualizacja: {formatTimestamp(report.generatedAt)} {loading ? '(odświeżanie…)' : ''}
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
                      ? 'bg-blue-600 text-white border-blue-500 font-semibold shadow-xs'
                      : isCompleted
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
                        : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="tabular-nums">#{node.stepNumber}</span>
                  <span className="truncate max-w-[150px]">{node.label}</span>
                  {isCompleted && !isActive && <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />}
                </button>
                {idx < nodes.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              </div>
            )
          })}
        </div>
      </div>

      {/* Active Hop Decision & Payload Inspector */}
      {activeNode && (
        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 bg-white dark:bg-[#111827]">
          <div className="lg:col-span-5 space-y-2.5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 pb-4 lg:pb-0 lg:pr-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400">
                <Bot className="w-4 h-4" />
                Inspektor Węzła Routingu #{activeNode.stepNumber}
              </span>
              <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                {getKindBadgeLabel(activeNode.nodeKind)}
              </span>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{activeNode.label}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Rola agenta: <span className="font-mono text-slate-700 dark:text-slate-200">{activeNode.agentRole}</span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                <span className="block text-[10px] uppercase text-slate-500">Narzędzie / Skill MCP</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1 mt-0.5">
                  <Wrench className="w-3 h-3 text-blue-500" />
                  {activeNode.toolOrSkillName ?? 'router_internal'}
                </span>
              </div>
              <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                <span className="block text-[10px] uppercase text-slate-500">Koszt i Latencja Węzła</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1 mt-0.5 tabular-nums">
                  <Sparkles className="w-3 h-3 text-emerald-500" />
                  {activeNode.durationMs} ms · {activeNode.tokensUsed} tok
                </span>
              </div>
            </div>

            <div className="space-y-1 text-xs pt-1">
              {activeIncomingEdge && (
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  <span>Wejście z krawędzi:</span>
                  <span className="text-blue-600 dark:text-blue-400">
                    {activeIncomingEdge.fromNodeId} → [{activeIncomingEdge.routeLabel}]
                  </span>
                </div>
              )}
              {activeOutgoingEdge && (
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  <span>Przekierowanie dalej do:</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    [{activeOutgoingEdge.routeLabel}] → {activeOutgoingEdge.toNodeId}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Kontekst Wejściowy Routingu (Input Payload)
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">JSON / Prompt</span>
                </div>
                <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
                  {activeNode.inputPayloadExcerpt}
                </pre>
              </div>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Wynik Decyzji / Zwrot Węzła (Output Payload)
                  </span>
                  <span className="text-[10px] font-mono text-emerald-500">Verified Hop</span>
                </div>
                <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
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
