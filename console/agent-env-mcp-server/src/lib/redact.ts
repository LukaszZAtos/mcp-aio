/**
 * R367/R473: one shared redactor for every tool result, error, log line,
 * diagnostic and stored output. URL credentials, query tokens, header values,
 * env secrets and common credential formats are removed before a caller sees
 * them. URLs keep their shape: https://user:***@host/repo.
 */
const SENSITIVE_ENV_NAME =
  /(?:TOKEN|SECRET|PASSWORD|PASSWD|API[_-]?KEY|APIKEY|PRIVATE[_-]?KEY|CREDENTIAL|ACCESS[_-]?KEY|(?:^|_)KEY(?:_|$)|(?:^|_)AUTH(?:_|$))/i

function messageSecrets(extraSecrets: string[] = []): string[] {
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
  return [...values].sort((a, b) => b.length - a.length)
}

const URL_SCHEME = '(?:https?|git\\+https?|ssh|git|ftp|wss?)'
const SENSITIVE_KEY_NAME =
  '(?:(?:[A-Za-z0-9]+[_-])*(?:TOKEN|SECRET|PASSWORD|PASSWD|API[_-]?KEY|APIKEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY|SECRET[_-]?KEY|CLIENT[_-]?SECRET|CREDENTIALS?|AUTH(?:ORIZATION)?)|(?:[A-Za-z0-9]+[_-])+KEY)'

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // Keep the username readable, mask the password/token part.
  { pattern: new RegExp(`(\\b${URL_SCHEME}:\\/\\/)([^/\\s:@]+):([^/\\s@]+)@`, 'gi'), replacement: '$1$2:***@' },
  // A URL whose bare userinfo is already a token (common with GitHub PATs).
  {
    pattern: new RegExp(
      `(\\b${URL_SCHEME}:\\/\\/)((?:gh[pousr]_|github_pat_|xox[baprs]-|AKIA|ASIA|sk-|aenv_)[^/\\s@]+|[^/\\s:@]{20,})@`,
      'g',
    ),
    replacement: '$1***@',
  },
  {
    pattern:
      /([?&#](?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|auth[_-]?token|auth|authorization|api[_-]?key|api-key|apikey|key|secret|client[_-]?secret|password|passwd|pwd|sig|signature|credential|credentials|x-amz-(?:signature|credential|security-token)|private[_-]?token|session[_-]?id|sessionid|session|jwt|bearer|code|csrf|xsrf|csrftoken|x-csrf-token|cookie)=)([^&#\s"'\\]+)/gi,
    replacement: '$1[REDACTED]',
  },
  {
    pattern:
      /(("?(?:proxy-)?authorization"?|"?(?:private-token|x-auth-token|x-api-key|api-key|x-apikey|x-access-token|x-amz-security-token|cookie|set-cookie)"?)\s*[:=]\s*(?:\\?["'])?)(?:(?:Bearer|Basic|Token)\s+)?[^\s"',;}\\\]\[]+/gi,
    replacement: '$1[REDACTED]',
  },
  { pattern: /\baenv_[A-Za-z0-9_-]{12,}\b/g, replacement: '[REDACTED:aenv_token]' },
  { pattern: /\bgithub_pat_[A-Za-z0-9_]{10,}\b/g, replacement: '[REDACTED:github_token]' },
  { pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}\b/g, replacement: '[REDACTED:github_token]' },
  { pattern: /\bxox[baprs]-[A-Za-z0-9-]{8,}\b/g, replacement: '[REDACTED:slack_token]' },
  { pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, replacement: '[REDACTED:aws_key]' },
  { pattern: /\bsk-(?:proj-|or-v1-|ant-api\d+-|live-|test-)?[A-Za-z0-9_-]{12,}\b/g, replacement: '[REDACTED:api_key]' },
  { pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g, replacement: '[REDACTED:google_key]' },
  {
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    replacement: '[REDACTED:jwt]',
  },
  { pattern: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, replacement: '$1[REDACTED]' },
  {
    pattern: /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g,
    replacement: '[REDACTED:private_key]',
  },
  // Quoted key/value assignments, including escaped JSON values.
  {
    pattern: new RegExp(`("?${SENSITIVE_KEY_NAME}"?\\s*[:=]\\s*\\\\?["'])(?!\\[REDACTED|\\*\\*\\*)([^"\\\\\\r\\n]{4,})(\\\\?["'])`, 'gi'),
    replacement: '$1[REDACTED]$3',
  },
  // Unquoted key/value assignments: GITHUB_TOKEN=..., MY_KEY=..., "token": ...
  {
    pattern: new RegExp(`("?${SENSITIVE_KEY_NAME}"?\\s*=\\s*(?:\\\\?["'])?)(?!\\[REDACTED|\\*\\*\\*)([^\\s"'\\x60,;{}\\\\\\]]{6,})`, 'gi'),
    replacement: '$1[REDACTED]',
  },
  // Colon assignments need a longer token-like value so ordinary prose like
  // "agent token: revoke the old token" is not mistaken for a credential.
  {
    pattern: new RegExp(`("?${SENSITIVE_KEY_NAME}"?\\s*:\\s*(?:\\\\?["'])?)(?!\\[REDACTED|\\*\\*\\*)([^\\s"'\\x60,;{}\\\\\\]]{12,})`, 'gi'),
    replacement: '$1[REDACTED]',
  },
]

export function redactText(text: string, extraSecrets: string[] = []): string {
  if (!text) return text
  return redactWithSecrets(text, messageSecrets(extraSecrets))
}

/**
 * R483: extend the shared redactor with personal-data masks for stored lessons.
 * Secrets are removed first by `redactText`; e-mail addresses and phone-like
 * numbers are then replaced with fixed markers so no raw value is stored.
 */
export function redactPersonalData(text: string, extraSecrets: string[] = []): string {
  if (!text) return text
  return redactText(text, extraSecrets)
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED:email]')
    .replace(
      /(?<!\d)(?:\+?48[\s-]?)?(?:\d{3}[\s-]\d{3}[\s-]\d{3}|\d{2}[\s-]\d{3}[\s-]\d{2}[\s-]\d{2}|\+?\d{9,15})(?!\d)/g,
      '[REDACTED:phone]',
    )
}

function redactWithSecrets(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of secrets) {
    if (secret && secret.length >= 6 && out.includes(secret)) {
      out = out.split(secret).join('[REDACTED]')
    }
  }
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement)
  }
  return out
}

