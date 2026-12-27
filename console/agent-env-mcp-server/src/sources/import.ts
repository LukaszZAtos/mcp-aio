import type { Config } from '../config.js'
import { byteLimitFromEnv } from '../lib/bounded-read.js'
import { SKILLS_MAX_TOTAL_BYTES } from '../lib/skills-extension.js'
import { downloadBoundedText, MAX_RESPONSE_BYTES, type BoundedTextResponse } from '../lib/guarded-response.js'
import type { SkillRecord, SkillStore } from '../store/skills.js'
import type { CatalogEntry, SourceRecord, SourceStore } from '../store/sources.js'
import { isRepoSource, loadCatalog } from './catalog.js'
import { GitMissingError, installRepoSkills, type RepoImportResult, type RepoRequest } from './repo.js'

export function entryFor(entries: CatalogEntry[], name: string, path?: string): CatalogEntry | null {
  const needle = name.trim().toLowerCase()
  const matches = entries.filter(e => e.name.toLowerCase() === needle && (!path || e.path === path))
  if (matches.length > 1) throw new Error('Ambiguous skill name. Specify the catalog path.')
  return matches[0] ?? null
}

// skills.sh indexes skill IDs, not repository paths. Cache only the public
// file index, never downloaded instructions or failed requests.
const indexes = new Map<string, { expires: number; paths: Promise<string[]> }>()

async function resolveSkillPath(entry: CatalogEntry, config: Config, download: (url: string) => Promise<BoundedTextResponse>) {
  const match = /^([\w.-]+\/[\w.-]+)\/([\w.-]+)$/.exec(entry.path ?? '')
  if (!match || match[2] !== entry.name || match[1].split('/').some(s => /^\.+$/.test(s))) return
  const repo = match[1]
  const key = config.githubApi + '/repos/' + repo + '/git/trees/HEAD?recursive=1'
  let cached = indexes.get(key)
  if (!cached || cached.expires <= Date.now()) {
    const paths = download(key).then(async response => {
      if (!response.ok) throw new Error('GitHub skill index HTTP ' + response.status)
      const { tree } = JSON.parse(response.text) as { tree: { type: string; path: string }[] }
      return tree.filter(e => e.type === 'blob' && e.path.endsWith('/SKILL.md'))
        .map(e => e.path).filter(path => path.split('/').every(part => /^[\w.-]+$/.test(part) && !/^\.+$/.test(part)))
    })
    if (indexes.size >= 64) indexes.delete(indexes.keys().next().value!)
    cached = { expires: Date.now() + 600_000, paths }
    indexes.set(key, cached)
    paths.catch(() => { if (indexes.get(key)?.paths === paths) indexes.delete(key) })
  }
  const paths = await cached.paths
  const exact = paths.filter(path => path.split('/').at(-2) === entry.name)
  const candidates = exact.length ? exact : paths.filter(path => entry.name.endsWith('-' + path.split('/').at(-2)))
  if (candidates.length !== 1) return
  return config.githubRaw + '/' + repo + '/HEAD/' + candidates[0]
}

