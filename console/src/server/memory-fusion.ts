import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { demoMode } from '../../agent-env-mcp-server/src/lib/demo.js'
import { readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { redactText } from '../../agent-env-mcp-server/src/lib/redact.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

export interface MemoryFusionNamespaceMeta {
  id: string
  label: string
  agentRole: string
  color: string
  description: string
  memoriesCount: number
  crossPollinatedInCount: number
  crossPollinatedOutCount: number
  linkedSkills: string[]
}

export interface MemoryFusionNode {
  id: string
  key: string
  topicSlug: string
  label: string
  kind: 'memory' | 'skill' | 'reflection'
  namespace: string
  valuePreview: string
  tags: string[]
  author: string
  degree: number
  isCrossPollinated: boolean
  pollinatedFromNamespace: string | null
  pollinatedFromKey: string | null
  updatedAt: string
}

export interface MemoryFusionEdge {
  id: string
  source: string
  target: string
  relation: string
  isCrossNamespace: boolean
  isCrossPollinationBridge: boolean
  note: string | null
  author: string
  createdAt: string
}

export interface MemoryFusionEventRecord {
  id: string
  sourceKey: string
  sourceNamespace: string
  targetKey: string
  targetNamespace: string
  fusionMode: 'clone_and_link' | 'synthesize_rule' | 'move'
  note: string
  tagsAdded: string[]
  graphEdgeId: string
  estimatedTokenSavings: number
  author: string
  createdAt: string
}

export interface MemoryFusionOverviewResponse {
  generatedAt: string
  totals: {
    namespacesCount: number
    totalMemoryNodes: number
    totalSkillNodes: number
    totalEdges: number
    crossNamespaceBridgesCount: number
    totalCrossPollinationsCount: number
    estimatedTokensSavedByFusion: number
  }
  namespaces: MemoryFusionNamespaceMeta[]
  nodes: MemoryFusionNode[]
  edges: MemoryFusionEdge[]
  fusionHistory: MemoryFusionEventRecord[]
  /** Set when the payload carries sample rows from the demo flag. */
  demo?: boolean
}

export interface CrossPollinateInput {
  sourceKey: string
  targetNamespace: string
  fusionMode?: 'clone_and_link' | 'synthesize_rule' | 'move'
  customNote?: string
  additionalTags?: string[]
  author?: string
}

interface PersistedMemoryFusionState {
  version: 1
  seededMultiAgentNamespaces: boolean
  events: MemoryFusionEventRecord[]
}

const KNOWN_NAMESPACES: Record<
  string,
  { label: string; agentRole: string; color: string; description: string }
> = {
  architect: {
    label: 'Agent Architect (architect/*)',
    agentRole: 'Architektura Systemu & Kontrakty API',
    color: 'var(--chart-1)',
    description: 'Wzorce projektowe, kontrakty REST/MCP, decyzje o schematach i strukturze komponentów.',
  },
  'security-auditor': {
    label: 'Security Auditor (security-auditor/*)',
    agentRole: 'Granice Bezpieczeństwa & Sandboxy',
    color: 'var(--chart-5)',
    description: 'Reguły izolacji procesów, walidacja danych wejściowych, polityki zgód i ochrona sekretów.',
  },
  'dojo-runner': {
    label: 'Dojo Runner (dojo-runner/*)',
    agentRole: 'Ewaluacje, Benchmarki & Budżety Tokenów',
    color: 'var(--chart-4)',
    description: 'Parametry uruchomień, limity kroków, optymalizacje latencji i wyniki przebiegów testowych.',
  },
  'mcp-dogfood': {
    label: 'MCP Self-Evolution (mcp-dogfood/*)',
    agentRole: 'Autonomiczny Dogfooding & Telemetria Śladów',
    color: 'var(--chart-3)',
    description: 'Wnioski z autodiagnostyki MCP-AIO, ewolucja skilli v1→v2 i dyrektywy optymalizacji promptów.',
  },
  'shared-core': {
    label: 'Shared Core (shared-core/*)',
    agentRole: 'Wspólna Baza Wiedzy Wszystkich Agentów',
    color: 'var(--chart-2)',
    description: 'Skonsolidowane reguły między-agentowe powstałe w wyniku zapylania wiedzy (cross-pollination).',
  },
}

const FALLBACK_COLORS = ['var(--chart-1)', 'var(--chart-3)', 'var(--chart-2)', 'var(--chart-6)', 'var(--chart-5)']

function safeTagsArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim()).filter(Boolean)
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
  }
  return []
}

