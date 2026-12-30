/**
 * Live library documentation resolver (`web_fetch` `docs:` mode and `/api/docs/lookup`).
 *
 * Keyless sources:
 * - URLs: tries `<origin>/llms.txt`, `<origin>/llms-full.txt`, then the target page itself.
 * - npm:  `https://registry.npmjs.org/<pkg>` README + homepage `/llms.txt` fallback.
 * - pypi: `https://pypi.org/pypi/<pkg>/json` description + project URLs.
 * - crates: `https://crates.io/api/v1/crates/<pkg>` description + documentation/repository URLs.
 */
import { extractTitle, htmlToText } from '../browser/engine.js'
import { fetchGuarded, ResponseTooLargeError, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export type DocsEcosystem = 'auto' | 'npm' | 'pypi' | 'crates' | 'url'

export interface DocsLookupResult {
  ok: boolean
  mode: 'docs_lookup'
  ecosystem: Exclude<DocsEcosystem, 'auto'>
  library: string
  version: string | null
  sourceUrl: string | null
  homepage: string | null
  repository: string | null
  title: string | null
  content: string
  cached: boolean
  note: string | null
}

export interface DocsLookupCacheEntry {
  expiresAt: number
  value: Omit<DocsLookupResult, 'cached'>
}

export interface DocsLookupInput {
  library: string
  ecosystem?: DocsEcosystem
  query?: string
  maxChars?: number
}

export interface DocsLookupOptions {
  timeoutMs: number
  userAgent: string
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
  cache?: Map<string, DocsLookupCacheEntry>
  cacheTtlMs?: number
  now?: () => number
}

const DEFAULT_CACHE_TTL_MS = 10 * 60_000
const MAX_DOC_BYTES = 5 * 1024 * 1024
const defaultDocsCache = new Map<string, DocsLookupCacheEntry>()
const DOCS_CACHE_MAX = 256

function cacheDocsEntry(cache: Map<string, DocsLookupCacheEntry>, key: string, entry: DocsLookupCacheEntry, nowMs: number): void {
  if (!cache.has(key) && cache.size >= DOCS_CACHE_MAX) {
    for (const [existingKey, existing] of cache) {
      if (existing.expiresAt <= nowMs) cache.delete(existingKey)
    }
    while (cache.size >= DOCS_CACHE_MAX) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }
  cache.set(key, entry)
}

function ssrfOpts(options: DocsLookupOptions): SsrfOptions {
  return {
    ...(options.transport ? { transport: options.transport } : {}),
    ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
  }
}

async function guardedGet(url: string, accept: string, options: DocsLookupOptions) {
  const run = () =>
    fetchGuarded(
      url,
      {
        method: 'GET',
        headers: { accept, 'user-agent': options.userAgent },
        timeoutMs: options.timeoutMs,
        maxBytes: MAX_DOC_BYTES,
      },
      ssrfOpts(options),
    )
  return options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
}

export function selectRelevantMarkdownSections(markdown: string, query: string, maxChars: number): string {
  const q = query.trim().toLowerCase()
  if (!q) return markdown.slice(0, maxChars)
  const terms = [...new Set(q.split(/[^a-z0-9_.-]+/i).filter((t) => t.length >= 2))]
  if (terms.length === 0) return markdown.slice(0, maxChars)

  const lines = markdown.split(/\r?\n/)
  const sections: Array<{ heading: string; body: string; score: number }> = []
  let currentHeading = 'Overview'
  let currentLines: string[] = []

  const flush = () => {
    const body = currentLines.join('\n').trim()
    if (!body) return
    const hayHeading = currentHeading.toLowerCase()
    const hayBody = body.toLowerCase()
    let score = 0
    for (const term of terms) {
      if (hayHeading.includes(term)) score += 6
      if (hayBody.includes(term)) score += 2
    }
    if (hayHeading.includes(q)) score += 8
    if (hayBody.includes(q)) score += 4
    sections.push({ heading: currentHeading, body, score })
  }

  for (const line of lines) {
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line)
    if (headingMatch) {
      flush()
      currentHeading = headingMatch[2]!.trim()
      currentLines = [line]
    } else {
      currentLines.push(line)
    }
  }
  flush()

  const matched = sections.filter((s) => s.score > 0).sort((a, b) => b.score - a.score)
  if (matched.length === 0) return markdown.slice(0, maxChars)

  const parts: string[] = []
  let used = 0
  for (const sec of matched) {
    const chunk = sec.body
    if (used + chunk.length + 2 > maxChars) {
      if (parts.length === 0) {
        parts.push(chunk.slice(0, maxChars))
      }
      break
    }
    parts.push(chunk)
    used += chunk.length + 2
  }
  return parts.join('\n\n')
}

