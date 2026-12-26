/**
 * R475: one place for the HTTP door limits: request-body caps per path,
 * header count/bytes, timeouts and maximum cursor/session-id lengths.
 *
 * Defaults stay unchanged for normal JSON (1 MiB) and form (64 KiB) bodies.
 * Every limit has an AGENT_ENV_HTTP_* environment override. An invalid,
 * zero or negative override falls through to the default.
 */
export interface RequestLimits {
  /** JSON, /mcp, feedback, upload and other non-form body cap. */
  maxBodyBytes: number
  /** application/x-www-form-urlencoded body cap (also used on form routes). */
  maxFormBytes: number
  /** /token, /oauth/* and /api/auth/* body cap. */
  maxOAuthBodyBytes: number
  /** Upload/import/file-write path body cap. */
  maxUploadBodyBytes: number
  /** /api/feedback* body cap. */
  maxFeedbackBodyBytes: number
  /** Largest JSON-RPC batch accepted on /mcp (messages in one array body). */
  maxBatchMessages: number
  maxHeaderCount: number
  maxHeaderBytes: number
  requestTimeoutMs: number
  slowBodyTimeoutMs: number
  maxCursorLength: number
  maxSessionIdLength: number
}

export type BodyLimitCategory = 'mcp' | 'oauth' | 'upload' | 'feedback' | 'default'

export interface BodyPathLimit {
  category: BodyLimitCategory
  /** Stated maximum for this path before content-type narrowing. */
  maxBytes: number
  /** Effective cap: min(path cap, form cap for form bodies). */
  limitBytes: number
  label: string
}

export const DEFAULT_REQUEST_LIMITS: Readonly<RequestLimits> = Object.freeze({
  maxBodyBytes: 1024 * 1024,
  maxFormBytes: 64 * 1024,
  maxOAuthBodyBytes: 64 * 1024,
  maxUploadBodyBytes: 1024 * 1024,
  maxFeedbackBodyBytes: 1024 * 1024,
  maxBatchMessages: 100,
  maxHeaderCount: 100,
  maxHeaderBytes: 16 * 1024,
  requestTimeoutMs: 30_000,
  slowBodyTimeoutMs: 5_000,
  maxCursorLength: 512,
  maxSessionIdLength: 128,
})

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = raw?.trim()
  if (!value || !/^\d+$/.test(value)) return fallback
  const parsed = Number.parseInt(value, 10)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return fallback
  return parsed
}

/** Resolve all request-door limits from env overrides, else the defaults. */
export function resolveRequestLimits(env: NodeJS.ProcessEnv = process.env): RequestLimits {
  const defaults = DEFAULT_REQUEST_LIMITS
  return {
    maxBodyBytes: positiveInt(env.AGENT_ENV_HTTP_MAX_BODY_BYTES, defaults.maxBodyBytes),
    maxFormBytes: positiveInt(env.AGENT_ENV_HTTP_MAX_FORM_BYTES, defaults.maxFormBytes),
    maxOAuthBodyBytes: positiveInt(env.AGENT_ENV_HTTP_MAX_OAUTH_BODY_BYTES, defaults.maxOAuthBodyBytes),
    maxUploadBodyBytes: positiveInt(env.AGENT_ENV_HTTP_MAX_UPLOAD_BODY_BYTES, defaults.maxUploadBodyBytes),
    maxFeedbackBodyBytes: positiveInt(env.AGENT_ENV_HTTP_MAX_FEEDBACK_BODY_BYTES, defaults.maxFeedbackBodyBytes),
    maxBatchMessages: positiveInt(env.AGENT_ENV_HTTP_MAX_BATCH_MESSAGES, defaults.maxBatchMessages),
    maxHeaderCount: positiveInt(env.AGENT_ENV_HTTP_MAX_HEADER_COUNT, defaults.maxHeaderCount),
    maxHeaderBytes: positiveInt(env.AGENT_ENV_HTTP_MAX_HEADER_BYTES, defaults.maxHeaderBytes),
    requestTimeoutMs: positiveInt(env.AGENT_ENV_HTTP_REQUEST_TIMEOUT_MS, defaults.requestTimeoutMs),
    slowBodyTimeoutMs: positiveInt(env.AGENT_ENV_HTTP_SLOW_BODY_TIMEOUT_MS, defaults.slowBodyTimeoutMs),
    maxCursorLength: positiveInt(env.AGENT_ENV_HTTP_MAX_CURSOR_LENGTH, defaults.maxCursorLength),
    maxSessionIdLength: positiveInt(env.AGENT_ENV_HTTP_MAX_SESSION_ID_LENGTH, defaults.maxSessionIdLength),
  }
}

