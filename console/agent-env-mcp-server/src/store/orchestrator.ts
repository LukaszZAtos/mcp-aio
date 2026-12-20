import { createHash, randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { MESSAGES, MESSAGE_CODES } from '../lib/messages.js'

export type ProjectMissionStatus = 'planning' | 'active' | 'paused' | 'completed'
export type WorkstreamStatus = 'idle' | 'running' | 'awaiting_handoff' | 'paused' | 'blocked' | 'done'
export type WorkstreamPriority = 'critical' | 'high' | 'normal' | 'low'
export type GovernorActionState = 'none' | 'throttled_low_priority' | 'paused_by_governor'
export type GovernorThrottleMode = 'lower_priority_first' | 'pause_immediately'
export type SharedContractKind = 'api_schema' | 'types_interface' | 'file_ready' | 'test_gate' | 'constraint'
export type SharedContractStatus = 'draft' | 'published' | 'verified' | 'needs_change'
export type OrchestratorMessageKind = 'handoff' | 'request_access' | 'blocker' | 'directive' | 'status_update'

export interface AgentWorkstream {
  id: string
  agentId: string
  agentName: string
  role: string
  goal: string
  status: WorkstreamStatus
  priority: WorkstreamPriority
  isCollaborativeWorkflow: boolean
  governorAction: GovernorActionState
  governorNote: string | null
  ownedPaths: string[]
  readOnlyPaths: string[]
  dependsOnWorkstreams: string[]
  skillSlug: string | null
  allowedToolGroups: string[]
  boundSessionId: string | null
  lastRunId: string | null
  progressNote: string
  deliverables: string[]
  updatedAt: string
}

export interface ProjectResourceBudget {
  maxTokenBudget: number
  maxMemoryBytes: number
  maxMemoryEntries: number
  reservePctForCollaborative: number
  autoThrottleNonCritical: boolean
  throttleMode: GovernorThrottleMode
}

export interface ResourceGovernorEvent {
  id: string
  ts: string
  projectId: string
  action: 'paused_workstream' | 'lowered_priority' | 'throttled_run' | 'restored_workstream' | 'budget_updated'
  targetWorkstreamId: string | null
  targetAgentId: string | null
  reason: string
  tokensUsedAtEvent: number
  memoryBytesAtEvent: number
}

export interface DependencyGraphEdge {
  id: string
  fromWorkstreamId: string
  fromAgentId: string
  toWorkstreamId: string
  toAgentId: string
  kind: 'explicit_dependency' | 'contract_flow' | 'active_blocker'
  label: string
  inCycle: boolean
  isBottleneckEdge: boolean
}

export interface DependencyCircularChain {
  workstreamIds: string[]
  agentIds: string[]
  description: string
}

export interface DependencyBottleneckInfo {
  workstreamId: string
  agentId: string
  agentName: string
  kind: 'fan_out_blocker' | 'stalled_critical_dependency' | 'high_contention_hub' | 'circular_member'
  severity: 'high' | 'medium'
  downstreamCount: number
  blockedAgents: string[]
  reason: string
}

export interface DependencyGraphAnalysis {
  hasCycles: boolean
  cycles: DependencyCircularChain[]
  bottlenecks: DependencyBottleneckInfo[]
  edges: DependencyGraphEdge[]
  nodeMetrics: Record<
    string,
    {
      inDegree: number
      outDegree: number
      downstreamReachCount: number
      waveIndex: number
      isBottleneck: boolean
      inCycle: boolean
    }
  >
  criticalPathIds: string[]
}

export interface SharedContract {
  id: string
  name: string
  kind: SharedContractKind
  ownerAgentId: string
  consumerAgentIds: string[]
  status: SharedContractStatus
  summary: string
  memoryKey: string | null
  version: number
  updatedAt: string
}

export interface OrchestratorMessage {
  id: string
  ts: string
  fromAgent: string
  toAgent: string
  kind: OrchestratorMessageKind
  content: string
  relatedPaths: string[]
  resolved: boolean
  resolvedNote: string | null
}

export interface LeaseCollisionEvent {
  id: string
  ts: string
  projectId: string
  actorAgent: string
  actorSessionId: string
  tool: string
  targetPath: string
  ownerAgentId: string
  ownerWorkstreamId: string
  blocked: boolean
  resolutionHint: string
}

export interface PathOverlapConflict {
  workstreamAId: string
  workstreamAAgent: string
  patternA: string
  workstreamBId: string
  workstreamBAgent: string
  patternB: string
}

export type TaskPlanReviewStatus = 'pending_review' | 'approved' | 'changes_requested' | 'rejected'

export type DojoPlanConflictKind =
  'path_lease_collision' | 'concurrent_peer_plan_collision' | 'unverified_contract_dependency' | 'missing_tool_group'

export interface TaskPlanProposedStep {
  stepNumber: number
  action: string
  toolName: string
  targetPath: string | null
  expectedOutcome: string
}

export interface DojoPlanConflictFinding {
  id: string
  kind: DojoPlanConflictKind
  severity: 'warning' | 'blocking'
  targetPathOrResource: string
  conflictingAgentId: string | null
  conflictingWorkstreamId: string | null
  description: string
  remediationHint: string
}

export interface TaskPlanPeerSignOff {
  id: string
  reviewerAgentId: string
  reviewerAgentName: string
  reviewerRole: string
  decision: 'approved' | 'changes_requested' | 'rejected'
  logicQualityRatingPct: number
  comments: string
  suggestedPathAdjustments: string[]
  signatureSha256: string
  signedAt: string
}

export interface OrchestratorTaskPlanReview {
  id: string
  projectId: string
  workstreamId: string
  authorAgentId: string
  authorAgentName: string
  authorRole: string
  /** Session that originally submitted this plan, when known. */
  authorSessionId?: string
  planTitle: string
  planSummary: string
  proposedSteps: TaskPlanProposedStep[]
  targetPaths: string[]
  requiredToolGroups: string[]
  pinnedSkillSlugs: string[]
  requiredApprovalsCount: number
  assignedReviewerAgentIds: string[]
  status: TaskPlanReviewStatus
  planSha256: string
  approvalReceiptSha256: string | null
  logicQualityScorePct: number
  conflictSeverity: 'none' | 'warning' | 'blocking'
  detectedConflicts: DojoPlanConflictFinding[]
  signOffs: TaskPlanPeerSignOff[]
  version: number
  createdAt: string
  updatedAt: string
}

export interface OrchestrationProject {
  id: string
  name: string
  goal: string
  repoRoot: string
  status: ProjectMissionStatus
  autoEnforceLeases: boolean
  requirePeerReviewSignOff: boolean
  resourceBudget: ProjectResourceBudget
  workstreams: AgentWorkstream[]
  contracts: SharedContract[]
  messages: OrchestratorMessage[]
  leaseViolations: LeaseCollisionEvent[]
  governorEvents: ResourceGovernorEvent[]
  peerReviews: OrchestratorTaskPlanReview[]
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface OrchestrationProjectView extends OrchestrationProject {
  overlaps: PathOverlapConflict[]
  dependencyAnalysis: DependencyGraphAnalysis
}

interface PersistedOrchestratorState {
  version: 1
  projects: OrchestrationProject[]
}

export function normalizeRepoPath(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
  return cleaned || '.'
}

function globToRegex(patternRaw: string): RegExp {
  const norm = normalizeRepoPath(patternRaw)
  if (norm === '.' || norm === '**' || norm === '*') {
    return /^.*$/
  }
  // Treat trailing /** or directory prefix (e.g. "src/views") cleanly
  const isDirPrefix = !norm.includes('*') && !norm.includes('?') && !norm.split('/').pop()?.includes('.')
  const effective = isDirPrefix ? `${norm}/**` : norm

  let re = '^'
  for (let i = 0; i < effective.length; i += 1) {
    const ch = effective[i]!
    if (ch === '*') {
      if (effective[i + 1] === '*') {
        if (effective[i + 2] === '/') {
          re += '(?:.*/)?'
          i += 2
        } else {
          re += '.*'
          i += 1
        }
      } else {
        re += '[^/]*'
      }
    } else if (ch === '?') {
      re += '[^/]'
    } else {
      re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }
  }
  re += '$'
  return new RegExp(re)
}

export function pathMatchesPattern(targetPathRaw: string, patternRaw: string): boolean {
  const target = normalizeRepoPath(targetPathRaw)
  const pat = normalizeRepoPath(patternRaw)
  if (!pat || !target) return false
  if (pat === target) return true
  if (pat.endsWith('/**')) {
    const prefix = pat.slice(0, -3)
    if (target === prefix || target.startsWith(`${prefix}/`)) return true
  }
  return globToRegex(pat).test(target)
}

function patternBaseSegments(patternRaw: string): string[] {
  const norm = normalizeRepoPath(patternRaw)
  const parts = norm.split('/')
  const fixed: string[] = []
  for (const p of parts) {
    if (p.includes('*') || p.includes('?')) break
    fixed.push(p)
  }
  return fixed
}

export function patternsOverlap(patternARaw: string, patternBRaw: string): boolean {
  const a = normalizeRepoPath(patternARaw)
  const b = normalizeRepoPath(patternBRaw)
  if (!a || !b) return false
  if (a === b) return true
  if (pathMatchesPattern(a, b) || pathMatchesPattern(b, a)) return true

  const segA = patternBaseSegments(a)
  const segB = patternBaseSegments(b)
  const minLen = Math.min(segA.length, segB.length)
  for (let i = 0; i < minLen; i += 1) {
    if (segA[i] !== segB[i]) return false
  }

  // Shared fixed prefix; overlap unless one has explicit non-wildcard remaining literal path that diverges
  const hasWildA = a.includes('*') || a.includes('?')
  const hasWildB = b.includes('*') || b.includes('?')
  if (!hasWildA && !hasWildB) {
    return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
  }
  if (segA.length === 0 || segB.length === 0) return true
  return true
}

export function detectWorkstreamOverlaps(workstreams: AgentWorkstream[]): PathOverlapConflict[] {
  const active = workstreams.filter((w) => w.status !== 'done')
  const conflicts: PathOverlapConflict[] = []
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i]!
      const b = active[j]!
      for (const patA of a.ownedPaths) {
        for (const patB of b.ownedPaths) {
          if (patternsOverlap(patA, patB)) {
            conflicts.push({
              workstreamAId: a.id,
              workstreamAAgent: a.agentId,
              patternA: patA,
              workstreamBId: b.id,
              workstreamBAgent: b.agentId,
              patternB: patB,
            })
          }
        }
      }
    }
  }
  return conflicts
}