export function parseDocsSpec(raw: string): DocsLookupInput {
  const cleaned = raw.trim()
  const hashIdx = cleaned.indexOf('#')
  let target = hashIdx >= 0 ? cleaned.slice(0, hashIdx).trim() : cleaned
  const query = hashIdx >= 0 ? decodeURIComponent(cleaned.slice(hashIdx + 1)).trim() : undefined

  if (/^https?:\/\//i.test(target)) {
    return { library: target, ecosystem: 'url', ...(query ? { query } : {}) }
  }
  const slashMatch = /^(npm|pypi|crates)\/(.+)$/i.exec(target)
  if (slashMatch) {
    return {
      ecosystem: slashMatch[1]!.toLowerCase() as 'npm' | 'pypi' | 'crates',
      library: slashMatch[2]!.trim(),
      ...(query ? { query } : {}),
    }
  }
  return { library: target, ecosystem: 'auto', ...(query ? { query } : {}) }
}

async function fetchLlmsOrPage(targetUrl: string, options: DocsLookupOptions): Promise<{
  sourceUrl: string
  title: string | null
  content: string
} | null> {
  let parsed: URL
  try {
    parsed = new URL(targetUrl)
  } catch {
    return null
  }
  const candidates = [`${parsed.origin}/llms.txt`, `${parsed.origin}/llms-full.txt`, parsed.toString()]
  for (const candidate of candidates) {
    try {
      const res = await guardedGet(candidate, 'text/plain, text/markdown, text/html;q=0.8', options)
      if (!res.response.ok) continue
      const ct = res.headers['content-type'] ?? ''
      const raw = res.body.toString('utf8').trim()
      if (!raw) continue
      const isHtml = ct.includes('html') || /<html[\s>]/i.test(raw)
      return {
        sourceUrl: res.finalUrl || candidate,
        title: isHtml ? extractTitle(raw) : candidate.endsWith('.txt') ? `${parsed.hostname} llms.txt` : null,
        content: isHtml ? htmlToText(raw) : raw,
      }
    } catch {
      // try next candidate
    }
  }
  return null
}

