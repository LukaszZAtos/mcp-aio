/**
 * R395: manual auto-update commands.
 *
 *   mcp-aio update --status [--json]   current version, previous version, last result and why
 *   mcp-aio update --rollback          switch current back to the last good build
 *   mcp-aio update --watch             run the R404 watchdog in the foreground
 *
 * State and symlink changes use a temporary file/symlink and rename, like the
 * updater. No new environment variables; the existing auto-update directory
 * and interval variables are honored.
 */
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import { runUpdateWatchCommand } from '../../src/server/auto-update.js'

const SHA_RE = /^[0-9a-f]{40}$/
const MAX_ATTEMPTS = 3

interface StoredState {
  version?: number
  lastCheckAt?: string | null
  lastResult?: string
  reason?: string | null
  foundSha?: string | null
  currentSha?: string | null
  previousSha?: string | null
  pendingSha?: string | null
  rollbackAssetsSha?: string | null
  lastSuccessSha?: string | null
  failedSha?: string | null
  failedAttempts?: number
  retryAfterAt?: string | null
  nextCheckAt?: string | null
  updatedAt?: string | null
  switching?: boolean
  failedShas?: Record<string, number>
  lastWatchdogEvent?: string | null
  watchdogReason?: string | null
  lastWatchdogAt?: string | null
  watchdogNextCheckAt?: string | null
  watchdogRetries?: number
  watchdogRestarts?: number
  lastSourceUrl?: string | null
  lastExpectedSha256?: string | null
  lastActualSha256?: string | null
  lastChecksumStatus?: string | null
}

function parseIntervalHours(raw: string | undefined): number {
  const value = Number.parseFloat(raw?.trim() ?? '')
  if (!Number.isFinite(value) || value <= 0) return 12
  return Math.min(24 * 30, Math.max(1 / 60, value))
}

