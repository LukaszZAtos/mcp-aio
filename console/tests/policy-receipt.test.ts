/**
 * CALL-RECEIPT-1: signed sha256 receipt per policy gate decision (closing the last open item of
 * phase 2 in `docs/ecc-parity-plan.md`).
 *
 * The ledger says a rule fired; the audit bundle signs the whole ledger. Neither lets a reviewer
 * check one refusal on its own: "was this tool, this target, this parameter digest what the gate
 * saw?". A receipt is cheap to produce and verifiable with no store, no home and no key from the
 * process that wrote it, which is what makes it usable outside the machine.
 *
 * Checks below pin what the guarantee actually is:
 *   - the same decision gives the same bytes and the same digest (a digest that moved between
 *     two identical decisions would prove nothing);
 *   - any edit to a field breaks the digest, and so does a body that disagrees with the canonical
 *     text it ships with;
 *   - a signature verifies with its own key, fails with a different key, and its absence is
 *     reported as absent instead of invalid, because shadow-mode receipts are unsigned on purpose.
 *
 * Run from console/:
 *   npx tsx tests/policy-receipt.test.ts
 */
import assert from 'node:assert/strict'
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign as cryptoSign } from 'node:crypto'

import {
  buildCallReceipt,
  signCallReceipt,
  verifyCallReceipt,
  verifyReceiptDigest,
  verifyReceiptSignature,
  type CallReceipt,
  type CallReceiptSignature,
} from '../agent-env-mcp-server/src/lib/call-receipt.js'

const AT = '2026-12-23T21:00:00.000Z'

function decision(overrides: Partial<Parameters<typeof buildCallReceipt>[0]> = {}) {
  return buildCallReceipt({
    at: AT,
    tool: 'fs_delete',
    action: 'deny',
    ruleId: 'pol_fs_delete',
    riskLevel: 'high',
    target: '/workspace/app',
    paramsHash: 'abc123',
    sessionId: 'sess-receipt',
    agent: 'vibe',
    ...overrides,
  })
}

/** The same signing contract SnapshotStore offers, without touching a home directory. */
function signerFromKeys(privateKeyPem: string, publicKeyPem: string, fingerprint: string) {
  return async (payload: string): Promise<CallReceiptSignature> => ({
    keyId: fingerprint.slice(0, 16),
    publicKeyFingerprint: fingerprint,
    publicKeyPem,
    signature: cryptoSign(null, Buffer.from(payload, 'utf8'), createPrivateKey(privateKeyPem)).toString('base64url'),
    signedAt: AT,
  })
}

async function main(): Promise<void> {
  // 1. The same decision gives identical bytes and an identical digest.
  const first = decision()
  const second = decision()
  assert.equal(first.canonical, second.canonical, 'identical decisions must serialize identically')
  assert.equal(first.digest, second.digest)
  assert.match(first.digest, /^sha256:[a-f0-9]{64}$/, 'digest carries its algorithm')

  // Key order in the input cannot change the digest: the body is built, not echoed.
  assert.deepEqual(Object.keys(first.body).sort(), [
    'action',
    'agent',
    'at',
    'paramsHash',
    'riskLevel',
    'ruleId',
    'sessionId',
    'target',
    'tool',
    'version',
  ])

  // 2. Every field is covered: each single change breaks the digest.
  const fields: Array<[string, Partial<Parameters<typeof buildCallReceipt>[0]>]> = [
    ['tool', { tool: 'fs_write' }],
    ['action', { action: 'observe' }],
    ['ruleId', { ruleId: 'pol_other' }],
    ['riskLevel', { riskLevel: 'low' }],
    ['target', { target: '/workspace/other' }],
    ['paramsHash', { paramsHash: 'abc124' }],
    ['sessionId', { sessionId: 'sess-other' }],
    ['agent', { agent: 'other-agent' }],
    ['at', { at: '2026-12-23T21:00:00.001Z' }],
  ]
  for (const [name, patch] of fields) {
    const changed = decision(patch)
    assert.notEqual(changed.digest, first.digest, `${name} must be covered by the digest`)
  }

  // 3. An untouched receipt verifies, and reads as unsigned rather than broken.
  const plainVerdict = verifyCallReceipt(first)
  assert.equal(plainVerdict.digest, 'ok')
  assert.equal(plainVerdict.signature, 'absent')
  assert.equal(plainVerdict.valid, true, 'an unsigned receipt is intact, not invalid')

  // 4. A field swapped after the fact: the digest no longer matches.
  const tampered: CallReceipt = { ...first, body: { ...first.body, target: '/etc/passwd' } }
  assert.equal(verifyReceiptDigest(tampered).verdict, 'mismatch')
  assert.equal(verifyCallReceipt(tampered).valid, false)

  // 5. A body that disagrees with the canonical text it ships with is caught even when the pair
  //    is internally consistent (both rewritten together, so the digest still matches).
  const forgedCanonical = decision({ tool: 'fs_write' })
  const forged: CallReceipt = {
    body: first.body,
    canonical: forgedCanonical.canonical,
    digest: forgedCanonical.digest,
  }
  assert.equal(verifyReceiptDigest(forged).verdict, 'mismatch', 'body must match the signed bytes')

  // 6. A real Ed25519 signature verifies with the key it carries and with a key passed in.
  const alice = generateKeyPairSync('ed25519')
  const alicePriv = alice.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const alicePub = alice.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const signed = await signCallReceipt(first, { signCanonicalPayload: signerFromKeys(alicePriv, alicePub, 'f'.repeat(64)) })
  assert.ok(signed.signature, 'signing adds the envelope')
  const signedVerdict = verifyCallReceipt(signed)
  assert.equal(signedVerdict.digest, 'ok')
  assert.equal(signedVerdict.signature, 'valid')
  assert.equal(signedVerdict.valid, true)
  assert.equal(verifyReceiptSignature(signed, alicePub), 'valid', 'an explicit key must verify too')

  // 7. Editing a signed receipt invalidates it instead of silently passing.
  const signedThenEdited: CallReceipt = { ...signed, body: { ...signed.body, riskLevel: 'low' } }
  assert.equal(verifyCallReceipt(signedThenEdited).valid, false)

  // 8. A signature from someone else's key is reported as invalid, not as a match.
  const mallory = generateKeyPairSync('ed25519')
  const malloryPub = mallory.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  assert.equal(verifyReceiptSignature(signed, malloryPub), 'invalid', 'a foreign key must not verify')

  // 9. Junk in, verdicts out: no throw on anything a caller may paste.
  for (const junk of [null, undefined, 42, 'receipt', {}, { body: {} }, { body: {}, canonical: 7 }, []]) {
    const verdict = verifyCallReceipt(junk as unknown)
    assert.equal(verdict.valid, false)
    assert.ok(['malformed', 'mismatch'].includes(verdict.digest))
  }
  assert.equal(verifyReceiptDigest({ body: first.body, canonical: first.canonical }).verdict, 'mismatch', 'no digest means no proof')

  // 10. Tampering with the signature bytes is caught, and an unusable key is not a pass.
  assert.equal(
    verifyReceiptSignature({ ...signed, signature: { ...signed.signature!, signature: 'AAAA' } }),
    'invalid',
  )
  assert.equal(
    verifyReceiptSignature({ ...signed, signature: { ...signed.signature!, publicKeyPem: 'not a key' } }),
    'unverifiable',
  )

  console.log('policy-receipt: 10 checks passed')
}

main().catch((error) => {
  console.error('policy-receipt: failed', error)
  process.exit(1)
})
