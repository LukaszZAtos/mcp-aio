import {
  FEEDBACK_REVIEW_STATUSES,
  FEEDBACK_TYPES,
  type FeedbackQuery,
  type FeedbackReviewStatus,
  type FeedbackType,
} from '../../agent-env-mcp-server/src/store/feedback.js'

/**
 * Parse GET /api/feedback query parameters.
 *
 * R117 adds the read-only `status` filter (`new`, `reviewed`, `quarantined`);
 * `reviewStatus` is accepted as an alias. Invalid values return 400 with a
 * readable error, matching the existing type/range validation.
 */
export function parseFeedbackQuery(
  query: Record<string, unknown>,
  now = Date.now(),
): { ok: true; query: FeedbackQuery; cursor: string | null } | { ok: false; error: string } {
  const single = (value: unknown): string | undefined => {
    const raw = Array.isArray(value) ? value[0] : value
    return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined
  }
  const rawType = single(query.type)
  if (rawType && !(FEEDBACK_TYPES as readonly string[]).includes(rawType)) {
    return { ok: false, error: `type must be one of ${FEEDBACK_TYPES.join(', ')}` }
  }
  const rawStatus = single(query.status) ?? single(query.reviewStatus)
  if (rawStatus && !(FEEDBACK_REVIEW_STATUSES as readonly string[]).includes(rawStatus)) {
    return { ok: false, error: `status must be one of ${FEEDBACK_REVIEW_STATUSES.join(', ')}` }
  }
  const rangeRaw = single(query.range) ?? 'all'
  if (!['hour', 'day', 'week', 'month', 'all', 'custom'].includes(rangeRaw)) {
    return { ok: false, error: 'range must be hour, day, week, month, all or custom' }
  }
  let fromMs: number | undefined
  let toMs: number | undefined
  if (rangeRaw === 'custom') {
    const fromRaw = single(query.from)
    const toRaw = single(query.to)
    toMs = toRaw ? Date.parse(toRaw) : now
    fromMs = fromRaw ? Date.parse(fromRaw) : Number.NaN
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      return { ok: false, error: 'custom range needs valid from and to dates' }
    }
    if ((fromMs as number) > (toMs as number)) {
      return { ok: false, error: 'from must not be after to' }
    }
  }
  const rawLimit = Number.parseInt(String(single(query.limit) ?? '50'), 10)
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50
  return {
    ok: true,
    query: {
      ...(rawType ? { type: rawType as FeedbackType } : {}),
      ...(single(query.tool) ? { tool: single(query.tool) } : {}),
      ...(rawStatus ? { reviewStatus: rawStatus as FeedbackReviewStatus } : {}),
      range: rangeRaw as FeedbackQuery['range'],
      ...(fromMs !== undefined ? { fromMs } : {}),
      ...(toMs !== undefined ? { toMs } : {}),
      limit,
    },
    cursor: single(query.cursor) ?? null,
  }
}
