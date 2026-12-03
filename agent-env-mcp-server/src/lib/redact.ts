/**
 * One place that knows every secret value in memory and replaces it in text on
 * its way out. Tool results, the trace log, server stderr and the dashboard API
 * all pass through here, so a value that reaches the process by mistake cannot
 * reach a transcript.
 *
 * Both the raw value and its JSON-escaped form are matched: a tool result is
 * already serialised JSON by the time it is filtered, so a secret containing a
 * quote or a newline would otherwise slip through escaped.
 */

export interface RedactionEntry {
  name: string
  value: string
}

/**
 * The shortest value the secret store accepts, shared by the store and the
 * filter so the two cannot disagree. Redaction itself replaces any stored
 * value whatever its length; the floor exists because a 3-character string is
 * as likely to be a fragment of ordinary prose as a credential, so replacing
 * it everywhere would corrupt every result while protecting nothing — no real
 * API key is that short. Refusing it at write time is the only honest option:
 * the alternative is a stored value the filter cannot be trusted to catch.
 */
export const MIN_SECRET_LENGTH = 8

let patterns: { needle: string; replacement: string }[] = []
let known: RedactionEntry[] = []

/** Longest first, so a secret that contains another is replaced whole. */
function rebuild(entries: RedactionEntry[]): void {
  const unique = new Map<string, string>()
  for (const entry of entries) {
    if (!entry.value) continue
    unique.set(entry.value, entry.name)
  }
  const sorted = [...unique.entries()].sort((a, b) => b[0].length - a[0].length)
  patterns = []
  for (const [value, name] of sorted) {
    const replacement = `«redacted:${name}»`
    patterns.push({ needle: value, replacement })
    let escaped = ''
    try {
      escaped = JSON.stringify(value).slice(1, -1)
    } catch {
      escaped = ''
    }
    if (escaped && escaped !== value) patterns.push({ needle: escaped, replacement })
  }
}

/**
 * Called at boot and after every write to the secret store. Every value is
 * registered, including one shorter than MIN_SECRET_LENGTH that an older store
 * may still hold: a value the store would now refuse is still redacted rather
 * than silently leaking.
 */
export function setRedactionSecrets(entries: RedactionEntry[]): void {
  known = entries.filter((entry) => entry.value.length > 0)
  rebuild(known)
}

export function redactionSecretNames(): string[] {
  return known.map((entry) => entry.name).sort()
}

export function redactText(text: string): string {
  if (patterns.length === 0 || !text) return text
  let out = text
  for (const pattern of patterns) {
    if (out.includes(pattern.needle)) out = out.split(pattern.needle).join(pattern.replacement)
  }
  return out
}

interface TextBlock {
  type: string
  text?: string
}

export interface RedactableResult {
  content?: unknown
  [key: string]: unknown
}

/** Applies redaction to every text block of an MCP tool result. */
export function redactToolResult<T extends RedactableResult | undefined>(result: T): T {
  if (!result || !Array.isArray(result.content)) return result
  const content = (result.content as TextBlock[]).map((block) =>
    block && block.type === 'text' && typeof block.text === 'string' ? { ...block, text: redactText(block.text) } : block,
  )
  return { ...result, content }
}

/**
 * Wraps process.stderr.write once at boot: every log line the server prints is
 * filtered, including the ones written by libraries.
 */
export function installStderrRedaction(): void {
  const stream = process.stderr as NodeJS.WriteStream & { __agentEnvRedacted?: boolean }
  if (stream.__agentEnvRedacted) return
  const original = stream.write.bind(stream)
  stream.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    if (typeof chunk === 'string') return original(redactText(chunk), ...(rest as []))
    if (chunk instanceof Uint8Array) return original(Buffer.from(redactText(Buffer.from(chunk).toString('utf8'))), ...(rest as []))
    return original(chunk as string, ...(rest as []))
  }) as typeof stream.write
  stream.__agentEnvRedacted = true
}
