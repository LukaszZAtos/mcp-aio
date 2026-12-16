/**
 * R63: small next-step hint attached to a successful JSON tool result.
 *
 * The field is `_meta.next_likely: [{ tool, p, n }]` where p is the share of
 * transitions from the current tool and n is the number of observations. It is
 * carried in the MCP result metadata so the text body, structuredContent and
 * every declared outputSchema stay byte-for-byte unchanged. Error results and
 * input requests are never changed, and a result without a JSON body is skipped.
 */
import type { NextHint } from '../store/usage-learning.js'

interface ResultLike {
  isError?: boolean
  resultType?: string
  content?: Array<{ type?: string; text?: string; [key: string]: unknown }>
  structuredContent?: Record<string, unknown>
  _meta?: Record<string, unknown>
}

function hasJsonBody(result: ResultLike | undefined): boolean {
  if (!result || result.isError || result.resultType === 'input_required') return false
  const content = result.content
  if (!Array.isArray(content)) return false
  for (const block of content) {
    if (!block || block.type !== 'text' || typeof block.text !== 'string') continue
    const trimmed = block.text.trim()
    if (!trimmed || trimmed[0] !== '{') continue
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return true
    } catch {
      // Not JSON: this result cannot carry the field.
    }
  }
  return false
}

/** True when the result is a successful JSON object that can carry the field. */
export function canAttachNextLikely(result: ResultLike | undefined): boolean {
  return hasJsonBody(result)
}

/** Return a copy of the result with the small next_likely field in `_meta`. */
export function attachNextLikelyHint<T extends ResultLike>(result: T, hint: NextHint | null): T & { _meta?: Record<string, unknown> } {
  if (!hint || hint.next_likely.length === 0) return result
  if (!hasJsonBody(result)) return result
  return {
    ...result,
    _meta: { ...(result._meta ?? {}), next_likely: hint.next_likely },
  }
}
