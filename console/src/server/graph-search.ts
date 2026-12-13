import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { nodeRef, type GraphEntityKind, type GraphRelation, type KnowledgeEdge } from '../../agent-env-mcp-server/src/store/graph.js'

export interface GraphSnapshotNode {
  ref: string
  kind: GraphEntityKind
  id: string
  label: string
  subtitle: string
  updatedAt: string
  degree: number
}

export interface GraphNeighborSummary {
  ref: string
  kind: GraphEntityKind
  id: string
  label: string
  relation: GraphRelation
  direction: 'out' | 'in'
  note: string | null
}

export interface GraphFullTextHit {
  ref: string
  kind: GraphEntityKind
  id: string
  label: string
  subtitle: string
  excerpt: string
  score: number
  matchedFields: string[]
  tags: string[]
  updatedAt: string
  degree: number
  neighbors: GraphNeighborSummary[]
}

export interface GraphFullTextSearchResult {
  query: string
  terms: string[]
  total: number
  countsByKind: Partial<Record<GraphEntityKind, number>>
  hits: GraphFullTextHit[]
  matchedEdgeIds: string[]
  matchedNodes: GraphSnapshotNode[]
}

interface SearchableField {
  name: string
  text: string
  weight: number
}

interface SearchableEntity {
  node: GraphSnapshotNode
  tags: string[]
  fields: SearchableField[]
}

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function parseSearchTerms(query: string): { phrases: string[]; tokens: string[]; displayTerms: string[] } {
  const phrases: string[] = []
  const displayTerms: string[] = []
  let remainder = query

  const quoteRe = /"([^"]+)"/g
  let match: RegExpExecArray | null
  while ((match = quoteRe.exec(query)) !== null) {
    const raw = (match[1] ?? '').trim()
    if (raw) {
      phrases.push(normalizeForMatch(raw))
      displayTerms.push(raw)
    }
  }
  remainder = remainder.replace(quoteRe, ' ')

  const rawTokens = remainder
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)

  const tokens = Array.from(new Set(rawTokens.map(normalizeForMatch).filter(Boolean)))
  for (const t of rawTokens) {
    if (!displayTerms.some((d) => d.toLowerCase() === t.toLowerCase())) {
      displayTerms.push(t)
    }
  }

  return { phrases, tokens, displayTerms }
}

function buildExcerpt(text: string, terms: string[], maxLen = 220): string {
  const collapsed = text.replace(/\s+/g, ' ').trim()
  if (!collapsed) return ''
  if (collapsed.length <= maxLen) return collapsed

  const normalized = normalizeForMatch(collapsed)
  let bestIdx = -1
  for (const term of terms) {
    if (!term) continue
    const idx = normalized.indexOf(term)
    if (idx >= 0 && (bestIdx === -1 || idx < bestIdx)) {
      bestIdx = idx
    }
  }

  if (bestIdx === -1) {
    return `${collapsed.slice(0, maxLen - 1)}…`
  }

  const start = Math.max(0, bestIdx - 60)
  const end = Math.min(collapsed.length, start + maxLen)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < collapsed.length ? '…' : ''
  return `${prefix}${collapsed.slice(start, end).trim()}${suffix}`
}

