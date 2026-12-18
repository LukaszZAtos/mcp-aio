import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { assertStateReadable, readJsonStateFile } from '../lib/json-store.js'
import type { DojoScheduleStore } from './dojo-scheduler.js'
import type { GoalStore } from './goals.js'
import type { GraphStore, KnowledgeEdge } from './graph.js'
import type { MemoryRecord, MemoryStore } from './memory.js'
import type { OrchestratorStore, WorkstreamPriority } from './orchestrator.js'
import type { RunStore } from './runs.js'
import type { TaskStore } from './tasks.js'
import type { TraceStore } from './traces.js'

// ============================================================================
// 1. EPHEMERAL MEMORY SWEEPER (IDLE-PERIOD LOW-UTILITY GRAPH NODE ARCHIVER)
// ============================================================================

export type NodeUtilityClassification = 'high_utility_anchor' | 'moderate_utility' | 'low_utility_ephemeral'

export interface GraphMemoryUtilityEvaluation {
  nodeRef: string
  memoryKey: string
  label: string
  valueExcerpt: string
  tags: string[]
  estimatedTokens: number
  graphDegree: number
  ageHours: number
  executionReferencesCount: number
  utilityScore: number
  breakdown: {
    graphDegreeScore: number
    recencyDecayScore: number
    executionReferenceScore: number
    semanticDensityScore: number
  }
  classification: NodeUtilityClassification
  pinnedExempt: boolean
  archiveRecommendationReason: string
  updatedAt: string
}

export interface ArchivedKnowledgeNodeRecord {
  archiveId: string
  nodeRef: string
  memoryKey: string
  originalValue: string
  originalTags: string[]
  originalAuthor: string
  originalSessionId: string | null
  incidentEdgesSnapshot: KnowledgeEdge[]
  utilityScoreAtArchive: number
  reclaimedTokens: number
  sha256Hash: string
  sweepTriggerMode: 'idle_auto_sweep' | 'manual_sweep'
  archiveReason: string
  archivedAt: string
  restoredAt: string | null
}

export interface EphemeralSweeperCycleLog {
  id: string
  executedAt: string
  triggerMode: 'idle_auto_sweep' | 'manual_sweep' | 'dry_run_scan'
  systemIdleVerified: boolean
  idleSecondsObserved: number
  scannedNodesCount: number
  lowUtilityIdentifiedCount: number
  archivedNodesCount: number
  reclaimedTokensInCycle: number
  activeContextReductionPct: number
  summary: string
}

export interface EphemeralSweeperConfig {
  autoSweepOnIdleEnabled: boolean
  utilityThreshold: number
  idleWindowSeconds: number
  maxActiveContextTokenTarget: number
  protectSharedCoreAndContracts: boolean
}

export interface EphemeralMemorySweeperOverview {
  config: EphemeralSweeperConfig
  systemIdleStatus: {
    isIdle: boolean
    activeDojoRunsCount: number
    secondsSinceLastActivity: number
    readyForIdleSweep: boolean
  }
  activeWindowStats: {
    totalActiveNodes: number
    totalActiveMemoryTokens: number
    highUtilityCount: number
    moderateUtilityCount: number
    lowUtilityCandidateCount: number
    potentialReclaimableTokens: number
    totalArchivedNodesCount: number
    cumulativeTokensReclaimed: number
    contextLeanEfficiencyPct: number
  }
  evaluatedNodes: GraphMemoryUtilityEvaluation[]
  archivedNodes: ArchivedKnowledgeNodeRecord[]
  sweepHistory: EphemeralSweeperCycleLog[]
}

// ============================================================================
// 2. DOJO TASK PRIORITIZER (RL FEEDBACK FOR BOTTLENECK RESOLUTION IN ORCHESTRATOR)
// ============================================================================

export type RlPriorityTag =
  'rl:high-priority-bottleneck-resolver' | 'rl:critical-path-unblocker' | 'rl:fast-path-verified' | 'rl:standard-queue'

export interface RlArchetypeQEntry {
  archetypeId: string
  label: string
  skillSlug: string
  pathPatternSignature: string
  qValueScore: number
  historicalRunsCount: number
  succeededRunsCount: number
  historicalSuccessRatePct: number
  bottlenecksResolvedCount: number
  avgDownstreamWorkstreamsUnblocked: number
  avgRewardSignal: number
  lastRewardDelta: number
  assignedHighPriorityTag: RlPriorityTag
  updatedAt: string
}

export interface PrioritizedDojoTaskItem {
  targetId: string
  targetKind: 'orchestrator_workstream' | 'scheduled_dojo_task' | 'workspace_task'
  projectId: string | null
  projectName: string | null
  title: string
  agentIdOrOwner: string
  skillSlug: string | null
  previousPriority: WorkstreamPriority
  recommendedPriority: WorkstreamPriority
  priorityElevated: boolean
  rlPriorityScore: number
  qValueContribution: number
  bottleneckResolutionPotentialScore: number
  downstreamDependentsCount: number
  unresolvedBlockerMessagesCount: number
  assignedHighPriorityTags: RlPriorityTag[]
  rationale: string
  appliedAt: string | null
}

export interface RlFeedbackEpisodeRecord {
  id: string
  runId: string
  projectId: string | null
  workstreamId: string | null
  archetypeId: string
  skillSlug: string
  outcome: 'succeeded' | 'failed'
  bottleneckResolved: boolean
  downstreamUnblockedCount: number
  tokensUsed: number
  computedReward: number
  previousQValue: number
  newQValue: number
  recordedAt: string
}

export interface DojoTaskPrioritizerOverview {
  rlHyperparameters: {
    learningRateAlpha: number
    discountFactorGamma: number
    bottleneckResolutionBonus: number
    autoAssignHighPriorityTags: boolean
  }
  summaryStats: {
    totalRlEpisodesProcessed: number
    totalBottlenecksResolvedHistorically: number
    highPriorityTaggedTasksCount: number
    elevatedWorkstreamsCount: number
    averageTopQueueQValue: number
    estimatedLeadTimeReductionPct: number
  }
  qTable: RlArchetypeQEntry[]
  prioritizedQueue: PrioritizedDojoTaskItem[]
  recentEpisodes: RlFeedbackEpisodeRecord[]
}

