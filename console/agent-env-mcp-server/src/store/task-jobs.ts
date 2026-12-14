/**
 * Durable task records for the Tasks extension (roadmap P5, SEP-2663).
 *
 * The endpoint is stateless, so a task cannot live in memory: each one is a
 * JSON file under `<home>/tasks/`, written atomically before the server answers
 * `CreateTaskResult`. Any instance that shares the home can read it, and the
 * instance that serves the request can poll it.
 *
 * A restart must never leave a task hanging: on init every record still
 * `working` belongs to a process that is gone, so it becomes `failed` with a
 * reason a client can display. A task that was waiting for input stays
 * `input_required`: the answer is still meaningful, and the first instance that
 * receives `tasks/update` continues it.
 */
import { randomBytes } from 'node:crypto'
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
  /** The process that created the task; a different owner means a restart. */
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

/**
 * One store, one id. A record under another id was written by another server
 * instance (a restart, or a second console on the same home), so it is closed
 * instead of being polled forever.
 */

const TERMINAL: ReadonlySet<TaskJobStatus> = new Set(['completed', 'cancelled', 'failed'])

export class TaskJobStore {
  private readonly owner = randomBytes(6).toString('hex')
  private disposed = false
  private readonly live = new Map<string, TaskRunner>()
  private fallbackRunner: ((tool: string, args: Record<string, unknown>, answers: Record<string, unknown> | null) => Promise<TaskJobToolResult>) | null =
    null

  constructor(readonly dir: string) {}

  /** Creates the directory and closes every task a dead process left working. */
  async init(): Promise<void> {
    await ensureDir(this.dir)
    const now = new Date().toISOString()
    for (const record of await this.readAll()) {
      if (record.status !== 'working') continue
      if (record.owner === this.owner) continue
      await this.write({
        ...record,
        status: 'failed',
        statusMessage: 'Server restarted before the task finished.',
        error: { code: -32603, message: 'The server restarted before the task finished. Start it again.' },
        lastUpdatedAt: now,
        finishedAt: now,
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
    const records = await this.readAll()
    return records
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((record) => ({ ...record, expired: this.isExpired(record, now) }))
  }

  /**
   * Marks a task cancelled. A runner that has not reached its handler yet sees
   * this and stops; a finished task is left as it is.
   */
  async cancel(taskId: string, reason = 'Cancelled by the operator.'): Promise<TaskJobView | null> {
    const record = await this.read(taskId)
    if (!record) return null
    if (TERMINAL.has(record.status)) return { ...record, expired: this.isExpired(record) }
    const now = new Date().toISOString()
    const updated = await this.write({
      ...record,
      status: 'cancelled',
      statusMessage: reason,
      lastUpdatedAt: now,
      finishedAt: now,
    })
    return { ...updated, expired: false }
  }

  /**
   * Records the answers to an `input_required` task (or to a working one) and
   * continues it. Returns the record after the answer, before the run finishes.
   */
  async answer(taskId: string, responses: Record<string, unknown>, now = Date.now()): Promise<TaskJobView | null> {
    const record = await this.read(taskId)
    if (!record) return null
    if (TERMINAL.has(record.status)) return { ...record, expired: this.isExpired(record, now) }
    const answers = { ...(record.inputResponses ?? {}), ...responses }
    const updated = await this.write({
      ...record,
      status: 'working',
      statusMessage: record.status === 'input_required' ? 'The answer arrived; the task continues.' : record.statusMessage,
      inputResponses: answers,
      lastUpdatedAt: new Date(now).toISOString(),
    })
    const live = this.live.get(taskId)
    if (live) {
      this.live.delete(taskId)
      void this.execute(taskId, live)
    } else if (this.fallbackRunner) {
      const runner = this.fallbackRunner
      void this.execute(taskId, (next) => runner(record.tool, record.args, next ?? answers))
    }
    return { ...updated, expired: false }
  }

  /** Called when a handler asks for input mid-run. */
  async pause(
    taskId: string,
    inputRequests: Record<string, unknown>,
    requestState: string | null,
    continuation: TaskRunner | null = null,
  ): Promise<TaskJobRecord | null> {
    const record = await this.read(taskId)
    if (!record || TERMINAL.has(record.status)) return record
    if (continuation) this.live.set(taskId, continuation)
    return this.write({
      ...record,
      status: 'input_required',
      statusMessage: 'Waiting for the client to answer the embedded input request.',
      inputRequests,
      requestState,
      lastUpdatedAt: new Date().toISOString(),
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
      void (async () => {
        const record = await this.read(taskId)
        if (!record || this.disposed) return
        if (record.status !== 'working' || record.owner !== this.owner) return
        await this.execute(taskId, runner)
      })()
    }, delay)
    // A task must not keep the process alive on its own.
    timer.unref?.()
  }

  private async execute(taskId: string, runner: TaskRunner): Promise<void> {
    try {
      const result = await runner(null)
      if (this.disposed) return
      const record = await this.read(taskId)
      if (!record || record.status !== 'working') return
      if (result.resultType === 'input_required') {
        await this.pause(
          taskId,
          (result.inputRequests as Record<string, unknown>) ?? {},
          typeof result.requestState === 'string' ? result.requestState : null,
          () => runner(record.inputResponses ?? {}),
        )
        return
      }
      const now = new Date().toISOString()
      await this.write({
        ...record,
        status: 'completed',
        statusMessage: result.isError ? 'The tool answered with isError: true.' : 'Finished.',
        progress: 1,
        result: result as TaskJobToolResult,
        lastUpdatedAt: now,
        finishedAt: now,
      })
    } catch (error) {
      if (this.disposed) return
      const record = await this.read(taskId)
      if (!record || record.status !== 'working') return
      const now = new Date().toISOString()
      const message = error instanceof Error ? error.message : String(error)
      await this.write({
        ...record,
        status: 'failed',
        statusMessage: message,
        error: { code: -32603, message },
        lastUpdatedAt: now,
        finishedAt: now,
      })
    }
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
    this.live.clear()
  }

  /** Deletes a task file. Used by the TTL sweep when a caller reads a dead id. */
  async remove(taskId: string): Promise<void> {
    await rm(join(this.dir, `${taskId}.json`), { force: true })
  }

  private isExpired(record: TaskJobRecord, now = Date.now()): boolean {
    const created = Date.parse(record.createdAt)
    if (!Number.isFinite(created)) return false
    return now > created + record.ttlMs
  }

  private fileOf(taskId: string): string {
    return join(this.dir, `${taskId.replace(/[^A-Za-z0-9_-]/g, '_')}.json`)
  }

  private async read(taskId: string): Promise<TaskJobRecord | null> {
    try {
      const raw = await readFile(this.fileOf(taskId), 'utf8')
      return normalize(JSON.parse(raw) as Partial<TaskJobRecord>)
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