async function collectGraphEntities(stores: UnifiedStores): Promise<{
  edges: KnowledgeEdge[]
  entities: SearchableEntity[]
  nodeByRef: Map<string, GraphSnapshotNode>
  degreeMap: Map<string, number>
}> {
  const [edges, memories, skillMetas, tasks, reflections, suites, runs, traces, handovers] = await Promise.all([
    stores.graph.listEdges(),
    stores.memory.list(),
    stores.skills.list(),
    stores.tasks.list({ limit: 150 }),
    stores.reflections.list(),
    stores.evals.listSuites(),
    stores.runs.list(50),
    stores.traces.read({ limit: 250 }),
    stores.handovers.list(40),
  ])

  const fullSkills = await Promise.all(
    skillMetas.map(async (meta) => ({
      meta,
      full: await stores.skills.read(meta.slug).catch(() => null),
    })),
  )

  const degreeMap = new Map<string, number>()
  for (const edge of edges) {
    const a = nodeRef(edge.fromKind, edge.fromId)
    const b = nodeRef(edge.toKind, edge.toId)
    degreeMap.set(a, (degreeMap.get(a) ?? 0) + 1)
    degreeMap.set(b, (degreeMap.get(b) ?? 0) + 1)
  }

  const entities: SearchableEntity[] = []
  const nodeByRef = new Map<string, GraphSnapshotNode>()

  function addEntity(entity: SearchableEntity): void {
    if (nodeByRef.has(entity.node.ref)) return
    nodeByRef.set(entity.node.ref, entity.node)
    entities.push(entity)
  }

  for (const { meta, full } of fullSkills) {
    const ref = nodeRef('skill', meta.slug)
    const node: GraphSnapshotNode = {
      ref,
      kind: 'skill',
      id: meta.slug,
      label: meta.name,
      subtitle: `${meta.latestVersion ?? 'v1'} · ${meta.description}`,
      updatedAt: meta.updatedAt,
      degree: degreeMap.get(ref) ?? 0,
    }
    addEntity({
      node,
      tags: [meta.latestVersion ?? 'v1', ...(meta.source ? [meta.source] : [])],
      fields: [
        { name: 'name', text: `${meta.name} ${meta.slug}`, weight: 10 },
        { name: 'description', text: meta.description, weight: 7 },
        { name: 'instructions', text: full?.instructions ?? '', weight: 5 },
        { name: 'authors', text: meta.authors.join(' '), weight: 3 },
      ],
    })
  }

  for (const m of memories) {
    const ref = nodeRef('memory', m.key)
    const node: GraphSnapshotNode = {
      ref,
      kind: 'memory',
      id: m.key,
      label: m.key,
      subtitle: m.value.replace(/\s+/g, ' ').slice(0, 120),
      updatedAt: m.updatedAt,
      degree: degreeMap.get(ref) ?? 0,
    }
    addEntity({
      node,
      tags: m.tags,
      fields: [
        { name: 'key', text: m.key, weight: 10 },
        { name: 'tags', text: m.tags.join(' '), weight: 7 },
        { name: 'value', text: m.value, weight: 6 },
        { name: 'authors', text: m.authors.join(' '), weight: 3 },
      ],
    })
  }

  for (const r of reflections) {
    const ref = nodeRef('reflection', r.id)
    const node: GraphSnapshotNode = {
      ref,
      kind: 'reflection',
      id: r.id,
      label: r.title,
      subtitle: `${r.verificationStatus} · evidence: ${r.evidence.length}`,
      updatedAt: r.updatedAt,
      degree: degreeMap.get(ref) ?? 0,
    }
    addEntity({
      node,
      tags: [r.severity, r.verificationStatus],
      fields: [
        { name: 'title', text: r.title, weight: 10 },
        { name: 'hypothesis', text: r.rootCauseHypothesis, weight: 6 },
        { name: 'observations', text: r.observations.join('\n'), weight: 5 },
        { name: 'evidence', text: r.evidence.map((ev) => `${ev.tool} ${ev.rawExcerpt}`).join('\n'), weight: 5 },
        {
          name: 'proposals',
          text: r.proposals.map((p) => `${p.title} ${p.targetName} ${p.rationale}`).join('\n'),
          weight: 4,
        },
      ],
    })
  }

  for (const e of suites) {
    const ref = nodeRef('eval', e.id)
    const node: GraphSnapshotNode = {
      ref,
      kind: 'eval',
      id: e.id,
      label: e.name,
      subtitle: `${e.assertions.length} assertions`,
      updatedAt: e.updatedAt,
      degree: degreeMap.get(ref) ?? 0,
    }
    addEntity({
      node,
      tags: e.targetSkillSlug ? [e.targetSkillSlug] : [],
      fields: [
        { name: 'name', text: e.name, weight: 10 },
        { name: 'description', text: e.description, weight: 7 },
        { name: 'prompt', text: e.prompt, weight: 5 },
        {
          name: 'assertions',
          text: e.assertions.map((a) => `${a.kind} ${a.target} ${a.description}`).join('\n'),
          weight: 4,
        },
      ],
    })
  }

  for (const t of tasks) {
    const ref = nodeRef('task', t.id)
    const node: GraphSnapshotNode = {
      ref,
      kind: 'task',
      id: t.id,
      label: t.title,
      subtitle: `status: ${t.status}${t.note ? ` · ${t.note.slice(0, 80)}` : ''}`,
      updatedAt: t.updatedAt,
      degree: degreeMap.get(ref) ?? 0,
    }
    addEntity({
      node,
      tags: [t.status],
      fields: [
        { name: 'title', text: t.title, weight: 10 },
        { name: 'note', text: t.note, weight: 6 },
        { name: 'status', text: `${t.status} ${t.agent}`, weight: 3 },
      ],
    })
  }

  for (const run of runs) {
    const ref = nodeRef('run', run.id)
    const node: GraphSnapshotNode = {
      ref,
      kind: 'run',
      id: run.id,
      label: run.title,
      subtitle: `${run.status} · ${run.stepsUsed} steps`,
      updatedAt: run.updatedAt,
      degree: degreeMap.get(ref) ?? 0,
    }
    addEntity({
      node,
      tags: [run.status, ...(run.skillSlug ? [run.skillSlug] : [])],
      fields: [
        { name: 'title', text: run.title, weight: 10 },
        { name: 'prompt', text: run.prompt, weight: 6 },
        { name: 'output', text: run.finalOutput ?? '', weight: 5 },
        { name: 'error', text: run.errorReason ?? '', weight: 6 },
      ],
    })
  }

  for (const tr of traces) {
    const ref = nodeRef('trace', tr.id)
    const toolName = tr.tool ?? tr.kind
    const argsSnippet = tr.args ? tr.args.replace(/\s+/g, ' ').slice(0, 90) : ''
    const errSnippet = tr.error ? tr.error.replace(/\s+/g, ' ').slice(0, 90) : ''
    const subtitleParts = [
      tr.status,
      tr.agent,
      tr.durationMs !== undefined ? `${tr.durationMs} ms` : null,
      errSnippet || argsSnippet || null,
    ].filter(Boolean)

    const node: GraphSnapshotNode = {
      ref,
      kind: 'trace',
      id: tr.id,
      label: `${toolName} (${tr.status})`,
      subtitle: subtitleParts.join(' · '),
      updatedAt: tr.ts,
      degree: degreeMap.get(ref) ?? 0,
    }
    addEntity({
      node,
      tags: [tr.status, toolName, tr.sessionId],
      fields: [
        { name: 'tool', text: `${toolName} ${tr.id}`, weight: 10 },
        { name: 'args', text: tr.args ?? '', weight: 7 },
        { name: 'error', text: tr.error ?? '', weight: 8 },
        { name: 'session', text: `${tr.sessionId} ${tr.agent} ${tr.status}`, weight: 5 },
      ],
    })
  }

  for (const h of handovers) {
    const ref = nodeRef('handover', h.id)
    const node: GraphSnapshotNode = {
      ref,
      kind: 'handover',
      id: h.id,
      label: h.title,
      subtitle: `${h.sessionId} · ${h.summary.slice(0, 90)}`,
      updatedAt: h.updatedAt,
      degree: degreeMap.get(ref) ?? 0,
    }
    addEntity({
      node,
      tags: [h.sessionId, h.agent],
      fields: [
        { name: 'title', text: h.title, weight: 10 },
        { name: 'summary', text: h.summary, weight: 7 },
        { name: 'done_next', text: [...h.done, ...h.next, ...h.blockers, ...h.artifacts].join('\n'), weight: 5 },
      ],
    })
  }

  // Ensure any edge-referenced node not present above is still inspectable & searchable
  for (const edge of edges) {
    for (const side of [
      { kind: edge.fromKind, id: edge.fromId },
      { kind: edge.toKind, id: edge.toId },
    ]) {
      const ref = nodeRef(side.kind, side.id)
      if (!nodeByRef.has(ref)) {
        const node: GraphSnapshotNode = {
          ref,
          kind: side.kind,
          id: side.id,
          label: side.id,
          subtitle: `Related node (${side.kind})`,
          updatedAt: edge.createdAt,
          degree: degreeMap.get(ref) ?? 1,
        }
        addEntity({
          node,
          tags: [side.kind],
          fields: [{ name: 'id', text: `${side.kind} ${side.id}`, weight: 8 }],
        })
      }
    }
  }

  return { edges, entities, nodeByRef, degreeMap }
}

