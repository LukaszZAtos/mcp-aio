/**
 * Pluggable web search helper for MCP-AIO (`web_fetch` `search:` mode and `/api/web/search`).
 *
 * Provider selection order in `auto` mode:
 *   1. `searxng` when `AGENT_ENV_SEARXNG_URL` env or `searxng_url` secret is configured
 *   2. `brave`   when `BRAVE_API_KEY` env or `brave_api_key` secret is configured
 *   3. `tavily`  when `TAVILY_API_KEY` env or `tavily_api_key` secret is configured
 *   4. `exa`     when `EXA_API_KEY` env or `exa_api_key` secret is configured
 *   5. `ddg`     keyless DuckDuckGo HTML fallback (`https://html.duckduckgo.com/html/`)
 *
 * Every outbound request uses `fetchGuarded` (SSRF protection + pinned IP + size cap).
 */
import type { SecretStore } from '../store/secrets.js'
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export type WebSearchProvider = 'auto' | 'searxng' | 'brave' | 'tavily' | 'exa' | 'ddg'

export interface WebSearchResultItem {
  title: string
  url: string
  snippet: string
}

export interface WebSearchResponse {
  ok: boolean
  mode: 'web_search'
  provider: Exclude<WebSearchProvider, 'auto'>
  query: string
  count: number
  results: WebSearchResultItem[]
  note: string | null
}

export interface WebSearchInput {
  query: string
  provider?: WebSearchProvider
  limit?: number
  language?: string
}

export interface WebSearchOptions {
  timeoutMs: number
  userAgent: string
  secrets?: SecretStore
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

const MAX_SEARCH_BYTES = 2 * 1024 * 1024

function decodeEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
}

function stripTags(raw: string): string {
  return decodeEntities(raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim()
}

function ssrfOpts(options: WebSearchOptions): SsrfOptions {
  return {
    ...(options.transport ? { transport: options.transport } : {}),
    ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
  }
}

async function guardedFetch(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs: number; maxBytes?: number },
  options: WebSearchOptions,
) {
  const run = () =>
    fetchGuarded(
      url,
      {
        method: init.method ?? 'GET',
        headers: init.headers,
        body: init.body,
        timeoutMs: init.timeoutMs,
        maxBytes: init.maxBytes ?? MAX_SEARCH_BYTES,
      },
      ssrfOpts(options),
    )
  return options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
}

async function readSecretOrEnv(
  envName: string,
  secretName: string,
  secrets?: SecretStore,
): Promise<string | null> {
  const envVal = process.env[envName]?.trim()
  if (envVal) return envVal
  if (!secrets) return null
  try {
    const val = await secrets.get(secretName)
    return val?.trim() || null
  } catch {
    return null
  }
}

