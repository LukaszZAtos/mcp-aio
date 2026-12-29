// R571: request door middleware moved out of server-core.ts (bounded parsing,
// header/body guards, gzip static assets and startup diagnostics).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseQueryString } from 'node:querystring'
import { createBrotliDecompress, createGunzip, createInflate, gzipSync, type BrotliDecompress, type Gunzip, type Inflate } from 'node:zlib'
import type { NextFunction, Request, Response } from 'express'
import { DEFAULT_REQUEST_LIMITS, bodyLimitForPath, formatByteLimit, type RequestLimits } from '../../agent-env-mcp-server/src/lib/request-limits.js'

export const SUPPORTED_REQUEST_ENCODINGS = ['gzip', 'deflate', 'br'] as const
export const REQUEST_BODY_JSON_LIMIT_BYTES = DEFAULT_REQUEST_LIMITS.maxBodyBytes
export const REQUEST_BODY_FORM_LIMIT_BYTES = DEFAULT_REQUEST_LIMITS.maxFormBytes

interface RequestBodyError {
  status: number
  error: string
  code: string
  hint: string
  limitBytes?: number
  limitCount?: number
  declaredBytes?: number
  timeoutMs?: number
}

type RequestBodyReadResult = { ok: true; text: string } | { ok: false; error: RequestBodyError }
type RawBodyReadResult = { ok: true } | { ok: false; error: RequestBodyError }
type RequestBodyDecoder = BrotliDecompress | Gunzip | Inflate
type LimitedRequest = Request & { _body?: boolean; _limitRejected?: boolean }

function requestHasBody(req: Request): boolean {
  if (req.headers['transfer-encoding'] !== undefined) return true
  const contentLength = req.headers['content-length']
  if (contentLength === undefined) return false
  const raw = Array.isArray(contentLength) ? contentLength[0] : contentLength
  const parsed = Number.parseInt(String(raw).trim(), 10)
  return Number.isFinite(parsed) && parsed > 0
}

function requestPath(req: Request): string {
  if (typeof req.path === 'string' && req.path) return req.path
  const raw = typeof req.originalUrl === 'string' ? req.originalUrl : req.url
  return String(raw ?? '/').split('?', 1)[0] || '/'
}

function headerContentType(req: Request): string {
  const raw = req.headers['content-type']
  return Array.isArray(raw) ? raw.join(',') : (raw ?? '')
}

/**
 * Send one short JSON error and stop reading the body. Connection: close makes
 * Node close the socket after the response flush, so a refused sender cannot
 * keep a worker busy streaming the rest of a huge body.
 */
function sendRequestBodyError(req: Request, res: Response, error: RequestBodyError): void {
  const request = req as LimitedRequest
  request._limitRejected = true
  if (res.headersSent || res.writableEnded || res.destroyed) return
  res.setHeader('Connection', 'close')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.status(error.status).send(
    JSON.stringify({
      error: error.error,
      code: error.code,
      hint: error.hint,
      ...(error.limitBytes !== undefined ? { limitBytes: error.limitBytes } : {}),
      ...(error.limitCount !== undefined ? { limitCount: error.limitCount } : {}),
      ...(error.declaredBytes !== undefined ? { declaredBytes: error.declaredBytes } : {}),
      ...(error.timeoutMs !== undefined ? { timeoutMs: error.timeoutMs } : {}),
    }),
  )
  req.pause()
}

function unsupportedContentEncodingError(encoding: string): RequestBodyError {
  return {
    status: 415,
    error: `Unsupported Content-Encoding "${encoding}". Supported encodings: gzip, deflate, br.`,
    code: 'UNSUPPORTED_CONTENT_ENCODING',
    hint: 'Send the request body with Content-Encoding: gzip, deflate or br, or omit the Content-Encoding header.',
  }
}

function invalidCompressedBodyError(encoding: string): RequestBodyError {
  return {
    status: 400,
    error: `Invalid compressed request body for Content-Encoding: ${encoding}.`,
    code: 'INVALID_CONTENT_ENCODING',
    hint: 'Send a valid gzip, deflate or br stream, or omit the Content-Encoding header.',
  }
}

function tooLargeBodyError(limitBytes: number): RequestBodyError {
  const label = formatByteLimit(limitBytes)
  return {
    status: 413,
    error: `Ciało żądania jest za duże (limit ${label}).`,
    code: 'REQUEST_BODY_TOO_LARGE',
    hint: `Send a request body of at most ${label} after decompression.`,
    limitBytes,
  }
}

