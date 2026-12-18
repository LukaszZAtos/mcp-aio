import type { Config } from '../config.js'
import { fetchJson, fetchText, HttpError } from '../lib/http.js'
import { splitFrontmatter } from '../store/skills.js'
import type { CatalogEntry, RemoteSkill, SourceRecord } from './types.js'

/** Runs `worker` over `items` with at most `limit` in flight, keeping the order. */
export async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const runners = new Array(Math.min(Math.max(1, limit), Math.max(1, items.length))).fill(0).map(async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await worker(items[index]!, index)
    }
  })
  await Promise.all(runners)
  return results
}

export function encodePath(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

/** Accepts "owner/repo", a github.com URL, or git@github.com:owner/repo. */
export function parseGithubTarget(target: string): { owner: string; repo: string } {
  const cleaned = target
    .trim()
    .replace(/^git\+/, '')
    .replace(/\/+$/, '')
  const ssh = /^git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/.exec(cleaned)
  if (ssh) return { owner: ssh[1]!, repo: ssh[2]!.replace(/\.git$/, '') }
  if (/^[a-z]+:\/\//i.test(cleaned)) {
    let url: URL
    try {
      url = new URL(cleaned)
    } catch {
      throw new HttpError(0, `"${target}" is not a URL I can read.`)
    }
    if (!/^(www\.)?github\.com$/i.test(url.hostname)) {
      throw new Error(`"${url.hostname}" is not github.com. Use kind "git" for GitHub Enterprise, GitLab, Gitea or any other git remote.`)
    }
    const [owner, repo] = url.pathname.replace(/^\/+/, '').split('/')
    if (!owner || !repo) throw new Error(`"${target}" has no repository in the path. Expected https://github.com/<owner>/<repo>.`)
    return { owner, repo: repo.replace(/\.git$/, '') }
  }
  const [owner, repo] = cleaned.split('/')
  if (!owner || !repo) throw new Error(`"${target}" is not a repository. Use "owner/repo" or a github.com URL.`)
  return { owner, repo: repo.replace(/\.git$/, '') }
}

function headers(config: Config): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    ...(config.githubToken ? { authorization: `Bearer ${config.githubToken}` } : {}),
  }
}

export interface TreeEntry {
  path: string
  type: string
  size: number
}

export async function githubRepoInfo(config: Config, owner: string, repo: string): Promise<{ defaultBranch: string; htmlUrl: string }> {
  const response = await fetchJson(`${config.githubApi}/repos/${owner}/${repo}`, { timeoutMs: config.fetchTimeoutMs, headers: headers(config) })
  const data = (response.data ?? {}) as { default_branch?: string; html_url?: string }
  return {
    defaultBranch: data.default_branch || 'main',
    htmlUrl: data.html_url || `https://github.com/${owner}/${repo}`,
  }
}

export async function githubTree(config: Config, owner: string, repo: string, ref: string): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
  const response = await fetchJson(
    `${config.githubApi}/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    { timeoutMs: config.fetchTimeoutMs, headers: headers(config) },
  )
  const data = (response.data ?? {}) as { tree?: { path?: string; type?: string; size?: number }[]; truncated?: boolean }
  if (!Array.isArray(data.tree) || data.tree.some(entry =>
    typeof entry?.path !== 'string' || !entry.path.trim() || typeof entry.type !== 'string'
  )) throw new Error('Invalid GitHub tree response')
  const entries = data.tree
    .map((entry) => ({ path: entry.path!, type: entry.type ?? 'blob', size: entry.size ?? 0 }))
  return { entries, truncated: Boolean(data.truncated) }
}

const SKIP_DIRS = /(^|\/)(node_modules|\.git|dist|build|out|vendor)(\/|$)/

/** Skill folders are the directories that hold a SKILL.md, under `prefix`. */
export function skillDirsFromTree(entries: TreeEntry[], prefix: string): { dir: string; files: { path: string; size: number }[] }[] {
  const normalized = prefix.replace(/^\/+|\/+$/g, '')
  const dirs: { dir: string; files: { path: string; size: number }[] }[] = []
  for (const entry of entries) {
    if (entry.type !== 'blob') continue
    if (!/(^|\/)SKILL\.md$/.test(entry.path)) continue
    if (SKIP_DIRS.test(entry.path)) continue
    const dir = entry.path.slice(0, entry.path.length - 'SKILL.md'.length).replace(/\/$/, '')
    if (normalized && dir !== normalized && !dir.startsWith(`${normalized}/`)) continue
    dirs.push({ dir, files: [] })
  }
  const byDir = new Map(dirs.map((item) => [item.dir, item]))
  for (const entry of entries) {
    if (entry.type !== 'blob') continue
    for (const candidate of byDir.values()) {
      const at = candidate.dir === '' ? entry.path : `${candidate.dir}/`
      if (candidate.dir === '' || entry.path.startsWith(at)) {
        const relative = candidate.dir === '' ? entry.path : entry.path.slice(at.length)
        if (relative === 'SKILL.md' || relative === '' || relative.includes('/../')) continue
        candidate.files.push({ path: relative, size: entry.size })
        break
      }
    }
  }
  return dirs.sort((a, b) => a.dir.localeCompare(b.dir))
}

export async function readGithubRaw(config: Config, owner: string, repo: string, ref: string, path: string): Promise<string> {
  const response = await fetchText(`${config.githubRaw}/${owner}/${repo}/${encodeURIComponent(ref)}/${encodePath(path)}`, {
    timeoutMs: config.fetchTimeoutMs,
    headers: { accept: 'text/plain' },
  })
  return response.text
}

function describe(raw: string, fallback: string): { name: string; description: string } {
  const { data } = splitFrontmatter(raw)
  return {
    name: (data.name || fallback).trim() || fallback,
    description: (data.description || '').replace(/\s+/g, ' ').trim(),
  }
}

export async function githubCatalog(source: SourceRecord, config: Config): Promise<CatalogEntry[]> {
  const { owner, repo } = parseGithubTarget(source.target)
  const ref = source.ref || (await githubRepoInfo(config, owner, repo)).defaultBranch
  const { entries } = await githubTree(config, owner, repo, ref)
  const dirs = skillDirsFromTree(entries, source.path).slice(0, config.sourceMaxSkills)

  const described = await mapLimit(dirs, 6, async (item) => {
    const folder = item.dir || '.'
    const fallbackName = folder.split('/').pop() || repo
    const raw = await readGithubRaw(config, owner, repo, ref, `${folder === '.' ? '' : `${folder}/`}SKILL.md`).catch((error: unknown) => {
      throw new Error(`Could not read ${folder}/SKILL.md: ${(error as Error).message}`)
    })
    const info = describe(raw, fallbackName)
    return {
      name: info.name,
      description: info.description,
      path: item.dir,
      url: `https://github.com/${owner}/${repo}/tree/${ref}/${encodePath(item.dir)}`,
      provenance: `github:${owner}/${repo}/${item.dir}@${ref}`,
      files: item.files.filter((file) => file.size <= 200_000).slice(0, config.sourceMaxFiles),
    } satisfies CatalogEntry
  })

  return described.sort((a, b) => a.name.localeCompare(b.name))
}

