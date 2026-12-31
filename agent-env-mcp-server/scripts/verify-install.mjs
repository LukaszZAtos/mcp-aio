#!/usr/bin/env node
/**
 * The proof that the documentation works from the outside.
 *
 * Packs this checkout, installs the tarball into an empty temporary directory
 * the way the getting-started page says, then follows that page and the pages
 * it links — CLI checks, host registration, a stdio session, the tool-group
 * filter, the dashboard — using only the installed copy. Every assertion is a
 * sentence the documentation makes, so a doc that drifts from the product
 * fails here instead of in someone's first ten minutes.
 *
 * Needs npm registry access (the tarball's dependencies are installed) and a
 * build machine; it is not part of `npm test` for that reason.
 *
 *   npm run verify:install            # transcript to stdout and a log file
 *   npm run verify:install -- --keep  # keep the temporary install directory
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const here = fileURLToPath(new URL('..', import.meta.url))
const keep = process.argv.includes('--keep')
const startedAt = new Date().toISOString().replace(/[:.]/g, '-')
const logPath = join(tmpdir(), `agent-env-verify-install-${startedAt}.log`)
const transcript = []
const failures = []

function say(line = '') {
  transcript.push(line)
  console.log(line)
}

function check(label, condition, detail) {
  if (condition) {
    say(`ok   ${label}`)
  } else {
    failures.push(`${label}${detail ? ` -> ${detail}` : ''}`)
    say(`FAIL ${label}${detail ? ` -> ${detail}` : ''}`)
  }
}

/** A user's environment: none of this repo's AGENT_ENV_* variables. */
function cleanEnv(extra = {}) {
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('AGENT_ENV_')) env[key] = value
  }
  return { ...env, ...extra }
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options })
  return { status: result.status, out: result.stdout ?? '', err: result.stderr ?? '' }
}

