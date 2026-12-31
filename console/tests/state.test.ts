import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, truncate, utimes, writeFile } from 'node:fs/promises'
import { hostname, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import { SecretStore } from '../agent-env-mcp-server/src/store/secrets.js'
import { TokenStore } from '../agent-env-mcp-server/src/store/tokens.js'
import { EventStore } from '../agent-env-mcp-server/src/store/events.js'
import { WebhookService } from '../agent-env-mcp-server/src/store/webhooks.js'
import { AgentControlStore } from '../agent-env-mcp-server/src/store/agent-control.js'
import { BudgetStore } from '../agent-env-mcp-server/src/store/budgets.js'
import { ConsentStore } from '../agent-env-mcp-server/src/store/consents.js'
import { OutcomeStore } from '../agent-env-mcp-server/src/store/outcomes.js'
import { GroundedReflectionStore } from '../agent-env-mcp-server/src/store/grounded-reflections.js'
import { PriceStore, RouteStore, ReceiptStore } from '../agent-env-mcp-server/src/store/routing.js'
import { UsageLearningStore } from '../agent-env-mcp-server/src/store/usage-learning.js'
import { SandboxStore } from '../agent-env-mcp-server/src/store/sandboxes.js'
import { PolicyStore } from '../agent-env-mcp-server/src/store/policies.js'
import { HandoverStore } from '../agent-env-mcp-server/src/store/handovers.js'
import { MemoryStore } from '../agent-env-mcp-server/src/store/memory.js'
import { registerMemoryTools } from '../agent-env-mcp-server/src/tools/memory.js'
import { WorkflowStore } from '../agent-env-mcp-server/src/store/workflows.js'
import { CorruptStateFileError, readJsonStateFile } from '../agent-env-mcp-server/src/lib/json-store.js'
import { readTextFileCapped, FileTooLargeError } from '../agent-env-mcp-server/src/lib/bounded-read.js'
import { FeedbackStore } from '../agent-env-mcp-server/src/store/feedback.js'
import { SweeperAndPrioritizerStore } from '../agent-env-mcp-server/src/store/sweeper-prioritizer.js'
import { DojoMultimodalDriftStore } from '../agent-env-mcp-server/src/store/dojo-multimodal-drift.js'
import { AgentEfficiencyHubStore } from '../agent-env-mcp-server/src/store/agent-efficiency-hub.js'
import { DojoTemplateLibraryStore } from '../agent-env-mcp-server/src/store/dojo-templates-executive.js'
import { corruptionSummary } from '../agent-env-mcp-server/src/store/quarantine.js'
import {
  inspectAgentHome,
  assertSkillSchemaNotNewer,
  migrateAgentHome,
  readSchemaManifest,
  SchemaTooNewError,
  STORE_SCHEMA_VERSION,
} from '../agent-env-mcp-server/src/store/schema.js'
import {
  BACKUP_MANIFEST_FILE,
  DEFAULT_BACKUP_RETENTION,
  exportState,
  importState,
  restoreState,
  verifyState,
} from '../agent-env-mcp-server/src/store/state-archive.js'

const root = await mkdtemp(join(tmpdir(), 'aenv-state-test-'))
const sha = (value: string): string => createHash('sha256').update(value).digest('hex')
const rawToken = 'aenv_12345678_0123456789abcdef0123456789abcdef'
const tokenHash = sha(rawToken)

async function put(home: string, relative: string, content: string): Promise<void> {
  const target = join(home, relative)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, content, 'utf8')
}

async function collectBackupFileNames(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...(await collectBackupFileNames(dir, rel)))
    else if (entry.isFile() && rel !== BACKUP_MANIFEST_FILE) out.push(rel)
  }
  return out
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

{
  const home = join(root, 'skill-version-migration')
  const legacy = '---\nname: Old\nschema_version: 0\ndescription: old\n---\n\nschema_version: 42\n'
  const duplicate = '---\nschema_version: 1\nschema_version: 1\nname: Duplicate\n---\n\nBody\n'
  const future = '---\nschema_version: 1\nschema_version: 9\nname: Future\n---\n'
  await put(home, 'skills/legacy/SKILL.md', legacy)
  await put(home, 'skills/duplicate/SKILL.md', duplicate)
  await mkdir(join(home, 'skills/empty'), { recursive: true })
  const report = await migrateAgentHome(home)
  assert.equal(report.entries.filter(e => e.kind === 'skill').length, 2)
  assert.equal(await readFile(join(home, 'skills/legacy/SKILL.md'), 'utf8'), legacy.replace('version: 0', 'version: 1'))
  assert.equal(await readFile(join(home, 'skills/duplicate/SKILL.md'), 'utf8'), duplicate.replace('schema_version: 1\n', ''))
  assert.equal((await migrateAgentHome(home)).migrated, 0)
  assert.throws(() => assertSkillSchemaNotNewer(future, 'SKILL.md'), SchemaTooNewError)
  await put(home, 'skills/z-future/SKILL.md', future)
  await put(home, 'skills/legacy/SKILL.md', legacy)
  await assert.rejects(migrateAgentHome(home), SchemaTooNewError)
  assert.equal(await readFile(join(home, 'skills/legacy/SKILL.md'), 'utf8'), legacy)
  assert.equal(await readFile(join(home, 'skills/z-future/SKILL.md'), 'utf8'), future)
  await rm(home, { recursive: true })
}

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
  const { renderHostConfig } = await import('../agent-env-mcp-server/src/hostconfig.js')
  const { inspectHostConfig, runSetup } = await import('../agent-env-mcp-server/src/setup-installer.js')
  const entry = join(root, 'dist-entry.mjs')
  const remote = renderConfigSnippet('cursor', entry, { oauth: true })
  assert.ok(remote, 'cursor remote snippet is rendered')
  const remoteJson = JSON.parse(remote) as { mcpServers: Record<string, { url: string; headers?: unknown }> }
  assert.equal(remoteJson.mcpServers['mcp-aio'].url, 'https://your-server.example/mcp?profile=gateway')
  assert.equal(remoteJson.mcpServers['mcp-aio'].headers, undefined, 'OAuth snippet has no token header')
  const tokenVariant = renderConfigSnippet('cursor', entry, { oauth: true, tokenEnv: 'AENV_TOKEN' })
  assert.ok(tokenVariant?.includes('Bearer ${env:AENV_TOKEN}'), 'token variant is only an environment reference')
  assert.ok(!/aenv_[0-9a-f]/.test(tokenVariant ?? ''), 'no token value in a snippet')

  // R239: OpenClaw and OpenCode header reference syntax matches their host docs in every snippet path.
  const openclawParsed = JSON.parse(renderConfigSnippet('openclaw', entry, { oauth: true, tokenEnv: 'AENV_TOKEN' }) ?? '{}')
  assert.equal(openclawParsed.mcp.servers['mcp-aio'].headers.Authorization, 'Bearer ${AENV_TOKEN}', 'OpenClaw header uses ${VAR}')
  const opencodeParsed = JSON.parse(renderConfigSnippet('opencode', entry, { oauth: true, tokenEnv: 'AENV_TOKEN' }) ?? '{}')
  assert.equal(opencodeParsed.mcp.servers['mcp-aio'].headers.Authorization, 'Bearer ${env:AENV_TOKEN}', 'OpenCode header uses ${env:VAR}')
  const openclawHost = JSON.parse(renderHostConfig('openclaw', entry, { oauth: true, tokenEnv: 'AENV_TOKEN' }))
  assert.equal(openclawHost.mcp.servers['mcp-aio'].headers.Authorization, 'Bearer ${AENV_TOKEN}', 'renderHostConfig OpenClaw header uses ${VAR}')
  const opencodeHost = JSON.parse(renderHostConfig('opencode', entry, { oauth: true, tokenEnv: 'AENV_TOKEN' }))
  assert.equal(opencodeHost.mcp.servers['mcp-aio'].headers.Authorization, 'Bearer ${env:AENV_TOKEN}', 'renderHostConfig OpenCode header uses ${env:VAR}')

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
  const opencodePlan = await runSetup(['--host', 'opencode', '--json', '--token-env', 'AENV_TOKEN'], { cwd: setupProject, env })
  assert.equal(opencodePlan.exitCode, 0)
  assert.equal(JSON.parse(opencodePlan.plan.snippet).mcp.servers['mcp-aio'].headers.Authorization, 'Bearer ${env:AENV_TOKEN}', 'setup OpenCode header uses ${env:VAR}')
  const openclawPlan = await runSetup(['--host', 'openclaw', '--json', '--token-env', 'AENV_TOKEN'], { cwd: setupProject, env })
  assert.equal(openclawPlan.exitCode, 0)
  assert.equal(JSON.parse(openclawPlan.plan.snippet).mcp.servers['mcp-aio'].headers.Authorization, 'Bearer ${AENV_TOKEN}', 'setup OpenClaw header uses ${VAR}')
  assert.equal(await readFile(setupConfig, 'utf8'), before, 'dry-run leaves the host config unchanged')
  const applied = await runSetup(['--host', 'cursor', '--apply', '--json'], { cwd: setupProject, env })
  assert.equal(applied.exitCode, 0)
  assert.equal(applied.plan.wrote, true)
  assert.equal(applied.plan.backup, `${setupConfig}.bak`)
  const merged = JSON.parse(await readFile(setupConfig, 'utf8')) as { mcpServers: Record<string, { command?: string; url?: string }> }
  assert.equal(merged.mcpServers.keep.command, 'echo', 'other servers stay untouched')
  assert.equal(merged.mcpServers['mcp-aio'].url, 'https://your-server.example/mcp?profile=gateway')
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

// 9b. R163: every whole-file JSON store quarantines a corrupt file instead of
// resetting it; the file stays intact, the 0600 copy is in the registry, and
// read/write return the error naming the copy.
{
  const qHome = join(root, 'quarantine-r163')
  await mkdir(qHome, { recursive: true })
  const brokenPolicies = '{"version":1,"rules":[{"id":"pol_keep"'
  await put(qHome, 'policies.json', brokenPolicies)
  await put(qHome, 'approvals.json', '{"version":1,"approvals":[{"id":"apr_keep"')
  const policiesStore = new PolicyStore(join(qHome, 'policies.json'), join(qHome, 'approvals.json'))
  await policiesStore.init()
  assert.equal(await readFile(join(qHome, 'policies.json'), 'utf8'), brokenPolicies, 'policies.json is not overwritten')
  await assert.rejects(() => policiesStore.listRules(), /corrupt.*policies\.json\.corrupt/i)
  await assert.rejects(() => policiesStore.upsertRule({ id: 'pol_new', toolPattern: 'x', riskLevel: 'low', action: 'allow', description: 'x' }), /corrupt/i)
  await assert.rejects(() => policiesStore.listApprovals(), /corrupt.*approvals\.json\.corrupt/i)
  await assert.rejects(() => policiesStore.createApprovalRequest({ sessionId: 's1', agent: 'a', tool: 'fs_read', args: {}, riskLevel: 'low', reason: 'test' }), /corrupt/i)
  assert.equal(await readFile(join(qHome, 'approvals.json'), 'utf8'), '{"version":1,"approvals":[{"id":"apr_keep"', 'approvals.json is not overwritten')

  const budgetStore = new BudgetStore(join(qHome, 'budgets.json'), join(qHome, 'budgets.jsonl'))
  await put(qHome, 'budgets.json', '{"version":1,"envelopes":{"task:keep":{"id":"task:keep","ref":"keep","limitUsd":1,"limitTokens":10}')
  await budgetStore.init()
  const brokenBudgets = await readFile(join(qHome, 'budgets.json'), 'utf8')
  await assert.rejects(() => budgetStore.read(), /corrupt.*budgets\.json\.corrupt/i)
  await assert.rejects(() => budgetStore.set({ scope: 'task', ref: 'other' }), /corrupt/i)
  assert.equal(await readFile(join(qHome, 'budgets.json'), 'utf8'), brokenBudgets, 'budgets.json is not overwritten')

  const workflowStore = new WorkflowStore(join(qHome, 'workflows.json'))
  const brokenWorkflows = '{"version":1,"workflows":[{"id":"wf_keep"}],"runs":['
  await put(qHome, 'workflows.json', brokenWorkflows)
  await workflowStore.init()
  assert.equal(await readFile(join(qHome, 'workflows.json'), 'utf8'), brokenWorkflows, 'workflows.json is not overwritten')
  await assert.rejects(() => workflowStore.list(), /corrupt.*workflows\.json\.corrupt/i)
  await assert.rejects(() => workflowStore.save({ name: 'x', steps: [{ id: 's1', title: 's1', kind: 'mcp_tool', toolName: 'memory_list' }] }), /corrupt/i)
  assert.equal(await readFile(join(qHome, 'workflows.json'), 'utf8'), brokenWorkflows, 'workflows.json is still not overwritten')

  for (const file of ['policies.json', 'approvals.json', 'budgets.json', 'workflows.json']) {
    const copies = (await readdir(qHome)).filter((name) => name.startsWith(`${file}.corrupt-`))
    assert.equal(copies.length, 1, `one quarantine copy of ${file}`)
    assert.equal((await stat(join(qHome, copies[0]!))).mode & 0o777, 0o600, `${file} copy is 0600`)
    assert.equal(await readFile(join(qHome, copies[0]!), 'utf8'), await readFile(join(qHome, file), 'utf8'))
  }
  const summary = corruptionSummary()
  for (const store of ['policies', 'approvals', 'budgets', 'workflows']) {
    assert.ok((summary.byStore[store] ?? 0) >= 1, `${store} is in the quarantine registry`)
  }
  const archive = join(root, 'quarantine-r163-export.json')
  const exported = await exportState(qHome, archive)
  assert.ok(!exported.fileList.some((name) => name.includes('.corrupt-')), 'R163 quarantine copies stay out of export')
  assert.ok(!exported.fileList.some((name) => name.startsWith('.quarantine/')))
}

