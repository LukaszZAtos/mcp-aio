/**
 * Defensive view model for GET /api/feedback (R78 feedback store).
 *
 * The endpoint returns redacted feedback entries with counters and a keyset
 * cursor. This module never exposes raw `feedback.jsonl` lines: it keeps only
 * the safe display fields (type, tool, shortened message and time) and turns
 * malformed responses into an empty/null result for a readable view state.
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

export interface FeedbackItemView {
  id: string
  ts: string
  type: FeedbackType
  tool: string | null
  message: string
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
  skippedItems: number
}

export type FeedbackErrorState = 'forbidden' | 'missing' | 'invalid' | 'failed'

export const FEEDBACK_PAGE_LIMIT = 50
export const FEEDBACK_MESSAGE_LIMIT = 240
export const FEEDBACK_TOOL_COUNTS_LIMIT = 50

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

/** Collapse whitespace and cap the message so a list row never grows unbounded. */
export function shortenFeedbackMessage(raw: string, limit = FEEDBACK_MESSAGE_LIMIT): string {
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (clean.length <= limit) return clean
  return `${clean.slice(0, Math.max(0, limit - 1)).trimEnd()}…`
}

export function feedbackRequestPath(cursor?: string | null): string {
  const params = new URLSearchParams()
  params.set('limit', String(FEEDBACK_PAGE_LIMIT))
  if (cursor) params.set('cursor', cursor)
  return `/api/feedback?${params.toString()}`
}

function emptyTypeCounts(): Record<FeedbackType, number> {
  const counts = {} as Record<FeedbackType, number>
  for (const type of FEEDBACK_TYPES) counts[type] = 0
  return counts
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
    const row = recordOf(entry)
    if (!row) {
      skippedItems += 1
      continue
    }
    const id = typeof row.id === 'string' ? row.id.trim() : ''
    const ts = typeof row.ts === 'string' ? row.ts.trim() : ''
    const message = typeof row.message === 'string' ? shortenFeedbackMessage(row.message) : ''
    if (!id || !ts || !Number.isFinite(Date.parse(ts)) || !isFeedbackType(row.type) || !message) {
      skippedItems += 1
      continue
    }
    const tool = typeof row.tool === 'string' && row.tool.trim() ? row.tool.trim() : null
    items.push({ id, ts, type: row.type, tool, message })
  }

  const { countsByType, byTool } = readCounts(source.counts, items)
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
    skippedItems,
  }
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
