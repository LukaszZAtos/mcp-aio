import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { TokenStore } from '../agent-env-mcp-server/src/store/tokens.js'
import { AgentControlStore } from '../agent-env-mcp-server/src/store/agent-control.js'
import { corruptionSummary } from '../agent-env-mcp-server/src/store/quarantine.js'
import {
  inspectAgentHome,
  migrateAgentHome,
  readSchemaManifest,
  SchemaTooNewError,
  STORE_SCHEMA_VERSION,
} from '../agent-env-mcp-server/src/store/schema.js'
import { exportState, importState, verifyState } from '../agent-env-mcp-server/src/store/state-archive.js'

const root = await mkdtemp(join(tmpdir(), 'aenv-state-test-'))
const sha = (value: string): string => createHash('sha256').update(value).digest('hex')
const rawToken = 'aenv_12345678_0123456789abcdef0123456789abcdef'
const tokenHash = sha(rawToken)

async function put(home: string, relative: string, content: string): Promise<void> {
  const target = join(home, relative)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, content, 'utf8')
}

const currentTokens = (extra: Record<string, unknown> = {}): string =>
  JSON.stringify(
    {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      tokens: [
        {
          id: 'tok_1',
          label: 'agent',
          role: 'agent',
          scopes: ['mcp:call'],
          prefix: 'aenv_12345678',
          hash: tokenHash,
          tokenHash,
          createdAt: '2026-01-01T00:00:00.000Z',
          expiresAt: null,
          lastUsedAt: null,
          uses: 2,
          revokedAt: null,
          ...extra,
        },
      ],
    },
    null,
    2,
  ) + '\n'

// 1. Three older file shapes migrate: unversioned JSON records (tokens/apps),
// old schema version 0 tasks, and a SKILL.md without schema_version.
{
  const home = join(root, 'legacy')
  await put(
    home,
    'tokens.json',
    JSON.stringify({
      tokens: [
        {
          id: 'tok_old',
          label: 'old',
          role: 'agent',
          scopes: ['mcp:call'],
          prefix: 'aenv_12345678',
          tokenHash,
          createdAt: '2025-01-01T00:00:00.000Z',
          expiresAt: null,
          lastUsedAt: null,
          uses: 1,
          revokedAt: null,
        },
      ],
    }),
  )
  await put(home, 'apps.json', JSON.stringify({ apps: [] }))
  await put(
    home,
    'tasks.json',
    JSON.stringify({ version: 0, tasks: [{ id: 't1', title: 'Old task', status: 'todo' }] }),
  )
  await put(home, 'oauth-state.json', JSON.stringify({ updatedAt: '2025-01-01T00:00:00.000Z', pending: {}, codes: {}, sessions: {}, rateBuckets: {} }))
  await put(home, 'resume.json', JSON.stringify({ sessions: [] }))
  await put(home, 'skills/legacy-skill/SKILL.md', '---\nname: Legacy skill\ndescription: Before schema versions\n---\n\nKeep this body.\n')

  const report = await migrateAgentHome(home)
  assert.equal(report.schemaVersion, STORE_SCHEMA_VERSION)
  assert.equal(report.refused, 0)
  assert.ok(report.adopted + report.migrated >= 4, JSON.stringify(report.entries))

  const tokens = JSON.parse(await readFile(join(home, 'tokens.json'), 'utf8'))
  assert.equal(tokens.schemaVersion, STORE_SCHEMA_VERSION)
  assert.equal(tokens.tokens[0].id, 'tok_old')
  assert.equal(tokens.tokens[0].tokenHash, tokenHash)

  const apps = JSON.parse(await readFile(join(home, 'apps.json'), 'utf8'))
  assert.equal(apps.schemaVersion, STORE_SCHEMA_VERSION)

  const tasks = JSON.parse(await readFile(join(home, 'tasks.json'), 'utf8'))
  assert.equal(tasks.schemaVersion, STORE_SCHEMA_VERSION)
  assert.equal(tasks.version, STORE_SCHEMA_VERSION)
  assert.equal(tasks.tasks[0].title, 'Old task')

  const oauth = JSON.parse(await readFile(join(home, 'oauth-state.json'), 'utf8'))
  assert.equal(oauth.schemaVersion, STORE_SCHEMA_VERSION)
  const resume = JSON.parse(await readFile(join(home, 'resume.json'), 'utf8'))
  assert.equal(resume.schemaVersion, STORE_SCHEMA_VERSION)

  const skill = await readFile(join(home, 'skills/legacy-skill/SKILL.md'), 'utf8')
  assert.ok(skill.startsWith('---\nschema_version: 1\nname: Legacy skill\n'), skill)
  assert.match(skill, /Keep this body\./)

  const manifest = await readSchemaManifest(home)
  assert.equal(manifest?.schemaVersion, STORE_SCHEMA_VERSION)
  assert.ok((manifest?.migrated.length ?? 0) > 0)

  const second = await migrateAgentHome(home)
  assert.equal(second.migrated, 0)
  assert.equal(second.adopted, 0)
}