export async function buildGraphSnapshot(stores: UnifiedStores): Promise<{
  nodes: GraphSnapshotNode[]
  edges: KnowledgeEdge[]
}> {
  const { edges, entities } = await collectGraphEntities(stores)

  // Keep graph view rich without overwhelming it: include all skills, memories, reflections, evals,
  // tasks, handovers, edge-connected traces/sessions, plus up to 15 recent runs & 20 recent tool traces.
  const edgeConnectedRefs = new Set<string>()
  for (const edge of edges) {
    edgeConnectedRefs.add(nodeRef(edge.fromKind, edge.fromId))
    edgeConnectedRefs.add(nodeRef(edge.toKind, edge.toId))
  }

  let runCount = 0
  let unlinkedTraceCount = 0
  const nodes: GraphSnapshotNode[] = []

  for (const entity of entities) {
    const { node } = entity
    if (node.kind === 'run') {
      if (!edgeConnectedRefs.has(node.ref) && runCount >= 15) continue
      runCount += 1
    } else if (node.kind === 'trace') {
      if (!edgeConnectedRefs.has(node.ref) && unlinkedTraceCount >= 20) continue
      if (!edgeConnectedRefs.has(node.ref)) unlinkedTraceCount += 1
    }
    nodes.push(node)
  }

  return { nodes, edges }
}

