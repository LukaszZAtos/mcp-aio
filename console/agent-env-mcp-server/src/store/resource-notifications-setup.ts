import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { CURSOR_TOOL_LIMIT, ESTIMATED_TOKENS_PER_TOOL_SCHEMA, MCP_CLIENT_PROFILES, TOOL_GROUPS } from '../tools/env.js'
import type { CollaborationStore } from './collaborations.js'
import type { MemoryStore } from './memory.js'
import type { OrchestratorStore } from './orchestrator.js'
import type { PolicyAction, PolicyStore, RiskLevel } from './policies.js'
import type { GlobalResourceGovernor } from './resource-governor.js'
import type { RunStore } from './runs.js'
import type { SecretStore } from './secrets.js'

export type ResourceNotificationResourceType = 'token_budget' | 'memory_budget' | 'combined'
export type ResourceNotificationSeverity = 'warning' | 'critical'
export type ResourceNotificationStatus = 'active' | 'paused' | 'dismissed'
export type ResourceNotificationTaskKind = 'dojo_run' | 'orchestrator_workstream' | 'collaboration'

export interface ResourceGovernorNotification {
  id: string
  fingerprint: string
  agentId: string
  agentName: string
  role: string
  taskId: string
  taskTitle: string
  taskKind: ResourceNotificationTaskKind
  projectId: string
  projectName: string
  workstreamId: string | null
  runId: string | null
  resourceType: ResourceNotificationResourceType
  utilizationPct: number
  tokenUtilizationPct: number
  memoryUtilizationPct: number
  tokensUsed: number
  maxTokenBudget: number
  memoryBytesUsed: number
  maxMemoryBytes: number
  thresholdPct: number
  severity: ResourceNotificationSeverity
  status: ResourceNotificationStatus
  message: string
  recommendedAction: string
  triggeredAt: string
  updatedAt: string
  pausedAt: string | null
  dismissedAt: string | null
  pauseConfirmationNote: string | null
}

export interface ResourceNotificationServiceConfig {
  thresholdPct: number
  pollingIntervalMs: number
  autoToastEnabled: boolean
  includeMemoryAlerts: boolean
  includeTokenAlerts: boolean
  updatedAt: string
}

export interface ResourceNotificationPollReport {
  evaluatedAt: string
  config: ResourceNotificationServiceConfig
  governorSnapshot: {
    globalTokenUtilizationPct: number
    globalMemoryUtilizationPct: number
    pressureLevel: 'normal' | 'elevated' | 'high' | 'critical'
    recommendedMaxConcurrency: number
    activeRunsCount: number
  }
  summary: {
    totalNotifications: number
    activeToastCount: number
    criticalCount: number
    warningCount: number
    pausedTasksCount: number
    dismissedCount: number
    highestUtilizationPct: number
  }
  notifications: ResourceGovernorNotification[]
}

interface PersistedResourceNotificationState {
  version: 1
  config: ResourceNotificationServiceConfig
  notifications: ResourceGovernorNotification[]
}

export interface AgentSetupEnvVarItem {
  key: string
  value: string
  isSecret: boolean
  category: 'runtime' | 'security' | 'credentials' | 'limits'
  description: string
  required: boolean
}

export interface AgentSetupSafetyRuleSpec {
  id: string
  toolPattern: string
  matchArgsSubstring?: string
  action: PolicyAction
  riskLevel: RiskLevel | 'critical'
  description: string
  enabled: boolean
}

export interface AgentSetupSafetyInvariants {
  enforceApprovalGates: boolean
  enableIndirectInjectionFirewall: boolean
  sandboxZeroIoDefault: boolean
  contextGuardMaxInlineChars: number
  autoScaleConcurrencyReserve: boolean
  notifyAtResourceThresholdPct: number
}

export interface AgentSetupProfile {
  id: string
  agentId: string
  agentName: string
  role: string
  goal: string
  projectId: string
  providerId: string
  model: string
  skillSlug: string | null
  maxTokenBudget: number
  maxMemoryBytes: number
  maxSteps: number
  mcpProfileId: 'gateway' | 'minimal' | 'coding' | 'orchestrator' | 'research' | 'ops' | 'full' | 'custom'
  selectedToolGroups: string[]
  selectedExtraTools: string[]
  estimatedToolCount: number
  estimatedSchemaTokens: number
  cursorLimitCompliant: boolean
  envVars: AgentSetupEnvVarItem[]
  safetyRules: AgentSetupSafetyRuleSpec[]
  safetyInvariants: AgentSetupSafetyInvariants
  createdAt: string
  updatedAt: string
  lastAppliedAt: string | null
}

export interface AgentSetupPresetTemplate {
  id: string
  name: string
  badge: string
  description: string
  recommendedFor: string
  defaultAgentId: string
  defaultAgentName: string
  defaultRole: string
  defaultGoal: string
  defaultModel: string
  defaultSkillSlug: string | null
  maxTokenBudget: number
  maxMemoryBytes: number
  maxSteps: number
  mcpProfileId: AgentSetupProfile['mcpProfileId']
  selectedToolGroups: string[]
  selectedExtraTools: string[]
  envVars: AgentSetupEnvVarItem[]
  safetyRules: AgentSetupSafetyRuleSpec[]
  safetyInvariants: AgentSetupSafetyInvariants
}

export interface AgentSetupApplyResult {
  appliedAt: string
  profile: AgentSetupProfile
  verification: {
    appliedSecretsCount: number
    secretNames: string[]
    appliedSafetyRulesCount: number
    policyRuleIds: string[]
    registeredWorkstreamId: string | null
    projectId: string
    memoryConfigKey: string
    estimatedToolCount: number
    estimatedSchemaTokens: number
    cursorLimitCompliant: boolean
  }
  dojoPrefillDraft: {
    title: string
    prompt: string
    skillSlug: string | null
    allowedToolGroups: string[]
    maxSteps: number
    maxTokenBudget: number
    sourceBadge: string
  }
}

interface PersistedAgentSetupState {
  version: 1
  profiles: AgentSetupProfile[]
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(200, Math.round(value * 10) / 10))
}

function defaultResourceNotificationConfig(): ResourceNotificationServiceConfig {
  return {
    thresholdPct: 80,
    pollingIntervalMs: 6000,
    autoToastEnabled: true,
    includeMemoryAlerts: true,
    includeTokenAlerts: true,
    updatedAt: new Date().toISOString(),
  }
}

