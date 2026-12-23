import { includeEvictions, type DailyUsage, type ActivityHistory } from './daily-usage.js'
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { redactText } from '../lib/redact.js'
import { withLock } from '../lib/lock.js'
import { AGENT_ID_PATTERNS } from './agent-control.js'
import { canAccessOwner, type OwnerAccess } from './access.js'

export type AgentRunStatus =
  'queued' | 'running' | 'awaiting_approval' | 'cancelling' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out'

export const TERMINAL_RUN_STATUSES: ReadonlySet<AgentRunStatus> = new Set([
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
])

const ALLOWED_TRANSITIONS: Record<AgentRunStatus, ReadonlySet<AgentRunStatus>> = {
  queued: new Set(['running', 'cancelling', 'cancelled', 'failed']),
  running: new Set(['awaiting_approval', 'cancelling', 'succeeded', 'failed', 'timed_out']),
  awaiting_approval: new Set(['running', 'cancelling', 'cancelled', 'failed', 'timed_out']),
  cancelling: new Set(['cancelled', 'failed', 'timed_out']),
  succeeded: new Set([]),
  failed: new Set([]),
  cancelled: new Set([]),
  timed_out: new Set([]),
}

export function isValidRunTransition(from: AgentRunStatus, to: AgentRunStatus): boolean {
  if (from === to) return true
  return ALLOWED_TRANSITIONS[from].has(to)
}

export interface AgentRunStep {
  index: number
  ts: string
  kind: 'thought' | 'tool_call' | 'approval_wait' | 'tool_result' | 'final_answer' | 'error' | 'system'
  title: string
  tool?: string
  argsSummary?: string
  outputExcerpt?: string
  truncated?: boolean
  durationMs?: number
  tokens?: number
  traceId?: string
  approvalId?: string
}

function quotaOwner(run: { sessionId: string; accountingAgentId?: string }): string | undefined {
  return run.accountingAgentId ?? (AGENT_ID_PATTERNS.agent.test(run.sessionId) ? run.sessionId : undefined)
}

export class RunAdmissionError extends Error {
  constructor(
    readonly code: 'AGENT_NOT_FOUND' | 'AGENT_DISABLED' | 'AGENT_LIMIT_EXCEEDED' | 'AGENT_USAGE_UNAVAILABLE',
    readonly resetsAt?: string,
  ) {
    super(code)
  }
}

export interface AgentRunRecord {
  /** Quota attribution only. Token ownership and session isolation remain independent. */
  accountingAgentId?: string
  id: string
  idempotencyKey: string | null
  sessionId: string
  /** R194: token that owns this run; null/missing means operator-only legacy data. */
  tokenId?: string | null
  title: string
  prompt: string
  skillSlug: string | null
  skillVersion: string | null
  autoSelectedSkill?: boolean
  personaSlug?: string | null
  personaName?: string | null
  injectedPersonaPrompt?: string | null
  trainingAssignmentId?: string
  evalSuiteId: string | null
  providerId: string | null
  model: string | null
  allowedToolGroups: string[]
  status: AgentRunStatus
  maxSteps: number
  maxDurationMs: number
  maxTokenBudget: number
  stepsUsed: number
  tokensUsed: number
  pendingApprovalId: string | null
  finalOutput: string | null
  errorReason: string | null
  budgetExceeded: 'steps' | 'duration' | 'tokens' | null
  steps: AgentRunStep[]
  createdAt: string
  startedAt: string | null
  updatedAt: string
  finishedAt: string | null
}

// Earlier swarm simulations wrote successful Dojo runs with two scripted
// tool steps. Require the complete signature so an ordinary title is harmless.
export function isLegacySwarmSimulation(run: AgentRunRecord): boolean {
  return run.status === 'succeeded' && run.sessionId?.startsWith('ses_swarm_') &&
    run.title?.startsWith('[Autonomous Swarm Wave #') &&
    run.finalOutput?.startsWith('Autonomiczny artefakt Wave #') === true &&
    run.steps?.[0]?.tool === 'orchestrator_sync' &&
    run.steps?.[1]?.tool === 'orchestrator_checkpoint_workstream'
}

