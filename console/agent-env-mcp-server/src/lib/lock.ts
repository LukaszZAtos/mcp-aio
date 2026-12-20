import { randomBytes } from 'node:crypto'
import { appendFile, link, open, readFile, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { basename, join } from 'node:path'

import { ensureDir, slugify } from './fsx.js'

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_STALE_MS = 30_000
const DEFAULT_HEARTBEAT_MS = 5_000

const inProcessQueues = new Map<string, Promise<unknown>>()

export interface LockOptions {
  timeoutMs?: number
  staleMs?: number
  heartbeatMs?: number
}

interface LockOwner {
  pid: number
  ts: number
  nonce: string
  host?: string
}

interface LockSnapshot {
  raw: string
  owner: Partial<LockOwner> | null
  mtimeMs: number
  ino: number
}

export class LockTimeoutError extends Error {
  readonly code = 'LOCK_TIMEOUT' as const
  readonly lockName: string
  readonly lockPath: string
  readonly owner: LockOwner | null

  constructor(input: { lockName: string; lockPath: string; timeoutMs: number; owner: LockOwner | null }) {
    const who =
      input.owner && typeof input.owner.pid === 'number'
        ? `pid ${input.owner.pid}${input.owner.host ? ` on ${input.owner.host}` : ''}`
        : 'an unknown owner'
    super(
      `LOCK_TIMEOUT: file lock "${input.lockName}" is still held by ${who} after waiting ${input.timeoutMs} ms ` +
        `(${basename(input.lockPath)}). The lock was not removed. Wait for the other process to finish, ` +
        'then try again. If that process is gone, remove the stale lock file by hand and retry.',
    )
    this.name = 'LockTimeoutError'
    this.lockName = input.lockName
    this.lockPath = input.lockPath
    this.owner = input.owner
  }
}

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'ESRCH' || code === 'EINVAL') return false
    // EPERM means the process exists but belongs to another user: treat as alive.
    return true
  }
}

async function readLockSnapshot(lockPath: string): Promise<LockSnapshot | null> {
  try {
    const [raw, info] = await Promise.all([readFile(lockPath, 'utf8'), stat(lockPath)])
    let owner: Partial<LockOwner> | null = null
    try {
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) owner = parsed as Partial<LockOwner>
    } catch {
      owner = null
    }
    return { raw, owner, mtimeMs: info.mtimeMs, ino: info.ino }
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw error
  }
}

/**
 * A lock is stale only when its owner cannot be alive: the pid is gone, the
 * lock has no readable owner and no recent heartbeat, or the operator set an
 * explicit `AGENT_ENV_LOCK_STALE_MS`. A lock held by a live process, even one
 * with an old mtime, is never taken if the process keeps sending heartbeats.
 */
function staleReason(snapshot: LockSnapshot, staleMs: number): string | null {
  const age = Date.now() - snapshot.mtimeMs
  const explicitStale = Number(process.env.AGENT_ENV_LOCK_STALE_MS)
  if (Number.isFinite(explicitStale) && explicitStale > 0 && age > explicitStale) {
    return `no heartbeat for ${Math.round(age)} ms (AGENT_ENV_LOCK_STALE_MS=${explicitStale})`
  }
  const owner = snapshot.owner
  if (!owner || typeof owner.pid !== 'number') {
    return age > staleMs ? 'lock file has no readable owner' : null
  }
  const remoteHost = typeof owner.host === 'string' && owner.host.length > 0 && owner.host !== hostname()
  if (remoteHost) {
    return age > staleMs ? `lock owner on host ${owner.host} sent no heartbeat for ${Math.round(age)} ms` : null
  }
  if (!isPidAlive(owner.pid)) return `owner pid ${owner.pid} is not running`
  return null
}

async function auditLockRecovery(
  lockDir: string,
  lockPath: string,
  snapshot: LockSnapshot,
  reason: string,
): Promise<void> {
  const owner = snapshot.owner
  const entry = {
    at: new Date().toISOString(),
    lock: basename(lockPath),
    stalePid: typeof owner?.pid === 'number' ? owner.pid : null,
    staleNonce: typeof owner?.nonce === 'string' ? owner.nonce : null,
    staleTs: typeof owner?.ts === 'number' ? owner.ts : null,
    staleHost: typeof owner?.host === 'string' ? owner.host : null,
    reason,
    recoveredBy: process.pid,
  }
  await ensureDir(lockDir)
  await appendFile(join(lockDir, 'recovery.jsonl'), `${JSON.stringify(entry)}\n`, 'utf8').catch(() => {})
  process.stderr.write(`[agent-env-mcp] stale file lock recovered: lock=${entry.lock} reason=${reason}\n`)
}

/**
 * Removes one stale lock. The file is renamed away first and checked against
 * the snapshot: if another process replaced it in the meantime, the new lock
 * is put back and never deleted.
 */
async function recoverStaleLock(
  lockPath: string,
  lockDir: string,
  snapshot: LockSnapshot,
  reason: string,
): Promise<void> {
  const temp = `${lockPath}.stale-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`
  try {
    await rename(lockPath, temp)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return
    throw error
  }
  const movedRaw = await readFile(temp, 'utf8').catch(() => null)
  if (movedRaw !== snapshot.raw) {
    // Someone replaced the lock between our read and the rename. Restore it
    // without overwriting anything and leave it intact.
    await link(temp, lockPath).catch(() => {})
    const restored = await stat(lockPath).then(() => true).catch(() => false)
    if (restored) await unlink(temp).catch(() => {})
    return
  }
  await unlink(temp).catch(() => {})
  await auditLockRecovery(lockDir, lockPath, snapshot, reason)
}

