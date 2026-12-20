#!/usr/bin/env npx tsx
/**
 * The container half of the D4 sandbox, on a real engine.
 *
 * `npm test` drives `sandbox_exec` with a stand-in `docker` CLI: it proves the
 * command we build (one mount, `--network none`, limits, an env file for the
 * secret) but it cannot prove what Docker does with it. This script needs a real
 * daemon and answers the other half, through the product path (the MCP server and
 * its `sandbox_exec` tool): where the container's `HOME` is, which host paths it
 * can see, whether the memory, PID and capability limits hold, whether a secret
 * lives for one run only and stays out of the reply, the ledger and the temp
 * files, and what a closed and an allowlisted network do.
 *
 *   npm run verify:sandbox-container
 *   npm run verify:sandbox-container -- --keep   keep the temporary home
 *
 * Environment: AGENT_ENV_SANDBOX_IMAGE (default node:22-alpine, must be pulled),
 * AGENT_ENV_DOCKER (default docker).
 *
 * Exit codes: 0 every check passed, 1 a check failed, 2 no Docker daemon or no
 * image (nothing ran). See docs/operator-runbook.md, section 17.
 */
import { createServer } from 'node:http'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { hostname, userInfo } from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const keep = process.argv.includes('--keep')
const image = process.env.AGENT_ENV_SANDBOX_IMAGE?.trim() || 'node:22-alpine'
const dockerBin = process.env.AGENT_ENV_DOCKER?.trim() || 'docker'

const home = await mkdtemp(join(tmpdir(), 'mcp-aio-sbx-verify-'))
const userName = userInfo().username
process.env.AGENT_ENV_HOME = home
// Use a private temp root so concurrent sandbox runs cannot contaminate the
// cleanup check. Inspect it before the verifier removes its own home.
process.env.TMPDIR = home

let failures = 0
let checks = 0
function report(name: string, passed: boolean, detail: string): void {
  checks += 1
  if (!passed) failures += 1
  process.stdout.write(`${passed ? 'ok  ' : 'FAIL'} - ${name}${detail ? `: ${detail}` : ''}\n`)
}
function skip(message: string): never {
  process.stdout.write(`SKIP - ${message}\n`)
  process.stdout.write('Exit 2: nothing ran. See docs/operator-runbook.md, section 17.\n')
  process.exit(2)
}

// 0. The engine, before anything else.
try {
  const { stdout } = await run(dockerBin, ['version', '--format', '{{.Server.Version}}'], { timeout: 30_000 })
  process.stdout.write(`engine - docker ${stdout.trim()}, image ${image}\n`)
} catch (error) {
  skip(`no Docker daemon: ${(error as Error).message.split('\n')[0]}`)
}
try {
  const { stdout } = await run(dockerBin, ['image', 'inspect', '--format', '{{.Id}}', image], { timeout: 30_000 })
  process.stdout.write(`image - ${image} ${stdout.trim().slice(0, 19)}\n`)
} catch {
  skip(`image ${image} is not present (docker pull ${image})`)
}

const { config } = await import('../agent-env-mcp-server/src/config.js')
const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
const { Client } = await import('@modelcontextprotocol/client')
const { InMemoryTransport } = await import('@modelcontextprotocol/server')

process.stdout.write(`sandbox - ${config.sandboxDir}\n`)
const cfg = {
  ...config,
  home,
  workspaceDir: process.cwd(),
  // The longest command has a 90s limit. Leave time for Docker setup and
  // teardown inside the MCP request without changing any production budgets.
  toolTimeoutOverrides: { ...config.toolTimeoutOverrides, sandbox_exec: 120_000 },
  sandboxDir: join(home, 'sandbox'),
  secretsFile: join(home, 'secrets.json'),
  sandboxBackend: 'container' as const,
  dockerBin,
  sandboxImage: image,
  sandboxEgressMode: 'closed' as const,
  sandboxEgressHosts: [] as string[],
}

