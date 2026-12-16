import { dirname } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { assertKnownSchema, documentSchemaVersion, STORE_SCHEMA_VERSION } from './schema.js'

export type AppMode = 'container' | 'compose'
export type AppStatus = 'running' | 'stopped' | 'missing' | 'error' | 'unknown'

/**
 * What the console needs to know about an app this server started. Environment
 * values are never here: they go into a 0600 env file that Docker reads, and
 * only the variable names are recorded.
 */
export interface AppRecord {
  /** URL-safe name; also the container and compose-project suffix. */
  name: string
  mode: AppMode
  createdAt: string
  updatedAt: string
  /** Image tag for a build or a pull; the compose file's own images otherwise. */
  image: string
  /** Container name (container mode). */
  container: string
  /** Compose project name (compose mode). */
  project: string
  /** Build context or compose directory, absolute. */
  directory: string
  composeFile: string | null
  dockerfile: string | null
  /** Published URL, when the app exposes a port. */
  url: string | null
  bind: string
  port: { container: number; host: number | null } | null
  envFile: string | null
  envNames: string[]
  mounts: string[]
  command: string[]
  restartPolicy: string
  status: AppStatus
  lastError: string | null
}

interface AppFile {
  schemaVersion: number
  version: 1
  apps: AppRecord[]
}

export class AppStore {
  constructor(private readonly file: string) {}

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
  }

  private async load(): Promise<AppRecord[]> {
    const raw = await readTextFile(this.file)
    if (!raw) return []
    let parsed: Partial<AppFile>
    try {
      parsed = JSON.parse(raw) as Partial<AppFile>
    } catch {
      return []
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.apps)) return []
    if (documentSchemaVersion(parsed) !== null) assertKnownSchema(parsed, this.file)
    return parsed.apps.filter((app): app is AppRecord => typeof app?.name === 'string' && typeof app?.mode === 'string')
  }

  private async save(apps: AppRecord[]): Promise<void> {
    await this.init()
    const payload: AppFile = { schemaVersion: STORE_SCHEMA_VERSION, version: 1, apps }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(): Promise<AppRecord[]> {
    const apps = await this.load()
    return apps.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async get(name: string): Promise<AppRecord | null> {
    return (await this.load()).find((app) => app.name === name) ?? null
  }

  async saveRecord(record: AppRecord): Promise<AppRecord> {
    const apps = await this.load()
    const index = apps.findIndex((app) => app.name === record.name)
    if (index === -1) apps.push(record)
    else apps[index] = record
    await this.save(apps)
    return record
  }

  async patch(name: string, patch: Partial<Pick<AppRecord, 'status' | 'lastError' | 'url' | 'port' | 'updatedAt'>>): Promise<AppRecord | null> {
    const apps = await this.load()
    const record = apps.find((app) => app.name === name)
    if (!record) return null
    Object.assign(record, patch)
    await this.save(apps)
    return record
  }

  async remove(name: string): Promise<boolean> {
    const apps = await this.load()
    const next = apps.filter((app) => app.name !== name)
    if (next.length === apps.length) return false
    await this.save(next)
    return true
  }
}
