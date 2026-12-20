import { createHash } from 'node:crypto'
import { lstat, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import { writeFileAtomic } from '../lib/fsx.js'

export class ReflectionTargetChanged extends Error {
  constructor() {
    super('Reflection target changed during recovery.')
  }
}

// The caller holds the target writer lock. The staged file exists before
// prepare commits and disappears in the same rename that creates the target.
// A missing stage on recovery means we cannot safely recreate a missing file.
export async function createReflectionTarget(
  path: string, content: string, operation: string, recovering: boolean, prepare: () => Promise<void>,
): Promise<void> {
  const id = createHash('sha256').update(JSON.stringify([operation, basename(path)])).digest('hex')
  const stage = join(dirname(path), '.reflection-' + id)
  if (recovering) {
    const entry = await lstat(stage).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!entry?.isFile()) throw new ReflectionTargetChanged()
  }
  await writeFileAtomic(stage, content, { mode: 0o600 })
  try {
    await prepare()
  } catch (error) {
    if (!recovering) await unlink(stage).catch(() => {})
    throw error
  }
  await rename(stage, path)
}