// 2. A newer schema version is refused with a clear instruction and is never overwritten.
{
  const home = join(root, 'newer')
  const futureSkill = '---\nschema_version: 3\nname: Future\ndescription: Newer\n---\n\nBody.\n'
  await put(home, 'skills/future/SKILL.md', futureSkill)
  await put(home, 'tokens.json', currentTokens({ schemaVersion: 9 }))
  const tokenBefore = await readFile(join(home, 'tokens.json'), 'utf8')
  await assert.rejects(
    () => migrateAgentHome(home),
    (error: unknown) => {
      assert.ok(error instanceof SchemaTooNewError)
      assert.match(error.message, /schema 3/)
      assert.match(error.message, /upgrade agent-env-mcp-server/i)
      assert.match(error.message, /No file was changed/i)
      return true
    },
  )
  assert.equal(await readFile(join(home, 'skills/future/SKILL.md'), 'utf8'), futureSkill)
  assert.equal(await readFile(join(home, 'tokens.json'), 'utf8'), tokenBefore)
  const inspection = await inspectAgentHome(home)
  assert.ok(inspection.refused >= 1)
  assert.equal(inspection.entries.find((entry) => entry.file.includes('future'))?.action, 'refuse')
  assert.equal(inspection.refused > 0, true)
}

// 3. Export omits raw tokens and secrets; verify checks checksum and versions without writes.
let exportedArchive = ''
let sourceHome = ''
{
  sourceHome = join(root, 'source')
  await put(sourceHome, 'tokens.json', currentTokens({ token: rawToken, rawToken }))
  await put(
    sourceHome,
    'tasks.json',
    JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, tasks: [{ id: 't1', title: 'Ship', status: 'todo' }] }),
  )
  await put(
    sourceHome,
    'apps.json',
    JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, apps: [] }),
  )
  await put(
    sourceHome,
    'oauth-clients.json',
    JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, clients: [] }),
  )
  await put(sourceHome, 'oauth-state.json', JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, updatedAt: '2026-01-01T00:00:00.000Z', pending: {}, codes: {}, sessions: {}, rateBuckets: {} }))
  await put(sourceHome, 'resilience.json', JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, updatedAt: '2026-01-01T00:00:00.000Z', breakers: {}, idempotency: {} }))
  await put(sourceHome, 'resume.json', JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, sessions: [] }))
  await put(sourceHome, 'secrets.json', '{"schemaVersion":1,"version":1,"secrets":{}}')
  await put(sourceHome, 'secrets.json.key', 'private-key-material')
  await put(sourceHome, 'skills/demo/SKILL.md', '---\nschema_version: 1\nname: Demo\ndescription: Demo skill\n---\n\nUse it.\n')
  await put(sourceHome, 'notes.txt', `A note that mentions ${rawToken}`)

  const archivePath = join(root, 'state-default.json')
  const exported = await exportState(sourceHome, archivePath)
  assert.equal(exported.ok, true)
  assert.equal(exported.withSecrets, false)
  assert.equal(exported.schemaVersion, STORE_SCHEMA_VERSION)
  assert.ok(exported.excluded.includes('secrets.json'))
  assert.ok(exported.excluded.includes('secrets.json.key'))
  assert.ok(!exported.fileList.includes('secrets.json'))
  assert.equal(exported.tokens.length, 1)
  assert.equal(exported.tokens[0].sha256, tokenHash)

  exportedArchive = await readFile(archivePath, 'utf8')
  assert.ok(!exportedArchive.includes(rawToken), 'archive must not contain the raw token')
  assert.ok(!exportedArchive.includes('private-key-material'))
  assert.ok(exportedArchive.includes(tokenHash))

  const verified = await verifyState(archivePath)
  assert.equal(verified.ok, true)
  assert.equal(verified.files, exported.files)
  assert.equal(verified.schema.supported, STORE_SCHEMA_VERSION)
  assert.equal(verified.schema.highest, STORE_SCHEMA_VERSION)
  assert.ok(verified.schema.files.some((file) => file.file === 'tokens.json' && file.schemaVersion === STORE_SCHEMA_VERSION))
  assert.deepEqual(verified.schema.pendingMigrations, [])
  assert.equal(verified.tokens[0].sha256, tokenHash)
  assert.equal(verified.withSecrets, false)
  const entriesAfterVerify = await readdir(join(root))
  assert.deepEqual(entriesAfterVerify.sort(), ['legacy', 'newer', 'source', 'state-default.json'].sort())

  const withSecretsPath = join(root, 'state-secrets.json')
  const secretExport = await exportState(sourceHome, withSecretsPath, { withSecrets: true })
  assert.equal(secretExport.withSecrets, true)
  assert.ok(secretExport.warnings.some((warning) => /WARNING: --with-secrets/.test(warning)))
  const secretArchive = JSON.parse(await readFile(withSecretsPath, 'utf8'))
  assert.ok(secretArchive.warning.includes('WARNING: --with-secrets'))
  assert.ok(Object.keys(secretArchive.payload.files).includes('secrets.json'))
  assert.ok(Object.keys(secretArchive.payload.files).includes('secrets.json.key'))
  assert.ok(!(await readFile(withSecretsPath, 'utf8')).includes(rawToken))
}

