import { open, readFile, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, slugify } from './fsx.js'

const inProcessQueues = new Map<string, Promise<unknown>>()

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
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
      if (Date.now() >= deadline) throw new Error('Timed out waiting for file lock.')
      if (info) {
        const raw = await readFile(lockPath, 'utf8').catch(() => null)
        if (raw === null) {
          await delay(15)
          continue
        }
        let pid: number | undefined
        try {
          pid = JSON.parse(raw)?.pid
        } catch {
          // A crash between creating and writing the file can leave it empty.
        }
        // A dead owner cannot release its lock. Only incomplete lock files need
        // a grace period while the creator is still writing its PID.
        let abandoned = Date.now() - info.mtimeMs > staleMs
        if (pid && Number.isSafeInteger(pid) && pid > 0) {
          abandoned = false
          try {
            process.kill(pid, 0)
          } catch (error) {
            abandoned = (error as NodeJS.ErrnoException).code === 'ESRCH'
          }
        }
        if (abandoned) {
          const current = await stat(lockPath).catch(() => null)
          if (current?.ino === info.ino && current.mtimeMs === info.mtimeMs) {
            await unlink(lockPath).catch(() => {})
          }
          continue
        }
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
