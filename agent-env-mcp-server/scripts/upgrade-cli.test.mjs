import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const entry = join(packageRoot, 'dist', 'index.js')
const installedVersion = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')).version
const tokenHash = createHash('sha256').update('aenv_12345678_secret').digest('hex')

const CHANGELOG = `# Changelog

## 0.3.1 - 2026-12-22
### Fixed
- Fixed a crash on reconnect.

## 0.3.0 - 2026-12-20
### Added
- Faster startup.
### Changed
- Default port is now 4400.
- Existing state requires running the migration step after upgrade.
### Fixed
- Fixed typo.

## ${installedVersion} - 2026-12-05
### Added
- Old change that must not show.
`

function runCli(args, env) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [entry, ...args], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    child.on('error', rejectRun)
    child.on('close', (status) => resolveRun({ status, stdout, stderr }))
  })
}

async function startStubRegistry(latestRef) {
  const server = createHttpServer((req, res) => {
    if (req.url === '/agent-env-mcp-server') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          name: 'agent-env-mcp-server',
          'dist-tags': { latest: latestRef.value },
          time: {
            '0.3.1': '2026-12-22T08:00:00.000Z',
            '0.3.0': '2026-12-20T08:00:00.000Z',
            '0.2.0': '2026-12-05T08:00:00.000Z',
            '0.1.0': '2026-11-01T08:00:00.000Z',
          },
        }),
      )
      return
    }
    if (req.url === '/CHANGELOG.md') {
      res.writeHead(200, { 'content-type': 'text/markdown' })
      res.end(CHANGELOG)
      return
    }
    res.writeHead(404)
    res.end('not found')
  })
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolveClose) => server.close(resolveClose)),
  }
}

async function put(file, content) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, content, 'utf8')
}

async function makeFakeTools(root) {
  const fakeNpm = join(root, 'fake-npm.mjs')
  await writeFile(
    fakeNpm,
    `#!/usr/bin/env node
import { appendFileSync } from 'node:fs'
const args = process.argv.slice(2)
if (process.env.FAKE_NPM_LOG) appendFileSync(process.env.FAKE_NPM_LOG, JSON.stringify(args) + '\\n')
if (args[0] === 'root') {
  console.log(process.env.FAKE_NPM_ROOT || '')
  process.exit(0)
}
process.exit(0)
`,
    'utf8',
  )
  await chmod(fakeNpm, 0o755)
  const fakeDoctor = join(root, 'fake-doctor.mjs')
  await writeFile(
    fakeDoctor,
    `#!/usr/bin/env node
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
if (process.env.FAKE_DOCTOR_MARKER) appendFileSync(process.env.FAKE_DOCTOR_MARKER, process.argv.slice(2).join(' ') + '\\n')
if (process.env.FAKE_DOCTOR_MODE === 'fail') {
  const home = process.env.AGENT_ENV_HOME
  if (home) {
    appendFileSync(join(home, 'tasks.json'), '\\nbroken-by-new-version')
    writeFileSync(join(home, 'created-by-new-version.txt'), 'extra')
  }
  process.stdout.write(JSON.stringify({
    ok: false,
    exitCode: 1,
    next: 'Next: fix the failed checks.',
    checks: [
      { status: 'fail', label: 'state files', detail: '1 invalid: tokens.json (invalid JSON)' },
      { status: 'ok', label: 'node', detail: 'ok' },
    ],
    state: { schemaVersion: 1, files: [], migration: {} },
  }))
  process.exit(1)
}
process.stdout.write(JSON.stringify({
  ok: true,
  exitCode: 0,
  next: 'Next: done.',
  checks: [{ status: 'ok', label: 'node', detail: 'ok' }],
  state: { schemaVersion: 1, files: [], migration: {} },
}))
process.exit(0)
`,
    'utf8',
  )
  await chmod(fakeDoctor, 0o755)
  return { fakeNpm, fakeDoctor }
}

