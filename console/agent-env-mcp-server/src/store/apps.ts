import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { assertKnownSchema, STORE_SCHEMA_VERSION } from './schema.js'

export interface AppRecord {
  name: string
  mode: 'container' | 'compose'
  status: string
  url: string | null
  image: string
  container: string | null
  project: string | null
  updatedAt: string
  lastError: string | null
}

interface AppsFileShape {
  schemaVersion: number
  version: 1
  apps: AppRecord[]
}

function isAppsFile(value: unknown): boolean {
  return Array.isArray((value as Partial<AppsFileShape>).apps)
}

export class AppStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await readJsonStateFile(this.filePath, { store: 'apps', requireObject: true, validate: isAppsFile })
  }

  private async load(): Promise<AppRecord[]> {
    const read = await readJsonStateFile(this.filePath, { store: 'apps', requireObject: true, validate: isAppsFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    const parsed = read.value as Partial<AppsFileShape>
    assertKnownSchema(parsed, join('store', 'apps.json'))
    return Array.isArray(parsed.apps) ? parsed.apps : []
  }

  private async persist(apps: AppRecord[]): Promise<void> {
    const payload: AppsFileShape = { schemaVersion: STORE_SCHEMA_VERSION, version: 1, apps }
    await writeFileAtomic(this.filePath, JSON.stringify(payload, null, 2))
  }

  async list(): Promise<AppRecord[]> {
    const apps = await this.load()
    return apps.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async get(name: string): Promise<AppRecord | null> {
    const apps = await this.load()
    return apps.find((a) => a.name === name) ?? null
  }

  async save(record: AppRecord): Promise<AppRecord> {
    return withLock(this.lockDir, 'apps', async () => {
      const apps = await this.load()
      const idx = apps.findIndex((a) => a.name === record.name)
      if (idx >= 0) apps[idx] = record
      else apps.push(record)
      await this.persist(apps)
      return record
    })
  }

  async remove(name: string): Promise<boolean> {
    return withLock(this.lockDir, 'apps', async () => {
      const apps = await this.load()
      const next = apps.filter((a) => a.name !== name)
      if (next.length === apps.length) return false
      await this.persist(next)
      return true
    })
  }
}
