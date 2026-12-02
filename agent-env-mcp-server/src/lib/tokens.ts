/**
 * Token accounting for tool results.
 *
 * The server cannot run the caller's tokenizer, so it measures the text it
 * actually returned and estimates tokens from characters. Four characters per
 * token is the usual average for English prose, code and JSON; short JSON keys
 * and punctuation are heavier, so the real count is often 10-25% higher. Every
 * number produced here is labelled an estimate, and is meant for comparing
 * calls and spotting waste, not for billing.
 */
export const CHARS_PER_TOKEN = 4

export interface TokenMeasurement {
  chars: number
  tokens: number
}

export function estimateTokens(chars: number): number {
  return Math.ceil(Math.max(0, chars) / CHARS_PER_TOKEN)
}

/** Characters of text in a tool result, ignoring attachments and other block types. */
export function textChars(result: unknown): number {
  if (typeof result !== 'object' || result === null) return 0
  const content = (result as { content?: unknown }).content
  if (!Array.isArray(content)) return 0
  let chars = 0
  for (const block of content) {
    if (typeof block !== 'object' || block === null) continue
    if ((block as { type?: unknown }).type !== 'text') continue
    const text = (block as { text?: unknown }).text
    if (typeof text === 'string') chars += text.length
  }
  return chars
}

export function measureResult(result: unknown): TokenMeasurement {
  const chars = textChars(result)
  return { chars, tokens: estimateTokens(chars) }
}

/** 1234 -> "1.2k", for reports and the dashboard. */
export function formatTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens)
  if (tokens < 100_000) return `${(tokens / 1000).toFixed(1)}k`
  return `${Math.round(tokens / 1000)}k`
}