// 10. R157 L3: a live lock is never stolen, the heartbeat keeps a lock fresh,
// a dead lock is recovered with an audit entry, release removes only its own
// lock, and two processes writing one store lose no updates.
{
  const lockModule = await import('../agent-env-mcp-server/src/lib/lock.js')
  const { withLock, LockTimeoutError } = lockModule
  const lockRoot = join(root, 'locks-l3')
  const lockDir = join(lockRoot, '.locks')
  const lockPath = join(lockDir, 'shared.lock')
  await mkdir(lockDir, { recursive: true })

  // Live pid with an old mtime/ts: never stale, never removed, contender times out.
  await writeFile(
    lockPath,
    JSON.stringify({ pid: process.pid, ts: Date.now() - 60_000, nonce: 'live-owner', host: hostname() }),
    'utf8',
  )
  const old = new Date(Date.now() - 60_000)
  await utimes(lockPath, old, old)
  const beforeRaw = await readFile(lockPath, 'utf8')
  let ran = false
  await assert.rejects(
    () =>
      withLock(
        lockDir,
        'shared',
        async () => {
          ran = true
        },
        { timeoutMs: 150, staleMs: 50, heartbeatMs: 1_000 },
      ),
    (error: unknown) => {
      assert.ok(error instanceof LockTimeoutError)
      assert.equal((error as { code?: string }).code, 'LOCK_TIMEOUT')
      assert.match((error as Error).message, /shared/)
      assert.match((error as Error).message, new RegExp(`pid ${process.pid}`))
      return true
    },
  )
  assert.equal(ran, false, 'the function must not run without the lock')
  assert.equal(await readFile(lockPath, 'utf8'), beforeRaw, 'a live lock file is not touched')
  assert.ok(Math.abs((await stat(lockPath)).mtimeMs - old.getTime()) < 2, 'a live lock mtime is not touched')
  await assert.rejects(() => stat(join(lockDir, 'recovery.jsonl')), /ENOENT/, 'no recovery audit for a live lock')
  await rm(lockPath, { force: true })

  // Dead pid: recovered with an audit entry, owned by this process, then released.
  const deadChild = spawn(process.execPath, ['-e', 'process.exit(0)'])
  const deadPid = deadChild.pid!
  await new Promise<void>((resolve) => deadChild.on('exit', () => resolve()))
  await writeFile(lockPath, JSON.stringify({ pid: deadPid, ts: Date.now(), nonce: 'dead-owner', host: hostname() }), 'utf8')
  const capturedOwners: Array<{ pid?: number; nonce?: string }> = []
  await withLock(
    lockDir,
    'shared',
    async () => {
      capturedOwners.push(JSON.parse(await readFile(lockPath, 'utf8')))
    },
    { timeoutMs: 1_000, staleMs: 60_000 },
  )
  const insideOwner = capturedOwners[0]
  assert.ok(insideOwner, 'lock was acquired after recovering the dead owner')
  assert.equal(insideOwner.pid, process.pid)
  assert.ok(typeof insideOwner.nonce === 'string' && insideOwner.nonce !== 'dead-owner')
  await assert.rejects(() => stat(lockPath), /ENOENT/, 'release removes our own lock')
  const audit = (await readFile(join(lockDir, 'recovery.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>)
  const auditEntry = audit.find((entry) => entry.stalePid === deadPid)
  assert.ok(auditEntry, 'recovering a dead lock writes an audit entry')
  assert.equal(auditEntry.staleNonce, 'dead-owner')
  assert.equal(auditEntry.lock, 'shared.lock')
  assert.equal(auditEntry.recoveredBy, process.pid)
  assert.match(String(auditEntry.reason), /not running/)

  // Heartbeat keeps ts and mtime fresh while the holder is alive.
  let firstTs = 0
  await withLock(
    lockDir,
    'heartbeat',
    async () => {
      const heartbeatPath = join(lockDir, 'heartbeat.lock')
      const first = JSON.parse(await readFile(heartbeatPath, 'utf8')) as { ts: number }
      firstTs = first.ts
      const firstMtime = (await stat(heartbeatPath)).mtimeMs
      // Wait for the observable change instead of sleeping a fixed time, and
      // prove every read during heartbeats is complete JSON (atomic replace).
      const deadline = Date.now() + 2_000
      let afterTs = firstTs
      let afterMtime = firstMtime
      while (Date.now() < deadline && (afterTs <= firstTs || afterMtime <= firstMtime)) {
        await new Promise((resolve) => setTimeout(resolve, 5))
        const raw = await readFile(heartbeatPath, 'utf8')
        let parsed: { ts: number }
        try {
          parsed = JSON.parse(raw) as { ts: number }
        } catch (error) {
          assert.fail(`heartbeat lock file is always complete JSON: ${(error as Error).message}`)
        }
        afterTs = parsed.ts
        afterMtime = (await stat(heartbeatPath)).mtimeMs
      }
      assert.ok(afterTs > firstTs, 'heartbeat refreshes ts')
      assert.ok(afterMtime > firstMtime, 'heartbeat refreshes mtime')
    },
    { heartbeatMs: 20, staleMs: 40 },
  )

  // A lock whose heartbeat stops becomes stale, is recovered, and the recovery
  // audit reports the missing heartbeat.
  const stoppedHeartbeatPath = join(lockDir, 'stopped-heartbeat.lock')
  await writeFile(
    stoppedHeartbeatPath,
    JSON.stringify({ pid: process.pid, ts: Date.now() - 5_000, nonce: 'stopped-heartbeat-owner', host: hostname() }),
    'utf8',
  )
  const stoppedBeat = new Date(Date.now() - 5_000)
  await utimes(stoppedHeartbeatPath, stoppedBeat, stoppedBeat)
  const previousStaleEnv = process.env.AGENT_ENV_LOCK_STALE_MS
  process.env.AGENT_ENV_LOCK_STALE_MS = '50'
  let stoppedHeartbeatRan = false
  try {
    await withLock(
      lockDir,
      'stopped-heartbeat',
      async () => {
        stoppedHeartbeatRan = true
      },
      { timeoutMs: 1_000, staleMs: 10_000, heartbeatMs: 1_000 },
    )
  } finally {
    if (previousStaleEnv === undefined) delete process.env.AGENT_ENV_LOCK_STALE_MS
    else process.env.AGENT_ENV_LOCK_STALE_MS = previousStaleEnv
  }
  assert.equal(stoppedHeartbeatRan, true, 'a lock with a stopped heartbeat is recovered')
  const recoveryAfterStop = (await readFile(join(lockDir, 'recovery.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>)
  const stoppedEntry = recoveryAfterStop.find((entry) => entry.staleNonce === 'stopped-heartbeat-owner')
  assert.ok(stoppedEntry, 'recovering a lock with a stopped heartbeat writes an audit entry')
  assert.equal(stoppedEntry.stalePid, process.pid)
  assert.match(String(stoppedEntry.reason), /no heartbeat for \d+ ms \(AGENT_ENV_LOCK_STALE_MS=50\)/)

  // Release leaves a foreign lock in place (nonce mismatch).
  await withLock(
    lockDir,
    'foreign',
    async () => {
      await writeFile(
        join(lockDir, 'foreign.lock'),
        JSON.stringify({ pid: process.pid, ts: Date.now(), nonce: 'foreign-owner', host: hostname() }),
        'utf8',
      )
      await new Promise((resolve) => setTimeout(resolve, 40))
    },
    { heartbeatMs: 10 },
  )
  const foreign = JSON.parse(await readFile(join(lockDir, 'foreign.lock'), 'utf8')) as { nonce: string }
  assert.equal(foreign.nonce, 'foreign-owner', 'release must not delete a foreign lock')
  await rm(join(lockDir, 'foreign.lock'), { force: true })

  // Two processes increment one counter through the same lock: no lost writes.
  const contentionDir = join(lockRoot, 'contention')
  const contentionLocks = join(contentionDir, '.locks')
  await mkdir(contentionDir, { recursive: true })
  const counterFile = join(contentionDir, 'counter.json')
  await writeFile(counterFile, JSON.stringify({ count: 0 }), 'utf8')
  const childScript = join(process.cwd(), 'tests', 'fixtures', 'lock-contention-child.ts')
  const tsxBin = join(process.cwd(), 'node_modules', '.bin', 'tsx')
  const startAt = Date.now() + 120
  const runCounterChild = (): Promise<{ code: number | null; stderr: string }> =>
    new Promise((resolve, reject) => {
      const child = spawn(tsxBin, [childScript, contentionLocks, counterFile, '25', String(startAt)], {
        cwd: process.cwd(),
        stdio: ['ignore', 'ignore', 'pipe'],
      })
      let stderr = ''
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk)
      })
      child.on('error', reject)
      child.on('exit', (code) => resolve({ code, stderr }))
    })
  const [firstChild, secondChild] = await Promise.all([runCounterChild(), runCounterChild()])
  assert.equal(firstChild.code, 0, firstChild.stderr)
  assert.equal(secondChild.code, 0, secondChild.stderr)
  const counter = JSON.parse(await readFile(counterFile, 'utf8')) as { count: number }
  assert.equal(counter.count, 50, 'two processes must not lose locked writes')
}

// 11. R157 L4: events/ history round-trips through export/import and migration
// scans it; a newer events/ schema stops the home; a failed import leaves every
// file in the home unchanged; R155 quarantine copies stay out of the archive and
// stay in the home.
{
  const eventsHome = join(root, 'events-source')
  const eventsJson = JSON.stringify({
    schemaVersion: STORE_SCHEMA_VERSION,
    version: 1,
    nextSeq: 2,
    events: [{ seq: 1, type: 'task.updated', at: '2026-12-18T00:00:00.000Z' }],
  })
  const eventsJsonl = `${JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, type: 'task.updated' })}\n`
  const webhooksJson = JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, webhooks: [] })
  await put(eventsHome, 'events/events.json', eventsJson)
  await put(eventsHome, 'events/events.jsonl', eventsJsonl)
  await put(eventsHome, 'events/webhooks.json', webhooksJson)
  await put(eventsHome, 'tokens.json', currentTokens())
  const eventsArchive = join(root, 'state-events.json')
  const exportedEvents = await exportState(eventsHome, eventsArchive)
  assert.ok(exportedEvents.fileList.includes('events/events.json'))
  assert.ok(exportedEvents.fileList.includes('events/events.jsonl'))
  assert.ok(exportedEvents.fileList.includes('events/webhooks.json'))

  const importedTarget = join(root, 'events-target')
  await put(importedTarget, '.quarantine/events/events.keep.json', '{}')
  const corruptCopy = 'tokens.json.corrupt-2026-12-18T00-00-00-000Z'
  await put(importedTarget, corruptCopy, '{"tokens":[')
  await put(importedTarget, 'keep.txt', 'old')
  const importedEvents = await importState(eventsArchive, importedTarget, { force: true })
  assert.ok(importedEvents.files.includes('events/events.json'))
  assert.equal(await readFile(join(importedTarget, 'events/events.json'), 'utf8'), eventsJson)
  assert.equal(await readFile(join(importedTarget, 'events/events.jsonl'), 'utf8'), eventsJsonl)
  assert.equal(await readFile(join(importedTarget, 'events/webhooks.json'), 'utf8'), webhooksJson)
  assert.ok(!exportedEvents.fileList.some((name) => name.includes('.corrupt-') || name.startsWith('.quarantine/')))
  assert.equal(await readFile(join(importedTarget, corruptCopy), 'utf8'), '{"tokens":[', 'R155 quarantine copy stays in the home')
  assert.equal(await readFile(join(importedTarget, '.quarantine/events/events.keep.json'), 'utf8'), '{}')
  const importedNames = await readdir(importedTarget)
  assert.equal(importedNames.some((name) => name.startsWith('.import-')), false, 'no staging directory is left behind')
  const inspectedEvents = await inspectAgentHome(importedTarget)
  assert.equal(inspectedEvents.refused, 0)
  assert.ok(inspectedEvents.entries.some((entry) => entry.file === 'events/events.json' && entry.action === 'none'))
  assert.ok(inspectedEvents.entries.some((entry) => entry.file === 'events/webhooks.json' && entry.action === 'none'))
  assert.ok(inspectedEvents.entries.some((entry) => entry.file === 'events/events.jsonl' && entry.kind === 'jsonl'))

  // Newer schema in events/ (JSON or JSONL) refuses to open the home and keeps bytes.
  const newerEventsHome = join(root, 'events-newer')
  const newerEventsJson = JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION + 1, version: 1, events: [] })
  await put(newerEventsHome, 'events/events.json', newerEventsJson)
  await assert.rejects(
    () => migrateAgentHome(newerEventsHome),
    (error: unknown) => {
      assert.ok(error instanceof SchemaTooNewError)
      assert.match((error as Error).message, /events[\\/]events\.json/)
      return true
    },
  )
  assert.equal(await readFile(join(newerEventsHome, 'events/events.json'), 'utf8'), newerEventsJson)
  const newerEventsJsonlHome = join(root, 'events-newer-jsonl')
  await put(newerEventsJsonlHome, 'events/events.jsonl', `${JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION + 1, type: 'x' })}\n`)
  await assert.rejects(() => migrateAgentHome(newerEventsJsonlHome), SchemaTooNewError)
  const inspectedNewerJsonl = await inspectAgentHome(newerEventsJsonlHome)
  assert.ok(inspectedNewerJsonl.refused >= 1)
  assert.ok(inspectedNewerJsonl.entries.some((entry) => entry.file === 'events/events.jsonl' && entry.action === 'refuse'))

  // A newer schema inside an archive is refused before the target is touched.
  const newerSource = join(root, 'events-archive-newer')
  await put(newerSource, 'events/events.json', newerEventsJson)
  const newerArchive = join(root, 'state-newer-events.json')
  await exportState(newerSource, newerArchive)
  const untouchedTarget = join(root, 'untouched-target')
  await assert.rejects(() => importState(newerArchive, untouchedTarget), /newer than this release supports/i)
  assert.deepEqual(await readdir(untouchedTarget).catch(() => []), [])

  // A failure between staging and swap changes no file in the home.
  const atomicTarget = join(root, 'atomic-target')
  await put(atomicTarget, 'keep.txt', 'keep me')
  await put(atomicTarget, 'tokens.json', currentTokens({ label: 'before' }))
  const beforeNames = (await readdir(atomicTarget)).filter((name) => name !== '.locks').sort()
  const beforeTokens = await readFile(join(atomicTarget, 'tokens.json'), 'utf8')
  const beforeKeep = await readFile(join(atomicTarget, 'keep.txt'), 'utf8')
  await assert.rejects(
    () =>
      importState(eventsArchive, atomicTarget, {
        force: true,
        onBeforeSwap: () => {
          throw new Error('simulated crash before swap')
        },
      }),
    /simulated crash before swap/,
  )
  assert.equal(await readFile(join(atomicTarget, 'tokens.json'), 'utf8'), beforeTokens, 'tokens.json is unchanged')
  assert.equal(await readFile(join(atomicTarget, 'keep.txt'), 'utf8'), beforeKeep, 'keep.txt is unchanged')
  const afterNames = (await readdir(atomicTarget)).filter((name) => name !== '.locks').sort()
  assert.deepEqual(afterNames, beforeNames, 'no file added, removed or replaced after a failed import')
  assert.deepEqual(
    afterNames.filter((name) => name.startsWith('state-backup-') || name.startsWith('.import-')),
    [],
    'a failed import leaves no backup or staging directory',
  )
}