function unsupportedMediaTypeError(path: string): RequestBodyError {
  const mcp = path.toLowerCase() === '/mcp'
  return {
    status: 415,
    error: mcp
      ? 'Unsupported Media Type: Content-Type must be application/json.'
      : 'Unsupported Media Type: Content-Type must be application/json or application/x-www-form-urlencoded.',
    code: 'UNSUPPORTED_MEDIA_TYPE',
    hint: mcp
      ? 'Send the request body as application/json.'
      : 'Send the request body as application/json or application/x-www-form-urlencoded.',
  }
}

function invalidJsonError(): RequestBodyError {
  return {
    status: 400,
    error: 'Nieprawidłowy JSON w żądaniu.',
    code: 'INVALID_JSON',
    hint: 'Send a valid JSON object or array.',
  }
}

function unreadableBodyError(): RequestBodyError {
  return {
    status: 400,
    error: 'Nie udało się odczytać ciała żądania.',
    code: 'REQUEST_BODY_UNREADABLE',
    hint: 'Resend the request body.',
  }
}

function slowBodyTimeoutError(timeoutMs: number): RequestBodyError {
  return {
    status: 408,
    error: `Request body was not received in time (slow-body timeout ${timeoutMs} ms).`,
    code: 'SLOW_BODY_TIMEOUT',
    hint: `Send the complete request body within ${timeoutMs} ms.`,
    timeoutMs,
  }
}

function requestTimeoutError(timeoutMs: number): RequestBodyError {
  return {
    status: 408,
    error: `Request timed out (limit ${timeoutMs} ms).`,
    code: 'REQUEST_TIMEOUT',
    hint: 'Retry the request.',
    timeoutMs,
  }
}

function cursorTooLongError(limits: RequestLimits): RequestBodyError {
  return {
    status: 400,
    error: `Cursor is too long (limit ${limits.maxCursorLength} characters).`,
    code: 'CURSOR_TOO_LARGE',
    hint: `Send a cursor of at most ${limits.maxCursorLength} characters.`,
  }
}

function sessionIdTooLongError(limits: RequestLimits): RequestBodyError {
  return {
    status: 400,
    error: `Session id is too long (limit ${limits.maxSessionIdLength} characters).`,
    code: 'SESSION_ID_TOO_LARGE',
    hint: `Send a session id of at most ${limits.maxSessionIdLength} characters.`,
  }
}

function stopRequestBodyUpstream(req: Request, decoder: RequestBodyDecoder | null): void {
  if (decoder) {
    req.unpipe(decoder)
    decoder.destroy()
  }
  req.pause()
}

function readDecodedRequestBody(
  req: Request,
  encoding: string,
  limitBytes: number,
  slowBodyTimeoutMs: number,
): Promise<RequestBodyReadResult> {
  return new Promise((resolve) => {
    let decoder: RequestBodyDecoder | null = null
    if (encoding === 'gzip') decoder = createGunzip()
    else if (encoding === 'deflate') decoder = createInflate()
    else if (encoding === 'br') decoder = createBrotliDecompress()
    const chunks: Buffer[] = []
    let total = 0
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      stopRequestBodyUpstream(req, decoder)
      finish({ ok: false, error: slowBodyTimeoutError(slowBodyTimeoutMs) })
    }, slowBodyTimeoutMs)
    timer.unref?.()
    const cleanup = (): void => {
      clearTimeout(timer)
      if (decoder) {
        decoder.removeListener('data', onData)
        decoder.removeListener('end', onEnd)
        decoder.removeListener('error', onDecoderError)
      } else {
        req.removeListener('data', onData)
        req.removeListener('end', onEnd)
      }
      req.removeListener('error', onRequestError)
      req.removeListener('aborted', onRequestError)
    }
    const finish = (result: RequestBodyReadResult): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve(result)
    }
    const onData = (chunk: Buffer | string): void => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      total += buffer.length
      if (total > limitBytes) {
        // Refuse while streaming: the parser never buffers bytes above the cap.
        stopRequestBodyUpstream(req, decoder)
        finish({ ok: false, error: tooLargeBodyError(limitBytes) })
        return
      }
      chunks.push(buffer)
    }
    const onEnd = (): void => {
      finish({ ok: true, text: Buffer.concat(chunks, total).toString('utf8') })
    }
    const onDecoderError = (): void => {
      stopRequestBodyUpstream(req, decoder)
      finish({ ok: false, error: invalidCompressedBodyError(encoding) })
    }
    const onRequestError = (): void => {
      finish({ ok: false, error: unreadableBodyError() })
    }
    if (decoder) {
      decoder.on('error', onDecoderError)
      decoder.on('data', onData)
      decoder.on('end', onEnd)
      req.on('error', onRequestError)
      req.on('aborted', onRequestError)
      req.pipe(decoder)
    } else {
      req.on('error', onRequestError)
      req.on('aborted', onRequestError)
      req.on('data', onData)
      req.on('end', onEnd)
    }
  })
}

