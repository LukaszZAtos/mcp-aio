import * as d3 from 'd3'
import {
  Activity,
  Anchor,
  ArrowUpRight,
  Crosshair,
  Flame,
  GitBranch,
  Layers,
  Link2,
  Maximize2,
  Move,
  Network,
  Pause,
  Pin,
  Play,
  Route,
  Sparkles,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { formatTimestamp } from '../lib/api'
import type {
  GraphEntityKind,
  GraphFullTextHit,
  KnowledgeEdge,
  KnowledgeNode,
  MemoryRecord,
} from '../types'

export type GraphDiagramMode = 'facts-skills' | 'all' | 'semantic-clusters'
export type GraphPulseMode = 'adaptive' | 'all' | 'off'
export type ForcePhysicsPreset = 'balanced' | 'clustered' | 'expansive'
export type SemanticClusterLayoutStyle = 'force-hulls' | 'dendrogram'

export interface SemanticSkillSubCluster {
  id: string
  skillRef: string | null
  label: string
  traceRefs: string[]
  memoryRefs: string[]
  memberRefs: string[]
}

export interface SemanticClusterGroup {
  id: string
  domainKey: string
  label: string
  shortLabel: string
  color: string
  description: string
  skillsCount: number
  tracesCount: number
  memoriesCount: number
  otherCount: number
  totalNodes: number
  cohesionScore: number
  dominantKeywords: string[]
  memberRefs: string[]
  subClusters: SemanticSkillSubCluster[]
}

export interface HierarchicalClusterLink {
  id: string
  source: string
  target: string
  clusterId: string
  color: string
}

interface SemanticDomainArchetype {
  domainKey: string
  label: string
  shortLabel: string
  color: string
  description: string
  keywords: string[]
}

const SEMANTIC_DOMAIN_ARCHETYPES: SemanticDomainArchetype[] = [
  {
    domainKey: 'security-audit',
    label: 'Bezpieczeństwo, Audyt & Guardrails',
    shortLabel: 'Bezpieczeństwo & Audyt',
    color: 'var(--chart-5)',
    description: 'Skille weryfikacji uprawnień, polityk RBAC, izolacji sandboxów i ślady audytowe.',
    keywords: [
      'security',
      'audit',
      'guardrail',
      'policy',
      'auth',
      'sandbox',
      'cve',
      'token',
      'secret',
      'permission',
      'rbac',
      'bezpiecze',
      'audyt',
      'uprawnie',
      'izolac',
    ],
  },
  {
    domainKey: 'mcp-tools-bridge',
    label: 'Mosty MCP, Narzędzia & Integracje',
    shortLabel: 'Mosty MCP & Narzędzia',
    color: 'var(--chart-1)',
    description: 'Skille wywołań narzędzi MCP, mostów JSON-RPC 2.0, katalogów wtyczek i telemetrii transportu.',
    keywords: [
      'mcp',
      'bridge',
      'tool',
      'plugin',
      'server',
      'json-rpc',
      'catalog',
      'stdio',
      'sse',
      'transport',
      'rpc',
      'narzedz',
      'serwer',
      'most',
    ],
  },
  {
    domainKey: 'memory-rag-graph',
    label: 'Pamięć Grafowa, RAG & Indeksowanie',
    shortLabel: 'Pamięć Grafowa & RAG',
    color: 'var(--chart-3)',
    description: 'Skille zarządzania pamięcią trwałą, grafem wiedzy, odzyskiwaniem cache i wyszukiwaniem hybrydowym.',
    keywords: [
      'memory',
      'graph',
      'rag',
      'sqlite',
      'fts',
      'embedding',
      'vector',
      'sweeper',
      'knowledge',
      'context',
      'cache',
      'recovery',
      'quantum',
      'pamiec',
      'graf',
      'wiedz',
    ],
  },
  {
    domainKey: 'orchestration-swarm',
    label: 'Orkiestracja, Swarm & Przepływy',
    shortLabel: 'Orkiestracja & Swarm',
    color: 'var(--chart-2)',
    description: 'Skille koordynacji wieloagentowej, delegowania zadań, routingu DAG i negocjacji Swarm.',
    keywords: [
      'swarm',
      'orchestrat',
      'workflow',
      'task',
      'handover',
      'agent',
      'router',
      'delegate',
      'session',
      'plan',
      'negotiation',
      'orkiestr',
      'zadani',
      'przeplyw',
    ],
  },
  {
    domainKey: 'evals-self-improvement',
    label: 'Ewaluacje, Refleksja & Samodoskonalenie',
    shortLabel: 'Ewaluacje & Refleksja',
    color: 'var(--chart-2)',
    description: 'Skille samodoskonalenia, benchmarków jakości, analizy błędów wykonania i pętli refleksji.',
    keywords: [
      'eval',
      'benchmark',
      'reflect',
      'dojo',
      'skill',
      'test',
      'score',
      'timeline',
      'replay',
      'trace',
      'self-improvement',
      'ewaluac',
      'refleksj',
      'slad',
    ],
  },
]

function normalizeTokenText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function computeHierarchicalSemanticClusters(
  nodes: KnowledgeNode[],
  edges: KnowledgeEdge[],
  memoriesByKey?: Map<string, MemoryRecord>,
): {
  clusters: SemanticClusterGroup[]
  clusterByNodeRef: Map<string, SemanticClusterGroup>
  subClusterByNodeRef: Map<string, SemanticSkillSubCluster>
  hierarchicalLinks: HierarchicalClusterLink[]
} {
  const nodeByRef = new Map<string, KnowledgeNode>()
  for (const n of nodes) nodeByRef.set(n.ref, n)

  // Build undirected adjacency map across visible edges
  const adj = new Map<string, Set<string>>()
  for (const n of nodes) adj.set(n.ref, new Set())
  for (const e of edges) {
    const from = `${e.fromKind}:${e.fromId}`
    const to = `${e.toKind}:${e.toId}`
    if (nodeByRef.has(from) && nodeByRef.has(to) && from !== to) {
      adj.get(from)?.add(to)
      adj.get(to)?.add(from)
    }
  }

  // Extract rich semantic corpus per node (including connected memory tags and 1-hop context)
  const getNodeSemanticCorpus = (node: KnowledgeNode): string => {
    const parts: string[] = [node.id, node.label, node.subtitle, node.kind]
    if (node.kind === 'memory' && memoriesByKey) {
      const mem = memoriesByKey.get(node.id)
      if (mem) {
        if (Array.isArray(mem.tags)) parts.push(...mem.tags)
        parts.push(mem.value.slice(0, 160))
      }
    }
    for (const nbRef of adj.get(node.ref) ?? []) {
      const nb = nodeByRef.get(nbRef)
      if (!nb) continue
      parts.push(nb.id, nb.label)
      if (nb.kind === 'memory' && memoriesByKey) {
        const mem = memoriesByKey.get(nb.id)
        if (mem && Array.isArray(mem.tags)) {
          parts.push(...mem.tags)
        }
      }
    }
    return normalizeTokenText(parts.join(' '))
  }

  const scoreCorpusAgainstDomain = (
    corpus: string,
    kind: GraphEntityKind,
    archetype: SemanticDomainArchetype,
  ): { score: number; matchedKeywords: string[] } => {
    let score = 0
    const matchedKeywords: string[] = []
    for (const kw of archetype.keywords) {
      if (corpus.includes(kw)) {
        score += kw.length >= 5 ? 3 : 2
        matchedKeywords.push(kw)
      }
    }
    if (kind === 'memory' && archetype.domainKey === 'memory-rag-graph') score += 1
    if (kind === 'trace' && archetype.domainKey === 'evals-self-improvement') score += 1
    if ((kind === 'task' || kind === 'handover') && archetype.domainKey === 'orchestration-swarm') score += 1.5
    if ((kind === 'eval' || kind === 'reflection') && archetype.domainKey === 'evals-self-improvement') score += 1.5
    return { score, matchedKeywords }
  }

  const pickBestArchetype = (
    node: KnowledgeNode,
    fallbackIndex: number,
  ): { archetype: SemanticDomainArchetype; matchedKeywords: string[] } => {
    const corpus = getNodeSemanticCorpus(node)
    let best = SEMANTIC_DOMAIN_ARCHETYPES[fallbackIndex % SEMANTIC_DOMAIN_ARCHETYPES.length]!
    let bestScore = -1
    let bestMatched: string[] = []

    for (const arch of SEMANTIC_DOMAIN_ARCHETYPES) {
      const { score, matchedKeywords } = scoreCorpusAgainstDomain(corpus, node.kind, arch)
      if (score > bestScore) {
        bestScore = score
        best = arch
        bestMatched = matchedKeywords
      }
    }
    return { archetype: best, matchedKeywords: bestMatched }
  }

  // 1. Classify all skill nodes first as primary semantic anchors
  const skillNodes = nodes.filter((n) => n.kind === 'skill')
  const skillDomainMap = new Map<string, SemanticDomainArchetype>()
  const domainKeywordsAcc = new Map<string, Set<string>>()

  skillNodes.forEach((sk, idx) => {
    const { archetype, matchedKeywords } = pickBestArchetype(sk, idx)
    skillDomainMap.set(sk.ref, archetype)
    const kwSet = domainKeywordsAcc.get(archetype.domainKey) ?? new Set<string>()
    for (const kw of matchedKeywords) kwSet.add(kw)
    domainKeywordsAcc.set(archetype.domainKey, kwSet)
  })

  // 2. Associate execution traces and supporting nodes with their closest connected skill (1-hop or 2-hop) or semantic domain
  const nodeAssignedSkillRef = new Map<string, string>()
  const nodeAssignedArchetype = new Map<string, SemanticDomainArchetype>()

  for (const sk of skillNodes) {
    nodeAssignedSkillRef.set(sk.ref, sk.ref)
    nodeAssignedArchetype.set(sk.ref, skillDomainMap.get(sk.ref)!)
  }

  nodes.forEach((node, idx) => {
    if (node.kind === 'skill') return

    // Check 1-hop neighbor skills
    const directNeighbors = Array.from(adj.get(node.ref) ?? [])
    const directSkillRef = directNeighbors.find((r) => skillDomainMap.has(r))
    if (directSkillRef) {
      nodeAssignedSkillRef.set(node.ref, directSkillRef)
      nodeAssignedArchetype.set(node.ref, skillDomainMap.get(directSkillRef)!)
      return
    }

    // Check 2-hop neighbor skills (e.g. trace -> session/run/memory -> skill)
    let twoHopSkillRef: string | undefined
    for (const midRef of directNeighbors) {
      const secondHop = Array.from(adj.get(midRef) ?? [])
      const found = secondHop.find((r) => skillDomainMap.has(r))
      if (found) {
        twoHopSkillRef = found
        break
      }
    }
    if (twoHopSkillRef) {
      nodeAssignedSkillRef.set(node.ref, twoHopSkillRef)
      nodeAssignedArchetype.set(node.ref, skillDomainMap.get(twoHopSkillRef)!)
      return
    }

    // Otherwise assign by semantic corpus similarity, and pair with a skill in that domain if one exists
    const { archetype, matchedKeywords } = pickBestArchetype(node, idx)
    nodeAssignedArchetype.set(node.ref, archetype)
    const kwSet = domainKeywordsAcc.get(archetype.domainKey) ?? new Set<string>()
    for (const kw of matchedKeywords) kwSet.add(kw)
    domainKeywordsAcc.set(archetype.domainKey, kwSet)

    const domainSkill = skillNodes.find(
      (sk) => skillDomainMap.get(sk.ref)?.domainKey === archetype.domainKey,
    )
    if (domainSkill) {
      nodeAssignedSkillRef.set(node.ref, domainSkill.ref)
    }
  })

  // 3. Assemble hierarchical semantic clusters and skill sub-clusters
  const clustersByDomain = new Map<string, KnowledgeNode[]>()
  for (const node of nodes) {
    const arch = nodeAssignedArchetype.get(node.ref) ?? SEMANTIC_DOMAIN_ARCHETYPES[0]!
    const list = clustersByDomain.get(arch.domainKey) ?? []
    list.push(node)
    clustersByDomain.set(arch.domainKey, list)
  }

  const clusters: SemanticClusterGroup[] = []
  const clusterByNodeRef = new Map<string, SemanticClusterGroup>()
  const subClusterByNodeRef = new Map<string, SemanticSkillSubCluster>()
  const hierarchicalLinks: HierarchicalClusterLink[] = []

  for (const arch of SEMANTIC_DOMAIN_ARCHETYPES) {
    const memberNodes = clustersByDomain.get(arch.domainKey) ?? []
    if (memberNodes.length === 0) continue

    const memberRefSet = new Set(memberNodes.map((n) => n.ref))
    const domainSkills = memberNodes.filter((n) => n.kind === 'skill')
    const domainTraces = memberNodes.filter((n) => n.kind === 'trace')
    const domainMemories = memberNodes.filter((n) => n.kind === 'memory')
    const otherNodes = memberNodes.filter(
      (n) => n.kind !== 'skill' && n.kind !== 'trace' && n.kind !== 'memory',
    )

    // Build Level-2 skill sub-clusters
    const subClusters: SemanticSkillSubCluster[] = []
    const assignedInSubCluster = new Set<string>()

    for (const sk of domainSkills) {
      const childNodes = memberNodes.filter(
        (n) => n.ref !== sk.ref && nodeAssignedSkillRef.get(n.ref) === sk.ref,
      )
      const subMemberRefs = [sk.ref, ...childNodes.map((c) => c.ref)]
      for (const r of subMemberRefs) assignedInSubCluster.add(r)

      const subCluster: SemanticSkillSubCluster = {
        id: `subcluster:${arch.domainKey}:${sk.id}`,
        skillRef: sk.ref,
        label: sk.label,
        traceRefs: childNodes.filter((c) => c.kind === 'trace').map((c) => c.ref),
        memoryRefs: childNodes.filter((c) => c.kind === 'memory').map((c) => c.ref),
        memberRefs: subMemberRefs,
      }
      subClusters.push(subCluster)
      for (const r of subMemberRefs) subClusterByNodeRef.set(r, subCluster)

      // Add hierarchical links from parent skill to its child traces & facts
      for (const child of childNodes) {
        hierarchicalLinks.push({
          id: `hier-${sk.ref}-${child.ref}`,
          source: sk.ref,
          target: child.ref,
          clusterId: `cluster:${arch.domainKey}`,
          color: arch.color,
        })
      }
    }

    // Any remaining nodes in the domain without a dedicated skill parent form a domain trace sub-cluster
    const unassignedNodes = memberNodes.filter((n) => !assignedInSubCluster.has(n.ref))
    if (unassignedNodes.length > 0) {
      const anchorNode = unassignedNodes[0]!
      const fallbackSub: SemanticSkillSubCluster = {
        id: `subcluster:${arch.domainKey}:traces`,
        skillRef: anchorNode.kind === 'skill' ? anchorNode.ref : null,
        label: `${arch.shortLabel} (Ślady & Fakty)`,
        traceRefs: unassignedNodes.filter((c) => c.kind === 'trace').map((c) => c.ref),
        memoryRefs: unassignedNodes.filter((c) => c.kind === 'memory').map((c) => c.ref),
        memberRefs: unassignedNodes.map((c) => c.ref),
      }
      subClusters.push(fallbackSub)
      for (const n of unassignedNodes) {
        subClusterByNodeRef.set(n.ref, fallbackSub)
        if (n.ref !== anchorNode.ref) {
          hierarchicalLinks.push({
            id: `hier-${anchorNode.ref}-${n.ref}`,
            source: anchorNode.ref,
            target: n.ref,
            clusterId: `cluster:${arch.domainKey}`,
            color: arch.color,
          })
        }
      }
    }

    // Connect multiple skills in the same semantic cluster with a backbone link
    if (domainSkills.length > 1) {
      for (let i = 1; i < domainSkills.length; i += 1) {
        hierarchicalLinks.push({
          id: `hier-skill-backbone-${domainSkills[0]!.ref}-${domainSkills[i]!.ref}`,
          source: domainSkills[0]!.ref,
          target: domainSkills[i]!.ref,
          clusterId: `cluster:${arch.domainKey}`,
          color: arch.color,
        })
      }
    }

    // Count internal edges for cohesion score
    let internalEdges = 0
    for (const e of edges) {
      const from = `${e.fromKind}:${e.fromId}`
      const to = `${e.toKind}:${e.toId}`
      if (memberRefSet.has(from) && memberRefSet.has(to)) {
        internalEdges += 1
      }
    }

    const cohesionScore = Math.min(
      99,
      Math.max(
        64,
        Math.round(64 + internalEdges * 7 + domainSkills.length * 6 + domainTraces.length * 4),
      ),
    )

    const matchedKws = Array.from(domainKeywordsAcc.get(arch.domainKey) ?? [])
    const dominantKeywords =
      matchedKws.length > 0 ? matchedKws.slice(0, 4) : arch.keywords.slice(0, 3)

    const clusterGroup: SemanticClusterGroup = {
      id: `cluster:${arch.domainKey}`,
      domainKey: arch.domainKey,
      label: arch.label,
      shortLabel: arch.shortLabel,
      color: arch.color,
      description: arch.description,
      skillsCount: domainSkills.length,
      tracesCount: domainTraces.length,
      memoriesCount: domainMemories.length,
      otherCount: otherNodes.length,
      totalNodes: memberNodes.length,
      cohesionScore,
      dominantKeywords,
      memberRefs: memberNodes.map((n) => n.ref),
      subClusters,
    }

    clusters.push(clusterGroup)
    for (const n of memberNodes) {
      clusterByNodeRef.set(n.ref, clusterGroup)
    }
  }

  return {
    clusters,
    clusterByNodeRef,
    subClusterByNodeRef,
    hierarchicalLinks,
  }
}

function computeSmoothClusterHullPath(
  points: Array<[number, number]>,
  padding = 34,
): { pathD: string; centerX: number; centerY: number; topY: number } {
  if (points.length === 0) {
    return { pathD: '', centerX: 0, centerY: 0, topY: 0 }
  }

  let sumX = 0
  let sumY = 0
  let minY = Infinity
  for (const [px, py] of points) {
    sumX += px
    sumY += py
    if (py < minY) minY = py
  }
  const centerX = sumX / points.length
  const centerY = sumY / points.length

  // Generate padded perimeter sample points around every node so d3.polygonHull always has >= 3 non-collinear points
  const expandedPoints: Array<[number, number]> = []
  const radialSteps = 8
  for (const [px, py] of points) {
    for (let i = 0; i < radialSteps; i += 1) {
      const angle = (i / radialSteps) * Math.PI * 2
      expandedPoints.push([
        px + Math.cos(angle) * padding,
        py + Math.sin(angle) * padding,
      ])
    }
  }

  const hull = d3.polygonHull(expandedPoints)
  if (!hull || hull.length < 3) {
    const r = padding
    return {
      pathD: `M ${(centerX - r).toFixed(1)},${centerY.toFixed(1)} a ${r},${r} 0 1,0 ${(r * 2).toFixed(1)},0 a ${r},${r} 0 1,0 ${(-r * 2).toFixed(1)},0`,
      centerX,
      centerY,
      topY: centerY - r,
    }
  }

  const closedCurve = d3.line<[number, number]>().curve(d3.curveCatmullRomClosed.alpha(0.5))
  return {
    pathD: closedCurve(hull) ?? '',
    centerX,
    centerY,
    topY: minY - padding,
  }
}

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
  memoriesByKey?: Map<string, MemoryRecord>
  searchHitByRef?: Map<string, GraphFullTextHit>
  timelineStepRefSet?: Set<string>
  activeFilterTags?: string[]
  highlightedPathEdgeIds?: Set<string>
  highlightedPathNodeRefs?: Set<string>
  selectedClusterId?: string | null
  onSelectClusterId?: (clusterId: string | null) => void
  onQuickLinkFromSelected?: (targetRef: string) => void
  onNavigateEntity?: (kind: GraphEntityKind, id: string) => void
}

