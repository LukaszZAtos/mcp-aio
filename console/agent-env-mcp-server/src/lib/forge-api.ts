/**
 * Read-only GitHub & GitLab Forge API adapter (`web_fetch` `gh:` / `github:` / `gitlab:` modes and `/api/git/forge`).
 *
 * Supported specs:
 * - `gh:<owner>/<repo>/issues` | `gh:<owner>/<repo>/issues/<n>`
 * - `gh:<owner>/<repo>/pulls`  | `gh:<owner>/<repo>/pulls/<n>`
 * - `gh:<owner>/<repo>/runs`   (GitHub Actions workflow runs)
 * - `gh:<owner>/<repo>/releases`
 * - `gitlab:<group>/<project>/issues` | `mrs` | `pipelines` | `releases`
 *
 * Optional auth uses `GITHUB_TOKEN` / secret `github_token` (or `GITLAB_TOKEN` / `gitlab_token`).
 * Works keyless for public repositories. Every request goes through `fetchGuarded` (SSRF pinned).
 */
import type { SecretStore } from '../store/secrets.js'
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export interface ParsedForgeSpec {
  forge: 'github' | 'gitlab'
  owner: string
  repo: string
  resource: 'issues' | 'pulls' | 'runs' | 'releases' | 'mrs' | 'pipelines'
  number: number | null
}

export interface ForgeApiResult {
  ok: boolean
  mode: 'forge_api'
  forge: 'github' | 'gitlab'
  repo: string
  resource: string
  number: number | null
  sourceUrl: string | null
  count: number
  items: unknown[]
  item: Record<string, unknown> | null
  note: string | null
}