function sanitizePathsList(paths: string[] | undefined): string[] {
  if (!Array.isArray(paths)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of paths) {
    const clean = normalizeRepoPath(String(p))
    if (!clean || clean === '.') continue
    if (!seen.has(clean)) {
      seen.add(clean)
      out.push(clean)
    }
  }
  return out
}

export const DEFAULT_RESOURCE_BUDGET: ProjectResourceBudget = {
  maxTokenBudget: 120_000,
  maxMemoryBytes: 512 * 1024,
  maxMemoryEntries: 120,
  reservePctForCollaborative: 30,
  autoThrottleNonCritical: false,
  throttleMode: 'lower_priority_first',
}

function normalizeWorkstream(raw: Partial<AgentWorkstream>, fallbackNow: string): AgentWorkstream {
  return {
    id: raw.id || `ws_${randomBytes(4).toString('hex')}`,
    agentId: raw.agentId?.trim() || 'agent',
    agentName: raw.agentName?.trim() || raw.agentId?.trim() || 'Agent',
    role: raw.role?.trim() || 'MCP specialist',
    goal: raw.goal?.trim() || '',
    status: raw.status ?? 'idle',
    priority: raw.priority ?? 'normal',
    isCollaborativeWorkflow: Boolean(raw.isCollaborativeWorkflow),
    governorAction: raw.governorAction ?? 'none',
    governorNote: raw.governorNote ?? null,
    ownedPaths: sanitizePathsList(raw.ownedPaths),
    readOnlyPaths: sanitizePathsList(raw.readOnlyPaths),
    dependsOnWorkstreams: Array.isArray(raw.dependsOnWorkstreams) ? raw.dependsOnWorkstreams : [],
    skillSlug: raw.skillSlug ?? null,
    allowedToolGroups:
      Array.isArray(raw.allowedToolGroups) && raw.allowedToolGroups.length > 0
        ? raw.allowedToolGroups
        : ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sandbox'],
    boundSessionId: raw.boundSessionId ?? null,
    lastRunId: raw.lastRunId ?? null,
    progressNote: raw.progressNote ?? '',
    deliverables: Array.isArray(raw.deliverables) ? raw.deliverables : [],
    updatedAt: raw.updatedAt ?? fallbackNow,
  }
}

function normalizeProject(raw: Partial<OrchestrationProject>): OrchestrationProject {
  const now = new Date().toISOString()
  return {
    id: raw.id || `proj_${randomBytes(4).toString('hex')}`,
    name: raw.name || 'MCP project',
    goal: raw.goal || '',
    repoRoot: raw.repoRoot || '.',
    status: raw.status ?? 'active',
    autoEnforceLeases: raw.autoEnforceLeases ?? true,
    requirePeerReviewSignOff: Boolean(raw.requirePeerReviewSignOff),
    resourceBudget: {
      ...DEFAULT_RESOURCE_BUDGET,
      ...(raw.resourceBudget ?? {}),
    },
    workstreams: Array.isArray(raw.workstreams) ? raw.workstreams.map((w) => normalizeWorkstream(w, now)) : [],
    contracts: Array.isArray(raw.contracts) ? raw.contracts : [],
    messages: Array.isArray(raw.messages) ? raw.messages : [],
    leaseViolations: Array.isArray(raw.leaseViolations) ? raw.leaseViolations : [],
    governorEvents: Array.isArray(raw.governorEvents) ? raw.governorEvents : [],
    peerReviews: Array.isArray(raw.peerReviews) ? raw.peerReviews : [],
    createdBy: raw.createdBy ?? 'operator',
    createdAt: raw.createdAt ?? now,
    updatedAt: raw.updatedAt ?? now,
  }
}

export function analyzeWorkstreamDependencies(project: OrchestrationProject): DependencyGraphAnalysis {
  const workstreams = project.workstreams
  const byId = new Map<string, AgentWorkstream>()
  const byAgent = new Map<string, AgentWorkstream>()
  for (const ws of workstreams) {
    byId.set(ws.id, ws)
    byAgent.set(ws.agentId, ws)
  }

  const rawEdges: DependencyGraphEdge[] = []
  const edgeKeys = new Set<string>()
  const pushEdge = (
    fromWs: AgentWorkstream,
    toWs: AgentWorkstream,
    kind: DependencyGraphEdge['kind'],
    label: string,
  ) => {
    if (fromWs.id === toWs.id) return
    const dedupe = `${fromWs.id}->${toWs.id}:${kind}:${label}`
    if (edgeKeys.has(dedupe)) return
    edgeKeys.add(dedupe)
    rawEdges.push({
      id: `dep_${fromWs.id}_${toWs.id}_${rawEdges.length}`,
      fromWorkstreamId: fromWs.id,
      fromAgentId: fromWs.agentId,
      toWorkstreamId: toWs.id,
      toAgentId: toWs.agentId,
      kind,
      label,
      inCycle: false,
      isBottleneckEdge: false,
    })
  }

  // 1. Explicit workstream dependency edges (dependency -> dependent)
  for (const ws of workstreams) {
    for (const depRef of ws.dependsOnWorkstreams) {
      const upstream = byId.get(depRef) ?? byAgent.get(depRef)
      if (upstream) {
        pushEdge(upstream, ws, 'explicit_dependency', 'needs completion')
      }
    }
  }

  // 2. Shared contract dataflow edges (owner -> explicit consumers)
  for (const ctr of project.contracts) {
    const owner = byAgent.get(ctr.ownerAgentId)
    if (!owner) continue
    for (const consumerRef of ctr.consumerAgentIds) {
      if (!consumerRef || consumerRef === 'all') continue
      const consumer = byAgent.get(consumerRef) ?? byId.get(consumerRef)
      if (consumer) {
        pushEdge(owner, consumer, 'contract_flow', `contract: ${ctr.name}`)
      }
    }
  }

  // 3. Unresolved active blocker / request_access edges (target owner -> requester)
  for (const msg of project.messages) {
    if (msg.resolved) continue
    if (msg.kind !== 'blocker' && msg.kind !== 'request_access') continue
    const requester = byAgent.get(msg.fromAgent)
    const blockerOwner = byAgent.get(msg.toAgent)
    if (requester && blockerOwner) {
      pushEdge(blockerOwner, requester, 'active_blocker', msg.kind === 'blocker' ? 'active blocker' : 'access request')
    }
  }

  // Build adjacency for cycle detection (check explicit dependencies first, plus full graph)
  const adj = new Map<string, string[]>()
  for (const ws of workstreams) adj.set(ws.id, [])
  for (const e of rawEdges) {
    const list = adj.get(e.fromWorkstreamId)
    if (list && !list.includes(e.toWorkstreamId)) list.push(e.toWorkstreamId)
  }

  // DFS elementary cycle detection
  const color = new Map<string, 0 | 1 | 2>()
  for (const ws of workstreams) color.set(ws.id, 0)
  const stack: string[] = []
  const seenCycleKeys = new Set<string>()
  const cycles: DependencyCircularChain[] = []
  const cycleNodeIds = new Set<string>()
  const cycleEdgePairs = new Set<string>()

  const dfs = (u: string) => {
    color.set(u, 1)
    stack.push(u)
    for (const v of adj.get(u) ?? []) {
      const state = color.get(v) ?? 0
      if (state === 1) {
        const idx = stack.indexOf(v)
        if (idx >= 0) {
          const cycleLoop = stack.slice(idx)
          const minIdx = cycleLoop.reduce((best, cur, i, arr) => (cur < arr[best]! ? i : best), 0)
          const rotated = [...cycleLoop.slice(minIdx), ...cycleLoop.slice(0, minIdx)]
          const sig = rotated.join('>')
          if (!seenCycleKeys.has(sig)) {
            seenCycleKeys.add(sig)
            const fullPath = [...cycleLoop, v]
            const agentIds = fullPath.map((id) => byId.get(id)?.agentId ?? id)
            cycles.push({
              workstreamIds: fullPath,
              agentIds,
              description: `Circular dependency: ${agentIds.join(' -> ')}`,
            })
            for (let k = 0; k < fullPath.length - 1; k += 1) {
              cycleNodeIds.add(fullPath[k]!)
              cycleEdgePairs.add(`${fullPath[k]}->${fullPath[k + 1]}`)
            }
          }
        }
      } else if (state === 0) {
        dfs(v)
      }
    }
    stack.pop()
    color.set(u, 2)
  }

  for (const ws of workstreams) {
    if ((color.get(ws.id) ?? 0) === 0) dfs(ws.id)
  }

  // Degrees & BFS downstream reachability
  const inDeg = new Map<string, number>()
  const outDeg = new Map<string, number>()
  for (const ws of workstreams) {
    inDeg.set(ws.id, 0)
    outDeg.set(ws.id, 0)
  }
  const uniqueAdjPairs = new Set<string>()
  for (const e of rawEdges) {
    const pairKey = `${e.fromWorkstreamId}->${e.toWorkstreamId}`
    if (!uniqueAdjPairs.has(pairKey)) {
      uniqueAdjPairs.add(pairKey)
      outDeg.set(e.fromWorkstreamId, (outDeg.get(e.fromWorkstreamId) ?? 0) + 1)
      inDeg.set(e.toWorkstreamId, (inDeg.get(e.toWorkstreamId) ?? 0) + 1)
    }
  }

  const reachMap = new Map<string, string[]>()
  for (const ws of workstreams) {
    const visited = new Set<string>()
    const q = [...(adj.get(ws.id) ?? [])]
    while (q.length > 0) {
      const cur = q.shift()!
      if (cur === ws.id || visited.has(cur)) continue
      visited.add(cur)
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt)) q.push(nxt)
      }
    }
    reachMap.set(ws.id, Array.from(visited))
  }

  // Wave index calculation on acyclic edges (skip cycle edges so Kahn finishes cleanly)
  const dagInDeg = new Map<string, number>()
  const dagAdj = new Map<string, string[]>()
  for (const ws of workstreams) {
    dagInDeg.set(ws.id, 0)
    dagAdj.set(ws.id, [])
  }
  for (const pairKey of uniqueAdjPairs) {
    if (cycleEdgePairs.has(pairKey)) continue
    const [u, v] = pairKey.split('->') as [string, string]
    dagAdj.get(u)?.push(v)
    dagInDeg.set(v, (dagInDeg.get(v) ?? 0) + 1)
  }

  const waveIndexMap = new Map<string, number>()
  const parentBestMap = new Map<string, string | null>()
  for (const ws of workstreams) {
    waveIndexMap.set(ws.id, 0)
    parentBestMap.set(ws.id, null)
  }
  const queue: string[] = []
  for (const [id, d] of dagInDeg.entries()) {
    if (d === 0) queue.push(id)
  }
  while (queue.length > 0) {
    const u = queue.shift()!
    const wU = waveIndexMap.get(u) ?? 0
    for (const v of dagAdj.get(u) ?? []) {
      if (wU + 1 > (waveIndexMap.get(v) ?? 0)) {
        waveIndexMap.set(v, wU + 1)
        parentBestMap.set(v, u)
      }
      const nextDeg = (dagInDeg.get(v) ?? 1) - 1
      dagInDeg.set(v, nextDeg)
      if (nextDeg === 0) queue.push(v)
    }
  }

  // Critical path (longest wave chain)
  let tailId: string | null = null
  let maxWave = -1
  for (const ws of workstreams) {
    const w = waveIndexMap.get(ws.id) ?? 0
    if (w > maxWave && ((inDeg.get(ws.id) ?? 0) > 0 || (outDeg.get(ws.id) ?? 0) > 0)) {
      maxWave = w
      tailId = ws.id
    }
  }
  const criticalPathIds: string[] = []
  const guardSeen = new Set<string>()
  while (tailId && !guardSeen.has(tailId)) {
    guardSeen.add(tailId)
    criticalPathIds.unshift(tailId)
    tailId = parentBestMap.get(tailId) ?? null
  }

  // Bottleneck identification
  const bottlenecks: DependencyBottleneckInfo[] = []
  const bottleneckNodeIds = new Set<string>()

  for (const ws of workstreams) {
    const reach = reachMap.get(ws.id) ?? []
    const blockedAgents = reach.map((id) => byId.get(id)?.agentId ?? id)
    const inD = inDeg.get(ws.id) ?? 0
    const outD = outDeg.get(ws.id) ?? 0
    const isStalled = ws.status === 'blocked' || ws.status === 'paused' || ws.status === 'awaiting_handoff'
    const blocksCollaborative = reach.some((id) => {
      const downstream = byId.get(id)
      return (
        downstream &&
        (downstream.isCollaborativeWorkflow || downstream.priority === 'critical' || downstream.priority === 'high')
      )
    })

    if (cycleNodeIds.has(ws.id)) {
      bottleneckNodeIds.add(ws.id)
      bottlenecks.push({
        workstreamId: ws.id,
        agentId: ws.agentId,
        agentName: ws.agentName,
        kind: 'circular_member',
        severity: 'high',
        downstreamCount: reach.length,
        blockedAgents,
        reason: `Participates in a circular dependency (queue deadlock between agents).`,
      })
    } else if (
      ws.status !== 'done' &&
      (isStalled || ws.status === 'idle') &&
      (reach.length >= 2 || (outD >= 1 && (isStalled || blocksCollaborative)))
    ) {
      bottleneckNodeIds.add(ws.id)
      bottlenecks.push({
        workstreamId: ws.id,
        agentId: ws.agentId,
        agentName: ws.agentName,
        kind: isStalled ? 'stalled_critical_dependency' : 'fan_out_blocker',
        severity: isStalled || blocksCollaborative ? 'high' : 'medium',
        downstreamCount: reach.length,
        blockedAgents,
        reason: isStalled
          ? `Task in state "${ws.status}" blocks ${reach.length} further agents (${blockedAgents.join(', ')}).`
          : `Start bottleneck (fan-out ${outD}): blocks ${reach.length} dependent workstreams.`,
      })
    } else if (ws.status !== 'done' && (inD + outD >= 3 || reach.length >= 2)) {
      bottleneckNodeIds.add(ws.id)
      bottlenecks.push({
        workstreamId: ws.id,
        agentId: ws.agentId,
        agentName: ws.agentName,
        kind: 'high_contention_hub',
        severity: 'medium',
        downstreamCount: reach.length,
        blockedAgents,
        reason: `Synchronization node (${inD} inputs / ${outD} outputs): the delay will slow ${reach.length} agents.`,
      })
    }
  }

  const edges: DependencyGraphEdge[] = rawEdges.map((e) => {
    const pairKey = `${e.fromWorkstreamId}->${e.toWorkstreamId}`
    return {
      ...e,
      inCycle: cycleEdgePairs.has(pairKey),
      isBottleneckEdge: bottleneckNodeIds.has(e.fromWorkstreamId) || e.kind === 'active_blocker',
    }
  })

  const nodeMetrics: DependencyGraphAnalysis['nodeMetrics'] = {}
  for (const ws of workstreams) {
    nodeMetrics[ws.id] = {
      inDegree: inDeg.get(ws.id) ?? 0,
      outDegree: outDeg.get(ws.id) ?? 0,
      downstreamReachCount: (reachMap.get(ws.id) ?? []).length,
      waveIndex: waveIndexMap.get(ws.id) ?? 0,
      isBottleneck: bottleneckNodeIds.has(ws.id),
      inCycle: cycleNodeIds.has(ws.id),
    }
  }

  return {
    hasCycles: cycles.length > 0,
    cycles,
    bottlenecks,
    edges,
    nodeMetrics,
    criticalPathIds,
  }
}