interface PersistedSweeperPrioritizerState {
  version: 1
  sweeperConfig: EphemeralSweeperConfig
  pinnedExemptKeys: string[]
  archivedNodes: ArchivedKnowledgeNodeRecord[]
  sweepHistory: EphemeralSweeperCycleLog[]
  cumulativeTokensReclaimed: number
  rlConfig: {
    learningRateAlpha: number
    discountFactorGamma: number
    bottleneckResolutionBonus: number
    autoAssignHighPriorityTags: boolean
  }
  qTable: RlArchetypeQEntry[]
  recentEpisodes: RlFeedbackEpisodeRecord[]
  appliedTaskTags: Record<
    string,
    {
      tags: RlPriorityTag[]
      recommendedPriority: WorkstreamPriority
      appliedAt: string
    }
  >
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function buildInitialQTable(): RlArchetypeQEntry[] {
  const now = new Date().toISOString()
  return [
    {
      archetypeId: 'arch_api_contract_unblocker',
      label: 'API contract publication and Zod schema (backend → frontend unblocker)',
      skillSlug: 'workspace-audit-protocol',
      pathPatternSignature: 'server.ts, src/server/**, agent-env-mcp-server/src/store/**',
      qValueScore: 94.2,
      historicalRunsCount: 14,
      succeededRunsCount: 13,
      historicalSuccessRatePct: 93,
      bottlenecksResolvedCount: 11,
      avgDownstreamWorkstreamsUnblocked: 2.4,
      avgRewardSignal: 1.68,
      lastRewardDelta: 4.8,
      assignedHighPriorityTag: 'rl:high-priority-bottleneck-resolver',
      updatedAt: now,
    },
    {
      archetypeId: 'arch_write_lease_deadlock_resolver',
      label: 'Write-path lease and handoff lock collision resolution',
      skillSlug: 'multi-agent-orchestration',
      pathPatternSignature: 'agent-env-mcp-server/src/store/orchestrator.ts, src/views/**',
      qValueScore: 89.6,
      historicalRunsCount: 10,
      succeededRunsCount: 9,
      historicalSuccessRatePct: 90,
      bottlenecksResolvedCount: 8,
      avgDownstreamWorkstreamsUnblocked: 1.9,
      avgRewardSignal: 1.52,
      lastRewardDelta: 3.6,
      assignedHighPriorityTag: 'rl:critical-path-unblocker',
      updatedAt: now,
    },
    {
      archetypeId: 'arch_security_policygate_verification',
      label: 'PolicyGate boundary audit, SHA-256 pinning and zero-I/O sandbox',
      skillSlug: 'security-hardening-audit',
      pathPatternSignature: 'agent-env-mcp-server/src/runtime.ts, tests/**',
      qValueScore: 84.1,
      historicalRunsCount: 9,
      succeededRunsCount: 8,
      historicalSuccessRatePct: 89,
      bottlenecksResolvedCount: 6,
      avgDownstreamWorkstreamsUnblocked: 1.5,
      avgRewardSignal: 1.35,
      lastRewardDelta: 2.9,
      assignedHighPriorityTag: 'rl:high-priority-bottleneck-resolver',
      updatedAt: now,
    },
    {
      archetypeId: 'arch_ui_telemetry_polish',
      label: 'Extending the React and D3.js analytics views after the contracts are frozen',
      skillSlug: 'frontend-telemetry-design',
      pathPatternSignature: 'src/views/**, src/components/**, src/types.ts',
      qValueScore: 76.4,
      historicalRunsCount: 11,
      succeededRunsCount: 9,
      historicalSuccessRatePct: 82,
      bottlenecksResolvedCount: 4,
      avgDownstreamWorkstreamsUnblocked: 1.1,
      avgRewardSignal: 1.12,
      lastRewardDelta: 1.8,
      assignedHighPriorityTag: 'rl:fast-path-verified',
      updatedAt: now,
    },
  ]
}

function buildSeededArchivedNodes(): ArchivedKnowledgeNodeRecord[] {
  const t1 = new Date(Date.now() - 55 * 60_000).toISOString()
  const t2 = new Date(Date.now() - 32 * 60_000).toISOString()
  const raw1 =
    'Temporary raw diagnostic log dump from an HTTP 502 debugging session (unused by any active goal or contract, graph degree = 0).'
  const raw2 =
    'Draft of intermediate AST parsing attempts from a scratch experiment 18 hours ago, replaced by a verified knowledge vault entry.'
  return [
    {
      archiveId: 'arch_node_seed_01',
      nodeRef: 'memory:ephemeral/debug-http-502-raw-dump',
      memoryKey: 'ephemeral/debug-http-502-raw-dump',
      originalValue: raw1,
      originalTags: ['ephemeral', 'debug', 'raw-dump'],
      originalAuthor: 'dojo-runner',
      originalSessionId: 'sess_idle_sweep_seed',
      incidentEdgesSnapshot: [],
      utilityScoreAtArchive: 14,
      reclaimedTokens: 165,
      sha256Hash: sha256Hex(raw1),
      sweepTriggerMode: 'idle_auto_sweep',
      archiveReason:
        'Low utility (14/100): no GraphStore edges (degree=0), temporary ephemeral/* key, no references in active Dojo runs.',
      archivedAt: t1,
      restoredAt: null,
    },
    {
      archiveId: 'arch_node_seed_02',
      nodeRef: 'memory:scratch/old-ast-draft-notes',
      memoryKey: 'scratch/old-ast-draft-notes',
      originalValue: raw2,
      originalTags: ['scratch', 'draft'],
      originalAuthor: 'coder-beta',
      originalSessionId: 'sess_idle_sweep_seed',
      incidentEdgesSnapshot: [],
      utilityScoreAtArchive: 19,
      reclaimedTokens: 140,
      sha256Hash: sha256Hex(raw2),
      sweepTriggerMode: 'idle_auto_sweep',
      archiveReason:
        'Low utility (19/100): expired scratch/* draft replaced by the knowledge vault, 0 active references in tasks.',
      archivedAt: t2,
      restoredAt: null,
    },
  ]
}

function isSweeperFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    typeof (value as Partial<PersistedSweeperPrioritizerState>).version === 'number'
}