export function resolveMemoryNamespace(key: string, author?: string | null): { namespace: string; topicSlug: string } {
  const clean = key.trim().replace(/^\/+/, '')
  const segments = clean.split(/[/:]/).filter(Boolean)

  if (segments.length >= 2) {
    const first = segments[0]!.toLowerCase()
    if (first === 'mcp-aio' && segments[1]?.toLowerCase() === 'dogfood') {
      return {
        namespace: 'mcp-dogfood',
        topicSlug: segments.slice(2).join('-') || 'core-insight',
      }
    }
    if (KNOWN_NAMESPACES[first]) {
      return {
        namespace: first,
        topicSlug: segments.slice(1).join('-'),
      }
    }
    if (first === 'security' || first === 'sandbox' || first === 'policy') {
      return {
        namespace: 'security-auditor',
        topicSlug: segments.slice(1).join('-'),
      }
    }
    if (first === 'dojo' || first === 'training' || first === 'benchmark') {
      return {
        namespace: 'dojo-runner',
        topicSlug: segments.slice(1).join('-'),
      }
    }
    if (first === 'arch' || first === 'architecture' || first === 'mcp-aio') {
      return {
        namespace: 'architect',
        topicSlug: segments.slice(1).join('-'),
      }
    }
    if (first === 'shared' || first === 'core' || first === 'common') {
      return {
        namespace: 'shared-core',
        topicSlug: segments.slice(1).join('-'),
      }
    }
    return {
      namespace: first,
      topicSlug: segments.slice(1).join('-'),
    }
  }

  const lowerAuthor = (author ?? '').toLowerCase()
  if (lowerAuthor.includes('sec')) return { namespace: 'security-auditor', topicSlug: clean }
  if (lowerAuthor.includes('dojo') || lowerAuthor.includes('runner')) return { namespace: 'dojo-runner', topicSlug: clean }
  if (lowerAuthor.includes('dogfood')) return { namespace: 'mcp-dogfood', topicSlug: clean }
  if (lowerAuthor.includes('arch')) return { namespace: 'architect', topicSlug: clean }
  return { namespace: 'shared-core', topicSlug: clean || 'item' }
}