export function isOAuthOrAuthPath(path: string): boolean {
  const normalized = path.toLowerCase()
  return (
    normalized === '/token' ||
    normalized === '/oauth' ||
    normalized.startsWith('/oauth/') ||
    normalized.startsWith('/api/auth/')
  )
}

export function isUploadPath(path: string): boolean {
  const normalized = path.toLowerCase()
  return (
    /^\/api\/sources\/[^/]+\/import$/.test(normalized) ||
    /^\/api\/sandboxes\/[^/]+\/files$/.test(normalized) ||
    normalized.startsWith('/api/uploads') ||
    normalized.startsWith('/upload')
  )
}

export function isFeedbackPath(path: string): boolean {
  const normalized = path.toLowerCase()
  return normalized.startsWith('/api/feedback') || normalized.startsWith('/feedback')
}

/** One path -> category -> stated maximum table shared by parser and /api/health. */
export function bodyLimitForPath(path: string, limits: RequestLimits, contentType?: string | null): BodyPathLimit {
  let category: BodyLimitCategory = 'default'
  let maxBytes = limits.maxBodyBytes
  let label = 'JSON/API body'
  if (path.toLowerCase() === '/mcp') {
    category = 'mcp'
    maxBytes = limits.maxBodyBytes
    label = 'MCP endpoint body'
  } else if (isOAuthOrAuthPath(path)) {
    category = 'oauth'
    maxBytes = limits.maxOAuthBodyBytes
    label = 'OAuth/auth endpoint body'
  } else if (isUploadPath(path)) {
    category = 'upload'
    maxBytes = limits.maxUploadBodyBytes
    label = 'upload/import endpoint body'
  } else if (isFeedbackPath(path)) {
    category = 'feedback'
    maxBytes = limits.maxFeedbackBodyBytes
    label = 'feedback endpoint body'
  }
  const mediaType = (contentType ?? '').split(';', 1)[0]!.trim().toLowerCase()
  const isForm = mediaType === 'application/x-www-form-urlencoded'
  const limitBytes = isForm ? Math.min(maxBytes, limits.maxFormBytes) : maxBytes
  return {
    category,
    maxBytes,
    limitBytes,
    label: isForm ? 'form body' : label,
  }
}

export function formatByteLimit(limitBytes: number): string {
  if (limitBytes % (1024 * 1024) === 0) return `${limitBytes / (1024 * 1024)} MB`
  if (limitBytes % 1024 === 0) return `${limitBytes / 1024} KB`
  return `${limitBytes} bytes`
}

/** Small limits summary included in GET /api/health. */
export function requestLimitsHealthSummary(limits: RequestLimits): Record<string, unknown> {
  return {
    version: 1,
    body: {
      maxBodyBytes: limits.maxBodyBytes,
      maxFormBytes: limits.maxFormBytes,
      maxOAuthBodyBytes: limits.maxOAuthBodyBytes,
      maxUploadBodyBytes: limits.maxUploadBodyBytes,
      maxFeedbackBodyBytes: limits.maxFeedbackBodyBytes,
      maxBatchMessages: limits.maxBatchMessages,
    },
    headers: {
      maxCount: limits.maxHeaderCount,
      maxBytes: limits.maxHeaderBytes,
    },
    timeouts: {
      requestMs: limits.requestTimeoutMs,
      slowBodyMs: limits.slowBodyTimeoutMs,
    },
    ids: {
      maxCursorLength: limits.maxCursorLength,
      maxSessionIdLength: limits.maxSessionIdLength,
    },
    paths: [
      { path: '/mcp', maxBodyBytes: limits.maxBodyBytes },
      { path: '/token, /oauth/*, /api/auth/*', maxBodyBytes: limits.maxOAuthBodyBytes },
      { path: '/api/feedback*', maxBodyBytes: limits.maxFeedbackBodyBytes },
      {
        path: '/api/sources/:id/import, /api/sandboxes/:id/files, /api/uploads*, /upload*',
        maxBodyBytes: limits.maxUploadBodyBytes,
      },
      { path: 'application/x-www-form-urlencoded bodies (any path)', maxBodyBytes: limits.maxFormBytes },
      { path: 'other paths', maxBodyBytes: limits.maxBodyBytes },
    ],
  }
}
