/**
 * R395: manual auto-update commands.
 *
 *   mcp-aio update --status     current version, previous version, last result and why
 *   mcp-aio update --rollback   switch current back to the last good build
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
  const unknown = [...flags].filter((flag) => flag !== '--rollback' && flag !== '--status')
  if (unknown.length > 0 || wantRollback === wantStatus) {
    err('Usage: mcp-aio update --rollback | --status\n')
    return 1
  }

  const statePath = join(dir, 'state.json')
  const currentLink = join(dir, 'current')
  const versionsDir = join(dir, 'versions')
  const state = await readState(statePath)
  const linkSha = await readCurrentSha(currentLink)
  const currentSha = linkSha ?? (typeof state.currentSha === 'string' && SHA_RE.test(state.currentSha) ? state.currentSha : null)

  if (wantStatus) {
    const previousSha = typeof state.previousSha === 'string' && SHA_RE.test(state.previousSha) ? state.previousSha : null
    out(`current version: ${currentSha ?? 'none'}\n`)
    out(`previous version: ${previousSha ?? 'none'}\n`)
    out(`last attempt result: ${state.lastResult ?? 'idle'}\n`)
    out(`why: ${state.reason ?? 'none'}\n`)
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
  const next = {
    ...rest,
    version: 1,
    currentSha: target,
    previousSha: failedVersion ?? previousCandidate,
    pendingSha: null,
    lastResult: 'rollback',
    reason: `manual rollback to ${target}; old version kept`,
    failedSha: failedVersion ?? state.failedSha ?? null,
    failedAttempts: failedVersion ? MAX_ATTEMPTS : (typeof state.failedAttempts === 'number' ? state.failedAttempts : 0),
    lastSuccessSha: target,
    retryAfterAt: failedVersion ? retryAfterAt : (state.retryAfterAt ?? null),
    nextCheckAt: failedVersion ? retryAfterAt : (state.nextCheckAt ?? null),
    updatedAt: new Date(now).toISOString(),
  }
  await writeJsonAtomic(statePath, next)
  out(`rollback: current ${currentSha ?? 'none'} -> ${target}${failedVersion ? `; ${failedVersion} will not be retried` : ''}\n`)
  return 0
}
