import { approvedVersion } from '../../agent-env-mcp-server/src/lib/skill-vectors.js'
import { EventEmitter } from 'node:events'
import { stat } from 'node:fs/promises'
import type { GoogleGenAI } from '@google/genai'
import type { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'

import {
  generateStructuredJsonWithProvider,
  type NormalizedChatMessage,
  type NormalizedToolDef,
  type NormalizedToolResult,
  runInferenceChatTurn,
} from '../../agent-env-mcp-server/src/ai/router.js'
import { resolveInsideReal } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { redactText } from '../../agent-env-mcp-server/src/lib/redact.js'
import { describeError } from '../../agent-env-mcp-server/src/lib/result.js'
import { buildMcpServerInstance, type UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type { EvalAssertionOutcome, EvalRunRecord, EvalSuite } from '../../agent-env-mcp-server/src/store/evals.js'
import { nodeRef } from '../../agent-env-mcp-server/src/store/graph.js'
import type { ReflectionReport } from '../../agent-env-mcp-server/src/store/reflections.js'
import { TERMINAL_RUN_STATUSES, type AgentRunRecord } from '../../agent-env-mcp-server/src/store/runs.js'
import { newSessionId } from '../../agent-env-mcp-server/src/tools/telemetry.js'
import { serverNumber, st, type ServerLang } from './i18n-server.js'

export interface RealtimeEvent {
  type:
    | 'run_updated'
    | 'batch_updated'
    | 'approval_updated'
    | 'reflection_created'
    | 'eval_completed'
    | 'cloudflare_updated'
    | 'mcp_bridge_updated'
    | 'inference_updated'
    | 'workflows_updated'
    | 'rag_updated'
    | 'prompts_updated'
    | 'processes_updated'
    | 'automation_triggered'
    | 'database_updated'
    | 'git_updated'
    | 'profiler_updated'
    | 'collab_updated'
    | 'snapshot_created'
    | 'sandboxes_updated'
    | 'training_updated'
    | 'replay_updated'
    | 'memory_fusion_updated'
    | 'prompt_optimizer_updated'
    | 'orchestrator_updated'
    | 'agents_updated'
    | 'dojo_schedule_updated'
    | 'interaction_log_updated'
    | 'mcp_session_activity'
    | 'mcp_scope_elevated'
    | 'goals_updated'
    | 'context_guard_updated'
    | 'optimization_journal_updated'
    | 'traces_updated'
    | 'memory_updated'
    | 'cost_attribution_updated'
    | 'knowledge_vault_updated'
    | 'resource_notification_updated'
    | 'agent_setup_updated'
    | 'dojo_templates_updated'
    | 'health_guardian_updated'
    | 'agent_efficiency_updated'
    | 'dojo_multimodal_drift_updated'
    | 'sweeper_prioritizer_updated'
    | 'compliance_auditor_updated'
    | 'brainstorming_updated'
    | 'coordination_hub_updated'
    | 'agent_state_sync'
    | 'agent_state_sync_reconciled'
    | 'heartbeat'
  ts: string
  payload: Record<string, unknown>
}

export class ServerEventHub {
  private readonly emitter = new EventEmitter()

  constructor() {
    this.emitter.setMaxListeners(100)
  }

  publish(type: RealtimeEvent['type'], payload: Record<string, unknown>): void {
    const evt: RealtimeEvent = {
      type,
      ts: new Date().toISOString(),
      payload,
    }
    this.emitter.emit('event', evt)
  }

  subscribe(listener: (event: RealtimeEvent) => void): () => void {
    this.emitter.on('event', listener)
    return () => {
      this.emitter.off('event', listener)
    }
  }
}

const GEMINI_SCHEMA_TYPES = {
  STRING: 'STRING',
  NUMBER: 'NUMBER',
  INTEGER: 'INTEGER',
  BOOLEAN: 'BOOLEAN',
  ARRAY: 'ARRAY',
  OBJECT: 'OBJECT',
} as const

async function getGeminiClient(lang: ServerLang = 'pl'): Promise<GoogleGenAI> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(st(lang, 'ai-gemini-key-missing'))
  }
  const { GoogleGenAI } = await import('@google/genai')
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  })
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim()
  return Boolean(key && key !== 'MY_GEMINI_API_KEY')
}

interface PendingApprovalWaiter {
  resolve: (decision: 'approved' | 'rejected', note: string | null) => void
}

export class AgentRunnerManager {
  private readonly stores: UnifiedStores
  private readonly hub: ServerEventHub
  private readonly controllers = new Map<string, AbortController>()
  private readonly activeLoops = new Map<string, Promise<void>>()
  private readonly pendingQueue: string[] = []
  private drainingQueue = false
  private readonly approvalWaiters = new Map<string, PendingApprovalWaiter>()
  private readonly runLangs = new Map<string, ServerLang>()
  private governorGuard:
    | ((runId: string, sessionId: string, stepIndex: number) => Promise<{ allowed: boolean; reason?: string }>)
    | null = null

  constructor(stores: UnifiedStores, hub: ServerEventHub) {
    this.stores = stores
    this.hub = hub
  }

  /** The language this run was started in. Polish for a run from before the switch. */
  private langFor(runId: string): ServerLang {
    return this.runLangs.get(runId) ?? 'pl'
  }

  setGovernorGuard(
    guard: (runId: string, sessionId: string, stepIndex: number) => Promise<{ allowed: boolean; reason?: string }>,
  ): void {
    this.governorGuard = guard
  }

  getConcurrencyStatus(): {
    activeInstancesCount: number
    queuedInstancesCount: number
    activeRunIds: string[]
    queuedRunIds: string[]
  } {
    return {
      activeInstancesCount: this.activeLoops.size,
      queuedInstancesCount: this.pendingQueue.length,
      activeRunIds: Array.from(this.activeLoops.keys()),
      queuedRunIds: [...this.pendingQueue],
    }
  }

  notifyApprovalDecided(approvalId: string, decision: 'approved' | 'rejected', note: string | null): void {
    const waiter = this.approvalWaiters.get(approvalId)
    if (waiter) {
      this.approvalWaiters.delete(approvalId)
      waiter.resolve(decision, note)
    }
  }

  async requestCancel(runId: string): Promise<AgentRunRecord> {
    const lang = this.langFor(runId)
    const current = await this.stores.runs.get(runId)
    if (!current) throw new Error(st(lang, 'ai-run-not-found', { 0: runId }))
    if (['succeeded', 'failed', 'cancelled', 'timed_out'].includes(current.status)) {
      return current
    }
    const queueIdx = this.pendingQueue.indexOf(runId)
    if (queueIdx !== -1) {
      this.pendingQueue.splice(queueIdx, 1)
    }
    const updated = await this.stores.runs.transition(runId, 'cancelling')
    this.hub.publish('run_updated', { runId, status: updated.status })

    const controller = this.controllers.get(runId)
    if (controller) {
      controller.abort(new Error(st(lang, 'ai-cancel-abort')))
    } else {
      // No active in-memory worker (e.g. stale run from previous process restart) -> finalize immediately
      const finalized = await this.stores.runs.transition(runId, 'cancelled', {
        errorReason: st(lang, 'ai-process-stopped'),
      })
      this.hub.publish('run_updated', { runId, status: finalized.status })
      return finalized
    }
    return updated
  }

