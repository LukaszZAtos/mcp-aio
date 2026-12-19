import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const entry = join(packageRoot, 'dist', 'index.js')
const rawToken = 'aenv_12345678_0123456789abcdef0123456789abcdef'
const tokenHash = createHash('sha256').update(rawToken).digest('hex')

function run(args, home) {
  const env = { ...process.env, AGENT_ENV_HOME: home, AGENT_ENV_UI_PORT: '0', AGENT_ENV_READONLY: '' }
  delete env.AENV_TOKEN
  delete env.AGENT_ENV_TOKEN
  const child = spawnSync(process.execPath, [entry, ...args], { env, encoding: 'utf8', timeout: 8000 })
  if (child.error) throw child.error
  assert.equal(child.signal, null, `CLI ${args.slice(0, 2).join(' ')} terminated by ${child.signal}`)
  return child
}

async function put(home, relative, content) {
  const target = join(home, relative)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, content, 'utf8')
}

test('CLI state export/verify/import and doctor --json work offline', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-state-cli-'))
  try {
    const home = join(root, 'home')
    await put(
      home,
      'tokens.json',
      JSON.stringify({
        version: 0,
        tokens: [
          {
            id: 'tok_1',
            label: 'agent',
            role: 'agent',
            scopes: ['mcp:call'],
            prefix: 'aenv_12345678',
            hash: tokenHash,
            token: rawToken,
            createdAt: '2025-01-01T00:00:00.000Z',
            expiresAt: null,
            lastUsedAt: null,
            uses: 1,
            revokedAt: null,
          },
        ],
      }),
    )
    await put(home, 'skills/legacy/SKILL.md', '---\nname: Legacy\ndescription: Old\n---\n\nBody.\n')
    await put(
      home,
      'tasks.json',
      JSON.stringify({ version: 0, tasks: [{ id: 't1', title: 'Migrate me', status: 'todo' }] }),
    )
    const eventsJson = JSON.stringify({ schemaVersion: 1, version: 1, nextSeq: 2, events: [{ seq: 1, type: 'task.updated' }] })
    await put(home, 'events/events.json', eventsJson)
    await put(home, 'events/events.jsonl', `${JSON.stringify({ schemaVersion: 1, version: 1, type: 'task.updated' })}\n`)

    const before = JSON.parse(run(['doctor', '--json'], home).stdout)
    assert.equal(before.state.schemaVersion, 1)
    assert.ok(before.state.files.some((file) => file.file === 'tasks.json' && file.action === 'migrate'))
    assert.ok(before.checks.some((line) => line.label === 'migration' && /pending/.test(line.detail)))

    const migrate = run(['--migrate'], home)
    assert.equal(migrate.status, 0, migrate.stderr)
    const doctor = run(['doctor', '--json'], home)
    assert.equal(doctor.status, 0, doctor.stderr)
    const report = JSON.parse(doctor.stdout)
    assert.equal(report.ok, true)
    assert.equal(report.exitCode, 0)
    assert.deepEqual(report.checks, report.lines)
    assert.ok(report.state.files.some((file) => file.file === 'tokens.json' && file.schemaVersion === 1))
    assert.equal(report.state.migration.last.schemaVersion, 1)
    assert.ok(report.state.migration.last.migrated.includes('tasks.json'))
    assert.ok(report.checks.some((line) => line.label === 'migration' && /last migration/i.test(line.detail)))
    assert.match(doctor.stdout, /"schemaVersion": 1/)

    const archive = join(root, 'state.json')
    const exported = run(['state', 'export', archive], home)
    assert.equal(exported.status, 0, exported.stderr)
    const exportJson = JSON.parse(exported.stdout)
    assert.equal(exportJson.ok, true)
    assert.equal(exportJson.withSecrets, false)
    assert.equal(exportJson.schemaVersion, 1)
    assert.ok(Array.isArray(exportJson.excludedDirs))
    assert.ok(exportJson.excludedDirs.includes('artifacts'))
    assert.ok(!exportJson.excludedDirs.includes('events'))
    assert.ok(exportJson.fileList.includes('events/events.json'))
    assert.ok(exportJson.fileList.includes('events/events.jsonl'))
    const archiveText = await readFile(archive, 'utf8')
    assert.ok(!archiveText.includes(rawToken), 'default export must not contain raw tokens')
    assert.ok(archiveText.includes(tokenHash))

    const verified = run(['state', 'verify', archive], home)
    assert.equal(verified.status, 0, verified.stderr)
    const verifyJson = JSON.parse(verified.stdout)
    assert.equal(verifyJson.ok, true)
    assert.equal(verifyJson.schema.supported, 1)
    assert.equal(verifyJson.tokens[0].sha256, tokenHash)

    const target = join(root, 'target')
    await put(target, 'old.txt', 'keep')
    const refused = run(['state', 'import', archive], target)
    assert.equal(refused.status, 1)
    assert.match(refused.stdout, /--force/)
    assert.equal(await readFile(join(target, 'old.txt'), 'utf8'), 'keep')

    const imported = run(['state', 'import', archive, '--force'], target)
    assert.equal(imported.status, 0, imported.stderr)
    const importJson = JSON.parse(imported.stdout)
    assert.equal(importJson.ok, true)
    assert.ok(importJson.backup && importJson.backup.includes('state-backup-'))
    const backups = (await readdir(target)).filter((name) => name.startsWith('state-backup-'))
    assert.equal(backups.length, 1)
    assert.equal(await readFile(join(target, backups[0], 'old.txt'), 'utf8'), 'keep')
    const backupManifest = JSON.parse(await readFile(join(target, backups[0], 'backup-manifest.json'), 'utf8'))
    assert.equal(backupManifest.format, 'agent-env-state-backup')
    assert.equal(backupManifest.source, 'state import')
    const oldEntry = backupManifest.files.find((entry) => entry.path === 'old.txt')
    assert.ok(oldEntry)
    assert.equal(oldEntry.size, 4)
    assert.equal(oldEntry.sha256, createHash('sha256').update('keep').digest('hex'))
    assert.equal(oldEntry.schemaVersion, null)
    assert.ok(!backupManifest.files.some((entry) => entry.path === 'backup-manifest.json'))
    const restoredTokens = JSON.parse(await readFile(join(target, 'tokens.json'), 'utf8'))
    assert.equal(restoredTokens.schemaVersion, 1)
    assert.equal(restoredTokens.tokens[0].hash, tokenHash)
    assert.ok(!(await readFile(join(target, 'tokens.json'), 'utf8')).includes(rawToken))
    assert.equal(await readFile(join(target, 'events/events.json'), 'utf8'), eventsJson)
    assert.ok((await readdir(target)).every((name) => !name.startsWith('.import-')), 'no import staging directory is left behind')

    const newerEventsHome = join(root, 'newer-events')
    await put(newerEventsHome, 'events/events.json', JSON.stringify({ schemaVersion: 2, version: 1, events: [] }))
    const newerEventsDoctor = run(['doctor', '--json'], newerEventsHome)
    assert.equal(newerEventsDoctor.status, 1)
    const newerEventsJson = JSON.parse(newerEventsDoctor.stdout)
    assert.ok(newerEventsJson.state.files.some((file) => file.file === 'events/events.json' && file.action === 'refuse'))
    assert.match(newerEventsJson.next, /upgrade agent-env-mcp-server/i)

    const targetBackup = join(target, backups[0])
    const dryRestore = run(['state', 'restore', targetBackup, '--dry-run'], target)
    assert.equal(dryRestore.status, 0, dryRestore.stderr)
    const dryRestoreJson = JSON.parse(dryRestore.stdout)
    assert.equal(dryRestoreJson.ok, true)
    assert.equal(dryRestoreJson.dryRun, true)
    assert.equal(dryRestoreJson.restored, 0)
    assert.match(dryRestore.stderr, /Dry run: would restore/)
    assert.ok(dryRestoreJson.files.includes('old.txt'))
    assert.equal(await readFile(join(target, 'tokens.json'), 'utf8').then(() => true, () => false), true, 'dry run leaves target untouched')

    const realRestore = run(['state', 'restore', targetBackup], target)
    assert.equal(realRestore.status, 0, realRestore.stderr)
    const realRestoreJson = JSON.parse(realRestore.stdout)
    assert.equal(realRestoreJson.ok, true)
    assert.equal(realRestoreJson.sourceKind, 'backup')
    assert.ok(realRestoreJson.restored >= 1)
    assert.match(realRestore.stderr, /State restored from/)
    assert.equal(await readFile(join(target, 'old.txt'), 'utf8'), 'keep')
    await assert.rejects(() => readFile(join(target, 'tokens.json'), 'utf8'), /ENOENT/)
    assert.ok((await readdir(target)).filter((name) => name.startsWith('state-backup-')).length >= 2)
    const archiveRestore = run(['state', 'restore', archive], target)
    assert.equal(archiveRestore.status, 0, archiveRestore.stderr)
    assert.equal(JSON.parse(archiveRestore.stdout).sourceKind, 'archive')
    assert.equal(await readFile(join(target, 'tokens.json'), 'utf8').then(() => true, () => false), true)
    const badRestore = run(['state', 'restore', join(root, 'missing-backup')], target)
    assert.equal(badRestore.status, 1)
    assert.match(badRestore.stderr, /does not exist/)

    const badManifestDir = join(root, 'cli-bad-manifest')
    await cp(targetBackup, badManifestDir, { recursive: true })
    const badManifest = JSON.parse(await readFile(join(badManifestDir, 'backup-manifest.json'), 'utf8'))
    badManifest.checksum.value = '0'.repeat(64)
    await writeFile(join(badManifestDir, 'backup-manifest.json'), JSON.stringify(badManifest, null, 2), 'utf8')
    const badManifestRestore = run(['state', 'restore', badManifestDir], target)
    assert.equal(badManifestRestore.status, 1)
    assert.match(badManifestRestore.stderr, /Backup manifest checksum mismatch/i)
    assert.equal(JSON.parse(badManifestRestore.stdout).ok, false)
    assert.equal(await readFile(join(target, 'tokens.json'), 'utf8').then(() => true, () => false), true)

    const unverifiedDir = join(root, 'cli-unverified-backup')
    await cp(targetBackup, unverifiedDir, { recursive: true })
    await rm(join(unverifiedDir, 'backup-manifest.json'))
    const unverifiedTarget = join(root, 'cli-unverified-target')
    await put(unverifiedTarget, 'existing.txt', 'replace me')
    const unverifiedRestore = run(['state', 'restore', unverifiedDir], unverifiedTarget)
    assert.equal(unverifiedRestore.status, 0, unverifiedRestore.stderr)
    assert.match(unverifiedRestore.stderr, /no backup-manifest\.json/i)
    const unverifiedJson = JSON.parse(unverifiedRestore.stdout)
    assert.ok(unverifiedJson.warnings.some((warning) => /no backup-manifest\.json/i.test(warning)))
    assert.equal(await readFile(join(unverifiedTarget, 'old.txt'), 'utf8'), 'keep')

    const retentionTarget = join(root, 'cli-retention-target')
    await put(retentionTarget, 'notes.txt', 'keep me')
    for (let index = 0; index < 3; index += 1) {
      const retentionImport = run(['state', 'import', archive, '--force', '--keep-backups', '2'], retentionTarget)
      assert.equal(retentionImport.status, 0, retentionImport.stderr)
    }
    const retentionBackups = (await readdir(retentionTarget)).filter((name) => name.startsWith('state-backup-'))
    assert.equal(retentionBackups.length, 2)
    const invalidRetention = run(['state', 'import', archive, '--force', '--keep-backups', '0'], retentionTarget)
    assert.equal(invalidRetention.status, 1)
    assert.match(invalidRetention.stderr, /positive integer/i)
    assert.equal(
      (await readdir(retentionTarget)).filter((name) => name.startsWith('state-backup-')).length,
      2,
      'invalid retention option changes nothing',
    )

    const corrupt = archiveText.replace(/"value": "([0-9a-f]{63})[0-9a-f]"/, (_all, prefix) => `"value": "${prefix}${archiveText.includes(`"value": "${prefix}0"`) ? '1' : '0'}"`)
    const corruptPath = join(root, 'corrupt.json')
    await writeFile(corruptPath, corrupt, 'utf8')
    const badVerify = run(['state', 'verify', corruptPath], home)
    assert.equal(badVerify.status, 1)
    assert.match(badVerify.stdout, /Checksum mismatch/i)

    await put(home, 'skills/future/SKILL.md', '---\nschema_version: 9\nname: Future\ndescription: Newer\n---\n\nBody.\n')
    const future = run(['doctor', '--json'], home)
    assert.equal(future.status, 1)
    const futureJson = JSON.parse(future.stdout)
    assert.equal(futureJson.ok, false)
    assert.ok(futureJson.checks.some((line) => line.status === 'fail' && line.label === 'schema'))
    assert.match(futureJson.next, /upgrade agent-env-mcp-server/i)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
