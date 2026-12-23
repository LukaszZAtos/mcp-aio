import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from './fsx.js'
import { withLock } from './lock.js'

export type RunStepDomain = 'repo' | 'test' | 'file' | 'browser' | 'service'
export type RunStepStatus = 'not_run' | 'running' | 'passed' | 'failed' | 'skipped'
export type ResumableRunStatus =
  | 'not_started'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'budget_exceeded'
  | 'incomplete'

export interface ResumableRunStep {
  id: string
  title: string
  domain: RunStepDomain
  required: boolean
  status: RunStepStatus
  attemptKey: string | null
  evidence: string | null
  costMicroUsd: number
  updatedAt: string | null
}

export interface ResumableRunRecord {
  runId: string
  title: string
  projectId: string | null
  costBudgetMicroUsd: number | null
  spentMicroUsd: number
  status: ResumableRunStatus
  steps: ResumableRunStep[]
  createdAt: string
  updatedAt: string
}

export interface ResumePlan {
  runId: string
  status: ResumableRunStatus
  canResume: boolean
  reason: string
  completedStepIds: string[]
  failedStepIds: string[]
  notRunStepIds: string[]
  nextStep: ResumableRunStep | null
  remainingBudgetMicroUsd: number | null
}

interface RunsFileShape {
  version: 1
  runs: Record<string, ResumableRunRecord>
}

const MAX_RUNS = 200

function computeRunStatus(run: Pick<ResumableRunRecord, 'steps' | 'costBudgetMicroUsd' | 'spentMicroUsd'>): ResumableRunStatus {
  if (run.costBudgetMicroUsd !== null && run.spentMicroUsd > run.costBudgetMicroUsd) {
    return 'budget_exceeded'
  }
  const requiredSteps = run.steps.filter((s) => s.required)
  const pool = requiredSteps.length > 0 ? requiredSteps : run.steps

  if (run.steps.every((s) => s.status === 'not_run')) {
    return 'not_started'
  }
  if (pool.some((s) => s.status === 'failed')) {
    return 'failed'
  }
  if (pool.some((s) => s.status === 'running')) {
    return 'in_progress'
  }
  // A missing/not_run required step (or skipped required step) NEVER counts as completed.
  if (pool.every((s) => s.status === 'passed')) {
    return 'completed'
  }
  return 'incomplete'
}

export class ResumableRunStore {
  private readonly filePath: string
  private readonly locksDir: string

  constructor(private readonly homeDir: string) {
    this.filePath = join(homeDir, 'resumable-runs.json')
    this.locksDir = join(homeDir, '.locks')
  }

