import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  EvalReceiptStore,
  issueEvalReceipt,
  verifyEvalReceipt,
} from '../agent-env-mcp-server/src/lib/eval-receipt.js'
import type { EvalRunRecord } from '../agent-env-mcp-server/src/store/evals.js'
import { SnapshotStore } from '../agent-env-mcp-server/src/store/snapshots.js'

const tempDir = await mkdtemp(join(tmpdir(), 'eval-receipt-'))
try {
  const snapshots = new SnapshotStore(join(tempDir, 'snapshots'), 'test-seed-key')
  await snapshots.init()
  const store = new EvalReceiptStore(tempDir)

  const run: EvalRunRecord = {
    id: 'eval_run_123',
    suiteId: 'suite_smoke',
    suiteName: 'Smoke Suite',
    skillSlug: 'deploy-helper',
    skillVersion: 'v2',
    runId: 'run_abc',
    sessionId: 'sess_1',
    passed: true,
    passedAssertions: 3,
    totalAssertions: 4,
    assertionOutcomes: [
      { assertionId: 'a1', kind: 'output_contains', description: 'Mentions check', passed: true, evidence: 'ok' },
      { assertionId: 'a2', kind: 'output_contains', description: 'Mentions plan', passed: true, evidence: 'ok' },
      { assertionId: 'a3', kind: 'output_contains', description: 'Mentions rollback', passed: true, evidence: 'ok' },
      { assertionId: 'a4', kind: 'output_not_contains', description: 'No secret', passed: false, evidence: 'flagged' },
    ],
    tokensUsed: 500,
    durationMs: 1200,
    stepsUsed: 2,
    createdAt: '2026-12-23T12:00:00.000Z',
  }

  // 1. Issue & verify Ed25519 receipt.
  const receipt = await issueEvalReceipt(run, snapshots)
  assert.equal(receipt.payload.passRate, 0.75)
  assert.equal(receipt.signature.algorithm, 'Ed25519')
  const verified = verifyEvalReceipt(receipt)
  assert.equal(verified.ok, true)
  assert.equal(verified.reason, 'ok')
  assert.equal(verified.digestValid, true)
  assert.equal(verified.signatureValid, true)

  // 2. Persist & reload across simulated restart.
  await store.save(receipt)
  const reloaded = new EvalReceiptStore(tempDir)
  const loaded = await reloaded.get('eval_run_123')
  assert.ok(loaded)
  assert.equal(verifyEvalReceipt(loaded).ok, true)

  // 3. Tamper payload without updating digest -> digest_mismatch.
  const tamperedDigest = {
    ...receipt,
    payload: { ...receipt.payload, passRate: 1 },
  }
  const vDigest = verifyEvalReceipt(tamperedDigest)
  assert.equal(vDigest.ok, false)
  assert.equal(vDigest.reason, 'digest_mismatch')

  // 4. Tamper payload AND recompute digest without re-signing -> signature_invalid.
  const fakePayload = { ...receipt.payload, passRate: 1 }
  const keys = Object.keys(fakePayload).sort()
  const canonical = `{${keys
    .map((k) => {
      const val = (fakePayload as Record<string, unknown>)[k]
      if (Array.isArray(val)) {
        return `${JSON.stringify(k)}:[${val.map((item) => {
          const ik = Object.keys(item as Record<string, unknown>).sort()
          return `{${ik.map((c) => `${JSON.stringify(c)}:${JSON.stringify((item as Record<string, unknown>)[c])}`).join(',')}}`
        }).join(',')}]`
      }
      return `${JSON.stringify(k)}:${JSON.stringify(val)}`
    })
    .join(',')}}`
  const recomputed = {
    ...receipt,
    payload: fakePayload,
    digest: createHash('sha256').update(canonical, 'utf8').digest('hex'),
  }
  const vSig = verifyEvalReceipt(recomputed)
  assert.equal(vSig.ok, false)
  assert.equal(vSig.reason, 'signature_invalid')
  assert.equal(vSig.digestValid, true)
  assert.equal(vSig.signatureValid, false)

  // 5. Invalid schema returns invalid_schema.
  assert.equal(verifyEvalReceipt({ nope: true }).reason, 'invalid_schema')

  console.log('PASS eval-receipt tests (Ed25519 sign/verify, restart reload, digest_mismatch, signature_invalid)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
