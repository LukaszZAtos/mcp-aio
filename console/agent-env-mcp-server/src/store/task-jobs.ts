/**
 * Durable task records for the Tasks extension (roadmap P5, SEP-2663).
 *
 * The endpoint is stateless, so a task cannot live in memory: each one is a
 * JSON file under `<home>/tasks/`, written atomically before the server answers
 * `CreateTaskResult`. Any instance that shares the home can read it, and the
 * instance that serves the request can poll it.
 *
 * Recover abandoned local work on startup while leaving live owners and
 * tasks awaiting input intact. Each state transition takes a per-task lock.
 */
import { createHash, randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import { withLock } from '../lib/lock.js'
import { readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'

export type TaskJobStatus = 'working' | 'input_required' | 'completed' | 'cancelled' | 'failed'

/** The tools/call result a finished task carries. */
export interface TaskJobToolResult {
  content?: Array<{ type: string; text?: string; [key: string]: unknown }>
  structuredContent?: Record<string, unknown>
  isError?: boolean
  resultType?: string
  inputRequests?: Record<string, unknown>
  requestState?: string
  [key: string]: unknown
}

export interface TaskJobError {
  code: number
  message: string
  data?: unknown
}

export interface TaskJobRecord {
  version: 1
  taskId: string
  tool: string
  args: Record<string, unknown>
  status: TaskJobStatus
  statusMessage: string | null
  createdAt: string
  lastUpdatedAt: string
  ttlMs: number
  pollIntervalMs: number
  progress: number | null
  /** Host fingerprint, process id and unique store instance. */
  owner: string
  profile: string
  tokenId: string | null
  result: TaskJobToolResult | null
  error: TaskJobError | null
  inputRequests: Record<string, unknown> | null
  requestState: string | null
  inputResponses: Record<string, unknown> | null
  finishedAt: string | null
}

export interface TaskJobView extends TaskJobRecord {
  /** True when the record is past its TTL; the caller answers -32602. */
  expired: boolean
}

export type TaskRunner = (answers: Record<string, unknown> | null) => Promise<TaskJobToolResult>

const localHost = createHash('sha256').update(hostname()).digest('hex').slice(0, 16)
const localOwners = new Set<string>()

function ownerAlive(owner: string): boolean {
  const [host, rawPid, instance] = owner.split(':')
  if (!instance) return false // Legacy records contain only a random id.
  if (host !== localHost) return true
  const pid = Number(rawPid)
  if (pid === process.pid) return localOwners.has(owner)
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

const TERMINAL: ReadonlySet<TaskJobStatus> = new Set(['completed', 'cancelled', 'failed'])

export class TaskJobStore {
  private readonly owner = `${localHost}:${process.pid}:${randomBytes(8).toString('hex')}`
  private disposed = false
  private readonly live = new Map<string, TaskRunner>()
  private fallbackRunner: ((tool: string, args: Record<string, unknown>, answers: Record<string, unknown> | null) => Promise<TaskJobToolResult>) | null =
    null

  constructor(readonly dir: string) {}

  private transition<T>(taskId: string, fn: (record: TaskJobRecord | null) => Promise<T>): Promise<T> {
    return withLock(join(this.dir, '.locks'), taskId, async () => fn(await this.read(taskId)))
  }

  /** Creates the directory and closes every task a dead process left working. */
  async init(): Promise<void> {
    await ensureDir(this.dir)
    const now = new Date().toISOString()
    for (const candidate of await this.readAll()) {
      if (candidate.status !== 'working' || ownerAlive(candidate.owner)) continue
      await this.transition(candidate.taskId, async record => {
        if (!record || record.status !== 'working' || ownerAlive(record.owner)) return
        await this.write({
          ...record,
          status: 'failed',
          statusMessage: 'Server restarted before the task finished.',
          error: { code: -32603, message: 'The server restarted before the task finished. Check the outcome before retrying.' },
          lastUpdatedAt: now,
          finishedAt: now,
        })
      })
    }
  }

  /** A new task is on disk before the caller can answer with its id. */
  async create(input: {
    tool: string
    args: Record<string, unknown>
    ttlMs: number
    pollIntervalMs: number
    profile: string
    tokenId: string | null
    now?: number
  }): Promise<TaskJobRecord> {
    if (this.disposed) throw new Error('Task store closed.')
    localOwners.add(this.owner)
    const now = input.now ?? Date.now()
    const createdAt = new Date(now).toISOString()
    const record: TaskJobRecord = {
      version: 1,
      taskId: `task_${now.toString(36)}${randomBytes(5).toString('hex')}`,
      tool: input.tool,
      args: input.args,
      status: 'working',
      statusMessage: null,
      createdAt,
      lastUpdatedAt: createdAt,
      ttlMs: input.ttlMs,
      pollIntervalMs: input.pollIntervalMs,
      progress: null,
      owner: this.owner,
      profile: input.profile,
      tokenId: input.tokenId,
      result: null,
      error: null,
      inputRequests: null,
      requestState: null,
      inputResponses: null,
      finishedAt: null,
    }
    await this.write(record)
    return record
  }

  async get(taskId: string, now = Date.now()): Promise<TaskJobView | null> {
    const record = await this.read(taskId)
    if (!record) return null
    return { ...record, expired: this.isExpired(record, now) }
  }

  async list(now = Date.now(), limit = 50): Promise<TaskJobView[]> {
    return (await this.page(now, 0, limit)).items
  }

  async page(now: number, offset: number, limit: number, filter: 'all' | 'active' | 'expired' = 'all') {
    const records = await this.readAll()
    const counts = { total: records.length, active: 0, completed: 0, cancelled: 0, failed: 0, expired: 0 }
    const matches: TaskJobView[] = []
    for (const record of records) {
      const expired = this.isExpired(record, now)
      const active = !expired && (record.status === 'working' || record.status === 'input_required')
      if (expired) counts.expired++
      else if (active) counts.active++
      else if (record.status === 'completed' || record.status === 'cancelled' || record.status === 'failed') {
        counts[record.status]++
      }
      if (filter === 'all' || (filter === 'active' ? active : expired)) matches.push({ ...record, expired })
    }
    matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.taskId.localeCompare(b.taskId))
    const end = offset + limit
    return {
      items: matches.slice(offset, end), counts,
      page: { offset, limit, matched: matches.length, nextOffset: end < matches.length ? end : null },
    }
  }

  /**
   * Marks a task cancelled. A runner that has not reached its handler yet sees
   * this and stops; a finished task is left as it is.
   */
  async cancel(taskId: string, reason = 'Cancelled by the operator.'): Promise<TaskJobView | null> {
    return this.transition(taskId, async record => {
      if (!record) return null
      this.live.delete(taskId)
      const expired = this.isExpired(record)
      if (expired || TERMINAL.has(record.status)) return { ...record, expired }
      const now = new Date().toISOString()
      const updated = await this.write({
        ...record, status: 'cancelled', statusMessage: reason, lastUpdatedAt: now, finishedAt: now,
      })
      return { ...updated, expired: false }
    })
  }

  /** Updates to a working task are acknowledgements. Only a paused task may resume. */
  async answer(taskId: string, responses: Record<string, unknown>, now = Date.now()): Promise<TaskJobView | null> {
    const resume = await this.transition(taskId, async record => {
      if (!record) return null
      const expired = this.isExpired(record, now)
      const view = { ...record, expired }
      if (expired || this.disposed || record.status !== 'input_required') return { view }
      const fallback = this.fallbackRunner
      const runner = this.live.get(taskId) ?? (fallback
        ? (values: Record<string, unknown> | null) => fallback(record.tool, record.args, values)
        : null)
      if (!runner) return { view }
      const answers = { ...(record.inputResponses ?? {}), ...responses }
      localOwners.add(this.owner)
      const updated = await this.write({
        ...record, owner: this.owner, status: 'working', inputRequests: null,
        statusMessage: 'The answer arrived. The task continues.',
        inputResponses: answers, lastUpdatedAt: new Date(now).toISOString(),
      })
      this.live.delete(taskId)
      return { view: { ...updated, expired: false }, runner, answers }
    })
    if (!resume) return null
    if (resume.runner) this.dispatch(taskId, resume.runner, resume.answers)
    return resume.view
  }

  async pause(
    taskId: string,
    inputRequests: Record<string, unknown>,
    requestState: string | null,
    continuation: TaskRunner | null = null,
  ): Promise<TaskJobRecord | null> {
    return this.transition(taskId, async record => {
      if (!record || record.status !== 'working' || this.disposed ||
          record.owner !== this.owner || this.isExpired(record)) return record
      const paused = await this.write({
        ...record, status: 'input_required',
        statusMessage: 'Waiting for the client to answer the embedded input request.',
        inputRequests, requestState, lastUpdatedAt: new Date().toISOString(),
      })
      if (continuation) this.live.set(taskId, continuation)
      return paused
    })
  }

  /**
   * Starts a task after its admission delay. The handler runs only when the
   * task is still working and the store is alive: a cancel that arrives first
   * stops it before any side effect.
   */
  run(taskId: string, runner: TaskRunner, delayMs = 400): void {
    const delay = Math.max(0, delayMs)
    const timer = setTimeout(() => {
      this.dispatch(taskId, runner)
    }, delay)
    // A task must not keep the process alive on its own.
    timer.unref?.()
  }

  private dispatch(taskId: string, runner: TaskRunner, answers: Record<string, unknown> | null = null): void {
    void this.execute(taskId, runner, answers).catch(() => {
      // A store failure cannot be retried by running the tool again.
      console.error('Cannot persist task execution state', taskId)
    })
  }

  private async execute(taskId: string, runner: TaskRunner, answers: Record<string, unknown> | null = null): Promise<void> {
    const current = await this.read(taskId)
    if (!current || this.disposed || this.isExpired(current) ||
        current.owner !== this.owner || current.status !== 'working') return

    let outcome: Partial<TaskJobRecord>
    try {
      const result = await runner(answers)
      if (result.resultType === 'input_required') {
        await this.pause(taskId, result.inputRequests ?? {}, result.requestState ?? null, runner)
        return
      }
      outcome = {
        status: 'completed', progress: 1, result: JSON.parse(JSON.stringify(result)),
        statusMessage: result.isError ? 'The tool answered with isError: true.' : 'Finished.',
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      outcome = { status: 'failed', statusMessage: message, error: { code: -32603, message } }
    }
    await this.transition(taskId, async record => {
      if (!record || this.disposed || record.status !== 'working' || record.owner !== this.owner) return
      const now = new Date().toISOString()
      await this.write({ ...record, ...outcome, lastUpdatedAt: now, finishedAt: now })
    })
  }

  /** Wiring for `tasks/update` after a restart: run the stored call again. */
  setFallbackRunner(
    runner: (tool: string, args: Record<string, unknown>, answers: Record<string, unknown> | null) => Promise<TaskJobToolResult>,
  ): void {
    this.fallbackRunner = runner
  }

  /** A closed app must not write a task another instance now owns. */
  dispose(): void {
    this.disposed = true
    localOwners.delete(this.owner)
    this.live.clear()
  }

  /** Deletes a task file. Used by the TTL sweep when a caller reads a dead id. */
  async remove(taskId: string): Promise<void> {
    await this.transition(taskId, async record => {
      if (!record) return
      this.live.delete(taskId)
      await rm(this.fileOf(taskId), { force: true })
    })
  }

  private isExpired(record: TaskJobRecord, now = Date.now()): boolean {
    const created = Date.parse(record.createdAt)
    if (!Number.isFinite(created)) return false
    return now >= created + record.ttlMs
  }

  private fileOf(taskId: string): string {
    return join(this.dir, `${taskId.replace(/[^A-Za-z0-9_-]/g, '_')}.json`)
  }

  private async read(taskId: string): Promise<TaskJobRecord | null> {
    try {
      const raw = await readFile(this.fileOf(taskId), 'utf8')
      const record = normalize(JSON.parse(raw) as Partial<TaskJobRecord>)
      return record?.taskId === taskId ? record : null
    } catch {
      return null
    }
  }

  private async readAll(): Promise<TaskJobRecord[]> {
    let names: string[] = []
    try {
      names = await readdir(this.dir)
    } catch {
      return []
    }
    const records: TaskJobRecord[] = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      try {
        const raw = await readFile(join(this.dir, name), 'utf8')
        const record = normalize(JSON.parse(raw) as Partial<TaskJobRecord>)
        if (record) records.push(record)
      } catch {
        // A torn file is one lost task, not a broken queue.
      }
    }
    return records
  }

  private async write(record: TaskJobRecord): Promise<TaskJobRecord> {
    await writeFileAtomic(this.fileOf(record.taskId), `${JSON.stringify(record, null, 2)}\n`)
    return record
  }
}

function normalize(parsed: Partial<TaskJobRecord> | null): TaskJobRecord | null {
  if (!parsed || typeof parsed.taskId !== 'string' || typeof parsed.tool !== 'string') return null
  if (typeof parsed.createdAt !== 'string' || typeof parsed.status !== 'string') return null
  return {
    version: 1,
    taskId: parsed.taskId,
    tool: parsed.tool,
    args: parsed.args && typeof parsed.args === 'object' ? parsed.args : {},
    status: parsed.status as TaskJobStatus,
    statusMessage: typeof parsed.statusMessage === 'string' ? parsed.statusMessage : null,
    createdAt: parsed.createdAt,
    lastUpdatedAt: typeof parsed.lastUpdatedAt === 'string' ? parsed.lastUpdatedAt : parsed.createdAt,
    ttlMs: typeof parsed.ttlMs === 'number' ? parsed.ttlMs : 0,
    pollIntervalMs: typeof parsed.pollIntervalMs === 'number' ? parsed.pollIntervalMs : 1_000,
    progress: typeof parsed.progress === 'number' ? parsed.progress : null,
    owner: typeof parsed.owner === 'string' ? parsed.owner : 'unknown',
    profile: typeof parsed.profile === 'string' ? parsed.profile : 'unknown',
    tokenId: typeof parsed.tokenId === 'string' ? parsed.tokenId : null,
    result: parsed.result && typeof parsed.result === 'object' ? parsed.result : null,
    error: parsed.error && typeof parsed.error === 'object' ? parsed.error : null,
    inputRequests: parsed.inputRequests && typeof parsed.inputRequests === 'object' ? parsed.inputRequests : null,
    requestState: typeof parsed.requestState === 'string' ? parsed.requestState : null,
    inputResponses: parsed.inputResponses && typeof parsed.inputResponses === 'object' ? parsed.inputResponses : null,
    finishedAt: typeof parsed.finishedAt === 'string' ? parsed.finishedAt : null,
  }
}
