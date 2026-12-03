import type { Config } from '../config.js'
import { fetchJson, fetchText, HttpError } from '../lib/http.js'
import { slugify } from '../lib/fsx.js'
import { splitFrontmatter } from '../store/skills.js'
import { findSkillDir, githubSkill, parseGithubTarget } from './github.js'
import type { CatalogEntry, RemoteSkill, SourceRecord } from './types.js'

function absolute(base: string, value: string): string {
  try {
    return new URL(value, base).toString()
  } catch {
    throw new HttpError(0, `"${value}" is not a URL, and it cannot be resolved against ${base}.`)
  }
}

/**
 * A `url` source is either one SKILL.md or a JSON index:
 * `{"skills": [{"name": "release", "description": "...", "url": "./release/SKILL.md"}]}`.
 * The index is the escape hatch for a company wiki, an intranet page or any
 * static host, without teaching the server a new API.
 */
export async function urlCatalog(source: SourceRecord, config: Config): Promise<CatalogEntry[]> {
  const response = await fetchText(source.target, { timeoutMs: config.fetchTimeoutMs })
  const trimmed = response.text.trim()
  const looksJson = trimmed.startsWith('{') || trimmed.startsWith('[')

  if (!looksJson) {
    const { data } = splitFrontmatter(response.text)
    const fallback = source.target.split('/').filter(Boolean).pop()?.replace(/\.md$/i, '') ?? 'skill'
    return [
      {
        name: (data.name || fallback).trim(),
        description: (data.description || '').replace(/\s+/g, ' ').trim(),
        path: response.url,
        url: response.url,
        provenance: `url:${response.url}`,
      },
    ]
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new HttpError(0, `${source.target} looks like JSON but does not parse. Expected {"skills": [{"name", "description", "url"}]}.`)
  }
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { skills?: unknown }).skills)
      ? ((parsed as { skills: unknown[] }).skills)
      : null
  if (!list) throw new HttpError(0, `${source.target} must return an array of skills or {"skills": [...]}.`)

  const entries: CatalogEntry[] = []
  for (const raw of list.slice(0, config.sourceMaxSkills)) {
    if (typeof raw !== 'object' || raw === null) continue
    const item = raw as { name?: unknown; description?: unknown; url?: unknown; path?: unknown }
    if (typeof item.url !== 'string' && typeof item.path !== 'string') continue
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : ''
    if (!name) continue
    const href = absolute(source.target, (item.url ?? item.path) as string)
    entries.push({
      name,
      description: typeof item.description === 'string' ? item.description.replace(/\s+/g, ' ').trim() : '',
      path: href,
      url: href,
      provenance: `url:${href}`,
    })
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name))
}

export async function urlSkill(config: Config, entry: CatalogEntry): Promise<RemoteSkill> {
  const response = await fetchText(entry.path, { timeoutMs: config.fetchTimeoutMs })
  const { body } = splitFrontmatter(response.text)
  return {
    name: entry.name,
    description: entry.description,
    instructions: body.trim(),
    files: {},
    provenance: entry.provenance,
    sourceUrl: entry.path,
    ref: null,
    skippedFiles: [],
  }
}

export interface SkillsShHit {
  id?: string
  source?: string
  skillId?: string
  name?: string
  installs?: number
}

/**
 * skills.sh indexes public skill repositories. Its search endpoint is the
 * discovery layer; the skill itself still comes from the GitHub repository it
 * points at, so the files are the real ones.
 */
export async function skillsShCatalog(source: SourceRecord, config: Config, query: string, limit: number): Promise<CatalogEntry[]> {
  if (!query.trim()) {
    throw new Error('The skills.sh catalog is a search service: pass a query (e.g. "pdf", "release", "playwright").')
  }
  const url = `${source.target.replace(/\/+$/, '')}/search?q=${encodeURIComponent(query.trim())}&limit=${Math.min(50, limit)}`
  const response = await fetchJson(url, { timeoutMs: config.fetchTimeoutMs })
  const data = (response.data ?? {}) as { skills?: SkillsShHit[] }
  const hits = Array.isArray(data.skills) ? data.skills : []
  const entries: CatalogEntry[] = []
  for (const hit of hits) {
    if (!hit.source || !hit.skillId) continue
    const name = (hit.name || hit.skillId).trim()
    entries.push({
      name,
      description: `${hit.source} · ${hit.installs ?? 0} installs`,
      path: `${hit.source}#${hit.skillId}`,
      url: `https://github.com/${hit.source}`,
      provenance: `skills.sh:${hit.id || `${hit.source}/${hit.skillId}`}`,
    })
  }
  return entries
}

export async function skillsShSkill(entry: CatalogEntry, config: Config): Promise<RemoteSkill> {
  const [repository, skillId] = entry.path.split('#')
  if (!repository || !skillId) throw new Error(`"${entry.path}" is not a skills.sh entry (expected owner/repo#skill).`)
  const { owner, repo } = parseGithubTarget(repository)
  const found = await findSkillDir(config, owner, repo, skillId)
  const skill = await githubSkill(config, {
    owner,
    repo,
    ref: found.ref,
    dir: found.dir,
    name: entry.name,
    description: entry.description,
    files: found.files,
  })
  return { ...skill, sourceUrl: `https://github.com/${repository}/tree/${found.ref}/${found.dir}` }
}

/** Slug a remote name into something a file system and a host config both accept. */
export function serverSlug(name: string): string {
  return slugify(name.replace(/[^a-zA-Z0-9._-]+/g, '-'), 'mcp-server')
}