async function readState(path: string): Promise<StoredState> {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8')) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as StoredState
  } catch {
    // Missing or unreadable state is reported as empty.
  }
  return {}
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temp = `${path}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

async function readCurrentSha(link: string): Promise<string | null> {
  try {
    const match = /(?:^|\/)([0-9a-f]{40})\/?$/.exec(await readlink(link))
    return match ? match[1]! : null
  } catch {
    return null
  }
}

async function pointCurrentTo(dir: string, sha: string): Promise<void> {
  const link = join(dir, 'current')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const temp = join(dir, `.current-${randomBytes(6).toString('hex')}`)
  await symlink(`versions/${sha}`, temp)
  await rename(temp, link)
}

export interface UpdateCommandOptions {
  home?: string
  env?: NodeJS.ProcessEnv
  stdout?: (text: string) => void
  stderr?: (text: string) => void
}

export async function runUpdateCommand(args: string[], options: UpdateCommandOptions = {}): Promise<number> {
  const env = options.env ?? process.env
  const home = options.home ?? (env.AGENT_ENV_HOME?.trim() || join(homedir(), '.agent-env'))
  const dir = env.AGENT_ENV_AUTO_UPDATE_DIR?.trim() || join(home, 'auto-update')
  const out = options.stdout ?? ((text: string) => process.stdout.write(text))
  const err = options.stderr ?? ((text: string) => process.stderr.write(text))
  const flags = new Set(args.map((arg) => arg.trim()).filter(Boolean))
  const wantRollback = flags.has('--rollback')
  const wantStatus = flags.has('--status')
  const wantWatch = flags.has('--watch')
  const wantJson = flags.has('--json')
  const allowed = new Set(['--rollback', '--status', '--watch', '--json'])
  const unknown = [...flags].filter((flag) => !allowed.has(flag))
  const modes = [wantRollback, wantStatus, wantWatch].filter(Boolean).length
  if (unknown.length > 0 || modes !== 1 || (wantJson && !wantStatus)) {
    err('Usage: mcp-aio update --status [--json] | --rollback | --watch\n')
    return 1
  }

  if (wantWatch) {
    return await runUpdateWatchCommand({ home, env, stdout: out, stderr: err })
  }

  const statePath = join(dir, 'state.json')
  const currentLink = join(dir, 'current')
  const versionsDir = join(dir, 'versions')
  const state = await readState(statePath)
  const linkSha = await readCurrentSha(currentLink)
  const currentSha = linkSha ?? (typeof state.currentSha === 'string' && SHA_RE.test(state.currentSha) ? state.currentSha : null)

  if (wantStatus) {
    const previousSha = typeof state.previousSha === 'string' && SHA_RE.test(state.previousSha) ? state.previousSha : null
    const expectedSha = typeof state.lastExpectedSha256 === 'string' && /^[0-9a-f]{64}$/.test(state.lastExpectedSha256)
      ? state.lastExpectedSha256
      : null
    const actualSha = typeof state.lastActualSha256 === 'string' && /^[0-9a-f]{64}$/.test(state.lastActualSha256)
      ? state.lastActualSha256
      : null
    const checksumStatus = typeof state.lastChecksumStatus === 'string' ? state.lastChecksumStatus : null
    if (wantJson) {
      const failed = new Map<string, number>()
      for (const [sha, attempts] of Object.entries(state.failedShas ?? {})) {
        if (SHA_RE.test(sha) && typeof attempts === 'number') failed.set(sha, attempts)
      }
      if (typeof state.failedSha === 'string' && SHA_RE.test(state.failedSha)) {
        failed.set(state.failedSha, Math.max(failed.get(state.failedSha) ?? 0, typeof state.failedAttempts === 'number' ? state.failedAttempts : 0))
      }
      out(`${JSON.stringify({
        currentVersion: currentSha,
        previousVersion: previousSha,
        lastAttempt: {
          result: state.lastResult ?? 'idle',
          reason: state.reason ?? null,
          at: state.lastCheckAt ?? state.updatedAt ?? null,
          sourceUrl: state.lastSourceUrl ?? null,
          expectedSha256: expectedSha,
          actualSha256: actualSha,
          checksumStatus,
        },
        lastWatchdogEvent: {
          event: state.lastWatchdogEvent ?? null,
          reason: state.watchdogReason ?? null,
          at: state.lastWatchdogAt ?? null,
        },
        retryCounts: {
          failedAttempts: typeof state.failedAttempts === 'number' ? state.failedAttempts : 0,
          watchdogRetries: typeof state.watchdogRetries === 'number' ? state.watchdogRetries : 0,
          watchdogRestarts: typeof state.watchdogRestarts === 'number' ? state.watchdogRestarts : 0,
        },
        failedShas: [...failed.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([sha, attempts]) => ({ sha, attempts })),
        nextCheckAt: state.nextCheckAt ?? null,
        watchdogNextCheckAt: state.watchdogNextCheckAt ?? null,
        switching: state.switching === true,
        dir,
      }, null, 2)}\n`)
      return 0
    }
    const failed = new Map<string, number>()
    for (const [sha, attempts] of Object.entries(state.failedShas ?? {})) {
      if (SHA_RE.test(sha) && typeof attempts === 'number') failed.set(sha, attempts)
    }
    if (typeof state.failedSha === 'string' && SHA_RE.test(state.failedSha)) {
      failed.set(state.failedSha, Math.max(failed.get(state.failedSha) ?? 0, typeof state.failedAttempts === 'number' ? state.failedAttempts : 0))
    }
    const failedText = [...failed.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sha, attempts]) => `${sha}:${attempts}`).join(', ') || 'none'
    out(`current version: ${currentSha ?? 'none'}\n`)
    out(`previous version: ${previousSha ?? 'none'}\n`)
    out(`last attempt result: ${state.lastResult ?? 'idle'}\n`)
    out(`last attempt source: ${state.lastSourceUrl ?? 'none'}\n`)
    out(`last attempt expected sha256: ${expectedSha ?? (checksumStatus === 'missing' ? 'none published' : 'none')}\n`)
    out(`last attempt actual sha256: ${actualSha ?? 'none'}\n`)
    out(`why: ${state.reason ?? 'none'}\n`)
    out(`last watchdog event: ${state.lastWatchdogEvent ?? 'none'}${state.watchdogReason ? ` (${state.watchdogReason})` : ''}\n`)
    out(`failed shas: ${failedText}\n`)
    out(`retry counts: failed attempts ${typeof state.failedAttempts === 'number' ? state.failedAttempts : 0}, watchdog retries ${typeof state.watchdogRetries === 'number' ? state.watchdogRetries : 0}, watchdog restarts ${typeof state.watchdogRestarts === 'number' ? state.watchdogRestarts : 0}\n`)
    out(`next check: ${state.nextCheckAt ?? 'none'}\n`)
    out(`watchdog next check: ${state.watchdogNextCheckAt ?? 'none'}\n`)
    return 0
  }

  const available = (sha: unknown): sha is string =>
    typeof sha === 'string' && SHA_RE.test(sha) && existsSync(join(versionsDir, sha))
  let target: string | null = null
  for (const candidate of [state.previousSha, state.lastSuccessSha]) {
    if (available(candidate) && candidate !== currentSha) {
      target = candidate
      break
    }
  }
  if (!target) {
    err(`rollback refused: no previous good build is available${currentSha ? ` (current ${currentSha})` : ''}\n`)
    return 1
  }

  await pointCurrentTo(dir, target)
  const now = Date.now()
  const intervalMs = Math.round(parseIntervalHours(env.AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS) * 3_600_000)
  const retryAfterAt = new Date(now + intervalMs).toISOString()
  const { rollbackAssetsSha: _drop, ...rest } = state
  const failedVersion = currentSha && SHA_RE.test(currentSha) && currentSha !== target ? currentSha : null
  const previousCandidate = available(state.previousSha) && state.previousSha !== target ? state.previousSha : null
  const failedShas = { ...(state.failedShas ?? {}) }
  if (failedVersion) failedShas[failedVersion] = MAX_ATTEMPTS
  const next = {
    ...rest,
    version: 1,
    currentSha: target,
    previousSha: failedVersion ?? previousCandidate,
    pendingSha: null,
    switching: false,
    lastResult: 'rollback',
    reason: `manual rollback to ${target}; old version kept`,
    failedSha: failedVersion ?? state.failedSha ?? null,
    failedAttempts: failedVersion ? MAX_ATTEMPTS : (typeof state.failedAttempts === 'number' ? state.failedAttempts : 0),
    failedShas,
    lastSuccessSha: target,
    retryAfterAt: failedVersion ? retryAfterAt : (state.retryAfterAt ?? null),
    nextCheckAt: failedVersion ? retryAfterAt : (state.nextCheckAt ?? null),
    updatedAt: new Date(now).toISOString(),
  }
  await writeJsonAtomic(statePath, next)
  out(`rollback: current ${currentSha ?? 'none'} -> ${target}${failedVersion ? `; ${failedVersion} will not be retried` : ''}\n`)
  return 0
}