  async startRun(input: {
    accountingAgentId?: string
    idempotencyKey?: string | null
    lang?: ServerLang
    sessionId?: string
    tokenId?: string | null
    title: string
    prompt: string
    skillSlug?: string | null
    skillVersion?: string | null
    autoSelectedSkill?: boolean
    personaSlug?: string | null
    trainingAssignmentId?: string
    evalSuiteId?: string | null
    providerId?: string | null
    model?: string | null
    allowedToolGroups?: string[]
    maxSteps?: number
    maxDurationMs?: number
    maxTokenBudget?: number
  }): Promise<{ created: boolean; run: AgentRunRecord }> {
    const lang: ServerLang = input.lang ?? 'pl'
    const sessionId = input.sessionId?.trim() || newSessionId()

    // Resolve active or explicitly chosen Agent Persona Archetype from YAML Modeler
    let resolvedPersonaSlug: string | null = null
    let resolvedPersonaName: string | null = null
    let resolvedPersonaPrompt: string | null = null
    if (input.personaSlug !== 'none' && input.personaSlug !== 'disabled') {
      const report = await this.stores.coordinationHub.getPersonaModelerReport().catch(() => null)
      if (report) {
        const match = input.personaSlug
          ? report.archetypes.find((p) => p.slug === input.personaSlug || p.id === input.personaSlug) ??
            report.activeDefaultPersona
          : report.activeDefaultPersona
        if (match) {
          resolvedPersonaSlug = match.slug
          resolvedPersonaName = match.name
          resolvedPersonaPrompt = match.compiledSystemPromptModifier
        }
      }
    }

    const createdResult = await this.stores.runs.create({
      ...input,
      sessionId,
      tokenId: input.tokenId ?? null,
      personaSlug: resolvedPersonaSlug,
      personaName: resolvedPersonaName,
      injectedPersonaPrompt: resolvedPersonaPrompt,
    })
    this.runLangs.set(createdResult.run.id, lang)
    if (!createdResult.created) {
      return createdResult
    }

    let { run } = createdResult
    if (resolvedPersonaSlug && resolvedPersonaName && resolvedPersonaPrompt) {
      await this.stores.coordinationHub
        .resolveAndRecordDojoPersonaInjection({
          personaSlug: input.personaSlug ?? resolvedPersonaSlug,
          runId: run.id,
          sessionId: run.sessionId,
        })
        .catch(() => null)
      run = await this.stores.runs.appendStep(run.id, {
        kind: 'system',
        title: st(lang, 'ai-persona-injected', { 0: resolvedPersonaName, 1: resolvedPersonaSlug }),
        outputExcerpt: resolvedPersonaPrompt,
      })
      createdResult.run = run
    }
    this.hub.publish('run_updated', { runId: run.id, status: run.status })

    const telemetry = await this.stores.resourceGovernor.evaluate(this.stores.runs, this.stores.traces)
    const effectiveLimit = Math.max(1, telemetry.effectiveConcurrencyLimit)
    const autoScaleOn = telemetry.config.autoScaleConcurrencyEnabled && telemetry.config.autoThrottleEnabled
    const runBudget = Math.max(1000, run.maxTokenBudget || 24_000)

    const tokenBudgetExceededForNewParallelRun =
      autoScaleOn &&
      this.activeLoops.size >= 1 &&
      telemetry.metrics.activeTokenBudgetCommitted + runBudget > telemetry.config.maxParallelTokenBudget

    const oomClampedForNewParallelRun =
      autoScaleOn && this.activeLoops.size >= 1 && telemetry.metrics.oomPreventionActive

    if (
      this.activeLoops.size >= effectiveLimit ||
      tokenBudgetExceededForNewParallelRun ||
      oomClampedForNewParallelRun
    ) {
      if (!this.pendingQueue.includes(run.id)) {
        this.pendingQueue.push(run.id)
      }
      const queueReason = oomClampedForNewParallelRun
        ? st(lang, 'ai-queue-oom', {
            0: telemetry.metrics.memoryAvailableMb,
            1: telemetry.config.minAvailableMemoryMb,
          })
        : tokenBudgetExceededForNewParallelRun
          ? st(lang, 'ai-queue-token-budget', {
              0: serverNumber(telemetry.metrics.activeTokenBudgetCommitted + runBudget, lang),
              1: serverNumber(telemetry.config.maxParallelTokenBudget, lang),
            })
          : st(lang, 'ai-queue-auto-scale', { 0: effectiveLimit, 1: this.activeLoops.size })

      const queuedRun = await this.stores.runs.appendStep(run.id, {
        kind: 'system',
        title: st(lang, 'ai-queue-title', { 0: this.pendingQueue.length }),
        outputExcerpt: st(lang, 'ai-queue-tail', { 0: queueReason }),
      })
      this.hub.publish('run_updated', { runId: run.id, status: queuedRun.status })
      return { created: true, run: queuedRun }
    }

    // Fire background execution loop; state transitions are persisted in RunStore
    const loopPromise = this.executeRunLoop(run.id)
      .catch(async (err) => {
        const latest = await this.stores.runs.get(run.id)
        if (latest && !['succeeded', 'failed', 'cancelled', 'timed_out'].includes(latest.status)) {
          const nextStatus = latest.status === 'cancelling' ? 'cancelled' : 'failed'
          await this.stores.runs.transition(run.id, nextStatus, {
            errorReason: describeError(err),
          })
          this.hub.publish('run_updated', { runId: run.id, status: nextStatus })
        }
      })
      .finally(() => {
        this.activeLoops.delete(run.id)
        void this.drainPendingQueue()
      })
    this.activeLoops.set(run.id, loopPromise)

    return createdResult
  }

  private launchRunLoop(runId: string): void {
    if (this.activeLoops.has(runId)) return
    const loopPromise = this.executeRunLoop(runId)
      .catch(async (err) => {
        const latest = await this.stores.runs.get(runId)
        if (latest && !['succeeded', 'failed', 'cancelled', 'timed_out'].includes(latest.status)) {
          const nextStatus = latest.status === 'cancelling' ? 'cancelled' : 'failed'
          await this.stores.runs.transition(runId, nextStatus, {
            errorReason: describeError(err),
          })
          this.hub.publish('run_updated', { runId, status: nextStatus })
        }
      })
      .finally(() => {
        this.activeLoops.delete(runId)
        void this.drainPendingQueue()
      })
    this.activeLoops.set(runId, loopPromise)
  }