// 11b. R183 L4: export without --with-secrets strips webhook signing secrets from
// events/webhooks.json but keeps the subscription settings; --with-secrets keeps
// the digest; import works and the imported subscription stays listed as
// needs_secret (no delivery, replay refuses) until a new secret is created.
{
  const webhookHome = join(root, 'r183-webhooks-source')
  const webhookSecret = 'b'.repeat(64)
  const rawWebhookSecret = 'whsec_R183_RAW_WEBHOOK_SECRET'
  const rawWebhookConfig = {
    schemaVersion: STORE_SCHEMA_VERSION,
    version: 1,
    subscriptions: [
      {
        id: 'wsub_r183',
        ownerId: 'tok_1',
        operator: false,
        name: 'feedback.created',
        url: 'https://hook.example/r183',
        arguments: { type: 'bug' },
        createdAt: '2026-12-18T00:00:00.000Z',
        expiresAt: '2099-01-01T00:00:00.000Z',
        secretDigest: webhookSecret,
        secret: rawWebhookSecret,
        token: 'raw-token-value-r183',
        password: 'password-r183',
        key: 'key-r183',
        cursor: 'eyJ2IjoxLCJzZXEiOjB9',
        lastAttemptAt: null,
        lastDeliveredAt: null,
        lastStatus: null,
        lastError: null,
      },
    ],
  }
  await put(webhookHome, 'events/webhooks.json', JSON.stringify(rawWebhookConfig))
  await put(
    webhookHome,
    'events/events.json',
    JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, nextSeq: 1, events: [] }),
  )
  await put(webhookHome, 'tokens.json', currentTokens())
  await put(webhookHome, 'secrets.json', '{"schemaVersion":1,"version":1,"secrets":{}}')
  await put(webhookHome, 'secrets.json.key', 'r183-private-key')

  const archivePath = join(root, 'r183-webhooks.json')
  const exported = await exportState(webhookHome, archivePath)
  assert.equal(exported.withSecrets, false)
  assert.ok(exported.fileList.includes('events/webhooks.json'), 'webhooks.json stays in the archive')
  assert.ok(exported.excluded.includes('secrets.json'))
  assert.ok(exported.excluded.includes('secrets.json.key'))
  assert.equal(exported.excluded.includes('events/webhooks.json'), false)
  assert.ok(
    exported.warnings.some((warning) => /events\/webhooks\.json: removed \d+ secret field/.test(warning)),
    'export warns about the stripped webhook secrets',
  )
  const rawArchive = await readFile(archivePath, 'utf8')
  for (const needle of [webhookSecret, rawWebhookSecret, 'raw-token-value-r183', 'password-r183', 'key-r183', 'r183-private-key']) {
    assert.ok(!rawArchive.includes(needle), `archive must not contain ${needle}`)
  }
  const parsedArchive = JSON.parse(rawArchive) as {
    payload: { files: Record<string, { content: string }> }
  }
  const cleanedWebhooks = JSON.parse(parsedArchive.payload.files['events/webhooks.json']!.content) as {
    subscriptions: Array<Record<string, unknown>>
  }
  assert.equal(cleanedWebhooks.subscriptions.length, 1)
  const cleanedSub = cleanedWebhooks.subscriptions[0]!
  assert.equal(cleanedSub.id, 'wsub_r183')
  assert.equal(cleanedSub.ownerId, 'tok_1')
  assert.equal(cleanedSub.name, 'feedback.created')
  assert.equal(cleanedSub.url, 'https://hook.example/r183')
  assert.deepEqual(cleanedSub.arguments, { type: 'bug' })
  assert.equal(cleanedSub.createdAt, '2026-12-18T00:00:00.000Z')
  assert.equal(cleanedSub.expiresAt, '2099-01-01T00:00:00.000Z')
  assert.equal(cleanedSub.cursor, 'eyJ2IjoxLCJzZXEiOjB9')
  for (const key of ['secretDigest', 'secret', 'token', 'password', 'key']) {
    assert.equal(key in cleanedSub, false, `secret field ${key} is removed`)
  }
  assert.equal((await verifyState(archivePath)).ok, true)

  const importedTarget = join(root, 'r183-webhooks-import')
  const imported = await importState(archivePath, importedTarget)
  assert.ok(imported.files.includes('events/webhooks.json'))
  const importedRaw = await readFile(join(importedTarget, 'events/webhooks.json'), 'utf8')
  assert.ok(!importedRaw.includes(webhookSecret))
  const importedSub = (JSON.parse(importedRaw) as { subscriptions: Array<Record<string, unknown>> }).subscriptions[0]!
  assert.equal(importedSub.id, 'wsub_r183')
  assert.equal(importedSub.url, 'https://hook.example/r183')
  assert.equal('secretDigest' in importedSub, false)
  const inspected = await inspectAgentHome(importedTarget)
  assert.equal(inspected.refused, 0)

  const secretArchivePath = join(root, 'r183-webhooks-secrets.json')
  const secretExport = await exportState(webhookHome, secretArchivePath, { withSecrets: true })
  assert.equal(secretExport.withSecrets, true)
  const secretArchive = JSON.parse(await readFile(secretArchivePath, 'utf8')) as {
    payload: { files: Record<string, { content: string }> }
  }
  assert.ok(Object.keys(secretArchive.payload.files).includes('secrets.json'))
  assert.ok(Object.keys(secretArchive.payload.files).includes('secrets.json.key'))
  const secretWebhooks = JSON.parse(secretArchive.payload.files['events/webhooks.json']!.content) as {
    subscriptions: Array<Record<string, unknown>>
  }
  assert.equal(secretWebhooks.subscriptions[0]!.secretDigest, webhookSecret)

  const previousEnv = process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED
  process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED = '1'
  try {
    const events = new EventStore(join(importedTarget, 'events'))
    const tokens = new TokenStore(join(importedTarget, 'tokens.json'))
    const webhooks = new WebhookService(events, tokens)
    const listed = await webhooks.list({ operator: true })
    assert.equal(listed.length, 1)
    assert.equal(listed[0]!.status, 'needs_secret')
    assert.equal(listed[0]!.id, 'wsub_r183')
    await assert.rejects(
      () => webhooks.replay({ access: { operator: true }, subscriptionId: 'wsub_r183', cursor: 'eyJ2IjoxLCJzZXEiOjB9' }),
      /has no signing secret/,
    )
  } finally {
    if (previousEnv === undefined) delete process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED
    else process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED = previousEnv
  }
}

// 12. R161: excludedDirs names exactly the directories export skips (events/
// is state and stays in), and state restore brings back a state-backup-* folder,
// an upgrade backup or an export archive with the same state lock, hidden
// staging, backup and rollback; R155 quarantine files stay in the home.
{
  const lockArchiveModule = await import('../agent-env-mcp-server/src/store/state-archive.js')
  const { EXPORT_EXCLUDED_DIRS } = lockArchiveModule
  const exHome = join(root, 'excluded-home')
  await put(exHome, 'tokens.json', currentTokens())
  const exEvents = JSON.stringify({
    schemaVersion: STORE_SCHEMA_VERSION,
    version: 1,
    nextSeq: 2,
    events: [{ seq: 1, type: 'task.updated' }],
  })
  await put(exHome, 'events/events.json', exEvents)
  for (const dir of ['artifacts', 'snapshots', 'apps', 'sandbox', 'databases', 'browser', 'sources-cache', 'test-runs']) {
    await put(exHome, `${dir}/skip.txt`, 'not state')
  }
  await put(exHome, 'state-backup-2026-01-01T00-00-00-000Z/old.txt', 'older backup')
  await put(exHome, '.import-2026-01-01/staging.txt', 'staging')
  await put(exHome, '.locks/leftover.lock', '{}')
  await put(exHome, '.quarantine/events/q.json', '{}')
  await put(exHome, 'tokens.json.corrupt-2026-01-01T00-00-00-000Z', '{"tokens":[')
  const exArchive = join(root, 'state-excluded.json')
  const exportedEx = await exportState(exHome, exArchive)
  for (const dir of ['artifacts', 'snapshots', 'apps', 'sandbox', 'databases', 'browser', 'sources-cache', 'test-runs', '.locks', '.quarantine', 'state-backup-*', '.import-*']) {
    assert.ok(exportedEx.excludedDirs.includes(dir), `excludedDirs names ${dir}`)
  }
  assert.ok(!exportedEx.excludedDirs.includes('events'), 'events/ is state, not excluded')
  assert.deepEqual(exportedEx.excludedDirs, [...EXPORT_EXCLUDED_DIRS])
  assert.ok(exportedEx.fileList.includes('events/events.json'))
  assert.ok(
    !exportedEx.fileList.some(
      (rel) =>
        rel.startsWith('artifacts/') ||
        rel.startsWith('snapshots/') ||
        rel.startsWith('state-backup-') ||
        rel.startsWith('.import-') ||
        rel.startsWith('.quarantine/') ||
        rel.startsWith('.locks/'),
    ),
  )
  assert.ok(!exportedEx.fileList.some((rel) => rel.includes('.corrupt-')))
  const parsedEx = JSON.parse(await readFile(exArchive, 'utf8')) as { excludedDirs: string[] }
  assert.deepEqual(parsedEx.excludedDirs, exportedEx.excludedDirs)
  const verifiedEx = await verifyState(exArchive)
  assert.deepEqual(verifiedEx.excludedDirs, exportedEx.excludedDirs)
  const importedEx = await importState(exArchive, join(root, 'excluded-target'))
  assert.deepEqual(importedEx.excludedDirs, exportedEx.excludedDirs)

  // Target home with original state and R155 quarantine, then import another state.
  const restoreHome = join(root, 'restore-home')
  const originalTokens = currentTokens({ label: 'original' })
  const originalEvents = JSON.stringify({
    schemaVersion: STORE_SCHEMA_VERSION,
    version: 1,
    nextSeq: 3,
    events: [{ seq: 2, type: 'original' }],
  })
  await put(restoreHome, 'tokens.json', originalTokens)
  await put(restoreHome, 'events/events.json', originalEvents)
  await put(restoreHome, 'original.txt', 'keep original')
  await put(restoreHome, 'artifacts/current.txt', 'artifact stays')
  const quarantineCopy = 'tokens.json.corrupt-2026-12-18T00-00-00-000Z'
  await put(restoreHome, quarantineCopy, '{"tokens":[')
  await put(restoreHome, '.quarantine/events/q.json', '{"q":true}')
  const incomingHome = join(root, 'restore-incoming')
  const incomingTokens = currentTokens({ label: 'incoming' })
  await put(incomingHome, 'tokens.json', incomingTokens)
  await put(
    incomingHome,
    'events/events.json',
    JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, nextSeq: 2, events: [{ seq: 1, type: 'incoming' }] }),
  )
  await put(incomingHome, 'incoming.txt', 'from archive')
  const incomingArchive = join(root, 'state-incoming.json')
  await exportState(incomingHome, incomingArchive)
  const firstImport = await importState(incomingArchive, restoreHome, { force: true })
  assert.ok(firstImport.backup && firstImport.backup.includes('state-backup-'))
  const backupDir = firstImport.backup
  assert.equal(await readFile(join(restoreHome, 'tokens.json'), 'utf8'), incomingTokens)
  assert.equal(await readFile(join(restoreHome, quarantineCopy), 'utf8'), '{"tokens":[')
  assert.equal(await readFile(join(restoreHome, '.quarantine/events/q.json'), 'utf8'), '{"q":true}')
  const backupsBefore = (await readdir(restoreHome)).filter((name) => name.startsWith('state-backup-')).length
  await put(restoreHome, 'tokens.json', currentTokens({ label: 'mutated' }))
  await put(restoreHome, 'extra.txt', 'remove me')
  const beforeDryTokens = await readFile(join(restoreHome, 'tokens.json'), 'utf8')

  const dry = await restoreState(backupDir, restoreHome, { dryRun: true })
  assert.equal(dry.dryRun, true)
  assert.equal(dry.sourceKind, 'backup')
  assert.equal(dry.restored, 0)
  assert.equal(dry.backup, null)
  assert.ok(dry.files.includes('tokens.json'))
  assert.ok(dry.files.includes('original.txt'))
  assert.ok(dry.files.includes('events/events.json'))
  assert.ok(dry.removed.includes('extra.txt'))
  assert.equal(await readFile(join(restoreHome, 'tokens.json'), 'utf8'), beforeDryTokens, 'dry run writes nothing')
  assert.equal(await readFile(join(restoreHome, 'extra.txt'), 'utf8'), 'remove me')
  assert.equal((await readdir(restoreHome)).filter((name) => name.startsWith('state-backup-')).length, backupsBefore)
  assert.equal((await readdir(restoreHome)).some((name) => name.startsWith('.import-')), false)

  const restored = await restoreState(backupDir, restoreHome)
  assert.equal(restored.ok, true)
  assert.equal(restored.sourceKind, 'backup')
  assert.ok(restored.backup && restored.backup !== backupDir)
  assert.ok(restored.files.includes('tokens.json'))
  assert.ok(restored.removed.includes('extra.txt'))
  assert.equal(await readFile(join(restoreHome, 'tokens.json'), 'utf8'), originalTokens)
  assert.equal(await readFile(join(restoreHome, 'events/events.json'), 'utf8'), originalEvents)
  assert.equal(await readFile(join(restoreHome, 'original.txt'), 'utf8'), 'keep original')
  await assert.rejects(() => readFile(join(restoreHome, 'extra.txt'), 'utf8'), /ENOENT/)
  await assert.rejects(() => readFile(join(restoreHome, 'incoming.txt'), 'utf8'), /ENOENT/)
  assert.equal(await readFile(join(restoreHome, quarantineCopy), 'utf8'), '{"tokens":[')
  assert.equal(await readFile(join(restoreHome, '.quarantine/events/q.json'), 'utf8'), '{"q":true}')
  assert.equal(await readFile(join(restoreHome, 'artifacts/current.txt'), 'utf8'), 'artifact stays')
  assert.equal((await readdir(restoreHome)).some((name) => name.startsWith('.import-')), false)
  assert.equal((await readdir(restoreHome)).filter((name) => name.startsWith('state-backup-')).length, backupsBefore + 1)

  // Restore directly from an export archive file.
  const fromArchive = await restoreState(incomingArchive, restoreHome)
  assert.equal(fromArchive.sourceKind, 'archive')
  assert.equal(fromArchive.checksum, (JSON.parse(await readFile(incomingArchive, 'utf8')) as { checksum: { value: string } }).checksum.value)
  assert.equal(await readFile(join(restoreHome, 'tokens.json'), 'utf8'), incomingTokens)
  assert.equal(await readFile(join(restoreHome, 'incoming.txt'), 'utf8'), 'from archive')
  assert.equal(await readFile(join(restoreHome, quarantineCopy), 'utf8'), '{"tokens":[')

  // Restore from an upgrade-style backup folder whose state.json is an archive.
  const upgradeBackup = join(root, 'upgrade-backup-2026-12-18')
  await mkdir(upgradeBackup, { recursive: true })
  const upgradeSource = join(root, 'upgrade-source')
  await put(upgradeSource, 'tokens.json', currentTokens({ label: 'upgrade-backup' }))
  await put(upgradeSource, 'events/events.json', originalEvents)
  await exportState(upgradeSource, join(upgradeBackup, 'state.json'))
  await put(upgradeBackup, 'artifacts/from-backup.txt', 'not restored')
  const fromUpgradeBackup = await restoreState(upgradeBackup, restoreHome)
  assert.equal(fromUpgradeBackup.sourceKind, 'backup')
  assert.ok(fromUpgradeBackup.checksum)
  assert.match(await readFile(join(restoreHome, 'tokens.json'), 'utf8'), /upgrade-backup/)
  assert.equal(await readFile(join(restoreHome, 'events/events.json'), 'utf8'), originalEvents)
  assert.equal(await readFile(join(restoreHome, 'artifacts/current.txt'), 'utf8'), 'artifact stays')
  await assert.rejects(() => readFile(join(restoreHome, 'artifacts/from-backup.txt'), 'utf8'), /ENOENT/)

  // Clear errors for bad sources and a failed swap; nothing in the home changes.
  const snapshotBefore = async (): Promise<Record<string, string>> => {
    const names = (await readdir(restoreHome)).filter((name) => name !== '.locks' && !name.startsWith('state-backup-')).sort()
    const map: Record<string, string> = {}
    for (const name of names) {
      const full = join(restoreHome, name)
      const info = await stat(full)
      map[name] = info.isFile() ? await readFile(full, 'utf8') : '(dir)'
    }
    return map
  }
  const stateBefore = await snapshotBefore()
  await assert.rejects(() => restoreState(join(root, 'missing-backup'), restoreHome), /does not exist/)
  const invalidDir = join(root, 'invalid-backup-dir')
  await put(invalidDir, 'tokens.json', '{"tokens":[')
  await assert.rejects(() => restoreState(invalidDir, restoreHome), /not valid JSON/)
  const badStateJsonDir = join(root, 'bad-state-json-dir')
  await put(
    badStateJsonDir,
    'state.json',
    JSON.stringify({
      format: 'agent-env-state',
      version: 1,
      schemaVersion: 1,
      checksum: { algorithm: 'sha256', value: '0'.repeat(64) },
      payload: { files: {} },
    }),
  )
  await assert.rejects(() => restoreState(badStateJsonDir, restoreHome), /not a valid state archive/)
  const newerBackupDir = join(root, 'newer-backup-dir')
  await put(newerBackupDir, 'events/events.json', JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION + 1, version: 1, events: [] }))
  await assert.rejects(() => restoreState(newerBackupDir, restoreHome), /newer than this release supports/)
  const emptyBackupDir = join(root, 'empty-backup-dir')
  await put(emptyBackupDir, 'artifacts/only.txt', 'skip')
  await assert.rejects(() => restoreState(emptyBackupDir, restoreHome), /no state files/)
  await assert.rejects(
    () =>
      restoreState(incomingArchive, restoreHome, {
        onBeforeSwap: () => {
          throw new Error('simulated restore failure')
        },
      }),
    /simulated restore failure/,
  )
  assert.deepEqual(await snapshotBefore(), stateBefore, 'bad or failed restore leaves the home unchanged')
  assert.equal((await readdir(restoreHome)).some((name) => name.startsWith('.import-')), false)
  assert.equal(await readFile(join(restoreHome, quarantineCopy), 'utf8'), '{"tokens":[')
}

