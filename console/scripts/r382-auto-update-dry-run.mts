/**
 * R382 local dry run for the default 12-hour auto-update.
 *
 * Runs five scenarios against one AutoUpdateManager with no update environment
 * variables (the installed defaults), a loopback server that serves the commit,
 * tarball, signed manifest and signature, real tar extraction, real
 * release-manifest verification, real state writes and symlink swaps, the real
 * /api/health child process, and only the npm build commands and restart call
 * stubbed. Run from console/:
 *   npx tsx scripts/r382-auto-update-dry-run.mts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readdir, readFile, readlink, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { AutoUpdateManager } from '../src/server/auto-update.js'
import { releaseKeyIdFor, type TrustedReleaseKey } from '../src/server/release-manifest.js'

const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(consoleRoot, '..')
const root = await mkdtemp(join(tmpdir(), 'r382-auto-update-'))
const home = join(root, 'home')

const SHA_A = createHash('sha1').update('r382-update-a').digest('hex')
const SHA_B = createHash('sha1').update('r382-bad-signature-b').digest('hex')
const SHA_C = createHash('sha1').update('r382-half-download-c').digest('hex')
const SHA_D = createHash('sha1').update('r382-health-fail-d').digest('hex')
const SHA_E = createHash('sha1').update('r395-tool-call-fail-e').digest('hex')

interface BuildFixture {
  sha: string
  tarPath: string
  manifest: string
  signature: string
}

function serverScript(mode: 'ok' | 'fail' | 'tool-fail'): string {
  return `import { createServer } from 'node:http'
import assert from 'node:assert/strict'
assert.equal(process.env.AGENT_ENV_BIND_HOST, '127.0.0.1')
assert.equal(process.env.AGENT_ENV_HOME, process.env.AGENT_ENV_WORKSPACE_DIR)
assert.equal(process.env.AGENT_ENV_HOME, process.env.HOME)
assert.equal(process.env.AGENT_ENV_MEMORY_DIR, undefined)
assert.equal(process.env.AGENT_ENV_UI_TOKEN, undefined)
const healthOk = ${JSON.stringify(mode !== 'fail')}
const toolOk = ${JSON.stringify(mode !== 'tool-fail')}
const server = createServer((req, res) => {
  if (req.url === '/api/health') {
    if (healthOk) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    } else {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: false }))
    }
    return
  }
  if (String(req.url).startsWith('/mcp')) {
    const auth = String(req.headers.authorization ?? '')
    if (!auth.startsWith('Bearer aenv_')) {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized' } }))
      return
    }
    if (!toolOk) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'task_list failed after switch' } }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      result: {
        content: [{ type: 'text', text: JSON.stringify({ counts: {}, count: 0, returned: 0 }) }],
        structuredContent: { counts: {}, count: 0, returned: 0 },
      },
    }))
    return
  }
  res.writeHead(404)
  res.end()
})
server.listen(Number(process.env.PORT), '127.0.0.1')
process.on('SIGTERM', () => server.close(() => process.exit(0)))
`
}

async function createBuild(
  sha: string,
  privateKeyPem: string,
): Promise<BuildFixture> {
  const parent = join(root, 'sources', sha)
  const src = join(parent, `mcp-aio-${sha}`)
  await mkdir(join(src, 'console'), { recursive: true })
  await writeFile(join(src, 'package.json'), '{"name":"mcp-aio","version":"0.1.73"}\n')
  await writeFile(join(src, 'console', 'package.json'), '{"name":"mcp-aio-console","version":"0.1.73"}\n')
  await writeFile(join(src, 'README.md'), '# R382 dry-run fixture\n')
  const generated = spawnSync(
    process.execPath,
    [
      join(repoRoot, 'agent-env-mcp-server', 'scripts', 'release-manifest.mjs'),
      '--dir', src,
      '--version', '0.1.73',
      '--tag', 'v0.1.73',
      '--commit', sha,
      '--created-at', '2026-12-20T00:00:00Z',
    ],
    {
      cwd: repoRoot,
      env: { ...process.env, RELEASE_SIGNING_KEY_PEM: privateKeyPem },
      encoding: 'utf8',
    },
  )
  assert.equal(generated.status, 0, `release-manifest generator failed: ${generated.stderr}`)
  const manifest = await readFile(join(src, 'release-manifest.json'), 'utf8')
  const signature = await readFile(join(src, 'release-manifest.json.sig'), 'utf8')
  await rm(join(src, 'release-manifest.json'))
  await rm(join(src, 'release-manifest.json.sig'))
  const tarPath = join(root, 'sources', `${sha}.tgz`)
  const tar = spawnSync(
    'tar',
    ['-czf', tarPath, '-C', parent, `mcp-aio-${sha}`],
    { encoding: 'utf8' },
  )
  assert.equal(tar.status, 0, `tar failed: ${tar.stderr}`)
  return { sha, tarPath, manifest, signature }
}

function tamperSignature(signature: string): string {
  const first = signature[0] === 'A' ? 'B' : 'A'
  return `${first}${signature.slice(1)}`
}

const results: Array<Record<string, unknown>> = []
let server: ReturnType<typeof createServer> | null = null
try {
  const keyPair = generateKeyPairSync('ed25519')
  const privateKeyPem = keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const publicKeyPem = keyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const trustedKeys: TrustedReleaseKey[] = [
    { keyId: releaseKeyIdFor(publicKeyPem), publicKeyPem, status: 'active' },
  ]
  const builds = new Map<string, BuildFixture>()
  for (const sha of [SHA_A, SHA_B, SHA_C, SHA_D, SHA_E]) {
    builds.set(sha, await createBuild(sha, privateKeyPem))
  }

  let advertisedSha = SHA_A
  let tamperSha: string | null = null
  let truncateSha: string | null = null
  let serverMode: 'ok' | 'fail' | 'tool-fail' = 'ok'
  let loopbackBase = ''

  server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname === '/commits') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ sha: advertisedSha }))
        return
      }
      const tarMatch = /^\/tar\/([0-9a-f]{40})\.tgz$/.exec(url.pathname)
      if (tarMatch) {
        const bytes = await readFile(builds.get(tarMatch[1]!)!.tarPath)
        if (tarMatch[1] === truncateSha) {
          res.writeHead(200, { 'content-type': 'application/gzip', 'content-length': String(bytes.length) })
          res.write(bytes.subarray(0, Math.max(1, Math.floor(bytes.length / 2))))
          res.socket?.destroy()
          return
        }
        res.writeHead(200, { 'content-type': 'application/gzip', 'content-length': String(bytes.length) })
        res.end(bytes)
        return
      }
      const manifestMatch = /^\/manifest\/([0-9a-f]{40})\/release-manifest\.json(\.sig)?$/.exec(url.pathname)
      if (manifestMatch) {
        const fixture = builds.get(manifestMatch[1]!)
        if (!fixture) {
          res.writeHead(404)
          res.end()
          return
        }
        const body = manifestMatch[2]
          ? (manifestMatch[1] === tamperSha ? tamperSignature(fixture.signature) : fixture.signature)
          : fixture.manifest
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(body)
        return
      }
      res.writeHead(404)
      res.end()
    } catch (error) {
      res.writeHead(500)
      res.end(error instanceof Error ? error.message : 'error')
    }
  })
  await new Promise<void>((resolveListen) => server!.listen(0, '127.0.0.1', resolveListen))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  loopbackBase = `http://127.0.0.1:${address.port}`

  const loopbackFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith(loopbackBase)) return fetch(url, init)
    if (url.startsWith('https://api.github.com/repos/LukaszZAtos/mcp-aio/commits/')) {
      return fetch(`${loopbackBase}/commits`, init)
    }
    const tar = /^https:\/\/codeload\.github\.com\/LukaszZAtos\/mcp-aio\/tar\.gz\/([0-9a-f]{40})$/.exec(url)
    if (tar) return fetch(`${loopbackBase}/tar/${tar[1]}.tgz`, init)
    const manifest = /^https:\/\/raw\.githubusercontent\.com\/LukaszZAtos\/mcp-aio\/([0-9a-f]{40})\/release-manifest\.json(\.sig)?$/.exec(url)
    if (manifest) return fetch(`${loopbackBase}/manifest/${manifest[1]}/release-manifest.json${manifest[2] ?? ''}`, init)
    throw new Error(`unexpected fetch in R382 dry run: ${url}`)
  }) as typeof globalThis.fetch

  const logs: string[] = []
  const restarts: string[] = []
  let buildsRun = 0
  let nowMs = Date.parse('2026-12-20T00:00:00Z')
  const manager = new AutoUpdateManager(home, {
    env: {},
    fetch: loopbackFetch,
    manifest: { trustedKeys },
    now: () => nowMs,
    log: (line) => logs.push(line),
    healthTimeoutMs: 1500,
    runCommand: async (_command, args, cwd) => {
      if (args.includes('build') && cwd.endsWith('console')) {
        buildsRun += 1
        const dist = join(cwd, 'dist-server')
        await mkdir(dist, { recursive: true })
        await writeFile(join(dist, 'server.mjs'), serverScript(serverMode))
      } else if (args.includes('build')) {
        buildsRun += 1
      }
    },
    restart: async ({ sha }) => {
      restarts.push(sha)
    },
  })
  assert.equal(manager.config.enabled, true, 'default must be enabled')
  assert.equal(manager.config.intervalHours, 12, 'default interval must be 12 hours')

  const statePath = join(home, 'auto-update', 'state.json')
  const linkPath = join(home, 'auto-update', 'current')
  const readStateRaw = async (): Promise<string> => readFile(statePath, 'utf8')

  async function run(label: string, setup: () => void): Promise<Record<string, unknown>> {
    nowMs += 12 * 3_600_000
    setup()
    const beforeLogs = logs.length
    const state = await manager.checkOnce()
    const link = await readlink(linkPath)
    const raw = await readStateRaw()
    assert.doesNotThrow(() => JSON.parse(raw), `${label}: state.json must be complete JSON`)
    assert.ok(!/\n\s+at /.test(`${raw}\n${logs.join('\n')}`), `${label}: no stack trace in state/logs`)
    const leftovers = (await readdir(join(home, 'auto-update'))).filter((name) => name.endsWith('.tmp'))
    assert.deepEqual(leftovers, [], `${label}: no temporary state file left behind`)
    const entry = {
      label,
      advertisedSha,
      lastResult: state.lastResult,
      reason: state.reason,
      currentSha: state.currentSha,
      link,
      nextCheckAt: state.nextCheckAt,
      buildsRun,
      restarts: restarts.length,
      log: logs.slice(beforeLogs),
    }
    results.push(entry)
    return entry
  }

  // 1. A newer build is found, verified, built, health-checked, swapped and restarted.
  const first = await run('1 newer build updates', () => {
    advertisedSha = SHA_A
    serverMode = 'ok'
  })
  assert.equal(first.lastResult, 'success')
  assert.equal(first.currentSha, SHA_A)
  assert.equal(first.link, `versions/${SHA_A}`)
  assert.equal(first.restarts, 1)

  // 2. The same build is already current: nothing is downloaded, built or restarted.
  const buildsAfterFirst = buildsRun
  const second = await run('2 nothing new does nothing', () => {
    advertisedSha = SHA_A
  })
  assert.equal(second.lastResult, 'idle')
  assert.equal(second.reason, 'up_to_date')
  assert.equal(second.currentSha, SHA_A)
  assert.equal(second.link, `versions/${SHA_A}`)
  assert.equal(second.buildsRun, buildsAfterFirst, 'up_to_date must not build')
  assert.equal(second.restarts, 1, 'up_to_date must not restart')

  // 3. A newer build with a bad manifest signature is refused and the old build stays current.
  const third = await run('3 bad signature refuses', () => {
    advertisedSha = SHA_B
    tamperSha = SHA_B
  })
  assert.equal(third.lastResult, 'rollback')
  assert.match(String(third.reason), /^manifest failed: MANIFEST_SIGNATURE_INVALID: the Ed25519 signature does not verify; old version kept$/)
  assert.equal(third.currentSha, SHA_A)
  assert.equal(third.link, `versions/${SHA_A}`)
  assert.equal(third.buildsRun, buildsAfterFirst, 'bad signature must not build')
  assert.equal(third.restarts, 1, 'bad signature must not restart')
  assert.ok((third.log as string[]).some((line) => line.includes('MANIFEST_SIGNATURE_INVALID')))

  // 4. A half-downloaded tarball is refused and the old build stays current.
  const fourth = await run('4 half-downloaded file refuses', () => {
    advertisedSha = SHA_C
    tamperSha = null
    truncateSha = SHA_C
  })
  assert.equal(fourth.lastResult, 'rollback')
  assert.match(String(fourth.reason), /^download failed: tarball download was incomplete.*; old version kept$/)
  assert.equal(fourth.currentSha, SHA_A)
  assert.equal(fourth.link, `versions/${SHA_A}`)
  assert.equal(fourth.buildsRun, buildsAfterFirst, 'half download must not build')
  assert.equal(fourth.restarts, 1, 'half download must not restart')

  // 5. A new build that fails /api/health is refused; the old build stays active.
  const fifth = await run('5 failing health check keeps old build', () => {
    advertisedSha = SHA_D
    truncateSha = null
    serverMode = 'fail'
  })
  assert.equal(fifth.lastResult, 'rollback')
  assert.match(String(fifth.reason), /^health failed: .*old version kept$/)
  assert.equal(fifth.currentSha, SHA_A)
  assert.equal(fifth.link, `versions/${SHA_A}`)
  assert.ok(Number(fifth.buildsRun) > buildsAfterFirst, 'health failure happens after the new build runs')
  assert.equal(fifth.restarts, 1, 'failed health check must not restart')

  // 6. R395: a build that answers health but fails a tool call after the switch
  // is rolled back; the previous build is restarted and the failed SHA is not retried.
  const sixth = await run('6 tool call fails after switch rolls back', () => {
    advertisedSha = SHA_E
    truncateSha = null
    serverMode = 'tool-fail'
  })
  assert.equal(sixth.lastResult, 'rollback')
  assert.match(
    String(sixth.reason),
    new RegExp(`^watch failed: tool call task_list failed: task_list failed after switch; rolled back to ${SHA_A}; old version kept$`),
  )
  assert.equal(sixth.currentSha, SHA_A)
  assert.equal(sixth.link, `versions/${SHA_A}`)
  assert.ok(Number(sixth.buildsRun) > Number(fifth.buildsRun), 'post-switch failure happens after the new build runs')
  assert.ok(Number(sixth.restarts) > Number(fifth.restarts), 'previous build is restarted after the rollback')
  assert.ok((sixth.log as string[]).some((line) => line.includes('watch failed: tool call task_list failed')))
  let sixthState = JSON.parse(await readStateRaw()) as Record<string, unknown>
  assert.equal(sixthState.failedSha, SHA_E)
  assert.equal(sixthState.failedAttempts, 3)
  assert.equal(sixthState.pendingSha, null)
  assert.equal(sixthState.previousSha, null)
  const buildsAfterSixth = sixth.buildsRun
  const restartsAfterSixth = sixth.restarts
  nowMs += 12 * 3_600_000
  const retry = await manager.checkOnce()
  assert.equal(retry.lastResult, 'failure')
  assert.equal(retry.reason, 'attempt_limit_reached')
  assert.equal(retry.currentSha, SHA_A)
  assert.equal(retry.failedSha, SHA_E)
  assert.equal(await readlink(linkPath), `versions/${SHA_A}`)
  assert.equal(buildsRun, buildsAfterSixth, 'failed version must not be rebuilt')
  assert.equal(restarts.length, restartsAfterSixth, 'failed version must not be restarted')
  assert.ok(!logs.slice(-1)[0]?.includes('scheduler error'))
  sixth.notRetried = {
    lastResult: retry.lastResult,
    reason: retry.reason,
    currentSha: retry.currentSha,
    failedSha: retry.failedSha,
    failedAttempts: retry.failedAttempts,
    link: await readlink(linkPath),
    buildsRun,
    restarts: restarts.length,
  }

  const finalState = JSON.parse(await readStateRaw()) as Record<string, unknown>
  assert.equal(finalState.pendingSha, null)
  assert.equal(finalState.currentSha, SHA_A)
  assert.equal(finalState.failedSha, SHA_E)
  assert.equal(finalState.failedAttempts, 3)

  process.stdout.write(`${JSON.stringify({ defaults: { enabled: manager.config.enabled, intervalHours: manager.config.intervalHours, branch: manager.config.branch }, results }, null, 2)}\n`)
} finally {
  if (server) {
    server.closeAllConnections?.()
    if (server.listening) await new Promise<void>((resolveClose) => server!.close(() => resolveClose()))
  }
  await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
}