function startHeartbeat(
  lockPath: string,
  owner: LockOwner,
  heartbeatMs: number,
): () => Promise<void> {
  let released = false
  let inFlight: Promise<void> | null = null
  let stopTimer: () => void = () => {}

  const beat = async (): Promise<void> => {
    if (released) return
    const snapshot = await readLockSnapshot(lockPath)
    const currentNonce = typeof snapshot?.owner?.nonce === 'string' ? snapshot.owner.nonce : null
    if (currentNonce !== owner.nonce) {
      // The lock was removed or replaced by another owner: stop refreshing and
      // never write over the new owner's lock.
      stopTimer()
      return
    }
    const next: LockOwner = { ...owner, ts: Date.now() }
    // Replace the lock file atomically: write a complete file and rename it
    // over the lock. An in-place truncate+write exposes an empty or partial
    // lock to readers and lets a contender see an ownerless stale lock.
    const temp = `${lockPath}.hb-${process.pid}-${owner.nonce}-${Date.now()}-${randomBytes(4).toString('hex')}`
    try {
      await writeFile(temp, JSON.stringify(next), { encoding: 'utf8', flag: 'wx' })
      const now = new Date()
      await utimes(temp, now, now).catch(() => {})
      const latest = await readLockSnapshot(lockPath)
      const latestNonce = typeof latest?.owner?.nonce === 'string' ? latest.owner.nonce : null
      if (latestNonce !== owner.nonce) {
        stopTimer()
        return
      }
      await rename(temp, lockPath)
    } finally {
      await unlink(temp).catch(() => {})
    }
  }

  const timer = setInterval(() => {
    if (released || inFlight) return
    inFlight = beat()
      .catch(() => {})
      .finally(() => {
        inFlight = null
      })
  }, heartbeatMs)
  timer.unref?.()
  stopTimer = () => clearInterval(timer)

  return async () => {
    released = true
    stopTimer()
    if (inFlight) await inFlight
    const snapshot = await readLockSnapshot(lockPath)
    const currentNonce = typeof snapshot?.owner?.nonce === 'string' ? snapshot.owner.nonce : null
    // Remove only our own lock. A foreign lock stays even if ours was replaced.
    if (currentNonce === owner.nonce) {
      await unlink(lockPath).catch(() => {})
    }
  }
}

async function acquireFileLock(
  lockName: string,
  lockPath: string,
  lockDir: string,
  options: LockOptions = {},
): Promise<() => Promise<void>> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const staleMs = options.staleMs ?? DEFAULT_STALE_MS
  const heartbeatMs = Math.max(5, options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS)
  const deadline = Date.now() + timeoutMs
  while (true) {
    try {
      const handle = await open(lockPath, 'wx')
      const owner: LockOwner = {
        pid: process.pid,
        ts: Date.now(),
        nonce: randomBytes(8).toString('hex'),
        host: hostname(),
      }
      try {
        await handle.writeFile(JSON.stringify(owner), 'utf8')
      } catch (error) {
        await handle.close().catch(() => {})
        await unlink(lockPath).catch(() => {})
        throw error
      }
      await handle.close().catch(() => {})
      return startHeartbeat(lockPath, owner, heartbeatMs)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code !== 'EEXIST') throw error
      const snapshot = await readLockSnapshot(lockPath)
      if (!snapshot) continue
      const reason = staleReason(snapshot, staleMs)
      if (reason) {
        await recoverStaleLock(lockPath, lockDir, snapshot, reason)
        continue
      }
      if (Date.now() > deadline) {
        throw new LockTimeoutError({
          lockName,
          lockPath,
          timeoutMs,
          owner: snapshot.owner as LockOwner | null,
        })
      }
      await delay(15 + Math.floor(Math.random() * 10))
    }
  }
}

/**
 * R404: try to take the lock once. Returns `{ acquired: false }` when another
 * process or this process already holds it, instead of waiting.
 */
export async function tryWithLock<T>(
  lockDir: string,
  name: string,
  fn: () => Promise<T>,
  options: LockOptions = {},
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  await ensureDir(lockDir)
  const key = join(lockDir, `${slugify(name, 'lock')}.lock`)
  if (inProcessQueues.has(key)) return { acquired: false }
  let releaseQueue!: () => void
  const current = new Promise<void>((resolve) => {
    releaseQueue = resolve
  })
  inProcessQueues.set(key, current)
  let releaseFile: (() => Promise<void>) | null = null
  try {
    releaseFile = await acquireFileLock(name, key, lockDir, { ...options, timeoutMs: 0 })
    return { acquired: true, value: await fn() }
  } catch (error) {
    if (error instanceof LockTimeoutError) return { acquired: false }
    throw error
  } finally {
    if (releaseFile) await releaseFile().catch(() => {})
    if (inProcessQueues.get(key) === current) {
      inProcessQueues.delete(key)
    }
    releaseQueue()
  }
}

export async function withLock<T>(
  lockDir: string,
  name: string,
  fn: () => Promise<T>,
  options: LockOptions = {},
): Promise<T> {
  await ensureDir(lockDir)
  const key = join(lockDir, `${slugify(name, 'lock')}.lock`)

  const previous = inProcessQueues.get(key) ?? Promise.resolve()
  let releaseQueue!: () => void
  const current = new Promise<void>((resolve) => {
    releaseQueue = resolve
  })
  const queued = previous.catch(() => {}).then(() => current)
  inProcessQueues.set(key, queued)

  await previous.catch(() => {})
  let releaseFile: (() => Promise<void>) | null = null
  try {
    releaseFile = await acquireFileLock(name, key, lockDir, options)
    return await fn()
  } finally {
    if (releaseFile) {
      await releaseFile().catch(() => {})
    }
    releaseQueue()
    if (inProcessQueues.get(key) === queued) {
      inProcessQueues.delete(key)
    }
  }
}