// 13. R165: backups are written to state-backup-<time>.tmp-*, verified against
// backup-manifest.json and renamed atomically; a failed copy leaves no partial
// backup. Restore verifies the manifest, warns for old backups without one, and
// retention removes older backups only after a successful import/restore.
{
  assert.equal(DEFAULT_BACKUP_RETENTION, 5)
  const manifestArchive = join(root, 'r165-source.json')
  const manifestSource = join(root, 'r165-source')
  await put(manifestSource, 'tokens.json', currentTokens({ label: 'r165-incoming' }))
  await put(manifestSource, 'events/events.json', JSON.stringify({ schemaVersion: STORE_SCHEMA_VERSION, version: 1, nextSeq: 2, events: [] }))
  await exportState(manifestSource, manifestArchive)

  const bh = join(root, 'r165-home')
  const bhTokens = currentTokens({ label: 'r165-before' })
  await put(bh, 'tokens.json', bhTokens)
  await put(bh, 'notes.txt', 'before backup')
  const first = await importState(manifestArchive, bh, { force: true })
  assert.ok(first.backup)
  assert.match(bhTokens, /r165-before/)
  const firstBackup = first.backup
  assert.ok(!basename(firstBackup).includes('.tmp-'), 'final backup has no temp suffix')
  const manifestRaw = await readFile(join(firstBackup, BACKUP_MANIFEST_FILE), 'utf8')
  const manifest = JSON.parse(manifestRaw) as {
    format: string
    version: number
    createdAt: string
    source: string
    files: Array<{ path: string; size: number; sha256: string; schemaVersion: number | null }>
    excludedDirs: string[]
    checksum: { algorithm: string; value: string }
  }
  assert.equal(manifest.format, 'agent-env-state-backup')
  assert.equal(manifest.version, 1)
  assert.equal(manifest.source, 'state import')
  assert.ok(!Number.isNaN(Date.parse(manifest.createdAt)))
  assert.equal(manifest.checksum.algorithm, 'sha256')
  assert.match(manifest.checksum.value, /^[0-9a-f]{64}$/)
  assert.ok(manifest.excludedDirs.includes('state-backup-*'))
  const notesEntry = manifest.files.find((entry) => entry.path === 'notes.txt')
  assert.ok(notesEntry)
  assert.equal(notesEntry.size, Buffer.byteLength('before backup'))
  assert.equal(notesEntry.sha256, sha('before backup'))
  assert.equal(notesEntry.schemaVersion, null)
  const tokensEntry = manifest.files.find((entry) => entry.path === 'tokens.json')
  assert.ok(tokensEntry)
  assert.equal(tokensEntry.sha256, sha(bhTokens))
  assert.equal(tokensEntry.schemaVersion, STORE_SCHEMA_VERSION)
  assert.ok(!manifest.files.some((entry) => entry.path === BACKUP_MANIFEST_FILE))
  assert.deepEqual((await collectBackupFileNames(firstBackup)).sort(), manifest.files.map((entry) => entry.path).sort())

  // A failure while copying into the temp backup removes the partial directory
  // and changes nothing in the home.
  const namesBeforeFailedBackup = (await readdir(bh)).sort()
  await assert.rejects(
    () =>
      importState(manifestArchive, bh, {
        force: true,
        onBackupCopied: async (tempPath) => {
          await writeFile(join(tempPath, 'partial.txt'), 'partial copy', 'utf8')
          throw new Error('simulated backup copy failure')
        },
      }),
    /simulated backup copy failure/,
  )
  assert.deepEqual((await readdir(bh)).sort(), namesBeforeFailedBackup, 'failed backup leaves no temp or final directory')
  assert.equal(await readFile(join(bh, 'tokens.json'), 'utf8'), currentTokens({ label: 'r165-incoming' }))
  assert.equal(
    (await readdir(bh)).some((name) => name.startsWith('state-backup-') && name.includes('.tmp-')),
    false,
  )

  // Restore rejects a bad manifest checksum, a changed file and invalid manifest JSON.
  const badManifestDir = join(root, 'r165-bad-manifest')
  await cp(firstBackup, badManifestDir, { recursive: true })
  const badManifestPath = join(badManifestDir, BACKUP_MANIFEST_FILE)
  const badManifest = JSON.parse(await readFile(badManifestPath, 'utf8')) as { checksum: { value: string } }
  badManifest.checksum.value = '0'.repeat(64)
  await writeFile(badManifestPath, JSON.stringify(badManifest, null, 2), 'utf8')
  const namesBeforeBadRestore = (await readdir(bh)).sort()
  await assert.rejects(() => restoreState(badManifestDir, bh), /Backup manifest checksum mismatch/i)
  assert.deepEqual((await readdir(bh)).sort(), namesBeforeBadRestore, 'bad manifest changed nothing')
  const badFileDir = join(root, 'r165-bad-file')
  await cp(firstBackup, badFileDir, { recursive: true })
  await writeFile(join(badFileDir, 'notes.txt'), 'changed after backup', 'utf8')
  await assert.rejects(() => restoreState(badFileDir, bh), /Backup manifest checksum mismatch for "notes\.txt"/i)
  const badJsonDir = join(root, 'r165-bad-manifest-json')
  await cp(firstBackup, badJsonDir, { recursive: true })
  await writeFile(join(badJsonDir, BACKUP_MANIFEST_FILE), '{not json', 'utf8')
  await assert.rejects(() => restoreState(badJsonDir, bh), /Backup manifest .*not valid JSON/i)
  assert.equal(await readFile(join(bh, 'tokens.json'), 'utf8'), currentTokens({ label: 'r165-incoming' }))

  // A backup without a manifest (older backup) still restores, with a warning.
  const legacyBackup = join(root, 'r165-legacy-backup')
  const legacyTokens = currentTokens({ label: 'r165-legacy' })
  await put(legacyBackup, 'tokens.json', legacyTokens)
  await put(legacyBackup, 'legacy.txt', 'legacy backup')
  const dryLegacy = await restoreState(legacyBackup, bh, { dryRun: true })
  assert.equal(dryLegacy.warnings.length, 1)
  assert.match(dryLegacy.warnings[0] ?? '', /no backup-manifest\.json/i)
  assert.equal(dryLegacy.prunedBackups.length, 0)
  const restoredLegacy = await restoreState(legacyBackup, bh)
  assert.match(restoredLegacy.warnings[0] ?? '', /no backup-manifest\.json/i)
  assert.equal(await readFile(join(bh, 'tokens.json'), 'utf8'), legacyTokens)
  assert.equal(await readFile(join(bh, 'legacy.txt'), 'utf8'), 'legacy backup')
  assert.equal(restoredLegacy.source, legacyBackup)

  // Retention: keepBackups removes older backups after a successful import,
  // never after a failure, and never removes the restore source.
  const retentionHome = join(root, 'r165-retention')
  await put(retentionHome, 'tokens.json', currentTokens({ label: 'retention' }))
  for (let index = 0; index < 4; index += 1) {
    await importState(manifestArchive, retentionHome, { force: true, keepBackups: 2 })
  }
  const listBackups = async (home: string): Promise<string[]> =>
    (await readdir(home)).filter((name) => name.startsWith('state-backup-') && !name.includes('.tmp-')).sort()
  let retentionBackups = await listBackups(retentionHome)
  assert.equal(retentionBackups.length, 2, 'keepBackups keeps the two newest backups')
  const beforeFailedRetention = retentionBackups
  await assert.rejects(
    () =>
      importState(manifestArchive, retentionHome, {
        force: true,
        keepBackups: 1,
        onBeforeSwap: () => {
          throw new Error('simulated import failure before retention')
        },
      }),
    /simulated import failure before retention/,
  )
  assert.deepEqual(await listBackups(retentionHome), beforeFailedRetention, 'failed import does not prune backups')

  const restoreSourceDir = join(retentionHome, retentionBackups[0] ?? '')
  const dryRetention = await restoreState(restoreSourceDir, retentionHome, { dryRun: true, keepBackups: 1 })
  assert.equal(dryRetention.prunedBackups.length, 0)
  assert.deepEqual(await listBackups(retentionHome), beforeFailedRetention, 'dry run does not prune backups')
  const restoredWithRetention = await restoreState(restoreSourceDir, retentionHome, { keepBackups: 1 })
  assert.ok(restoredWithRetention.backup)
  const afterRestoreRetention = await listBackups(retentionHome)
  assert.ok(afterRestoreRetention.includes(basename(restoreSourceDir)), 'restore source backup is never removed')
  assert.ok(afterRestoreRetention.includes(basename(restoredWithRetention.backup)), 'new backup is kept')
  assert.equal(afterRestoreRetention.length, 2, 'only the protected source and the newest backup remain')
  assert.ok(restoredWithRetention.prunedBackups.length >= 1)

  const defaultRetentionHome = join(root, 'r165-default-retention')
  await put(defaultRetentionHome, 'tokens.json', currentTokens({ label: 'default-retention' }))
  for (let index = 0; index < 7; index += 1) {
    await importState(manifestArchive, defaultRetentionHome, { force: true })
  }
  const defaultBackups = (await readdir(defaultRetentionHome)).filter((name) => name.startsWith('state-backup-'))
  assert.equal(defaultBackups.length, DEFAULT_BACKUP_RETENTION, 'default retention keeps 5 newest backups')
}

