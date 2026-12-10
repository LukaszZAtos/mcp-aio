import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type {
  CollaborationSessionRecord,
  CollaborationStore,
} from '../../agent-env-mcp-server/src/store/collaborations.js'
import type {
  AgentWorkstream,
  GovernorActionState,
  OrchestrationProjectView,
  ResourceGovernorEvent,
  WorkstreamPriority,
  WorkstreamStatus,
} from '../../agent-env-mcp-server/src/store/orchestrator.js'
import type { AgentRunRecord } from '../../agent-env-mcp-server/src/store/runs.js'

export type ResourcePressureLevel = 'nominal' | 'elevated' | 'constrained'

export interface WorkstreamResourceUsage {
  workstreamId: string
  agentId: string
  agentName: string
  status: WorkstreamStatus
  priority: WorkstreamPriority
  isCollaborativeWorkflow: boolean
  governorAction: GovernorActionState
  governorNote: string | null
  tokensUsed: number
  activeRunId: string | null
  activeRunStatus: string | null
  memoryEntries: number
  memoryBytes: number
  largestMemoryKey: string | null
}

export interface ProjectResourceGovernorSnapshot {
  projectId: string
  projectName: string
  projectStatus: OrchestrationProjectView['status']
  budget: OrchestrationProjectView['resourceBudget']
  pressureLevel: ResourcePressureLevel
  triggerThresholdPct: number
  throttlingRecommended: boolean
  throttlingActive: boolean
  activeCollaborativeCount: number
  activeDojoRunsCount: number
  totalTokensUsed: number
  collaborativeTokensUsed: number
  nonCriticalTokensUsed: number
  tokenUtilizationPct: number
  totalMemoryBytes: number
  totalMemoryEntries: number
  memoryBytesUtilizationPct: number
  memoryEntriesUtilizationPct: number
  effectiveUtilizationPct: number
  reservedCollaborativeTokens: number
  remainingCapacityTokens: number
  workstreams: WorkstreamResourceUsage[]
  recentEvents: ResourceGovernorEvent[]
}

export interface GlobalResourceGovernorReport {
  generatedAt: string
  totals: {
    projectsCount: number
    activeProjectsCount: number
    totalTokensUsed: number
    totalTokenBudget: number
    totalMemoryBytes: number
    totalMemoryEntries: number
    activeCollaborativeSessionsCount: number
    activeDojoRunsCount: number
    throttledWorkstreamsCount: number
    pausedByGovernorCount: number
    highestPressureLevel: ResourcePressureLevel
  }
  activeCollaborations: Array<{
    id: string
    sessionId: string
    title: string
    status: string
    tokensUsed: number
    maxTokenBudget: number
  }>
  projects: ProjectResourceGovernorSnapshot[]
}

export interface GovernorEnforcementResult {
  project: OrchestrationProjectView
  snapshot: ProjectResourceGovernorSnapshot
  actionsTaken: Array<{
    workstreamId: string
    agentId: string
    action: 'lowered_priority' | 'paused_workstream' | 'cancelled_run'
    reason: string
  }>
}

const ACTIVE_RUN_STATUSES = new Set(['queued', 'running', 'awaiting_approval'])

export class GlobalResourceGovernorService {
  constructor(
    private readonly stores: UnifiedStores,
    private readonly collaborations: CollaborationStore,
    private readonly onCancelRun?: (runId: string) => Promise<unknown>,
  ) {}

