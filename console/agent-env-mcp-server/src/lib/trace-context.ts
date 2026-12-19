/**
 * Trace context and per-request log level in the 2026-07-28 `_meta` envelope
 * (roadmap P7).
 *
 * `traceparent`, `tracestate` and `baggage` are reserved keys outside the DNS
 * prefix rule (SEP-414) and follow W3C Trace Context and W3C Baggage. A bad
 * value never fails the request: the server writes a warning, makes its own
 * trace id and carries on. A request without `traceparent` gets a fresh id.
 *
 * Logging moved out of the protocol (SEP-2577): a level comes per request in
 * `io.modelcontextprotocol/logLevel`, and without that key the server sends no
 * `notifications/message` for the request.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'

export const TRACEPARENT = 'traceparent'
export const TRACESTATE = 'tracestate'
export const BAGGAGE = 'baggage'
export const LOG_LEVEL_META_KEY = 'io.modelcontextprotocol/logLevel'

export const LOG_LEVELS = [
  'debug',
  'info',
  'notice',
  'warning',
  'error',
  'critical',
  'alert',
  'emergency',
] as const

export type RequestLogLevel = (typeof LOG_LEVELS)[number]

export function isLogLevel(value: unknown): value is RequestLogLevel {
  return typeof value === 'string' && (LOG_LEVELS as readonly string[]).includes(value)
}

/** What the server knows about the request that reached it. */
export interface RequestTrace {
  /** 32 lowercase hex; taken from `traceparent` or generated here. */
  traceId: string
  /** This server's own 16 hex span id. */
  spanId: string
  /** The caller's span id, when the request carried a valid `traceparent`. */
  parentSpanId: string | null
  /** The W3C header this request would forward to another service. */
  traceparent: string
  tracestate: string | null
  baggage: string | null
  /** One readable sentence per rejected input, for the warning log. */
  warnings: string[]
}

const storage = new AsyncLocalStorage<RequestTrace>()

/** Run the rest of the request with this trace reachable from any helper. */
export function runWithTrace<T>(trace: RequestTrace, run: () => T): T {
  return storage.run(trace, run)
}

/** The current request's trace, or null outside a request. */
export function currentTrace(): RequestTrace | null {
  return storage.getStore() ?? null
}

/** R338: a nested call keeps the outer trace id and gets its own child span. */
export function childTrace(parent: RequestTrace): RequestTrace {
  const spanId = newSpanId()
  const flags = parent.traceparent.slice(53, 55) || '01'
  return {
    ...parent,
    spanId,
    parentSpanId: parent.spanId,
    traceparent: `00-${parent.traceId}-${spanId}-${flags}`,
    warnings: [],
  }
}

function hex(bytes: number): string {
  return randomBytes(bytes).toString('hex')
}

/** A fresh 32 hex trace id, as W3C Trace Context wants it. */
export function newTraceId(): string {
  let id = hex(16)
  while (/^0+$/.test(id)) id = hex(16)
  return id
}

/** A fresh 16 hex span id, never all zeros. */
export function newSpanId(): string {
  let id = hex(8)
  while (/^0+$/.test(id)) id = hex(8)
  return id
}

export interface ParsedTraceparent {
  ok: boolean
  traceId: string | null
  parentSpanId: string | null
  flags: string
  problem: string | null
}

/**
 * Read `00-<32 hex>-<16 hex>-<2 hex>`. The version must be `00`, both ids must
 * be lowercase hex and neither may be all zeros. Anything else is rejected with
 * a short reason.
 */
export function parseTraceparent(value: string): ParsedTraceparent {
  const rejected = (problem: string): ParsedTraceparent => ({
    ok: false,
    traceId: null,
    parentSpanId: null,
    flags: '01',
    problem,
  })
  if (value.length !== 55) return rejected('wrong length')
  const version = value.slice(0, 2)
  if (!/^[0-9a-f]{2}$/.test(version)) return rejected('not lowercase hex')
  if (version !== '00') return rejected(`unsupported version ${version}`)
  if (value[2] !== '-' || value[35] !== '-' || value[52] !== '-') return rejected('wrong separator')
  const traceId = value.slice(3, 35)
  const parentSpanId = value.slice(36, 52)
  const flags = value.slice(53, 55)
  if (!/^[0-9a-f]{32}$/.test(traceId) || !/^[0-9a-f]{16}$/.test(parentSpanId) || !/^[0-9a-f]{2}$/.test(flags)) {
    return rejected('not lowercase hex')
  }
  if (/^0+$/.test(traceId)) return rejected('zero trace id')
  if (/^0+$/.test(parentSpanId)) return rejected('zero span id')
  return { ok: true, traceId, parentSpanId, flags, problem: null }
}