export async function importSkillEntry(options: {
  source: SourceRecord
  entry: CatalogEntry
  skills: SkillStore
  config: Config
  agent?: string
  overwrite?: boolean
  reason?: string
}): Promise<SkillRecord> {
  let instructions = options.entry.instructions ?? ''
  let sourceUrl = options.entry.url
  if (!instructions && sourceUrl) {
    const maxBytes = byteLimitFromEnv('AGENT_ENV_SKILL_IMPORT_MAX_BYTES', 256 * 1024)
    const download = (limit: number) => (url: string) => downloadBoundedText(url, {
      headers: { 'user-agent': `${options.config.name}/${options.config.version}` },
      timeoutMs: options.config.fetchTimeoutMs,
      maxBytes: limit,
      onTooLarge: detail => new Error(
        `Skill "${options.entry.name}" is too large to download (${detail}, limit ${limit} bytes). Nothing was saved. ` +
          'Increase AGENT_ENV_SKILL_IMPORT_MAX_BYTES or use a smaller skill.',
      ),
    })
    let res = await download(maxBytes)(sourceUrl)
    if (res.status === 404 && options.source.kind === 'skills-sh' &&
        options.source.target.replace(/\/+$/, '') === 'https://skills.sh/api') {
      const resolved = await resolveSkillPath(options.entry, options.config, download(MAX_RESPONSE_BYTES))
      if (resolved && resolved !== sourceUrl) {
        sourceUrl = resolved
        res = await download(maxBytes)(sourceUrl)
      }
    }
    if (!res.ok) {
      throw new Error(`Failed to download skill "${options.entry.name}" (HTTP ${res.status}).`)
    }
    if (/^text\/html\b/i.test(res.headers['content-type'] ?? '')) {
      throw new Error('Missing SKILL.md instructions')
    }
    instructions = res.text
    if (sourceUrl !== options.entry.url) {
      const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(instructions)?.[1]
      const name = /^name:\s*["']?([\w.-]+)["']?\s*$/m.exec(header ?? '')?.[1]
      if (name !== options.entry.name) throw new Error('Resolved SKILL.md does not match the catalog name')
    }
  }
  if (!instructions.trim() || /^\s*<(?:!doctype|html|head|body)\b/i.test(instructions)) {
    throw new Error('Missing SKILL.md instructions')
  }
  const instructionBytes = Buffer.byteLength(instructions, 'utf8')
  if (instructionBytes > SKILLS_MAX_TOTAL_BYTES) {
    throw new Error(`Skill "${options.entry.name}" is too large (${instructionBytes} bytes, over the 16 MiB limit). Nothing was saved.`)
  }

  const saved = await options.skills.save({
    name: options.entry.name,
    description: options.entry.description || `Imported from ${options.source.label}`,
    instructions,
    overwrite: options.overwrite ?? false,
    catalogImport: true,
    author: options.agent ?? options.config.agentLabel,
    source: options.source.id,
    sourceUrl: sourceUrl ?? options.source.target,
    reason: options.reason ?? `Imported from source ${options.source.label}`,
  })
  return saved.record
}

/**
 * Import one skill from a configured source. Repository-backed sources install
 * the whole skill folder; manifests, single .md files and hosts without git
 * keep the plain SKILL.md download.
 */
export async function importFromSource(options: {
  source: SourceRecord
  sources: SourceStore
  skills: SkillStore
  config: Config
  name: string
  path?: string
  query?: string
  ref?: string
  agent?: string
  overwrite?: boolean
  onInstalled?: (name: string, slug: string) => Promise<unknown>
}): Promise<{ imported: SkillRecord } & Partial<RepoImportResult>> {
  const { source, skills, config, name, path } = options
  const catalogEntry = async () => {
    const { catalog } = await loadCatalog({ source, store: options.sources, config, query: options.query, refresh: false })
    const entry = entryFor(catalog.entries, name, path)
    if (!entry) throw new Error(`Skill "${name}" not found in source "${source.id}".`)
    return entry
  }

  let entry: CatalogEntry | undefined
  let request: RepoRequest | undefined
  if (isRepoSource(source)) {
    if (!path?.endsWith('.md') || path.endsWith('SKILL.md')) {
      const ref = options.ref ?? source.ref
      const folder = path ?? source.path
      request = { repo: source.target, ...(ref ? { ref } : {}), ...(folder ? { path: folder } : {}) }
    }
  } else if (source.kind === 'skills-sh') {
    entry = await catalogEntry()
    const repo = /^([\w-]+\/[\w-][\w.-]*)\/[\w-][\w.-]*$/.exec(entry.path ?? '')?.[1]
    if (repo) request = { repo, ...(options.ref ? { ref: options.ref } : {}) }
  }

  if (request) {
    try {
      const result = await installRepoSkills(request, config, {
        skills, name, source: source.id, overwrite: options.overwrite ?? false,
        ...(options.agent ? { agent: options.agent } : {}),
        ...(options.onInstalled ? { onInstalled: options.onInstalled } : {}),
      })
      const imported = await skills.read((result.installed[0] ?? result.unchanged[0])!.slug)
      if (!imported) throw new Error(`Skill "${name}" could not be read back after writing.`)
      return { imported, ...result }
    } catch (error) {
      if (!(error instanceof GitMissingError)) throw error
    }
  }
  const imported = await importSkillEntry({
    source, entry: entry ?? await catalogEntry(), skills, config,
    overwrite: options.overwrite ?? false, ...(options.agent ? { agent: options.agent } : {}),
  })
  await options.onInstalled?.(imported.name, imported.slug)
  return { imported }
}
