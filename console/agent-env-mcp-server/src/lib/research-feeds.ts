/**
 * Read-only web research, syndication feed and security intelligence adapter
 * (`web_fetch` `rss:`, `feed:`, `sitemap:`, `arxiv:`, `wiki:`, `cve:`, `osv:`,
 * `graphql:`, `openapi:` schemes and `GET /api/web/intel`).
 *
 * Every outbound HTTP call flows through `fetchGuarded` (SSRF pinned, size
 * capped, timeout bounded). Zero external npm dependencies.
 */
import {
  inspectGraphqlSchema,
  inspectOpenApiSpec,
  type GraphqlSchemaResult,
  type OpenApiSpecResult,
} from './api-schema-inspect.js'
import { lookupPackageRegistry, type PackageInfoResult } from './dep-audit.js'
import {
  fetchFxRate,
  fetchGithubRawFile,
  fetchWeather,
  type FxRateResult,
  type GithubRawResult,
  type WeatherResult,
} from './reference-connectors.js'
import { checkServiceStatus, type ServiceStatusResult } from './status-check.js'
import {
  fetchHackerNews,
  fetchStackOverflow,
  fetchWaybackSnapshot,
  type HackerNewsResult,
  type StackOverflowResult,
  type WaybackResult,
} from './tech-connectors.js'
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export type WebIntelMode =
  | 'rss_feed'
  | 'sitemap'
  | 'arxiv'
  | 'wikipedia'
  | 'osv_vuln'
  | 'graphql_schema'
  | 'openapi_spec'
  | 'package_info'
  | 'service_status'
  | 'hacker_news'
  | 'stackoverflow'
  | 'wayback'
  | 'fx_rate'
  | 'weather'
  | 'github_raw'

