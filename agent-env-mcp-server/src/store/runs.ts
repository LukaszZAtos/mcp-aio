import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { redactText } from '../lib/redact.js'
import { withLock } from '../lib/lock.js'

export type AgentRunStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'cancelling'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'timed_out'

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

export interface AgentRunRecord {
  id: string
  idempotencyKey: string | null
  sessionId: string
  title: string
  prompt: string
  skillSlug: string | null
  skillVersion: string | null
  personaSlug?: string | null
  personaName?: string | null
  injectedPersonaPrompt?: string | null
  evalSuiteId: string | null
  providerId: string | null
  model: string | null
  allowedToolGroups: string[]
  status: AgentRunStatus
  runnerOwner?: { pid: number; instance: string }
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

interface RunsFile {
  version: 1
  runs: AgentRunRecord[]
}

const runnerInstance = randomBytes(12).toString('hex')
const MAX_STEPS_STORED = 120
const MAX_EXCERPT_CHARS = 2000

export class RunStore {
  private readonly file: string

  constructor(file: string) {
    this.file = file
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
  }

  private async loadAll(): Promise<AgentRunRecord[]> {
    const raw = await readTextFile(this.file)
    if (raw === null) return []
    let parsed: Partial<RunsFile> | null
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('Nieprawidłowy JSON w historii uruchomień agentów.')
    }
    if (parsed?.version !== 1 || !Array.isArray(parsed.runs) ||
        !parsed.runs.every(r => typeof r?.id === 'string' && Object.hasOwn(ALLOWED_TRANSITIONS, r.status) && Array.isArray(r.steps))) {
      throw new Error('Nieprawidłowa struktura historii uruchomień agentów.')
    }
    return parsed.runs
  }

  private async saveAll(runs: AgentRunRecord[]): Promise<void> {
    await this.init()
    let excess = runs.length - 300
    const retained = runs.filter(run => {
      if (excess <= 0 || !TERMINAL_RUN_STATUSES.has(run.status)) return true
      excess--
      return false
    })
    if (excess > 0) throw new Error('Osiągnięto limit 300 aktywnych uruchomień agentów.')
    const payload: RunsFile = { version: 1, runs: retained }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async recoverInterruptedRuns(): Promise<number> {
    return withLock(this.lockDir, 'runs', async () => {
      const runs = await this.loadAll()
      let recovered = 0
      for (const run of runs) {
        const owner = run.runnerOwner
        // Legacy records and externally managed runs have no verifiable owner.
        if (!owner || TERMINAL_RUN_STATUSES.has(run.status)) continue
        if (owner.pid === process.pid) {
          if (owner.instance === runnerInstance) continue
        } else {
          try {
            process.kill(owner.pid, 0)
            continue
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ESRCH') continue
          }
        }
        run.status = run.status === 'cancelling' ? 'cancelled' : 'failed'
        run.finishedAt = run.updatedAt = new Date().toISOString()
        run.errorReason = 'Przerwano proces obsługujący agenta. Nie ponowiono zadania automatycznie.'
        run.pendingApprovalId = null
        delete run.runnerOwner
        recovered++
      }
      if (recovered) await this.saveAll(runs)
      return recovered
    })
  }

  async list(limit = 50): Promise<AgentRunRecord[]> {
    await this.init()
    const all = await this.loadAll()
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, Math.max(1, Math.min(limit, 200)))
  }

  async get(id: string): Promise<AgentRunRecord | null> {
    const all = await this.loadAll()
    return all.find((r) => r.id === id) ?? null
  }