/**
 * Redact a tool answer but keep the one fresh `token` field intact.
 *
 * Three tools exist to hand a newly minted secret to its owner: token_create,
 * agent_create and agent_rotate_token. The console redacts every MCP response
 * body, which would erase exactly the value the caller needs. Only the `token`
 * field of those answers is protected; every other secret is still removed.
 */
export function redactTextKeepingFreshToken(text: string, extraSecrets: string[] = []): string {
  const kept: string[] = []
  // A tool answer travels inside JSON-RPC, so its quotes are often escaped.
  const FRESH_FIELD = /((?:\\)?"token(?:\\)?"\s*:\s*(?:\\)?")(aenv_[A-Za-z0-9_-]{12,})((?:\\)?")/g
  const WEBSEC_FIELD = /((?:\\)?"secret(?:\\)?"\s*:\s*(?:\\)?")(whsec_[A-Za-z0-9+/=_-]{16,})((?:\\)?")/g
  const placeholder = text
    .replace(FRESH_FIELD, (match) => {
      kept.push(match)
      return `\u0000fresh${kept.length - 1}\u0000`
    })
    .replace(WEBSEC_FIELD, (match) => {
      kept.push(match)
      return `\u0000fresh${kept.length - 1}\u0000`
    })
  return redactText(placeholder, extraSecrets).replace(/\u0000fresh(\d+)\u0000/g, (_match, index: string) => kept[Number(index)] ?? '')
}

/**
 * R611: redact a `notifications/progress` SSE line while keeping the
 * client-owned `params.progressToken`.
 *
 * The shared redactor masks any `*Token` key with a long value, which also
 * matches the protocol's `progressToken` (and turns a numeric token into
 * invalid JSON). A client that receives a notification without its own token
 * cannot match it to the call and reports no progress (official conformance
 * `tools-call-with-progress`). For a `data:` JSON-RPC `notifications/progress`
 * message this helper swaps the token for a harmless placeholder before the
 * redactor runs and puts the original value back afterwards, so every other
 * field, including the message text, stays redacted. Every other line is
 * passed to the redactor unchanged.
 */
export function redactProgressNotificationLine(
  originalLine: string,
  redact: (text: string) => string,
): string {
  const trimmed = originalLine.trim()
  if (!trimmed.startsWith('data:')) return redact(originalLine)
  let originalMessage: { method?: unknown; params?: unknown }
  try {
    const parsed = JSON.parse(trimmed.slice(5).trim()) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return redact(originalLine)
    originalMessage = parsed as { method?: unknown; params?: unknown }
  } catch {
    return redact(originalLine)
  }
  if (originalMessage.method !== 'notifications/progress') return redact(originalLine)
  const params = originalMessage.params
  if (!params || typeof params !== 'object' || Array.isArray(params)) return redact(originalLine)
  const token = (params as Record<string, unknown>).progressToken
  if (typeof token !== 'string' && typeof token !== 'number') return redact(originalLine)
  const suffix = originalLine.endsWith('\r\n') ? '\r\n' : originalLine.endsWith('\n') ? '\n' : ''
  const masked = { ...originalMessage, params: { ...(params as Record<string, unknown>), progressToken: '__r611_progress__' } }
  const redacted = redact(`data: ${JSON.stringify(masked)}${suffix}`)
  const redactedTrimmed = redacted.trim()
  if (!redactedTrimmed.startsWith('data:')) return redacted
  try {
    const restored = JSON.parse(redactedTrimmed.slice(5).trim()) as { method?: unknown; params?: unknown }
    if (
      restored?.method !== 'notifications/progress' ||
      !restored.params ||
      typeof restored.params !== 'object' ||
      Array.isArray(restored.params)
    ) {
      return redacted
    }
    ;(restored.params as Record<string, unknown>).progressToken = token
    return `data: ${JSON.stringify(restored)}${suffix}`
  } catch {
    return redacted
  }
}

