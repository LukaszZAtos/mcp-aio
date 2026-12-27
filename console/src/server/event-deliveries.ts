/**
 * R109: thin HTTP adapters for the R97/R100 events delivery log and replay.
 *
 * The webhook log, cursor pagination, outcome/subscription filters, summary
 * calculation and replay behavior already live in `WebhookService`. The
 * console only adds:
 * - query/body validation for the HTTP routes,
 * - a whitelist that drops `error`, owner ids and any unknown field, and
 * - an `eventName` lookup from the subscription list (with a retained event
 *   buffer fallback) because delivery records store only `eventId`/`eventSeq`.
 */
import { WebhookError } from '../../agent-env-mcp-server/src/store/webhooks.js'

export const DELIVERIES_MAX_LIMIT = 100
export const DELIVERIES_DEFAULT_LIMIT = 50
export const REPLAY_MAX_LIMIT = 10

export interface DeliveriesQuery {
  outcome?: string
  subscriptionId?: string
  cursor?: string
  limit: number
}

export interface ReplayBody {
  subscriptionId: string
  webhookId?: string
  cursor?: string
  limit?: number
}

export interface SafeDelivery {
  id: string
  seq: number | null
  subscriptionId: string
  eventName: string
  eventId: string
  eventSeq: number | null
  webhookId: string
  attempt: number | null
  replay: boolean
  timestamp: string
  durationMs: number | null
  outcome: string
  httpStatus: number | null
}

export interface SafeSummary {
  attempts: number
  delivered: number
  failed: number
  byResult: Record<string, number>
}

export interface SafeQueueEntry {
  id: string
  subscriptionId: string
  eventId: string
  eventSeq: number | null
  webhookId: string
  attempts: number | null
  createdAt: string
  nextAttemptAt: string | null
  lastAttemptAt: string | null
  lastOutcome: string | null
  lastHttpStatus: number | null
  lastDurationMs: number | null
}

export interface SafeDeadLetter extends SafeQueueEntry {
  deadLetteredAt: string
  reason: string
}

export interface SafeQueue {
  pending: SafeQueueEntry[]
  deadLetters: SafeDeadLetter[]
  counts: { pending: number; due: number; deadLetters: number }
}

export interface SafeSubscription {
  id: string
  name: string
  status: 'active' | 'expired'
  expiresAt: string | null
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function cleanString(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function nonNegativeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null
}

function queryString(raw: Record<string, unknown>, key: string): { ok: true; value: string | undefined } | { ok: false } {
  const value = raw[key]
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'string') return { ok: false }
  const clean = value.trim()
  if (!clean) return { ok: true, value: undefined }
  if (clean.length > 500) return { ok: false }
  return { ok: true, value: clean }
}

export function parseDeliveriesQuery(raw: Record<string, unknown>): { ok: true; query: DeliveriesQuery } | { ok: false } {
  const outcome = queryString(raw, 'outcome')
  const subscriptionId = queryString(raw, 'subscriptionId')
  const cursor = queryString(raw, 'cursor')
  if (!outcome.ok || !subscriptionId.ok || !cursor.ok) return { ok: false }
  if (outcome.value && outcome.value.length > 80) return { ok: false }
  if (subscriptionId.value && subscriptionId.value.length > 120) return { ok: false }
  if (cursor.value && cursor.value.length > 500) return { ok: false }

  let limit = DELIVERIES_DEFAULT_LIMIT
  const rawLimit = raw.limit
  if (rawLimit !== undefined) {
    if (typeof rawLimit !== 'string' || !/^\d+$/.test(rawLimit.trim())) return { ok: false }
    const parsed = Number.parseInt(rawLimit.trim(), 10)
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > DELIVERIES_MAX_LIMIT) return { ok: false }
    limit = parsed
  }

  return {
    ok: true,
    query: {
      ...(outcome.value ? { outcome: outcome.value } : {}),
      ...(subscriptionId.value ? { subscriptionId: subscriptionId.value } : {}),
      ...(cursor.value ? { cursor: cursor.value } : {}),
      limit,
    },
  }
}