function createSeededNotifications(nowIso: string): ResourceGovernorNotification[] {
  return [
    {
      id: 'rnotif_token_sec_auditor',
      fingerprint: 'seed:agent-security-auditor:token_budget',
      agentId: 'agent-security-auditor',
      agentName: 'Security & Policy Auditor',
      role: 'MCP security and secret redaction auditor',
      taskId: 'ws_security_audit_01',
      taskTitle: 'Deep audit of execution traces, PolicyGate rules and credential leaks in the RAG pipeline',
      taskKind: 'orchestrator_workstream',
      projectId: 'proj_mcp_core_v2',
      projectName: 'MCP core development and autonomous Dojo',
      workstreamId: 'ws_security_audit_01',
      runId: null,
      resourceType: 'token_budget',
      utilizationPct: 86.4,
      tokenUtilizationPct: 86.4,
      memoryUtilizationPct: 64.2,
      tokensUsed: 69_120,
      maxTokenBudget: 80_000,
      memoryBytesUsed: 328_704,
      maxMemoryBytes: 512_000,
      thresholdPct: 80,
      severity: 'warning',
      status: 'active',
      message:
        'Agent "Security & Policy Auditor" reached 86.4% of the token budget (69120 / 80000 tok.) in the PolicyGate audit task.',
      recommendedAction:
        'Pause the task straight from the notification or enable session compaction to avoid a hard budget cutoff.',
      triggeredAt: nowIso,
      updatedAt: nowIso,
      pausedAt: null,
      dismissedAt: null,
      pauseConfirmationNote: null,
    },
    {
      id: 'rnotif_mem_rag_indexer',
      fingerprint: 'seed:agent-rag-synthesizer:memory_budget',
      agentId: 'agent-rag-synthesizer',
      agentName: 'RAG & Knowledge Vault Synthesizer',
      role: 'Hybrid index and knowledge vault synthesiser',
      taskId: 'ws_rag_vault_sync_02',
      taskTitle: 'Vector indexing of documentation and SHA-256 chain verification in the knowledge vault',
      taskKind: 'orchestrator_workstream',
      projectId: 'proj_mcp_core_v2',
      projectName: 'MCP core development and autonomous Dojo',
      workstreamId: 'ws_rag_vault_sync_02',
      runId: null,
      resourceType: 'memory_budget',
      utilizationPct: 91.5,
      tokenUtilizationPct: 74.0,
      memoryUtilizationPct: 91.5,
      tokensUsed: 37_000,
      maxTokenBudget: 50_000,
      memoryBytesUsed: 468_480,
      maxMemoryBytes: 512_000,
      thresholdPct: 80,
      severity: 'critical',
      status: 'active',
      message:
        'Agent "RAG & Knowledge Vault Synthesizer" passed the 80% threshold and reached 91.5% of the working memory budget (457.5 KB / 500 KB).',
      recommendedAction:
        'Pause the task with one click from the notification or move large dumps to the ArtifactSpillStore.',
      triggeredAt: nowIso,
      updatedAt: nowIso,
      pausedAt: null,
      dismissedAt: null,
      pauseConfirmationNote: null,
    },
  ]
}

function isResourceNotificationFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<PersistedResourceNotificationState>).notifications)
}