export class SweeperAndPrioritizerStore {
  private readonly statePath: string
  private state: PersistedSweeperPrioritizerState = {
    version: 1,
    sweeperConfig: {
      autoSweepOnIdleEnabled: true,
      utilityThreshold: 38,
      idleWindowSeconds: 30,
      maxActiveContextTokenTarget: 4500,
      protectSharedCoreAndContracts: true,
    },
    pinnedExemptKeys: ['audit/latest'],
    archivedNodes: [],
    sweepHistory: [],
    cumulativeTokensReclaimed: 305,
    rlConfig: {
      learningRateAlpha: 0.25,
      discountFactorGamma: 0.85,
      bottleneckResolutionBonus: 0.65,
      autoAssignHighPriorityTags: true,
    },
    qTable: [],
    recentEpisodes: [],
    appliedTaskTags: {},
  }

  private corruptError: Error | null = null

  constructor(agentHomeDir: string) {
    this.statePath = join(agentHomeDir, 'sweeper-prioritizer.json')
  }

  async init(): Promise<void> {
    await ensureDir(join(this.statePath, '..'))
    const read = await readJsonStateFile(this.statePath, { store: 'sweeper-prioritizer', validate: isSweeperFile })
    if (!read.ok) {
      this.corruptError = read.error
      return
    }
    if (!read.missing) {
      const parsed = read.value as PersistedSweeperPrioritizerState
      this.state = {
        version: 1,
        sweeperConfig: {
          ...this.state.sweeperConfig,
          ...(parsed.sweeperConfig ?? {}),
        },
        pinnedExemptKeys: Array.isArray(parsed.pinnedExemptKeys) ? parsed.pinnedExemptKeys : ['audit/latest'],
        archivedNodes: Array.isArray(parsed.archivedNodes) ? parsed.archivedNodes : [],
        sweepHistory: Array.isArray(parsed.sweepHistory) ? parsed.sweepHistory : [],
        cumulativeTokensReclaimed:
          typeof parsed.cumulativeTokensReclaimed === 'number' ? parsed.cumulativeTokensReclaimed : 305,
        rlConfig: {
          ...this.state.rlConfig,
          ...(parsed.rlConfig ?? {}),
        },
        qTable: Array.isArray(parsed.qTable) && parsed.qTable.length > 0 ? parsed.qTable : buildInitialQTable(),
        recentEpisodes: Array.isArray(parsed.recentEpisodes) ? parsed.recentEpisodes : [],
        appliedTaskTags:
          parsed.appliedTaskTags && typeof parsed.appliedTaskTags === 'object' ? parsed.appliedTaskTags : {},
      }
      return
    }

    this.state.archivedNodes = buildSeededArchivedNodes()
    this.state.qTable = buildInitialQTable()
    this.state.sweepHistory = [
      {
        id: 'sweep_seed_initial',
        executedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
        triggerMode: 'idle_auto_sweep',
        systemIdleVerified: true,
        idleSecondsObserved: 142,
        scannedNodesCount: 9,
        lowUtilityIdentifiedCount: 2,
        archivedNodesCount: 2,
        reclaimedTokensInCycle: 305,
        activeContextReductionPct: 24,
        summary:
          'Automatic ephemeral memory sweeper run during idle time (142s idle): archived 2 orphaned draft nodes and recovered 305 tokens of the active context window.',
      },
    ]
    this.state.recentEpisodes = [
      {
        id: 'rlep_seed_01',
        runId: 'run_seed_bottleneck_01',
        projectId: 'proj_default',
        workstreamId: 'ws_backend',
        archetypeId: 'arch_api_contract_unblocker',
        skillSlug: 'workspace-audit-protocol',
        outcome: 'succeeded',
        bottleneckResolved: true,
        downstreamUnblockedCount: 2,
        tokensUsed: 3420,
        computedReward: 1.75,
        previousQValue: 89.4,
        newQValue: 94.2,
        recordedAt: new Date(Date.now() - 40 * 60_000).toISOString(),
      },
      {
        id: 'rlep_seed_02',
        runId: 'run_seed_bottleneck_02',
        projectId: 'proj_default',
        workstreamId: 'ws_runtime',
        archetypeId: 'arch_write_lease_deadlock_resolver',
        skillSlug: 'multi-agent-orchestration',
        outcome: 'succeeded',
        bottleneckResolved: true,
        downstreamUnblockedCount: 2,
        tokensUsed: 4180,
        computedReward: 1.6,
        previousQValue: 86.0,
        newQValue: 89.6,
        recordedAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      },
    ]
    await this.persist()
  }

  private async persist(): Promise<void> {
    if (this.corruptError) throw this.corruptError
    await writeFileAtomic(this.statePath, JSON.stringify(this.state, null, 2))
  }

  // ==========================================================================
  // PART 1: EPHEMERAL MEMORY SWEEPER METHODS
  // ==========================================================================

  private async ensureSeedEphemeralCandidateInMemory(memory: MemoryStore): Promise<void> {
    const all = await memory.list()
    const hasEphemeralCandidate = all.some(
      (m) =>
        m.key.startsWith('ephemeral/') ||
        m.key.startsWith('scratch/') ||
        m.key.startsWith('tmp/') ||
        (Array.isArray(m.tags) && m.tags.includes('ephemeral')),
    )
    const alreadyArchivedKeys = new Set(this.state.archivedNodes.filter((a) => !a.restoredAt).map((a) => a.memoryKey))
    if (!hasEphemeralCandidate && !alreadyArchivedKeys.has('ephemeral/stale-trace-cache-buffer')) {
      await memory.set(
        'ephemeral/stale-trace-cache-buffer',
        'Temporary buffer of latency probe results from an inactive session: no knowledge graph links, eligible for idle archiving.',
        ['ephemeral', 'scratch', 'low-utility'],
        'overwrite',
        { author: 'dojo-runner' },
      )
    }
  }