/** Drain a body whose content type is not JSON/form, without buffering it. */
function readRawRequestBody(req: Request, limitBytes: number, slowBodyTimeoutMs: number): Promise<RawBodyReadResult> {
  return new Promise((resolve) => {
    let total = 0
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      req.pause()
      finish({ ok: false, error: slowBodyTimeoutError(slowBodyTimeoutMs) })
    }, slowBodyTimeoutMs)
    timer.unref?.()
    const cleanup = (): void => {
      clearTimeout(timer)
      req.removeListener('data', onData)
      req.removeListener('end', onEnd)
      req.removeListener('error', onRequestError)
      req.removeListener('aborted', onRequestError)
    }
    const finish = (result: RawBodyReadResult): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve(result)
    }
    const onData = (chunk: Buffer | string): void => {
      total += typeof chunk === 'string' ? Buffer.byteLength(chunk, 'utf8') : chunk.length
      if (total > limitBytes) {
        req.pause()
        finish({ ok: false, error: tooLargeBodyError(limitBytes) })
      }
    }
    const onEnd = (): void => finish({ ok: true })
    const onRequestError = (): void => finish({ ok: false, error: unreadableBodyError() })
    req.on('error', onRequestError)
    req.on('aborted', onRequestError)
    req.on('data', onData)
    req.on('end', onEnd)
  })
}

function parseJsonRequestBody(text: string): unknown {
  if (text.length === 0) return {}
  const first = /^[\x20\x09\x0a\x0d]*([^\x20\x09\x0a\x0d])/.exec(text)?.[1]
  if (first !== '{' && first !== '[') throw new SyntaxError('strict violation')
  return JSON.parse(text)
}

function checkOversizedIdentifiers(parsed: unknown, limits: RequestLimits): RequestBodyError | null {
  const records: Array<Record<string, unknown>> = []
  if (Array.isArray(parsed)) {
    for (const item of parsed) if (item && typeof item === 'object' && !Array.isArray(item)) records.push(item as Record<string, unknown>)
  } else if (parsed && typeof parsed === 'object') {
    records.push(parsed as Record<string, unknown>)
  }
  for (const record of records) {
    const candidates: Array<Record<string, unknown>> = [record]
    for (const key of ['params', 'arguments']) {
      const nested = record[key]
      if (nested && typeof nested === 'object' && !Array.isArray(nested)) candidates.push(nested as Record<string, unknown>)
    }
    for (const candidate of candidates) {
      if (typeof candidate.cursor === 'string' && candidate.cursor.length > limits.maxCursorLength) {
        return cursorTooLongError(limits)
      }
      for (const key of ['session', 'sessionId']) {
        if (typeof candidate[key] === 'string' && (candidate[key] as string).length > limits.maxSessionIdLength) {
          return sessionIdTooLongError(limits)
        }
      }
    }
  }
  return null
}

function queryValueTooLong(value: unknown, maxLength: number): boolean {
  if (typeof value === 'string') return value.length > maxLength
  if (Array.isArray(value)) return value.some((item) => typeof item === 'string' && item.length > maxLength)
  return false
}

function headerValueTooLong(value: string | string[] | undefined, maxLength: number): boolean {
  if (value === undefined) return false
  if (Array.isArray(value)) return value.some((item) => item.length > maxLength)
  return value.length > maxLength
}

/**
 * R475: request-door guard. Header count/bytes, oversized cursor/session ids,
 * the declared Content-Length cap and the overall request timer all run before
 * the body parser, so a declared huge body is refused before any body byte is
 * read.
 */
