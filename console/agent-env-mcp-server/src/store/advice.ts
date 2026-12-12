/**
 * The decision log: one line per advice call, so a restart shows the same
 * "not worth it" verdicts and a torn line is counted, not fatal.
 */
import { appendFile, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { ensureDir } from '../lib/fsx.js'
import type { Advice } from '../optimization/advice.js'

export interface AdviceRecord {
  version: 1
  id: string
  at: string
  advice: Advice
  durationMs: number
  ledgerId: string | null
}

import { randomBytes } from 'node:crypto'

export class AdviceStore {
  constructor(readonly filePath: string) {}

  async append(input: Omit<AdviceRecord, 'version' | 'id' | 'at'>): Promise<AdviceRecord> {
    const record: AdviceRecord = {
      version: 1,
      id: `adv_${randomBytes(8).toString('hex')}`,
      at: new Date().toISOString(),
      ...input,
    }
    await ensureDir(dirname(this.filePath))
    await appendFile(this.filePath, `${JSON.stringify(record)}\n`, 'utf8')
    return record
  }

  async list(filter: { decision?: 'optimize' | 'do_not_optimize'; taskClass?: string; limit?: number } = {}): Promise<{
    records: AdviceRecord[]
    total: number
    skippedLines: number
    file: string
  }> {
    let raw = ''
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch {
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