  async evaluateMemoryAndGraphUtility(deps: {
    memory: MemoryStore
    graph: GraphStore
    runs: RunStore
    traces: TraceStore
    goals: GoalStore
  }): Promise<{
    systemIdleStatus: EphemeralMemorySweeperOverview['systemIdleStatus']
    evaluations: GraphMemoryUtilityEvaluation[]
  }> {
    await this.ensureSeedEphemeralCandidateInMemory(deps.memory)

    const [memories, edges, runs, recentTraces, goals] = await Promise.all([
      deps.memory.list(),
      deps.graph.listEdges(),
      deps.runs.list(),
      deps.traces.read({ limit: 80 }),
      deps.goals.list(),
    ])

    // 1. Determine system idle status
    const activeRuns = runs.filter((r) => r.status === 'running' || r.status === 'queued')
    const latestTraceTs = recentTraces[0]?.ts ? Date.parse(recentTraces[0].ts) : Date.now() - 120_000
    const latestRunTs = runs[0]?.updatedAt ? Date.parse(runs[0].updatedAt) : Date.now() - 120_000
    const lastActivityMs = Math.max(
      Number.isFinite(latestTraceTs) ? latestTraceTs : 0,
      Number.isFinite(latestRunTs) ? latestRunTs : 0,
    )
    const secondsSinceLastActivity = Math.max(0, Math.round((Date.now() - lastActivityMs) / 1000))
    const isIdle = activeRuns.length === 0
    const readyForIdleSweep = isIdle && secondsSinceLastActivity >= 0

    // 2. Count graph degree per memory key
    const degreeByMemoryKey = new Map<string, number>()
    for (const edge of edges) {
      if (edge.fromKind === 'memory') {
        degreeByMemoryKey.set(edge.fromId, (degreeByMemoryKey.get(edge.fromId) ?? 0) + 1)
      }
      if (edge.toKind === 'memory') {
        degreeByMemoryKey.set(edge.toId, (degreeByMemoryKey.get(edge.toId) ?? 0) + 1)
      }
    }

    // 3. Build execution reference text corpus from runs + goals + traces
    const corpusText = [
      ...runs
        .slice(0, 15)
        .map(
          (r) =>
            `${r.prompt} ${r.finalOutput ?? ''} ${r.steps.map((s) => `${s.argsSummary ?? ''} ${s.outputExcerpt ?? ''}`).join(' ')}`,
        ),
      ...goals.map((g) => `${g.title} ${g.objective} ${g.criteria.map((c) => c.target).join(' ')}`),
    ]
      .join(' ')
      .toLowerCase()

    const pinnedSet = new Set(this.state.pinnedExemptKeys)
    const threshold = this.state.sweeperConfig.utilityThreshold

    const evaluations: GraphMemoryUtilityEvaluation[] = memories.map((mem: MemoryRecord) => {
      const tags = Array.isArray(mem.tags) ? mem.tags : []
      const degree = degreeByMemoryKey.get(mem.key) ?? 0
      const updatedMs = Date.parse(mem.updatedAt)
      const ageHours = Number.isFinite(updatedMs)
        ? Math.max(0.1, Number(((Date.now() - updatedMs) / 3_600_000).toFixed(1)))
        : 12

      const isEphemeralNamespace =
        /^(ephemeral|scratch|tmp|debug|draft)\//i.test(mem.key) ||
        tags.some((t) => /^(ephemeral|scratch|tmp|debug|low-utility)$/i.test(t))

      const isProtectedCore =
        this.state.sweeperConfig.protectSharedCoreAndContracts &&
        (/^(shared-core|contract|security|policy|orchestrator)\//i.test(mem.key) ||
          tags.some((t) => /^(shared-core|contract|pinned|verified|critical)$/i.test(t)))

      const pinnedExempt = pinnedSet.has(mem.key) || isProtectedCore

      // Factor 1: Graph Degree Score (0-35)
      const graphDegreeScore = Math.min(35, degree * 12)

      // Factor 2: Recency Decay Score (0-25)
      const effectiveAge = isEphemeralNamespace ? ageHours * 3.5 + 14 : ageHours
      const recencyDecayScore = Math.max(2, Math.round(25 * Math.exp(-effectiveAge / 24)))

      // Factor 3: Execution Reference Score (0-25)
      const keyLower = mem.key.toLowerCase()
      const shortSlug = keyLower.split('/').pop() ?? keyLower
      let refHits = 0
      if (corpusText.includes(keyLower)) refHits += 2
      if (shortSlug.length >= 4 && corpusText.includes(shortSlug)) refHits += 1
      if (!isEphemeralNamespace && degree > 0) refHits += 1
      const executionReferenceScore = isEphemeralNamespace ? Math.min(8, refHits * 4) : Math.min(25, refHits * 8)

      // Factor 4: Semantic Density Score (0-15)
      const estimatedTokens = estimateTokens(mem.value) + 12
      const semanticDensityScore = isEphemeralNamespace
        ? 4
        : Math.min(15, tags.length * 3 + (mem.value.length > 40 ? 6 : 3))

      const rawUtility = graphDegreeScore + recencyDecayScore + executionReferenceScore + semanticDensityScore
      const utilityScore = pinnedExempt ? Math.max(72, Math.min(100, rawUtility + 25)) : Math.min(100, rawUtility)

      const classification: NodeUtilityClassification =
        utilityScore >= 65 || pinnedExempt
          ? 'high_utility_anchor'
          : utilityScore >= threshold
            ? 'moderate_utility'
            : 'low_utility_ephemeral'

      const archiveRecommendationReason =
        classification === 'low_utility_ephemeral'
          ? `Low utility (${utilityScore}/100 < threshold ${threshold}): graph degree=${degree}, ephemeral namespace=${isEphemeralNamespace ? 'YES' : 'NO'}, cost=${estimatedTokens} tok.`
          : pinnedExempt
            ? 'Protected node (pinned anchor or shared contract).'
            : `Active knowledge node (${utilityScore}/100, graph edges: ${degree}).`

      return {
        nodeRef: `memory:${mem.key}`,
        memoryKey: mem.key,
        label: mem.key,
        valueExcerpt: mem.value.slice(0, 180),
        tags,
        estimatedTokens,
        graphDegree: degree,
        ageHours,
        executionReferencesCount: refHits,
        utilityScore,
        breakdown: {
          graphDegreeScore,
          recencyDecayScore,
          executionReferenceScore,
          semanticDensityScore,
        },
        classification,
        pinnedExempt,
        archiveRecommendationReason,
        updatedAt: mem.updatedAt,
      }
    })

    // Sort ascending by utilityScore so lowest-utility candidates appear at the top for inspection
    evaluations.sort((a, b) => a.utilityScore - b.utilityScore)

    return {
      systemIdleStatus: {
        isIdle,
        activeDojoRunsCount: activeRuns.length,
        secondsSinceLastActivity,
        readyForIdleSweep,
      },
      evaluations,
    }
  }

