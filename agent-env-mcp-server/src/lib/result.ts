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
  return ok(JSON.stringify(value))
}

/** Actionable failures: the text tells the agent what to change next. */
export function fail(message: string, hint?: string): ToolResult {
  return {
    content: [{ type: 'text', text: `Error: ${message}${hint ? `\n\n${hint}` : ''}` }],
    isError: true,
  }
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

export interface CappedText {
  text: string
  truncated: boolean
  originalChars: number
}

/** Keeps the head and the tail so an agent still sees how output ended. */
export function capText(text: string, limit: number): CappedText {
  if (text.length <= limit) return { text, truncated: false, originalChars: text.length }
  const half = Math.floor((limit - 80) / 2)
  const head = text.slice(0, half)
  const tail = text.slice(text.length - half)
  return {
    text: `${head}\n\n... [${text.length - half * 2} characters truncated] ...\n\n${tail}`,
    truncated: true,
    originalChars: text.length,
  }
}