export async function searchMemoryGraph(
  stores: UnifiedStores,
  options: {
    query: string
    kinds?: GraphEntityKind[]
    limit?: number
  },
): Promise<GraphFullTextSearchResult> {
  const trimmed = options.query.trim()
  const { phrases, tokens, displayTerms } = parseSearchTerms(trimmed)
  const normalizedQuery = normalizeForMatch(trimmed)
  const allSearchTerms = Array.from(new Set([...phrases, ...tokens]))
  const limit = Math.min(Math.max(options.limit ?? 40, 1), 100)
  const kindSet = options.kinds && options.kinds.length > 0 ? new Set<GraphEntityKind>(options.kinds) : null

  const { edges, entities, nodeByRef } = await collectGraphEntities(stores)

  // Build adjacency list for fast 1-hop neighbor lookup and edge text matching
  const adjacency = new Map<string, Array<{ edge: KnowledgeEdge; otherRef: string; direction: 'out' | 'in' }>>()
  const matchedEdgeIds = new Set<string>()

  for (const edge of edges) {
    const from = nodeRef(edge.fromKind, edge.fromId)
    const to = nodeRef(edge.toKind, edge.toId)

    const outList = adjacency.get(from) ?? []
    outList.push({ edge, otherRef: to, direction: 'out' })
    adjacency.set(from, outList)

    const inList = adjacency.get(to) ?? []
    inList.push({ edge, otherRef: from, direction: 'in' })
    adjacency.set(to, inList)

    const edgeHaystack = normalizeForMatch(`${edge.relation} ${edge.note ?? ''} ${edge.author}`)
    const edgeMatched =
      allSearchTerms.length > 0 &&
      (edgeHaystack.includes(normalizedQuery) || allSearchTerms.some((term) => edgeHaystack.includes(term)))
    if (edgeMatched) {
      matchedEdgeIds.add(edge.id)
    }
  }

  const allHits: GraphFullTextHit[] = []

  for (const entity of entities) {
    let score = 0
    const matchedFields = new Set<string>()
    const matchedTermSet = new Set<string>()
    let bestExcerptSource = ''
    let bestFieldScore = -1

    for (const field of entity.fields) {
      if (!field.text) continue
      const norm = normalizeForMatch(field.text)
      let fieldScore = 0

      if (normalizedQuery.length >= 2 && norm.includes(normalizedQuery)) {
        fieldScore += field.weight * 2.4
      }
      for (const phrase of phrases) {
        if (norm.includes(phrase)) {
          fieldScore += field.weight * 2
          matchedTermSet.add(phrase)
        }
      }
      for (const token of tokens) {
        if (norm.includes(token)) {
          fieldScore += field.weight
          matchedTermSet.add(token)
        }
      }

      if (fieldScore > 0) {
        score += fieldScore
        matchedFields.add(field.name)
        if (fieldScore > bestFieldScore) {
          bestFieldScore = fieldScore
          bestExcerptSource = field.text
        }
      }
    }

    // Also inspect connected edges (relation + note) so interconnected facts/traces/skills surface
    const linked = adjacency.get(entity.node.ref) ?? []
    for (const link of linked) {
      if (matchedEdgeIds.has(link.edge.id)) {
        score += 4
        matchedFields.add('edge')
        if (!bestExcerptSource) {
          bestExcerptSource = `${link.edge.relation}: ${link.edge.note ?? link.otherRef}`
        }
      }
    }

    if (score <= 0) continue

    // Bonus when all search terms appear across the entity's fields
    if (allSearchTerms.length > 1 && matchedTermSet.size === allSearchTerms.length) {
      score += 12
    }
    // Slight tie-breaker for well-connected graph nodes
    score += Math.min(3, entity.node.degree * 0.5)

    const neighbors: GraphNeighborSummary[] = linked.slice(0, 8).map((link) => {
      const other = nodeByRef.get(link.otherRef)
      const [otherKind, ...otherIdParts] = link.otherRef.split(':')
      return {
        ref: link.otherRef,
        kind: (other?.kind ?? (otherKind as GraphEntityKind)) as GraphEntityKind,
        id: other?.id ?? otherIdParts.join(':'),
        label: other?.label ?? otherIdParts.join(':'),
        relation: link.edge.relation,
        direction: link.direction,
        note: link.edge.note,
      }
    })

    allHits.push({
      ref: entity.node.ref,
      kind: entity.node.kind,
      id: entity.node.id,
      label: entity.node.label,
      subtitle: entity.node.subtitle,
      excerpt: buildExcerpt(bestExcerptSource || entity.node.subtitle, allSearchTerms),
      score: Number(score.toFixed(2)),
      matchedFields: Array.from(matchedFields),
      tags: entity.tags.slice(0, 6),
      updatedAt: entity.node.updatedAt,
      degree: entity.node.degree,
      neighbors,
    })
  }

  allHits.sort((a, b) => b.score - a.score || b.degree - a.degree || b.updatedAt.localeCompare(a.updatedAt))

  const countsByKind: Partial<Record<GraphEntityKind, number>> = {}
  for (const hit of allHits) {
    countsByKind[hit.kind] = (countsByKind[hit.kind] ?? 0) + 1
  }

  const filtered = kindSet ? allHits.filter((h) => kindSet.has(h.kind)) : allHits
  const hits = filtered.slice(0, limit)

  // Include matched nodes + their 1-hop neighbors so the SVG graph can always render search hits
  const matchedNodeRefs = new Set<string>()
  for (const hit of hits) {
    matchedNodeRefs.add(hit.ref)
    for (const neighbor of hit.neighbors) {
      matchedNodeRefs.add(neighbor.ref)
    }
  }
  const matchedNodes: GraphSnapshotNode[] = []
  for (const ref of matchedNodeRefs) {
    const node = nodeByRef.get(ref)
    if (node) matchedNodes.push(node)
  }

  return {
    query: trimmed,
    terms: displayTerms,
    total: filtered.length,
    countsByKind,
    hits,
    matchedEdgeIds: Array.from(matchedEdgeIds),
    matchedNodes,
  }
}