// 14. R171: read getters of the four in-memory-cache stores throw the
// corrupt-file error (file name and quarantine copy) instead of serving the
// default state; the corrupt file stays unchanged and a healthy file still works.
{
  const qHome = join(root, 'r171-read-guards')
  await mkdir(qHome, { recursive: true })
  const assertCorrupt = async (read: () => unknown, store: string, file: string): Promise<void> => {
    const raw = await readFile(file, 'utf8')
    let seen: CorruptStateFileError | null = null
    await assert.rejects(async () => read(), (error: unknown) => {
      assert.ok(error instanceof CorruptStateFileError, `${store}: read throws CorruptStateFileError`)
      assert.equal(error.store, store)
      assert.equal(error.file, file)
      assert.ok(
        error.quarantineFile.startsWith(`${file}.corrupt-`),
        `${store}: quarantine copy lies next to the file`,
      )
      assert.match(error.message, new RegExp(`${basename(file)}.*corrupt`, 'i'))
      assert.ok(error.message.includes(error.quarantineFile), `${store}: error names the quarantine copy`)
      seen = error
      return true
    })
    const quarantineFile = (seen as CorruptStateFileError | null)?.quarantineFile ?? ''
    assert.equal((await stat(quarantineFile)).mode & 0o777, 0o600, `${store}: quarantine copy is 0600`)
    assert.equal(await readFile(quarantineFile, 'utf8'), raw, `${store}: quarantine copy keeps the bytes`)
    assert.equal(await readFile(file, 'utf8'), raw, `${store}: corrupt file is not overwritten`)
  }

  // sweeper-prioritizer
  const sweeperFile = join(qHome, 'sweeper-prioritizer.json')
  await put(qHome, 'sweeper-prioritizer.json', '{"version":1,')
  const sweeper = new SweeperAndPrioritizerStore(qHome)
  await sweeper.init()
  await assertCorrupt(() => sweeper.getSweeperOverview({} as never), 'sweeper-prioritizer', sweeperFile)
  await assert.rejects(() => sweeper.updateSweeperConfig({ idleWindowSeconds: 5 }), /corrupt/i)
  assert.equal(await readFile(sweeperFile, 'utf8'), '{"version":1,', 'sweeper file is not overwritten')

  // dojo-multimodal-drift
  const driftFile = join(qHome, 'dojo-multimodal-drift.json')
  await put(qHome, 'dojo-multimodal-drift.json', '{"grounders":[')
  const drift = new DojoMultimodalDriftStore(qHome)
  await drift.init()
  await assertCorrupt(() => drift.listGrounders(), 'dojo-multimodal-drift', driftFile)
  await assertCorrupt(
    () => drift.buildCompiledGrounderPromptBlock(),
    'dojo-multimodal-drift',
    driftFile,
  )
  await assertCorrupt(() => drift.getOverview({} as never), 'dojo-multimodal-drift', driftFile)
  assert.equal(await readFile(driftFile, 'utf8'), '{"grounders":[', 'drift file is not overwritten')

  // agent-efficiency-hub
  const hubFile = join(qHome, 'agent-efficiency-hub.json')
  await put(qHome, 'agent-efficiency-hub.json', '{"hypotheses":[')
  const hub = new AgentEfficiencyHubStore(qHome)
  await hub.init()
  await assertCorrupt(() => hub.getHypothesis('hyp_any'), 'efficiency-hub', hubFile)
  await assertCorrupt(() => hub.getOverviewReport(), 'efficiency-hub', hubFile)
  await assert.rejects(
    () => hub.manageHypothesisLedger({ action: 'propose', hypothesisStatement: 'x' }),
    /corrupt/i,
  )
  assert.equal(await readFile(hubFile, 'utf8'), '{"hypotheses":[', 'efficiency hub file is not overwritten')

  // dojo-templates-executive
  const templatesFile = join(qHome, 'dojo-templates.json')
  await put(qHome, 'dojo-templates.json', '{"templates":[')
  const templates = new DojoTemplateLibraryStore(qHome)
  await templates.init()
  await assertCorrupt(() => templates.listTemplates(), 'dojo-templates', templatesFile)
  await assertCorrupt(() => templates.getTemplate('tpl_any'), 'dojo-templates', templatesFile)
  assert.equal(await readFile(templatesFile, 'utf8'), '{"templates":[', 'templates file is not overwritten')

  // Healthy files still load and serve their data and defaults.
  const healthy = join(root, 'r171-healthy')
  await mkdir(join(healthy, 'sweeper'), { recursive: true })
  await put(
    join(healthy, 'sweeper'),
    'sweeper-prioritizer.json',
    JSON.stringify({
      version: 1,
      sweeperConfig: { utilityThreshold: 42 },
      pinnedExemptKeys: [],
      archivedNodes: [],
      sweepHistory: [],
      cumulativeTokensReclaimed: 0,
      rlConfig: {
        learningRateAlpha: 0.25,
        discountFactorGamma: 0.85,
        bottleneckResolutionBonus: 0.65,
        autoAssignHighPriorityTags: true,
      },
      qTable: [],
      recentEpisodes: [],
      appliedTaskTags: {},
    }),
  )
  const healthySweeper = new SweeperAndPrioritizerStore(join(healthy, 'sweeper'))
  await healthySweeper.init()
  const sweeperOverview = await healthySweeper.getSweeperOverview({
    memory: {
      list: async () => [
        {
          key: 'ephemeral/sample',
          value: 'sample value',
          tags: ['ephemeral'],
          updatedAt: new Date().toISOString(),
        },
      ],
    },
    graph: { listEdges: async () => [] },
    runs: { list: async () => [] },
    traces: { read: async () => [] },
    goals: { list: async () => [] },
  } as never)
  assert.equal(sweeperOverview.config.utilityThreshold, 42, 'healthy sweeper file keeps its config')
  assert.equal(sweeperOverview.evaluatedNodes.length, 1, 'healthy sweeper overview reads the memory')

  await mkdir(join(healthy, 'drift'), { recursive: true })
  await put(
    join(healthy, 'drift'),
    'dojo-multimodal-drift.json',
    JSON.stringify({
      version: 1,
      grounders: [{ id: 'g_healthy', modality: 'image', sourceChannel: 'file_upload', pinnedToActiveContext: false }],
      driftReports: [{ id: 'drift_healthy', driftStatus: 'aligned', alignmentScorePct: 100 }],
      reanchoredSessionsCount: 0,
    }),
  )
  const healthyDrift = new DojoMultimodalDriftStore(join(healthy, 'drift'))
  await healthyDrift.init()
  assert.equal(healthyDrift.listGrounders().length, 1, 'healthy drift file keeps its grounders')
  assert.equal(healthyDrift.buildCompiledGrounderPromptBlock().includedGrounders.length, 0)
  const driftOverview = await healthyDrift.getOverview({
    runs: { list: async () => [] },
    skills: { read: async () => null },
  } as never)
  assert.equal(driftOverview.latestDriftReport?.id, 'drift_healthy', 'healthy drift overview reads its report')

  await mkdir(join(healthy, 'hub'), { recursive: true })
  const healthyHub = new AgentEfficiencyHubStore(join(healthy, 'hub'))
  await healthyHub.init()
  assert.equal(healthyHub.getHypothesis('hyp_auth_token_clamp_01'), null, 'fresh hub has no demo records')
  await healthyHub.manageHypothesisLedger({ action: 'propose', id: 'hyp_healthy', hypothesisStatement: 'verify state' })
  assert.ok(healthyHub.getHypothesis('hyp_healthy'), 'healthy efficiency hub serves a saved hypothesis')
  assert.equal(healthyHub.getOverviewReport().summary.totalPillarsActive, 10, 'healthy efficiency hub serves its report')

  await mkdir(join(healthy, 'templates'), { recursive: true })
  const healthyTemplates = new DojoTemplateLibraryStore(join(healthy, 'templates'))
  await healthyTemplates.init()
  const templateList = healthyTemplates.listTemplates()
  assert.ok(templateList.length > 0, 'healthy template store lists the built-in templates')
  assert.ok(healthyTemplates.getTemplate(templateList[0]!.id), 'healthy template store finds a template')
}

// R195: bounded reads refuse oversized files before readFile (sparse files allocate no real memory).
{
  const cappedDir = join(root, 'bounded')
  await mkdir(cappedDir, { recursive: true })
  const bigJson = join(cappedDir, 'big.json')
  await writeFile(bigJson, '{"version":1,"items":[]}', 'utf8')
  await truncate(bigJson, 4096)
  const prevState = process.env.AGENT_ENV_STATE_MAX_BYTES
  process.env.AGENT_ENV_STATE_MAX_BYTES = '1024'
  try {
    const read = await readJsonStateFile(bigJson, { store: 'bounded' })
    assert.equal(read.ok, false)
    if (!read.ok) {
      assert.equal(read.corrupt, false)
      assert.equal(read.tooLarge, true)
      assert.ok(read.error instanceof FileTooLargeError)
      assert.match(read.error.message, /too large to read/i)
      assert.match(read.error.message, /AGENT_ENV_STATE_MAX_BYTES/)
    }
    assert.deepEqual(await readdir(cappedDir), ['big.json'], 'oversized state is not quarantined or copied')
    await assert.rejects(() => readTextFileCapped(bigJson, 1024, 'AGENT_ENV_STATE_MAX_BYTES'), /too large to read/i)
  } finally {
    if (prevState === undefined) delete process.env.AGENT_ENV_STATE_MAX_BYTES
    else process.env.AGENT_ENV_STATE_MAX_BYTES = prevState
  }

  const bigWorkflow = join(cappedDir, 'workflows.json')
  await writeFile(bigWorkflow, JSON.stringify({ version: 1, workflows: [], runs: [] }), 'utf8')
  await truncate(bigWorkflow, 4096)
  const prevWorkflow = process.env.AGENT_ENV_WORKFLOW_STATE_MAX_BYTES
  process.env.AGENT_ENV_WORKFLOW_STATE_MAX_BYTES = '1024'
  try {
    const workflowStore = new WorkflowStore(bigWorkflow)
    await workflowStore.init()
    await assert.rejects(() => workflowStore.list(), /too large to read/i)
  } finally {
    if (prevWorkflow === undefined) delete process.env.AGENT_ENV_WORKFLOW_STATE_MAX_BYTES
    else process.env.AGENT_ENV_WORKFLOW_STATE_MAX_BYTES = prevWorkflow
  }

  const feedback = new FeedbackStore(join(cappedDir, 'feedback.jsonl'), { maxBytes: 4096 })
  await writeFile(feedback.filePath, 'x', 'utf8')
  await truncate(feedback.filePath, 8192)
  await assert.rejects(() => feedback.list(), /too large to read/i)
}

// R195: state archive over the configured limit is refused before readFile.
{
  const archive = join(root, 'archive-too-large.json')
  await writeFile(archive, '{"format":"agent-env-state"}', 'utf8')
  await truncate(archive, 8192)
  const prev = process.env.AGENT_ENV_STATE_ARCHIVE_MAX_BYTES
  process.env.AGENT_ENV_STATE_ARCHIVE_MAX_BYTES = '4096'
  try {
    await assert.rejects(
      () => verifyState(archive),
      (error: unknown) => error instanceof Error && /too large to read/i.test(error.message) && /AGENT_ENV_STATE_ARCHIVE_MAX_BYTES/.test(error.message),
    )
  } finally {
    if (prev === undefined) delete process.env.AGENT_ENV_STATE_ARCHIVE_MAX_BYTES
    else process.env.AGENT_ENV_STATE_ARCHIVE_MAX_BYTES = prev
  }
}

// R195: export refuses an oversized file and writes no partial archive.
{
  const source = join(root, 'export-bounded-source')
  await put(source, 'tokens.json', currentTokens())
  await put(source, 'events/small.jsonl', '{"id":"evt_1"}\n')
  await mkdir(join(source, 'events'), { recursive: true })
  const bigRel = 'events/big.jsonl'
  await writeFile(join(source, bigRel), 'x', 'utf8')
  await truncate(join(source, bigRel), 8192)
  const output = join(root, 'export-bounded.json')
  const prev = process.env.AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES
  process.env.AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES = '1024'
  try {
    await assert.rejects(
      () => exportState(source, output),
      (error: unknown) =>
        error instanceof Error && /events\/big\.jsonl/.test(error.message) && /too large to export/i.test(error.message) && /AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES/.test(error.message),
    )
    assert.equal(await stat(output).catch(() => null), null, 'no partial archive is written on a size error')
  } finally {
    if (prev === undefined) delete process.env.AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES
    else process.env.AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES = prev
  }
}

// R204: remaining whole-read journals and workspace files reject sparse files over their limits.
{
  const dir = join(root, 'r204-bounded')
  await mkdir(dir, { recursive: true })
  const sparse = async (name: string, size = 4096): Promise<string> => {
    const file = join(dir, name)
    await writeFile(file, 'x', 'utf8')
    await truncate(file, size)
    return file
  }
  const expectOverLimit = async (envName: string, fn: () => Promise<unknown>): Promise<void> => {
    const prev = process.env[envName]
    process.env[envName] = '1024'
    try {
      await assert.rejects(
        fn,
        (error: unknown) => error instanceof Error && /too large/i.test(error.message) && error.message.includes(envName),
      )
    } finally {
      if (prev === undefined) delete process.env[envName]
      else process.env[envName] = prev
    }
  }

  const budgetJournal = await sparse('budgets.jsonl')
  await expectOverLimit('AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES', () => new BudgetStore(join(dir, 'budgets.json'), budgetJournal).events())

  const consentJournal = await sparse('consents.jsonl')
  await expectOverLimit('AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES', () => new ConsentStore(consentJournal).list())

  const routeJournal = await sparse('routes.jsonl')
  await expectOverLimit('AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES', () => new RouteStore(routeJournal).list())

  const receiptJournal = await sparse('receipts.jsonl')
  await expectOverLimit('AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES', () => new ReceiptStore(receiptJournal).list())

  const priceCatalog = await sparse('prices.json')
  await expectOverLimit('AGENT_ENV_PRICE_CATALOG_MAX_BYTES', () => new PriceStore(priceCatalog, join(dir, 'missing-seed.json')).read())

  const outcomeJournal = await sparse('outcomes.jsonl')
  await expectOverLimit('AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES', () => new OutcomeStore(outcomeJournal).all())
  await expectOverLimit('AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES', () => new OutcomeStore(outcomeJournal).scanCorruption())

  const groundedJournal = await sparse('grounded.jsonl')
  await expectOverLimit(
    'AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES',
    () => new GroundedReflectionStore(groundedJournal, new OutcomeStore(join(dir, 'empty-outcomes.jsonl')), {} as never).list(),
  )

  const usageFile = await sparse('usage-learning.json')
  const usage = new UsageLearningStore(usageFile, { enabled: true, ranking: true, rankingWeight: 4, decayHalfLifeMs: 7 * 24 * 3600_000, ttlMs: 30 * 24 * 3600_000, maxBytes: 1024, pinLimit: 5 })
  await expectOverLimit('AGENT_ENV_USAGE_LEARNING_MAX_BYTES', () => usage.init())

  const callerFile = await sparse('usage-callers.json')
  const callerStore = new UsageLearningStore(join(dir, 'usage-global.json'), { enabled: true, ranking: true, rankingWeight: 4, decayHalfLifeMs: 7 * 24 * 3600_000, ttlMs: 30 * 24 * 3600_000, maxBytes: 1024, pinLimit: 5, scope: 'caller' }, { callerFile })
  await expectOverLimit('AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES', () => callerStore.init())

  const sbxHome = join(dir, 'sandbox-home')
  await mkdir(sbxHome, { recursive: true })
  const { config: sbxConfig } = await import('../agent-env-mcp-server/src/config.js')
  const sandboxes = new SandboxStore({ ...sbxConfig, home: sbxHome, sandboxDir: join(sbxHome, 'sandbox') })
  await sandboxes.init()
  const sbx = await sandboxes.create({ name: 'r204' })
  const bigSandboxFile = join(sbx.rootDir, 'big.bin')
  await writeFile(bigSandboxFile, 'x', 'utf8')
  await truncate(bigSandboxFile, 3 * 1024 * 1024)
  await expectOverLimit('AGENT_ENV_SANDBOX_FILE_MAX_BYTES', () => sandboxes.readFileInSandbox(sbx.id, 'big.bin'))
  const listed = await sandboxes.listFiles(sbx.id)
  const bigEntry = listed.find((entry) => entry.path === 'big.bin')
  assert.ok(bigEntry && bigEntry.sha256.length === 64, 'listFiles still hashes an oversized sandbox file from a stream')
}

