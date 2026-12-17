import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'

import { runInferenceChatTurn } from '../../agent-env-mcp-server/src/ai/router.js'
import { readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { matchProfessionalWorkflows } from '../../agent-env-mcp-server/src/lib/professional-workflows.js'
import { redactText } from '../../agent-env-mcp-server/src/lib/redact.js'
import { buildMcpServerInstance, type UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { computeInferenceCostUsd } from '../../agent-env-mcp-server/src/store/cost-attribution-vault.js'
import type { Scope, TokenPublicRecord } from '../../agent-env-mcp-server/src/store/tokens.js'
import type { AgentHubMcpBridge } from '../../agent-env-mcp-server/src/tools/agent-hub.js'
import { MCP_CLIENT_PROFILES, type McpProfileId } from '../../agent-env-mcp-server/src/tools/env.js'
import { recommendMinimalMcpToolPlan } from '../../agent-env-mcp-server/src/tools/verification.js'
import type { ServerEventHub } from './ai-engine.js'

export type ManagedAgentStatus = 'idle' | 'running' | 'swarm' | 'paused' | 'error'
export type SwarmTopology =
  | 'supervisor-workers'
  | 'roundtable-consensus'
  | 'pipeline-handoff'
  | 'parallel-specialists'

export interface ManagedAgentRecord {
  id: string
  slug: string
  name: string
  role: string
  specialization: string
  systemPrompt: string
  mcpProfile: McpProfileId
  allowedGroups: string[]
  providerId: string | null
  model: string
  monthlyBudgetUsd: number
  status: ManagedAgentStatus
  currentAction: string
  sessionId: string
  tokenIds: string[]
  tags: string[]
  createdAt: string
  updatedAt: string
  lastActiveAt: string | null
}

export interface AgentCommandStep {
  label: string
  status: 'done' | 'running' | 'failed'
  detail: string
  timestamp: string
}

export interface ManagedAgentCommandRecord {
  commandId: string
  agentId: string
  agentName: string
  command: string
  mode: 'auto' | 'mcp_pipeline' | 'ai_run'
  status: 'running' | 'completed' | 'failed'
  executionEngine: 'live_inference' | 'mcp_workflow_planner'
  recommendedProfile: string
  recommendedTools: string[]
  matchedWorkflowId: string | null
  steps: AgentCommandStep[]
  output: string
  promptTokens: number
  completionTokens: number
  costUsd: number
  durationMs: number
  createdAt: string
  completedAt: string | null
}

export interface SwarmExecutedToolRecord {
  tool: string
  ok: boolean
  durationMs: number
  outputPreview: string
  scopedProfile: string
}

export interface SwarmTurnRecord {
  turnId: string
  round: number
  agentId: string
  agentName: string
  agentRole: string
  actionKind:
    | 'plan'
    | 'analysis'
    | 'handoff'
    | 'verification'
    | 'synthesis'
    | 'operator_directive'
    | 'circuit_breaker'
  content: string
  recommendedTools: string[]
  executedTools?: SwarmExecutedToolRecord[]
  executionMode?: 'parallel' | 'sequential'
  tokensUsed: number
  costUsd: number
  timestamp: string
}

export interface AgentSwarmRecord {
  swarmId: string
  name: string
  objective: string
  topology: SwarmTopology
  memberAgentIds: string[]
  coordinatorAgentId: string
  sharedBudgetUsd: number
  status: 'ready' | 'running' | 'completed' | 'paused' | 'halted_budget'
  totalRuns: number
  totalTokensUsed: number
  totalCostUsd: number
  lastMissionPrompt: string | null
  lastRunAt: string | null
  blackboardSummary: string | null
  circuitBreakerTripped?: boolean
  circuitBreakerReason?: string | null
  lastExecutionMode?: 'parallel' | 'sequential'
  turns: SwarmTurnRecord[]
  createdAt: string
  updatedAt: string
}

export type ExternalPresenceStatus = 'online' | 'busy' | 'idle' | 'offline'

export interface AgentPresenceTelemetry {
  status: ExternalPresenceStatus
  lastHeartbeatAt: string | null
  lastToolCalled: string | null
  clientName: string | null
  activeRequests: number
  externalCallsCount: number
}

export interface AgentActivityItem {
  id: string
  agentId: string
  agentName: string
  kind: 'command' | 'mcp_tool' | 'swarm_turn' | 'token_event' | 'heartbeat'
  title: string
  detail: string
  status: 'ok' | 'running' | 'error'
  durationMs: number | null
  costUsd: number | null
  timestamp: string
}

export interface ManagedAgentEnrichedView extends ManagedAgentRecord {
  tokens: TokenPublicRecord[]
  presence: AgentPresenceTelemetry
  stats: {
    activeTokensCount: number
    totalTokenUses: number
    totalCommands: number
    totalToolCalls: number
    successRatePct: number
    avgLatencyMs: number
    totalTokensUsed: number
    totalCostUsd: number
    budgetUsedPct: number
    swarmMemberships: number
  }
  recentCommands: ManagedAgentCommandRecord[]
  recentActivity: AgentActivityItem[]
}

interface AgentFleetPersistedState {
  version: 1
  agents: ManagedAgentRecord[]
  commands: ManagedAgentCommandRecord[]
  swarms: AgentSwarmRecord[]
}

function slugifyAgent(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || `agent-${randomUUID().slice(0, 6)}`
  )
}

export class AgentFleetRegistryStore {
  private readonly filePath: string
  private loaded = false
  private state: AgentFleetPersistedState = {
    version: 1,
    agents: [],
    commands: [],
    swarms: [],
  }
  private readonly presenceByAgentId = new Map<
    string,
    {
      lastHeartbeatAt: string | null
      lastToolCalled: string | null
      clientName: string | null
      activeRequests: number
      externalCallsCount: number
    }
  >()

  constructor(
    private readonly stores: UnifiedStores,
    private readonly hub: ServerEventHub,
  ) {
    this.filePath = join(stores.config.home, 'agent-fleet-registry.json')
  }

  private emitStream(eventKind: string, payload: Record<string, unknown>): void {
    this.hub.publish('agent_hub_stream', {
      eventKind,
      ...payload,
      emittedAt: new Date().toISOString(),
    })
  }

  private computePresence(agent: ManagedAgentRecord): AgentPresenceTelemetry {
    const raw = this.presenceByAgentId.get(agent.id)
    const lastHeartbeatAt = raw?.lastHeartbeatAt ?? agent.lastActiveAt ?? null
    const activeRequests = raw?.activeRequests ?? 0
    let status: ExternalPresenceStatus = 'offline'
    if (activeRequests > 0 || agent.status === 'running' || agent.status === 'swarm') {
      status = 'busy'
    } else if (lastHeartbeatAt) {
      const ageMs = Date.now() - Date.parse(lastHeartbeatAt)
      if (Number.isFinite(ageMs) && ageMs <= 5 * 60_000) {
        status = 'online'
      } else if (Number.isFinite(ageMs) && ageMs <= 30 * 60_000) {
        status = 'idle'
      }
    }
    return {
      status,
      lastHeartbeatAt,
      lastToolCalled: raw?.lastToolCalled ?? null,
      clientName: raw?.clientName ?? null,
      activeRequests,
      externalCallsCount: raw?.externalCallsCount ?? 0,
    }
  }

  private findAgentByExternalSignals(input: {
    tokenId?: string | null
    sessionId?: string | null
    agentLabel?: string | null
  }): ManagedAgentRecord | null {
    if (input.tokenId) {
      const byTok = this.state.agents.find((a) => a.tokenIds.includes(input.tokenId!))
      if (byTok) return byTok
    }
    if (input.sessionId) {
      const bySess = this.state.agents.find((a) => a.sessionId === input.sessionId)
      if (bySess) return bySess
    }
    if (input.agentLabel) {
      const lower = input.agentLabel.trim().toLowerCase()
      const byLabel = this.state.agents.find(
        (a) => a.slug.toLowerCase() === lower || a.name.toLowerCase() === lower || a.id === input.agentLabel,
      )
      if (byLabel) return byLabel
    }
    return null
  }

  async recordExternalHeartbeatStart(input: {
    tokenId?: string | null
    sessionId?: string | null
    agentLabel?: string | null
    toolName?: string | null
    clientName?: string | null
  }): Promise<string | null> {
    await this.ensureLoaded()
    const agent = this.findAgentByExternalSignals(input)
    if (!agent) return null
    const now = new Date().toISOString()
    const existing = this.presenceByAgentId.get(agent.id) ?? {
      lastHeartbeatAt: null,
      lastToolCalled: null,
      clientName: null,
      activeRequests: 0,
      externalCallsCount: 0,
    }
    existing.activeRequests += 1
    existing.lastHeartbeatAt = now
    if (input.toolName) existing.lastToolCalled = input.toolName.slice(0, 80)
    if (input.clientName) existing.clientName = input.clientName.slice(0, 80)
    this.presenceByAgentId.set(agent.id, existing)

    agent.lastActiveAt = now
    if (input.toolName) {
      agent.currentAction = `Zewnętrzne MCP: wykonuje ${input.toolName}`
    }
    this.emitStream('external_heartbeat', {
      agentId: agent.id,
      agentName: agent.name,
      presenceStatus: 'busy',
      toolName: input.toolName ?? null,
      clientName: existing.clientName,
    })
    return agent.id
  }

  async recordExternalHeartbeatEnd(input: {
    agentId: string | null
    toolName?: string | null
    ok: boolean
    durationMs: number
  }): Promise<void> {
    if (!input.agentId) return
    await this.ensureLoaded()
    const agent = this.state.agents.find((a) => a.id === input.agentId)
    if (!agent) return
    const now = new Date().toISOString()
    const existing = this.presenceByAgentId.get(agent.id)
    if (existing) {
      existing.activeRequests = Math.max(0, existing.activeRequests - 1)
      existing.externalCallsCount += 1
      existing.lastHeartbeatAt = now
      if (input.toolName) existing.lastToolCalled = input.toolName.slice(0, 80)
    }
    agent.lastActiveAt = now
    if (input.toolName) {
      agent.currentAction = input.ok
        ? `Zewnętrzne MCP: ukończono ${input.toolName} (${input.durationMs} ms)`
        : `Zewnętrzne MCP: błąd w ${input.toolName}`
    }
    const presence = this.computePresence(agent)
    this.emitStream('external_heartbeat', {
      agentId: agent.id,
      agentName: agent.name,
      presenceStatus: presence.status,
      toolName: input.toolName ?? null,
      ok: input.ok,
      durationMs: input.durationMs,
    })
    this.hub.publish('agent_hub_updated', {
      action: 'external_heartbeat',
      agentId: agent.id,
      presenceStatus: presence.status,
    })
  }

  private buildDefaultAgents(): ManagedAgentRecord[] {
    const now = new Date().toISOString()
    return [
      {
        id: 'agent_architect',
        slug: 'architekt-systemu',
        name: 'Architekt Systemu',
        role: 'Lead Architect & Backend Engineer',
        specialization: 'Architektura API, TypeScript, refaktoryzacja i przegląd kodu',
        systemPrompt:
          'Projektujesz bezpieczne, modułowe rozwiązania TypeScript/Node.js, dbając o czyste kontrakty API i testy integracyjne.',
        mcpProfile: 'coding',
        allowedGroups: ['workspace', 'git', 'processes', 'verification', 'workflows'],
        providerId: null,
        model: 'gemini-2.5-pro',
        monthlyBudgetUsd: 25,
        status: 'idle',
        currentAction: 'Gotowy do przydzielenia zadania architektonicznego',
        sessionId: 'agent_sess_architect',
        tokenIds: [],
        tags: ['architecture', 'backend', 'typescript'],
        createdAt: now,
        updatedAt: now,
        lastActiveAt: null,
      },
      {
        id: 'agent_qa_verifier',
        slug: 'inzynier-qa',
        name: 'Inżynier QA & Testów',
        role: 'QA Automation & Verification Lead',
        specialization: 'Testy E2E Chromium, Visual Diff, bramki jakości i weryfikacja regresji',
        systemPrompt:
          'Weryfikujesz jakość dostarczonej pracy za pomocą narzędzi verify_work_gate, testów przeglądarkowych CDP i audytów dostępności WCAG.',
        mcpProfile: 'research',
        allowedGroups: ['browser', 'verification', 'workflows', 'telemetry'],
        providerId: null,
        model: 'gemini-2.5-flash',
        monthlyBudgetUsd: 15,
        status: 'idle',
        currentAction: 'Oczekuje na zlecenie audytu lub weryfikacji pracy',
        sessionId: 'agent_sess_qa',
        tokenIds: [],
        tags: ['qa', 'browser', 'testing'],
        createdAt: now,
        updatedAt: now,
        lastActiveAt: null,
      },
      {
        id: 'agent_sec_auditor',
        slug: 'audytor-bezpieczenstwa',
        name: 'Audytor Bezpieczeństwa',
        role: 'AppSec & Compliance Auditor',
        specialization: 'Audyt sekretów repozytorium, OWASP Top 10, izolacja MCP i zasady najmniejszych uprawnień',
        systemPrompt:
          'Przeprowadzasz przeglądy bezpieczeństwa, wykrywasz potencjalne wycieki poświadczeń i weryfikujesz polityki dostępu.',
        mcpProfile: 'ops',
        allowedGroups: ['verification', 'git', 'workspace', 'policies'],
        providerId: null,
        model: 'gemini-2.5-pro',
        monthlyBudgetUsd: 20,
        status: 'idle',
        currentAction: 'Monitoruje higienę bezpieczeństwa i polityki MCP',
        sessionId: 'agent_sess_security',
        tokenIds: [],
        tags: ['security', 'owasp', 'compliance'],
        createdAt: now,
        updatedAt: now,
        lastActiveAt: null,
      },
      {
        id: 'agent_ops_researcher',
        slug: 'analityk-operacyjny',
        name: 'Analityk & Researcher',
        role: 'Research & Workflow Strategist',
        specialization: 'Dobór workflowów dziedzinowych, analiza telemetrii, optymalizacja kosztów i wiedzy',
        systemPrompt:
          'Dobierasz optymalne workflowy i minimalne zestawy narzędzi MCP, analizujesz koszty i dokumentujesz wnioski w bazie wiedzy.',
        mcpProfile: 'gateway',
        allowedGroups: ['gateway', 'workflows', 'memory', 'rag', 'web'],
        providerId: null,
        model: 'gemini-2.5-flash',
        monthlyBudgetUsd: 12,
        status: 'idle',
        currentAction: 'Gotowy do analizy zadań i orkiestracji workflowów',
        sessionId: 'agent_sess_researcher',
        tokenIds: [],
        tags: ['research', 'workflows', 'finops'],
        createdAt: now,
        updatedAt: now,
        lastActiveAt: null,
      },
    ]
  }

  private buildDefaultSwarms(): AgentSwarmRecord[] {
    const now = new Date().toISOString()
    return [
      {
        swarmId: 'swarm_release_guard',
        name: 'Rój Wdrożeniowy (Release Guard Swarm)',
        objective: 'Wspólna weryfikacja architektury, bezpieczeństwa OWASP i testów regresji przed publikacją.',
        topology: 'supervisor-workers',
        memberAgentIds: ['agent_architect', 'agent_sec_auditor', 'agent_qa_verifier'],
        coordinatorAgentId: 'agent_architect',
        sharedBudgetUsd: 30,
        status: 'ready',
        totalRuns: 0,
        totalTokensUsed: 0,
        totalCostUsd: 0,
        lastMissionPrompt: null,
        lastRunAt: null,
        blackboardSummary: null,
        turns: [],
        createdAt: now,
        updatedAt: now,
      },
    ]
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    try {
      const raw = await readTextFile(this.filePath)
      if (!raw) {
        this.state = {
          version: 1,
          agents: this.buildDefaultAgents(),
          commands: [],
          swarms: this.buildDefaultSwarms(),
        }
        await this.persist()
        return
      }
      const parsed = JSON.parse(raw) as Partial<AgentFleetPersistedState>
      if (parsed && parsed.version === 1) {
        this.state = {
          version: 1,
          agents: Array.isArray(parsed.agents) && parsed.agents.length > 0 ? parsed.agents : this.buildDefaultAgents(),
          commands: Array.isArray(parsed.commands) ? parsed.commands : [],
          swarms: Array.isArray(parsed.swarms) ? parsed.swarms : this.buildDefaultSwarms(),
        }
      }
    } catch {
      this.state = {
        version: 1,
        agents: this.buildDefaultAgents(),
        commands: [],
        swarms: this.buildDefaultSwarms(),
      }
    }
  }

  private async persist(): Promise<void> {
    if (this.state.commands.length > 250) {
      this.state.commands = this.state.commands.slice(0, 250)
    }
    for (const swarm of this.state.swarms) {
      if (swarm.turns.length > 80) {
        swarm.turns = swarm.turns.slice(-80)
      }
    }
    await writeFileAtomic(this.filePath, JSON.stringify(this.state, null, 2))
  }

  async createAgent(input: {
    name: string
    role: string
    specialization?: string
    systemPrompt?: string
    mcpProfile?: McpProfileId
    allowedGroups?: string[]
    providerId?: string | null
    model?: string
    monthlyBudgetUsd?: number
    tags?: string[]
  }): Promise<ManagedAgentRecord> {
    await this.ensureLoaded()
    const cleanName = input.name.trim().slice(0, 64)
    const cleanRole = input.role.trim().slice(0, 100)
    if (cleanName.length < 2) throw new Error('Nazwa agenta musi mieć co najmniej 2 znaki.')
    if (cleanRole.length < 2) throw new Error('Rola agenta musi mieć co najmniej 2 znaki.')

    const id = `agent_${randomUUID().replace(/-/g, '').slice(0, 10)}`
    const slug = slugifyAgent(cleanName)
    const now = new Date().toISOString()

    const record: ManagedAgentRecord = {
      id,
      slug,
      name: cleanName,
      role: cleanRole,
      specialization: input.specialization?.trim().slice(0, 240) || cleanRole,
      systemPrompt: redactText(
        input.systemPrompt?.trim() || `Jesteś agentem ${cleanName} (${cleanRole}). Realizuj zadania precyzyjnie w ramach przyznanych uprawnień MCP.`,
      ).slice(0, 2000),
      mcpProfile: input.mcpProfile ?? 'gateway',
      allowedGroups: Array.isArray(input.allowedGroups) && input.allowedGroups.length > 0
        ? Array.from(new Set(input.allowedGroups.map((g) => g.trim()).filter(Boolean))).slice(0, 20)
        : (MCP_CLIENT_PROFILES.find((p) => p.id === (input.mcpProfile ?? 'gateway'))?.groups ?? ['gateway', 'workflows']),
      providerId: input.providerId?.trim() || null,
      model: input.model?.trim().slice(0, 100) || 'gemini-2.5-flash',
      monthlyBudgetUsd: Math.max(1, Math.min(10_000, Number(input.monthlyBudgetUsd ?? 15))),
      status: 'idle',
      currentAction: 'Nowo utworzony agent — gotowy do pracy',
      sessionId: `agent_sess_${slug.slice(0, 20)}_${id.slice(-6)}`,
      tokenIds: [],
      tags: Array.isArray(input.tags)
        ? Array.from(new Set(input.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))).slice(0, 8)
        : [],
      createdAt: now,
      updatedAt: now,
      lastActiveAt: null,
    }

    this.state.agents.unshift(record)
    await this.persist()
    this.hub.publish('agent_hub_updated', { action: 'agent_created', agentId: record.id, name: record.name })
    return record
  }

  async updateAgent(
    agentId: string,
    patch: {
      name?: string
      role?: string
      specialization?: string
      systemPrompt?: string
      mcpProfile?: McpProfileId
      allowedGroups?: string[]
      providerId?: string | null
      model?: string
      monthlyBudgetUsd?: number
      status?: ManagedAgentStatus
      tags?: string[]
    },
  ): Promise<ManagedAgentRecord | null> {
    await this.ensureLoaded()
    const agent = this.state.agents.find((a) => a.id === agentId)
    if (!agent) return null

    if (typeof patch.name === 'string' && patch.name.trim().length >= 2) {
      agent.name = patch.name.trim().slice(0, 64)
    }
    if (typeof patch.role === 'string' && patch.role.trim().length >= 2) {
      agent.role = patch.role.trim().slice(0, 100)
    }
    if (typeof patch.specialization === 'string') {
      agent.specialization = patch.specialization.trim().slice(0, 240)
    }
    if (typeof patch.systemPrompt === 'string') {
      agent.systemPrompt = redactText(patch.systemPrompt.trim()).slice(0, 2000)
    }
    if (patch.mcpProfile) agent.mcpProfile = patch.mcpProfile
    if (Array.isArray(patch.allowedGroups)) {
      agent.allowedGroups = Array.from(new Set(patch.allowedGroups.map((g) => g.trim()).filter(Boolean))).slice(0, 20)
    }
    if (patch.providerId !== undefined) agent.providerId = patch.providerId?.trim() || null
    if (typeof patch.model === 'string' && patch.model.trim()) agent.model = patch.model.trim().slice(0, 100)
    if (typeof patch.monthlyBudgetUsd === 'number' && Number.isFinite(patch.monthlyBudgetUsd)) {
      agent.monthlyBudgetUsd = Math.max(1, Math.min(10_000, patch.monthlyBudgetUsd))
    }
    if (patch.status) {
      agent.status = patch.status
      if (patch.status === 'paused') agent.currentAction = 'Agent wstrzymany przez operatora'
      if (patch.status === 'idle') agent.currentAction = 'Gotowy do kolejnych poleceń'
    }
    if (Array.isArray(patch.tags)) {
      agent.tags = Array.from(new Set(patch.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))).slice(0, 8)
    }
    agent.updatedAt = new Date().toISOString()
    await this.persist()
    this.hub.publish('agent_hub_updated', { action: 'agent_updated', agentId: agent.id })
    return agent
  }

  async deleteAgent(agentId: string): Promise<{ deleted: boolean; revokedTokens: number }> {
    await this.ensureLoaded()
    const target = this.state.agents.find((a) => a.id === agentId)
    if (!target) return { deleted: false, revokedTokens: 0 }

    let revokedTokens = 0
    for (const tokenId of target.tokenIds) {
      const revoked = await this.stores.tokens.revoke(tokenId)
      if (revoked) revokedTokens += 1
    }

    this.state.agents = this.state.agents.filter((a) => a.id !== agentId)
    for (const swarm of this.state.swarms) {
      swarm.memberAgentIds = swarm.memberAgentIds.filter((id) => id !== agentId)
      if (swarm.coordinatorAgentId === agentId) {
        swarm.coordinatorAgentId = swarm.memberAgentIds[0] ?? ''
      }
    }
    await this.persist()
    this.hub.publish('agent_hub_updated', { action: 'agent_deleted', agentId })
    return { deleted: true, revokedTokens }
  }

  async cloneAgent(agentId: string): Promise<ManagedAgentRecord | null> {
    await this.ensureLoaded()
    const source = this.state.agents.find((a) => a.id === agentId)
    if (!source) return null
    const baseName = source.name.replace(/\s*\(Kopia(?:\s+\d+)?\)$/i, '').trim()
    const copyCount = this.state.agents.filter((a) => a.name.startsWith(`${baseName} (Kopia`)).length
    const nextName = copyCount === 0 ? `${baseName} (Kopia)` : `${baseName} (Kopia ${copyCount + 1})`
    return this.createAgent({
      name: nextName.slice(0, 64),
      role: source.role,
      specialization: source.specialization,
      systemPrompt: source.systemPrompt,
      mcpProfile: source.mcpProfile,
      allowedGroups: [...source.allowedGroups],
      providerId: source.providerId,
      model: source.model,
      monthlyBudgetUsd: source.monthlyBudgetUsd,
      tags: [...source.tags],
    })
  }

  async issueTokenForAgent(
    agentId: string,
    input: {
      label?: string
      scopes?: Scope[]
      mcpProfile?: McpProfileId | null
      mcpAllowedGroups?: string[] | null
      expiresInDays?: number | null
      maxDailyCalls?: number | null
      maxMonthlyCostUsd?: number | null
      origin: string
    },
  ): Promise<{
    agent: ManagedAgentRecord
    record: TokenPublicRecord
    token: string
    mcpEndpointUrl: string
  }> {
    await this.ensureLoaded()
    const agent = this.state.agents.find((a) => a.id === agentId)
    if (!agent) throw new Error(`Nie znaleziono agenta: ${agentId}`)

    const scopes: Scope[] =
      Array.isArray(input.scopes) && input.scopes.length > 0
        ? input.scopes
        : ['mcp:call', 'memory:read', 'memory:write', 'traces:read', 'traces:write', 'skills:read']

    const created = await this.stores.tokens.create({
      label: input.label?.trim().slice(0, 80) || `${agent.name} (${agent.slug})`,
      role: 'agent',
      scopes,
      mcpProfile: input.mcpProfile !== undefined ? input.mcpProfile : agent.mcpProfile,
      mcpAllowedGroups:
        input.mcpAllowedGroups !== undefined
          ? input.mcpAllowedGroups
          : agent.allowedGroups.length > 0
            ? agent.allowedGroups
            : null,
      defaultSessionId: agent.sessionId,
      expiresInDays: input.expiresInDays ?? 90,
      maxDailyCalls: input.maxDailyCalls ?? null,
      maxMonthlyCostUsd: input.maxMonthlyCostUsd ?? null,
    })

    agent.tokenIds.unshift(created.record.id)
    agent.updatedAt = new Date().toISOString()
    await this.persist()
    this.hub.publish('agent_hub_updated', {
      action: 'token_issued',
      agentId: agent.id,
      tokenId: created.record.id,
    })

    const mcpEndpointUrl = `${input.origin.replace(/\/+$/, '')}/mcp?profile=${encodeURIComponent(
      created.record.mcpProfile ?? agent.mcpProfile,
    )}&agent=${encodeURIComponent(agent.slug)}&session=${encodeURIComponent(agent.sessionId)}`

    return {
      agent,
      record: created.record,
      token: created.token,
      mcpEndpointUrl,
    }
  }

  async updateTokenQuotaForAgent(
    agentId: string,
    tokenId: string,
    input: { maxDailyCalls?: number | null; maxMonthlyCostUsd?: number | null },
  ): Promise<TokenPublicRecord | null> {
    await this.ensureLoaded()
    const agent = this.state.agents.find((a) => a.id === agentId)
    if (!agent) return null
    const updated = await this.stores.tokens.updateQuota(tokenId, input)
    if (updated) {
      this.hub.publish('agent_hub_updated', {
        action: 'token_quota_updated',
        agentId,
        tokenId,
        maxDailyCalls: updated.maxDailyCalls,
        maxMonthlyCostUsd: updated.maxMonthlyCostUsd,
      })
    }
    return updated
  }

  async revokeTokenForAgent(agentId: string, tokenId: string): Promise<{ revoked: boolean }> {
    await this.ensureLoaded()
    const agent = this.state.agents.find((a) => a.id === agentId)
    if (!agent) return { revoked: false }
    const res = await this.stores.tokens.revoke(tokenId)
    agent.tokenIds = agent.tokenIds.filter((id) => id !== tokenId)
    agent.updatedAt = new Date().toISOString()
    await this.persist()
    this.hub.publish('agent_hub_updated', { action: 'token_revoked', agentId, tokenId })
    return { revoked: Boolean(res) }
  }

  async rotateTokenForAgent(
    agentId: string,
    tokenId: string,
    origin: string,
  ): Promise<{
    agent: ManagedAgentRecord
    record: TokenPublicRecord
    token: string
    mcpEndpointUrl: string
    revokedTokenId: string
  } | null> {
    await this.ensureLoaded()
    const agent = this.state.agents.find((a) => a.id === agentId)
    if (!agent) return null

    const allTokens = await this.stores.tokens.list()
    const existing = allTokens.find(
      (t) => t.id === tokenId && (agent.tokenIds.includes(t.id) || t.defaultSessionId === agent.sessionId),
    )
    if (!existing) return null

    let expiresInDays: number | null = 90
    if (existing.expiresAt) {
      const remainingDays = Math.ceil((Date.parse(existing.expiresAt) - Date.now()) / 86_400_000)
      expiresInDays = Number.isFinite(remainingDays) ? Math.max(7, Math.min(3650, remainingDays)) : 90
    }

    const issued = await this.issueTokenForAgent(agent.id, {
      label: existing.label,
      scopes: existing.scopes,
      mcpProfile: (existing.mcpProfile as McpProfileId | null) ?? agent.mcpProfile,
      mcpAllowedGroups: existing.mcpAllowedGroups,
      expiresInDays,
      maxDailyCalls: existing.maxDailyCalls,
      maxMonthlyCostUsd: existing.maxMonthlyCostUsd,
      origin,
    })

    await this.stores.tokens.revoke(tokenId)
    agent.tokenIds = agent.tokenIds.filter((id) => id !== tokenId)
    agent.updatedAt = new Date().toISOString()
    await this.persist()
    this.hub.publish('agent_hub_updated', {
      action: 'token_rotated',
      agentId: agent.id,
      oldTokenId: tokenId,
      newTokenId: issued.record.id,
    })

    return {
      ...issued,
      revokedTokenId: tokenId,
    }
  }

  async dispatchCommand(
    agentId: string,
    input: {
      command: string
      mode?: 'auto' | 'mcp_pipeline' | 'ai_run'
    },
  ): Promise<ManagedAgentCommandRecord> {
    await this.ensureLoaded()
    const agent = this.state.agents.find((a) => a.id === agentId)
    if (!agent) throw new Error(`Nie znaleziono agenta: ${agentId}`)
    if (agent.status === 'paused') {
      throw new Error(`Agent "${agent.name}" jest wstrzymany. Wznów go przed wydaniem polecenia.`)
    }

    const cleanCommand = redactText(input.command.trim()).slice(0, 4000)
    if (cleanCommand.length < 3) {
      throw new Error('Polecenie dla agenta musi mieć co najmniej 3 znaki.')
    }

    const started = Date.now()
    const now = new Date().toISOString()
    agent.status = 'running'
    agent.currentAction = `Realizuje polecenie: ${cleanCommand.slice(0, 72)}${cleanCommand.length > 72 ? '…' : ''}`
    agent.lastActiveAt = now
    agent.updatedAt = now
    await this.persist()
    this.hub.publish('agent_hub_updated', {
      action: 'command_started',
      agentId: agent.id,
      commandPreview: cleanCommand.slice(0, 80),
    })
    this.emitStream('command_started', {
      agentId: agent.id,
      agentName: agent.name,
      command: cleanCommand.slice(0, 160),
      progressPct: 10,
    })

    const steps: AgentCommandStep[] = []
    const plan = recommendMinimalMcpToolPlan(cleanCommand, { maxTools: 10 })
    const wfMatches = matchProfessionalWorkflows(cleanCommand, { limit: 2 })
    const topWf = wfMatches[0] ?? null

    steps.push({
      label: 'Planowanie minimalnych uprawnień MCP (Least-Privilege)',
      status: 'done',
      detail: `Profil: ${plan.recommendedProfile} • narzędzia: ${plan.recommendedTools.slice(0, 5).map((t) => t.tool).join(', ')} (oszczędność ~${plan.tokenSavingsPct}% tokenów)`,
      timestamp: new Date().toISOString(),
    })
    this.emitStream('command_step', {
      agentId: agent.id,
      agentName: agent.name,
      stepLabel: steps[steps.length - 1]!.label,
      detail: steps[steps.length - 1]!.detail,
      progressPct: 35,
    })

    if (topWf) {
      steps.push({
        label: `Dopasowano profesjonalny workflow: ${topWf.template.name}`,
        status: 'done',
        detail: `Domena: ${topWf.template.domain} • dopasowanie: ${topWf.score} pkt • ${topWf.template.steps.length} kroków`,
        timestamp: new Date().toISOString(),
      })
      this.emitStream('command_step', {
        agentId: agent.id,
        agentName: agent.name,
        stepLabel: steps[steps.length - 1]!.label,
        detail: steps[steps.length - 1]!.detail,
        progressPct: 55,
      })
    }

    let executionEngine: 'live_inference' | 'mcp_workflow_planner' = 'mcp_workflow_planner'
    let outputText = ''
    let promptTokens = Math.max(45, Math.ceil((cleanCommand.length + agent.systemPrompt.length) / 4))
    let completionTokens = 0

    // Attempt live inference if a provider is configured and mode !== 'mcp_pipeline'
    if (input.mode !== 'mcp_pipeline') {
      try {
        const infList = await this.stores.inference.list()
        const readyProvider =
          (agent.providerId
            ? infList.providers.find((p) => p.id === agent.providerId && p.enabled && p.configured)
            : null) ??
          infList.providers.find((p) => p.id === infList.defaultProviderId && p.enabled && p.configured) ??
          infList.providers.find((p) => p.enabled && p.configured) ??
          null

        if (readyProvider) {
          const resolved = await this.stores.inference.resolveActiveProvider(readyProvider.id)
          const turn = await runInferenceChatTurn({
            provider: resolved.provider,
            apiKey: resolved.apiKey,
            model: agent.model || readyProvider.defaultModel,
            systemInstruction: `${agent.systemPrompt}\nRola: ${agent.role}. Specjalizacja: ${agent.specialization}. Dobrany profil MCP: ${plan.recommendedProfile}.`,
            messages: [{ role: 'user', text: cleanCommand }],
            timeoutMs: 18_000,
          })
          if (turn.text && turn.text.trim()) {
            outputText = redactText(turn.text.trim()).slice(0, 6000)
            completionTokens = Math.max(40, turn.usageTokens || Math.ceil(outputText.length / 4))
            executionEngine = 'live_inference'
            steps.push({
              label: `Wykonano przez model AI (${resolved.provider.name} / ${agent.model})`,
              status: 'done',
              detail: `Zużyto ${completionTokens} tokenów`,
              timestamp: new Date().toISOString(),
            })
          }
        }
      } catch {
        executionEngine = 'mcp_workflow_planner'
      }
    }

    if (!outputText) {
      const [skills, goals, memories] = await Promise.all([
        this.stores.skills.list(),
        this.stores.goals.list(),
        this.stores.memory.list(),
      ])
      outputText = [
        `[${agent.name} • ${agent.role}] Polecenie przyjęte i zaplanowane operacyjnie:`,
        `• Cel: ${cleanCommand}`,
        `• Optymalny zestaw MCP (least-privilege): profil "${plan.recommendedProfile}", grupy [${plan.recommendedGroups.join(', ')}], kluczowe narzędzia: ${plan.recommendedTools.slice(0, 6).map((t) => t.tool).join(', ')}.`,
        topWf
          ? `• Rekomendowany workflow dziedzinowy: "${topWf.template.name}" (${topWf.template.domain}) — kroki: ${topWf.template.steps.map((s) => s.title).join(' → ')}.`
          : '• Brak dedykowanego szablonu domenowego — zastosowano standardowy protokół weryfikacji pracy.',
        `• Kontekst środowiska MCP-AIO: ${skills.length} umiejętności, ${goals.length} celów, ${memories.length} wpisów pamięci.`,
        '• Status: gotowe do dalszego wykonania narzędziowego lub eskalacji do roju agentów.',
      ].join('\n')
      completionTokens = Math.max(60, Math.ceil(outputText.length / 4))
      steps.push({
        label: 'Wygenerowano deterministyczny plan operacyjny MCP',
        status: 'done',
        detail: `Połączono kontekst ${skills.length} skilli i ${goals.length} celów`,
        timestamp: new Date().toISOString(),
      })
    }

    const durationMs = Math.max(1, Date.now() - started)
    const rawCmdCost = computeInferenceCostUsd({
      model: agent.model,
      promptTokens,
      completionTokens,
      toolResultTokens: 0,
    })
    const costUsd = rawCmdCost > 0 ? rawCmdCost : Number((((promptTokens + completionTokens) / 1_000_000) * 0.4).toFixed(6))

    // Record real attribution in AgentCostAttributionStore + TraceStore
    await this.stores.costAttribution.recordAttribution({
      agentId: agent.slug,
      agentName: agent.name,
      projectId: 'agent-command-hub',
      projectName: 'Agent Command & Swarm Hub',
      workflowId: topWf?.template.id ?? 'direct_command',
      workflowName: `Polecenie: ${cleanCommand.slice(0, 60)}`,
      workflowKind: 'mcp_tool_session',
      model: agent.model,
      promptTokens,
      completionTokens,
      verifiedOutcome: true,
      note: executionEngine,
    })

    this.stores.traces.record({
      ts: new Date().toISOString(),
      sessionId: agent.sessionId,
      agent: agent.slug,
      kind: 'tool',
      tool: 'agent_command_dispatch',
      status: 'ok',
      durationMs,
      args: cleanCommand.slice(0, 120),
      outputChars: outputText.length,
      tokens: promptTokens + completionTokens,
    })

    const cmdRecord: ManagedAgentCommandRecord = {
      commandId: `cmd_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      agentId: agent.id,
      agentName: agent.name,
      command: cleanCommand,
      mode: input.mode ?? 'auto',
      status: 'completed',
      executionEngine,
      recommendedProfile: plan.recommendedProfile,
      recommendedTools: plan.recommendedTools.slice(0, 6).map((t) => t.tool),
      matchedWorkflowId: topWf?.template.id ?? null,
      steps,
      output: outputText,
      promptTokens,
      completionTokens,
      costUsd,
      durationMs,
      createdAt: now,
      completedAt: new Date().toISOString(),
    }

    this.state.commands.unshift(cmdRecord)
    agent.status = 'idle'
    agent.currentAction = `Ukończono: ${cleanCommand.slice(0, 64)}${cleanCommand.length > 64 ? '…' : ''}`
    agent.lastActiveAt = cmdRecord.completedAt
    agent.updatedAt = cmdRecord.completedAt!
    await this.persist()
    this.hub.publish('agent_hub_updated', {
      action: 'command_completed',
      agentId: agent.id,
      commandId: cmdRecord.commandId,
    })
    this.emitStream('command_completed', {
      agentId: agent.id,
      agentName: agent.name,
      commandId: cmdRecord.commandId,
      executionEngine,
      costUsd,
      durationMs,
      outputPreview: outputText.slice(0, 400),
      progressPct: 100,
    })

    return cmdRecord
  }

  async broadcastCommand(input: {
    agentIds?: string[]
    command: string
    mode?: 'auto' | 'mcp_pipeline' | 'ai_run'
  }): Promise<{
    broadcastId: string
    dispatchedCount: number
    skippedPausedCount: number
    totalCostUsd: number
    results: Array<{
      agentId: string
      agentName: string
      ok: boolean
      command?: ManagedAgentCommandRecord
      error?: string
    }>
  }> {
    await this.ensureLoaded()
    const cleanCommand = redactText(input.command.trim()).slice(0, 4000)
    if (cleanCommand.length < 3) {
      throw new Error('Polecenie grupowe musi mieć co najmniej 3 znaki.')
    }

    const requested =
      Array.isArray(input.agentIds) && input.agentIds.length > 0
        ? this.state.agents.filter((a) => input.agentIds!.includes(a.id))
        : this.state.agents.filter((a) => a.status !== 'paused')

    const activeTargets = requested.filter((a) => a.status !== 'paused').slice(0, 12)
    const skippedPausedCount = requested.filter((a) => a.status === 'paused').length
    if (activeTargets.length === 0) {
      throw new Error('Brak aktywnych (niewstrzymanych) agentów do wykonania polecenia grupowego.')
    }

    const broadcastId = `bcast_${randomUUID().replace(/-/g, '').slice(0, 10)}`
    this.emitStream('broadcast_started', {
      broadcastId,
      targetCount: activeTargets.length,
      command: cleanCommand.slice(0, 140),
      progressPct: 12,
    })

    const settled = await Promise.allSettled(
      activeTargets.map((target) =>
        this.dispatchCommand(target.id, { command: cleanCommand, mode: input.mode ?? 'auto' }),
      ),
    )

    const results = settled.map((item, idx) => {
      const target = activeTargets[idx]!
      if (item.status === 'fulfilled') {
        return {
          agentId: target.id,
          agentName: target.name,
          ok: true,
          command: item.value,
        }
      }
      return {
        agentId: target.id,
        agentName: target.name,
        ok: false,
        error: item.reason instanceof Error ? item.reason.message : String(item.reason),
      }
    })

    const totalCostUsd = Number(
      results.reduce((sum, r) => sum + (r.command?.costUsd ?? 0), 0).toFixed(6),
    )
    const okCount = results.filter((r) => r.ok).length

    this.emitStream('broadcast_completed', {
      broadcastId,
      targetCount: activeTargets.length,
      okCount,
      totalCostUsd,
      progressPct: 100,
    })

    return {
      broadcastId,
      dispatchedCount: activeTargets.length,
      skippedPausedCount,
      totalCostUsd,
      results,
    }
  }

  async createSwarm(input: {
    name: string
    objective: string
    topology: SwarmTopology
    memberAgentIds: string[]
    coordinatorAgentId?: string
    sharedBudgetUsd?: number
  }): Promise<AgentSwarmRecord> {
    await this.ensureLoaded()
    const cleanName = input.name.trim().slice(0, 80)
    const cleanObj = redactText(input.objective.trim()).slice(0, 600)
    if (cleanName.length < 2) throw new Error('Nazwa roju musi mieć co najmniej 2 znaki.')
    if (cleanObj.length < 4) throw new Error('Cel roju musi mieć co najmniej 4 znaki.')

    const validMembers = Array.from(new Set(input.memberAgentIds)).filter((id) =>
      this.state.agents.some((a) => a.id === id),
    )
    if (validMembers.length < 2) {
      throw new Error('Rój / grupa współpracy wymaga co najmniej 2 zarejestrowanych agentów.')
    }

    const coordinatorAgentId =
      input.coordinatorAgentId && validMembers.includes(input.coordinatorAgentId)
        ? input.coordinatorAgentId
        : validMembers[0]!

    const now = new Date().toISOString()
    const swarm: AgentSwarmRecord = {
      swarmId: `swarm_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      name: cleanName,
      objective: cleanObj,
      topology: input.topology,
      memberAgentIds: validMembers,
      coordinatorAgentId,
      sharedBudgetUsd: Math.max(1, Math.min(20_000, Number(input.sharedBudgetUsd ?? 25))),
      status: 'ready',
      totalRuns: 0,
      totalTokensUsed: 0,
      totalCostUsd: 0,
      lastMissionPrompt: null,
      lastRunAt: null,
      blackboardSummary: null,
      turns: [],
      createdAt: now,
      updatedAt: now,
    }

    this.state.swarms.unshift(swarm)
    await this.persist()
    this.hub.publish('agent_hub_updated', { action: 'swarm_created', swarmId: swarm.swarmId })
    return swarm
  }

  async updateSwarm(
    swarmId: string,
    patch: {
      name?: string
      objective?: string
      topology?: SwarmTopology
      memberAgentIds?: string[]
      coordinatorAgentId?: string
      sharedBudgetUsd?: number
      resetCircuitBreaker?: boolean
    },
  ): Promise<AgentSwarmRecord | null> {
    await this.ensureLoaded()
    const swarm = this.state.swarms.find((s) => s.swarmId === swarmId)
    if (!swarm) return null

    if (typeof patch.name === 'string' && patch.name.trim().length >= 2) {
      swarm.name = patch.name.trim().slice(0, 80)
    }
    if (typeof patch.objective === 'string' && patch.objective.trim().length >= 4) {
      swarm.objective = redactText(patch.objective.trim()).slice(0, 600)
    }
    if (patch.topology) {
      swarm.topology = patch.topology
    }
    if (Array.isArray(patch.memberAgentIds)) {
      const validMembers = Array.from(new Set(patch.memberAgentIds)).filter((id) =>
        this.state.agents.some((a) => a.id === id),
      )
      if (validMembers.length < 2) {
        throw new Error('Rój wymaga co najmniej 2 zarejestrowanych agentów.')
      }
      swarm.memberAgentIds = validMembers
      if (!validMembers.includes(swarm.coordinatorAgentId)) {
        swarm.coordinatorAgentId = validMembers[0]!
      }
    }
    if (patch.coordinatorAgentId && swarm.memberAgentIds.includes(patch.coordinatorAgentId)) {
      swarm.coordinatorAgentId = patch.coordinatorAgentId
    }
    if (typeof patch.sharedBudgetUsd === 'number' && Number.isFinite(patch.sharedBudgetUsd)) {
      swarm.sharedBudgetUsd = Math.max(1, Math.min(20_000, patch.sharedBudgetUsd))
    }
    if (patch.resetCircuitBreaker) {
      swarm.circuitBreakerTripped = false
      swarm.circuitBreakerReason = null
      if (swarm.status === 'halted_budget') {
        swarm.status = 'ready'
      }
    }

    swarm.updatedAt = new Date().toISOString()
    await this.persist()
    this.hub.publish('agent_hub_updated', { action: 'swarm_updated', swarmId: swarm.swarmId })
    return swarm
  }

  async deleteSwarm(swarmId: string): Promise<boolean> {
    await this.ensureLoaded()
    const before = this.state.swarms.length
    this.state.swarms = this.state.swarms.filter((s) => s.swarmId !== swarmId)
    if (this.state.swarms.length === before) return false
    await this.persist()
    this.hub.publish('agent_hub_updated', { action: 'swarm_deleted', swarmId })
    return true
  }

  private async executeScopedMemberMcpTool(
    member: ManagedAgentRecord,
    missionPrompt: string,
  ): Promise<SwarmExecutedToolRecord[]> {
    const profileDef = MCP_CLIENT_PROFILES.find((p) => p.id === member.mcpProfile)
    const allowedGroups = Array.from(
      new Set([...(profileDef?.groups ?? ['environment', 'memory']), ...member.allowedGroups]),
    )
    const allowedExtraTools = profileDef?.extraTools ?? []

    const built = buildMcpServerInstance(this.stores, {
      agent: member.slug,
      sessionId: member.sessionId,
      allowedGroups,
      allowedExtraTools,
      enforcePolicyGates: true,
    })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: `swarm-${member.slug}`, version: '1.0.0' })
    const results: SwarmExecutedToolRecord[] = []

    try {
      await Promise.all([built.server.connect(serverTransport), client.connect(clientTransport)])
      const listed = await client.listTools()
      const available = new Set((listed.tools ?? []).map((t) => t.name))

      // Select a safe, read-only, profile-scoped tool matching this member's actual permitted set
      const candidatePlan: Array<{ tool: string; args: Record<string, unknown> }> = [
        { tool: 'workflow_match_task', args: { task: `${missionPrompt} ${member.specialization}`.slice(0, 300), limit: 2 } },
        { tool: 'tool_recommend_plan', args: { task: `${missionPrompt} ${member.specialization}`.slice(0, 300), maxTools: 5 } },
        { tool: 'env_overview', args: {} },
        { tool: 'memory_list', args: {} },
        { tool: 'tool_search', args: { query: member.specialization.slice(0, 80), limit: 4 } },
      ]

      const chosen = candidatePlan.find((c) => available.has(c.tool))
      if (chosen) {
        const t0 = Date.now()
        try {
          const callRes = await client.callTool({ name: chosen.tool, arguments: chosen.args })
          const rawText = ((callRes.content as Array<{ type: string; text?: string }>) ?? [])
            .filter((c) => c.type === 'text' && typeof c.text === 'string')
            .map((c) => c.text!)
            .join('\n')
          const safePreview = redactText(rawText).replace(/\s+/g, ' ').trim().slice(0, 220)
          results.push({
            tool: chosen.tool,
            ok: !callRes.isError,
            durationMs: Math.max(1, Date.now() - t0),
            outputPreview: safePreview || 'Wykonano pomyślnie.',
            scopedProfile: member.mcpProfile,
          })
        } catch (err) {
          results.push({
            tool: chosen.tool,
            ok: false,
            durationMs: Math.max(1, Date.now() - t0),
            outputPreview: redactText(err instanceof Error ? err.message : String(err)).slice(0, 180),
            scopedProfile: member.mcpProfile,
          })
        }
      }
    } finally {
      await client.close().catch(() => {})
      await built.server.close().catch(() => {})
    }

    return results
  }

  async launchSwarmMission(
    swarmId: string,
    input: { missionPrompt: string; maxMissionBudgetUsd?: number | null },
  ): Promise<AgentSwarmRecord> {
    await this.ensureLoaded()
    const swarm = this.state.swarms.find((s) => s.swarmId === swarmId)
    if (!swarm) throw new Error(`Nie znaleziono roju: ${swarmId}`)

    const cleanMission = redactText(input.missionPrompt.trim()).slice(0, 3000)
    if (cleanMission.length < 4) throw new Error('Opis misji roju musi mieć co najmniej 4 znaki.')

    const members = swarm.memberAgentIds
      .map((id) => this.state.agents.find((a) => a.id === id))
      .filter((a): a is ManagedAgentRecord => Boolean(a))
    if (members.length < 2) {
      throw new Error('Rój musi mieć co najmniej 2 aktywnych członków.')
    }

    const roundNum = swarm.totalRuns + 1
    const isParallelTopology = swarm.topology !== 'pipeline-handoff'
    const executionMode: 'parallel' | 'sequential' = isParallelTopology ? 'parallel' : 'sequential'
    const explicitCap =
      input.maxMissionBudgetUsd !== undefined &&
      input.maxMissionBudgetUsd !== null &&
      Number.isFinite(Number(input.maxMissionBudgetUsd)) &&
      Number(input.maxMissionBudgetUsd) > 0
        ? Number(input.maxMissionBudgetUsd)
        : null
    const remainingSharedBudget = Math.max(0, Number((swarm.sharedBudgetUsd - swarm.totalCostUsd).toFixed(6)))
    const effectiveBudgetCapUsd =
      explicitCap !== null ? Math.min(explicitCap, remainingSharedBudget) : remainingSharedBudget

    swarm.status = 'running'
    swarm.lastMissionPrompt = cleanMission
    swarm.circuitBreakerTripped = false
    swarm.circuitBreakerReason = null
    swarm.lastExecutionMode = executionMode
    swarm.updatedAt = new Date().toISOString()

    this.emitStream('swarm_started', {
      swarmId: swarm.swarmId,
      swarmName: swarm.name,
      topology: swarm.topology,
      executionMode,
      round: roundNum,
      memberCount: members.length,
      effectiveBudgetCapUsd,
      progressPct: 5,
    })

    // Order coordinator first in supervisor-workers or pipeline-handoff
    const orderedMembers = [
      ...members.filter((m) => m.id === swarm.coordinatorAgentId),
      ...members.filter((m) => m.id !== swarm.coordinatorAgentId),
    ]

    const roundTurns: SwarmTurnRecord[] = []
    let runTokens = 0
    let runCost = 0
    let circuitBreakerTripped = false
    let circuitBreakerReason: string | null = null
    let completedMembers = 0

    const runMemberTurn = async (
      member: ManagedAgentRecord,
      idx: number,
      priorHandoffContext: string,
    ): Promise<SwarmTurnRecord> => {
      const isCoord = member.id === swarm.coordinatorAgentId
      member.status = 'swarm'
      member.currentAction = `Rój "${swarm.name}" (runda ${roundNum}, ${executionMode}): ${isCoord ? 'koordynacja i podział zadań' : 'realizacja narzędzi MCP'}`
      member.lastActiveAt = new Date().toISOString()

      this.emitStream('swarm_member_started', {
        swarmId: swarm.swarmId,
        swarmName: swarm.name,
        agentId: member.id,
        agentName: member.name,
        mcpProfile: member.mcpProfile,
        executionMode,
      })

      const memberQuery = `${cleanMission} (${member.specialization})${priorHandoffContext ? ` | kontekst: ${priorHandoffContext.slice(0, 180)}` : ''}`
      const toolPlan = recommendMinimalMcpToolPlan(memberQuery, { maxTools: 6 })
      const wfMatch = matchProfessionalWorkflows(memberQuery, { limit: 1 })[0] ?? null
      const executedTools = await this.executeScopedMemberMcpTool(member, cleanMission)

      if (executedTools.length > 0) {
        this.emitStream('swarm_member_tool_executed', {
          swarmId: swarm.swarmId,
          agentId: member.id,
          agentName: member.name,
          tool: executedTools[0]!.tool,
          ok: executedTools[0]!.ok,
          durationMs: executedTools[0]!.durationMs,
          scopedProfile: member.mcpProfile,
        })
      }

      const actionKind: SwarmTurnRecord['actionKind'] =
        idx === 0
          ? 'plan'
          : idx === orderedMembers.length - 1
            ? 'verification'
            : swarm.topology === 'pipeline-handoff'
              ? 'handoff'
              : 'analysis'

      const toolSummary =
        executedTools.length > 0
          ? `Wykonano na żywo MCP [${executedTools.map((t) => `${t.tool}:${t.ok ? 'OK' : 'ERR'}(${t.durationMs}ms)`).join(', ')}] — wynik: ${executedTools[0]!.outputPreview.slice(0, 140)}`
          : `Profil MCP "${member.mcpProfile}" gotowy (brak bezpiecznych narzędzi odczytu w tej rundzie).`

      const content = [
        `[${member.name} • ${member.role} • tryb ${swarm.topology}/${executionMode}]`,
        isCoord
          ? `Rozbijam misję "${cleanMission.slice(0, 140)}" na zadania dla ${orderedMembers.length} agentów.`
          : `Przejmuję obszar "${member.specialization}" w izolowanym profilu MCP "${member.mcpProfile}".`,
        toolSummary,
        wfMatch
          ? `Workflow: ${wfMatch.template.name} (${wfMatch.template.domain}).`
          : `Planowane narzędzia: ${toolPlan.recommendedTools.slice(0, 4).map((t) => t.tool).join(', ')}.`,
      ].join(' ')

      const pTok = Math.max(55, Math.ceil(memberQuery.length / 3))
      const cTok = Math.max(85, Math.ceil(content.length / 3))
      const turnTokens = pTok + cTok
      const rawTurnCost = computeInferenceCostUsd({
        model: member.model,
        promptTokens: pTok,
        completionTokens: cTok,
        toolResultTokens: executedTools.reduce((s, t) => s + Math.ceil(t.outputPreview.length / 4), 0),
      })
      const turnCost = rawTurnCost > 0 ? rawTurnCost : Number(((turnTokens / 1_000_000) * 0.45).toFixed(6))

      await this.stores.costAttribution.recordAttribution({
        agentId: member.slug,
        agentName: member.name,
        projectId: swarm.swarmId,
        projectName: swarm.name,
        workflowId: `swarm_round_${roundNum}`,
        workflowName: `${swarm.name}: ${cleanMission.slice(0, 50)}`,
        workflowKind: 'multi_agent_collab',
        model: member.model,
        promptTokens: pTok,
        completionTokens: cTok,
        toolResultTokens: 0,
        verifiedOutcome: true,
        note: `topology=${swarm.topology};mode=${executionMode};mcpTools=${executedTools.map((t) => t.tool).join(',')}`,
      })

      this.stores.traces.record({
        ts: new Date().toISOString(),
        sessionId: member.sessionId,
        agent: member.slug,
        kind: 'tool',
        tool: 'swarm_mission_turn',
        status: 'ok',
        durationMs: executedTools.reduce((s, t) => s + t.durationMs, 10),
        args: `${swarm.name} #${roundNum} (${executionMode}): ${actionKind}`,
        outputChars: content.length,
        tokens: turnTokens,
      })

      member.status = 'idle'
      member.currentAction = `Zakończył rundę #${roundNum} w roju "${swarm.name}" (${executionMode})`
      member.updatedAt = new Date().toISOString()

      completedMembers += 1
      const progressPct = Math.min(90, Math.round((completedMembers / orderedMembers.length) * 85) + 5)
      this.emitStream('swarm_member_completed', {
        swarmId: swarm.swarmId,
        agentId: member.id,
        agentName: member.name,
        turnCost,
        turnTokens,
        executedToolsCount: executedTools.length,
        progressPct,
      })

      return {
        turnId: `sturn_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        round: roundNum,
        agentId: member.id,
        agentName: member.name,
        agentRole: member.role,
        actionKind,
        content,
        recommendedTools: toolPlan.recommendedTools.slice(0, 4).map((t) => t.tool),
        executedTools,
        executionMode,
        tokensUsed: turnTokens,
        costUsd: turnCost,
        timestamp: new Date().toISOString(),
      }
    }

    const tripBreaker = (reason: string) => {
      circuitBreakerTripped = true
      circuitBreakerReason = reason
      const breakerTurn: SwarmTurnRecord = {
        turnId: `sturn_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        round: roundNum,
        agentId: 'budget-guard',
        agentName: 'Bezpiecznik Budżetowy Roju',
        agentRole: 'Hard USD Circuit Breaker',
        actionKind: 'circuit_breaker',
        content: reason,
        recommendedTools: [],
        executionMode,
        tokensUsed: 0,
        costUsd: 0,
        timestamp: new Date().toISOString(),
      }
      roundTurns.push(breakerTurn)
      this.emitStream('swarm_circuit_breaker_tripped', {
        swarmId: swarm.swarmId,
        swarmName: swarm.name,
        reason,
        spentUsd: runCost,
        budgetCapUsd: effectiveBudgetCapUsd,
      })
    }

    // Hard pre-flight budget check
    if (effectiveBudgetCapUsd <= 0) {
      tripBreaker(
        `Zatrzymano przed startem rundy #${roundNum}: wyczerpano wspólny budżet roju ($${swarm.totalCostUsd.toFixed(5)} / $${swarm.sharedBudgetUsd.toFixed(2)}).`,
      )
    } else if (swarm.topology === 'pipeline-handoff') {
      // Sequential handoff passing real MCP output forward, checking circuit breaker before each stage
      let handoffContext = ''
      for (let idx = 0; idx < orderedMembers.length; idx += 1) {
        if (runCost >= effectiveBudgetCapUsd) {
          tripBreaker(
            `Bezpiecznik budżetowy przerwał potok po etapie ${idx}/${orderedMembers.length}: koszt $${runCost.toFixed(6)} przekroczył limit $${effectiveBudgetCapUsd.toFixed(6)}.`,
          )
          break
        }
        const turn = await runMemberTurn(orderedMembers[idx]!, idx, handoffContext)
        roundTurns.push(turn)
        runTokens += turn.tokensUsed
        runCost = Number((runCost + turn.costUsd).toFixed(6))
        handoffContext = turn.executedTools?.[0]?.outputPreview || turn.content.slice(0, 160)
      }
    } else if (swarm.topology === 'supervisor-workers') {
      // Wave 1: Coordinator plans; check budget; Wave 2: All workers run in PARALLEL via Promise.allSettled
      const coordTurn = await runMemberTurn(orderedMembers[0]!, 0, '')
      roundTurns.push(coordTurn)
      runTokens += coordTurn.tokensUsed
      runCost = Number((runCost + coordTurn.costUsd).toFixed(6))

      if (runCost >= effectiveBudgetCapUsd) {
        tripBreaker(
          `Bezpiecznik budżetowy zatrzymał falę równoległych workerów po fazie koordynatora: koszt $${runCost.toFixed(6)} >= limit $${effectiveBudgetCapUsd.toFixed(6)}.`,
        )
      } else {
        const workers = orderedMembers.slice(1)
        const settled = await Promise.allSettled(
          workers.map((worker, wIdx) => runMemberTurn(worker, wIdx + 1, coordTurn.content.slice(0, 160))),
        )
        for (const item of settled) {
          if (item.status === 'fulfilled') {
            roundTurns.push(item.value)
            runTokens += item.value.tokensUsed
            runCost = Number((runCost + item.value.costUsd).toFixed(6))
          }
        }
        if (runCost >= effectiveBudgetCapUsd) {
          tripBreaker(
            `Bezpiecznik budżetowy zadziałał po zakończeniu fali równoległej: koszt $${runCost.toFixed(6)} osiągnął limit $${effectiveBudgetCapUsd.toFixed(6)}.`,
          )
        }
      }
    } else {
      // parallel-specialists & roundtable-consensus: ALL members execute concurrently via Promise.allSettled
      const settled = await Promise.allSettled(
        orderedMembers.map((member, idx) => runMemberTurn(member, idx, '')),
      )
      for (const item of settled) {
        if (item.status === 'fulfilled') {
          roundTurns.push(item.value)
          runTokens += item.value.tokensUsed
          runCost = Number((runCost + item.value.costUsd).toFixed(6))
        }
      }
      if (runCost >= effectiveBudgetCapUsd) {
        tripBreaker(
          `Bezpiecznik budżetowy zadziałał po fali równoległej (${orderedMembers.length} agentów): koszt $${runCost.toFixed(6)} osiągnął limit $${effectiveBudgetCapUsd.toFixed(6)}.`,
        )
      }
    }

    const coordinator = orderedMembers[0]!
    const totalToolsExecuted = roundTurns.reduce((sum, t) => sum + (t.executedTools?.length ?? 0), 0)
    const synthesisText = circuitBreakerTripped
      ? `Rój "${swarm.name}" (runda #${roundNum}, ${executionMode}) zatrzymany przez bezpiecznik budżetowy USD po ${totalToolsExecuted} wywołaniach MCP. ${circuitBreakerReason}`
      : `Synteza roju "${swarm.name}" (runda #${roundNum}, ${swarm.topology} • ${executionMode}): ${orderedMembers.length} agentów wykonało ${totalToolsExecuted} izolowanych wywołań MCP dla "${cleanMission.slice(0, 120)}". Koszt rundy: $${runCost.toFixed(6)} (${runTokens} tokenów).`

    let synthCost = 0
    let synthTokens = 0
    if (!circuitBreakerTripped) {
      const rawSynthCost = computeInferenceCostUsd({
        model: coordinator.model,
        promptTokens: 20,
        completionTokens: 28,
        toolResultTokens: 0,
      })
      synthCost = rawSynthCost > 0 ? rawSynthCost : Number(((48 / 1_000_000) * 0.4).toFixed(6))
      synthTokens = 48
      roundTurns.push({
        turnId: `sturn_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        round: roundNum,
        agentId: coordinator.id,
        agentName: coordinator.name,
        agentRole: 'Koordynator Roju',
        actionKind: 'synthesis',
        content: synthesisText,
        recommendedTools: ['verify_work_gate', 'workflow_auto_execute'],
        executionMode,
        tokensUsed: synthTokens,
        costUsd: synthCost,
        timestamp: new Date().toISOString(),
      })
    }

    swarm.turns.push(...roundTurns)
    swarm.totalRuns += 1
    swarm.totalTokensUsed += runTokens + synthTokens
    swarm.totalCostUsd = Number((swarm.totalCostUsd + runCost + synthCost).toFixed(6))
    swarm.lastRunAt = new Date().toISOString()
    swarm.blackboardSummary = synthesisText
    swarm.circuitBreakerTripped = circuitBreakerTripped
    swarm.circuitBreakerReason = circuitBreakerReason
    swarm.status = circuitBreakerTripped ? 'halted_budget' : 'completed'
    swarm.updatedAt = swarm.lastRunAt

    await this.persist()
    this.emitStream('swarm_completed', {
      swarmId: swarm.swarmId,
      swarmName: swarm.name,
      round: roundNum,
      executionMode,
      totalToolsExecuted,
      circuitBreakerTripped,
      runCost: Number((runCost + synthCost).toFixed(6)),
      progressPct: 100,
    })
    this.hub.publish('agent_hub_updated', {
      action: circuitBreakerTripped ? 'swarm_budget_halted' : 'swarm_mission_completed',
      swarmId: swarm.swarmId,
      round: roundNum,
      circuitBreakerTripped,
    })
    return swarm
  }

  async addSwarmDirective(swarmId: string, directive: string): Promise<AgentSwarmRecord> {
    await this.ensureLoaded()
    const swarm = this.state.swarms.find((s) => s.swarmId === swarmId)
    if (!swarm) throw new Error(`Nie znaleziono roju: ${swarmId}`)
    const clean = redactText(directive.trim()).slice(0, 1200)
    if (clean.length < 2) throw new Error('Dyrektywa operatora nie może być pusta.')

    swarm.turns.push({
      turnId: `sturn_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      round: Math.max(1, swarm.totalRuns),
      agentId: 'operator',
      agentName: 'Operator Konsoli',
      agentRole: 'Human Supervisor',
      actionKind: 'operator_directive',
      content: clean,
      recommendedTools: [],
      tokensUsed: 0,
      costUsd: 0,
      timestamp: new Date().toISOString(),
    })
    swarm.updatedAt = new Date().toISOString()
    await this.persist()
    this.hub.publish('agent_hub_updated', { action: 'swarm_directive', swarmId })
    return swarm
  }

  async getFleetOverview(): Promise<{
    summary: {
      totalAgents: number
      activeAgents: number
      pausedAgents: number
      onlineAgentsCount: number
      totalActiveTokens: number
      totalCommandsExecuted: number
      totalSwarms: number
      totalTokensConsumed: number
      totalFleetCostUsd: number
      totalMonthlyBudgetUsd: number
      fleetBudgetUsedPct: number
    }
    agents: ManagedAgentEnrichedView[]
    swarms: AgentSwarmRecord[]
    liveActivityFeed: AgentActivityItem[]
    recentCommands: ManagedAgentCommandRecord[]
  }> {
    await this.ensureLoaded()
    const [allTokens, recentTraces] = await Promise.all([
      this.stores.tokens.list(),
      this.stores.traces.read({ limit: 400 }),
    ])

    const tokenById = new Map(allTokens.map((t) => [t.id, t]))
    const globalFeed: AgentActivityItem[] = []

    const enrichedAgents: ManagedAgentEnrichedView[] = this.state.agents.map((agent) => {
      // Match tokens either explicitly linked to agent or bound via defaultSessionId
      const agentTokens = allTokens.filter(
        (t) => agent.tokenIds.includes(t.id) || t.defaultSessionId === agent.sessionId,
      )
      const activeTokens = agentTokens.filter((t) => t.active)
      const totalTokenUses = agentTokens.reduce((sum, t) => sum + t.uses, 0)

      const agentTraces = recentTraces.filter(
        (tr) => tr.sessionId === agent.sessionId || tr.agent === agent.slug || tr.agent === agent.name,
      )
      const okTraces = agentTraces.filter((tr) => tr.status === 'ok').length
      const avgLatencyMs =
        agentTraces.length > 0
          ? Math.round(agentTraces.reduce((s, tr) => s + (tr.durationMs ?? 0), 0) / agentTraces.length)
          : 0

      const agentCommands = this.state.commands.filter((c) => c.agentId === agent.id)
      const swarmTurnsForAgent = this.state.swarms.flatMap((sw) =>
        sw.turns.filter((t) => t.agentId === agent.id),
      )

      const commandTokens = agentCommands.reduce((s, c) => s + c.promptTokens + c.completionTokens, 0)
      const swarmTokens = swarmTurnsForAgent.reduce((s, t) => s + t.tokensUsed, 0)
      const traceEstTokens = agentTraces
        .filter((tr) => tr.tool !== 'agent_command_dispatch' && tr.tool !== 'swarm_mission_turn')
        .reduce((s, tr) => s + (tr.tokens ?? Math.ceil((tr.outputChars ?? 120) / 4)), 0)
      const totalTokensUsed = commandTokens + swarmTokens + traceEstTokens

      const commandCost = agentCommands.reduce((s, c) => s + c.costUsd, 0)
      const swarmCost = swarmTurnsForAgent.reduce((s, t) => s + t.costUsd, 0)
      const traceCost =
        traceEstTokens > 0
          ? computeInferenceCostUsd({
              model: agent.model,
              promptTokens: Math.round(traceEstTokens * 0.4),
              completionTokens: Math.round(traceEstTokens * 0.6),
              toolResultTokens: 0,
            })
          : 0
      const totalCostUsd = Number((commandCost + swarmCost + traceCost).toFixed(6))
      const budgetUsedPct =
        agent.monthlyBudgetUsd > 0
          ? Number(Math.min(100, (totalCostUsd / agent.monthlyBudgetUsd) * 100).toFixed(2))
          : 0

      const recentActivity: AgentActivityItem[] = [
        ...agentCommands.slice(0, 8).map((c) => ({
          id: c.commandId,
          agentId: agent.id,
          agentName: agent.name,
          kind: 'command' as const,
          title: `Polecenie: ${c.command.slice(0, 70)}`,
          detail: `${c.executionEngine} • profil ${c.recommendedProfile}`,
          status: c.status === 'failed' ? ('error' as const) : c.status === 'running' ? ('running' as const) : ('ok' as const),
          durationMs: c.durationMs,
          costUsd: c.costUsd,
          timestamp: c.completedAt ?? c.createdAt,
        })),
        ...agentTraces.slice(0, 8).map((tr, i) => ({
          id: `tr_${agent.id}_${i}_${tr.ts}`,
          agentId: agent.id,
          agentName: agent.name,
          kind: 'mcp_tool' as const,
          title: `MCP: ${tr.tool ?? tr.kind}`,
          detail: tr.args || (tr.status === 'ok' ? 'Wykonano poprawnie' : tr.error || 'Błąd'),
          status: tr.status === 'ok' ? ('ok' as const) : ('error' as const),
          durationMs: tr.durationMs ?? null,
          costUsd: null,
          timestamp: tr.ts,
        })),
        ...swarmTurnsForAgent.slice(-5).map((st) => ({
          id: st.turnId,
          agentId: agent.id,
          agentName: agent.name,
          kind: 'swarm_turn' as const,
          title: `Rój • ${st.actionKind} (runda #${st.round})`,
          detail: st.content.slice(0, 110),
          status: 'ok' as const,
          durationMs: null,
          costUsd: st.costUsd,
          timestamp: st.timestamp,
        })),
      ]
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .slice(0, 12)

      globalFeed.push(...recentActivity)

      const swarmMemberships = this.state.swarms.filter((sw) => sw.memberAgentIds.includes(agent.id)).length
      const successRatePct =
        agentTraces.length > 0
          ? Math.round((okTraces / agentTraces.length) * 100)
          : agentCommands.length > 0
            ? Math.round(
                (agentCommands.filter((c) => c.status === 'completed').length / agentCommands.length) * 100,
              )
            : 100

      // Clean stale tokenIds that no longer exist
      const validLinkedIds = agent.tokenIds.filter((id) => tokenById.has(id))
      if (validLinkedIds.length !== agent.tokenIds.length) {
        agent.tokenIds = validLinkedIds
      }

      const presence = this.computePresence(agent)

      return {
        ...agent,
        tokens: agentTokens,
        presence,
        stats: {
          activeTokensCount: activeTokens.length,
          totalTokenUses,
          totalCommands: agentCommands.length,
          totalToolCalls: agentTraces.length,
          successRatePct,
          avgLatencyMs,
          totalTokensUsed,
          totalCostUsd,
          budgetUsedPct,
          swarmMemberships,
        },
        recentCommands: agentCommands.slice(0, 10),
        recentActivity,
      }
    })

    const totalFleetCostUsd = Number(
      enrichedAgents.reduce((s, a) => s + a.stats.totalCostUsd, 0).toFixed(6),
    )
    const totalMonthlyBudgetUsd = enrichedAgents.reduce((s, a) => s + a.monthlyBudgetUsd, 0)
    const totalTokensConsumed = enrichedAgents.reduce((s, a) => s + a.stats.totalTokensUsed, 0)
    const totalActiveTokens = enrichedAgents.reduce((s, a) => s + a.stats.activeTokensCount, 0)
    const onlineAgentsCount = enrichedAgents.filter(
      (a) => a.presence.status === 'online' || a.presence.status === 'busy',
    ).length

    return {
      summary: {
        totalAgents: enrichedAgents.length,
        activeAgents: enrichedAgents.filter((a) => a.status !== 'paused').length,
        pausedAgents: enrichedAgents.filter((a) => a.status === 'paused').length,
        onlineAgentsCount,
        totalActiveTokens,
        totalCommandsExecuted: this.state.commands.length,
        totalSwarms: this.state.swarms.length,
        totalTokensConsumed,
        totalFleetCostUsd,
        totalMonthlyBudgetUsd,
        fleetBudgetUsedPct:
          totalMonthlyBudgetUsd > 0
            ? Number(Math.min(100, (totalFleetCostUsd / totalMonthlyBudgetUsd) * 100).toFixed(2))
            : 0,
      },
      agents: enrichedAgents,
      swarms: this.state.swarms,
      liveActivityFeed: globalFeed
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .slice(0, 60),
      recentCommands: this.state.commands.slice(0, 25),
    }
  }

  createMcpBridge(): AgentHubMcpBridge {
    return {
      listFleet: async (includePaused = true) => {
        const overview = await this.getFleetOverview()
        const agents = includePaused
          ? overview.agents
          : overview.agents.filter((a) => a.status !== 'paused')
        return {
          summary: overview.summary,
          agents: agents.map((a) => ({
            id: a.id,
            slug: a.slug,
            name: a.name,
            role: a.role,
            mcpProfile: a.mcpProfile,
            status: a.status,
            presence: a.presence,
            currentAction: a.currentAction,
            monthlyBudgetUsd: a.monthlyBudgetUsd,
            stats: a.stats,
            activeTokens: a.tokens
              .filter((t) => t.active)
              .map((t) => ({
                id: t.id,
                label: t.label,
                callsToday: t.callsToday,
                maxDailyCalls: t.maxDailyCalls,
                spentThisMonthUsd: t.spentThisMonthUsd,
                maxMonthlyCostUsd: t.maxMonthlyCostUsd,
                quotaStatus: t.quotaStatus,
              })),
          })),
          swarms: overview.swarms.map((sw) => ({
            swarmId: sw.swarmId,
            name: sw.name,
            topology: sw.topology,
            status: sw.status,
            memberAgentIds: sw.memberAgentIds,
            sharedBudgetUsd: sw.sharedBudgetUsd,
            totalCostUsd: sw.totalCostUsd,
            totalRuns: sw.totalRuns,
            circuitBreakerTripped: Boolean(sw.circuitBreakerTripped),
          })),
        }
      },
      dispatchToAgent: async ({ agent, command, mode }) => {
        await this.ensureLoaded()
        const needle = agent.trim().toLowerCase()
        const target = this.state.agents.find(
          (a) => a.id.toLowerCase() === needle || a.slug.toLowerCase() === needle || a.name.toLowerCase() === needle,
        )
        if (!target) {
          throw new Error(
            `Nie znaleziono agenta "${agent}". Dostępni: ${this.state.agents.map((a) => `${a.slug} (${a.id})`).join(', ')}`,
          )
        }
        const result = await this.dispatchCommand(target.id, { command, mode })
        return { command: result }
      },
      launchSwarm: async ({ swarm, missionPrompt, maxMissionBudgetUsd }) => {
        await this.ensureLoaded()
        const needle = swarm.trim().toLowerCase()
        const target = this.state.swarms.find(
          (s) => s.swarmId.toLowerCase() === needle || s.name.toLowerCase() === needle,
        )
        if (!target) {
          throw new Error(
            `Nie znaleziono roju "${swarm}". Dostępne roje: ${this.state.swarms.map((s) => `${s.name} (${s.swarmId})`).join(', ')}`,
          )
        }
        const updated = await this.launchSwarmMission(target.swarmId, {
          missionPrompt,
          maxMissionBudgetUsd: maxMissionBudgetUsd ?? null,
        })
        return { swarm: updated }
      },
      getLiveActivity: async ({ agent, limit = 25 }) => {
        const overview = await this.getFleetOverview()
        const needle = agent?.trim().toLowerCase()
        const filtered = needle
          ? overview.liveActivityFeed.filter(
              (item) =>
                item.agentId.toLowerCase() === needle || item.agentName.toLowerCase().includes(needle),
            )
          : overview.liveActivityFeed
        return {
          activity: filtered.slice(0, Math.min(100, Math.max(1, limit))),
          externalPresence: overview.agents.map((a) => ({
            agentId: a.id,
            slug: a.slug,
            name: a.name,
            presence: a.presence,
          })),
        }
      },
    }
  }
}
