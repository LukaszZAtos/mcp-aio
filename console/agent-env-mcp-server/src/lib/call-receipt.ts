/**
 * Signed per-call receipt for a policy gate decision (CALL-RECEIPT-1, closing the last
 * open item of phase 2 in `docs/ecc-parity-plan.md`).
 *
 * The outcome ledger records that a rule fired, and the audit bundle signs the whole ledger.
 * Neither answers the question a reviewer actually asks of a single refusal: "prove that this
 * tool, this target and this parameter digest were the ones the gate saw". A bundle is a
 * collection of everything; a receipt is one decision, and it can be pasted into a ticket.
 *
 * Shape of the guarantee: the canonical form of the receipt fields is the thing that is hashed
 * and signed, so any edit to a field changes the digest, and a receipt without a signature is
 * still tamper-evident but not tamper-proof. Both are reported separately by the verifier, so a
 * shadow-mode receipt (unsigned by design: it fires on healthy traffic) never looks broken.
 */
import { createPublicKey, verify as cryptoVerify } from 'node:crypto'

import { canonicalJson, sha256Hex } from './canonical.js'

export const CALL_RECEIPT_VERSION = 1 as const

/** The fields a receipt commits to. Everything here ends up in the digest. */
export interface CallReceiptBody {
  version: typeof CALL_RECEIPT_VERSION
  at: string
  tool: string
  action: string
  ruleId: string
  riskLevel: string
  target: string
  paramsHash: string
  sessionId: string
  agent: string
}

export interface CallReceiptSignature {
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  signature: string
  signedAt: string
}

export interface CallReceipt {
  body: CallReceiptBody
  /** The exact bytes the digest covers; kept so a verifier never re-derives them. */
  canonical: string
  digest: string
  signature?: CallReceiptSignature
}

/** Only the signer the runtime already holds; keeps this module independent of the store. */
export interface ReceiptSigner {
  signCanonicalPayload: (payload: string) => Promise<CallReceiptSignature>
}

export type ReceiptDigestVerdict = 'ok' | 'mismatch' | 'malformed'
export type ReceiptSignatureVerdict = 'valid' | 'invalid' | 'absent' | 'unverifiable'

export function buildCallReceipt(input: {
  at?: string
  tool: string
  action: string
  ruleId: string
  riskLevel: string
  target: string
  paramsHash: string
  sessionId: string
  agent: string
}): CallReceipt {
  const body: CallReceiptBody = {
    version: CALL_RECEIPT_VERSION,
    at: input.at ?? new Date().toISOString(),
    tool: input.tool,
    action: input.action,
    ruleId: input.ruleId,
    riskLevel: input.riskLevel,
    target: input.target,
    paramsHash: input.paramsHash,
    sessionId: input.sessionId,
    agent: input.agent,
  }
  const canonical = canonicalJson(body)
  return { body, canonical, digest: `sha256:${sha256Hex(canonical)}` }
}

/** Signs the digest covering bytes. A signer failure is the caller's to report, not ours to hide. */
export async function signCallReceipt(receipt: CallReceipt, signer: ReceiptSigner): Promise<CallReceipt> {
  const signature = await signer.signCanonicalPayload(receipt.canonical)
  return { ...receipt, signature }
}

export function verifyReceiptDigest(receipt: unknown): {
  verdict: ReceiptDigestVerdict
  expected: string | null
  actual: string | null
} {
  if (!receipt || typeof receipt !== 'object') {
    return { verdict: 'malformed', expected: null, actual: null }
  }
  const candidate = receipt as Partial<CallReceipt>
  if (!candidate.body || typeof candidate.body !== 'object' || typeof candidate.canonical !== 'string') {
    return { verdict: 'malformed', expected: null, actual: null }
  }
  const expected = typeof candidate.digest === 'string' ? candidate.digest : null
  const actualDigest = `sha256:${sha256Hex(candidate.canonical)}`
  // The canonical text must also be the canonical form of the body it claims to describe,
  // otherwise a caller could hand over a consistent pair that says something else entirely.
  const recomputed = canonicalJson(candidate.body)
  if (!expected) return { verdict: 'mismatch', expected: null, actual: actualDigest }
  if (expected !== actualDigest) return { verdict: 'mismatch', expected, actual: actualDigest }
  if (recomputed !== candidate.canonical) return { verdict: 'mismatch', expected, actual: `sha256:${sha256Hex(recomputed)}` }
  return { verdict: 'ok', expected, actual: actualDigest }
}

export function verifyReceiptSignature(receipt: unknown, publicKeyPem?: string): ReceiptSignatureVerdict {
  if (!receipt || typeof receipt !== 'object') return 'unverifiable'
  const candidate = receipt as Partial<CallReceipt>
  if (!candidate.signature) return 'absent'
  if (typeof candidate.canonical !== 'string') return 'unverifiable'
  const pem = publicKeyPem ?? candidate.signature.publicKeyPem
  if (typeof pem !== 'string' || !pem.includes('BEGIN PUBLIC KEY')) return 'unverifiable'
  try {
    const key = createPublicKey(pem)
    const ok = cryptoVerify(null, Buffer.from(candidate.canonical, 'utf8'), key, Buffer.from(candidate.signature.signature, 'base64url'))
    return ok ? 'valid' : 'invalid'
  } catch {
    return 'unverifiable'
  }
}

/**
 * One verdict for a receipt: digest first, signature second. `ok` means the fields are intact
 * and, when a signature is present, it verifies with the key it carries or the one supplied.
 */
export function verifyCallReceipt(
  receipt: unknown,
  publicKeyPem?: string,
): {
  valid: boolean
  digest: ReceiptDigestVerdict
  signature: ReceiptSignatureVerdict
  expected: string | null
  actual: string | null
} {
  const digest = verifyReceiptDigest(receipt)
  const signature = verifyReceiptSignature(receipt, publicKeyPem)
  return {
    valid: digest.verdict === 'ok' && (signature === 'valid' || signature === 'absent'),
    digest: digest.verdict,
    signature,
    expected: digest.expected,
    actual: digest.actual,
  }
}
