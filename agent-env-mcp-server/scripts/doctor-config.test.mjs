import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')
const repoRoot = resolve(packageRoot, '..')
const entry = join(packageRoot, 'dist', 'index.js')

async function freePort() {
  return await new Promise((resolvePort, reject) => {
    const server = createNetServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolvePort(port))
    })
  })
}

function cleanEnv(home, extra = {}) {
  const env = { ...process.env, AGENT_ENV_HOME: home, AGENT_ENV_WORKSPACE_DIR: home, ...extra }
  for (const key of ['AENV_TOKEN', 'AGENT_ENV_TOKEN', 'AGENT_ENV_READONLY', 'AGENT_ENV_MCP_URL', 'MCP_URL', 'WINDSURF_CONFIG', 'DEVEN_CONFIG', 'COPILOT_HOME', 'CODEX_HOME', 'XDG_CONFIG_HOME']) {
    if (!(key in extra)) delete env[key]
  }
  return env
}

function run(args, env, cwd = process.cwd()) {
  const started = Date.now()
  const result = spawnSync(process.execPath, [entry, ...args], {
    encoding: 'utf8',
    env,
    cwd,
    timeout: 10_000,
  })
  return { ...result, elapsedMs: Date.now() - started }
}

function runAsync(args, env) {
  const started = Date.now()
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [entry, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.once('error', rejectRun)
    child.once('close', (status) => {
      resolveRun({ status, stdout, stderr, elapsedMs: Date.now() - started })
    })
  })
}

function partitionEnv(env) {
  return env
}

function runAsyncIn(cwd, args, env) {
  const started = Date.now()
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [entry, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.once('error', rejectRun)
    child.once('close', (status) => {
      resolveRun({ status, stdout, stderr, elapsedMs: Date.now() - started })
    })
  })
}

// Node startup and module loading vary with runner load. The doctor's own
// timing line keeps the 3 s budget; the process budget only catches hangs.
const PROCESS_BUDGET_MS = 8000
const INTERNAL_BUDGET_MS = 3000

function assertDoctorTiming(parsed, label = 'doctor') {
  const timing = /^ok\s+timing: doctor finished in (\d+) ms$/m.exec(parsed.text)
  assert.ok(timing, `${label} prints its own timing line`)
  const ms = Number(timing[1])
  assert.ok(ms < INTERNAL_BUDGET_MS, `${label} internal time ${ms} ms must stay under ${INTERNAL_BUDGET_MS} ms`)
  return ms
}

function checkLines(stdout) {
  const lines = stdout.trimEnd().split('\n')
  assert.ok(lines.length >= 2, `doctor must print checks and a next action:\n${stdout}`)
  const next = lines[lines.length - 1]
  assert.match(next, /^Next: .+\.$/, `last line must be one next action: ${next}`)
  const checks = lines.slice(0, -1)
  for (const item of checks) {
    assert.match(item, /^(ok|warn|fail)\s{1,}\S.*: .+/, `one check per line: ${item}`)
  }
  return { checks, next, statuses: checks.map((item) => item.slice(0, 4).trim()), text: checks.join('\n') }
}

test('doctor on an empty directory finishes offline within the 3 s doctor budget and exits 0', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-env-doctor-empty-'))
  try {
    const port = await freePort()
    const result = run(['doctor'], cleanEnv(home, { AGENT_ENV_MCP_URL: `http://127.0.0.1:${port}/mcp` }))
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.ok(result.elapsedMs < PROCESS_BUDGET_MS, `doctor process took ${result.elapsedMs} ms (budget ${PROCESS_BUDGET_MS} ms)`)
    const parsed = checkLines(result.stdout)
    assert.equal(parsed.next, 'Next: start the MCP server (or pass its URL as "doctor <url>"), then run doctor again.')
    assert.match(parsed.text, /^ok\s+node: /m)
    assert.match(parsed.text, /^ok\s+home: .* exists and is writable$/m)
    assert.match(parsed.text, /^ok\s+port: /m)
    assert.match(parsed.text, /^warn\s+state files: none yet /m)
    assert.match(parsed.text, /^warn\s+token: AENV_TOKEN not set/m)
    assert.match(parsed.text, /^warn\s+mcp endpoint: .* not reachable /m)
    assert.match(parsed.text, /^warn\s+tools\/list: skipped: \/mcp not reachable/m)
    assertDoctorTiming(parsed)
    assert.ok(!parsed.statuses.includes('fail'), 'empty directory has no fail')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('doctor fails on a corrupted state file and exits 1', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-env-doctor-corrupt-'))
  try {
    const port = await freePort()
    await writeFile(join(home, 'tokens.json'), '{ this is not json', 'utf8')
    const result = run(['doctor'], cleanEnv(home, { AGENT_ENV_MCP_URL: `http://127.0.0.1:${port}/mcp` }))
    assert.equal(result.status, 1, result.stdout + result.stderr)
    assert.ok(result.elapsedMs < PROCESS_BUDGET_MS, `doctor process took ${result.elapsedMs} ms (budget ${PROCESS_BUDGET_MS} ms)`)
    const parsed = checkLines(result.stdout)
    assertDoctorTiming(parsed)
    const failed = parsed.checks.find((item) => item.startsWith('fail'))
    assert.ok(failed, parsed.text)
    assert.match(failed, /^fail\s+state files: 1 invalid: tokens\.json \(invalid JSON\)/)
    assert.match(parsed.next, /^Next: .*tokens\.json|^Next: repair or remove the corrupt state file/)

    await writeFile(join(home, 'tokens.json'), '{"version":1,"tokens":"wrong-shape"}', 'utf8')
    const shaped = run(['doctor'], cleanEnv(home, { AGENT_ENV_MCP_URL: `http://127.0.0.1:${port}/mcp` }))
    assert.equal(shaped.status, 1, shaped.stdout + shaped.stderr)
    assert.ok(shaped.elapsedMs < PROCESS_BUDGET_MS, `shaped doctor process took ${shaped.elapsedMs} ms`)
    assertDoctorTiming(checkLines(shaped.stdout), 'shaped doctor')
    assert.match(shaped.stdout, /^fail\s+state files: 1 invalid: tokens\.json \(expected a "tokens" array\)/m)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('doctor fails on a read-only AGENT_ENV_HOME', async (t) => {
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root can write to a 0555 directory')
    return
  }
  const home = await mkdtemp(join(tmpdir(), 'agent-env-doctor-readonly-'))
  try {
    await chmod(home, 0o555)
    const port = await freePort()
    const result = run(['doctor'], cleanEnv(home, { AGENT_ENV_MCP_URL: `http://127.0.0.1:${port}/mcp` }))
    assert.equal(result.status, 1, result.stdout + result.stderr)
    assert.ok(result.elapsedMs < PROCESS_BUDGET_MS, `doctor process took ${result.elapsedMs} ms (budget ${PROCESS_BUDGET_MS} ms)`)
    const parsed = checkLines(result.stdout)
    assertDoctorTiming(parsed)
    assert.match(parsed.text, /^fail\s+home: .* is not writable: /m)
    assert.match(parsed.next, /^Next: fix the permissions on AGENT_ENV_HOME/)
  } finally {
    await chmod(home, 0o755)
    await rm(home, { recursive: true, force: true })
  }
})

test('doctor against a live local /mcp server checks the token and tools/list with timing', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-env-doctor-live-'))
  const token = `aenv_deadbeef_${'ab'.repeat(16)}`
  const hash = createHash('sha256').update(token).digest('hex')
  let requests = 0
  const server = createHttpServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/mcp') {
      res.writeHead(404).end('not found')
      return
    }
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"unauthorized"}')
      return
    }
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      requests += 1
      const message = JSON.parse(body)
      assert.equal(message.method, 'tools/list')
      assert.equal(req.headers['mcp-protocol-version'], '2026-07-28')
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: message.id ?? 1,
          result: {
            tools: [{ name: 'tool_search' }, { name: 'tool_dispatch' }, { name: 'code_mode_exec' }],
          },
        }),
      )
    })
  })
  try {
    await writeFile(
      join(home, 'tokens.json'),
      JSON.stringify({
        version: 1,
        tokens: [
          {
            id: 'deadbeef',
            label: 'doctor-test',
            role: 'agent',
            scopes: ['mcp:call'],
            prefix: 'aenv_deadbeef',
            hash,
            tokenHash: hash,
            createdAt: new Date().toISOString(),
            expiresAt: null,
            revokedAt: null,
            uses: 0,
            lastUsedAt: null,
          },
        ],
      }),
      'utf8',
    )
    await new Promise((resolveListen, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolveListen)
    })
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const url = `http://127.0.0.1:${port}/mcp`
    const result = await runAsync(['doctor', url], cleanEnv(home, { AENV_TOKEN: token }))
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.ok(result.elapsedMs < PROCESS_BUDGET_MS, `doctor process took ${result.elapsedMs} ms (budget ${PROCESS_BUDGET_MS} ms)`)
    const parsed = checkLines(result.stdout)
    assertDoctorTiming(parsed, 'live doctor')
    assert.match(parsed.text, /^ok\s+token: "doctor-test" active \(role=agent, scopes=mcp:call\)$/m)
    assert.match(parsed.text, new RegExp(`^ok\\s+mcp endpoint: ${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} reachable \\(HTTP 200, \\d+ ms\\)$`, 'm'))
    assert.match(parsed.text, /^ok\s+tools\/list: 3 tools in \d+ ms$/m)
    assert.match(parsed.text, /^ok\s+timing: doctor finished in \d+ ms$/m)
    assert.match(parsed.text, /^ok\s+state files: 1 valid \(tokens\.json\)$/m)
    assert.ok(requests >= 1, 'the local server answered tools/list')
    assert.ok(!parsed.statuses.includes('fail'), 'live server has no fail')
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose))
    await rm(home, { recursive: true, force: true })
  }
})

