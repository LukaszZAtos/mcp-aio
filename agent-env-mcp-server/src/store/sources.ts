import { join } from 'node:path'

import type { Config } from '../config.js'
import { isHttpUrl } from '../lib/http.js'
import { ensureDir, pathExists, readTextFile, slugify, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { assertGitTarget } from '../sources/git.js'
import { parseGithubTarget } from '../sources/github.js'
import { SOURCE_KINDS, type Catalog, type SourceInput, type SourceKind, type SourceRecord } from '../sources/types.js'

function labelFor(kind: SourceKind, target: string): string {
  if (kind === 'github') {
    try {
      const { owner, repo } = parseGithubTarget(target)
      return `${owner}/${repo}`
    } catch {
      return target
    }
  }
  if (kind === 'skills-sh') return 'skills.sh'
  if (kind === 'mcp') return 'mcp registry'
  try {
    const url = new URL(target)
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? target : `${url.hostname}${url.pathname.replace(/\/$/, '')}`
  } catch {
    return target.split('/').filter(Boolean).slice(-2).join('/') || target
  }
}

function idFor(kind: SourceKind, target: string): string {
  if (kind === 'github') {
    try {
      const { owner, repo } = parseGithubTarget(target)
      return slugify(`${owner}-${repo}`, 'github')
    } catch {
      return slugify(target, 'github')
    }
  }
  if (kind === 'git') return slugify(target.replace(/^.*[/:]/, '').replace(/\.git$/, '') || target, 'git')
  if (kind === 'skills-sh') return 'skills-sh'
  if (kind === 'mcp') return 'mcp-registry'
  try {
    const url = new URL(target)
    return slugify(`${url.hostname}${url.pathname}`, 'source')
  } catch {
    return slugify(target, 'source')
  }
}

function emptySource(record: Partial<SourceRecord> & { id: string; kind: SourceKind; target: string }): SourceRecord {
  return {
    id: record.id,
    kind: record.kind,
    label: record.label ?? labelFor(record.kind, record.target),
    target: record.target,
    path: record.path ?? '',
    ref: record.ref ?? '',
    builtin: record.builtin ?? false,
    addedAt: record.addedAt ?? new Date().toISOString(),
    addedBy: record.addedBy ?? null,
    lastSyncAt: record.lastSyncAt ?? null,
    lastError: record.lastError ?? null,
  }
}

/**
 * The sources that work out of the box: one public skill library, one search
 * catalog, one tool registry. They are ordinary records, so they can be removed
 * or replaced, and the endpoints come from the config so a mirror works.
 */
export function defaultSources(config: Config): SourceRecord[] {
  return [
    emptySource({ id: 'anthropics-skills', kind: 'github', label: 'Anthropic skills', target: 'anthropics/skills', path: 'skills', builtin: true }),
    emptySource({ id: 'skills-sh', kind: 'skills-sh', label: 'skills.sh search', target: config.skillsShApi, builtin: true }),
    emptySource({ id: 'mcp-registry', kind: 'mcp', label: 'Official MCP registry', target: config.mcpRegistry, builtin: true }),
  ]
}

export interface CatalogInfo {
  fetchedAt: string
  count: number
}

/**
 * The source registry: where skills and tool servers can be fetched from, plus
 * the cached listing of each source. Plain JSON on disk, so it can be reviewed
 * and committed like the rest of the environment.
 */
export class SourceStore {
  constructor(
    private readonly file: string,
    private readonly cacheDir: string,
    private readonly defaults: SourceRecord[],
  ) {}

  async init(): Promise<void> {
    await ensureDir(this.cacheDir)
    if (!(await pathExists(this.file))) {
      await this.writeAll(this.defaults.map((source) => ({ ...source, addedAt: new Date().toISOString() })))
    }
  }

  private async readAll(): Promise<SourceRecord[]> {
    const raw = await readTextFile(this.file)
    if (raw === null) return []
    try {
      const parsed = JSON.parse(raw) as { sources?: unknown } | unknown[]
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.sources) ? parsed.sources : []
      return list
        .filter((item): item is SourceRecord => typeof item === 'object' && item !== null && typeof (item as SourceRecord).id === 'string')
        .map((item) => emptySource(item))
    } catch {
      return []
    }
  }

  private async writeAll(records: SourceRecord[]): Promise<void> {
    await writeFileAtomic(this.file, `${JSON.stringify({ version: 1, sources: records }, null, 2)}\n`)
  }

  async list(): Promise<SourceRecord[]> {
    await this.init()
    const all = await this.readAll()
    return all.sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.id.localeCompare(b.id))
  }

  /** Look a source up by id, label or target, so "anthropics/skills" finds its record. */
  async get(idOrTarget: string): Promise<SourceRecord | null> {
    const needle = idOrTarget.trim().toLowerCase()
    if (!needle) return null
    const all = await this.list()
    return (
      all.find((source) => source.id.toLowerCase() === needle) ??
      all.find((source) => source.target.toLowerCase() === needle) ??
      all.find((source) => source.label.toLowerCase() === needle) ??
      null
    )
  }

  async add(input: SourceInput): Promise<{ created: boolean; source: SourceRecord }> {
    if (!SOURCE_KINDS.includes(input.kind)) {
      throw new Error(`Unknown kind "${input.kind}". Use one of: ${SOURCE_KINDS.join(', ')}.`)
    }
    const target = input.target.trim()
    if (!target) throw new Error('A source needs a target: "owner/repo", a git URL, or a catalog URL.')

    if (input.kind === 'github') parseGithubTarget(target)
    if (input.kind === 'git') assertGitTarget(target)
    if ((input.kind === 'url' || input.kind === 'skills-sh' || input.kind === 'mcp') && !isHttpUrl(target)) {
      throw new Error(`"${target}" is not an http(s) URL, which kind "${input.kind}" needs.`)
    }

    const id = slugify(input.id?.trim() || idFor(input.kind, target), 'source')
    return withLock(join(this.cacheDir, '.locks'), 'sources', async () => {
      const all = await this.readAll()
      const existing = all.find((source) => source.id === id)
      if (existing && !input.overwrite) {
        throw new Error(`A source with id "${id}" already exists. Pass overwrite: true to replace it, or choose another id.`)
      }
      const record = emptySource({
        id,
        kind: input.kind,
        target,
        label: input.label?.trim() || labelFor(input.kind, target),
        path: (input.path ?? '').replace(/^\/+|\/+$/g, ''),
        ref: (input.ref ?? '').trim(),
        addedBy: input.author ?? null,
      })
      const next = existing ? all.map((source) => (source.id === id ? record : source)) : [...all, record]
      await this.writeAll(next)
      return { created: !existing, source: record }
    })
  }

  async remove(id: string): Promise<SourceRecord | null> {
    return withLock(join(this.cacheDir, '.locks'), 'sources', async () => {
      const all = await this.readAll()
      const found = all.find((source) => source.id === id)
      if (!found) return null
      await this.writeAll(all.filter((source) => source.id !== id))
      await writeFileAtomic(join(this.cacheDir, `${id}.json`), `${JSON.stringify({ removed: true })}\n`)
      return found
    })
  }

  async touch(id: string, patch: { lastSyncAt?: string | null; lastError?: string | null }): Promise<void> {
    await withLock(join(this.cacheDir, '.locks'), 'sources', async () => {
      const all = await this.readAll()
      let changed = false
      const next = all.map((source) => {
        if (source.id !== id) return source
        changed = true
        return {
          ...source,
          ...(patch.lastSyncAt !== undefined ? { lastSyncAt: patch.lastSyncAt } : {}),
          ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
        }
      })
      if (changed) await this.writeAll(next)
    })
  }

  async readCatalog(id: string): Promise<Catalog | null> {
    const raw = await readTextFile(join(this.cacheDir, `${id}.json`))
    if (raw === null) return null
    try {
      const parsed = JSON.parse(raw) as Catalog
      if (!Array.isArray(parsed.entries) || typeof parsed.fetchedAt !== 'string') return null
      return parsed
    } catch {
      return null
    }
  }

  async writeCatalog(catalog: Catalog): Promise<void> {
    await writeFileAtomic(join(this.cacheDir, `${catalog.sourceId}.json`), `${JSON.stringify(catalog)}\n`)
  }

  /** Cached listing metadata per source id, without loading every entry. */
  async catalogInfo(): Promise<Map<string, CatalogInfo>> {
    const info = new Map<string, CatalogInfo>()
    for (const source of await this.list()) {
      const catalog = await this.readCatalog(source.id)
      if (catalog) info.set(source.id, { fetchedAt: catalog.fetchedAt, count: catalog.entries.length })
    }
    return info
  }
}