export async function githubSkill(
  config: Config,
  input: { owner: string; repo: string; ref: string; dir: string; name: string; description: string; files: { path: string; size: number }[] },
): Promise<RemoteSkill> {
  const prefix = input.dir ? `${input.dir}/` : ''
  const raw = await readGithubRaw(config, input.owner, input.repo, input.ref, `${prefix}SKILL.md`)
  const { body } = splitFrontmatter(raw)
  const files: Record<string, string> = {}
  const skippedFiles: string[] = []
  let budget = 2_000_000
  for (const file of input.files.slice(0, config.sourceMaxFiles)) {
    if (file.size > budget) {
      skippedFiles.push(file.path)
      continue
    }
    const content = await readGithubRaw(config, input.owner, input.repo, input.ref, `${prefix}${file.path}`).catch(() => null)
    if (content === null) {
      skippedFiles.push(file.path)
      continue
    }
    budget -= content.length
    files[file.path] = content
  }
  return {
    name: input.name,
    description: input.description,
    instructions: body.trim(),
    files,
    provenance: `github:${input.owner}/${input.repo}/${input.dir}@${input.ref}`,
    sourceUrl: `https://github.com/${input.owner}/${input.repo}/tree/${input.ref}/${encodePath(input.dir)}`,
    ref: input.ref,
    skippedFiles,
  }
}

export async function githubSkillFromEntry(source: SourceRecord, entry: CatalogEntry, config: Config): Promise<RemoteSkill> {
  const { owner, repo } = parseGithubTarget(source.target)
  const ref = source.ref || (await githubRepoInfo(config, owner, repo)).defaultBranch
  return githubSkill(config, {
    owner,
    repo,
    ref,
    dir: entry.path,
    name: entry.name,
    description: entry.description,
    files: (entry.files ?? []).map((file) => ({ path: file.path, size: file.size })),
  })
}

/** Finds the folder that holds a skill named `skillId`; used by the skills.sh catalog. */
export async function findSkillDir(
  config: Config,
  owner: string,
  repo: string,
  skillId: string,
  ref?: string,
): Promise<{ ref: string; dir: string; files: { path: string; size: number }[] }> {
  const resolvedRef = ref || (await githubRepoInfo(config, owner, repo)).defaultBranch
  const { entries } = await githubTree(config, owner, repo, resolvedRef)
  const dirs = skillDirsFromTree(entries, '')
  const wanted = skillId.toLowerCase()
  const match =
    dirs.find((item) => item.dir.toLowerCase() === wanted) ??
    dirs.find((item) => item.dir.toLowerCase().endsWith(`/${wanted}`)) ??
    dirs.find((item) => item.dir.toLowerCase().endsWith(`/skills/${wanted}`))
  if (!match) {
    throw new Error(
      `No folder named "${skillId}" with a SKILL.md in ${owner}/${repo}. Add the repository with kind "github" and pass the folder as path.`,
    )
  }
  return { ref: resolvedRef, dir: match.dir, files: match.files }
}
