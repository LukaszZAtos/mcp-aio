import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { assertKnownSchema, STORE_SCHEMA_VERSION } from './schema.js'

export const TASK_STATUSES = ['todo', 'doing', 'done', 'dropped'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

export interface TaskRecord {
  id: string
  title: string
  status: TaskStatus
  note: string
  agent: string
  /** Creating session, or the first known session for a legacy task. */
  sessionId?: string
  createdAt: string
  updatedAt: string
}

export interface TaskCounts {
  total: number
  todo: number
  doing: number
  done: number
  dropped: number
  open: number
}

interface TasksFileShape {
  schemaVersion: number
  version: 1
  tasks: TaskRecord[]
}

function isTasksFile(value: unknown): boolean {
  return Array.isArray((value as Partial<TasksFileShape>).tasks)
}

export class TaskConflictError extends Error {
  constructor() {
    super('TASK_CONFLICT: This task changed. Read the current task before retrying.')
  }
}

export class TaskStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await readJsonStateFile(this.filePath, { store: 'tasks', requireObject: true, validate: isTasksFile })
  }

  private async load(): Promise<TaskRecord[]> {
    const read = await readJsonStateFile(this.filePath, { store: 'tasks', requireObject: true, validate: isTasksFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    const parsed = read.value as Partial<TasksFileShape>
    assertKnownSchema(parsed, join('store', 'tasks.json'))
    return Array.isArray(parsed.tasks) ? parsed.tasks : []
  }

  private async persist(tasks: TaskRecord[]): Promise<void> {
    await writeFileAtomic(
      this.filePath,
      JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, tasks }, null, 2),
    )
  }

  async add(input: {
    title: string
    note?: string
    status?: TaskStatus
    agent?: string
    sessionId?: string
  }): Promise<TaskRecord> {
    const title = input.title.trim()
    if (!title) throw new Error('Task title is required.')
    const note = (input.note ?? '').trim()
    const status = input.status ?? 'todo'
    const agent = input.agent ?? 'agent'
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.load()
      // A repeated save of the same plan step returns the existing record: no
      // duplicate and no changed timestamps or ID.
      const existing = tasks.find(
        (t) => t.title === title && t.note === note && t.status === status && t.agent === agent,
      )
      if (existing) return existing
      const now = new Date().toISOString()
      const record: TaskRecord = {
        id: `tsk_${randomBytes(5).toString('hex')}`,
        title,
        status,
        note,
        agent,
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        createdAt: now,
        updatedAt: now,
      }
      tasks.unshift(record)
      await this.persist(tasks)
      return record
    })
  }

  async update(
    id: string,
    patch: { expectedUpdatedAt?: string; title?: string; status?: TaskStatus; note?: string; agent?: string; sessionId?: string },
  ): Promise<{ task: TaskRecord; before: TaskRecord } | null> {
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.load()
      const target = tasks.find((t) => t.id === id)
      if (!target) return null
      if (patch.expectedUpdatedAt !== undefined && patch.expectedUpdatedAt !== target.updatedAt) {
        throw new TaskConflictError()
      }
      const before: TaskRecord = { ...target }
      let changed = false
      if (patch.title !== undefined) {
        const title = patch.title.trim()
        if (!title) throw new Error('Task title is required.')
        if (title !== target.title) {
          target.title = title
          changed = true
        }
      }
      if (patch.status !== undefined && patch.status !== target.status) {
        target.status = patch.status
        changed = true
      }
      if (patch.note !== undefined) {
        const note = patch.note.trim()
        if (note !== target.note) {
          target.note = note
          changed = true
        }
      }
      if (patch.agent !== undefined && patch.agent !== target.agent) {
        target.agent = patch.agent
        changed = true
      }
      if (!changed) return { task: { ...target }, before }
      if (patch.sessionId && !target.sessionId) target.sessionId = patch.sessionId
      // Keep revisions distinct even within one millisecond or after clock rollback.
      const prior = Date.parse(target.updatedAt)
      target.updatedAt = new Date(Math.max(Date.now(), Number.isFinite(prior) ? prior + 1 : 0)).toISOString()
      await this.persist(tasks)
      return { task: { ...target }, before }
    })
  }

  async list(options?: { status?: TaskStatus; limit?: number }): Promise<TaskRecord[]> {
    const tasks = await this.load()
    const filtered = options?.status ? tasks.filter((t) => t.status === options.status) : tasks
    filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return filtered.slice(0, options?.limit ?? 200)
  }

  async overview(sessionIds: ReadonlySet<string> | null = null): Promise<{
    recent: TaskRecord[]; openTasks: TaskRecord[]; counts: TaskCounts
  }> {
    const all = await this.load()
    // Apply visibility and count every status before limiting either list.
    const tasks = sessionIds === null ? all : all.filter(t => t.sessionId && sessionIds.has(t.sessionId))
    const counts = this.countByStatus(tasks)
    tasks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    const openTasks: TaskRecord[] = []
    for (const task of tasks) {
      if (task.status === 'todo' || task.status === 'doing') openTasks.push(task)
      if (openTasks.length === 8) break
    }
    return { recent: tasks.slice(0, 100), openTasks, counts }
  }

  async counts(): Promise<TaskCounts> {
    return this.countByStatus(await this.load())
  }

  private countByStatus(tasks: TaskRecord[]): TaskCounts {
    const todo = tasks.filter((t) => t.status === 'todo').length
    const doing = tasks.filter((t) => t.status === 'doing').length
    const done = tasks.filter((t) => t.status === 'done').length
    const dropped = tasks.filter((t) => t.status === 'dropped').length
    return {
      total: tasks.length,
      todo,
      doing,
      done,
      dropped,
      open: todo + doing,
    }
  }

  async remove(id: string, expectedUpdatedAt?: string): Promise<boolean> {
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.load()
      const index = tasks.findIndex(task => task.id === id)
      if (index < 0) return false
      if (expectedUpdatedAt !== undefined && tasks[index]!.updatedAt !== expectedUpdatedAt) {
        throw new TaskConflictError()
      }
      tasks.splice(index, 1)
      await this.persist(tasks)
      return true
    })
  }
}