interface SimNode extends d3.SimulationNodeDatum {
  ref: string
  kind: GraphEntityKind
  id: string
  label: string
  subtitle: string
  updatedAt: string
  degree: number
  pinned?: boolean
  clusterId?: string
  clusterColor?: string
  clusterShortLabel?: string
  targetClusterX?: number
  targetClusterY?: number
}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  id: string
  source: string | SimNode
  target: string | SimNode
  relation: string
  note: string | null
  indirect: boolean
  bridgeLabel?: string
  curvatureSign: number
  isHierarchicalClusterLink?: boolean
  clusterColor?: string
}

interface CachedNodePhysics {
  x: number
  y: number
  vx: number
  vy: number
  fx: number | null
  fy: number | null
}

interface ConnectedNeighborItem {
  neighborRef: string
  neighborKind: GraphEntityKind
  neighborLabel: string
  relation: string
  direction: 'out' | 'in'
  indirect: boolean
  note: string | null
}

interface InteractiveTooltipState {
  x: number
  y: number
  node: SimNode
  pinned: boolean
}

interface ActiveDragStatus {
  ref: string
  label: string
  kind: GraphEntityKind
  x: number
  y: number
  neighborsCount: number
  clusterDragActive: boolean
}

interface GraphTransitionTelemetry {
  enteredCount: number
  exitedCount: number
  activePathEdgesCount: number
}

const KIND_LABELS: Record<GraphEntityKind, string> = {
  memory: 'Fakt (pamięć)',
  skill: 'Skill',
  trace: 'Ślad wykonania',
  reflection: 'Refleksja',
  eval: 'Ewaluacja',
  task: 'Zadanie',
  run: 'Uruchomienie',
  session: 'Sesja',
  handover: 'Handover',
}

export const KIND_DOT_CLASS: Record<GraphEntityKind, string> = {
  skill: 'bg-blue-500',
  memory: 'bg-emerald-500',
  reflection: 'bg-amber-500',
  eval: 'bg-violet-500',
  trace: 'bg-red-500',
  task: 'bg-cyan-500',
  run: 'bg-indigo-500',
  session: 'bg-slate-500',
  handover: 'bg-pink-500',
}

const TOOLTIP_WIDTH = 316
const TOOLTIP_HEIGHT = 286

function computeQuadraticEdgeArc(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  curvatureSign: number,
  targetRadius = 15,
): {
  pathD: string
  labelX: number
  labelY: number
  ctrlX: number
  ctrlY: number
  clippedTx: number
  clippedTy: number
} {
  const dx = tx - sx
  const dy = ty - sy
  const dist = Math.max(1, Math.hypot(dx, dy))
  const normX = dx / dist
  const normY = dy / dist

  // Offset target endpoint by node perimeter radius so arrowhead lands cleanly on node boundary
  const effectiveOffset = Math.min(dist * 0.38, targetRadius)
  const clippedTx = tx - normX * effectiveOffset
  const clippedTy = ty - normY * effectiveOffset

  const midX = (sx + clippedTx) / 2
  const midY = (sy + clippedTy) / 2

  // Subtle perpendicular offset for smooth quadratic Bézier curvature
  const curveMagnitude = Math.min(26, dist * 0.12) * curvatureSign
  const perpX = -normY * curveMagnitude
  const perpY = normX * curveMagnitude

  const ctrlX = midX + perpX
  const ctrlY = midY + perpY

  // Midpoint on quadratic Bézier at t = 0.5
  const labelX = 0.25 * sx + 0.5 * ctrlX + 0.25 * clippedTx
  const labelY = 0.25 * sy + 0.5 * ctrlY + 0.25 * clippedTy - 4

  return {
    pathD: `M ${sx.toFixed(1)},${sy.toFixed(1)} Q ${ctrlX.toFixed(1)},${ctrlY.toFixed(1)} ${clippedTx.toFixed(1)},${clippedTy.toFixed(1)}`,
    labelX,
    labelY,
    ctrlX,
    ctrlY,
    clippedTx,
    clippedTy,
  }
}