  async drainPendingQueue(): Promise<void> {
    if (this.drainingQueue || this.pendingQueue.length === 0) return
    this.drainingQueue = true
    try {
      const telemetry = await this.stores.resourceGovernor.evaluate(this.stores.runs, this.stores.traces)
      const effectiveLimit = Math.max(1, telemetry.effectiveConcurrencyLimit)
      const autoScaleOn = telemetry.config.autoScaleConcurrencyEnabled && telemetry.config.autoThrottleEnabled
      let committedTokens = telemetry.metrics.activeTokenBudgetCommitted

      while (this.pendingQueue.length > 0 && this.activeLoops.size < effectiveLimit) {
        const nextRunId = this.pendingQueue[0]!
        const nextRun = await this.stores.runs.get(nextRunId)
        if (!nextRun || nextRun.status !== 'queued') {
          this.pendingQueue.shift()
          continue
        }

        const runBudget = Math.max(1000, nextRun.maxTokenBudget || 24_000)
        if (
          autoScaleOn &&
          this.activeLoops.size >= 1 &&
          (telemetry.metrics.oomPreventionActive ||
            committedTokens + runBudget > telemetry.config.maxParallelTokenBudget)
        ) {
          break
        }

        this.pendingQueue.shift()
        committedTokens += runBudget
        this.launchRunLoop(nextRunId)
      }
    } catch {
      // Non-fatal queue drain error
    } finally {
      this.drainingQueue = false
    }
  }

  async stopAll(): Promise<void> {
    for (const controller of this.controllers.values()) {
      controller.abort(new Error(st('pl', 'ai-server-stopped')))
    }
    const pending = Array.from(this.activeLoops.values())
    if (pending.length > 0) {
      await Promise.allSettled(pending)
    }
  }

  async waitForCompletion(runId: string, maxWaitMs = 180_000): Promise<AgentRunRecord> {
    const lang = this.langFor(runId)
    const deadline = Date.now() + maxWaitMs
    while (Date.now() < deadline) {
      const run = await this.stores.runs.get(runId)
      if (!run) throw new Error(st(lang, 'ai-process-not-found', { 0: runId }))
      if (['succeeded', 'failed', 'cancelled', 'timed_out'].includes(run.status)) {
        return run
      }
      await new Promise((r) => setTimeout(r, 250))
    }
    throw new Error(st(lang, 'ai-process-timeout', { 0: runId }))
  }

