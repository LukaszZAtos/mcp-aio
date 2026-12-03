import { dirname } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'

/**
 * A Cloudflare Pages deployment this server made. The token is never here: it
 * lives in the environment or the encrypted secret store, and this record holds
 * only what a later `pages_list` needs to say which folder produced a project.
 */
export interface PagesRecord {
  project: string
  /** Folder in the workspace the files came from, absolute. */
  directory: string
  /** The stable project URL, e.g. https://demo.pages.dev. */
  url: string
  /** The deployment Cloudflare created for this upload. */
  deploymentId: string
  deploymentUrl: string
  environment: string
  branch: string
  files: number
  bytes: number
  createdAt: string
  updatedAt: string
}

interface PagesFile {
  version: 1
  pages: PagesRecord[]
}

export class PagesStore {
  constructor(private readonly file: string) {}

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
  }

  private async load(): Promise<PagesRecord[]> {
    const raw = await readTextFile(this.file)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<PagesFile>
      if (!Array.isArray(parsed.pages)) return []
      return parsed.pages.filter((page): page is PagesRecord => typeof page?.project === 'string' && typeof page?.url === 'string')
    } catch {
      return []
    }
  }

  private async save(pages: PagesRecord[]): Promise<void> {
    await this.init()
    const payload: PagesFile = { version: 1, pages }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(): Promise<PagesRecord[]> {
    return (await this.load()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async get(project: string): Promise<PagesRecord | null> {
    return (await this.load()).find((page) => page.project === project) ?? null
  }

  async saveRecord(record: PagesRecord): Promise<PagesRecord> {
    const pages = await this.load()
    const index = pages.findIndex((page) => page.project === record.project)
    if (index === -1) pages.push(record)
    else pages[index] = record
    await this.save(pages)
    return record
  }

  async remove(project: string): Promise<boolean> {
    const pages = await this.load()
    const next = pages.filter((page) => page.project !== project)
    if (next.length === pages.length) return false
    await this.save(next)
    return true
  }
}