// R205: append-only journals take one shared lock, a size limit and tail
// pruning; reads use the same limit with a clear error.
{
  const journalRoot = join(root, 'journals-r205')
  await mkdir(journalRoot, { recursive: true })

  // Two processes grant consents into one file through the same lock: no lost
  // lines, every line parses, every grant is listed.
  const consentFile = join(journalRoot, 'consents-p', 'consents.jsonl')
  const childScript = join(process.cwd(), 'tests', 'fixtures', 'consent-append-child.ts')
  const tsxBin = join(process.cwd(), 'node_modules', '.bin', 'tsx')
  const startAt = Date.now() + 120
  const runChild = (prefix: string): Promise<{ code: number | null; stderr: string }> =>
    new Promise((resolve, reject) => {
      const child = spawn(tsxBin, [childScript, consentFile, prefix, '15', String(startAt)], {
        cwd: process.cwd(),
        stdio: ['ignore', 'ignore', 'pipe'],
      })
      let stderr = ''
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk)
      })
      child.on('error', reject)
      child.on('exit', (code) => resolve({ code, stderr }))
    })
  const [childA, childB] = await Promise.all([runChild('a'), runChild('b')])
  assert.equal(childA.code, 0, childA.stderr)
  assert.equal(childB.code, 0, childB.stderr)
  const rawConsents = await readFile(consentFile, 'utf8')
  const consentLines = rawConsents.trim().split('\n')
  assert.equal(consentLines.length, 30, 'two processes must not lose consent lines')
  for (const line of consentLines) JSON.parse(line)
  const consentList = await new ConsentStore(consentFile).list({ includeInactive: true })
  assert.equal(consentList.consents.length, 30)
  assert.equal(new Set(consentList.consents.map((record) => record.grantedBy)).size, 30)

  // In-process concurrency on budgets: two store instances, no lost events.
  const budgetStoreA = new BudgetStore(join(journalRoot, 'budgets.json'), join(journalRoot, 'budgets-p', 'budgets.jsonl'))
  const budgetStoreB = new BudgetStore(join(journalRoot, 'budgets.json'), join(journalRoot, 'budgets-p', 'budgets.jsonl'))
  await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      Promise.all([
        budgetStoreA.appendEvent({ type: 'set', envelopeId: null, taskId: `a-${i}`, agent: null, spendUsd: 0, limitUsd: 1, estimateUsd: null, reason: 'r205', ledgerId: null }),
        budgetStoreB.appendEvent({ type: 'set', envelopeId: null, taskId: `b-${i}`, agent: null, spendUsd: 0, limitUsd: 1, estimateUsd: null, reason: 'r205', ledgerId: null }),
      ]),
    ),
  )
  const budgetEvents = await budgetStoreA.events(200)
  assert.equal(budgetEvents.total, 24, 'concurrent budget appends must not lose events')
  assert.equal(new Set(budgetEvents.events.map((event) => event.taskId)).size, 24)

  // Consent limit via env: a sparse oversized file is a controlled read error,
  // and the next grant prunes the oldest lines back under the limit.
  const sparseFile = join(journalRoot, 'consents-sparse', 'consents.jsonl')
  await mkdir(dirname(sparseFile), { recursive: true })
  await writeFile(sparseFile, '', 'utf8')
  await truncate(sparseFile, 8192)
  const prevConsentEnv = process.env.AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES
  process.env.AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES = '700'
  try {
    const capped = new ConsentStore(sparseFile)
    await assert.rejects(() => capped.list({}), /too large to read/i)
    await assert.rejects(() => capped.list({}), /AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES/)
    for (let i = 0; i < 10; i += 1) {
      await capped.grant({ action: 'deploy', grantedBy: `op-${i}`, ttlMs: 60_000 })
    }
    assert.ok((await stat(sparseFile)).size <= 700, 'consent journal is pruned under the limit')
    const afterPrune = await capped.list({ includeInactive: true })
    assert.ok(afterPrune.consents.length >= 1 && afterPrune.consents.length <= 10)
    assert.ok(afterPrune.consents.some((record) => record.grantedBy === 'op-9'), 'newest grant is kept')
    assert.ok(!afterPrune.consents.some((record) => record.grantedBy === 'op-0'), 'oldest lines are dropped')
  } finally {
    if (prevConsentEnv === undefined) delete process.env.AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES
    else process.env.AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES = prevConsentEnv
  }

  // Routing decisions and receipts: bounded, locked, oldest lines pruned.
  const routes = new RouteStore(join(journalRoot, 'routing', 'routes.jsonl'), { maxBytes: 1200 })
  const routeInput = {
    taskClass: 'unit',
    model: 'm',
    tier: null,
    reason: 'r205',
    fallback: false,
    qualityFloorPct: null,
    ab: { enabled: false, bucket: 0, arm: 'control' as const, challenger: null },
    alternatives: [],
    evidence: { goldenRuns: 0, receipts: 0, perModel: [] },
    estimatedCostUsd: null,
    baselineCostUsd: null,
    savingPct: null,
  }
  let lastRouteId = ''
  for (let i = 0; i < 10; i += 1) lastRouteId = (await routes.append(routeInput)).id
  assert.ok((await stat(routes.filePath)).size <= 1200)
  const routeList = await routes.list(100)
  assert.ok(routeList.total > 0 && routeList.total < 10, 'oldest routing decisions were pruned')
  assert.equal(routeList.routes[0]!.id, lastRouteId, 'newest routing decision is first')

  const receipts = new ReceiptStore(join(journalRoot, 'routing', 'receipts.jsonl'), { maxBytes: 1200 })
  for (let i = 0; i < 10; i += 1) {
    const stored = await receipts.append({
      routeId: null,
      taskClass: 'unit',
      model: 'm',
      taskId: `t-${i}`,
      agent: null,
      tokensIn: 10,
      tokensOut: 5,
      price: { inputPerMTok: 1, outputPerMTok: 1 },
      baselineModel: 'm',
      baselinePrice: null,
      durationMs: 1,
      outcome: 'success',
      regression: null,
      ledgerId: null,
    })
    assert.equal(stored.stored, true)
  }
  assert.ok((await stat(receipts.filePath)).size <= 1200)
  const receiptList = await receipts.list({ limit: 100 })
  assert.ok(receiptList.total > 0 && receiptList.total < 10, 'oldest receipts were pruned')
  assert.equal(receiptList.receipts[0]!.taskId, 't-9', 'newest receipt is first')

  // Outcomes: bounded write and a controlled read error over the limit.
  const outcomeFile = join(journalRoot, 'outcomes', 'outcomes.jsonl')
  const outcomes = new OutcomeStore(outcomeFile, { maxBytes: 1100 })
  for (let i = 0; i < 10; i += 1) {
    const saved = await outcomes.record({ source: 'test', kind: 'test_run', outcome: 'success', evidence: { taskId: `o-${i}` } })
    assert.equal(saved.ok, true)
  }
  assert.ok((await stat(outcomeFile)).size <= 1100, 'outcome journal is pruned under the limit')
  const outcomeResult = await outcomes.query({ limit: 100 })
  assert.ok(outcomeResult.total > 0 && outcomeResult.total < 10)
  assert.equal(outcomeResult.records[0]!.evidence.taskId, 'o-9')
  const cappedOutcomeFile = join(journalRoot, 'outcomes-capped', 'outcomes.jsonl')
  const cappedOutcomes = new OutcomeStore(cappedOutcomeFile, { maxBytes: 500 })
  await mkdir(dirname(cappedOutcomeFile), { recursive: true })
  await writeFile(cappedOutcomeFile, '', 'utf8')
  await truncate(cappedOutcomeFile, 4096)
  await assert.rejects(() => cappedOutcomes.query({}), /too large to read/i)
  await assert.rejects(() => cappedOutcomes.query({}), /AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES/)
  const recovered = await cappedOutcomes.record({ source: 'test', kind: 'test_run', outcome: 'success' })
  assert.equal(recovered.ok, true)
  assert.ok((await stat(cappedOutcomeFile)).size <= 500, 'an oversized outcome journal is pruned on append')

  // Grounded reflections: bounded write and the same read limit.
  const reflectionFile = join(journalRoot, 'reflections', 'grounded.jsonl')
  const reflectionOutcomes = new OutcomeStore(join(journalRoot, 'outcomes', 'outcomes.jsonl'))
  const reflections = new GroundedReflectionStore(
    reflectionFile,
    reflectionOutcomes,
    { read: async () => [] } as never,
    { maxBytes: 1600 },
  )
  const known = (await reflectionOutcomes.query({ limit: 1 })).records[0]!
  for (let i = 0; i < 6; i += 1) {
    const saved = await reflections.save({
      kind: 'lesson',
      claim: `Lesson number ${i} about the ledger.`,
      rationale: 'The outcome record exists, so the claim is grounded in the ledger.',
      evidence: [{ kind: 'outcome', id: known.id }],
    })
    assert.equal(saved.stored, true)
  }
  assert.ok((await stat(reflectionFile)).size <= 1600, 'grounded reflection journal is pruned under the limit')
  const reflectionList = await reflections.list({ limit: 100 })
  assert.ok(reflectionList.total > 0 && reflectionList.total < 6)
  assert.match(reflectionList.records[0]!.claim, /Lesson number 5/)
  const cappedReflections = new GroundedReflectionStore(
    join(journalRoot, 'reflections-capped', 'grounded.jsonl'),
    reflectionOutcomes,
    { read: async () => [] } as never,
    { maxBytes: 500 },
  )
  await mkdir(dirname(cappedReflections.filePath), { recursive: true })
  await writeFile(cappedReflections.filePath, '', 'utf8')
  await truncate(cappedReflections.filePath, 4096)
  await assert.rejects(() => cappedReflections.list({}), /AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES/)
}

