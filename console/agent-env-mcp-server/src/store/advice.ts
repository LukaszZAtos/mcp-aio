/**
 * The decision log: one line per advice call, so a restart shows the same
 * "not worth it" verdicts and a torn line is counted, not fatal.
 *
 * R195: the file is bounded (`AGENT_ENV_ADVICE_MAX_BYTES`, 8 MiB by default).
 * `append` runs under a lock, keeps the newest lines that fit and replaces
 * the file atomically. `list` reads the whole file only when it fits the
 * limit; a larger file fails with a controlled error that names the limit.
 */
import { randomBytes } from 'node:crypto'
import { open, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { byteLimitFromEnv, FileTooLargeError, readTextFileCapped } from '../lib/bounded-read.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import type { Advice } from '../optimization/advice.js'

export const ADVICE_MAX_BYTES = 8 * 1024 * 1024

export interface AdviceRecord {
  version: 1
  id: string
  at: string
  advice: Advice
  durationMs: number
  ledgerId: string | null
}

export class AdviceStore {
  readonly lockDir: string
  readonly maxBytes: number

  constructor(
    readonly filePath: string,
    options?: { maxBytes?: number },
  ) {
    this.lockDir = dirname(filePath)
    this.maxBytes = Math.max(256, options?.maxBytes ?? byteLimitFromEnv('AGENT_ENV_ADVICE_MAX_BYTES', ADVICE_MAX_BYTES))
  }

  /** Reads the newest bytes that fit the limit; drops a partial leading line. */
  private async readTail(): Promise<string> {
    let info
    try {
      info = await open(this.filePath, 'r')
    } catch {
      return ''
    }
    try {
      const st = await info.stat()
      if (st.size <= this.maxBytes) {
        return await info.readFile({ encoding: 'utf8' })
      }
      const start = st.size - this.maxBytes
      const buffer = Buffer.alloc(this.maxBytes)
      const { bytesRead } = await info.read(buffer, 0, this.maxBytes, start)
      const tail = buffer.subarray(0, bytesRead).toString('utf8')
      const newline = tail.indexOf('\n')
      return newline === -1 ? '' : tail.slice(newline + 1)
    } finally {
      await info.close()
    }
  }

  async append(input: Omit<AdviceRecord, 'version' | 'id' | 'at'>): Promise<AdviceRecord> {
    const record: AdviceRecord = {
      version: 1,
      id: `adv_${randomBytes(8).toString('hex')}`,
      at: new Date().toISOString(),
      ...input,
    }
    await ensureDir(this.lockDir)
    return withLock(this.lockDir, 'advice', async () => {
      const raw = await this.readTail()
      const lines = raw
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
      lines.push(JSON.stringify(record))
      const sizeOf = (items: string[]): number => Buffer.byteLength(`${items.join('\n')}\n`, 'utf8')
      while (lines.length > 1 && sizeOf(lines) > this.maxBytes) lines.shift()
      if (sizeOf(lines) > this.maxBytes) {
        throw new FileTooLargeError(this.filePath, sizeOf(lines), this.maxBytes, 'AGENT_ENV_ADVICE_MAX_BYTES')
      }
      await writeFileAtomic(this.filePath, `${lines.join('\n')}\n`)
      return record
    })
  }

  async list(filter: { decision?: 'optimize' | 'do_not_optimize'; taskClass?: string; limit?: number } = {}): Promise<{
    records: AdviceRecord[]
    total: number
    skippedLines: number
    file: string
  }> {
    let raw = ''
    try {
      raw = (await readTextFileCapped(this.filePath, this.maxBytes, 'AGENT_ENV_ADVICE_MAX_BYTES')) ?? ''
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      return { records: [], total: 0, skippedLines: 0, file: this.filePath }
    }
    const records: AdviceRecord[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as AdviceRecord
        if (!parsed || typeof parsed.id !== 'string' || !parsed.advice || typeof parsed.advice.reason !== 'string') {
          skippedLines += 1
          continue
        }
        records.push({ ...parsed, version: 1 })
      } catch {
        skippedLines += 1
      }
    }
    const matched = records.filter((record) => {
      if (filter.decision && record.advice.decision !== filter.decision) return false
      if (filter.taskClass && record.advice.taskClass !== filter.taskClass) return false
      return true
    })
    return {
      records: [...matched].reverse().slice(0, Math.max(1, Math.min(filter.limit ?? 20, 200))),
      total: matched.length,
      skippedLines,
      file: this.filePath,
    }
  }
}
