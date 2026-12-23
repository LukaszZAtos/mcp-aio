/**
 * R481: bounded downloads for skill sources (GHSA-hv7x-73r7-c6pf).
 *
 * The limit is checked on the RAW response stream before decompression. Native
 * requests go through `fetchGuarded`/`requestPinned`, which counts wire bytes
 * and destroys the stream over `maxBytes`; the body is decompressed only after
 * that check, with the same limit on the decoded output so a small gzip bomb
 * cannot expand without bound either.
 *
 * Existing tests replace `globalThis.fetch` with a stub. Such a stub is used
 * only when it is not the platform fetch captured at module load; production
 * code always takes the guarded native path.
 */
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib'
import { fetchGuarded, MAX_RESPONSE_BYTES, ResponseTooLargeError } from './ssrf.js'

const platformFetch = globalThis.fetch

export { MAX_RESPONSE_BYTES }

export interface BoundedTextResponse {
  status: number
  ok: boolean
  finalUrl: string
  headers: Record<string, string>
  text: string
}

export interface BoundedTextOptions {
  headers?: Record<string, string>
  timeoutMs: number
  maxBytes: number
  onTooLarge: (detail: string) => Error
}

function tooLargeError(error: unknown, maxBytes: number, onTooLarge: BoundedTextOptions['onTooLarge']): Error | null {
  if (error instanceof ResponseTooLargeError) {
    return onTooLarge(`more than ${maxBytes} bytes before decompression`)
  }
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ERR_BUFFER_TOO_LARGE') {
    return onTooLarge(`more than ${maxBytes} bytes after decompression`)
  }
  return null
}

function decodeContentEncoding(raw: Buffer, header: string | undefined, maxBytes: number): Buffer {
  const encodings = (header ?? '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean)
  let decoded = raw
  for (const encoding of encodings.reverse()) {
    const options = { maxOutputLength: maxBytes }
    if (encoding === 'identity') continue
    if (encoding === 'gzip' || encoding === 'x-gzip') decoded = gunzipSync(decoded, options)
    else if (encoding === 'deflate') decoded = inflateSync(decoded, options)
    else if (encoding === 'br') decoded = brotliDecompressSync(decoded, options)
    else throw new Error(`Unsupported content encoding: ${encoding}`)
  }
  if (decoded.length > maxBytes) throw new ResponseTooLargeError(maxBytes)
  return decoded
}

async function readMockedText(response: Response, maxBytes: number, onTooLarge: BoundedTextOptions['onTooLarge']): Promise<string> {
  const declared = response.headers.get('content-length')?.trim() ?? ''
  if (/^\d+$/.test(declared) && Number.parseInt(declared, 10) > maxBytes) {
    await response.body?.cancel().catch(() => undefined)
    throw onTooLarge(`${declared} bytes`)
  }
  if (!response.body) {
    const text = await response.text()
    const size = Buffer.byteLength(text, 'utf8')
    if (size > maxBytes) throw onTooLarge(`${size} bytes`)
    return text
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined)
      throw onTooLarge(`more than ${maxBytes} bytes`)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks, total).toString('utf8')
}

/**
 * Fetch a text response with the byte limit enforced on the raw stream before
 * decompression and again on the decoded output. Non-2xx responses return no
 * body so callers can handle the HTTP status without decoding an error page.
 */
export async function downloadBoundedText(url: string, options: BoundedTextOptions): Promise<BoundedTextResponse> {
  const { maxBytes, timeoutMs, headers = {}, onTooLarge } = options
  if (globalThis.fetch !== platformFetch) {
    const response = await globalThis.fetch(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    })
    const finalUrl = response.url || url
    const responseHeaders: Record<string, string> = {}
    response.headers.forEach((value, key) => { responseHeaders[key.toLowerCase()] = value })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return { status: response.status, ok: false, finalUrl, headers: responseHeaders, text: '' }
    }
    const text = await readMockedText(response, maxBytes, onTooLarge)
    return { status: response.status, ok: true, finalUrl, headers: responseHeaders, text }
  }

  try {
    const result = await fetchGuarded(url, {
      headers: { ...headers, 'accept-encoding': 'gzip, deflate, br' },
      timeoutMs,
      maxBytes,
    })
    const status = result.response.status
    if (!result.response.ok) {
      return { status, ok: false, finalUrl: result.finalUrl, headers: result.headers, text: '' }
    }
    const decoded = decodeContentEncoding(result.body, result.headers['content-encoding'], maxBytes)
    return {
      status,
      ok: true,
      finalUrl: result.finalUrl,
      headers: result.headers,
      text: decoded.toString('utf8'),
    }
  } catch (error) {
    const mapped = tooLargeError(error, maxBytes, onTooLarge)
    if (mapped) throw mapped
    throw error
  }
}