interface RunsFile {
  evicted?: DailyUsage
  version: 1
  runs: AgentRunRecord[]
}

const MAX_STEPS_STORED = 120
const MAX_EXCERPT_CHARS = 2000

export class RunStore {
  private readonly file: string

  constructor(
    file: string,
    private readonly admit?: (run: AgentRunRecord, history: ActivityHistory<AgentRunRecord>) => Promise<void>,
  ) {
    this.file = file
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
  }

  private async loadState(): Promise<RunsFile> {
    const read = await readJsonStateFile(this.file, { store: 'runs', requireObject: true })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, runs: [] }
    const parsed = read.value as Partial<RunsFile>
    if (!Array.isArray(parsed.runs)) throw new Error('Invalid runs store')
    const runs = parsed.runs.filter((r): r is AgentRunRecord => typeof r?.id === 'string' && typeof r?.status === 'string')
    return { version: 1, runs, evicted: parsed.evicted }
  }

  private async saveAll({ runs, evicted }: RunsFile): Promise<void> {
    await this.init()
    const payload: RunsFile = {
      version: 1, runs: runs.slice(-300),
      evicted: includeEvictions(evicted, runs.slice(0, -300), run =>
        [run.createdAt ?? run.updatedAt, run.accountingAgentId ?? run.sessionId, run.personaName ?? '', 1]),
    }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  /** Internal activity accounting includes all retained runs, independent of UI pagination. */
  async listForActivity(): Promise<ActivityHistory<AgentRunRecord>> {
    const { runs, evicted } = await this.loadState()
    return { records: runs, evicted }
  }

  // Exclude synthetic evidence before pagination. Raw audit and quota history
  // remain available through get(), listForActivity() and explicit history reads.
  private async visibleRuns(access: OwnerAccess | undefined, mode: 'measured' | 'history'): Promise<AgentRunRecord[]> {
    await this.init()
    const all = (await this.loadState()).runs.filter((r) =>
      canAccessOwner(r.tokenId, access) && (mode === 'history' || !isLegacySwarmSimulation(r)))
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async list(limit = 50, access?: OwnerAccess, mode: 'measured' | 'history' = 'measured'): Promise<AgentRunRecord[]> {
    return (await this.visibleRuns(access, mode)).slice(0, Math.max(1, Math.min(limit, 200)))
  }

  /** Resolve both selections from the same measured snapshot as the recent list. */
  async listForComparison(selectedIds: ReadonlySet<string>): Promise<AgentRunRecord[]> {
    const runs = await this.visibleRuns(undefined, 'measured')
    return runs.filter((run, index) => index < 100 || selectedIds.has(run.id))
  }

  /** Preserve the Guardian's recent history window without dropping older live runs. */
  async listForGuardian(): Promise<AgentRunRecord[]> {
    const runs = await this.visibleRuns(undefined, 'measured')
    return runs.filter((run, index) => index < 80 || run.status === 'running')
  }

  /** Count all retained, visible runs from the same snapshot as the dashboard rows. */
  async overview(access: OwnerAccess) {
    const runs = await this.visibleRuns(access, 'measured')
    return {
      total: runs.length,
      active: runs.filter(r => ['queued', 'running', 'awaiting_approval', 'cancelling'].includes(r.status)).length,
      recent: runs.slice(0, 6),
      sessionIds: access.operator ? [] : runs.map(r => r.sessionId),
    }
  }

  async get(id: string, access?: OwnerAccess): Promise<AgentRunRecord | null> {
    const all = (await this.loadState()).runs
    const run = all.find((r) => r.id === id) ?? null
    return run && canAccessOwner(run.tokenId, access) ? run : null
  }

  async create(input: {
    accountingAgentId?: string
    idempotencyKey?: string | null
    sessionId: string
    tokenId?: string | null
    title: string
    prompt: string
    skillSlug?: string | null
    skillVersion?: string | null
    autoSelectedSkill?: boolean
    personaSlug?: string | null
    personaName?: string | null
    injectedPersonaPrompt?: string | null
    trainingAssignmentId?: string
    evalSuiteId?: string | null
    providerId?: string | null
    model?: string | null
    allowedToolGroups?: string[]
    maxSteps?: number
    maxDurationMs?: number
    maxTokenBudget?: number
  }): Promise<{ created: boolean; run: AgentRunRecord }> {
    return withLock(this.lockDir, 'runs', async () => {
      const state = await this.loadState()
      const all = state.runs
      const idem = input.idempotencyKey?.trim() || null
      const ownerTokenId = input.tokenId ?? null
      const accountingAgentId = quotaOwner(input)
      if (idem) {
        const duplicate = all.find((r) =>
          r.idempotencyKey === idem && (r.tokenId ?? null) === ownerTokenId &&
          quotaOwner(r) === accountingAgentId && r.trainingAssignmentId === input.trainingAssignmentId &&
          (!input.trainingAssignmentId || r.evalSuiteId === input.evalSuiteId))
        if (duplicate) return { created: false, run: duplicate }
      }
      const now = new Date().toISOString()
      const run: AgentRunRecord = {
        id: `run_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        idempotencyKey: idem,
        sessionId: input.sessionId,
        ...(accountingAgentId ? { accountingAgentId } : {}),
        tokenId: ownerTokenId,
        title: redactText(input.title.trim() || input.prompt.trim().slice(0, 80)),
        prompt: redactText(input.prompt.trim()),
        skillSlug: input.skillSlug?.trim() || null,
        skillVersion: input.skillVersion?.trim() || null,
        ...(input.autoSelectedSkill ? { autoSelectedSkill: true } : {}),
        personaSlug: input.personaSlug?.trim() || null,
        personaName: input.personaName?.trim() || null,
        injectedPersonaPrompt: input.injectedPersonaPrompt ? redactText(input.injectedPersonaPrompt.trim()) : null,
        ...(input.trainingAssignmentId ? { trainingAssignmentId: input.trainingAssignmentId } : {}),
        evalSuiteId: input.evalSuiteId?.trim() || null,
        providerId: input.providerId?.trim() || null,
        model: input.model?.trim() || null,
        allowedToolGroups: input.allowedToolGroups?.length
          ? input.allowedToolGroups
          : ['memory', 'skills', 'files', 'tasks', 'traces', 'environment'],
        status: 'queued',
        maxSteps: Math.max(1, Math.min(input.maxSteps ?? 8, 25)),
        maxDurationMs: Math.max(5_000, Math.min(input.maxDurationMs ?? 90_000, 300_000)),
        maxTokenBudget: Math.max(500, Math.min(input.maxTokenBudget ?? 32_000, 200_000)),
        stepsUsed: 0,
        tokensUsed: 0,
        pendingApprovalId: null,
        finalOutput: null,
        errorReason: null,
        budgetExceeded: null,
        steps: [],
        createdAt: now,
        startedAt: null,
        updatedAt: now,
        finishedAt: null,
      }
      // Admit and enqueue under the same cross-process lock. A retry above
      // returns its original run even when the last available slot is taken.
      if (input.accountingAgentId && !this.admit) throw new RunAdmissionError('AGENT_USAGE_UNAVAILABLE')
      await this.admit?.(run, { records: all, evicted: state.evicted })
      all.push(run)
      await this.saveAll(state)
      return { created: true, run }
    })
  }

  async transition(
    id: string,
    nextStatus: AgentRunStatus,
    patch?: {
      pendingApprovalId?: string | null
      finalOutput?: string | null
      errorReason?: string | null
      budgetExceeded?: 'steps' | 'duration' | 'tokens' | null
      providerId?: string | null
      model?: string | null
    },
  ): Promise<AgentRunRecord> {
    return withLock(this.lockDir, 'runs', async () => {
      const state = await this.loadState()
      const all = state.runs
      const run = all.find((r) => r.id === id)
      if (!run) throw new Error(`No execution process ${id} found.`)
      if (!isValidRunTransition(run.status, nextStatus)) {
        throw new Error(`Disallowed process state transition for ${id}: ${run.status} -> ${nextStatus}.`)
      }
      const now = new Date().toISOString()
      run.status = nextStatus
      if (nextStatus === 'running' && !run.startedAt) run.startedAt = now
      if (TERMINAL_RUN_STATUSES.has(nextStatus)) {
        run.finishedAt = now
        run.pendingApprovalId = null
      }
      if (patch?.pendingApprovalId !== undefined) run.pendingApprovalId = patch.pendingApprovalId
      if (patch?.providerId !== undefined) run.providerId = patch.providerId
      if (patch?.model !== undefined) run.model = patch.model
      if (patch?.finalOutput !== undefined) {
        const clean = patch.finalOutput ? redactText(patch.finalOutput) : null
        run.finalOutput =
          clean && clean.length > 16_000 ? `${clean.slice(0, 16_000)}\n...[long output truncated]` : clean
      }
      if (patch?.errorReason !== undefined) run.errorReason = patch.errorReason ? redactText(patch.errorReason) : null
      if (patch?.budgetExceeded !== undefined) run.budgetExceeded = patch.budgetExceeded
      run.updatedAt = now
      await this.saveAll(state)
      return run
    })
  }

  /**
   * Close runs that no process works on any more. The queue and the loops live
   * in memory, so a run left open by an earlier process can never finish.
   */
  async failAbandoned(now = Date.now(), graceMs = 60 * 60_000): Promise<string[]> {
    const { runs } = await this.loadState()
    const abandoned = (run: AgentRunRecord) => !TERMINAL_RUN_STATUSES.has(run.status) &&
      now - Date.parse(run.updatedAt) > graceMs + (run.maxDurationMs || 0)
    if (!runs.some(abandoned)) return []
    return withLock(this.lockDir, 'runs', async () => {
      const state = await this.loadState()
      const closed = state.runs.filter(abandoned)
      const at = new Date(now).toISOString()
      for (const run of closed) {
        run.errorReason = `The run was left ${run.status} by an earlier server process and never finished. Start it again.`
        run.status = 'failed'
        run.finishedAt = at
        run.updatedAt = at
        run.pendingApprovalId = null
      }
      if (closed.length) await this.saveAll(state)
      return closed.map(run => run.id)
    })
  }

  async appendStep(id: string, step: Omit<AgentRunStep, 'index' | 'ts'>): Promise<AgentRunRecord> {
    return withLock(this.lockDir, 'runs', async () => {
      const state = await this.loadState()
      const all = state.runs
      const run = all.find((r) => r.id === id)
      if (!run) throw new Error(`No execution process ${id} found.`)
      const now = new Date().toISOString()
      const rawOut = step.outputExcerpt ? redactText(step.outputExcerpt) : undefined
      const isTruncated = Boolean(step.truncated || (rawOut && rawOut.length > MAX_EXCERPT_CHARS))
      const boundedOut = rawOut ? rawOut.slice(0, MAX_EXCERPT_CHARS) : undefined

      const entry: AgentRunStep = {
        index: run.steps.length + 1,
        ts: now,
        kind: step.kind,
        title: redactText(step.title),
        ...(step.tool ? { tool: step.tool } : {}),
        ...(step.argsSummary ? { argsSummary: redactText(step.argsSummary).slice(0, 500) } : {}),
        ...(boundedOut !== undefined ? { outputExcerpt: boundedOut } : {}),
        ...(isTruncated ? { truncated: true } : {}),
        ...(step.durationMs !== undefined ? { durationMs: step.durationMs } : {}),
        ...(step.tokens !== undefined ? { tokens: step.tokens } : {}),
        ...(step.traceId ? { traceId: step.traceId } : {}),
        ...(step.approvalId ? { approvalId: step.approvalId } : {}),
      }

      if (run.steps.length >= MAX_STEPS_STORED) {
        run.steps.shift()
      }
      run.steps.push(entry)
      if (step.kind === 'tool_call') run.stepsUsed += 1
      if (typeof step.tokens === 'number' && step.tokens > 0) run.tokensUsed += step.tokens
      run.updatedAt = now
      await this.saveAll(state)
      return run
    })
  }
}