// 4. A corrupt archive checksum is rejected by verify and import; nothing is written.
{
  const archivePath = join(root, 'state-default.json')
  const parsed = JSON.parse(exportedArchive)
  parsed.checksum.value = `${parsed.checksum.value.slice(0, 63)}${parsed.checksum.value.endsWith('0') ? '1' : '0'}`
  const corruptPath = join(root, 'state-corrupt.json')
  await writeFile(corruptPath, JSON.stringify(parsed, null, 2), 'utf8')
  await assert.rejects(() => verifyState(corruptPath), /Checksum mismatch/i)
  const emptyTarget = join(root, 'empty-after-corrupt')
  await assert.rejects(() => importState(corruptPath, emptyTarget, { force: true }), /Checksum mismatch/i)
  assert.deepEqual(await readdir(emptyTarget).catch(() => []), [])

  const parsedFile = JSON.parse(exportedArchive)
  parsedFile.payload.files['tokens.json'].content += ' '
  const corruptFile = join(root, 'state-corrupt-file.json')
  await writeFile(corruptFile, JSON.stringify(parsedFile, null, 2), 'utf8')
  await assert.rejects(() => verifyState(corruptFile), /checksum mismatch for "tokens.json"/i)
  assert.equal(archivePath.includes('state-default'), true)
}

// 5. Import into a non-empty home without --force is refused and changes nothing.
{
  const target = join(root, 'occupied')
  await put(target, 'keep.txt', 'existing state')
  const before = await readdir(target)
  const archivePath = join(root, 'state-default.json')
  await assert.rejects(
    () => importState(archivePath, target),
    (error: unknown) => {
      assert.match(error instanceof Error ? error.message : '', /not empty/i)
      assert.match(error instanceof Error ? error.message : '', /--force/)
      return true
    },
  )
  assert.deepEqual(await readdir(target), before)
  assert.equal(await readFile(join(target, 'keep.txt'), 'utf8'), 'existing state')
}

