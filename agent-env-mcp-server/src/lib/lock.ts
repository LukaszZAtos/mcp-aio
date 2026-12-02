import { mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir } from './fsx.js'

const DEFAULT_TIMEOUT_MS = 10_000
const STALE_MS = 15_000

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Mutual exclusion between processes for one shared note or skill.
 *
 * `mkdir` is atomic on local filesystems and on NFS, so two agents that share a
 * memory directory take turns instead of each reading the old value and writing
 * back a version missing the other's line. The lock lives inside the shared
 * directory, so it still works when agents share notes but not their home.
 *
 * Locks left behind by a killed process are ignored after `staleMs`.
 */
export async function withLock<T>(
  lockRoot: string,
  name: string,
  run: () => Promise<T>,
  options: { timeoutMs?: number; staleMs?: number } = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const staleMs = options.staleMs ?? STALE_MS
  const path = join(lockRoot, `${name}.lock`)
  await ensureDir(lockRoot)
  const deadline = Date.now() + timeoutMs

  for (;;) {
    try {
      await mkdir(path)
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const info = await stat(path).catch(() => null)
      if (info && Date.now() - info.mtimeMs > staleMs) {
        await rm(path, { recursive: true, force: true }).catch(() => {})
        continue
      }
      if (Date.now() >= deadline) {
        throw new Error(
          `Another agent is still writing to this shared entry (lock ${path}). Nothing was changed; try again in a moment.`,
        )
      }
      await sleep(15 + Math.floor(Math.random() * 20))
    }
  }

  try {
    return await run()
  } finally {
    await rm(path, { recursive: true, force: true }).catch(() => {})
  }
}