const open = async (overrides: Record<string, unknown> = {}) => {
  const stores = await createUnifiedStores({ ...cfg, ...overrides } as typeof config)
  const { server } = buildMcpServerInstance(stores, {
    sessionId: 'verify-container',
    agent: 'verify-container',
    enforcePolicyGates: false,
    irreversibleGuard: false,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'verify-container', version: '0.1.15' })
  await client.connect(clientTransport)
  const call = async (tool: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name: tool, arguments: args }, { timeout: 135_000 })
    const text = Array.isArray(result.content)
      ? result.content.map((item) => (typeof item === 'object' && item && 'text' in item ? String(item.text) : '')).join('\n')
      : ''
    let json: Record<string, any> = {}
    try {
      json = JSON.parse(text) as Record<string, any>
    } catch {
      json = {}
    }
    return { isError: Boolean(result.isError), text, json, stores }
  }
  return {
    call,
    stores,
    close: async () => {
      await client.close().catch(() => undefined)
      await server.close().catch(() => undefined)
    },
  }
}

// 1. Where the run lives, and what of the host it cannot see.
{
  const srv = await open()
  const marker = `host-marker-${randomBytes(4).toString('hex')}`
  await writeFile(join(home, marker), 'host only\n', 'utf8')
  try {
    const inside = await srv.call('sandbox_exec', {
      command: [
        'echo "HOME=$HOME"',
        'echo "PWD=$(pwd)"',
        'echo "UID=$(id -u)"',
        'echo "HOST=$(cat /etc/hostname)"',
        `echo "HOSTUSER=$(ls /home 2>/dev/null | grep -c '^${userName}$')"`,
        'cat /root 2>/dev/null && echo "ROOT_READ=yes" || echo "ROOT_READ=no"',
        `echo "MARKERS=$(find / -maxdepth 3 -name '${marker}' 2>/dev/null | wc -l)"`,
      ].join('; '),
      timeoutMs: 60_000,
    })
    const out = String(inside.json.stdout ?? '')
    report('container runs', inside.isError === false && inside.json.backend === 'container', inside.json.errorCode ?? 'ok')
    report('HOME is /work', /HOME=\/work\b/.test(out), out.split('\n').find((line) => line.startsWith('HOME=')) ?? '')
    report('cwd is inside the mount', /^PWD=\/work$/m.test(out), out.split('\n').find((line) => line.startsWith('PWD=')) ?? '')
    const uid = Number((out.match(/UID=(\d+)/) ?? [])[1] ?? -1)
    const callerUid = typeof process.getuid === 'function' ? process.getuid() : 0
    report(
      'not root, and the one mount is writable',
      uid !== 0 && uid !== -1 && (callerUid === 0 ? uid === 65534 : uid === callerUid),
      `uid=${uid} (caller ${callerUid})`,
    )
    report(
      'container hostname is not the host',
      new RegExp(`HOST=(?!${hostname()}$).+`).test(out) && !out.includes(`HOST=${hostname()}`),
      out.split('\n').find((line) => line.startsWith('HOST=')) ?? '',
    )
    report(
      'the host user directory is invisible',
      /HOSTUSER=0\b/.test(out),
      out.split('\n').find((line) => line.startsWith('HOSTUSER=')) ?? '',
    )
    report('/root is not readable', /ROOT_READ=no\b/.test(out), '')
    report('host marker file is invisible', /MARKERS=\s*0\b/.test(out), out.split('\n').find((line) => line.startsWith('MARKERS=')) ?? '')
  } finally {
    await rm(join(home, marker), { force: true })
    await srv.close()
  }
}

// 2. The rest of the container: read-only root, no capabilities, no escalation.
{
  const srv = await open()
  try {
    const inside = await srv.call('sandbox_exec', {
      command: [
        'touch /etc/probe 2>/dev/null && echo "ETC_WRITE=yes" || echo "ETC_WRITE=no"',
        'mkdir /newdir 2>/dev/null && echo "ROOT_WRITE=yes" || echo "ROOT_WRITE=no"',
        'echo "CAPEFF=$(sed -n \'s/^CapEff:[[:space:]]*//p\' /proc/self/status)"',
        'echo "NONEWPRIVS=$(sed -n \'s/^NoNewPrivs:[[:space:]]*//p\' /proc/self/status)"',
      ].join('; '),
      timeoutMs: 60_000,
    })
    const out = String(inside.json.stdout ?? '')
    report('root filesystem is read-only', /ETC_WRITE=no/.test(out) && /ROOT_WRITE=no/.test(out), out.trim())
    const capEff = (out.match(/CAPEFF=(\w+)/) ?? [])[1] ?? ''
    const noNewPrivs = (out.match(/NONEWPRIVS=(\d+)/) ?? [])[1] ?? ''
    report('no effective capabilities', /^0+$/.test(capEff), `CapEff=${capEff || 'none'}`)
    report('no new privileges', noNewPrivs === '1', `NoNewPrivs=${noNewPrivs || 'none'}`)
  } finally {
    await srv.close()
  }
}