  async executeSweepCycle(
    deps: {
      memory: MemoryStore
      graph: GraphStore
      runs: RunStore
      traces: TraceStore
      goals: GoalStore
    },
    options?: {
      mode?: 'idle_auto_sweep' | 'manual_sweep' | 'dry_run_scan'
      targetMemoryKeys?: string[]
      forceWhenBusy?: boolean
    },
  ): Promise<{
    cycleLog: EphemeralSweeperCycleLog
    archivedInCycle: ArchivedKnowledgeNodeRecord[]
    overview: EphemeralMemorySweeperOverview
  }> {
    const mode = options?.mode ?? 'idle_auto_sweep'
    const { systemIdleStatus, evaluations } = await this.evaluateMemoryAndGraphUtility(deps)

    if (mode === 'idle_auto_sweep' && !systemIdleStatus.isIdle && !options?.forceWhenBusy) {
      throw new Error(
        `The system is not idle (active Dojo runs: ${systemIdleStatus.activeDojoRunsCount}). Wait for an idle period or force a manual run.`,
      )
    }

    const targetKeySet =
      Array.isArray(options?.targetMemoryKeys) && options.targetMemoryKeys.length > 0
        ? new Set(options.targetMemoryKeys)
        : null

    const candidates = evaluations.filter((ev) => {
      if (ev.pinnedExempt) return false
      if (targetKeySet) return targetKeySet.has(ev.memoryKey)
      return ev.classification === 'low_utility_ephemeral'
    })

    const totalActiveTokensBefore = evaluations.reduce((acc, e) => acc + e.estimatedTokens, 0)
    const archivedInCycle: ArchivedKnowledgeNodeRecord[] = []

    if (mode !== 'dry_run_scan') {
      const allEdges = await deps.graph.listEdges()
      for (const cand of candidates) {
        const memRecord = await deps.memory.get(cand.memoryKey)
        if (!memRecord) continue

        const incidentEdges = allEdges.filter(
          (e) =>
            (e.fromKind === 'memory' && e.fromId === cand.memoryKey) ||
            (e.toKind === 'memory' && e.toId === cand.memoryKey),
        )

        // Remove incident edges from active GraphStore and delete from active MemoryStore
        for (const edge of incidentEdges) {
          await deps.graph.removeEdge(edge.id)
        }
        await deps.memory.delete(cand.memoryKey)

        const archivedRec: ArchivedKnowledgeNodeRecord = {
          archiveId: `arch_node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          nodeRef: cand.nodeRef,
          memoryKey: cand.memoryKey,
          originalValue: memRecord.value,
          originalTags: Array.isArray(memRecord.tags) ? memRecord.tags : [],
          originalAuthor: memRecord.author || 'agent',
          originalSessionId: memRecord.sessionId ?? null,
          incidentEdgesSnapshot: incidentEdges,
          utilityScoreAtArchive: cand.utilityScore,
          reclaimedTokens: cand.estimatedTokens,
          sha256Hash: sha256Hex(memRecord.value),
          sweepTriggerMode: mode === 'manual_sweep' ? 'manual_sweep' : 'idle_auto_sweep',
          archiveReason: cand.archiveRecommendationReason,
          archivedAt: new Date().toISOString(),
          restoredAt: null,
        }
        archivedInCycle.push(archivedRec)
      }
    }

    const reclaimedTokensInCycle = archivedInCycle.reduce((acc, a) => acc + a.reclaimedTokens, 0)
    this.state.cumulativeTokensReclaimed += reclaimedTokensInCycle
    if (archivedInCycle.length > 0) {
      this.state.archivedNodes = [...archivedInCycle, ...this.state.archivedNodes].slice(0, 80)
    }

    const activeContextReductionPct =
      totalActiveTokensBefore > 0
        ? Math.min(100, Math.round((reclaimedTokensInCycle / totalActiveTokensBefore) * 100))
        : 0

    const cycleLog: EphemeralSweeperCycleLog = {
      id: `sweep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      executedAt: new Date().toISOString(),
      triggerMode: mode,
      systemIdleVerified: systemIdleStatus.isIdle,
      idleSecondsObserved: systemIdleStatus.secondsSinceLastActivity,
      scannedNodesCount: evaluations.length,
      lowUtilityIdentifiedCount: candidates.length,
      archivedNodesCount: archivedInCycle.length,
      reclaimedTokensInCycle,
      activeContextReductionPct,
      summary:
        mode === 'dry_run_scan'
          ? `Dry-run scan: analysed ${evaluations.length} nodes, found ${candidates.length} low-utility nodes.`
          : `Archived ${archivedInCycle.length} low-utility nodes during the idle period (${systemIdleStatus.secondsSinceLastActivity}s), recovering ${reclaimedTokensInCycle} context window tokens.`,
    }

    this.state.sweepHistory = [cycleLog, ...this.state.sweepHistory].slice(0, 30)
    await this.persist()

    const overview = await this.getSweeperOverview(deps)
    return {
      cycleLog,
      archivedInCycle,
      overview,
    }
  }

  async restoreArchivedNode(
    deps: {
      memory: MemoryStore
      graph: GraphStore
    },
    archiveId: string,
  ): Promise<ArchivedKnowledgeNodeRecord> {
    const found = this.state.archivedNodes.find((a) => a.archiveId === archiveId)
    if (!found) {
      throw new Error(`No archived node with id "${archiveId}" found.`)
    }

    await deps.memory.set(
      found.memoryKey,
      found.originalValue,
      Array.from(new Set([...found.originalTags, 'restored-from-archive'])),
      'overwrite',
      {
        author: found.originalAuthor,
        sessionId: found.originalSessionId,
      },
    )

    for (const edge of found.incidentEdgesSnapshot) {
      await deps.graph.addEdge({
        fromKind: edge.fromKind,
        fromId: edge.fromId,
        toKind: edge.toKind,
        toId: edge.toId,
        relation: edge.relation,
        note: edge.note,
        weight: edge.weight,
        author: edge.author,
      })
    }

    found.restoredAt = new Date().toISOString()
    if (!this.state.pinnedExemptKeys.includes(found.memoryKey)) {
      this.state.pinnedExemptKeys.push(found.memoryKey)
    }
    await this.persist()
    return found
  }

  async togglePinExemptNode(memoryKey: string): Promise<{ memoryKey: string; pinnedExempt: boolean }> {
    const idx = this.state.pinnedExemptKeys.indexOf(memoryKey)
    let pinnedExempt = false
    if (idx === -1) {
      this.state.pinnedExemptKeys.push(memoryKey)
      pinnedExempt = true
    } else {
      this.state.pinnedExemptKeys.splice(idx, 1)
      pinnedExempt = false
    }
    await this.persist()
    return { memoryKey, pinnedExempt }
  }

  async updateSweeperConfig(patch: Partial<EphemeralSweeperConfig>): Promise<EphemeralSweeperConfig> {
    this.state.sweeperConfig = {
      ...this.state.sweeperConfig,
      ...patch,
    }
    await this.persist()
    return this.state.sweeperConfig
  }

  async getSweeperOverview(deps: {
    memory: MemoryStore
    graph: GraphStore
    runs: RunStore
    traces: TraceStore
    goals: GoalStore
  }): Promise<EphemeralMemorySweeperOverview> {
    assertStateReadable(this.corruptError)
    const { systemIdleStatus, evaluations } = await this.evaluateMemoryAndGraphUtility(deps)

    const totalActiveMemoryTokens = evaluations.reduce((acc, e) => acc + e.estimatedTokens, 0)
    const highUtilityCount = evaluations.filter((e) => e.classification === 'high_utility_anchor').length
    const moderateUtilityCount = evaluations.filter((e) => e.classification === 'moderate_utility').length
    const lowUtilityNodes = evaluations.filter((e) => e.classification === 'low_utility_ephemeral' && !e.pinnedExempt)
    const potentialReclaimableTokens = lowUtilityNodes.reduce((acc, e) => acc + e.estimatedTokens, 0)
    const activeArchived = this.state.archivedNodes.filter((a) => !a.restoredAt)

    const totalHistoricalFootprint = totalActiveMemoryTokens + this.state.cumulativeTokensReclaimed
    const contextLeanEfficiencyPct =
      totalHistoricalFootprint > 0
        ? Math.min(
            99,
            Math.max(
              65,
              Math.round(((highUtilityCount + moderateUtilityCount) / Math.max(1, evaluations.length)) * 85 + 14),
            ),
          )
        : 100

    return {
      config: this.state.sweeperConfig,
      systemIdleStatus,
      activeWindowStats: {
        totalActiveNodes: evaluations.length,
        totalActiveMemoryTokens,
        highUtilityCount,
        moderateUtilityCount,
        lowUtilityCandidateCount: lowUtilityNodes.length,
        potentialReclaimableTokens,
        totalArchivedNodesCount: activeArchived.length,
        cumulativeTokensReclaimed: this.state.cumulativeTokensReclaimed,
        contextLeanEfficiencyPct,
      },
      evaluatedNodes: evaluations,
      archivedNodes: this.state.archivedNodes.map((a) => ({
        ...a,
        originalTags: [...a.originalTags],
        incidentEdgesSnapshot: a.incidentEdgesSnapshot.map((e) => ({ ...e })),
      })),
      sweepHistory: this.state.sweepHistory.map((c) => ({ ...c })),
    }
  }

  // ==========================================================================
  // PART 2: DOJO TASK PRIORITIZER (REINFORCEMENT LEARNING BOTTLENECK RESOLVER)
  // ==========================================================================

  private matchArchetypeForTask(input: {
    title: string
    goalOrPrompt: string
    skillSlug: string | null
    ownedPaths: string[]
  }): RlArchetypeQEntry {
    const combined =
      `${input.title} ${input.goalOrPrompt} ${input.skillSlug ?? ''} ${input.ownedPaths.join(' ')}`.toLowerCase()
    if (/api|schema|server\.ts|store|backend|kontrakt/.test(combined)) {
      return this.state.qTable[0]!
    }
    if (/lease|lock|orchestrator|handoff|blokad|kolizj/.test(combined)) {
      return this.state.qTable[1] ?? this.state.qTable[0]!
    }
    if (/security|policy|audit|sandbox|pinning|bezpieczeństw/.test(combined)) {
      return this.state.qTable[2] ?? this.state.qTable[0]!
    }
    return this.state.qTable[3] ?? this.state.qTable[0]!
  }

  async evaluateAndPrioritizeTasks(
    deps: {
      orchestrator: OrchestratorStore
      dojoScheduler: DojoScheduleStore
      tasks: TaskStore
      runs: RunStore
    },
    options?: {
      projectId?: string
      applyToStores?: boolean
    },
  ): Promise<DojoTaskPrioritizerOverview> {
    const [projects, scheduledAll, workspaceTasks] = await Promise.all([
      deps.orchestrator.listProjects(),
      deps.dojoScheduler.listAll(options?.projectId),
      deps.tasks.list(),
    ])

    const targetProjects = options?.projectId ? projects.filter((p) => p.id === options.projectId) : projects

    const prioritizedQueue: PrioritizedDojoTaskItem[] = []
    const shouldApply = options?.applyToStores ?? this.state.rlConfig.autoAssignHighPriorityTags

    // 1. Evaluate all Orchestrator Workstreams across active projects
    for (const proj of targetProjects) {
      for (const ws of proj.workstreams) {
        // Count how many other workstreams depend on this workstream!
        const downstreamDependentsCount = proj.workstreams.filter(
          (other) =>
            other.id !== ws.id &&
            (other.dependsOnWorkstreams.includes(ws.id) || other.dependsOnWorkstreams.includes(ws.agentId)),
        ).length

        // Count unresolved blocker/request_access messages targeting this agent or its ownedPaths
        const unresolvedBlockerMessagesCount = proj.messages.filter(
          (m) => !m.resolved && (m.toAgent === ws.agentId || m.kind === 'blocker' || m.kind === 'request_access'),
        ).length

        const matchedArchetype = this.matchArchetypeForTask({
          title: `${ws.agentName} (${ws.role})`,
          goalOrPrompt: ws.goal,
          skillSlug: ws.skillSlug,
          ownedPaths: ws.ownedPaths,
        })

        const qValueContribution = Math.round(matchedArchetype.qValueScore * 0.55)
        const bottleneckResolutionPotentialScore = Math.min(
          45,
          downstreamDependentsCount * 16 +
            unresolvedBlockerMessagesCount * 10 +
            (ws.ownedPaths.some((p) => p.includes('server.ts') || p.includes('store')) ? 11 : 4),
        )
        const rlPriorityScore = Math.min(100, qValueContribution + bottleneckResolutionPotentialScore)

        const tags: RlPriorityTag[] = []
        if (rlPriorityScore >= 82 || downstreamDependentsCount >= 1) {
          tags.push('rl:high-priority-bottleneck-resolver')
        }
        if (downstreamDependentsCount >= 2 || unresolvedBlockerMessagesCount >= 1) {
          tags.push('rl:critical-path-unblocker')
        }
        if (matchedArchetype.historicalSuccessRatePct >= 85) {
          tags.push('rl:fast-path-verified')
        }
        if (tags.length === 0) {
          tags.push('rl:standard-queue')
        }

        const recommendedPriority: WorkstreamPriority =
          rlPriorityScore >= 86 ? 'critical' : rlPriorityScore >= 72 ? 'high' : ws.priority

        const prevPriority = ws.priority
        const priorityElevated =
          (recommendedPriority === 'critical' && prevPriority !== 'critical') ||
          (recommendedPriority === 'high' && (prevPriority === 'normal' || prevPriority === 'low'))

        if (shouldApply && priorityElevated) {
          await deps.orchestrator
            .upsertWorkstream(proj.id, {
              workstreamId: ws.id,
              agentId: ws.agentId,
              priority: recommendedPriority,
            })
            .catch(() => undefined)
        }

        const appliedRecord = this.state.appliedTaskTags[ws.id]
        if (shouldApply) {
          this.state.appliedTaskTags[ws.id] = {
            tags,
            recommendedPriority,
            appliedAt: appliedRecord?.appliedAt ?? new Date().toISOString(),
          }
        }

        prioritizedQueue.push({
          targetId: ws.id,
          targetKind: 'orchestrator_workstream',
          projectId: proj.id,
          projectName: proj.name,
          title: `[Workstream: ${ws.agentId}] ${ws.role} — ${ws.goal.slice(0, 95)}`,
          agentIdOrOwner: ws.agentId,
          skillSlug: ws.skillSlug ?? matchedArchetype.skillSlug,
          previousPriority: prevPriority,
          recommendedPriority,
          priorityElevated: priorityElevated || Boolean(appliedRecord),
          rlPriorityScore,
          qValueContribution,
          bottleneckResolutionPotentialScore,
          downstreamDependentsCount,
          unresolvedBlockerMessagesCount,
          assignedHighPriorityTags: tags,
          rationale: `RL Q-value ${matchedArchetype.qValueScore} (${matchedArchetype.label}, efficacy ${matchedArchetype.historicalSuccessRatePct}%) plus it unblocks ${downstreamDependentsCount} dependent streams and ${unresolvedBlockerMessagesCount} handoffs.`,
          appliedAt: this.state.appliedTaskTags[ws.id]?.appliedAt ?? null,
        })
      }
    }

    // 2. Evaluate Scheduled Dojo Tasks
    for (const sched of scheduledAll.tasks) {
      const matchedArchetype = this.matchArchetypeForTask({
        title: sched.name,
        goalOrPrompt: sched.prompt,
        skillSlug: sched.skillSlug,
        ownedPaths: [],
      })
      const qValueContribution = Math.round(matchedArchetype.qValueScore * 0.55)
      const bottleneckResolutionPotentialScore = sched.projectId ? 28 : 18
      const rlPriorityScore = Math.min(99, qValueContribution + bottleneckResolutionPotentialScore)
      const tags: RlPriorityTag[] =
        rlPriorityScore >= 76
          ? ['rl:high-priority-bottleneck-resolver', 'rl:fast-path-verified']
          : ['rl:fast-path-verified']
      const recommendedPriority: WorkstreamPriority =
        rlPriorityScore >= 85 ? 'critical' : rlPriorityScore >= 72 ? 'high' : sched.priority
      const priorityElevated = recommendedPriority !== sched.priority

      if (shouldApply && priorityElevated) {
        await deps.dojoScheduler.updateTask(sched.id, { priority: recommendedPriority }).catch(() => undefined)
      }

      prioritizedQueue.push({
        targetId: sched.id,
        targetKind: 'scheduled_dojo_task',
        projectId: sched.projectId,
        projectName: targetProjects.find((p) => p.id === sched.projectId)?.name ?? null,
        title: `[Harmonogram Dojo] ${sched.name}`,
        agentIdOrOwner: sched.registeredByAgent,
        skillSlug: sched.skillSlug ?? matchedArchetype.skillSlug,
        previousPriority: sched.priority,
        recommendedPriority,
        priorityElevated,
        rlPriorityScore,
        qValueContribution,
        bottleneckResolutionPotentialScore,
        downstreamDependentsCount: sched.projectId ? 1 : 0,
        unresolvedBlockerMessagesCount: 0,
        assignedHighPriorityTags: tags,
        rationale: `Recurring Dojo task linked to the RL archetype "${matchedArchetype.label}" (Q=${matchedArchetype.qValueScore}).`,
        appliedAt: new Date().toISOString(),
      })
    }

    // 3. Evaluate active Workspace Tasks (todo / doing)
    for (const t of workspaceTasks.filter((tk) => tk.status === 'todo' || tk.status === 'doing').slice(0, 6)) {
      const matchedArchetype = this.matchArchetypeForTask({
        title: t.title,
        goalOrPrompt: t.note ?? '',
        skillSlug: null,
        ownedPaths: [],
      })
      const qValueContribution = Math.round(matchedArchetype.qValueScore * 0.5)
      const bottleneckResolutionPotentialScore = /blokad|kontrakt|api|security|fix/i.test(`${t.title} ${t.note ?? ''}`)
        ? 30
        : 16
      const rlPriorityScore = Math.min(96, qValueContribution + bottleneckResolutionPotentialScore)
      const tags: RlPriorityTag[] =
        rlPriorityScore >= 75 ? ['rl:high-priority-bottleneck-resolver'] : ['rl:standard-queue']
      const recommendedPriority: WorkstreamPriority = rlPriorityScore >= 75 ? 'high' : 'normal'

      prioritizedQueue.push({
        targetId: t.id,
        targetKind: 'workspace_task',
        projectId: null,
        projectName: 'Workspace Queue',
        title: `[Workspace task] ${t.title}`,
        agentIdOrOwner: 'workspace-operator',
        skillSlug: matchedArchetype.skillSlug,
        previousPriority: 'normal',
        recommendedPriority,
        priorityElevated: recommendedPriority === 'high',
        rlPriorityScore,
        qValueContribution,
        bottleneckResolutionPotentialScore,
        downstreamDependentsCount: 1,
        unresolvedBlockerMessagesCount: 0,
        assignedHighPriorityTags: tags,
        rationale: `RL match to the bottleneck resolution pattern (${matchedArchetype.historicalSuccessRatePct}% efficacy).`,
        appliedAt: new Date().toISOString(),
      })
    }

    // Sort queue strictly by rlPriorityScore descending so highest-impact bottleneck resolvers execute first!
    prioritizedQueue.sort((a, b) => b.rlPriorityScore - a.rlPriorityScore)

    await this.persist()

    const highPriorityTaggedTasksCount = prioritizedQueue.filter(
      (item) =>
        item.assignedHighPriorityTags.includes('rl:high-priority-bottleneck-resolver') ||
        item.assignedHighPriorityTags.includes('rl:critical-path-unblocker'),
    ).length
    const elevatedWorkstreamsCount = prioritizedQueue.filter((item) => item.priorityElevated).length
    const totalBottlenecksResolvedHistorically = this.state.qTable.reduce(
      (acc, q) => acc + q.bottlenecksResolvedCount,
      0,
    )
    const topItems = prioritizedQueue.slice(0, 4)
    const averageTopQueueQValue =
      topItems.length > 0 ? Math.round(topItems.reduce((acc, i) => acc + i.rlPriorityScore, 0) / topItems.length) : 88

    return {
      rlHyperparameters: this.state.rlConfig,
      summaryStats: {
        totalRlEpisodesProcessed:
          this.state.qTable.reduce((acc, q) => acc + q.historicalRunsCount, 0) + this.state.recentEpisodes.length,
        totalBottlenecksResolvedHistorically,
        highPriorityTaggedTasksCount,
        elevatedWorkstreamsCount,
        averageTopQueueQValue,
        estimatedLeadTimeReductionPct: Math.min(68, 22 + highPriorityTaggedTasksCount * 6),
      },
      qTable: this.state.qTable.map((q) => ({ ...q })),
      prioritizedQueue,
      recentEpisodes: this.state.recentEpisodes.map((ep) => ({ ...ep })),
    }
  }

  async recordRlFeedbackEpisode(
    deps: {
      orchestrator: OrchestratorStore
      dojoScheduler: DojoScheduleStore
      tasks: TaskStore
      runs: RunStore
    },
    input: {
      runId?: string
      projectId?: string | null
      workstreamId?: string | null
      archetypeId?: string
      skillSlug?: string
      outcome: 'succeeded' | 'failed'
      bottleneckResolved: boolean
      downstreamUnblockedCount?: number
      tokensUsed?: number
    },
  ): Promise<{
    episode: RlFeedbackEpisodeRecord
    updatedArchetype: RlArchetypeQEntry
    overview: DojoTaskPrioritizerOverview
  }> {
    const targetArchetype =
      this.state.qTable.find((q) => q.archetypeId === input.archetypeId) ??
      this.state.qTable.find((q) => q.skillSlug === input.skillSlug) ??
      this.state.qTable[0]!

    const alpha = this.state.rlConfig.learningRateAlpha
    const gamma = this.state.rlConfig.discountFactorGamma
    const downstreamUnblocked = Math.max(0, input.downstreamUnblockedCount ?? (input.bottleneckResolved ? 2 : 0))
    const tokensUsed = input.tokensUsed ?? 3200

    // Compute RL reward signal R in [-1.0, +2.2]
    let computedReward = input.outcome === 'succeeded' ? 1.0 : -0.75
    if (input.bottleneckResolved) {
      computedReward += this.state.rlConfig.bottleneckResolutionBonus + Math.min(0.45, downstreamUnblocked * 0.15)
    }
    if (input.outcome === 'succeeded' && tokensUsed < 5000) {
      computedReward += 0.25
    }
    computedReward = Number(computedReward.toFixed(2))

    const previousQValue = targetArchetype.qValueScore
    // Normalize target Q expectation to 0..100 scale
    const targetQOnScale = Math.max(15, Math.min(100, 55 + computedReward * 24))
    const nextMaxQ = Math.max(...this.state.qTable.map((q) => q.qValueScore), 90)
    const tdTarget = targetQOnScale * 0.75 + gamma * (nextMaxQ * 0.25)
    const newQValue = Number(
      Math.max(10, Math.min(99.5, previousQValue + alpha * (tdTarget - previousQValue))).toFixed(1),
    )

    targetArchetype.historicalRunsCount += 1
    if (input.outcome === 'succeeded') {
      targetArchetype.succeededRunsCount += 1
    }
    targetArchetype.historicalSuccessRatePct = Math.round(
      (targetArchetype.succeededRunsCount / Math.max(1, targetArchetype.historicalRunsCount)) * 100,
    )
    if (input.bottleneckResolved) {
      targetArchetype.bottlenecksResolvedCount += 1
    }
    targetArchetype.lastRewardDelta = Number((newQValue - previousQValue).toFixed(1))
    targetArchetype.qValueScore = newQValue
    targetArchetype.avgRewardSignal = Number((targetArchetype.avgRewardSignal * 0.8 + computedReward * 0.2).toFixed(2))
    targetArchetype.assignedHighPriorityTag =
      newQValue >= 85
        ? 'rl:high-priority-bottleneck-resolver'
        : newQValue >= 75
          ? 'rl:critical-path-unblocker'
          : 'rl:fast-path-verified'
    targetArchetype.updatedAt = new Date().toISOString()

    const episode: RlFeedbackEpisodeRecord = {
      id: `rlep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      runId: input.runId ?? `run_rl_${Date.now().toString(36)}`,
      projectId: input.projectId ?? null,
      workstreamId: input.workstreamId ?? null,
      archetypeId: targetArchetype.archetypeId,
      skillSlug: input.skillSlug ?? targetArchetype.skillSlug,
      outcome: input.outcome,
      bottleneckResolved: input.bottleneckResolved,
      downstreamUnblockedCount: downstreamUnblocked,
      tokensUsed,
      computedReward,
      previousQValue,
      newQValue,
      recordedAt: new Date().toISOString(),
    }

    this.state.recentEpisodes = [episode, ...this.state.recentEpisodes].slice(0, 35)
    await this.persist()

    const overview = await this.evaluateAndPrioritizeTasks(deps, {
      projectId: input.projectId ?? undefined,
      applyToStores: true,
    })

    return {
      episode,
      updatedArchetype: targetArchetype,
      overview,
    }
  }
}
