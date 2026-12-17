/**
 * Defensive view model for GET /api/feedback (R78 feedback store).
 *
 * The endpoint returns redacted feedback entries with counters and a keyset
 * cursor. This module never exposes raw `feedback.jsonl` lines: it keeps only
 * the safe display fields (type, tool, shortened message, time, review status
 * and the suspicious marker) and turns malformed responses into an empty/null
 * result for a readable view state.
 */

export const FEEDBACK_TYPES = [
  'missing_capability',
  'bug',
  'unclear_documentation',
  'unexpected_response',
  'unhelpful_error',
  'performance',
  'other',
] as const

export type FeedbackType = (typeof FEEDBACK_TYPES)[number]

export const FEEDBACK_REVIEW_STATUSES = ['new', 'reviewed', 'quarantined'] as const
export type FeedbackReviewStatus = (typeof FEEDBACK_REVIEW_STATUSES)[number]

export interface FeedbackItemView {
  id: string
  ts: string
  type: FeedbackType
  tool: string | null
  message: string
  reviewStatus: FeedbackReviewStatus
  suspicious: boolean
}

export interface FeedbackToolCountView {
  tool: string
  count: number
}

export interface FeedbackPageView {
  generatedAt: string | null
  total: number
  limit: number
  nextCursor: string | null
  items: FeedbackItemView[]
  countsByType: Record<FeedbackType, number>
  byTool: FeedbackToolCountView[]
  statusCounts: Record<FeedbackReviewStatus, number>
  skippedItems: number
}

export const FEEDBACK_RANGES = ['hour', 'day', 'week', 'month', 'all', 'custom'] as const
export type FeedbackRange = (typeof FEEDBACK_RANGES)[number]

export interface FeedbackFilters {
  type: FeedbackType | null
  tool: string | null
  status: FeedbackReviewStatus | null
  range: FeedbackRange
  from: string | null
  to: string | null
}

export const DEFAULT_FEEDBACK_FILTERS: FeedbackFilters = {
  type: null,
  tool: null,
  status: null,
  range: 'all',
  from: null,
  to: null,
}

export const FEEDBACK_FILTER_PARAMS = ['type', 'tool', 'status', 'range', 'from', 'to'] as const

export interface FeedbackFiltersInput {
  type?: string | null
  tool?: string | null
  status?: string | null
  range?: string | null
  from?: string | null
  to?: string | null
}

export type FeedbackErrorState = 'forbidden' | 'missing' | 'invalid' | 'failed'
export type FeedbackReviewErrorState = 'forbidden' | 'invalid' | 'not_found' | 'failed'

export const FEEDBACK_PAGE_LIMIT = 50
export const FEEDBACK_MESSAGE_LIMIT = 240
export const FEEDBACK_TOOL_COUNTS_LIMIT = 50
export const FEEDBACK_TOOL_LIMIT = 120

function nonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function isFeedbackType(value: unknown): value is FeedbackType {
  return typeof value === 'string' && (FEEDBACK_TYPES as readonly string[]).includes(value)
}

export function isFeedbackReviewStatus(value: unknown): value is FeedbackReviewStatus {
  return typeof value === 'string' && (FEEDBACK_REVIEW_STATUSES as readonly string[]).includes(value)
}

/** Collapse whitespace and cap the message so a list row never grows unbounded. */
export function shortenFeedbackMessage(raw: string, limit = FEEDBACK_MESSAGE_LIMIT): string {
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (clean.length <= limit) return clean
  return `${clean.slice(0, Math.max(0, limit - 1)).trimEnd()}…`
}

function queryParams(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
}

function isFeedbackRange(value: unknown): value is FeedbackRange {
  return typeof value === 'string' && (FEEDBACK_RANGES as readonly string[]).includes(value)
}

function cleanTool(value: string | null | undefined): string | null {
  if (!value) return null
  const clean = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, FEEDBACK_TOOL_LIMIT)
  return clean || null
}