// 6. Full export -> import into an empty home preserves tokens and state; --force backs up first.
{
  const target = join(root, 'restored')
  const archivePath = join(root, 'state-default.json')
  const imported = await importState(archivePath, target)
  assert.equal(imported.ok, true)
  assert.equal(imported.backup, null)
  assert.equal(imported.withSecrets, false)
  assert.equal(imported.schemaVersion, STORE_SCHEMA_VERSION)
  assert.ok(imported.imported >= 7)
  assert.ok(!imported.files.includes('secrets.json'))

  const tokens = JSON.parse(await readFile(join(target, 'tokens.json'), 'utf8'))
  assert.equal(tokens.schemaVersion, STORE_SCHEMA_VERSION)
  assert.equal(tokens.tokens[0].hash, tokenHash)
  assert.equal(tokens.tokens[0].tokenHash, tokenHash)
  const store = new TokenStore(join(target, 'tokens.json'))
  const listed = await store.list()
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, 'tok_1')
  assert.equal(listed[0].prefix, 'aenv_12345678')
  assert.equal(listed[0].active, true)

  const restoredSkill = await readFile(join(target, 'skills/demo/SKILL.md'), 'utf8')
  assert.match(restoredSkill, /schema_version: 1/)
  assert.match(restoredSkill, /Use it\./)
  const restoredNotes = await readFile(join(target, 'notes.txt'), 'utf8')
  assert.ok(!restoredNotes.includes(rawToken))
  assert.ok(restoredNotes.includes('sha256:'))
  const verifiedTarget = await inspectAgentHome(target)
  assert.equal(verifiedTarget.refused, 0)
  assert.equal(verifiedTarget.adopted + verifiedTarget.migrated, 0)

  await put(target, 'extra.txt', 'state before forced import')
  const forced = await importState(archivePath, target, { force: true })
  assert.ok(forced.backup)
  assert.ok(forced.backup.split('/').pop()?.startsWith('state-backup-'))
  const backupEntries = await readdir(forced.backup ?? '')
  assert.ok(backupEntries.includes('extra.txt'))
  assert.equal(await readFile(join(forced.backup ?? '', 'extra.txt'), 'utf8'), 'state before forced import')
  await assert.rejects(() => readFile(join(target, 'extra.txt'), 'utf8'), /ENOENT/)
}

// 7. Startup migration is visible in doctor and doctor --json prints the same data.
{
  const doctorHome = join(root, 'doctor-home')
  await put(
    doctorHome,
    'tokens.json',
    JSON.stringify({
      tokens: [
        {
          id: 'tok_doctor',
          label: 'doctor',
          role: 'agent',
          scopes: ['mcp:call'],
          prefix: 'aenv_12345678',
          tokenHash,
          createdAt: '2025-01-01T00:00:00.000Z',
          expiresAt: null,
          lastUsedAt: null,
          uses: 0,
          revokedAt: null,
        },
      ],
    }),
  )
  await put(doctorHome, 'skills/old/SKILL.md', '---\nname: Old\ndescription: No schema\n---\n\nBody.\n')
  await put(
    doctorHome,
    'tasks.json',
    JSON.stringify({ version: 0, tasks: [{ id: 't_old', title: 'Old task', status: 'todo' }] }),
  )
  process.env.AGENT_ENV_HOME = doctorHome
  process.env.AGENT_ENV_UI_PORT = '0'
  delete process.env.AENV_TOKEN
  delete process.env.AGENT_ENV_READ_ONLY

  await migrateAgentHome(doctorHome)
  const doctorModule = await import('../agent-env-mcp-server/src/doctor.js')
  const report = await doctorModule.runDoctor({ url: 'http://127.0.0.1:1/mcp' })
  assert.equal(report.schema.supported, STORE_SCHEMA_VERSION)
  const schemaLine = report.lines.find((item) => item.label === 'schema' && item.detail.startsWith('tokens.json:'))
  assert.ok(schemaLine, JSON.stringify(report.lines))
  assert.match(schemaLine.detail, /tokens\.json: v1 \(current\)/)
  const migrationLine = report.lines.find((item) => item.label === 'migration')
  assert.ok(migrationLine, JSON.stringify(report.lines))
  assert.match(migrationLine.detail, /last migration/i)
  assert.match(migrationLine.detail, /migrated [1-9]/)
  const tokensFile = report.schema.files.find((item) => item.file === 'tokens.json')
  assert.equal(tokensFile?.schemaVersion, STORE_SCHEMA_VERSION)
  assert.equal(tokensFile?.action, 'none')

  const json = JSON.parse(doctorModule.formatDoctorJson(report))
  assert.equal(json.ok, report.exitCode === 0)
  assert.equal(json.exitCode, report.exitCode)
  assert.equal(json.state.schemaVersion, STORE_SCHEMA_VERSION)
  assert.deepEqual(json.checks, report.lines)
  assert.deepEqual(json.lines, report.lines)
  assert.ok(json.state.files.some((item: { file: string; schemaVersion: number }) => item.file === 'tokens.json' && item.schemaVersion === STORE_SCHEMA_VERSION))
  assert.equal(json.state.migration.last.schemaVersion, STORE_SCHEMA_VERSION)
  assert.ok(json.state.migration.last.migrated.includes('tasks.json'))
}


