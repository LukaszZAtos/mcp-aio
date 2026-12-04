import { randomBytes } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, slugify, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export interface HandoverRecord {
  id: string
  sessionId: string
  agent: string
  title: string
  summary: string
  done: string[]
  next: string[]
  blockers: string[]
  artifacts: string[]
  createdAt: string
  updatedAt: string
}

export class HandoverStore {
  private readonly lockDir: string

  constructor(private readonly dir: string) {
    this.lockDir = join(dir, '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  async save(input: {
    sessionId: string
    agent: string
    title: string
    summary: string
    done?: string[]
    next?: string[]
    blockers?: string[]
    artifacts?: string[]
  }): Promise<HandoverRecord> {
    const safeSession = slugify(input.sessionId, 'session')
    return withLock(this.lockDir, `handover-${safeSession}`, async () => {
      const filePath = join(this.dir, `${safeSession}.json`)
      const existingRaw = await readTextFile(filePath)
      let existing: HandoverRecord | null = null
      if (existingRaw) {
        try {
          existing = JSON.parse(existingRaw) as HandoverRecord
        } catch {
          existing = null
        }
      }
      const now = new Date().toISOString()
      const record: HandoverRecord = {
        id: existing?.id ?? `hnd_${randomBytes(5).toString('hex')}`,
        sessionId: input.sessionId,
        agent: input.agent,
        title: input.title.trim(),
        summary: input.summary.trim(),
        done: (input.done ?? []).filter(Boolean),
        next: (input.next ?? []).filter(Boolean),
        blockers: (input.blockers ?? []).filter(Boolean),
        artifacts: (input.artifacts ?? []).filter(Boolean),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      await writeFileAtomic(filePath, JSON.stringify(record, null, 2))
      return record
    })
  }

  async list(limit = 50): Promise<HandoverRecord[]> {
    await ensureDir(this.dir)
    const entries = await readdir(this.dir, { withFileTypes: true }).catch(() => [])
    const records: HandoverRecord[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const raw = await readTextFile(join(this.dir, entry.name))
      if (!raw) continue
      try {
        records.push(JSON.parse(raw) as HandoverRecord)
      } catch {
        // skip corrupt file
      }
    }
    records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return records.slice(0, limit)
  }

  async read(idOrSession: string): Promise<HandoverRecord | null> {
    const all = await this.list(500)
    return all.find((h) => h.id === idOrSession || h.sessionId === idOrSession) ?? null
  }
}