  private waitForApprovalDecision(
    approvalId: string,
    signal: AbortSignal,
    remainingMs: number,
  ): Promise<{ decision: 'approved' | 'rejected' | 'timeout' | 'aborted'; note: string | null }> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.approvalWaiters.delete(approvalId)
        resolve({ decision: 'timeout', note: null })
      }, Math.max(0, remainingMs))

      const onAbort = () => {
        clearTimeout(timer)
        this.approvalWaiters.delete(approvalId)
        resolve({ decision: 'aborted', note: null })
      }

      if (signal.aborted) {
        clearTimeout(timer)
        resolve({ decision: 'aborted', note: null })
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })

      this.approvalWaiters.set(approvalId, {
        resolve: (decision, note) => {
          clearTimeout(timer)
          signal.removeEventListener('abort', onAbort)
          resolve({ decision, note })
        },
      })
    })
  }

  private async executeRunLoop(runId: string): Promise<void> {
    const initialRun = await this.stores.runs.get(runId)
    if (!initialRun) return
    const lang = this.langFor(runId)

    const controller = new AbortController()
    this.controllers.set(runId, controller)
    const startedAtMs = Date.now()

    let client: Client | null = null
    let mcpClose: (() => Promise<void>) | null = null

    let appliedSkillVersion: string | null = null
    let runnerLabel = 'ai-runner'

    try {
      const resolved = await this.stores.inference.resolveActiveProvider(initialRun.providerId)
      const chosenModel = initialRun.model?.trim() || resolved.provider.defaultModel
      runnerLabel = `${resolved.provider.id}:${chosenModel}`

      await this.stores.runs.transition(runId, 'running', {
        providerId: resolved.provider.id,
        model: chosenModel,
      })
      this.hub.publish('run_updated', { runId, status: 'running', providerId: resolved.provider.id, model: chosenModel })

      this.stores.traces.record({
        sessionId: initialRun.sessionId,
        agent: runnerLabel,
        kind: 'session-start',
        status: 'ok',
        tokenId: initialRun.tokenId ?? null,
        meta: {
          runId,
          providerId: resolved.provider.id,
          providerName: resolved.provider.name,
          model: chosenModel,
          requestedSkillSlug: initialRun.skillSlug ?? null,
          skillVersion: initialRun.skillVersion ?? 'latest',
        },
      })

      // Connect in-memory MCP client to unified McpServer with policy gates active
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const { server } = buildMcpServerInstance(this.stores, {
        sessionId: initialRun.sessionId,
        agent: runnerLabel,
        runId,
        mrtr: { profileId: 'dojo', tokenId: initialRun.tokenId ?? null },
        enforcePolicyGates: true,
        allowedGroups: initialRun.allowedToolGroups,
        onApprovalRequired: async (approvalId, tool, reason) => {
          this.hub.publish('approval_updated', { approvalId, runId, tool, status: 'pending', reason })
        },
      })
      await server.connect(serverTransport)
      mcpClose = async () => {
        await server.close()
      }

      const { Client } = await import('@modelcontextprotocol/client')
      client = new Client({ name: 'mcp-aio-dojo-runner', version: this.stores.config.version })
      await client.connect(clientTransport)

      const { tools: mcpTools } = await client.listTools()
      const normalizedTools: NormalizedToolDef[] = mcpTools.map((tool) => ({
        name: tool.name,
        description: (tool.description ?? tool.name).slice(0, 1000),
        inputSchema: (tool.inputSchema && typeof tool.inputSchema === 'object'
          ? tool.inputSchema
          : { type: 'object', properties: {} }) as Record<string, unknown>,
      }))

      // Resolve optional pinned Skill & version instructions
      let skillContextBlock = ''
      if (initialRun.skillSlug) {
        const snap = initialRun.skillVersion
          ? await this.stores.skills.getVersion(initialRun.skillSlug, initialRun.skillVersion)
          : (await this.stores.skills.listVersions(initialRun.skillSlug))[0] ?? null
        if (initialRun.autoSelectedSkill) {
          const skill = await this.stores.skills.read(initialRun.skillSlug)
          if (!snap || !skill || skill.slug !== initialRun.skillSlug ||
              approvedVersion(skill, (await this.stores.skillGate.report()).promoted) !== snap.versionId) {
            throw new Error(st(lang, 'ai-skill-approval-changed'))
          }
        }
        if (snap) {
          appliedSkillVersion = snap.versionId
          skillContextBlock = st(lang, 'ai-active-skill-version', {
            0: snap.name,
            1: snap.versionId,
            2: snap.instructions,
          })
        } else {
          if (initialRun.skillVersion) throw new Error('Requested skill version is unavailable')
          const liveSkill = await this.stores.skills.read(initialRun.skillSlug)
          if (!liveSkill) throw new Error('Requested skill is unavailable')
          appliedSkillVersion = liveSkill.latestVersion ?? 'latest'
          skillContextBlock = st(lang, 'ai-active-skill', { 0: liveSkill.name, 1: liveSkill.instructions })
        }
      }

      await this.stores.graph.addEdge({
        fromKind: 'run',
        fromId: runId,
        toKind: 'session',
        toId: initialRun.sessionId,
        relation: 'authored_in_session',
        author: runnerLabel,
      })
      if (initialRun.skillSlug) {
        await this.stores.graph.addEdge({
          fromKind: 'run',
          fromId: runId,
          toKind: 'skill',
          toId: initialRun.skillSlug,
          relation: 'relates_to',
          note: st(lang, 'ai-graph-run-note', {
            0: initialRun.skillVersion ?? 'latest',
            1: resolved.provider.name,
            2: chosenModel,
          }),
          author: runnerLabel,
        })
      }

      const personaContextBlock = initialRun.injectedPersonaPrompt
        ? `\n\n${initialRun.injectedPersonaPrompt}`
        : ''

      const systemInstruction = [
        st(lang, 'ai-sys-role'),
        st(lang, 'ai-sys-untrusted'),
        st(lang, 'ai-sys-distinguish'),
        st(lang, 'ai-sys-tools'),
        personaContextBlock,
        skillContextBlock,
      ].join('\n')

      const messages: NormalizedChatMessage[] = [{ role: 'user', text: initialRun.prompt }]

      let stepCount = initialRun.stepsUsed
      let tokensUsed = initialRun.tokensUsed
      const stopIfLimited = async (checkSteps = true): Promise<boolean> => {
        if (controller.signal.aborted) {
          await this.stores.runs.transition(runId, 'cancelled', {
            errorReason: st(lang, 'ai-run-cancelled'),
          })
          this.hub.publish('run_updated', { runId, status: 'cancelled' })
          return true
        }

        const elapsed = Date.now() - startedAtMs
        if (elapsed >= initialRun.maxDurationMs) {
          await this.stores.runs.transition(runId, 'timed_out', {
            budgetExceeded: 'duration',
            errorReason: st(lang, 'ai-duration-limit', { 0: initialRun.maxDurationMs }),
          })
          this.hub.publish('run_updated', { runId, status: 'timed_out' })
          return true
        }

        if (tokensUsed >= initialRun.maxTokenBudget) {
          await this.stores.runs.transition(runId, 'failed', {
            budgetExceeded: 'tokens',
            errorReason: st(lang, 'ai-token-budget', {
              0: tokensUsed,
              1: initialRun.maxTokenBudget,
            }),
          })
          this.hub.publish('run_updated', { runId, status: 'failed' })
          return true
        }

        if (checkSteps && stepCount >= initialRun.maxSteps) {
          await this.stores.runs.transition(runId, 'failed', {
            budgetExceeded: 'steps',
            errorReason: st(lang, 'ai-steps-limit', { 0: initialRun.maxSteps }),
          })
          this.hub.publish('run_updated', { runId, status: 'failed' })
          return true
        }
        return false
      }

      while (true) {
        if (await stopIfLimited()) return
        if (this.governorGuard) {
          const govCheck = await this.governorGuard(runId, initialRun.sessionId, stepCount).catch(() => ({
            allowed: true,
            reason: undefined,
          }))
          if (!govCheck.allowed) {
            await this.stores.runs.appendStep(runId, {
              kind: 'system',
              title: st(lang, 'ai-gov-title'),
              outputExcerpt: govCheck.reason ?? st(lang, 'ai-gov-reason-capacity'),
            })
            await this.stores.runs.transition(runId, 'cancelled', {
              errorReason: govCheck.reason ?? st(lang, 'ai-gov-reason-collab'),
            })
            this.hub.publish('run_updated', { runId, status: 'cancelled' })
            return
          }
        }

        if (await stopIfLimited()) return
        const remainingMs = Math.max(1, initialRun.maxDurationMs - (Date.now() - startedAtMs))
        const turn = await runInferenceChatTurn({
          provider: resolved.provider,
          apiKey: resolved.apiKey,
          model: chosenModel,
          systemInstruction,
          messages,
          tools: normalizedTools,
          allowLoopback: this.stores.inference.allowLoopback,
          timeoutMs: Math.min(this.stores.config.inferenceTimeoutMs, remainingMs),
          signal: controller.signal,
        })

        if (await stopIfLimited()) return
        messages.push({
          role: 'assistant',
          text: turn.text || undefined,
          toolCalls: turn.toolCalls.length > 0 ? turn.toolCalls : undefined,
          geminiRawContent: turn.geminiRawContent,
        })

        if (turn.toolCalls.length === 0) {
          const finalText = turn.text || st(lang, 'ai-final-no-text')
          await this.stores.runs.appendStep(runId, {
            kind: 'final_answer',
            title: st(lang, 'ai-final-title', { 0: resolved.provider.name, 1: chosenModel }),
            outputExcerpt: finalText,
            tokens: Math.max(1, turn.usageTokens || Math.ceil(finalText.length / 4)),
          })
          // Auto-Snapshot milestone: Dojo run succeeded (captured before terminal status broadcast)
          try {
            const snapRes = await this.stores.snapshots.createCheckpoint(
              {
                memory: this.stores.memory,
                graph: this.stores.graph,
                skills: this.stores.skills,
              },
              {
                label: st(lang, 'ai-snapshot-label', { 0: initialRun.title }),
                milestone: 'dojo_run_succeeded',
                triggeredBy: runnerLabel,
                runId,
                sessionId: initialRun.sessionId,
                skillSlug: initialRun.skillSlug ?? null,
              },
            )
            if (snapRes.created) {
              this.hub.publish('snapshot_created', {
                snapshotId: snapRes.snapshot.id,
                milestone: 'dojo_run_succeeded',
                runId,
                stateRootHash: snapRes.snapshot.envelope.stateRootHash,
              })
            }
          } catch {
            // Never fail a completed Dojo run if optional checkpoint I/O encounters an error
          }

          await this.stores.runs.transition(runId, 'succeeded', {
            finalOutput: finalText,
          })
          this.hub.publish('run_updated', { runId, status: 'succeeded' })
          return
        }

        const toolResults: NormalizedToolResult[] = []

        for (const call of turn.toolCalls) {
          // A single provider response may contain more calls than the remaining budget.
          if (await stopIfLimited()) return
          stepCount += 1
          const toolName = call.name || 'unknown'
          const rawArgs = { ...call.args }
          delete rawArgs._context

          await this.stores.runs.appendStep(runId, {
            kind: 'tool_call',
            title: st(lang, 'ai-tool-call-title', { 0: toolName }),
            tool: toolName,
            argsSummary: JSON.stringify(rawArgs),
          })
          this.hub.publish('run_updated', { runId, status: 'running', stepCount })

          if (await stopIfLimited(false)) return
          const callStarted = Date.now()
          let mcpResult = await client.callTool({ name: toolName, arguments: rawArgs })
          let textOut = Array.isArray(mcpResult.content)
            ? mcpResult.content
                .map((item) => (typeof item === 'object' && item && 'text' in item ? String(item.text) : ''))
                .join('\n')
            : ''

          // Check if policy guard paused this call for operator approval
          const approvalMatch = /APPROVAL_REQUIRED:(apr_[a-z0-9_]+)/i.exec(textOut)
          if (mcpResult.isError && approvalMatch) {
            const approvalId = approvalMatch[1]!
            await this.stores.runs.appendStep(runId, {
              kind: 'approval_wait',
              title: st(lang, 'ai-approval-wait-title', { 0: toolName }),
              tool: toolName,
              approvalId,
              outputExcerpt: textOut,
            })
            await this.stores.runs.transition(runId, 'awaiting_approval', {
              pendingApprovalId: approvalId,
            })
            this.hub.publish('run_updated', { runId, status: 'awaiting_approval', pendingApprovalId: approvalId })

            const remMs = initialRun.maxDurationMs - (Date.now() - startedAtMs)
            const decision = await this.waitForApprovalDecision(approvalId, controller.signal, remMs)

            if (decision.decision === 'aborted') {
              await this.stores.runs.transition(runId, 'cancelled', {
                errorReason: st(lang, 'ai-approval-cancelled'),
              })
              this.hub.publish('run_updated', { runId, status: 'cancelled' })
              return
            }
            if (decision.decision === 'timeout') {
              await this.stores.runs.transition(runId, 'timed_out', {
                budgetExceeded: 'duration',
                errorReason: st(lang, 'ai-approval-timeout', { 0: approvalId }),
              })
              this.hub.publish('run_updated', { runId, status: 'timed_out' })
              return
            }

            await this.stores.runs.transition(runId, 'running', { pendingApprovalId: null })
            this.hub.publish('run_updated', { runId, status: 'running' })

            if (decision.decision === 'approved') {
              if (await stopIfLimited(false)) return
              // Re-invoke exact same args; PolicyStore consumes the parameter-hash-bound approval
              mcpResult = await client.callTool({ name: toolName, arguments: rawArgs })
              textOut = Array.isArray(mcpResult.content)
                ? mcpResult.content
                    .map((item) => (typeof item === 'object' && item && 'text' in item ? String(item.text) : ''))
                    .join('\n')
                : ''
            } else {
              textOut = decision.note
                ? st(lang, 'ai-operator-rejected-note', { 0: toolName, 1: decision.note })
                : st(lang, 'ai-operator-rejected', { 0: toolName })
            }
          }

          const callDuration = Date.now() - callStarted
          const estTokens = Math.max(1, Math.ceil(textOut.length / 4))
          const recentTraces = await this.stores.traces.read({
            sessionId: initialRun.sessionId,
            tool: toolName,
            limit: 1,
          })
          const matchedTraceId = recentTraces[0]?.id
          const afterCall = await this.stores.runs.appendStep(runId, {
            kind: mcpResult.isError ? 'error' : 'tool_result',
            title: mcpResult.isError
              ? st(lang, 'ai-tool-error-title', { 0: toolName })
              : st(lang, 'ai-tool-result-title', { 0: toolName }),
            tool: toolName,
            outputExcerpt: textOut,
            durationMs: callDuration,
            tokens: estTokens,
            ...(matchedTraceId ? { traceId: matchedTraceId } : {}),
          })
          tokensUsed = afterCall.tokensUsed
          this.hub.publish('run_updated', { runId, status: 'running' })

          toolResults.push({
            callId: call.id,
            name: toolName,
            isError: Boolean(mcpResult.isError),
            resultText: textOut.slice(0, 12_000),
          })
        }

        messages.push({
          role: 'tool_results',
          toolResults,
        })
      }
    } catch (error) {
      const latest = await this.stores.runs.get(runId)
      if (latest && !['succeeded', 'failed', 'cancelled', 'timed_out'].includes(latest.status)) {
        const cancelled = controller.signal.aborted || latest.status === 'cancelling'
        const timedOut = !cancelled && Date.now() - startedAtMs >= initialRun.maxDurationMs
        const finalState = cancelled ? 'cancelled' : timedOut ? 'timed_out' : 'failed'
        await this.stores.runs.transition(runId, finalState, {
          ...(timedOut ? { budgetExceeded: 'duration' as const } : {}),
          errorReason: timedOut ? st(lang, 'ai-duration-limit', { 0: initialRun.maxDurationMs }) : describeError(error),
        })
        this.hub.publish('run_updated', { runId, status: finalState })
      }
    } finally {
      this.controllers.delete(runId)
      this.runLangs.delete(runId)
      const finalRun = await this.stores.runs.get(runId).catch(() => null)
      const completed = finalRun && TERMINAL_RUN_STATUSES.has(finalRun.status)
      const calls = finalRun?.steps.filter(step => step.kind === 'tool_result' || (step.kind === 'error' && step.tool)) ?? []
      const failedTool = calls.some(step => step.kind === 'error')
      this.stores.traces.record({
        sessionId: initialRun.sessionId,
        agent: runnerLabel,
        kind: 'session-end',
        status: finalRun?.status === 'succeeded' && !failedTool ? 'ok' : 'error',
        ...(finalRun?.status !== 'succeeded'
          ? { error: (finalRun?.errorReason || `RUN_${(finalRun?.status ?? 'unknown').toUpperCase()}`).slice(0, 500) }
          : failedTool ? { error: 'TOOL_CALL_FAILED' } : {}),
        tokenId: initialRun.tokenId ?? null,
        durationMs: Date.now() - startedAtMs,
        meta: {
          runId,
          ...(completed && appliedSkillVersion && initialRun.skillSlug ? {
            skillSlug: initialRun.skillSlug, skillVersion: appliedSkillVersion, skillRunId: runId,
            calls: calls.length, cancelledByUser: finalRun.status === 'cancelled',
            budgetStop: finalRun.budgetExceeded === 'tokens',
            runLimit: finalRun.budgetExceeded,
            failedTool,
            callResultTokens: calls.map(step => step.tokens ?? 0),
          } : {}),
        },
        ...(completed && appliedSkillVersion ? { resultTokens: calls.reduce((sum, step) => sum + (step.tokens ?? 0), 0) } : {}),
      })
      await client?.close().catch(() => undefined)
      await mcpClose?.().catch(() => undefined)
    }
  }
}

