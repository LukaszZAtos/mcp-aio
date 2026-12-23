import { redactMessage, redactText, redactTextKeepingFreshToken } from './redact.js'
import { safeHead, safeTail } from './text-safety.js'

export interface TextBlock {
  type: 'text'
  text: string
}

export interface ToolResult {
  /** The SDK's CallToolResult is open-ended, so an index signature keeps ours assignable. */
  [key: string]: unknown
  content: TextBlock[]
  isError?: boolean
}

export function ok(text: string): ToolResult {
  return { content: [{ type: 'text', text }] }
}

export function okJson(value: unknown): ToolResult {
  // Compact on purpose: indentation is whitespace the model pays for on every
  // call and never needs. Parsing is unaffected.
  return ok(JSON.stringify(redactMessage(value)))
}

/** The single fresh-token answer (token_create) keeps its aenv_ value. */
export function okJsonFreshSecret(value: unknown): ToolResult {
  return ok(redactTextKeepingFreshToken(JSON.stringify(value)))
}

/** Actionable failures: the text tells the agent what to change next. */
export function fail(message: string, hint?: string): ToolResult {
  return {
    content: [{ type: 'text', text: `Error: ${redactText(message)}${hint ? `\n\n${redactText(hint)}` : ''}` }],
    isError: true,
  }
}

export function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return redactText(message)
}

export interface CappedText {
  text: string
  truncated: boolean
  originalChars: number
}

/** Keeps the head and the tail so an agent still sees how output ended. */
export function capText(text: string, limit: number): CappedText {
  if (text.length <= limit) return { text, truncated: false, originalChars: text.length }
  const half = Math.max(0, Math.floor((limit - 80) / 2))
  const head = safeHead(text, half)
  const tail = safeTail(text, half)
  return {
    text: `${head}\n\n... [${Math.max(0, text.length - head.length - tail.length)} characters truncated; cap ${limit} chars, total ${text.length} chars] ...\n\n${tail}`,
    truncated: true,
    originalChars: text.length,
  }
}
