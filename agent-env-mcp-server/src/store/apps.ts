import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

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
  version: 1
  apps: AppRecord[]
}

export class AppStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async load(): Promise<AppRecord[]> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<AppsFileShape>
      return Array.isArray(parsed.apps) ? parsed.apps : []
    } catch {
      return []
    }
  }

  private async persist(apps: AppRecord[]): Promise<void> {
    const payload: AppsFileShape = { version: 1, apps }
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