// 8. R139 setup installer and config remote/OAuth variant (console tree).
{
  const { renderConfigSnippet } = await import('../agent-env-mcp-server/src/config-snippets.js')
  const { inspectHostConfig, runSetup } = await import('../agent-env-mcp-server/src/setup-installer.js')
  const entry = join(root, 'dist-entry.mjs')
  const remote = renderConfigSnippet('cursor', entry, { oauth: true })
  assert.ok(remote, 'cursor remote snippet is rendered')
  const remoteJson = JSON.parse(remote) as { mcpServers: Record<string, { url: string; headers?: unknown }> }
  assert.equal(remoteJson.mcpServers['mcp-aio'].url, 'https://mcp.zielu.uk/mcp?profile=gateway')
  assert.equal(remoteJson.mcpServers['mcp-aio'].headers, undefined, 'OAuth snippet has no token header')
  const tokenVariant = renderConfigSnippet('cursor', entry, { oauth: true, tokenEnv: 'AENV_TOKEN' })
  assert.ok(tokenVariant?.includes('Bearer ${env:AENV_TOKEN}'), 'token variant is only an environment reference')
  assert.ok(!/aenv_[0-9a-f]/.test(tokenVariant ?? ''), 'no token value in a snippet')

  const setupRoot = join(root, 'setup-r139')
  const setupHome = join(setupRoot, 'home')
  const setupProject = join(setupRoot, 'project')
  await mkdir(join(setupProject, '.cursor'), { recursive: true })
  await mkdir(setupHome, { recursive: true })
  const setupConfig = join(setupProject, '.cursor', 'mcp.json')
  await writeFile(setupConfig, JSON.stringify({ mcpServers: { keep: { command: 'echo' } } }, null, 2), 'utf8')
  const before = await readFile(setupConfig, 'utf8')
  const env = { HOME: setupHome, PATH: '/usr/bin:/bin' }
  const dry = await runSetup(['--host', 'cursor', '--json'], { cwd: setupProject, env })
  assert.equal(dry.exitCode, 0)
  assert.equal(dry.plan.wrote, false)
  assert.equal(await readFile(setupConfig, 'utf8'), before, 'dry-run leaves the host config unchanged')
  const applied = await runSetup(['--host', 'cursor', '--apply', '--json'], { cwd: setupProject, env })
  assert.equal(applied.exitCode, 0)
  assert.equal(applied.plan.wrote, true)
  assert.equal(applied.plan.backup, `${setupConfig}.bak`)
  const merged = JSON.parse(await readFile(setupConfig, 'utf8')) as { mcpServers: Record<string, { command?: string; url?: string }> }
  assert.equal(merged.mcpServers.keep.command, 'echo', 'other servers stay untouched')
  assert.equal(merged.mcpServers['mcp-aio'].url, 'https://mcp.zielu.uk/mcp?profile=gateway')
  assert.ok(!JSON.stringify(merged).includes('Authorization'), 'no token or authorization header is written')
  assert.equal((await stat(setupConfig)).mode & 0o777, 0o600)
  assert.equal((await stat(`${setupConfig}.bak`)).mode & 0o777, 0o600)
  const again = await runSetup(['--host', 'cursor', '--apply', '--json'], { cwd: setupProject, env })
  assert.equal(again.plan.action, 'unchanged', 'second apply is idempotent')
  const names = Object.keys((JSON.parse(await readFile(setupConfig, 'utf8')) as { mcpServers: Record<string, unknown> }).mcpServers)
  assert.deepEqual(names.sort(), ['keep', 'mcp-aio'], 'no duplicate entry is created')

  // doctor --host reports the entry without printing a header value.
  const secretConfig = join(setupProject, '.cursor', 'secret.json')
  await writeFile(secretConfig, JSON.stringify({ mcpServers: { 'mcp-aio': { url: 'http://127.0.0.1:1/mcp', headers: { Authorization: 'Bearer DO_NOT_PRINT_ME' } } } }), 'utf8')
  const inspected = await inspectHostConfig('cursor', setupProject, env as NodeJS.ProcessEnv, secretConfig)
  assert.equal(inspected[0]?.found, true)
  assert.equal(inspected[0]?.entryName, 'mcp-aio')
  assert.ok(!JSON.stringify(inspected).includes('DO_NOT_PRINT_ME'), 'inspection hides header values')
  const doctorReport = await (await import('../agent-env-mcp-server/src/doctor.js')).runDoctor({ host: 'cursor', configPath: secretConfig, url: 'http://127.0.0.1:1/mcp' })
  const hostLine = doctorReport.lines.find((item: { label: string }) => item.label === 'host')
  assert.ok(hostLine, 'doctor --host adds a host check line')
  assert.equal(hostLine.status, 'ok')
  assert.match(hostLine.detail, /mcp-aio/)
  assert.ok(!JSON.stringify(doctorReport).includes('DO_NOT_PRINT_ME'), 'doctor never prints header values')
}