async function waitFor(read, pattern, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const match = pattern.exec(read())
    if (match) return match
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${pattern}`)
    await new Promise((done) => setTimeout(done, 100))
  }
}

async function freePort() {
  return new Promise((done, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })
}

/** A fresh stdio client, spawned exactly as the host snippet says. */
async function openSession(env) {
  const client = new Client({ name: 'verify-install', version: '1.0.0' })
  const stderr = { text: '' }
  const transport = new StdioClientTransport({
    command: 'node',
    args: [installedEntry],
    cwd: installDir,
    stderr: 'pipe',
    env: cleanEnv(env),
  })
  transport.stderr?.on('data', (chunk) => {
    stderr.text += chunk.toString('utf8')
  })
  await client.connect(transport)
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args })
    const text = (result.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
    return { isError: Boolean(result.isError), text }
  }
  return { client, stderr, call }
}

// The version a release is about comes from this checkout, not from a literal:
// the CI job that runs this on every push would otherwise fail the day after a
// bump, on a tarball that is correct.
const checkoutVersion = JSON.parse(await readFile(join(here, 'package.json'), 'utf8')).version
const packDir = await mkdtemp(join(tmpdir(), 'agent-env-pack-'))
const installDir = await mkdtemp(join(tmpdir(), 'agent-env-install-'))
let installedEntry = ''
let pkgVersion = ''

try {
  say(`agent-env install verification, ${startedAt}`)
  say(`repository: ${here}`)
  say('')

  // 1. `npm pack`, then install the tarball in an empty directory.
  const packed = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--pack-destination', packDir], { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
  )
  const tarball = join(packDir, packed[0].filename)
  say(`$ npm pack                     # ${packed[0].filename}, ${packed[0].files.length} files, ${Math.round(packed[0].size / 1024)} kB`)

  const init = run('npm', ['init', '-y'], { cwd: installDir, env: cleanEnv() })
  check('npm init -y works in the empty folder', init.status === 0, init.err.slice(0, 200))
  const install = run('npm', ['install', tarball, '--silent'], { cwd: installDir, env: cleanEnv() })
  check('the tarball installs with its dependencies from the registry', install.status === 0, install.err.slice(0, 400))

  const installedPackage = join(installDir, 'node_modules', 'agent-env-mcp-server')
  const installedManifest = JSON.parse(await readFile(join(installedPackage, 'package.json'), 'utf8'))
  pkgVersion = installedManifest.version
  installedEntry = await realpath(join(installedPackage, 'dist', 'index.js'))
  const bin = join(installDir, 'node_modules', '.bin', 'agent-env-mcp')
  say(`installed: ${installedEntry}`)
  check('the binary is the one in the temporary install, not this checkout', installedEntry.startsWith(await realpath(installDir)) && !installedEntry.startsWith(here))
  check(
    'the installed package reports the version this checkout declares',
    pkgVersion === checkoutVersion,
    `${pkgVersion} vs ${checkoutVersion}`,
  )

  // The MCP Registry reads `mcpName` out of the published tarball to prove the
  // publisher owns the name, and its entry has to agree with the package it
  // names. Both files are read back from the install rather than from this
  // checkout, because the checkout is not what the registry receives.
  const registryEntry = JSON.parse(await readFile(join(here, 'server.json'), 'utf8'))
  check(
    'the packed manifest carries the mcpName the registry reads',
    typeof installedManifest.mcpName === 'string' && installedManifest.mcpName === registryEntry.name,
    `${String(installedManifest.mcpName)} vs ${String(registryEntry.name)}`,
  )
  // The registry resolves the package from `packages[0]`, so that entry's version
  // is the one a client installs: the top-level version agreeing is not enough
  // when the entry names another one. `server.json` states the version twice and
  // a drift in either would only be refused after publishing, so both are read
  // against the manifest inside the installed tarball.
  const registryPackage = registryEntry.packages?.[0] ?? {}
  check(
    'the registry entry names the version this tarball declares',
    registryEntry.version === installedManifest.version && registryPackage.version === installedManifest.version,
    `entry ${String(registryEntry.version)}/package ${String(registryPackage.version)} vs tarball ${installedManifest.version}`,
  )
  check(
    'the registry entry names the npm package this tarball is',
    registryPackage.identifier === installedManifest.name,
    `${String(registryPackage.identifier)} vs ${installedManifest.name}`,
  )
  // The registry's validator does not cross-check `registryType` against the
  // identifier beside it: a `cargo` entry naming this npm package validated
  // clean, and no gate read `server.json` at the time, so the drift passed every
  // check. `npm run verify:registry` now compares it with `package.json` without
  // installing anything, and the `MCP Registry entry` job holds the file to the
  // schema; this check stays because the registry reads the installed tarball,
  // which neither of those two ever sees. A value that does not describe the
  // published artifact is a failure here instead of a listing nobody can
  // install.
  check(
    'the registry entry resolves the package through npm',
    registryPackage.registryType === 'npm',
    `${String(registryPackage.registryType)} for ${String(registryPackage.identifier)}`,
  )

  // 2. The CLI commands getting-started step 6 lists, run from the install dir.
  say('')
  const version = run(bin, ['--version'], { cwd: installDir, env: cleanEnv() })
  say(`$ ./node_modules/.bin/agent-env-mcp --version\n${version.out.trim()}`)
  check(`--version prints agent-env ${pkgVersion}`, version.out.trim() === `agent-env ${pkgVersion}`, version.out.trim())

  const help = run(bin, ['--help'], { cwd: installDir, env: cleanEnv() })
  check(
    '--help documents the flags the pages use',
    help.status === 0 && ['--ui', '--check', '--print-config', '--print-host-config', '--token-create', '--token-list'].every((flag) => help.out.includes(flag)),
    help.out.slice(0, 160),
  )

  const checkRun = run(bin, ['--check'], { cwd: installDir, env: cleanEnv() })
  check('--check reports every toolchain and a result line', checkRun.status === 0 && /result\s+ok/.test(checkRun.out), checkRun.out.slice(0, 200))

  const printed = run(bin, ['--print-config'], { cwd: installDir, env: cleanEnv() })
  const printedConfig = JSON.parse(printed.out)
  check(
    '--print-config resolves the roots under the folder the user ran it from',
    printedConfig.home === join(installDir, '.agent-env') && Array.isArray(printedConfig.toolGroups) && printedConfig.toolGroups.length === 0,
    `${printedConfig.home} tools=${JSON.stringify(printedConfig.toolGroups)}`,
  )

  const hostJson = run(bin, ['--print-host-config', 'json'], { cwd: installDir, env: cleanEnv() })
  const snippet = JSON.parse(hostJson.out.slice(hostJson.out.indexOf('{')))
  const server = snippet.mcpServers['mcp-aio']
  say('')
  say(`$ agent-env-mcp --print-host-config json\n${JSON.stringify(snippet, null, 2)}`)
  check(
    'the JSON host snippet starts the installed entry point with the resolved roots',
    server.command === 'node' && resolve(server.args[0]) === installedEntry && server.env.AGENT_ENV_HOME === join(installDir, '.agent-env'),
    JSON.stringify(server),
  )

  const claude = run(bin, ['--print-host-config', 'claude-code'], { cwd: installDir, env: cleanEnv() })
  const claudeLine = /^\s*claude mcp add mcp-aio -- node "(.+)"$/m.exec(claude.out)
  check(
    'the Claude Code line the first-session page quotes names the same entry point',
    Boolean(claudeLine) && resolve(claudeLine[1]) === installedEntry && claude.out.includes('--env AGENT_ENV_HOME='),
    claude.out.slice(0, 200),
  )

  const everyHost = run(bin, ['--print-host-config', 'all'], { cwd: installDir, env: cleanEnv() })
  check(
    '--print-host-config all covers the setup hosts and the getting-started names',
    ['claude-code', 'codex', 'cursor', 'vscode', 'windsurf', 'gemini-cli', 'copilot-cli', 'goose', 'inspector', 'claude-desktop', 'zed', 'continue', 'hermes', 'kiro', 'json'].every((name) => everyHost.out.includes(name)) &&
      everyHost.out.includes('mcp-aio') && !everyHost.out.includes('"agent-env"'),
    everyHost.out.slice(0, 200),
  )

  const setupDry = run(bin, ['setup', '--host', 'cursor', '--json'], { cwd: installDir, env: cleanEnv() })
  const setupPlan = JSON.parse(setupDry.out)
  check(
    'setup dry-run plans the remote OAuth URL without writing',
    setupDry.status === 0 && setupPlan.mode === 'dry-run' && setupPlan.wrote === false &&
      setupPlan.url === 'https://your-server.example/mcp?profile=gateway' && !existsSync(join(installDir, '.cursor', 'mcp.json')),
    setupDry.out.slice(0, 200),
  )
  const setupApply = run(bin, ['setup', '--host', 'cursor', '--apply', '--json'], { cwd: installDir, env: cleanEnv() })
  const setupApplied = JSON.parse(setupApply.out)
  const cursorConfig = JSON.parse(await readFile(join(installDir, '.cursor', 'mcp.json'), 'utf8'))
  check(
    'setup --apply writes the OAuth URL with no token and doctor --host sees it',
    setupApply.status === 0 && setupApplied.wrote === true &&
      cursorConfig.mcpServers['mcp-aio'].url === 'https://your-server.example/mcp?profile=gateway' &&
      !JSON.stringify(cursorConfig).includes('Authorization'),
    setupApply.out.slice(0, 200),
  )
  const doctorHost = run(bin, ['doctor', '--host', 'cursor', '--json'], { cwd: installDir, env: cleanEnv() })
  const doctorHostReport = JSON.parse(doctorHost.out)
  check(
    'doctor --host reports the entry without printing secrets',
    doctorHostReport.lines.some((item) => item.label === 'host' && item.status === 'ok' && item.detail.includes('mcp-aio')),
    doctorHost.out.slice(0, 200),
  )
  const copilotConfigDir = join(installDir, '.github')
  const copilotConfigPath = join(copilotConfigDir, 'mcp.json')
  await mkdir(copilotConfigDir, { recursive: true })
  const copilotOther = { mcpServers: { other: { command: 'echo', args: ['keep-me'] } } }
  await writeFile(copilotConfigPath, `${JSON.stringify(copilotOther, null, 2)}\n`, 'utf8')
  const copilotBefore = await readFile(copilotConfigPath, 'utf8')
  const copilotPlanRun = run(bin, ['setup', '--host', 'copilot-cli', '--auth', 'client-credentials', '--oauth-client-id', 'verify-copilot', '--oauth-scopes', 'mcp:call', '--json'], { cwd: installDir, env: cleanEnv() })
  const copilotPlan = JSON.parse(copilotPlanRun.out || '{}')
  const copilotPlannedEntry = JSON.parse(copilotPlan.snippet || '{}').mcpServers?.['mcp-aio']
  check(
    'setup --host copilot-cli --auth client-credentials plans the headless entry with no secret',
    copilotPlanRun.status === 0 && copilotPlan.mode === 'dry-run' && copilotPlan.method === 'json' &&
      copilotPlannedEntry?.oauthGrantType === 'client_credentials' && copilotPlannedEntry?.oauthPublicClient === false &&
      JSON.stringify(copilotPlannedEntry?.oauthScopes) === JSON.stringify(['mcp:call']) && copilotPlannedEntry?.oauthClientId === 'verify-copilot' &&
      !/"client_secret"\s*:|oauthClientSecret|verify-secret-value|aenv_[0-9a-f]{8,}|Authorization/.test(copilotPlanRun.out) &&
      (await readFile(copilotConfigPath, 'utf8')) === copilotBefore,
    copilotPlanRun.out.slice(0, 300),
  )
  const copilotSecretRun = run(bin, ['setup', '--host', 'copilot-cli', '--auth', 'client-credentials', '--oauth-client-id', 'verify-copilot', '--oauth-client-secret', 'verify-secret-value', '--json'], { cwd: installDir, env: cleanEnv() })
  check(
    'setup rejects --oauth-client-secret and never echoes the secret',
    copilotSecretRun.status === 1 && !copilotSecretRun.out.includes('verify-secret-value') && !copilotSecretRun.err.includes('verify-secret-value') && /keychain|not supported/.test(copilotSecretRun.out),
    copilotSecretRun.out.slice(0, 200),
  )
  const copilotApplyRun = run(bin, ['setup', '--host', 'copilot-cli', '--auth', 'client-credentials', '--oauth-client-id', 'verify-copilot', '--oauth-scopes', 'mcp:call', '--apply', '--json'], { cwd: installDir, env: cleanEnv() })
  const copilotApplied = JSON.parse(copilotApplyRun.out || '{}')
  const copilotConfig = JSON.parse(await readFile(copilotConfigPath, 'utf8'))
  const copilotEntry = copilotConfig.mcpServers?.['mcp-aio'] ?? {}
  const copilotText = await readFile(copilotConfigPath, 'utf8')
  check(
    'setup --apply writes the Copilot client_credentials entry with a 0600 backup, keeps other servers and writes no secret',
    copilotApplyRun.status === 0 && copilotApplied.wrote === true && copilotApplied.backup === `${copilotConfigPath}.bak` &&
      copilotEntry.oauthGrantType === 'client_credentials' && copilotEntry.oauthPublicClient === false &&
      JSON.stringify(copilotEntry.oauthScopes) === JSON.stringify(['mcp:call']) && copilotEntry.oauthClientId === 'verify-copilot' &&
      JSON.stringify(copilotConfig.mcpServers?.other) === JSON.stringify(copilotOther.mcpServers.other) &&
      !/"client_secret"\s*:|oauthClientSecret|verify-secret-value|aenv_[0-9a-f]{8,}|Authorization/.test(copilotText) &&
      ((await stat(copilotConfigPath)).mode & 0o777) === 0o600 && ((await stat(`${copilotConfigPath}.bak`)).mode & 0o777) === 0o600 &&
      (await readFile(`${copilotConfigPath}.bak`, 'utf8')) === copilotBefore,
    copilotApplyRun.out.slice(0, 300),
  )

  const hermesDir = join(installDir, 'hermes-check')
  const hermesPath = join(hermesDir, 'config.yaml')
  await mkdir(hermesDir, { recursive: true })
  const hermesOriginal = '# other config\nmodel: verify\nmcp_servers:\n  other:\n    url: "https://other.example/mcp"\nlifecycle:\n  enabled: true\n'
  await writeFile(hermesPath, hermesOriginal, 'utf8')
  const hermesDryRun = run(bin, ['setup', '--host', 'hermes', '--config', hermesPath, '--json'], { cwd: installDir, env: cleanEnv() })
  const hermesPlan = JSON.parse(hermesDryRun.out || '{}')
  check(
    'setup --host hermes plans auth: oauth YAML, keeps other servers and keys, and writes no token',
    hermesDryRun.status === 0 && hermesPlan.mode === 'dry-run' && hermesPlan.method === 'yaml' && hermesPlan.wrote === false &&
      /^    auth: oauth$/m.test(hermesPlan.snippet || '') && /^    url: "https:\/\/your-server\.example\/mcp\?profile=gateway"$/m.test(hermesPlan.snippet || '') &&
      (hermesPlan.snippet || '').includes('  other:') && (hermesPlan.snippet || '').includes('lifecycle:') && (hermesPlan.snippet || '').includes('# other config') &&
      !/Authorization|AENV_TOKEN|aenv_[0-9a-f]{8,}/i.test(hermesPlan.snippet || '') &&
      (await readFile(hermesPath, 'utf8')) === hermesOriginal,
    hermesDryRun.out.slice(0, 300),
  )
  const hermesSecretRun = run(bin, ['setup', '--host', 'hermes', '--auth', 'token', '--token', 'aenv_deadbeef_0123456789abcdef', '--json'], { cwd: installDir, env: cleanEnv() })
  check(
    'setup --host hermes --auth token rejects a token argument and never echoes it',
    hermesSecretRun.status === 1 && !hermesSecretRun.out.includes('aenv_deadbeef_0123456789abcdef') && /keychain|not supported/.test(hermesSecretRun.out),
    hermesSecretRun.out.slice(0, 200),
  )
  const hermesApplyRun = run(bin, ['setup', '--host', 'hermes', '--config', hermesPath, '--apply', '--json'], { cwd: installDir, env: cleanEnv() })
  const hermesApplied = JSON.parse(hermesApplyRun.out || '{}')
  const hermesText = await readFile(hermesPath, 'utf8')
  check(
    'setup --apply merges Hermes YAML with a 0600 backup, keeps other servers and writes no token',
    hermesApplyRun.status === 0 && hermesApplied.wrote === true && hermesApplied.backup === `${hermesPath}.bak` &&
      /^  mcp-aio:$/m.test(hermesText) && /^    auth: oauth$/m.test(hermesText) && hermesText.includes('  other:') && hermesText.includes('lifecycle:') && hermesText.includes('# other config') &&
      !/Authorization|AENV_TOKEN|aenv_[0-9a-f]{8,}/i.test(hermesText) &&
      ((await stat(hermesPath)).mode & 0o777) === 0o600 && ((await stat(`${hermesPath}.bak`)).mode & 0o777) === 0o600 &&
      (await readFile(`${hermesPath}.bak`, 'utf8')) === hermesOriginal,
    hermesApplyRun.out.slice(0, 300),
  )
  const hermesDoctorPort = await freePort()
  const hermesDoctor = run(bin, ['doctor', `http://127.0.0.1:${hermesDoctorPort}/mcp`, '--host', 'hermes', '--config', hermesPath, '--json'], { cwd: installDir, env: cleanEnv() })
  const hermesDoctorReport = JSON.parse(hermesDoctor.out || '{}')
  check(
    'doctor --host hermes reports the OAuth entry without secrets',
    hermesDoctor.status === 0 && hermesDoctorReport.lines?.some((item) => item.label === 'host' && item.status === 'ok' && item.detail.includes('hermes: entry "mcp-aio" found') && item.detail.includes('auth: OAuth (auth: oauth)') && item.detail.includes('profile=gateway')),
    hermesDoctor.out.slice(0, 300),
  )
  const hermesConfigDefault = run(bin, ['config', 'hermes', '--oauth'], { cwd: installDir, env: cleanEnv() })
  const hermesConfigToken = run(bin, ['config', 'hermes', '--oauth', '--auth', 'token'], { cwd: installDir, env: cleanEnv() })
  check(
    'config hermes defaults to auth: oauth and --auth token writes only the ${AENV_TOKEN} header',
    hermesConfigDefault.status === 0 && /^    auth: oauth$/m.test(hermesConfigDefault.out) && !/Authorization|AENV_TOKEN/.test(hermesConfigDefault.out) &&
      hermesConfigToken.status === 0 && /Authorization: "Bearer \$\{AENV_TOKEN\}"/.test(hermesConfigToken.out) && !/auth: oauth/.test(hermesConfigToken.out) && !/aenv_[0-9a-f]{8}_/.test(hermesConfigToken.out),
    `${hermesConfigDefault.out.slice(0, 120)} :: ${hermesConfigToken.out.slice(0, 120)}`,
  )
  const kiroDir = join(installDir, 'kiro-check')
  const kiroPath = join(kiroDir, 'mcp.json')
  await mkdir(kiroDir, { recursive: true })
  const kiroOriginal = `${JSON.stringify({ mcpServers: { other: { command: 'echo' } } }, null, 2)}\n`
  await writeFile(kiroPath, kiroOriginal, 'utf8')
  const kiroDryRun = run(bin, ['setup', '--host', 'kiro', '--config', kiroPath, '--json'], { cwd: installDir, env: cleanEnv() })
  const kiroPlan = JSON.parse(kiroDryRun.out || '{}')
  check(
    'setup --host kiro plans mcpServers JSON with url only, keeps other servers and writes no token',
    kiroDryRun.status === 0 && kiroPlan.mode === 'dry-run' && kiroPlan.method === 'json' && kiroPlan.wrote === false &&
      JSON.stringify(JSON.parse(kiroPlan.snippet || '{}').mcpServers?.['mcp-aio']) === JSON.stringify({ url: 'https://your-server.example/mcp?profile=gateway' }) &&
      JSON.stringify(JSON.parse(kiroPlan.snippet || '{}').mcpServers?.other) === JSON.stringify({ command: 'echo' }) &&
      !/Authorization|AENV_TOKEN|aenv_[0-9a-f]{8,}/i.test(kiroPlan.snippet || '') &&
      (await readFile(kiroPath, 'utf8')) === kiroOriginal,
    kiroDryRun.out.slice(0, 300),
  )
  const kiroApplyRun = run(bin, ['setup', '--host', 'kiro', '--token-env', 'AENV_TOKEN', '--config', kiroPath, '--apply', '--json'], { cwd: installDir, env: cleanEnv() })
  const kiroApplied = JSON.parse(kiroApplyRun.out || '{}')
  const kiroText = await readFile(kiroPath, 'utf8')
  check(
    'setup --apply merges Kiro JSON with a 0600 backup, keeps other servers and writes only the env reference',
    kiroApplyRun.status === 0 && kiroApplied.wrote === true && kiroApplied.backup === `${kiroPath}.bak` &&
      /Authorization": "Bearer \$\{AENV_TOKEN\}"/.test(kiroText) && JSON.parse(kiroText).mcpServers?.other?.command === 'echo' &&
      !/aenv_[0-9a-f]{8,}/i.test(kiroText) &&
      ((await stat(kiroPath)).mode & 0o777) === 0o600 && ((await stat(`${kiroPath}.bak`)).mode & 0o777) === 0o600 &&
      (await readFile(`${kiroPath}.bak`, 'utf8')) === kiroOriginal,
    kiroApplyRun.out.slice(0, 300),
  )
  const kiroDoctorPort = await freePort()
  const kiroDoctor = run(bin, ['doctor', `http://127.0.0.1:${kiroDoctorPort}/mcp`, '--host', 'kiro', '--config', kiroPath, '--json'], { cwd: installDir, env: cleanEnv() })
  const kiroDoctorReport = JSON.parse(kiroDoctor.out || '{}')
  check(
    'doctor --host kiro reports the token-reference entry without secrets',
    kiroDoctor.status === 0 && kiroDoctorReport.lines?.some((item) => item.label === 'host' && item.status === 'ok' && item.detail.includes('kiro: entry "mcp-aio" found') && item.detail.includes('authorization header reference present') && item.detail.includes('profile=gateway')),
    kiroDoctor.out.slice(0, 300),
  )
  const newHostConfigs = ['claude-desktop', 'zed', 'continue'].map((host) => ({ host, result: run(bin, ['config', host, '--oauth'], { cwd: installDir, env: cleanEnv() }) }))
  check(
    'config --oauth covers Claude Desktop, Zed and Continue with OAuth defaults and no token',
    newHostConfigs.every(({ result }) => result.status === 0 && result.out.includes('https://your-server.example/mcp?profile=gateway') && /mcp-aio|context_servers/.test(result.out) && !/Authorization|AENV_TOKEN|aenv_/.test(result.out)),
    newHostConfigs.map(({ host, result }) => `${host}:${result.status}`).join(', '),
  )

  const setupEmpty = join(installDir, 'empty-setup-check')
  await mkdir(setupEmpty, { recursive: true })
  const setupNoHost = run(bin, ['setup', '--print', '--json'], {
    cwd: setupEmpty,
    env: cleanEnv({ HOME: setupEmpty, PATH: `${dirname(process.execPath)}:/usr/bin:/bin` }),
  })
  const noHostPlan = JSON.parse(setupNoHost.out)
  check(
    'setup --print --json without a host lists candidates',
    setupNoHost.status === 0 && noHostPlan.host === null && Array.isArray(noHostPlan.candidates) && noHostPlan.candidates.length === 20 &&
      ['claude-desktop', 'zed', 'continue', 'hermes', 'kiro', 'openclaw', 'opencode', 'antigravity', 'grok-build', 'postman', 'microsoft-365-copilot'].every((name) => noHostPlan.candidates.some((candidate) => candidate.host === name)),
    setupNoHost.out.slice(0, 200),
  )

  const created = run(bin, ['--token-create', 'verify-agent', '--scopes', 'traces:read'], { cwd: installDir, env: cleanEnv() })
  const token = /aenv_[0-9a-f]{8}_[0-9a-f]{32}/.exec(created.out)?.[0] ?? ''
  const listed = run(bin, ['--token-list'], { cwd: installDir, env: cleanEnv() })
  check(
    'a token is shown once, then listed by id only',
    token !== '' && created.out.includes('shown this once') && listed.out.includes('verify-agent') && !listed.out.includes(token),
    created.out.slice(0, 160),
  )

  // 3. The session itself, over the protocol, exactly as the host would run it.
  say('')
  say('$ node <installed dist/index.js>            # as the host snippet says, over stdio')
  const main = await openSession({ AGENT_ENV_AGENT_LABEL: 'claude-code' })
  try {
    const info = main.client.getServerVersion()
    check('initialize answers with the installed server and version', info?.name === 'agent-env' && info?.version === pkgVersion, JSON.stringify(info))

    const { tools } = await main.client.listTools()
    check('tools/list carries all 88 tools', tools.length === 88, `${tools.length} tools`)

    const prompt = await main.client.getPrompt({ name: 'briefing', arguments: { goal: 'remember the stack of this project' } })
    const briefing = prompt.messages.map((message) => (message.content?.type === 'text' ? message.content.text : '')).join('\n')
    check(
      'the briefing opens with the environment and the empty state',
      briefing.startsWith('# Briefing') && briefing.includes('- nothing saved yet') && briefing.includes('- none yet; write one with handover_save before this session ends'),
      briefing.slice(0, 200),
    )

    const saved = await main.call('memory_set', { key: 'first-session/stack', value: 'Bun + Vite, deployed to Workers.', tags: ['project'] })
    const read = await main.call('memory_get', { key: 'first-session/stack' })
    check(
      'memory_set saves and memory_get reads it back',
      !saved.isError && saved.text.includes('"status":"saved"') && read.text.includes('Bun + Vite, deployed to Workers.'),
      read.text.slice(0, 200),
    )
    const absent = await main.call('memory_get', { key: 'first-session/missing' })
    check(
      'a missing key answers the error the page quotes',
      absent.isError && absent.text.includes('No memory stored under "first-session/missing".') && absent.text.includes('Run memory_list to see every stored key'),
      absent.text.slice(0, 200),
    )
    const handover = await main.call('handover_save', { title: 'First session on this project', summary: 'Registered the server and saved the stack.', done: ['memory_set'] })
    check(
      'handover_save writes one handover and counts it',
      !handover.isError && handover.text.includes('"status":"created"') && handover.text.includes('"counts":{"done":1'),
      handover.text.slice(0, 200),
    )
    const notes = await readdir(join(installDir, '.agent-env', 'memory'))
    check('the data lands in the home the snippet named', notes.includes('first-session-stack.json'), notes.join(', '))
  } finally {
    await main.client.close()
  }

  // 4. AGENT_ENV_TOOL_GROUPS, as context-budget.md describes it.
  say('')
  const narrowed = await openSession({ AGENT_ENV_TOOL_GROUPS: 'memory,handovers,environment' })
  try {
    const { tools } = await narrowed.client.listTools()
    const names = tools.map((entry) => entry.name)
    check(
      'AGENT_ENV_TOOL_GROUPS exposes only the named groups',
      tools.length === 12 && names.includes('memory_set') && !names.includes('fs_read'),
      `${tools.length} tools`,
    )
    const overview = await narrowed.call('env_overview')
    const parsed = JSON.parse(overview.text)
    check(
      'env_overview reports exposed, total, groups and hidden_groups',
      parsed.tools.exposed === 12 && parsed.tools.total === 88 && parsed.tools.groups.includes('memory') && parsed.tools.hidden_groups.includes('files'),
      JSON.stringify(parsed.tools).slice(0, 240),
    )
    let hidden = { isError: false, text: '' }
    try {
      hidden = await narrowed.call('fs_read', { path: 'package.json' })
    } catch (error) {
      hidden = { isError: true, text: error instanceof Error ? error.message : String(error) }
    }
    check('a hidden tool is unknown to the protocol', hidden.isError, hidden.text.slice(0, 200))
  } finally {
    await narrowed.client.close()
  }

  const typo = run('node', [installedEntry], {
    cwd: installDir,
    env: cleanEnv({ AGENT_ENV_TOOL_GROUPS: 'memory,files,typo' }),
    input: '',
    timeout: 20_000,
  })
  check(
    'a misspelled group stops the server and names the real ones',
    typo.status === 1 && /unknown group\(s\) in AGENT_ENV_TOOL_GROUPS: typo/.test(typo.err) && /Known groups: .*memory/.test(typo.err),
    `exit ${typo.status}: ${typo.err.slice(0, 200)}`,
  )

  // `all` is the documented escape hatch, so it has to mean the full registry.
  const everything = await openSession({ AGENT_ENV_TOOL_GROUPS: 'all' })
  try {
    const { tools } = await everything.client.listTools()
    check('AGENT_ENV_TOOL_GROUPS=all exposes the whole registry', tools.length === 88, `${tools.length} tools`)
  } finally {
    await everything.client.close()
  }

  const core = 'memory,skills,files,git,sandbox,processes,traces,handovers,tasks,environment,web,secrets,http,assist'
  const coreSession = await openSession({ AGENT_ENV_TOOL_GROUPS: core })
  try {
    const { tools } = await coreSession.client.listTools()
    const tokens = Math.ceil(JSON.stringify(tools).length / 4)
    check(
      'the coding subset is the 53 tools and ~18 000 tokens the page states',
      tools.length === 53 && Math.abs(tokens - 18_000) <= 18_000 * 0.15,
      `${tools.length} tools, ~${tokens} tokens`,
    )
  } finally {
    await coreSession.client.close()
  }

  // 5. The dashboard the page sends the reader to.
  say('')
  const port = await freePort()
  const uiEnv = cleanEnv()
  const ui = spawn(bin, ['--ui', '--port', String(port)], { cwd: installDir, env: uiEnv, stdio: ['ignore', 'pipe', 'pipe'] })
  const uiOutput = { text: '' }
  ui.stdout.on('data', (chunk) => (uiOutput.text += chunk.toString('utf8')))
  ui.stderr.on('data', (chunk) => (uiOutput.text += chunk.toString('utf8')))
  try {
    const tokenMatch = await waitFor(() => uiOutput.text, /(aenv_[0-9a-f]{8}_[0-9a-f]{32})/)
    const urlMatch = /(http:\/\/127\.0\.0\.1:\d+)/.exec(uiOutput.text)
    check(
      'a first --ui start prints the URL and one admin token',
      /admin\s+created now/.test(uiOutput.text) && Boolean(urlMatch),
      uiOutput.text.trim().slice(0, 200),
    )
    const me = await fetch(`${urlMatch[1]}/api/me`, { headers: { authorization: `Bearer ${tokenMatch[1]}` } })
    const body = await me.json()
    check('the printed token logs in as admin', me.status === 200 && body.role === 'admin', JSON.stringify(body).slice(0, 160))
  } finally {
    ui.kill('SIGTERM')
  }
} catch (error) {
  failures.push(`verifier threw: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
  say(`FAIL verifier threw: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  if (!keep) {
    await rm(packDir, { recursive: true, force: true })
    await rm(installDir, { recursive: true, force: true })
  } else {
    say(`kept: pack=${packDir} install=${installDir}`)
  }
}

say('')
if (failures.length > 0) {
  say(`${failures.length} failed`)
  for (const failure of failures) say(`  ${failure}`)
} else {
  say('all checks passed against the installed tarball')
}
say(`transcript: ${logPath}`)
await writeFile(logPath, `${transcript.join('\n')}\n`, 'utf8')
process.exit(failures.length > 0 ? 1 : 0)