export class ResourceNotificationStore {
  private readonly filePath: string
  private readonly lockDir: string

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'resource-notifications.json')
    this.lockDir = join(dirname(this.filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const read = await readJsonStateFile(this.filePath, { store: 'resource-notifications', validate: isResourceNotificationFile })
    if (!read.ok) return
    if (read.missing) {
      const now = new Date().toISOString()
      const initial: PersistedResourceNotificationState = {
        version: 1,
        config: defaultResourceNotificationConfig(),
        notifications: createSeededNotifications(now),
      }
      await writeFileAtomic(this.filePath, `${JSON.stringify(initial, null, 2)}\n`)
    }
  }

  private async load(): Promise<PersistedResourceNotificationState> {
    await this.init()
    const read = await readJsonStateFile(this.filePath, { store: 'resource-notifications', validate: isResourceNotificationFile })
    if (!read.ok) throw read.error
    if (read.missing) {
      const now = new Date().toISOString()
      return {
        version: 1,
        config: defaultResourceNotificationConfig(),
        notifications: createSeededNotifications(now),
      }
    }
    const parsed = read.value as Partial<PersistedResourceNotificationState>
    return {
      version: 1,
      config: {
        ...defaultResourceNotificationConfig(),
        ...(parsed.config ?? {}),
      },
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    }
  }

  private async persist(state: PersistedResourceNotificationState): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(state, null, 2)}\n`)
  }

  async configureService(patch: {
    thresholdPct?: number
    pollingIntervalMs?: number
    autoToastEnabled?: boolean
    includeMemoryAlerts?: boolean
    includeTokenAlerts?: boolean
  }): Promise<ResourceNotificationServiceConfig> {
    return withLock(this.lockDir, 'resource-notifications', async () => {
      const state = await this.load()
      if (patch.thresholdPct !== undefined) {
        state.config.thresholdPct = Math.max(50, Math.min(99, Math.round(patch.thresholdPct)))
      }
      if (patch.pollingIntervalMs !== undefined) {
        state.config.pollingIntervalMs = Math.max(2000, Math.min(60_000, Math.round(patch.pollingIntervalMs)))
      }
      if (patch.autoToastEnabled !== undefined) {
        state.config.autoToastEnabled = Boolean(patch.autoToastEnabled)
      }
      if (patch.includeMemoryAlerts !== undefined) {
        state.config.includeMemoryAlerts = Boolean(patch.includeMemoryAlerts)
      }
      if (patch.includeTokenAlerts !== undefined) {
        state.config.includeTokenAlerts = Boolean(patch.includeTokenAlerts)
      }
      state.config.updatedAt = new Date().toISOString()
      await this.persist(state)
      return { ...state.config }
    })
  }

  async pollGovernorNotifications(deps: {
    runs: RunStore
    traces: import('./traces.js').TraceStore
    orchestrator: OrchestratorStore
    memory: MemoryStore
    resourceGovernor: GlobalResourceGovernor
    collaborations?: CollaborationStore
  }): Promise<ResourceNotificationPollReport> {
    return withLock(this.lockDir, 'resource-notifications', async () => {
      const state = await this.load()
      const thresholdPct = state.config.thresholdPct || 80
      const now = new Date().toISOString()

      const [projects, runs, memories, governorReport] = await Promise.all([
        deps.orchestrator.listProjects(),
        deps.runs.list(100),
        deps.memory.list(),
        deps.resourceGovernor.evaluate(deps.runs, deps.traces),
      ])

      const totalMemBytes = memories.reduce((acc, m) => acc + Buffer.byteLength(m.value ?? '', 'utf8'), 0)
      const byFingerprint = new Map<string, ResourceGovernorNotification>()
      for (const existing of state.notifications) {
        byFingerprint.set(existing.fingerprint, existing)
      }

      // 1. Evaluate live Dojo runs against thresholdPct (default 80%)
      for (const run of runs) {
        const maxTokens = Math.max(500, run.maxTokenBudget || 32_000)
        const tokenPct = clampPct((run.tokensUsed / maxTokens) * 100)
        if (tokenPct < thresholdPct) continue

        const fp = `run:${run.id}:token_budget`
        const existing = byFingerprint.get(fp)
        const isTerminal =
          run.status === 'cancelled' ||
          run.status === 'succeeded' ||
          run.status === 'failed' ||
          run.status === 'timed_out'
        const effectiveStatus: ResourceNotificationStatus =
          existing?.status === 'paused' || run.status === 'cancelled' || run.status === 'cancelling'
            ? 'paused'
            : existing?.status === 'dismissed'
              ? 'dismissed'
              : isTerminal
                ? 'dismissed'
                : 'active'

        const severity: ResourceNotificationSeverity = tokenPct >= 90 ? 'critical' : 'warning'
        const notif: ResourceGovernorNotification = {
          id: existing?.id ?? `rnotif_${randomBytes(4).toString('hex')}`,
          fingerprint: fp,
          agentId: run.skillSlug ? `dojo-${run.skillSlug}` : 'dojo-autonomous-runner',
          agentName: run.title.slice(0, 48) || 'Agent Dojo Run',
          role: 'Dojo task executor',
          taskId: run.id,
          taskTitle: run.title,
          taskKind: 'dojo_run',
          projectId: 'dojo-workspace',
          projectName: 'Autonomous Dojo',
          workstreamId: null,
          runId: run.id,
          resourceType: 'token_budget',
          utilizationPct: tokenPct,
          tokenUtilizationPct: tokenPct,
          memoryUtilizationPct: clampPct(governorReport.metrics.memoryUtilizationPct),
          tokensUsed: run.tokensUsed,
          maxTokenBudget: maxTokens,
          memoryBytesUsed: totalMemBytes,
          maxMemoryBytes: 512_000,
          thresholdPct,
          severity,
          status: effectiveStatus,
          message: `Dojo process "${run.title}" reached ${tokenPct}% of the token budget (${run.tokensUsed.toLocaleString()} / ${maxTokens.toLocaleString()} tok.).`,
          recommendedAction: 'Pause the process straight from the notification or raise the task token budget.',
          triggeredAt: existing?.triggeredAt ?? now,
          updatedAt: now,
          pausedAt: existing?.pausedAt ?? (effectiveStatus === 'paused' ? now : null),
          dismissedAt: existing?.dismissedAt ?? null,
          pauseConfirmationNote: existing?.pauseConfirmationNote ?? null,
        }
        byFingerprint.set(fp, notif)
      }

      // 2. Evaluate Orchestrator project workstreams against 80% token or memory budget
      for (const project of projects) {
        const wsCount = Math.max(1, project.workstreams.length)
        const perAgentTokenBudget = Math.max(8_000, Math.round(project.resourceBudget.maxTokenBudget / wsCount))
        const perAgentMemoryBudget = Math.max(64_000, Math.round(project.resourceBudget.maxMemoryBytes / wsCount))

        for (const ws of project.workstreams) {
          const agentRuns = runs.filter(
            (r) =>
              r.id === ws.lastRunId ||
              (ws.boundSessionId && r.sessionId === ws.boundSessionId) ||
              (ws.skillSlug && r.skillSlug === ws.skillSlug),
          )
          const tokensUsed = agentRuns.reduce((acc, r) => acc + (r.tokensUsed || 0), 0)
          const agentMemories = memories.filter(
            (m) =>
              m.author === ws.agentId ||
              m.author === ws.agentName ||
              m.tags.includes(ws.agentId) ||
              m.key.includes(ws.agentId),
          )
          const memoryBytesUsed = agentMemories.reduce((acc, m) => acc + Buffer.byteLength(m.value ?? '', 'utf8'), 0)

          const tokenPct = clampPct((tokensUsed / perAgentTokenBudget) * 100)
          const memoryPct = clampPct((memoryBytesUsed / perAgentMemoryBudget) * 100)
          const maxPct = Math.max(tokenPct, memoryPct)
          if (maxPct < thresholdPct) continue

          const resourceType: ResourceNotificationResourceType =
            tokenPct >= thresholdPct && memoryPct >= thresholdPct
              ? 'combined'
              : tokenPct >= thresholdPct
                ? 'token_budget'
                : 'memory_budget'
          const fp = `ws:${project.id}:${ws.id}:${resourceType}`
          const existing = byFingerprint.get(fp)

          const isWorkstreamPaused =
            ws.status === 'paused' || ws.governorAction === 'paused_by_governor' || existing?.status === 'paused'
          const effectiveStatus: ResourceNotificationStatus = isWorkstreamPaused
            ? 'paused'
            : existing?.status === 'dismissed'
              ? 'dismissed'
              : 'active'

          const severity: ResourceNotificationSeverity = maxPct >= 90 ? 'critical' : 'warning'
          const notif: ResourceGovernorNotification = {
            id: existing?.id ?? `rnotif_${randomBytes(4).toString('hex')}`,
            fingerprint: fp,
            agentId: ws.agentId,
            agentName: ws.agentName,
            role: ws.role,
            taskId: ws.id,
            taskTitle: ws.goal,
            taskKind: 'orchestrator_workstream',
            projectId: project.id,
            projectName: project.name,
            workstreamId: ws.id,
            runId: ws.lastRunId,
            resourceType,
            utilizationPct: maxPct,
            tokenUtilizationPct: tokenPct,
            memoryUtilizationPct: memoryPct,
            tokensUsed,
            maxTokenBudget: perAgentTokenBudget,
            memoryBytesUsed,
            maxMemoryBytes: perAgentMemoryBudget,
            thresholdPct,
            severity,
            status: effectiveStatus,
            message:
              resourceType === 'memory_budget'
                ? `Agent "${ws.agentName}" reached ${memoryPct}% of the memory budget (${Math.round(memoryBytesUsed / 1024)} KB / ${Math.round(perAgentMemoryBudget / 1024)} KB) in project "${project.name}".`
                : `Agent "${ws.agentName}" reached ${tokenPct}% of the token budget (${tokensUsed.toLocaleString()} / ${perAgentTokenBudget.toLocaleString()} tok.) in project "${project.name}".`,
            recommendedAction: 'Click "Pause task" to pause the workstream immediately in the Global Resource Manager.',
            triggeredAt: existing?.triggeredAt ?? now,
            updatedAt: now,
            pausedAt: existing?.pausedAt ?? (isWorkstreamPaused ? now : null),
            dismissedAt: existing?.dismissedAt ?? null,
            pauseConfirmationNote: existing?.pauseConfirmationNote ?? null,
          }
          byFingerprint.set(fp, notif)
        }
      }

      // Sync seeded notifications with current thresholdPct
      for (const notif of byFingerprint.values()) {
        notif.thresholdPct = thresholdPct
      }

      const notifications = Array.from(byFingerprint.values()).sort((a, b) => {
        if (a.status === 'active' && b.status !== 'active') return -1
        if (a.status !== 'active' && b.status === 'active') return 1
        return b.utilizationPct - a.utilizationPct
      })

      state.notifications = notifications.slice(0, 50)
      await this.persist(state)

      const activeToasts = state.notifications.filter(
        (n) =>
          n.status === 'active' &&
          n.utilizationPct >= thresholdPct &&
          ((n.resourceType === 'token_budget' && state.config.includeTokenAlerts) ||
            (n.resourceType === 'memory_budget' && state.config.includeMemoryAlerts) ||
            n.resourceType === 'combined'),
      )

      const normalizedPressure = governorReport.pressureLevel === 'nominal' ? 'normal' : governorReport.pressureLevel

      return {
        evaluatedAt: now,
        config: { ...state.config },
        governorSnapshot: {
          globalTokenUtilizationPct: clampPct(governorReport.metrics.tokenBudgetUtilizationPct),
          globalMemoryUtilizationPct: clampPct(governorReport.metrics.memoryUtilizationPct),
          pressureLevel: normalizedPressure,
          recommendedMaxConcurrency: governorReport.recommendedConcurrency,
          activeRunsCount: governorReport.metrics.activeRunsCount,
        },
        summary: {
          totalNotifications: state.notifications.length,
          activeToastCount: activeToasts.length,
          criticalCount: activeToasts.filter((n) => n.severity === 'critical').length,
          warningCount: activeToasts.filter((n) => n.severity === 'warning').length,
          pausedTasksCount: state.notifications.filter((n) => n.status === 'paused').length,
          dismissedCount: state.notifications.filter((n) => n.status === 'dismissed').length,
          highestUtilizationPct:
            state.notifications.length > 0 ? Math.max(...state.notifications.map((n) => n.utilizationPct)) : 0,
        },
        notifications: state.notifications.map((n) => ({ ...n })),
      }
    })
  }

  async simulateOrRegisterBudgetAlert(input: {
    agentId: string
    agentName?: string
    role?: string
    taskId?: string
    taskTitle: string
    taskKind?: ResourceNotificationTaskKind
    projectId?: string
    projectName?: string
    workstreamId?: string | null
    runId?: string | null
    resourceType: ResourceNotificationResourceType
    tokensUsed: number
    maxTokenBudget: number
    memoryBytesUsed?: number
    maxMemoryBytes?: number
  }): Promise<ResourceGovernorNotification> {
    return withLock(this.lockDir, 'resource-notifications', async () => {
      const state = await this.load()
      const now = new Date().toISOString()
      const maxTokens = Math.max(500, input.maxTokenBudget)
      const maxMem = Math.max(10_240, input.maxMemoryBytes ?? 512_000)
      const memUsed = Math.max(0, input.memoryBytesUsed ?? Math.round(maxMem * 0.65))
      const tokenPct = clampPct((input.tokensUsed / maxTokens) * 100)
      const memoryPct = clampPct((memUsed / maxMem) * 100)
      const utilizationPct =
        input.resourceType === 'memory_budget'
          ? memoryPct
          : input.resourceType === 'token_budget'
            ? tokenPct
            : Math.max(tokenPct, memoryPct)

      const thresholdPct = state.config.thresholdPct || 80
      const severity: ResourceNotificationSeverity = utilizationPct >= 90 ? 'critical' : 'warning'
      const taskId = input.taskId?.trim() || `ws_${randomBytes(3).toString('hex')}`
      const fp = `custom:${input.agentId}:${taskId}:${input.resourceType}`

      const notif: ResourceGovernorNotification = {
        id: `rnotif_${randomBytes(4).toString('hex')}`,
        fingerprint: fp,
        agentId: input.agentId.trim(),
        agentName: input.agentName?.trim() || input.agentId.trim(),
        role: input.role?.trim() || 'Specjalista Wykonawczy MCP',
        taskId,
        taskTitle: input.taskTitle.trim(),
        taskKind: input.taskKind ?? 'orchestrator_workstream',
        projectId: input.projectId?.trim() || 'proj_mcp_core_v2',
        projectName: input.projectName?.trim() || 'MCP core development and autonomous Dojo',
        workstreamId: input.workstreamId ?? taskId,
        runId: input.runId ?? null,
        resourceType: input.resourceType,
        utilizationPct,
        tokenUtilizationPct: tokenPct,
        memoryUtilizationPct: memoryPct,
        tokensUsed: input.tokensUsed,
        maxTokenBudget: maxTokens,
        memoryBytesUsed: memUsed,
        maxMemoryBytes: maxMem,
        thresholdPct,
        severity,
        status: 'active',
        message:
          input.resourceType === 'memory_budget'
            ? `Agent "${input.agentName || input.agentId}" reached ${memoryPct}% of the memory budget (${Math.round(memUsed / 1024)} KB / ${Math.round(maxMem / 1024)} KB).`
            : `Agent "${input.agentName || input.agentId}" reached ${tokenPct}% of the token budget (${input.tokensUsed.toLocaleString()} / ${maxTokens.toLocaleString()} tok.).`,
        recommendedAction: 'Pause the task straight from the notification to prevent OOM overload or a budget overrun.',
        triggeredAt: now,
        updatedAt: now,
        pausedAt: null,
        dismissedAt: null,
        pauseConfirmationNote: null,
      }

      state.notifications = [
        notif,
        ...state.notifications.filter((n) => n.fingerprint !== fp && n.id !== notif.id),
      ].slice(0, 50)
      await this.persist(state)
      return { ...notif }
    })
  }

  async pauseTaskFromNotification(
    notificationId: string,
    deps: {
      runs: RunStore
      orchestrator: OrchestratorStore
      onPauseRun?: (runId: string) => Promise<void>
    },
    actor = 'operator',
  ): Promise<{
    paused: boolean
    notification: ResourceGovernorNotification | null
    workstreamPaused: boolean
    runPaused: boolean
    governorAction: 'paused_by_governor'
    confirmationMessage: string
  }> {
    return withLock(this.lockDir, 'resource-notifications', async () => {
      const state = await this.load()
      const notif = state.notifications.find((n) => n.id === notificationId)
      if (!notif) {
        return {
          paused: false,
          notification: null,
          workstreamPaused: false,
          runPaused: false,
          governorAction: 'paused_by_governor',
          confirmationMessage: `No resource notification with id "${notificationId}" found.`,
        }
      }

      const now = new Date().toISOString()
      let workstreamPaused = false
      let runPaused = false

      // 1. If there is a bound Dojo run, pause/cancel it
      if (notif.runId) {
        try {
          if (deps.onPauseRun) {
            await deps.onPauseRun(notif.runId)
            runPaused = true
          } else {
            const run = await deps.runs.get(notif.runId)
            if (run && (run.status === 'running' || run.status === 'queued' || run.status === 'awaiting_approval')) {
              await deps.runs.appendStep(run.id, {
                kind: 'system',
                title: `Task paused from the resource notification service (${notif.utilizationPct}% of budget)`,
                outputExcerpt: `Operator (${actor}) paused the task after the ${notif.thresholdPct}% budget threshold was passed (${notif.resourceType}).`,
              })
              await deps.runs.transition(run.id, 'cancelled', {
                errorReason: `Paused by the resource notification service at ${notif.utilizationPct}% of budget.`,
              })
              runPaused = true
            }
          }
        } catch {
          // non-fatal if run already finished
        }
      }

      // 2. If there is an Orchestrator project/workstream, pause the workstream via Global Resource Governor contract
      try {
        const projects = await deps.orchestrator.listProjects()
        const targetProject =
          projects.find((p) => p.id === notif.projectId) ?? projects.find((p) => p.status === 'active') ?? projects[0]
        if (targetProject) {
          const matchingWs =
            targetProject.workstreams.find(
              (w) =>
                (notif.workstreamId && w.id === notif.workstreamId) ||
                w.agentId === notif.agentId ||
                w.agentName === notif.agentName,
            ) ?? null

          if (matchingWs) {
            await deps.orchestrator.applyGovernorWorkstreamUpdates(targetProject.id, [
              {
                workstreamId: matchingWs.id,
                nextStatus: 'paused',
                governorAction: 'paused_by_governor',
                governorNote: `Paused from the toast notification (${notif.utilizationPct}% of budget >= ${notif.thresholdPct}%) by ${actor}.`,
                eventAction: 'paused_workstream',
                reason: `Resource notification service: paused task "${notif.taskTitle}" of agent "${notif.agentName}" at ${notif.utilizationPct}% budget usage.`,
                tokensUsedAtEvent: notif.tokensUsed,
                memoryBytesAtEvent: notif.memoryBytesUsed,
              },
            ])
            workstreamPaused = true
          } else {
            // Ensure the agent workstream is registered in paused state so Orchestrator reflects the pause
            await deps.orchestrator.upsertWorkstream(targetProject.id, {
              workstreamId: notif.workstreamId ?? undefined,
              agentId: notif.agentId,
              agentName: notif.agentName,
              role: notif.role,
              goal: notif.taskTitle,
              status: 'paused',
              governorAction: 'paused_by_governor',
              governorNote: `Paused from the toast notification (${notif.utilizationPct}% of budget >= ${notif.thresholdPct}%) by ${actor}.`,
              progressNote: `Task paused at ${notif.utilizationPct}% of the budget (${notif.resourceType}).`,
            })
            workstreamPaused = true
          }
        }
      } catch {
        // non-fatal
      }

      notif.status = 'paused'
      notif.pausedAt = now
      notif.updatedAt = now
      const confirmationMessage = `Paused task "${notif.taskTitle}" of agent "${notif.agentName}" at ${notif.utilizationPct}% budget usage (threshold ${notif.thresholdPct}%).`
      notif.pauseConfirmationNote = confirmationMessage

      await this.persist(state)
      return {
        paused: true,
        notification: { ...notif },
        workstreamPaused,
        runPaused,
        governorAction: 'paused_by_governor',
        confirmationMessage,
      }
    })
  }

  async dismissNotification(notificationId: string): Promise<ResourceGovernorNotification | null> {
    return withLock(this.lockDir, 'resource-notifications', async () => {
      const state = await this.load()
      const notif = state.notifications.find((n) => n.id === notificationId)
      if (!notif) return null
      const now = new Date().toISOString()
      notif.status = 'dismissed'
      notif.dismissedAt = now
      notif.updatedAt = now
      await this.persist(state)
      return { ...notif }
    })
  }
}

export function getAgentSetupPresetTemplates(): AgentSetupPresetTemplate[] {
  return [
    {
      id: 'preset-progressive-coding-agent',
      name: 'Coding engineer - progressive gateway and sandbox',
      badge: 'Recommended (-98% schema tokens)',
      description:
        'High-value configuration for coding agents: progressive MCP tool gateway, strict zero-I/O sandbox isolation, 80% budget protection and shell command approval.',
      recommendedFor: 'Cursor, Claude Code, autonomous refactoring and testing sessions in the Dojo',
      defaultAgentId: 'agent-progressive-coder',
      defaultAgentName: 'Progressive Gateway Coder',
      defaultRole: 'Software engineer and sandbox executor',
      defaultGoal: 'Code changes with regression test verification and full write path isolation',
      defaultModel: 'gemini-2.5-flash',
      defaultSkillSlug: 'mcp-progressive-discovery-playbook',
      maxTokenBudget: 48_000,
      maxMemoryBytes: 512_000,
      maxSteps: 12,
      mcpProfileId: 'coding',
      selectedToolGroups: ['environment', 'files', 'memory', 'skills', 'git', 'sandbox', 'tasks', 'artifacts'],
      selectedExtraTools: ['tool_search'],
      envVars: [
        {
          key: 'MCP_PROGRESSIVE_GATEWAY',
          value: 'true',
          isSecret: false,
          category: 'runtime',
          description: 'Enables progressive tool search and about 98% less schema overhead',
          required: true,
        },
        {
          key: 'SANDBOX_ISOLATION_MODE',
          value: 'strict_zero_io',
          isSecret: false,
          category: 'security',
          description: 'Enforces a zero-I/O VM sandbox for data transformation and blocks unauthorized network access',
          required: true,
        },
        {
          key: 'CONTEXT_GUARD_MAX_INLINE_CHARS',
          value: '8000',
          isSecret: false,
          category: 'limits',
          description:
            'Automatically writes tool outputs above 8 KB to the ArtifactSpillStore instead of clogging the context window',
          required: true,
        },
        {
          key: 'RESOURCE_GOVERNOR_ALERT_PCT',
          value: '80',
          isSecret: false,
          category: 'limits',
          description: 'Toast notification warning threshold (80% of the token or memory budget)',
          required: true,
        },
        {
          key: 'AGENT_API_TOKEN_ALIAS',
          value: 'mcp_scoped_coder_token_v1',
          isSecret: true,
          category: 'credentials',
          description: 'AES-256-GCM encrypted credential id in SecretStore (never appears in logs in clear text)',
          required: false,
        },
      ],
      safetyRules: [
        {
          id: 'rule_setup_sandbox_exec_approval',
          toolPattern: 'sandbox_exec',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Require operator approval in the approval gate before starting shell processes in the sandbox',
          enabled: true,
        },
        {
          id: 'rule_setup_fs_delete_approval',
          toolPattern: 'fs_delete',
          action: 'require_approval',
          riskLevel: 'critical',
          description: 'Protects the repository from unauthorized file deletion by an agent',
          enabled: true,
        },
        {
          id: 'rule_setup_git_commit_approval',
          toolPattern: 'git_commit',
          action: 'require_approval',
          riskLevel: 'medium',
          description: 'Verify Git commits before a permanent write to the repository history',
          enabled: true,
        },
        {
          id: 'rule_setup_http_mutation_approval',
          toolPattern: 'http_request',
          matchArgsSubstring: 'POST',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Require approval for outgoing mutating HTTP POST/PUT/DELETE requests',
          enabled: true,
        },
      ],
      safetyInvariants: {
        enforceApprovalGates: true,
        enableIndirectInjectionFirewall: true,
        sandboxZeroIoDefault: true,
        contextGuardMaxInlineChars: 8000,
        autoScaleConcurrencyReserve: true,
        notifyAtResourceThresholdPct: 80,
      },
    },
    {
      id: 'preset-zero-trust-security-auditor',
      name: 'Zero-trust and governance security auditor',
      badge: 'Zero-Trust Security',
      description:
        'Profile focused on security verification, trace analysis, indirect prompt injection scanning and contract control with no rights for destructive mutations.',
      recommendedFor: 'Security audits, vulnerability analysis, policy and knowledge vault verification',
      defaultAgentId: 'agent-zero-trust-auditor',
      defaultAgentName: 'Zero-Trust Security Auditor',
      defaultRole: 'Lead MCP security and contract auditor',
      defaultGoal: 'Detection of security gaps, SHA-256 schema drift and prompt injection attempts',
      defaultModel: 'gemini-2.5-pro',
      defaultSkillSlug: 'security-audit-playbook',
      maxTokenBudget: 64_000,
      maxMemoryBytes: 640_000,
      maxSteps: 15,
      mcpProfileId: 'research',
      selectedToolGroups: [
        'environment',
        'memory',
        'skills',
        'graph',
        'rag',
        'governance',
        'traces',
        'artifacts',
        'optimization_journal',
      ],
      selectedExtraTools: ['fs_read', 'fs_grep', 'fs_list'],
      envVars: [
        {
          key: 'INDIRECT_INJECTION_FIREWALL',
          value: 'enforce_strict',
          isSecret: false,
          category: 'security',
          description: 'Scans all external inputs (web_fetch, http_request, rag_search) for hidden directives',
          required: true,
        },
        {
          key: 'BRIDGE_SHA256_PINNING_MODE',
          value: 'quarantine_on_drift',
          isSecret: false,
          category: 'security',
          description: 'Automatically isolates external MCP servers when a tool definition SHA-256 digest changes',
          required: true,
        },
        {
          key: 'SECRET_REDACTION_MODE',
          value: 'zero_leak_strict',
          isSecret: false,
          category: 'security',
          description: 'Enforces full secret redaction in traces, interaction logs and SSE streams',
          required: true,
        },
      ],
      safetyRules: [
        {
          id: 'rule_setup_deny_fs_delete_auditor',
          toolPattern: 'fs_delete',
          action: 'deny',
          riskLevel: 'critical',
          description: 'Total file deletion block for the security auditor profile',
          enabled: true,
        },
        {
          id: 'rule_setup_sandbox_exec_approval',
          toolPattern: 'sandbox_exec',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Require explicit operator approval for every shell call during an audit',
          enabled: true,
        },
        {
          id: 'rule_setup_bridge_call_approval',
          toolPattern: 'mcp_bridge_call',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Require approval for external MCP server calls',
          enabled: true,
        },
      ],
      safetyInvariants: {
        enforceApprovalGates: true,
        enableIndirectInjectionFirewall: true,
        sandboxZeroIoDefault: true,
        contextGuardMaxInlineChars: 6000,
        autoScaleConcurrencyReserve: true,
        notifyAtResourceThresholdPct: 80,
      },
    },
    {
      id: 'preset-multi-agent-orchestrator',
      name: 'Multi-agent orchestration coordinator',
      badge: 'Multi-Agent Lead',
      description:
        'Agent team leader profile that manages path write leases, shared contracts, handovers and the project token budget.',
      recommendedFor: 'Parallel work of many agents on a shared repository with write collision protection',
      defaultAgentId: 'agent-orchestrator-lead',
      defaultAgentName: 'Multi-Agent Orchestrator Lead',
      defaultRole: 'Workstream architect and coordinator',
      defaultGoal: 'Working path partitioning, API contract sync and resource budget supervision',
      defaultModel: 'gemini-2.5-flash',
      defaultSkillSlug: 'multi-agent-repo-coordination',
      maxTokenBudget: 72_000,
      maxMemoryBytes: 768_000,
      maxSteps: 14,
      mcpProfileId: 'orchestrator',
      selectedToolGroups: [
        'environment',
        'files',
        'memory',
        'skills',
        'graph',
        'tasks',
        'goals',
        'artifacts',
        'handovers',
        'orchestrator',
        'optimization_journal',
      ],
      selectedExtraTools: ['tool_search'],
      envVars: [
        {
          key: 'ORCHESTRATOR_ENFORCE_WRITE_LEASES',
          value: 'true',
          isSecret: false,
          category: 'security',
          description: 'Enforces write-path leases between parallel agents',
          required: true,
        },
        {
          key: 'AUTO_SCALE_CONCURRENCY',
          value: 'true',
          isSecret: false,
          category: 'limits',
          description:
            'Dynamically scales the number of parallel agent instances from free memory and the token budget',
          required: true,
        },
        {
          key: 'KNOWLEDGE_VAULT_AUTO_VERIFY',
          value: 'true',
          isSecret: false,
          category: 'runtime',
          description: 'Verifies SHA-256 cryptographic integrity on every write to the knowledge vault',
          required: true,
        },
      ],
      safetyRules: [
        {
          id: 'rule_setup_fs_delete_approval',
          toolPattern: 'fs_delete',
          action: 'require_approval',
          riskLevel: 'critical',
          description: 'Require operator approval when deleting files in multi-agent projects',
          enabled: true,
        },
        {
          id: 'rule_setup_db_execute_approval',
          toolPattern: 'db_execute',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Require approval for DDL/DML statements that modify SQLite databases',
          enabled: true,
        },
      ],
      safetyInvariants: {
        enforceApprovalGates: true,
        enableIndirectInjectionFirewall: true,
        sandboxZeroIoDefault: true,
        contextGuardMaxInlineChars: 8000,
        autoScaleConcurrencyReserve: true,
        notifyAtResourceThresholdPct: 80,
      },
    },
  ]
}

export function computeCatalogToolMetrics(
  selectedGroups: string[],
  selectedExtraTools: string[] = [],
): {
  toolNames: string[]
  estimatedToolCount: number
  estimatedSchemaTokens: number
  cursorLimitCompliant: boolean
} {
  const set = new Set<string>()
  const groupSet = new Set(selectedGroups)
  for (const entry of TOOL_GROUPS) {
    if (groupSet.has(entry.group)) {
      for (const t of entry.tools) set.add(t)
    }
  }
  for (const extra of selectedExtraTools) {
    if (extra.trim()) set.add(extra.trim())
  }
  const toolNames = Array.from(set)
  const estimatedToolCount = toolNames.length
  const estimatedSchemaTokens = estimatedToolCount * ESTIMATED_TOKENS_PER_TOOL_SCHEMA
  return {
    toolNames,
    estimatedToolCount,
    estimatedSchemaTokens,
    cursorLimitCompliant: estimatedToolCount <= CURSOR_TOOL_LIMIT,
  }
}

function isAgentSetupFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<PersistedAgentSetupState>).profiles)
}

export class AgentSetupAssistantStore {
  private readonly filePath: string
  private readonly lockDir: string

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'agent-setup-profiles.json')
    this.lockDir = join(dirname(this.filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const read = await readJsonStateFile(this.filePath, { store: 'agent-setup', validate: isAgentSetupFile })
    if (!read.ok) return
    if (read.missing) {
      const now = new Date().toISOString()
      const preset = getAgentSetupPresetTemplates()[0]!
      const metrics = computeCatalogToolMetrics(preset.selectedToolGroups, preset.selectedExtraTools)
      const initialProfile: AgentSetupProfile = {
        id: 'setup_prof_default_coder',
        agentId: preset.defaultAgentId,
        agentName: preset.defaultAgentName,
        role: preset.defaultRole,
        goal: preset.defaultGoal,
        projectId: 'proj_mcp_core_v2',
        providerId: 'gemini-default',
        model: preset.defaultModel,
        skillSlug: preset.defaultSkillSlug,
        maxTokenBudget: preset.maxTokenBudget,
        maxMemoryBytes: preset.maxMemoryBytes,
        maxSteps: preset.maxSteps,
        mcpProfileId: preset.mcpProfileId,
        selectedToolGroups: [...preset.selectedToolGroups],
        selectedExtraTools: [...preset.selectedExtraTools],
        estimatedToolCount: metrics.estimatedToolCount,
        estimatedSchemaTokens: metrics.estimatedSchemaTokens,
        cursorLimitCompliant: metrics.cursorLimitCompliant,
        envVars: preset.envVars.map((e) => ({
          ...e,
          value: e.isSecret ? '••••••••' : e.value,
        })),
        safetyRules: preset.safetyRules.map((r) => ({ ...r })),
        safetyInvariants: { ...preset.safetyInvariants },
        createdAt: now,
        updatedAt: now,
        lastAppliedAt: now,
      }
      const initial: PersistedAgentSetupState = {
        version: 1,
        profiles: [initialProfile],
      }
      await writeFileAtomic(this.filePath, `${JSON.stringify(initial, null, 2)}\n`)
    }
  }

  private async load(): Promise<PersistedAgentSetupState> {
    await this.init()
    const read = await readJsonStateFile(this.filePath, { store: 'agent-setup', validate: isAgentSetupFile })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, profiles: [] }
    const parsed = read.value as Partial<PersistedAgentSetupState>
    return {
      version: 1,
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
    }
  }

  private async persist(state: PersistedAgentSetupState): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(state, null, 2)}\n`)
  }

  async getOverview(deps: { secrets: SecretStore; policies: PolicyStore; orchestrator: OrchestratorStore }): Promise<{
    presets: AgentSetupPresetTemplate[]
    profiles: AgentSetupProfile[]
    mcpCatalog: {
      clientProfiles: typeof MCP_CLIENT_PROFILES
      toolGroups: Array<{
        group: string
        tools: string[]
        toolCount: number
        estimatedTokens: number
      }>
      estimatedTokensPerTool: number
      cursorToolLimit: number
    }
    existingSecrets: Array<{
      name: string
      description: string
      updatedAt: string
    }>
    existingPolicyRulesCount: number
    projects: Array<{ id: string; name: string }>
  }> {
    const [state, secretsList, policyRules, projects] = await Promise.all([
      this.load(),
      deps.secrets.list(),
      deps.policies.listRules(),
      deps.orchestrator.listProjects(),
    ])

    return {
      presets: getAgentSetupPresetTemplates(),
      profiles: state.profiles.map((p) => ({
        ...p,
        envVars: p.envVars.map((e) => ({
          ...e,
          value: e.isSecret ? '••••••••' : e.value,
        })),
      })),
      mcpCatalog: {
        clientProfiles: MCP_CLIENT_PROFILES,
        toolGroups: TOOL_GROUPS.map((g) => ({
          group: g.group,
          tools: g.tools,
          toolCount: g.tools.length,
          estimatedTokens: g.tools.length * ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
        })),
        estimatedTokensPerTool: ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
        cursorToolLimit: CURSOR_TOOL_LIMIT,
      },
      existingSecrets: secretsList.map((s) => ({
        name: s.name,
        description: s.description,
        updatedAt: s.updatedAt,
      })),
      existingPolicyRulesCount: policyRules.length,
      projects: projects.map((p) => ({ id: p.id, name: p.name })),
    }
  }

  async applyAgentSetup(
    input: {
      profileId?: string
      agentId: string
      agentName: string
      role?: string
      goal?: string
      projectId?: string
      providerId?: string
      model?: string
      skillSlug?: string | null
      maxTokenBudget?: number
      maxMemoryBytes?: number
      maxSteps?: number
      mcpProfileId?: AgentSetupProfile['mcpProfileId']
      selectedToolGroups: string[]
      selectedExtraTools?: string[]
      envVars: AgentSetupEnvVarItem[]
      safetyRules: AgentSetupSafetyRuleSpec[]
      safetyInvariants?: Partial<AgentSetupSafetyInvariants>
    },
    deps: {
      secrets: SecretStore
      policies: PolicyStore
      orchestrator: OrchestratorStore
      memory: MemoryStore
      resourceNotifications?: ResourceNotificationStore
    },
  ): Promise<AgentSetupApplyResult> {
    return withLock(this.lockDir, 'agent-setup-profiles', async () => {
      const state = await this.load()
      const now = new Date().toISOString()

      const cleanAgentId =
        input.agentId
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9._-]/g, '-')
          .slice(0, 64) || 'agent-custom-instance'
      const cleanAgentName = input.agentName.trim() || cleanAgentId
      const cleanRole = input.role?.trim() || 'Specjalista Wykonawczy MCP'
      const cleanGoal =
        input.goal?.trim() ||
        `Execute tasks within the configured ${cleanAgentName} profile while keeping the security rules.`

      const selectedGroups =
        input.selectedToolGroups.length > 0
          ? Array.from(new Set(input.selectedToolGroups))
          : ['environment', 'memory', 'skills', 'files']
      const selectedExtras = Array.from(new Set((input.selectedExtraTools ?? []).filter((t) => t.trim().length > 0)))
      const metrics = computeCatalogToolMetrics(selectedGroups, selectedExtras)

      const invariants: AgentSetupSafetyInvariants = {
        enforceApprovalGates: input.safetyInvariants?.enforceApprovalGates ?? true,
        enableIndirectInjectionFirewall: input.safetyInvariants?.enableIndirectInjectionFirewall ?? true,
        sandboxZeroIoDefault: input.safetyInvariants?.sandboxZeroIoDefault ?? true,
        contextGuardMaxInlineChars: Math.max(
          1000,
          Math.min(50_000, input.safetyInvariants?.contextGuardMaxInlineChars ?? 8000),
        ),
        autoScaleConcurrencyReserve: input.safetyInvariants?.autoScaleConcurrencyReserve ?? true,
        notifyAtResourceThresholdPct: Math.max(
          50,
          Math.min(99, input.safetyInvariants?.notifyAtResourceThresholdPct ?? 80),
        ),
      }

      // 1. Apply Environment Variables & Secrets to SecretStore (AES-256-GCM) and MemoryStore anchor
      const secretNames: string[] = []
      const sanitizedEnvVarsForStorage: AgentSetupEnvVarItem[] = []
      for (const envItem of input.envVars) {
        const rawKey = envItem.key.trim()
        if (!rawKey) continue
        const normalizedSecretName = rawKey
          .toLowerCase()
          .replace(/[^a-z0-9._-]/g, '_')
          .replace(/^[^a-z0-9]+/, 'env_')
          .slice(0, 75)

        const rawVal = envItem.value.trim()
        if (rawVal && rawVal !== '••••••••') {
          await deps.secrets.set({
            name: normalizedSecretName,
            value: rawVal,
            description: `[AgentSetup:${cleanAgentId}] ${envItem.description || rawKey} (${envItem.category})`,
            overwrite: true,
            agent: cleanAgentId,
          })
          secretNames.push(normalizedSecretName)
        }
        sanitizedEnvVarsForStorage.push({
          key: rawKey,
          value: envItem.isSecret ? '••••••••' : rawVal || envItem.value,
          isSecret: Boolean(envItem.isSecret),
          category: envItem.category,
          description: envItem.description,
          required: Boolean(envItem.required),
        })
      }

      // Store non-secret runtime environment configuration anchor in MemoryStore
      const memoryConfigKey = `agent_setup:${cleanAgentId}:config`
      const nonSecretEnvMap: Record<string, string> = {}
      for (const item of sanitizedEnvVarsForStorage) {
        if (!item.isSecret) {
          nonSecretEnvMap[item.key] = item.value
        } else {
          nonSecretEnvMap[item.key] = `{{secret:${item.key.toLowerCase().replace(/[^a-z0-9._-]/g, '_')}}}`
        }
      }
      await deps.memory.set(
        memoryConfigKey,
        JSON.stringify(
          {
            agentId: cleanAgentId,
            agentName: cleanAgentName,
            role: cleanRole,
            model: input.model ?? 'gemini-2.5-flash',
            mcpProfileId: input.mcpProfileId ?? 'coding',
            selectedToolGroups: selectedGroups,
            selectedExtraTools: selectedExtras,
            environmentVariables: nonSecretEnvMap,
            safetyInvariants: invariants,
            appliedAt: now,
          },
          null,
          2,
        ),
        ['agent-setup', cleanAgentId, 'governance', 'environment-config'],
        'overwrite',
        { author: cleanAgentId },
      )

      // 2. Apply Primary Safety Rules to PolicyStore
      const policyRuleIds: string[] = []
      for (const rule of input.safetyRules) {
        if (!rule.toolPattern.trim()) continue
        const normalizedRisk: RiskLevel =
          rule.riskLevel === 'critical' || rule.riskLevel === 'high'
            ? 'high'
            : rule.riskLevel === 'medium'
              ? 'medium'
              : 'low'
        const savedRule = await deps.policies.upsertRule({
          id: rule.id?.trim() || `pol_setup_${randomBytes(3).toString('hex')}`,
          toolPattern: rule.toolPattern.trim(),
          action: rule.action,
          riskLevel: normalizedRisk,
          description: `[${cleanAgentName}] ${rule.description.trim()}`,
          matchCondition: rule.matchArgsSubstring ? 'http_mutating' : 'always',
        })
        policyRuleIds.push(savedRule.id)
      }

      // 3. Synchronize Resource Notification threshold if configured
      if (deps.resourceNotifications) {
        await deps.resourceNotifications.configureService({
          thresholdPct: invariants.notifyAtResourceThresholdPct,
        })
      }

      // 4. Register / Update Agent Workstream in OrchestratorStore
      const projects = await deps.orchestrator.listProjects()
      const targetProject =
        (input.projectId ? projects.find((p) => p.id === input.projectId) : null) ??
        projects.find((p) => p.status === 'active') ??
        projects[0]
      const targetProjectId = targetProject?.id ?? 'proj_mcp_core_v2'
      let registeredWorkstreamId: string | null = null

      if (targetProject) {
        const updatedProj = await deps.orchestrator.upsertWorkstream(targetProject.id, {
          agentId: cleanAgentId,
          agentName: cleanAgentName,
          role: cleanRole,
          goal: cleanGoal,
          status: 'idle',
          priority: 'high',
          skillSlug: input.skillSlug ?? null,
          allowedToolGroups: selectedGroups,
          progressNote: `Configured by the agent setup assistant (${metrics.estimatedToolCount} MCP tools, ${policyRuleIds.length} security rules, ${secretNames.length} env variables).`,
        })
        const ws = updatedProj?.workstreams.find((w) => w.agentId === cleanAgentId)
        registeredWorkstreamId = ws?.id ?? null
      }

      // 5. Persist Profile in AgentSetupAssistantStore
      const existingIdx = state.profiles.findIndex(
        (p) => (input.profileId && p.id === input.profileId) || p.agentId === cleanAgentId,
      )
      const maxTokenBudget = Math.max(2000, Math.min(200_000, input.maxTokenBudget ?? 48_000))
      const maxMemoryBytes = Math.max(64_000, Math.min(10_000_000, input.maxMemoryBytes ?? 512_000))
      const maxSteps = Math.max(1, Math.min(25, input.maxSteps ?? 12))

      const profile: AgentSetupProfile = {
        id:
          existingIdx >= 0
            ? state.profiles[existingIdx]!.id
            : input.profileId?.trim() || `setup_prof_${randomBytes(4).toString('hex')}`,
        agentId: cleanAgentId,
        agentName: cleanAgentName,
        role: cleanRole,
        goal: cleanGoal,
        projectId: targetProjectId,
        providerId: input.providerId?.trim() || 'gemini-default',
        model: input.model?.trim() || 'gemini-2.5-flash',
        skillSlug: input.skillSlug ?? null,
        maxTokenBudget,
        maxMemoryBytes,
        maxSteps,
        mcpProfileId: input.mcpProfileId ?? 'custom',
        selectedToolGroups: [...selectedGroups],
        selectedExtraTools: [...selectedExtras],
        estimatedToolCount: metrics.estimatedToolCount,
        estimatedSchemaTokens: metrics.estimatedSchemaTokens,
        cursorLimitCompliant: metrics.cursorLimitCompliant,
        envVars: sanitizedEnvVarsForStorage.map((e) => ({ ...e })),
        safetyRules: input.safetyRules.map((r) => ({ ...r })),
        safetyInvariants: { ...invariants },
        createdAt: existingIdx >= 0 ? state.profiles[existingIdx]!.createdAt : now,
        updatedAt: now,
        lastAppliedAt: now,
      }

      if (existingIdx >= 0) {
        state.profiles[existingIdx] = profile
      } else {
        state.profiles.unshift(profile)
      }
      await this.persist(state)

      return {
        appliedAt: now,
        profile: {
          ...profile,
          selectedToolGroups: [...profile.selectedToolGroups],
          selectedExtraTools: [...profile.selectedExtraTools],
          envVars: profile.envVars.map((e) => ({ ...e })),
          safetyRules: profile.safetyRules.map((r) => ({ ...r })),
          safetyInvariants: { ...profile.safetyInvariants },
        },
        verification: {
          appliedSecretsCount: secretNames.length,
          secretNames: [...secretNames],
          appliedSafetyRulesCount: policyRuleIds.length,
          policyRuleIds: [...policyRuleIds],
          registeredWorkstreamId,
          projectId: targetProjectId,
          memoryConfigKey,
          estimatedToolCount: metrics.estimatedToolCount,
          estimatedSchemaTokens: metrics.estimatedSchemaTokens,
          cursorLimitCompliant: metrics.cursorLimitCompliant,
        },
        dojoPrefillDraft: {
          title: `[${cleanAgentName}] ${cleanGoal.slice(0, 90)}`,
          prompt: `You act as the configured agent instance "${cleanAgentName}" (${cleanAgentId}, role: ${cleanRole}).\nYour environment configuration was saved under the memory key "${memoryConfigKey}".\nOperational goal: ${cleanGoal}\nFollow the active PolicyStore security rules (${policyRuleIds.length} rules) and the warning threshold of ${invariants.notifyAtResourceThresholdPct}% of the resource budget.`,
          skillSlug: profile.skillSlug,
          allowedToolGroups: [...selectedGroups],
          maxSteps,
          maxTokenBudget,
          sourceBadge: `Asystent Konfiguracji · ${cleanAgentName}`,
        },
      }
    })
  }
}
