import { createHash, createPublicKey, timingSafeEqual, verify as cryptoVerify } from 'node:crypto'
import { join } from 'node:path'

import type { EvalRunRecord } from '../store/evals.js'
import type { SnapshotStore } from '../store/snapshots.js'
import { ensureDir, readTextFile, writeFileAtomic } from './fsx.js'
import { withLock } from './lock.js'

const SHA256_RE = /^[a-f0-9]{64}$/i
const MAX_RECEIPTS = 500

export interface EvalReceiptPayload {
  schemaVersion: 1
  runId: string
  suiteId: string
  skillSlug: string | null
  skillVersion: string | null
  passed: boolean
  passRate: number
  totalAssertions: number
  passedAssertions: number
  assertions: Array<{
    assertionId: string
    kind: string
    passed: boolean
    description: string
    evidence: string
  }>
  createdAt: string
}

export interface SignedEvalReceipt {
  payload: EvalReceiptPayload
  digest: string
  signature: {
    algorithm: 'Ed25519'
    keyId: string
    publicKeyFingerprint: string
    publicKeyPem: string
    value: string
    signedAt: string
  }
}

export interface EvalReceiptVerification {
  ok: boolean
  reason: 'ok' | 'invalid_schema' | 'digest_mismatch' | 'signature_invalid'
  digestValid: boolean
  signatureValid: boolean
  computedDigest: string | null
  keyId: string | null
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(',')}}`
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (!SHA256_RE.test(a) || !SHA256_RE.test(b)) return false
  const bufA = Buffer.from(a.toLowerCase(), 'utf8')
  const bufB = Buffer.from(b.toLowerCase(), 'utf8')
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

export async function issueEvalReceipt(
  run: EvalRunRecord,
  signer: Pick<SnapshotStore, 'signCanonicalPayload'>,
  opts?: { skillVersion?: string | null },
): Promise<SignedEvalReceipt> {
  const totalAssertions = Math.max(0, run.totalAssertions)
  const passedAssertions = Math.max(0, Math.min(run.passedAssertions, totalAssertions))
  const passRate = totalAssertions > 0 ? Math.round((passedAssertions / totalAssertions) * 10_000) / 10_000 : run.passed ? 1 : 0

  const payload: EvalReceiptPayload = {
    schemaVersion: 1,
    runId: run.id,
    suiteId: run.suiteId,
    skillSlug: run.skillSlug ?? null,
    skillVersion: opts?.skillVersion ?? run.skillVersion ?? null,
    passed: Boolean(run.passed),
    passRate,
    totalAssertions,
    passedAssertions,
    assertions: (run.assertionOutcomes ?? []).map((a) => ({
      assertionId: a.assertionId,
      kind: a.kind,
      passed: Boolean(a.passed),
      description: a.description.slice(0, 240),
      evidence: a.evidence.slice(0, 240),
    })),
    createdAt: run.createdAt,
  }

  const canonical = canonicalJson(payload)
  const digest = sha256Hex(canonical)
  const stamp = await signer.signCanonicalPayload(canonical)

  return {
    payload,
    digest,
    signature: {
      algorithm: 'Ed25519',
      keyId: stamp.keyId,
      publicKeyFingerprint: stamp.publicKeyFingerprint,
      publicKeyPem: stamp.publicKeyPem,
      value: stamp.signature,
      signedAt: stamp.signedAt,
    },
  }
}

export function verifyEvalReceipt(raw: unknown): EvalReceiptVerification {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      reason: 'invalid_schema',
      digestValid: false,
      signatureValid: false,
      computedDigest: null,
      keyId: null,
    }
  }

  const receipt = raw as Partial<SignedEvalReceipt>
  const payload = receipt.payload
  const sig = receipt.signature
  if (
    !payload ||
    typeof payload !== 'object' ||
    payload.schemaVersion !== 1 ||
    typeof payload.runId !== 'string' ||
    typeof payload.suiteId !== 'string' ||
    typeof payload.passRate !== 'number' ||
    !Array.isArray(payload.assertions) ||
    typeof receipt.digest !== 'string' ||
    !sig ||
    typeof sig !== 'object' ||
    sig.algorithm !== 'Ed25519' ||
    typeof sig.publicKeyPem !== 'string' ||
    typeof sig.value !== 'string' ||
    typeof sig.keyId !== 'string'
  ) {
    return {
      ok: false,
      reason: 'invalid_schema',
      digestValid: false,
      signatureValid: false,
      computedDigest: null,
      keyId: null,
    }
  }

  const canonical = canonicalJson(payload)
  const computedDigest = sha256Hex(canonical)
  const digestValid = constantTimeHexEqual(receipt.digest, computedDigest)
  if (!digestValid) {
    return {
      ok: false,
      reason: 'digest_mismatch',
      digestValid: false,
      signatureValid: false,
      computedDigest,
      keyId: sig.keyId,
    }
  }

  let signatureValid = false
  try {
    signatureValid = cryptoVerify(
      null,
      Buffer.from(canonical, 'utf8'),
      createPublicKey(sig.publicKeyPem),
      Buffer.from(sig.value, 'base64url'),
    )
  } catch {
    signatureValid = false
  }

  return {
    ok: signatureValid,
    reason: signatureValid ? 'ok' : 'signature_invalid',
    digestValid: true,
    signatureValid,
    computedDigest,
    keyId: sig.keyId,
  }
}

interface ReceiptsFileShape {
  version: 1
  receipts: Record<string, SignedEvalReceipt>
}

export class EvalReceiptStore {
  private readonly filePath: string
  private readonly locksDir: string

  constructor(private readonly homeDir: string) {
    this.filePath = join(homeDir, 'eval-receipts.json')
    this.locksDir = join(homeDir, '.locks')
  }

  private async loadUnlocked(): Promise<Record<string, SignedEvalReceipt>> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return {}
    try {
      const parsed = JSON.parse(raw) as Partial<ReceiptsFileShape>
      return parsed.receipts && typeof parsed.receipts === 'object' && !Array.isArray(parsed.receipts)
        ? parsed.receipts
        : {}
    } catch {
      return {}
    }
  }

  async get(runId: string): Promise<SignedEvalReceipt | null> {
    const receipts = await this.loadUnlocked()
    return receipts[runId] ?? null
  }

  async list(limit = 50): Promise<SignedEvalReceipt[]> {
    const receipts = Object.values(await this.loadUnlocked())
    receipts.sort((a, b) => b.signature.signedAt.localeCompare(a.signature.signedAt))
    return receipts.slice(0, Math.max(1, Math.min(limit, 200)))
  }

  async save(receipt: SignedEvalReceipt): Promise<void> {
    await withLock(this.locksDir, 'eval-receipts', async () => {
      await ensureDir(this.homeDir)
      const receipts = await this.loadUnlocked()
      receipts[receipt.payload.runId] = receipt
      const keys = Object.keys(receipts)
      if (keys.length > MAX_RECEIPTS) {
        const sorted = keys.sort((a, b) =>
          (receipts[a]?.signature.signedAt ?? '').localeCompare(receipts[b]?.signature.signedAt ?? ''),
        )
        for (const oldKey of sorted.slice(0, keys.length - MAX_RECEIPTS)) {
          delete receipts[oldKey]
        }
      }
      const doc: ReceiptsFileShape = { version: 1, receipts }
      await writeFileAtomic(this.filePath, `${JSON.stringify(doc, null, 2)}\n`)
    })
  }
}
