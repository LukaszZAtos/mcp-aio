/**
 * Reading a page without a browser. The HTML is reduced to readable text plus
 * its links, which is what an agent needs to follow a document; anything that
 * needs JavaScript, a login or clicks belongs to browser_open instead.
 */

import { OperationCancelled, requestCancelled, requestSignal } from './request.js'

export interface PageLink {
  text: string
  href: string
}

export interface FetchedPage {
  url: string
  finalUrl: string
  status: number
  ok: boolean
  contentType: string
  title: string
  text: string
  links: PageLink[]
  bytes: number
  truncated: boolean
  totalBytes?: number
  ms: number
}

export interface FetchPageOptions {
  maxBytes: number
  timeoutMs: number
  /** How many links to return; 0 skips link extraction. */
  maxLinks?: number
  userAgent?: string
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  copy: '©',
  reg: '®',
  trade: '™',
  middot: '·',
  times: '×',
  deg: '°',
  eur: '€',
  pound: '£',
  laquo: '«',
  raquo: '»',
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]{1,10});/g, (whole, body: string) => {
    if (body.startsWith('#')) {
      const hex = body[1]?.toLowerCase() === 'x'
      const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10)
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole
      try {
        return String.fromCodePoint(code)
      } catch {
        return whole
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole
  })
}

const DROP_BLOCKS = /<(script|style|noscript|svg|template|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi
const BLOCK_TAGS =
  /<\/?(?:p|div|section|article|header|footer|main|nav|aside|h[1-6]|ul|ol|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|blockquote|pre|br|hr|form|figure|figcaption|details|summary|address|fieldset|legend|option|select|textarea)[^>]*>/gi

/** HTML to text, keeping the shape a reader needs: headings, list items, rows. */
export function htmlToText(html: string): string {
  let out = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(DROP_BLOCKS, ' ')
    .replace(/<a\b[^>]*?href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_whole, href: string, label: string) => {
      const text = decodeEntities(label.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
      if (!text) return ' '
      const clean = href.trim()
      return clean && /^https?:\/\//i.test(clean) && clean !== text ? `${text} (${clean}) ` : `${text} `
    })
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<h([1-6])\b[^>]*>/gi, (_whole, level: string) => `\n${'#'.repeat(Number(level))} `)
    .replace(/<\/(h[1-6])>/gi, '\n')
    .replace(/<t[dh]\b[^>]*>/gi, ' | ')
    .replace(/<tr\b[^>]*>/gi, '\n')
    .replace(BLOCK_TAGS, '\n')
    .replace(/<[^>]+>/g, '')
  out = decodeEntities(out)
  out = out
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\s+|\s+$/g, '')
  return out
}

export function extractTitle(html: string): string {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html) ?? /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)
  if (!match?.[1]) return ''
  return decodeEntities(match[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 300)
}

/** Absolute links in document order, de-duplicated, with their label. */
export function extractLinks(html: string, base: string, limit = 40): PageLink[] {
  const seen = new Set<string>()
  const links: PageLink[] = []
  const re = /<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(html)) !== null) {
    const href = decodeEntities(match[1] ?? '').trim()
    if (!href || href.startsWith('#') || /^(javascript|mailto|tel|data):/i.test(href)) continue
    let absolute: string
    try {
      absolute = new URL(href, base).toString()
    } catch {
      continue
    }
    if (!/^https?:\/\//i.test(absolute) || seen.has(absolute)) continue
    seen.add(absolute)
    const text = decodeEntities((match[2] ?? '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 160)
    links.push({ text: text || absolute, href: absolute })
    if (links.length >= limit) break
  }
  return links
}

function looksBinary(contentType: string): boolean {
  return /^(image|audio|video|font)\//i.test(contentType) || /application\/(pdf|zip|octet-stream|gzip)/i.test(contentType)
}

export interface RawResponse {
  url: string
  finalUrl: string
  status: number
  ok: boolean
  contentType: string
  buffer: Buffer
  truncated: boolean
  totalBytes?: number
  ms: number
  headers: Headers
}

export interface SendRequestOptions {
  method?: string
  headers?: Record<string, string>
  body?: string
  maxBytes: number
  timeoutMs: number
  accept?: string
  userAgent?: string
}

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const

/** Reads at most `maxBytes` of the body, so a huge page cannot flood the context. */
function trimUtf8Tail(buffer: Buffer): Buffer {
  if (buffer.length === 0) return buffer
  let cursor = buffer.length - 1
  while (cursor >= 0 && buffer.length - cursor <= 4 && (buffer[cursor]! & 0xc0) === 0x80) cursor -= 1
  if (cursor < 0) return buffer
  const lead = buffer[cursor]!
  const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1
  return buffer.length - cursor < need ? buffer.subarray(0, cursor) : buffer
}

async function readBody(
  response: Response,
  maxBytes: number,
): Promise<{ buffer: Buffer; truncated: boolean; totalBytes?: number }> {
  const declared = Number(response.headers.get('content-length') ?? '')
  const declaredTotal = Number.isFinite(declared) && declared > 0 ? declared : undefined
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer())
    const truncated = buffer.length > maxBytes
    return {
      buffer: truncated ? trimUtf8Tail(buffer.subarray(0, maxBytes)) : buffer,
      truncated,
      ...(declaredTotal !== undefined ? { totalBytes: declaredTotal } : {}),
    }
  }
  const chunks: Buffer[] = []
  let total = 0
  let truncated = false
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    const chunk = Buffer.from(value)
    if (total + chunk.length > maxBytes) {
      chunks.push(chunk.subarray(0, maxBytes - total))
      total = maxBytes
      truncated = true
      await reader.cancel().catch(() => undefined)
      break
    }
    chunks.push(chunk)
    total += chunk.length
  }
  const raw = Buffer.concat(chunks)
  return {
    buffer: truncated ? trimUtf8Tail(raw) : raw,
    truncated,
    ...(declaredTotal !== undefined ? { totalBytes: declaredTotal } : {}),
  }
}