// Mutates only the supplied workstreams. Simulations must pass a private copy.
export function partitionWorkstreamPaths(workstreams: AgentWorkstream[], now: string): number {
  let removedCount = 0

  // Sort more specific patterns first so earlier/narrower owners keep explicit files while broad owners yield overlaps
  const active = workstreams.filter((w) => w.status !== 'done')
  const claimedByEarlier: Array<{ ownerId: string; pat: string }> = []

  // Pass 1: exact files / deep patterns first
  const entries: Array<{
    ws: AgentWorkstream
    pat: string
    specificity: number
  }> = []
  for (const ws of active) {
    for (const pat of ws.ownedPaths) {
      const wildPenalty = (pat.match(/\*/g) ?? []).length * 10
      const depthScore = normalizeRepoPath(pat).split('/').length * 5 - wildPenalty
      entries.push({ ws, pat, specificity: depthScore })
    }
  }
  entries.sort((a, b) => b.specificity - a.specificity)

  const keptByWs = new Map<string, string[]>()
  for (const ws of active) keptByWs.set(ws.id, [])

  for (const item of entries) {
    const collides = claimedByEarlier.some(
      (prev) => prev.ownerId !== item.ws.id && patternsOverlap(prev.pat, item.pat),
    )
    if (collides) {
      removedCount += 1
      // Demote colliding claim to readOnlyPaths so the agent can still read it!
      if (!item.ws.readOnlyPaths.includes(item.pat)) {
        item.ws.readOnlyPaths.push(item.pat)
      }
    } else {
      claimedByEarlier.push({ ownerId: item.ws.id, pat: item.pat })
      keptByWs.get(item.ws.id)!.push(item.pat)
    }
  }

  for (const ws of active) {
    ws.ownedPaths = keptByWs.get(ws.id) ?? ws.ownedPaths
    ws.updatedAt = now
  }
  return removedCount
}

function isOrchestratorState(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<PersistedOrchestratorState>).projects)
}

export class OrchestratorStore {
  private readonly lockDir: string
  private readonly filePath: string

  constructor(filePath: string) {
    this.filePath = filePath
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await readJsonStateFile(this.filePath, { store: 'orchestrator', validate: isOrchestratorState })
  }

  private async load(): Promise<OrchestrationProject[]> {
    const read = await readJsonStateFile(this.filePath, { store: 'orchestrator', validate: isOrchestratorState })
    if (!read.ok) throw read.error
    if (read.missing) return []
    const parsed = read.value as PersistedOrchestratorState
    return Array.isArray(parsed.projects) ? parsed.projects.map((p) => normalizeProject(p)) : []
  }

  private async persist(projects: OrchestrationProject[]): Promise<void> {
    const payload: PersistedOrchestratorState = {
      version: 1,
      projects: projects.slice(0, 40),
    }
    await writeFileAtomic(this.filePath, JSON.stringify(payload, null, 2))
  }

  private toView(project: OrchestrationProject): OrchestrationProjectView {
    return {
      ...project,
      overlaps: detectWorkstreamOverlaps(project.workstreams),
      dependencyAnalysis: analyzeWorkstreamDependencies(project),
    }
  }

  async listProjects(): Promise<OrchestrationProjectView[]> {
    const projects = await this.load()
    return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((p) => this.toView(p))
  }

  async getProject(projectId: string): Promise<OrchestrationProjectView | null> {
    const projects = await this.load()
    const found = projects.find((p) => p.id === projectId)
    return found ? this.toView(found) : null
  }

