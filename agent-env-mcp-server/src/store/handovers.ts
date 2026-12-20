import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, readTextFile, removeTree, slugify, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export interface Handover {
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

export interface HandoverInput {
  sessionId: string
  agent: string
  title: string
  summary?: string
  done?: string[]
  next?: string[]
  blockers?: string[]
  artifacts?: string[]
  /** Defaults to the session id, so a session owns exactly one handover. */
  id?: string
  mode?: 'overwrite' | 'append'
}

function cleanList(values: string[] | undefined): string[] {
  if (!values) return []
  const seen = new Set<string>()
  for (const value of values) {
    const trimmed = value.trim()
    if (trimmed) seen.add(trimmed)
  }
  return [...seen]
}

function isHandover(value: unknown): value is Handover {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Partial<Handover>
  return typeof record.id === 'string' && typeof record.sessionId === 'string' && typeof record.title === 'string'
}

/**
 * A handover is the note one session leaves for the next one: what was done,
 * what comes next, what is blocking. One file per session, JSON, newest first.
 */
export class HandoverStore {
  constructor(private readonly dir: string) {}

  async init(): Promise<void> {
    await ensureDir(this.dir)
  }

  private fileFor(id: string): string {
    return join(this.dir, `${slugify(id, 'handover')}.json`)
  }

  private async readFile(path: string): Promise<Handover | null> {
    const raw = await readTextFile(path)
    if (raw === null) return null
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!isHandover(parsed)) return null
      return {
        ...parsed,
        agent: typeof parsed.agent === 'string' ? parsed.agent : 'unknown',
        summary: typeof parsed.summary === 'string' ? parsed.summary : '',
        done: Array.isArray(parsed.done) ? parsed.done.filter((item): item is string => typeof item === 'string') : [],
        next: Array.isArray(parsed.next) ? parsed.next.filter((item): item is string => typeof item === 'string') : [],
        blockers: Array.isArray(parsed.blockers) ? parsed.blockers.filter((item): item is string => typeof item === 'string') : [],
        artifacts: Array.isArray(parsed.artifacts) ? parsed.artifacts.filter((item): item is string => typeof item === 'string') : [],
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date(0).toISOString(),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
      }
    } catch {
      return null
    }
  }

  async list(limit = 100): Promise<Handover[]> {
    await this.init()
    let names: string[]
    try {
      names = (await readdir(this.dir)).filter((name) => name.endsWith('.json'))
    } catch {
      return []
    }
    const records: Handover[] = []
    for (const name of names) {
      const record = await this.readFile(join(this.dir, name))
      if (record) records.push(record)
    }
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit)
  }

  async get(id: string): Promise<Handover | null> {
    const direct = await this.readFile(this.fileFor(id))
    if (direct && (direct.id === id || direct.sessionId === id)) return direct
    const all = await this.list(Number.POSITIVE_INFINITY)
    return all.find((record) => record.id === id || record.sessionId === id) ?? null
  }

  async save(input: HandoverInput): Promise<{ created: boolean; handover: Handover }> {
    await this.init()
    const id = input.id?.trim() || input.sessionId.trim()
    if (!id) throw new Error('A handover needs a session_id (or an explicit id).')
    return withLock(join(this.dir, '.locks'), `handover-${slugify(id, 'handover')}`, () => this.saveNow(input, id))
  }

  /** Read-merge-write of one handover, called under its lock. */
  private async saveNow(input: HandoverInput, id: string): Promise<{ created: boolean; handover: Handover }> {
    const existing = await this.get(id)
    const now = new Date().toISOString()
    const mode = input.mode ?? 'overwrite'
    const merge = <T>(before: T[], after: T[] | undefined): T[] => {
      if (after === undefined) return before
      if (mode === 'overwrite') return after
      const seen = new Set(before.map((value) => JSON.stringify(value)))
      const merged = [...before]
      for (const value of after) {
        if (!seen.has(JSON.stringify(value))) merged.push(value)
      }
      return merged
    }
    const summary =
      mode === 'append' && existing && input.summary
        ? `${existing.summary.trim()}\n\n${input.summary.trim()}`.trim()
        : (input.summary ?? existing?.summary ?? '')

    const handover: Handover = {
      id,
      sessionId: input.sessionId.trim() || existing?.sessionId || id,
      agent: input.agent.trim() || existing?.agent || 'unknown',
      title: input.title.trim() || existing?.title || '(untitled handover)',
      summary,
      done: cleanList(merge(existing?.done ?? [], input.done)),
      next: cleanList(merge(existing?.next ?? [], input.next)),
      blockers: cleanList(merge(existing?.blockers ?? [], input.blockers)),
      artifacts: cleanList(merge(existing?.artifacts ?? [], input.artifacts)),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await writeFileAtomic(this.fileFor(id), `${JSON.stringify(handover, null, 2)}\n`)
    return { created: existing === null, handover }
  }

  async delete(id: string): Promise<boolean> {
    const record = await this.get(id)
    if (!record) return false
    await removeTree(this.fileFor(record.id))
    return true
  }
}