export async function lookupLibraryDocs(
  input: DocsLookupInput,
  options: DocsLookupOptions,
): Promise<DocsLookupResult> {
  const library = input.library.trim()
  const maxChars = Math.min(Math.max(Math.floor(input.maxChars ?? 12_000), 500), 40_000)
  const ecosystem: Exclude<DocsEcosystem, 'auto'> =
    input.ecosystem && input.ecosystem !== 'auto'
      ? input.ecosystem
      : /^https?:\/\//i.test(library)
        ? 'url'
        : 'npm'

  if (!library) {
    return {
      ok: false,
      mode: 'docs_lookup',
      ecosystem,
      library: '',
      version: null,
      sourceUrl: null,
      homepage: null,
      repository: null,
      title: null,
      content: '',
      cached: false,
      note: 'Library name or URL must not be empty.',
    }
  }

  const cache = options.cache ?? defaultDocsCache
  const now = options.now ? options.now() : Date.now()
  const cacheKey = `${ecosystem}:${library.toLowerCase()}`
  const hit = cache.get(cacheKey)
  if (hit && hit.expiresAt > now) {
    const filtered = input.query
      ? selectRelevantMarkdownSections(hit.value.content, input.query, maxChars)
      : hit.value.content.slice(0, maxChars)
    return { ...hit.value, content: filtered, cached: true }
  }

  const finish = (record: Omit<DocsLookupResult, 'cached'>): DocsLookupResult => {
    if (record.ok) {
      cacheDocsEntry(cache, cacheKey, {
        expiresAt: now + (options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS),
        value: record,
      }, now)
    }
    const content = input.query
      ? selectRelevantMarkdownSections(record.content, input.query, maxChars)
      : record.content.slice(0, maxChars)
    return { ...record, content, cached: false }
  }

  try {
    if (ecosystem === 'url') {
      const page = await fetchLlmsOrPage(library, options)
      if (!page) {
        return finish({
          ok: false,
          mode: 'docs_lookup',
          ecosystem,
          library,
          version: null,
          sourceUrl: library,
          homepage: library,
          repository: null,
          title: null,
          content: '',
          note: `Could not fetch documentation or llms.txt from "${library}".`,
        })
      }
      return finish({
        ok: true,
        mode: 'docs_lookup',
        ecosystem,
        library,
        version: null,
        sourceUrl: page.sourceUrl,
        homepage: library,
        repository: null,
        title: page.title,
        content: page.content,
        note: null,
      })
    }

    if (ecosystem === 'npm') {
      const encoded = encodeURIComponent(library)
      const url = `https://registry.npmjs.org/${encoded}`
      let data: Record<string, unknown>
      let version: string | null = null
      try {
        const res = await guardedGet(url, 'application/json', options)
        if (!res.response.ok) {
          return finish({
            ok: false,
            mode: 'docs_lookup',
            ecosystem,
            library,
            version: null,
            sourceUrl: url,
            homepage: null,
            repository: null,
            title: null,
            content: '',
            note: `npm registry returned HTTP ${res.response.status} for "${library}".`,
          })
        }
        data = JSON.parse(res.body.toString('utf8')) as Record<string, unknown>
        const distTags = (data['dist-tags'] ?? {}) as Record<string, unknown>
        version = typeof distTags.latest === 'string' ? distTags.latest : null
      } catch (npmErr) {
        if (!(npmErr instanceof ResponseTooLargeError)) throw npmErr
        // Large packages (e.g. zod, typescript) exceed the packument cap; fetch /latest metadata + README.
        const latestRes = await guardedGet(`https://registry.npmjs.org/${encoded}/latest`, 'application/json', options)
        if (!latestRes.response.ok) throw npmErr
        data = JSON.parse(latestRes.body.toString('utf8')) as Record<string, unknown>
        version = typeof data.version === 'string' ? data.version : null
      }
      const homepage = typeof data.homepage === 'string' ? data.homepage : null
      const repoObj = data.repository as { url?: string } | string | undefined
      const repository =
        typeof repoObj === 'string' ? repoObj : typeof repoObj?.url === 'string' ? repoObj.url : null
      let content = typeof data.readme === 'string' ? data.readme.trim() : ''
      let sourceUrl: string | null = url
      if (!content && homepage) {
        const llms = await fetchLlmsOrPage(homepage, options)
        if (llms) {
          content = llms.content
          sourceUrl = llms.sourceUrl
        }
      }
      if (!content && version) {
        try {
          const readmeUrl = `https://unpkg.com/${encodeURIComponent(library)}@${encodeURIComponent(version)}/README.md`
          const readmeRes = await guardedGet(readmeUrl, 'text/plain, text/markdown', options)
          if (readmeRes.response.ok) {
            const text = readmeRes.body.toString('utf8').trim()
            if (text) {
              content = text
              sourceUrl = readmeUrl
            }
          }
        } catch {
          // ignore unpkg fallback failure
        }
      }
      if (!content && typeof data.description === 'string') {
        content = data.description
      }
      return finish({
        ok: true,
        mode: 'docs_lookup',
        ecosystem,
        library,
        version,
        sourceUrl,
        homepage,
        repository,
        title: `${library}${version ? `@${version}` : ''}`,
        content,
        note: content ? null : 'No README or llms.txt documentation published for this package.',
      })
    }

    if (ecosystem === 'pypi') {
      const url = `https://pypi.org/pypi/${encodeURIComponent(library)}/json`
      const res = await guardedGet(url, 'application/json', options)
      if (!res.response.ok) {
        return finish({
          ok: false,
          mode: 'docs_lookup',
          ecosystem,
          library,
          version: null,
          sourceUrl: url,
          homepage: null,
          repository: null,
          title: null,
          content: '',
          note: `PyPI returned HTTP ${res.response.status} for "${library}".`,
        })
      }
      const data = JSON.parse(res.body.toString('utf8')) as { info?: Record<string, unknown> }
      const info = data.info ?? {}
      const version = typeof info.version === 'string' ? info.version : null
      const urls = (info.project_urls ?? {}) as Record<string, string>
      const homepage =
        (typeof info.home_page === 'string' && info.home_page) ||
        urls.Homepage ||
        urls.Documentation ||
        null
      const repository = urls.Repository || urls.Source || urls.Code || null
      const content =
        (typeof info.description === 'string' && info.description.trim()) ||
        (typeof info.summary === 'string' ? info.summary.trim() : '')
      return finish({
        ok: true,
        mode: 'docs_lookup',
        ecosystem,
        library,
        version,
        sourceUrl: url,
        homepage,
        repository,
        title: `${library}${version ? ` ${version}` : ''}`,
        content,
        note: null,
      })
    }

    // crates.io
    const url = `https://crates.io/api/v1/crates/${encodeURIComponent(library)}`
    const res = await guardedGet(url, 'application/json', options)
    if (!res.response.ok) {
      return finish({
        ok: false,
        mode: 'docs_lookup',
        ecosystem,
        library,
        version: null,
        sourceUrl: url,
        homepage: null,
        repository: null,
        title: null,
        content: '',
        note: `crates.io returned HTTP ${res.response.status} for "${library}".`,
      })
    }
    const data = JSON.parse(res.body.toString('utf8')) as { crate?: Record<string, unknown> }
    const crate = data.crate ?? {}
    const version = typeof crate.max_stable_version === 'string' ? crate.max_stable_version : typeof crate.newest_version === 'string' ? crate.newest_version : null
    const homepage = typeof crate.documentation === 'string' ? crate.documentation : typeof crate.homepage === 'string' ? crate.homepage : null
    const repository = typeof crate.repository === 'string' ? crate.repository : null
    const summaryParts = [
      typeof crate.description === 'string' ? crate.description.trim() : '',
      homepage ? `Documentation: ${homepage}` : '',
      repository ? `Repository: ${repository}` : '',
    ].filter(Boolean)
    return finish({
      ok: true,
      mode: 'docs_lookup',
      ecosystem,
      library,
      version,
      sourceUrl: url,
      homepage,
      repository,
      title: `${library}${version ? ` ${version}` : ''}`,
      content: summaryParts.join('\n'),
      note: null,
    })
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      return {
        ok: false,
        mode: 'docs_lookup',
        ecosystem,
        library,
        version: null,
        sourceUrl: null,
        homepage: null,
        repository: null,
        title: null,
        content: '',
        cached: false,
        note: error.message,
      }
    }
    return {
      ok: false,
      mode: 'docs_lookup',
      ecosystem,
      library,
      version: null,
      sourceUrl: null,
      homepage: null,
      repository: null,
      title: null,
      content: '',
      cached: false,
      note: `Documentation lookup failed: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