// R344: memory save dedupes near-identical facts and supersedes contradicting
// facts instead of returning both as current. Offline, no model or network.
{
  for (const phase of ['before', 'after', 'linked', 'restore-after', 'restore-before', 'restore-cleanup']) {
    const dir = join(root, 'memory-interrupt-' + phase)
    const reader = new MemoryStore(dir)
    await reader.init()
    await reader.save('old', 'The office city is Rome.')
    const code = await new Promise<number | null>((resolve, reject) => {
      const child = spawn(process.execPath, ['--import', 'tsx', 'tests/fixtures/memory-interrupt.ts', dir, phase],
        { stdio: 'inherit' })
      child.once('error', reject)
      child.once('exit', resolve)
    })
    assert.equal(code, 77, 'worker interrupted at target rename')
    if (phase.startsWith('restore-')) {
      const expected = phase === 'restore-before' ? ['old'] : ['new', 'other']
      assert.deepEqual((await reader.list()).map(record => record.key).sort(), expected)
      const reopened = new MemoryStore(dir)
      await reopened.init()
      assert.deepEqual((await reopened.list()).map(record => record.key).sort(), expected)
      assert.ok(!(await readdir(dir)).some(name => name.startsWith('.memory-restore-')))
      await assert.rejects(stat(join(dir, '.locks', 'memory-restore-stage')), { code: 'ENOENT' })
      if (phase === 'restore-cleanup') {
        const original = await reopened.list()
        const note = original[0]!
        await assert.rejects(reopened.replaceAll([note, note]), /duplicate_memory_restore_key/)
        await assert.rejects(reopened.replaceAll([note, { ...note, key: '/' }]), /invalid_memory_restore_record/)
        const collision = join(dir, Buffer.from('blocked').toString('base64url') + '.json')
        await mkdir(collision)
        await assert.rejects(reopened.replaceAll([{ ...note, key: 'blocked' }]), /invalid_memory_restore_destination/)
        assert.deepEqual(await reopened.list(), original)
        await reopened.replaceAll([])
        assert.deepEqual(await reopened.list(), [])
      }
      continue
    }
    const pending = join(dir, '.pending-supersession')
    assert.doesNotMatch(await readFile(pending, 'utf8'), /Rome|Milan/)
    if (phase === 'linked') await new MemoryStore(dir).init()
    const visible = await reader.search({ query: 'office city' })
    assert.deepEqual(visible.hits.map(hit => hit.key), [phase !== 'before' ? 'new' : 'old'])
    await assert.rejects(stat(pending), { code: 'ENOENT' })
    const reopened = new MemoryStore(dir)
    await reopened.init()
    assert.equal((await reopened.get('old'))?.supersededBy, phase !== 'before' ? 'new' : null)
    assert.equal((await reopened.list()).length, phase !== 'before' ? 2 : 1)
  }

  // A concurrent handover repair must survive a stale scan and be returned.
  for (const broken of ['{', '{}', '']) {
    const directory = join(root, 'handover-repair-' + broken.length)
    const reader = new HandoverStore(directory)
    const writer = new HandoverStore(directory)
    await writer.init()
    await writeFile(join(directory, 'repair.json'), broken)
    const hook = reader as unknown as { quarantine: (...args: unknown[]) => Promise<unknown> }
    const original = hook.quarantine.bind(reader)
    let repaired = false
    hook.quarantine = async (...args) => {
      if (!repaired) {
        repaired = true
        await writer.save({ sessionId: 'repair', agent: 'test', title: 'replacement', summary: 'fixed' })
      }
      return original(...args)
    }
    const rows = await reader.list()
    assert.ok(repaired)
    assert.equal((await writer.list())[0]?.title, 'replacement')
    assert.equal(rows[0]?.title, 'replacement')
  }

  // Pause after parsing corrupt bytes and let a second store repair the file
  // before the reader tries to move it. Never quarantine the replacement.
  for (const mode of ['get', 'list', 'empty'] as const) {
    const directory = join(root, 'memory-quarantine-race-' + mode)
    const reader = new MemoryStore(directory)
    const writer = new MemoryStore(directory)
    await writer.set('note', 'original')
    const name = (await readdir(directory)).find(entry => entry.endsWith('.json'))!
    await writeFile(join(directory, name), mode === 'get' ? '{' : mode === 'empty' ? '' : '{}')
    const hook = reader as unknown as { quarantine: (...args: unknown[]) => Promise<unknown> }
    const original = hook.quarantine.bind(reader)
    let repaired = false
    hook.quarantine = async (...args) => {
      if (!repaired) {
        repaired = true
        await writer.set('note', 'repaired')
      }
      return original(...args)
    }
    const row = mode === 'get' ? await reader.get('note') : (await reader.list())[0]
    assert.ok(repaired)
    assert.equal((await writer.get('note'))?.value, 'repaired', mode + ' must preserve the replacement')
    assert.equal(row?.value, 'repaired')
  }

  // Overlapping lists share a scan, not mutable notes or the caller's filters.
  {
    const directory = join(root, 'memory-list-burst')
    const reader = new MemoryStore(directory)
    const writer = new MemoryStore(directory)
    await writer.set('project/one', 'A shipping address in Estonia', ['alpha'], 'overwrite', { author: 'alice' })
    await writer.set('other/two', 'Deploy the production web server', ['beta'])
    const scan = reader as unknown as { readRecords: (locked: boolean) => ReturnType<MemoryStore['list']> }
    const original = scan.readRecords.bind(reader)
    let scans = 0
    scan.readRecords = locked => { scans++; return original(locked) }
    const count = reader.count()
    const burst = await Promise.all(Array.from({ length: 50 }, (_, n) =>
      reader.list(n % 2 ? { tag: 'BETA' } : { prefix: 'PROJECT/' })))
    assert.equal(await count, 2)
    assert.equal(scans, 1)
    for (const [n, rows] of burst.entries()) {
      assert.deepEqual(rows.map(row => row.key), [n % 2 ? 'other/two' : 'project/one'])
    }
    burst[0]![0]!.tags.push('changed')
    burst[0]![0]!.authors.push('mallory')
    burst[0]![0]!.value = 'changed'
    assert.deepEqual(burst[2]![0]!.tags, ['alpha'])
    assert.deepEqual(burst[2]![0]!.authors, ['alice'])
    assert.equal(burst[2]![0]!.value, 'A shipping address in Estonia')

    // A second instance commits after the scan but before its final stat.
    let release!: () => void
    let scanned!: () => void
    const paused = new Promise<void>(resolve => { scanned = resolve })
    const resume = new Promise<void>(resolve => { release = resolve })
    scan.readRecords = async locked => {
      const records = await original(locked)
      scanned()
      await resume
      return records
    }
    const earlier = reader.list()
    await paused
    await writer.set('extra/three', 'Rare orchard trees grow near the river', ['added'])
    const later = reader.list({ tag: 'added' })
    release()
    assert.equal((await earlier).length, 3)
    assert.deepEqual((await later).map(item => item.key), ['extra/three'])
    scan.readRecords = async () => { throw new Error('test scan failure') }
    await assert.rejects(reader.list(), /test scan failure/)
    scan.readRecords = original
    assert.equal((await reader.list()).length, 3)
    console.log('PASS concurrent memory lists share scans, isolate results and recover after concurrent writes and errors')
  }

  const raceDir = join(root, 'memory-cross-key')
  const writers = [new MemoryStore(raceDir), new MemoryStore(raceDir)]
  await writers[0]!.init()
  const concurrent = await Promise.all(writers.map((store, i) =>
    store.save('team/' + i, 'The warehouse city is Tallinn.', ['fact'], 'overwrite', { author: 'agent-' + i })))
  assert.deepEqual(concurrent.map(r => r.action).sort(), ['created', 'duplicate'])
  const unique = await writers[0]!.list()
  assert.equal(unique.length, 1)
  assert.deepEqual(unique[0]!.authors.sort(), ['agent-0', 'agent-1'])
  await Promise.all(writers.map((store, i) => store.save('site/' + i, 'The office city is ' + ['Rome', 'Milan'][i] + '.')))
  assert.equal((await writers[0]!.search({ query: 'office' })).total, 1)
  assert.equal((await writers[0]!.search({ query: 'office', includeSuperseded: true })).total, 2)

  const memory = new MemoryStore(join(root, 'memory-r344'))
  await memory.init()
  type ToolReply = { content: Array<{ type: string; text: string }>; structuredContent?: Record<string, unknown> }
  const handlers = new Map<string, (args: Record<string, any>) => Promise<ToolReply>>()
  const fakeServer = {
    registerTool(
      name: string,
      _definition: unknown,
      handler: (args: Record<string, any>) => Promise<ToolReply>,
    ): void {
      handlers.set(name, handler)
    },
  }
  registerMemoryTools(fakeServer as never, memory, {} as never, {
    agent: 'r344-agent',
    sessionId: 'r344-session',
  } as never)
  const call = async (name: string, args: Record<string, any>): Promise<Record<string, any>> => {
    const handler = handlers.get(name)
    assert.ok(handler, `missing tool handler ${name}`)
    const reply = await handler!(args)
    return JSON.parse(reply.content[0]!.text) as Record<string, any>
  }

  // Same fact twice, second key: one entry, the second reply says duplicate.
  const first = await call('memory_set', {
    key: 'r344/same-a',
    value: 'The release train departs at 09:30 UTC.',
    tags: ['r344'],
  })
  assert.equal(first.record.key, 'r344/same-a')
  const firstBefore = await memory.get('r344/same-a')
  const sameAgain = await call('memory_set', {
    key: 'r344/same-b',
    value: 'The release train departs at 09:30 UTC.',
  })
  assert.equal(sameAgain.action, 'duplicate')
  assert.equal(sameAgain.duplicate, true)
  assert.equal(sameAgain.id, 'r344/same-a')
  assert.equal(sameAgain.record.key, 'r344/same-a')
  assert.match(String(sameAgain.message), /duplicate/i)
  assert.ok(
    Date.parse(String(sameAgain.record.updatedAt)) > Date.parse(String(firstBefore!.updatedAt)),
    'duplicate save must update updatedAt',
  )
  assert.equal((await memory.list()).length, 1, 'same fact twice must leave one entry')

  // The same words with other punctuation and casing are a duplicate; another
  // word order is not, because the order can carry the meaning.
  const nearPunctuation = await call('memory_set', {
    key: 'r344/near-punct',
    value: 'the release train departs at 09:30 utc',
  })
  assert.equal(nearPunctuation.action, 'duplicate')
  assert.equal(nearPunctuation.record.key, 'r344/same-a')
  assert.equal((await memory.list()).length, 1)
  await call('memory_set', {
    key: 'r344/order-a',
    value: 'The office is in Paris and the team is small.',
  })
  const nearOrder = await call('memory_set', {
    key: 'r344/order-b',
    value: 'The team is small, and the office is in Paris!',
  })
  assert.equal(nearOrder.action, 'created')
  assert.equal(nearOrder.record.key, 'r344/order-b')
  assert.match(String(nearOrder.message), /similar to "r344\/order-a"/)
  assert.equal((await memory.list()).length, 3)

  // A small correction to a long note must never be reported as a duplicate and dropped.
  const longNote =
    'Operators restart the unit after editing the environment file. Logs stay in the journal for thirty days and ' +
    'backups are written nightly to the storage volume. The release job waits for green checks before it switches ' +
    'the tree, and the proxy listens on port 8080 while the previous tree stays on disk for a quick rollback.'
  const corrections: Array<[string, string]> = [
    ['number', longNote.replace('8080', '9090')],
    ['negation', longNote.replace('Operators restart', 'Operators never restart')],
    ['added', `${longNote} Never expose the internal port.`],
    ['removed', longNote.replace(' for a quick rollback', '')],
  ]
  for (const [id, corrected] of corrections) {
    await call('memory_set', { key: `r525-${id}/note`, value: longNote })
    const sameKey = await call('memory_set', { key: `r525-${id}/note`, value: corrected })
    assert.equal(sameKey.action, 'updated', `${id}: a correction is an update`)
    assert.equal((await memory.get(`r525-${id}/note`))?.value, corrected, `${id}: the corrected text is stored`)
    const otherKey = await call('memory_set', { key: `r525-${id}/copy`, value: longNote })
    assert.equal(otherKey.action, 'created', `${id}: a close note under another key is kept`)
    assert.equal((await memory.get(`r525-${id}/copy`))?.value, longNote)
  }
  assert.equal((await call('memory_set', { key: 'r525-op/a', value: 'Skip the row when a != b.' })).action, 'created')
  assert.equal((await call('memory_set', { key: 'r525-op/b', value: 'Skip the row when a == b.' })).action, 'created')

  // Contradiction: new entry, old marked supersededBy, default search hides old.
  await call('memory_set', { key: 'r344/city-old', value: 'The office city is Paris.' })
  const cityNew = await call('memory_set', { key: 'r344/city-new', value: 'The office city is London.' })
  assert.equal(cityNew.action, 'created')
  assert.equal(cityNew.duplicate, false)
  assert.deepEqual(cityNew.superseded, ['r344/city-old'])
  assert.match(String(cityNew.message), /superseded/i)
  const cityOldRecord = await memory.get('r344/city-old') as Record<string, any> | null
  assert.equal(cityOldRecord?.supersededBy, 'r344/city-new')
  const citySearch = await call('memory_search', { query: 'office city' })
  const cityDefaultKeys = (citySearch.hits as Array<{ key: string }>).map((hit) => hit.key)
  assert.ok(cityDefaultKeys.includes('r344/city-new'))
  assert.ok(!cityDefaultKeys.includes('r344/city-old'), 'default search must hide superseded entry')
  const citySearchAll = await call('memory_search', { query: 'office city', includeSuperseded: true })
  const cityAllKeys = (citySearchAll.hits as Array<{ key: string }>).map((hit) => hit.key)
  assert.ok(cityAllKeys.includes('r344/city-new'))
  assert.ok(cityAllKeys.includes('r344/city-old'), 'includeSuperseded must return the old entry')
  assert.equal((await memory.get('r344/city-old'))?.value, 'The office city is Paris.', 'old entry stays readable')

  // Price, name and lives-in contradictions use the same general rule.
  await call('memory_set', { key: 'r344/price-old', value: 'The subscription price is 10 USD.' })
  const priceNew = await call('memory_set', { key: 'r344/price-new', value: 'The subscription price is 25 USD.' })
  assert.deepEqual(priceNew.superseded, ['r344/price-old'])
  await call('memory_set', { key: 'r344/name-old', value: 'The project name is Orion.' })
  const nameNew = await call('memory_set', { key: 'r344/name-new', value: 'The project name is Vega.' })
  assert.deepEqual(nameNew.superseded, ['r344/name-old'])
  await call('memory_set', { key: 'r344/lives-old', value: 'Alice lives in Paris.' })
  const livesNew = await call('memory_set', { key: 'r344/lives-new', value: 'Alice lives in London.' })
  assert.deepEqual(livesNew.superseded, ['r344/lives-old'])

  // Same-key contradiction keeps the old note at its key and saves the new fact under a derived key.
  await call('memory_set', { key: 'r344/same-key', value: 'The office city is Rome.' })
  const sameKeyNew = await call('memory_set', { key: 'r344/same-key', value: 'The office city is Milan.' })
  assert.equal(sameKeyNew.action, 'created')
  assert.equal(sameKeyNew.record.key, 'r344/same-key~2')
  assert.deepEqual(sameKeyNew.superseded, ['r344/same-key'])
  assert.equal((await memory.get('r344/same-key'))?.value, 'The office city is Rome.', 'old same-key note stays readable')
  assert.equal((await memory.get('r344/same-key'))?.supersededBy, 'r344/same-key~2')
  const sameKeyDefault = await call('memory_search', { query: 'office city Rome Milan' })
  const sameKeyDefaultKeys = (sameKeyDefault.hits as Array<{ key: string }>).map((hit) => hit.key)
  assert.ok(sameKeyDefaultKeys.includes('r344/same-key~2'))
  assert.ok(!sameKeyDefaultKeys.includes('r344/same-key'), 'default search hides superseded same-key note')
  const sameKeyAll = await call('memory_search', { query: 'office city Rome Milan', includeSuperseded: true })
  const sameKeyAllKeys = (sameKeyAll.hits as Array<{ key: string }>).map((hit) => hit.key)
  assert.ok(sameKeyAllKeys.includes('r344/same-key'))

  const returnToRome = await call('memory_set', { key: 'r344/same-key', value: 'The office city is Rome.' })
  assert.equal(returnToRome.action, 'created')
  assert.equal(returnToRome.record.key, 'r344/same-key~3')
  assert.equal((await memory.get('r344/same-key'))?.supersededBy, 'r344/same-key~2')
  assert.equal((await memory.get('r344/same-key~2'))?.supersededBy, 'r344/same-key~3')
  assert.deepEqual((await memory.list({ prefix: 'r344/same-key', activeOnly: true })).map(r => r.key), ['r344/same-key~3'])
  const replay = await call('memory_set', { key: 'r344/same-key', value: 'The office city is Rome.' })
  assert.equal(replay.duplicateOf, 'r344/same-key~3')

  // Different but related fact stays separate and active.
  await call('memory_set', { key: 'r344/warehouse-city', value: 'The warehouse city is Berlin.' })
  const related = await call('memory_set', {
    key: 'r344/warehouse-desks',
    value: 'The warehouse has 24 desks.',
  })
  assert.equal(related.action, 'created')
  assert.deepEqual(related.superseded, [])
  assert.equal((await memory.get('r344/warehouse-city'))?.supersededBy, null)
  assert.equal((await memory.get('r344/warehouse-desks'))?.supersededBy, null)

  // Negative: pairs that share only a topic must not become contradictions.
  const topicPairs: Array<[string, string, string]> = [
    ['api-oauth', 'The API uses OAuth.', 'The API uses rate limiting.'],
    ['server-resources', 'The server has 8 GB RAM.', 'The server has 4 CPU cores.'],
    ['service-docker', 'The service runs on port 8080.', 'The service runs in Docker.'],
    ['backup-city', 'The office city is Paris.', 'The backup city is Lyon.'],
    ['region-value', 'The deploy region is eu-west-1.', 'The backup region is eu-west-1.'],
    ['team-docker', 'The team uses Docker.', 'The team supports Docker.'],
    ['server-location', 'The server is in Paris.', 'The server is fast.'],
  ]
  for (const [id, oldValue, newValue] of topicPairs) {
    await call('memory_set', { key: `r344/topic-${id}-a`, value: oldValue })
    const second = await call('memory_set', { key: `r344/topic-${id}-b`, value: newValue })
    assert.equal(second.action, 'created', `${id}: related fact must stay separate`)
    assert.equal(second.duplicate, false, `${id}: related fact must not dedupe`)
    assert.deepEqual(second.superseded, [], `${id}: shared topic must not contradict`)
    assert.equal((await memory.get(`r344/topic-${id}-a`))?.supersededBy, null, `${id}: old stays active`)
    assert.equal((await memory.get(`r344/topic-${id}-b`))?.supersededBy, null, `${id}: new stays active`)
  }

  // R423: repeating the same append is a no-op; a different append still appends.
  const appendFirst = await call('memory_set', {
    key: 'r423/append-log',
    value: 'line one',
    mode: 'append',
  })
  assert.equal(appendFirst.action, 'created')
  assert.equal(appendFirst.record.value, 'line one')
  const appendRetryOnNew = await call('memory_set', {
    key: 'r423/append-log',
    value: 'line one',
    mode: 'append',
  })
  assert.equal(appendRetryOnNew.action, 'duplicate')
  assert.equal(appendRetryOnNew.duplicate, true)
  assert.equal(appendRetryOnNew.duplicateOf, 'r423/append-log')
  assert.equal(appendRetryOnNew.record.value, 'line one')
  const appendSecond = await call('memory_set', {
    key: 'r423/append-log',
    value: 'line two',
    mode: 'append',
  })
  assert.equal(appendSecond.action, 'updated')
  assert.equal(appendSecond.record.value, 'line one\n\nline two')
  const appendBeforeRetry = await memory.get('r423/append-log')
  assert.ok(appendBeforeRetry)
  const appendRetry = await call('memory_set', {
    key: 'r423/append-log',
    value: 'line two',
    mode: 'append',
  })
  assert.equal(appendRetry.action, 'duplicate')
  assert.equal(appendRetry.duplicate, true)
  assert.equal(appendRetry.duplicateOf, 'r423/append-log')
  assert.equal(appendRetry.record.value, 'line one\n\nline two')
  assert.equal(appendRetry.record.updatedAt, appendBeforeRetry.updatedAt, 'repeated append must not write or bump updatedAt')
  assert.equal((await memory.get('r423/append-log'))?.value, 'line one\n\nline two')
  const appendThird = await call('memory_set', {
    key: 'r423/append-log',
    value: 'line three',
    mode: 'append',
  })
  assert.equal(appendThird.action, 'updated')
  assert.equal(appendThird.record.value, 'line one\n\nline two\n\nline three')
  assert.equal((await memory.list({ prefix: 'r423/append-log' })).length, 1)

  // Boundary tests on the general thresholds (no timing, no text rules).
  const facts = await import('../agent-env-mcp-server/src/store/memory-facts.js')
  assert.equal(facts.DUPLICATE_JACCARD_THRESHOLD, 0.85)
  const shared = Array.from({ length: 17 }, (_, index) => `term${index}`).join(' ')
  assert.equal(facts.areDuplicateFacts(shared, `${shared} extra1 extra2 extra3`), true, '17/20 = 0.85 is duplicate')
  assert.equal(facts.areDuplicateFacts(shared, `${shared} extra1 extra2 extra3 extra4`), false, '17/21 is below 0.85')
  assert.equal(facts.isContradictingFact('alpha beta live in Paris.', 'alpha beta live in London.'), true)
  assert.equal(facts.isContradictingFact('alpha in Paris.', 'alpha in London.'), false, 'one content token before in is below frame bound')
  assert.equal(facts.isContradictingFact('owner is Alice.', 'owner is Bob.'), true, 'one subject token plus copula is at the frame bound')
  assert.equal(facts.isContradictingFact('is Alice.', 'is Bob.'), false, 'no subject content before copula')
  assert.equal(facts.isContradictingFact('The city is New York.', 'The city is New York City.'), false, 'an added tail word is not a contradiction')

  // R461: dedupe and supersession stay inside the key's parent-path namespace.
  // The same value saved under two profile prefixes must create two readable notes.
  const profileFact = 'The backup runbook lives in docs/runbook.md and restores from the nightly archive.'
  const gatewaySave = await call('memory_set', {
    key: 'r344/profile-gateway/notes/runbook',
    value: profileFact,
  })
  assert.equal(gatewaySave.action, 'created')
  const gatewayUpdatedAt = gatewaySave.record.updatedAt
  const codingSave = await call('memory_set', {
    key: 'r344/profile-coding/notes/runbook',
    value: profileFact,
  })
  assert.equal(codingSave.action, 'created', 'same fact in another profile namespace must create its own note')
  assert.equal(codingSave.duplicate, false)
  assert.equal(codingSave.duplicateOf, null)
  assert.equal(codingSave.record.key, 'r344/profile-coding/notes/runbook')
  assert.equal((await memory.get('r344/profile-gateway/notes/runbook'))?.updatedAt, gatewayUpdatedAt,
    'a save in another profile namespace must not touch the first note')
  assert.equal((await memory.get('r344/profile-coding/notes/runbook'))?.value, profileFact)
  assert.equal((await memory.list({ prefix: 'r344/profile-gateway' })).length, 1)
  assert.equal((await memory.list({ prefix: 'r344/profile-coding' })).length, 1)

  await call('memory_set', { key: 'r344/profile-gateway/facts/city', value: 'The office city is Paris.' })
  const codingCity = await call('memory_set', {
    key: 'r344/profile-coding/facts/city',
    value: 'The office city is London.',
  })
  assert.equal(codingCity.action, 'created', 'contradiction in another profile namespace must not supersede')
  assert.deepEqual(codingCity.superseded, [])
  assert.equal((await memory.get('r344/profile-gateway/facts/city'))?.supersededBy, null)

  await call('memory_set', { key: 'r344/legacy/runbook', value: 'Legacy runbook backup restores the service.' })
  const rescuedSave = await call('memory_set', {
    key: 'r344/rescued/runbook',
    value: 'Legacy runbook backup restores the service.',
  })
  assert.equal(rescuedSave.action, 'created', 'copying the same value into another folder must create the requested key')
  assert.equal((await memory.get('r344/rescued/runbook'))?.key, 'r344/rescued/runbook')

  console.log('PASS R344 memory save dedupe, contradiction supersede, namespace isolation, search flag, topic negatives and threshold boundaries')
}

