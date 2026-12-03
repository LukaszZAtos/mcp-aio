import { join } from 'node:path'

import type { Config } from '../config.js'
import type { SourceStore } from '../store/sources.js'
import { gitCatalog, gitSkill, syncGitRepo } from './git.js'
import { githubCatalog, githubSkillFromEntry } from './github.js'
import { skillsShCatalog, skillsShSkill, urlCatalog, urlSkill } from './index-catalog.js'
import type { Catalog, CatalogEntry, RemoteSkill, SourceRecord } from './types.js'

export const DEFAULT_MAX_AGE_MINUTES = 60

export interface CatalogResult {
  catalog: Catalog
  cached: boolean
  warnings: string[]
}

async function buildCatalog(source: SourceRecord, config: Config, query: string, store: SourceStore): Promise<CatalogEntry[]> {
  switch (source.kind) {
    case 'github':
      return githubCatalog(source, config)
    case 'git': {
      const repoDir = await syncGitRepo(source, config, join(config.sourcesCacheDir, 'git', source.id))
      return gitCatalog(source, config, repoDir)
    }
    case 'url':
      return urlCatalog(source, config)
    case 'skills-sh':
      return skillsShCatalog(source, config, query, config.sourceMaxSkills)
    case 'mcp':
      throw new Error(`"${source.id}" is a tool registry, not a skill catalog. Use tool_search for it.`)
    default:
      throw new Error(`Unknown source kind "${String(source.kind)}".`)
  }
  void store
}

/**
 * A catalog is a listing, not the skills: it is cached so browsing costs one
 * request per hour, and `refresh: true` (or an older cache) re-reads the source.
 * skills.sh is query-driven, so it is always live.
 */
export async function loadCatalog(input: {
  source: SourceRecord
  store: SourceStore
  config: Config
  query?: string
  refresh?: boolean
  maxAgeMinutes?: number
}): Promise<CatalogResult> {
  const { source, store, config } = input
  if (source.kind === 'mcp') {
    throw new Error(`"${source.id}" is a tool registry, not a skill catalog. Use tool_search for it.`)
  }
  const query = input.query?.trim() ?? ''
  const maxAge = Math.max(0, input.maxAgeMinutes ?? DEFAULT_MAX_AGE_MINUTES) * 60_000
  const cached = source.kind === 'skills-sh' ? null : await store.readCatalog(source.id)
  const fresh = cached ? Date.now() - Date.parse(cached.fetchedAt) < maxAge : false
  if (cached && !input.refresh && fresh) {
    return { catalog: { ...cached, sourceId: source.id, kind: source.kind }, cached: true, warnings: [] }
  }

  try {
    const entries = await buildCatalog(source, config, query, store)
    const catalog: Catalog = { sourceId: source.id, kind: source.kind, fetchedAt: new Date().toISOString(), entries }
    if (source.kind !== 'skills-sh') await store.writeCatalog(catalog)
    await store.touch(source.id, { lastSyncAt: catalog.fetchedAt, lastError: null })
    return { catalog, cached: false, warnings: [] }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await store.touch(source.id, { lastError: message })
    throw error
  }
}

export async function fetchSkill(source: SourceRecord, entry: CatalogEntry, config: Config): Promise<RemoteSkill> {
  switch (source.kind) {
    case 'github':
      return githubSkillFromEntry(source, entry, config)
    case 'git': {
      const repoDir = await syncGitRepo(source, config, join(config.sourcesCacheDir, 'git', source.id))
      return gitSkill(source, repoDir, entry, config)
    }
    case 'url':
      return urlSkill(config, entry)
    case 'skills-sh':
      return skillsShSkill(entry, config)
    case 'mcp':
      throw new Error('MCP servers are tools, not skills: use tool_search and register the returned snippet in your host.')
    default:
      throw new Error(`Unknown source kind "${String(source.kind)}".`)
  }
}