  private async loadUnlocked(): Promise<Record<string, ResumableRunRecord>> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return {}
    try {
      const parsed = JSON.parse(raw) as Partial<RunsFileShape>
      return parsed.runs && typeof parsed.runs === 'object' && !Array.isArray(parsed.runs)
        ? parsed.runs
        : {}
    } catch {
      return {}
    }
  }

  private async saveUnlocked(runs: Record<string, ResumableRunRecord>): Promise<void> {
    await ensureDir(this.homeDir)
    const keys = Object.keys(runs)
    if (keys.length > MAX_RUNS) {
      const sorted = keys.sort((a, b) => (runs[a]?.updatedAt ?? '').localeCompare(runs[b]?.updatedAt ?? ''))
      for (const oldKey of sorted.slice(0, keys.length - MAX_RUNS)) {
        delete runs[oldKey]
      }
    }
    const doc: RunsFileShape = { version: 1, runs }
    await writeFileAtomic(this.filePath, `${JSON.stringify(doc, null, 2)}\n`)
  }

  async list(limit = 50): Promise<ResumableRunRecord[]> {
    const runs = Object.values(await this.loadUnlocked())
    runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return runs.slice(0, Math.max(1, Math.min(limit, 200)))
  }

  async get(runId: string): Promise<ResumableRunRecord | null> {
    const runs = await this.loadUnlocked()
    return runs[runId] ?? null
  }

  async create(input: {
    title: string
    projectId?: string | null
    costBudgetMicroUsd?: number | null
    steps: Array<{
      id: string
      title: string
      domain: RunStepDomain
      required?: boolean
    }>
  }): Promise<ResumableRunRecord> {
    const seenIds = new Set<string>()
    const steps: ResumableRunStep[] = []
    for (const s of input.steps) {
      const id = s.id.trim()
      if (!id || seenIds.has(id)) {
        throw new Error(`Duplicate or empty step id "${s.id}".`)
      }
      seenIds.add(id)
      steps.push({
        id,
        title: s.title.trim().slice(0, 160),
        domain: s.domain,
        required: s.required ?? true,
        status: 'not_run',
        attemptKey: null,
        evidence: null,
        costMicroUsd: 0,
        updatedAt: null,
      })
    }
    if (steps.length === 0) {
      throw new Error('At least one step is required.')
    }

    const now = new Date().toISOString()
    const record: ResumableRunRecord = {
      runId: `rrun_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      title: input.title.trim().slice(0, 160),
      projectId: input.projectId?.trim() || null,
      costBudgetMicroUsd:
        typeof input.costBudgetMicroUsd === 'number' && Number.isFinite(input.costBudgetMicroUsd) && input.costBudgetMicroUsd >= 0
          ? Math.trunc(input.costBudgetMicroUsd)
          : null,
      spentMicroUsd: 0,
      status: 'not_started',
      steps,
      createdAt: now,
      updatedAt: now,
    }

    return withLock(this.locksDir, 'resumable-runs', async () => {
      const runs = await this.loadUnlocked()
      runs[record.runId] = record
      await this.saveUnlocked(runs)
      return record
    })
  }

  async checkpointStep(input: {
    runId: string
    stepId: string
    status: RunStepStatus
    evidence?: string | null
    costDeltaMicroUsd?: number
    attemptKey?: string | null
  }): Promise<{ run: ResumableRunRecord; step: ResumableRunStep; duplicateSkipped: boolean } | null> {
    return withLock(this.locksDir, 'resumable-runs', async () => {
      const runs = await this.loadUnlocked()
      const run = runs[input.runId]
      if (!run) return null

      const step = run.steps.find((s) => s.id === input.stepId)
      if (!step) {
        throw new Error(`Step "${input.stepId}" not found in run "${input.runId}".`)
      }

      const incomingAttempt = input.attemptKey?.trim() || null
      // Idempotency: skip duplicate attemptKey or re-applying passed on an already passed step.
      if (
        (incomingAttempt && step.attemptKey === incomingAttempt) ||
        (step.status === 'passed' && input.status === 'passed')
      ) {
        return { run, step, duplicateSkipped: true }
      }

      const delta =
        typeof input.costDeltaMicroUsd === 'number' && Number.isFinite(input.costDeltaMicroUsd) && input.costDeltaMicroUsd > 0
          ? Math.trunc(input.costDeltaMicroUsd)
          : 0
      const now = new Date().toISOString()

      step.status = input.status
      step.attemptKey = incomingAttempt ?? step.attemptKey
      step.evidence = input.evidence !== undefined ? (input.evidence?.slice(0, 500) ?? null) : step.evidence
      step.costMicroUsd += delta
      step.updatedAt = now
      run.spentMicroUsd += delta
      run.status = computeRunStatus(run)
      run.updatedAt = now

      await this.saveUnlocked(runs)
      return { run, step, duplicateSkipped: false }
    })
  }

  async getResumePlan(runId: string): Promise<ResumePlan | null> {
    const run = await this.get(runId)
    if (!run) return null

    const completedStepIds = run.steps.filter((s) => s.status === 'passed').map((s) => s.id)
    const failedStepIds = run.steps.filter((s) => s.status === 'failed').map((s) => s.id)
    const notRunStepIds = run.steps.filter((s) => s.status === 'not_run').map((s) => s.id)
    const remainingBudgetMicroUsd =
      run.costBudgetMicroUsd !== null ? run.costBudgetMicroUsd - run.spentMicroUsd : null

    if (run.status === 'budget_exceeded') {
      return {
        runId: run.runId,
        status: run.status,
        canResume: false,
        reason: 'cost_budget_exceeded',
        completedStepIds,
        failedStepIds,
        notRunStepIds,
        nextStep: null,
        remainingBudgetMicroUsd,
      }
    }

    if (run.status === 'completed') {
      return {
        runId: run.runId,
        status: run.status,
        canResume: false,
        reason: 'already_completed',
        completedStepIds,
        failedStepIds,
        notRunStepIds,
        nextStep: null,
        remainingBudgetMicroUsd,
      }
    }

    // Never re-run already-passed steps; resume from first failed/running/not_run step.
    const nextStep =
      run.steps.find((s) => s.status === 'failed') ??
      run.steps.find((s) => s.status === 'running') ??
      run.steps.find((s) => s.status === 'skipped' && s.required) ??
      run.steps.find((s) => s.status === 'not_run') ??
      null

    return {
      runId: run.runId,
      status: run.status,
      canResume: nextStep !== null,
      reason: nextStep ? `resume_at_${nextStep.status}` : 'no_remaining_steps',
      completedStepIds,
      failedStepIds,
      notRunStepIds,
      nextStep,
      remainingBudgetMicroUsd,
    }
  }
}