test('config renders valid output for all twenty hosts with matching name, paths and docs', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-env-config-'))
  const workspace = join(home, 'workspace')
  const hosts = [
    'claude-code',
    'codex',
    'cursor',
    'vscode',
    'windsurf',
    'gemini-cli',
    'copilot-cli',
    'goose',
    'inspector',
    'claude-desktop',
    'zed',
    'continue',
    'hermes',
    'kiro',
    'openclaw',
    'opencode',
    'antigravity',
    'grok-build',
    'postman',
    'microsoft-365-copilot',
  ]
  try {
    const docs = await readFile(join(repoRoot, 'console', 'docs', 'doctor.md'), 'utf8')
    const hostsReadme = await readFile(join(repoRoot, 'console', 'docs', 'hosts', 'README.md'), 'utf8')
    const packageJson = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
    assert.deepEqual(Object.keys(packageJson.bin), ['agent-env-mcp'], 'one bin, so npx agent-env-mcp-server infers it')
    assert.equal(packageJson.bin['agent-env-mcp'], 'dist/index.js')

    for (const host of hosts) {
      const result = run(['config', host], cleanEnv(home, { AGENT_ENV_WORKSPACE_DIR: workspace }))
      assert.equal(result.status, 0, `${host}: ${result.stdout}${result.stderr}`)
      assert.ok(result.elapsedMs < PROCESS_BUDGET_MS, `${host} config process took ${result.elapsedMs} ms (budget ${PROCESS_BUDGET_MS} ms)`)
      const rendered = new RegExp(`^config ${host} rendered in (\\d+) ms$`, 'm').exec(result.stderr)
      assert.ok(rendered, `${host} config prints its render time`)
      assert.ok(Number(rendered[1]) < INTERNAL_BUDGET_MS, `${host} config internal time ${rendered[1]} ms must stay under ${INTERNAL_BUDGET_MS} ms`)
      assert.match(result.stderr, new RegExp(`^config ${host} rendered in \\d+ ms$`, 'm'))
      assert.ok(!result.stdout.includes('agent-env"') && !result.stdout.includes('  agent-env:'), `${host} uses the canonical mcp-aio name`)
      if (host === 'hermes') {
        assert.match(result.stdout, /^# Default profile: gateway\b/m, 'hermes comment explains the default profile')
        assert.match(result.stdout, /^mcp_servers:$/m, 'Hermes uses the mcp_servers block')
        assert.match(result.stdout, /^  mcp-aio:$/m, 'Hermes uses the mcp-aio server name')
        assert.match(result.stdout, /^    url: "https:\/\/your-server\.example\/mcp\?profile=gateway"$/m, 'Hermes points at the gateway endpoint')
        assert.doesNotMatch(result.stdout, /Authorization|AENV_TOKEN/, 'Hermes defaults to OAuth without a token header')
        assert.match(result.stdout, /^    auth: oauth$/m, 'Hermes default writes auth: oauth')
        assert.match(result.stdout, /--profile coding/, 'hermes comment explains how to widen to coding')
        assert.match(result.stdout, /--profile full/, 'hermes comment explains how to widen to full')
      } else if (host === 'kiro') {
        const parsedKiro = JSON.parse(result.stdout)
        assert.ok(parsedKiro.mcpServers && parsedKiro.mcpServers['mcp-aio'], 'Kiro uses mcpServers and mcp-aio')
        assert.deepEqual(parsedKiro.mcpServers['mcp-aio'], { url: 'https://your-server.example/mcp?profile=gateway' }, 'Kiro default OAuth entry is url only')
        assert.match(parsedKiro._comment, /--profile coding/, 'Kiro comment explains how to widen to coding')
        assert.match(parsedKiro._comment, /--profile full/, 'Kiro comment explains how to widen to full')
      } else if (host === 'inspector') {
        assert.match(result.stdout, /@modelcontextprotocol\/inspector --cli --transport http --server-url https:\/\/your-server\.example\/mcp\?profile=gateway --method tools\/list/)
        assert.match(result.stdout, /--profile coding/)
      } else if (host === 'codex') {
        assert.match(result.stdout, /^\[mcp_servers\.mcp-aio\]$/m)
        assert.ok(result.stdout.includes(resolve(entry)), 'codex points at the built entry point')
        assert.match(result.stdout, /--profile", "gateway"/, 'codex defaults to the gateway profile')
        assert.ok(result.stdout.includes(`AGENT_ENV_HOME = ${JSON.stringify(resolve(home))}`))
        assert.ok(result.stdout.includes(`AGENT_ENV_WORKSPACE_DIR = ${JSON.stringify(resolve(workspace))}`))
        assert.match(result.stdout, /--profile coding/)
      } else if (host === 'openclaw' || host === 'opencode') {
        const parsed = JSON.parse(result.stdout)
        const entryOut = parsed.mcp.servers['mcp-aio']
        assert.equal(entryOut.url, 'https://your-server.example/mcp?profile=gateway')
        if (host === 'opencode') assert.equal(entryOut.type, 'remote')
        assert.match(parsed._comment, /--profile coding/)
      } else if (host === 'grok-build') {
        assert.match(result.stdout, /^\[mcp_servers\.mcp-aio\]$/m)
        assert.match(result.stdout, /^command = "node"$/m)
        assert.match(result.stdout, /--profile/, 'grok-build defaults to the gateway profile')
        assert.match(result.stdout, /AGENT_ENV_HOME/)
      } else if (host === 'postman' || host === 'microsoft-365-copilot') {
        assert.match(result.stdout, /^URL: https:\/\/your-server\.example\/mcp\?profile=gateway$/m)
        assert.match(result.stdout, /--profile coding/)
        assert.match(result.stdout, /--profile full/)
      } else if (host === 'goose') {
        assert.match(result.stdout, /^extensions:$/m)
        assert.match(result.stdout, /^  mcp-aio:$/m)
        assert.match(result.stdout, /^    cmd: node$/m)
        assert.ok(result.stdout.includes(JSON.stringify(resolve(entry))))
        assert.match(result.stdout, /--profile/, 'goose defaults to the gateway profile')
        assert.match(result.stdout, /AGENT_ENV_HOME/)
        assert.match(result.stdout, /AGENT_ENV_WORKSPACE_DIR/)
      } else {
        const parsed = JSON.parse(result.stdout)
        let command
        if (host === 'vscode') {
          assert.ok(parsed.servers && parsed.servers['mcp-aio'], 'VS Code uses servers and mcp-aio')
          command = parsed.servers['mcp-aio']
          assert.equal(command.type, 'stdio')
          assert.equal(command.command, 'node')
        } else if (host === 'zed') {
          assert.ok(parsed.context_servers && parsed.context_servers['mcp-aio'], 'Zed uses context_servers and mcp-aio')
          command = parsed.context_servers['mcp-aio'].command
          assert.equal(command.path, 'node')
        } else {
          assert.ok(parsed.mcpServers && parsed.mcpServers['mcp-aio'], `${host} uses mcpServers and mcp-aio`)
          command = parsed.mcpServers['mcp-aio']
          assert.equal(command.command, 'node')
        }
        assert.equal(resolve(command.args[0]), resolve(entry), `${host} points at the built entry point`)
        assert.deepEqual(command.args.slice(1, 3), ['--profile', 'gateway'], `${host} defaults to the gateway profile`)
        assert.match(parsed._comment, /--profile coding/, `${host} comment explains how to widen to coding`)
        assert.match(parsed._comment, /--profile full/, `${host} comment explains how to widen to full`)
        assert.equal(command.env.AGENT_ENV_HOME, resolve(home), `${host} sets AGENT_ENV_HOME`)
        assert.equal(command.env.AGENT_ENV_WORKSPACE_DIR, resolve(workspace), `${host} sets AGENT_ENV_WORKSPACE_DIR`)
      }
      assert.match(docs, new RegExp(`\\b${host}\\b`), `console/docs/doctor.md names ${host}`)
      assert.match(docs, /`mcp-aio`/, 'console/docs/doctor.md names the server mcp-aio')
      assert.match(docs, /AGENT_ENV_HOME/, 'console/docs/doctor.md names AGENT_ENV_HOME')
      assert.match(docs, /AGENT_ENV_WORKSPACE_DIR/, 'console/docs/doctor.md names AGENT_ENV_WORKSPACE_DIR')
      assert.match(docs, /dist\/index\.js/, 'console/docs/doctor.md names dist/index.js')
      assert.match(hostsReadme, new RegExp(`\\b${host}\\b`), `console/docs/hosts/README.md names ${host}`)
      assert.match(docs, /--profile gateway/, 'console/docs/doctor.md names the default gateway profile')
      assert.match(docs, /--profile coding/, 'console/docs/doctor.md explains widening to coding')
      assert.match(docs, /--profile full/, 'console/docs/doctor.md explains widening to full')
    }

    const unknown = run(['config', 'not-a-host'], cleanEnv(home))
    assert.equal(unknown.status, 1)
    assert.match(unknown.stdout, /^Unknown host "not-a-host"\. Available hosts: /)
    for (const host of hosts) assert.ok(unknown.stdout.includes(host), `unknown host lists ${host}`)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('config --oauth prints remote URL + OAuth for all nine setup hosts and token only as a reference', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-env-config-oauth-'))
  try {
    const setupHosts = ['claude-code', 'codex', 'cursor', 'vscode', 'windsurf', 'gemini-cli', 'copilot-cli', 'goose', 'inspector', 'claude-desktop', 'zed', 'continue', 'hermes', 'kiro']
    for (const host of setupHosts) {
      const result = run(['config', host, '--oauth'], cleanEnv(home))
      assert.equal(result.status, 0, `${host}: ${result.stdout}${result.stderr}`)
      assert.ok(result.stdout.includes('https://your-server.example/mcp?profile=gateway'), `${host} has the OAuth URL`)
      assert.ok(!/Authorization|AENV_TOKEN|aenv_/.test(result.stdout), `${host} OAuth snippet has no token header or secret`)
      assert.ok(!/agent-env"/.test(result.stdout), `${host} remote snippet uses mcp-aio`)
    }
    const claudeToken = run(['config', 'claude-code', '--oauth', '--token-env', 'AENV_TOKEN'], cleanEnv(home))
    assert.equal(claudeToken.status, 0)
    const parsed = JSON.parse(claudeToken.stdout)
    assert.equal(parsed.mcpServers['mcp-aio'].headers.Authorization, 'Bearer ${env:AENV_TOKEN}')
    assert.ok(!/aenv_[0-9a-f]/.test(claudeToken.stdout), 'no literal token in the token variant')
    const vscodeToken = run(['config', 'vscode', '--oauth', '--token-env', 'AENV_TOKEN'], cleanEnv(home))
    assert.equal(JSON.parse(vscodeToken.stdout).servers['mcp-aio'].headers.Authorization, 'Bearer ${input:aenv-token}')
    const codexToken = run(['config', 'codex', '--oauth', '--token-env', 'AENV_TOKEN'], cleanEnv(home))
    assert.match(codexToken.stdout, /bearer_token_env_var = "AENV_TOKEN"/)
    assert.match(codexToken.stdout, /url = "https:\/\/your-server\.example\/mcp\?profile=gateway"/)
    const hermesToken = run(['config', 'hermes', '--token-env', 'AENV_TOKEN'], cleanEnv(home))
    assert.match(hermesToken.stdout, /Authorization: "Bearer \$\{AENV_TOKEN\}"/)
    const hermesOauth = run(['config', 'hermes', '--oauth'], cleanEnv(home))
    assert.match(hermesOauth.stdout, /^    auth: oauth$/m)
    assert.ok(!/Authorization|AENV_TOKEN/.test(hermesOauth.stdout), 'Hermes --oauth writes auth: oauth and no header')
    const hermesAuthToken = run(['config', 'hermes', '--oauth', '--auth', 'token'], cleanEnv(home))
    assert.equal(hermesAuthToken.status, 0, hermesAuthToken.stdout + hermesAuthToken.stderr)
    assert.match(hermesAuthToken.stdout, /Authorization: "Bearer \$\{AENV_TOKEN\}"/)
    assert.ok(!/auth: oauth/.test(hermesAuthToken.stdout), 'Hermes --auth token does not write auth: oauth')
    assert.ok(!/aenv_[0-9a-f]/.test(hermesAuthToken.stdout), 'no literal token in the Hermes token snippet')
    const badHermesAuth = run(['config', 'claude-code', '--oauth', '--auth', 'token'], cleanEnv(home))
    assert.equal(badHermesAuth.status, 1)
    assert.match(badHermesAuth.stdout, /hermes/)
    const badProfile = run(['config', 'cursor', '--oauth', '--profile', 'nope'], cleanEnv(home))
    assert.equal(badProfile.status, 1)
    assert.match(badProfile.stdout, /Unknown profile/)

    const copilotDefault = run(['config', 'copilot-cli', '--oauth'], cleanEnv(home))
    assert.equal(copilotDefault.status, 0, copilotDefault.stdout + copilotDefault.stderr)
    const copilotDefaultEntry = JSON.parse(copilotDefault.stdout).mcpServers['mcp-aio']
    assert.deepEqual(copilotDefaultEntry, { type: 'http', url: 'https://your-server.example/mcp?profile=gateway', tools: ['*'] }, 'default Copilot OAuth keeps the old entry without grant fields')
    const copilotClientCredentials = run(['config', 'copilot-cli', '--oauth', '--auth', 'client-credentials', '--oauth-client-id', 'ci-copilot', '--oauth-scopes', 'mcp:call'], cleanEnv(home))
    assert.equal(copilotClientCredentials.status, 0, copilotClientCredentials.stdout + copilotClientCredentials.stderr)
    const copilotCredentialEntry = JSON.parse(copilotClientCredentials.stdout).mcpServers['mcp-aio']
    assert.equal(copilotCredentialEntry.oauthGrantType, 'client_credentials')
    assert.equal(copilotCredentialEntry.oauthPublicClient, false)
    assert.deepEqual(copilotCredentialEntry.oauthScopes, ['mcp:call'])
    assert.equal(copilotCredentialEntry.oauthClientId, 'ci-copilot')
    assert.ok(!/client_secret|aenv_|Authorization/.test(copilotClientCredentials.stdout), 'no secret in the Copilot client_credentials snippet')
    const copilotHeadless = run(['config', 'copilot-cli', '--oauth', '--headless', '--oauth-client-id', 'ci-copilot'], cleanEnv(home))
    assert.equal(copilotHeadless.status, 0, copilotHeadless.stdout + copilotHeadless.stderr)
    const headlessEntry = JSON.parse(copilotHeadless.stdout).mcpServers['mcp-aio']
    assert.equal(headlessEntry.oauthGrantType, 'client_credentials')
    assert.deepEqual(headlessEntry.oauthScopes, ['mcp:call'], '--headless uses the default mcp:call scope')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('setup --auth client-credentials for Copilot writes the grant entry without secrets and keeps other servers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-setup-client-credentials-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  const fresh = join(root, 'fresh')
  try {
    for (const dir of [home, project, fresh, join(project, '.github'), join(fresh, '.github')]) await mkdir(dir, { recursive: true })
    const configPath = join(project, '.github', 'mcp.json')
    const other = { mcpServers: { other: { command: 'echo', args: ['keep-me'] } } }
    await writeFile(configPath, `${JSON.stringify(other, null, 2)}\n`, 'utf8')
    const before = await readFile(configPath, 'utf8')
    const env = cleanEnv(home, { HOME: home, PATH: '/usr/bin:/bin' })
    const baseArgs = ['setup', '--host', 'copilot-cli', '--auth', 'client-credentials', '--oauth-client-id', 'ci-copilot', '--oauth-scopes', 'mcp:call']

    const dry = run([...baseArgs, '--json'], env, project)
    assert.equal(dry.status, 0, dry.stdout + dry.stderr)
    const dryPlan = JSON.parse(dry.stdout)
    assert.equal(dryPlan.mode, 'dry-run')
    assert.equal(dryPlan.method, 'json')
    assert.equal(dryPlan.wrote, false)
    const dryEntry = JSON.parse(dryPlan.snippet).mcpServers['mcp-aio']
    assert.equal(dryEntry.oauthGrantType, 'client_credentials')
    assert.equal(dryEntry.oauthPublicClient, false)
    assert.deepEqual(dryEntry.oauthScopes, ['mcp:call'])
    assert.equal(dryEntry.oauthClientId, 'ci-copilot')
    assert.equal(await readFile(configPath, 'utf8'), before, 'dry-run left the Copilot config unchanged')
    assert.ok(!existsSync(`${configPath}.bak`), 'dry-run created no backup')

    const noClientId = run(['setup', '--host', 'copilot-cli', '--auth', 'client-credentials', '--json'], env, project)
    assert.equal(noClientId.status, 1)
    assert.match(noClientId.stdout, /--oauth-client-id/)

    const secretArg = run([...baseArgs, '--oauth-client-secret', 'super-secret-value', '--json'], env, project)
    assert.equal(secretArg.status, 1)
    assert.ok(!secretArg.stdout.includes('super-secret-value') && !secretArg.stderr.includes('super-secret-value'), 'client secret is never echoed')
    assert.match(secretArg.stdout, /keychain|not supported/)
    const tokenArg = run([...baseArgs, '--token', 'aenv_secret_value', '--json'], env, project)
    assert.equal(tokenArg.status, 1)
    assert.ok(!tokenArg.stdout.includes('aenv_secret_value') && !tokenArg.stderr.includes('aenv_secret_value'), 'token value is never echoed')

    const applied = run([...baseArgs, '--apply', '--json'], env, project)
    assert.equal(applied.status, 0, applied.stdout + applied.stderr)
    const appliedPlan = JSON.parse(applied.stdout)
    assert.equal(appliedPlan.wrote, true)
    assert.equal(appliedPlan.backup, `${configPath}.bak`)
    const merged = JSON.parse(await readFile(configPath, 'utf8'))
    assert.deepEqual(merged.mcpServers.other, other.mcpServers.other, 'other servers are untouched')
    assert.deepEqual(merged.mcpServers['mcp-aio'], {
      type: 'http',
      url: 'https://your-server.example/mcp?profile=gateway',
      tools: ['*'],
      oauthGrantType: 'client_credentials',
      oauthPublicClient: false,
      oauthScopes: ['mcp:call'],
      oauthClientId: 'ci-copilot',
    })
    const written = await readFile(configPath, 'utf8')
    assert.ok(!/super-secret-value|client_secret|aenv_[0-9a-f]|Authorization/.test(written), 'host file has no client secret or token')
    assert.equal((await stat(configPath)).mode & 0o777, 0o600, 'config mode is 0600')
    assert.equal((await stat(`${configPath}.bak`)).mode & 0o777, 0o600, 'backup mode is 0600')
    assert.equal(await readFile(`${configPath}.bak`, 'utf8'), before, 'backup is the previous file')

    const again = run([...baseArgs, '--apply', '--json'], env, project)
    assert.equal(again.status, 0, again.stdout + again.stderr)
    const againPlan = JSON.parse(again.stdout)
    assert.equal(againPlan.action, 'unchanged')
    assert.equal(againPlan.wrote, false)

    const freshDefault = run(['setup', '--host', 'copilot-cli', '--json'], env, fresh)
    assert.equal(freshDefault.status, 0, freshDefault.stdout + freshDefault.stderr)
    const freshEntry = JSON.parse(JSON.parse(freshDefault.stdout).snippet).mcpServers['mcp-aio']
    assert.deepEqual(freshEntry, { type: 'http', url: 'https://your-server.example/mcp?profile=gateway', tools: ['*'] }, 'setup without --auth keeps the default OAuth entry')
    assert.ok(!/oauthGrantType|oauthPublicClient|oauthScopes|oauthClientId/.test(freshDefault.stdout))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('setup --auth client-credentials adds headless login notes for Codex, Claude Code and Gemini CLI without secrets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-setup-headless-notes-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  try {
    await mkdir(home, { recursive: true })
    await mkdir(project, { recursive: true })
    const env = cleanEnv(home, { HOME: home, PATH: '/usr/bin:/bin' })
    const cases = [
      ['codex', /codex mcp login --oauth-client-registration auto\|cimd\|dcr/],
      ['claude-code', /authServerMetadataUrl/],
      ['gemini-cli', /\/mcp auth/],
    ]
    for (const [host, pattern] of cases) {
      const result = run(['setup', '--host', host, '--auth', 'client-credentials', '--oauth-client-id', 'ci-machine', '--oauth-scopes', 'mcp:call', '--json'], env, project)
      assert.equal(result.status, 0, `${host}: ${result.stdout}${result.stderr}`)
      const plan = JSON.parse(result.stdout)
      assert.match(plan.notes.join('\n'), pattern, `${host} prints its login note`)
      assert.match(plan.notes.join('\n'), /keychain|credential store/, `${host} says the secret stays in the host store`)
      assert.ok(!/client_secret|aenv_[0-9a-f]|Authorization/.test(result.stdout), `${host} writes no secret or header`)
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('setup dry-run changes nothing, apply merges without duplicates and keeps other servers and no token', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-setup-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  try {
    for (const dir of [home, project, join(project, '.cursor')]) await mkdir(dir, { recursive: true })
    const configPath = join(project, '.cursor', 'mcp.json')
    const other = { mcpServers: { other: { command: 'echo', args: ['keep-me'] } } }
    await writeFile(configPath, `${JSON.stringify(other, null, 2)}\n`, 'utf8')
    const before = await readFile(configPath, 'utf8')
    const env = cleanEnv(home, { HOME: home, PATH: '/usr/bin:/bin' })

    const dry = run(['setup', '--host', 'cursor', '--json'], env, project)
    assert.equal(dry.status, 0, dry.stdout + dry.stderr)
    const dryPlan = JSON.parse(dry.stdout)
    assert.equal(dryPlan.mode, 'dry-run')
    assert.equal(dryPlan.wrote, false)
    assert.equal(dryPlan.url, 'https://your-server.example/mcp?profile=gateway')
    assert.equal(await readFile(configPath, 'utf8'), before, 'dry-run left the config byte-for-byte unchanged')
    assert.ok(!existsSync(`${configPath}.bak`), 'dry-run created no backup')

    const applied = run(['setup', '--host', 'cursor', '--apply', '--json'], env, project)
    assert.equal(applied.status, 0, applied.stdout + applied.stderr)
    const appliedPlan = JSON.parse(applied.stdout)
    assert.equal(appliedPlan.wrote, true)
    assert.equal(appliedPlan.backup, `${configPath}.bak`)
    const merged = JSON.parse(await readFile(configPath, 'utf8'))
    assert.deepEqual(merged.mcpServers.other, other.mcpServers.other, 'other servers are untouched')
    assert.deepEqual(merged.mcpServers['mcp-aio'], { type: 'http', url: 'https://your-server.example/mcp?profile=gateway' })
    assert.ok(!('agent-env' in merged.mcpServers), 'no legacy alias is added')
    assert.ok(!/aenv_[0-9a-f]|Authorization/.test(await readFile(configPath, 'utf8')), 'generated file has no token or header')
    assert.equal((await stat(configPath)).mode & 0o777, 0o600, 'config mode is 0600')
    assert.equal((await stat(`${configPath}.bak`)).mode & 0o777, 0o600, 'backup mode is 0600')
    assert.equal(await readFile(`${configPath}.bak`, 'utf8'), before, 'backup is the previous file')

    const again = run(['setup', '--host', 'cursor', '--apply', '--json'], env, project)
    assert.equal(again.status, 0, again.stdout + again.stderr)
    const againPlan = JSON.parse(again.stdout)
    assert.equal(againPlan.action, 'unchanged')
    assert.equal(againPlan.wrote, false)
    const names = Object.keys(JSON.parse(await readFile(configPath, 'utf8')).mcpServers)
    assert.deepEqual(names.sort(), ['mcp-aio', 'other'], 'second apply created no duplicate')

    // A legacy agent-env entry is recognized and renamed without a duplicate.
    await writeFile(configPath, JSON.stringify({ mcpServers: { 'agent-env': { url: 'https://old.example/mcp' }, keep: { command: 'x' } } }, null, 2), 'utf8')
    const legacy = run(['setup', '--host', 'cursor', '--apply', '--json'], env, project)
    assert.equal(legacy.status, 0, legacy.stdout + legacy.stderr)
    const legacyMerged = JSON.parse(await readFile(configPath, 'utf8'))
    assert.ok('mcp-aio' in legacyMerged.mcpServers && 'keep' in legacyMerged.mcpServers)
    assert.ok(!('agent-env' in legacyMerged.mcpServers), 'legacy alias was replaced, not duplicated')

    // No host and no config: candidates with --print --json, nothing written.
    const emptyHome = join(root, 'empty-home')
    const emptyProject = join(root, 'empty-project')
    await mkdir(emptyHome, { recursive: true })
    await mkdir(emptyProject, { recursive: true })
    const noHost = run(['setup', '--print', '--json'], cleanEnv(emptyHome, { HOME: emptyHome, PATH: '/usr/bin:/bin' }), emptyProject)
    assert.equal(noHost.status, 0, noHost.stdout + noHost.stderr)
    const noHostPlan = JSON.parse(noHost.stdout)
    assert.equal(noHostPlan.host, null)
    assert.equal(noHostPlan.candidates.length, 20)
    for (const host of ['claude-desktop', 'zed', 'continue', 'hermes', 'kiro', 'openclaw', 'opencode', 'antigravity', 'grok-build', 'postman', 'microsoft-365-copilot']) {
      assert.ok(noHostPlan.candidates.some((item) => item.host === host), `candidate list includes ${host}`)
    }
    assert.ok(noHostPlan.candidates.some((item) => item.host === 'claude-code' && item.command.includes('claude mcp add --transport http')))
    assert.ok(noHostPlan.candidates.some((item) => item.host === 'cursor' && item.snippet.includes('https://your-server.example/mcp?profile=gateway')))
    assert.equal(existsSync(join(emptyProject, '.cursor')), false)

    const noHostApply = run(['setup', '--apply', '--json'], cleanEnv(emptyHome, { HOME: emptyHome, PATH: '/usr/bin:/bin' }), emptyProject)
    assert.equal(noHostApply.status, 1)
    assert.match(noHostApply.stdout, /No host detected|error/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('setup validates URL and token use, detects hosts, uses CLI commands, and isolates Windsurf project settings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-setup-detect-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  const fakeBin = join(root, 'bin')
  try {
    for (const dir of [home, project, join(project, '.cursor'), join(project, '.vscode'), fakeBin]) await mkdir(dir, { recursive: true })
    await writeFile(join(project, '.cursor', 'mcp.json'), '{"mcpServers":{}}\n', 'utf8')
    const env = cleanEnv(home, { HOME: home, PATH: fakeBin })

    const invalid = run(['setup', '--host', 'cursor', '--url', 'http://example.com/mcp', '--json'], env, project)
    assert.equal(invalid.status, 1)
    assert.match(invalid.stdout, /https/)
    const local = run(['setup', '--host', 'cursor', '--url', 'https://localhost/mcp'], env, project)
    assert.equal(local.status, 1)
    const tokenArg = run(['setup', '--host', 'cursor', '--token', 'aenv_secret', '--json'], env, project)
    assert.equal(tokenArg.status, 1)
    assert.ok(!tokenArg.stdout.includes('aenv_secret'), 'token value is not echoed')
    const tokenEnv = run(['setup', '--host', 'cursor', '--apply', '--token-env', 'AENV_TOKEN', '--json'], env, project)
    assert.equal(tokenEnv.status, 0, tokenEnv.stdout + tokenEnv.stderr)
    const withRef = await readFile(join(project, '.cursor', 'mcp.json'), 'utf8')
    assert.match(withRef, /\$\{env:AENV_TOKEN\}/)
    assert.ok(!/aenv_[0-9a-f]/.test(withRef), 'only an environment reference is written')

    // Detection: an explicit .cursor/mcp.json in the project selects cursor.
    const detected = run(['setup', '--print', '--json'], env, project)
    assert.equal(detected.status, 0, detected.stdout + detected.stderr)
    const detectedPlan = JSON.parse(detected.stdout)
    assert.equal(detectedPlan.host, 'cursor')
    assert.equal(detectedPlan.detectedHost, 'cursor')

    // CLI host: command detection and dry-run first, then apply runs only the documented command.
    await writeFile(join(fakeBin, 'claude'), '#!/bin/sh\nprintf "%s\\n" "$*" > "$HOME/claude-called.txt"\n', { mode: 0o755 })
    const cliDry = run(['setup', '--host', 'claude-code', '--json'], env, project)
    assert.equal(cliDry.status, 0, cliDry.stdout + cliDry.stderr)
    const cliPlan = JSON.parse(cliDry.stdout)
    assert.equal(cliPlan.method, 'cli')
    assert.equal(cliPlan.argv[0], 'claude')
    assert.deepEqual(cliPlan.argv.slice(1, 4), ['mcp', 'add', '--transport'])
    assert.ok(cliPlan.command.includes('claude mcp add --transport http mcp-aio'))
    assert.ok(!existsSync(join(home, 'claude-called.txt')), 'dry-run did not execute claude')
    const cliApply = run(['setup', '--host', 'claude-code', '--apply', '--json'], env, project)
    assert.equal(cliApply.status, 0, cliApply.stdout + cliApply.stderr)
    const called = await readFile(join(home, 'claude-called.txt'), 'utf8')
    assert.match(called, /mcp add --transport http mcp-aio https:\/\/your-server\.example\/mcp\?profile=gateway --scope project/)
    assert.ok(!/aenv_[0-9a-f]|Authorization/.test(called), 'CLI command carries no token')

    const windsurfEnv = cleanEnv(home, { HOME: home, APPDATA: join(home, 'AppData') })
    const config = join(project, '.devin', 'mcp_config.json')
    const windsurf = run(['setup', '--host', 'windsurf', '--json'], windsurfEnv, project)
    assert.equal(windsurf.status, 0)
    assert.equal(JSON.parse(windsurf.stdout).path, config)
    assert.ok(!existsSync(config), 'dry-run did not create a project file')
    const windsurfApply = run(['setup', '--host', 'windsurf', '--apply', '--json'], windsurfEnv, project)
    assert.equal(windsurfApply.status, 0, windsurfApply.stdout + windsurfApply.stderr)
    const projectDoc = JSON.parse(await readFile(config, 'utf8'))
    assert.equal(projectDoc.mcpServers['mcp-aio'].serverUrl, 'https://your-server.example/mcp?profile=gateway')
    for (const dir of ['.codeium', '.config/devin', 'AppData/devin']) {
      assert.ok(!existsSync(join(home, dir)), 'project setup left user settings untouched')
    }
    const windsurfPath = join(root, 'windsurf-config.json')
    const windsurfExplicit = run(['setup', '--host', 'windsurf', '--apply', '--config', windsurfPath, '--json'], cleanEnv(home, { HOME: home }), project)
    assert.equal(windsurfExplicit.status, 0, windsurfExplicit.stdout + windsurfExplicit.stderr)
    const windsurfDoc = JSON.parse(await readFile(windsurfPath, 'utf8'))
    assert.equal(windsurfDoc.mcpServers['mcp-aio'].serverUrl, 'https://your-server.example/mcp?profile=gateway')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('setup merges TOML and Goose YAML while keeping comments and other entries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-setup-files-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  try {
    for (const dir of [home, project, join(home, '.codex'), join(home, '.config', 'goose')]) await mkdir(dir, { recursive: true })
    const codexPath = join(home, '.codex', 'config.toml')
    await writeFile(codexPath, '# keep this comment\n[mcp_servers.other]\nurl = "https://other.example/mcp"\n\n[profiles]\nname = "work"\n', 'utf8')
    const env = cleanEnv(home, { HOME: home })
    const codex = run(['setup', '--host', 'codex', '--apply', '--scope', 'user', '--json'], env, project)
    assert.equal(codex.status, 0, codex.stdout + codex.stderr)
    const codexText = await readFile(codexPath, 'utf8')
    assert.match(codexText, /# keep this comment/)
    assert.match(codexText, /\[mcp_servers\.other\]/)
    assert.match(codexText, /\[mcp_servers\.mcp-aio\]\nurl = "https:\/\/your-server\.example\/mcp\?profile=gateway"/)
    assert.match(codexText, /name = "work"/)
    assert.ok(!/bearer_token_env_var|aenv_[0-9a-f]/.test(codexText))
    const codexAgain = run(['setup', '--host', 'codex', '--apply', '--scope', 'user', '--json'], env, project)
    assert.equal(JSON.parse(codexAgain.stdout).action, 'unchanged')
    assert.equal((await readFile(codexPath, 'utf8')).match(/\[mcp_servers\.mcp-aio\]/g)?.length, 1)

    const goosePath = join(home, '.config', 'goose', 'config.yaml')
    await writeFile(goosePath, '# goose comment\nextensions:\n  other:\n    type: stdio\n    cmd: echo\n    enabled: true\nGOOSE_PROVIDER: openai\n', 'utf8')
    const goose = run(['setup', '--host', 'goose', '--apply', '--scope', 'user', '--json'], env, project)
    assert.equal(goose.status, 0, goose.stdout + goose.stderr)
    const gooseText = await readFile(goosePath, 'utf8')
    assert.match(gooseText, /# goose comment/)
    assert.match(gooseText, /  other:\n    type: stdio/)
    assert.match(gooseText, /  mcp-aio:\n    type: streamable_http\n    uri: "https:\/\/your-server\.example\/mcp\?profile=gateway"/)
    assert.match(gooseText, /GOOSE_PROVIDER: openai/)
    const gooseAgain = run(['setup', '--host', 'goose', '--apply', '--scope', 'user', '--json'], env, project)
    assert.equal(JSON.parse(gooseAgain.stdout).action, 'unchanged')
    assert.equal((await readFile(goosePath, 'utf8')).match(/  mcp-aio:/g)?.length, 1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('setup --host kiro plans JSON without writes, merges mcpServers, keeps other servers and writes an env reference only', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-setup-kiro-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  try {
    await mkdir(join(home, '.kiro', 'settings'), { recursive: true })
    await mkdir(join(project, '.kiro', 'settings'), { recursive: true })
    const userPath = join(home, '.kiro', 'settings', 'mcp.json')
    const projectPath = join(project, '.kiro', 'settings', 'mcp.json')
    const original = JSON.stringify({ mcpServers: { other: { command: 'echo', args: ['keep-me'] } }, keepKey: true }, null, 2) + '\n'
    await writeFile(userPath, original, 'utf8')
    const env = cleanEnv(home, { HOME: home, PATH: '/usr/bin:/bin' })

    // Dry-run user scope: plan only, no write, no backup, no token value.
    const dry = run(['setup', '--host', 'kiro', '--scope', 'user', '--json'], env, project)
    assert.equal(dry.status, 0, dry.stdout + dry.stderr)
    const dryPlan = JSON.parse(dry.stdout)
    assert.equal(dryPlan.method, 'json')
    assert.equal(dryPlan.mode, 'dry-run')
    assert.equal(dryPlan.wrote, false)
    assert.equal(dryPlan.path, userPath, 'user scope targets ~/.kiro/settings/mcp.json')
    const drySnippet = JSON.parse(dryPlan.snippet)
    assert.deepEqual(drySnippet.mcpServers['mcp-aio'], { url: 'https://your-server.example/mcp?profile=gateway' }, 'OAuth entry has url only, no type or header')
    assert.deepEqual(drySnippet.mcpServers.other, { command: 'echo', args: ['keep-me'] }, 'other servers are kept in the plan')
    assert.equal(drySnippet.keepKey, true, 'other top-level keys are kept')
    assert.ok(!/\$\{AENV_TOKEN\}|Authorization|aenv_[0-9a-f]{8}/i.test(dryPlan.snippet), 'OAuth plan writes no token reference or secret')
    assert.equal(await readFile(userPath, 'utf8'), original, 'dry-run left the user config unchanged')
    assert.ok(!existsSync(`${userPath}.bak`), 'dry-run created no backup')
    assert.match(dryPlan.notes.join('\n'), /kiro-cli mcp add --name mcp-aio --url https:\/\/your-server\.example\/mcp\?profile=gateway --scope global/, 'notes print the CLI alternative')

    // Token variant writes only the ${AENV_TOKEN} reference.
    const tokenPlan = run(['setup', '--host', 'kiro', '--scope', 'project', '--token-env', 'AENV_TOKEN', '--json'], env, project)
    assert.equal(tokenPlan.status, 0, tokenPlan.stdout + tokenPlan.stderr)
    const tokenParsed = JSON.parse(tokenPlan.stdout)
    assert.equal(tokenParsed.path, projectPath, 'project scope targets .kiro/settings/mcp.json')
    const tokenEntry = JSON.parse(tokenParsed.snippet).mcpServers['mcp-aio']
    assert.deepEqual(tokenEntry, { url: 'https://your-server.example/mcp?profile=gateway', headers: { Authorization: 'Bearer ${AENV_TOKEN}' } })
    assert.ok(!/aenv_[0-9a-f]{8}/i.test(tokenParsed.snippet), 'token variant has no literal token')
    assert.ok(!existsSync(projectPath), 'dry-run did not create the project config')
    assert.match(tokenParsed.notes.join('\n'), /Mcp Approved Env Vars/, 'notes explain Kiro env var approval')

    // --apply merges the user config, keeps other servers and makes a 0600 backup.
    const secret = run(['setup', '--host', 'kiro', '--token', 'aenv_deadbeef_0123456789abcdef', '--json'], env, project)
    assert.equal(secret.status, 1)
    assert.ok(!secret.stdout.includes('aenv_deadbeef_0123456789abcdef'), 'token argument is never echoed')
    const applied = run(['setup', '--host', 'kiro', '--scope', 'user', '--apply', '--json'], env, project)
    assert.equal(applied.status, 0, applied.stdout + applied.stderr)
    const appliedPlan = JSON.parse(applied.stdout)
    assert.equal(appliedPlan.wrote, true)
    assert.equal(appliedPlan.backup, `${userPath}.bak`)
    const merged = JSON.parse(await readFile(userPath, 'utf8'))
    assert.deepEqual(merged.mcpServers['mcp-aio'], { url: 'https://your-server.example/mcp?profile=gateway' })
    assert.deepEqual(merged.mcpServers.other, { command: 'echo', args: ['keep-me'] }, 'other servers are untouched')
    assert.equal(merged.keepKey, true)
    assert.ok(!/aenv_[0-9a-f]{8}_[0-9a-f]{32}/i.test(await readFile(userPath, 'utf8')), 'Kiro config has no token value')
    assert.equal((await stat(userPath)).mode & 0o777, 0o600, 'Kiro config mode is 0600')
    assert.equal((await stat(`${userPath}.bak`)).mode & 0o777, 0o600, 'Kiro backup mode is 0600')
    assert.equal(await readFile(`${userPath}.bak`, 'utf8'), original, 'Kiro backup is the previous file')
    const again = run(['setup', '--host', 'kiro', '--scope', 'user', '--apply', '--json'], env, project)
    assert.equal(JSON.parse(again.stdout).action, 'unchanged', 'second apply is unchanged')

    // --auth client-credentials is accepted for Kiro CLI and explained in notes.
    const cc = run(['setup', '--host', 'kiro', '--auth', 'client-credentials', '--oauth-client-id', 'kiro-client', '--json'], env, project)
    assert.equal(cc.status, 0, cc.stdout + cc.stderr)
    const ccPlan = JSON.parse(cc.stdout)
    assert.deepEqual(JSON.parse(ccPlan.snippet).mcpServers['mcp-aio'], {
      url: 'https://your-server.example/mcp?profile=gateway',
      oauth: { clientId: 'kiro-client' },
    }, 'client-credentials writes only the public client id, never a secret')
    assert.match(ccPlan.notes.join('\n'), /Kiro CLI 3\.10\.1/, 'notes name the Kiro CLI version for client credentials')
    assert.match(ccPlan.notes.join('\n'), /--oauth-mode client-credentials/, 'notes show the CLI client credentials command')
    assert.ok(!/client_secret|clientSecret|aenv_[0-9a-f]{8}/i.test(ccPlan.snippet), 'no client secret in the Kiro snippet')

    // doctor --host kiro reports the entry and the alias resolves.
    const doctorPort = await freePort()
    const doctor = run(['doctor', `http://127.0.0.1:${doctorPort}/mcp`, '--host', 'kiro-cli', '--json'], env, project)
    assert.equal(doctor.status, 0, doctor.stdout + doctor.stderr)
    const doctorReport = JSON.parse(doctor.stdout)
    const hostLine = doctorReport.lines.find((item) => item.label === 'host')
    assert.ok(hostLine, 'doctor reports a host line')
    assert.equal(hostLine.status, 'ok')
    assert.match(hostLine.detail, /kiro: entry "mcp-aio" found in /)
    assert.ok(hostLine.detail.includes(userPath))
    assert.match(hostLine.detail, /profile=gateway/)
    assert.match(hostLine.detail, /OAuth, no authorization header/)

    // Detection from kiro-cli in PATH.
    const bin = join(root, 'bin')
    const empty = join(root, 'empty')
    await mkdir(bin, { recursive: true })
    await mkdir(empty, { recursive: true })
    await writeFile(join(bin, 'kiro-cli'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    const emptyHome = join(root, 'empty-home')
    await mkdir(emptyHome, { recursive: true })
    const detectRun = run(['setup', '--print', '--json'], cleanEnv(emptyHome, { HOME: emptyHome, PATH: `${bin}:/usr/bin:/bin` }), empty)
    assert.equal(detectRun.status, 0, detectRun.stdout + detectRun.stderr)
    const detectPlan = JSON.parse(detectRun.stdout)
    assert.equal(detectPlan.detectedHost, 'kiro', 'kiro-cli in PATH detects Kiro')
    assert.equal(detectPlan.host, 'kiro', 'kiro is the selected host')
    assert.ok(detectPlan.notes.some((note) => note.includes('kiro: command "kiro-cli" found in PATH')), 'detection names kiro-cli in PATH')
    const kiroConfig = run(['config', 'kiro', '--oauth'], env, project)
    assert.equal(kiroConfig.status, 0, kiroConfig.stdout + kiroConfig.stderr)
    assert.deepEqual(JSON.parse(kiroConfig.stdout).mcpServers['mcp-aio'], { url: 'https://your-server.example/mcp?profile=gateway' })
    const kiroConfigToken = run(['config', 'kiro', '--oauth', '--token-env', 'AENV_TOKEN'], env, project)
    assert.equal(kiroConfigToken.status, 0, kiroConfigToken.stdout + kiroConfigToken.stderr)
    assert.deepEqual(JSON.parse(kiroConfigToken.stdout).mcpServers['mcp-aio'], {
      url: 'https://your-server.example/mcp?profile=gateway',
      headers: { Authorization: 'Bearer ${AENV_TOKEN}' },
    }, 'config kiro token variant uses ${AENV_TOKEN} only')
    assert.ok(!/aenv_[0-9a-f]{8}/.test(kiroConfigToken.stdout), 'config kiro has no literal token')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('setup --host hermes merges YAML with auth oauth, keeps other servers and keys and switches to token only on request', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-setup-hermes-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  try {
    await mkdir(join(home, '.hermes'), { recursive: true })
    await mkdir(project, { recursive: true })
    const hermesPath = join(home, '.hermes', 'config.yaml')
    const original = [
      '# keep this comment',
      'model: custom',
      'mcp_servers:',
      '  other:',
      '    url: "https://other.example/mcp"',
      '    headers:',
      '      Authorization: "Bearer ${OTHER_TOKEN}"',
      '    tools:',
      '      include: [tool_search]',
      '  agent-env:',
      '    url: "https://old.example/mcp"',
      '    auth: oauth',
      'lifecycle:',
      '  enabled: true',
      '',
    ].join('\n')
    await writeFile(hermesPath, original, 'utf8')
    const env = cleanEnv(home, { HOME: home, PATH: '/usr/bin:/bin' })

    const dry = run(['setup', '--host', 'hermes', '--json'], env, project)
    assert.equal(dry.status, 0, dry.stdout + dry.stderr)
    const dryPlan = JSON.parse(dry.stdout)
    assert.equal(dryPlan.method, 'yaml')
    assert.equal(dryPlan.path, hermesPath)
    assert.equal(dryPlan.wrote, false)
    assert.match(dryPlan.snippet, /^mcp_servers:$/m)
    assert.match(dryPlan.snippet, /^  mcp-aio:$/m)
    assert.match(dryPlan.snippet, /^    url: "https:\/\/your-server\.example\/mcp\?profile=gateway"$/m)
    assert.match(dryPlan.snippet, /^    auth: oauth$/m, 'Hermes defaults to auth: oauth')
    assert.ok(dryPlan.snippet.includes('other:') && dryPlan.snippet.includes('include: [tool_search]'), 'other Hermes servers and nested keys are kept')
    assert.ok(dryPlan.snippet.includes('lifecycle:') && dryPlan.snippet.includes('# keep this comment') && dryPlan.snippet.includes('model: custom'), 'top-level keys and comments are kept')
    assert.ok(!/agent-env:/.test(dryPlan.snippet), 'legacy agent-env Hermes entry is replaced by mcp-aio')
    assert.ok(!/\$\{AENV_TOKEN\}|aenv_[0-9a-f]{8}/i.test(dryPlan.snippet), 'Hermes OAuth plan writes no AENV_TOKEN reference or secret')
    const hermesEntrySnippet = dryPlan.snippet.slice(dryPlan.snippet.indexOf('  mcp-aio:'))
    assert.ok(!/Authorization|AENV_TOKEN/i.test(hermesEntrySnippet), 'Hermes mcp-aio OAuth entry has no token header')
    const notes = dryPlan.notes.join('\n')
    assert.match(notes, /hermes mcp add mcp-aio --url https:\/\/your-server\.example\/mcp\?profile=gateway --auth oauth/)
    assert.match(notes, /hermes mcp login mcp-aio/)
    assert.match(notes, /OAuth over SSH/)
    assert.match(notes, /URL-mode elicitation/)
    assert.equal(await readFile(hermesPath, 'utf8'), original, 'dry-run left Hermes config unchanged')
    assert.ok(!existsSync(`${hermesPath}.bak`), 'dry-run created no backup')

    const hermesSecret = run(['setup', '--host', 'hermes', '--auth', 'token', '--oauth-client-secret', 'hermes-secret-value', '--json'], env, project)
    assert.equal(hermesSecret.status, 1)
    assert.ok(!hermesSecret.stdout.includes('hermes-secret-value') && !hermesSecret.stderr.includes('hermes-secret-value'), 'Hermes secret is never echoed')
    assert.match(hermesSecret.stdout, /keychain|not supported/)
    const hermesTokenArg = run(['setup', '--host', 'hermes', '--auth', 'token', '--token', 'aenv_deadbeef_0123456789abcdef', '--json'], env, project)
    assert.equal(hermesTokenArg.status, 1)
    assert.ok(!hermesTokenArg.stdout.includes('aenv_deadbeef_0123456789abcdef'), 'Hermes token argument is never echoed')

    const applied = run(['setup', '--host', 'hermes', '--apply', '--json'], env, project)
    assert.equal(applied.status, 0, applied.stdout + applied.stderr)
    const appliedPlan = JSON.parse(applied.stdout)
    assert.equal(appliedPlan.wrote, true)
    assert.equal(appliedPlan.backup, `${hermesPath}.bak`)
    const merged = await readFile(hermesPath, 'utf8')
    assert.match(merged, /^    auth: oauth$/m)
    assert.ok(merged.includes('  other:') && merged.includes('      Authorization: "Bearer ${OTHER_TOKEN}"') && merged.includes('include: [tool_search]'))
    assert.ok(merged.includes('lifecycle:') && merged.includes('  enabled: true') && merged.includes('# keep this comment') && merged.includes('model: custom'))
    assert.equal(merged.match(/^  mcp-aio:$/gm)?.length, 1)
    assert.ok(!/^  agent-env:/m.test(merged))
    assert.ok(!/aenv_[0-9a-f]{8}_[0-9a-f]{32}/i.test(merged), 'Hermes config has no token value')
    assert.equal((await stat(hermesPath)).mode & 0o777, 0o600, 'Hermes config mode is 0600')
    assert.equal((await stat(`${hermesPath}.bak`)).mode & 0o777, 0o600, 'Hermes backup mode is 0600')
    assert.equal(await readFile(`${hermesPath}.bak`, 'utf8'), original, 'Hermes backup is the previous file')
    const again = run(['setup', '--host', 'hermes', '--apply', '--json'], env, project)
    assert.equal(again.status, 0, again.stdout + again.stderr)
    assert.equal(JSON.parse(again.stdout).action, 'unchanged')
    assert.equal(JSON.parse(again.stdout).wrote, false)

    const doctorPort = await freePort()
    const doctor = run(['doctor', `http://127.0.0.1:${doctorPort}/mcp`, '--host', 'hermes', '--json'], env, project)
    assert.equal(doctor.status, 0, doctor.stdout + doctor.stderr)
    const doctorReport = JSON.parse(doctor.stdout)
    const hostLine = doctorReport.lines.find((item) => item.label === 'host')
    assert.equal(hostLine?.status, 'ok')
    assert.match(hostLine.detail, /hermes: entry "mcp-aio" found in /)
    assert.ok(hostLine.detail.includes(hermesPath))
    assert.match(hostLine.detail, /url: https:\/\/your-server\.example\/mcp\?profile=gateway/)
    assert.match(hostLine.detail, /auth: OAuth \(auth: oauth\)/)

    const tokenDry = run(['setup', '--host', 'hermes', '--auth', 'token', '--json'], env, project)
    assert.equal(tokenDry.status, 0, tokenDry.stdout + tokenDry.stderr)
    const tokenPlan = JSON.parse(tokenDry.stdout)
    assert.match(tokenPlan.snippet, /^    headers:$/m)
    assert.match(tokenPlan.snippet, /^      Authorization: "Bearer \$\{AENV_TOKEN\}"$/m)
    assert.ok(!/auth: oauth/.test(tokenPlan.snippet), 'Hermes token variant does not write auth: oauth')
    assert.match(tokenPlan.notes.join('\n'), /AENV_TOKEN/)
    assert.match(tokenPlan.notes.join('\n'), /~\/\.hermes\/\.env/)
    assert.equal(await readFile(hermesPath, 'utf8'), merged, 'token dry-run leaves the OAuth file unchanged')

    const tokenApplied = run(['setup', '--host', 'hermes', '--auth', 'token', '--apply', '--json'], env, project)
    assert.equal(tokenApplied.status, 0, tokenApplied.stdout + tokenApplied.stderr)
    const tokenYaml = await readFile(hermesPath, 'utf8')
    assert.match(tokenYaml, /Authorization: "Bearer \$\{AENV_TOKEN\}"/)
    assert.ok(!/auth: oauth/.test(tokenYaml))
    assert.ok(tokenYaml.includes('  other:') && tokenYaml.includes('lifecycle:') && tokenYaml.includes('# keep this comment'), 'token apply keeps other Hermes config')
    assert.ok(!/aenv_[0-9a-f]{8}_[0-9a-f]{32}/i.test(tokenYaml), 'token apply writes only the environment reference')
    assert.equal((await stat(hermesPath)).mode & 0o777, 0o600)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('setup merges remote OAuth JSON entries for Claude Desktop, Zed and Continue and doctor sees each host', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-setup-json-hosts-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  const url = 'https://your-server.example/mcp?profile=gateway'
  try {
    await mkdir(project, { recursive: true })
    const cases = [
      {
        host: 'claude-desktop',
        path: join(home, '.config', 'Claude', 'claude_desktop_config.json'),
        key: 'mcpServers',
        extra: { theme: 'dark' },
        other: { command: 'echo', args: ['keep-me'] },
        expectedEntry: { type: 'http', url },
      },
      {
        host: 'zed',
        path: join(home, '.config', 'zed', 'settings.json'),
        key: 'context_servers',
        extra: { theme: 'One Dark' },
        other: { url: 'https://other.example/mcp' },
        expectedEntry: { url },
      },
      {
        host: 'continue',
        path: join(home, '.continue', 'config.json'),
        key: 'mcpServers',
        extra: { models: [] },
        other: { url: 'https://other.example/mcp' },
        expectedEntry: { type: 'http', url },
      },
    ]
    const env = cleanEnv(home, { HOME: home, PATH: '/usr/bin:/bin' })
    const closedPort = await freePort()
    for (const entry of cases) {
      await mkdir(dirname(entry.path), { recursive: true })
      const originalObject = { ...entry.extra, [entry.key]: { other: entry.other } }
      const original = `${JSON.stringify(originalObject, null, 2)}\n`
      await writeFile(entry.path, original, 'utf8')

      const dry = run(['setup', '--host', entry.host, '--json'], env, project)
      assert.equal(dry.status, 0, `${entry.host}: ${dry.stdout}${dry.stderr}`)
      const plan = JSON.parse(dry.stdout)
      assert.equal(plan.method, 'json', `${entry.host} uses a JSON merge`)
      assert.equal(plan.path, entry.path)
      assert.equal(plan.wrote, false)
      const planned = JSON.parse(plan.snippet)
      assert.deepEqual(planned[entry.key]['mcp-aio'], entry.expectedEntry, `${entry.host} has the remote OAuth entry`)
      assert.deepEqual(planned[entry.key].other, entry.other, `${entry.host} keeps other servers in the plan`)
      assert.deepEqual(planned[Object.keys(entry.extra)[0]], Object.values(entry.extra)[0], `${entry.host} keeps other top-level keys`)
      assert.ok(!/Authorization|aenv_[0-9a-f]|client_secret/i.test(plan.snippet), `${entry.host} plan has no secret`)
      assert.equal(await readFile(entry.path, 'utf8'), original, `${entry.host} dry-run left the file unchanged`)
      assert.ok(!existsSync(`${entry.path}.bak`), `${entry.host} dry-run created no backup`)

      const applied = run(['setup', '--host', entry.host, '--apply', '--json'], env, project)
      assert.equal(applied.status, 0, `${entry.host}: ${applied.stdout}${applied.stderr}`)
      const appliedPlan = JSON.parse(applied.stdout)
      assert.equal(appliedPlan.wrote, true)
      assert.equal(appliedPlan.backup, `${entry.path}.bak`)
      const mergedText = await readFile(entry.path, 'utf8')
      const merged = JSON.parse(mergedText)
      assert.deepEqual(merged[entry.key]['mcp-aio'], entry.expectedEntry)
      assert.deepEqual(merged[entry.key].other, entry.other, `${entry.host} keeps other servers on disk`)
      assert.deepEqual(merged[Object.keys(entry.extra)[0]], Object.values(entry.extra)[0], `${entry.host} keeps top-level keys on disk`)
      assert.ok(!/Authorization|aenv_[0-9a-f]|client_secret/i.test(mergedText), `${entry.host} file has no secret`)
      assert.equal((await stat(entry.path)).mode & 0o777, 0o600, `${entry.host} config mode is 0600`)
      assert.equal((await stat(`${entry.path}.bak`)).mode & 0o777, 0o600, `${entry.host} backup mode is 0600`)
      assert.equal(await readFile(`${entry.path}.bak`, 'utf8'), original, `${entry.host} backup is the previous file`)
      const again = run(['setup', '--host', entry.host, '--apply', '--json'], env, project)
      assert.equal(again.status, 0, `${entry.host}: ${again.stdout}${again.stderr}`)
      assert.equal(JSON.parse(again.stdout).action, 'unchanged', `${entry.host} apply is idempotent`)

      const doctor = run(['doctor', `http://127.0.0.1:${closedPort}/mcp`, '--host', entry.host, '--json'], env, project)
      assert.equal(doctor.status, 0, `${entry.host}: ${doctor.stdout}${doctor.stderr}`)
      const report = JSON.parse(doctor.stdout)
      const hostLine = report.lines.find((item) => item.label === 'host')
      assert.equal(hostLine?.status, 'ok', `${entry.host} doctor reports the entry`)
      assert.ok(hostLine.detail.includes(entry.path), `${entry.host} doctor names the config path`)
      assert.ok(hostLine.detail.includes(url), `${entry.host} doctor shows the stored URL`)
      assert.ok(!doctor.stdout.includes('keep-me') && !/SUPER_SECRET|aenv_[0-9a-f]{8}_/i.test(doctor.stdout), `${entry.host} doctor prints no secret`)
    }

    const zedToken = run(['setup', '--host', 'zed', '--token-env', 'AENV_TOKEN', '--json'], env, project)
    assert.equal(zedToken.status, 0, zedToken.stdout + zedToken.stderr)
    const zedTokenPlan = JSON.parse(zedToken.stdout)
    const zedTokenEntry = JSON.parse(zedTokenPlan.snippet).context_servers['mcp-aio']
    assert.equal(zedTokenEntry.headers.Authorization, 'Bearer ${AENV_TOKEN}')
    assert.ok(!/aenv_[0-9a-f]{8}_/i.test(zedTokenPlan.snippet), 'token variant writes only a reference')
    const zedSecret = run(['setup', '--host', 'zed', '--token', 'aenv_deadbeef_0123456789abcdef', '--json'], env, project)
    assert.equal(zedSecret.status, 1)
    assert.ok(!zedSecret.stdout.includes('aenv_deadbeef_0123456789abcdef'))
    const missing = run(['doctor', `http://127.0.0.1:${closedPort}/mcp`, '--host', 'hermes', '--json'], cleanEnv(join(root, 'empty-home'), { HOME: join(root, 'empty-home'), PATH: '/usr/bin:/bin' }), project)
    assert.equal(missing.status, 0, missing.stdout + missing.stderr)
    assert.equal(JSON.parse(missing.stdout).lines.find((item) => item.label === 'host')?.status, 'warn', 'missing Hermes entry is a warn, not a fail')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('setup detects Hermes, Claude Desktop, Zed and Continue from their directory, command or config and lists 13 candidates', async () => {
  const cases = [
    { host: 'claude-desktop', dir: ['.config', 'Claude'] },
    { host: 'zed', dir: ['.config', 'zed'] },
    { host: 'continue', dir: ['.continue'] },
    { host: 'hermes', dir: ['.hermes'] },
  ]
  for (const item of cases) {
    const root = await mkdtemp(join(tmpdir(), `agent-env-detect-${item.host}-`))
    const home = join(root, 'home')
    const project = join(root, 'project')
    try {
      await mkdir(join(home, ...item.dir), { recursive: true })
      await mkdir(project, { recursive: true })
      const env = cleanEnv(home, { HOME: home, PATH: '/usr/bin:/bin' })
      const result = run(['setup', '--print', '--json'], env, project)
      assert.equal(result.status, 0, `${item.host}: ${result.stdout}${result.stderr}`)
      const plan = JSON.parse(result.stdout)
      assert.equal(plan.detectedHost, item.host, `${item.host} directory-only detection`)
      assert.equal(plan.host, item.host)
      assert.equal(plan.method, item.host === 'hermes' ? 'yaml' : 'json')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }

  const root = await mkdtemp(join(tmpdir(), 'agent-env-detect-hermes-command-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  const fakeBin = join(root, 'bin')
  try {
    await mkdir(home, { recursive: true })
    await mkdir(project, { recursive: true })
    await mkdir(fakeBin, { recursive: true })
    const noHost = run(['setup', '--print', '--json'], cleanEnv(home, { HOME: home, PATH: '/usr/bin:/bin' }), project)
    assert.equal(noHost.status, 0, noHost.stdout + noHost.stderr)
    const noHostPlan = JSON.parse(noHost.stdout)
    assert.equal(noHostPlan.host, null)
    assert.equal(noHostPlan.candidates.length, 20)
    for (const host of ['claude-desktop', 'zed', 'continue', 'hermes', 'kiro', 'openclaw', 'opencode', 'antigravity', 'grok-build', 'postman', 'microsoft-365-copilot']) {
      assert.ok(noHostPlan.candidates.some((candidate) => candidate.host === host), `candidate list includes ${host}`)
    }
    const hermesCandidate = noHostPlan.candidates.find((candidate) => candidate.host === 'hermes')
    assert.match(hermesCandidate.snippet, /^    auth: oauth$/m)
    assert.ok(!/Authorization|AENV_TOKEN/.test(hermesCandidate.snippet), 'Hermes candidate is OAuth first')
    await writeFile(join(fakeBin, 'hermes'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    const env = cleanEnv(home, { HOME: home, PATH: `/usr/bin:/bin:${fakeBin}` })
    const result = run(['setup', '--print', '--json'], env, project)
    assert.equal(result.status, 0, result.stdout + result.stderr)
    const plan = JSON.parse(result.stdout)
    assert.equal(plan.detectedHost, 'hermes', 'hermes in PATH detects the host')
    assert.match(plan.notes.join('\n'), /command "hermes" found in PATH/)
    assert.equal(plan.method, 'yaml')
    assert.equal(plan.command, null, 'Hermes build is YAML, not the interactive hermes mcp add command')
    assert.match(plan.snippet, /^    auth: oauth$/m)
    assert.ok(!/Authorization|AENV_TOKEN/.test(plan.snippet), 'detected Hermes plan stays OAuth first')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('doctor --host reports the entry and endpoint without leaking header values', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-env-doctor-host-'))
  const server = createHttpServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/mcp') {
      res.writeHead(404).end('not found')
      return
    }
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      const message = JSON.parse(body)
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({ jsonrpc: '2.0', id: message.id ?? 1, result: { tools: [{ name: 'tool_search' }] } }),
      )
    })
  })
  try {
    await new Promise((resolveListen, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolveListen)
    })
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const url = `http://127.0.0.1:${port}/mcp`
    const project = join(home, 'project')
    await mkdir(join(project, '.cursor'), { recursive: true })
    await writeFile(
      join(project, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { 'mcp-aio': { url, headers: { Authorization: 'Bearer SUPER_SECRET_VALUE' } } } }),
      'utf8',
    )
    const env = cleanEnv(home, { HOME: home, AGENT_ENV_WORKSPACE_DIR: project })
    const result = await runAsyncIn(project, ['doctor', '--host', 'cursor', '--json'], env)
    assert.equal(result.status, 0, result.stdout + result.stderr)
    const report = JSON.parse(result.stdout)
    assert.equal(report.ok, true)
    const hostLine = report.lines.find((item) => item.label === 'host')
    assert.ok(hostLine, 'doctor reports a host line')
    assert.equal(hostLine.status, 'ok')
    assert.match(hostLine.detail, /cursor: entry "mcp-aio" found in /)
    assert.ok(hostLine.detail.includes(url), 'host line shows the stored endpoint URL')
    assert.ok(!result.stdout.includes('SUPER_SECRET_VALUE'), 'header value is never printed')
    assert.ok(report.lines.some((item) => item.label === 'mcp endpoint' && item.status === 'ok'), 'endpoint was checked')
    assert.ok(report.lines.some((item) => item.label === 'tools/list' && item.status === 'ok'))

    const absent = await runAsyncIn(project, ['doctor', '--host', 'vscode', '--json'], partitionEnv(env))
    const absentReport = JSON.parse(absent.stdout)
    assert.equal(absent.status, 0, absent.stdout + absent.stderr)
    assert.equal(absentReport.lines.find((item) => item.label === 'host')?.status, 'warn')
    const unknown = await runAsyncIn(project, ['doctor', '--host', 'not-a-host'], env)
    assert.equal(unknown.status, 1)
    assert.match(unknown.stdout, /^fail\s+host: unknown host/m)
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose))
    await rm(home, { recursive: true, force: true })
  }
})

test('R197 doctor --host uses the versioned host matrix for Kiro, Inspector, Claude Code, Codex, Cursor and VS Code', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-env-doctor-matrix-'))
  try {
    const port = await freePort()
    const env = cleanEnv(home, { HOME: home, AGENT_ENV_MCP_URL: `http://127.0.0.1:${port}/mcp` })
    const expectedCheckedAt = {
      'claude-code': '2026-12-21',
      codex: '2026-12-21',
      inspector: '2026-12-21',
      vscode: '2026-12-21',
      windsurf: '2026-12-19',
      openclaw: '2026-12-21',
      opencode: '2026-12-21',
      antigravity: '2026-12-21',
      kiro: '2026-12-18',
      cursor: '2026-12-18',
      'grok-build': '2026-12-18',
      postman: '2026-12-18',
      'microsoft-365-copilot': '2026-12-18',
    }
    const reportFor = (host) => {
      const result = run(['doctor', '--host', host, '--json'], env)
      assert.equal(result.status, 0, `${host}: ${result.stdout}${result.stderr}`)
      const report = JSON.parse(result.stdout)
      assert.equal(report.hostMatrix.host, host)
      assert.equal(report.hostMatrix.checkedAt, expectedCheckedAt[host], `${host} checkedAt`)
      assert.ok(report.hostMatrix.checkedAt >= (report.hostMatrix.coversThrough ?? report.hostMatrix.checkedAt), `${host} row is not older than its coversThrough`)
      assert.ok(report.lines.some((item) => item.label === 'host support' && item.status === 'ok'), `${host} prints the matrix support line`)
      return report
    }

    const kiro = reportFor('kiro')
    assert.deepEqual(kiro.hostMatrix.support, {
      apps: 'partial',
      clientCredentials: 'yes',
      enterpriseAuth: 'yes',
      skills: 'yes',
      tasks: 'yes',
      events: 'no',
    })
    assert.equal(kiro.hostMatrix.defaultProtocolEra, 'auto')
    assert.match(kiro.hostMatrix.minVersion, /Kiro CLI 3\.10\.1/)
    const kiroAdvice = kiro.hostMatrix.recommendations.join('\n')
    assert.match(kiroAdvice, /AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1/)
    assert.match(kiroAdvice, /#12852/)
    assert.match(kiroAdvice, /reconnect/i)
    assert.ok(kiro.lines.some((item) => item.label === 'host advice' && item.detail.includes('AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1')))

    const inspector = reportFor('inspector')
    assert.deepEqual(inspector.hostMatrix.support, {
      apps: 'yes',
      clientCredentials: 'no',
      enterpriseAuth: 'yes',
      skills: 'yes',
      tasks: 'yes',
      events: 'yes',
    })
    assert.equal(inspector.hostMatrix.defaultProtocolEra, 'legacy')
    assert.equal(inspector.hostMatrix.verifiedVersion, '2.20.0')
    assert.match(inspector.hostMatrix.recommendations.join('\n'), /do not support OAuth Client Credentials/)
    assert.match(inspector.hostMatrix.recommendations.join('\n'), /--protocol-era auto/)
    assert.deepEqual(inspector.hostMatrix.knownBugs.map((bug) => bug.id), ['inspector-no-client-credentials', 'inspector-default-legacy-era'])

    const claudeCode = reportFor('claude-code')
    assert.equal(claudeCode.hostMatrix.support.apps, 'no')
    assert.equal(claudeCode.hostMatrix.support.clientCredentials, 'no')
    assert.equal(claudeCode.hostMatrix.support.skills, 'yes')
    assert.equal(claudeCode.hostMatrix.support.tasks, 'yes')
    assert.equal(claudeCode.hostMatrix.support.events, 'partial')
    assert.equal(claudeCode.hostMatrix.verifiedVersion, '2.1.353')

    const codex = reportFor('codex')
    assert.equal(codex.hostMatrix.support.skills, 'no')
    assert.equal(codex.hostMatrix.support.tasks, 'no')
    assert.equal(codex.hostMatrix.support.events, 'no')
    assert.equal(codex.hostMatrix.support.enterpriseAuth, 'partial')
    assert.equal(codex.hostMatrix.verifiedVersion, '0.179.0')

    const cursor = reportFor('cursor')
    assert.equal(cursor.hostMatrix.support.apps, 'yes')
    assert.equal(cursor.hostMatrix.support.clientCredentials, 'no')
    assert.equal(cursor.hostMatrix.support.skills, 'no')
    assert.equal(cursor.hostMatrix.support.tasks, 'no')
    assert.equal(cursor.hostMatrix.support.events, 'no')
    assert.equal(cursor.hostMatrix.verifiedVersion, '3.33.23')

    const vscode = reportFor('vscode')
    assert.equal(vscode.hostMatrix.support.apps, 'yes')
    assert.equal(vscode.hostMatrix.support.skills, 'partial')
    assert.equal(vscode.hostMatrix.support.tasks, 'yes')
    assert.equal(vscode.hostMatrix.support.clientCredentials, 'no')
    assert.equal(vscode.hostMatrix.support.events, 'no')
    assert.equal(vscode.hostMatrix.defaultProtocolEra, 'legacy')
    assert.equal(vscode.hostMatrix.verifiedVersion, '1.151.1')

    const windsurf = reportFor('windsurf')
    assert.equal(windsurf.hostMatrix.name, 'Devin Desktop')
    assert.equal(windsurf.hostMatrix.verifiedVersion, '3.17.16')

    for (const [host, verified, era] of [
      ['openclaw', '2026.12.17', 'legacy'],
      ['opencode', '2.6.4', 'auto'],
      ['antigravity', 'App 2.39.0 / CLI 1.6.1', 'auto'],
      ['grok-build', '2.0.15', 'legacy'],
      ['postman', '12.40.2', 'auto'],
      ['microsoft-365-copilot', '2026-12-09', 'unknown'],
    ]) {
      const report = reportFor(host)
      assert.ok(report.hostMatrix.verifiedVersion.includes(verified), `${host} verified version`)
      assert.equal(report.hostMatrix.defaultProtocolEra, era, `${host} default era`)
    }
    const m365 = reportFor('microsoft-365-copilot')
    assert.equal(m365.hostMatrix.support.apps, 'yes')

    const text = run(['doctor', '--host', 'kiro'], env)
    assert.equal(text.status, 0, text.stdout + text.stderr)
    assert.match(text.stdout, /^ok\s+host support: Kiro \(2026-12-18\)/m)
    assert.match(text.stdout, /^ok\s+host advice: .*AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1/m)

    const plain = run(['doctor', '--json'], env)
    const plainReport = JSON.parse(plain.stdout)
    assert.equal(plainReport.hostMatrix, undefined, 'without --host the report shape is unchanged')
    assert.ok(!plainReport.lines.some((item) => item.label === 'host support'), 'without --host no matrix lines')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
