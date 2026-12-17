import { createHash, createPublicKey, constants, timingSafeEqual, verify as cryptoVerify } from 'node:crypto'
import type { JsonWebKey, KeyObject } from 'node:crypto'

/**
 * R122: OAuth 2.1 DPoP (RFC 9449) for ID-JAG tokens.
 *
 * DPoP is opt-in (`AGENT_ENV_OAUTH_DPOP_ENABLED=0` by default). A proof is a
 * compact JWS with `typ: dpop+jwt`, an asymmetric signature and the public
 * `jwk` in the header. The key thumbprint (RFC 7638) becomes the token's
 * `jkt` binding; resource requests must present a fresh proof signed by the
 * same key and carrying `ath` (the access token hash), `htm` and `htu`.
 */

export const DPOP_SIGNING_ALGORITHMS = ['ES256', 'RS256', 'PS256', 'EdDSA'] as const
type DpopAlg = (typeof DPOP_SIGNING_ALGORITHMS)[number]

const ALLOWED_ALGS = new Set<string>(DPOP_SIGNING_ALGORITHMS)
const MAX_PROOF_BYTES = 16_384
const MAX_JTI_LENGTH = 512

function envFlag(name: string, fallback: boolean): boolean {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const value = raw.trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(value)) return true
  if (['0', 'false', 'no', 'off'].includes(value)) return false
  return fallback
}

function envInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

export function dpopEnabled(): boolean {
  return envFlag('AGENT_ENV_OAUTH_DPOP_ENABLED', false)
}

export function dpopRequired(): boolean {
  return envFlag('AGENT_ENV_OAUTH_DPOP_REQUIRED', false)
}

/** Maximum accepted age of a proof's `iat`, in seconds. */
export function dpopProofMaxAgeSeconds(): number {
  return envInt('AGENT_ENV_OAUTH_DPOP_PROOF_MAX_AGE_SECONDS', 300, 1, 86_400)
}

/** Future clock skew allowed for `iat`, in seconds. */
export function dpopClockSkewSeconds(): number {
  return envInt('AGENT_ENV_OAUTH_DPOP_CLOCK_SKEW_SECONDS', 30, 0, 3_600)
}

/** How long a seen proof `jti` stays in the replay cache, in seconds. */
export function dpopJtiTtlSeconds(): number {
  return envInt('AGENT_ENV_OAUTH_DPOP_JTI_TTL_SECONDS', 300, 1, 86_400)
}

/** Maximum serialized size of the public JWK in the proof header. */
export function dpopMaxJwkBytes(): number {
  return envInt('AGENT_ENV_OAUTH_DPOP_MAX_JWK_BYTES', 4096, 128, 65_536)
}

export class DpopError extends Error {
  constructor(
    readonly reason: string,
    readonly jkt?: string,
  ) {
    super(reason)
    this.name = 'DpopError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isBase64Url(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && /^[A-Za-z0-9_-]+$/.test(value)
}

function decodeSegment(segment: string): unknown {
  if (!isBase64Url(segment)) throw new DpopError('malformed')
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as unknown
  } catch {
    throw new DpopError('malformed')
  }
}

function hasPrivateJwkMember(jwk: Record<string, unknown>): boolean {
  return ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'].some((key) => key in jwk)
}

/** RFC 7638 JWK thumbprint (SHA-256, base64url) for the supported key types. */
export function dpopThumbprint(jwk: unknown): string {
  if (!isRecord(jwk)) throw new DpopError('invalid_jwk')
  if (hasPrivateJwkMember(jwk)) throw new DpopError('private_jwk')
  const serialized = JSON.stringify(jwk)
  if (Buffer.byteLength(serialized, 'utf8') > dpopMaxJwkBytes()) throw new DpopError('jwk_too_large')

  let canonical: string
  if (jwk.kty === 'EC') {
    if (jwk.crv !== 'P-256' || !isBase64Url(jwk.x) || !isBase64Url(jwk.y)) throw new DpopError('invalid_jwk')
    canonical = JSON.stringify({ crv: jwk.crv, kty: 'EC', x: jwk.x, y: jwk.y })
  } else if (jwk.kty === 'RSA') {
    if (!isBase64Url(jwk.e) || !isBase64Url(jwk.n)) throw new DpopError('invalid_jwk')
    canonical = JSON.stringify({ e: jwk.e, kty: 'RSA', n: jwk.n })
  } else if (jwk.kty === 'OKP') {
    if (jwk.crv !== 'Ed25519' || !isBase64Url(jwk.x)) throw new DpopError('invalid_jwk')
    canonical = JSON.stringify({ crv: jwk.crv, kty: 'OKP', x: jwk.x })
  } else {
    throw new DpopError('invalid_jwk')
  }
  return createHash('sha256').update(canonical, 'utf8').digest('base64url')
}

