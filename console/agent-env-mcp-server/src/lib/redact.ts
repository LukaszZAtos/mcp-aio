/** R367: URL credentials, query tokens, header values and env secrets are removed as well. */
const SENSITIVE_ENV_NAME = /(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|APIKEY|PRIVATE_KEY|CREDENTIAL)/i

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

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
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
  { pattern: /\baenv_[A-Za-z0-9_-]{12,}\b/g, replacement: '[REDACTED:aenv_token]' },
  { pattern: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, replacement: '$1[REDACTED]' },
  { pattern: /\bsk-(?:proj-|or-v1-|ant-api\d+-)?[A-Za-z0-9_-]{16,}\b/g, replacement: '[REDACTED:api_key]' },
  { pattern: /\bAIza[0-9A-Za-z_-]{25,}\b/g, replacement: '[REDACTED:google_key]' },
  { pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED:github_token]' },
  { pattern: /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/g, replacement: '[REDACTED:slack_token]' },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/g, replacement: '[REDACTED:aws_key]' },
  { pattern: /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g, replacement: '[REDACTED:private_key]' },
  {
    pattern: /((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*["']?)([A-Za-z0-9._~+/=-]{16,})(["']?)/gi,
    replacement: '$1[REDACTED]$3',
  },
]

export function redactText(text: string, extraSecrets: string[] = []): string {
  if (!text) return text
  return redactWithSecrets(text, messageSecrets(extraSecrets))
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
export function redactTextKeepingFreshToken(text: string): string {
  const kept: string[] = []
  // A tool answer travels inside JSON-RPC, so its quotes are often escaped.
  const FRESH_FIELD = /((?:\\)?"token(?:\\)?"\s*:\s*(?:\\)?")(aenv_[A-Za-z0-9_-]{12,})((?:\\)?")/g
  const placeholder = text.replace(FRESH_FIELD, (_match, left: string, token: string, right: string) => {
    kept.push(token)
    return `${left}\u0000fresh${kept.length - 1}\u0000${right}`
  })
  return redactText(placeholder).replace(/\u0000fresh(\d+)\u0000/g, (_match, index: string) => kept[Number(index)] ?? '')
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
        if (/^(apiKey|password|secretKey|passcode|tokenHash)$/i.test(key) && typeof val === 'string' && val.length > 0) {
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