function evaluateQuadraticBezierPoint(
  sx: number,
  sy: number,
  cx: number,
  cy: number,
  tx: number,
  ty: number,
  t: number,
): { x: number; y: number } {
  const inv = 1 - t
  return {
    x: inv * inv * sx + 2 * inv * t * cx + t * t * tx,
    y: inv * inv * sy + 2 * inv * t * cy + t * t * ty,
  }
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
  memoriesByKey,
  searchHitByRef,
  timelineStepRefSet,
  activeFilterTags = [],
  highlightedPathEdgeIds,
  highlightedPathNodeRefs,
  selectedClusterId: controlledSelectedClusterId,
  onSelectClusterId,
  onQuickLinkFromSelected,
  onNavigateEntity,
}: D3FactSkillGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const simulationRef = useRef<d3.Simulation<SimNode, SimLink> | null>(null)
  const nodePhysicsCacheRef = useRef<Map<string, CachedNodePhysics>>(new Map())
  const prevRenderedNodeRefsRef = useRef<Set<string>>(new Set())
  const hoverCloseTimerRef = useRef<number | null>(null)
  const isHoveringTooltipCardRef = useRef<boolean>(false)
  const tickCounterRef = useRef<number>(0)

  const [dimensions, setDimensions] = useState({ width: 720, height: 460 })
  const [pulseMode, setPulseMode] = useState<GraphPulseMode>('adaptive')
  const [physicsPreset, setPhysicsPreset] = useState<ForcePhysicsPreset>('balanced')
  const [clusterLayoutStyle, setClusterLayoutStyle] = useState<SemanticClusterLayoutStyle>('force-hulls')
  const [internalSelectedClusterId, setInternalSelectedClusterId] = useState<string | null>(null)
  const [pinOnDrag, setPinOnDrag] = useState<boolean>(true)
  const [clusterDragMode, setClusterDragMode] = useState<boolean>(false)
  const [isSimulationPaused, setIsSimulationPaused] = useState<boolean>(false)
  const [simulationAlphaPct, setSimulationAlphaPct] = useState<number>(0)
  const [pinnedRefs, setPinnedRefs] = useState<string[]>([])
  const [activeDrag, setActiveDrag] = useState<ActiveDragStatus | null>(null)
  const [hoveredRef, setHoveredRef] = useState<string | null>(null)
  const [egoSpotlightRef, setEgoSpotlightRef] = useState<string | null>(null)
  const [tooltip, setTooltip] = useState<InteractiveTooltipState | null>(null)
  const [transitionTelemetry, setTransitionTelemetry] = useState<GraphTransitionTelemetry>({
    enteredCount: 0,
    exitedCount: 0,
    activePathEdgesCount: 0,
  })

  const selectedClusterId =
    controlledSelectedClusterId !== undefined ? controlledSelectedClusterId : internalSelectedClusterId

  const handleSelectCluster = useCallback(
    (clusterId: string | null) => {
      if (onSelectClusterId) {
        onSelectClusterId(clusterId)
      } else {
        setInternalSelectedClusterId(clusterId)
      }
    },
    [onSelectClusterId],
  )

  const pinOnDragRef = useRef<boolean>(pinOnDrag)
  pinOnDragRef.current = pinOnDrag
  const clusterDragModeRef = useRef<boolean>(clusterDragMode)
  clusterDragModeRef.current = clusterDragMode
  const isSimulationPausedRef = useRef<boolean>(isSimulationPaused)
  isSimulationPausedRef.current = isSimulationPaused

  const clearHoverCloseTimer = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
  }, [])

  const scheduleTooltipClose = useCallback(() => {
    clearHoverCloseTimer()
    hoverCloseTimerRef.current = window.setTimeout(() => {
      if (isHoveringTooltipCardRef.current) return
      setHoveredRef(null)
      setTooltip((prev) => (prev?.pinned ? prev : null))
    }, 280)
  }, [clearHoverCloseTimer])

  useEffect(() => {
    return () => {
      clearHoverCloseTimer()
    }
  }, [clearHoverCloseTimer])

  // Observe container width for crisp responsive D3 rendering
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 120) {
        setDimensions({ width: Math.round(rect.width), height: 460 })
      }
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Precompute hierarchical semantic clusters across skills, execution traces, and supporting entities
  const semanticClusterData = useMemo(
    () => computeHierarchicalSemanticClusters(nodes, edges, memoriesByKey),
    [nodes, edges, memoriesByKey],
  )

  // Build graph data for Facts <-> Skills mode, Full Graph mode, or Hierarchical Semantic Clusters mode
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
            curvatureSign: links.length % 2 === 0 ? 1 : -1,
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
              curvatureSign: links.length % 2 === 0 ? 1.25 : -1.25,
            })
          }
        }
      }

      const simNodes: SimNode[] = factSkillNodes.map((n) => {
        const cluster = semanticClusterData.clusterByNodeRef.get(n.ref)
        return {
          ref: n.ref,
          kind: n.kind,
          id: n.id,
          label: n.label,
          subtitle: n.subtitle,
          updatedAt: n.updatedAt,
          degree: n.degree,
          clusterId: cluster?.id,
          clusterColor: cluster?.color,
          clusterShortLabel: cluster?.shortLabel,
        }
      })

      return { nodes: simNodes, links }
    }

    const allowedRefs = new Set(nodes.map((n) => n.ref))
    const simNodes: SimNode[] = nodes.map((n) => {
      const cluster = semanticClusterData.clusterByNodeRef.get(n.ref)
      return {
        ref: n.ref,
        kind: n.kind,
        id: n.id,
        label: n.label,
        subtitle: n.subtitle,
        updatedAt: n.updatedAt,
        degree: n.degree,
        clusterId: cluster?.id,
        clusterColor: cluster?.color,
        clusterShortLabel: cluster?.shortLabel,
      }
    })

    const baseLinks: SimLink[] = edges
      .filter((e) => {
        const from = `${e.fromKind}:${e.fromId}`
        const to = `${e.toKind}:${e.toId}`
        return allowedRefs.has(from) && allowedRefs.has(to) && from !== to
      })
      .map((e, idx) => ({
        id: e.id,
        source: `${e.fromKind}:${e.fromId}`,
        target: `${e.toKind}:${e.toId}`,
        relation: e.relation,
        note: e.note,
        indirect: false,
        curvatureSign: idx % 2 === 0 ? 0.85 : -0.85,
      }))

    if (mode === 'semantic-clusters') {
      const existingPairs = new Set<string>()
      for (const l of baseLinks) {
        const s = typeof l.source === 'string' ? l.source : l.source.ref
        const t = typeof l.target === 'string' ? l.target : l.target.ref
        existingPairs.add([s, t].sort().join('|'))
      }

      const extraHierLinks: SimLink[] = []
      semanticClusterData.hierarchicalLinks.forEach((hl, idx) => {
        if (!allowedRefs.has(hl.source) || !allowedRefs.has(hl.target) || hl.source === hl.target) return
        const pairKey = [hl.source, hl.target].sort().join('|')
        if (existingPairs.has(pairKey)) return
        existingPairs.add(pairKey)
        extraHierLinks.push({
          id: hl.id,
          source: hl.source,
          target: hl.target,
          relation: 'klaster semantyczny',
          note: `Hierarchia klastra ${hl.clusterId}`,
          indirect: true,
          isHierarchicalClusterLink: true,
          clusterColor: hl.color,
          curvatureSign: idx % 2 === 0 ? 0.65 : -0.65,
        })
      })

      return { nodes: simNodes, links: [...baseLinks, ...extraHierLinks] }
    }

    return { nodes: simNodes, links: baseLinks }
  }, [nodes, edges, mode, semanticClusterData])

  // Compute D3 Hierarchical Cluster Layout coordinates (d3.hierarchy + d3.cluster) for semantic-clusters mode
  const d3ClusterHierarchyCoordinates = useMemo(() => {
    const { width, height } = dimensions
    const coordsByNodeRef = new Map<string, { x: number; y: number; clusterCenterX: number; clusterCenterY: number }>()
    const clusterCentroids = new Map<string, { x: number; y: number }>()

    const activeClusters = semanticClusterData.clusters
    if (activeClusters.length === 0) {
      return { coordsByNodeRef, clusterCentroids }
    }

    // Build a true hierarchical tree structure for d3.hierarchy + d3.cluster()
    interface HierarchyDatum {
      id: string
      kind: 'root' | 'cluster' | 'subcluster' | 'node'
      nodeRef?: string
      clusterId?: string
      children?: HierarchyDatum[]
    }

    const rootDatum: HierarchyDatum = {
      id: 'semantic-workspace-root',
      kind: 'root',
      children: activeClusters.map((cluster) => ({
        id: cluster.id,
        kind: 'cluster',
        clusterId: cluster.id,
        children: cluster.subClusters.map((sub) => ({
          id: sub.id,
          kind: 'subcluster',
          clusterId: cluster.id,
          children: sub.memberRefs.map((ref) => ({
            id: `leaf:${ref}`,
            kind: 'node',
            nodeRef: ref,
            clusterId: cluster.id,
          })),
        })),
      })),
    }

    const rootHierarchy = d3.hierarchy<HierarchyDatum>(rootDatum)
    const treeWidth = Math.max(320, width - 110)
    const treeHeight = Math.max(240, height - 115)
    const clusterLayout = d3.cluster<HierarchyDatum>().size([treeWidth, treeHeight])
    const laidOutRoot = clusterLayout(rootHierarchy)

    // Compute radial/grid cluster focal centers for force-hulls style
    const clusterCount = activeClusters.length
    activeClusters.forEach((cluster, idx) => {
      const angle = (idx / Math.max(1, clusterCount)) * Math.PI * 2 - Math.PI / 2
      const rx = Math.min(width * 0.31, 225)
      const ry = Math.min(height * 0.27, 130)
      const cx = clusterCount === 1 ? width / 2 : width / 2 + Math.cos(angle) * rx
      const cy = clusterCount === 1 ? height / 2 : height / 2 + 12 + Math.sin(angle) * ry
      clusterCentroids.set(cluster.id, { x: cx, y: cy })
    })

    for (const descendant of laidOutRoot.descendants()) {
      if (descendant.data.kind === 'node' && descendant.data.nodeRef) {
        const ref = descendant.data.nodeRef
        const cId = descendant.data.clusterId ?? ''
        const focal = clusterCentroids.get(cId) ?? { x: width / 2, y: height / 2 }
        // In dendrogram style, x spans horizontally [55 .. width-55] and y spans vertically [62 .. height-50]
        const dendroX = 55 + descendant.x
        const dendroY = 62 + descendant.y
        coordsByNodeRef.set(ref, {
          x: dendroX,
          y: dendroY,
          clusterCenterX: focal.x,
          clusterCenterY: focal.y,
        })
      }
    }

    return { coordsByNodeRef, clusterCentroids }
  }, [dimensions, semanticClusterData.clusters])

  // Precompute 1-hop neighbor list per node ref for instant tooltip rendering, cluster drag, and ego-network spotlight
  const neighborsByRef = useMemo(() => {
    const nodeByRef = new Map<string, KnowledgeNode>()
    for (const n of nodes) nodeByRef.set(n.ref, n)

    const map = new Map<string, ConnectedNeighborItem[]>()
    const getRefStr = (end: string | SimNode): string => (typeof end === 'string' ? end : end.ref)

    for (const link of graphData.links) {
      const sRef = getRefStr(link.source)
      const tRef = getRefStr(link.target)
      const sNode = nodeByRef.get(sRef)
      const tNode = nodeByRef.get(tRef)

      const sList = map.get(sRef) ?? []
      sList.push({
        neighborRef: tRef,
        neighborKind: tNode?.kind ?? (tRef.split(':')[0] as GraphEntityKind) ?? 'memory',
        neighborLabel: tNode?.label ?? tRef,
        relation: link.relation,
        direction: 'out',
        indirect: link.indirect,
        note: link.note,
      })
      map.set(sRef, sList)

      const tList = map.get(tRef) ?? []
      tList.push({
        neighborRef: sRef,
        neighborKind: sNode?.kind ?? (sRef.split(':')[0] as GraphEntityKind) ?? 'memory',
        neighborLabel: sNode?.label ?? sRef,
        relation: link.relation,
        direction: 'in',
        indirect: link.indirect,
        note: link.note,
      })
      map.set(tRef, tList)
    }
    return map
  }, [nodes, graphData.links])

  const egoSpotlightNeighborSet = useMemo(() => {
    const set = new Set<string>()
    if (!egoSpotlightRef) return set
    set.add(egoSpotlightRef)
    for (const item of neighborsByRef.get(egoSpotlightRef) ?? []) {
      set.add(item.neighborRef)
    }
    return set
  }, [egoSpotlightRef, neighborsByRef])

  // Compute animated path highlight edge IDs & node refs when filtering by timeline, tags, search, or semantic cluster
  const activeAnimatedPathHighlight = useMemo(() => {
    const edgeIds = new Set<string>()
    const nodeRefs = new Set<string>()
    const getRefStr = (end: string | SimNode): string => (typeof end === 'string' ? end : end.ref)

    // 1. Explicit highlightedPathEdgeIds / highlightedPathNodeRefs from GraphMemoryView (timeline or tag filtering)
    if (highlightedPathEdgeIds) {
      for (const id of highlightedPathEdgeIds) edgeIds.add(id)
    }
    if (highlightedPathNodeRefs) {
      for (const ref of highlightedPathNodeRefs) nodeRefs.add(ref)
    }

    const hasTimelineFilter = Boolean(timelineStepRefSet && timelineStepRefSet.size > 0)
    const hasTagFilter = activeFilterTags.length > 0
    const hasSearchFilter = searchActive && matchedRefSet.size > 0
    const hasClusterFilter = Boolean(selectedClusterId)

    for (const link of graphData.links) {
      const s = getRefStr(link.source)
      const t = getRefStr(link.target)

      if (edgeIds.has(link.id)) {
        nodeRefs.add(s)
        nodeRefs.add(t)
        continue
      }

      // 2. Timeline step active path highlights
      if (hasTimelineFilter && (timelineStepRefSet?.has(s) || timelineStepRefSet?.has(t))) {
        edgeIds.add(link.id)
        nodeRefs.add(s)
        nodeRefs.add(t)
        continue
      }

      // 3. Tag or search filter path highlights
      if (
        (hasTagFilter || hasSearchFilter) &&
        (matchedEdgeIdSet.has(link.id) ||
          (matchedRefSet.has(s) && matchedClusterRefSet.has(t)) ||
          (matchedRefSet.has(t) && matchedClusterRefSet.has(s)))
      ) {
        edgeIds.add(link.id)
        nodeRefs.add(s)
        nodeRefs.add(t)
        continue
      }

      // 4. Semantic cluster selection path highlights
      if (hasClusterFilter && selectedClusterId) {
        const sCluster = semanticClusterData.clusterByNodeRef.get(s)?.id
        const tCluster = semanticClusterData.clusterByNodeRef.get(t)?.id
        if (sCluster === selectedClusterId && tCluster === selectedClusterId) {
          edgeIds.add(link.id)
          nodeRefs.add(s)
          nodeRefs.add(t)
        }
      }
    }

    return {
      edgeIds,
      nodeRefs,
      active:
        edgeIds.size > 0 ||
        hasTimelineFilter ||
        hasTagFilter ||
        hasSearchFilter ||
        hasClusterFilter,
    }
  }, [
    highlightedPathEdgeIds,
    highlightedPathNodeRefs,
    timelineStepRefSet,
    activeFilterTags.length,
    searchActive,
    matchedRefSet,
    matchedClusterRefSet,
    matchedEdgeIdSet,
    selectedClusterId,
    graphData.links,
    semanticClusterData.clusterByNodeRef,
  ])

  const syncPinnedRefsList = useCallback(() => {
    const list: string[] = []
    for (const [ref, cached] of nodePhysicsCacheRef.current.entries()) {
      if (cached.fx !== null && cached.fy !== null) {
        list.push(ref)
      }
    }
    setPinnedRefs(list)
  }, [])

  // Main D3 Force Simulation + Smooth Enter/Exit Transitions + Animated Path Highlights + Semantic Cluster Hulls/Dendrogram
  useEffect(() => {
    const svgEl = svgRef.current
    if (!svgEl) return

    const { width, height } = dimensions
    const svg = d3.select(svgEl)

    // Ensure persistent <defs> and <g class="d3-viewport"> so D3 .join(enter, update, exit) transitions animate smoothly across timeline/tag filtering
    let defs = svg.select<SVGDefsElement>('defs')
    if (defs.empty()) {
      defs = svg.insert('defs', ':first-child')
      const markerDefs: Array<{ id: string; color: string }> = [
        { id: 'arrow-default', color: 'var(--muted)' },
        { id: 'arrow-selected', color: 'var(--chart-1)' },
        { id: 'arrow-search', color: 'var(--chart-4)' },
        { id: 'arrow-indirect', color: 'var(--chart-3)' },
        { id: 'arrow-hover', color: 'var(--chart-2)' },
        { id: 'arrow-path-highlight', color: 'var(--chart-4)' },
      ]
      for (const m of markerDefs) {
        defs
          .append('marker')
          .attr('id', m.id)
          .attr('viewBox', '0 -5 10 10')
          .attr('refX', 9)
          .attr('refY', 0)
          .attr('markerWidth', 6)
          .attr('markerHeight', 6)
          .attr('orient', 'auto')
          .append('path')
          .attr('d', 'M0,-4.5L9,0L0,4.5')
          .style('fill', m.color)
      }
    }

    let viewport = svg.select<SVGGElement>('g.d3-viewport')
    if (viewport.empty()) {
      viewport = svg.insert('g', 'foreignObject').attr('class', 'd3-viewport')
      viewport.append('g').attr('class', 'cluster-hulls')
      viewport.append('g').attr('class', 'drag-guides pointer-events-none')
      viewport.append('g').attr('class', 'links')
      viewport.append('g').attr('class', 'path-highlights pointer-events-none')
      viewport.append('g').attr('class', 'tick-particles pointer-events-none')
      viewport.append('g').attr('class', 'link-labels')
      viewport.append('g').attr('class', 'nodes')

      const zoom = d3
        .zoom<SVGSVGElement, unknown>()
        .scaleExtent([0.35, 3])
        .filter((event: Event) => {
          const target = event.target as HTMLElement | null
          if (target && target.closest('.d3-interactive-tooltip-card')) {
            return false
          }
          return true
        })
        .on('zoom', (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
          viewport.attr('transform', event.transform.toString())
        })
      zoomRef.current = zoom
      svg.call(zoom)
    }

    const clusterHullGroup = viewport.select<SVGGElement>('g.cluster-hulls')
    const dragGuideGroup = viewport.select<SVGGElement>('g.drag-guides')
    const linkGroup = viewport.select<SVGGElement>('g.links')
    const pathHighlightGroup = viewport.select<SVGGElement>('g.path-highlights')
    const tickParticleGroup = viewport.select<SVGGElement>('g.tick-particles')
    const linkLabelGroup = viewport.select<SVGGElement>('g.link-labels')
    const nodeGroup = viewport.select<SVGGElement>('g.nodes')

    const physicsCache = nodePhysicsCacheRef.current

    // Compute enter/exit transition delta relative to previously rendered node refs
    const prevRefs = prevRenderedNodeRefsRef.current
    const currentRefs = new Set(graphData.nodes.map((n) => n.ref))
    const newlyEnteredRefs = new Set<string>()
    let exitedCount = 0
    for (const r of currentRefs) {
      if (prevRefs.size > 0 && !prevRefs.has(r)) {
        newlyEnteredRefs.add(r)
      }
    }
    for (const r of prevRefs) {
      if (!currentRefs.has(r)) {
        exitedCount += 1
      }
    }
    prevRenderedNodeRefsRef.current = currentRefs

    setTransitionTelemetry({
      enteredCount: newlyEnteredRefs.size,
      exitedCount,
      activePathEdgesCount: activeAnimatedPathHighlight.edgeIds.size,
    })

    // Hydrate node coordinates from physicsCache or D3 hierarchical cluster coordinates
    const simNodes: SimNode[] = graphData.nodes.map((n, idx) => {
      const clusterCoord = d3ClusterHierarchyCoordinates.coordsByNodeRef.get(n.ref)
      const targetClusterX =
        mode === 'semantic-clusters'
          ? clusterLayoutStyle === 'dendrogram'
            ? (clusterCoord?.x ?? width / 2)
            : (clusterCoord?.clusterCenterX ?? width / 2)
          : undefined
      const targetClusterY =
        mode === 'semantic-clusters'
          ? clusterLayoutStyle === 'dendrogram'
            ? (clusterCoord?.y ?? height / 2)
            : (clusterCoord?.clusterCenterY ?? height / 2)
          : undefined

      const cached = physicsCache.get(n.ref)
      if (cached) {
        return {
          ...n,
          x: Math.max(24, Math.min(width - 24, cached.x)),
          y: Math.max(42, Math.min(height - 24, cached.y)),
          vx: cached.vx * 0.45,
          vy: cached.vy * 0.45,
          fx: cached.fx !== null ? Math.max(24, Math.min(width - 24, cached.fx)) : null,
          fy: cached.fy !== null ? Math.max(42, Math.min(height - 24, cached.fy)) : null,
          pinned: cached.fx !== null && cached.fy !== null,
          targetClusterX,
          targetClusterY,
        }
      }
      const angle = (idx / Math.max(1, graphData.nodes.length)) * Math.PI * 2
      const radius = Math.min(width, height) * 0.28
      const xBias =
        mode === 'facts-skills'
          ? n.kind === 'memory'
            ? -width * 0.16
            : width * 0.16
          : 0
      const initX =
        targetClusterX !== undefined
          ? targetClusterX + Math.cos(angle) * 28
          : width / 2 + xBias + Math.cos(angle) * radius * 0.55
      const initY =
        targetClusterY !== undefined
          ? targetClusterY + Math.sin(angle) * 28
          : height / 2 + Math.sin(angle) * radius * 0.75
      physicsCache.set(n.ref, {
        x: initX,
        y: initY,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
      })
      return {
        ...n,
        x: initX,
        y: initY,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
        pinned: false,
        targetClusterX,
        targetClusterY,
      }
    })

    const simNodeByRef = new Map<string, SimNode>()
    for (const sn of simNodes) simNodeByRef.set(sn.ref, sn)

    const simLinks: SimLink[] = graphData.links.map((l) => ({ ...l }))

    // Ensure Drag alignment crosshair lines exist inside dragGuideGroup
    let dragGuideX = dragGuideGroup.select<SVGLineElement>('line.d3-drag-guide-x')
    if (dragGuideX.empty()) {
      dragGuideX = dragGuideGroup
        .append('line')
        .attr('class', 'd3-drag-guide-x')
        .style('stroke', 'var(--chart-2)')
        .attr('stroke-width', 1)
        .attr('stroke-dasharray', '3 3')
        .attr('opacity', 0)
    }
    let dragGuideY = dragGuideGroup.select<SVGLineElement>('line.d3-drag-guide-y')
    if (dragGuideY.empty()) {
      dragGuideY = dragGuideGroup
        .append('line')
        .attr('class', 'd3-drag-guide-y')
        .style('stroke', 'var(--chart-2)')
        .attr('stroke-width', 1)
        .attr('stroke-dasharray', '3 3')
        .attr('opacity', 0)
    }

    const getRef = (end: string | SimNode): string => (typeof end === 'string' ? end : end.ref)

    const computeLinkTargetOpacity = (d: SimLink): number => {
      const s = getRef(d.source)
      const t = getRef(d.target)
      if (egoSpotlightRef && !egoSpotlightNeighborSet.has(s) && !egoSpotlightNeighborSet.has(t)) {
        return 0.1
      }
      if (selectedClusterId) {
        const sCluster = semanticClusterData.clusterByNodeRef.get(s)?.id
        const tCluster = semanticClusterData.clusterByNodeRef.get(t)?.id
        if (sCluster !== selectedClusterId && tCluster !== selectedClusterId) {
          return 0.12
        }
      }
      const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
      const isPathHit = activeAnimatedPathHighlight.edgeIds.has(d.id)
      const isHit =
        isPathHit ||
        (searchActive &&
          (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
      if (
        (searchActive && matchedRefSet.size > 0 && !isSel && !isHit) ||
        (activeAnimatedPathHighlight.active && activeAnimatedPathHighlight.edgeIds.size > 0 && !isSel && !isHit)
      ) {
        return 0.16
      }
      return isSel || isHit ? 0.95 : d.isHierarchicalClusterLink ? 0.55 : 0.65
    }

    const computeNodeTargetOpacity = (d: SimNode): number => {
      if (egoSpotlightRef && !egoSpotlightNeighborSet.has(d.ref)) {
        return 0.18
      }
      if (selectedClusterId && d.clusterId !== selectedClusterId) {
        return 0.2
      }
      const isSel = d.ref === selectedRef
      const isPathNode = activeAnimatedPathHighlight.nodeRefs.has(d.ref)
      const isHit = (searchActive && matchedRefSet.has(d.ref)) || isPathNode
      const isNeighbor = searchActive && !isHit && matchedClusterRefSet.has(d.ref)
      if (searchActive && matchedRefSet.size > 0 && !isSel && !isHit && !isNeighbor) return 0.24
      return 1
    }

    // 1. Smooth D3 Enter/Update/Exit Transitions for Edges
    const linkSelection = linkGroup
      .selectAll<SVGPathElement, SimLink>('path.d3-edge-path')
      .data(simLinks, (d) => d.id)
      .join(
        (enter) =>
          enter
            .append('path')
            .style('fill', 'none')
            .attr('stroke-opacity', 0)
            .call((enterSel) => {
              enterSel
                .transition('link-enter')
                .duration(280)
                .ease(d3.easeCubicOut)
                .attr('stroke-opacity', (d) => computeLinkTargetOpacity(d))
            }),
        (update) =>
          update.call((updateSel) => {
            updateSel
              .transition('link-update')
              .duration(240)
              .ease(d3.easeCubicOut)
              .attr('stroke-opacity', (d) => computeLinkTargetOpacity(d))
          }),
        (exit) =>
          exit
            .transition('link-exit')
            .duration(220)
            .ease(d3.easeCubicIn)
            .attr('stroke-opacity', 0)
            .remove(),
      )
      .attr('class', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
        const isPathHit = activeAnimatedPathHighlight.edgeIds.has(d.id)
        const isHit =
          isPathHit ||
          (searchActive &&
            (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
        if (d.isHierarchicalClusterLink) return 'd3-edge-path d3-cluster-hierarchy-link'
        if (isSel || isHit || d.indirect) return 'd3-edge-path d3-edge-flow-active'
        return 'd3-edge-path d3-edge-line'
      })
      .style('stroke', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        if (selectedRef && (s === selectedRef || t === selectedRef)) return 'var(--chart-1)'
        if (
          activeAnimatedPathHighlight.edgeIds.has(d.id) ||
          (searchActive && (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
        ) {
          return 'var(--chart-4)'
        }
        if (d.isHierarchicalClusterLink && d.clusterColor) return d.clusterColor
        if (d.indirect) return 'var(--chart-3)'
        return 'var(--muted)'
      })
      .attr('stroke-width', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        if (selectedRef && (s === selectedRef || t === selectedRef)) return 2.2
        if (
          activeAnimatedPathHighlight.edgeIds.has(d.id) ||
          (searchActive && (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
        ) {
          return 2.0
        }
        return 1.35
      })
      .attr('stroke-dasharray', (d) => (d.indirect ? '5 4' : null))
      .attr('marker-end', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        if (selectedRef && (s === selectedRef || t === selectedRef)) return 'url(#arrow-selected)'
        if (
          activeAnimatedPathHighlight.edgeIds.has(d.id) ||
          (searchActive && (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
        ) {
          return 'url(#arrow-search)'
        }
        if (d.indirect) return 'url(#arrow-indirect)'
        return 'url(#arrow-default)'
      })

    // 2. Animated Path Highlights Overlay Layer (when filtering by timeline, tags, search, or semantic cluster)
    const highlightedSimLinks = simLinks.filter((l) =>
      activeAnimatedPathHighlight.edgeIds.has(l.id),
    )

    const pathGlowSelection = pathHighlightGroup
      .selectAll<SVGPathElement, SimLink>('path.d3-path-highlight-glow')
      .data(highlightedSimLinks, (d) => `glow-${d.id}`)
      .join(
        (enter) =>
          enter
            .append('path')
            .attr('class', 'd3-path-highlight-glow')
            .style('fill', 'none')
            .style('stroke', (d) => d.clusterColor ?? 'var(--chart-4)')
            .attr('stroke-width', 6.5)
            .attr('stroke-opacity', 0)
            .call((enterSel) => {
              enterSel.transition('glow-enter').duration(260).attr('stroke-opacity', 0.22)
            }),
        (update) =>
          update
            .style('stroke', (d) => d.clusterColor ?? 'var(--chart-4)')
            .attr('stroke-opacity', 0.22),
        (exit) =>
          exit.transition('glow-exit').duration(200).attr('stroke-opacity', 0).remove(),
      )

    const pathAnimatedStrokeSelection = pathHighlightGroup
      .selectAll<SVGPathElement, SimLink>('path.d3-animated-path-highlight')
      .data(highlightedSimLinks, (d) => `anim-${d.id}`)
      .join(
        (enter) =>
          enter
            .append('path')
            .attr('class', 'd3-animated-path-highlight')
            .style('fill', 'none')
            .style('stroke', (d) =>
              activeFilterTags.length > 0 ? 'var(--chart-2)' : d.clusterColor ?? 'var(--chart-4)',
            )
            .attr('stroke-width', 2.65)
            .attr('marker-end', 'url(#arrow-path-highlight)')
            .attr('stroke-opacity', 0)
            .call((enterSel) => {
              enterSel.transition('path-anim-enter').duration(280).attr('stroke-opacity', 0.96)
            }),
        (update) =>
          update
            .style('stroke', (d) =>
              activeFilterTags.length > 0 ? 'var(--chart-2)' : d.clusterColor ?? 'var(--chart-4)',
            )
            .attr('stroke-opacity', 0.96),
        (exit) =>
          exit.transition('path-anim-exit').duration(200).attr('stroke-opacity', 0).remove(),
      )

    const pathParticleSelection = pathHighlightGroup
      .selectAll<SVGCircleElement, SimLink>('circle.d3-path-highlight-particle')
      .data(highlightedSimLinks, (d) => `particle-${d.id}`)
      .join('circle')
      .attr('class', 'd3-path-highlight-particle')
      .attr('r', 3.3)
      .style('fill', activeFilterTags.length > 0 ? 'var(--chart-1)' : 'var(--warn)')
      .style('stroke', 'var(--surface)')
      .attr('stroke-width', 1)

    // 3. Animated signal particles traveling along edges during force-simulation ticks
    const tickParticleSelection = tickParticleGroup
      .selectAll<SVGCircleElement, SimLink>('circle.d3-tick-particle')
      .data(simLinks, (d) => d.id)
      .join('circle')
      .attr('class', 'd3-tick-particle')
      .attr('r', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
        return isSel ? 2.8 : 2.1
      })
      .style('fill', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        if (selectedRef && (s === selectedRef || t === selectedRef)) return 'var(--chart-2)'
        if (
          activeAnimatedPathHighlight.edgeIds.has(d.id) ||
          (searchActive && (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
        ) {
          return 'var(--chart-4)'
        }
        if (d.indirect) return 'var(--chart-3)'
        return 'var(--muted)'
      })
      .attr('opacity', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
        const isHit =
          activeAnimatedPathHighlight.edgeIds.has(d.id) ||
          (searchActive && (matchedEdgeIdSet.has(d.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
        return isSel || isHit || d.indirect ? 0.9 : 0.45
      })

    const linkLabelSelection = linkLabelGroup
      .selectAll<SVGTextElement, SimLink>('text')
      .data(simLinks, (d) => d.id)
      .join('text')
      .attr('class', 'pointer-events-none select-none')
      .text((d) => d.relation)
      .attr('text-anchor', 'middle')
      .attr('font-size', '9px')
      .attr('font-family', 'JetBrains Mono, monospace')
      .style('fill', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        if (selectedRef && (s === selectedRef || t === selectedRef)) return 'var(--chart-1)'
        if (activeAnimatedPathHighlight.edgeIds.has(d.id)) return 'var(--chart-4)'
        return 'var(--muted)'
      })
      .attr('opacity', (d) => {
        const s = getRef(d.source)
        const t = getRef(d.target)
        const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
        const isPathHit = activeAnimatedPathHighlight.edgeIds.has(d.id)
        return isSel || isPathHit || mode === 'facts-skills' ? 0.9 : 0
      })

    // 4. Smooth D3 Enter/Update/Exit Transitions for Nodes (.join(enter, update, exit))
    const nodeSelection = nodeGroup
      .selectAll<SVGGElement, SimNode>('g.d3-node-group')
      .data(simNodes, (d) => d.ref)
      .join(
        (enter) =>
          enter
            .append('g')
            .attr('class', 'd3-node-group d3-node-entering')
            .attr('data-node-ref', (d) => d.ref)
            .attr('data-node-kind', (d) => d.kind)
            .attr('data-cluster-id', (d) => d.clusterId ?? '')
            .attr('data-transition-state', 'entering')
            .attr('opacity', 0)
            .attr(
              'transform',
              (d) =>
                `translate(${(d.x ?? width / 2).toFixed(1)},${(d.y ?? height / 2).toFixed(1)}) scale(0.35)`,
            )
            .call((enterSel) => {
              enterSel
                .transition('node-enter')
                .duration(320)
                .ease(d3.easeCubicOut)
                .attr('opacity', (d) => computeNodeTargetOpacity(d))
                .attr('data-transition-state', 'stable')
            }),
        (update) =>
          update
            .classed('d3-node-exiting', false)
            .attr('data-node-ref', (d) => d.ref)
            .attr('data-node-kind', (d) => d.kind)
            .attr('data-cluster-id', (d) => d.clusterId ?? '')
            .call((updateSel) => {
              updateSel
                .transition('node-update')
                .duration(260)
                .ease(d3.easeCubicOut)
                .attr('opacity', (d) => computeNodeTargetOpacity(d))
            }),
        (exit) =>
          exit
            .classed('d3-node-exiting', true)
            .classed('d3-node-entering', false)
            .attr('data-transition-state', 'exiting')
            .transition('node-exit')
            .duration(240)
            .ease(d3.easeCubicIn)
            .attr('opacity', 0)
            .attr(
              'transform',
              (d) =>
                `translate(${(d.x ?? width / 2).toFixed(1)},${(d.y ?? height / 2).toFixed(1)}) scale(0.3)`,
            )
            .remove(),
      )

    // Subtle Pulse Animation Rings + Enter Transition Halo + Kinetic Velocity Ring + Pinned Ring + Core Node Shapes
    nodeSelection.each(function renderNodeLayers(d) {
      const g = d3.select(this)
      g.selectAll('*').remove()

      const isSelected = d.ref === selectedRef
      const isPathNode = activeAnimatedPathHighlight.nodeRefs.has(d.ref)
      const isHit = (searchActive && matchedRefSet.has(d.ref)) || isPathNode
      const isTimelineStep = Boolean(timelineStepRefSet?.has(d.ref))
      const isHub = d.degree >= 2
      const isSpotlightCenter = d.ref === egoSpotlightRef
      const isNewlyEntered = newlyEnteredRefs.has(d.ref)
      const color =
        mode === 'semantic-clusters' && d.clusterColor
          ? d.clusterColor
          : (kindColors[d.kind] ?? 'var(--muted)')
      const pulseStroke =
        isSelected || isSpotlightCenter
          ? 'var(--chart-2)'
          : isHit || isTimelineStep
            ? 'var(--chart-4)'
            : color

      // 0. Enter transition burst halo ring when node enters after timeline/tag filtering
      if (isNewlyEntered) {
        g.append('circle')
          .attr('class', 'd3-node-enter-halo')
          .attr('r', 17)
          .style('fill', 'none')
          .style('stroke', 'var(--chart-2)')
          .attr('stroke-width', 2)
      }

      const shouldPulsePrimary =
        pulseMode !== 'off' &&
        (isSelected || isHit || isTimelineStep || isSpotlightCenter)
      const shouldPulseAmbient =
        pulseMode === 'all' ||
        (pulseMode === 'adaptive' && (isHub || d.kind === 'skill' || d.kind === 'memory'))

      // 1. Subtle pulse halo layer (matches diamond geometry for Skills and circle geometry for Facts/Entities)
      if (shouldPulsePrimary || shouldPulseAmbient) {
        const pulseClass = shouldPulsePrimary
          ? 'd3-node-pulse-ring'
          : 'd3-node-pulse-ring-ambient'

        if (d.kind === 'skill') {
          const baseSize = isSelected ? 22 : isHit ? 19 : 17
          g.append('rect')
            .attr('class', pulseClass)
            .attr('x', -baseSize / 2)
            .attr('y', -baseSize / 2)
            .attr('width', baseSize)
            .attr('height', baseSize)
            .attr('rx', 4)
            .attr('transform', 'rotate(45)')
            .style('fill', 'none')
            .style('stroke', pulseStroke)
            .attr('stroke-width', shouldPulsePrimary ? 1.8 : 1.2)

          if (shouldPulsePrimary) {
            g.append('rect')
              .attr('class', 'd3-node-pulse-ring-delayed')
              .attr('x', -baseSize / 2)
              .attr('y', -baseSize / 2)
              .attr('width', baseSize)
              .attr('height', baseSize)
              .attr('rx', 4)
              .attr('transform', 'rotate(45)')
              .style('fill', 'none')
              .style('stroke', pulseStroke)
              .attr('stroke-width', 1.3)
          }
        } else {
          const baseRadius = isSelected ? 14 : isHit ? 12 : d.kind === 'memory' ? 10.5 : 9.5
          g.append('circle')
            .attr('class', pulseClass)
            .attr('r', baseRadius)
            .style('fill', 'none')
            .style('stroke', pulseStroke)
            .attr('stroke-width', shouldPulsePrimary ? 1.9 : 1.25)

          if (shouldPulsePrimary) {
            g.append('circle')
              .attr('class', 'd3-node-pulse-ring-delayed')
              .attr('r', baseRadius)
              .style('fill', 'none')
              .style('stroke', pulseStroke)
              .attr('stroke-width', 1.35)
          }
        }
      }

      // 2. Kinetic velocity ring (dynamically scaled by instantaneous node speed during force simulation ticks)
      g.append('circle')
        .attr('class', 'd3-kinetic-velocity-ring')
        .attr('r', 15)
        .style('fill', 'none')
        .style('stroke', 'var(--chart-2)')
        .attr('stroke-width', 1.2)
        .attr('opacity', 0)

      // 3. Pinned node anchor ring (visible when node has fx/fy pinned via drag)
      g.append('circle')
        .attr('class', 'd3-node-pinned-ring')
        .attr('r', isSelected ? 20 : 17)
        .style('fill', 'none')
        .style('stroke', 'var(--chart-3)')
        .attr('stroke-width', 1.7)
        .attr('opacity', d.pinned ? 0.9 : 0)

      // 4. Search-match, Timeline-step, or Animated-Path dashed outer ring
      if (isHit || isTimelineStep || isSpotlightCenter) {
        g.append('circle')
          .attr('class', 'd3-node-match-halo pointer-events-none')
          .attr('r', isSelected ? 18 : 15)
          .style('fill', 'none')
          .style('stroke', isSpotlightCenter ? 'var(--chart-2)' : 'var(--chart-4)')
          .attr('stroke-width', 1.8)
          .attr('stroke-dasharray', '3 2')
      }

      // 5. Hover / Drag ring placeholder (activated smoothly on mouseenter or dragstart)
      g.append('circle')
        .attr('class', 'd3-node-hover-ring pointer-events-none')
        .attr('r', isSelected ? 19 : 16)
        .style('fill', 'none')
        .style('stroke', 'var(--chart-2)')
        .attr('stroke-width', 2)
        .attr('opacity', 0)

      // 6. Core shape (rotated rounded square for Skill, circle for Memory & other entities)
      const strokeColor = isSelected ? 'var(--text)' : isHit ? 'var(--chart-4)' : 'var(--bg)'
      const strokeWidth = isSelected ? 2.5 : 1.6
      const coreBreathClass =
        pulseMode !== 'off' && (isSelected || isHit || isTimelineStep || isHub)
          ? 'd3-node-core d3-node-core-breath'
          : 'd3-node-core'

      if (d.kind === 'skill') {
        const size = isSelected ? 20 : isHit ? 17 : 15
        g.append('rect')
          .attr('class', coreBreathClass)
          .attr('x', -size / 2)
          .attr('y', -size / 2)
          .attr('width', size)
          .attr('height', size)
          .attr('rx', 3.5)
          .attr('transform', 'rotate(45)')
          .style('fill', kindColors[d.kind] ?? color)
          .style('stroke', mode === 'semantic-clusters' && d.clusterColor ? d.clusterColor : strokeColor)
          .attr('stroke-width', mode === 'semantic-clusters' ? 2.2 : strokeWidth)
      } else {
        const r = isSelected ? 11.5 : isHit ? 9.5 : d.kind === 'memory' ? 8.5 : 7.5
        g.append('circle')
          .attr('class', coreBreathClass)
          .attr('r', r)
          .style('fill', kindColors[d.kind] ?? color)
          .style('stroke', mode === 'semantic-clusters' && d.clusterColor ? d.clusterColor : strokeColor)
          .attr('stroke-width', mode === 'semantic-clusters' ? 2.1 : strokeWidth)
      }

      // 7. Crisp node label
      g.append('text')
        .attr('class', 'pointer-events-none select-none')
        .attr('y', 23)
        .attr('text-anchor', 'middle')
        .attr('font-size', '10px')
        .attr('font-family', 'JetBrains Mono, monospace')
        .style('fill', () => {
          if (d.ref === selectedRef) return 'var(--text)'
          if ((searchActive && matchedRefSet.has(d.ref)) || isPathNode) return 'var(--chart-4)'
          return 'var(--muted)'
        })
        .text(d.label.length > 22 ? `${d.label.slice(0, 21)}…` : d.label)
    })

    // 5. Render Semantic Cluster Convex Hull Envelopes (in semantic-clusters mode)
    const activeSemanticClusters =
      mode === 'semantic-clusters'
        ? semanticClusterData.clusters.filter((c) =>
            c.memberRefs.some((r) => simNodeByRef.has(r)),
          )
        : []

    const clusterHullSelection = clusterHullGroup
      .selectAll<SVGGElement, SemanticClusterGroup>('g.d3-cluster-hull-group')
      .data(activeSemanticClusters, (c) => c.id)
      .join(
        (enter) => {
          const g = enter
            .append('g')
            .attr('class', 'd3-cluster-hull-group')
            .attr('data-cluster-id', (c) => c.id)
          g.append('path').attr('class', 'd3-cluster-hull-envelope')
          g.append('text')
            .attr('class', 'd3-cluster-hull-label pointer-events-none select-none')
            .attr('text-anchor', 'middle')
            .attr('font-size', '10px')
            .attr('font-weight', '600')
            .attr('font-family', 'JetBrains Mono, monospace')
          return g
        },
        (update) => update,
        (exit) =>
          exit
            .transition('hull-exit')
            .duration(220)
            .attr('opacity', 0)
            .remove(),
      )

    clusterHullSelection
      .select<SVGPathElement>('path.d3-cluster-hull-envelope')
      .attr('class', (c) =>
        selectedClusterId === c.id
          ? 'd3-cluster-hull-envelope d3-cluster-hull-active'
          : 'd3-cluster-hull-envelope',
      )
      .style('fill', (c) => c.color)
      .attr('fill-opacity', (c) =>
        selectedClusterId === c.id ? 0.16 : selectedClusterId ? 0.04 : 0.09,
      )
      .style('stroke', (c) => c.color)
      .attr('stroke-width', (c) => (selectedClusterId === c.id ? 2.2 : 1.3))
      .attr('stroke-opacity', (c) =>
        selectedClusterId === c.id ? 0.88 : selectedClusterId ? 0.25 : 0.55,
      )
      .on('click', (event: MouseEvent, c: SemanticClusterGroup) => {
        event.stopPropagation()
        handleSelectCluster(selectedClusterId === c.id ? null : c.id)
      })

    clusterHullSelection
      .select<SVGTextElement>('text.d3-cluster-hull-label')
      .style('fill', (c) => c.color)
      .attr('opacity', (c) => (selectedClusterId && selectedClusterId !== c.id ? 0.35 : 0.95))
      .text(
        (c) =>
          `${c.shortLabel} (${c.skillsCount} skilli · ${c.tracesCount} śladów · spójność ${c.cohesionScore}%)`,
      )

    const computeClampedTooltipPosition = (clientX: number, clientY: number) => {
      const rect = svgEl.getBoundingClientRect()
      const rawX = clientX - rect.left + 16
      const rawY = clientY - rect.top - 24
      const clampedX =
        rawX + TOOLTIP_WIDTH > width - 10
          ? Math.max(10, clientX - rect.left - TOOLTIP_WIDTH - 16)
          : Math.max(10, rawX)
      const clampedY = Math.min(Math.max(10, rawY), Math.max(10, height - TOOLTIP_HEIGHT - 10))
      return { x: Math.round(clampedX), y: Math.round(clampedY) }
    }

    // Configure D3 Force Simulation with preset parameters & smooth velocity damping
    const linkDistBase =
      mode === 'semantic-clusters'
        ? clusterLayoutStyle === 'dendrogram'
          ? 74
          : 78
        : physicsPreset === 'clustered'
          ? 88
          : physicsPreset === 'expansive'
            ? 148
            : 116
    const chargeBase =
      mode === 'semantic-clusters'
        ? -180
        : physicsPreset === 'clustered'
          ? -210
          : physicsPreset === 'expansive'
            ? -410
            : mode === 'facts-skills'
              ? -320
              : -245
    const collisionRadius =
      mode === 'semantic-clusters'
        ? 26
        : physicsPreset === 'clustered'
          ? 28
          : physicsPreset === 'expansive'
            ? 44
            : 36

    const simulation = d3
      .forceSimulation<SimNode>(simNodes)
      .alpha(0.45)
      .alphaDecay(0.024)
      .velocityDecay(0.34)
      .force(
        'link',
        d3
          .forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.ref)
          .distance((d) =>
            d.isHierarchicalClusterLink
              ? 64
              : d.indirect
                ? linkDistBase + 34
                : linkDistBase,
          ),
      )
      .force('charge', d3.forceManyBody<SimNode>().strength(chargeBase))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collision', d3.forceCollide<SimNode>().radius(collisionRadius))

    if (mode === 'semantic-clusters') {
      const clusterForceStrength = clusterLayoutStyle === 'dendrogram' ? 0.68 : 0.34
      simulation.force(
        'x',
        d3
          .forceX<SimNode>((d) => d.targetClusterX ?? width / 2)
          .strength(clusterForceStrength),
      )
      simulation.force(
        'y',
        d3
          .forceY<SimNode>((d) => d.targetClusterY ?? height / 2)
          .strength(clusterForceStrength),
      )
    } else if (mode === 'facts-skills') {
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

    simulationRef.current = simulation
    if (isSimulationPausedRef.current) {
      simulation.stop()
    }

    // Interactive Hover Tooltip + Ego-Network Highlight + Click & Double-Click Unpin
    nodeSelection
      .on('click', (event: MouseEvent, d: SimNode) => {
        event.stopPropagation()
        onSelectRef(d.ref)
      })
      .on('dblclick', function onNodeDoubleClick(event: MouseEvent, d: SimNode) {
        event.stopPropagation()
        d.fx = null
        d.fy = null
        d.pinned = false
        const cached = physicsCache.get(d.ref)
        if (cached) {
          cached.fx = null
          cached.fy = null
        }
        d3.select(this).select('.d3-node-pinned-ring').transition().duration(160).attr('opacity', 0)
        syncPinnedRefsList()
        if (!isSimulationPausedRef.current) {
          simulation.alpha(0.36).restart()
        }
      })
      .on('mouseenter', function onNodeMouseEnter(event: MouseEvent, d: SimNode) {
        clearHoverCloseTimer()
        setHoveredRef(d.ref)

        d3.select(this)
          .select('.d3-node-hover-ring')
          .transition()
          .duration(150)
          .attr('opacity', 0.95)

        const connectedSet = new Set<string>([d.ref])
        for (const item of neighborsByRef.get(d.ref) ?? []) {
          connectedSet.add(item.neighborRef)
        }

        // Highlight connected 1-hop links with directional signal flow
        linkSelection
          .attr('class', (l) => {
            const s = getRef(l.source)
            const t = getRef(l.target)
            if (s === d.ref || t === d.ref || l.indirect) return 'd3-edge-path d3-edge-flow-active'
            return 'd3-edge-path d3-edge-line'
          })
          .style('stroke', (l) => {
            const s = getRef(l.source)
            const t = getRef(l.target)
            if (s === d.ref || t === d.ref) return 'var(--chart-2)'
            if (selectedRef && (s === selectedRef || t === selectedRef)) return 'var(--chart-1)'
            if (l.indirect) return 'var(--chart-3)'
            return 'var(--muted)'
          })
          .attr('stroke-width', (l) => {
            const s = getRef(l.source)
            const t = getRef(l.target)
            if (s === d.ref || t === d.ref) return 2.4
            return 1.35
          })
          .attr('stroke-opacity', (l) => {
            const s = getRef(l.source)
            const t = getRef(l.target)
            return s === d.ref || t === d.ref ? 1 : 0.2
          })
          .attr('marker-end', (l) => {
            const s = getRef(l.source)
            const t = getRef(l.target)
            if (s === d.ref || t === d.ref) return 'url(#arrow-hover)'
            return 'url(#arrow-default)'
          })

        linkLabelSelection.attr('opacity', (l) => {
          const s = getRef(l.source)
          const t = getRef(l.target)
          if (s === d.ref || t === d.ref) return 1
          return mode === 'facts-skills' ? 0.35 : 0
        })

        // Show subtle hover ring on 1-hop neighbor nodes
        nodeSelection
          .select('.d3-node-hover-ring')
          .attr('opacity', (n) => (n.ref === d.ref ? 0.95 : connectedSet.has(n.ref) ? 0.45 : 0))

        const pos = computeClampedTooltipPosition(event.clientX, event.clientY)
        setTooltip((prev) => {
          if (prev?.pinned && prev.node.ref !== d.ref) {
            return prev
          }
          return {
            x: pos.x,
            y: pos.y,
            node: d,
            pinned: prev?.node.ref === d.ref ? prev.pinned : false,
          }
        })
      })
      .on('mouseleave', function onNodeMouseLeave() {
        d3.select(this)
          .select('.d3-node-hover-ring')
          .transition()
          .duration(180)
          .attr('opacity', 0)

        // Restore default link and label appearance
        linkSelection
          .attr('class', (l) => {
            const s = getRef(l.source)
            const t = getRef(l.target)
            const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
            const isHit =
              activeAnimatedPathHighlight.edgeIds.has(l.id) ||
              (searchActive &&
                (matchedEdgeIdSet.has(l.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
            if (l.isHierarchicalClusterLink) return 'd3-edge-path d3-cluster-hierarchy-link'
            if (isSel || isHit || l.indirect) return 'd3-edge-path d3-edge-flow-active'
            return 'd3-edge-path d3-edge-line'
          })
          .style('stroke', (l) => {
            const s = getRef(l.source)
            const t = getRef(l.target)
            if (selectedRef && (s === selectedRef || t === selectedRef)) return 'var(--chart-1)'
            if (
              activeAnimatedPathHighlight.edgeIds.has(l.id) ||
              (searchActive && (matchedEdgeIdSet.has(l.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
            ) {
              return 'var(--chart-4)'
            }
            if (l.isHierarchicalClusterLink && l.clusterColor) return l.clusterColor
            if (l.indirect) return 'var(--chart-3)'
            return 'var(--muted)'
          })
          .attr('stroke-width', (l) => {
            const s = getRef(l.source)
            const t = getRef(l.target)
            if (selectedRef && (s === selectedRef || t === selectedRef)) return 2.2
            if (
              activeAnimatedPathHighlight.edgeIds.has(l.id) ||
              (searchActive && (matchedEdgeIdSet.has(l.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
            ) {
              return 2.0
            }
            return 1.35
          })
          .attr('stroke-opacity', (l) => computeLinkTargetOpacity(l))
          .attr('marker-end', (l) => {
            const s = getRef(l.source)
            const t = getRef(l.target)
            if (selectedRef && (s === selectedRef || t === selectedRef)) return 'url(#arrow-selected)'
            if (
              activeAnimatedPathHighlight.edgeIds.has(l.id) ||
              (searchActive && (matchedEdgeIdSet.has(l.id) || matchedRefSet.has(s) || matchedRefSet.has(t)))
            ) {
              return 'url(#arrow-search)'
            }
            if (l.indirect) return 'url(#arrow-indirect)'
            return 'url(#arrow-default)'
          })

        linkLabelSelection.attr('opacity', (l) => {
          const s = getRef(l.source)
          const t = getRef(l.target)
          const isSel = Boolean(selectedRef && (s === selectedRef || t === selectedRef))
          const isPathHit = activeAnimatedPathHighlight.edgeIds.has(l.id)
          return isSel || isPathHit || mode === 'facts-skills' ? 0.9 : 0
        })

        nodeSelection.select('.d3-node-hover-ring').attr('opacity', 0)
        scheduleTooltipClose()
      })

    // Interactive Node Drag Handlers (with Pin-on-Drag, Cluster 1-Hop Drag, Alignment Crosshairs & Elastic Tethers)
    let dragOriginX = 0
    let dragOriginY = 0
    let prevDragX = 0
    let prevDragY = 0

    const dragBehavior = d3
      .drag<SVGGElement, SimNode>()
      .on('start', function onDragStart(event: d3.D3DragEvent<SVGGElement, SimNode, SimNode>, d: SimNode) {
        clearHoverCloseTimer()
        if (!event.active && !isSimulationPausedRef.current) {
          simulation.alphaTarget(0.32).restart()
        }
        dragOriginX = d.x ?? width / 2
        dragOriginY = d.y ?? height / 2
        prevDragX = dragOriginX
        prevDragY = dragOriginY
        d.fx = dragOriginX
        d.fy = dragOriginY

        const g = d3.select(this)
        g.raise().classed('d3-node-dragging', true)
        g.select('.d3-node-hover-ring').attr('opacity', 1).style('stroke', 'var(--chart-3)')

        const neighborItems = neighborsByRef.get(d.ref) ?? []
        const isClusterActive =
          clusterDragModeRef.current || Boolean((event.sourceEvent as MouseEvent | undefined)?.shiftKey)

        // Show alignment crosshair guides
        dragGuideX
          .attr('x1', 0)
          .attr('y1', dragOriginY)
          .attr('x2', width)
          .attr('y2', dragOriginY)
          .attr('opacity', 0.45)
        dragGuideY
          .attr('x1', dragOriginX)
          .attr('y1', 0)
          .attr('x2', dragOriginX)
          .attr('y2', height)
          .attr('opacity', 0.45)

        // Highlight connected 1-hop tether links during drag
        linkSelection.classed('d3-drag-tether-line', (l) => {
          const s = getRef(l.source)
          const t = getRef(l.target)
          return s === d.ref || t === d.ref
        })

        setActiveDrag({
          ref: d.ref,
          label: d.label,
          kind: d.kind,
          x: Math.round(dragOriginX),
          y: Math.round(dragOriginY),
          neighborsCount: neighborItems.length,
          clusterDragActive: isClusterActive,
        })
      })
      .on('drag', function onDragging(event: d3.D3DragEvent<SVGGElement, SimNode, SimNode>, d: SimNode) {
        const clampedX = Math.max(24, Math.min(width - 24, event.x))
        const clampedY = Math.max(42, Math.min(height - 24, event.y))
        const deltaX = clampedX - prevDragX
        const deltaY = clampedY - prevDragY
        prevDragX = clampedX
        prevDragY = clampedY

        d.fx = clampedX
        d.fy = clampedY
        d.x = clampedX
        d.y = clampedY

        // Update alignment crosshair guides
        dragGuideX.attr('y1', clampedY).attr('y2', clampedY)
        dragGuideY.attr('x1', clampedX).attr('x2', clampedX)

        // Cluster Drag: pull 1-hop connected neighbors along with elastic coupling
        const isClusterActive =
          clusterDragModeRef.current || Boolean((event.sourceEvent as MouseEvent | undefined)?.shiftKey)
        const neighborItems = neighborsByRef.get(d.ref) ?? []

        if (isClusterActive && (Math.abs(deltaX) > 0.1 || Math.abs(deltaY) > 0.1)) {
          for (const item of neighborItems) {
            const nbNode = simNodeByRef.get(item.neighborRef)
            if (!nbNode || nbNode.ref === d.ref) continue
            const nextNbX = Math.max(24, Math.min(width - 24, (nbNode.x ?? width / 2) + deltaX * 0.55))
            const nextNbY = Math.max(42, Math.min(height - 24, (nbNode.y ?? height / 2) + deltaY * 0.55))
            nbNode.x = nextNbX
            nbNode.y = nextNbY
            if (nbNode.fx !== null && nbNode.fy !== null) {
              nbNode.fx = nextNbX
              nbNode.fy = nextNbY
            }
          }
        }

        if (isSimulationPausedRef.current) {
          // Even when simulation physics is paused, manually run tick geometry update so dragging remains 60fps responsive!
          renderSimulationTickFrame()
        }

        setActiveDrag({
          ref: d.ref,
          label: d.label,
          kind: d.kind,
          x: Math.round(clampedX),
          y: Math.round(clampedY),
          neighborsCount: neighborItems.length,
          clusterDragActive: isClusterActive,
        })
      })
      .on('end', function onDragEnd(event: d3.D3DragEvent<SVGGElement, SimNode, SimNode>, d: SimNode) {
        if (!event.active && !isSimulationPausedRef.current) {
          simulation.alphaTarget(0)
        }
        const g = d3.select(this)
        g.classed('d3-node-dragging', false)
        g.select('.d3-node-hover-ring').style('stroke', 'var(--chart-2)').attr('opacity', 0)

        dragGuideX.attr('opacity', 0)
        dragGuideY.attr('opacity', 0)
        linkSelection.classed('d3-drag-tether-line', false)

        const movedDist = Math.hypot((d.x ?? dragOriginX) - dragOriginX, (d.y ?? dragOriginY) - dragOriginY)
        const shouldPinNode = pinOnDragRef.current && movedDist > 4

        if (shouldPinNode) {
          d.fx = d.x ?? dragOriginX
          d.fy = d.y ?? dragOriginY
          d.pinned = true
          g.select('.d3-node-pinned-ring').transition().duration(160).attr('opacity', 0.95)
        } else if (!d.pinned) {
          d.fx = null
          d.fy = null
          g.select('.d3-node-pinned-ring').attr('opacity', 0)
        }

        physicsCache.set(d.ref, {
          x: d.x ?? dragOriginX,
          y: d.y ?? dragOriginY,
          vx: d.vx ?? 0,
          vy: d.vy ?? 0,
          fx: d.fx ?? null,
          fy: d.fy ?? null,
        })

        syncPinnedRefsList()
        setActiveDrag(null)
      })

    nodeSelection.call(dragBehavior)

    // Smooth Force-Simulation Tick Frame Renderer
    function renderSimulationTickFrame() {
      tickCounterRef.current += 1
      const tickNum = tickCounterRef.current
      const phaseProgress = (tickNum % 75) / 75

      // 1. Clamp nodes within canvas margins & persist positions/velocities to cache
      for (const n of simNodes) {
        const cx = Math.max(24, Math.min(width - 24, n.x ?? width / 2))
        const cy = Math.max(46, Math.min(height - 26, n.y ?? height / 2))
        n.x = cx
        n.y = cy
        physicsCache.set(n.ref, {
          x: cx,
          y: cy,
          vx: n.vx ?? 0,
          vy: n.vy ?? 0,
          fx: n.fx ?? null,
          fy: n.fy ?? null,
        })
      }

      // 2. Update curved quadratic Bézier link paths, mid-arc labels, animated path highlights, and tick signal particles
      const computeArcForLink = (d: SimLink) => {
        const sNode = d.source as SimNode
        const tNode = d.target as SimNode
        const targetRadius = tNode.kind === 'skill' ? 16 : tNode.ref === selectedRef ? 15 : 13
        return computeQuadraticEdgeArc(
          sNode.x ?? 0,
          sNode.y ?? 0,
          tNode.x ?? 0,
          tNode.y ?? 0,
          d.curvatureSign,
          targetRadius,
        )
      }

      linkSelection.attr('d', (d) => computeArcForLink(d).pathD)
      pathGlowSelection.attr('d', (d) => computeArcForLink(d).pathD)
      pathAnimatedStrokeSelection.attr('d', (d) => computeArcForLink(d).pathD)

      pathParticleSelection
        .attr('cx', (d, idx) => {
          const sNode = d.source as SimNode
          const arc = computeArcForLink(d)
          const t = (phaseProgress * 1.35 + (idx % 4) * 0.25) % 1
          return evaluateQuadraticBezierPoint(
            sNode.x ?? 0,
            sNode.y ?? 0,
            arc.ctrlX,
            arc.ctrlY,
            arc.clippedTx,
            arc.clippedTy,
            t,
          ).x
        })
        .attr('cy', (d, idx) => {
          const sNode = d.source as SimNode
          const arc = computeArcForLink(d)
          const t = (phaseProgress * 1.35 + (idx % 4) * 0.25) % 1
          return evaluateQuadraticBezierPoint(
            sNode.x ?? 0,
            sNode.y ?? 0,
            arc.ctrlX,
            arc.ctrlY,
            arc.clippedTx,
            arc.clippedTy,
            t,
          ).y
        })

      linkLabelSelection
        .attr('x', (d) => computeArcForLink(d).labelX)
        .attr('y', (d) => computeArcForLink(d).labelY)

      tickParticleSelection
        .attr('cx', (d, idx) => {
          const sNode = d.source as SimNode
          const arc = computeArcForLink(d)
          const t = (phaseProgress + (idx % 5) * 0.2) % 1
          return evaluateQuadraticBezierPoint(
            sNode.x ?? 0,
            sNode.y ?? 0,
            arc.ctrlX,
            arc.ctrlY,
            arc.clippedTx,
            arc.clippedTy,
            t,
          ).x
        })
        .attr('cy', (d, idx) => {
          const sNode = d.source as SimNode
          const arc = computeArcForLink(d)
          const t = (phaseProgress + (idx % 5) * 0.2) % 1
          return evaluateQuadraticBezierPoint(
            sNode.x ?? 0,
            sNode.y ?? 0,
            arc.ctrlX,
            arc.ctrlY,
            arc.clippedTx,
            arc.clippedTy,
            t,
          ).y
        })

      // 3. Translate node groups and modulate kinetic velocity rings by instantaneous speed
      nodeSelection.attr(
        'transform',
        (d) => `translate(${(d.x ?? 0).toFixed(1)},${(d.y ?? 0).toFixed(1)})`,
      )

      nodeSelection
        .select('.d3-kinetic-velocity-ring')
        .attr('r', (d) => {
          const speed = Math.hypot(d.vx ?? 0, d.vy ?? 0)
          return Math.min(26, 13 + speed * 1.4)
        })
        .attr('opacity', (d) => {
          const speed = Math.hypot(d.vx ?? 0, d.vy ?? 0)
          return speed > 0.35 ? Math.min(0.65, speed * 0.14) : 0
        })

      // 4. Update Semantic Cluster Convex Hull envelopes around grouped skills & traces
      if (mode === 'semantic-clusters' && activeSemanticClusters.length > 0) {
        clusterHullSelection.each(function updateClusterHullGeometry(c) {
          const g = d3.select(this)
          const memberPoints: Array<[number, number]> = []
          for (const ref of c.memberRefs) {
            const sn = simNodeByRef.get(ref)
            if (sn && sn.x !== undefined && sn.y !== undefined) {
              memberPoints.push([sn.x, sn.y])
            }
          }
          const hullGeom = computeSmoothClusterHullPath(memberPoints, 32)
          g.select<SVGPathElement>('path.d3-cluster-hull-envelope').attr('d', hullGeom.pathD)
          g.select<SVGTextElement>('text.d3-cluster-hull-label')
            .attr('x', hullGeom.centerX)
            .attr('y', Math.max(48, hullGeom.topY - 4))
        })
      }

      if (tickNum % 4 === 0) {
        setSimulationAlphaPct(Math.round(simulation.alpha() * 100))
      }
    }

    simulation.on('tick', renderSimulationTickFrame)
    simulation.on('end', () => {
      setSimulationAlphaPct(0)
    })

    // Render initial tick frame immediately so layout is visible even if paused
    renderSimulationTickFrame()
    syncPinnedRefsList()

    return () => {
      simulation.stop()
      simulationRef.current = null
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
    pulseMode,
    physicsPreset,
    clusterLayoutStyle,
    selectedClusterId,
    handleSelectCluster,
    timelineStepRefSet,
    activeFilterTags.length,
    activeAnimatedPathHighlight,
    d3ClusterHierarchyCoordinates,
    semanticClusterData,
    neighborsByRef,
    egoSpotlightRef,
    egoSpotlightNeighborSet,
    clearHoverCloseTimer,
    scheduleTooltipClose,
    syncPinnedRefsList,
  ])

  function handleZoom(factor: number) {
    if (!svgRef.current || !zoomRef.current) return
    d3.select(svgRef.current).transition().duration(180).call(zoomRef.current.scaleBy, factor)
  }

  function handleResetZoom() {
    if (!svgRef.current || !zoomRef.current) return
    d3.select(svgRef.current).transition().duration(200).call(zoomRef.current.transform, d3.zoomIdentity)
  }

  function handleReheatSimulation() {
    const sim = simulationRef.current
    if (!sim) return
    setIsSimulationPaused(false)
    isSimulationPausedRef.current = false
    sim.alpha(0.68).restart()
    setSimulationAlphaPct(68)
  }

  function handleTogglePauseSimulation() {
    const sim = simulationRef.current
    setIsSimulationPaused((prev) => {
      const next = !prev
      isSimulationPausedRef.current = next
      if (sim) {
        if (next) {
          sim.stop()
          setSimulationAlphaPct(0)
        } else {
          sim.alpha(Math.max(0.32, sim.alpha())).restart()
        }
      }
      return next
    })
  }

  function handleReleaseAllPinnedNodes() {
    for (const cached of nodePhysicsCacheRef.current.values()) {
      cached.fx = null
      cached.fy = null
    }
    const sim = simulationRef.current
    if (sim) {
      for (const node of sim.nodes()) {
        node.fx = null
        node.fy = null
        node.pinned = false
      }
      if (svgRef.current) {
        d3.select(svgRef.current)
          .selectAll('.d3-node-pinned-ring')
          .transition()
          .duration(180)
          .attr('opacity', 0)
      }
      if (!isSimulationPausedRef.current) {
        sim.alpha(0.48).restart()
      }
    }
    setPinnedRefs([])
  }

  function handleToggleSingleNodePin(nodeRef: string) {
    const sim = simulationRef.current
    if (!sim) return
    const targetNode = sim.nodes().find((n) => n.ref === nodeRef)
    if (!targetNode) return
    const cached = nodePhysicsCacheRef.current.get(nodeRef)
    const willPin = !(targetNode.fx !== null && targetNode.fx !== undefined)

    if (willPin) {
      targetNode.fx = targetNode.x ?? dimensions.width / 2
      targetNode.fy = targetNode.y ?? dimensions.height / 2
      targetNode.pinned = true
      if (cached) {
        cached.fx = targetNode.fx
        cached.fy = targetNode.fy
      }
    } else {
      targetNode.fx = null
      targetNode.fy = null
      targetNode.pinned = false
      if (cached) {
        cached.fx = null
        cached.fy = null
      }
    }

    if (svgRef.current) {
      d3.select(svgRef.current)
        .selectAll<SVGGElement, SimNode>('g.d3-node-group')
        .filter((d) => d.ref === nodeRef)
        .select('.d3-node-pinned-ring')
        .transition()
        .duration(160)
        .attr('opacity', willPin ? 0.95 : 0)
    }

    syncPinnedRefsList()
    if (!willPin && !isSimulationPausedRef.current) {
      sim.alpha(0.35).restart()
    }
  }

  const tooltipNeighbors = useMemo(() => {
    if (!tooltip) return []
    return (neighborsByRef.get(tooltip.node.ref) ?? []).slice(0, 4)
  }, [tooltip, neighborsByRef])

  const tooltipMemoryRecord = useMemo(() => {
    if (!tooltip || tooltip.node.kind !== 'memory' || !memoriesByKey) return null
    return memoriesByKey.get(tooltip.node.id) ?? null
  }, [tooltip, memoriesByKey])

  const tooltipSearchHit = useMemo(() => {
    if (!tooltip || !searchHitByRef) return null
    return searchHitByRef.get(tooltip.node.ref) ?? null
  }, [tooltip, searchHitByRef])

  const tooltipSemanticCluster = useMemo(() => {
    if (!tooltip) return null
    return semanticClusterData.clusterByNodeRef.get(tooltip.node.ref) ?? null
  }, [tooltip, semanticClusterData.clusterByNodeRef])

  const pulsingNodesCount = useMemo(() => {
    if (pulseMode === 'off') return 0
    if (pulseMode === 'all') return graphData.nodes.length
    return graphData.nodes.filter(
      (n) =>
        n.ref === selectedRef ||
        n.degree >= 2 ||
        n.kind === 'skill' ||
        n.kind === 'memory' ||
        (searchActive && matchedRefSet.has(n.ref)) ||
        Boolean(timelineStepRefSet?.has(n.ref)),
    ).length
  }, [pulseMode, graphData.nodes, selectedRef, searchActive, matchedRefSet, timelineStepRefSet])

  const isTooltipNodePositionPinned = Boolean(
    tooltip && pinnedRefs.includes(tooltip.node.ref),
  )

  return (
    <div ref={containerRef} className="relative bg-slate-950 select-none">
      {/* Top Overlay Toolbar: Pulse Mode + Force Simulation Physics & Drag Controls + D3 Cluster Layout + Zoom */}
      <div className="absolute top-2.5 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
          {/* Pulse Mode Switch */}
          <div
            role="group"
            aria-label="Tryb animacji pulsowania węzłów D3"
            className="inline-flex items-center gap-1 bg-slate-900/90 border border-slate-700/80 rounded-md p-1 text-[11px] font-mono"
          >
            <Activity className="w-3.5 h-3.5 text-emerald-400 ml-1 shrink-0" />
            <button
              type="button"
              onClick={() => setPulseMode('adaptive')}
              className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                pulseMode === 'adaptive'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Subtelne pulsowanie dla hubów wiedzy, wybranych węzłów i trafień wyszukiwania"
            >
              Puls: Huby ({pulsingNodesCount})
            </button>
            <button
              type="button"
              onClick={() => setPulseMode('all')}
              className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                pulseMode === 'all'
                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Subtelne pulsowanie wszystkich widocznych węzłów"
            >
              Wszystkie
            </button>
            <button
              type="button"
              onClick={() => setPulseMode('off')}
              className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                pulseMode === 'off'
                  ? 'bg-slate-700 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Wyłącz animacje pulsowania węzłów"
            >
              Wył.
            </button>
          </div>

          {/* Force-Simulation Tick & Drag Controls */}
          <div
            role="group"
            aria-label="Sterowanie symulacją siłową D3 i przeciąganiem węzłów"
            className="inline-flex items-center gap-1 bg-slate-900/90 border border-slate-700/80 rounded-md p-1 text-[11px] font-mono"
          >
            <button
              type="button"
              onClick={handleReheatSimulation}
              aria-label="Impuls symulacji siłowej D3"
              title="Wstrząśnij i przelicz układ sprężysty (Reheat Force Simulation)"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-amber-300 hover:bg-amber-500/20 cursor-pointer transition-colors"
            >
              <Flame className="w-3 h-3" />
              <span className="tabular-nums">
                {simulationAlphaPct > 0 ? `α ${simulationAlphaPct}%` : 'Impuls'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleTogglePauseSimulation}
              aria-label={isSimulationPaused ? 'Wznów symulację siłową' : 'Zamroź symulację siłową'}
              title={isSimulationPaused ? 'Wznów ticki symulacji siłowej D3' : 'Zamroź bieżący układ siłowy'}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer transition-colors ${
                isSimulationPaused
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              {isSimulationPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              <span>{isSimulationPaused ? 'Fizyka: Stop' : 'Fizyka: Żywa'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPinOnDrag((v) => !v)}
              aria-pressed={pinOnDrag}
              title="Automatycznie przypinaj współrzędne węzła (fx/fy) po przeciągnięciu myszą (dwuklik uwalnia węzeł)"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer transition-colors ${
                pinOnDrag
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Anchor className="w-3 h-3" />
              <span>Pin-on-Drag</span>
            </button>

            <button
              type="button"
              onClick={() => setClusterDragMode((v) => !v)}
              aria-pressed={clusterDragMode}
              title="Przeciągaj węzeł razem z jego powiązanymi sąsiadami 1-hop (lub przytrzymaj klawisz Shift podczas przeciągania)"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer transition-colors ${
                clusterDragMode
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <GitBranch className="w-3 h-3" />
              <span>Klaster 1-hop</span>
            </button>

            {mode === 'semantic-clusters' ? (
              <div className="inline-flex items-center gap-1 pl-1 border-l border-slate-700">
                <button
                  type="button"
                  onClick={() => setClusterLayoutStyle('force-hulls')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    clusterLayoutStyle === 'force-hulls'
                      ? 'bg-violet-500/25 text-violet-200 border border-violet-400/50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Obwiednie klastrów semantycznych (d3.polygonHull) + przyciąganie siłowe D3"
                >
                  <Layers className="w-3 h-3" />
                  <span>Obwiednie D3</span>
                </button>
                <button
                  type="button"
                  onClick={() => setClusterLayoutStyle('dendrogram')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    clusterLayoutStyle === 'dendrogram'
                      ? 'bg-violet-500/25 text-violet-200 border border-violet-400/50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Hierarchiczne drzewo klastrów (d3.hierarchy + d3.cluster): Domena → Skill → Ślady wykonania"
                >
                  <Network className="w-3 h-3" />
                  <span>Drzewo d3.cluster</span>
                </button>
              </div>
            ) : (
              <select
                aria-label="Profil sprężystości symulacji siłowej"
                value={physicsPreset}
                onChange={(e) => setPhysicsPreset(e.target.value as ForcePhysicsPreset)}
                className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300 text-[10px] font-mono cursor-pointer"
              >
                <option value="balanced">Układ: Zbalansowany</option>
                <option value="clustered">Układ: Zwarty</option>
                <option value="expansive">Układ: Szeroki</option>
              </select>
            )}
          </div>

          {pinnedRefs.length > 0 && (
            <button
              type="button"
              onClick={handleReleaseAllPinnedNodes}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[11px] font-mono hover:bg-emerald-500/30 cursor-pointer"
              title="Uwolnij wszystkie przypięte węzły (fx/fy) i pozwól symulacji siłowej wyznaczyć równowagę"
            >
              <Unlock className="w-3 h-3 text-emerald-300" />
              <span>Uwolnij przypięte ({pinnedRefs.length})</span>
            </button>
          )}

          {selectedClusterId && (
            <button
              type="button"
              onClick={() => handleSelectCluster(null)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-violet-500/20 border border-violet-400/50 text-violet-200 text-[11px] font-mono hover:bg-violet-500/30 cursor-pointer"
              title="Wyczyść izolację klastra semantycznego"
            >
              <Layers className="w-3 h-3 text-violet-300" />
              <span>
                Klaster:{' '}
                {semanticClusterData.clusters.find((c) => c.id === selectedClusterId)?.shortLabel ??
                  selectedClusterId}
              </span>
              <X className="w-3 h-3" />
            </button>
          )}

          {egoSpotlightRef && (
            <button
              type="button"
              onClick={() => setEgoSpotlightRef(null)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-500/20 border border-sky-400/50 text-sky-200 text-[11px] font-mono hover:bg-sky-500/30 cursor-pointer"
              title="Wyłącz filtr sąsiedztwa 1-hop"
            >
              <Crosshair className="w-3 h-3 text-sky-300" />
              <span>Sąsiedztwo 1-hop: {egoSpotlightRef.slice(0, 22)}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 bg-slate-900/90 border border-slate-700/80 rounded-md p-1 pointer-events-auto">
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
      </div>

      {/* Enter/Exit Transition & Animated Path Highlight Telemetry Pill */}
      {(transitionTelemetry.enteredCount > 0 ||
        transitionTelemetry.exitedCount > 0 ||
        transitionTelemetry.activePathEdgesCount > 0) &&
        !activeDrag && (
          <div
            aria-label="Telemetria przejść enter/exit i podświetlonych ścieżek D3"
            className="absolute bottom-11 right-3 z-10 inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-slate-900/95 border border-amber-500/40 text-[10px] font-mono text-slate-200 pointer-events-none shadow-md"
          >
            <Route className="w-3 h-3 text-amber-400 shrink-0" />
            {transitionTelemetry.enteredCount > 0 && (
              <span className="text-emerald-300 tabular-nums">
                +{transitionTelemetry.enteredCount} enter
              </span>
            )}
            {transitionTelemetry.exitedCount > 0 && (
              <span className="text-rose-300 tabular-nums">
                -{transitionTelemetry.exitedCount} exit
              </span>
            )}
            {transitionTelemetry.activePathEdgesCount > 0 && (
              <span className="text-amber-300 tabular-nums">
                {transitionTelemetry.activePathEdgesCount} animowanych ścieżek
              </span>
            )}
          </div>
        )}

      {/* Live Drag Coordinate & Elastic Tether HUD Pill */}
      {activeDrag && (
        <div className="absolute bottom-11 left-3 z-10 inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-slate-900/95 border border-emerald-500/50 text-[11px] font-mono text-slate-100 pointer-events-none shadow-lg">
          <Move className="w-3.5 h-3.5 text-emerald-400" />
          <span className="font-semibold text-emerald-300">{activeDrag.label}</span>
          <span className="text-slate-400 tabular-nums">
            ({activeDrag.x}px, {activeDrag.y}px)
          </span>
          <span className="text-slate-400">
            · {activeDrag.neighborsCount} więzów 1-hop
          </span>
          {activeDrag.clusterDragActive && (
            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-sky-300 text-[10px]">
              Przeciąganie klastra 1-hop
            </span>
          )}
        </div>
      )}

      {graphData.nodes.length === 0 ? (
        <div className="h-[460px] flex items-center justify-center text-xs text-slate-400 px-6 text-center">
          Brak węzłów do wyświetlenia w tym trybie. Dodaj notatki pamięci lub skille, aby zobaczyć połączenia.
        </div>
      ) : (
        <svg
          ref={svgRef}
          width={dimensions.width}
          height={dimensions.height}
          viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
          className="w-full h-[460px] block"
          role="img"
          aria-label="Interaktywny diagram połączeń D3.js między faktami, skillami i klastrami semantycznymi z animacją enter/exit, podświetlaniem ścieżek, symulacją siłową i podpowiedziami hover"
        >
          {/* Interactive Hover Tooltip rendered via SVG foreignObject (zero inline style attributes) */}
          {tooltip && !activeDrag && (
            <foreignObject
              x={tooltip.x}
              y={tooltip.y}
              width={TOOLTIP_WIDTH}
              height={TOOLTIP_HEIGHT}
              className="overflow-visible"
            >
              <div
                role="dialog"
                aria-label={`Podpowiedź węzła ${tooltip.node.label}`}
                onMouseEnter={() => {
                  isHoveringTooltipCardRef.current = true
                  clearHoverCloseTimer()
                }}
                onMouseLeave={() => {
                  isHoveringTooltipCardRef.current = false
                  if (!tooltip.pinned) {
                    scheduleTooltipClose()
                  }
                }}
                className="d3-interactive-tooltip-card w-[312px] p-3 rounded-lg bg-slate-900/95 border border-slate-700 text-[11px] text-slate-100 shadow-2xl space-y-2 backdrop-blur-xs"
              >
                {/* Tooltip Header: Kind + Badges + Pin/Close */}
                <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-slate-800">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${KIND_DOT_CLASS[tooltip.node.kind]}`}
                    />
                    <span className="font-mono text-[10px] text-slate-300 font-semibold">
                      {KIND_LABELS[tooltip.node.kind]}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      · {tooltip.node.degree} rel.
                    </span>
                    {tooltipSemanticCluster && (
                      <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-500/40 text-[9px] font-mono text-violet-300">
                        {tooltipSemanticCluster.shortLabel}
                      </span>
                    )}
                    {tooltip.node.degree >= 3 && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-[9px] font-mono text-emerald-300">
                        HUB WIEDZY
                      </span>
                    )}
                    {isTooltipNodePositionPinned && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-[9px] font-mono text-emerald-200">
                        PRZYPIĘTY (FX/FY)
                      </span>
                    )}
                    {timelineStepRefSet?.has(tooltip.node.ref) && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[9px] font-mono text-amber-300">
                        KROK OSI CZASU
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleSingleNodePin(tooltip.node.ref)}
                      aria-label={
                        isTooltipNodePositionPinned
                          ? 'Uwolnij pozycję węzła w symulacji'
                          : 'Zablokuj pozycję węzła (fx/fy)'
                      }
                      title={
                        isTooltipNodePositionPinned
                          ? 'Uwolnij pozycję węzła w symulacji siłowej'
                          : 'Zablokuj współrzędne węzła (fx/fy) na płótnie'
                      }
                      className={`p-1 rounded cursor-pointer ${
                        isTooltipNodePositionPinned
                          ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/50'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                      }`}
                    >
                      <Anchor className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTooltip((prev) => (prev ? { ...prev, pinned: !prev.pinned } : null))
                      }
                      aria-label={tooltip.pinned ? 'Odepnij kartę podpowiedzi' : 'Przypnij kartę podpowiedzi'}
                      title={tooltip.pinned ? 'Odepnij kartę podpowiedzi' : 'Przypnij kartę podpowiedzi na ekranie'}
                      className={`p-1 rounded cursor-pointer ${
                        tooltip.pinned
                          ? 'bg-sky-500/25 text-sky-300 border border-sky-500/50'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                      }`}
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        isHoveringTooltipCardRef.current = false
                        setTooltip(null)
                      }}
                      aria-label="Zamknij podpowiedź"
                      className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Title, Monospace Ref & Updated Timestamp */}
                <div>
                  <p className="font-semibold font-mono text-xs text-white break-words leading-snug">
                    {tooltip.node.label}
                  </p>
                  <p className="font-mono text-[10px] text-slate-400 tabular-nums mt-0.5 truncate">
                    {tooltip.node.ref} · {formatTimestamp(tooltip.node.updatedAt)}
                  </p>
                </div>

                {/* Content Preview / Memory Tags / Search Score */}
                {(tooltip.node.subtitle || tooltipMemoryRecord || tooltipSearchHit) && (
                  <div className="p-2 rounded bg-slate-950/90 border border-slate-800 space-y-1">
                    {tooltip.node.subtitle && (
                      <p className="text-slate-300 text-[11px] line-clamp-2 break-words leading-relaxed">
                        {tooltip.node.subtitle}
                      </p>
                    )}
                    {tooltipMemoryRecord && (
                      <p className="font-mono text-[10px] text-emerald-300/90 truncate">
                        Tagi:{' '}
                        {Array.isArray(tooltipMemoryRecord.tags) && tooltipMemoryRecord.tags.length > 0
                          ? tooltipMemoryRecord.tags.join(', ')
                          : 'brak'}{' '}
                        · Autorzy:{' '}
                        {Array.isArray(tooltipMemoryRecord.authors) && tooltipMemoryRecord.authors.length > 0
                          ? tooltipMemoryRecord.authors.join(', ')
                          : 'system'}
                      </p>
                    )}
                    {tooltipSearchHit && (
                      <p className="font-mono text-[10px] text-amber-300 truncate">
                        Trafienie wyszukiwania · score {tooltipSearchHit.score} · pola:{' '}
                        {Array.isArray(tooltipSearchHit.matchedFields)
                          ? tooltipSearchHit.matchedFields.join(', ')
                          : '—'}
                      </p>
                    )}
                  </div>
                )}

                {/* Interactive 1-Hop Connected Neighbors */}
                {tooltipNeighbors.length > 0 && (
                  <div className="space-y-1">
                    <p className="font-mono text-[10px] text-slate-400 flex items-center justify-between">
                      <span>Powiązane węzły (kliknij, aby przejść):</span>
                      <span>{(neighborsByRef.get(tooltip.node.ref) ?? []).length} łącznie</span>
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {tooltipNeighbors.map((nb, idx) => (
                        <button
                          key={`${nb.neighborRef}-${nb.relation}-${idx}`}
                          type="button"
                          onClick={() => {
                            onSelectRef(nb.neighborRef)
                            const targetSimNode = graphData.nodes.find((n) => n.ref === nb.neighborRef)
                            if (targetSimNode) {
                              setTooltip((prev) =>
                                prev ? { ...prev, node: targetSimNode, pinned: true } : null,
                              )
                            }
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-slate-700 border border-slate-700 hover:border-sky-400 text-[10px] font-mono text-slate-200 cursor-pointer max-w-full"
                          title={`${nb.direction === 'out' ? '→' : '←'} ${nb.relation}: ${nb.neighborLabel}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${KIND_DOT_CLASS[nb.neighborKind]}`}
                          />
                          <span className="text-slate-400">{nb.direction === 'out' ? '→' : '←'}</span>
                          <span className="text-sky-300 truncate max-w-[95px]">{nb.neighborLabel}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Interactive Action Footer */}
                <div className="pt-1.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectRef(tooltip.node.ref)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium text-[10px] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Zbadaj węzeł</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEgoSpotlightRef((prev) =>
                          prev === tooltip.node.ref ? null : tooltip.node.ref,
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-mono text-[10px] cursor-pointer ${
                        egoSpotlightRef === tooltip.node.ref
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                      }`}
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>{egoSpotlightRef === tooltip.node.ref ? 'Pokaż wszystkie' : 'Skup 1-hop'}</span>
                    </button>
                  </div>

                  {onQuickLinkFromSelected && selectedRef && selectedRef !== tooltip.node.ref ? (
                    <button
                      type="button"
                      onClick={() => onQuickLinkFromSelected(tooltip.node.ref)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-mono text-[10px] cursor-pointer"
                      title={`Utwórz krawędź relacji między ${selectedRef} a ${tooltip.node.ref}`}
                    >
                      <Link2 className="w-3 h-3" />
                      <span>Powiąż</span>
                    </button>
                  ) : (
                    onNavigateEntity &&
                    (tooltip.node.kind === 'skill' ||
                      tooltip.node.kind === 'session' ||
                      tooltip.node.kind === 'task') && (
                      <button
                        type="button"
                        onClick={() => onNavigateEntity(tooltip.node.kind, tooltip.node.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-mono text-[10px] cursor-pointer"
                      >
                        <span>Moduł</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )
                  )}
                </div>
              </div>
            </foreignObject>
          )}
        </svg>
      )}

      {/* Clean Legend & Telemetry Status Bar */}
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
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full inline-block bg-red-500" />
            Ślad wykonania
          </span>
          {mode === 'facts-skills' && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t border-dashed border-emerald-400 inline-block" />
              Połączenie pośrednie (2-hop)
            </span>
          )}
          {mode === 'semantic-clusters' && (
            <span className="inline-flex items-center gap-1.5 text-violet-300">
              <span className="w-4 border-t-2 border-dashed border-violet-400 inline-block" />
              Klastry semantyczne ({semanticClusterData.clusters.length})
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-2 h-2 rounded-full inline-block bg-sky-400 animate-ping" />
            Enter/Exit + Ścieżki + Ticki
          </span>
        </div>
        <span className="text-slate-500">
          {activeDrag
            ? `Przeciąganie: ${activeDrag.ref} · ${pinOnDrag ? 'Zostanie przypięty (fx/fy)' : 'Powrót sprężysty'}`
            : hoveredRef
              ? `Podgląd: ${hoveredRef} · Dwuklik uwalnia przypięcie (fx/fy)`
              : 'Przeciągnij = przypnij (Shift = klaster 1-hop) · Dwuklik = uwolnij · Najedź = karta'}
        </span>
      </div>
    </div>
  )
}
