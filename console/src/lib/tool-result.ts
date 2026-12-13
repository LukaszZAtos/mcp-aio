import { t } from './i18n'
/**
 * The error body every tool returns: `{ ok: false, code, message, hint }`.
 * The console reads it instead of printing raw JSON, so an operator sees the
 * code, the message and the next step.
 */
export interface ToolErrorView {
  code: string
  message: string
  hint: string | null
}

/**
 * Turn a tool output string into a readable error, or `null` when the output is
 * not an error body (success payloads, plain text from an older tool).
 */
export function parseToolError(output: string | null | undefined): ToolErrorView | null {
  if (!output || typeof output !== 'string') return null
  const trimmed = output.trim()
  if (!trimmed.startsWith('{')) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const body = parsed as Record<string, unknown>
  if (body.ok !== false) return null
  const code = typeof body.code === 'string' && body.code.trim() ? body.code.trim() : 'TOOL_ERROR'
  const rawMessage = typeof body.message === 'string' && body.message.trim() ? body.message.trim() : t('http.toolErrorNoMessage')
  // The message keeps the `CODE: ` prefix for older log readers; the card shows
  // the code in its own badge, so the prefix is removed here.
  const message = rawMessage.startsWith(`${code}:`) ? rawMessage.slice(code.length + 1).trim() : rawMessage
  const hint = typeof body.hint === 'string' && body.hint.trim() ? body.hint.trim() : null
  return { code, message, hint }
}
