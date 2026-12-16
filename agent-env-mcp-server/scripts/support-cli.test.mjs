import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

import { unpackTar } from '../dist/lib/tar.js'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const entry = join(packageRoot, 'dist', 'index.js')
const serverVersion = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')).version
const sha = (value) => createHash('sha256').update(value, 'utf8').digest('hex')

const rawToken = 'aenv_deadbeef_0123456789abcdef0123456789abcdef'
const apiKey = 'sk-proj-SUPERSECRETKEY0123456789abcdef'
const cloudflareToken = 'cloudflare-fake-secret-token-1234567890'
const logKey = 'plain-api-key-value-9876543210'
const privateIp = '192.168.1.50'

function runCli(args, env) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [entry, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const stdout = []
    const stderr = []
    child.stdout.on('data', (chunk) => stdout.push(chunk))
    child.stderr.on('data', (chunk) => stderr.push(chunk))
    child.on('error', rejectRun)
    child.on('close', (status) =>
      resolveRun({ status, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr).toString('utf8') }),
    )
  })
}

async function put(file, content) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, content, 'utf8')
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
            prefix: 'aenv_deadbeef',
            tokenHash: sha(rawToken),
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
  await put(join(home, 'tasks.json'), JSON.stringify({ version: 0, tasks: [{ id: 't1', title: 'Old task', status: 'todo' }] }) + '\n')
  await put(join(home, 'skills', `leak-${rawToken}`, 'SKILL.md'), '---\nname: Leak test\ndescription: Secret in folder name\n---\n\nBody.\n')
  const logPath = join(home, 'logs', `secret-${apiKey}.log`)
  const lines = []
  for (let index = 1; index <= 250; index += 1) {
    if (index === 100) lines.push(`openai key: ${apiKey}`)
    else if (index === 101) lines.push(`api_key=${logKey}`)
    else if (index === 102) lines.push(`Bearer ${apiKey}`)
    else if (index === 103) lines.push(`private host ${privateIp} and ${rawToken}`)
    else lines.push(`line ${index} normal log entry`)
  }
  await put(logPath, lines.join('\n') + '\n')
  return home
}

function envFor(home, extra = {}) {
  const env = {
    ...process.env,
    AGENT_ENV_HOME: home,
    AGENT_ENV_MCP_URL: 'http://127.0.0.1:1/mcp',
    AGENT_ENV_UI_PORT: '0',
    AGENT_ENV_CLOUDFLARE_TOKEN: cloudflareToken,
    AGENT_ENV_GITHUB_TOKEN: 'ghp_abcdefghijklmnopqrstuvwxyz123456',
    AGENT_ENV_UI_TOKEN: 'ui-fake-token-value',
    OPENAI_API_KEY: apiKey,
    ...extra,
  }
  delete env.AENV_TOKEN
  delete env.AGENT_ENV_TOKEN
  delete env.AGENT_ENV_LOG_FILE
  return env
}

function parseArchive(buffer) {
  const entries = unpackTar(gunzipSync(buffer))
  const map = new Map(entries.map((item) => [item.name, item.data]))
  return { entries, names: entries.map((item) => item.name), map }
}

function allText(parsed) {
  return parsed.entries.map((item) => item.data.toString('utf8')).join('\n')
}