function unwrapDdgUrl(rawHref: string): string {
  const href = decodeEntities(rawHref.trim())
  try {
    const parsed = new URL(href, 'https://duckduckgo.com')
    const target = parsed.searchParams.get('uddg')
    if (target && /^https?:\/\//i.test(target)) return target
  } catch {
    // ignore
  }
  return href
}

export function parseDdgHtmlResults(html: string, limit: number): WebSearchResultItem[] {
  const results: WebSearchResultItem[] = []
  const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  const snippetRe = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi
  const snippets: string[] = []
  let sMatch: RegExpExecArray | null
  while ((sMatch = snippetRe.exec(html)) !== null) {
    snippets.push(stripTags(sMatch[1] ?? sMatch[2] ?? ''))
  }
  let match: RegExpExecArray | null
  let idx = 0
  while ((match = linkRe.exec(html)) !== null && results.length < limit) {
    const url = unwrapDdgUrl(match[1] ?? '')
    const title = stripTags(match[2] ?? '')
    const snippet = snippets[idx] ?? ''
    idx += 1
    if (!url || !/^https?:\/\//i.test(url) || !title) continue
    results.push({ title: title.slice(0, 200), url: url.slice(0, 1000), snippet: snippet.slice(0, 400) })
  }
  return results
}

function normalizeResults(raw: unknown[], limit: number): WebSearchResultItem[] {
  const out: WebSearchResultItem[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const url = typeof rec.url === 'string' ? rec.url.trim() : ''
    const title = typeof rec.title === 'string' ? rec.title.trim() : ''
    const snippet =
      typeof rec.snippet === 'string'
        ? rec.snippet.trim()
        : typeof rec.description === 'string'
          ? rec.description.trim()
          : typeof rec.content === 'string'
            ? rec.content.trim()
            : typeof rec.text === 'string'
              ? rec.text.trim()
              : ''
    if (!url || !/^https?:\/\//i.test(url)) continue
    out.push({
      title: (title || url).slice(0, 200),
      url: url.slice(0, 1000),
      snippet: snippet.slice(0, 400),
    })
    if (out.length >= limit) break
  }
  return out
}

export async function runWebSearch(
  input: WebSearchInput,
  options: WebSearchOptions,
): Promise<WebSearchResponse> {
  const query = input.query.trim()
  if (!query) {
    return {
      ok: false,
      mode: 'web_search',
      provider: 'ddg',
      query: '',
      count: 0,
      results: [],
      note: 'Search query must not be empty.',
    }
  }
  const limit = Math.min(Math.max(Math.floor(input.limit ?? 5), 1), 15)
  const requested = input.provider ?? 'auto'

  const searxngUrl = await readSecretOrEnv('AGENT_ENV_SEARXNG_URL', 'searxng_url', options.secrets)
  const braveKey = await readSecretOrEnv('BRAVE_API_KEY', 'brave_api_key', options.secrets)
  const tavilyKey = await readSecretOrEnv('TAVILY_API_KEY', 'tavily_api_key', options.secrets)
  const exaKey = await readSecretOrEnv('EXA_API_KEY', 'exa_api_key', options.secrets)

  let selected: Exclude<WebSearchProvider, 'auto'>
  if (requested !== 'auto') {
    selected = requested
  } else if (searxngUrl) {
    selected = 'searxng'
  } else if (braveKey) {
    selected = 'brave'
  } else if (tavilyKey) {
    selected = 'tavily'
  } else if (exaKey) {
    selected = 'exa'
  } else {
    selected = 'ddg'
  }

  try {
    if (selected === 'searxng') {
      if (!searxngUrl) {
        return {
          ok: false,
          mode: 'web_search',
          provider: 'searxng',
          query,
          count: 0,
          results: [],
          note: 'SearXNG is not configured. Set AGENT_ENV_SEARXNG_URL or secret "searxng_url".',
        }
      }
      const target = new URL('/search', searxngUrl)
      target.searchParams.set('q', query)
      target.searchParams.set('format', 'json')
      if (input.language) target.searchParams.set('language', input.language)
      const res = await guardedFetch(
        target.toString(),
        { headers: { accept: 'application/json', 'user-agent': options.userAgent }, timeoutMs: options.timeoutMs },
        options,
      )
      if (!res.response.ok) {
        return {
          ok: false,
          mode: 'web_search',
          provider: 'searxng',
          query,
          count: 0,
          results: [],
          note: `SearXNG returned HTTP ${res.response.status}.`,
        }
      }
      const parsed = JSON.parse(res.body.toString('utf8')) as { results?: unknown[] }
      const results = normalizeResults(Array.isArray(parsed.results) ? parsed.results : [], limit)
      return { ok: true, mode: 'web_search', provider: 'searxng', query, count: results.length, results, note: null }
    }

    if (selected === 'brave') {
      if (!braveKey) {
        return {
          ok: false,
          mode: 'web_search',
          provider: 'brave',
          query,
          count: 0,
          results: [],
          note: 'Brave Search API key missing. Set BRAVE_API_KEY or secret "brave_api_key".',
        }
      }
      const target = new URL('https://api.search.brave.com/res/v1/web/search')
      target.searchParams.set('q', query)
      target.searchParams.set('count', String(limit))
      if (input.language) target.searchParams.set('search_lang', input.language)
      const res = await guardedFetch(
        target.toString(),
        {
          headers: {
            accept: 'application/json',
            'x-subscription-token': braveKey,
            'user-agent': options.userAgent,
          },
          timeoutMs: options.timeoutMs,
        },
        options,
      )
      if (!res.response.ok) {
        return {
          ok: false,
          mode: 'web_search',
          provider: 'brave',
          query,
          count: 0,
          results: [],
          note: `Brave Search returned HTTP ${res.response.status}.`,
        }
      }
      const parsed = JSON.parse(res.body.toString('utf8')) as { web?: { results?: unknown[] } }
      const results = normalizeResults(Array.isArray(parsed.web?.results) ? parsed.web!.results! : [], limit)
      return { ok: true, mode: 'web_search', provider: 'brave', query, count: results.length, results, note: null }
    }

    if (selected === 'tavily') {
      if (!tavilyKey) {
        return {
          ok: false,
          mode: 'web_search',
          provider: 'tavily',
          query,
          count: 0,
          results: [],
          note: 'Tavily API key missing. Set TAVILY_API_KEY or secret "tavily_api_key".',
        }
      }
      const res = await guardedFetch(
        'https://api.tavily.com/search',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': options.userAgent },
          body: JSON.stringify({ api_key: tavilyKey, query, max_results: limit, search_depth: 'basic' }),
          timeoutMs: options.timeoutMs,
        },
        options,
      )
      if (!res.response.ok) {
        return {
          ok: false,
          mode: 'web_search',
          provider: 'tavily',
          query,
          count: 0,
          results: [],
          note: `Tavily returned HTTP ${res.response.status}.`,
        }
      }
      const parsed = JSON.parse(res.body.toString('utf8')) as { results?: unknown[] }
      const results = normalizeResults(Array.isArray(parsed.results) ? parsed.results : [], limit)
      return { ok: true, mode: 'web_search', provider: 'tavily', query, count: results.length, results, note: null }
    }

    if (selected === 'exa') {
      if (!exaKey) {
        return {
          ok: false,
          mode: 'web_search',
          provider: 'exa',
          query,
          count: 0,
          results: [],
          note: 'Exa API key missing. Set EXA_API_KEY or secret "exa_api_key".',
        }
      }
      const res = await guardedFetch(
        'https://api.exa.ai/search',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
            'x-api-key': exaKey,
            'user-agent': options.userAgent,
          },
          body: JSON.stringify({ query, numResults: limit, contents: { text: { maxCharacters: 400 } } }),
          timeoutMs: options.timeoutMs,
        },
        options,
      )
      if (!res.response.ok) {
        return {
          ok: false,
          mode: 'web_search',
          provider: 'exa',
          query,
          count: 0,
          results: [],
          note: `Exa returned HTTP ${res.response.status}.`,
        }
      }
      const parsed = JSON.parse(res.body.toString('utf8')) as { results?: unknown[] }
      const results = normalizeResults(Array.isArray(parsed.results) ? parsed.results : [], limit)
      return { ok: true, mode: 'web_search', provider: 'exa', query, count: results.length, results, note: null }
    }

    // Default keyless fallback: DuckDuckGo HTML endpoint
    const ddgUrl = new URL('https://html.duckduckgo.com/html/')
    ddgUrl.searchParams.set('q', query)
    if (input.language) ddgUrl.searchParams.set('kl', input.language)
    const res = await guardedFetch(
      ddgUrl.toString(),
      {
        headers: {
          accept: 'text/html,application/xhtml+xml',
          'user-agent': options.userAgent,
        },
        timeoutMs: options.timeoutMs,
      },
      options,
    )
    if (!res.response.ok) {
      return {
        ok: false,
        mode: 'web_search',
        provider: 'ddg',
        query,
        count: 0,
        results: [],
        note: `DuckDuckGo HTML search returned HTTP ${res.response.status}. Configure searxng_url, brave_api_key, tavily_api_key or exa_api_key for API search.`,
      }
    }
    const results = parseDdgHtmlResults(res.body.toString('utf8'), limit)
    return {
      ok: true,
      mode: 'web_search',
      provider: 'ddg',
      query,
      count: results.length,
      results,
      note: results.length === 0 ? 'No results parsed from DuckDuckGo HTML response (or rate-limited).' : null,
    }
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      return {
        ok: false,
        mode: 'web_search',
        provider: selected,
        query,
        count: 0,
        results: [],
        note: error.message,
      }
    }
    return {
      ok: false,
      mode: 'web_search',
      provider: selected,
      query,
      count: 0,
      results: [],
      note: `Web search failed: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
