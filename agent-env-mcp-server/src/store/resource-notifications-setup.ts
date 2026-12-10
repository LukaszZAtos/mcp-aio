import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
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
      role: 'Audytor Bezpieczeństwa MCP i Redakcji Sekretów',
      taskId: 'ws_security_audit_01',
      taskTitle: 'Głęboki audyt śladów wykonania, reguł PolicyGate i wycieków poświadczeń w potoku RAG',
      taskKind: 'orchestrator_workstream',
      projectId: 'proj_mcp_core_v2',
      projectName: 'Rozwój Rdzenia MCP & Autonomiczne Dojo',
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
        'Agent "Security & Policy Auditor" osiągnął 86.4% budżetu tokenów (69 120 / 80 000 tok.) w zadaniu audytu PolicyGate.',
      recommendedAction:
        'Wstrzymaj zadanie bezpośrednio z powiadomienia lub włącz kompresję sesji (Session Compactor), aby uniknąć twardego odcięcia budżetu.',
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
      role: 'Syntetyzer Indeksu Hybrydowego i Skarbca Wiedzy',
      taskId: 'ws_rag_vault_sync_02',
      taskTitle: 'Indeksowanie wektorowe dokumentacji i weryfikacja łańcucha SHA-256 w Skarbcu Wiedzy',
      taskKind: 'orchestrator_workstream',
      projectId: 'proj_mcp_core_v2',
      projectName: 'Rozwój Rdzenia MCP & Autonomiczne Dojo',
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
        'Agent "RAG & Knowledge Vault Synthesizer" przekroczył próg 80% i osiągnął 91.5% budżetu pamięci roboczej (457.5 KB / 500 KB).',
      recommendedAction:
        'Wstrzymaj zadanie jednym kliknięciem z powiadomienia lub przenieś duże zrzuty do ArtifactSpillStore.',
      triggeredAt: nowIso,
      updatedAt: nowIso,
      pausedAt: null,
      dismissedAt: null,
      pauseConfirmationNote: null,
    },
  ]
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
    const raw = await readTextFile(this.filePath)
    if (!raw) {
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
    const raw = await readTextFile(this.filePath)
    if (!raw) {
      const now = new Date().toISOString()
      return {
        version: 1,
        config: defaultResourceNotificationConfig(),
        notifications: createSeededNotifications(now),
      }
    }
    try {
      const parsed = JSON.parse(raw) as Partial<PersistedResourceNotificationState>
      return {
        version: 1,
        config: {
          ...defaultResourceNotificationConfig(),
          ...(parsed.config ?? {}),
        },
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      }
    } catch {
      const now = new Date().toISOString()
      return {
        version: 1,
        config: defaultResourceNotificationConfig(),
        notifications: createSeededNotifications(now),
      }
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
          role: 'Wykonawca Zadania Dojo',
          taskId: run.id,
          taskTitle: run.title,
          taskKind: 'dojo_run',
          projectId: 'dojo-workspace',
          projectName: 'Autonomiczne Dojo',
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
          message: `Proces Dojo "${run.title}" osiągnął ${tokenPct}% budżetu tokenów (${run.tokensUsed.toLocaleString()} / ${maxTokens.toLocaleString()} tok.).`,
          recommendedAction:
            'Wstrzymaj proces bezpośrednio z powiadomienia lub zwiększ budżet tokenów zadania.',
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
        const perAgentTokenBudget = Math.max(
          8_000,
          Math.round(project.resourceBudget.maxTokenBudget / wsCount),
        )
        const perAgentMemoryBudget = Math.max(
          64_000,
          Math.round(project.resourceBudget.maxMemoryBytes / wsCount),
        )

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
          const memoryBytesUsed = agentMemories.reduce(
            (acc, m) => acc + Buffer.byteLength(m.value ?? '', 'utf8'),
            0,
          )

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
                ? `Agent "${ws.agentName}" osiągnął ${memoryPct}% budżetu pamięci (${Math.round(memoryBytesUsed / 1024)} KB / ${Math.round(perAgentMemoryBudget / 1024)} KB) w projekcie "${project.name}".`
                : `Agent "${ws.agentName}" osiągnął ${tokenPct}% budżetu tokenów (${tokensUsed.toLocaleString()} / ${perAgentTokenBudget.toLocaleString()} tok.) w projekcie "${project.name}".`,
            recommendedAction:
              'Kliknij "Wstrzymaj zadanie", aby natychmiast zapauzować workstream w Globalnym Zarządcy Zasobów.',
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

      const normalizedPressure =
        governorReport.pressureLevel === 'nominal' ? 'normal' : governorReport.pressureLevel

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
            state.notifications.length > 0
              ? Math.max(...state.notifications.map((n) => n.utilizationPct))
              : 0,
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
        projectName: input.projectName?.trim() || 'Rozwój Rdzenia MCP & Autonomiczne Dojo',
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
            ? `Agent "${input.agentName || input.agentId}" osiągnął ${memoryPct}% budżetu pamięci (${Math.round(memUsed / 1024)} KB / ${Math.round(maxMem / 1024)} KB).`
            : `Agent "${input.agentName || input.agentId}" osiągnął ${tokenPct}% budżetu tokenów (${input.tokensUsed.toLocaleString()} / ${maxTokens.toLocaleString()} tok.).`,
        recommendedAction:
          'Wstrzymaj zadanie bezpośrednio z powiadomienia (Pause Task), aby zapobiec przeciążeniu OOM / przekroczeniu budżetu.',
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
          confirmationMessage: `Nie znaleziono powiadomienia zasobowego o ID "${notificationId}".`,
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
                title: `Zadanie wstrzymane z powiadomienia Resource Notification Service (${notif.utilizationPct}% budżetu)`,
                outputExcerpt: `Operator (${actor}) wstrzymał zadanie po przekroczeniu progu ${notif.thresholdPct}% budżetu (${notif.resourceType}).`,
              })
              await deps.runs.transition(run.id, 'cancelled', {
                errorReason: `Wstrzymano przez Resource Notification Service przy ${notif.utilizationPct}% budżetu.`,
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
          projects.find((p) => p.id === notif.projectId) ??
          projects.find((p) => p.status === 'active') ??
          projects[0]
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
                governorNote: `Wstrzymano z powiadomienia toast (${notif.utilizationPct}% budżetu ≥ ${notif.thresholdPct}%) przez ${actor}.`,
                eventAction: 'paused_workstream',
                reason: `Resource Notification Service: wstrzymano zadanie "${notif.taskTitle}" agenta "${notif.agentName}" przy ${notif.utilizationPct}% wykorzystania budżetu.`,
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
              governorNote: `Wstrzymano z powiadomienia toast (${notif.utilizationPct}% budżetu ≥ ${notif.thresholdPct}%) przez ${actor}.`,
              progressNote: `Zadanie wstrzymane przy ${notif.utilizationPct}% budżetu (${notif.resourceType}).`,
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
      const confirmationMessage = `Wstrzymano zadanie "${notif.taskTitle}" agenta "${notif.agentName}" przy wykorzystaniu ${notif.utilizationPct}% budżetu (próg ${notif.thresholdPct}%).`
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
      name: 'Inżynier Kodowania — Brama Progresywna & Sandbox',
      badge: 'Rekomendowany (-98% tokenów schematu)',
      description:
        'Konfiguracja o wysokiej wartości dla agentów programistycznych: progresywna brama narzędzi MCP, ścisła izolacja Sandbox Zero-I/O, ochrona budżetu przy 80% oraz zatwierdzanie poleceń powłoki.',
      recommendedFor: 'Cursor, Claude Code, autonomiczne sesje refaktoryzacji i testów w Dojo',
      defaultAgentId: 'agent-progressive-coder',
      defaultAgentName: 'Progressive Gateway Coder',
      defaultRole: 'Inżynier Oprogramowania & Wykonawca Sandbox',
      defaultGoal: 'Implementacja zmian w kodzie z weryfikacją testów regresyjnych i pełną izolacją ścieżek zapisu',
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
          description: 'Aktywuje progresywne wyszukiwanie narzędzi i redukcję narzutu schematu o ~98%',
          required: true,
        },
        {
          key: 'SANDBOX_ISOLATION_MODE',
          value: 'strict_zero_io',
          isSecret: false,
          category: 'security',
          description: 'Wymusza piaskownicę VM Zero-I/O dla transformacji danych i blokuje nieautoryzowany dostęp sieciowy',
          required: true,
        },
        {
          key: 'CONTEXT_GUARD_MAX_INLINE_CHARS',
          value: '8000',
          isSecret: false,
          category: 'limits',
          description: 'Automatycznie zapisuje wyjścia narzędzi >8 KB do ArtifactSpillStore zamiast zapychać okno kontekstu',
          required: true,
        },
        {
          key: 'RESOURCE_GOVERNOR_ALERT_PCT',
          value: '80',
          isSecret: false,
          category: 'limits',
          description: 'Próg ostrzegawczy powiadomień systemowych toast (80% budżetu tokenów lub pamięci)',
          required: true,
        },
        {
          key: 'AGENT_API_TOKEN_ALIAS',
          value: 'mcp_scoped_coder_token_v1',
          isSecret: true,
          category: 'credentials',
          description: 'Szyfrowany AES-256-GCM identyfikator poświadczeń w SecretStore (nigdy nie trafia do logów w postaci jawnej)',
          required: false,
        },
      ],
      safetyRules: [
        {
          id: 'rule_setup_sandbox_exec_approval',
          toolPattern: 'sandbox_exec',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Wymagaj zatwierdzenia operatora w Bramce Zgód przed uruchomieniem procesów powłoki w sandboxie',
          enabled: true,
        },
        {
          id: 'rule_setup_fs_delete_approval',
          toolPattern: 'fs_delete',
          action: 'require_approval',
          riskLevel: 'critical',
          description: 'Chroni repozytorium przed nieautoryzowanym usunięciem plików przez agenta',
          enabled: true,
        },
        {
          id: 'rule_setup_git_commit_approval',
          toolPattern: 'git_commit',
          action: 'require_approval',
          riskLevel: 'medium',
          description: 'Weryfikuj commity Git przed trwałym zapisem w historii repozytorium',
          enabled: true,
        },
        {
          id: 'rule_setup_http_mutation_approval',
          toolPattern: 'http_request',
          matchArgsSubstring: 'POST',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Wymagaj zgody dla wychodzących żądań mutujących HTTP POST/PUT/DELETE',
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
      name: 'Audytor Bezpieczeństwa Zero-Trust & Governance',
      badge: 'Zero-Trust Security',
      description:
        'Profil skoncentrowany na weryfikacji bezpieczeństwa, analizie śladów, skanowaniu Indirect Prompt Injection i kontroli kontraktów bez uprawnień do destrukcyjnych mutacji.',
      recommendedFor: 'Audyty bezpieczeństwa, analiza podatności, weryfikacja polityk i Skarbca Wiedzy',
      defaultAgentId: 'agent-zero-trust-auditor',
      defaultAgentName: 'Zero-Trust Security Auditor',
      defaultRole: 'Główny Audytor Bezpieczeństwa & Kontraktów MCP',
      defaultGoal: 'Wykrywanie luk bezpieczeństwa, dryfu schematów SHA-256 i prób wstrzyknięcia instrukcji (Prompt Injection)',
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
          description: 'Skanuje wszystkie wejścia zewnętrzne (web_fetch, http_request, rag_search) pod kątem ukrytych dyrektyw',
          required: true,
        },
        {
          key: 'BRIDGE_SHA256_PINNING_MODE',
          value: 'quarantine_on_drift',
          isSecret: false,
          category: 'security',
          description: 'Automatycznie izoluje zewnętrzne serwery MCP w przypadku zmiany skrótu SHA-256 definicji narzędzia',
          required: true,
        },
        {
          key: 'SECRET_REDACTION_MODE',
          value: 'zero_leak_strict',
          isSecret: false,
          category: 'security',
          description: 'Wymusza pełną redakcję sekretów w śladach, logach interakcji i strumieniach SSE',
          required: true,
        },
      ],
      safetyRules: [
        {
          id: 'rule_setup_deny_fs_delete_auditor',
          toolPattern: 'fs_delete',
          action: 'deny',
          riskLevel: 'critical',
          description: 'Całkowita blokada usuwania plików dla profilu audytora bezpieczeństwa',
          enabled: true,
        },
        {
          id: 'rule_setup_sandbox_exec_approval',
          toolPattern: 'sandbox_exec',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Wymagaj jawnej zgody operatora na każde wywołanie powłoki podczas audytu',
          enabled: true,
        },
        {
          id: 'rule_setup_bridge_call_approval',
          toolPattern: 'mcp_bridge_call',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Wymagaj zatwierdzenia przy wywołaniach zewnętrznych serwerów MCP',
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
      name: 'Koordynator Orkiestracji Wieloagentowej',
      badge: 'Multi-Agent Lead',
      description:
        'Profil lidera zespołu agentów zarządzającego dzierżawami zapisu ścieżek (Write Leases), kontraktami współdzielonymi, handoverami i budżetem tokenów projektu.',
      recommendedFor: 'Praca równoległa wielu agentów na wspólnym repozytorium z ochroną przed kolizjami zapisu',
      defaultAgentId: 'agent-orchestrator-lead',
      defaultAgentName: 'Multi-Agent Orchestrator Lead',
      defaultRole: 'Architekt i Koordynator Strumieni Pracy',
      defaultGoal: 'Partycjonowanie ścieżek roboczych, synchronizacja kontraktów API i nadzór nad budżetem zasobów',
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
          description: 'Egzekwuje blokady wyłączności zapisu ścieżek (Write-Path Leases) między równoległymi agentami',
          required: true,
        },
        {
          key: 'AUTO_SCALE_CONCURRENCY',
          value: 'true',
          isSecret: false,
          category: 'limits',
          description: 'Dynamicznie skaluje liczbę równoległych instancji agentów na podstawie wolnej pamięci i budżetu tokenów',
          required: true,
        },
        {
          key: 'KNOWLEDGE_VAULT_AUTO_VERIFY',
          value: 'true',
          isSecret: false,
          category: 'runtime',
          description: 'Weryfikuje integralność kryptograficzną SHA-256 przy każdym zapisie do Skarbca Wiedzy',
          required: true,
        },
      ],
      safetyRules: [
        {
          id: 'rule_setup_fs_delete_approval',
          toolPattern: 'fs_delete',
          action: 'require_approval',
          riskLevel: 'critical',
          description: 'Wymagaj zatwierdzenia operatora przy usuwaniu plików w projektach wieloagentowych',
          enabled: true,
        },
        {
          id: 'rule_setup_db_execute_approval',
          toolPattern: 'db_execute',
          action: 'require_approval',
          riskLevel: 'high',
          description: 'Wymagaj zatwierdzenia przy instrukcjach DDL/DML modyfikujących bazy SQLite',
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

export class AgentSetupAssistantStore {
  private readonly filePath: string
  private readonly lockDir: string

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'agent-setup-profiles.json')
    this.lockDir = join(dirname(this.filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const raw = await readTextFile(this.filePath)
    if (!raw) {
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
    const raw = await readTextFile(this.filePath)
    if (!raw) return { version: 1, profiles: [] }
    try {
      const parsed = JSON.parse(raw) as Partial<PersistedAgentSetupState>
      return {
        version: 1,
        profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
      }
    } catch {
      return { version: 1, profiles: [] }
    }
  }

  private async persist(state: PersistedAgentSetupState): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(state, null, 2)}\n`)
  }

  async getOverview(deps: {
    secrets: SecretStore
    policies: PolicyStore
    orchestrator: OrchestratorStore
  }): Promise<{
    presets: AgentSetupPresetTemplate[]
    profiles: AgentSetupProfile[]
    mcpCatalog: {
      clientProfiles: typeof MCP_CLIENT_PROFILES
      toolGroups: Array<{ group: string; tools: string[]; toolCount: number; estimatedTokens: number }>
      estimatedTokensPerTool: number
      cursorToolLimit: number
    }
    existingSecrets: Array<{ name: string; description: string; updatedAt: string }>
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

      const cleanAgentId = input.agentId
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-')
        .slice(0, 64) || 'agent-custom-instance'
      const cleanAgentName = input.agentName.trim() || cleanAgentId
      const cleanRole = input.role?.trim() || 'Specjalista Wykonawczy MCP'
      const cleanGoal =
        input.goal?.trim() ||
        `Wykonywanie zadań w ramach skonfigurowanego profilu ${cleanAgentName} z zachowaniem reguł bezpieczeństwa.`

      const selectedGroups =
        input.selectedToolGroups.length > 0 ? Array.from(new Set(input.selectedToolGroups)) : ['environment', 'memory', 'skills', 'files']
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
          progressNote: `Skonfigurowano przez Asystenta Konfiguracji Agenta (${metrics.estimatedToolCount} narz. MCP, ${policyRuleIds.length} reguł bezpieczeństwa, ${secretNames.length} zmiennych env).`,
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
          prompt: `Działasz jako skonfigurowana instancja agenta "${cleanAgentName}" (${cleanAgentId}, rola: ${cleanRole}).\nTwoja konfiguracja środowiskowa została zapisana pod kluczem pamięci "${memoryConfigKey}".\nCel operacyjny: ${cleanGoal}\nPrzestrzegaj aktywnych reguł bezpieczeństwa PolicyStore (${policyRuleIds.length} reguł) oraz progu ostrzegawczego ${invariants.notifyAtResourceThresholdPct}% budżetu zasobów.`,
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
