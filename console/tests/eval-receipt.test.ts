/**
 * EVAL-RECEIPT-1: signed receipt for one golden evaluation run (phase 3 of
 * `docs/ecc-parity-plan.md`).
 *
 * A run in `golden/runs.jsonl` is a claim written by the same process that grades it, so a reader
 * has to trust both the file and the grader. The receipt breaks that circle from two sides: it
 * commits to the stored run by digest (so an edited run stops matching) and to itself by signature
 * (so an edited receipt stops verifying), and it stays checkable with no store, no home and no key.
 *
 * Checks below pin exactly that:
 *   - the same run always produces the same bytes and the same digest;
 *   - every field of the receipt is covered, so nothing can be changed quietly;
 *   - a stored run edited after the receipt was issued is caught by `runMatch`, not by luck;
 *   - the receipt survives a restart as a file and still verifies from the file alone.
 *
 * Run from console/:
 *   npx tsx tests/eval-receipt.test.ts
 */
import assert from 'node:assert/strict'
import { createPrivateKey, generateKeyPairSync, sign as cryptoSign } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  buildEvalReceipt,
  receiptMatchesRun,
  signEvalReceipt,
  verifyEvalReceipt,
  verifyEvalReceiptDigest,
  verifyEvalReceiptSignature,
  type EvalReceipt,
  type EvalReceiptSignature,
  type EvalRunLike,
} from '../agent-env-mcp-server/src/lib/eval-receipt.js'
import { GoldenRunStore } from '../agent-env-mcp-server/src/store/golden.js'

const AT = '2026-12-23T22:00:00.000Z'

function run(overrides: Partial<EvalRunLike> = {}): EvalRunLike {
  return {
    id: 'gtr_0123456789abcdef',
    at: AT,
    label: 'manual',
    scope: { skillSlug: 'release-notes', skillVersion: '1.2.0', model: 'mistral-large' },
    total: 3,
    passed: 2,
    failed: 1,
    passRate: 2 / 3,
    tasks: [
      { id: 'golden-a', passed: true, durationMs: 12, detail: 'exit 0' },
      { id: 'golden-b', passed: true, durationMs: 8, detail: 'exit 0' },
      { id: 'golden-c', passed: false, durationMs: 30, detail: 'stdout missing "CHANGELOG"' },
    ],
    ...overrides,
  }
}

function signerFromKeys(privateKeyPem: string, publicKeyPem: string) {
  return async (payload: string): Promise<EvalReceiptSignature> => ({
    keyId: 'k1',
    publicKeyFingerprint: 'f'.repeat(64),
    publicKeyPem,
    signature: cryptoSign(null, Buffer.from(payload, 'utf8'), createPrivateKey(privateKeyPem)).toString('base64url'),
    signedAt: AT,
  })
}

