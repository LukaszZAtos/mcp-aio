import assert from 'node:assert/strict'
import { loadSnapshotCatalog } from '../scripts/lib/agent-ux-scale.mts'
import { searchToolCatalog } from '../agent-env-mcp-server/src/tools/tool-search.js'

const catalog = await loadSnapshotCatalog('docs/proof-agent-ux/tools-snapshot.json')
const operations = {
  snapshot_restore: [
    'Restore the last workspace snapshot',
    'Revert my workspace to the previous checkpoint',
    'Recover the graph and skills from a signed backup',
    'Roll back workspace memory to checkpoint snap_705',
    'Przywróć stan z ostatniej migawki',
    'Odtwórz pamięć z kopii zapasowej',
    'Cofnij stan obszaru roboczego do punktu kontrolnego',
    'Wczytaj migawkę sprzed migracji',
  ],
  snapshot_verify: [
    'Validate the backup before restoring it',
    'Check the integrity of checkpoint snap_705',
    'Verify the snapshot without restoring anything',
    'Do not restore the backup, just check its signature',
    'Sprawdź podpis migawki przed przywróceniem',
    'Zweryfikuj sumę kontrolną kopii zapasowej',
    'Nie przywracaj migawki, tylko sprawdź jej spójność',
    'Czy moja kopia zapasowa jest poprawna?',
  ],
  snapshot_list: [
    'Show available checkpoints',
    'List the snapshots I can restore',
    'Which backups are available?',
    'Pokaż dostępne migawki',
    'Wyświetl listę kopii zapasowych',
    'Jakie mamy punkty kontrolne?',
  ],
  snapshot_create: [
    'Take a checkpoint before restoring the old snapshot',
    'Back up my workspace state',
    'Create a snapshot before editing memory',
    'Utwórz migawkę przed odtworzeniem danych',
    'Zrób kopię zapasową pamięci',
    'Zapisz punkt kontrolny przed migracją',
  ],
}
const misses = []
for (const [expected, queries] of Object.entries(operations)) {
  for (const query of queries) {
    const names = searchToolCatalog(catalog, { query }).matches.map(m => m.name)
    if (names[0] !== expected) misses.push([query, names[0]])
  }
}
assert.deepEqual(misses, [])

const usage = { pinned: ['snapshot_restore', 'snapshot_create'], boost: (name: string) => name === 'snapshot_restore' ? 100 : 0 }
for (const query of [...operations.snapshot_verify, ...operations.snapshot_list]) {
  const result = searchToolCatalog(catalog, { query, usage })
  assert.ok(result.matches.every(m => !['snapshot_restore', 'snapshot_create'].includes(m.name)), query)
}
for (const query of ['Do not restore the last snapshot', 'Nie przywracaj starej migawki']) {
  assert.equal(searchToolCatalog(catalog, { query, usage }).count, 0)
}
for (const [query, expected] of [
  ['edit backup.json', 'fs_edit'],
  ['find files containing "restore the snapshot"', 'fs_grep'],
  ['restore skill version v2', 'skill_rollback'],
  ['show the workflow named snapshot', 'workflow_list'],
  ['create a task before restoring a snapshot', 'task_add'],
  ['create a memory note about backups', 'memory_set'],
  ['snapshot_restore', 'snapshot_restore'],
] as const) {
  assert.equal(searchToolCatalog(catalog, { query }).matches[0]?.name, expected, query)
}
const restricted = catalog.filter(t => !t.name.startsWith('snapshot_'))
for (const query of ['restore the snapshot', 'verify backup integrity', 'create a checkpoint']) {
  assert.equal(searchToolCatalog(restricted, { query }).count, 0, query)
}
for (const query of ['recover credentials from backup', 'Przywróć bazę danych z kopii zapasowej', 'restore files from a snapshot']) {
  assert.equal(searchToolCatalog(catalog, { query }).count, 0, query)
}
assert.equal(searchToolCatalog(catalog, { query: 'Do not restore the snapshot, just list backups' }).matches[0]?.name, 'snapshot_list')

const remote = (action: string) => ({
  source: 'upstream' as const, name: 'vault_snapshot_' + action, title: action + ' snapshot',
  description: 'Snapshot service', group: 'upstream',
})
const vault = [...restricted, remote('restore'), remote('list')]
assert.deepEqual(searchToolCatalog(vault, { query: 'list snapshots' }).matches.map(m => m.name), ['vault_snapshot_list'])
assert.equal(searchToolCatalog(vault, { query: 'verify the snapshot' }).count, 0)
console.log('PASS snapshot intent, negation, read-only alternatives and competing domains')