async function makeHome(root) {
  const home = join(root, 'home')
  await put(
    join(home, 'tokens.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        version: 1,
        tokens: [
          {
            id: 'tok_1',
            label: 'agent',
            role: 'agent',
            scopes: ['mcp:call'],
            prefix: 'aenv_12345678',
            tokenHash,
            createdAt: '2026-12-01T00:00:00.000Z',
            expiresAt: null,
            lastUsedAt: null,
            uses: 1,
            revokedAt: null,
          },
        ],
      },
      null,
      2,
    ) + '\n',
  )
  await put(
    join(home, 'tasks.json'),
    JSON.stringify({ schemaVersion: 1, version: 1, tasks: [{ id: 't1', title: 'Ship upgrade', status: 'todo' }] }, null, 2) + '\n',
  )
  await put(join(home, 'memory', 'note.json'), JSON.stringify({ schemaVersion: 1, key: 'note', value: 'keep me' }, null, 2) + '\n')
  await put(join(home, 'skills', 'demo', 'SKILL.md'), '---\nschema_version: 1\nname: Demo\ndescription: Keep this skill\n---\n\nSteps.\n')
  await put(join(home, 'notes.txt'), 'plain state file\n')
  return home
}

async function stateFiles(home, relativeDir = '') {
  const dir = relativeDir ? join(home, relativeDir) : home
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const out = []
  for (const item of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = relativeDir ? `${relativeDir}/${item.name}` : item.name
    if (item.isDirectory()) {
      if (item.name.startsWith('state-backup-')) continue
      out.push(...(await stateFiles(home, rel)))
    } else if (item.isFile()) {
      out.push(rel)
    }
  }
  return out
}

async function assertStateMatchesArchive(home) {
  const backups = (await readdir(home)).filter((name) => name.startsWith('state-backup-'))
  assert.ok(backups.length >= 1, 'state backup folder exists')
  const archivePath = join(home, backups[0], 'state.json')
  const archive = JSON.parse(await readFile(archivePath, 'utf8'))
  const expected = Object.keys(archive.payload.files).sort()
  const actual = (await stateFiles(home)).sort()
  assert.deepEqual(actual, expected, 'home has the same state files as the archive, no extra files')
  for (const rel of expected) {
    const onDisk = await readFile(join(home, rel), 'utf8')
    assert.equal(onDisk, archive.payload.files[rel].content, `${rel} matches archive byte for byte`)
  }
  return archivePath
}

function envFor(root, home, tools, serviceUrl, extra = {}) {
  const env = {
    ...process.env,
    AGENT_ENV_HOME: home,
    AGENT_ENV_UI_PORT: '0',
    AGENT_ENV_UPGRADE_REGISTRY: serviceUrl,
    AGENT_ENV_UPGRADE_CHANGELOG_URL: `${serviceUrl}/CHANGELOG.md`,
    AGENT_ENV_UPGRADE_NPM: tools.fakeNpm,
    AGENT_ENV_UPGRADE_DOCTOR: tools.fakeDoctor,
    FAKE_NPM_LOG: join(root, 'npm.log'),
    FAKE_NPM_ROOT: join(root, 'global'),
    FAKE_DOCTOR_MARKER: join(root, 'doctor.log'),
    ...extra,
  }
  delete env.AENV_TOKEN
  delete env.AGENT_ENV_TOKEN
  delete env.AGENT_ENV_READ_ONLY
  return env
}

function assertTimestampedStderr(stderr) {
  const lines = stderr.split('\n').filter(Boolean)
  assert.ok(lines.length > 0, 'steps are written to stderr')
  for (const line of lines) assert.match(line, /^\[\d{2}:\d{2}:\d{2}\.\d{3}\] /, line)
}

function assertNoStack(output) {
  assert.doesNotMatch(output, /^\s+at\s+\S+/m)
}

