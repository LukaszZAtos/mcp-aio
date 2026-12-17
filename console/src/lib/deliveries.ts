/**
 * R109: defensive view model for the events delivery log and manual replay.
 *
 * The console routes `/api/events/deliveries`, `/api/events/subscriptions` and
 * `/api/events/replay` expose the R97/R100 webhook log and replay behavior.
 * This parser applies a whitelist again on the client: it keeps only the light
 * attempt fields (time, outcome, attempt, subscription, event type, id and
 * webhook-id), drops URLs, secrets, headers, error text and unknown fields, and
 * turns malformed responses into readable invalid/empty states.
 */

export const DELIVERIES_PATH = '/api/events/deliveries'
export const DELIVERIES_SUBSCRIPTIONS_PATH = '/api/events/subscriptions'
export const DELIVERIES_REPLAY_PATH = '/api/events/replay'

export const DELIVERIES_DEFAULT_LIMIT = 50
export const DELIVERIES_LIMIT_OPTIONS = [10, 25, 50, 100] as const
export const DELIVERIES_OUTCOME_MODES = ['all', 'delivered', 'failed', 'exact'] as const
export type DeliveryOutcomeMode = (typeof DELIVERIES_OUTCOME_MODES)[number]

export type DeliveriesErrorState = 'forbidden' | 'missing' | 'disabled' | 'invalid' | 'failed'
export type ReplayErrorState =
  | 'forbidden'
  | 'disabled'
  | 'rate_limited'
  | 'subscription_unknown'
  | 'subscription_expired'
  | 'webhook_unknown'
  | 'event_gone'
  | 'invalid'
  | 'failed'

