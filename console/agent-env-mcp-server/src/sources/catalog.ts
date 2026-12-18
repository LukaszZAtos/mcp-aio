import type { Config } from '../config.js'
import type { CatalogEntry, CachedCatalog, SourceRecord, SourceStore } from '../store/sources.js'

const CACHE_TTL_MS = 10 * 60_000

async function fetchJson(url: string, config: Config): Promise<unknown> {
  const headers: Record<string, string> = {
    'user-agent': `${config.name}/${config.version}`,
    accept: 'application/json',
  }
  if (config.githubToken && url.startsWith(config.githubApi)) {
    headers.authorization = `Bearer ${config.githubToken}`
  }
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(config.fetchTimeoutMs),
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while fetching ${url}`)
  }
  return response.json()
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
    const list = Array.isArray(data) ? data : (data.skills ?? [])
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
    return (data.servers ?? []).slice(0, config.sourceMaxSkills).map((item) => {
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
    const data = await fetchJson(apiUrl, config)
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

  // url or git fallback: attempt direct JSON manifest fetch
  const raw = await fetchJson(source.target, config)
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as Record<string, unknown>)?.entries)
      ? ((raw as Record<string, unknown>).entries as Array<Record<string, unknown>>)
      : Array.isArray((raw as Record<string, unknown>)?.skills)
        ? ((raw as Record<string, unknown>).skills as Array<Record<string, unknown>>)
        : []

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
  const cached = await options.store.readCatalog(options.source.id)
  const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < CACHE_TTL_MS
  if (fresh && !options.refresh && !options.query) {
    return { catalog: cached, fromCache: true, refreshFailed: false }
  }

  try {
    const entries = await fetchCatalogEntries(options.source, options.config, options.query)
    const catalog: CachedCatalog = {
      sourceId: options.source.id,
      fetchedAt: new Date().toISOString(),
      entries,
    }
    // A search result is not the full directory.
    if (options.query) return { catalog, fromCache: false, refreshFailed: false }
    await options.store.writeCatalog(options.source.id, catalog)
    await options.store.markSync(options.source.id, null)
    return { catalog, fromCache: false, refreshFailed: false }
  } catch (error) {
    if (options.query) throw error
    const message = error instanceof Error ? error.message : String(error)
    await options.store.markSync(options.source.id, message)
    if (cached) {
      return { catalog: cached, fromCache: true, refreshFailed: true }
    }
    throw error
  }
}

export function startCatalogSync(store: SourceStore, config: Config): void {
  async function refresh() {
    try {
      for (const source of await store.list()) {
        if (!source.builtin || source.kind === 'mcp') continue
        try {
          const result = await loadCatalog({ source, store, config, refresh: true })
          if (result.refreshFailed) console.warn('[catalog] sync failed, retaining cache', source.id)
        } catch {
          console.warn('[catalog] sync failed', source.id)
        }
      }
    } catch {
      console.warn('[catalog] cannot list sources')
    } finally {
      setTimeout(refresh, 6 * 60 * 60_000).unref()
    }
  }
  void refresh()
}
