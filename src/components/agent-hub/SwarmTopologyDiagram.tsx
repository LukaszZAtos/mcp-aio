import type { AgentHubAgentView, AgentHubSwarmView } from '../../types'

interface SwarmTopologyDiagramProps {
  swarm: AgentHubSwarmView
  agents: AgentHubAgentView[]
}

interface NodePos {
  id: string
  name: string
  profile: string
  isCoordinator: boolean
  isBusy: boolean
  x: number
  y: number
}

function shortLabel(name: string, maxLen = 18): string {
  return name.length > maxLen ? `${name.slice(0, maxLen - 1)}…` : name
}

export function SwarmTopologyDiagram({ swarm, agents }: SwarmTopologyDiagramProps) {
  const members = swarm.memberAgentIds
    .map((id) => agents.find((a) => a.id === id))
    .filter((a): a is AgentHubAgentView => Boolean(a))

  if (members.length === 0) {
    return null
  }

  const ordered = [
    ...members.filter((m) => m.id === swarm.coordinatorAgentId),
    ...members.filter((m) => m.id !== swarm.coordinatorAgentId),
  ]

  const width = 640
  const height = 168
  const nodes: NodePos[] = []
  const edges: Array<{ from: number; to: number; dashed?: boolean }> = []

  if (swarm.topology === 'pipeline-handoff') {
    const stepX = ordered.length > 1 ? (width - 140) / (ordered.length - 1) : 0
    ordered.forEach((m, i) => {
      nodes.push({
        id: m.id,
        name: m.name,
        profile: m.mcpProfile,
        isCoordinator: m.id === swarm.coordinatorAgentId,
        isBusy: m.status === 'swarm' || m.status === 'running',
        x: ordered.length === 1 ? width / 2 : 70 + i * stepX,
        y: height / 2,
      })
      if (i > 0) {
        edges.push({ from: i - 1, to: i })
      }
    })
  } else if (swarm.topology === 'supervisor-workers') {
    const coord = ordered[0]!
    const workers = ordered.slice(1)
    nodes.push({
      id: coord.id,
      name: coord.name,
      profile: coord.mcpProfile,
      isCoordinator: true,
      isBusy: coord.status === 'swarm' || coord.status === 'running',
      x: width / 2,
      y: 38,
    })
    const stepX = workers.length > 1 ? (width - 160) / (workers.length - 1) : 0
    workers.forEach((w, idx) => {
      nodes.push({
        id: w.id,
        name: w.name,
        profile: w.mcpProfile,
        isCoordinator: false,
        isBusy: w.status === 'swarm' || w.status === 'running',
        x: workers.length === 1 ? width / 2 : 80 + idx * stepX,
        y: 128,
      })
      edges.push({ from: 0, to: idx + 1 })
    })
  } else if (swarm.topology === 'roundtable-consensus') {
    const cx = width / 2
    const cy = height / 2
    const rx = Math.min(220, 120 + ordered.length * 22)
    const ry = 52
    ordered.forEach((m, i) => {
      const angle = (i / ordered.length) * Math.PI * 2 - Math.PI / 2
      nodes.push({
        id: m.id,
        name: m.name,
        profile: m.mcpProfile,
        isCoordinator: m.id === swarm.coordinatorAgentId,
        isBusy: m.status === 'swarm' || m.status === 'running',
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
      })
    })
    for (let i = 0; i < nodes.length; i += 1) {
      edges.push({ from: i, to: (i + 1) % nodes.length })
      if (nodes.length > 3 && i + 2 < nodes.length) {
        edges.push({ from: i, to: i + 2, dashed: true })
      }
    }
  } else {
    // parallel-specialists: fan-out across parallel horizontal lanes
    const stepX = ordered.length > 1 ? (width - 140) / (ordered.length - 1) : 0
    ordered.forEach((m, i) => {
      nodes.push({
        id: m.id,
        name: m.name,
        profile: m.mcpProfile,
        isCoordinator: m.id === swarm.coordinatorAgentId,
        isBusy: m.status === 'swarm' || m.status === 'running',
        x: ordered.length === 1 ? width / 2 : 70 + i * stepX,
        y: 84,
      })
    })
  }

  const markerId = `arrow-${swarm.swarmId.replace(/[^a-zA-Z0-9_-]/g, '')}`

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-3">
      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 mb-1.5">
        <span>Mapa topologii roju ({members.length} agentów)</span>
        <span className="font-mono tabular-nums">
          {swarm.topology === 'parallel-specialists'
            ? 'Równoległa fala MCP (Promise.allSettled)'
            : swarm.topology === 'supervisor-workers'
              ? 'Plan koordynatora → równolegli specjaliści'
              : swarm.topology === 'pipeline-handoff'
                ? 'Sekwencyjny przekaz kontekstu (Handoff)'
                : 'Równoległa analiza → konsensus'}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-36 select-none"
        role="img"
        aria-label={`Diagram topologii roju ${swarm.name}`}
      >
        <defs>
          <marker
            id={markerId}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" className="fill-indigo-400 dark:fill-indigo-500" />
          </marker>
        </defs>

        {/* Fan-out / Fan-in guide rails for parallel-specialists */}
        {swarm.topology === 'parallel-specialists' && nodes.length >= 2 && (
          <>
            <line
              x1={nodes[0]!.x}
              y1={24}
              x2={nodes[nodes.length - 1]!.x}
              y2={24}
              className="stroke-indigo-400/50 dark:stroke-indigo-500/50"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <line
              x1={nodes[0]!.x}
              y1={144}
              x2={nodes[nodes.length - 1]!.x}
              y2={144}
              className="stroke-emerald-500/50"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            {nodes.map((n) => (
              <g key={`lane-${n.id}`}>
                <line
                  x1={n.x}
                  y1={24}
                  x2={n.x}
                  y2={n.y - 24}
                  className="stroke-indigo-400/60"
                  strokeWidth="1.5"
                  markerEnd={`url(#${markerId})`}
                />
                <line
                  x1={n.x}
                  y1={n.y + 24}
                  x2={n.x}
                  y2={144}
                  className="stroke-emerald-500/60"
                  strokeWidth="1.5"
                />
              </g>
            ))}
            <text
              x={width / 2}
              y={15}
              textAnchor="middle"
              className="fill-zinc-500 text-[10px] font-mono"
            >
              Misja roju (równoległy start)
            </text>
            <text
              x={width / 2}
              y={160}
              textAnchor="middle"
              className="fill-emerald-600 dark:fill-emerald-400 text-[10px] font-mono"
            >
              Synteza na tablicy roju
            </text>
          </>
        )}

        {/* Edges */}
        {edges.map((e, idx) => {
          const from = nodes[e.from]!
          const to = nodes[e.to]!
          const dx = to.x - from.x
          const dy = to.y - from.y
          const dist = Math.hypot(dx, dy) || 1
          const pad = 26
          const x1 = from.x + (dx / dist) * pad
          const y1 = from.y + (dy / dist) * pad
          const x2 = to.x - (dx / dist) * pad
          const y2 = to.y - (dy / dist) * pad
          return (
            <line
              key={`edge-${idx}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              className={
                e.dashed
                  ? 'stroke-zinc-300 dark:stroke-zinc-700'
                  : 'stroke-indigo-400/75 dark:stroke-indigo-500/75'
              }
              strokeWidth={e.dashed ? '1' : '1.5'}
              strokeDasharray={e.dashed ? '3 3' : undefined}
              markerEnd={e.dashed ? undefined : `url(#${markerId})`}
            />
          )
        })}

        {/* Member Nodes */}
        {nodes.map((node) => (
          <g key={node.id} transform={`translate(${node.x}, ${node.y})`}>
            <rect
              x={-62}
              y={-22}
              width={124}
              height={44}
              rx={8}
              className={
                node.isBusy
                  ? 'fill-indigo-500/15 stroke-indigo-500'
                  : node.isCoordinator
                    ? 'fill-white dark:fill-zinc-900 stroke-indigo-500/80'
                    : 'fill-white dark:fill-zinc-900 stroke-zinc-300 dark:stroke-zinc-700'
              }
              strokeWidth={node.isCoordinator || node.isBusy ? '1.75' : '1'}
            />
            <text
              x={0}
              y={-4}
              textAnchor="middle"
              className="fill-zinc-900 dark:fill-zinc-100 text-[11px] font-semibold"
            >
              {shortLabel(node.name, 16)}
            </text>
            <text
              x={0}
              y={12}
              textAnchor="middle"
              className="fill-zinc-500 dark:fill-zinc-400 text-[9.5px] font-mono"
            >
              {node.isCoordinator ? `Lider · ${node.profile}` : `profil: ${node.profile}`}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}