/** W3C Baggage: `key=value` members, comma separated, properties after `;`. */
function validBaggage(value: string): string | null {
  if (value.length > 8192) return 'the baggage in _meta is longer than 8 KiB'
  for (const member of value.split(',')) {
    const trimmed = member.trim()
    if (!trimmed) continue
    const [pair] = trimmed.split(';')
    const eq = (pair ?? '').indexOf('=')
    if (eq <= 0) return 'a baggage member is not a key=value pair'
    const key = (pair ?? '').slice(0, eq).trim()
    if (!/^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/.test(key)) return 'a baggage key has an unsupported character'
    if (/[\r\n]/.test(pair ?? '')) return 'a baggage member contains a line break'
  }
  return null
}

/** W3C Trace Context: at most 512 printable ASCII characters. */
function validTracestate(value: string): string | null {
  if (value.length > 512) return 'the tracestate in _meta is longer than 512 characters'
  if (/[^\x20-\x7e]/.test(value)) return 'the tracestate in _meta has a non-printable or non-ASCII character'
  return null
}

/**
 * Build the trace for one request from its `_meta`. Every rejected value turns
 * into a warning and a generated fallback; nothing here throws.
 */
export function resolveTraceContext(meta: unknown): RequestTrace {
  const source = meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {}
  const warnings: string[] = []

  let traceId = newTraceId()
  let parentSpanId: string | null = null
  let flags = '01'

  const rawTraceparent = source[TRACEPARENT]
  if (rawTraceparent !== undefined && rawTraceparent !== null) {
    if (typeof rawTraceparent !== 'string') {
      warnings.push('The traceparent in _meta is not a string; the server generated a new trace id.')
    } else {
      const parsed = parseTraceparent(rawTraceparent)
      if (parsed.ok && parsed.traceId && parsed.parentSpanId) {
        traceId = parsed.traceId
        parentSpanId = parsed.parentSpanId
        flags = parsed.flags
      } else {
        warnings.push(
          `The traceparent in _meta was rejected (${parsed.problem ?? 'invalid'}); the server generated a new trace id.`,
        )
      }
    }
  }

  let tracestate: string | null = null
  const rawTracestate = source[TRACESTATE]
  if (rawTracestate !== undefined && rawTracestate !== null) {
    if (typeof rawTracestate !== 'string') {
      warnings.push('The tracestate in _meta is not a string and was dropped.')
    } else {
      const problem = validTracestate(rawTracestate)
      if (problem) warnings.push(`The tracestate in _meta was dropped: ${problem}.`)
      else tracestate = rawTracestate
    }
  }

  let baggage: string | null = null
  const rawBaggage = source[BAGGAGE]
  if (rawBaggage !== undefined && rawBaggage !== null) {
    if (typeof rawBaggage !== 'string') {
      warnings.push('The baggage in _meta is not a string and was dropped.')
    } else {
      const problem = validBaggage(rawBaggage)
      if (problem) warnings.push(`The baggage in _meta was dropped: ${problem}.`)
      else baggage = rawBaggage
    }
  }

  const spanId = newSpanId()
  return {
    traceId,
    spanId,
    parentSpanId,
    traceparent: `00-${traceId}-${spanId}-${flags}`,
    tracestate,
    baggage,
    warnings,
  }
}

/**
 * The per-request log level. No key means no `notifications/message` for this
 * request; an unknown value is a warning and the same silence.
 */
export function readRequestLogLevel(meta: unknown): { level: RequestLogLevel | null; warning: string | null } {
  const source = meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {}
  const raw = source[LOG_LEVEL_META_KEY]
  if (raw === undefined || raw === null) return { level: null, warning: null }
  if (isLogLevel(raw)) return { level: raw, warning: null }
  return {
    level: null,
    warning: `The ${LOG_LEVEL_META_KEY} in _meta is not a known level (${String(raw).slice(0, 40)}); no notifications/message was sent.`,
  }
}