  async create(input: {
    managedByRunner?: boolean
    idempotencyKey?: string | null
    sessionId: string
    title: string
    prompt: string
    skillSlug?: string | null
    skillVersion?: string | null
    personaSlug?: string | null
    personaName?: string | null
    injectedPersonaPrompt?: string | null
    evalSuiteId?: string | null
    providerId?: string | null
    model?: string | null
    allowedToolGroups?: string[]
    maxSteps?: number
    maxDurationMs?: number
    maxTokenBudget?: number
  }): Promise<{ created: boolean; run: AgentRunRecord }> {
    return withLock(this.lockDir, 'runs', async () => {
      const all = await this.loadAll()
      const idem = input.idempotencyKey?.trim() || null
      if (idem) {
        const duplicate = all.find((r) => r.idempotencyKey === idem)
        if (duplicate) return { created: false, run: duplicate }
      }
      const now = new Date().toISOString()
      const run: AgentRunRecord = {
        id: `run_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        idempotencyKey: idem,
        sessionId: input.sessionId,
        title: redactText(input.title.trim() || input.prompt.trim().slice(0, 80)),
        prompt: redactText(input.prompt.trim()),
        skillSlug: input.skillSlug?.trim() || null,
        skillVersion: input.skillVersion?.trim() || null,
        personaSlug: input.personaSlug?.trim() || null,
        personaName: input.personaName?.trim() || null,
        injectedPersonaPrompt: input.injectedPersonaPrompt ? redactText(input.injectedPersonaPrompt.trim()) : null,
        evalSuiteId: input.evalSuiteId?.trim() || null,
        providerId: input.providerId?.trim() || null,
        model: input.model?.trim() || null,
        allowedToolGroups: input.allowedToolGroups?.length
          ? input.allowedToolGroups
          : ['memory', 'skills', 'files', 'tasks', 'traces', 'environment'],
        status: 'queued',
        ...(input.managedByRunner ? { runnerOwner: { pid: process.pid, instance: runnerInstance } } : {}),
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
      all.push(run)
      await this.saveAll(all)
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
      const all = await this.loadAll()
      const run = all.find((r) => r.id === id)
      if (!run) throw new Error(`Nie znaleziono procesu wykonania ${id}.`)
      if (!isValidRunTransition(run.status, nextStatus)) {
        throw new Error(`Niedozwolone przejście stanu procesu ${id}: ${run.status} -> ${nextStatus}.`)
      }
      const now = new Date().toISOString()
      run.status = nextStatus
      if (nextStatus === 'running' && !run.startedAt) run.startedAt = now
      if (patch?.pendingApprovalId !== undefined) run.pendingApprovalId = patch.pendingApprovalId
      if (TERMINAL_RUN_STATUSES.has(nextStatus)) {
        delete run.runnerOwner
        run.finishedAt = now
        run.pendingApprovalId = null
      }
      if (patch?.providerId !== undefined) run.providerId = patch.providerId
      if (patch?.model !== undefined) run.model = patch.model
      if (patch?.finalOutput !== undefined) {
        const clean = patch.finalOutput ? redactText(patch.finalOutput) : null
        run.finalOutput = clean && clean.length > 16_000 ? `${clean.slice(0, 16_000)}\n…[ucięto długi wynik]` : clean
      }
      if (patch?.errorReason !== undefined) run.errorReason = patch.errorReason ? redactText(patch.errorReason) : null
      if (patch?.budgetExceeded !== undefined) run.budgetExceeded = patch.budgetExceeded
      run.updatedAt = now
      await this.saveAll(all)
      return run
    })
  }

  async appendStep(
    id: string,
    step: Omit<AgentRunStep, 'index' | 'ts'>,
  ): Promise<AgentRunRecord> {
    return withLock(this.lockDir, 'runs', async () => {
      const all = await this.loadAll()
      const run = all.find((r) => r.id === id)
      if (!run) throw new Error(`Nie znaleziono procesu wykonania ${id}.`)
      const now = new Date().toISOString()
      const rawOut = step.outputExcerpt ? redactText(step.outputExcerpt) : undefined
      const isTruncated = Boolean(step.truncated || (rawOut && rawOut.length > MAX_EXCERPT_CHARS))
      const boundedOut = rawOut ? rawOut.slice(0, MAX_EXCERPT_CHARS) : undefined

      const entry: AgentRunStep = {
        index: (run.steps.at(-1)?.index ?? 0) + 1,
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
      await this.saveAll(all)
      return run
    })
  }
}
