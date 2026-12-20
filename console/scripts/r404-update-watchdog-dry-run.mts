/**
 * R404 local dry run for the update watchdog.
 *
 * Three scripted runs, no real network and no 12-hour wait:
 *   1. a fake serving build dies after start: the watchdog restarts it and
 *      the restarted build answers health and task_list;
 *   2. a build that never comes back: after the retry limit the watchdog
 *      rolls current back to the previous good build with the reason recorded;
 *   3. a held update lock: `update --watch` exits clean without starting a
 *      second build.
 *
 * Run from console/:
 *   npx tsx scripts/r404-update-watchdog-dry-run.mts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer as createNetServer } from 'node:net'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runUpdateCommand } from '../agent-env-mcp-server/src/update-cli.js'
import {
  AUTO_UPDATE_WATCHDOG_BACKOFF_MS,
  AUTO_UPDATE_WATCHDOG_INTERVAL_MS,
  AUTO_UPDATE_WATCHDOG_MAX_RESTARTS,
  AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS,
  AutoUpdateManager,
} from '../src/server/auto-update.js'

const root = await mkdtemp(join(tmpdir(), 'r404-update-watchdog-'))
const home = join(root, 'home')
const dir = join(home, 'auto-update')
const SHA_A = createHash('sha1').update('r404-dies-after-start-a').digest('hex')
const SHA_B = createHash('sha1').update('r404-never-comes-back-b').digest('hex')

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function freePort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = createNetServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => (port ? resolve(port) : reject(new Error('no free port'))))
    })
  })
}

function fakeBuildScript(mode: 'dies-once' | 'never-comes-back'): string {
  return `import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const marker = join(here, 'starts.txt')
let starts = 0
try { starts = Number(readFileSync(marker, 'utf8')) || 0 } catch {}
writeFileSync(marker, String(starts + 1))
const mode = ${JSON.stringify(mode)}
if (mode === 'never-comes-back') {
  setTimeout(() => process.exit(1), 20)
} else {
  const firstStart = starts === 0
  const server = createServer((req, res) => {
    if (req.url === '/api/health') {
      res.writeHead(firstStart ? 503 : 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: !firstStart }))
      return
    }
    if (String(req.url).startsWith('/mcp')) {
      const auth = String(req.headers.authorization ?? '')
      if (!auth.startsWith('Bearer aenv_')) {
        res.writeHead(401, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        jsonrpc: '2.0', id: 1,
        result: { content: [{ type: 'text', text: JSON.stringify({ counts: {}, count: 0, returned: 0 }) }] },
      }))
      return
    }
    res.writeHead(404)
    res.end()
  })
  server.listen(Number(process.env.PORT), '127.0.0.1')
  process.on('SIGTERM', () => server.close(() => process.exit(0)))
  if (firstStart) setTimeout(() => process.exit(1), 80)
}
`
}

async function writeBuild(sha: string, mode: 'dies-once' | 'never-comes-back'): Promise<string> {
  const versionDir = join(dir, 'versions', sha)
  const serverDir = join(versionDir, 'console', 'dist-server')
  await mkdir(serverDir, { recursive: true })
  await writeFile(join(serverDir, 'server.mjs'), fakeBuildScript(mode))
  return versionDir
}

async function setCurrent(sha: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const temp = join(dir, `.current-${sha.slice(0, 6)}-${Date.now()}`)
  await symlink(`versions/${sha}`, temp)
  await (await import('node:fs/promises')).rename(temp, join(dir, 'current'))
}

async function setState(extra: Record<string, unknown>): Promise<void> {
  const now = new Date().toISOString()
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'state.json'), `${JSON.stringify({
    version: 1, lastCheckAt: now, lastResult: 'success', reason: 'updated', foundSha: null,
    currentSha: null, previousSha: null, pendingSha: null, lastSuccessSha: null,
    failedSha: null, failedAttempts: 0, retryAfterAt: null, nextCheckAt: null, updatedAt: now,
    switching: false, failedShas: {}, lastWatchdogEvent: null, watchdogReason: null,
    lastWatchdogAt: null, watchdogNextCheckAt: null, watchdogRetries: 0, watchdogRestarts: 0,
    ...extra,
  }, null, 2)}\n`)
}

async function readState(): Promise<Record<string, any>> {
  return JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as Record<string, any>
}

async function readStarts(sha: string): Promise<number> {
  try {
    return Number(await readFile(join(dir, 'versions', sha, 'console', 'dist-server', 'starts.txt'), 'utf8'))
  } catch {
    return 0
  }
}

let running: ChildProcess | null = null
async function stopRunning(): Promise<void> {
  const child = running
  running = null
  if (!child || child.exitCode !== null || child.killed) return
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve()
    }, 2000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    child.kill('SIGTERM')
  })
}

function launch(versionDir: string, port: number): void {
  const entry = join(versionDir, 'console', 'dist-server', 'server.mjs')
  running = spawn(process.execPath, [entry], {
    cwd: join(versionDir, 'console'),
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  })
}

const results: Array<Record<string, unknown>> = []
const port = await freePort()
const logs: string[] = []
const restarts: string[] = []
let launches = 0
try {
  const versionA = await writeBuild(SHA_A, 'dies-once')
  const versionB = await writeBuild(SHA_B, 'never-comes-back')

  const manager = new AutoUpdateManager(home, {
    env: {},
    // No GitHub or codeload call is allowed in this dry run.
    fetch: (async (input: string | URL | Request) => {
      throw new Error(`unexpected network fetch in R404 dry run: ${String(input)}`)
    }) as typeof globalThis.fetch,
    log: (line) => logs.push(line),
    watchdogPort: port,
    watchdogTimeoutMs: 500,
    watchdogRetries: AUTO_UPDATE_WATCHDOG_MAX_RESTARTS,
    watchdogBackoffMs: 5,
    watchdogSleep: sleep,
    watchdogRestart: async ({ versionDir }) => {
      restarts.push(versionDir)
      launches += 1
      await stopRunning()
      await sleep(20)
      launch(versionDir, port)
    },
  })
  assert.equal(manager.config.enabled, true)
  assert.equal(AUTO_UPDATE_WATCHDOG_INTERVAL_MS, 120_000)
  assert.equal(AUTO_UPDATE_WATCHDOG_MAX_RESTARTS, 2)
  assert.equal(AUTO_UPDATE_WATCHDOG_BACKOFF_MS, 15_000)
  assert.equal(AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS, 10_000)

  // Run 1: a fake build that dies after start is restarted once and serves.
  await setCurrent(SHA_A)
  await setState({
    currentSha: SHA_A, lastSuccessSha: SHA_A, foundSha: SHA_A,
    nextCheckAt: new Date(Date.now() + 12 * 3_600_000).toISOString(),
  })
  launch(versionA, port)
  launches += 1
  await sleep(120)
  const beforeLogs = logs.length
  const firstResult = await manager.watchdogOnce()
  let state = await readState()
  const first = {
    run: '1 fake build dies after start is restarted',
    event: 'watchdog_restart',
    result: firstResult,
    currentSha: state.currentSha,
    link: await readlink(join(dir, 'current')),
    restarts: restarts.length,
    starts: await readStarts(SHA_A),
    lastWatchdogEvent: state.lastWatchdogEvent,
    watchdogReason: state.watchdogReason,
    watchdogRetries: state.watchdogRetries,
    watchdogRestarts: state.watchdogRestarts,
    watchdogNextCheckAt: state.watchdogNextCheckAt,
    log: logs.slice(beforeLogs),
  }
  results.push(first)
  assert.equal(firstResult, 'restart')
  assert.equal(state.currentSha, SHA_A)
  assert.equal(await readlink(join(dir, 'current')), `versions/${SHA_A}`)
  assert.equal(restarts.length, 1, 'one restart')
  assert.equal(restarts[0], versionA)
  assert.equal(await readStarts(SHA_A), 2, 'the serving build started again')
  assert.equal(state.lastWatchdogEvent, 'watchdog_restart')
  assert.match(String(state.watchdogReason), new RegExp(`^watchdog failed: serving build did not answer /api/health in time; restarted ${SHA_A} \\(attempt 1/2\\)$`))
  assert.equal(state.watchdogRetries, 0)
  assert.equal(state.watchdogRestarts, 1)
  assert.ok((logs.slice(beforeLogs) as string[]).some((line) => line.includes('watchdog restarted')))

  // Run 2: a build that never comes back rolls back to the previous build.
  await stopRunning()
  await setCurrent(SHA_B)
  const previousCheck = Date.now()
  await setState({
    currentSha: SHA_B, previousSha: SHA_A, lastSuccessSha: SHA_A, foundSha: SHA_B,
    lastResult: 'success', reason: 'updated',
    nextCheckAt: new Date(previousCheck + 12 * 3_600_000).toISOString(),
  })
  launch(versionB, port)
  launches += 1
  await sleep(60)
  restarts.length = 0
  const secondLogs = logs.length
  const secondResult = await manager.watchdogOnce()
  state = await readState()
  for (let i = 0; i < 50 && (await readStarts(SHA_A)) < 3; i += 1) await sleep(20)
  const second = {
    run: '2 build that never comes back rolls back',
    event: 'watchdog_rollback',
    result: secondResult,
    currentSha: state.currentSha,
    previousSha: state.previousSha,
    link: await readlink(join(dir, 'current')),
    failedSha: state.failedSha,
    failedAttempts: state.failedAttempts,
    failedShas: state.failedShas,
    restarts: restarts.map((versionDir) => versionDir.split('/').pop()),
    startsA: await readStarts(SHA_A),
    lastResult: state.lastResult,
    reason: state.reason,
    lastWatchdogEvent: state.lastWatchdogEvent,
    watchdogReason: state.watchdogReason,
    watchdogRetries: state.watchdogRetries,
    watchdogRestarts: state.watchdogRestarts,
    nextCheckAt: state.nextCheckAt,
    watchdogNextCheckAt: state.watchdogNextCheckAt,
    log: logs.slice(secondLogs),
  }
  results.push(second)
  assert.equal(secondResult, 'rollback')
  assert.equal(state.currentSha, SHA_A)
  assert.equal(await readlink(join(dir, 'current')), `versions/${SHA_A}`)
  assert.deepEqual(restarts, [versionB, versionB, versionA], 'two retries of the dead build, then the previous build')
  assert.equal(await readStarts(SHA_A), 3, 'the previous good build started again after rollback')
  assert.equal(state.lastWatchdogEvent, 'watchdog_rollback')
  assert.match(
    String(state.watchdogReason),
    new RegExp(`^watchdog failed: serving build did not answer /api/health in time; restarted 2 times; rolled back to ${SHA_A}; old version kept$`),
  )
  assert.equal(state.reason, state.watchdogReason)
  assert.equal(state.lastResult, 'rollback')
  assert.equal(state.failedSha, SHA_B)
  assert.equal(state.failedAttempts, 3)
  assert.equal(state.failedShas[SHA_B], 3)
  assert.equal(state.watchdogRetries, 0)
  assert.equal(state.watchdogRestarts, 2, 'two restart attempts before the rollback')
  assert.ok(Date.parse(state.nextCheckAt) > previousCheck + 11 * 3_600_000, 'next update check moves by the 12-hour interval')
  assert.ok(Date.parse(state.watchdogNextCheckAt) > previousCheck, 'next watchdog check is recorded')
  assert.ok((logs.slice(secondLogs) as string[]).some((line) => line.includes('rolled back to')))

  // The rolled-back build answers the next watchdog tick with no restart.
  restarts.length = 0
  const afterRollback = await manager.watchdogOnce()
  const afterState = await readState()
  assert.equal(afterRollback, 'ok', 'previous good build serves after rollback')
  assert.deepEqual(restarts, [], 'healthy build is not restarted')
  assert.equal(afterState.lastWatchdogEvent, 'watchdog_rollback', 'the rollback event stays readable')
  assert.equal(afterState.watchdogRetries, 0)

  // Run 3: a held updater lock makes `update --watch` exit clean.
  const lockDir = join(dir, '.locks')
  await mkdir(lockDir, { recursive: true })
  const lockPath = join(lockDir, 'auto-update.lock')
  await writeFile(lockPath, JSON.stringify({ pid: process.pid, ts: Date.now(), nonce: 'r404-held' }))
  const launchesBefore = launches
  let out = ''
  let err = ''
  const beforeThird = logs.length
  const thirdCode = await runUpdateCommand(['--watch'], {
    home,
    env: { AGENT_ENV_AUTO_UPDATE_DIR: dir },
    stdout: (text) => { out += text },
    stderr: (text) => { err += text },
  })
  const third = {
    run: '3 held lock makes watchdog exit clean',
    exitCode: thirdCode,
    stdout: out,
    stderr: err,
    launches: launches - launchesBefore,
    restarts: restarts.length,
    lockHeld: existsSync(lockPath),
    log: logs.slice(beforeThird),
  }
  results.push(third)
  assert.equal(thirdCode, 0)
  assert.match(err, /watchdog: update lock is held; exiting clean/)
  assert.equal(out, '')
  assert.equal(launches, launchesBefore, 'a held lock starts no second build')
  assert.deepEqual(restarts, [])
  await rm(lockPath, { force: true })

  process.stdout.write(`${JSON.stringify({
    constants: {
      intervalMs: AUTO_UPDATE_WATCHDOG_INTERVAL_MS,
      maxRestarts: AUTO_UPDATE_WATCHDOG_MAX_RESTARTS,
      backoffMs: AUTO_UPDATE_WATCHDOG_BACKOFF_MS,
      probeTimeoutMs: AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS,
    },
    results,
  }, null, 2)}\n`)
} finally {
  await stopRunning()
  await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
}
