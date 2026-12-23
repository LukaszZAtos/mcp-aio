import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  buildOfflineSkillBundle,
  verifyOfflineSkillBundle,
} from '../agent-env-mcp-server/src/lib/skill-offline-bundle.js'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'

const tempDir = await mkdtemp(join(tmpdir(), 'offline-bundle-'))
try {
  const store = new SkillStore(join(tempDir, 'skills'))
  await store.init()

  const initial = await store.save({
    name: 'deploy-helper',
    description: 'Safe deploy checklist',
    instructions: '---\nlicense: MIT\nrequired_tools: [git_status]\n---\n# Step 1\nCheck status.\n',
    files: { 'notes.txt': 'checklist details\n' },
    overwrite: true,
    author: 'tester',
  })

  // 1. Export bundle is deterministic and verifies cleanly (including frontmatter metadata).
  const richRecord = {
    ...initial.record,
    instructions: '---\nlicense: MIT\nrequired_tools: [git_status]\n---\n# Step 1\nCheck status.\n',
  }
  const bundleA = await buildOfflineSkillBundle(richRecord, async (rel) =>
    rel === 'notes.txt' ? 'checklist details\n' : null,
  )
  const bundleB = await buildOfflineSkillBundle(richRecord, async (rel) =>
    rel === 'notes.txt' ? 'checklist details\n' : null,
  )
  assert.equal(bundleA.bundleSha256, bundleB.bundleSha256)
  assert.equal(bundleA.license, 'MIT')
  assert.deepEqual(bundleA.requiredTools, ['git_status'])
  assert.ok(bundleA.files['notes.txt'])

  const verified = verifyOfflineSkillBundle(bundleA)
  assert.equal(verified.ok, true)
  assert.equal(verified.errors.length, 0)
  assert.equal(verified.secretFindingsCount, 0)

  // 2. Tampered instructions rejected.
  const tamperedInstr = { ...bundleA, instructions: bundleA.instructions + 'evil\n' }
  const vInstr = verifyOfflineSkillBundle(tamperedInstr)
  assert.equal(vInstr.ok, false)
  assert.ok(vInstr.errors.some((e) => e.includes('instructionsSha256')))
  assert.ok(vInstr.errors.some((e) => e.includes('bundleSha256')))

  // 3. Tampered supporting file rejected.
  const tamperedFile = { ...bundleA, files: { 'notes.txt': 'modified\n' } }
  const vFile = verifyOfflineSkillBundle(tamperedFile)
  assert.equal(vFile.ok, false)
  assert.ok(vFile.errors.some((e) => e.includes('file digest mismatch')))

  // 4. Path traversal rejected.
  const traversal = {
    ...bundleA,
    files: { '../etc/passwd': 'root:x:0:0\n' },
  }
  const vTrav = verifyOfflineSkillBundle(traversal)
  assert.equal(vTrav.ok, false)
  assert.ok(vTrav.errors.some((e) => e.includes('Unsafe supporting file path')))

  // 5. Embedded secret material rejected (even with valid digests!).
  const fakePat = 'ghp_' + 'A1b2C3d4E5f6'.repeat(3)
  const secretSkill = {
    ...initial.record,
    instructions: `---\nlicense: MIT\n---\nexport TOKEN=${fakePat}\n`,
    files: [],
  }
  const secretBundle = await buildOfflineSkillBundle(secretSkill)
  const vSecret = verifyOfflineSkillBundle(secretBundle)
  assert.equal(vSecret.ok, false)
  assert.ok(vSecret.secretFindingsCount > 0)
  assert.ok(vSecret.errors.some((e) => e.includes('secret')))

  // 6. Save updated version and rollback round-trip preserves v1.
  const updated = await store.save(
    {
      name: 'deploy-helper',
      description: 'Updated deploy checklist',
      instructions: '---\nlicense: Apache-2.0\n---\n# Step 1\nUpdated.\n',
      overwrite: true,
      author: 'tester',
      source: `offline-bundle:${bundleA.canonicalVersionKey}`,
    },
    'deploy-helper',
  )
  assert.equal(updated.version.version, 2)
  const rolled = await store.rollback('deploy-helper', 'v1', 'tester')
  assert.match(rolled.record.instructions, /Check status\./)

  console.log('PASS skill-offline-bundle tests (determinism, digest tamper, traversal, secret scan, rollback)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