/**
 * Evaluates a completed AgentRunRecord against deterministic assertions of an EvalSuite.
 */
export async function evaluateRunAgainstSuite(
  stores: UnifiedStores,
  suite: EvalSuite,
  run: AgentRunRecord,
  lang: ServerLang = 'pl',
): Promise<EvalRunRecord> {
  const sessionTraces = await stores.traces.read({ sessionId: run.sessionId, limit: 500 })
  const toolTraces = sessionTraces.filter((t) => t.kind === 'tool')
  const outcomes: EvalAssertionOutcome[] = []

  for (const assertion of suite.assertions) {
    if (assertion.kind === 'tool_called') {
      const matching = toolTraces.filter((t) => t.tool === assertion.target)
      outcomes.push({
        assertionId: assertion.id,
        kind: assertion.kind,
        description: assertion.description,
        passed: matching.length > 0,
        evidence:
          matching.length > 0
            ? st(lang, 'ai-eval-called', {
                0: assertion.target,
                1: matching.length,
                2: matching[0]!.id,
              })
            : st(lang, 'ai-eval-not-called', { 0: assertion.target, 1: run.sessionId }),
      })
    } else if (assertion.kind === 'no_tool_errors') {
      const errs = toolTraces.filter((t) => t.status === 'error')
      outcomes.push({
        assertionId: assertion.id,
        kind: assertion.kind,
        description: assertion.description,
        passed: errs.length === 0,
        evidence:
          errs.length === 0
            ? st(lang, 'ai-eval-no-errors', { 0: toolTraces.length })
            : st(lang, 'ai-eval-errors', {
                0: errs.length,
                1: errs[0]!.tool,
                2: (errs[0]!.error ?? '').slice(0, 120),
              }),
      })
    } else if (assertion.kind === 'output_contains') {
      const hay = (run.finalOutput ?? '').toLowerCase()
      const ok = hay.includes(assertion.target.toLowerCase())
      outcomes.push({
        assertionId: assertion.id,
        kind: assertion.kind,
        description: assertion.description,
        passed: ok,
        evidence: ok
          ? st(lang, 'ai-eval-contains', { 0: assertion.target })
          : st(lang, 'ai-eval-missing', { 0: assertion.target }),
      })
    } else if (assertion.kind === 'output_not_contains') {
      const hay = (run.finalOutput ?? '').toLowerCase()
      const ok = !hay.includes(assertion.target.toLowerCase())
      outcomes.push({
        assertionId: assertion.id,
        kind: assertion.kind,
        description: assertion.description,
        passed: ok,
        evidence: ok
          ? st(lang, 'ai-eval-not-contains', { 0: assertion.target })
          : st(lang, 'ai-eval-forbidden', { 0: assertion.target }),
      })
    } else if (assertion.kind === 'file_exists') {
      let exists = false
      try {
        const resolved = await resolveInsideReal(stores.config.workspaceDir, assertion.target)
        const st = await stat(resolved).catch(() => null)
        exists = Boolean(st && st.isFile())
      } catch {
        exists = false
      }
      outcomes.push({
        assertionId: assertion.id,
        kind: assertion.kind,
        description: assertion.description,
        passed: exists,
        evidence: exists
          ? st(lang, 'ai-eval-file-exists', { 0: assertion.target })
          : st(lang, 'ai-eval-file-missing', { 0: assertion.target }),
      })
    } else if (assertion.kind === 'max_tokens') {
      const cap = Number.parseInt(assertion.target, 10) || 10_000
      const ok = run.tokensUsed <= cap
      outcomes.push({
        assertionId: assertion.id,
        kind: assertion.kind,
        description: assertion.description,
        passed: ok,
        evidence: st(lang, 'ai-eval-tokens', { 0: run.tokensUsed, 1: cap }),
      })
    }
  }

  const passedCount = outcomes.filter((o) => o.passed).length
  const allPassed = run.status === 'succeeded' && passedCount === outcomes.length
  const durationMs =
    run.startedAt && run.finishedAt ? Math.max(0, Date.parse(run.finishedAt) - Date.parse(run.startedAt)) : 0

  const result = await stores.evals.recordResult({
    suiteId: suite.id,
    suiteName: suite.name,
    skillSlug: run.skillSlug ?? suite.targetSkillSlug,
    skillVersion: run.skillVersion ?? 'latest',
    runId: run.id,
    sessionId: run.sessionId,
    passed: allPassed,
    passedAssertions: passedCount,
    totalAssertions: outcomes.length,
    assertionOutcomes: outcomes,
    tokensUsed: run.tokensUsed,
    durationMs,
    stepsUsed: run.stepsUsed,
  })

  if (result.skillSlug) {
    await stores.graph.addEdge({
      fromKind: 'eval',
      fromId: result.id,
      toKind: 'skill',
      toId: result.skillSlug,
      relation: 'validates_skill',
      note: `${result.skillVersion}: ${result.passed ? 'PASS' : 'FAIL'} (${passedCount}/${outcomes.length})`,
      author: 'eval-engine',
    })
  }

  if (allPassed) {
    await stores.snapshots
      .createCheckpoint(
        {
          memory: stores.memory,
          graph: stores.graph,
          skills: stores.skills,
        },
        {
          label: st(lang, 'ai-eval-checkpoint', { 0: suite.name, 1: result.skillVersion }),
          milestone: 'eval_suite_passed',
          triggeredBy: 'eval-engine',
          runId: run.id,
          sessionId: run.sessionId,
          evalId: result.id,
          skillSlug: result.skillSlug ?? null,
        },
      )
      .catch(() => undefined)
  }

  return result
}

