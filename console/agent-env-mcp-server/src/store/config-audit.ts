/**
 * R550: server configuration audit trail.
 *
 * Append-only JSONL log of who changed what in server settings: keys, policies,
 * flags, limits and trusted tool descriptions. Every line carries a time, an
 * actor, the category and target, and the before/after values (secrets are
 * never included).
 */
import { randomBytes } from 'node:crypto'
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { withLock } from '../lib/lock.js'

export type ConfigAuditCategory =
  | 'key'
  | 'policy'
  | 'flag'
  | 'limit'
  | 'trusted_description'
  | 'other'

export interface ConfigAuditEntry {
  id: string
  at: string
  actor: string
  actorRole: string | null
  category: ConfigAuditCategory
  action: string
  target: string
  before: unknown
  after: unknown
  note: string | null
}

export interface ConfigAuditListOptions {
  limit?: number
  category?: ConfigAuditCategory | null
  target?: string | null
  actor?: string | null
}

export class ConfigAuditStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = `${dirname(filePath)}/.locks`
  }

  async init(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
  }

  async record(input: {
    actor: string
    actorRole?: string | null
    category: ConfigAuditCategory
    action: string
    target: string
    before: unknown
    after: unknown
    note?: string | null
    at?: string
  }): Promise<ConfigAuditEntry> {
    const entry: ConfigAuditEntry = {
      id: `cfa_${randomBytes(8).toString('hex')}`,
      at: input.at ?? new Date().toISOString(),
      actor: input.actor || 'operator',
      actorRole: input.actorRole ?? null,
      category: input.category,
      action: input.action,
      target: input.target,
      before: input.before ?? null,
      after: input.after ?? null,
      note: input.note ?? null,
    }
    await withLock(this.lockDir, 'config-audit', async () => {
      await mkdir(dirname(this.filePath), { recursive: true })
      await appendFile(this.filePath, `${JSON.stringify(entry)}\n`, 'utf8')
    })
    return entry
  }

  async list(options: ConfigAuditListOptions = {}): Promise<ConfigAuditEntry[]> {
    const raw = await readFile(this.filePath, 'utf8').catch(() => '')
    const entries: ConfigAuditEntry[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as ConfigAuditEntry
        if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string') continue
        entries.push(parsed)
      } catch {
        // Skip a corrupt line instead of hiding the rest of the trail.
      }
    }
    const limit = Math.min(Math.max(options.limit ?? 200, 1), 1000)
    const filtered = entries.filter((entry) => {
      if (options.category && entry.category !== options.category) return false
      if (options.target && !entry.target.toLowerCase().includes(options.target.toLowerCase())) return false
      if (options.actor && !entry.actor.toLowerCase().includes(options.actor.toLowerCase())) return false
      return true
    })
    return filtered.reverse().slice(0, limit)
  }
}
