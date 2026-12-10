const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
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
  let out = text
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 6 && out.includes(secret)) {
      out = out.split(secret).join('[REDACTED]')
    }
  }
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement)
  }
  return out
}

export function redactMessage<T>(value: T, extraSecrets: string[] = []): T {
  const seen = new WeakSet<object>()

  function walkValue(input: unknown): unknown {
    if (typeof input === 'string') return redactText(input, extraSecrets)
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
