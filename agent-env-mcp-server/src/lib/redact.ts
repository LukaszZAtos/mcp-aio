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

type SecretPattern = { needle: string; replacement: string }
let patterns: SecretPattern[] = []
let known: RedactionEntry[] = []

/** Longest first, so a secret that contains another is replaced whole. */
function rebuild(entries: RedactionEntry[]): void {
  const unique = new Map<string, string>()
  for (const entry of entries) {
    unique.set(entry.value, entry.name)
  }
  patterns = []
  for (const [value, name] of unique) {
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
  patterns.sort((a, b) => b.needle.length - a.needle.length)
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

/** R367: URL credentials, query tokens, header values and env secrets are removed too. */
const SENSITIVE_ENV_NAME = /(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|APIKEY|PRIVATE_KEY|CREDENTIAL)/i

function messageSecrets(extraSecrets: string[] = []): readonly SecretPattern[] {
  const values = new Set<string>()
  const add = (value: string) => {
    if (!value || value.length < 6) return
    values.add(value)
    values.add(JSON.stringify(value).slice(1, -1))
  }
  for (const secret of extraSecrets) add(secret)
  for (const name of Object.keys(process.env)) {
    if (!SENSITIVE_ENV_NAME.test(name)) continue
    const value = process.env[name]
    if (!value || /^(?:true|false|undefined|null|development|production|test)$/i.test(value)) continue
    add(value)
  }
  // Match a longer credential before replacing a shared prefix.
  if (!values.size) return patterns
  const combined = [...values].map(needle => ({ needle, replacement: '[REDACTED]' }))
  return combined.concat(patterns).sort((a, b) => b.needle.length - a.needle.length)
}

const SANITIZE_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /((?:https|git\+https):\/\/)([^/\s@]+)@/gi, replacement: '$1[REDACTED]@' },
  { pattern: /([a-z][a-z0-9+.-]*:\/\/[^/\s:@]+):([^/\s@]+)@/gi, replacement: '$1:[REDACTED]@' },
  {
    pattern: /([?&](?:access_token|token|auth|authorization|api[_-]?key|apikey|key|secret|password|passwd|sig|signature|credential|x-amz-signature|private_token)=)([^&#\s"'\\]+)/gi,
    replacement: '$1[REDACTED]',
  },
  {
    pattern: /((?:authorization|proxy-authorization|private-token|x-auth-token|x-api-key|api-key|cookie|set-cookie|x-access-token)\s*[:=]\s*(?:\\?["'])?)(?:(?:Bearer|Basic|Token)\s+)?[^\s"',;}\\\]]+/gi,
    replacement: '$1[REDACTED]',
  },
]

export function redactText(text: string, extraSecrets: string[] = []): string {
  if (!text) return text
  return redactWithSecrets(text, messageSecrets(extraSecrets))
}

function redactWithSecrets(text: string, secrets: readonly SecretPattern[]): string {
  let out = text
  for (const pattern of secrets) {
    if (out.includes(pattern.needle)) out = out.split(pattern.needle).join(pattern.replacement)
  }
  for (const { pattern, replacement } of SANITIZE_PATTERNS) {
    out = out.replace(pattern, replacement)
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

/**
 * Applies the filter to every string inside one outbound protocol message: a
 * tool result, a resource read and its contents, a prompt, the metadata of a
 * resources/list or prompts/list answer, a notification. Serialising and
 * re-parsing would do the same work more slowly, so the message is walked and
 * rebuilt instead.
 */
export function redactMessage<T>(value: T): T {
  return walkMessage(value, messageSecrets())
}

function walkMessage<T>(value: T, secrets: readonly SecretPattern[]): T {
  if (typeof value === 'string') return redactWithSecrets(value, secrets) as unknown as T
  if (Array.isArray(value)) return value.map((item) => walkMessage(item, secrets)) as unknown as T
  if (value !== null && typeof value === 'object') {
    // Binary payloads (a screenshot blob) are not text and cannot hold a
    // readable value; leave them byte-identical rather than re-encoding them.
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = walkMessage(item, secrets)
    return out as T
  }
  return value
}

/** Applies redaction to every text block of an MCP tool result. */
export function redactToolResult<T extends RedactableResult | undefined>(result: T): T {
  if (!result || !Array.isArray(result.content)) return result
  const secrets = messageSecrets()
  const content = (result.content as TextBlock[]).map((block) =>
    block && block.type === 'text' && typeof block.text === 'string' ? { ...block, text: redactWithSecrets(block.text, secrets) } : block,
  )
  return { ...result, content }
}

/**
 * stderr is written synchronously, so a refresh that awaited a file read could
 * never run before the line. The secret store installs its synchronous twin
 * here, which stats the store and re-registers only when it changed.
 */
let stderrRefresh: (() => void) | null = null

export function setStderrRefresh(refresh: (() => void) | null): void {
  stderrRefresh = refresh
}

/**
 * Wraps process.stderr.write once at boot: every log line the server prints is
 * filtered, including the ones written by libraries, with the registry brought
 * up to date first so a value stored by another process cannot slip through.
 */
export function installStderrRedaction(): void {
  const stream = process.stderr as NodeJS.WriteStream & { __agentEnvRedacted?: boolean }
  if (stream.__agentEnvRedacted) return
  const original = stream.write.bind(stream)
  stream.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    try {
      stderrRefresh?.()
    } catch {
      // A failed refresh keeps the previous registry; it must never drop a line.
    }
    if (typeof chunk === 'string') return original(redactText(chunk), ...(rest as []))
    if (chunk instanceof Uint8Array) return original(Buffer.from(redactText(Buffer.from(chunk).toString('utf8'))), ...(rest as []))
    return original(chunk as string, ...(rest as []))
  }) as typeof stream.write
  stream.__agentEnvRedacted = true
}
