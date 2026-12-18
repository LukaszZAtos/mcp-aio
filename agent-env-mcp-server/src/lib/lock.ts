import { randomBytes } from 'node:crypto'
import { appendFile, mkdir, readFile, rename, rm, stat, unlink, utimes, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { basename, join } from 'node:path'

import { ensureDir } from './fsx.js'

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_STALE_MS = 15_000
const DEFAULT_HEARTBEAT_MS = 5_000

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
  raw: string | null
  owner: Partial<LockOwner> | null
  mtimeMs: number
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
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

async function readSnapshot(lockDirPath: string): Promise<LockSnapshot | null> {
  let info
  try {
    info = await stat(lockDirPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw error
  }
  const raw = await readFile(join(lockDirPath, 'owner.json'), 'utf8').catch(() => null)
  let owner: Partial<LockOwner> | null = null
  if (raw !== null) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) owner = parsed as Partial<LockOwner>
    } catch {
      owner = null
    }
  }
  return { raw, owner, mtimeMs: info.mtimeMs }
}

function staleReason(snapshot: LockSnapshot, staleMs: number): string | null {
  const age = Date.now() - snapshot.mtimeMs
  const explicitStale = Number(process.env.AGENT_ENV_LOCK_STALE_MS)
  if (Number.isFinite(explicitStale) && explicitStale > 0 && age > explicitStale) {
    return `no heartbeat for ${Math.round(age)} ms (AGENT_ENV_LOCK_STALE_MS=${explicitStale})`
  }
  const owner = snapshot.owner
  if (!owner || typeof owner.pid !== 'number') {
    return age > staleMs ? 'lock has no readable owner' : null
  }
  const remoteHost = typeof owner.host === 'string' && owner.host.length > 0 && owner.host !== hostname()
  if (remoteHost) {
    return age > staleMs ? `lock owner on host ${owner.host} sent no heartbeat for ${Math.round(age)} ms` : null
  }
  if (!isPidAlive(owner.pid)) return `owner pid ${owner.pid} is not running`
  return null
}

async function auditRecovery(
  lockRoot: string,
  lockDirPath: string,
  snapshot: LockSnapshot,
  reason: string,
): Promise<void> {
  const owner = snapshot.owner
  const entry = {
    at: new Date().toISOString(),
    lock: basename(lockDirPath),
    stalePid: typeof owner?.pid === 'number' ? owner.pid : null,
    staleNonce: typeof owner?.nonce === 'string' ? owner.nonce : null,
    staleTs: typeof owner?.ts === 'number' ? owner.ts : null,
    staleHost: typeof owner?.host === 'string' ? owner.host : null,
    reason,
    recoveredBy: process.pid,
  }
  await ensureDir(lockRoot)
  await appendFile(join(lockRoot, 'recovery.jsonl'), `${JSON.stringify(entry)}\n`, 'utf8').catch(() => {})
  process.stderr.write(`[agent-env-mcp] stale file lock recovered: lock=${entry.lock} reason=${reason}\n`)
}

async function recoverStaleLock(
  lockRoot: string,
  lockDirPath: string,
  snapshot: LockSnapshot,
  reason: string,
): Promise<void> {
  const temp = `${lockDirPath}.stale-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`
  try {
    await rename(lockDirPath, temp)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return
    throw error
  }
  const movedRaw = await readFile(join(temp, 'owner.json'), 'utf8').catch(() => null)
  if (movedRaw !== snapshot.raw) {
    await rename(temp, lockDirPath).catch(() => {})
    return
  }
  await rm(temp, { recursive: true, force: true }).catch(() => {})
  await auditRecovery(lockRoot, lockDirPath, snapshot, reason)
}

/**
 * Mutual exclusion between processes for one shared note or skill.
 *
 * `mkdir` is atomic on local filesystems and on NFS, so two agents that share a
 * memory directory take turns instead of each reading the old value and writing
 * back a version missing the other's line. The lock lives inside the shared
 * directory, so it still works when agents share notes but not their home.
 *
 * The owner (`pid`, `ts`, `nonce`, `host`) is written inside the lock and kept
 * fresh by a heartbeat. A lock is recovered only when its owner is gone; a
 * live owner keeps it. Release removes only this process's lock.
 */
export async function withLock<T>(
  lockRoot: string,
  name: string,
  run: () => Promise<T>,
  options: LockOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const staleMs = options.staleMs ?? DEFAULT_STALE_MS
  const heartbeatMs = Math.max(5, options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS)
  const path = join(lockRoot, `${name}.lock`)
  const ownerPath = join(path, 'owner.json')
  await ensureDir(lockRoot)
  const deadline = Date.now() + timeoutMs
  const owner: LockOwner = { pid: process.pid, ts: Date.now(), nonce: randomBytes(8).toString('hex'), host: hostname() }

  for (;;) {
    try {
      await mkdir(path)
      await writeFile(ownerPath, JSON.stringify(owner), 'utf8')
      break
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code !== 'EEXIST') {
        await rm(path, { recursive: true, force: true }).catch(() => {})
        throw error
      }
      const snapshot = await readSnapshot(path)
      if (!snapshot) continue
      const reason = staleReason(snapshot, staleMs)
      if (reason) {
        await recoverStaleLock(lockRoot, path, snapshot, reason)
        continue
      }
      if (Date.now() >= deadline) {
        const info = snapshot.owner && typeof snapshot.owner.pid === 'number' ? ` (pid ${snapshot.owner.pid})` : ''
        throw new Error(
          `Another agent is still writing to this shared entry (lock ${path}${info}). Nothing was changed; try again in a moment.`,
        )
      }
      await sleep(15 + Math.floor(Math.random() * 20))
    }
  }

  let released = false
  let inFlight: Promise<void> | null = null
  const beat = async (): Promise<void> => {
    if (released) return
    const raw = await readFile(ownerPath, 'utf8').catch(() => null)
    if (raw === null) return
    let currentNonce: string | null = null
    try {
      const parsed = JSON.parse(raw) as Partial<LockOwner>
      currentNonce = typeof parsed.nonce === 'string' ? parsed.nonce : null
    } catch {
      currentNonce = null
    }
    if (currentNonce !== owner.nonce) return
    await writeFile(ownerPath, JSON.stringify({ ...owner, ts: Date.now() }), 'utf8').catch(() => {})
    const now = new Date()
    await utimes(path, now, now).catch(() => {})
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

  try {
    return await run()
  } finally {
    released = true
    clearInterval(timer)
    if (inFlight) await inFlight
    const raw = await readFile(ownerPath, 'utf8').catch(() => null)
    let currentNonce: string | null = null
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw) as Partial<LockOwner>
        currentNonce = typeof parsed.nonce === 'string' ? parsed.nonce : null
      } catch {
        currentNonce = null
      }
    }
    // Remove only our own lock. A foreign lock stays even if ours was replaced.
    if (currentNonce === owner.nonce) {
      await rm(path, { recursive: true, force: true }).catch(() => {})
    } else if (raw === null) {
      // The lock directory exists but has no owner file: it was ours from a
      // failed write; remove it only when it holds nothing else.
      await unlink(ownerPath).catch(() => {})
    }
  }
}