export interface ForgeApiOptions {
  timeoutMs: number
  userAgent: string
  secrets?: SecretStore
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

const MAX_FORGE_BYTES = 3 * 1024 * 1024

export function parseForgeSpec(raw: string): ParsedForgeSpec | null {
  const cleaned = raw.trim()
  const prefixMatch = /^(gh|github|gitlab):(.+)$/i.exec(cleaned)
  if (!prefixMatch) return null
  const forge: 'github' | 'gitlab' = prefixMatch[1]!.toLowerCase() === 'gitlab' ? 'gitlab' : 'github'
  const parts = prefixMatch[2]!.trim().replace(/^\/+|\/+$/g, '').split('/')
  if (forge === 'github') {
    if (parts.length < 3 || parts.length > 4) return null
    const owner = parts[0]!
    const repo = parts[1]!
    const resource = parts[2]!.toLowerCase()
    if (!['issues', 'pulls', 'runs', 'releases'].includes(resource)) return null
    if (!/^[A-Za-z0-9._-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(repo)) return null
    const number = parts[3] && /^\d+$/.test(parts[3]) ? Number.parseInt(parts[3], 10) : null
    return { forge, owner, repo, resource: resource as ParsedForgeSpec['resource'], number }
  }
  // gitlab: allow nested groups like gitlab:group/subgroup/repo/pipelines
  if (parts.length < 3) return null
  const last = parts[parts.length - 1]!.toLowerCase()
  const maybeNum = /^\d+$/.test(last)
  const resource = maybeNum ? (parts[parts.length - 2]?.toLowerCase() ?? '') : last
  if (!['issues', 'mrs', 'pipelines', 'releases'].includes(resource)) return null
  const pathParts = maybeNum ? parts.slice(0, -2) : parts.slice(0, -1)
  if (pathParts.length < 2) return null
  const repo = pathParts[pathParts.length - 1]!
  const owner = pathParts.slice(0, -1).join('/')
  return {
    forge,
    owner,
    repo,
    resource: resource as ParsedForgeSpec['resource'],
    number: maybeNum ? Number.parseInt(last, 10) : null,
  }
}

async function readToken(envNames: string[], secretName: string, secrets?: SecretStore): Promise<string | null> {
  for (const name of envNames) {
    const val = process.env[name]?.trim()
    if (val) return val
  }
  if (!secrets) return null
  return (await secrets.get(secretName).catch(() => null))?.trim() || null
}

async function guardedJsonGet(url: string, headers: Record<string, string>, options: ForgeApiOptions) {
  const run = () =>
    fetchGuarded(
      url,
      { method: 'GET', headers, timeoutMs: options.timeoutMs, maxBytes: MAX_FORGE_BYTES },
      {
        ...(options.transport ? { transport: options.transport } : {}),
        ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
      },
    )
  return options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
}

export async function queryForgeApi(rawSpec: string, options: ForgeApiOptions): Promise<ForgeApiResult> {
  const spec = parseForgeSpec(rawSpec)
  if (!spec) {
    return {
      ok: false,
      mode: 'forge_api',
      forge: 'github',
      repo: '',
      resource: '',
      number: null,
      sourceUrl: null,
      count: 0,
      items: [],
      item: null,
      note: 'Invalid forge spec. Use gh:<owner>/<repo>/(issues|pulls|runs|releases)[/<n>] or gitlab:<owner>/<repo>/(issues|mrs|pipelines|releases).',
    }
  }
  const fullRepo = `${spec.owner}/${spec.repo}`

  try {
    if (spec.forge === 'github') {
      const token = await readToken(['GITHUB_TOKEN', 'GH_TOKEN'], 'github_token', options.secrets)
      const headers: Record<string, string> = {
        accept: 'application/vnd.github+json',
        'user-agent': options.userAgent,
        'x-github-api-version': '2022-11-28',
      }
      if (token) headers.authorization = `Bearer ${token}`
      const base = `https://api.github.com/repos/${encodeURIComponent(spec.owner)}/${encodeURIComponent(spec.repo)}`

      if (spec.number !== null && (spec.resource === 'issues' || spec.resource === 'pulls')) {
        const url = `${base}/${spec.resource}/${spec.number}`
        const res = await guardedJsonGet(url, headers, options)
        if (!res.response.ok) {
          return { ok: false, mode: 'forge_api', forge: 'github', repo: fullRepo, resource: spec.resource, number: spec.number, sourceUrl: url, count: 0, items: [], item: null, note: `GitHub API returned HTTP ${res.response.status}.` }
        }
        const raw = JSON.parse(res.body.toString('utf8')) as Record<string, unknown>
        const item = {
          number: raw.number,
          title: raw.title,
          state: raw.state,
          merged: raw.merged ?? null,
          user: (raw.user as { login?: string } | undefined)?.login ?? null,
          body: typeof raw.body === 'string' ? raw.body.slice(0, 4000) : '',
          comments: raw.comments ?? null,
          htmlUrl: raw.html_url ?? null,
          updatedAt: raw.updated_at ?? null,
        }
        return { ok: true, mode: 'forge_api', forge: 'github', repo: fullRepo, resource: spec.resource, number: spec.number, sourceUrl: url, count: 1, items: [], item, note: null }
      }

      const path =
        spec.resource === 'runs'
          ? 'actions/runs?per_page=10'
          : spec.resource === 'releases'
            ? 'releases?per_page=10'
            : `${spec.resource}?state=open&per_page=15`
      const url = `${base}/${path}`
      const res = await guardedJsonGet(url, headers, options)
      if (!res.response.ok) {
        return { ok: false, mode: 'forge_api', forge: 'github', repo: fullRepo, resource: spec.resource, number: null, sourceUrl: url, count: 0, items: [], item: null, note: `GitHub API returned HTTP ${res.response.status}.` }
      }
      const parsed = JSON.parse(res.body.toString('utf8')) as unknown
      if (spec.resource === 'runs') {
        const runs = ((parsed as { workflow_runs?: unknown[] }).workflow_runs ?? []) as Array<Record<string, unknown>>
        const items = runs.slice(0, 10).map((r) => ({
          id: r.id,
          name: r.name,
          status: r.status,
          conclusion: r.conclusion,
          branch: r.head_branch,
          sha: typeof r.head_sha === 'string' ? r.head_sha.slice(0, 8) : null,
          htmlUrl: r.html_url ?? null,
          updatedAt: r.updated_at ?? null,
        }))
        return { ok: true, mode: 'forge_api', forge: 'github', repo: fullRepo, resource: spec.resource, number: null, sourceUrl: url, count: items.length, items, item: null, note: null }
      }
      if (spec.resource === 'releases') {
        const list = (Array.isArray(parsed) ? parsed : []) as Array<Record<string, unknown>>
        const items = list.slice(0, 10).map((r) => ({
          tagName: r.tag_name,
          name: r.name,
          draft: Boolean(r.draft),
          prerelease: Boolean(r.prerelease),
          publishedAt: r.published_at ?? null,
          htmlUrl: r.html_url ?? null,
        }))
        return { ok: true, mode: 'forge_api', forge: 'github', repo: fullRepo, resource: spec.resource, number: null, sourceUrl: url, count: items.length, items, item: null, note: null }
      }
      const list = (Array.isArray(parsed) ? parsed : []) as Array<Record<string, unknown>>
      const items = list.slice(0, 15).map((r) => ({
        number: r.number,
        title: r.title,
        state: r.state,
        user: (r.user as { login?: string } | undefined)?.login ?? null,
        labels: Array.isArray(r.labels) ? r.labels.map((l) => (l as { name?: string })?.name).filter(Boolean).slice(0, 5) : [],
        htmlUrl: r.html_url ?? null,
        updatedAt: r.updated_at ?? null,
      }))
      return { ok: true, mode: 'forge_api', forge: 'github', repo: fullRepo, resource: spec.resource, number: null, sourceUrl: url, count: items.length, items, item: null, note: null }
    }

    // GitLab API v4
    const glToken = await readToken(['GITLAB_TOKEN', 'GL_TOKEN'], 'gitlab_token', options.secrets)
    const headers: Record<string, string> = { accept: 'application/json', 'user-agent': options.userAgent }
    if (glToken) headers['PRIVATE-TOKEN'] = glToken
    const encodedProject = encodeURIComponent(fullRepo)
    const endpoint =
      spec.resource === 'mrs'
        ? 'merge_requests?state=opened&per_page=15'
        : spec.resource === 'pipelines'
          ? 'pipelines?per_page=10'
          : spec.resource === 'releases'
            ? 'releases?per_page=10'
            : 'issues?state=opened&per_page=15'
    const url = `https://gitlab.com/api/v4/projects/${encodedProject}/${endpoint}`
    const res = await guardedJsonGet(url, headers, options)
    if (!res.response.ok) {
      return { ok: false, mode: 'forge_api', forge: 'gitlab', repo: fullRepo, resource: spec.resource, number: null, sourceUrl: url, count: 0, items: [], item: null, note: `GitLab API returned HTTP ${res.response.status}.` }
    }
    const list = (JSON.parse(res.body.toString('utf8')) as unknown)
    const arr = (Array.isArray(list) ? list : []) as Array<Record<string, unknown>>
    const items = arr.slice(0, 15).map((r) => ({
      id: r.iid ?? r.id ?? r.tag_name ?? null,
      title: r.title ?? r.name ?? r.ref ?? null,
      state: r.state ?? r.status ?? null,
      webUrl: r.web_url ?? (r._links as { self?: string } | undefined)?.self ?? null,
      updatedAt: r.updated_at ?? r.released_at ?? null,
    }))
    return { ok: true, mode: 'forge_api', forge: 'gitlab', repo: fullRepo, resource: spec.resource, number: null, sourceUrl: url, count: items.length, items, item: null, note: null }
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      return { ok: false, mode: 'forge_api', forge: spec.forge, repo: fullRepo, resource: spec.resource, number: spec.number, sourceUrl: null, count: 0, items: [], item: null, note: error.message }
    }
    return { ok: false, mode: 'forge_api', forge: spec.forge, repo: fullRepo, resource: spec.resource, number: spec.number, sourceUrl: null, count: 0, items: [], item: null, note: `Forge API request failed: ${error instanceof Error ? error.message : String(error)}` }
  }
}