test('support builds a tar.gz with summary, redacted secrets and every collected section', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-support-'))
  try {
    const home = await makeHome(root)
    const env = envFor(home)
    const result = await runCli(['support'], env)
    assert.equal(result.status, 0, result.stderr)
    assert.ok(result.stdout.length > 2 && result.stdout[0] === 0x1f && result.stdout[1] === 0x8b, 'stdout is a gzip stream')

    const summaryLines = result.stderr.trim().split('\n')
    assert.match(summaryLines[0], /^Support archive entries:$/)
    for (const name of ['README.txt', 'system.json', 'doctor.json', 'state-files.json', 'logs.txt', 'config.json']) {
      assert.ok(summaryLines.some((line) => new RegExp(`^  ${name.replace('.', '\\.')}: \\d+ bytes$`).test(line)), `summary lists ${name} with bytes`)
    }
    assert.match(summaryLines.at(-2), /^Support archive: \d+ bytes \(tar\.gz\)$/)
    assert.equal(summaryLines.at(-1), 'Write to: stdout')

    const parsed = parseArchive(result.stdout)
    assert.deepEqual(parsed.names, ['README.txt', 'system.json', 'doctor.json', 'state-files.json', 'logs.txt', 'config.json'])
    const readme = parsed.map.get('README.txt').toString('utf8')
    assert.match(readme, /agent-env-mcp-server support archive/)
    assert.match(readme, /local secret scan/i)
    assert.match(readme, /sha256:<hex>/)
    assert.match(readme, /no upload, sent no telemetry/i)

    const system = JSON.parse(parsed.map.get('system.json').toString('utf8'))
    assert.equal(system.serverVersion, serverVersion)
    assert.equal(system.node, process.version)
    assert.ok(system.system.platform.length > 0)
    assert.ok(system.system.release.length > 0)
    assert.ok(system.system.arch.length > 0)
    assert.ok(system.tools.count > 0)
    assert.ok(system.tools.groups > 0)
    assert.ok(Array.isArray(system.tools.groupNames) && system.tools.groupNames.length === system.tools.groups)
    assert.ok(Array.isArray(system.profiles) && system.profiles.length === 7)
    assert.equal(system.logs.maxLines, 200)
    assert.ok(system.logs.files.some((file) => file.includes('sha256:')), 'log file names are scanned')
    assert.equal(system.logs.files.some((file) => file.includes(apiKey)), false)

    const doctor = JSON.parse(parsed.map.get('doctor.json').toString('utf8'))
    assert.equal(typeof doctor.ok, 'boolean')
    assert.equal(typeof doctor.exitCode, 'number')
    assert.ok(Array.isArray(doctor.checks) && doctor.checks.length > 0)
    assert.equal(doctor.state.schemaVersion, 1)

    const stateFiles = JSON.parse(parsed.map.get('state-files.json').toString('utf8'))
    assert.equal(stateFiles.schemaVersionSupported, 1)
    assert.ok(stateFiles.fileCount >= 3)
    const tokenFile = stateFiles.files.find((file) => file.file === 'tokens.json')
    assert.equal(tokenFile.schemaVersion, 1)
    assert.ok(tokenFile.sizeBytes > 0)
    const skillFile = stateFiles.files.find((file) => file.file.includes('SKILL.md'))
    assert.ok(skillFile, 'skill state file is listed')
    assert.ok(skillFile.file.startsWith('skills/leak-sha256:'), 'secret in state file name is replaced by a hash')
    assert.equal(skillFile.file.includes(rawToken), false)
    const taskFile = stateFiles.files.find((file) => file.file === 'tasks.json')
    assert.equal(taskFile.action, 'migrate')

    const logs = parsed.map.get('logs.txt').toString('utf8')
    const logLines = logs.trim().split('\n')
    assert.equal(logLines.length, 200, 'only the last 200 log lines are kept')
    assert.equal(logs.includes('line 50 normal log entry'), false)
    assert.ok(logs.includes('line 51 normal log entry'))
    assert.ok(logs.includes('line 250 normal log entry'))
    assert.ok(logs.includes('sha256:'), 'log secrets are replaced by hashes')

    const configJson = parsed.map.get('config.json').toString('utf8')
    const configObj = JSON.parse(configJson)
    assert.ok(configObj.config.cloudflareToken.startsWith('sha256:'))
    assert.ok(configObj.config.githubToken.startsWith('sha256:'))
    assert.ok(configObj.config.uiToken.startsWith('sha256:'))
    assert.ok(configObj.env.AGENT_ENV_CLOUDFLARE_TOKEN.startsWith('sha256:'))
    assert.ok(configObj.env.AGENT_ENV_GITHUB_TOKEN.startsWith('sha256:'))
    assert.ok(configObj.env.OPENAI_API_KEY.startsWith('sha256:'))
    assert.ok(configJson.includes(`sha256:${sha(cloudflareToken)}`))
    assert.ok(configJson.includes(`sha256:${sha(apiKey)}`))

    const text = allText(parsed)
    const rawSecrets = [
      rawToken,
      apiKey,
      cloudflareToken,
      'ghp_abcdefghijklmnopqrstuvwxyz123456',
      'ui-fake-token-value',
      logKey,
      privateIp,
    ]
    for (const secret of rawSecrets) assert.equal(text.includes(secret), false, `raw secret is absent: ${secret}`)
    assert.ok(text.includes(`sha256:${sha(rawToken)}`), 'raw aenv token is shown as its sha256 digest')
    assert.ok(text.includes(`sha256:${sha(privateIp)}`), 'private IP is shown as its sha256 digest')
    assert.ok(text.includes(`sha256:${sha(logKey)}`), 'key=value log secret is shown as its sha256 digest')
    assert.ok(text.includes(`sha256:${sha('ghp_abcdefghijklmnopqrstuvwxyz123456')}`))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('support --out writes the archive, prints the summary unless --yes, and leaves stdout empty', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-support-out-'))
  try {
    const home = await makeHome(root)
    const out = join(root, 'nested', 'support.tar.gz')
    const withSummary = await runCli(['support', '--out', out], envFor(home))
    assert.equal(withSummary.status, 0, withSummary.stderr)
    assert.equal(withSummary.stdout.length, 0)
    assert.match(withSummary.stderr, /Support archive entries:/)
    assert.match(withSummary.stderr, /README\.txt: \d+ bytes/)
    assert.match(withSummary.stderr, new RegExp(`Write to: ${out.replaceAll('\\', '\\\\')}`))
    const file = await readFile(out)
    const parsed = parseArchive(file)
    assert.deepEqual(parsed.names, ['README.txt', 'system.json', 'doctor.json', 'state-files.json', 'logs.txt', 'config.json'])
    assert.equal(allText(parsed).includes(rawToken), false)

    const quietOut = join(root, 'quiet.tar.gz')
    const quiet = await runCli(['support', '--out', quietOut, '--yes'], envFor(home))
    assert.equal(quiet.status, 0, quiet.stderr)
    assert.equal(quiet.stdout.length, 0)
    assert.equal(quiet.stderr.trim(), '', '--yes skips the summary')
    const quietParsed = parseArchive(await readFile(quietOut))
    assert.equal(quietParsed.names.includes('README.txt'), true)

    const quietStdout = await runCli(['support', '--yes'], envFor(home))
    assert.equal(quietStdout.status, 0, quietStdout.stderr)
    assert.equal(quietStdout.stderr.trim(), '', '--yes skips the summary for stdout too')
    assert.equal(parseArchive(quietStdout.stdout).names[0], 'README.txt')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('support works on an empty state directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aenv-support-empty-'))
  try {
    const home = join(root, 'empty-home')
    await mkdir(home, { recursive: true })
    const out = join(root, 'empty-support.tar.gz')
    const result = await runCli(['support', '--out', out, '--yes'], envFor(home, { OPENAI_API_KEY: '' }))
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr.trim(), '')
    assert.equal(result.stdout.length, 0)
    const parsed = parseArchive(await readFile(out))
    assert.deepEqual(parsed.names, ['README.txt', 'system.json', 'doctor.json', 'state-files.json', 'logs.txt', 'config.json'])
    const stateFiles = JSON.parse(parsed.map.get('state-files.json').toString('utf8'))
    assert.deepEqual(stateFiles.files, [])
    assert.equal(stateFiles.fileCount, 0)
    assert.equal(parsed.map.get('logs.txt').toString('utf8'), '')
    const system = JSON.parse(parsed.map.get('system.json').toString('utf8'))
    assert.deepEqual(system.logs.files, [])
    assert.equal(system.logs.lines, 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
