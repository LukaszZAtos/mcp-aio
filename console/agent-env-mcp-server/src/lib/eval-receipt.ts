/**
 * Signed evaluation receipt (EVAL-RECEIPT-1, phase 3 of `docs/ecc-parity-plan.md`).
 *
 * A golden run living in `golden/runs.jsonl` is a claim about a skill, written by the process that
 * also grades the skill. Whoever reads it later has to trust both the file and the grader. A
 * receipt moves the claim out of that circle: it commits to the run record by digest, names the
 * assertions, and carries an Ed25519 signature, so a receipt in a ticket can be checked without
 * the home directory, the store, or the key that issued it.
 *
 * Two digests, on purpose:
 *   - `runDigest` is the sha256 of the canonical form of the stored run, so an edited run (a task
 *     flipped from failed to passed) stops matching its receipt;
 *   - `digest` is the sha256 of the receipt body itself, so an edited receipt stops matching its
 *     own signature.
 * Verification reports them separately, because "the receipt is intact but the run changed" and
 * "the receipt was edited" are different incidents.
 */
import { createPublicKey, verify as cryptoVerify } from 'node:crypto'

import { canonicalJson, sha256Hex } from './canonical.js'

export const EVAL_RECEIPT_VERSION = 1 as const

export interface EvalReceiptAssertion {
  id: string
  passed: boolean
  /** How the assertion ended, hashed: the detail can be long, and the receipt must stay small. */
  detailDigest: string
}

export interface EvalReceiptBody {
  version: typeof EVAL_RECEIPT_VERSION
  runId: string
  at: string
  label: string
  scope: { skillSlug: string | null; skillVersion: string | null; model: string | null }
  total: number
  passed: number
  failed: number
  /** Share of passing assertions, 0..1, rounded to four decimals so two runs compare cleanly. */
  passRate: number
  assertions: EvalReceiptAssertion[]
  /** sha256 of the canonical stored run this receipt is about. */
  runDigest: string
}

export interface EvalReceiptSignature {
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  signature: string
  signedAt: string
}

export interface EvalReceipt {
  body: EvalReceiptBody
  canonical: string
  digest: string
  signature?: EvalReceiptSignature
}

export interface EvalReceiptSigner {
  signCanonicalPayload: (payload: string) => Promise<EvalReceiptSignature>
}

/** The subset of a stored run a receipt needs; keeps this module free of the store types. */
export interface EvalRunLike {
  id: string
  at: string
  label: string
  scope: { skillSlug?: string | null; skillVersion?: string | null; model?: string | null }
  total: number
  passed: number
  failed: number
  passRate: number
  tasks: Array<{ id: string; passed: boolean; durationMs: number; detail: string }>
}

function roundRate(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(value * 10_000) / 10_000
}

export function buildEvalReceipt(run: EvalRunLike): EvalReceipt {
  const body: EvalReceiptBody = {
    version: EVAL_RECEIPT_VERSION,
    runId: run.id,
    at: run.at,
    label: run.label,
    scope: {
      skillSlug: run.scope.skillSlug ?? null,
      skillVersion: run.scope.skillVersion ?? null,
      model: run.scope.model ?? null,
    },
    total: run.total,
    passed: run.passed,
    failed: run.failed,
    passRate: roundRate(run.passRate),
    assertions: run.tasks.map((task) => ({
      id: task.id,
      passed: task.passed === true,
      detailDigest: `sha256:${sha256Hex(task.detail ?? '')}`,
    })),
    runDigest: `sha256:${sha256Hex(canonicalJson(run as unknown as Record<string, unknown>))}`,
  }
  const canonical = canonicalJson(body)
  return { body, canonical, digest: `sha256:${sha256Hex(canonical)}` }
}

export async function signEvalReceipt(receipt: EvalReceipt, signer: EvalReceiptSigner): Promise<EvalReceipt> {
  const signature = await signer.signCanonicalPayload(receipt.canonical)
  return { ...receipt, signature }
}

export type EvalReceiptVerdict = 'ok' | 'mismatch' | 'malformed'

export function verifyEvalReceiptDigest(receipt: unknown): {
  verdict: EvalReceiptVerdict
  expected: string | null
  actual: string | null
} {
  if (!receipt || typeof receipt !== 'object') return { verdict: 'malformed', expected: null, actual: null }
  const candidate = receipt as Partial<EvalReceipt>
  if (!candidate.body || typeof candidate.body !== 'object' || typeof candidate.canonical !== 'string') {
    return { verdict: 'malformed', expected: null, actual: null }
  }
  const expected = typeof candidate.digest === 'string' ? candidate.digest : null
  const actual = `sha256:${sha256Hex(candidate.canonical)}`
  if (!expected) return { verdict: 'mismatch', expected: null, actual }
  if (expected !== actual) return { verdict: 'mismatch', expected, actual }
  const recomputed = canonicalJson(candidate.body)
  if (recomputed !== candidate.canonical) {
    return { verdict: 'mismatch', expected, actual: `sha256:${sha256Hex(recomputed)}` }
  }
  return { verdict: 'ok', expected, actual }
}

export type EvalReceiptSignatureVerdict = 'valid' | 'invalid' | 'absent' | 'unverifiable'

export function verifyEvalReceiptSignature(receipt: unknown, publicKeyPem?: string): EvalReceiptSignatureVerdict {
  if (!receipt || typeof receipt !== 'object') return 'unverifiable'
  const candidate = receipt as Partial<EvalReceipt>
  if (!candidate.signature) return 'absent'
  if (typeof candidate.canonical !== 'string') return 'unverifiable'
  const pem = publicKeyPem ?? candidate.signature.publicKeyPem
  if (typeof pem !== 'string' || !pem.includes('BEGIN PUBLIC KEY')) return 'unverifiable'
  try {
    const ok = cryptoVerify(
      null,
      Buffer.from(candidate.canonical, 'utf8'),
      createPublicKey(pem),
      Buffer.from(candidate.signature.signature, 'base64url'),
    )
    return ok ? 'valid' : 'invalid'
  } catch {
    return 'unverifiable'
  }
}

/** Does the receipt still describe this stored run? The check that catches an edited runs file. */
export function receiptMatchesRun(receipt: unknown, run: EvalRunLike): boolean {
  if (!receipt || typeof receipt !== 'object') return false
  const body = (receipt as Partial<EvalReceipt>).body
  if (!body || typeof body.runDigest !== 'string') return false
  return body.runDigest === `sha256:${sha256Hex(canonicalJson(run as unknown as Record<string, unknown>))}`
}

export function verifyEvalReceipt(
  receipt: unknown,
  options: { publicKeyPem?: string; run?: EvalRunLike } = {},
): {
  valid: boolean
  digest: EvalReceiptVerdict
  signature: EvalReceiptSignatureVerdict
  runMatch: boolean | null
  expected: string | null
  actual: string | null
} {
  const digest = verifyEvalReceiptDigest(receipt)
  const signature = verifyEvalReceiptSignature(receipt, options.publicKeyPem)
  const runMatch = options.run ? receiptMatchesRun(receipt, options.run) : null
  return {
    valid: digest.verdict === 'ok' && (signature === 'valid' || signature === 'absent') && runMatch !== false,
    digest: digest.verdict,
    signature,
    runMatch,
    expected: digest.expected,
    actual: digest.actual,
  }
}
