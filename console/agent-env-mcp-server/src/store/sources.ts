import { readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { Config } from '../config.js'
import { ensureDir, readTextFile, slugify, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'

export type SourceKind = 'github' | 'git' | 'url' | 'skills-sh' | 'mcp'

export interface SourceRecord {
  id: string
  kind: SourceKind
  label: string
  target: string
  path: string
  ref: string
  builtin: boolean
  lastSyncAt: string | null
  lastError: string | null
}

export interface CatalogEntry {
  name: string
  description: string
  url?: string
  sourceId: string
  path?: string
  instructions?: string
}

export interface CachedCatalog {
  sourceId: string
  fetchedAt: string
  entries: CatalogEntry[]
}

interface SourcesFileShape {
  version: 1
  sources: SourceRecord[]
}

export function defaultSources(config: Config): SourceRecord[] {
  return [
    {
      id: 'skills-sh',
      kind: 'skills-sh',
      label: 'skills.sh Directory',
      target: config.skillsShApi,
      path: '',
      ref: 'main',
      builtin: true,
      lastSyncAt: null,
      lastError: null,
    },
    {
      id: 'mcp-registry',
      kind: 'mcp',
      label: 'Official MCP Registry',
      target: config.mcpRegistry,
      path: '',
      ref: 'main',
      builtin: true,
      lastSyncAt: null,
      lastError: null,
    },
    {
      id: 'anthropic-skills',
      kind: 'github',
      label: 'Anthropic Skills',
      target: 'anthropics/skills',
      path: 'skills',
      ref: 'main',
      builtin: true,
      lastSyncAt: null,
      lastError: null,
    },
  ]
}

export class SourceStore {
  private readonly lockDir: string

  constructor(
    private readonly filePath: string,
    private readonly cacheDir: string,
    private readonly defaults: SourceRecord[],
  ) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await ensureDir(this.cacheDir)
    const read = await readJsonStateFile(this.filePath, { store: 'sources', requireObject: true })
    if (read.ok && read.missing) {
      await writeFileAtomic(this.filePath, JSON.stringify({ version: 1, sources: this.defaults }, null, 2))
    }
  }

  private async load(): Promise<SourceRecord[]> {
    const read = await readJsonStateFile(this.filePath, { store: 'sources', requireObject: true })
    if (!read.ok) throw read.error
    if (read.missing) return [...this.defaults]
    const parsed = read.value as Partial<SourcesFileShape>
    return Array.isArray(parsed.sources) ? parsed.sources : [...this.defaults]
  }

  private async persist(sources: SourceRecord[]): Promise<void> {
    await writeFileAtomic(this.filePath, JSON.stringify({ version: 1, sources }, null, 2))
  }

  async list(): Promise<SourceRecord[]> {
    return this.load()
  }

  async get(id: string): Promise<SourceRecord | null> {
    const sources = await this.load()
    return sources.find((s) => s.id === id) ?? null
  }

  async add(input: {
    id?: string
    kind: SourceKind
    label: string
    target: string
    path?: string
    ref?: string
  }): Promise<SourceRecord> {
    const id = slugify(input.id || input.label, 'source')
    return withLock(this.lockDir, 'sources', async () => {
      const sources = await this.load()
      if (sources.some((s) => s.id === id)) {
        throw new Error(`Source "${id}" already exists.`)
      }
      const record: SourceRecord = {
        id,
        kind: input.kind,
        label: input.label.trim(),
        target: input.target.trim(),
        path: (input.path ?? '').trim(),
        ref: (input.ref ?? 'main').trim() || 'main',
        builtin: false,
        lastSyncAt: null,
        lastError: null,
      }
      sources.push(record)
      await this.persist(sources)
      return record
    })
  }

  async remove(id: string): Promise<boolean> {
    return withLock(this.lockDir, 'sources', async () => {
      const sources = await this.load()
      const target = sources.find((s) => s.id === id)
      if (!target) return false
      if (target.builtin) {
        throw new Error(`Built-in source "${id}" cannot be removed.`)
      }
      await this.persist(sources.filter((s) => s.id !== id))
      return true
    })
  }

  async markSync(id: string, error: string | null): Promise<void> {
    await withLock(this.lockDir, 'sources', async () => {
      const sources = await this.load()
      const target = sources.find((s) => s.id === id)
      if (!target) return
      target.lastSyncAt = new Date().toISOString()
      target.lastError = error
      await this.persist(sources)
    })
  }

  async readCatalog(sourceId: string): Promise<CachedCatalog | null> {
    const raw = await readTextFile(join(this.cacheDir, `${slugify(sourceId)}.json`))
    if (!raw) return null
    try {
      return JSON.parse(raw) as CachedCatalog
    } catch {
      return null
    }
  }

  async writeCatalog(sourceId: string, catalog: CachedCatalog): Promise<void> {
    await writeFileAtomic(join(this.cacheDir, `${slugify(sourceId)}.json`), JSON.stringify(catalog, null, 2))
  }

  async catalogInfo(): Promise<Map<string, { count: number; fetchedAt: string }>> {
    const map = new Map<string, { count: number; fetchedAt: string }>()
    const entries = await readdir(this.cacheDir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const raw = await readTextFile(join(this.cacheDir, entry.name))
      if (!raw) continue
      try {
        const parsed = JSON.parse(raw) as CachedCatalog
        if (parsed.sourceId && Array.isArray(parsed.entries)) {
          map.set(parsed.sourceId, { count: parsed.entries.length, fetchedAt: parsed.fetchedAt })
        }
      } catch {
        // ignore
      }
    }
    return map
  }
}