  async createProject(input: {
    name: string
    goal: string
    repoRoot?: string
    status?: ProjectMissionStatus
    autoEnforceLeases?: boolean
    requirePeerReviewSignOff?: boolean
    resourceBudget?: Partial<ProjectResourceBudget>
    createdBy?: string
    workstreams?: Array<{
      agentId: string
      agentName: string
      role: string
      goal: string
      priority?: WorkstreamPriority
      isCollaborativeWorkflow?: boolean
      ownedPaths?: string[]
      readOnlyPaths?: string[]
      dependsOnWorkstreams?: string[]
      skillSlug?: string | null
      allowedToolGroups?: string[]
    }>
  }): Promise<OrchestrationProjectView> {
    const name = input.name.trim()
    const goal = input.goal.trim()
    if (!name || !goal) {
      throw new Error('Give the project name and the main multi-agent mission goal.')
    }

    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const now = new Date().toISOString()
      const projectId = `proj_${randomBytes(4).toString('hex')}`

      const workstreams: AgentWorkstream[] = (input.workstreams ?? []).map((ws) => ({
        id: `ws_${randomBytes(4).toString('hex')}`,
        agentId: ws.agentId.trim() || `agent-${randomBytes(2).toString('hex')}`,
        agentName: ws.agentName.trim() || ws.agentId.trim(),
        role: ws.role.trim() || 'MCP specialist',
        goal: ws.goal.trim(),
        status: 'idle',
        priority: ws.priority ?? 'normal',
        isCollaborativeWorkflow: Boolean(ws.isCollaborativeWorkflow),
        governorAction: 'none',
        governorNote: null,
        ownedPaths: sanitizePathsList(ws.ownedPaths),
        readOnlyPaths: sanitizePathsList(ws.readOnlyPaths),
        dependsOnWorkstreams: Array.isArray(ws.dependsOnWorkstreams) ? ws.dependsOnWorkstreams : [],
        skillSlug: ws.skillSlug ?? null,
        allowedToolGroups:
          ws.allowedToolGroups && ws.allowedToolGroups.length > 0
            ? ws.allowedToolGroups
            : ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sandbox'],
        boundSessionId: null,
        lastRunId: null,
        progressNote: '',
        deliverables: [],
        updatedAt: now,
      }))

      // Resolve declarative agentId dependency references into generated ws_ IDs
      const agentIdToWsId = new Map(workstreams.map((w) => [w.agentId, w.id]))
      for (const ws of workstreams) {
        ws.dependsOnWorkstreams = Array.from(
          new Set(
            ws.dependsOnWorkstreams.map((ref) => agentIdToWsId.get(ref) ?? ref).filter((ref) => ref && ref !== ws.id),
          ),
        )
      }

      const project: OrchestrationProject = {
        id: projectId,
        name,
        goal,
        repoRoot: input.repoRoot?.trim() || '.',
        status: input.status ?? 'active',
        autoEnforceLeases: input.autoEnforceLeases ?? true,
        requirePeerReviewSignOff: input.requirePeerReviewSignOff ?? false,
        resourceBudget: {
          ...DEFAULT_RESOURCE_BUDGET,
          ...(input.resourceBudget ?? {}),
        },
        workstreams,
        contracts: [],
        messages: [
          {
            id: `msg_${randomBytes(4).toString('hex')}`,
            ts: now,
            fromAgent: input.createdBy ?? 'operator',
            toAgent: 'all',
            kind: 'directive',
            content: `Created the project mission "${name}". Assigned ${workstreams.length} work paths with isolated MCP write locks.`,
            relatedPaths: [],
            resolved: true,
            resolvedNote: null,
          },
        ],
        leaseViolations: [],
        governorEvents: [],
        peerReviews: [],
        createdBy: input.createdBy ?? 'operator',
        createdAt: now,
        updatedAt: now,
      }

      projects.unshift(project)
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async updateProject(
    projectId: string,
    patch: {
      name?: string
      goal?: string
      status?: ProjectMissionStatus
      autoEnforceLeases?: boolean
      requirePeerReviewSignOff?: boolean
    },
  ): Promise<OrchestrationProjectView | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      if (patch.name !== undefined && patch.name.trim()) project.name = patch.name.trim()
      if (patch.goal !== undefined && patch.goal.trim()) project.goal = patch.goal.trim()
      if (patch.status !== undefined) project.status = patch.status
      if (patch.autoEnforceLeases !== undefined) project.autoEnforceLeases = patch.autoEnforceLeases
      if (patch.requirePeerReviewSignOff !== undefined) {
        project.requirePeerReviewSignOff = patch.requirePeerReviewSignOff
      }
      project.updatedAt = new Date().toISOString()
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async deleteProject(projectId: string): Promise<boolean> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const next = projects.filter((p) => p.id !== projectId)
      if (next.length === projects.length) return false
      await this.persist(next)
      return true
    })
  }

  async upsertWorkstream(
    projectId: string,
    input: {
      workstreamId?: string
      agentId: string
      agentName?: string
      role?: string
      goal?: string
      status?: WorkstreamStatus
      priority?: WorkstreamPriority
      isCollaborativeWorkflow?: boolean
      governorAction?: GovernorActionState
      governorNote?: string | null
      ownedPaths?: string[]
      readOnlyPaths?: string[]
      dependsOnWorkstreams?: string[]
      skillSlug?: string | null
      allowedToolGroups?: string[]
      boundSessionId?: string | null
      lastRunId?: string | null
      progressNote?: string
      deliverables?: string[]
    },
  ): Promise<OrchestrationProjectView | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      const now = new Date().toISOString()

      const existing = input.workstreamId
        ? project.workstreams.find((w) => w.id === input.workstreamId)
        : project.workstreams.find((w) => w.agentId === input.agentId)

      const resolveDeps = (rawDeps: string[], selfId: string) => {
        const byAgent = new Map(project.workstreams.map((w) => [w.agentId, w.id]))
        return Array.from(new Set(rawDeps.map((ref) => byAgent.get(ref) ?? ref).filter((id) => id && id !== selfId)))
      }

      if (existing) {
        if (input.agentId.trim()) existing.agentId = input.agentId.trim()
        if (input.agentName !== undefined) existing.agentName = input.agentName.trim() || existing.agentId
        if (input.role !== undefined) existing.role = input.role.trim()
        if (input.goal !== undefined) existing.goal = input.goal.trim()
        if (input.status !== undefined) existing.status = input.status
        if (input.priority !== undefined) existing.priority = input.priority
        if (input.isCollaborativeWorkflow !== undefined) {
          existing.isCollaborativeWorkflow = input.isCollaborativeWorkflow
        }
        if (input.governorAction !== undefined) existing.governorAction = input.governorAction
        if (input.governorNote !== undefined) existing.governorNote = input.governorNote
        if (input.ownedPaths !== undefined) existing.ownedPaths = sanitizePathsList(input.ownedPaths)
        if (input.readOnlyPaths !== undefined) existing.readOnlyPaths = sanitizePathsList(input.readOnlyPaths)
        if (input.dependsOnWorkstreams !== undefined) {
          existing.dependsOnWorkstreams = resolveDeps(input.dependsOnWorkstreams, existing.id)
        }
        if (input.skillSlug !== undefined) existing.skillSlug = input.skillSlug
        if (input.allowedToolGroups !== undefined && input.allowedToolGroups.length > 0) {
          existing.allowedToolGroups = input.allowedToolGroups
        }
        if (input.boundSessionId !== undefined) existing.boundSessionId = input.boundSessionId
        if (input.lastRunId !== undefined) existing.lastRunId = input.lastRunId
        if (input.progressNote !== undefined) existing.progressNote = input.progressNote.trim()
        if (input.deliverables !== undefined) existing.deliverables = input.deliverables
        existing.updatedAt = now
      } else {
        const nextId = input.workstreamId ?? `ws_${randomBytes(4).toString('hex')}`
        project.workstreams.push({
          id: nextId,
          agentId: input.agentId.trim(),
          agentName: input.agentName?.trim() || input.agentId.trim(),
          role: input.role?.trim() || 'MCP specialist',
          goal: input.goal?.trim() || 'Assigned project task',
          status: input.status ?? 'idle',
          priority: input.priority ?? 'normal',
          isCollaborativeWorkflow: Boolean(input.isCollaborativeWorkflow),
          governorAction: input.governorAction ?? 'none',
          governorNote: input.governorNote ?? null,
          ownedPaths: sanitizePathsList(input.ownedPaths),
          readOnlyPaths: sanitizePathsList(input.readOnlyPaths),
          dependsOnWorkstreams: resolveDeps(input.dependsOnWorkstreams ?? [], nextId),
          skillSlug: input.skillSlug ?? null,
          allowedToolGroups:
            input.allowedToolGroups && input.allowedToolGroups.length > 0
              ? input.allowedToolGroups
              : ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sandbox'],
          boundSessionId: input.boundSessionId ?? null,
          lastRunId: input.lastRunId ?? null,
          progressNote: input.progressNote?.trim() ?? '',
          deliverables: input.deliverables ?? [],
          updatedAt: now,
        })
      }

      project.updatedAt = now
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async removeWorkstream(projectId: string, workstreamId: string): Promise<OrchestrationProjectView | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      project.workstreams = project.workstreams.filter((w) => w.id !== workstreamId)
      for (const ws of project.workstreams) {
        ws.dependsOnWorkstreams = ws.dependsOnWorkstreams.filter((id) => id !== workstreamId)
      }
      project.updatedAt = new Date().toISOString()
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async autoPartitionPaths(projectId: string): Promise<{
    project: OrchestrationProjectView
    removedCount: number
  } | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      const now = new Date().toISOString()
      const removedCount = partitionWorkstreamPaths(project.workstreams, now)

      if (removedCount > 0) {
        project.messages.unshift({
          id: `msg_${randomBytes(4).toString('hex')}`,
          ts: now,
          fromAgent: 'orchestrator',
          toAgent: 'all',
          kind: 'directive',
          content: `Path auto-isolation removed ${removedCount} overlapping write permissions and turned them read-only.`,
          relatedPaths: [],
          resolved: true,
          resolvedNote: null,
        })
      }

      project.updatedAt = now
      await this.persist(projects)
      return { project: this.toView(project), removedCount }
    })
  }

  /**
   * Point 3: a tool that takes an optional projectId never writes into an empty
   * id. It uses the active project, or it says plainly that none is active and
   * what to do next.
   */
  private resolveProject<T extends { id: string; status?: string }>(projects: T[], projectId?: string): T {
    if (projectId && projectId.trim()) {
      const wanted = projectId.trim()
      const found = projects.find((p) => p.id === wanted)
      if (!found) {
        throw new Error(`${MESSAGE_CODES.projectNotFound}: ${MESSAGES.projectNotFound(wanted)}`)
      }
      return found
    }
    const active = projects.find((p) => p.status === 'active') ?? projects[0]
    if (!active) {
      throw new Error(`${MESSAGE_CODES.noActiveProject}: ${MESSAGES.noActiveProject}`)
    }
    return active
  }

  async claimPaths(input: {
    projectId?: string
    agentId: string
    sessionId?: string
    claimPaths?: string[]
    releasePaths?: string[]
  }): Promise<{
    granted: string[]
    released: string[]
    conflicts: Array<{
      path: string
      heldByAgent: string
      heldByWorkstream: string
      pattern: string
    }>
    project: OrchestrationProjectView
  }> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = this.resolveProject(projects, input.projectId)

      const now = new Date().toISOString()
      let ws = project.workstreams.find(
        (w) =>
          w.agentId === input.agentId ||
          w.agentName === input.agentId ||
          (input.sessionId && w.boundSessionId === input.sessionId),
      )

      if (!ws) {
        ws = {
          id: `ws_${randomBytes(4).toString('hex')}`,
          agentId: input.agentId,
          agentName: input.agentId,
          role: 'External MCP agent',
          goal: 'Dynamic reservation of working paths',
          status: 'running',
          priority: 'normal',
          isCollaborativeWorkflow: false,
          governorAction: 'none',
          governorNote: null,
          ownedPaths: [],
          readOnlyPaths: [],
          dependsOnWorkstreams: [],
          skillSlug: null,
          allowedToolGroups: ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sandbox'],
          boundSessionId: input.sessionId ?? null,
          lastRunId: null,
          progressNote: '',
          deliverables: [],
          updatedAt: now,
        }
        project.workstreams.push(ws)
      } else if (input.sessionId && !ws.boundSessionId) {
        ws.boundSessionId = input.sessionId
      }

      const releaseList = sanitizePathsList(input.releasePaths)
      const released: string[] = []
      if (releaseList.length > 0) {
        const releaseSet = new Set(releaseList)
        ws.ownedPaths = ws.ownedPaths.filter((p) => {
          if (releaseSet.has(p)) {
            released.push(p)
            return false
          }
          return true
        })
      }

      const claimList = sanitizePathsList(input.claimPaths)
      const granted: string[] = []
      const conflicts: Array<{
        path: string
        heldByAgent: string
        heldByWorkstream: string
        pattern: string
      }> = []

      for (const reqPath of claimList) {
        let blockedBy: {
          agentId: string
          wsId: string
          pattern: string
        } | null = null
        for (const peer of project.workstreams) {
          if (peer.id === ws.id || peer.status === 'done') continue
          for (const peerPat of peer.ownedPaths) {
            if (patternsOverlap(reqPath, peerPat)) {
              blockedBy = {
                agentId: peer.agentId,
                wsId: peer.id,
                pattern: peerPat,
              }
              break
            }
          }
          if (blockedBy) break
        }
        if (blockedBy) {
          conflicts.push({
            path: reqPath,
            heldByAgent: blockedBy.agentId,
            heldByWorkstream: blockedBy.wsId,
            pattern: blockedBy.pattern,
          })
        } else {
          if (!ws.ownedPaths.includes(reqPath)) {
            ws.ownedPaths.push(reqPath)
          }
          granted.push(reqPath)
        }
      }

      ws.updatedAt = now
      project.updatedAt = now
      await this.persist(projects)
      return { granted, released, conflicts, project: this.toView(project) }
    })
  }

  async publishContract(
    projectId: string | undefined,
    input: {
      name: string
      kind?: SharedContractKind
      ownerAgentId: string
      consumerAgentIds?: string[]
      status?: SharedContractStatus
      summary: string
      memoryKey?: string | null
    },
  ): Promise<{ contract: SharedContract; project: OrchestrationProjectView }> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = this.resolveProject(projects, projectId)

      const now = new Date().toISOString()
      const cleanName = input.name.trim()
      const existing = project.contracts.find((c) => c.name.toLowerCase() === cleanName.toLowerCase())

      let contract: SharedContract
      if (existing) {
        existing.kind = input.kind ?? existing.kind
        existing.ownerAgentId = input.ownerAgentId.trim() || existing.ownerAgentId
        if (input.consumerAgentIds !== undefined) existing.consumerAgentIds = input.consumerAgentIds
        existing.status = input.status ?? 'published'
        existing.summary = input.summary.trim()
        if (input.memoryKey !== undefined) existing.memoryKey = input.memoryKey
        existing.version += 1
        existing.updatedAt = now
        contract = { ...existing }
      } else {
        contract = {
          id: `ctr_${randomBytes(4).toString('hex')}`,
          name: cleanName,
          kind: input.kind ?? 'api_schema',
          ownerAgentId: input.ownerAgentId.trim() || 'agent',
          consumerAgentIds: input.consumerAgentIds ?? ['all'],
          status: input.status ?? 'published',
          summary: input.summary.trim(),
          memoryKey: input.memoryKey ?? null,
          version: 1,
          updatedAt: now,
        }
        project.contracts.unshift(contract)
      }

      project.messages.unshift({
        id: `msg_${randomBytes(4).toString('hex')}`,
        ts: now,
        fromAgent: contract.ownerAgentId,
        toAgent: contract.consumerAgentIds.join(', ') || 'all',
        kind: 'handoff',
        content: `Published the contract [${contract.kind}] "${contract.name}" v${contract.version} (${contract.status}): ${contract.summary}`,
        relatedPaths: [],
        resolved: false,
        resolvedNote: null,
      })

      project.updatedAt = now
      await this.persist(projects)
      return { contract, project: this.toView(project) }
    })
  }

  async postMessage(
    projectId: string | undefined,
    input: {
      fromAgent: string
      toAgent?: string
      kind?: OrchestratorMessageKind
      content: string
      relatedPaths?: string[]
    },
  ): Promise<{
    message: OrchestratorMessage
    project: OrchestrationProjectView
  }> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = this.resolveProject(projects, projectId)

      const now = new Date().toISOString()
      const msg: OrchestratorMessage = {
        id: `msg_${randomBytes(4).toString('hex')}`,
        ts: now,
        fromAgent: input.fromAgent.trim() || 'operator',
        toAgent: input.toAgent?.trim() || 'all',
        kind: input.kind ?? 'handoff',
        content: input.content.trim(),
        relatedPaths: sanitizePathsList(input.relatedPaths),
        resolved: input.kind === 'status_update',
        resolvedNote: null,
      }
      project.messages.unshift(msg)
      if (project.messages.length > 150) {
        project.messages = project.messages.slice(0, 150)
      }
      project.updatedAt = now
      await this.persist(projects)
      return { message: msg, project: this.toView(project) }
    })
  }

  async resolveMessage(
    projectId: string,
    messageId: string,
    options?: { grantAccess?: boolean; note?: string; resolverAgent?: string },
  ): Promise<OrchestrationProjectView | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      const msg = project.messages.find((m) => m.id === messageId)
      if (!msg) return null
      const now = new Date().toISOString()

      msg.resolved = true
      msg.resolvedNote =
        options?.note?.trim() || (options?.grantAccess ? 'Temporary path access granted' : 'Marked as handled')

      if (options?.grantAccess && msg.relatedPaths.length > 0) {
        const requesterWs = project.workstreams.find(
          (w) => w.agentId === msg.fromAgent || w.agentName === msg.fromAgent,
        )
        if (requesterWs) {
          for (const relPath of msg.relatedPaths) {
            // Remove conflicting pattern from peer workstreams or transfer ownership cleanly
            for (const peer of project.workstreams) {
              if (peer.id === requesterWs.id) continue
              const removed = peer.ownedPaths.filter((p) => patternsOverlap(p, relPath))
              if (removed.length > 0) {
                peer.ownedPaths = peer.ownedPaths.filter((p) => !patternsOverlap(p, relPath))
                for (const r of removed) {
                  if (!peer.readOnlyPaths.includes(r)) peer.readOnlyPaths.push(r)
                }
                peer.updatedAt = now
              }
            }
            if (!requesterWs.ownedPaths.includes(relPath)) {
              requesterWs.ownedPaths.push(relPath)
            }
          }
          requesterWs.updatedAt = now
        }
        project.messages.unshift({
          id: `msg_${randomBytes(4).toString('hex')}`,
          ts: now,
          fromAgent: options?.resolverAgent ?? 'operator',
          toAgent: msg.fromAgent,
          kind: 'directive',
          content: `Handed over write ownership of the paths [${msg.relatedPaths.join(', ')}] to ${msg.fromAgent}.`,
          relatedPaths: msg.relatedPaths,
          resolved: true,
          resolvedNote: null,
        })
      }

      project.updatedAt = now
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async checkpointWorkstream(input: {
    projectId?: string
    agentId: string
    sessionId?: string
    status?: WorkstreamStatus
    progressNote?: string
    deliverables?: string[]
    releaseLocks?: boolean
  }): Promise<OrchestrationProjectView> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = this.resolveProject(projects, input.projectId)

      const ws = project.workstreams.find(
        (w) =>
          w.agentId === input.agentId ||
          w.agentName === input.agentId ||
          (input.sessionId && w.boundSessionId === input.sessionId),
      )
      if (!ws)
        throw new Error(
          `WORKSTREAM_NOT_FOUND: No workstream for agent "${input.agentId}" in project ${project.id}. Call orchestrator_claim_paths to join the project first.`,
        )

      const now = new Date().toISOString()
      if (input.status) ws.status = input.status
      if (input.progressNote !== undefined) ws.progressNote = input.progressNote.trim()
      if (input.deliverables !== undefined && input.deliverables.length > 0) {
        ws.deliverables = Array.from(new Set([...ws.deliverables, ...input.deliverables]))
      }
      if (input.releaseLocks) {
        ws.readOnlyPaths = Array.from(new Set([...ws.readOnlyPaths, ...ws.ownedPaths]))
        ws.ownedPaths = []
      }
      ws.updatedAt = now

      project.messages.unshift({
        id: `msg_${randomBytes(4).toString('hex')}`,
        ts: now,
        fromAgent: ws.agentId,
        toAgent: 'all',
        kind: 'status_update',
        content: `[${ws.status}] ${ws.progressNote || 'Updated the work checkpoint.'}${
          input.releaseLocks ? ' (path write locks released)' : ''
        }`,
        relatedPaths: [],
        resolved: true,
        resolvedNote: null,
      })

      project.updatedAt = now
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async syncForAgent(input: { projectId?: string; agentId?: string; sessionId?: string }): Promise<{
    project: OrchestrationProjectView | null
    myWorkstream: AgentWorkstream | null
    peerBoundaries: Array<{
      agentId: string
      agentName: string
      role: string
      status: WorkstreamStatus
      doNotEditPaths: string[]
      progressNote: string
    }>
    relevantContracts: SharedContract[]
    inboxMessages: OrchestratorMessage[]
  }> {
    const projects = await this.load()
    const project =
      (input.projectId ? projects.find((p) => p.id === input.projectId) : null) ??
      projects.find((p) =>
        p.workstreams.some(
          (w) =>
            (input.agentId && (w.agentId === input.agentId || w.agentName === input.agentId)) ||
            (input.sessionId && w.boundSessionId === input.sessionId),
        ),
      ) ??
      projects.find((p) => p.status === 'active') ??
      projects[0] ??
      null

    if (!project) {
      return {
        project: null,
        myWorkstream: null,
        peerBoundaries: [],
        relevantContracts: [],
        inboxMessages: [],
      }
    }

    const myWorkstream =
      project.workstreams.find(
        (w) =>
          (input.agentId && (w.agentId === input.agentId || w.agentName === input.agentId)) ||
          (input.sessionId && w.boundSessionId === input.sessionId),
      ) ?? null

    const peerBoundaries = project.workstreams
      .filter((w) => !myWorkstream || w.id !== myWorkstream.id)
      .filter((w) => w.status !== 'done')
      .map((w) => ({
        agentId: w.agentId,
        agentName: w.agentName,
        role: w.role,
        status: w.status,
        doNotEditPaths: w.ownedPaths,
        progressNote: w.progressNote,
      }))

    const myAgentKey = myWorkstream?.agentId ?? input.agentId ?? ''
    const inboxMessages = project.messages
      .filter((m) => !m.resolved && (m.toAgent === 'all' || (myAgentKey && m.toAgent.includes(myAgentKey))))
      .slice(0, 20)

    return {
      project: this.toView(project),
      myWorkstream,
      peerBoundaries,
      relevantContracts: project.contracts.slice(0, 20),
      inboxMessages,
    }
  }

  /**
   * Runtime enforcement hook invoked by MCP policy/guard layer on workspace file mutations
   * (`fs_write`, `fs_edit`, `fs_delete`). Blocks cross-agent write collisions when a path is
   * exclusively leased to a different active workstream.
   */
  async checkWriteAccess(input: { path: string; sessionId: string; agent: string; tool: string }): Promise<{
    allowed: boolean
    reason?: string
    collision?: LeaseCollisionEvent
  }> {
    const cleanPath = normalizeRepoPath(input.path)
    if (!cleanPath || cleanPath === '.') return { allowed: true }

    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const activeProjects = projects.filter((p) => p.status === 'active' && p.autoEnforceLeases)
      if (activeProjects.length === 0) return { allowed: true }

      for (const project of activeProjects) {
        // Identify which workstream (if any) owns the target path
        const matchingOwners = project.workstreams.filter(
          (ws) =>
            ws.status !== 'done' &&
            ws.status !== 'paused' &&
            ws.ownedPaths.some((pat) => pathMatchesPattern(cleanPath, pat)),
        )
        if (matchingOwners.length === 0) continue

        // Does the caller match at least one of those owners?
        const callerIsOwner = matchingOwners.some(
          (ws) =>
            (ws.boundSessionId && ws.boundSessionId === input.sessionId) ||
            ws.agentId === input.agent ||
            ws.agentName === input.agent,
        )
        if (callerIsOwner) {
          return { allowed: true }
        }

        // Caller is NOT the owner -> collision prevented!
        const primaryOwner = matchingOwners[0]!
        const collision: LeaseCollisionEvent = {
          id: `col_${randomBytes(4).toString('hex')}`,
          ts: new Date().toISOString(),
          projectId: project.id,
          actorAgent: input.agent,
          actorSessionId: input.sessionId,
          tool: input.tool,
          targetPath: cleanPath,
          ownerAgentId: primaryOwner.agentId,
          ownerWorkstreamId: primaryOwner.id,
          blocked: true,
          resolutionHint: `Path "${cleanPath}" is under an exclusive write lease held by "${primaryOwner.agentName}" (${primaryOwner.agentId}). Use orchestrator_handoff(toAgent="${primaryOwner.agentId}", kind="request_access", relatedPaths=["${cleanPath}"]) or work inside your own space.`,
        }

        project.leaseViolations.unshift(collision)
        if (project.leaseViolations.length > 100) {
          project.leaseViolations = project.leaseViolations.slice(0, 100)
        }
        project.updatedAt = collision.ts
        await this.persist(projects)

        return {
          allowed: false,
          reason: `COLLISION_PREVENTED (${primaryOwner.agentId}): ${collision.resolutionHint}`,
          collision,
        }
      }

      return { allowed: true }
    })
  }

  async updateResourceBudget(
    projectId: string,
    patch: Partial<ProjectResourceBudget>,
    actor = 'operator',
    snapshotTokens = 0,
    snapshotMemoryBytes = 0,
  ): Promise<OrchestrationProjectView | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null

      const now = new Date().toISOString()
      project.resourceBudget = {
        ...project.resourceBudget,
        ...patch,
      }
      project.governorEvents.unshift({
        id: `gov_${randomBytes(4).toString('hex')}`,
        ts: now,
        projectId: project.id,
        action: 'budget_updated',
        targetWorkstreamId: null,
        targetAgentId: null,
        reason: `${actor}: auto-governor=${project.resourceBudget.autoThrottleNonCritical ? 'ON' : 'OFF'}, mode=${project.resourceBudget.throttleMode}, token limit=${project.resourceBudget.maxTokenBudget}, memory limit=${Math.round(project.resourceBudget.maxMemoryBytes / 1024)} KB`,
        tokensUsedAtEvent: snapshotTokens,
        memoryBytesAtEvent: snapshotMemoryBytes,
      })
      if (project.governorEvents.length > 80) {
        project.governorEvents = project.governorEvents.slice(0, 80)
      }
      project.updatedAt = now
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async applyGovernorWorkstreamUpdates(
    projectId: string,
    updates: Array<{
      workstreamId: string
      expectedOwner?: { agentId: string; lastRunId: string | null }
      nextStatus?: WorkstreamStatus
      nextPriority?: WorkstreamPriority
      governorAction: GovernorActionState
      governorNote: string | null
      eventAction: ResourceGovernorEvent['action']
      reason: string
      tokensUsedAtEvent: number
      memoryBytesAtEvent: number
    }>,
  ): Promise<OrchestrationProjectView | null> {
    if (updates.length === 0) return this.getProject(projectId)
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      const now = new Date().toISOString()

      for (const upd of updates) {
        const ws = project.workstreams.find((w) => w.id === upd.workstreamId)
        if (upd.expectedOwner && (
          !ws || ws.agentId !== upd.expectedOwner.agentId || ws.lastRunId !== upd.expectedOwner.lastRunId ||
          ws.status === 'done' || ws.status === 'paused' || project.status === 'completed'
        )) return null
        if (!ws) continue
        if (upd.nextStatus !== undefined) ws.status = upd.nextStatus
        if (upd.nextPriority !== undefined) ws.priority = upd.nextPriority
        ws.governorAction = upd.governorAction
        ws.governorNote = upd.governorNote
        ws.updatedAt = now

        project.governorEvents.unshift({
          id: `gov_${randomBytes(4).toString('hex')}`,
          ts: now,
          projectId: project.id,
          action: upd.eventAction,
          targetWorkstreamId: ws.id,
          targetAgentId: ws.agentId,
          reason: upd.reason,
          tokensUsedAtEvent: upd.tokensUsedAtEvent,
          memoryBytesAtEvent: upd.memoryBytesAtEvent,
        })
      }

      if (project.governorEvents.length > 80) {
        project.governorEvents = project.governorEvents.slice(0, 80)
      }
      project.updatedAt = now
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async restoreGovernorPausedWorkstreams(
    projectId: string,
    snapshotTokens = 0,
    snapshotMemoryBytes = 0,
  ): Promise<{
    project: OrchestrationProjectView | null
    restoredCount: number
  }> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return { project: null, restoredCount: 0 }
      const now = new Date().toISOString()
      let restoredCount = 0

      for (const ws of project.workstreams) {
        if (ws.governorAction !== 'none') {
          if (ws.status === 'paused' && ws.governorAction === 'paused_by_governor') {
            ws.status = 'idle'
          }
          if (ws.governorAction === 'throttled_low_priority' && ws.priority === 'low') {
            ws.priority = 'normal'
          }
          ws.governorAction = 'none'
          ws.governorNote = null
          ws.updatedAt = now
          restoredCount += 1

          project.governorEvents.unshift({
            id: `gov_${randomBytes(4).toString('hex')}`,
            ts: now,
            projectId: project.id,
            action: 'restored_workstream',
            targetWorkstreamId: ws.id,
            targetAgentId: ws.agentId,
            reason: `Restored the tasks of agent "${ws.agentId}" after the project resources were released.`,
            tokensUsedAtEvent: snapshotTokens,
            memoryBytesAtEvent: snapshotMemoryBytes,
          })
        }
      }

      if (project.governorEvents.length > 80) {
        project.governorEvents = project.governorEvents.slice(0, 80)
      }
      if (restoredCount > 0) {
        project.updatedAt = now
        await this.persist(projects)
      }
      return { project: this.toView(project), restoredCount }
    })
  }

  // ==========================================================================
  // PEER REVIEW MODULE FOR TASK PLANS & PRE-EXECUTION DOJO CONFLICT DETECTOR
  // ==========================================================================

  private analyzeTaskPlanConflictsAndQuality(
    project: OrchestrationProject,
    ws: AgentWorkstream,
    targetPaths: string[],
    proposedSteps: TaskPlanProposedStep[],
    requiredToolGroups: string[],
    excludeReviewId?: string,
  ): {
    detectedConflicts: DojoPlanConflictFinding[]
    conflictSeverity: 'none' | 'warning' | 'blocking'
    logicQualityScorePct: number
  } {
    const conflicts: DojoPlanConflictFinding[] = []
    const allProposedPaths = Array.from(
      new Set([
        ...targetPaths,
        ...proposedSteps
          .map((s) => (s.targetPath ? normalizeRepoPath(s.targetPath) : ''))
          .filter((p) => p && p !== '.'),
      ]),
    )

    // 1. Check against active peer workstream ownedPaths (path lease collisions)
    for (const peer of project.workstreams) {
      if (peer.id === ws.id || peer.status === 'done') continue
      for (const propPath of allProposedPaths) {
        for (const peerPat of peer.ownedPaths) {
          if (patternsOverlap(propPath, peerPat)) {
            conflicts.push({
              id: `cnf_${randomBytes(3).toString('hex')}`,
              kind: 'path_lease_collision',
              severity: 'blocking',
              targetPathOrResource: propPath,
              conflictingAgentId: peer.agentId,
              conflictingWorkstreamId: peer.id,
              description: `The planned path "${propPath}" collides with the exclusive write lock (ownedPaths: "${peerPat}") held by agent "${peer.agentName}" (${peer.agentId}).`,
              remediationHint: `Remove "${propPath}" from the plan targetPaths or ask agent "${peer.agentId}" to hand over the path during peer review.`,
            })
          }
        }
      }
    }

    // 2. Check against other active peer review task plans in the project
    for (const otherReview of project.peerReviews ?? []) {
      if (otherReview.id === excludeReviewId || otherReview.workstreamId === ws.id) continue
      if (otherReview.status === 'rejected') continue
      for (const propPath of allProposedPaths) {
        for (const otherPath of otherReview.targetPaths) {
          if (patternsOverlap(propPath, otherPath)) {
            conflicts.push({
              id: `cnf_${randomBytes(3).toString('hex')}`,
              kind: 'concurrent_peer_plan_collision',
              severity: 'blocking',
              targetPathOrResource: propPath,
              conflictingAgentId: otherReview.authorAgentId,
              conflictingWorkstreamId: otherReview.workstreamId,
              description: `The parallel task plan "${otherReview.planTitle}" (author: ${otherReview.authorAgentId}) also intends to modify "${otherPath}" in the Dojo.`,
              remediationHint: `Consolidate the changes in "${propPath}" into one workstream or set a sequential dependsOnWorkstreams dependency.`,
            })
          }
        }
      }
    }

    // 3. Check upstream workstream contracts that are still draft / needs_change
    for (const depRef of ws.dependsOnWorkstreams) {
      const upstream = project.workstreams.find((w) => w.id === depRef || w.agentId === depRef)
      if (!upstream) continue
      const unverifiedContracts = project.contracts.filter(
        (c) => c.ownerAgentId === upstream.agentId && (c.status === 'draft' || c.status === 'needs_change'),
      )
      for (const ctr of unverifiedContracts) {
        conflicts.push({
          id: `cnf_${randomBytes(3).toString('hex')}`,
          kind: 'unverified_contract_dependency',
          severity: 'warning',
          targetPathOrResource: `contract:${ctr.name}`,
          conflictingAgentId: upstream.agentId,
          conflictingWorkstreamId: upstream.id,
          description: `The workstream depends on contract "${ctr.name}" (${upstream.agentId}), which has status "${ctr.status}".`,
          remediationHint: `Ask agent "${upstream.agentId}" to verify and approve the contract before the Dojo run.`,
        })
      }
    }

    // 4. Check required tool groups vs workstream allowedToolGroups
    const allowedSet = new Set(ws.allowedToolGroups)
    for (const grp of requiredToolGroups) {
      if (grp && !allowedSet.has(grp)) {
        conflicts.push({
          id: `cnf_${randomBytes(3).toString('hex')}`,
          kind: 'missing_tool_group',
          severity: 'warning',
          targetPathOrResource: `toolGroup:${grp}`,
          conflictingAgentId: null,
          conflictingWorkstreamId: ws.id,
          description: `The plan requires the MCP tool group "${grp}", which is not mounted in the workstream allowedToolGroups.`,
          remediationHint: `Add the group "${grp}" to the workstream allowedToolGroups when approving the peer review.`,
        })
      }
    }

    const blockingCount = conflicts.filter((c) => c.severity === 'blocking').length
    const warningCount = conflicts.filter((c) => c.severity === 'warning').length
    const conflictSeverity: 'none' | 'warning' | 'blocking' =
      blockingCount > 0 ? 'blocking' : warningCount > 0 ? 'warning' : 'none'

    // Base logic score from structured step completeness, expected outcomes, and conflict deductions
    const stepsBonus = Math.min(20, proposedSteps.length * 5)
    const outcomeBonus = proposedSteps.every((s) => s.expectedOutcome.trim().length >= 5) ? 10 : 4
    const rawScore = 72 + stepsBonus + outcomeBonus - blockingCount * 22 - warningCount * 7
    const logicQualityScorePct = Math.max(20, Math.min(99, rawScore))

    return {
      detectedConflicts: conflicts,
      conflictSeverity,
      logicQualityScorePct,
    }
  }

  async listTaskPlanReviews(projectId: string): Promise<OrchestratorTaskPlanReview[]> {
    const project = await this.getProject(projectId)
    if (!project) return []
    return project.peerReviews ?? []
  }

  async submitTaskPlanForPeerReview(
    projectId: string,
    input: {
      workstreamId?: string
      authorAgentId: string
      authorAgentName?: string
      authorRole?: string
      authorSessionId?: string
      planTitle: string
      planSummary: string
      proposedSteps: Array<{
        stepNumber?: number
        action: string
        toolName?: string
        targetPath?: string | null
        expectedOutcome?: string
      }>
      targetPaths?: string[]
      requiredToolGroups?: string[]
      pinnedSkillSlugs?: string[]
      requiredApprovalsCount?: number
      assignedReviewerAgentIds?: string[]
    },
  ): Promise<{
    review: OrchestratorTaskPlanReview
    project: OrchestrationProjectView
  }> {
    const cleanTitle = input.planTitle.trim()
    const cleanSummary = input.planSummary.trim()
    const cleanAuthorId = input.authorAgentId.trim()
    if (!cleanTitle || !cleanSummary || !cleanAuthorId) {
      throw new Error('Give the plan author (authorAgentId), title (planTitle) and task plan summary.')
    }
    if (!Array.isArray(input.proposedSteps) || input.proposedSteps.length === 0) {
      throw new Error('A task plan for peer review must contain at least one proposed execution step.')
    }

    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project =
        projects.find((p) => p.id === projectId) ?? projects.find((p) => p.status === 'active') ?? projects[0]
      if (!project) {
        throw new Error(`No project "${projectId}" found.`)
      }

      const now = new Date().toISOString()
      let ws = input.workstreamId
        ? project.workstreams.find((w) => w.id === input.workstreamId)
        : project.workstreams.find((w) => w.agentId === cleanAuthorId || w.agentName === cleanAuthorId)

      if (!ws) {
        ws = {
          id: input.workstreamId || `ws_${randomBytes(4).toString('hex')}`,
          agentId: cleanAuthorId,
          agentName: input.authorAgentName?.trim() || cleanAuthorId,
          role: input.authorRole?.trim() || 'MCP specialist',
          goal: cleanTitle,
          status: 'idle',
          priority: 'normal',
          isCollaborativeWorkflow: true,
          governorAction: 'none',
          governorNote: null,
          ownedPaths: sanitizePathsList(input.targetPaths),
          readOnlyPaths: [],
          dependsOnWorkstreams: [],
          skillSlug: input.pinnedSkillSlugs?.[0] ?? null,
          allowedToolGroups:
            input.requiredToolGroups && input.requiredToolGroups.length > 0
              ? input.requiredToolGroups
              : ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sandbox'],
          boundSessionId: null,
          lastRunId: null,
          progressNote: 'Waiting for a peer review of the task plan.',
          deliverables: [],
          updatedAt: now,
        }
        project.workstreams.push(ws)
      }

      const normalizedSteps: TaskPlanProposedStep[] = input.proposedSteps.map((s, idx) => ({
        stepNumber: s.stepNumber ?? idx + 1,
        action: s.action.trim(),
        toolName: s.toolName?.trim() || 'fs_edit',
        targetPath: s.targetPath ? normalizeRepoPath(s.targetPath) : null,
        expectedOutcome: s.expectedOutcome?.trim() || 'Verified step with no regression in the Dojo',
      }))

      const targetPaths = sanitizePathsList(
        input.targetPaths && input.targetPaths.length > 0
          ? input.targetPaths
          : normalizedSteps.map((s) => s.targetPath ?? '').filter(Boolean),
      )
      const requiredToolGroups = Array.from(
        new Set((input.requiredToolGroups ?? ws.allowedToolGroups).map((g) => g.trim()).filter(Boolean)),
      )
      const pinnedSkillSlugs = Array.from(
        new Set((input.pinnedSkillSlugs ?? (ws.skillSlug ? [ws.skillSlug] : [])).map((s) => s.trim()).filter(Boolean)),
      )

      const defaultReviewers = project.workstreams
        .filter((peer) => peer.id !== ws!.id && peer.agentId.toLowerCase() !== cleanAuthorId.toLowerCase())
        .map((peer) => peer.agentId)
      const assignedReviewerAgentIds =
        input.assignedReviewerAgentIds && input.assignedReviewerAgentIds.length > 0
          ? Array.from(new Set(input.assignedReviewerAgentIds.map((r) => r.trim()).filter(Boolean)))
          : defaultReviewers.length > 0
            ? defaultReviewers
            : ['auditor-gamma', 'architect-alpha'].filter((id) => id !== cleanAuthorId)

      const existingIdx = project.peerReviews.findIndex((r) => r.workstreamId === ws!.id)
      const existingReview = existingIdx >= 0 ? project.peerReviews[existingIdx] : undefined

      const { detectedConflicts, conflictSeverity, logicQualityScorePct } = this.analyzeTaskPlanConflictsAndQuality(
        project,
        ws,
        targetPaths,
        normalizedSteps,
        requiredToolGroups,
        existingReview?.id,
      )

      const planSha256 = createHash('sha256')
        .update(
          JSON.stringify({
            projectId: project.id,
            workstreamId: ws.id,
            authorAgentId: cleanAuthorId,
            planTitle: cleanTitle,
            planSummary: cleanSummary,
            proposedSteps: normalizedSteps,
            targetPaths,
          }),
        )
        .digest('hex')

      const requiredApprovalsCount = Math.max(1, Math.min(5, input.requiredApprovalsCount ?? 1))
      const sameArray = (a: string[], b: string[]) => a.length === b.length && a.every((value, index) => value === b[index])
      if (
        existingReview &&
        existingReview.planSha256 === planSha256 &&
        existingReview.authorAgentId === cleanAuthorId &&
        existingReview.requiredApprovalsCount === requiredApprovalsCount &&
        sameArray(existingReview.requiredToolGroups, requiredToolGroups) &&
        sameArray(existingReview.pinnedSkillSlugs, pinnedSkillSlugs) &&
        sameArray(existingReview.assignedReviewerAgentIds, assignedReviewerAgentIds)
      ) {
        // Repeated identical plan: return the stored review unchanged. No new
        // version, message, timestamp or duplicate record.
        return { review: existingReview, project: this.toView(project) }
      }

      const review: OrchestratorTaskPlanReview = {
        id: existingReview?.id ?? `prv_${randomBytes(4).toString('hex')}`,
        projectId: project.id,
        workstreamId: ws.id,
        authorAgentId: cleanAuthorId,
        authorAgentName: input.authorAgentName?.trim() || ws.agentName,
        authorRole: input.authorRole?.trim() || ws.role,
        ...(input.authorSessionId || existingReview?.authorSessionId
          ? { authorSessionId: input.authorSessionId ?? existingReview?.authorSessionId }
          : {}),
        planTitle: cleanTitle,
        planSummary: cleanSummary,
        proposedSteps: normalizedSteps,
        targetPaths,
        requiredToolGroups,
        pinnedSkillSlugs,
        requiredApprovalsCount,
        assignedReviewerAgentIds,
        status: 'pending_review',
        planSha256,
        approvalReceiptSha256: null,
        logicQualityScorePct,
        conflictSeverity,
        detectedConflicts,
        signOffs: [],
        version: existingReview ? existingReview.version + 1 : 1,
        createdAt: existingReview?.createdAt ?? now,
        updatedAt: now,
      }

      if (existingIdx >= 0) {
        project.peerReviews[existingIdx] = review
      } else {
        project.peerReviews.unshift(review)
      }

      ws.progressNote = `Task plan "${cleanTitle}" v${review.version} awaits peer review (${assignedReviewerAgentIds.join(', ')}).`
      ws.updatedAt = now

      project.messages.unshift({
        id: `msg_${randomBytes(4).toString('hex')}`,
        ts: now,
        fromAgent: cleanAuthorId,
        toAgent: assignedReviewerAgentIds.join(', ') || 'all',
        kind: 'handoff',
        content: `[PEER REVIEW REQUIRED] Agent ${cleanAuthorId} submitted task plan "${cleanTitle}" (v${review.version}, steps: ${normalizedSteps.length}, logic score: ${logicQualityScorePct}%, conflicts: ${detectedConflicts.length}).`,
        relatedPaths: targetPaths,
        resolved: false,
        resolvedNote: null,
      })

      project.updatedAt = now
      await this.persist(projects)
      return { review, project: this.toView(project) }
    })
  }

  async signOffTaskPlanReview(
    projectId: string,
    reviewId: string,
    input: {
      reviewerAgentId: string
      reviewerAgentName?: string
      reviewerRole?: string
      decision: 'approved' | 'changes_requested' | 'rejected'
      logicQualityRatingPct?: number
      comments: string
      suggestedPathAdjustments?: string[]
      resolveBlockingPathConflicts?: boolean
    },
  ): Promise<{
    review: OrchestratorTaskPlanReview
    project: OrchestrationProjectView
  }> {
    const cleanReviewer = input.reviewerAgentId.trim()
    const cleanComments = input.comments.trim()
    if (!cleanReviewer || !cleanComments) {
      throw new Error('Give the reviewer id (reviewerAgentId) and the verification comment (comments).')
    }

    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project =
        projects.find((p) => p.id === projectId) ?? projects.find((p) => p.status === 'active') ?? projects[0]
      if (!project) {
        throw new Error(`No project "${projectId}" found.`)
      }

      const review = project.peerReviews.find((r) => r.id === reviewId || r.workstreamId === reviewId)
      if (!review) {
        throw new Error(`No peer review task plan "${reviewId}" found.`)
      }

      if (cleanReviewer.toLowerCase() === review.authorAgentId.toLowerCase()) {
        throw new Error(
          `SELF_SIGNOFF_FORBIDDEN: agent "${cleanReviewer}" cannot approve its own task plan; a sign-off from another team agent (peer review) is required.`,
        )
      }

      const now = new Date().toISOString()
      const ws = project.workstreams.find((w) => w.id === review.workstreamId)
      const reviewerWs = project.workstreams.find((w) => w.agentId.toLowerCase() === cleanReviewer.toLowerCase())

      const suggestedPaths = sanitizePathsList(input.suggestedPathAdjustments)

      // If reviewer approves with path adjustments or requests automatic conflict resolution, update targetPaths and re-run conflict detector
      if (suggestedPaths.length > 0 && input.decision === 'approved') {
        review.targetPaths = suggestedPaths
        if (ws) {
          ws.ownedPaths = suggestedPaths
          ws.updatedAt = now
        }
      } else if (input.resolveBlockingPathConflicts && ws) {
        // Remove paths that collide with peer ownedPaths from review.targetPaths & ws.ownedPaths and move to readOnlyPaths
        const collidingPaths = new Set(
          review.detectedConflicts.filter((c) => c.severity === 'blocking').map((c) => c.targetPathOrResource),
        )
        if (collidingPaths.size > 0) {
          review.targetPaths = review.targetPaths.filter((p) => !collidingPaths.has(p))
          for (const step of review.proposedSteps) {
            if (step.targetPath && collidingPaths.has(normalizeRepoPath(step.targetPath))) {
              step.targetPath = null
            }
          }
          ws.ownedPaths = ws.ownedPaths.filter((p) => !collidingPaths.has(p))
          for (const colPath of collidingPaths) {
            if (!ws.readOnlyPaths.includes(colPath)) ws.readOnlyPaths.push(colPath)
          }
          ws.updatedAt = now
        }
      }

      if (ws) {
        // Ensure any requiredToolGroups approved by peer review are mounted on the workstream
        if (input.decision === 'approved') {
          ws.allowedToolGroups = Array.from(new Set([...ws.allowedToolGroups, ...review.requiredToolGroups]))
        }
        const rechecked = this.analyzeTaskPlanConflictsAndQuality(
          project,
          ws,
          review.targetPaths,
          review.proposedSteps,
          review.requiredToolGroups,
          review.id,
        )
        review.detectedConflicts = rechecked.detectedConflicts
        review.conflictSeverity = rechecked.conflictSeverity
        review.logicQualityScorePct = rechecked.logicQualityScorePct
      }

      const rating = Math.max(
        10,
        Math.min(100, input.logicQualityRatingPct ?? (input.decision === 'approved' ? 94 : 62)),
      )
      const signatureSha256 = createHash('sha256')
        .update(`${review.planSha256}:${cleanReviewer}:${input.decision}:${rating}:${now}`)
        .digest('hex')

      const signOff: TaskPlanPeerSignOff = {
        id: `sig_${randomBytes(4).toString('hex')}`,
        reviewerAgentId: cleanReviewer,
        reviewerAgentName: input.reviewerAgentName?.trim() || reviewerWs?.agentName || cleanReviewer,
        reviewerRole: input.reviewerRole?.trim() || reviewerWs?.role || 'Peer Reviewer Agent',
        decision: input.decision,
        logicQualityRatingPct: rating,
        comments: cleanComments,
        suggestedPathAdjustments: suggestedPaths,
        signatureSha256,
        signedAt: now,
      }

      // Replace previous sign-off by same reviewer if re-signing
      review.signOffs = [
        ...review.signOffs.filter((s) => s.reviewerAgentId.toLowerCase() !== cleanReviewer.toLowerCase()),
        signOff,
      ]

      // Blend reviewer ratings into logicQualityScorePct
      const avgReviewerRating =
        review.signOffs.reduce((acc, s) => acc + s.logicQualityRatingPct, 0) / review.signOffs.length
      review.logicQualityScorePct = Math.round((review.logicQualityScorePct + avgReviewerRating) / 2)

      const approvedSignOffs = review.signOffs.filter((s) => s.decision === 'approved')
      const hasRejection = review.signOffs.some((s) => s.decision === 'rejected')
      const hasChangesReq = review.signOffs.some((s) => s.decision === 'changes_requested')
      const blockingRemaining = review.detectedConflicts.filter((c) => c.severity === 'blocking').length

      if (hasRejection) {
        review.status = 'rejected'
        review.approvalReceiptSha256 = null
      } else if (hasChangesReq) {
        review.status = 'changes_requested'
        review.approvalReceiptSha256 = null
      } else if (approvedSignOffs.length >= review.requiredApprovalsCount && blockingRemaining === 0) {
        review.status = 'approved'
        review.approvalReceiptSha256 = createHash('sha256')
          .update(
            `${review.planSha256}:${approvedSignOffs
              .map((s) => s.signatureSha256)
              .sort()
              .join('|')}`,
          )
          .digest('hex')
      } else {
        review.status = 'pending_review'
        review.approvalReceiptSha256 = null
      }

      review.updatedAt = now
      if (ws) {
        ws.progressNote =
          review.status === 'approved'
            ? `Task plan approved in peer review (SHA-256: ${review.approvalReceiptSha256?.slice(0, 12)}...): ready to run in Dojo.`
            : `Peer Review (${cleanReviewer} → ${input.decision}): ${cleanComments}`
        ws.updatedAt = now
      }

      project.messages.unshift({
        id: `msg_${randomBytes(4).toString('hex')}`,
        ts: now,
        fromAgent: cleanReviewer,
        toAgent: review.authorAgentId,
        kind: 'directive',
        content: `[PEER REVIEW ${input.decision.toUpperCase()}] Plan "${review.planTitle}" — decision: ${input.decision} (logic score: ${rating}%). ${cleanComments}`,
        relatedPaths: review.targetPaths,
        resolved: review.status === 'approved',
        resolvedNote: review.approvalReceiptSha256 ? `Approval Receipt SHA-256: ${review.approvalReceiptSha256}` : null,
      })

      project.updatedAt = now
      await this.persist(projects)
      return { review, project: this.toView(project) }
    })
  }

  async evaluateDojoLaunchGate(
    projectId: string,
    workstreamId: string,
  ): Promise<{
    allowed: boolean
    reason?: string
    activeReview: OrchestratorTaskPlanReview | null
  }> {
    const project = await this.getProject(projectId)
    if (!project) {
      return {
        allowed: false,
        reason: `No project "${projectId}" found.`,
        activeReview: null,
      }
    }
    const ws = project.workstreams.find((w) => w.id === workstreamId)
    if (!ws) {
      return {
        allowed: false,
        reason: `No workstream "${workstreamId}" found.`,
        activeReview: null,
      }
    }

    const activeReview =
      project.peerReviews.find((r) => r.workstreamId === ws.id) ??
      project.peerReviews.find((r) => r.authorAgentId === ws.agentId) ??
      null

    if (!activeReview) {
      if (project.requirePeerReviewSignOff) {
        return {
          allowed: false,
          reason: `PEER_REVIEW_SIGNOFF_REQUIRED: project "${project.name}" requires another agent to submit and approve a task plan (peer review) before workstream "${ws.agentId}" runs in the Dojo.`,
          activeReview: null,
        }
      }
      return { allowed: true, activeReview: null }
    }

    if (activeReview.status !== 'approved') {
      const approvedCount = activeReview.signOffs.filter((s) => s.decision === 'approved').length
      const blockingCount = activeReview.detectedConflicts.filter((c) => c.severity === 'blocking').length
      return {
        allowed: false,
        reason: `PEER_REVIEW_SIGNOFF_REQUIRED: task plan "${activeReview.planTitle}" for agent "${ws.agentId}" has status "${activeReview.status}" (approval sign-offs: ${approvedCount}/${activeReview.requiredApprovalsCount}, blocking Dojo conflicts: ${blockingCount}). A sign-off from the reviewing agent is required (${activeReview.assignedReviewerAgentIds.join(', ')}).`,
        activeReview,
      }
    }

    return { allowed: true, activeReview }
  }
}
