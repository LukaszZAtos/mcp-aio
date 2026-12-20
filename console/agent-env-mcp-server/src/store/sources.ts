import { randomUUID } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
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
  revision?: string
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
  syncId?: string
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
        revision: randomUUID(),
        lastSyncAt: null,
        lastError: null,
      }
      // Older versions left the catalog behind when deleting a source.
      await rm(join(this.cacheDir, id + '.json'), { force: true })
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
      await rm(join(this.cacheDir, slugify(id) + '.json'), { force: true })
      await this.persist(sources.filter((s) => s.id !== id))
      return true
    })
  }

  private assertCurrent(source: SourceRecord, current: SourceRecord | null | undefined): asserts current is SourceRecord {
    if (!current || current.revision !== source.revision || current.kind !== source.kind ||
        current.target !== source.target || current.path !== source.path || current.ref !== source.ref) {
      throw new Error('Catalog source changed. Select the current source and retry.')
    }
  }

  async currentSource(source: SourceRecord): Promise<SourceRecord> {
    const current = await this.get(source.id)
    this.assertCurrent(source, current)
    return current
  }

  async completeSync(source: SourceRecord, previous: CachedCatalog | null, result: CachedCatalog | string) {
    // Network I/O stays outside the lock. The first successful refresh of a
    // snapshot wins across workers. An older response cannot undo it.
    return withLock(this.lockDir, 'sources', async () => {
      const sources = await this.load()
      const current = sources.find(item => item.id === source.id)
      this.assertCurrent(source, current)
      const latest = await this.readCatalog(source.id)
      if (latest && (!previous || latest.syncId !== previous.syncId || latest.fetchedAt !== previous.fetchedAt)) {
        return { catalog: latest, refreshFailed: current.lastError !== null }
      }
      if (typeof result !== 'string') {
        await writeFileAtomic(join(this.cacheDir, slugify(source.id) + '.json'), JSON.stringify(result, null, 2))
      }
      current.lastSyncAt = new Date().toISOString()
      current.lastError = typeof result === 'string' ? result : null
      await this.persist(sources)
      return null
    })
  }

  async readCatalog(sourceId: string): Promise<CachedCatalog | null> {
    const raw = await readTextFile(join(this.cacheDir, `${slugify(sourceId)}.json`))
    if (!raw) return null
    try {
      const catalog = JSON.parse(raw) as CachedCatalog
      if (catalog.sourceId !== sourceId || !Array.isArray(catalog.entries) ||
          !Number.isFinite(Date.parse(catalog.fetchedAt)) ||
          catalog.entries.some(entry => entry?.sourceId !== sourceId ||
            typeof entry.name !== 'string' || typeof entry.description !== 'string')) return null
      return catalog
    } catch {
      return null
    }
  }

  async catalogInfo(): Promise<Map<string, { count: number; fetchedAt: string }>> {
    const map = new Map<string, { count: number; fetchedAt: string }>()
    const entries = await readdir(this.cacheDir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const id = entry.name.slice(0, -5)
      if (id !== slugify(id)) continue
      const catalog = await this.readCatalog(id)
      if (catalog) map.set(id, { count: catalog.entries.length, fetchedAt: catalog.fetchedAt })
    }
    return map
  }
}
