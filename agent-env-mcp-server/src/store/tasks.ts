import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { assertKnownSchema, documentSchemaVersion, STORE_SCHEMA_VERSION } from './schema.js'
import { withLock } from '../lib/lock.js'

export const TASK_STATUSES = ['todo', 'doing', 'done', 'dropped'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

export interface TaskLease {
  /** Agent label that holds the task. The label is the identity across processes. */
  owner: string
  sessionId: string | null
  ttlMinutes: number
  claimedAt: string
  renewedAt: string
  expiresAt: string
}

/** A lease as a reader sees it: still valid, or expired and open to a takeover. */
export interface TaskLeaseView extends TaskLease {
  active: boolean
  expired: boolean
  secondsLeft: number
}

export interface Task {
  id: string
  title: string
  status: TaskStatus
  note: string
  agent: string
  createdAt: string
  updatedAt: string
  lease: TaskLease | null
}

export type ClaimOutcome = 'claimed' | 'renewed' | 'took-over'

export interface ClaimResult {
  /** Null when there is no task with that id. */
  task: Task | null
  /** Someone else holds an unexpired lease; nothing was written. */
  heldBy: TaskLease | null
  outcome: ClaimOutcome | null
  /** The owner whose lease had expired when this claim took the task over. */
  previousOwner: string | null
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
  schemaVersion: number
  version: 1
  tasks: Task[]
}

function newId(): string {
  return `t_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
}

function isStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value)
}

function normalizeLease(value: unknown): TaskLease | null {
  if (typeof value !== 'object' || value === null) return null
  const candidate = value as Partial<TaskLease>
  if (typeof candidate.owner !== 'string' || !candidate.owner.trim()) return null
  if (typeof candidate.expiresAt !== 'string' || Number.isNaN(Date.parse(candidate.expiresAt))) return null
  const now = new Date(0).toISOString()
  return {
    owner: candidate.owner.trim(),
    sessionId: typeof candidate.sessionId === 'string' && candidate.sessionId.trim() ? candidate.sessionId.trim() : null,
    ttlMinutes: typeof candidate.ttlMinutes === 'number' && Number.isFinite(candidate.ttlMinutes) && candidate.ttlMinutes > 0 ? candidate.ttlMinutes : 30,
    claimedAt: typeof candidate.claimedAt === 'string' ? candidate.claimedAt : now,
    renewedAt: typeof candidate.renewedAt === 'string' ? candidate.renewedAt : now,
    expiresAt: candidate.expiresAt,
  }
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
    lease: normalizeLease(candidate.lease),
  }
}

/** `active` is the only field a caller has to trust; the rest explains it. */
export function leaseView(lease: TaskLease | null, now = Date.now()): TaskLeaseView | null {
  if (!lease) return null
  const expiresMs = Date.parse(lease.expiresAt)
  const active = expiresMs > now
  return {
    ...lease,
    active,
    expired: !active,
    secondsLeft: active ? Math.max(0, Math.round((expiresMs - now) / 1000)) : 0,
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
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return []
    }
    if (!Array.isArray(parsed) && parsed && typeof parsed === 'object' && documentSchemaVersion(parsed) !== null) {
      assertKnownSchema(parsed, this.file)
    }
    const records = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as Partial<TaskFile>)?.tasks)
        ? (parsed as TaskFile).tasks
        : []
    return records
      .map((record) => normalize(record))
      .filter((task): task is Task => task !== null)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  }

  private async write(tasks: Task[]): Promise<void> {
    const payload: TaskFile = { schemaVersion: STORE_SCHEMA_VERSION, version: 1, tasks }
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
        lease: null,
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
        // Marking a task done or dropped also lets the lease go: the work is over.
        lease: patch.status === 'done' || patch.status === 'dropped' ? null : before.lease,
      }
      tasks[index] = task
      await this.write(tasks)
      return { task, before }
    })
  }

  /**
   * Take a task for a while. A live lease owned by somebody else is never
   * broken: the caller gets `heldBy` instead. An expired lease is taken over,
   * and the caller learns whose it was.
   */
  async claim(
    id: string,
    options: { owner: string; sessionId: string | null; ttlMinutes: number },
  ): Promise<ClaimResult> {
    await this.init()
    const empty: ClaimResult = { task: null, heldBy: null, outcome: null, previousOwner: null }
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.read()
      const index = tasks.findIndex((task) => task.id === id.trim())
      if (index < 0) return empty
      const before = tasks[index]!
      const now = new Date()
      const lease = before.lease
      if (lease && Date.parse(lease.expiresAt) > now.getTime() && lease.owner !== options.owner) {
        return { ...empty, task: before, heldBy: lease }
      }
      const outcome: ClaimOutcome = !lease ? 'claimed' : Date.parse(lease.expiresAt) > now.getTime() ? 'renewed' : 'took-over'
      const expiresAt = new Date(now.getTime() + options.ttlMinutes * 60_000).toISOString()
      const task: Task = {
        ...before,
        status: before.status === 'done' || before.status === 'dropped' ? before.status : 'doing',
        agent: options.owner,
        updatedAt: now.toISOString(),
        lease: {
          owner: options.owner,
          sessionId: options.sessionId,
          ttlMinutes: options.ttlMinutes,
          claimedAt: lease?.claimedAt ?? now.toISOString(),
          renewedAt: now.toISOString(),
          expiresAt,
        },
      }
      tasks[index] = task
      await this.write(tasks)
      return {
        task,
        heldBy: null,
        outcome,
        previousOwner: lease && outcome === 'took-over' ? lease.owner : null,
      }
    })
  }

  /**
   * Give a lease up. The holder (or anyone, once it has expired) may release;
   * a live lease held by another agent is left alone.
   */
  async release(id: string, options: { owner: string }): Promise<{ task: Task | null; heldBy: TaskLease | null; released: boolean }> {
    await this.init()
    return withLock(this.lockDir, 'tasks', async () => {
      const tasks = await this.read()
      const index = tasks.findIndex((task) => task.id === id.trim())
      if (index < 0) return { task: null, heldBy: null, released: false }
      const before = tasks[index]!
      const now = new Date()
      const lease = before.lease
      if (!lease) return { task: before, heldBy: null, released: false }
      if (Date.parse(lease.expiresAt) > now.getTime() && lease.owner !== options.owner) {
        return { task: before, heldBy: lease, released: false }
      }
      const task: Task = {
        ...before,
        status: before.status === 'doing' ? 'todo' : before.status,
        agent: options.owner,
        updatedAt: now.toISOString(),
        lease: null,
      }
      tasks[index] = task
      await this.write(tasks)
      return { task, heldBy: null, released: true }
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