test('upgrade --check shows versions, date and marked CHANGELOG entries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-upgrade-check-'))
  const latest = { value: '0.3.0' }
  const server = await startStubRegistry(latest)
  try {
    const home = await makeHome(root)
    const tools = await makeFakeTools(root)
    const result = await runCli(['upgrade', '--check'], envFor(root, home, tools, server.url))
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /Latest: 0\.3\.0 \(2026-12-20\)/)
    assert.match(result.stdout, new RegExp(`Installed: ${installedVersion.replaceAll('.', '\\.')}`))
    assert.match(result.stdout, /Faster startup\./)
    assert.match(result.stdout, /Default port is now 4400\./)
    assert.match(result.stdout, /\[behavior change\] Default port is now 4400\./)
    assert.match(result.stdout, /Existing state requires running the migration step after upgrade\./)
    assert.match(result.stdout, /\[post-update step\] Existing state requires running the migration step after upgrade\./)
    assert.doesNotMatch(result.stdout, /Fixed a crash on reconnect\./)
    assert.doesNotMatch(result.stdout, /Old change that must not show/)
    assert.match(result.stdout.trim().split('\n').at(-1), /^Update available: .* -> 0\.3\.0; run "npx agent-env-mcp-server upgrade" to install it\.$/)
    assertTimestampedStderr(result.stderr)
    assert.deepEqual((await readdir(home)).filter((name) => name.startsWith('state-backup-')), [])
    assertNoStack(result.stderr + result.stdout)
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('upgrade is a no-op for the same or an older latest version', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-upgrade-noop-'))
  const latest = { value: installedVersion }
  const server = await startStubRegistry(latest)
  try {
    const home = await makeHome(root)
    const tools = await makeFakeTools(root)
    const before = await stateFiles(home)

    const same = await runCli(['upgrade'], envFor(root, home, tools, server.url))
    assert.equal(same.status, 0, same.stderr)
    assert.match(same.stdout.trim(), new RegExp(`^Up to date: installed ${installedVersion.replaceAll('.', '\\.')} is the latest version; no changes made\\.$`))
    assertTimestampedStderr(same.stderr)
    assert.equal((await readdir(home)).some((name) => name.startsWith('state-backup-')), false)
    assert.deepEqual(await stateFiles(home), before)

    latest.value = '0.1.0'
    const older = await runCli(['upgrade'], envFor(root, home, tools, server.url))
    assert.equal(older.status, 1, older.stderr)
    assert.match(older.stdout.trim(), /^No change: latest registry version 0\.1\.0 \(2026-11-01\) is older than installed .*; no changes made\.$/)
    assertTimestampedStderr(older.stderr)
    assert.equal((await readdir(home)).some((name) => name.startsWith('state-backup-')), false)
    assert.deepEqual(await stateFiles(home), before)
    await assert.rejects(() => readFile(join(root, 'npm.log'), 'utf8'), /ENOENT/)
    assertNoStack(older.stderr + older.stdout)
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('upgrade reports missing latest and no network without changes or a stack trace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-upgrade-errors-'))
  const latest = { value: '' }
  const server = await startStubRegistry(latest)
  try {
    const home = await makeHome(root)
    const tools = await makeFakeTools(root)
    const before = await stateFiles(home)

    const missing = await runCli(['upgrade'], envFor(root, home, tools, server.url))
    assert.equal(missing.status, 1, missing.stderr)
    assert.match(missing.stdout.trim(), /^No change: registry has no latest version for agent-env-mcp-server; no changes made\.$/)
    assertTimestampedStderr(missing.stderr)
    assert.deepEqual(await stateFiles(home), before)
    assert.equal((await readdir(home)).some((name) => name.startsWith('state-backup-')), false)
    assertNoStack(missing.stderr + missing.stdout)

    const offlineEnv = envFor(root, home, tools, 'http://127.0.0.1:1')
    const offline = await runCli(['upgrade'], offlineEnv)
    assert.equal(offline.status, 1, offline.stderr)
    assert.match(offline.stdout.trim(), /^No change: cannot reach the registry at http:\/\/127\.0\.0\.1:1\/agent-env-mcp-server \(.+\); no changes made\.$/)
    assertTimestampedStderr(offline.stderr)
    assert.deepEqual(await stateFiles(home), before)
    assertNoStack(offline.stderr + offline.stdout)
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('upgrade --dry-run prints every step and writes nothing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-upgrade-dry-'))
  const latest = { value: '0.3.0' }
  const server = await startStubRegistry(latest)
  try {
    const home = await makeHome(root)
    const tools = await makeFakeTools(root)
    const before = await stateFiles(home)
    const beforeEntries = (await readdir(home)).sort()
    const result = await runCli(['upgrade', '--dry-run'], envFor(root, home, tools, server.url))
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout.trim(), /^Dry run: would upgrade .* -> 0\.3\.0, export state to .*state-backup-.*state\.json, install the new version, run doctor and roll back on failure; no changes made\.$/)
    assertTimestampedStderr(result.stderr)
    assert.match(result.stderr, /dry run: no files, packages or state will be changed/)
    assert.match(result.stderr, /step 1\/5:/)
    assert.match(result.stderr, /step 2\/5: export state archive/)
    assert.match(result.stderr, /step 3\/5: install agent-env-mcp-server@0\.3\.0/)
    assert.match(result.stderr, /step 4\/5: run doctor --json/)
    assert.match(result.stderr, /step 5\/5: if doctor fails, install agent-env-mcp-server@.* and restore state/)
    assert.deepEqual((await readdir(home)).sort(), beforeEntries)
    assert.deepEqual(await stateFiles(home), before)
    await assert.rejects(() => readFile(join(root, 'npm.log'), 'utf8'), /ENOENT/)
    await assert.rejects(() => readFile(join(root, 'doctor.log'), 'utf8'), /ENOENT/)
    assertNoStack(result.stderr + result.stdout)
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('upgrade installs the newer version, keeps the state archive and passes doctor', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-upgrade-ok-'))
  const latest = { value: '0.3.0' }
  const server = await startStubRegistry(latest)
  try {
    const home = await makeHome(root)
    const tools = await makeFakeTools(root)
    const env = envFor(root, home, tools, server.url, { FAKE_DOCTOR_MODE: 'pass' })
    const result = await runCli(['upgrade'], env)
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout.trim(), /^Upgrade complete: .* -> 0\.3\.0; doctor passed; state backup is at .*state-backup-.*state\.json\.$/)
    assertTimestampedStderr(result.stderr)
    assert.match(result.stderr, /backup state: export to/)
    assert.match(result.stderr, /backup created: \d+ file\(s\), checksum [0-9a-f]{12}/)
    assert.match(result.stderr, /install: .* install -g agent-env-mcp-server@0\.3\.0/)
    assert.match(result.stderr, /doctor: .* doctor --json/)
    assert.match(result.stderr, /doctor passed/)
    assert.equal((await readdir(home)).some((name) => name.startsWith('state-backup-')), true)
    await assertStateMatchesArchive(home)
    const npmLog = (await readFile(join(root, 'npm.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.deepEqual(npmLog[0], ['install', '-g', 'agent-env-mcp-server@0.3.0'])
    assert.equal(npmLog.some((args) => args[2] === `agent-env-mcp-server@${installedVersion}`), false, 'no rollback on success')
    const doctorLog = await readFile(join(root, 'doctor.log'), 'utf8')
    assert.match(doctorLog, /doctor --json/)
    assertNoStack(result.stderr + result.stdout)
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('upgrade rolls back version and restores state byte-for-byte when doctor fails', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-upgrade-rollback-'))
  const latest = { value: '0.3.0' }
  const server = await startStubRegistry(latest)
  try {
    const home = await makeHome(root)
    const tools = await makeFakeTools(root)
    const env = envFor(root, home, tools, server.url, { FAKE_DOCTOR_MODE: 'fail' })
    const beforeTasks = await readFile(join(home, 'tasks.json'), 'utf8')
    const result = await runCli(['upgrade'], env)
    assert.equal(result.status, 2, result.stderr)
    assert.match(result.stdout.trim(), /^Upgrade failed and rolled back to .*: doctor failed \(state files: 1 invalid: tokens\.json \(invalid JSON\)\); state restored byte-for-byte from .*state-backup-.*state\.json\.$/)
    assertTimestampedStderr(result.stderr)
    assert.match(result.stderr, /doctor failed: state files: 1 invalid: tokens\.json \(invalid JSON\)/)
    assert.match(result.stderr, /rollback: install previous version/)
    assert.match(result.stderr, /rollback: restore state byte-for-byte/)
    assert.match(result.stderr, /rollback complete/)
    const archivePath = await assertStateMatchesArchive(home)
    assert.equal(await readFile(join(home, 'tasks.json'), 'utf8'), beforeTasks)
    await assert.rejects(() => readFile(join(home, 'created-by-new-version.txt'), 'utf8'), /ENOENT/)

    const archive = JSON.parse(await readFile(archivePath, 'utf8'))
    assert.equal(archive.format, 'agent-env-state')
    assert.equal(archive.version, 1)
    assert.equal(archive.schemaVersion, 1)
    assert.equal(archive.tokens[0].sha256, tokenHash)

    const npmLog = (await readFile(join(root, 'npm.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.deepEqual(npmLog[0], ['install', '-g', 'agent-env-mcp-server@0.3.0'])
    assert.deepEqual(npmLog[1], ['install', '-g', `agent-env-mcp-server@${installedVersion}`])
    const doctorLog = await readFile(join(root, 'doctor.log'), 'utf8')
    assert.match(doctorLog, /doctor --json/)
    assertNoStack(result.stderr + result.stdout)
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})