// 9. R155: corrupt tokens.json/agents.json are quarantined next to the
// original (0600), never read as empty and never overwritten by an empty save.
{
  const qHome = join(root, 'quarantine-home')
  await mkdir(qHome, { recursive: true })
  const brokenTokens = '{"schemaVersion":1,"tokens":[{"id":"tok_keep","label":"keep"'
  await put(qHome, 'tokens.json', brokenTokens)
  const tokenStore = new TokenStore(join(qHome, 'tokens.json'))
  await tokenStore.init()
  assert.equal(await readFile(join(qHome, 'tokens.json'), 'utf8'), brokenTokens)
  const tokenCopies = (await readdir(qHome)).filter((name) => name.startsWith('tokens.json.corrupt-'))
  assert.equal(tokenCopies.length, 1, 'one quarantine copy of tokens.json')
  assert.equal((await stat(join(qHome, tokenCopies[0]!))).mode & 0o777, 0o600)
  assert.equal(await readFile(join(qHome, tokenCopies[0]!), 'utf8'), brokenTokens)
  await assert.rejects(() => tokenStore.list(), /corrupt/i)
  await assert.rejects(() => tokenStore.create({ label: 'new-agent' }), /corrupt/i)
  assert.equal(await tokenStore.verify(rawToken), null)
  assert.equal(await readFile(join(qHome, 'tokens.json'), 'utf8'), brokenTokens, 'corrupt file is not overwritten')

  const brokenAgents = '{"version":1,"agents":[{"id":"agt_keep","name":"Keep"'
  await put(qHome, 'agents.json', brokenAgents)
  const agentStore = new AgentControlStore(join(qHome, 'agents.json'))
  await agentStore.init()
  assert.equal(await readFile(join(qHome, 'agents.json'), 'utf8'), brokenAgents)
  const agentCopies = (await readdir(qHome)).filter((name) => name.startsWith('agents.json.corrupt-'))
  assert.equal(agentCopies.length, 1, 'one quarantine copy of agents.json')
  assert.equal((await stat(join(qHome, agentCopies[0]!))).mode & 0o777, 0o600)
  await assert.rejects(() => agentStore.listAgents(), /corrupt/i)
  await assert.rejects(() => agentStore.createAgent({ name: 'New', role: 'helper' }, 'operator'), /corrupt/i)
  assert.equal(await readFile(join(qHome, 'agents.json'), 'utf8'), brokenAgents, 'corrupt file is not overwritten')

  const summary = corruptionSummary()
  assert.ok(summary.count >= 2)
  assert.ok((summary.byStore.tokens ?? 0) >= 1)
  assert.ok((summary.byStore.agents ?? 0) >= 1)
  assert.equal(JSON.stringify(summary).includes(rawToken), false, 'the registry never contains a token secret')

  const archive = join(root, 'quarantine-export.json')
  const exported = await exportState(qHome, archive)
  assert.ok(exported.fileList.includes('tokens.json'))
  assert.ok(!exported.fileList.some((name) => name.includes('.corrupt-')), 'quarantine copies stay out of export')
  assert.ok(!exported.fileList.some((name) => name.startsWith('.quarantine/')))
}

await rm(root, { recursive: true, force: true })
console.log('state.test.ts: all checks passed')
