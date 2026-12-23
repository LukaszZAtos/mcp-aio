import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'
import { computeNextRunIso, validateCronExpression } from './automations.js'
import type { WorkstreamPriority } from './orchestrator.js'

export type DojoScheduleLastStatus = 'idle' | 'running' | 'succeeded' | 'failed' | 'skipped_paused' | 'skipped_budget'

export type DojoScheduleTriggerSource = 'cron_tick' | 'orchestrator_offline' | 'manual_ui' | 'mcp_tool'

export interface DojoScheduledTaskRecord {
  id: string
  name: string
  description: string
  cronExpr: string | null
  intervalMinutes: number
  enabled: boolean
  prompt: string
  skillSlug: string | null
  allowedToolGroups: string[]
  maxSteps: number
  maxTokenBudget: number
  providerId: string | null
  model: string | null
  projectId: string | null
  workstreamId: string | null
  priority: WorkstreamPriority
  registeredByAgent: string
  catchUpMissedRuns: boolean
  lastRunAt: string | null
  nextRunAt: string | null
  lastRunId: string | null
  lastStatus: DojoScheduleLastStatus
  lastError: string | null
  consecutiveFailures: number
  runCount: number
  offlineRunCount: number
  createdAt: string
  updatedAt: string
}

export interface DojoScheduleExecutionRecord {
  id: string
  taskId: string
  taskName: string
  projectId: string | null
  workstreamId: string | null
  triggerSource: DojoScheduleTriggerSource
  offlineExecution: boolean
  status: 'started' | 'succeeded' | 'failed' | 'skipped_paused' | 'skipped_budget'
  runId: string | null
  summary: string
  durationMs: number
  createdAt: string
}

interface DojoSchedulesFile {
  version: 1
  tasks: DojoScheduledTaskRecord[]
  executions: DojoScheduleExecutionRecord[]
}

const DEFAULT_DOJO_TOOL_GROUPS = ['environment', 'files', 'memory', 'skills', 'orchestrator', 'traces']

export class DojoScheduleStore {
  constructor(private readonly filePath: string) {}

