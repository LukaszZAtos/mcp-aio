import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { assertKnownSchema, STORE_SCHEMA_VERSION } from './schema.js'

export type ResumeAction = 'task_add' | 'task_update' | 'handover_save' | 'plan_save'
export type ResumeKind = 'task' | 'handover' | 'plan'

export interface ResumeMarker {
  at: string
  sessionId: string
  agent: string
  action: ResumeAction
  kind: ResumeKind
  id: string
  title: string
  status?: string
}

export interface ResumeFile {
  schemaVersion: number
  version: 1
  lastWorkedOn: ResumeMarker | null
}

function normalizeMarker(raw: unknown): ResumeMarker | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (
    typeof obj.at !== 'string' ||
    typeof obj.sessionId !== 'string' ||
    typeof obj.agent !== 'string' ||
    typeof obj.action !== 'string' ||
    typeof obj.kind !== 'string' ||
    typeof obj.id !== 'string' ||
    typeof obj.title !== 'string'
  ) {
    return null
  }
  const marker: ResumeMarker = {
    at: obj.at,
    sessionId: obj.sessionId,
    agent: obj.agent,
    action: obj.action as ResumeAction,
    kind: obj.kind as ResumeKind,
    id: obj.id,
    title: obj.title,
  }
  if (typeof obj.status === 'string') marker.status = obj.status
  return marker
}

/**
 * Durable pointer to the last piece of work: the most recent task, handover or
 * task plan. It lives in AGENT_ENV_HOME/resume.json so a restarted server can
 * answer "where did I stop?" without any in-process memory. The actual task,
 * handover and plan records stay in their own stores; this file holds only the
 * pointer and its timestamp/session ID.
 */
export class ResumeStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await readJsonStateFile(this.filePath, { store: 'resume', requireObject: true })
  }

  private async load(): Promise<ResumeFile> {
    const read = await readJsonStateFile(this.filePath, { store: 'resume', requireObject: true })
    if (!read.ok) throw read.error
    if (read.missing) return { schemaVersion: STORE_SCHEMA_VERSION, version: 1, lastWorkedOn: null }
    const parsed = read.value as Record<string, unknown>
    assertKnownSchema(parsed, join('store', 'resume.json'))
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      lastWorkedOn: normalizeMarker(parsed.lastWorkedOn),
    }
  }

  async read(): Promise<ResumeFile> {
    return this.load()
  }

  async mark(marker: ResumeMarker): Promise<ResumeMarker> {
    return withLock(this.lockDir, 'resume', async () => {
      const normalized: ResumeMarker = {
        at: marker.at,
        sessionId: marker.sessionId,
        agent: marker.agent,
        action: marker.action,
        kind: marker.kind,
        id: marker.id,
        title: marker.title,
        ...(marker.status ? { status: marker.status } : {}),
      }
      await writeFileAtomic(
        this.filePath,
        JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, lastWorkedOn: normalized }, null, 2),
      )
      return normalized
    })
  }
}
