/**
 * Vault-only private repository authentication and URL credential guard.
 * Tokens are resolved solely from SecretStore and injected into request headers,
 * never embedded in URLs, error messages, or logs.
 * Pure ASCII English, zero external dependencies.
 */
import { createHash } from 'node:crypto'

import type { SecretStore } from '../store/secrets.js'
import { fetchGuarded, SsrfBlockedError, validateOutboundUrl } from './ssrf.js'

const SECRET_KEY_RE = /^[A-Za-z0-9._-]{1,80}$/
// Compared after lowercasing and removing separators, so `access-token`,
// `access_token` and `AccessToken` share one entry.
const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'privatetoken',
  'oauthtoken',
  'authtoken',
  'bearer',
  'auth',
  'authorization',
  'apikey',
  'accesskey',
  'secretkey',
  'privatekey',
  'password',
  'passwd',
  'pwd',
  'secret',
  'clientsecret',
  'pat',
  'credential',
  'credentials',
  'sig',
  'signature',
  'sas',
  'sastoken',
  'xamzsecuritytoken',
  'xamzcredential',
  'xamzsignature',
  'xgoogsignature',
  'key',
])

const SENSITIVE_KEY_SUFFIX = /(token|secret|password|passwd|passphrase|apikey|credential|privatekey|accesskey)$/

function isSensitiveQueryKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '')
  return SENSITIVE_QUERY_KEYS.has(normalized) || SENSITIVE_KEY_SUFFIX.test(normalized)
}

export type PrivateRepoAuthScheme = 'bearer' | 'private-token' | 'basic-x-access-token'

export type RepoUrlValidationResult =
  | { ok: true; cleanUrl: string; hostname: string }
  | {
      ok: false
      statusCode: 400
      code: 'invalid_url' | 'url_embedded_credentials' | 'insecure_scheme' | 'ssrf_blocked'
      error: string
    }

export type VaultAuthHeadersResult =
  | {
      ok: true
      cleanUrl: string
      headers: Record<string, string>
      secretValues: string[]
      secretName: string | null
    }
  | {
      ok: false
      statusCode: 400
      code:
        | 'invalid_url'
        | 'url_embedded_credentials'
        | 'insecure_scheme'
        | 'ssrf_blocked'
        | 'invalid_secret_name'
        | 'vault_secret_missing'
      error: string
    }

export type PrivateRepoFetchResult =
  | {
      ok: true
      status: number
      url: string
      content: string
      sha256: string
      bytes: number
      authUsed: boolean
      secretName: string | null
    }
  | {
      ok: false
      statusCode: 400 | 401 | 403 | 404 | 502
      code: string
      error: string
    }

export function scrubSecretsFromText(text: string, secretValues: readonly string[]): string {
  let out = text
  for (const secret of secretValues) {
    if (!secret) continue
    const variants = [
      secret,
      encodeURIComponent(secret),
      Buffer.from(`x-access-token:${secret}`, 'utf8').toString('base64'),
      Buffer.from(secret, 'utf8').toString('base64'),
    ]
    for (const variant of variants) {
      if (variant.length >= 4 && out.includes(variant)) {
        out = out.split(variant).join('[REDACTED_VAULT_SECRET]')
      }
    }
  }
  return out
}

export async function validateRepoUrlNoEmbeddedCredentials(
  rawUrl: string,
): Promise<RepoUrlValidationResult> {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_url',
      error: 'Repository URL is required.',
    }
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_url',
      error: 'Repository URL is not a valid URL.',
    }
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return {
      ok: false,
      statusCode: 400,
      code: 'url_embedded_credentials',
      error:
        'Embedded credentials in repository URLs are forbidden. Store the token in SecretStore and pass secretName instead.',
    }
  }

  for (const key of parsed.searchParams.keys()) {
    if (isSensitiveQueryKey(key)) {
      return {
        ok: false,
        statusCode: 400,
        code: 'url_embedded_credentials',
        error: `Credential query parameter "${key}" is forbidden in repository URLs. Store the token in SecretStore and pass secretName instead.`,
      }
    }
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      statusCode: 400,
      code: 'insecure_scheme',
      error: 'Only https:// repository URLs are allowed for authenticated access.',
    }
  }

  try {
    await validateOutboundUrl(parsed.toString())
  } catch (error) {
    const reason =
      error instanceof SsrfBlockedError
        ? error.message
        : 'Repository URL was rejected by outbound SSRF guard.'
    return {
      ok: false,
      statusCode: 400,
      code: 'ssrf_blocked',
      error: reason,
    }
  }

  return {
    ok: true,
    cleanUrl: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
  }
}

