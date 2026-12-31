import { randomBytes } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, slugify, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { corruptionSummary, quarantineDirFor, quarantineFile, type CorruptSummary } from './quarantine.js'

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
  /** R592: optional project scope used by context pack filters. */
  projectId?: string
  createdAt: string
  updatedAt: string
}

function stringList(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : []
}

function normalizeHandoverRecord(parsed: unknown): HandoverRecord | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const obj = parsed as Record<string, unknown>
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null
  // A handover from an older release may carry only an id and a title; it is
  // readable, so it is not quarantined. A missing id is a schema error.
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt
      ? obj.updatedAt
      : typeof obj.createdAt === 'string' && obj.createdAt
        ? obj.createdAt
        : new Date(0).toISOString()
  return {
    id: obj.id.trim(),
    sessionId: typeof obj.sessionId === 'string' && obj.sessionId.trim() ? obj.sessionId.trim() : obj.id.trim(),
    agent: typeof obj.agent === 'string' ? obj.agent : 'unknown',
    title: typeof obj.title === 'string' ? obj.title : '',
    summary: typeof obj.summary === 'string' ? obj.summary : '',
    done: stringList(obj.done),
    next: stringList(obj.next),
    blockers: stringList(obj.blockers),
    artifacts: stringList(obj.artifacts),
    ...(typeof obj.projectId === 'string' && obj.projectId.trim() ? { projectId: obj.projectId.trim().slice(0, 64) } : {}),
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : updatedAt,
    updatedAt,
  }
}

export class HandoverStore {
  private readonly lockDir: string

  constructor(private readonly dir: string) {
    this.lockDir = join(dir, '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  /** Unreadable handovers of this store, already moved out of the way. */
  corruption(): CorruptSummary {
    return corruptionSummary('handovers')
  }

  /** Reads every handover once so unreadable ones move to quarantine at startup. */
  async scanCorruption(): Promise<CorruptSummary> {
    await this.list(10_000)
    return this.corruption()
  }

  private async quarantine(filePath: string, key: string, reason: 'invalid JSON' | 'record does not match the schema', writerLocked: boolean): Promise<HandoverRecord | null> {
    // A save may have replaced the invalid file since the scan read it.
    if (!writerLocked) {
      return withLock(this.lockDir, `handover-${key}`, () => this.readRecord(filePath, key, true))
    }
    await quarantineFile({
      store: 'handovers',
      key,
      file: filePath,
      reason,
      quarantineDir: quarantineDirFor(this.dir, 'handovers'),
    })
    return null
  }

  private async readRecord(filePath: string, key: string, writerLocked: boolean): Promise<HandoverRecord | null> {
    const raw = await readTextFile(filePath)
    if (raw === null) return null
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return this.quarantine(filePath, key, 'invalid JSON', writerLocked)
    }
    return normalizeHandoverRecord(parsed) ??
      this.quarantine(filePath, key, 'record does not match the schema', writerLocked)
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
    projectId?: string | null
  }): Promise<HandoverRecord> {
    const safeSession = slugify(input.sessionId, 'session')
    return withLock(this.lockDir, `handover-${safeSession}`, async () => {
      const filePath = join(this.dir, `${safeSession}.json`)
      const existing = await this.readRecord(filePath, safeSession, true)
      const done = (input.done ?? []).filter(Boolean)
      const next = (input.next ?? []).filter(Boolean)
      const blockers = (input.blockers ?? []).filter(Boolean)
      const artifacts = (input.artifacts ?? []).filter(Boolean)
      const projectId = input.projectId?.trim().slice(0, 64) || ''
      const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((value, index) => value === b[index])
      if (
        existing &&
        existing.sessionId === input.sessionId &&
        existing.agent === input.agent &&
        existing.title === input.title.trim() &&
        existing.summary === input.summary.trim() &&
        sameList(existing.done, done) &&
        sameList(existing.next, next) &&
        sameList(existing.blockers, blockers) &&
        sameList(existing.artifacts, artifacts) &&
        (existing.projectId ?? '') === projectId
      ) {
        // Repeated identical save: keep the record, ID, createdAt and updatedAt.
        return existing
      }
      const now = new Date().toISOString()
      const record: HandoverRecord = {
        id: existing?.id ?? `hnd_${randomBytes(5).toString('hex')}`,
        sessionId: input.sessionId,
        agent: input.agent,
        title: input.title.trim(),
        summary: input.summary.trim(),
        done,
        next,
        blockers,
        artifacts,
        ...(projectId ? { projectId } : {}),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      await writeFileAtomic(filePath, JSON.stringify(record, null, 2))
      return record
    })
  }

  private async *records(): AsyncGenerator<HandoverRecord> {
    await ensureDir(this.dir)
    const entries = await readdir(this.dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const filePath = join(this.dir, entry.name)
      const record = await this.readRecord(filePath, entry.name.slice(0, -5), false)
      if (!record) continue
      yield record
    }
  }

  /** Count before pagination. Keep only the session keys and the five latest rows. */
  async overview() {
    const sessionIds: string[] = []
    const recent: HandoverRecord[] = []
    for await (const record of this.records()) {
      sessionIds.push(record.sessionId)
      if (recent.length === 5 && record.updatedAt.localeCompare(recent[4]!.updatedAt) <= 0) continue
      recent.push(record)
      recent.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      if (recent.length > 5) recent.pop()
    }
    return { sessionIds, recent }
  }

  async list(limit = 50): Promise<HandoverRecord[]> {
    const records: HandoverRecord[] = []
    for await (const record of this.records()) records.push(record)
    records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return records.slice(0, limit)
  }

  async read(idOrSession: string): Promise<HandoverRecord | null> {
    let match: HandoverRecord | null = null
    for await (const record of this.records()) {
      if (record.id !== idOrSession && record.sessionId !== idOrSession) continue
      if (!match || record.updatedAt.localeCompare(match.updatedAt) > 0) match = record
    }
    return match
  }
}