export function createRequestGuard(limits: RequestLimits): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const rawHeaders = req.rawHeaders ?? []
    const headerCount = Math.floor(rawHeaders.length / 2)
    if (headerCount > limits.maxHeaderCount) {
      sendRequestBodyError(req, res, {
        status: 431,
        error: `Too many request headers (limit ${limits.maxHeaderCount}).`,
        code: 'TOO_MANY_HEADERS',
        hint: `Send at most ${limits.maxHeaderCount} request headers.`,
        limitCount: limits.maxHeaderCount,
      })
      return
    }
    let headerBytes = 0
    for (let i = 0; i < rawHeaders.length; i += 2) {
      headerBytes +=
        Buffer.byteLength(String(rawHeaders[i] ?? ''), 'utf8') +
        Buffer.byteLength(String(rawHeaders[i + 1] ?? ''), 'utf8') +
        4
    }
    if (headerBytes > limits.maxHeaderBytes) {
      sendRequestBodyError(req, res, {
        status: 431,
        error: `Request headers are too large (limit ${formatByteLimit(limits.maxHeaderBytes)}).`,
        code: 'HEADERS_TOO_LARGE',
        hint: `Send request headers of at most ${formatByteLimit(limits.maxHeaderBytes)}.`,
        limitBytes: limits.maxHeaderBytes,
      })
      return
    }
    let query: Record<string, unknown>
    try {
      query = (req.query && typeof req.query === 'object' ? req.query : {}) as Record<string, unknown>
    } catch {
      sendRequestBodyError(req, res, {
        status: 400,
        error: 'Invalid query string.',
        code: 'MALFORMED_QUERY',
        hint: 'Send a valid query string.',
      })
      return
    }
    for (const key of ['cursor', 'cursorToken']) {
      if (queryValueTooLong(query[key], limits.maxCursorLength)) {
        sendRequestBodyError(req, res, cursorTooLongError(limits))
        return
      }
    }
    for (const key of ['session', 'sessionId']) {
      if (queryValueTooLong(query[key], limits.maxSessionIdLength)) {
        sendRequestBodyError(req, res, sessionIdTooLongError(limits))
        return
      }
    }
    for (const name of ['mcp-session-id', 'x-mcp-session-id']) {
      if (headerValueTooLong(req.headers[name], limits.maxSessionIdLength)) {
        sendRequestBodyError(req, res, sessionIdTooLongError(limits))
        return
      }
    }
    if (headerValueTooLong(req.headers['last-event-id'], limits.maxCursorLength)) {
      sendRequestBodyError(req, res, cursorTooLongError(limits))
      return
    }
    if (requestHasBody(req)) {
      const rawLength = req.headers['content-length']
      if (rawLength !== undefined) {
        const single = Array.isArray(rawLength) ? rawLength[0] : rawLength
        const trimmed = String(single ?? '').trim()
        if (/^\d+$/.test(trimmed)) {
          const declared = Number.parseInt(trimmed, 10)
          if (Number.isSafeInteger(declared)) {
            const pathLimit = bodyLimitForPath(requestPath(req), limits, headerContentType(req))
            if (declared > pathLimit.limitBytes) {
              sendRequestBodyError(req, res, { ...tooLargeBodyError(pathLimit.limitBytes), declaredBytes: declared })
              return
            }
          }
        }
      }
    }
    const timer = setTimeout(() => {
      if (res.headersSent || res.writableEnded || res.destroyed) return
      sendRequestBodyError(req, res, requestTimeoutError(limits.requestTimeoutMs))
    }, limits.requestTimeoutMs)
    timer.unref?.()
    const clear = (): void => clearTimeout(timer)
    res.once('finish', clear)
    res.once('close', clear)
    next()
  }
}

/**
 * R321 + R475: one bounded request-body parser for every route. JSON and form
 * routes keep the decompressed cap (gzip, deflate, br); a non-JSON/form body
 * is drained only up to the same path cap, then gets a clear 415. Every body
 * read has a slow-body deadline and stops reading as soon as the cap is hit.
 */