export async function resolveVaultRepoAuthHeaders(input: {
  url: string
  secretName?: string | null
  authScheme?: PrivateRepoAuthScheme
  secrets: Pick<SecretStore, 'get'>
}): Promise<VaultAuthHeadersResult> {
  const urlCheck = await validateRepoUrlNoEmbeddedCredentials(input.url)
  if (!urlCheck.ok) return urlCheck

  const rawSecretName = input.secretName?.trim() || null
  if (!rawSecretName) {
    return {
      ok: true,
      cleanUrl: urlCheck.cleanUrl,
      headers: {},
      secretValues: [],
      secretName: null,
    }
  }

  if (!SECRET_KEY_RE.test(rawSecretName)) {
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_secret_name',
      error: 'SecretStore key name contains invalid characters.',
    }
  }

  const secretValue = await input.secrets.get(rawSecretName)
  if (!secretValue) {
    return {
      ok: false,
      statusCode: 400,
      code: 'vault_secret_missing',
      error: `Secret "${rawSecretName}" is not configured in SecretStore.`,
    }
  }

  const scheme: PrivateRepoAuthScheme = input.authScheme ?? 'bearer'
  const headers: Record<string, string> = {}
  if (scheme === 'private-token') {
    headers['PRIVATE-TOKEN'] = secretValue
  } else if (scheme === 'basic-x-access-token') {
    const encoded = Buffer.from(`x-access-token:${secretValue}`, 'utf8').toString('base64')
    headers.Authorization = `Basic ${encoded}`
  } else {
    headers.Authorization = `Bearer ${secretValue}`
  }

  return {
    ok: true,
    cleanUrl: urlCheck.cleanUrl,
    headers,
    secretValues: [secretValue],
    secretName: rawSecretName,
  }
}

export function buildGitVaultAuthEnv(input: {
  repoOrigin: string
  headerName: string
  headerValue: string
}): Record<string, string> {
  let parsed: URL
  try {
    parsed = new URL(input.repoOrigin.trim())
  } catch {
    throw new Error('Repository origin must be a valid https:// URL.')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Repository origin must use https:// for vault git authentication.')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('Embedded credentials are forbidden in repository origin.')
  }
  if (/[\r\n\0]/.test(input.headerName) || /[\r\n\0]/.test(input.headerValue)) {
    throw new Error('Authentication header contains forbidden control characters.')
  }
  const normalizedName = input.headerName.trim()
  if (!normalizedName || !/^[A-Za-z0-9-]+$/.test(normalizedName)) {
    throw new Error('Authentication header name contains invalid characters.')
  }
  const originKey = `${parsed.origin}/`
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `http.${originKey}.extraHeader`,
    GIT_CONFIG_VALUE_0: `${normalizedName}: ${input.headerValue}`,
  }
}

export async function fetchPrivateRepoSkillText(input: {
  url: string
  secretName?: string | null
  authScheme?: PrivateRepoAuthScheme
  secrets: Pick<SecretStore, 'get'>
  userAgent?: string
  timeoutMs?: number
  maxBytes?: number
  fetcher?: typeof fetchGuarded
}): Promise<PrivateRepoFetchResult> {
  const auth = await resolveVaultRepoAuthHeaders({
    url: input.url,
    secretName: input.secretName,
    authScheme: input.authScheme,
    secrets: input.secrets,
  })
  if (!auth.ok) return auth

  const maxBytes = Math.max(1024, Math.min(input.maxBytes ?? 256 * 1024, 2 * 1024 * 1024))
  const fetcher = input.fetcher ?? fetchGuarded

  try {
    const result = await fetcher(auth.cleanUrl, {
      headers: {
        'user-agent': input.userAgent ?? 'mcp-aio/0.1.75',
        accept: 'text/plain, text/markdown, application/octet-stream, */*',
        ...auth.headers,
      },
      timeoutMs: input.timeoutMs ?? 15_000,
      maxBytes,
    })

    if (new URL(result.finalUrl).protocol !== 'https:') {
      return {
        ok: false,
        statusCode: 502,
        code: 'insecure_final_url',
        error: 'Private repository access was redirected away from https.',
      }
    }
    const status = result.response.status
    if (!result.response.ok) {
      const mappedStatus: 401 | 403 | 404 | 502 =
        status === 401 || status === 403 || status === 404 ? status : 502
      return {
        ok: false,
        statusCode: mappedStatus,
        code: `upstream_http_${status}`,
        error: scrubSecretsFromText(
          `Private repository request failed with HTTP ${status}.`,
          auth.secretValues,
        ),
      }
    }

    const buf = result.body
    if (buf.byteLength > maxBytes) {
      return {
        ok: false,
        statusCode: 502,
        code: 'response_too_large',
        error: `Response exceeded ${maxBytes} bytes.`,
      }
    }
    const content = scrubSecretsFromText(buf.toString('utf8'), auth.secretValues)
    const sha256 = createHash('sha256').update(content, 'utf8').digest('hex')

    return {
      ok: true,
      status,
      url: auth.cleanUrl,
      content,
      sha256,
      bytes: buf.byteLength,
      authUsed: auth.secretName !== null,
      secretName: auth.secretName,
    }
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      statusCode: 502,
      code: 'fetch_failed',
      error: scrubSecretsFromText(rawMsg, auth.secretValues),
    }
  }
}
