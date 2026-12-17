import { redactMessage, redactText } from './redact.js'

export interface ToolTextResult {
  [key: string]: unknown
  isError?: boolean
  content: Array<{ type: 'text'; text: string }>
  structuredContent?: Record<string, unknown>
}

export function okJson(data: unknown, extraSecrets: string[] = []): ToolTextResult {
  const safe = redactMessage(data, extraSecrets)
  const isPlainObject = safe !== null && typeof safe === 'object' && !Array.isArray(safe)
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(safe, null, 2),
      },
    ],
    ...(isPlainObject ? { structuredContent: safe as Record<string, unknown> } : {}),
  }
}

export function fail(message: string, hint?: string, extraSecrets: string[] = []): ToolTextResult {
  const safeMessage = redactText(message, extraSecrets)
  const safeHint = hint ? redactText(hint, extraSecrets) : undefined
  const body = safeHint ? `Error: ${safeMessage}\nHint: ${safeHint}` : `Error: ${safeMessage}`
  return {
    isError: true,
    content: [{ type: 'text', text: body }],
  }
}

export function describeError(error: unknown): string {
  if (error instanceof Error) {
    return redactText(error.message || error.name)
  }
  return redactText(String(error))
}

export function capText(
  text: string,
  maxChars: number,
): { text: string; truncated: boolean; originalChars: number } {
  const originalChars = text.length
  if (originalChars <= maxChars) {
    return { text, truncated: false, originalChars }
  }
  const head = Math.max(100, maxChars - 80)
  return {
    text: `${text.slice(0, head)}\n... [truncated ${originalChars - head} chars]`,
    truncated: true,
    originalChars,
  }
}
