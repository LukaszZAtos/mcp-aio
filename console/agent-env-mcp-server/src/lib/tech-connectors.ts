/**
 * Read-only web tech & archive connectors (`web_fetch` `hn:`, `so:`, `wayback:`
 * schemes and `GET /api/web/intel`).
 *
 * All outbound requests go through `fetchGuarded` (SSRF pinned, size capped,
 * timeout bounded). Automatically decompresses gzip bodies (e.g. Stack Exchange
 * API) with `node:zlib`'s `gunzipSync` and a bounded output cap.
 */
import { gunzipSync } from 'node:zlib'

import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export interface TechConnectorOptions {
  timeoutMs: number
  userAgent: string
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

export interface HnStorySummary {
  id: string
  title: string
  url: string | null
  author: string | null
  points: number | null
  numComments: number | null
  createdAt: string | null
}

export interface HnItemDetail {
  id: string
  title: string | null
  url: string | null
  author: string | null
  points: number | null
  text: string | null
  createdAt: string | null
  comments: Array<{ author: string | null; text: string; createdAt: string | null }>
}

export type HackerNewsResult =
  | {
    ok: true
    mode: 'hacker_news'
    kind: string
    sourceUrl: string
    count: number
    items?: HnStorySummary[]
    item?: HnItemDetail
  }
  | { ok: false; mode: 'hacker_news'; sourceUrl?: string; error: string }

export interface StackOverflowQuestion {
  id: number
  title: string
  link: string
  score: number
  answerCount: number
  isAnswered: boolean
  tags: string[]
  creationDate: string | null
}

export type StackOverflowResult =
  | {
    ok: true
    mode: 'stackoverflow'
    query: string
    sourceUrl: string
    count: number
    questions: StackOverflowQuestion[]
  }
  | { ok: false; mode: 'stackoverflow'; sourceUrl?: string; error: string }

export type WaybackResult =
  | {
    ok: true
    mode: 'wayback'
    targetUrl: string
    sourceUrl: string
    available: boolean
    snapshotUrl: string | null
    timestamp: string | null
    status: string | null
  }
  | { ok: false; mode: 'wayback'; sourceUrl?: string; error: string }

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_GUNZIP_BYTES = 4 * 1024 * 1024

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function stripHtml(text: string, maxChars = 600): string {
  const clean = decodeEntities(text.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
  return clean.length > maxChars ? `${clean.slice(0, maxChars)}…` : clean
}

function decodeBody(buf: Buffer): string {
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    return gunzipSync(buf, { maxOutputLength: MAX_GUNZIP_BYTES }).toString('utf8')
  }
  return buf.toString('utf8')
}

async function guardedJsonGet(url: string, options: TechConnectorOptions) {
  const timeoutMs = Math.min(Math.max(options.timeoutMs, 500), 8_000)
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
        maxBytes: MAX_RESPONSE_BYTES,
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

export async function fetchHackerNews(
  rawSpec: string,
  options: TechConnectorOptions,
): Promise<HackerNewsResult> {
  const spec = rawSpec.trim() || 'top'
  const lower = spec.toLowerCase()

  const itemMatch = /^item\/(\d+)$/i.exec(spec)
  if (itemMatch) {
    const id = itemMatch[1]!
    const url = `https://hn.algolia.com/api/v1/items/${id}`
    try {
      const res = await guardedJsonGet(url, options)
      if (res.response.status < 200 || res.response.status >= 300) {
        return { ok: false, mode: 'hacker_news', sourceUrl: res.finalUrl, error: `HN API returned HTTP ${res.response.status}.` }
      }
      const data = JSON.parse(decodeBody(res.body)) as {
        id?: number
        title?: string | null
        url?: string | null
        author?: string | null
        points?: number | null
        text?: string | null
        created_at?: string | null
        children?: Array<{ author?: string | null; text?: string | null; created_at?: string | null }>
      }
      const comments = (data.children ?? [])
        .filter((c) => typeof c.text === 'string' && c.text.trim().length > 0)
        .slice(0, 15)
        .map((c) => ({
          author: c.author ?? null,
          text: stripHtml(c.text!, 500),
          createdAt: c.created_at ?? null,
        }))
      return {
        ok: true,
        mode: 'hacker_news',
        kind: 'item',
        sourceUrl: res.finalUrl,
        count: 1,
        item: {
          id: String(data.id ?? id),
          title: data.title ?? null,
          url: data.url ?? null,
          author: data.author ?? null,
          points: typeof data.points === 'number' ? data.points : null,
          text: data.text ? stripHtml(data.text, 1500) : null,
          createdAt: data.created_at ?? null,
          comments,
        },
      }
    } catch (err) {
      return { ok: false, mode: 'hacker_news', sourceUrl: url, error: formatError(err) }
    }
  }

  let kind = 'search'
  let url: string
  if (lower === 'top' || lower === 'front') {
    kind = 'top'
    url = 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=15'
  } else if (lower === 'new') {
    kind = 'new'
    url = 'https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=15'
  } else if (lower === 'ask') {
    kind = 'ask'
    url = 'https://hn.algolia.com/api/v1/search?tags=ask_hn&hitsPerPage=15'
  } else if (lower === 'show') {
    kind = 'show'
    url = 'https://hn.algolia.com/api/v1/search?tags=show_hn&hitsPerPage=15'
  } else {
    const query = /^search\/(.+)$/i.exec(spec)?.[1]?.trim() ?? spec
    url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&hitsPerPage=10`
  }

  try {
    const res = await guardedJsonGet(url, options)
    if (res.response.status < 200 || res.response.status >= 300) {
      return { ok: false, mode: 'hacker_news', sourceUrl: res.finalUrl, error: `HN API returned HTTP ${res.response.status}.` }
    }
    const data = JSON.parse(decodeBody(res.body)) as {
      hits?: Array<{
        objectID?: string
        title?: string
        url?: string | null
        author?: string | null
        points?: number | null
        num_comments?: number | null
        created_at?: string | null
      }>
    }
    const items: HnStorySummary[] = (data.hits ?? []).slice(0, 15).map((hit) => ({
      id: hit.objectID ?? '',
      title: hit.title ?? '(untitled)',
      url: hit.url ?? null,
      author: hit.author ?? null,
      points: typeof hit.points === 'number' ? hit.points : null,
      numComments: typeof hit.num_comments === 'number' ? hit.num_comments : null,
      createdAt: hit.created_at ?? null,
    }))
    return { ok: true, mode: 'hacker_news', kind, sourceUrl: res.finalUrl, count: items.length, items }
  } catch (err) {
    return { ok: false, mode: 'hacker_news', sourceUrl: url, error: formatError(err) }
  }
}

export async function fetchStackOverflow(
  rawQuery: string,
  options: TechConnectorOptions,
): Promise<StackOverflowResult> {
  const query = rawQuery.trim()
  if (!query) {
    return { ok: false, mode: 'stackoverflow', error: 'Provide a search query after so:.' }
  }
  const url = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(query)}&site=stackoverflow&pagesize=8`
  try {
    const res = await guardedJsonGet(url, options)
    if (res.response.status < 200 || res.response.status >= 300) {
      return { ok: false, mode: 'stackoverflow', sourceUrl: res.finalUrl, error: `Stack Exchange API returned HTTP ${res.response.status}.` }
    }
    const data = JSON.parse(decodeBody(res.body)) as {
      items?: Array<{
        question_id?: number
        title?: string
        link?: string
        score?: number
        answer_count?: number
        is_answered?: boolean
        tags?: string[]
        creation_date?: number
      }>
    }
    const questions: StackOverflowQuestion[] = (data.items ?? []).slice(0, 8).map((item) => ({
      id: typeof item.question_id === 'number' ? item.question_id : 0,
      title: typeof item.title === 'string' ? decodeEntities(item.title) : '(untitled)',
      link: typeof item.link === 'string' ? item.link : '',
      score: typeof item.score === 'number' ? item.score : 0,
      answerCount: typeof item.answer_count === 'number' ? item.answer_count : 0,
      isAnswered: Boolean(item.is_answered),
      tags: Array.isArray(item.tags) ? item.tags.slice(0, 6) : [],
      creationDate: typeof item.creation_date === 'number' ? new Date(item.creation_date * 1000).toISOString() : null,
    }))
    return { ok: true, mode: 'stackoverflow', query, sourceUrl: res.finalUrl, count: questions.length, questions }
  } catch (err) {
    return { ok: false, mode: 'stackoverflow', sourceUrl: url, error: formatError(err) }
  }
}

export async function fetchWaybackSnapshot(
  rawUrl: string,
  options: TechConnectorOptions,
): Promise<WaybackResult> {
  const target = rawUrl.trim()
  let parsed: URL
  try {
    parsed = new URL(target)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, mode: 'wayback', error: 'Provide an http:// or https:// URL for wayback:.' }
    }
  } catch {
    return { ok: false, mode: 'wayback', error: 'Provide a valid http:// or https:// URL for wayback:.' }
  }
  const url = `https://archive.org/wayback/available?url=${encodeURIComponent(parsed.toString())}`
  try {
    const res = await guardedJsonGet(url, options)
    if (res.response.status < 200 || res.response.status >= 300) {
      return { ok: false, mode: 'wayback', sourceUrl: res.finalUrl, error: `Wayback API returned HTTP ${res.response.status}.` }
    }
    const data = JSON.parse(decodeBody(res.body)) as {
      archived_snapshots?: {
        closest?: { available?: boolean; url?: string; timestamp?: string; status?: string }
      }
    }
    const closest = data.archived_snapshots?.closest
    return {
      ok: true,
      mode: 'wayback',
      targetUrl: parsed.toString(),
      sourceUrl: res.finalUrl,
      available: Boolean(closest?.available && closest?.url),
      snapshotUrl: closest?.url ?? null,
      timestamp: closest?.timestamp ?? null,
      status: closest?.status ?? null,
    }
  } catch (err) {
    return { ok: false, mode: 'wayback', sourceUrl: url, error: formatError(err) }
  }
}