export function createRequestBodyParser(limits: RequestLimits): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const request = req as LimitedRequest
    if (request._body) {
      next()
      return
    }
    if (req.body === undefined) req.body = {}
    if (!requestHasBody(req)) {
      next()
      return
    }
    const rawEncoding = req.headers['content-encoding']
    const presentedEncoding = (Array.isArray(rawEncoding) ? rawEncoding.join(',') : (rawEncoding ?? '')).trim().toLowerCase()
    const encoding = presentedEncoding === '' ? 'identity' : presentedEncoding
    if (encoding !== 'identity' && !(SUPPORTED_REQUEST_ENCODINGS as readonly string[]).includes(encoding)) {
      sendRequestBodyError(req, res, unsupportedContentEncodingError(presentedEncoding || 'unknown'))
      return
    }
    const path = requestPath(req)
    const presentedContentType = headerContentType(req)
    const mediaType = presentedContentType.split(';', 1)[0]!.trim().toLowerCase()
    const isJson = mediaType === 'application/json'
    const isForm = mediaType === 'application/x-www-form-urlencoded'
    const pathLimit = bodyLimitForPath(path, limits, presentedContentType)
    if (!isJson && !isForm) {
      void readRawRequestBody(req, pathLimit.limitBytes, limits.slowBodyTimeoutMs).then((result) => {
        if (res.headersSent || request._limitRejected) return
        if (!result.ok) {
          sendRequestBodyError(req, res, result.error)
          return
        }
        sendRequestBodyError(req, res, unsupportedMediaTypeError(path))
      })
      return
    }
    const charset = /;\s*charset\s*=\s*"?([^";\s]+)"?/i.exec(presentedContentType)?.[1]?.toLowerCase() ?? 'utf-8'
    if (!charset.startsWith('utf-')) {
      sendRequestBodyError(req, res, {
        status: 415,
        error: `Unsupported charset "${charset}" for ${mediaType} request body.`,
        code: 'UNSUPPORTED_CHARSET',
        hint: 'Send the request body as UTF-8.',
      })
      return
    }
    void readDecodedRequestBody(req, encoding, pathLimit.limitBytes, limits.slowBodyTimeoutMs).then((result) => {
      if (res.headersSent || request._limitRejected) return
      if (!result.ok) {
        sendRequestBodyError(req, res, result.error)
        return
      }
      let parsed: unknown
      if (isJson) {
        try {
          parsed = parseJsonRequestBody(result.text)
        } catch {
          sendRequestBodyError(req, res, invalidJsonError())
          return
        }
      } else {
        parsed = parseQueryString(result.text)
      }
      const identifierError = checkOversizedIdentifiers(parsed, limits)
      if (identifierError) {
        sendRequestBodyError(req, res, identifierError)
        return
      }
      req.body = parsed
      request._body = true
      next()
    })
  }
}

/**
 * Send the built text assets gzipped.
 *
 * The bundle, the stylesheet and the boot script are text: a gzip stream sends
 * them several times smaller, and the first paint waits for every one of those
 * bytes. Each file is compressed once and the result is kept, so the cost lands
 * on the first request instead of on every request.
 */
export function gzipAssets(root: string): (req: Request, res: Response, next: NextFunction) => void {
  const compressed = new Map<string, Buffer>()
  const TEXT_ASSET = /^\/(?:assets\/)?[\w.-]+\.(?:js|css|html|svg|json)$/
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    if (!TEXT_ASSET.test(req.path)) return next()
    if (!(req.headers['accept-encoding'] ?? '').includes('gzip')) return next()
    const file = join(root, req.path)
    try {
      let body = compressed.get(file)
      if (!body) {
        body = gzipSync(readFileSync(file), { level: 9 })
        compressed.set(file, body)
      }
      res.setHeader('Content-Encoding', 'gzip')
      res.setHeader('Vary', 'Accept-Encoding')
      res.setHeader('Content-Type', contentTypeFor(req.path))
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate')
      res.setHeader('Content-Length', String(body.byteLength))
      res.end(req.method === 'HEAD' ? undefined : body)
    } catch {
      next()
    }
  }
}

export function contentTypeFor(file: string): string {
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8'
  if (file.endsWith('.css')) return 'text/css; charset=utf-8'
  if (file.endsWith('.html')) return 'text/html; charset=utf-8'
  if (file.endsWith('.svg')) return 'image/svg+xml'
  return 'application/json; charset=utf-8'
}

export function startupDiag(label: string): void {
  if (process.env.AGENT_ENV_STARTUP_DIAGNOSTICS !== '1') return
  const m = process.memoryUsage()
  process.stderr.write(
    `[startup] ${label} t=${performance.now().toFixed(1)}ms rss=${(m.rss / 1048576).toFixed(1)} heapUsed=${(m.heapUsed / 1048576).toFixed(1)} heapTotal=${(m.heapTotal / 1048576).toFixed(1)} external=${(m.external / 1048576).toFixed(1)}\n`,
  )
}