// 3. Limits that stop the run instead of watching it.
{
  const srv = await open()
  try {
    const memory = await srv.call('sandbox_exec', {
      command: 'node -e "const a=[];while(true)a.push(Buffer.alloc(8*1024*1024,1))"',
      maxMemoryMb: 96,
      timeoutMs: 60_000,
    })
    report(
      'memory limit stops the run',
      memory.isError === true && memory.json.limitHit === 'memory',
      `${memory.json.errorCode ?? 'none'} limit=${memory.json.limitHit ?? 'none'} exit=${memory.json.exitCode ?? 'none'}`,
    )

    const caps = await srv.call('sandbox_exec', {
      command: [
        'cat /sys/fs/cgroup/memory.max 2>/dev/null || cat /sys/fs/cgroup/memory/memory.limit_in_bytes 2>/dev/null',
        'cat /sys/fs/cgroup/pids.max 2>/dev/null || cat /sys/fs/cgroup/pids/pids.max 2>/dev/null',
      ].join('; '),
      maxMemoryMb: 96,
      timeoutMs: 60_000,
    })
    const capLines = String(caps.json.stdout ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    report(
      'the engine applies the memory cap',
      capLines.includes(String(96 * 1024 * 1024)),
      `cgroup memory=${capLines[0] ?? 'none'} (want ${96 * 1024 * 1024})`,
    )
    report('the engine applies the PID cap', capLines.includes('256'), `cgroup pids=${capLines[1] ?? 'none'} (want 256)`)

    const pids = await srv.call('sandbox_exec', {
      command:
        'i=0; while [ $i -lt 400 ]; do sleep 30 & i=$((i+1)); done 2>/dev/null; sleep 1; echo "PROCS=$(ls /proc | grep -c \'^[0-9]\')"',
      maxMemoryMb: 512,
      timeoutMs: 90_000,
    })
    const pidsOut = String(pids.json.stdout ?? '')
    const procs = Number((pidsOut.match(/PROCS=(\d+)/) ?? [0, '0'])[1])
    report(
      'PID limit stops the run',
      pids.isError === true || (procs > 1 && procs < 300),
      `processes=${procs} (cap 256) exit=${pids.json.exitCode ?? 'none'} stdout=${String(pids.json.stdout ?? '').trim().slice(0, 80)} stderr=${String(pids.json.stderr ?? '').trim().slice(0, 120)}`,
    )

    const readOnlyMount = await srv.call('sandbox_exec', {
      command: 'mount -t tmpfs none /mnt 2>/dev/null && echo "MOUNT=yes" || echo "MOUNT=no"',
      timeoutMs: 60_000,
    })
    report('cannot mount inside', /MOUNT=no/.test(String(readOnlyMount.json.stdout ?? '')), '')
  } finally {
    await srv.close()
  }
}

// 4. A secret lives for one run.
{
  const srv = await open()
  const secret = `verify-secret-${randomBytes(6).toString('hex')}`
  try {
    await srv.stores.secrets.set({ name: 'TASK_TOKEN', value: secret, overwrite: true, agent: 'verify-container' })

    const withSecret = await srv.call('sandbox_exec', {
      command: 'printf %s "$TASK_TOKEN" > token.txt; echo "TASK_SET=${TASK_TOKEN:+yes} LEN=${#TASK_TOKEN}"',
      secrets: ['TASK_TOKEN'],
      timeoutMs: 60_000,
    })
    const listed = await run('sh', ['-c', `find ${home} -name token.txt 2>/dev/null | head -3`]).catch(() => ({ stdout: '' }))
    const found = listed.stdout.trim().split('\n').filter(Boolean)[0]
    const file = found ? await readFile(found, 'utf8').catch(() => '') : ''
    report(
      'secret reaches the run',
      file === secret,
      `file=${file.length}B env=${String(withSecret.json.secrets ? JSON.stringify(withSecret.json.secrets) : 'none')} stdout=${String(withSecret.json.stdout ?? '').trim().slice(0, 100)} ${withSecret.json.errorCode ?? 'ok'}`,
    )
    report('secret is not in the reply', !withSecret.text.includes(secret) && !String(withSecret.json.stderr ?? '').includes(secret), '')
    const leftovers = (await readdir(home)).filter(name => name.startsWith('mcp-aio-sbx-env-'))
    report('no env file is left behind', leftovers.length === 0, `leftovers=${leftovers.length}`)

    const withoutSecret = await srv.call('sandbox_exec', {
      command: 'node -e "process.stdout.write(process.env.TASK_TOKEN||\'absent\')"',
      timeoutMs: 60_000,
    })
    report('the next run does not see it', String(withoutSecret.json.stdout ?? '') === 'absent', String(withoutSecret.json.stdout ?? ''))

    const ledger = await readFile(join(home, 'outcomes', 'outcomes.jsonl'), 'utf8').catch(() => '')
    report('the ledger has names, not values', ledger.includes('TASK_TOKEN') && !ledger.includes(secret), '')
  } finally {
    await srv.close()
  }
}

// 5. Network: closed, then only what the allowlist names.
{
  const srv = await open()
  try {
    const closed = await srv.call('sandbox_exec', {
      command:
        'node -e "fetch(\'http://example.com\',{signal:AbortSignal.timeout(4000)}).then(()=>{console.log(\'REACHED\');process.exit(0)}).catch((e)=>{console.error(\'no network: could not connect\',e.message);process.exit(9)})"',
      timeoutMs: 60_000,
    })
    report(
      'closed network reaches nothing',
      !String(closed.json.stdout ?? '').includes('REACHED'),
      `${closed.json.errorCode ?? 'none'} exit=${closed.json.exitCode ?? 'none'} stderr=${String(closed.json.stderr ?? '').trim().slice(0, 160)}`,
    )
  } finally {
    await srv.close()
  }

  const server = createServer((req, res) => {
    if (req.headers['proxy-authorization']) {
      res.writeHead(400).end()
      return
    }
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('allowlisted-ok')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const allowlisted = await open({ sandboxEgressMode: 'allowlist', sandboxEgressHosts: ['127.0.0.1'] })
  try {
    const open1 = await allowlisted.call('sandbox_exec', {
      command: `no_proxy= NO_PROXY= wget -q -T 8 -O - http://127.0.0.1:${port}/`,
      timeoutMs: 60_000,
    })
    report(
      'allowlisted host is reachable',
      String(open1.json.stdout ?? '').includes('allowlisted-ok'),
      `${open1.json.errorCode ?? 'none'} ${String(open1.json.stderr ?? '').trim().slice(0, 100)}`,
    )
    const denied = await allowlisted.call('sandbox_exec', {
      command: 'wget -q -T 8 -O - http://blocked.example/ || true',
      timeoutMs: 60_000,
    })
    report(
      'host outside the allowlist is denied',
      denied.isError === true && denied.json.errorCode === 'SANDBOX_EGRESS_DENIED',
      `${denied.json.errorCode ?? 'none'} denied=${JSON.stringify(denied.json.egress?.deniedHosts ?? [])}`,
    )
  } finally {
    await allowlisted.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

if (!keep) {
  try {
    await rm(home, { recursive: true, force: true })
  } catch (error) {
    process.stdout.write(`note - the temporary home could not be removed: ${(error as Error).message}\n`)
    const tree = await run('sh', ['-c', `find ${home} -maxdepth 3 -printf '%M %u %p\\n' 2>/dev/null | head -30`]).catch(() => ({
      stdout: '',
    }))
    process.stdout.write(tree.stdout)
  }
} else {
  process.stdout.write(`home - ${home}\n`)
}

process.stdout.write(`\n${checks - failures}/${checks} container checks passed against a real engine.\n`)
process.stdout.write(
  failures === 0
    ? 'The container backend isolates the run: /work only, no host paths, enforced limits, one-run secrets, closed and allowlisted network.\n'
    : `${failures} check(s) failed.\n`,
)
process.exit(failures === 0 ? 0 : 1)
