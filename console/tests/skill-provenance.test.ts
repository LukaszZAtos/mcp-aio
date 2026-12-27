import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  generateSkillSigningKeyPair,
  signSkillManifest,
  SkillProvenanceStore,
  verifySkillManifest,
} from '../agent-env-mcp-server/src/lib/skill-provenance.js'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'

const tempDir = await mkdtemp(join(tmpdir(), 'skill-provenance-'))
try {
  const store = new SkillProvenanceStore(tempDir)
  const skills = new SkillStore(join(tempDir, 'skills'))
  await skills.init()

  const pair = generateSkillSigningKeyPair()
  const otherPair = generateSkillSigningKeyPair()

  // 1. Refuse private key upload into trusted keyring.
  await assert.rejects(
    () => store.addTrustedKey({ label: 'bad-private', publicKeyPem: pair.privateKeyPem, addedBy: 'tester' }),
    /private key/i,
  )

  const addedKey = await store.addTrustedKey({
    label: 'official-publisher',
    publicKeyPem: pair.publicKeyPem,
    addedBy: 'tester',
  })
  assert.equal(addedKey.keyId, pair.keyId)
  assert.equal(addedKey.revokedAt, null)

  const candidate = {
    slug: 'signed-deploy',
    name: 'signed-deploy',
    description: 'Verified deployment playbook',
    instructions: '# Signed Deploy\nRun tests before deploying.\n',
    version: 'v1.0.0',
    sourceUrl: 'https://github.com/org/skills',
  }

  const manifest = signSkillManifest({
    ...candidate,
    publisher: 'org-release-bot',
    keyId: pair.keyId,
    privateKeyPem: pair.privateKeyPem,
  })

  // 2. Valid signature verifies cleanly.
  const okVer = verifySkillManifest({
    manifest,
    candidate,
    trustedKeys: [addedKey],
  })
  assert.equal(okVer.ok, true)
  assert.equal(okVer.code, 'verified')

  // 3. Reject missing signature, tampered instructions, untrusted key, identity mismatch.
  const missingSig = verifySkillManifest({ manifest: null, candidate, trustedKeys: [addedKey] })
  assert.equal(missingSig.ok, false)
  assert.equal(missingSig.code, 'missing_signature')

  const tampered = verifySkillManifest({
    manifest,
    candidate: { ...candidate, instructions: '# Tampered\nEvil command.\n' },
    trustedKeys: [addedKey],
  })
  assert.equal(tampered.ok, false)
  assert.equal(tampered.code, 'digest_mismatch')

  const untrustedManifest = signSkillManifest({
    ...candidate,
    publisher: 'unknown',
    keyId: otherPair.keyId,
    privateKeyPem: otherPair.privateKeyPem,
  })
  const untrusted = verifySkillManifest({
    manifest: untrustedManifest,
    candidate,
    trustedKeys: [addedKey],
  })
  assert.equal(untrusted.ok, false)
  assert.equal(untrusted.code, 'untrusted_key')

  const mismatch = verifySkillManifest({
    manifest,
    candidate: { ...candidate, slug: 'other-skill' },
    trustedKeys: [addedKey],
  })
  assert.equal(mismatch.ok, false)
  assert.equal(mismatch.code, 'identity_mismatch')

  // Strict ISO-8601 signedAt, strict base64 / 64-byte signature, and SHA-256 pin digest validation.
  assert.throws(
    () =>
      signSkillManifest({
        ...candidate,
        publisher: 'org-release-bot',
        keyId: pair.keyId,
        privateKeyPem: pair.privateKeyPem,
        signedAt: 'not-a-timestamp',
      }),
    /ISO-8601/,
  )
  const badSignedAt = verifySkillManifest({
    manifest: { ...manifest, signedAt: '2026-99-99' },
    candidate,
    trustedKeys: [addedKey],
  })
  assert.equal(badSignedAt.ok, false)
  assert.equal(badSignedAt.code, 'invalid_manifest')

  const badBase64 = verifySkillManifest({
    manifest: { ...manifest, signatureBase64: '!!!invalid-base64!!!' },
    candidate,
    trustedKeys: [addedKey],
  })
  assert.equal(badBase64.ok, false)
  assert.equal(badBase64.code, 'invalid_signature')

  const shortSig = verifySkillManifest({
    manifest: { ...manifest, signatureBase64: Buffer.from('short').toString('base64') },
    candidate,
    trustedKeys: [addedKey],
  })
  assert.equal(shortSig.ok, false)
  assert.equal(shortSig.code, 'invalid_signature')

  await assert.rejects(
    () =>
      store.pinSkill({
        slug: 'bad-pin',
        version: 'v1',
        publisher: 'org',
        keyId: pair.keyId,
        digestSha256: 'deadbeef',
        sourceUrl: null,
        pinnedAt: new Date().toISOString(),
        pinnedBy: 'tester',
      }),
    /SHA-256/,
  )

  // 4. verifyAndInstallSignedSkill: reject unsigned (422), dryRun (200), install+pin (201), drift detection.
  const refused = await store.verifyAndInstallSignedSkill({
    manifest: null,
    candidate,
    skills,
    author: 'tester',
    dryRun: false,
  })
  assert.equal(refused.ok, false)
  assert.equal(refused.statusCode, 422)
  assert.equal(refused.verification.code, 'missing_signature')
  assert.equal(await skills.read('signed-deploy', true), null)

  const dryRes = await store.verifyAndInstallSignedSkill({
    manifest,
    candidate,
    skills,
    author: 'tester',
    dryRun: true,
  })
  assert.equal(dryRes.ok, true)
  assert.equal(dryRes.statusCode, 200)
  assert.equal(dryRes.dryRun, true)
  assert.equal(await skills.read('signed-deploy', true), null)

  const installed = await store.verifyAndInstallSignedSkill({
    manifest,
    candidate,
    skills,
    author: 'tester',
    dryRun: false,
  })
  assert.equal(installed.ok, true)
  assert.equal(installed.statusCode, 201)
  assert.equal(installed.savedSlug, 'signed-deploy')
  assert.ok(installed.pin)

  const driftClean = await store.checkInstalledDrift(skills)
  assert.equal(driftClean.checked, 1)
  assert.equal(driftClean.verifiedCount, 1)
  assert.equal(driftClean.driftedCount, 0)

  // Local edit triggers drift detection.
  await skills.save({
    name: 'signed-deploy',
    slug: 'signed-deploy',
    description: candidate.description,
    instructions: '# Signed Deploy\nModified locally.\n',
    overwrite: true,
    author: 'local-editor',
  })
  const driftAfter = await store.checkInstalledDrift(skills)
  assert.equal(driftAfter.driftedCount, 1)
  assert.equal(driftAfter.entries[0]?.status, 'drifted')

  // 4b. Empty or multi-line descriptions must not report drift right after install.
  for (const [slug, description] of [
    ['signed-empty-desc', null],
    ['signed-multi-desc', 'Line one\nLine two'],
  ] as const) {
    const edgeCandidate = {
      slug,
      name: slug,
      description,
      instructions: '# Edge\nRun checks.\n',
      version: 'v1.0.0',
      sourceUrl: null,
    }
    const edgeManifest = signSkillManifest({
      ...edgeCandidate,
      publisher: 'org-release-bot',
      keyId: pair.keyId,
      privateKeyPem: pair.privateKeyPem,
    })
    const edgeInstalled = await store.verifyAndInstallSignedSkill({
      manifest: edgeManifest,
      candidate: edgeCandidate,
      skills,
      author: 'tester',
      dryRun: false,
    })
    assert.equal(edgeInstalled.statusCode, 201)
    const edgeDrift = await store.checkInstalledDrift(skills)
    assert.equal(edgeDrift.entries.find((e) => e.slug === slug)?.status, 'verified')
  }

  // 4c. Reserved object keys are stored as ordinary pin slugs.
  const reservedPin = await store.pinSkill({
    slug: '__proto__',
    version: 'v1',
    publisher: 'org-release-bot',
    keyId: pair.keyId,
    digestSha256: 'a'.repeat(64),
    sourceUrl: null,
    pinnedAt: new Date().toISOString(),
    pinnedBy: 'tester',
  })
  assert.equal(reservedPin.slug, '__proto__')
  assert.equal((await store.listPins()).some((pin) => pin.slug === '__proto__'), true)

  // 5. Revoking key blocks subsequent installs.
  const revoked = await store.revokeTrustedKey(pair.keyId)
  assert.ok(revoked && revoked.revokedAt)
  const afterRevoke = verifySkillManifest({
    manifest,
    candidate,
    trustedKeys: await store.listTrustedKeys(),
  })
  assert.equal(afterRevoke.ok, false)
  assert.equal(afterRevoke.code, 'revoked_key')

  console.log('PASS skill-provenance tests (Ed25519 sign/verify, unsigned/tamper/untrusted/revoked reject, private-key guard, install+pin, drift detection)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