export interface DeliveryRowView {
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

export interface DeliveryResultCountView {
  outcome: string
  count: number
}

export interface DeliverySummaryView {
  attempts: number
  delivered: number
  failed: number
  byResult: DeliveryResultCountView[]
}

export interface DeliveriesPageView {
  enabled: boolean
  generatedAt: string | null
  deliveries: DeliveryRowView[]
  summary: DeliverySummaryView
  cursor: string | null
  hasMore: boolean
  truncated: boolean
  limit: number
  skipped: number
}

export interface DeliverySubscriptionView {
  id: string
  name: string
  status: 'active' | 'expired'
  expiresAt: string | null
}

export interface DeliverySubscriptionsView {
  enabled: boolean
  subscriptions: DeliverySubscriptionView[]
}

export interface ReplayResultView {
  subscriptionId: string
  replayed: number
  delivered: number
  failed: number
  deliveries: DeliveryRowView[]
  skipped: number
}

export interface DeliveryFilters {
  outcomeMode: DeliveryOutcomeMode
  outcomeExact: string
  subscriptionId: string | null
  limit: number
}

export const DEFAULT_DELIVERY_FILTERS: DeliveryFilters = {
  outcomeMode: 'all',
  outcomeExact: '',
  subscriptionId: null,
  limit: DELIVERIES_DEFAULT_LIMIT,
}

export const DELIVERY_FILTER_PARAMS = ['outcome', 'subscriptionId', 'limit'] as const

export interface DeliveryFiltersInput {
  outcome?: string | null
  outcomeMode?: DeliveryOutcomeMode | null
  outcomeExact?: string | null
  subscriptionId?: string | null
  limit?: string | number | null
}

const MAX_STRING = 500
const MAX_ITEMS = 100

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function cleanString(value: unknown, max = MAX_STRING): string {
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

function queryParams(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
}

function isLimit(value: number): boolean {
  return (DELIVERIES_LIMIT_OPTIONS as readonly number[]).includes(value)
}

export function normalizeDeliveryFilters(input: DeliveryFiltersInput): DeliveryFilters {
  let outcomeMode: DeliveryOutcomeMode = 'all'
  let outcomeExact = ''
  const mode = input.outcomeMode
  if (mode === 'delivered' || mode === 'failed' || mode === 'exact' || mode === 'all') {
    outcomeMode = mode
    if (mode === 'exact') outcomeExact = cleanString(input.outcomeExact, 80)
  } else {
    const outcome = typeof input.outcome === 'string' ? input.outcome.trim() : ''
    if (outcome === 'delivered' || outcome === 'failed') outcomeMode = outcome
    else if (outcome) {
      outcomeMode = 'exact'
      outcomeExact = cleanString(outcome, 80)
    }
  }
  const subscriptionId = typeof input.subscriptionId === 'string' ? cleanString(input.subscriptionId, 120) : ''
  const rawLimit = typeof input.limit === 'number' ? input.limit : Number.parseInt(String(input.limit ?? ''), 10)
  const limit = Number.isFinite(rawLimit) && isLimit(rawLimit) ? rawLimit : DELIVERIES_DEFAULT_LIMIT
  return {
    outcomeMode,
    outcomeExact,
    subscriptionId: subscriptionId || null,
    limit,
  }
}

export function parseDeliveriesFilters(search: string): DeliveryFilters {
  const params = queryParams(search)
  return normalizeDeliveryFilters({
    outcome: params.get('outcome'),
    subscriptionId: params.get('subscriptionId'),
    limit: params.get('limit'),
  })
}

/** The outcome query value: `all` and an empty exact box send no outcome param. */
export function deliveriesOutcomeParam(filters: DeliveryFilters): string | null {
  const clean = normalizeDeliveryFilters(filters)
  if (clean.outcomeMode === 'all') return null
  if (clean.outcomeMode === 'exact') return clean.outcomeExact || null
  return clean.outcomeMode
}

export function hasActiveDeliveryFilters(filters: DeliveryFilters): boolean {
  const clean = normalizeDeliveryFilters(filters)
  return deliveriesOutcomeParam(clean) !== null || clean.subscriptionId !== null || clean.limit !== DELIVERIES_DEFAULT_LIMIT
}

export function composeDeliveriesFiltersUrl(search: string, filters: DeliveryFilters): string {
  const clean = normalizeDeliveryFilters(filters)
  const params = queryParams(search)
  for (const name of DELIVERY_FILTER_PARAMS) params.delete(name)
  const outcome = deliveriesOutcomeParam(clean)
  if (outcome) params.set('outcome', outcome)
  if (clean.subscriptionId) params.set('subscriptionId', clean.subscriptionId)
  if (clean.limit !== DELIVERIES_DEFAULT_LIMIT) params.set('limit', String(clean.limit))
  const text = params.toString()
  return text ? `?${text}` : ''
}

export function deliveriesRequestPath(
  cursor?: string | null,
  filters: DeliveryFilters = DEFAULT_DELIVERY_FILTERS,
): string {
  const clean = normalizeDeliveryFilters(filters)
  const params = new URLSearchParams()
  params.set('limit', String(clean.limit))
  const outcome = deliveriesOutcomeParam(clean)
  if (outcome) params.set('outcome', outcome)
  if (clean.subscriptionId) params.set('subscriptionId', clean.subscriptionId)
  if (cursor) params.set('cursor', cursor)
  return `${DELIVERIES_PATH}?${params.toString()}`
}

export function parseDeliveryRow(raw: unknown): DeliveryRowView | null {
  const source = recordOf(raw)
  if (!source) return null
  const id = cleanString(source.id, 160)
  const subscriptionId = cleanString(source.subscriptionId, 120)
  const outcome = cleanString(source.outcome, 80)
  const timestamp = cleanString(source.timestamp, 80)
  if (!id || !subscriptionId || !outcome || !timestamp || !Number.isFinite(Date.parse(timestamp))) return null
  return {
    id,
    seq: nonNegativeInt(source.seq),
    subscriptionId,
    eventName: cleanString(source.eventName, 120),
    eventId: cleanString(source.eventId, 160),
    eventSeq: nonNegativeInt(source.eventSeq),
    webhookId: cleanString(source.webhookId, 300),
    attempt: nonNegativeInt(source.attempt),
    replay: source.replay === true,
    timestamp,
    durationMs: nonNegativeInt(source.durationMs),
    outcome,
    httpStatus: nonNegativeInt(source.httpStatus),
  }
}

function parseDeliveryRows(raw: unknown): { deliveries: DeliveryRowView[]; skipped: number } | null {
  if (!Array.isArray(raw)) return null
  const deliveries: DeliveryRowView[] = []
  let skipped = 0
  for (const entry of raw.slice(0, MAX_ITEMS)) {
    const row = parseDeliveryRow(entry)
    if (row) deliveries.push(row)
    else skipped += 1
  }
  return { deliveries, skipped }
}

function parseSummary(raw: unknown): DeliverySummaryView | null {
  const source = recordOf(raw)
  if (!source) return null
  const attempts = nonNegativeInt(source.attempts)
  const delivered = nonNegativeInt(source.delivered)
  const failed = nonNegativeInt(source.failed)
  if (attempts === null || delivered === null || failed === null) return null
  const rawByResult = recordOf(source.byResult)
  if (!rawByResult) return null
  const byResult: DeliveryResultCountView[] = []
  for (const [rawOutcome, rawCount] of Object.entries(rawByResult).slice(0, 50)) {
    const outcome = cleanString(rawOutcome, 80)
    const count = nonNegativeInt(rawCount)
    if (!outcome || count === null || count === 0) continue
    byResult.push({ outcome, count })
  }
  byResult.sort((a, b) => b.count - a.count || a.outcome.localeCompare(b.outcome))
  return { attempts, delivered, failed, byResult }
}

const EMPTY_SUMMARY: DeliverySummaryView = { attempts: 0, delivered: 0, failed: 0, byResult: [] }

/** Parse GET /api/events/deliveries. Returns null for malformed responses. */
export function parseDeliveriesPage(raw: unknown): DeliveriesPageView | null {
  const source = recordOf(raw)
  if (!source || source.ok !== true) return null
  const enabled = source.enabled !== false
  const generatedAt =
    typeof source.generatedAt === 'string' && Number.isFinite(Date.parse(source.generatedAt))
      ? new Date(source.generatedAt).toISOString()
      : null
  if (!enabled) {
    return {
      enabled: false,
      generatedAt,
      deliveries: [],
      summary: EMPTY_SUMMARY,
      cursor: null,
      hasMore: false,
      truncated: false,
      limit: DELIVERIES_DEFAULT_LIMIT,
      skipped: 0,
    }
  }
  const rows = parseDeliveryRows(source.deliveries)
  if (!rows) return null
  const summary = parseSummary(source.summary)
  if (!summary) return null
  const cursor = typeof source.cursor === 'string' && source.cursor.trim() ? source.cursor.trim().slice(0, 500) : null
  const limit = nonNegativeInt(source.limit) || DELIVERIES_DEFAULT_LIMIT
  return {
    enabled: true,
    generatedAt,
    deliveries: rows.deliveries,
    summary,
    cursor,
    hasMore: source.hasMore === true && cursor !== null,
    truncated: source.truncated === true,
    limit,
    skipped: rows.skipped,
  }
}

/** Parse GET /api/events/subscriptions; URLs, arguments and secrets are dropped. */
export function parseDeliverySubscriptions(raw: unknown): DeliverySubscriptionsView | null {
  const source = recordOf(raw)
  if (!source || source.ok !== true) return null
  const enabled = source.enabled !== false
  if (!enabled) return { enabled: false, subscriptions: [] }
  if (!Array.isArray(source.subscriptions)) return null
  const subscriptions: DeliverySubscriptionView[] = []
  for (const entry of source.subscriptions.slice(0, MAX_ITEMS)) {
    const row = recordOf(entry)
    if (!row) continue
    const id = cleanString(row.id, 120)
    const name = cleanString(row.name, 120)
    if (!id || !name) continue
    const expiresAt = cleanString(row.expiresAt, 80)
    subscriptions.push({
      id,
      name,
      status: row.status === 'expired' ? 'expired' : 'active',
      expiresAt: expiresAt && Number.isFinite(Date.parse(expiresAt)) ? expiresAt : null,
    })
  }
  subscriptions.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return { enabled: true, subscriptions }
}

/** Parse POST /api/events/replay. */
export function parseReplayResult(raw: unknown): ReplayResultView | null {
  const source = recordOf(raw)
  if (!source || source.ok !== true) return null
  const subscriptionId = cleanString(source.subscriptionId, 120)
  const replayed = nonNegativeInt(source.replayed)
  const delivered = nonNegativeInt(source.delivered)
  const failed = nonNegativeInt(source.failed)
  const rows = parseDeliveryRows(source.deliveries)
  if (!subscriptionId || replayed === null || delivered === null || failed === null || !rows) return null
  return {
    subscriptionId,
    replayed,
    delivered,
    failed,
    deliveries: rows.deliveries,
    skipped: rows.skipped,
  }
}

function errorStatus(error: unknown): number | null {
  const status =
    error && typeof error === 'object' && 'status' in error
      ? (error as { status?: unknown }).status
      : undefined
  return typeof status === 'number' ? status : null
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : ''
}

export function classifyDeliveriesError(error: unknown): DeliveriesErrorState {
  const status = errorStatus(error)
  const message = errorMessage(error)
  if (message === 'webhooks_disabled' || status === 503) return 'disabled'
  if (status === 401 || status === 403) return 'forbidden'
  if (status === 404 || status === 405) return 'missing'
  if (status === 400 || message === 'invalid_cursor' || message === 'invalid_request') return 'invalid'
  return 'failed'
}

export function classifyReplayError(error: unknown): ReplayErrorState {
  const status = errorStatus(error)
  const message = errorMessage(error)
  if (message === 'webhooks_disabled' || status === 503) return 'disabled'
  if (message === 'replay_rate_limited' || status === 429) return 'rate_limited'
  if (message === 'subscription_unknown' || message === 'subscription_expired') return message === 'subscription_expired' ? 'subscription_expired' : 'subscription_unknown'
  if (message === 'webhook_unknown') return 'webhook_unknown'
  if (message === 'event_gone') return 'event_gone'
  if (status === 401 || status === 403) return 'forbidden'
  if (message === 'invalid_cursor' || message === 'invalid_target' || message === 'invalid_request' || status === 400) return 'invalid'
  return 'failed'
}