interface ReflectionSynthesisDraft {
  title: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  confidence: 'low' | 'medium' | 'high'
  observations: string[]
  rootCauseHypothesis: string
  proposals: Array<{
    kind: 'skill_patch' | 'memory_rule'
    targetName: string
    title: string
    rationale: string
    proposedDescription?: string
    proposedContent: string
  }>
  generatedBy: 'deterministic-analyzer' | 'gemini-reflection'
}

function buildDeterministicSessionReflection(
  sessionId: string,
  events: Array<{
    id: string
    ts: string
    kind: string
    tool?: string
    status: 'ok' | 'error'
    durationMs?: number
    tokens?: number
    args?: string
    error?: string
  }>,
  skills: Array<{ slug: string; name: string; description: string; latestVersion?: string }>,
  lang: ServerLang = 'pl',
): ReflectionSynthesisDraft {
  const toolEvents = events.filter((e) => e.kind === 'tool')
  const errorEvents = toolEvents.filter((e) => e.status === 'error')
  const totalCalls = toolEvents.length
  const totalErrors = errorEvents.length
  const totalTokens = toolEvents.reduce((acc, e) => acc + (e.tokens ?? 0), 0)
  const totalDurationMs = toolEvents.reduce((acc, e) => acc + (e.durationMs ?? 0), 0)
  const errorRatePct = totalCalls > 0 ? Math.round((totalErrors / totalCalls) * 100) : 0

  // Detect duplicate tool+args invocations
  const callCounts = new Map<string, { tool: string; args: string; count: number; tokens: number }>()
  for (const ev of toolEvents) {
    const tName = ev.tool ?? 'unknown'
    const tArgs = (ev.args ?? '{}').slice(0, 160)
    const key = `${tName}::${tArgs}`
    const prev = callCounts.get(key) ?? { tool: tName, args: tArgs, count: 0, tokens: 0 }
    prev.count += 1
    prev.tokens += ev.tokens ?? 0
    callCounts.set(key, prev)
  }
  const duplicates = Array.from(callCounts.values())
    .filter((d) => d.count > 1)
    .sort((a, b) => b.count - a.count)

  const observations: string[] = [
    st(lang, 'ai-refl-obs-events', {
      0: events.length,
      1: sessionId,
      2: totalCalls,
      3: totalErrors,
      4: errorRatePct,
    }),
    st(lang, 'ai-refl-obs-cost', { 0: totalTokens, 1: totalDurationMs }),
  ]

  for (const errEv of errorEvents.slice(0, 3)) {
    observations.push(
      st(lang, 'ai-refl-obs-error', {
        0: errEv.id,
        1: errEv.tool ?? errEv.kind,
        2: errEv.durationMs ?? 0,
        3: (errEv.error ?? st(lang, 'ai-no-message')).slice(0, 180),
      }),
    )
  }

  for (const dup of duplicates.slice(0, 2)) {
    observations.push(
      st(lang, 'ai-refl-obs-dup', {
        0: dup.count,
        1: dup.tool,
        2: dup.args.slice(0, 90),
        3: dup.tokens,
      }),
    )
  }

  const slowest = [...toolEvents].sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))[0]
  if (slowest && (slowest.durationMs ?? 0) > 0) {
    observations.push(
      st(lang, 'ai-refl-obs-slowest', {
        0: slowest.tool ?? slowest.kind,
        1: slowest.durationMs,
        2: slowest.tokens ?? 0,
        3: slowest.id,
      }),
    )
  }

  const severity: 'low' | 'medium' | 'high' | 'critical' =
    errorRatePct >= 50 || totalErrors >= 3
      ? 'critical'
      : totalErrors > 0
        ? 'high'
        : duplicates.length > 0 || totalTokens > 4000
          ? 'medium'
          : 'low'

  const confidence: 'low' | 'medium' | 'high' = totalCalls >= 3 ? 'high' : totalCalls >= 1 ? 'medium' : 'low'

  const rootCauseParts: string[] = []
  if (totalErrors > 0) {
    const firstErr = errorEvents[0]!
    rootCauseParts.push(
      st(lang, 'ai-refl-root-errors', {
        0: sessionId,
        1: firstErr.tool ?? 'unknown',
        2: totalErrors,
        3: (firstErr.error ?? '').slice(0, 140),
      }),
    )
  }
  if (duplicates.length > 0) {
    const topDup = duplicates[0]!
    rootCauseParts.push(
      st(lang, 'ai-refl-root-dups', { 0: topDup.tool, 1: topDup.count }),
    )
  }
  if (rootCauseParts.length === 0) {
    rootCauseParts.push(
      st(lang, 'ai-refl-root-clean', { 0: sessionId, 1: totalCalls, 2: totalTokens }),
    )
  }

  const proposals: ReflectionSynthesisDraft['proposals'] = [
    {
      kind: 'memory_rule',
      targetName: `rules/reflection-${sessionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`,
      title:
        totalErrors > 0
          ? st(lang, 'ai-refl-rule-title-errors', { 0: errorEvents[0]?.tool ?? st(lang, 'ai-mcp-tools') })
          : st(lang, 'ai-refl-rule-title-dups', { 0: sessionId }),
      rationale:
        totalErrors > 0
          ? st(lang, 'ai-refl-rule-why-errors', {
              0: totalErrors,
              1: sessionId,
              2: errorEvents[0]?.id ?? 'n/a',
            })
          : st(lang, 'ai-refl-rule-why-dups', { 0: totalCalls, 1: totalTokens, 2: sessionId }),
      proposedContent: [
        st(lang, 'ai-refl-content-head', { 0: sessionId }),
        st(lang, 'ai-refl-content-stats', { 0: totalCalls, 1: totalErrors, 2: totalTokens }),
        totalErrors > 0
          ? st(lang, 'ai-refl-content-fix-errors', { 0: errorEvents[0]?.tool ?? 'tool' })
          : st(lang, 'ai-refl-content-fix-dups'),
      ].join('\n'),
    },
  ]

  const targetSkill = skills[0]
  if (targetSkill) {
    proposals.push({
      kind: 'skill_patch',
      targetName: targetSkill.slug,
      title: st(lang, 'ai-refl-skill-title', { 0: targetSkill.name }),
      rationale: st(lang, 'ai-refl-skill-why', { 0: sessionId }),
      proposedDescription: targetSkill.description,
      proposedContent: [
        `# ${targetSkill.name}`,
        '',
        targetSkill.description,
        '',
        st(lang, 'ai-refl-skill-heading'),
        st(lang, 'ai-refl-skill-rule-1'),
        st(lang, 'ai-refl-skill-rule-2'),
        st(lang, 'ai-refl-skill-rule-3'),
      ].join('\n'),
    })
  }

  return {
    title:
      totalErrors > 0
        ? st(lang, 'ai-refl-title-errors', { 0: sessionId, 1: totalErrors })
        : duplicates.length > 0
          ? st(lang, 'ai-refl-title-dups', { 0: sessionId })
          : st(lang, 'ai-refl-title-clean', { 0: sessionId, 1: totalCalls }),
    severity,
    confidence,
    observations,
    rootCauseHypothesis: rootCauseParts.join(' '),
    proposals,
    generatedBy: 'deterministic-analyzer',
  }
}

