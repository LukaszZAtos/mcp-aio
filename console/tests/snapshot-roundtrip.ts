import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SnapshotStore } from '../agent-env-mcp-server/src/store/snapshots.js'
import { MemoryStore } from '../agent-env-mcp-server/src/store/memory.js'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'
import { GraphStore } from '../agent-env-mcp-server/src/store/graph.js'

const home = await mkdtemp(join(tmpdir(), 'snapshot-roundtrip-'))
try {
  const snapshots = new SnapshotStore(join(home, 'snapshots'))
  const memory = new MemoryStore(join(home, 'memory'))
  const graph = new GraphStore(join(home, 'graph.json'), join(home, 'embeddings.json'))
  const skills = new SkillStore(join(home, 'skills'))
  const stores = { memory, graph, skills }
  await Promise.all([memory.init(), graph.init(), skills.init()])
  const slug = 'db-runbook'
  const dir = join(home, 'skills', slug)
  await mkdir(dir)
  await writeFile(join(dir, 'SKILL.md'), '---\nname: Database Handbook\ndescription: Check database health\n---\n\nRead the status report.\n')
  await memory.save('policy', 'Review the report.')
  const edge = await graph.addEdge({
    fromKind: 'memory', fromId: 'policy', toKind: 'skill', toId: slug, relation: 'relates_to',
  })
  const baseline = await snapshots.createCheckpoint(stores, {
    label: 'Baseline', milestone: 'manual_checkpoint', triggeredBy: 'test', force: true,
  })
  await skills.save({ name: slug, description: 'Changed', instructions: 'Changed instructions',
    overwrite: true, source: 'external', sourceUrl: 'https://example.org/changed' })
  await graph.removeEdge(edge.id)
  await memory.delete('policy')
  const restored = await snapshots.restoreSnapshot(baseline.snapshot.id, stores)
  assert.equal((await memory.get('policy'))?.value, 'Review the report.')
  assert.deepEqual(await graph.listEdges(), [edge])
  assert.deepEqual((await skills.list()).map(s => s.slug), [slug])
  const skill = await skills.read(edge.toId)
  assert.equal(skill?.name, 'Database Handbook')
  assert.equal(skill?.instructions.trim(), 'Read the status report.')
  assert.equal(skill?.source, null)
  assert.equal(skill?.sourceUrl, null)
  await snapshots.restoreSnapshot(restored.safetyBackupSnapshot.id, stores)
  assert.equal(await memory.get('policy'), null)
  assert.deepEqual(await graph.listEdges(), [])
  assert.equal((await skills.read(slug))?.sourceUrl, 'https://example.org/changed')
  await skills.save({ name: 'keep-me', description: 'Extra', instructions: 'Preserve on failure.', files: { 'guide.txt': 'attachment' }, overwrite: false })
  const save = skills.save.bind(skills)
  skills.save = async () => { throw new Error('test_write_failed') }
  await assert.rejects(snapshots.restoreSnapshot(baseline.snapshot.id, stores), /test_write_failed/)
  assert.equal((await skills.read('keep-me'))?.instructions.trim(), 'Preserve on failure.')
  skills.save = save
  const final = await snapshots.restoreSnapshot(baseline.snapshot.id, stores)
  assert.equal(await skills.read('keep-me'), null)
  const archive = join(home, 'skills', '.restore-archive', final.safetyBackupSnapshot.id, 'keep-me')
  assert.equal(await readFile(join(archive, 'files', 'guide.txt'), 'utf8'), 'attachment')
  assert.equal((await readdir(join(archive, 'versions'))).length, 1)
  assert.deepEqual((await skills.list()).map(s => s.slug), [slug])
  console.log('PASS snapshot round trip preserves graph references, skill identity and provenance')
} finally {
  await rm(home, { recursive: true, force: true })
}