async function main(): Promise<void> {
  // 1. The same run always produces the same bytes, digest and run digest.
  const first = buildEvalReceipt(run())
  const second = buildEvalReceipt(run())
  assert.equal(first.canonical, second.canonical)
  assert.equal(first.digest, second.digest)
  assert.match(first.digest, /^sha256:[a-f0-9]{64}$/)
  assert.match(first.body.runDigest, /^sha256:[a-f0-9]{64}$/)
  assert.equal(first.body.passRate, 0.6667, 'pass rate is rounded to four decimals')
  assert.equal(first.body.assertions.length, 3)

  // 2. The receipt carries the verdicts but not the long details: only their digests.
  assert.deepEqual(
    first.body.assertions.map((a) => [a.id, a.passed]),
    [
      ['golden-a', true],
      ['golden-b', true],
      ['golden-c', false],
    ],
  )
  assert.ok(first.body.assertions.every((a) => /^sha256:[a-f0-9]{64}$/.test(a.detailDigest)))
  assert.ok(!first.canonical.includes('CHANGELOG'), 'the detail itself must not leak into the receipt')

  // 3. Every receipt field is covered by the digest.
  const fields: Array<[string, Partial<EvalRunLike>]> = [
    ['label', { label: 'nightly' }],
    ['scope', { scope: { skillSlug: 'other', skillVersion: '1.2.0', model: 'mistral-large' } }],
    ['total', { total: 4 }],
    ['passed', { passed: 3 }],
    ['failed', { failed: 0 }],
    ['passRate', { passRate: 1 }],
    ['tasks', { tasks: [{ id: 'golden-a', passed: false, durationMs: 12, detail: 'exit 0' }] }],
    ['at', { at: '2026-12-23T22:00:00.001Z' }],
  ]
  for (const [name, patch] of fields) {
    assert.notEqual(buildEvalReceipt(run(patch)).digest, first.digest, `${name} must be covered`)
  }

  // 4. A run edited after the fact stops matching its receipt: the file change is the incident.
  const editedRun = run({ passed: 3, failed: 0, passRate: 1 })
  assert.equal(receiptMatchesRun(first, run()), true)
  assert.equal(receiptMatchesRun(first, editedRun), false, 'a flipped verdict must break runMatch')
  const editedVerdict = verifyEvalReceipt(first, { run: editedRun })
  assert.equal(editedVerdict.digest, 'ok', 'the receipt itself is intact')
  assert.equal(editedVerdict.runMatch, false)
  assert.equal(editedVerdict.valid, false, 'intact receipt + changed run is not a pass')

  // 5. An edited receipt is caught by its own digest, and a body that disagrees with the canonical
  //    text is caught even when the pair is internally consistent.
  const tampered: EvalReceipt = { ...first, body: { ...first.body, passed: 3, failed: 0 } }
  assert.equal(verifyEvalReceiptDigest(tampered).verdict, 'mismatch')
  const other = buildEvalReceipt(run({ label: 'forged' }))
  const forged: EvalReceipt = { body: first.body, canonical: other.canonical, digest: other.digest }
  assert.equal(verifyEvalReceiptDigest(forged).verdict, 'mismatch')

  // 6. A real signature: verifies with its own key and with an explicit key, fails with a foreign one.
  const alice = generateKeyPairSync('ed25519')
  const alicePriv = alice.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const alicePub = alice.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const signed = await signEvalReceipt(first, { signCanonicalPayload: signerFromKeys(alicePriv, alicePub) })
  assert.equal(verifyEvalReceiptSignature(signed), 'valid')
  assert.equal(verifyEvalReceiptSignature(signed, alicePub), 'valid')
  assert.equal(verifyEvalReceipt(signed, { run: run() }).valid, true)
  const mallory = generateKeyPairSync('ed25519')
  assert.equal(
    verifyEvalReceiptSignature(signed, mallory.publicKey.export({ type: 'spki', format: 'pem' }).toString()),
    'invalid',
  )
  assert.equal(verifyEvalReceipt({ ...signed, signature: undefined } as EvalReceipt, { run: run() }).valid, true, 'unsigned is intact, not invalid')
  assert.equal(verifyEvalReceiptSignature({ ...signed, signature: undefined } as EvalReceipt), 'absent')

  // 7. A receipt written to a file still verifies after a restart: nothing in it needs our state.
  const home = await mkdtemp(join(tmpdir(), 'eval-receipt-'))
  const store = new GoldenRunStore(join(home, 'golden', 'runs.jsonl'))
  const appended = await store.append({
    label: 'manual',
    scope: { skillSlug: 'release-notes', skillVersion: '1.2.0' },
    total: 2,
    passed: 1,
    failed: 1,
    passRate: 0.5,
    durationMs: 40,
    p95Ms: 30,
    tasks: [
      { id: 'golden-a', passed: true, durationMs: 10, detail: 'exit 0' },
      { id: 'golden-b', passed: false, durationMs: 30, detail: 'timeout' },
    ],
  })
  assert.equal(appended.stored, true)

  // The store answers by id, which is what the receipt tool needs.
  const found = await store.getById(appended.run.id)
  assert.equal(found.run?.id, appended.run.id)
  assert.equal((await store.getById('gtr_missing')).run, null)

  const storedReceipt = await signEvalReceipt(buildEvalReceipt(found.run!), {
    signCanonicalPayload: signerFromKeys(alicePriv, alicePub),
  })
  const receiptDir = join(home, 'golden', 'receipts')
  await mkdir(receiptDir, { recursive: true })
  const receiptFile = join(receiptDir, `${appended.run.id}.json`)
  await writeFile(receiptFile, `${JSON.stringify(storedReceipt, null, 2)}\n`, 'utf8')
  const reloaded = JSON.parse(await readFile(receiptFile, 'utf8')) as EvalReceipt
  const afterRestart = verifyEvalReceipt(reloaded, { run: found.run! })
  assert.equal(afterRestart.digest, 'ok')
  assert.equal(afterRestart.signature, 'valid')
  assert.equal(afterRestart.runMatch, true)
  assert.equal(afterRestart.valid, true)

  // 8. The incident this receipt exists for: someone edits the runs file to look green.
  const runsFile = join(home, 'golden', 'runs.jsonl')
  const raw = await readFile(runsFile, 'utf8')
  await writeFile(runsFile, raw.replace('"passed":false', '"passed":true'), 'utf8')
  const edited = await store.getById(appended.run.id)
  assert.equal(receiptMatchesRun(reloaded, edited.run!), false, 'the edited file must stop matching')
  assert.equal(verifyEvalReceipt(reloaded, { run: edited.run! }).valid, false)

  // 9. Junk in, verdicts out.
  for (const junk of [null, 3, 'receipt', {}, { body: {} }, { body: {}, canonical: 1 }, []]) {
    const verdict = verifyEvalReceipt(junk as unknown)
    assert.equal(verdict.valid, false)
    assert.ok(['malformed', 'mismatch'].includes(verdict.digest))
  }

  console.log('eval-receipt: 9 checks passed')
}

main().catch((error) => {
  console.error('eval-receipt: failed', error)
  process.exit(1)
})
