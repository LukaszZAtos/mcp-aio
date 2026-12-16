import { open, readFile, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, slugify } from './fsx.js'

const inProcessQueues = new Map<string, Promise<unknown>>()

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

// Only stale locks need a process check. A long-running local writer can
// legitimately hold the lock beyond the stale threshold.
async function hasLiveOwner(path: string): Promise<boolean> {
  const raw = await readFile(path, 'utf8')
  let pid: number
  try {
    pid = JSON.parse(raw)?.pid
  } catch {
    return false // A crashed writer may leave a partial lock file.
  }
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

async function acquireFileLock(lockPath: string, timeoutMs = 15_000, staleMs = 30_000): Promise<() => Promise<void>> {
  const deadline = Date.now() + timeoutMs
  while (true) {
    try {
      const handle = await open(lockPath, 'wx')
      await handle.writeFile(JSON.stringify({ pid: process.pid, ts: Date.now() }), 'utf8').catch(() => {})
      await handle.close().catch(() => {})
      return async () => {
        await unlink(lockPath).catch(() => {})
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code !== 'EEXIST') throw error
      const info = await stat(lockPath).catch(() => null)
      if (info && Date.now() - info.mtimeMs > staleMs && !(await hasLiveOwner(lockPath).catch(() => true))) {
        const current = await stat(lockPath).catch(() => null)
        if (current?.ino === info.ino && current.ctimeMs === info.ctimeMs) {
          await unlink(lockPath).catch((err: NodeJS.ErrnoException) => {
            if (err.code !== 'ENOENT') throw err
          })
          continue
        }
      }
      if (Date.now() >= deadline) {
        throw Object.assign(new Error('Timed out waiting for file lock'), { code: 'ETIMEDOUT' })
      }
      await delay(15)
    }
  }
}

export async function withLock<T>(lockDir: string, name: string, fn: () => Promise<T>): Promise<T> {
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
    releaseFile = await acquireFileLock(key)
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
