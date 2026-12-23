/**
 * MEMORY-VAULT-TYPES-1: a memory note carries what it IS (`kind`), how far it travels
 * (`scope`) and whether anyone verified it (`trust`).
 *
 * Why this file exists: the store used to keep only key/value/tags, so an agent could not
 * tell a decision from a scratch note, could not ask for "only handoffs", and had no way to
 * mark a claim as verified. The risk of adding types is quiet data loss, so the checks below
 * are about the seams: an old note without types must still read, an unknown value must fall
 * back instead of throwing, and a filter must never silently widen to "everything".
 *
 * Run from console/:
 *   npx tsx tests/memory-vault-types.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  MemoryStore,
  normalizeMemoryKind,
  normalizeMemoryScope,
  normalizeMemoryTrust,
} from '../agent-env-mcp-server/src/store/memory.js'

function fileNameFor(key: string): string {
  return `${Buffer.from(key, 'utf8').toString('base64url')}.json`
}

async function main(): Promise<void> {
  const dir = join(await mkdtemp(join(tmpdir(), 'memory-vault-')), 'memory')
  const store = new MemoryStore(dir)
  await store.init()

  // 1. Typed write: what was written is what is read back.
  const decision = await store.set('arch/db-choice', 'Postgres, not SQLite: multi-writer.', ['db'], 'overwrite', {
    author: 'architect',
    kind: 'decision',
    scope: 'project',
  })
  assert.equal(decision.kind, 'decision')
  assert.equal(decision.scope, 'project')
  assert.equal(decision.trust, 'unreviewed', 'a fresh note is unreviewed until someone verifies it')

  // 2. Defaults: a plain note is a note, team-scoped, unreviewed.
  const plain = await store.set('scratch/idea', 'maybe try a queue', [], 'overwrite', { author: 'architect' })
  assert.deepEqual([plain.kind, plain.scope, plain.trust], ['note', 'team', 'unreviewed'])

  // 3. Filters must be exact on every axis, and combinable.
  const handoff = await store.set('handoff/session-7', 'next: finish the export', [], 'overwrite', {
    author: 'implementer',
    kind: 'handoff',
    scope: 'user',
    trust: 'reviewed',
  })
  assert.equal(handoff.trust, 'reviewed')

  const onlyDecisions = await store.list({ kind: 'decision' })
  assert.deepEqual(
    onlyDecisions.map((r) => r.key),
    ['arch/db-choice'],
    'kind filter must not leak notes of other kinds',
  )
  assert.deepEqual((await store.list({ scope: 'user' })).map((r) => r.key), ['handoff/session-7'])
  assert.deepEqual((await store.list({ trust: 'reviewed' })).map((r) => r.key), ['handoff/session-7'])
  assert.equal((await store.list({ kind: 'decision', scope: 'user' })).length, 0, 'filters combine with AND')
  assert.equal((await store.list()).length, 3)

  // 4. Search applies the same filters before scoring, so the total is not a lie.
  const searched = await store.search({ query: 'queue', kind: 'decision' })
  assert.equal(searched.total, 0, 'the note matching the query is not a decision')
  const searchedNotes = await store.search({ query: 'queue', kind: 'note' })
  assert.equal(searchedNotes.total, 1)
  assert.equal(searchedNotes.hits[0]?.kind, 'note')
  assert.equal(searchedNotes.hits[0]?.trust, 'unreviewed')

  // 5. Trust ratchets up and never back down: appending to a reviewed note keeps it reviewed,
  //    otherwise a later append would launder an unreviewed claim into an old verified one.
  const appended = await store.set('handoff/session-7', 'also: rotate the key', [], 'append', {
    author: 'implementer',
    trust: 'unreviewed',
  })
  assert.equal(appended.trust, 'reviewed')
  assert.ok(appended.value.includes('rotate the key'))
  assert.equal(appended.kind, 'handoff', 'an append without kind keeps the existing kind')

  // 6. Restart: types survive on disk (a second store instance reads the same files).
  const fresh = new MemoryStore(dir)
  const reloaded = await fresh.get('arch/db-choice')
  assert.equal(reloaded?.kind, 'decision')
  assert.equal(reloaded?.scope, 'project')

  // 7. Legacy note: a file written before types existed must stay readable with defaults.
  const legacyPath = join(dir, fileNameFor('legacy/note'))
  await writeFile(
    legacyPath,
    JSON.stringify(
      {
        key: 'legacy/note',
        value: 'written by an older build',
        tags: ['legacy'],
        author: 'old-agent',
        authors: ['old-agent'],
        sessionId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      null,
      2,
    ),
    'utf8',
  )
  const legacy = await fresh.get('legacy/note')
  assert.deepEqual(
    [legacy?.kind, legacy?.scope, legacy?.trust],
    ['note', 'team', 'unreviewed'],
    'a note without types reads as the default instead of failing the read',
  )

  // 8. Garbage from a hand-edited file falls back instead of poisoning every later read.
  await writeFile(
    join(dir, fileNameFor('legacy/garbage')),
    JSON.stringify({ key: 'legacy/garbage', value: 'x', kind: 'nonsense', scope: 42, trust: 'maybe' }, null, 2),
    'utf8',
  )
  const garbage = await fresh.get('legacy/garbage')
  assert.deepEqual([garbage?.kind, garbage?.scope, garbage?.trust], ['note', 'team', 'unreviewed'])
  assert.equal(normalizeMemoryKind('DECISION'), 'decision', 'normalisation is case-insensitive')
  assert.equal(normalizeMemoryScope(''), 'team')
  assert.equal(normalizeMemoryTrust(null), 'unreviewed')

  // 9. The typed fields reach the file, so an outside reader sees them too.
  const onDisk = JSON.parse(await readFile(join(dir, fileNameFor('arch/db-choice')), 'utf8')) as Record<string, unknown>
  assert.equal(onDisk.kind, 'decision')
  assert.equal(onDisk.scope, 'project')
  assert.equal(onDisk.trust, 'unreviewed')
  assert.ok(existsSync(join(dir, fileNameFor('arch/db-choice'))))

  // 10. Unknown filter value matches nothing rather than widening to "all" — a caller that
  //     passes a typo must not get every note back as if the filter had been honoured.
  assert.equal((await store.list({ kind: 'nonsense' as never })).length, 0)

  process.stdout.write('memory-vault-types: 10 checks passed\n')
}

main().catch((error) => {
  process.stderr.write(`TEST FAILURE: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exit(1)
})