export function parseReplayBody(raw: unknown): { ok: true; body: ReplayBody } | { ok: false } {
  const source = recordOf(raw)
  if (!source) return { ok: false }
  if (typeof source.subscriptionId !== 'string') return { ok: false }
  const subscriptionId = cleanString(source.subscriptionId, 120)
  if (!subscriptionId) return { ok: false }
  if (source.webhookId !== undefined && typeof source.webhookId !== 'string') return { ok: false }
  if (source.cursor !== undefined && typeof source.cursor !== 'string') return { ok: false }
  const webhookId = source.webhookId === undefined ? undefined : cleanString(source.webhookId, 500)
  const cursor = source.cursor === undefined ? undefined : cleanString(source.cursor, 500)
  if (!webhookId && !cursor) return { ok: false }
  if (source.limit !== undefined && (typeof source.limit !== 'number' || !Number.isInteger(source.limit) || source.limit < 1 || source.limit > REPLAY_MAX_LIMIT)) {
    return { ok: false }
  }
  return {
    ok: true,
    body: {
      subscriptionId,
      ...(webhookId ? { webhookId } : {}),
      ...(cursor ? { cursor } : {}),
      ...(source.limit !== undefined ? { limit: source.limit as number } : {}),
    },
  }
}

/** Keep only the light delivery fields; no error text, owner, URL, headers or secrets. */
export function sanitizeDelivery(record: unknown, eventName = ''): SafeDelivery | null {
  const source = recordOf(record)
  if (!source) return null
  const id = cleanString(source.id, 160)
  const subscriptionId = cleanString(source.subscriptionId, 120)
  const outcome = cleanString(source.outcome, 80)
  const timestamp = cleanString(source.timestamp, 80)
  if (!id || !subscriptionId || !outcome || !timestamp || !Number.isFinite(Date.parse(timestamp))) return null
  const webhookId = cleanString(source.webhookId, 300)
  const eventId = cleanString(source.eventId, 160)
  return {
    id,
    seq: nonNegativeInt(source.seq),
    subscriptionId,
    eventName: cleanString(eventName || source.eventName, 120),
    eventId,
    eventSeq: nonNegativeInt(source.eventSeq),
    webhookId,
    attempt: nonNegativeInt(source.attempt),
    replay: source.replay === true,
    timestamp,
    durationMs: nonNegativeInt(source.durationMs),
    outcome,
    httpStatus: nonNegativeInt(source.httpStatus),
  }
}

export function sanitizeDeliveries(
  records: unknown,
  eventNameFor: (record: Record<string, unknown>) => string,
): SafeDelivery[] {
  if (!Array.isArray(records)) return []
  const out: SafeDelivery[] = []
  for (const item of records.slice(0, 100)) {
    const source = recordOf(item)
    if (!source) continue
    const safe = sanitizeDelivery(source, eventNameFor(source))
    if (safe) out.push(safe)
  }
  return out
}

export function sanitizeSummary(raw: unknown): SafeSummary {
  const source = recordOf(raw) ?? {}
  const byResultRaw = recordOf(source.byResult) ?? {}
  const byResult: Record<string, number> = {}
  for (const [rawOutcome, rawCount] of Object.entries(byResultRaw).slice(0, 50)) {
    const outcome = cleanString(rawOutcome, 80)
    const count = nonNegativeInt(rawCount)
    if (!outcome || count === null || count === 0) continue
    byResult[outcome] = count
  }
  return {
    attempts: nonNegativeInt(source.attempts) ?? 0,
    delivered: nonNegativeInt(source.delivered) ?? 0,
    failed: nonNegativeInt(source.failed) ?? 0,
    byResult,
  }
}

function safeTimestamp(value: unknown): string | null {
  const text = cleanString(value, 80)
  return text && Number.isFinite(Date.parse(text)) ? text : null
}

function sanitizeQueueEntry(raw: unknown): SafeQueueEntry | null {
  const source = recordOf(raw)
  if (!source) return null
  const id = cleanString(source.id, 160)
  const subscriptionId = cleanString(source.subscriptionId, 120)
  const createdAt = safeTimestamp(source.createdAt)
  if (!id || !subscriptionId || !createdAt) return null
  return {
    id,
    subscriptionId,
    eventId: cleanString(source.eventId, 160),
    eventSeq: nonNegativeInt(source.eventSeq),
    webhookId: cleanString(source.webhookId, 300),
    attempts: nonNegativeInt(source.attempts),
    createdAt,
    nextAttemptAt: safeTimestamp(source.nextAttemptAt),
    lastAttemptAt: safeTimestamp(source.lastAttemptAt),
    lastOutcome: cleanString(source.lastOutcome, 80) || null,
    lastHttpStatus: nonNegativeInt(source.lastHttpStatus),
    lastDurationMs: nonNegativeInt(source.lastDurationMs),
  }
}