export interface WebIntelOptions {
  timeoutMs: number
  userAgent: string
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

export interface WebIntelFailure {
  ok: false
  mode: WebIntelMode | 'unknown'
  error: string
  sourceUrl?: string
}

export interface RssFeedItem {
  title: string
  link: string | null
  published: string | null
  author: string | null
  summary: string
}

export interface RssFeedSuccess {
  ok: true
  mode: 'rss_feed'
  format: 'rss' | 'atom'
  sourceUrl: string
  feedTitle: string | null
  feedLink: string | null
  count: number
  items: RssFeedItem[]
}

export interface SitemapEntry {
  loc: string
  lastmod: string | null
  changefreq: string | null
  priority: string | null
}

export interface SitemapSuccess {
  ok: true
  mode: 'sitemap'
  kind: 'urlset' | 'sitemapindex'
  sourceUrl: string
  count: number
  truncated: boolean
  entries: SitemapEntry[]
}

export interface ArxivPaper {
  id: string
  title: string
  authors: string[]
  published: string | null
  updated: string | null
  summary: string
  absUrl: string | null
  pdfUrl: string | null
}

export interface ArxivSuccess {
  ok: true
  mode: 'arxiv'
  query: string
  sourceUrl: string
  count: number
  papers: ArxivPaper[]
}

export interface WikipediaSuccess {
  ok: true
  mode: 'wikipedia'
  lang: string
  sourceUrl: string
  title: string
  description: string | null
  extract: string
  url: string | null
}

export interface OsvAffectedSummary {
  ecosystem: string | null
  name: string | null
  introduced: string | null
  fixed: string | null
}

export interface OsvVulnSuccess {
  ok: true
  mode: 'osv_vuln'
  id: string
  sourceUrl: string
  summary: string | null
  details: string | null
  aliases: string[]
  severity: string | null
  published: string | null
  modified: string | null
  affected: OsvAffectedSummary[]
  references: string[]
}

export type WebIntelResult =
  | WebIntelFailure
  | RssFeedSuccess
  | SitemapSuccess
  | ArxivSuccess
  | WikipediaSuccess
  | OsvVulnSuccess
  | GraphqlSchemaResult
  | OpenApiSpecResult
  | PackageInfoResult
  | ServiceStatusResult
  | HackerNewsResult
  | StackOverflowResult
  | WaybackResult
  | FxRateResult
  | WeatherResult
  | GithubRawResult

const INTEL_PREFIX_RE = /^(rss|feed|sitemap|arxiv|wiki|cve|osv|graphql|openapi|pkg|status|hn|so|wayback|fx|weather|gh-raw):/i
const ARXIV_ID_RE = /^(\d{4}\.\d{4,5}(v\d+)?|[a-z-]+(\.[a-z-]+)?\/\d{7}(v\d+)?)$/i
const VULN_ID_RE = /^[A-Za-z0-9_.-]{3,64}$/
const MAX_FEED_BYTES = 2 * 1024 * 1024
const MAX_SITEMAP_BYTES = 3 * 1024 * 1024
const MAX_WIKI_BYTES = 512 * 1024
const MAX_OSV_BYTES = 2 * 1024 * 1024

export function isWebIntelTarget(raw: string): boolean {
  return INTEL_PREFIX_RE.test(raw.trim())
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function unwrapCdata(raw: string): string {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
}

function cleanXmlText(raw: string, maxChars = 600): string {
  const withoutCdata = unwrapCdata(raw)
  const decoded = decodeXmlEntities(withoutCdata)
  const stripped = decoded.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return stripped.length > maxChars ? `${stripped.slice(0, maxChars)}…` : stripped
}

function firstTag(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')
  const match = re.exec(xml)
  return match ? match[1]! : null
}

function atomLink(xml: string, rel?: string): string | null {
  for (const m of xml.matchAll(/<link\b([^>]*?)\/?>/gi)) {
    const attrs = m[1] ?? ''
    const href = /\bhref=["']([^"']+)["']/i.exec(attrs)?.[1]
    if (!href) continue
    const linkRel = /\brel=["']([^"']+)["']/i.exec(attrs)?.[1]?.toLowerCase()
    if (!rel) return decodeXmlEntities(href)
    if (linkRel === rel) return decodeXmlEntities(href)
  }
  return null
}

function validateHttpUrl(raw: string): string | null {
  const trimmed = raw.trim()
  try {
    const u = new URL(trimmed)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return u.toString()
  } catch {
    return null
  }
}

async function guardedGet(
  url: string,
  accept: string,
  maxBytes: number,
  options: WebIntelOptions,
): Promise<{ status: number; body: Buffer; finalUrl: string }> {
  const run = () =>
    fetchGuarded(
      url,
      {
        method: 'GET',
        headers: {
          'user-agent': options.userAgent,
          accept,
        },
        timeoutMs: options.timeoutMs,
        maxBytes,
      },
      {
        ...(options.transport ? { transport: options.transport } : {}),
        ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
      },
    )
  const res = options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
  return { status: res.response.status, body: res.body, finalUrl: res.finalUrl }
}

function formatError(err: unknown): string {
  if (err instanceof SsrfBlockedError) return `SSRF blocked: ${err.message}`
  return err instanceof Error ? err.message : String(err)
}

async function fetchRssOrAtom(rawUrl: string, options: WebIntelOptions): Promise<WebIntelResult> {
  const url = validateHttpUrl(rawUrl)
  if (!url) return { ok: false, mode: 'rss_feed', error: 'Provide a valid http:// or https:// feed URL.' }
  try {
    const { status, body, finalUrl } = await guardedGet(
      url,
      'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
      MAX_FEED_BYTES,
      options,
    )
    if (status < 200 || status >= 300) {
      return { ok: false, mode: 'rss_feed', sourceUrl: finalUrl, error: `Feed returned HTTP ${status}.` }
    }
    const xml = body.toString('utf8')
    const isAtom = /<feed\b/i.test(xml) && !/<rss\b/i.test(xml)
    if (isAtom) {
      const feedTitleRaw = firstTag(xml.replace(/<entry\b[\s\S]*?<\/entry>/gi, ''), 'title')
      const feedHeader = xml.replace(/<entry\b[\s\S]*?<\/entry>/gi, '')
      const feedLink = atomLink(feedHeader, 'alternate') ?? atomLink(feedHeader)
      const items: RssFeedItem[] = []
      for (const m of xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
        if (items.length >= 25) break
        const block = m[1]!
        const authorBlock = firstTag(block, 'author')
        const authorName = authorBlock ? firstTag(authorBlock, 'name') : null
        const titleRaw = firstTag(block, 'title') ?? ''
        const publishedRaw = firstTag(block, 'published') ?? firstTag(block, 'updated')
        const summaryRaw = firstTag(block, 'summary') ?? firstTag(block, 'content') ?? ''
        items.push({
          title: cleanXmlText(titleRaw, 300) || '(untitled)',
          link: atomLink(block, 'alternate') ?? atomLink(block),
          published: publishedRaw ? cleanXmlText(publishedRaw, 80) : null,
          author: authorName ? cleanXmlText(authorName, 120) : null,
          summary: cleanXmlText(summaryRaw, 600),
        })
      }
      return {
        ok: true,
        mode: 'rss_feed',
        format: 'atom',
        sourceUrl: finalUrl,
        feedTitle: feedTitleRaw ? cleanXmlText(feedTitleRaw, 200) : null,
        feedLink,
        count: items.length,
        items,
      }
    }

    const channelXml = firstTag(xml, 'channel') ?? xml
    const channelHeader = channelXml.replace(/<item\b[\s\S]*?<\/item>/gi, '')
    const feedTitleRaw = firstTag(channelHeader, 'title')
    const feedLinkRaw = firstTag(channelHeader, 'link')
    const items: RssFeedItem[] = []
    for (const m of channelXml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
      if (items.length >= 25) break
      const block = m[1]!
      const titleRaw = firstTag(block, 'title') ?? ''
      const linkRaw = firstTag(block, 'link')
      const pubRaw = firstTag(block, 'pubDate') ?? firstTag(block, 'dc:date')
      const authorRaw = firstTag(block, 'author') ?? firstTag(block, 'dc:creator')
      const descRaw = firstTag(block, 'description') ?? firstTag(block, 'content:encoded') ?? ''
      items.push({
        title: cleanXmlText(titleRaw, 300) || '(untitled)',
        link: linkRaw ? cleanXmlText(linkRaw, 500) : null,
        published: pubRaw ? cleanXmlText(pubRaw, 80) : null,
        author: authorRaw ? cleanXmlText(authorRaw, 120) : null,
        summary: cleanXmlText(descRaw, 600),
      })
    }
    return {
      ok: true,
      mode: 'rss_feed',
      format: 'rss',
      sourceUrl: finalUrl,
      feedTitle: feedTitleRaw ? cleanXmlText(feedTitleRaw, 200) : null,
      feedLink: feedLinkRaw ? cleanXmlText(feedLinkRaw, 500) : null,
      count: items.length,
      items,
    }
  } catch (err) {
    return { ok: false, mode: 'rss_feed', sourceUrl: url, error: formatError(err) }
  }
}

async function fetchSitemap(rawUrl: string, options: WebIntelOptions): Promise<WebIntelResult> {
  const url = validateHttpUrl(rawUrl)
  if (!url) return { ok: false, mode: 'sitemap', error: 'Provide a valid http:// or https:// sitemap URL.' }
  try {
    const { status, body, finalUrl } = await guardedGet(
      url,
      'application/xml, text/xml;q=0.9, */*;q=0.5',
      MAX_SITEMAP_BYTES,
      options,
    )
    if (status < 200 || status >= 300) {
      return { ok: false, mode: 'sitemap', sourceUrl: finalUrl, error: `Sitemap returned HTTP ${status}.` }
    }
    const xml = body.toString('utf8')
    const isIndex = /<sitemapindex\b/i.test(xml)
    const tag = isIndex ? 'sitemap' : 'url'
    const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi')
    const entries: SitemapEntry[] = []
    let truncated = false
    for (const m of xml.matchAll(re)) {
      if (entries.length >= 100) {
        truncated = true
        break
      }
      const block = m[1]!
      const locRaw = firstTag(block, 'loc')
      if (!locRaw) continue
      entries.push({
        loc: cleanXmlText(locRaw, 1000),
        lastmod: firstTag(block, 'lastmod') ? cleanXmlText(firstTag(block, 'lastmod')!, 80) : null,
        changefreq: firstTag(block, 'changefreq') ? cleanXmlText(firstTag(block, 'changefreq')!, 40) : null,
        priority: firstTag(block, 'priority') ? cleanXmlText(firstTag(block, 'priority')!, 20) : null,
      })
    }
    return {
      ok: true,
      mode: 'sitemap',
      kind: isIndex ? 'sitemapindex' : 'urlset',
      sourceUrl: finalUrl,
      count: entries.length,
      truncated,
      entries,
    }
  } catch (err) {
    return { ok: false, mode: 'sitemap', sourceUrl: url, error: formatError(err) }
  }
}

async function fetchArxiv(rawQuery: string, options: WebIntelOptions): Promise<WebIntelResult> {
  const query = rawQuery.trim()
  if (!query) return { ok: false, mode: 'arxiv', error: 'Provide an arXiv ID (e.g. 2401.12345) or search query.' }
  const isId = ARXIV_ID_RE.test(query)
  const url = isId
    ? `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(query)}`
    : `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=8`
  try {
    const { status, body, finalUrl } = await guardedGet(url, 'application/atom+xml, application/xml, text/xml', MAX_FEED_BYTES, options)
    if (status < 200 || status >= 300) {
      return { ok: false, mode: 'arxiv', sourceUrl: finalUrl, error: `arXiv API returned HTTP ${status}.` }
    }
    const xml = body.toString('utf8')
    const papers: ArxivPaper[] = []
    for (const m of xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
      const block = m[1]!
      const rawId = firstTag(block, 'id') ?? ''
      const absUrl = rawId ? cleanXmlText(rawId, 300) : null
      const authors: string[] = []
      for (const am of block.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author>/gi)) {
        const name = firstTag(am[1]!, 'name')
        if (name) authors.push(cleanXmlText(name, 120))
      }
      let pdfUrl: string | null = null
      for (const lm of block.matchAll(/<link\b([^>]*?)\/?>/gi)) {
        const attrs = lm[1] ?? ''
        const title = /\btitle=["']([^"']+)["']/i.exec(attrs)?.[1]?.toLowerCase()
        const href = /\bhref=["']([^"']+)["']/i.exec(attrs)?.[1]
        if (title === 'pdf' && href) {
          pdfUrl = decodeXmlEntities(href)
          break
        }
      }
      papers.push({
        id: absUrl ? absUrl.replace(/^https?:\/\/arxiv\.org\/abs\//i, '') : '',
        title: cleanXmlText(firstTag(block, 'title') ?? '', 400),
        authors: authors.slice(0, 12),
        published: firstTag(block, 'published') ? cleanXmlText(firstTag(block, 'published')!, 80) : null,
        updated: firstTag(block, 'updated') ? cleanXmlText(firstTag(block, 'updated')!, 80) : null,
        summary: cleanXmlText(firstTag(block, 'summary') ?? '', 1200),
        absUrl,
        pdfUrl,
      })
    }
    return { ok: true, mode: 'arxiv', query, sourceUrl: finalUrl, count: papers.length, papers }
  } catch (err) {
    return { ok: false, mode: 'arxiv', sourceUrl: url, error: formatError(err) }
  }
}

async function fetchWikipedia(rawSpec: string, options: WebIntelOptions): Promise<WebIntelResult> {
  const spec = rawSpec.trim()
  if (!spec) return { ok: false, mode: 'wikipedia', error: 'Provide a Wikipedia title (e.g. TypeScript or pl/Warszawa).' }
  let lang = 'en'
  let titleInput = spec
  const langMatch = /^([a-z]{2,3})\/(.+)$/i.exec(spec)
  if (langMatch) {
    lang = langMatch[1]!.toLowerCase()
    titleInput = langMatch[2]!.trim()
  }
  if (!/^[a-z]{2,3}$/.test(lang) || !titleInput) {
    return { ok: false, mode: 'wikipedia', error: 'Invalid Wikipedia language or article title.' }
  }
  const normalizedTitle = titleInput.replace(/\s+/g, '_')
  const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(normalizedTitle)}`
  try {
    const { status, body, finalUrl } = await guardedGet(url, 'application/json', MAX_WIKI_BYTES, options)
    if (status < 200 || status >= 300) {
      return { ok: false, mode: 'wikipedia', sourceUrl: finalUrl, error: `Wikipedia API returned HTTP ${status}.` }
    }
    const parsed = JSON.parse(body.toString('utf8')) as {
      title?: string
      description?: string
      extract?: string
      content_urls?: { desktop?: { page?: string } }
    }
    return {
      ok: true,
      mode: 'wikipedia',
      lang,
      sourceUrl: finalUrl,
      title: parsed.title ?? titleInput,
      description: parsed.description ?? null,
      extract: (parsed.extract ?? '').slice(0, 4000),
      url: parsed.content_urls?.desktop?.page ?? null,
    }
  } catch (err) {
    return { ok: false, mode: 'wikipedia', sourceUrl: url, error: formatError(err) }
  }
}

async function fetchOsvVuln(rawId: string, options: WebIntelOptions): Promise<WebIntelResult> {
  const id = rawId.trim()
  if (!VULN_ID_RE.test(id)) {
    return { ok: false, mode: 'osv_vuln', error: 'Invalid CVE/OSV identifier (expected alphanumeric, _, ., -).' }
  }
  const url = `https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`
  try {
    const { status, body, finalUrl } = await guardedGet(url, 'application/json', MAX_OSV_BYTES, options)
    if (status < 200 || status >= 300) {
      return { ok: false, mode: 'osv_vuln', sourceUrl: finalUrl, error: `OSV API returned HTTP ${status} for "${id}".` }
    }
    const parsed = JSON.parse(body.toString('utf8')) as {
      id?: string
      summary?: string
      details?: string
      aliases?: string[]
      published?: string
      modified?: string
      severity?: Array<{ type?: string; score?: string }>
      database_specific?: { severity?: string }
      affected?: Array<{
        package?: { ecosystem?: string; name?: string }
        ranges?: Array<{ events?: Array<{ introduced?: string; fixed?: string }> }>
      }>
      references?: Array<{ url?: string }>
    }
    const affected: OsvAffectedSummary[] = []
    for (const entry of parsed.affected ?? []) {
      if (affected.length >= 20) break
      let introduced: string | null = null
      let fixed: string | null = null
      for (const range of entry.ranges ?? []) {
        for (const ev of range.events ?? []) {
          if (ev.introduced && !introduced) introduced = ev.introduced
          if (ev.fixed && !fixed) fixed = ev.fixed
        }
      }
      affected.push({
        ecosystem: entry.package?.ecosystem ?? null,
        name: entry.package?.name ?? null,
        introduced,
        fixed,
      })
    }
    const severity =
      parsed.database_specific?.severity ??
      parsed.severity?.[0]?.score ??
      null
    const references = (parsed.references ?? [])
      .map((r) => (typeof r.url === 'string' ? r.url : null))
      .filter((u): u is string => u !== null)
      .slice(0, 15)
    return {
      ok: true,
      mode: 'osv_vuln',
      id: parsed.id ?? id,
      sourceUrl: finalUrl,
      summary: parsed.summary ?? null,
      details: parsed.details ? parsed.details.slice(0, 4000) : null,
      aliases: Array.isArray(parsed.aliases) ? parsed.aliases.slice(0, 20) : [],
      severity,
      published: parsed.published ?? null,
      modified: parsed.modified ?? null,
      affected,
      references,
    }
  } catch (err) {
    return { ok: false, mode: 'osv_vuln', sourceUrl: url, error: formatError(err) }
  }
}

export async function fetchWebIntel(target: string, options: WebIntelOptions): Promise<WebIntelResult> {
  const raw = target.trim()
  const match = INTEL_PREFIX_RE.exec(raw)
  if (!match) {
    return {
      ok: false,
      mode: 'unknown',
      error: 'Unsupported web intel target. Use rss:, feed:, sitemap:, arxiv:, wiki:, cve:, osv:, graphql:, openapi:, pkg:, status:, hn:, so:, wayback:, fx:, weather: or gh-raw:.',
    }
  }
  const scheme = match[1]!.toLowerCase()
  const rest = raw.slice(match[0].length)
  if (scheme === 'rss' || scheme === 'feed') return fetchRssOrAtom(rest, options)
  if (scheme === 'sitemap') return fetchSitemap(rest, options)
  if (scheme === 'arxiv') return fetchArxiv(rest, options)
  if (scheme === 'wiki') return fetchWikipedia(rest, options)
  if (scheme === 'graphql') return inspectGraphqlSchema(rest, options)
  if (scheme === 'openapi') return inspectOpenApiSpec(rest, options)
  if (scheme === 'pkg') return lookupPackageRegistry(rest, options)
  if (scheme === 'status') return checkServiceStatus(rest, options)
  if (scheme === 'hn') return fetchHackerNews(rest, options)
  if (scheme === 'so') return fetchStackOverflow(rest, options)
  if (scheme === 'wayback') return fetchWaybackSnapshot(rest, options)
  if (scheme === 'fx') return fetchFxRate(rest, options)
  if (scheme === 'weather') return fetchWeather(rest, options)
  if (scheme === 'gh-raw') return fetchGithubRawFile(rest, options)
  return fetchOsvVuln(rest, options)
}
