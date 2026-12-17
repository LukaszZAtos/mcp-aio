#!/usr/bin/env node
// Container entrypoint: `setup`, `doctor`, `config` and `state` run the bundled stdio CLI,
// everything else starts the bundled console and /mcp server. Keeps one
// command per operation:
//   docker run --rm mcp-aio-console:ci doctor
//   docker run --rm mcp-aio-console:ci setup --print --json
//   docker run --rm mcp-aio-console:ci config claude-code --oauth
//   docker run --rm mcp-aio-console:ci state export /data/state.json
//
// R148: when the auto-update `current` symlink exists, the server starts from
// that version directory. Exit code 75 means "restart with current". A failed
// start of a pending update switches `current` back to the previous version
// and restarts it, recording the rollback in the auto-update state file.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const isCli = args[0] === 'setup' || args[0] === 'doctor' || args[0] === 'config' || args[0] === 'state'
const home = process.env.AGENT_ENV_HOME?.trim() || join(homedir(), '.agent-env')
const autoUpdateDir = process.env.AGENT_ENV_AUTO_UPDATE_DIR?.trim() || join(home, 'auto-update')
const currentLink = join(autoUpdateDir, 'current')
const statePath = join(autoUpdateDir, 'state.json')
const RESTART_EXIT = 75

function readAutoUpdateState() {
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function writeAutoUpdateState(state) {
  mkdirSync(autoUpdateDir, { recursive: true, mode: 0o700 })
  const temp = `${statePath}.${randomBytes(6).toString('hex')}.tmp`
  writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
  renameSync(temp, statePath)
}

function runtimeConsoleDir() {
  if (existsSync(currentLink)) {
    try {
      return join(realpathSync(currentLink), 'console')
    } catch {
      // Broken symlink: fall back to the baked version.
    }
  }
  return root
}

function currentSha() {
  try {
    const match = /(?:^|\/)([0-9a-f]{40})\/?$/.exec(readlinkSync(currentLink))
    return match ? match[1] : null
  } catch {
    return null
  }
}

function pointCurrentTo(sha) {
  const versionDir = join(autoUpdateDir, 'versions', sha)
  if (!existsSync(versionDir)) return false
  const temp = join(autoUpdateDir, `.current-${randomBytes(6).toString('hex')}`)
  symlinkSync(`versions/${sha}`, temp)
  renameSync(temp, currentLink)
  return true
}

function rollbackPendingUpdate() {
  const state = readAutoUpdateState()
  if (!state || !state.pendingSha) return false
  const failedSha = String(state.pendingSha)
  const previousSha = typeof state.previousSha === 'string' && /^[0-9a-f]{40}$/.test(state.previousSha) ? state.previousSha : null
  const now = Date.now()
  const intervalHoursRaw = Number.parseFloat(process.env.AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS ?? '')
  const intervalHours = Number.isFinite(intervalHoursRaw) && intervalHoursRaw > 0 ? intervalHoursRaw : 12
  const retryAfterAt = new Date(now + intervalHours * 3_600_000).toISOString()
  if (previousSha && currentSha() === failedSha) {
    pointCurrentTo(previousSha)
  } else if (currentSha() === failedSha) {
    rmSync(currentLink, { force: true })
  }
  const count = state.failedSha === failedSha && typeof state.failedAttempts === 'number' ? state.failedAttempts + 1 : 1
  writeAutoUpdateState({
    ...state,
    currentSha: previousSha ?? state.currentSha ?? null,
    previousSha,
    pendingSha: null,
    lastResult: 'rollback',
    reason: 'new version exited before boot',
    failedSha,
    failedAttempts: count,
    retryAfterAt,
    nextCheckAt: retryAfterAt,
    updatedAt: new Date(now).toISOString(),
  })
  process.stderr.write(`[auto-update] rollback to ${previousSha ?? 'previous version'} after ${failedSha} failed to start\n`)
  return true
}

let activeChild = null
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => activeChild?.kill(signal))
}

function runOnce(cliMode) {
  const consoleDir = runtimeConsoleDir()
  const file = cliMode ? join(consoleDir, 'dist-server', 'stdio.mjs') : join(consoleDir, 'dist-server', 'server.mjs')
  const nodeArgs = cliMode
    ? [file, ...args]
    : ['--enable-source-maps', '--max-old-space-size=192', '--max-semi-space-size=4', file, ...args]
  const child = spawn(process.execPath, nodeArgs, {
    cwd: consoleDir,
    stdio: 'inherit',
    env: { ...process.env, MCP_AIO_ENTRYPOINT: '1' },
  })
  activeChild = child
  return new Promise((resolve) => {
    child.on('error', (error) => {
      process.stderr.write(`${error.message}\n`)
      resolve({ code: 1, signal: null })
    })
    child.on('exit', (code, signal) => resolve({ code, signal }))
  })
}

if (isCli) {
  const result = await runOnce(true)
  if (result.signal) process.kill(process.pid, result.signal)
  process.exit(result.code ?? 1)
} else {
  while (true) {
    const result = await runOnce(false)
    if (result.signal) {
      process.kill(process.pid, result.signal)
      break
    }
    if (result.code === RESTART_EXIT) continue
    if (result.code !== 0 && rollbackPendingUpdate()) continue
    process.exit(result.code ?? 1)
  }
}