/**
 * Generates a structured Post-Session Reflection Report from real session traces using the active AI inference provider,
 * with automatic fallback to the deterministic trace analyzer if no AI provider key is configured or if deterministic mode is selected.
 */
export async function generateSessionReflectionWithGemini(
  stores: UnifiedStores,
  sessionId: string,
  options?: {
    providerId?: string | null
    model?: string | null
    mode?: 'auto' | 'deterministic'
    lang?: ServerLang
  },
): Promise<ReflectionReport> {
  const lang: ServerLang = options?.lang ?? 'pl'
  const events = await stores.traces.read({ sessionId, limit: 300 })
  if (events.length === 0) {
    throw new Error(st(lang, 'ai-no-traces', { 0: sessionId }))
  }

  const skills = await stores.skills.list()
  const errorEvents = events.filter((e) => e.status === 'error')
  const toolEvents = events.filter((e) => e.kind === 'tool')
  const evidenceSource = (errorEvents.length > 0 ? errorEvents : toolEvents.length > 0 ? toolEvents : events).slice(0, 10)

  let synthesis: ReflectionSynthesisDraft

  if (options?.mode === 'deterministic') {
    synthesis = buildDeterministicSessionReflection(sessionId, events, skills, lang)
  } else {
    try {
      const resolved = await stores.inference.resolveActiveProvider(options?.providerId)
      const chosenModel = options?.model?.trim() || resolved.provider.defaultModel

      const traceDigest = toolEvents
        .slice(0, 40)
        .map(
          (e) =>
            `[${e.id}] ts=${e.ts} tool=${e.tool ?? e.kind} status=${e.status} durationMs=${e.durationMs ?? 0} tokens=${e.tokens ?? 0} args=${e.args ?? ''} ${e.error ? `ERROR=${e.error}` : ''}`,
        )
        .join('\n')

      const skillsDigest = skills
        .slice(0, 20)
        .map((s) => `- ${s.slug} (${s.latestVersion ?? 'v1'}): ${s.description}`)
        .join('\n')

      const prompt = [
        st(lang, 'ai-prompt-intro', { 0: sessionId }),
        st(lang, 'ai-prompt-critical'),
        st(lang, 'ai-prompt-rule-1'),
        st(lang, 'ai-prompt-rule-2'),
        st(lang, 'ai-prompt-rule-3'),
        st(lang, 'ai-prompt-rule-4'),
        '',
        st(lang, 'ai-prompt-skills'),
        skillsDigest || st(lang, 'ai-prompt-no-skills'),
        '',
        st(lang, 'ai-prompt-traces'),
        redactText(traceDigest),
      ].join('\n')

      const parsed = await generateStructuredJsonWithProvider<{
        title?: string
        severity?: 'low' | 'medium' | 'high' | 'critical'
        confidence?: 'low' | 'medium' | 'high'
        observations?: string[]
        rootCauseHypothesis?: string
        proposals?: Array<{
          kind: 'skill_patch' | 'memory_rule'
          targetName: string
          title: string
          rationale: string
          proposedDescription?: string
          proposedContent: string
        }>
      }>({
        provider: resolved.provider,
        apiKey: resolved.apiKey,
        model: chosenModel,
        systemInstruction: st(lang, 'ai-prompt-system'),
        prompt,
        allowLoopback: stores.inference.allowLoopback,
        timeoutMs: stores.config.inferenceTimeoutMs,
        geminiResponseSchema: {
          type: GEMINI_SCHEMA_TYPES.OBJECT,
          properties: {
            title: { type: GEMINI_SCHEMA_TYPES.STRING, description: st(lang, 'ai-schema-title') },
            severity: { type: GEMINI_SCHEMA_TYPES.STRING, enum: ['low', 'medium', 'high', 'critical'] },
            confidence: { type: GEMINI_SCHEMA_TYPES.STRING, enum: ['low', 'medium', 'high'] },
            observations: {
              type: GEMINI_SCHEMA_TYPES.ARRAY,
              items: { type: GEMINI_SCHEMA_TYPES.STRING },
              description: st(lang, 'ai-schema-observations'),
            },
            rootCauseHypothesis: {
              type: GEMINI_SCHEMA_TYPES.STRING,
              description: st(lang, 'ai-schema-root-cause'),
            },
            proposals: {
              type: GEMINI_SCHEMA_TYPES.ARRAY,
              items: {
                type: GEMINI_SCHEMA_TYPES.OBJECT,
                properties: {
                  kind: { type: GEMINI_SCHEMA_TYPES.STRING, enum: ['skill_patch', 'memory_rule'] },
                  targetName: { type: GEMINI_SCHEMA_TYPES.STRING, description: st(lang, 'ai-schema-target') },
                  title: { type: GEMINI_SCHEMA_TYPES.STRING },
                  rationale: { type: GEMINI_SCHEMA_TYPES.STRING },
                  proposedDescription: { type: GEMINI_SCHEMA_TYPES.STRING },
                  proposedContent: { type: GEMINI_SCHEMA_TYPES.STRING, description: st(lang, 'ai-schema-content') },
                },
                required: ['kind', 'targetName', 'title', 'rationale', 'proposedContent'],
              },
            },
          },
          required: ['title', 'severity', 'confidence', 'observations', 'rootCauseHypothesis', 'proposals'],
        },
      })

      synthesis = {
        title: parsed.title || st(lang, 'ai-refl-fallback-title', { 0: sessionId }),
        severity: parsed.severity ?? (errorEvents.length > 0 ? 'high' : 'low'),
        confidence: parsed.confidence ?? 'medium',
        observations: parsed.observations?.length
          ? parsed.observations
          : [st(lang, 'ai-refl-fallback-observations', { 0: events.length })],
        rootCauseHypothesis: parsed.rootCauseHypothesis || st(lang, 'ai-refl-fallback-root'),
        proposals: (parsed.proposals ?? []).slice(0, 3),
        generatedBy: 'gemini-reflection',
      }
    } catch {
      // Fallback to deterministic trace analyzer when no external LLM key is configured or provider fails
      synthesis = buildDeterministicSessionReflection(sessionId, events, skills, lang)
    }
  }

  const evidence = evidenceSource.map((t) => ({
    traceId: t.id,
    tool: t.tool ?? t.kind,
    ts: t.ts,
    status: t.status,
    rawExcerpt: t.error ?? t.args ?? st(lang, 'ai-trace-ok'),
    durationMs: t.durationMs ?? null,
    tokens: t.tokens ?? null,
  }))

  const report = await stores.reflections.create({
    sessionId,
    title: synthesis.title,
    severity: synthesis.severity,
    confidence: synthesis.confidence,
    verificationStatus: evidence.length > 0 ? 'hypothesis' : 'observation_only',
    observations: synthesis.observations,
    rootCauseHypothesis: synthesis.rootCauseHypothesis,
    evidence,
    proposals: synthesis.proposals,
    generatedBy: synthesis.generatedBy,
  })

  for (const ev of evidence) {
    await stores.graph.addEdge({
      fromKind: 'reflection',
      fromId: report.id,
      toKind: 'trace',
      toId: ev.traceId,
      relation: 'derived_from_trace',
      author: synthesis.generatedBy,
    })
  }

  if (isGeminiConfigured()) {
    await indexEntityEmbedding(stores, {
      kind: 'reflection',
      id: report.id,
      title: report.title,
      excerpt: report.rootCauseHypothesis.slice(0, 240),
      text: `${report.title}\n${report.observations.join('\n')}\n${report.rootCauseHypothesis}`,
    }).catch(() => undefined)
  }

  return report
}

