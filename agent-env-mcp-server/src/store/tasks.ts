import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export const TASK_STATUSES = ['todo', 'doing', 'done', 'dropped'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

export interface Task {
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

export interface TaskFilter {
  status?: TaskStatus
  query?: string
  agent?: string
  limit?: number
}

interface TaskFile {
  version: 1
  tasks: Task[]
}

function newId(): string {
  return `t_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
}

function isStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value)
}

function normalize(record: unknown): Task | null {
  if (typeof record !== 'object' || record === null) return null
  const candidate = record as Partial<Task>
  if (typeof candidate.id !== 'string' || typeof candidate.title !== 'string' || !candidate.title.trim()) return null
  const now = new Date(0).toISOString()
  return {
    id: candidate.id,
    title: candidate.title.trim(),
    status: isStatus(candidate.status) ? candidate.status : 'todo',
    note: typeof candidate.note === 'string' ? candidate.note : '',
    agent: typeof candidate.agent === 'string' ? candidate.agent : 'unknown',
    createdAt: typeof candidate.createdAt === 'string' ? candidate.createdAt : now,
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : now,
  }
}

export function countTasks(tasks: Task[]): TaskCounts {
  const counts: TaskCounts = { total: tasks.length, todo: 0, doing: 0, done: 0, dropped: 0, open: 0 }
  for (const task of tasks) counts[task.status] += 1
  counts.open = counts.todo + counts.doing
  return counts
}

/**
 * One shared plan for every agent pointed at this environment: a single JSON
 * file, read-merge-written under a lock, so two sessions cannot lose a task.
 */
export class TaskStore {
  private readonly lockDir: string

  constructor(private readonly file: string) {
    this.lockDir = join(dirname(file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
  }

  private async read(): Promise<Task[]> {
    const raw = await readTextFile(this.file)
    if (raw === null) return []
    try {
      const parsed: unknown = JSON.parse(raw)
      const records = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as Partial<TaskFile>)?.tasks)
          ? (parsed as TaskFile).tasks
          : []
      return records
        .map((record) => normalize(record))
        .filter((task): task is Task => task !== null)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    } catch {
      return []
    }
  }

  private async write(tasks: Task[]): Promise<void> {
    const payload: TaskFile = { version: 1, tasks }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(filter: TaskFilter = {}): Promise<Task[]> {
    await this.init()
    const needle = filter.query?.trim().toLowerCase() ?? ''
    const matched = (await this.read()).filter((task) => {
      if (filter.status && task.status !== filter.status) return false
      if (filter.agent && task.agent !== filter.agent) return false
      if (needle && !`${task.title}\n${task.note}`.toLowerCase().includes(needle)) return false
      return true
    })
    return matched.slice(0, filter.limit ?? 200)
  }

  async counts(): Promise<TaskCounts> {
    await this.init()
    return countTasks(await this.read())
  }

  async get(id: string): Promise<Task | null> {
    const needle = id.trim()
    if (!needle) return null
    const tasks = await this.read()
    return tasks.find((task) => task.id === needle) ?? null
  }

  async add(input: { title: string; note?: string; status?: TaskStatus; agent: string }): Promise<Task> {
    await this.init()
    const title = input.title.trim()
    if (!title) throw new Error('A task needs a title.')
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.read()
      const now = new Date().toISOString()
      const task: Task = {
        id: newId(),
        title,
        status: input.status ?? 'todo',
        note: input.note?.trim() ?? '',
        agent: input.agent,
        createdAt: now,
        updatedAt: now,
      }
      tasks.push(task)
      await this.write(tasks)
      return task
    })
  }

  async update(
    id: string,
    patch: { title?: string; note?: string; status?: TaskStatus; agent: string },
  ): Promise<{ task: Task; before: Task } | null> {
    await this.init()
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.read()
      const index = tasks.findIndex((task) => task.id === id.trim())
      if (index < 0) return null
      const before = tasks[index]!
      const task: Task = {
        ...before,
        title: patch.title?.trim() || before.title,
        note: patch.note === undefined ? before.note : patch.note.trim(),
        status: patch.status ?? before.status,
        agent: patch.agent,
        updatedAt: new Date().toISOString(),
      }
      tasks[index] = task
      await this.write(tasks)
      return { task, before }
    })
  }

  async remove(id: string): Promise<Task | null> {
    await this.init()
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.read()
      const index = tasks.findIndex((task) => task.id === id.trim())
      if (index < 0) return null
      const [removed] = tasks.splice(index, 1)
      await this.write(tasks)
      return removed ?? null
    })
  }
}
