import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export const TASK_STATUSES = ['todo', 'doing', 'done', 'dropped'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

export interface TaskRecord {
  id: string
  title: string
  status: TaskStatus
  note: string
  agent: string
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
  version: 1
  tasks: TaskRecord[]
}

export class TaskStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async load(): Promise<TaskRecord[]> {
    const raw = await readTextFile(this.filePath)
    if (raw === null) return []
    let parsed: Partial<TasksFileShape> | null
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('Invalid JSON in tasks file.')
    }
    if (
      parsed?.version !== 1 ||
      !Array.isArray(parsed.tasks) ||
      !parsed.tasks.every((task) => typeof task?.id === 'string')
    ) {
      throw new Error('Invalid or unsupported task file.')
    }
    return parsed.tasks
  }

  private async persist(tasks: TaskRecord[]): Promise<void> {
    await writeFileAtomic(this.filePath, JSON.stringify({ version: 1, tasks }, null, 2))
  }

  async add(input: {
    title: string
    note?: string
    status?: TaskStatus
    agent?: string
  }): Promise<TaskRecord> {
    const title = input.title.trim()
    if (!title) throw new Error('Task title is required.')
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.load()
      const now = new Date().toISOString()
      const record: TaskRecord = {
        id: `tsk_${randomBytes(5).toString('hex')}`,
        title,
        status: input.status ?? 'todo',
        note: (input.note ?? '').trim(),
        agent: input.agent ?? 'agent',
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
    patch: { title?: string; status?: TaskStatus; note?: string; agent?: string },
  ): Promise<{ task: TaskRecord; before: TaskRecord } | null> {
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.load()
      const target = tasks.find((t) => t.id === id)
      if (!target) return null
      const before: TaskRecord = { ...target }
      if (patch.title !== undefined) {
        const title = patch.title.trim()
        if (!title) throw new Error('Task title is required.')
        target.title = title
      }
      if (patch.status !== undefined) target.status = patch.status
      if (patch.note !== undefined) target.note = patch.note.trim()
      if (patch.agent !== undefined) target.agent = patch.agent
      target.updatedAt = new Date().toISOString()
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

  async counts(): Promise<TaskCounts> {
    const tasks = await this.load()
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

  async remove(id: string): Promise<boolean> {
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.load()
      const next = tasks.filter((t) => t.id !== id)
      if (next.length === tasks.length) return false
      await this.persist(next)
      return true
    })
  }
}
