/**
 * Live package registry lookup (`web_fetch` `pkg:` / `/api/web/intel`) and
 * bounded workspace dependency outdated auditor (`GET /api/code/dep-audit`).
 *
 * Every outbound HTTP call flows through `fetchGuarded` (SSRF pinned, size
 * capped, timeout bounded). Zero external npm dependencies.
 */
import type { Config } from '../config.js'
import { generateProjectSbom } from './project-sbom.js'
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export type PkgEcosystem = 'npm' | 'pypi' | 'crates' | 'go' | 'docker'

export interface DepAuditHttpOptions {
  timeoutMs: number
  userAgent: string
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

export interface PackageInfoSuccess {
  ok: true
  mode: 'package_info'
  ecosystem: PkgEcosystem
  name: string
  sourceUrl: string
  latest: string | null
  license: string | null
  description: string | null
  homepage: string | null
  deprecated: boolean | string | null
  extras: Record<string, unknown>
}

export interface PackageInfoFailure {
  ok: false
  mode: 'package_info'
  error: string
  sourceUrl?: string
}

export type PackageInfoResult = PackageInfoSuccess | PackageInfoFailure

export type DepOutdatedStatus =
  | 'up_to_date'
  | 'patch_behind'
  | 'minor_behind'
  | 'major_behind'
  | 'unverified'

export interface DepAuditEntry {
  ecosystem: string
  name: string
  declared: string
  latest: string | null
  status: DepOutdatedStatus
  license: string | null
  deprecated: boolean | string | null
  manifest: string
}

export interface DepAuditResult {
  ok: true
  cwd: string
  manifests: string[]
  totalDependencies: number
  checkedCount: number
  outdatedCount: number
  majorOutdatedCount: number
  unverifiedCount: number
  entries: DepAuditEntry[]
}

const MAX_REGISTRY_BYTES = 1 * 1024 * 1024
const VALID_ECOSYSTEMS = new Set<PkgEcosystem>(['npm', 'pypi', 'crates', 'go', 'docker'])

function escapeGoModulePath(modPath: string): string {
  return modPath.replace(/[A-Z]/g, (ch) => `!${ch.toLowerCase()}`)
}

async function guardedJsonGet(url: string, options: DepAuditHttpOptions) {
  const timeoutMs = Math.min(Math.max(options.timeoutMs, 500), 6_000)
  const run = () =>
    fetchGuarded(
      url,
      {
        method: 'GET',
        headers: {
          'user-agent': options.userAgent,
          accept: 'application/json',
        },
        timeoutMs,
        maxBytes: MAX_REGISTRY_BYTES,
      },
      {
        ...(options.transport ? { transport: options.transport } : {}),
        ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
      },
    )
  return options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
}

function formatError(err: unknown): string {
  if (err instanceof SsrfBlockedError) return `SSRF blocked: ${err.message}`
  return err instanceof Error ? err.message : String(err)
}

function parseSemver(raw: string | null | undefined): [number, number, number] | null {
  if (!raw) return null
  const cleaned = raw.trim().replace(/^[\^~>=<=\s]+/, '').replace(/^v/i, '')
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(cleaned)
  if (!m) return null
  return [
    Number.parseInt(m[1]!, 10),
    m[2] ? Number.parseInt(m[2], 10) : 0,
    m[3] ? Number.parseInt(m[3], 10) : 0,
  ]
}

export function classifyVersionLag(declared: string, latest: string | null): DepOutdatedStatus {
  const d = parseSemver(declared)
  const l = parseSemver(latest)
  if (!d || !l) return 'unverified'
  if (l[0] > d[0]) return 'major_behind'
  if (l[0] === d[0] && l[1] > d[1]) return 'minor_behind'
  if (l[0] === d[0] && l[1] === d[1] && l[2] > d[2]) return 'patch_behind'
  return 'up_to_date'
}

export async function lookupPackageRegistry(
  rawSpec: string,
  options: DepAuditHttpOptions,
): Promise<PackageInfoResult> {
  const cleaned = rawSpec.trim().replace(/^\/+/, '')
  const slashIdx = cleaned.indexOf('/')
  if (slashIdx <= 0) {
    return {
      ok: false,
      mode: 'package_info',
      error: 'Expected pkg:<ecosystem>/<name> where ecosystem is npm, pypi, crates, go or docker.',
    }
  }
  const ecosystem = cleaned.slice(0, slashIdx).toLowerCase() as PkgEcosystem
  const name = cleaned.slice(slashIdx + 1).trim()
  if (!VALID_ECOSYSTEMS.has(ecosystem) || !name || name.includes('..')) {
    return {
      ok: false,
      mode: 'package_info',
      error: 'Invalid package ecosystem or name. Supported: npm, pypi, crates, go, docker.',
    }
  }

  try {
    if (ecosystem === 'npm') {
      const url = `https://registry.npmjs.org/${encodeURIComponent(name)}/latest`
      const res = await guardedJsonGet(url, options)
      if (res.response.status < 200 || res.response.status >= 300) {
        return { ok: false, mode: 'package_info', sourceUrl: res.finalUrl, error: `npm registry returned HTTP ${res.response.status}.` }
      }
      const data = JSON.parse(res.body.toString('utf8')) as Record<string, unknown>
      const depCount = data.dependencies && typeof data.dependencies === 'object' ? Object.keys(data.dependencies).length : 0
      const peerCount = data.peerDependencies && typeof data.peerDependencies === 'object' ? Object.keys(data.peerDependencies).length : 0
      return {
        ok: true,
        mode: 'package_info',
        ecosystem,
        name,
        sourceUrl: res.finalUrl,
        latest: typeof data.version === 'string' ? data.version : null,
        license: typeof data.license === 'string' ? data.license : null,
        description: typeof data.description === 'string' ? data.description.slice(0, 400) : null,
        homepage: typeof data.homepage === 'string' ? data.homepage : null,
        deprecated: typeof data.deprecated === 'string' ? data.deprecated : false,
        extras: { dependencyCount: depCount, peerDependencyCount: peerCount },
      }
    }

    if (ecosystem === 'pypi') {
      const url = `https://pypi.org/pypi/${encodeURIComponent(name)}/json`
      const res = await guardedJsonGet(url, options)
      if (res.response.status < 200 || res.response.status >= 300) {
        return { ok: false, mode: 'package_info', sourceUrl: res.finalUrl, error: `PyPI returned HTTP ${res.response.status}.` }
      }
      const data = JSON.parse(res.body.toString('utf8')) as {
        info?: Record<string, unknown>
        releases?: Record<string, unknown>
      }
      const info = data.info ?? {}
      const releaseCount = data.releases && typeof data.releases === 'object' ? Object.keys(data.releases).length : 0
      return {
        ok: true,
        mode: 'package_info',
        ecosystem,
        name,
        sourceUrl: res.finalUrl,
        latest: typeof info.version === 'string' ? info.version : null,
        license: typeof info.license === 'string' && info.license.trim() ? info.license.slice(0, 80) : null,
        description: typeof info.summary === 'string' ? info.summary.slice(0, 400) : null,
        homepage: typeof info.home_page === 'string' && info.home_page ? info.home_page : (typeof info.project_url === 'string' ? info.project_url : null),
        deprecated: Boolean(info.yanked),
        extras: {
          requiresPython: typeof info.requires_python === 'string' ? info.requires_python : null,
          releaseCount,
        },
      }
    }

    if (ecosystem === 'crates') {
      const url = `https://crates.io/api/v1/crates/${encodeURIComponent(name)}`
      const res = await guardedJsonGet(url, options)
      if (res.response.status < 200 || res.response.status >= 300) {
        return { ok: false, mode: 'package_info', sourceUrl: res.finalUrl, error: `crates.io returned HTTP ${res.response.status}.` }
      }
      const data = JSON.parse(res.body.toString('utf8')) as { crate?: Record<string, unknown> }
      const crate = data.crate ?? {}
      const latest =
        typeof crate.max_stable_version === 'string' && crate.max_stable_version
          ? crate.max_stable_version
          : typeof crate.max_version === 'string'
            ? crate.max_version
            : null
      return {
        ok: true,
        mode: 'package_info',
        ecosystem,
        name,
        sourceUrl: res.finalUrl,
        latest,
        license: null,
        description: typeof crate.description === 'string' ? crate.description.slice(0, 400) : null,
        homepage: typeof crate.homepage === 'string' ? crate.homepage : (typeof crate.repository === 'string' ? crate.repository : null),
        deprecated: null,
        extras: {
          downloads: typeof crate.downloads === 'number' ? crate.downloads : null,
          recentDownloads: typeof crate.recent_downloads === 'number' ? crate.recent_downloads : null,
        },
      }
    }

    if (ecosystem === 'go') {
      const escaped = escapeGoModulePath(name)
      const url = `https://proxy.golang.org/${escaped}/@latest`
      const res = await guardedJsonGet(url, options)
      if (res.response.status < 200 || res.response.status >= 300) {
        return { ok: false, mode: 'package_info', sourceUrl: res.finalUrl, error: `Go proxy returned HTTP ${res.response.status}.` }
      }
      const data = JSON.parse(res.body.toString('utf8')) as { Version?: string; Time?: string }
      return {
        ok: true,
        mode: 'package_info',
        ecosystem,
        name,
        sourceUrl: res.finalUrl,
        latest: typeof data.Version === 'string' ? data.Version : null,
        license: null,
        description: null,
        homepage: `https://pkg.go.dev/${name}`,
        deprecated: null,
        extras: { publishedAt: typeof data.Time === 'string' ? data.Time : null },
      }
    }

    // docker
    const parts = name.split('/').filter(Boolean)
    const namespace = parts.length === 1 ? 'library' : parts[0]!
    const repo = parts.length === 1 ? parts[0]! : parts.slice(1).join('/')
    const base = `https://hub.docker.com/v2/repositories/${encodeURIComponent(namespace)}/${encodeURIComponent(repo)}`
    const [repoRes, tagsRes] = await Promise.all([
      guardedJsonGet(`${base}/`, options),
      guardedJsonGet(`${base}/tags?page_size=10`, options).catch(() => null),
    ])
    if (repoRes.response.status < 200 || repoRes.response.status >= 300) {
      return { ok: false, mode: 'package_info', sourceUrl: repoRes.finalUrl, error: `Docker Hub returned HTTP ${repoRes.response.status}.` }
    }
    const repoData = JSON.parse(repoRes.body.toString('utf8')) as Record<string, unknown>
    let recentTags: string[] = []
    if (tagsRes && tagsRes.response.status >= 200 && tagsRes.response.status < 300) {
      const tagsData = JSON.parse(tagsRes.body.toString('utf8')) as { results?: Array<{ name?: string }> }
      recentTags = (tagsData.results ?? [])
        .map((t) => (typeof t.name === 'string' ? t.name : ''))
        .filter(Boolean)
        .slice(0, 10)
    }
    return {
      ok: true,
      mode: 'package_info',
      ecosystem,
      name: `${namespace}/${repo}`,
      sourceUrl: repoRes.finalUrl,
      latest: recentTags[0] ?? null,
      license: null,
      description: typeof repoData.description === 'string' ? repoData.description.slice(0, 400) : null,
      homepage: `https://hub.docker.com/r/${namespace}/${repo}`,
      deprecated: null,
      extras: {
        starCount: typeof repoData.star_count === 'number' ? repoData.star_count : null,
        pullCount: typeof repoData.pull_count === 'number' ? repoData.pull_count : null,
        lastUpdated: typeof repoData.last_updated === 'string' ? repoData.last_updated : null,
        recentTags,
      },
    }
  } catch (err) {
    return { ok: false, mode: 'package_info', error: formatError(err) }
  }
}

export async function auditWorkspaceDependencies(
  config: Config,
  input: { path?: string; limit?: number; clientRoots?: () => string[] },
  httpOptions: DepAuditHttpOptions,
): Promise<DepAuditResult> {
  const sbom = await generateProjectSbom(config, {
    path: input.path,
    clientRoots: input.clientRoots,
  })
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 20), 1), 25)
  const seen = new Set<string>()
  const selected = sbom.dependencies.filter((d) => {
    if (d.scope !== 'runtime') return false
    const key = `${d.ecosystem}:${d.name}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, limit)

  const entries: DepAuditEntry[] = new Array(selected.length)
  const concurrency = 5
  let cursor = 0

  const worker = async () => {
    while (cursor < selected.length) {
      const idx = cursor
      cursor += 1
      const dep = selected[idx]!
      const eco: PkgEcosystem = dep.ecosystem === 'cargo' ? 'crates' : dep.ecosystem
      const lookup = await lookupPackageRegistry(`${eco}/${dep.name}`, {
        ...httpOptions,
        timeoutMs: Math.min(httpOptions.timeoutMs, 4_000),
      })
      if (!lookup.ok) {
        entries[idx] = {
          ecosystem: dep.ecosystem,
          name: dep.name,
          declared: dep.version,
          latest: null,
          status: 'unverified',
          license: dep.license,
          deprecated: null,
          manifest: dep.manifest,
        }
        continue
      }
      entries[idx] = {
        ecosystem: dep.ecosystem,
        name: dep.name,
        declared: dep.version,
        latest: lookup.latest,
        status: classifyVersionLag(dep.version, lookup.latest),
        license: dep.license ?? lookup.license,
        deprecated: lookup.deprecated,
        manifest: dep.manifest,
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, selected.length) }, () => worker()))

  let outdatedCount = 0
  let majorOutdatedCount = 0
  let unverifiedCount = 0
  for (const e of entries) {
    if (e.status === 'major_behind') { outdatedCount += 1; majorOutdatedCount += 1 }
    else if (e.status === 'minor_behind' || e.status === 'patch_behind') outdatedCount += 1
    else if (e.status === 'unverified') unverifiedCount += 1
  }

  return {
    ok: true,
    cwd: sbom.cwd,
    manifests: sbom.manifests,
    totalDependencies: sbom.totalCount,
    checkedCount: entries.length,
    outdatedCount,
    majorOutdatedCount,
    unverifiedCount,
    entries,
  }
}
