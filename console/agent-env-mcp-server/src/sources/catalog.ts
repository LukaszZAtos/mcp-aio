import { createHash, randomUUID } from 'node:crypto'
import { downloadBoundedText, MAX_RESPONSE_BYTES } from '../lib/guarded-response.js'
import { redactText } from '../lib/redact.js'
import type { Config } from '../config.js'
import type { CatalogEntry, CachedCatalog, SourceRecord, SourceStore } from '../store/sources.js'
import { listRepoSkills } from './repo.js'

const CACHE_TTL_MS = 10 * 60_000

async function fetchJson(url: string, config: Config, githubDirectory = false): Promise<unknown> {
  const headers: Record<string, string> = {
    'user-agent': `${config.name}/${config.version}`,
    accept: 'application/json',
  }
  if (githubDirectory && config.githubToken && new URL(url).origin === new URL(config.githubApi).origin) {
    headers.authorization = `Bearer ${config.githubToken}`
  }
  const response = await downloadBoundedText(url, {
    headers,
    timeoutMs: config.fetchTimeoutMs,
    maxBytes: MAX_RESPONSE_BYTES,
    onTooLarge: detail => new Error(
      `Catalog response is too large (${detail}, limit ${MAX_RESPONSE_BYTES} bytes).`,
    ),
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while fetching the catalog`)
  }
  return JSON.parse(response.text) as unknown
}

/** A git source is a repository unless it points at a JSON manifest. */
export function isRepoSource(source: SourceRecord): boolean {
  return source.kind === 'github' || (source.kind === 'git' && !/\.json$/i.test(source.target))
}

async function fetchCatalogEntries(source: SourceRecord, config: Config, query?: string): Promise<CatalogEntry[]> {
  if (source.kind === 'skills-sh') {
    if (source.target.replace(/\/+$/, '') === 'https://skills.sh/api') {
      const url = new URL('https://skills.sh/api/search')
      url.searchParams.set('q', query?.trim() || 'agent')
      url.searchParams.set('limit', String(config.sourceMaxSkills))
      const data = await fetchJson(url.href, config) as { skills?: Record<string, unknown>[] }
      if (!Array.isArray(data.skills)) throw new Error('Invalid skills.sh response')
      const entries: CatalogEntry[] = []
      const seen = new Set<string>()
      for (const item of data.skills.slice(0, config.sourceMaxSkills)) {
        const repo = String(item.source ?? '')
        const name = String(item.skillId ?? '')
        if (!/^[\w-]+\/[\w-][\w.-]*$/.test(repo) || !/^[\w-][\w.-]{0,119}$/.test(name)) continue
        const path = repo + '/' + name
        if (seen.has(path)) continue
        seen.add(path)
        entries.push({
          name, path, sourceId: source.id, description: repo,
          url: `${config.githubRaw}/${repo}/HEAD/skills/${name}/SKILL.md`,
        })
      }
      if (!query && !entries.length) throw new Error('Empty skills.sh directory')
      return entries
    }
    const q = query ? `?q=${encodeURIComponent(query)}` : ''
    const url = `${source.target.replace(/\/+$/, '')}/skills${q}`
    const data = (await fetchJson(url, config)) as { skills?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
    const list = Array.isArray(data) ? data : data?.skills
    if (!Array.isArray(list) || list.some(item => typeof (item?.name ?? item?.slug) !== 'string' ||
      !String(item.name ?? item.slug).trim())) throw new Error('Invalid skills directory response')
    return list.slice(0, config.sourceMaxSkills).map((item) => ({
      name: String(item.name ?? item.slug ?? 'skill'),
      description: String(item.description ?? ''),
      url: typeof item.url === 'string' ? item.url : typeof item.rawUrl === 'string' ? item.rawUrl : undefined,
      sourceId: source.id,
      path: typeof item.path === 'string' ? item.path : undefined,
    }))
  }

  if (source.kind === 'mcp') {
    const q = query ? `?search=${encodeURIComponent(query)}` : ''
    const url = `${source.target.replace(/\/+$/, '')}/v0/servers${q}`
    const data = (await fetchJson(url, config)) as { servers?: Array<Record<string, unknown>> }
    if (!Array.isArray(data?.servers) || data.servers.some(item => {
      const server = (item?.server ?? item) as Record<string, unknown>
      return typeof server?.name !== 'string' || !server.name.trim()
    })) throw new Error('Invalid MCP registry response')
    return data.servers.slice(0, config.sourceMaxSkills).map((item) => {
      const serverObj = (item.server as Record<string, unknown> | undefined) ?? item
      return {
        name: String(serverObj.name ?? 'mcp-server'),
        description: String(serverObj.description ?? ''),
        url: typeof serverObj.repository === 'object' && serverObj.repository
          ? String((serverObj.repository as Record<string, unknown>).url ?? '')
          : undefined,
        sourceId: source.id,
      }
    })
  }

  if (source.kind === 'github') {
    const repo = source.target.replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '')
    const subPath = source.path.replace(/^\/+|\/+$/g, '')
    const ref = source.ref || 'main'
    const apiUrl = `${config.githubApi.replace(/\/+$/, '')}/repos/${repo}/contents/${subPath}?ref=${encodeURIComponent(ref)}`
    const data = await fetchJson(apiUrl, config, true)
    if (!Array.isArray(data) || data.some(entry =>
      typeof entry?.type !== 'string' || typeof entry.name !== 'string' || !entry.name.trim()
    )) throw new Error('Invalid GitHub directory response')
    return data
      .filter((entry: Record<string, unknown>) => entry.type === 'dir' || String(entry.name ?? '').endsWith('.md'))
      .slice(0, config.sourceMaxSkills)
      .map((entry: Record<string, unknown>) => {
        const entryName = String(entry.name ?? 'skill').replace(/\.md$/i, '')
        const entryPath = String(entry.path ?? entryName)
        const rawUrl =
          entry.type === 'dir'
            ? `${config.githubRaw.replace(/\/+$/, '')}/${repo}/${ref}/${entryPath}/SKILL.md`
            : String(entry.download_url ?? `${config.githubRaw.replace(/\/+$/, '')}/${repo}/${ref}/${entryPath}`)
        return {
          name: entryName,
          description: `GitHub skill from ${repo}/${entryPath}`,
          url: rawUrl,
          sourceId: source.id,
          path: entryPath,
        }
      })
  }

  if (isRepoSource(source)) {
    const listing = await listRepoSkills({ repo: source.target, ref: source.ref, path: source.path }, config)
    return listing.skills.slice(0, 500).map((skill) => ({ ...skill, sourceId: source.id }))
  }

  // url or git fallback: attempt direct JSON manifest fetch
  const raw = await fetchJson(source.target, config)
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as Record<string, unknown>)?.entries)
      ? ((raw as Record<string, unknown>).entries as Array<Record<string, unknown>>)
      : Array.isArray((raw as Record<string, unknown>)?.skills)
        ? ((raw as Record<string, unknown>).skills as Array<Record<string, unknown>>)
        : null
  if (!list || list.some(item => typeof item?.name !== 'string' || !item.name.trim())) {
    throw new Error('Invalid skill manifest response')
  }

  return list.slice(0, config.sourceMaxSkills).map((item) => ({
    name: String(item.name ?? 'skill'),
    description: String(item.description ?? ''),
    url: typeof item.url === 'string' ? item.url : undefined,
    sourceId: source.id,
    path: typeof item.path === 'string' ? item.path : undefined,
  }))
}

export async function loadCatalog(options: {
  source: SourceRecord
  store: SourceStore
  config: Config
  query?: string
  refresh?: boolean
}): Promise<{ catalog: CachedCatalog; fromCache: boolean; refreshFailed: boolean }> {
  const { source, store, config } = options
  // Only these two APIs send the query upstream. GitHub and manifests
  // download a complete directory and their callers filter it locally.
  const query = source.kind === 'skills-sh' || source.kind === 'mcp' ? options.query?.trim() : undefined
  const cached = query ? null : await store.readCatalog(source.id)
  const current = await store.currentSource(source)
  if (cached && !options.refresh && Date.now() - Date.parse(cached.fetchedAt) < CACHE_TTL_MS) {
    return { catalog: cached, fromCache: true, refreshFailed: current.lastError !== null }
  }

  let entries: CatalogEntry[]
  try {
    entries = await fetchCatalogEntries(source, config, query)
  } catch (error) {
    if (query) throw error
    const newer = await store.completeSync(source, cached, error instanceof Error ? error.message : String(error))
    if (newer) return { ...newer, fromCache: true }
    if (cached) return { catalog: cached, fromCache: true, refreshFailed: true }
    throw error
  }
  const catalog = { sourceId: source.id, fetchedAt: new Date().toISOString(), entries,
    ...(query ? {} : { syncId: randomUUID() }),
  }
  if (query) {
    await store.currentSource(source)
  } else {
    const newer = await store.completeSync(source, cached, catalog)
    if (newer) return { ...newer, fromCache: true }
  }
  return { catalog, fromCache: false, refreshFailed: false }
}

export interface SkillHit {
  name: string
  description: string
  sourceId: string
  /** Arguments for skill_import. */
  install: { repo: string } | { sourceId: string; name: string; path?: string }
}

/** Search every configured skill source at once; one broken source does not hide the others. */
export async function searchAllSources(store: SourceStore, config: Config, query: string): Promise<{
  hits: SkillHit[]
  failed: Array<{ sourceId: string; error: string }>
}> {
  const needle = query.trim().toLowerCase()
  const failed: Array<{ sourceId: string; error: string }> = []
  const found = await Promise.all((await store.list()).filter((source) => source.kind !== 'mcp').map(async (source) => {
    try {
      const { catalog } = await loadCatalog({ source, store, config, query })
      return catalog.entries
        .filter((entry) => source.kind === 'skills-sh' || `${entry.name} ${entry.description}`.toLowerCase().includes(needle))
        .map((entry): SkillHit => {
          const listed = source.kind === 'skills-sh' ? /^([^/]+\/[^/]+)\/([^/]+)$/.exec(entry.path ?? '') : null
          return {
            name: entry.name, description: entry.description.slice(0, 240), sourceId: source.id,
            install: listed ? { repo: `${listed[1]}@${listed[2]}` }
              : { sourceId: source.id, name: entry.name, ...(entry.path ? { path: entry.path } : {}) },
          }
        })
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      failed.push({
        sourceId: source.id,
        error: redactText(raw).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 240) || 'source search failed',
      })
      return []
    }
  }))
  const rank = (hit: SkillHit) => {
    const name = hit.name.toLowerCase()
    return name === needle ? 0 : name.includes(needle) ? 1 : 2
  }
  // The sort is stable, so skills.sh popularity order is kept inside one rank.
  return { hits: found.flat().sort((a, b) => rank(a) - rank(b)), failed }
}

/** R528: stable catalog diff between two listings, keyed by path or name. */
export interface CatalogDiff {
  baseline: boolean
  added: number
  removed: number
  changed: number
  addedSkills: string[]
  removedSkills: string[]
  changedSkills: string[]
}

const MAX_DIFF_SKILLS = 50

function entryKey(entry: CatalogEntry): string {
  const path = (entry.path ?? '').trim()
  return path ? `path:${path}` : `name:${entry.name.trim().toLowerCase()}`
}

function entryFingerprint(entry: CatalogEntry): string {
  return createHash('sha256').update(JSON.stringify([
    entry.name,
    entry.description,
    entry.url ?? '',
    entry.path ?? '',
    entry.instructions ?? '',
  ])).digest('hex')
}

function cleanSkillLabel(entry: CatalogEntry): string {
  const name = redactText(String(entry.name ?? '')).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120) || 'skill'
  const path = entry.path ? redactText(String(entry.path)).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120) : ''
  return path && path !== name ? `${name} (${path})` : name
}

export function diffCatalogEntries(previous: readonly CatalogEntry[] | null, next: readonly CatalogEntry[]): CatalogDiff {
  if (previous === null) {
    return { baseline: true, added: 0, removed: 0, changed: 0, addedSkills: [], removedSkills: [], changedSkills: [] }
  }
  const prior = new Map<string, CatalogEntry>()
  for (const entry of previous) prior.set(entryKey(entry), entry)
  const current = new Map<string, CatalogEntry>()
  for (const entry of next) current.set(entryKey(entry), entry)
  const addedSkills: string[] = []
  const removedSkills: string[] = []
  const changedSkills: string[] = []
  let added = 0
  let removed = 0
  let changed = 0
  for (const [key, entry] of current) {
    const old = prior.get(key)
    if (!old) {
      added += 1
      if (addedSkills.length < MAX_DIFF_SKILLS) addedSkills.push(cleanSkillLabel(entry))
      continue
    }
    if (entryFingerprint(old) !== entryFingerprint(entry)) {
      changed += 1
      if (changedSkills.length < MAX_DIFF_SKILLS) changedSkills.push(cleanSkillLabel(entry))
    }
  }
  for (const [key, entry] of prior) {
    if (current.has(key)) continue
    removed += 1
    if (removedSkills.length < MAX_DIFF_SKILLS) removedSkills.push(cleanSkillLabel(entry))
  }
  return { baseline: false, added, removed, changed, addedSkills, removedSkills, changedSkills }
}

export function skillSyncEnabled(raw = process.env.AGENT_ENV_SKILL_SYNC): boolean {
  if (raw === undefined) return true
  const value = raw.trim().toLowerCase()
  return value !== '0' && value !== 'false' && value !== 'no' && value !== 'off'
}

export function catalogSchedule(source: SourceRecord, enabled = skillSyncEnabled()) {
  if (source.kind === 'mcp') return 'registry'
  if (enabled) return 'scheduled'
  return source.builtin ? 'disabled' : 'custom'
}