export class MemoryFusionStore {
  private readonly filePath: string
  private state: PersistedMemoryFusionState = {
    version: 1,
    seededMultiAgentNamespaces: false,
    events: [],
  }
  private initialized = false

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'memory-fusions.json')
  }

  async init(stores?: UnifiedStores): Promise<void> {
    if (!this.initialized) {
      if (existsSync(this.filePath)) {
        try {
          const raw = await readTextFile(this.filePath)
          if (raw) {
            const parsed = JSON.parse(raw) as PersistedMemoryFusionState
            if (parsed && Array.isArray(parsed.events)) {
              this.state = {
                version: 1,
                seededMultiAgentNamespaces: Boolean(parsed.seededMultiAgentNamespaces),
                events: parsed.events,
              }
            }
          }
        } catch {
          // keep default state
        }
      }
      this.initialized = true
    }

    // Sample namespaces are demo data: a fresh home starts with an empty fusion
    // graph instead of a fabricated cross-pollination history.
    if (stores && demoMode() && !this.state.seededMultiAgentNamespaces) {
      await this.seedBaselineNamespacesIfNeeded(stores)
    }
  }

  private async persist(): Promise<void> {
    await writeFileAtomic(this.filePath, JSON.stringify(this.state, null, 2))
  }

  private async seedBaselineNamespacesIfNeeded(stores: UnifiedStores): Promise<void> {
    const existing = await stores.memory.list()
    const existingKeys = new Set(existing.map((m) => m.key))

    const seeds: Array<{ key: string; value: string; tags: string[]; author: string }> = [
      {
        key: 'architect/contracts/unified-stores-boundary',
        value:
          'Wszystkie operacje agentów przechodzą przez UnifiedStores i szyny InMemoryTransport z aktywną kontrolą uprawnień PolicyStore oraz automatycznym śladem w TraceStore.',
        tags: ['architecture', 'contracts', 'mcp', 'stores'],
        author: 'agent-architect',
      },
      {
        key: 'security-auditor/policies/strict-sandbox-isolation',
        value:
          'Wykonywanie niezaufanego kodu wymaga profilu strict w SandboxStore (networkPolicy=isolated, scrubHostEnv=true, argument-array lub vm.runInNewContext) oraz defensywnej walidacji Array.isArray(tags).',
        tags: ['security', 'sandbox', 'validation', 'isolation'],
        author: 'security-auditor',
      },
      {
        key: 'dojo-runner/benchmarks/token-budget-convergence',
        value:
          'Ograniczenie maxSteps do 5 oraz przycięcie grup narzędzi do wymaganych domen zmniejsza zużycie tokenów o 48-55% i eliminuje pętle retry w przebiegach Dojo.',
        tags: ['dojo', 'tokens', 'latency', 'optimization'],
        author: 'dojo-runner',
      },
      {
        key: 'shared-core/guidelines/evidence-first-verification',
        value:
          'Wspólna dyrektywa wszystkich agentów: rozróżniaj obserwację ze śladu, hipotezę przyczyny głównej oraz zweryfikowane ustalenie potwierdzone testem ewaluacyjnym.',
        tags: ['shared', 'verification', 'evidence', 'cross-pollinated'],
        author: 'memory-fusion-engine',
      },
    ]

    for (const seed of seeds) {
      if (!existingKeys.has(seed.key)) {
        await stores.memory.set(seed.key, seed.value, seed.tags, 'overwrite', { author: seed.author })
      }
    }

    // Seed one initial cross-pollination bridge if events are empty so the operator immediately sees a verified cross-namespace link
    if (this.state.events.length === 0) {
      const targetKey = 'dojo-runner/cross-pollinated/strict-sandbox-isolation'
      if (!existingKeys.has(targetKey)) {
        await stores.memory.set(
          targetKey,
          '[ZAPYLONO Z security-auditor -> dojo-runner]: Przed zatwierdzeniem wyniku w Dojo Runner wykonaj deterministyczny test w sandbox_vm_eval z profilem strict i walidacją struktur tablicowych.',
          ['security', 'sandbox', 'dojo', 'cross-pollinated', 'from:security-auditor', 'to:dojo-runner'],
          'overwrite',
          { author: 'memory-fusion-engine' },
        )
      }
      const edge = await stores.graph.addEdge({
        fromKind: 'memory',
        fromId: targetKey,
        toKind: 'memory',
        toId: 'security-auditor/policies/strict-sandbox-isolation',
        relation: 'relates_to',
        note: 'Cross-pollination: security-auditor → dojo-runner (synthesized sandbox verification rule)',
        weight: 2.5,
        author: 'memory-fusion-engine',
      })

      this.state.events.push({
        id: 'mfuse_seed_01',
        sourceKey: 'security-auditor/policies/strict-sandbox-isolation',
        sourceNamespace: 'security-auditor',
        targetKey,
        targetNamespace: 'dojo-runner',
        fusionMode: 'synthesize_rule',
        note: 'Przeniesienie reguły izolacji sandbox_vm_eval z przestrzeni audytora bezpieczeństwa do runnera Dojo.',
        tagsAdded: ['cross-pollinated', 'from:security-auditor', 'to:dojo-runner'],
        graphEdgeId: edge.id,
        estimatedTokenSavings: 520,
        author: 'memory-fusion-engine',
        createdAt: new Date().toISOString(),
      })
    }

    this.state.seededMultiAgentNamespaces = true
    await this.persist()
  }

  async buildOverview(stores: UnifiedStores): Promise<MemoryFusionOverviewResponse> {
    await this.init(stores)
    const [memories, skills, graphEdges] = await Promise.all([
      stores.memory.list(),
      stores.skills.list(),
      stores.graph.listEdges(),
    ])

    const nodes: MemoryFusionNode[] = []
    const nodeById = new Map<string, MemoryFusionNode>()
    const namespaceCounts = new Map<
      string,
      { memories: number; inCount: number; outCount: number; skills: Set<string> }
    >()

    for (const ns of Object.keys(KNOWN_NAMESPACES)) {
      namespaceCounts.set(ns, { memories: 0, inCount: 0, outCount: 0, skills: new Set() })
    }

    for (const mem of memories) {
      const { namespace, topicSlug } = resolveMemoryNamespace(mem.key, mem.author)
      if (!namespaceCounts.has(namespace)) {
        namespaceCounts.set(namespace, { memories: 0, inCount: 0, outCount: 0, skills: new Set() })
      }
      namespaceCounts.get(namespace)!.memories += 1

      const safeTags = safeTagsArray(mem.tags)
      const fromTag = safeTags.find((t) => t.startsWith('from:'))
      const pollinatedFromNamespace = fromTag ? fromTag.slice(5) : null
      const matchingEvent = this.state.events.find((e) => e.targetKey === mem.key)

      const nodeId = `memory:${mem.key}`
      const node: MemoryFusionNode = {
        id: nodeId,
        key: mem.key,
        topicSlug,
        label: topicSlug.length > 28 ? `${topicSlug.slice(0, 26)}…` : topicSlug,
        kind: 'memory',
        namespace,
        valuePreview: redactText(mem.value).slice(0, 340),
        tags: safeTags,
        author: mem.author ?? 'mcp-agent',
        degree: 0,
        isCrossPollinated:
          safeTags.includes('cross-pollinated') ||
          mem.key.includes('cross-pollinated') ||
          Boolean(matchingEvent),
        pollinatedFromNamespace: matchingEvent?.sourceNamespace ?? pollinatedFromNamespace,
        pollinatedFromKey: matchingEvent?.sourceKey ?? null,
        updatedAt: mem.updatedAt,
      }
      nodes.push(node)
      nodeById.set(nodeId, node)
    }

    // Add Skill nodes assigned to their closest namespace
    for (const sk of skills) {
      const text = `${sk.slug} ${sk.name} ${sk.description}`.toLowerCase()
      let ns = 'shared-core'
      if (text.includes('dogfood') || text.includes('evolution')) ns = 'mcp-dogfood'
      else if (text.includes('sec') || text.includes('sandbox') || text.includes('policy')) ns = 'security-auditor'
      else if (text.includes('latency') || text.includes('dojo') || text.includes('eval')) ns = 'dojo-runner'
      else if (text.includes('arch') || text.includes('graph')) ns = 'architect'

      namespaceCounts.get(ns)?.skills.add(sk.slug)
      const nodeId = `skill:${sk.slug}`
      const node: MemoryFusionNode = {
        id: nodeId,
        key: sk.slug,
        topicSlug: sk.slug,
        label: `[Skill] ${sk.name.slice(0, 24)}`,
        kind: 'skill',
        namespace: ns,
        valuePreview: redactText(sk.description).slice(0, 260),
        tags: [sk.latestVersion ?? 'v1', 'skill'],
        author: sk.author ?? 'operator',
        degree: 0,
        isCrossPollinated: false,
        pollinatedFromNamespace: null,
        pollinatedFromKey: null,
        updatedAt: sk.updatedAt,
      }
      nodes.push(node)
      nodeById.set(nodeId, node)
    }

    const edges: MemoryFusionEdge[] = []
    const seenPairs = new Set<string>()

    // 1. Add explicit GraphStore edges between visible memory/skill nodes
    for (const ge of graphEdges) {
      const srcId = `${ge.fromKind}:${ge.fromId}`
      const dstId = `${ge.toKind}:${ge.toId}`
      const srcNode = nodeById.get(srcId)
      const dstNode = nodeById.get(dstId)
      if (!srcNode || !dstNode || srcId === dstId) continue

      const pairKey = [srcId, dstId].sort().join('::')
      seenPairs.add(pairKey)

      const isCrossNamespace = srcNode.namespace !== dstNode.namespace
      const isCrossPollinationBridge =
        isCrossNamespace &&
        ((ge.note ?? '').toLowerCase().includes('cross-pollinat') ||
          srcNode.isCrossPollinated ||
          dstNode.isCrossPollinated)

      edges.push({
        id: ge.id,
        source: srcId,
        target: dstId,
        relation: ge.relation,
        isCrossNamespace,
        isCrossPollinationBridge,
        note: ge.note,
        author: ge.author,
        createdAt: ge.createdAt,
      })

      srcNode.degree += 1
      dstNode.degree += 1
    }

    // 2. Add semantic tag-affinity edges inside and across namespaces so the D3 graph has cohesive topology
    const memoryNodes = nodes.filter((n) => n.kind === 'memory')
    for (let i = 0; i < memoryNodes.length; i += 1) {
      for (let j = i + 1; j < memoryNodes.length; j += 1) {
        const a = memoryNodes[i]!
        const b = memoryNodes[j]!
        const pairKey = [a.id, b.id].sort().join('::')
        if (seenPairs.has(pairKey)) continue

        const sharedTags = a.tags.filter(
          (t) => !t.startsWith('from:') && !t.startsWith('to:') && t !== 'cross-pollinated' && b.tags.includes(t),
        )
        const sameTopic = a.topicSlug === b.topicSlug && a.topicSlug.length > 3

        if (sameTopic || sharedTags.length >= 2 || (a.namespace === b.namespace && sharedTags.length >= 1)) {
          seenPairs.add(pairKey)
          const isCrossNamespace = a.namespace !== b.namespace
          edges.push({
            id: `sem_${createHash('sha1').update(pairKey).digest('hex').slice(0, 8)}`,
            source: a.id,
            target: b.id,
            relation: sameTopic ? 'cross_pollinated_topic' : `shared_tag:${sharedTags[0] ?? 'context'}`,
            isCrossNamespace,
            isCrossPollinationBridge: isCrossNamespace && (sameTopic || a.isCrossPollinated || b.isCrossPollinated),
            note: sameTopic
              ? `Wspólny temat "${a.topicSlug}" pomiędzy przestrzeniami ${a.namespace} i ${b.namespace}`
              : `Wspólne tagi: ${sharedTags.join(', ')}`,
            author: 'semantic-linker',
            createdAt: a.updatedAt,
          })
          a.degree += 1
          b.degree += 1
        }
      }
    }

    for (const ev of this.state.events) {
      if (namespaceCounts.has(ev.sourceNamespace)) {
        namespaceCounts.get(ev.sourceNamespace)!.outCount += 1
      }
      if (namespaceCounts.has(ev.targetNamespace)) {
        namespaceCounts.get(ev.targetNamespace)!.inCount += 1
      }
    }

    const namespaces: MemoryFusionNamespaceMeta[] = Array.from(namespaceCounts.entries()).map(
      ([id, counts], idx) => {
        const known = KNOWN_NAMESPACES[id]
        return {
          id,
          label: known?.label ?? `Agent Namespace (${id}/*)`,
          agentRole: known?.agentRole ?? 'Specjalizowana przestrzeń pamięci agenta',
          color: known?.color ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length]!,
          description:
            known?.description ?? `Izolowana przestrzeń kluczy pamięci prefiksowanych "${id}/".`,
          memoriesCount: counts.memories,
          crossPollinatedInCount: counts.inCount,
          crossPollinatedOutCount: counts.outCount,
          linkedSkills: Array.from(counts.skills),
        }
      },
    )

    const crossNamespaceBridgesCount = edges.filter((e) => e.isCrossNamespace).length
    const estimatedTokensSavedByFusion = this.state.events.reduce(
      (sum, e) => sum + (e.estimatedTokenSavings || 420),
      0,
    )

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        namespacesCount: namespaces.length,
        totalMemoryNodes: nodes.filter((n) => n.kind === 'memory').length,
        totalSkillNodes: nodes.filter((n) => n.kind === 'skill').length,
        totalEdges: edges.length,
        crossNamespaceBridgesCount,
        totalCrossPollinationsCount: this.state.events.length,
        estimatedTokensSavedByFusion,
      },
      namespaces,
      nodes,
      edges,
      fusionHistory: this.state.events.slice(0, 40),
      ...(this.state.events.some((event) => event.id.includes('_seed_')) ? { demo: true } : {}),
    }
  }

  async crossPollinate(
    stores: UnifiedStores,
    input: CrossPollinateInput,
  ): Promise<{
    event: MemoryFusionEventRecord
    targetMemoryKey: string
    overview: MemoryFusionOverviewResponse
  }> {
    await this.init(stores)
    const sourceRecord = await stores.memory.get(input.sourceKey)
    if (!sourceRecord) {
      throw new Error(`Nie znaleziono źródłowego węzła pamięci "${input.sourceKey}".`)
    }

    const { namespace: sourceNamespace, topicSlug } = resolveMemoryNamespace(
      sourceRecord.key,
      sourceRecord.author,
    )
    const targetNamespace = input.targetNamespace
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')

    if (!targetNamespace) {
      throw new Error('Wskaż docelową przestrzeń nazw agenta (targetNamespace).')
    }
    if (targetNamespace === sourceNamespace && input.fusionMode !== 'synthesize_rule') {
      throw new Error(
        `Węzeł "${sourceRecord.key}" należy już do przestrzeni "${targetNamespace}". Przeciągnij go do innej strefy agenta.`,
      )
    }

    const fusionMode = input.fusionMode ?? 'clone_and_link'
    const cleanTopic = topicSlug.replace(/^cross-pollinated-/, '') || 'shared-knowledge'
    const targetKey = `${targetNamespace}/cross-pollinated/${cleanTopic}`

    const existingTarget = await stores.memory.get(targetKey)
    const sourceTags = safeTagsArray(sourceRecord.tags).filter(
      (t) => !t.startsWith('from:') && !t.startsWith('to:'),
    )
    const extraTags = safeTagsArray(input.additionalTags)
    const mergedTags = Array.from(
      new Set([
        ...sourceTags,
        ...extraTags,
        'cross-pollinated',
        `from:${sourceNamespace}`,
        `to:${targetNamespace}`,
      ]),
    )

    const noteText =
      input.customNote?.trim() ||
      `Cross-pollination (${fusionMode}) z przestrzeni ${sourceNamespace} do ${targetNamespace}.`

    let fusedValue: string
    if (fusionMode === 'synthesize_rule') {
      fusedValue = [
        `[SYNTEZA MIĘDZY-AGENTOWA: ${sourceNamespace} ➔ ${targetNamespace}]`,
        `Kontekst operacyjny (${targetNamespace}): ${noteText}`,
        `Wiedza źródłowa (${sourceRecord.key}): ${sourceRecord.value}`,
        existingTarget ? `Poprzedni stan w ${targetNamespace}: ${existingTarget.value}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    } else {
      fusedValue = `[ZAPYLONO Z ${sourceNamespace} (${sourceRecord.key})]: ${sourceRecord.value}${
        input.customNote?.trim() ? `\nNotatka adaptacyjna (${targetNamespace}): ${input.customNote.trim()}` : ''
      }`
    }

    const actor = input.author ?? 'memory-fusion-operator'

    await stores.memory.set(targetKey, fusedValue, mergedTags, 'overwrite', { author: actor })

    if (fusionMode === 'move' && targetKey !== sourceRecord.key) {
      await stores.memory.delete(sourceRecord.key)
    }

    const edge = await stores.graph.addEdge({
      fromKind: 'memory',
      fromId: targetKey,
      toKind: 'memory',
      toId: sourceRecord.key,
      relation: 'relates_to',
      note: `Cross-pollination (${fusionMode}): ${sourceNamespace} → ${targetNamespace} · ${noteText}`,
      weight: 2.2,
      author: actor,
    })

    const estimatedTokenSavings = Math.max(
      280,
      Math.min(1400, Math.ceil(fusedValue.length / 2) + mergedTags.length * 45),
    )

    const event: MemoryFusionEventRecord = {
      id: `mfuse_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`,
      sourceKey: sourceRecord.key,
      sourceNamespace,
      targetKey,
      targetNamespace,
      fusionMode,
      note: noteText,
      tagsAdded: [`from:${sourceNamespace}`, `to:${targetNamespace}`, 'cross-pollinated'],
      graphEdgeId: edge.id,
      estimatedTokenSavings,
      author: actor,
      createdAt: new Date().toISOString(),
    }

    this.state.events.unshift(event)
    await this.persist()

    const overview = await this.buildOverview(stores)
    return {
      event,
      targetMemoryKey: targetKey,
      overview,
    }
  }

  async autoFuseHighValueMemories(
    stores: UnifiedStores,
    author = 'auto-fusion-engine',
  ): Promise<{
    fusedCount: number
    events: MemoryFusionEventRecord[]
    overview: MemoryFusionOverviewResponse
  }> {
    await this.init(stores)
    const memories = await stores.memory.list()
    const createdEvents: MemoryFusionEventRecord[] = []

    // Find high-value specialized memories not yet cross-pollinated into shared-core
    const candidates = memories
      .filter((m) => {
        const { namespace } = resolveMemoryNamespace(m.key, m.author)
        if (namespace === 'shared-core') return false
        const alreadyToShared = this.state.events.some(
          (e) => e.sourceKey === m.key && e.targetNamespace === 'shared-core',
        )
        return !alreadyToShared
      })
      .slice(0, 2)

    for (const candidate of candidates) {
      const res = await this.crossPollinate(stores, {
        sourceKey: candidate.key,
        targetNamespace: 'shared-core',
        fusionMode: 'synthesize_rule',
        customNote:
          'Automatyczna fuzja kluczowej reguły domenowej do wspólnego rdzenia wiedzy (shared-core) w celu redukcji zapytań odkrywczych wszystkich agentów.',
        author,
      })
      createdEvents.push(res.event)
    }

    const overview = await this.buildOverview(stores)
    return {
      fusedCount: createdEvents.length,
      events: createdEvents,
      overview,
    }
  }
}