export function redactMessage<T>(value: T, extraSecrets: string[] = []): T {
  // Keep the secret snapshot local to this synchronous traversal. The next
  // response must reflect any credential rotation, even on a catalog cache hit.
  const secrets = messageSecrets(extraSecrets)
  const seen = new WeakSet<object>()

  function walkValue(input: unknown): unknown {
    if (typeof input === 'string') return input ? redactWithSecrets(input, secrets) : input
    if (input === null || typeof input !== 'object') return input
    if (seen.has(input)) return '[Circular]'
    seen.add(input)
    try {
      if (Array.isArray(input)) {
        return input.map((item) => walkValue(item))
      }

      const out: Record<string, unknown> = {}
      for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
        if (
          /^(apiKey|api_key|password|passwd|secret|secretKey|clientSecret|client_secret|privateKey|private_key|passcode|tokenHash|token|accessToken|access_token|refreshToken|refresh_token|authorization|credential|credentials)$/i.test(
            key,
          ) &&
          typeof val === 'string' &&
          val.length > 0
        ) {
          out[key] = '[REDACTED]'
        } else {
          out[key] = walkValue(val)
        }
      }
      return out
    } finally {
      seen.delete(input)
    }
  }

  return walkValue(value) as T
}

export const FRESH_SECRET_TOOLS = new Set(['token_create', 'agent_create', 'agent_rotate_token'])

/**
 * R473: the single result-level filter used by both the context guard and the
 * tracing wrapper. Everything is redacted; only a successful fresh-secret
 * answer keeps the `token` field the caller came for.
 */
export function redactToolResultForTool<T>(
  result: T,
  toolName?: string | null,
  extraSecrets: string[] = [],
): T {
  if (!result || typeof result !== 'object') return result
  const record = result as Record<string, unknown>
  const fresh = toolName !== undefined && toolName !== null && FRESH_SECRET_TOOLS.has(toolName) && record.isError !== true
  if (!fresh) return redactMessage(result, extraSecrets)
  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(record)) {
    if (key === 'content' && Array.isArray(val)) {
      out[key] = val.map((block) => {
        if (
          block &&
          typeof block === 'object' &&
          (block as Record<string, unknown>).type === 'text' &&
          typeof (block as Record<string, unknown>).text === 'string'
        ) {
          return {
            ...(block as Record<string, unknown>),
            text: redactTextKeepingFreshToken((block as Record<string, unknown>).text as string, extraSecrets),
          }
        }
        return redactMessage(block, extraSecrets)
      })
    } else if (key === 'structuredContent' && val && typeof val === 'object' && !Array.isArray(val)) {
      const freshObject: Record<string, unknown> = {}
      for (const [field, item] of Object.entries(val as Record<string, unknown>)) {
        if (
          field === 'token' &&
          typeof item === 'string' &&
          /^aenv_[A-Za-z0-9_-]{12,}$/.test(item)
        ) {
          freshObject[field] = item
        } else {
          freshObject[field] = redactMessage(item, extraSecrets)
        }
      }
      out[key] = freshObject
    } else {
      out[key] = redactMessage(val, extraSecrets)
    }
  }
  return out as T
}

/**
 * Patch stderr once at boot so every log line the console prints, including
 * lines from libraries, passes through the shared redactor before it lands in
 * an operator log or CI output.
 */
export function installStderrRedaction(): void {
  const stream = process.stderr as NodeJS.WriteStream & { __agentEnvRedacted?: boolean }
  if (stream.__agentEnvRedacted) return
  const original = stream.write.bind(stream)
  stream.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    if (typeof chunk === 'string') return original(redactText(chunk), ...(rest as []))
    if (chunk instanceof Uint8Array) {
      return original(Buffer.from(redactText(Buffer.from(chunk).toString('utf8')), 'utf8'), ...(rest as []))
    }
    return original(chunk as string, ...(rest as []))
  }) as typeof stream.write
  stream.__agentEnvRedacted = true
}