/**
 * GET a page and return what a reader would see. Only http(s); redirects are
 * followed, the body is capped, and a slow host gives up instead of hanging.
 */
export async function fetchPage(rawUrl: string, options: FetchPageOptions): Promise<FetchedPage> {
  const url = rawUrl.trim()
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`"${rawUrl}" is not a URL. Pass an absolute http:// or https:// address.`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Only http:// and https:// can be fetched; "${parsed.protocol}" is not supported. Use fs_read for local files.`)
  }

  const response = await sendRequest(parsed.toString(), {
    maxBytes: options.maxBytes,
    timeoutMs: options.timeoutMs,
    ...(options.userAgent ? { userAgent: options.userAgent } : {}),
  })
  const contentType = response.contentType
  if (looksBinary(contentType)) {
    throw new Error(`That URL is ${contentType}, not text. Use browser_screenshot for an image, or sandbox_exec with curl to download it.`)
  }

  const buffer = response.buffer
  const truncated = response.truncated
  const raw = buffer.toString('utf8')
  const isHtml = contentType === 'text/html' || contentType === 'application/xhtml+xml' || (!contentType && /<html|<body/i.test(raw.slice(0, 500)))
  const isJson = contentType === 'application/json' || contentType.endsWith('+json')

  let title = ''
  let text: string
  let links: PageLink[] = []
  if (isHtml) {
    title = extractTitle(raw)
    text = htmlToText(raw)
    links = options.maxLinks ? extractLinks(raw, response.url || parsed.toString(), options.maxLinks) : []
  } else if (isJson) {
    try {
      text = JSON.stringify(JSON.parse(raw), null, 2)
    } catch {
      text = raw
    }
  } else {
    text = raw
  }

  return {
    url: parsed.toString(),
    finalUrl: response.finalUrl,
    status: response.status,
    ok: response.ok,
    contentType: contentType || 'unknown',
    title,
    text,
    links,
    bytes: buffer.length,
    truncated,
    ...(response.totalBytes !== undefined ? { totalBytes: response.totalBytes } : {}),
    ms: response.ms,
  }
}

/**
 * One HTTP request of any method, with the same caps and error messages as
 * fetchPage. Bodies stay bytes here: the caller decides how to read them.
 */
export async function sendRequest(rawUrl: string, options: SendRequestOptions): Promise<RawResponse> {
  const url = rawUrl.trim()
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`"${rawUrl}" is not a URL. Pass an absolute http:// or https:// address.`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Only http:// and https:// can be requested; "${parsed.protocol}" is not supported.`)
  }
  const method = (options.method ?? 'GET').toUpperCase()
  if (!(HTTP_METHODS as readonly string[]).includes(method)) {
    throw new Error(`Unsupported method "${method}"; use one of ${HTTP_METHODS.join(', ')}.`)
  }

  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs)
  const cancelSignal = requestSignal()
  const onCancel = () => controller.abort()
  if (cancelSignal) {
    if (cancelSignal.aborted) controller.abort()
    else cancelSignal.addEventListener('abort', onCancel, { once: true })
  }
  let response: Response
  try {
    response = await fetch(parsed.toString(), {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': options.userAgent ?? 'agent-env (MCP server; +https://github.com/agent-env)',
        accept: options.accept ?? 'text/html,application/json,text/plain;q=0.9,*/*;q=0.5',
        ...(options.headers ?? {}),
      },
      ...(options.body !== undefined && method !== 'GET' && method !== 'HEAD' ? { body: options.body } : {}),
    })
  } catch (error) {
    if (requestCancelled()) throw new OperationCancelled('The request was cancelled; the connection was closed and nothing is left running.')
    if (controller.signal.aborted) throw new Error(`No answer within ${options.timeoutMs} ms; raise timeout_ms or check the host.`)
    const cause = (error as { cause?: { code?: string; message?: string } }).cause
    throw new Error(`Could not reach ${parsed.host}: ${cause?.code ?? cause?.message ?? (error as Error).message}`)
  } finally {
    clearTimeout(timer)
    cancelSignal?.removeEventListener('abort', onCancel)
  }

  const contentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  const { buffer, truncated, totalBytes } = await readBody(response, options.maxBytes)
  return {
    url: parsed.toString(),
    finalUrl: response.url || parsed.toString(),
    status: response.status,
    ok: response.ok,
    contentType,
    buffer,
    truncated,
    ...(totalBytes !== undefined ? { totalBytes } : {}),
    ms: Date.now() - started,
    headers: response.headers,
  }
}
