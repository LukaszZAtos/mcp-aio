import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export interface PagesLocalDeploymentRecord {
  id: string
  cloudflareId: string | null
  projectName: string
  branch: string | null
  environment: 'production' | 'preview'
  url: string | null
  productionUrl: string | null
  sourceScope: 'workspace' | 'sandbox'
  sourcePath: string
  outputPath: string
  buildRan: boolean
  buildScript: string | null
  buildLogs: string
  filesUploaded: number
  totalBytes: number
  status: 'succeeded' | 'failed'
  error: string | null
  author: string
  createdAt: string
}

interface PagesStoreFile {
  version: 1
  deployments: PagesLocalDeploymentRecord[]
}

const MAX_LOCAL_RECORDS = 500
const MAX_BUILD_LOG_CHARS = 16_000

export class CloudflarePagesStore {
  constructor(private readonly file: string) {}

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    const raw = await readTextFile(this.file)
    if (!raw) {
      await this.writeAll([])
    }
  }

  private async readAll(): Promise<PagesLocalDeploymentRecord[]> {
    const raw = await readTextFile(this.file)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<PagesStoreFile>
      if (!Array.isArray(parsed.deployments)) return []
      return parsed.deployments
    } catch {
      return []
    }
  }

  private async writeAll(deployments: PagesLocalDeploymentRecord[]): Promise<void> {
    const payload: PagesStoreFile = {
      version: 1,
      deployments: deployments.slice(0, MAX_LOCAL_RECORDS),
    }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(projectName?: string, limit = 100): Promise<PagesLocalDeploymentRecord[]> {
    await this.init()
    const all = await this.readAll()
    const filtered = projectName
      ? all.filter((d) => d.projectName.toLowerCase() === projectName.trim().toLowerCase())
      : all
    return filtered.slice(0, Math.max(1, Math.min(limit, MAX_LOCAL_RECORDS)))
  }

  async get(idOrCloudflareId: string): Promise<PagesLocalDeploymentRecord | null> {
    await this.init()
    const all = await this.readAll()
    return all.find((d) => d.id === idOrCloudflareId || d.cloudflareId === idOrCloudflareId) ?? null
  }

  async record(
    input: Omit<PagesLocalDeploymentRecord, 'id' | 'createdAt'>,
  ): Promise<PagesLocalDeploymentRecord> {
    await this.init()
    return withLock(this.lockDir, 'cloudflare-pages', async () => {
      const all = await this.readAll()
      const entry: PagesLocalDeploymentRecord = {
        ...input,
        id: `cfp_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`,
        buildLogs:
          input.buildLogs.length > MAX_BUILD_LOG_CHARS
            ? `…${input.buildLogs.slice(-MAX_BUILD_LOG_CHARS)}`
            : input.buildLogs,
        createdAt: new Date().toISOString(),
      }
      all.unshift(entry)
      await this.writeAll(all)
      return entry
    })
  }

  async removeDeployment(idOrCloudflareId: string): Promise<number> {
    await this.init()
    return withLock(this.lockDir, 'cloudflare-pages', async () => {
      const all = await this.readAll()
      const next = all.filter((d) => d.id !== idOrCloudflareId && d.cloudflareId !== idOrCloudflareId)
      const removed = all.length - next.length
      if (removed > 0) await this.writeAll(next)
      return removed
    })
  }

  async removeProject(projectName: string): Promise<number> {
    await this.init()
    const target = projectName.trim().toLowerCase()
    return withLock(this.lockDir, 'cloudflare-pages', async () => {
      const all = await this.readAll()
      const next = all.filter((d) => d.projectName.toLowerCase() !== target)
      const removed = all.length - next.length
      if (removed > 0) await this.writeAll(next)
      return removed
    })
  }
}
