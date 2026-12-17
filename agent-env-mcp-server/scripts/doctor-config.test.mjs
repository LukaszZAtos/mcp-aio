import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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
  for (const key of ['AENV_TOKEN', 'AGENT_ENV_TOKEN', 'AGENT_ENV_READONLY', 'AGENT_ENV_MCP_URL', 'MCP_URL']) {
    if (!(key in extra)) delete env[key]
  }
  return env
}

function run(args, env) {
  const started = Date.now()
  const result = spawnSync(process.execPath, [entry, ...args], {
    encoding: 'utf8',
    env,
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

test('doctor on an empty directory finishes offline under 3 s and exits 0', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-env-doctor-empty-'))
  try {
    const port = await freePort()
    const result = run(['doctor'], cleanEnv(home, { AGENT_ENV_MCP_URL: `http://127.0.0.1:${port}/mcp` }))
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.ok(result.elapsedMs < 3000, `doctor took ${result.elapsedMs} ms`)
    const parsed = checkLines(result.stdout)
    assert.equal(parsed.next, 'Next: start the MCP server (or pass its URL as "doctor <url>"), then run doctor again.')
    assert.match(parsed.text, /^ok\s+node: /m)
    assert.match(parsed.text, /^ok\s+home: .* exists and is writable$/m)
    assert.match(parsed.text, /^ok\s+port: /m)
    assert.match(parsed.text, /^warn\s+state files: none yet /m)
    assert.match(parsed.text, /^warn\s+token: AENV_TOKEN not set/m)
    assert.match(parsed.text, /^warn\s+mcp endpoint: .* not reachable /m)
    assert.match(parsed.text, /^warn\s+tools\/list: skipped: \/mcp not reachable/m)
    const timing = /^ok\s+timing: doctor finished in (\d+) ms$/m.exec(parsed.text)
    assert.ok(timing, 'doctor prints its own timing line')
    assert.ok(Number(timing[1]) < 3000, `internal doctor time ${timing[1]} ms`)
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
    assert.ok(result.elapsedMs < 3000, `doctor took ${result.elapsedMs} ms`)
    const parsed = checkLines(result.stdout)
    const failed = parsed.checks.find((item) => item.startsWith('fail'))
    assert.ok(failed, parsed.text)
    assert.match(failed, /^fail\s+state files: 1 invalid: tokens\.json \(invalid JSON\)/)
    assert.match(parsed.next, /^Next: .*tokens\.json|^Next: repair or remove the corrupt state file/)

    await writeFile(join(home, 'tokens.json'), '{"version":1,"tokens":"wrong-shape"}', 'utf8')
    const shaped = run(['doctor'], cleanEnv(home, { AGENT_ENV_MCP_URL: `http://127.0.0.1:${port}/mcp` }))
    assert.equal(shaped.status, 1, shaped.stdout + shaped.stderr)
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
    assert.ok(result.elapsedMs < 3000, `doctor took ${result.elapsedMs} ms`)
    const parsed = checkLines(result.stdout)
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
    assert.ok(result.elapsedMs < 3000, `doctor took ${result.elapsedMs} ms`)
    const parsed = checkLines(result.stdout)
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

test('config renders valid output for all eight hosts with matching name, paths and docs', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agent-env-config-'))
  const workspace = join(home, 'workspace')
  const hosts = ['claude-desktop', 'claude-code', 'cursor', 'vscode', 'zed', 'continue', 'gemini-cli', 'hermes']
  try {
    const docs = await readFile(join(repoRoot, 'console', 'docs', 'doctor.md'), 'utf8')
    const hostsReadme = await readFile(join(repoRoot, 'console', 'docs', 'hosts', 'README.md'), 'utf8')
    const packageJson = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
    assert.deepEqual(Object.keys(packageJson.bin), ['agent-env-mcp'], 'one bin, so npx agent-env-mcp-server infers it')
    assert.equal(packageJson.bin['agent-env-mcp'], 'dist/index.js')

    for (const host of hosts) {
      const result = run(['config', host], cleanEnv(home, { AGENT_ENV_WORKSPACE_DIR: workspace }))
      assert.equal(result.status, 0, `${host}: ${result.stdout}${result.stderr}`)
      assert.ok(result.elapsedMs < 3000, `${host} config took ${result.elapsedMs} ms`)
      assert.match(result.stderr, new RegExp(`^config ${host} rendered in \\d+ ms$`, 'm'))
      if (host === 'hermes') {
        assert.match(result.stdout, /^# Default profile: gateway /m, 'hermes comment explains the default profile')
        assert.match(result.stdout, /^mcp_servers:$/m, 'Hermes uses the mcp_servers block')
        assert.match(result.stdout, /^  agent-env:$/m, 'Hermes uses the agent-env server name')
        assert.match(result.stdout, /^    url: "https:\/\/mcp\.zielu\.uk\/mcp\?profile=gateway"$/m, 'Hermes points at the gateway endpoint')
        assert.match(result.stdout, /^      Authorization: "Bearer \$\{AENV_TOKEN\}"$/m, 'Hermes reads the token from AENV_TOKEN')
        assert.match(result.stdout, /--profile coding/, 'hermes comment explains how to widen to coding')
        assert.match(result.stdout, /--profile full/, 'hermes comment explains how to widen to full')
      } else {
        const parsed = JSON.parse(result.stdout)
        let command
        if (host === 'vscode') {
          assert.ok(parsed.servers && parsed.servers['agent-env'], 'VS Code uses servers and agent-env')
          command = parsed.servers['agent-env']
          assert.equal(command.type, 'stdio')
          assert.equal(command.command, 'node')
        } else if (host === 'zed') {
          assert.ok(parsed.context_servers && parsed.context_servers['agent-env'], 'Zed uses context_servers and agent-env')
          command = parsed.context_servers['agent-env'].command
          assert.equal(command.path, 'node')
        } else {
          assert.ok(parsed.mcpServers && parsed.mcpServers['agent-env'], `${host} uses mcpServers and agent-env`)
          command = parsed.mcpServers['agent-env']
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
      assert.match(docs, /`agent-env`/, 'console/docs/doctor.md names the server agent-env')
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