/** R546: whitelist the durable retry queue and dead letters for the HTTP view. */
export function sanitizeQueue(raw: unknown): SafeQueue {
  const source = recordOf(raw) ?? {}
  const pendingRaw = Array.isArray(source.pending) ? source.pending : []
  const deadRaw = Array.isArray(source.deadLetters) ? source.deadLetters : []
  const pending = pendingRaw.slice(0, 100)
    .map(sanitizeQueueEntry)
    .filter((entry): entry is SafeQueueEntry => entry !== null)
  const deadLetters = deadRaw.slice(0, 100)
    .map((item): SafeDeadLetter | null => {
      const entry = sanitizeQueueEntry(item)
      const row = recordOf(item)
      if (!entry || !row) return null
      const deadLetteredAt = safeTimestamp(row.deadLetteredAt)
      if (!deadLetteredAt) return null
      return {
        ...entry,
        deadLetteredAt,
        reason: cleanString(row.reason, 80),
      }
    })
    .filter((entry): entry is SafeDeadLetter => entry !== null)
  const countsRaw = recordOf(source.counts) ?? {}
  return {
    pending,
    deadLetters,
    counts: {
      pending: nonNegativeInt(countsRaw.pending) ?? pending.length,
      due: nonNegativeInt(countsRaw.due) ?? 0,
      deadLetters: nonNegativeInt(countsRaw.deadLetters) ?? deadLetters.length,
    },
  }
}

export function emptyQueue(): SafeQueue {
  return { pending: [], deadLetters: [], counts: { pending: 0, due: 0, deadLetters: 0 } }
}

export function sanitizeSubscription(raw: unknown): SafeSubscription | null {
  const source = recordOf(raw)
  if (!source) return null
  const id = cleanString(source.id, 120)
  const name = cleanString(source.name, 120)
  if (!id || !name) return null
  const expiresAt = cleanString(source.expiresAt, 80)
  return {
    id,
    name,
    status: source.status === 'expired' ? 'expired' : 'active',
    expiresAt: expiresAt && Number.isFinite(Date.parse(expiresAt)) ? expiresAt : null,
  }
}

export interface WebhookErrorResponse {
  status: number
  code: string
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : ''
}

/** Map a WebhookError from list/query calls to a small stable HTTP code. */
export function classifyDeliveryListError(error: unknown): WebhookErrorResponse {
  const message = errorMessage(error)
  const code = error instanceof WebhookError ? error.code : null
  if (code === -32000 && message.toLowerCase().includes('disabled')) {
    return { status: 503, code: 'webhooks_disabled' }
  }
  if (code === -32602 && message.includes('Invalid events/deliveries cursor')) {
    return { status: 400, code: 'invalid_cursor' }
  }
  if (code === -32602 && message.includes('Unknown webhook subscription')) {
    return { status: 404, code: 'subscription_unknown' }
  }
  return { status: 500, code: 'list_failed' }
}

/** Map a WebhookError from events/replay to a readable client error code. */
export function classifyReplayError(error: unknown): WebhookErrorResponse {
  const message = errorMessage(error)
  const code = error instanceof WebhookError ? error.code : null
  if (code === -32000 && message.toLowerCase().includes('disabled')) {
    return { status: 503, code: 'webhooks_disabled' }
  }
  if (code === -32000 && message.toLowerCase().includes('rate limit')) {
    return { status: 429, code: 'replay_rate_limited' }
  }
  if (code === -32602) {
    if (message.includes('Unknown webhook subscription')) return { status: 404, code: 'subscription_unknown' }
    if (message.includes('has expired')) return { status: 409, code: 'subscription_expired' }
    if (message.includes('Unknown webhook-id')) return { status: 404, code: 'webhook_unknown' }
    if (message.includes('no longer in the retained buffer')) return { status: 410, code: 'event_gone' }
    if (message.includes('Invalid events/replay cursor')) return { status: 400, code: 'invalid_cursor' }
    if (message.includes('needs webhookId or cursor')) return { status: 400, code: 'invalid_target' }
    return { status: 400, code: 'invalid_request' }
  }
  return { status: 500, code: 'replay_failed' }
}

export function emptySummary(): SafeSummary {
  return { attempts: 0, delivered: 0, failed: 0, byResult: {} }
}