function normalizeIso(value: string | null | undefined): string | null {
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

/** Normalize the URL/UI filters and fall back to `all` for an invalid range. */
export function normalizeFeedbackFilters(filters: FeedbackFiltersInput): FeedbackFilters {
  const type = isFeedbackType(filters.type) ? filters.type : null
  const tool = cleanTool(filters.tool)
  const status = isFeedbackReviewStatus(filters.status) ? filters.status : null
  let range: FeedbackRange = isFeedbackRange(filters.range) ? filters.range : 'all'
  let from: string | null = null
  let to: string | null = null
  if (range === 'custom') {
    from = normalizeIso(filters.from)
    to = normalizeIso(filters.to)
    if (!from || !to || Date.parse(from) > Date.parse(to)) {
      range = 'all'
      from = null
      to = null
    }
  }
  return { type, tool, status, range, from, to }
}

/** Read filters from a query string; unknown values fall back to the defaults. */
export function parseFeedbackFilters(search: string): FeedbackFilters {
  const params = queryParams(search)
  return normalizeFeedbackFilters({
    type: params.get('type'),
    tool: params.get('tool'),
    status: params.get('status'),
    range: params.get('range'),
    from: params.get('from'),
    to: params.get('to'),
  })
}

/** True when at least one non-default filter is active. */
export function hasActiveFeedbackFilters(filters: FeedbackFilters): boolean {
  const clean = normalizeFeedbackFilters(filters)
  return clean.type !== null || clean.tool !== null || clean.status !== null || clean.range !== 'all'
}

/**
 * Write filters onto an existing query string. Default values disappear, and
 * parameters owned by other parts of the console (`view`, `lang`, `q`, `tab`)
 * stay in place.
 */
export function composeFeedbackFiltersUrl(search: string, filters: FeedbackFilters): string {
  const clean = normalizeFeedbackFilters(filters)
  const params = queryParams(search)
  for (const name of FEEDBACK_FILTER_PARAMS) params.delete(name)
  if (clean.type) params.set('type', clean.type)
  if (clean.tool) params.set('tool', clean.tool)
  if (clean.status) params.set('status', clean.status)
  if (clean.range !== 'all') {
    params.set('range', clean.range)
    if (clean.range === 'custom' && clean.from && clean.to) {
      params.set('from', clean.from)
      params.set('to', clean.to)
    }
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export function feedbackRequestPath(
  cursor?: string | null,
  filters: FeedbackFilters = DEFAULT_FEEDBACK_FILTERS,
): string {
  const clean = normalizeFeedbackFilters(filters)
  const params = new URLSearchParams()
  params.set('limit', String(FEEDBACK_PAGE_LIMIT))
  if (clean.type) params.set('type', clean.type)
  if (clean.tool) params.set('tool', clean.tool)
  if (clean.status) params.set('status', clean.status)
  if (clean.range !== 'all') {
    params.set('range', clean.range)
    if (clean.range === 'custom' && clean.from && clean.to) {
      params.set('from', clean.from)
      params.set('to', clean.to)
    }
  }
  if (cursor) params.set('cursor', cursor)
  return `/api/feedback?${params.toString()}`
}

/** R117: POST target for one feedback review transition. */
export function feedbackReviewPath(id: string): string {
  return `/api/feedback/${encodeURIComponent(id)}/review`
}

function emptyTypeCounts(): Record<FeedbackType, number> {
  const counts = {} as Record<FeedbackType, number>
  for (const type of FEEDBACK_TYPES) counts[type] = 0
  return counts
}

function emptyStatusCounts(): Record<FeedbackReviewStatus, number> {
  return { new: 0, reviewed: 0, quarantined: 0 }
}

function readCounts(
  raw: unknown,
  items: FeedbackItemView[],
): { countsByType: Record<FeedbackType, number>; byTool: FeedbackToolCountView[] } {
  const countsByType = emptyTypeCounts()
  const source = recordOf(raw)
  const rawByType = source ? recordOf(source.byType) : null
  const rawByTool = source ? recordOf(source.byTool) : null

  if (rawByType) {
    for (const type of FEEDBACK_TYPES) {
      countsByType[type] = nonNegativeInt(rawByType[type])
    }
  } else {
    for (const item of items) countsByType[item.type] += 1
  }

  const toolMap = new Map<string, number>()
  if (rawByTool) {
    for (const [rawTool, rawCount] of Object.entries(rawByTool)) {
      const tool = rawTool.trim()
      if (!tool) continue
      const count = nonNegativeInt(rawCount)
      if (count > 0) toolMap.set(tool, count)
    }
  } else {
    for (const item of items) {
      const tool = item.tool ?? 'unspecified'
      toolMap.set(tool, (toolMap.get(tool) ?? 0) + 1)
    }
  }

  const byTool = Array.from(toolMap.entries())
    .map(([tool, count]) => ({ tool, count }))
    .sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool))
    .slice(0, FEEDBACK_TOOL_COUNTS_LIMIT)

  return { countsByType, byTool }
}

function readStatusCounts(raw: unknown, items: FeedbackItemView[]): Record<FeedbackReviewStatus, number> {
  const counts = emptyStatusCounts()
  const source = recordOf(raw)
  if (source) {
    for (const status of FEEDBACK_REVIEW_STATUSES) counts[status] = nonNegativeInt(source[status])
    return counts
  }
  for (const item of items) counts[item.reviewStatus] += 1
  return counts
}

/** Parse one safe feedback item row; returns null for malformed rows. */
export function parseFeedbackItem(raw: unknown): FeedbackItemView | null {
  const row = recordOf(raw)
  if (!row) return null
  const id = typeof row.id === 'string' ? row.id.trim() : ''
  const ts = typeof row.ts === 'string' ? row.ts.trim() : ''
  const message = typeof row.message === 'string' ? shortenFeedbackMessage(row.message) : ''
  if (!id || !ts || !Number.isFinite(Date.parse(ts)) || !isFeedbackType(row.type) || !message) {
    return null
  }
  const tool = typeof row.tool === 'string' && row.tool.trim() ? row.tool.trim() : null
  const reviewStatus = isFeedbackReviewStatus(row.reviewStatus) ? row.reviewStatus : 'new'
  const suspicious = row.suspicious === true
  return { id, ts, type: row.type, tool, message, reviewStatus, suspicious }
}

/**
 * Parse a response from GET /api/feedback. Returns null when the body is not a
 * readable page; malformed item rows are skipped individually.
 */
export function parseFeedbackPage(raw: unknown): FeedbackPageView | null {
  const source = recordOf(raw)
  if (!source) return null
  if (source.ok === false) return null
  if (!Array.isArray(source.items)) return null

  const items: FeedbackItemView[] = []
  let skippedItems = 0
  for (const entry of source.items) {
    const item = parseFeedbackItem(entry)
    if (!item) {
      skippedItems += 1
      continue
    }
    items.push(item)
  }

  const { countsByType, byTool } = readCounts(source.counts, items)
  const statusCounts = readStatusCounts(source.statusCounts, items)
  const generatedAt =
    typeof source.generatedAt === 'string' && Number.isFinite(Date.parse(source.generatedAt))
      ? source.generatedAt
      : null
  const nextCursor =
    typeof source.nextCursor === 'string' && source.nextCursor.trim() ? source.nextCursor.trim() : null
  const limit = nonNegativeInt(source.limit) || FEEDBACK_PAGE_LIMIT
  const total =
    typeof source.total === 'number' && Number.isFinite(source.total) && source.total >= 0
      ? Math.floor(source.total)
      : items.length

  return {
    generatedAt,
    total,
    limit,
    nextCursor,
    items,
    countsByType,
    byTool,
    statusCounts,
    skippedItems,
  }
}

/** Parse the POST /api/feedback/:id/review success body `{ ok: true, item }`. */
export function parseFeedbackReviewResult(raw: unknown): FeedbackItemView | null {
  const source = recordOf(raw)
  if (!source || source.ok !== true) return null
  return parseFeedbackItem(source.item)
}

/** Map an API/network failure to a view state without throwing. */
export function classifyFeedbackError(error: unknown): FeedbackErrorState {
  const status =
    error && typeof error === 'object' && 'status' in error
      ? (error as { status?: unknown }).status
      : undefined
  if (status === 401 || status === 403) return 'forbidden'
  if (status === 404 || status === 405) return 'missing'
  if (status === 400) return 'invalid'
  return 'failed'
}

/** Map a review POST failure to a readable action error state. */
export function classifyFeedbackReviewError(error: unknown): FeedbackReviewErrorState {
  const status =
    error && typeof error === 'object' && 'status' in error
      ? (error as { status?: unknown }).status
      : undefined
  if (status === 401 || status === 403) return 'forbidden'
  if (status === 400) return 'invalid'
  if (status === 404 || status === 405) return 'not_found'
  return 'failed'
}
