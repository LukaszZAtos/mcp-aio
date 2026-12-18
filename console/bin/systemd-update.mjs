// Bundle this file with esbuild outside the version tree. Only this process
// schedules updates. A downloaded server never replaces its supervisor.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, readdir, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { AutoUpdateManager } from '../src/server/auto-update.ts'

const dir = process.env.AGENT_ENV_AUTO_UPDATE_DIR
if (!dir?.startsWith('/')) throw new Error('An absolute AGENT_ENV_AUTO_UPDATE_DIR is required')
const versions = join(dir, 'versions')
const link = join(dir, 'current')
const valid = sha => /^[0-9a-f]{40}$/.test(sha)
const port = Number(process.env.PORT)
const bootstrap = process.argv[2] === '--bootstrap'
let active, stopping = false

async function prepareSource(root) {
  const file = join(root, 'console/server.ts')
  const source = await readFile(file, 'utf8')
  const listen = "httpServer.listen(port, '0.0.0.0',"
  const managed = '    void autoUpdate.markBooted()'
  if (!source.includes(managed) || !source.includes('    autoUpdate.start()')) throw new Error('Review upstream scheduler before upgrading')
  const patched = source.replace(listen, "httpServer.listen(port, '127.0.0.1',")
    .replace('listening on http://0.0.0.0:', 'listening on http://127.0.0.1:')
    .replace(/    void autoUpdate\.markBooted\(\)[\s\S]*?    autoUpdate\.start\(\)/, '    // The supervisor owns activation and scheduling.')
  if (!patched.includes("httpServer.listen(port, '127.0.0.1',") && !patched.includes('httpServer.listen(port, bindHost,')) throw new Error('Review upstream listener before upgrading')
  if (patched.includes('autoUpdate.start()')) throw new Error('Cannot isolate the scheduler')
  await writeFile(file, patched)
  // Adapt older main revisions until they carry the path-free denial hint.
  const guard = join(root, 'console/agent-env-mcp-server/src/irreversible/guard.ts')
  const original = await readFile(guard, 'utf8')
  if (original.includes('        hint: grantHint(action),')) {
    await writeFile(guard, original.replace('        hint: grantHint(action),',
      "        hint: 'Ask the operator to grant consent for this action before retrying. Use dryRun to preview without execution.',"))
  }
}

async function stopChild() {
  const child = active
  active = undefined
  if (!child || child.exitCode !== null || child.signalCode) return
  const ended = once(child, 'exit')
  child.kill('SIGTERM')
  const timer = setTimeout(() => child.kill('SIGKILL'), 10000)
  try { await ended } finally { clearTimeout(timer) }
}

async function boot(sha) {
  if (!valid(sha) || stopping) throw new Error('Invalid release or service stopping')
  const cwd = join(versions, sha, 'console')
  const child = spawn(process.execPath, ['dist-server/server.mjs'], {
    cwd, stdio: 'inherit', env: { ...process.env, AGENT_ENV_BIND_HOST: '127.0.0.1' },
  })
  let ready = false
  active = child
  child.once('exit', () => {
    if (ready && active === child && !stopping) process.exit(1)
  })
  await once(child, 'spawn')
  const deadline = Date.now() + 90000
  while (Date.now() < deadline && !stopping && child.exitCode === null && !child.signalCode) {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(2000) })
      if (response.ok && (await response.json()).ok === true && child.exitCode === null && !child.signalCode) {
        ready = true
        console.log('[supervisor] healthy', sha)
        return
      }
    } catch { /* still starting */ }
    await sleep(350)
  }
  await stopChild()
  throw new Error('New release did not become healthy')
}

async function prune(keep) {
  for (const sha of await readdir(versions)) {
    if (valid(sha) && !keep.includes(sha)) await rm(join(versions, sha), { recursive: true, force: true, maxRetries: 3 })
  }
}

const manager = new AutoUpdateManager(dir, {
  prepareSource,
  healthTimeoutMs: 90000,
  async restart({ sha, previousSha }) {
    if (bootstrap) return
    await stopChild()
    try {
      await boot(sha)
    } catch (error) {
      if (!stopping) await boot(previousSha).catch(() => process.exit(1))
      throw error
    }
    await prune([sha, previousSha]).catch(() => console.warn('[supervisor] cleanup failed'))
  },
})

if (bootstrap) {
  if (await readlink(link).catch(() => null)) throw new Error('Already initialized')
  const state = await manager.checkOnce()
  console.log(state.lastResult, state.reason, state.currentSha)
  if (state.lastResult !== 'success') process.exitCode = 1
} else {
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
    stopping = true
    manager.stop()
    await stopChild()
    process.exit(0)
  })
  const state = await manager.loadState()
  const sha = state.currentSha
  if (!valid(sha)) throw new Error('Missing last healthy release')
  // An interrupted switch must never boot an unconfirmed candidate.
  if (await readlink(link).catch(() => '') !== 'versions/' + sha) {
    const temp = link + '.' + process.pid
    await symlink('versions/' + sha, temp)
    await rename(temp, link)
  }
  await boot(sha)
  if (manager.config.enabled) {
    const checked = await manager.checkOnce()
    console.log('[supervisor] update check', checked.lastResult, checked.foundSha, 'next', checked.nextCheckAt)
    manager.start()
  }
}