function publicKeyFor(jwk: Record<string, unknown>, alg: DpopAlg): KeyObject {
  let key: KeyObject
  try {
    key = createPublicKey({ key: jwk as unknown as JsonWebKey, format: 'jwk' })
  } catch {
    throw new DpopError('invalid_jwk')
  }
  const type = key.asymmetricKeyType
  if (alg === 'EdDSA' && type !== 'ed25519') throw new DpopError('alg_key_mismatch')
  if (alg === 'ES256' && type !== 'ec') throw new DpopError('alg_key_mismatch')
  if ((alg === 'RS256' || alg === 'PS256') && type !== 'rsa') throw new DpopError('alg_key_mismatch')
  return key
}

function verifySignature(alg: DpopAlg, key: KeyObject, signingInput: Buffer, signature: Buffer): boolean {
  try {
    if (alg === 'ES256') {
      return cryptoVerify('sha256', signingInput, { key, dsaEncoding: 'ieee-p1363' }, signature)
    }
    if (alg === 'RS256') {
      return cryptoVerify('RSA-SHA256', signingInput, key, signature)
    }
    if (alg === 'PS256') {
      return cryptoVerify(
        'sha256',
        signingInput,
        { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST },
        signature,
      )
    }
    return cryptoVerify(null, signingInput, key, signature)
  } catch {
    return false
  }
}

export interface DpopValidationInput {
  method: string
  /** Full request URL without query or fragment. */
  url: string
  /** Raw access token; required on resource requests so `ath` is checked. */
  accessToken?: string
  nowMs?: number
}

export interface DpopValidationResult {
  jkt: string
  jti: string
  iat: number
}

/**
 * Validate a DPoP proof JWT and return its key thumbprint and claims.
 * Errors carry only a short machine reason, never the proof or token.
 */
export function validateDpopProof(proof: string, input: DpopValidationInput): DpopValidationResult {
  if (typeof proof !== 'string' || proof.length === 0 || proof.length > MAX_PROOF_BYTES) throw new DpopError('malformed')
  const parts = proof.split('.')
  if (parts.length !== 3 || parts.some((part) => !part)) throw new DpopError('malformed')
  const header = decodeSegment(parts[0])
  const payload = decodeSegment(parts[1])
  if (!isRecord(header) || !isRecord(payload)) throw new DpopError('malformed')
  if (header.typ !== 'dpop+jwt') throw new DpopError('invalid_typ')
  if (typeof header.alg !== 'string' || !ALLOWED_ALGS.has(header.alg)) throw new DpopError('invalid_alg')
  const alg = header.alg as DpopAlg
  if (!isRecord(header.jwk)) throw new DpopError('invalid_jwk')

  let jkt: string
  try {
    jkt = dpopThumbprint(header.jwk)
  } catch (error) {
    throw error instanceof DpopError ? error : new DpopError('invalid_jwk')
  }
  const fail = (reason: string): never => {
    throw new DpopError(reason, jkt)
  }
  const key = publicKeyFor(header.jwk, alg)
  if (!isBase64Url(parts[2])) fail('invalid_signature')
  const signature = Buffer.from(parts[2] as string, 'base64url')
  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8')
  if (!verifySignature(alg, key, signingInput, signature)) fail('invalid_signature')

  const rawJti = payload.jti
  if (typeof rawJti !== 'string' || rawJti.length === 0 || rawJti.length > MAX_JTI_LENGTH) fail('invalid_jti')
  const jti = rawJti as string
  const rawHtm = payload.htm
  if (typeof rawHtm !== 'string' || rawHtm !== input.method.toUpperCase()) fail('invalid_htm')
  const rawHtu = payload.htu
  if (typeof rawHtu !== 'string' || rawHtu !== input.url) fail('invalid_htu')
  const rawIat = payload.iat
  if (typeof rawIat !== 'number' || !Number.isFinite(rawIat)) fail('invalid_iat')
  const iat = rawIat as number
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000)
  if (iat > nowSec + dpopClockSkewSeconds()) fail('iat_in_future')
  if (iat < nowSec - dpopProofMaxAgeSeconds()) fail('proof_expired')

  if (input.accessToken !== undefined) {
    const expected = createHash('sha256').update(input.accessToken, 'utf8').digest('base64url')
    const rawAth = payload.ath
    if (typeof rawAth !== 'string' || rawAth.length !== expected.length) fail('invalid_ath')
    const left = Buffer.from(rawAth as string, 'utf8')
    const right = Buffer.from(expected, 'utf8')
    if (left.length !== right.length || !timingSafeEqual(left, right)) fail('invalid_ath')
  }

  return { jkt, jti, iat }
}

/** Full request URL without query string or fragment, using the public base URL. */
export function dpopRequestUrl(req: { originalUrl?: string; url?: string }, baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '')
  const raw = req.originalUrl || req.url || '/'
  const withoutQuery = raw.split('?')[0].split('#')[0]
  const path = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`
  return `${base}${path}`
}
