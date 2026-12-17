import { FEEDBACK_TYPES, type FeedbackQuery, type FeedbackType } from '../../agent-env-mcp-server/src/store/feedback.js'

/**
 * Query parser for GET /api/feedback. Mirrors the audit endpoint style:
 * filters `type` and `tool`, a preset `range`, a limit and a keyset cursor.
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
      range: rangeRaw as FeedbackQuery['range'],
      ...(fromMs !== undefined ? { fromMs } : {}),
      ...(toMs !== undefined ? { toMs } : {}),
      limit,
    },
    cursor: single(query.cursor) ?? null,
  }
}