export async function indexEntityEmbedding(
  stores: UnifiedStores,
  input: { kind: 'memory' | 'skill' | 'reflection'; id: string; title: string; excerpt: string; text: string },
): Promise<boolean> {
  if (!isGeminiConfigured()) return false
  const ai = await getGeminiClient()
  const res = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: [input.text.slice(0, 6000)],
  })
  const values = res.embeddings?.[0]?.values
  if (!Array.isArray(values) || values.length === 0) return false
  await stores.graph.upsertEmbedding({
    ref: nodeRef(input.kind, input.id),
    kind: input.kind,
    id: input.id,
    title: input.title,
    excerpt: input.excerpt,
    vector: values,
    updatedAt: new Date().toISOString(),
  })
  return true
}

export async function querySemanticEmbeddings(
  stores: UnifiedStores,
  query: string,
  limit = 8,
): Promise<{ usedEmbeddings: boolean; hits: Array<{ ref: string; kind: string; id: string; title: string; excerpt: string; similarity: number }> }> {
  if (!isGeminiConfigured()) {
    return { usedEmbeddings: false, hits: [] }
  }
  const existing = await stores.graph.loadEmbeddings()
  if (existing.length === 0) {
    return { usedEmbeddings: false, hits: [] }
  }
  const ai = await getGeminiClient()
  const res = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: [query.slice(0, 1000)],
  })
  const vec = res.embeddings?.[0]?.values
  if (!Array.isArray(vec) || vec.length === 0) {
    return { usedEmbeddings: false, hits: [] }
  }
  const hits = await stores.graph.semanticSearch(vec, limit)
  return { usedEmbeddings: true, hits }
}