  private get lockDir(): string {
    return join(dirname(this.filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async load(): Promise<DojoSchedulesFile> {
    const read = await readJsonStateFile(this.filePath, { store: 'dojo-schedules', requireObject: true })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, tasks: [], executions: [] }
    const parsed = read.value as Partial<DojoSchedulesFile>
    return {
      version: 1,
      tasks: Array.isArray(parsed.tasks)
        ? parsed.tasks.filter((t): t is DojoScheduledTaskRecord => typeof t?.id === 'string')
        : [],
      executions: Array.isArray(parsed.executions)
        ? parsed.executions.filter((e): e is DojoScheduleExecutionRecord => typeof e?.id === 'string')
        : [],
    }
  }

  private async save(data: DojoSchedulesFile): Promise<void> {
    await this.init()
    const trimmed: DojoSchedulesFile = {
      version: 1,
      tasks: data.tasks.slice(-150),
      executions: data.executions.slice(-400),
    }
    await writeFileAtomic(this.filePath, `${JSON.stringify(trimmed, null, 2)}\n`)
  }

  async listAll(projectIdFilter?: string): Promise<{
    tasks: DojoScheduledTaskRecord[]
    executions: DojoScheduleExecutionRecord[]
  }> {
    await this.init()
    const data = await this.load()
    const filter = projectIdFilter?.trim() || ''
    const tasks = filter ? data.tasks.filter((t) => t.projectId === filter) : data.tasks
    const executions = filter ? data.executions.filter((e) => e.projectId === filter) : data.executions
    return {
      tasks: [...tasks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      executions: [...executions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100),
    }
  }

  async getTask(id: string): Promise<DojoScheduledTaskRecord | null> {
    const data = await this.load()
    return data.tasks.find((t) => t.id === id) ?? null
  }

  async createTask(input: {
    name: string
    description?: string | null
    cronExpr?: string | null
    intervalMinutes?: number
    enabled?: boolean
    prompt: string
    skillSlug?: string | null
    allowedToolGroups?: string[]
    maxSteps?: number
    maxTokenBudget?: number
    providerId?: string | null
    model?: string | null
    projectId?: string | null
    workstreamId?: string | null
    priority?: WorkstreamPriority
    registeredByAgent: string
    catchUpMissedRuns?: boolean
    nextRunAtOverride?: string | null
  }): Promise<DojoScheduledTaskRecord> {
    const cronExpr = input.cronExpr?.trim() ? validateCronExpression(input.cronExpr) : null
    const intervalMinutes = Math.max(1, Math.min(input.intervalMinutes ?? 30, 10_080))
    const enabled = input.enabled ?? true
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const computedNext =
      input.nextRunAtOverride !== undefined
        ? input.nextRunAtOverride
        : computeNextRunIso({ intervalMinutes, cronExpr, enabled }, nowMs)

    return withLock(this.lockDir, 'dojo-scheduler', async () => {
      const data = await this.load()
      const task: DojoScheduledTaskRecord = {
        id: `dsched_${nowMs.toString(36)}${randomBytes(3).toString('hex')}`,
        name: redactText(input.name.trim()).slice(0, 120),
        description: redactText(input.description?.trim() ?? '').slice(0, 500),
        cronExpr,
        intervalMinutes,
        enabled,
        prompt: redactText(input.prompt.trim()).slice(0, 8000),
        skillSlug: input.skillSlug?.trim() || null,
        allowedToolGroups: input.allowedToolGroups?.length
          ? Array.from(new Set(input.allowedToolGroups))
          : [...DEFAULT_DOJO_TOOL_GROUPS],
        maxSteps: Math.max(2, Math.min(input.maxSteps ?? 8, 30)),
        maxTokenBudget: Math.max(1000, Math.min(input.maxTokenBudget ?? 24_000, 150_000)),
        providerId: input.providerId?.trim() || null,
        model: input.model?.trim() || null,
        projectId: input.projectId?.trim() || null,
        workstreamId: input.workstreamId?.trim() || null,
        priority: input.priority ?? 'normal',
        registeredByAgent: redactText(input.registeredByAgent.trim() || 'agent').slice(0, 100),
        catchUpMissedRuns: input.catchUpMissedRuns ?? true,
        lastRunAt: null,
        nextRunAt: computedNext,
        lastRunId: null,
        lastStatus: 'idle',
        lastError: null,
        consecutiveFailures: 0,
        runCount: 0,
        offlineRunCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      }
      data.tasks.push(task)
      await this.save(data)
      return task
    })
  }

  async updateTask(
    id: string,
    patch: {
      enabled?: boolean
      cronExpr?: string | null
      intervalMinutes?: number
      priority?: WorkstreamPriority
      projectId?: string | null
      workstreamId?: string | null
      prompt?: string
      nextRunAt?: string | null
    },
  ): Promise<DojoScheduledTaskRecord> {
    const validatedCron =
      patch.cronExpr !== undefined
        ? patch.cronExpr?.trim()
          ? validateCronExpression(patch.cronExpr)
          : null
        : undefined

    return withLock(this.lockDir, 'dojo-scheduler', async () => {
      const data = await this.load()
      const task = data.tasks.find((t) => t.id === id)
      if (!task) throw new Error(`No Dojo schedule task "${id}" found.`)

      const nowMs = Date.now()
      if (patch.enabled !== undefined) task.enabled = patch.enabled
      if (validatedCron !== undefined) task.cronExpr = validatedCron
      if (patch.intervalMinutes !== undefined) {
        task.intervalMinutes = Math.max(1, Math.min(patch.intervalMinutes, 10_080))
      }
      if (patch.priority !== undefined) task.priority = patch.priority
      if (patch.projectId !== undefined) task.projectId = patch.projectId?.trim() || null
      if (patch.workstreamId !== undefined) task.workstreamId = patch.workstreamId?.trim() || null
      if (patch.prompt !== undefined && patch.prompt.trim()) {
        task.prompt = redactText(patch.prompt.trim()).slice(0, 8000)
      }

      if (patch.nextRunAt !== undefined) {
        task.nextRunAt = patch.nextRunAt
      } else {
        task.nextRunAt = task.enabled
          ? computeNextRunIso(
              {
                intervalMinutes: task.intervalMinutes,
                cronExpr: task.cronExpr,
                enabled: true,
              },
              nowMs,
            )
          : null
      }

      task.updatedAt = new Date(nowMs).toISOString()
      await this.save(data)
      return task
    })
  }

  async deleteTask(id: string): Promise<{ id: string; deleted: boolean }> {
    return withLock(this.lockDir, 'dojo-scheduler', async () => {
      const data = await this.load()
      const idx = data.tasks.findIndex((t) => t.id === id)
      if (idx < 0) throw new Error(`No Dojo schedule task "${id}" found.`)
      data.tasks.splice(idx, 1)
      await this.save(data)
      return { id, deleted: true }
    })
  }

  async listDueTasks(nowMs = Date.now()): Promise<DojoScheduledTaskRecord[]> {
    const data = await this.load()
    return data.tasks.filter((task) => {
      if (!task.enabled) return false
      if (task.lastStatus === 'running') return false
      if (!task.nextRunAt) return false
      const nextMs = Date.parse(task.nextRunAt)
      return Number.isFinite(nextMs) && nextMs <= nowMs
    })
  }

  /**
   * Claims a task for one launch. Returns null when it is missing, already
   * running or, with onlyDue, no longer due, so two callers never both start it.
   */
  async markTaskStarted(
    taskId: string,
    nowMs = Date.now(),
    options: { onlyDue?: boolean; schedulerStartedAt?: number } = {},
  ): Promise<DojoScheduledTaskRecord | null> {
    return withLock(this.lockDir, 'dojo-scheduler', async () => {
      const data = await this.load()
      const task = data.tasks.find((t) => t.id === taskId)
      if (!task || task.lastStatus === 'running') return null
      if (options.onlyDue) {
        const dueMs = task.enabled && task.nextRunAt ? Date.parse(task.nextRunAt) : NaN
        if (!(dueMs <= nowMs)) return null
        // Missed while the server was down: wait for the next date instead.
        if (task.catchUpMissedRuns === false && options.schedulerStartedAt !== undefined && dueMs < options.schedulerStartedAt) {
          task.nextRunAt = computeNextRunIso(task, nowMs)
          task.updatedAt = new Date(nowMs).toISOString()
          await this.save(data)
          return null
        }
      }
      task.lastRunId = null
      const iso = new Date(nowMs).toISOString()
      task.lastStatus = 'running'
      task.lastRunAt = iso
      task.nextRunAt = task.enabled
        ? computeNextRunIso(
            {
              intervalMinutes: task.intervalMinutes,
              cronExpr: task.cronExpr,
              enabled: true,
            },
            nowMs,
          )
        : null
      task.updatedAt = iso
      await this.save(data)
      return task
    })
  }

  async recordExecutionStarted(input: {
    taskId: string
    runId: string | null
    triggerSource: DojoScheduleTriggerSource
    offlineExecution: boolean
    status: DojoScheduleExecutionRecord['status']
    summary: string
    durationMs?: number
  }): Promise<{
    task: DojoScheduledTaskRecord | null
    execution: DojoScheduleExecutionRecord
  }> {
    return withLock(this.lockDir, 'dojo-scheduler', async () => {
      const data = await this.load()
      const task = data.tasks.find((t) => t.id === input.taskId) ?? null
      const nowIso = new Date().toISOString()
      if (task) {
        task.runCount += 1
        if (input.offlineExecution && input.status !== 'skipped_paused' && input.status !== 'skipped_budget') {
          task.offlineRunCount += 1
        }
        if (input.runId) task.lastRunId = input.runId
        if (input.status === 'skipped_paused' || input.status === 'skipped_budget' || input.status === 'failed') {
          task.lastStatus = input.status
          task.lastError = redactText(input.summary).slice(0, 500)
          if (input.status === 'failed') task.consecutiveFailures += 1
        } else {
          task.lastStatus = 'running'
          task.lastError = null
        }
        task.updatedAt = nowIso
      }

      const execution: DojoScheduleExecutionRecord = {
        id: `dexec_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        taskId: input.taskId,
        taskName: task?.name ?? input.taskId,
        projectId: task?.projectId ?? null,
        workstreamId: task?.workstreamId ?? null,
        triggerSource: input.triggerSource,
        offlineExecution: input.offlineExecution,
        status: input.status,
        runId: input.runId,
        summary: redactText(input.summary).slice(0, 800),
        durationMs: Math.max(0, Math.round(input.durationMs ?? 0)),
        createdAt: nowIso,
      }
      data.executions.push(execution)
      await this.save(data)
      return { task, execution }
    })
  }

  /** Releases a claim whose process stopped before it recorded a run. */
  async failAbandonedStart(taskId: string, startedAt: string | null, summary: string): Promise<boolean> {
    return withLock(this.lockDir, 'dojo-scheduler', async () => {
      const data = await this.load()
      const task = data.tasks.find((t) => t.id === taskId)
      if (!task || task.lastStatus !== 'running' || task.lastRunId || task.lastRunAt !== startedAt) return false
      task.lastStatus = 'failed'
      task.lastError = summary
      task.consecutiveFailures += 1
      task.updatedAt = new Date().toISOString()
      await this.save(data)
      return true
    })
  }

  /** Records the outcome once. Returns false when there was nothing left to finish. */
  async finalizeExecutionByRunId(
    runId: string,
    outcome: {
      status: 'succeeded' | 'failed'
      summary: string
      durationMs: number
    },
  ): Promise<boolean> {
    return withLock(this.lockDir, 'dojo-scheduler', async () => {
      const data = await this.load()
      const nowIso = new Date().toISOString()
      const exec = data.executions.find((e) => e.runId === runId && e.status === 'started')
      const task = data.tasks.find((t) => t.lastRunId === runId && t.lastStatus === 'running')
      if (!exec && !task) return false
      if (exec) {
        exec.status = outcome.status
        exec.summary = redactText(outcome.summary).slice(0, 800)
        exec.durationMs = Math.max(0, Math.round(outcome.durationMs))
      }
      if (task) {
        task.lastStatus = outcome.status
        if (outcome.status === 'succeeded') {
          task.consecutiveFailures = 0
          task.lastError = null
        } else {
          task.consecutiveFailures += 1
          task.lastError = redactText(outcome.summary).slice(0, 500)
        }
        task.updatedAt = nowIso
      }
      await this.save(data)
      return true
    })
  }
}
