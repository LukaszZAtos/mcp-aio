/**
 * R205: shared locked, bounded append for JSONL journals.
 *
 * Every append-only journal (budgets, consents, routing decisions and receipts,
 * outcomes, grounded reflections) writes one line at a time under a shared
 * `withLock` lock, so two processes never race a read-modify-write (prune or
 * revoke). The file keeps a size limit (`AGENT_ENV_*_MAX_BYTES`); while the new
 * line fits, the write is one plain `appendFile`. When it would push the file
 * over the limit, the oldest lines are dropped and the newest lines plus the
 * new line replace the file atomically. A single line larger than the whole
 * limit fails with `FileTooLargeError`; nothing is written.
 *
 * Reads go through `readTextFileCapped`, so an oversized file (for example one
 * written by an older release) fails with a clear error instead of loading
 * into memory.
 */
import { appendFile, open, stat } from 'node:fs/promises'
import { dirname } from 'node:path'

import { byteLimitFromEnv, FileTooLargeError, readTextFileCapped } from './bounded-read.js'
import { ensureDir, writeFileAtomic } from './fsx.js'
import { withLock } from './lock.js'

export interface JournalLimit {
  /** Env var that sets the limit in bytes. */
  envName: string
  /** Default limit in bytes when the env var is unset. */
  defaultBytes: number
}

export interface JournalWriteOptions extends JournalLimit {
  /** Lock name inside the journal directory. */
  lockName: string
  /** Optional override for tests, in place of the env var and default. */
  maxBytes?: number
}

const MIN_MAX_BYTES = 256

/** Resolves the byte limit: explicit override, then env var, then default. */
export function journalMaxBytes(limit: JournalLimit, override?: number): number {
  return Math.max(MIN_MAX_BYTES, override ?? byteLimitFromEnv(limit.envName, limit.defaultBytes))
}

/** Reads the last `maxBytes` bytes of a journal; drops a partial leading line. */
async function readTail(filePath: string, maxBytes: number): Promise<string> {
  let handle
  try {
    handle = await open(filePath, 'r')
  } catch {
    return ''
  }
  try {
    const info = await handle.stat()
    if (info.size <= maxBytes) {
      return await handle.readFile({ encoding: 'utf8' })
    }
    const start = info.size - maxBytes
    const buffer = Buffer.alloc(maxBytes)
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, start)
    const tail = buffer.subarray(0, bytesRead).toString('utf8')
    const newline = tail.indexOf('\n')
    return newline === -1 ? '' : tail.slice(newline + 1)
  } finally {
    await handle.close()
  }
}

/**
 * Appends one JSONL line under a cross-process lock and keeps the file at or
 * below the limit by dropping the oldest lines.
 */
export async function appendJsonlLine(
  filePath: string,
  line: string,
  options: JournalWriteOptions,
): Promise<void> {
  const maxBytes = journalMaxBytes(options, options.maxBytes)
  const text = `${line}\n`
  const lineBytes = Buffer.byteLength(text, 'utf8')
  if (lineBytes > maxBytes) {
    throw new FileTooLargeError(filePath, lineBytes, maxBytes, options.envName)
  }
  const dir = dirname(filePath)
  await ensureDir(dir)
  await withLock(dir, options.lockName, async () => {
    let size = 0
    try {
      size = (await stat(filePath)).size
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code !== 'ENOENT') throw error
    }
    if (size + lineBytes <= maxBytes) {
      await appendFile(filePath, text, 'utf8')
      return
    }
    const raw = await readTail(filePath, maxBytes)
    const lines = raw
      .split('\n')
      .map((item) => item.trim())
      .filter(Boolean)
    lines.push(line)
    const sizeOf = (items: string[]): number => Buffer.byteLength(`${items.join('\n')}\n`, 'utf8')
    while (lines.length > 1 && sizeOf(lines) > maxBytes) lines.shift()
    if (sizeOf(lines) > maxBytes) {
      throw new FileTooLargeError(filePath, sizeOf(lines), maxBytes, options.envName)
    }
    await writeFileAtomic(filePath, `${lines.join('\n')}\n`)
  })
}

/** Reads a JSONL journal only when it fits the limit; `null` when missing. */
export async function readJsonlCapped(filePath: string, limit: JournalLimit, maxBytes: number): Promise<string | null> {
  return readTextFileCapped(filePath, maxBytes, limit.envName)
}