  async computeReport(projectIdFilter?: string): Promise<GlobalResourceGovernorReport> {
    const [allProjects, allMemories, allRuns, allCollabs] = await Promise.all([
      this.stores.orchestrator.listProjects(),
      this.stores.memory.list(),
      this.stores.runs.list(200),
      this.collaborations.list(50),
    ])

    const projects = projectIdFilter
      ? allProjects.filter((p) => p.id === projectIdFilter)
      : allProjects

    const activeCollabs = allCollabs.filter((c) => ACTIVE_RUN_STATUSES.has(c.status))
    const activeRuns = allRuns.filter((r) => ACTIVE_RUN_STATUSES.has(r.status))

    // Map runs by id & sessionId for accurate token attribution without double counting
    const runById = new Map<string, AgentRunRecord>()
    const runsBySession = new Map<string, AgentRunRecord[]>()
    for (const r of allRuns) {
      runById.set(r.id, r)
      const list = runsBySession.get(r.sessionId) ?? []
      list.push(r)
      runsBySession.set(r.sessionId, list)
    }

    // Collect trace token totals lazily per sessionId only when no RunRecord matches
    const sessionTraceTokens = new Map<string, number>()
    const recentTraces = await this.stores.traces.read({ limit: 800 })
    for (const tr of recentTraces) {
      if (typeof tr.tokens === 'number' && tr.tokens > 0 && tr.sessionId) {
        sessionTraceTokens.set(tr.sessionId, (sessionTraceTokens.get(tr.sessionId) ?? 0) + tr.tokens)
      }
    }

    const projectSnapshots: ProjectResourceGovernorSnapshot[] = projects.map((project) =>
      this.computeProjectSnapshot(project, allMemories, runById, runsBySession, sessionTraceTokens, activeCollabs),
    )

    let highestPressureLevel: ResourcePressureLevel = 'nominal'
    for (const ps of projectSnapshots) {
      if (ps.pressureLevel === 'constrained') {
        highestPressureLevel = 'constrained'
        break
      }
      if (ps.pressureLevel === 'elevated') {
        highestPressureLevel = 'elevated'
      }
    }

    const throttledWorkstreamsCount = projectSnapshots.reduce(
      (sum, ps) => sum + ps.workstreams.filter((w) => w.governorAction !== 'none').length,
      0,
    )
    const pausedByGovernorCount = projectSnapshots.reduce(
      (sum, ps) => sum + ps.workstreams.filter((w) => w.governorAction === 'paused_by_governor').length,
      0,
    )

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        projectsCount: projectSnapshots.length,
        activeProjectsCount: projectSnapshots.filter((p) => p.projectStatus === 'active').length,
        totalTokensUsed: projectSnapshots.reduce((s, p) => s + p.totalTokensUsed, 0),
        totalTokenBudget: projectSnapshots.reduce((s, p) => s + p.budget.maxTokenBudget, 0),
        totalMemoryBytes: projectSnapshots.reduce((s, p) => s + p.totalMemoryBytes, 0),
        totalMemoryEntries: projectSnapshots.reduce((s, p) => s + p.totalMemoryEntries, 0),
        activeCollaborativeSessionsCount: activeCollabs.length,
        activeDojoRunsCount: activeRuns.length,
        throttledWorkstreamsCount,
        pausedByGovernorCount,
        highestPressureLevel,
      },
      activeCollaborations: activeCollabs.map((c) => ({
        id: c.id,
        sessionId: c.sessionId,
        title: c.title,
        status: c.status,
        tokensUsed: c.tokensUsed,
        maxTokenBudget: c.maxTokenBudget,
      })),
      projects: projectSnapshots,
    }
  }

  private computeProjectSnapshot(
    project: OrchestrationProjectView,
    allMemories: Awaited<ReturnType<UnifiedStores['memory']['list']>>,
    runById: Map<string, AgentRunRecord>,
    runsBySession: Map<string, AgentRunRecord[]>,
    sessionTraceTokens: Map<string, number>,
    activeCollabs: CollaborationSessionRecord[],
  ): ProjectResourceGovernorSnapshot {
    const budget = project.resourceBudget
    const countedMemKeys = new Set<string>()
    const countedRunIds = new Set<string>()
    const countedTraceSessions = new Set<string>()

    const contractOwnersByKey = new Map<string, string>()
    for (const ctr of project.contracts) {
      if (ctr.memoryKey) contractOwnersByKey.set(ctr.memoryKey, ctr.ownerAgentId)
    }

    const workstreamUsages: WorkstreamResourceUsage[] = project.workstreams.map((ws) => {
      let wsTokens = 0
      let activeRunId: string | null = null
      let activeRunStatus: string | null = null

      const matchedRuns: AgentRunRecord[] = []
      if (ws.lastRunId) {
        const r = runById.get(ws.lastRunId)
        if (r) matchedRuns.push(r)
      }
      if (ws.boundSessionId) {
        for (const r of runsBySession.get(ws.boundSessionId) ?? []) {
          if (!matchedRuns.some((m) => m.id === r.id)) {
            matchedRuns.push(r)
          }
        }
      }

      for (const run of matchedRuns) {
        if (!countedRunIds.has(run.id)) {
          countedRunIds.add(run.id)
          wsTokens += Math.max(0, run.tokensUsed)
        }
        if (ACTIVE_RUN_STATUSES.has(run.status)) {
          activeRunId = run.id
          activeRunStatus = run.status
        }
      }

      if (ws.boundSessionId && matchedRuns.length === 0 && !countedTraceSessions.has(ws.boundSessionId)) {
        countedTraceSessions.add(ws.boundSessionId)
        wsTokens += sessionTraceTokens.get(ws.boundSessionId) ?? 0
      }

      let memEntries = 0
      let memBytes = 0
      let largestKey: string | null = null
      let largestKeyBytes = -1

      for (const mem of allMemories) {
        if (countedMemKeys.has(mem.key)) continue
        const matchesWs =
          (ws.boundSessionId && mem.sessionId === ws.boundSessionId) ||
          mem.author === ws.agentId ||
          mem.authors.includes(ws.agentId) ||
          mem.key.startsWith(`${ws.agentId}/`) ||
          contractOwnersByKey.get(mem.key) === ws.agentId

        if (matchesWs) {
          countedMemKeys.add(mem.key)
          const bytes = Buffer.byteLength(mem.key, 'utf8') + Buffer.byteLength(mem.value, 'utf8')
          memEntries += 1
          memBytes += bytes
          if (bytes > largestKeyBytes) {
            largestKeyBytes = bytes
            largestKey = mem.key
          }
        }
      }

      return {
        workstreamId: ws.id,
        agentId: ws.agentId,
        agentName: ws.agentName,
        status: ws.status,
        priority: ws.priority,
        isCollaborativeWorkflow: ws.isCollaborativeWorkflow,
        governorAction: ws.governorAction,
        governorNote: ws.governorNote,
        tokensUsed: wsTokens,
        activeRunId,
        activeRunStatus,
        memoryEntries: memEntries,
        memoryBytes: memBytes,
        largestMemoryKey: largestKey,
      }
    })

    // Add active collaboration sessions linked to this project's participants or collaborative workflows
    const projectAgentIds = new Set(project.workstreams.map((w) => w.agentId))
    const linkedCollabs = activeCollabs.filter(
      (c) =>
        c.title.includes(project.id) ||
        c.title.includes(project.name) ||
        projectAgentIds.has(c.agentAlpha.name) ||
        projectAgentIds.has(c.agentBeta.name),
    )

    let collaborativeTokensUsed = workstreamUsages
      .filter((w) => w.isCollaborativeWorkflow || w.priority === 'critical' || w.priority === 'high')
      .reduce((s, w) => s + w.tokensUsed, 0)
    for (const lc of linkedCollabs) {
      collaborativeTokensUsed += Math.max(0, lc.tokensUsed)
    }

    const nonCriticalTokensUsed = workstreamUsages
      .filter((w) => !w.isCollaborativeWorkflow && w.priority !== 'critical' && w.priority !== 'high')
      .reduce((s, w) => s + w.tokensUsed, 0)

    const totalTokensUsed = collaborativeTokensUsed + nonCriticalTokensUsed
    const totalMemoryBytes = workstreamUsages.reduce((s, w) => s + w.memoryBytes, 0)
    const totalMemoryEntries = workstreamUsages.reduce((s, w) => s + w.memoryEntries, 0)

    const tokenUtilizationPct =
      budget.maxTokenBudget > 0 ? Math.min(200, Math.round((totalTokensUsed / budget.maxTokenBudget) * 100)) : 0
    const memoryBytesUtilizationPct =
      budget.maxMemoryBytes > 0 ? Math.min(200, Math.round((totalMemoryBytes / budget.maxMemoryBytes) * 100)) : 0
    const memoryEntriesUtilizationPct =
      budget.maxMemoryEntries > 0 ? Math.min(200, Math.round((totalMemoryEntries / budget.maxMemoryEntries) * 100)) : 0

    const effectiveUtilizationPct = Math.max(
      tokenUtilizationPct,
      memoryBytesUtilizationPct,
      memoryEntriesUtilizationPct,
    )

    const triggerThresholdPct = Math.max(15, 100 - Math.min(80, Math.max(5, budget.reservePctForCollaborative)))
    const hasCollaborativeDemand =
      activeCollabs.length > 0 ||
      project.workstreams.some((w) => w.isCollaborativeWorkflow && w.status !== 'done')

    let pressureLevel: ResourcePressureLevel = 'nominal'
    if (
      effectiveUtilizationPct >= 90 ||
      (hasCollaborativeDemand && effectiveUtilizationPct >= triggerThresholdPct)
    ) {
      pressureLevel = 'constrained'
    } else if (effectiveUtilizationPct >= Math.max(50, triggerThresholdPct - 15)) {
      pressureLevel = 'elevated'
    }

    const throttlingRecommended =
      project.status === 'active' &&
      (pressureLevel === 'constrained' ||
        (hasCollaborativeDemand && effectiveUtilizationPct >= triggerThresholdPct))

    const throttlingActive = workstreamUsages.some((w) => w.governorAction !== 'none')
    const reservedCollaborativeTokens = Math.round((budget.maxTokenBudget * budget.reservePctForCollaborative) / 100)
    const remainingCapacityTokens = Math.max(0, budget.maxTokenBudget - totalTokensUsed)

    return {
      projectId: project.id,
      projectName: project.name,
      projectStatus: project.status,
      budget,
      pressureLevel,
      triggerThresholdPct,
      throttlingRecommended,
      throttlingActive,
      activeCollaborativeCount: Math.max(linkedCollabs.length, activeCollabs.length),
      activeDojoRunsCount: workstreamUsages.filter((w) => Boolean(w.activeRunId)).length,
      totalTokensUsed,
      collaborativeTokensUsed,
      nonCriticalTokensUsed,
      tokenUtilizationPct,
      totalMemoryBytes,
      totalMemoryEntries,
      memoryBytesUtilizationPct,
      memoryEntriesUtilizationPct,
      effectiveUtilizationPct,
      reservedCollaborativeTokens,
      remainingCapacityTokens,
      workstreams: workstreamUsages,
      recentEvents: project.governorEvents.slice(0, 20),
    }
  }

  /**
   * Evaluates a project's live token & memory pressure and (when autoThrottleNonCritical is enabled
   * or force=true) lowers priority or pauses less critical tasks to preserve capacity for
   * high-priority collaborative workflows.
   */
  async enforceProjectGovernor(
    projectId: string,
    options?: { force?: boolean },
  ): Promise<GovernorEnforcementResult | null> {
    const project = await this.stores.orchestrator.getProject(projectId)
    if (!project) return null

    const reportBefore = await this.computeReport(projectId)
    const snapshotBefore = reportBefore.projects[0]
    if (!snapshotBefore) return null

    const shouldEnforce =
      project.status === 'active' &&
      (options?.force ||
        (project.resourceBudget.autoThrottleNonCritical && snapshotBefore.throttlingRecommended))

    const actionsTaken: GovernorEnforcementResult['actionsTaken'] = []
    if (!shouldEnforce) {
      return { project, snapshot: snapshotBefore, actionsTaken }
    }

    // Identify less-critical candidate workstreams (non-collaborative, non-critical, non-high)
    const usageMap = new Map(snapshotBefore.workstreams.map((u) => [u.workstreamId, u]))
    const priorityRank: Record<WorkstreamPriority, number> = {
      low: 0,
      normal: 1,
      high: 2,
      critical: 3,
    }

    const candidates = project.workstreams
      .filter(
        (ws) =>
          !ws.isCollaborativeWorkflow &&
          ws.priority !== 'critical' &&
          ws.priority !== 'high' &&
          ws.status !== 'done' &&
          ws.status !== 'paused',
      )
      .sort((a, b) => {
        const pDiff = priorityRank[a.priority] - priorityRank[b.priority]
        if (pDiff !== 0) return pDiff
        const ua = usageMap.get(a.id)
        const ub = usageMap.get(b.id)
        return (ub?.tokensUsed ?? 0) + (ub?.memoryBytes ?? 0) - ((ua?.tokensUsed ?? 0) + (ua?.memoryBytes ?? 0))
      })

    const updates: Parameters<UnifiedStores['orchestrator']['applyGovernorWorkstreamUpdates']>[1] = []
    const runsToCancel: string[] = []
    const mode = project.resourceBudget.throttleMode

    for (const ws of candidates) {
      const usage = usageMap.get(ws.id)
      const shouldPause =
        mode === 'pause_immediately' ||
        ws.priority === 'low' ||
        snapshotBefore.effectiveUtilizationPct >= 95

      if (shouldPause) {
        const reason = `Resource Governor wstrzymał mniej krytyczne zadanie "${ws.agentId}" (wykorzystanie zasobów ${snapshotBefore.effectiveUtilizationPct}% >= próg ${snapshotBefore.triggerThresholdPct}%), aby zachować pulę ${project.resourceBudget.reservePctForCollaborative}% dla współpracy wieloagentowej.`
        updates.push({
          workstreamId: ws.id,
          nextStatus: 'paused',
          governorAction: 'paused_by_governor',
          governorNote: reason,
          eventAction: 'paused_workstream',
          reason,
          tokensUsedAtEvent: snapshotBefore.totalTokensUsed,
          memoryBytesAtEvent: snapshotBefore.totalMemoryBytes,
        })
        actionsTaken.push({
          workstreamId: ws.id,
          agentId: ws.agentId,
          action: 'paused_workstream',
          reason,
        })
        if (usage?.activeRunId) {
          runsToCancel.push(usage.activeRunId)
          actionsTaken.push({
            workstreamId: ws.id,
            agentId: ws.agentId,
            action: 'cancelled_run',
            reason: `Zatrzymano powiązany run ${usage.activeRunId} w celu zwolnienia budżetu tokenów.`,
          })
        }
      } else if (ws.priority === 'normal' && ws.governorAction !== 'throttled_low_priority') {
        const reason = `Resource Governor obniżył priorytet "${ws.agentId}" z normal -> low (wykorzystanie ${snapshotBefore.effectiveUtilizationPct}%), chroniąc przepustowość dla zadań collaborative.`
        updates.push({
          workstreamId: ws.id,
          nextPriority: 'low',
          governorAction: 'throttled_low_priority',
          governorNote: reason,
          eventAction: 'lowered_priority',
          reason,
          tokensUsedAtEvent: snapshotBefore.totalTokensUsed,
          memoryBytesAtEvent: snapshotBefore.totalMemoryBytes,
        })
        actionsTaken.push({
          workstreamId: ws.id,
          agentId: ws.agentId,
          action: 'lowered_priority',
          reason,
        })
      }
    }

    let updatedProject = project
    if (updates.length > 0) {
      const persisted = await this.stores.orchestrator.applyGovernorWorkstreamUpdates(project.id, updates)
      if (persisted) updatedProject = persisted
    }

    for (const runId of runsToCancel) {
      if (this.onCancelRun) {
        await this.onCancelRun(runId).catch(() => undefined)
      }
    }

    const reportAfter = await this.computeReport(project.id)
    const snapshotAfter = reportAfter.projects[0] ?? snapshotBefore
    return {
      project: updatedProject,
      snapshot: snapshotAfter,
      actionsTaken,
    }
  }

  /**
   * Runtime guard invoked inside AgentRunnerManager before every LLM turn.
   * Checks whether an active Dojo run belongs to a workstream paused or throttled
   * by the Global Resource Governor.
   */
  async checkRunExecutionAllowance(
    runId: string,
    sessionId: string,
    currentStepIndex: number,
  ): Promise<{ allowed: boolean; reason?: string }> {
    const projects = await this.stores.orchestrator.listProjects()
    for (const proj of projects) {
      if (proj.status !== 'active') continue
      const ws = proj.workstreams.find(
        (w) => w.boundSessionId === sessionId || w.lastRunId === runId,
      )
      if (!ws) continue

      // If autoThrottleNonCritical is on, evaluate project pressure dynamically
      if (proj.resourceBudget.autoThrottleNonCritical && !ws.isCollaborativeWorkflow && ws.priority !== 'critical' && ws.priority !== 'high') {
        await this.enforceProjectGovernor(proj.id)
        const refreshedProj = await this.stores.orchestrator.getProject(proj.id)
        const refreshedWs = refreshedProj?.workstreams.find((w) => w.id === ws.id)
        if (refreshedWs?.status === 'paused' || refreshedWs?.governorAction === 'paused_by_governor') {
          return {
            allowed: false,
            reason:
              refreshedWs.governorNote ??
              `Global Resource Governor wstrzymał mniej krytyczne zadanie "${ws.agentId}" dla ochrony przepustowości współpracy.`,
          }
        }
        if (refreshedWs?.governorAction === 'throttled_low_priority' && currentStepIndex >= 2) {
          return {
            allowed: false,
            reason: `Global Resource Governor ograniczył liczbę kroków zadania "${ws.agentId}" (obniżony priorytet low) dla zachowania pojemności współpracy.`,
          }
        }
      }

      if (ws.governorAction === 'paused_by_governor' || ws.status === 'paused') {
        return {
          allowed: false,
          reason:
            ws.governorNote ??
            `Zadanie "${ws.agentId}" jest wstrzymane przez Global Resource Governor.`,
        }
      }
    }
    return { allowed: true }
  }
}