// R428: memory_get and memory_search report stale workspace paths without
// changing ranking, stored values on read, or the frozen recall set.
{
  const ws = join(root, 'memory-r428-workspace')
  await mkdir(join(ws, 'docs'), { recursive: true })
  await mkdir(join(ws, 'src/config'), { recursive: true })
  await mkdir(join(ws, 'src/new'), { recursive: true })
  await mkdir(join(ws, 'src/old'), { recursive: true })
  await mkdir(join(ws, 'legacy'), { recursive: true })
  await mkdir(join(ws, 'archive'), { recursive: true })
  await writeFile(join(ws, 'docs/guide.md'), 'Fresh guide alpha\n', 'utf8')
  await writeFile(join(ws, 'src/config/app.ts'), 'export const mode = "alpha"\n', 'utf8')
  await writeFile(join(ws, 'src/old/deleted.ts'), 'export const removed = "beta"\n', 'utf8')
  await writeFile(join(ws, 'legacy/report.md'), 'legacy report alpha\n', 'utf8')

  const registerWorkspaceTools = (
    memory: MemoryStore,
    workspaceDir: string,
  ): ((name: string, args: Record<string, any>) => Promise<Record<string, any>>) => {
    type ToolReply = { content: Array<{ type: string; text: string }>; structuredContent?: Record<string, unknown> }
    const handlers = new Map<string, (args: Record<string, any>) => Promise<ToolReply>>()
    const fakeServer = {
      registerTool(
        name: string,
        _definition: unknown,
        handler: (args: Record<string, any>) => Promise<ToolReply>,
      ): void {
        handlers.set(name, handler)
      },
    }
    registerMemoryTools(fakeServer as never, memory, { workspaceDir } as never, {
      agent: 'r428-agent',
      sessionId: 'r428-session',
    } as never)
    return async (name: string, args: Record<string, any>): Promise<Record<string, any>> => {
      const handler = handlers.get(name)
      assert.ok(handler, `missing tool handler ${name}`)
      const reply = await handler!(args)
      return JSON.parse(reply.content[0]!.text) as Record<string, any>
    }
  }

  const memory = new MemoryStore(join(root, 'memory-r428'))
  await memory.init()
  const call = registerWorkspaceTools(memory, ws)

  // Fresh hit: stale flag is off, no stale hint, existing fields stay present.
  await call('memory_set', {
    key: 'r428/fresh',
    value: 'The guide lives in `docs/guide.md` and covers setup.',
  })
  const freshGet = await call('memory_get', { key: 'r428/fresh' })
  assert.equal(freshGet.stale, false)
  assert.equal(freshGet.staleHint, null)
  assert.equal(freshGet.record.key, 'r428/fresh')
  assert.equal(freshGet.record.value, 'The guide lives in `docs/guide.md` and covers setup.')
  assert.equal('pathRefs' in freshGet.record, false, 'internal fingerprints are not part of the tool result')
  const freshSearch = await call('memory_search', { query: 'guide lives', detail: 'full' })
  const freshHit = (freshSearch.hits as Array<Record<string, any>>).find((hit) => hit.key === 'r428/fresh')
  assert.ok(freshHit, 'fresh note must be searchable')
  assert.equal(freshHit!.stale, false)
  assert.equal(freshHit!.staleHint, null)
  assert.ok(String(freshHit!.excerpt).includes('guide'))
  assert.equal(typeof freshHit!.score, 'number')

  // Moved file: same name and content under another directory returns the new path.
  await call('memory_set', {
    key: 'r428/moved',
    value: 'The config lives in `src/config/app.ts` and sets alpha.',
  })
  await rename(join(ws, 'src/config/app.ts'), join(ws, 'src/new/app.ts'))
  const movedGet = await call('memory_get', { key: 'r428/moved' })
  assert.equal(movedGet.stale, true)
  assert.match(String(movedGet.staleHint), /stored path "src\/config\/app\.ts" moved to "src\/new\/app\.ts"/)
  assert.ok(movedGet.record.value.includes('src/config/app.ts'), 'read stays read-only and keeps the stored value')
  assert.ok(movedGet.record.value.includes('sets alpha'))
  const movedSearch = await call('memory_search', { query: 'config lives', detail: 'full' })
  const movedHit = (movedSearch.hits as Array<Record<string, any>>).find((hit) => hit.key === 'r428/moved')
  assert.ok(movedHit, 'stale note must stay in search results')
  assert.equal(movedHit!.stale, true)
  assert.match(String(movedHit!.staleHint), /src\/new\/app\.ts/)
  assert.ok(String(movedHit!.excerpt).includes('sets alpha'))
  const compactMoved = await call('memory_search', { query: 'r428/moved' })
  const compactMovedHit = (compactMoved.hits as Array<Record<string, any>>).find((hit) => hit.key === 'r428/moved')
  assert.ok(compactMovedHit)
  assert.equal(compactMovedHit!.stale, true)
  assert.match(String(compactMovedHit!.staleHint), /src\/new\/app\.ts/)
  assert.equal(compactMovedHit!.id, 'r428/moved')
  assert.equal(compactMovedHit!.title, 'r428/moved')
  assert.equal(typeof compactMovedHit!.score, 'number')

  // Re-saving from the new location refreshes the stored path.
  await call('memory_set', {
    key: 'r428/moved',
    value: 'The config lives in `src/new/app.ts` and sets alpha.',
  })
  const refreshedGet = await call('memory_get', { key: 'r428/moved' })
  assert.equal(refreshedGet.stale, false)
  assert.equal(refreshedGet.staleHint, null)
  assert.match(String(refreshedGet.record.value), /src\/new\/app\.ts/)
  assert.doesNotMatch(String(refreshedGet.record.value), /src\/config\/app\.ts/)

  // Saving the same note text again also refreshes a moved stored path.
  await writeFile(join(ws, 'src/config/same.ts'), 'export const same = true\n', 'utf8')
  await call('memory_set', {
    key: 'r428/moved-same',
    value: 'Same file `src/config/same.ts` stays tracked.',
  })
  await rename(join(ws, 'src/config/same.ts'), join(ws, 'src/new/same.ts'))
  await call('memory_set', {
    key: 'r428/moved-same',
    value: 'Same file `src/config/same.ts` stays tracked.',
  })
  const sameRefreshed = await call('memory_get', { key: 'r428/moved-same' })
  assert.equal(sameRefreshed.stale, false)
  assert.match(String(sameRefreshed.record.value), /src\/new\/same\.ts/)

  // Two notes that differ only in the path are two facts; neither replaces the other.
  await call('memory_set', { key: 'r525-path/a', value: 'The owner of `src/new/app.ts` is the platform team.' })
  await call('memory_set', { key: 'r525-path/b', value: 'The owner of `src/new/same.ts` is the platform team.' })
  assert.match(String((await memory.get('r525-path/a'))?.value), /app\.ts/)
  assert.match(String((await memory.get('r525-path/b'))?.value), /same\.ts/)

  // Deleted file: one plain sentence says it is gone and the snippet stays.
  await call('memory_set', {
    key: 'r428/gone',
    value: 'The removed helper in `src/old/deleted.ts` returns beta.',
  })
  await rm(join(ws, 'src/old/deleted.ts'))
  const goneGet = await call('memory_get', { key: 'r428/gone' })
  assert.equal(goneGet.stale, true)
  assert.match(String(goneGet.staleHint), /stored path "src\/old\/deleted\.ts" is gone/)
  assert.doesNotMatch(String(goneGet.staleHint), /moved to/)
  assert.ok(goneGet.record.value.includes('returns beta'))
  assert.ok(goneGet.record.value.includes('src/old/deleted.ts'))
  const goneSearch = await call('memory_search', { query: 'removed helper', detail: 'full' })
  const goneHit = (goneSearch.hits as Array<Record<string, any>>).find((hit) => hit.key === 'r428/gone')
  assert.ok(goneHit)
  assert.equal(goneHit!.stale, true)
  assert.match(String(goneHit!.staleHint), /is gone/)
  assert.ok(String(goneHit!.excerpt).includes('beta'), 'snippet stays in the search hit')

  // Same name with different content is not called the same file.
  await call('memory_set', {
    key: 'r428/different',
    value: 'Legacy report at `legacy/report.md` says alpha.',
  })
  await rm(join(ws, 'legacy/report.md'))
  await writeFile(join(ws, 'src/old/report.md'), 'different content beta\n', 'utf8')
  const differentGet = await call('memory_get', { key: 'r428/different' })
  assert.equal(differentGet.stale, true)
  assert.match(String(differentGet.staleHint), /is gone/)
  assert.doesNotMatch(String(differentGet.staleHint), /src\/old\/report\.md/)

  // A rename recorded in git is followed even when the stored path has no sibling copy.
  const gitWs = join(root, 'memory-r428-git')
  await mkdir(join(gitWs, 'docs'), { recursive: true })
  await writeFile(join(gitWs, 'docs/old-name.md'), 'Renamed guide content\n', 'utf8')
  const runGit = (args: string[]): Promise<void> => new Promise((resolve, reject) => {
    const child = spawn('git', ['-C', gitWs, '-c', 'user.name=R428 Test', '-c', 'user.email=r428@example.test', ...args], { stdio: 'ignore' })
    child.once('error', reject)
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`git ${args.join(' ')} exited ${code}`)))
  })
  await runGit(['init', '-q'])
  await runGit(['add', 'docs/old-name.md'])
  await runGit(['commit', '-q', '-m', 'add old name'])
  const gitMemory = new MemoryStore(join(root, 'memory-r428-git-store'))
  await gitMemory.init()
  const gitCall = registerWorkspaceTools(gitMemory, gitWs)
  await gitCall('memory_set', {
    key: 'r428/git-moved',
    value: 'The guide is `docs/old-name.md` with rename history.',
  })
  await runGit(['mv', 'docs/old-name.md', 'docs/new-name.md'])
  await runGit(['commit', '-q', '-m', 'rename guide'])
  const gitGet = await gitCall('memory_get', { key: 'r428/git-moved' })
  assert.equal(gitGet.stale, true)
  assert.match(String(gitGet.staleHint), /stored path "docs\/old-name\.md" moved to "docs\/new-name\.md"/)

  assert.equal((await memory.get('r428/moved'))?.pathRefs?.[0]?.path, 'src/new/app.ts')
  assert.equal((await memory.list()).length, 7, 'no extra note was created by path refresh')
  assert.equal((await gitMemory.list()).length, 1, 'git rename test uses one note')
  console.log('PASS R428 stale memory path hints: moved, gone, fresh, re-save refresh, different-content same-name and git rename')

  // Regression: two instances creating the master key at the same time must
  // agree on one key instead of encrypting one write with a discarded key.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const raceFile = join(root, `secret-race-${attempt}`, 'secrets.json')
    const firstStore = new SecretStore(raceFile)
    const secondStore = new SecretStore(raceFile)
    await Promise.all([
      firstStore.set({ name: 'alpha', value: 'first-secret-value' }),
      secondStore.set({ name: 'beta', value: 'second-secret-value' }),
    ])
    const reader = new SecretStore(raceFile)
    const [alpha, beta] = await Promise.all([reader.get('alpha'), reader.get('beta')])
    assert.equal(alpha, 'first-secret-value', `attempt ${attempt}: alpha must decrypt after concurrent key creation`)
    assert.equal(beta, 'second-secret-value', `attempt ${attempt}: beta must decrypt after concurrent key creation`)
  }
}

await rm(root, { recursive: true, force: true })
await import('./snapshot-roundtrip.js')
console.log('state.test.ts: all checks passed')
