/**
 * R148: opt-in self-update for the Node/Docker console process.
 *
 * R382: enabled by default (set AGENT_ENV_AUTO_UPDATE=0 to opt out). Every 12
 * hours it asks GitHub for the tip of one fixed repository
 * (LukaszZAtos/mcp-aio, HTTPS only), downloads that exact commit as a tarball,
 * verifies the signed release manifest when one is published, builds it in a
 * version directory, starts it on a temporary port to prove /api/health
 * answers, then switches the `current` symlink and asks the running process to
 * restart. Data lives in AGENT_ENV_HOME outside the auto-update directory and
 * is never replaced.
 *
 * Any failure refuses the update, keeps the previous version active, records a
 * redacted one-line reason and backs off until the next interval. After three
 * failed attempts for the same SHA it stops until GitHub reports a different
 * SHA.
 */
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { LockTimeoutError, tryWithLock, withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { TokenStore } from '../../agent-env-mcp-server/src/store/tokens.js'
import {
  loadTrustedReleaseKeys,
  RELEASE_MANIFEST_FILE,
  RELEASE_SIGNATURE_FILE,
  verifyManifestPackageVersions,
  verifyReleaseManifestSignature,
  verifyReleaseTree,
  type ReleaseManifest,
  type TrustedReleaseKey,
} from './release-manifest.js'

export const AUTO_UPDATE_OWNER = 'LukaszZAtos'
export const AUTO_UPDATE_REPO = 'mcp-aio'
export const AUTO_UPDATE_MAX_ATTEMPTS = 3
/** R404: one watchdog check every two minutes, never the 12-hour cycle. */
export const AUTO_UPDATE_WATCHDOG_INTERVAL_MS = 2 * 60_000
/** R404: restart attempts before rolling back to the previous good build. */
export const AUTO_UPDATE_WATCHDOG_MAX_RESTARTS = 2
/** R404: base wait before a watchdog restart (multiplied by the attempt number). */
export const AUTO_UPDATE_WATCHDOG_BACKOFF_MS = 15_000
/** R404: R395-style check window for /api/health plus one task_list call. */
export const AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS = 10_000
export const AUTO_UPDATE_LOCK_NAME = 'auto-update'
export const AUTO_UPDATE_LOCK_TIMEOUT_MS = 15 * 60_000
/** R433: refuse an archive bigger than this before hashing or unpacking it. */
export const AUTO_UPDATE_MAX_ARCHIVE_BYTES = 256 * 1024 * 1024
const GITHUB_API = 'https://api.github.com'
const GITHUB_CODELOAD = 'https://codeload.github.com'
const GITHUB_RAW = 'https://raw.githubusercontent.com'
const GITHUB_RELEASES = `${GITHUB_API}/repos/${AUTO_UPDATE_OWNER}/${AUTO_UPDATE_REPO}/releases?per_page=100`
const SHA_RE = /^[0-9a-f]{40}$/
const SHA256_RE = /^[0-9a-f]{64}$/
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/
const LOOPBACK_HTTP_RE = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/

export type AutoUpdateChecksumStatus = 'matched' | 'missing' | 'mismatch' | 'invalid' | 'not_checked'

export interface AutoUpdateAttemptInfo {
  sourceUrl: string | null
  expectedSha256: string | null
  actualSha256: string | null
  checksumStatus: AutoUpdateChecksumStatus | null
}

export interface AutoUpdateState {
  version: 1
  lastCheckAt: string | null
  lastResult: 'idle' | 'success' | 'failure' | 'rollback'
  reason: string | null
  foundSha: string | null
  currentSha: string | null
  previousSha: string | null
  pendingSha: string | null
  rollbackAssetsSha?: string | null
  lastSuccessSha: string | null
  failedSha: string | null
  failedAttempts: number
  retryAfterAt: string | null
  nextCheckAt: string | null
  updatedAt: string | null
  /** R404: true while the update path replaces the serving build on purpose. */
  switching?: boolean
  /** R404: every failed SHA seen, with its attempt count. */
  failedShas?: Record<string, number>
  lastWatchdogEvent?: 'watchdog_ok' | 'watchdog_restart' | 'watchdog_rollback' | 'watchdog_skipped' | null
  watchdogReason?: string | null
  lastWatchdogAt?: string | null
  watchdogNextCheckAt?: string | null
  watchdogRetries?: number
  watchdogRestarts?: number
  /** R433: source archive URL for the last attempt. */
  lastSourceUrl?: string | null
  /** R433: published SHA-256 (null when none is published or no hash was checked). */
  lastExpectedSha256?: string | null
  /** R433: SHA-256 of the downloaded bytes (null when refused before hashing). */
  lastActualSha256?: string | null
  /** R433: checksum outcome for the last attempt. */
  lastChecksumStatus?: AutoUpdateChecksumStatus | null
}

export interface AutoUpdateConfig {
  enabled: boolean
  intervalHours: number
  branch: string
  dir: string
  /** R433: strict mode; when true a missing published checksum refuses the update. */
  requireChecksum: boolean
}

export interface AutoUpdateSnapshot extends AutoUpdateConfig {
  state: Omit<AutoUpdateState, 'version'>
}

export interface AutoUpdateHealthContext {
  versionDir: string
  port: number
  home: string
}

export interface AutoUpdateRestartContext {
  versionDir: string
  sha: string
  previousSha: string | null
}

export interface AutoUpdateWatchContext {
  versionDir: string
  sha: string
  previousSha: string | null
  port: number
  home: string
}

export interface AutoUpdateWatchdogContext {
  versionDir: string | null
  sha: string | null
  previousSha: string | null
  port: number
  home: string
  timeoutMs: number
}

export interface AutoUpdateManifestOptions {
  /** Manifest base URL; defaults to the raw GitHub file for the exact commit SHA. */
  baseUrl?: string
  /** Trusted keys for tests and local dry runs; otherwise read the installed registry. */
  trustedKeys?: TrustedReleaseKey[]
  trustedKeysFile?: string
  /** Refuse when the manifest is missing instead of the HTTPS + health-check path. */
  require?: boolean
}

export interface AutoUpdateDeps {
  fetch?: typeof globalThis.fetch
  runCommand?: (command: string, args: string[], cwd: string) => Promise<void>
  extractTarball?: (archive: string, destination: string) => Promise<void>
  healthCheck?: (context: AutoUpdateHealthContext) => Promise<void>
  watch?: (context: AutoUpdateWatchContext) => Promise<void>
  watchdogProbe?: (context: AutoUpdateWatchdogContext) => Promise<void>
  watchdogRestart?: (context: AutoUpdateRestartContext) => Promise<void> | void
  watchdogSleep?: (ms: number) => Promise<void>
  restart?: (context: AutoUpdateRestartContext) => Promise<void> | void
  now?: () => number
  log?: (line: string) => void
  initialDelayMs?: number
  healthTimeoutMs?: number
  watchTimeoutMs?: number
  watchdogIntervalMs?: number
  watchdogRetries?: number
  watchdogBackoffMs?: number
  watchdogTimeoutMs?: number
  watchdogPort?: number
  lockTimeoutMs?: number
  freePort?: () => Promise<number>
  manifest?: AutoUpdateManifestOptions
  /** R433: test/override cap for the downloaded archive bytes. */
  maxArchiveBytes?: number
}

function parseAutoUpdateEnabled(raw: string | undefined): boolean {
  const value = raw?.trim().toLowerCase()
  if (!value) return true
  return value === '1' || value === 'true' || value === 'on' || value === 'yes'
}

function parseIntervalHours(raw: string | undefined): number {
  const value = Number.parseFloat(raw?.trim() ?? '')
  if (!Number.isFinite(value) || value <= 0) return 12
  return Math.min(24 * 30, Math.max(1 / 60, value))
}

function parseRequireChecksum(raw: string | undefined): boolean {
  const value = raw?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'on' || value === 'yes'
}

export function readAutoUpdateConfig(env: NodeJS.ProcessEnv = process.env, home: string): AutoUpdateConfig {
  const rawBranch = env.AGENT_ENV_AUTO_UPDATE_BRANCH?.trim()
  return {
    enabled: parseAutoUpdateEnabled(env.AGENT_ENV_AUTO_UPDATE),
    intervalHours: parseIntervalHours(env.AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS),
    branch: rawBranch && BRANCH_RE.test(rawBranch) && !rawBranch.includes('..') ? rawBranch : 'main',
    dir: env.AGENT_ENV_AUTO_UPDATE_DIR?.trim() || join(home, 'auto-update'),
    requireChecksum: parseRequireChecksum(env.AGENT_ENV_AUTO_UPDATE_REQUIRE_CHECKSUM),
  }
}

export function emptyAutoUpdateState(): AutoUpdateState {
  return {
    version: 1,
    lastCheckAt: null,
    lastResult: 'idle',
    reason: null,
    foundSha: null,
    currentSha: null,
    previousSha: null,
    pendingSha: null,
    lastSuccessSha: null,
    failedSha: null,
    failedAttempts: 0,
    retryAfterAt: null,
    nextCheckAt: null,
    updatedAt: null,
    switching: false,
    failedShas: {},
    lastWatchdogEvent: null,
    watchdogReason: null,
    lastWatchdogAt: null,
    watchdogNextCheckAt: null,
    watchdogRetries: 0,
    watchdogRestarts: 0,
    lastSourceUrl: null,
    lastExpectedSha256: null,
    lastActualSha256: null,
    lastChecksumStatus: null,
  }
}

/**
 * Removes credentials and environment secrets from anything written to the
 * state file or the log. Only the shape of the failure survives.
 */
export function redactAutoUpdateText(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let out = String(text ?? '')
  for (const [key, value] of Object.entries(env)) {
    if (!value || value.length < 6) continue
    if (!/(TOKEN|SECRET|KEY|PASSWORD|PASSCODE|CREDENTIAL|AUTH)/i.test(key)) continue
    out = out.split(value).join('[REDACTED]')
  }
  out = out.replace(/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]+/g, '[REDACTED]')
  out = out.replace(/\b(?:aenv|trc)_[A-Za-z0-9_]+/g, '[REDACTED]')
  out = out.replace(/\b(?:sk|pk)-[A-Za-z0-9_-]{8,}/g, '[REDACTED]')
  out = out.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
  out = out.replace(/([?&](?:token|key|secret|password|access_token)=)[^&\s]+/gi, '$1[REDACTED]')
  return out.slice(0, 600)
}

function isState(value: unknown): value is AutoUpdateState {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    record.version === 1 &&
    typeof record.lastResult === 'string' &&
    typeof record.failedAttempts === 'number'
  )
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

function oneLine(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, ' ').trim()
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function parseChecksumManifest(
  text: string,
  sha: string,
): { kind: 'present'; expected: string } | { kind: 'missing' } | { kind: 'invalid'; detail: string } {
  const archiveName = `mcp-aio-${sha}.tar.gz`
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const match = /^(\S+)\s+\*?(.+)$/.exec(line)
    if (!match) continue
    const candidate = match[1]!
    const filename = match[2]!.trim()
    if (filename !== archiveName && filename !== `${sha}.tar.gz`) continue
    if (!/^[0-9a-fA-F]{64}$/.test(candidate)) {
      return { kind: 'invalid', detail: 'SHA256SUMS checksum is not 64 hex characters' }
    }
    return { kind: 'present', expected: candidate.toLowerCase() }
  }
  return { kind: 'missing' }
}

async function readBoundedBody(response: Response, declared: number, maxBytes: number): Promise<Buffer> {
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`tarball download is too large (declared ${declared} bytes, limit ${maxBytes} bytes)`)
  }
  if (Number.isFinite(declared) && declared === 0) {
    throw new Error('tarball download was empty')
  }
  const body = response.body
  if (!body) {
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > maxBytes) {
      throw new Error(`tarball download is too large (received more than ${maxBytes} bytes)`)
    }
    return buffer
  }
  const chunks: Buffer[] = []
  let total = 0
  const reader = body.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = Buffer.from(value)
      total += chunk.length
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new Error(`tarball download is too large (received more than ${maxBytes} bytes)`)
      }
      chunks.push(chunk)
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // The stream may already be closed or cancelled.
    }
  }
  return Buffer.concat(chunks, total)
}

async function resolveFreePort(): Promise<number> {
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

/** npm appends upgrade notices and a path to a staging log that is deleted on rollback. */
export function updateCommandError(stderr: string): string {
  const lines = stderr.split(/\r?\n/).filter(line => line.trim() &&
    !/^npm (?:notice\b|(?:error|ERR!) A complete log of this run)/i.test(line))
  const codes = lines.filter(line => /^npm (?:error|ERR!) (?:code|errno|syscall) /i.test(line))
  // The tail of a Node stack is often just closing braces and a version.
  const causes = lines.filter(line => /^\s*(?:(?:\w*Error|Caused by)(?: \[\w+\])?:|code: ['"][A-Z_]+['"])/.test(line))
  if (causes.length) return redactAutoUpdateText([...codes.slice(0, 3), ...causes.slice(0, 3)].join(' | '))
  const details = lines.filter(line => !codes.includes(line))
  return redactAutoUpdateText([...codes.slice(0, 3), ...details.slice(-3)].join(' | '))
}

async function defaultRunCommand(command: string, args: string[], cwd: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const env = command === 'npm' && args[0] === 'ci'
      ? { ...process.env, npm_config_maxsockets: '8', npm_config_fetch_timeout: '90000', npm_config_update_notifier: 'false' }
      : process.env
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-16384)
    })
    child.once('error', (error) => reject(new Error(`${command} failed to start: ${error.message}`)))
    child.once('close', (code, signal) => {
      if (code === 0) {
        resolve()
        return
      }
      const tail = updateCommandError(stderr)
      reject(new Error(`${command} ${args.join(' ')} exited ${code ?? signal ?? 'unknown'}${tail ? `: ${tail}` : ''}`))
    })
  })
}

async function defaultExtractTarball(archive: string, destination: string): Promise<void> {
  await mkdir(destination, { recursive: true })
  await defaultRunCommand('tar', ['-xzf', archive, '-C', destination, '--strip-components=1'], destination)
}

async function defaultHealthCheck(context: AutoUpdateHealthContext, timeoutMs: number): Promise<void> {
  const entry = join(context.versionDir, 'console', 'dist-server', 'server.mjs')
  if (!existsSync(entry)) throw new Error('built server entry is missing')
  const child = spawn(process.execPath, ['--enable-source-maps', '--max-old-space-size=192', entry], {
    cwd: join(context.versionDir, 'console'),
    env: {
      // Do not inherit live store overrides, credentials or scheduler settings.
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: context.home,
      USERPROFILE: context.home,
      TMPDIR: context.home,
      TEMP: context.home,
      TMP: context.home,
      AGENT_ENV_BIND_HOST: '127.0.0.1',
      AGENT_ENV_WORKSPACE_DIR: context.home,
      NODE_ENV: 'production',
      PORT: String(context.port),
      AGENT_ENV_HOME: context.home,
      AGENT_ENV_AUTO_UPDATE: '0',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-1000)
  })
  let exited: { code: number | null; signal: NodeJS.Signals | null } | null = null
  child.once('exit', (code, signal) => {
    exited = { code, signal }
  })
  const deadline = Date.now() + timeoutMs
  try {
    while (Date.now() < deadline) {
      const exitNow = exited as { code: number | null; signal: NodeJS.Signals | null } | null
      if (exitNow) {
        throw new Error(`new server exited before health check (${exitNow.code ?? exitNow.signal ?? 'unknown'})${stderr ? `: ${redactAutoUpdateText(stderr)}` : ''}`)
      }
      try {
        const response = await fetch(`http://127.0.0.1:${context.port}/api/health`, { signal: AbortSignal.timeout(2000) })
        if (response.ok) {
          const body = (await response.json()) as { ok?: unknown }
          if (body.ok === true) return
        }
      } catch {
        // Server still starting; poll again until the deadline.
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    throw new Error('new server did not answer /api/health in time')
  } finally {
    if (!exited) {
      child.kill('SIGTERM')
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL')
          resolve()
        }, 3000)
        child.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }
}

function parseMcpPayload(contentType: string, text: string): Record<string, unknown> | null {
  const candidates: string[] = []
  if (contentType.includes('text/event-stream')) {
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('data:')) candidates.push(line.slice(5).trim())
    }
  } else {
    candidates.push(text.trim())
  }
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      const parsed = JSON.parse(candidate) as unknown
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
    } catch {
      // Try the next event or leave the response invalid.
    }
  }
  return null
}

/** R395: after the switch, the new build must answer health and one real tool call. */
async function defaultPostSwitchWatch(context: AutoUpdateWatchContext, timeoutMs: number): Promise<void> {
  const entry = join(context.versionDir, 'console', 'dist-server', 'server.mjs')
  if (!existsSync(entry)) throw new Error('built server entry is missing')
  const tokens = new TokenStore(join(context.home, 'tokens.json'))
  await tokens.init()
  const created = await tokens.create({ label: 'auto-update-watch', role: 'agent', scopes: ['mcp:call'] })
  const child = spawn(process.execPath, ['--enable-source-maps', '--max-old-space-size=192', entry], {
    cwd: join(context.versionDir, 'console'),
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: context.home,
      USERPROFILE: context.home,
      TMPDIR: context.home,
      TEMP: context.home,
      TMP: context.home,
      AGENT_ENV_BIND_HOST: '127.0.0.1',
      AGENT_ENV_WORKSPACE_DIR: context.home,
      NODE_ENV: 'production',
      PORT: String(context.port),
      AGENT_ENV_HOME: context.home,
      AGENT_ENV_AUTO_UPDATE: '0',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-1000)
  })
  let exited: { code: number | null; signal: NodeJS.Signals | null } | null = null
  child.once('exit', (code, signal) => {
    exited = { code, signal }
  })
  const deadline = Date.now() + timeoutMs
  try {
    let healthy = false
    while (Date.now() < deadline) {
      const exitNow = exited as { code: number | null; signal: NodeJS.Signals | null } | null
      if (exitNow) {
        throw new Error(`new server exited before post-switch check (${exitNow.code ?? exitNow.signal ?? 'unknown'})${stderr ? `: ${redactAutoUpdateText(stderr)}` : ''}`)
      }
      try {
        const response = await fetch(`http://127.0.0.1:${context.port}/api/health`, { signal: AbortSignal.timeout(2000) })
        if (response.ok) {
          const body = (await response.json()) as { ok?: unknown }
          if (body.ok === true) {
            healthy = true
            break
          }
        }
      } catch {
        // Server still starting; poll again until the deadline.
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    if (!healthy) throw new Error('new server did not answer /api/health in time')
    const remaining = Math.max(1000, deadline - Date.now())
    await probeTaskList(`http://127.0.0.1:${context.port}`, created.token, remaining)
  } finally {
    if (!exited) {
      child.kill('SIGTERM')
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL')
          resolve()
        }, 3000)
        child.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }
}

/** R404: one real task_list call, the same check R395 uses after the switch. */
async function probeTaskList(baseUrl: string, token: string, timeoutMs: number): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${baseUrl}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/call',
        'Mcp-Name': 'task_list',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'task_list',
          arguments: {},
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'mcp-aio-auto-update', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
      signal: AbortSignal.timeout(Math.max(100, Math.min(5000, timeoutMs))),
    })
  } catch (error) {
    const detail = oneLine(error instanceof Error ? error.message : String(error))
    throw new Error(`tool call task_list failed: ${redactAutoUpdateText(detail)}`)
  }
  if (!response.ok) throw new Error(`tool call task_list failed: HTTP ${response.status}`)
  const text = await response.text().catch(() => '')
  const payload = parseMcpPayload(response.headers.get('content-type') ?? '', text)
  if (!payload) throw new Error('tool call task_list failed: invalid MCP response')
  const rpcError = payload.error as { message?: unknown } | undefined
  if (rpcError && typeof rpcError === 'object') {
    throw new Error(`tool call task_list failed: ${redactAutoUpdateText(oneLine(String(rpcError.message ?? 'JSON-RPC error')))}`)
  }
  const result = payload.result as { isError?: unknown; content?: Array<{ text?: string }> } | undefined
  if (!result || typeof result !== 'object') throw new Error('tool call task_list failed: missing result')
  if (result.isError === true) {
    const detail = (result.content ?? []).map((item) => item?.text ?? '').join(' ').trim()
    throw new Error(`tool call task_list failed: ${redactAutoUpdateText(oneLine(detail || 'tool returned an error'))}`)
  }
}

/** R404: health plus one real tool call against the serving build. */
async function probeServingBuild(baseUrl: string, token: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let healthy = false
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(2000) })
      if (response.ok) {
        const body = (await response.json()) as { ok?: unknown }
        if (body.ok === true) {
          healthy = true
          break
        }
      }
    } catch {
      // Server may still be starting; poll again until the deadline.
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(250, Math.max(10, timeoutMs / 20))))
  }
  if (!healthy) throw new Error('serving build did not answer /api/health in time')
  const remaining = Math.max(100, deadline - Date.now())
  await probeTaskList(baseUrl, token, remaining)
}

function normalizeState(parsed: AutoUpdateState): AutoUpdateState {
  const base = emptyAutoUpdateState()
  const state: AutoUpdateState = { ...base, ...parsed }
  if (typeof state.switching !== 'boolean') state.switching = false
  if (!state.failedShas || typeof state.failedShas !== 'object' || Array.isArray(state.failedShas)) state.failedShas = {}
  if (typeof state.watchdogRetries !== 'number') state.watchdogRetries = 0
  if (typeof state.watchdogRestarts !== 'number') state.watchdogRestarts = 0
  if (state.lastWatchdogEvent === undefined) state.lastWatchdogEvent = null
  if (state.watchdogReason === undefined) state.watchdogReason = null
  if (state.lastWatchdogAt === undefined) state.lastWatchdogAt = null
  if (state.watchdogNextCheckAt === undefined) state.watchdogNextCheckAt = null
  if (state.lastSourceUrl === undefined) state.lastSourceUrl = null
  if (state.lastExpectedSha256 === undefined) state.lastExpectedSha256 = null
  if (state.lastActualSha256 === undefined) state.lastActualSha256 = null
  if (state.lastChecksumStatus === undefined) state.lastChecksumStatus = null
  return state
}

function noteFailedSha(state: AutoUpdateState, sha: string | null, attempts: number): void {
  if (!sha || !SHA_RE.test(sha)) return
  state.failedShas = { ...(state.failedShas ?? {}), [sha]: attempts }
}

function versionDirFor(dir: string, sha: string | null): string | null {
  if (!sha || !SHA_RE.test(sha)) return null
  const candidate = join(dir, 'versions', sha)
  return existsSync(candidate) ? candidate : null
}

function servingEntryFor(versionDir: string | null): string {
  if (versionDir) {
    const entry = join(versionDir, 'console', 'dist-server', 'server.mjs')
    if (existsSync(entry)) return entry
  }
  const bundled = join(dirname(fileURLToPath(import.meta.url)), 'server.mjs')
  if (existsSync(bundled)) return bundled
  for (const candidate of [
    join(process.cwd(), 'dist-server', 'server.mjs'),
    join(process.cwd(), 'console', 'dist-server', 'server.mjs'),
  ]) {
    if (existsSync(candidate)) return candidate
  }
  return bundled
}

export class AutoUpdateManager {
  readonly config: AutoUpdateConfig
  readonly home: string
  private readonly deps: Required<Pick<AutoUpdateDeps, 'fetch' | 'runCommand' | 'extractTarball' | 'now' | 'log' | 'freePort'>> &
    AutoUpdateDeps
  private timer: NodeJS.Timeout | null = null
  private watchdogTimer: NodeJS.Timeout | null = null
  private watchdogGeneration: symbol | null = null
  private watchdogToken: { id: string; token: string } | null = null
  private running: Promise<AutoUpdateState> | null = null
  private scheduler: symbol | null = null
  private restartHandler?: (context: AutoUpdateRestartContext) => Promise<void> | void

  constructor(home: string, options: AutoUpdateDeps & { env?: NodeJS.ProcessEnv; config?: Partial<AutoUpdateConfig> } = {}) {
    const envConfig = readAutoUpdateConfig(options.env ?? process.env, home)
    this.home = home
    this.config = { ...envConfig, ...(options.config ?? {}) }
    this.deps = {
      ...options,
      fetch: options.fetch ?? globalThis.fetch,
      runCommand: options.runCommand ?? defaultRunCommand,
      extractTarball: options.extractTarball ?? defaultExtractTarball,
      now: options.now ?? (() => Date.now()),
      log: options.log ?? ((line) => process.stderr.write(`${line}\n`)),
      freePort: options.freePort ?? resolveFreePort,
    }
  }

  get statePath(): string {
    return join(this.config.dir, 'state.json')
  }

  get currentLink(): string {
    return join(this.config.dir, 'current')
  }

  setRestartHandler(handler: (context: AutoUpdateRestartContext) => Promise<void> | void): void {
    this.restartHandler = handler
  }

  async loadState(): Promise<AutoUpdateState> {
    try {
      const parsed = JSON.parse(await readFile(this.statePath, 'utf8')) as unknown
      if (isState(parsed)) return normalizeState(parsed)
    } catch {
      // Missing or unreadable state starts clean; it never trusts old fields.
    }
    return emptyAutoUpdateState()
  }

  private async saveState(state: AutoUpdateState): Promise<void> {
    await mkdir(this.config.dir, { recursive: true, mode: 0o700 })
    await writeJsonAtomic(this.statePath, state)
  }

  async snapshot(): Promise<AutoUpdateSnapshot> {
    const { version: _version, ...state } = await this.loadState()
    return {
      enabled: this.config.enabled,
      intervalHours: this.config.intervalHours,
      branch: this.config.branch,
      dir: this.config.dir,
      requireChecksum: this.config.requireChecksum,
      state: {
        ...state,
        reason: state.reason ? redactAutoUpdateText(state.reason) : null,
      },
    }
  }

  private async readCurrentSha(): Promise<string | null> {
    try {
      const target = await readlink(this.currentLink)
      const match = /(?:^|\/)([0-9a-f]{40})\/?$/.exec(target)
      return match ? match[1]! : null
    } catch {
      return null
    }
  }

  private async pointCurrentTo(sha: string): Promise<void> {
    await mkdir(join(this.config.dir, 'versions'), { recursive: true })
    const temp = join(this.config.dir, `.current-${randomBytes(6).toString('hex')}`)
    await symlink(`versions/${sha}`, temp)
    try {
      await rename(temp, this.currentLink)
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
  }

  private async rollbackLink(sha: string | null): Promise<void> {
    if (sha && SHA_RE.test(sha) && existsSync(join(this.config.dir, 'versions', sha))) {
      await this.pointCurrentTo(sha)
    } else {
      await rm(this.currentLink, { force: true })
    }
  }

  private intervalMs(): number {
    return Math.round(this.config.intervalHours * 3_600_000)
  }

  private logSafe(prefix: string, text: string): void {
    this.deps.log(`${prefix} ${redactAutoUpdateText(text)}`)
  }

  private async fetchOriginSha(): Promise<string> {
    const url = `${GITHUB_API}/repos/${AUTO_UPDATE_OWNER}/${AUTO_UPDATE_REPO}/commits/${encodeURIComponent(this.config.branch)}`
    const response = await this.deps.fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'mcp-aio-auto-update',
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) throw new Error(`GitHub commit check answered ${response.status}`)
    const body = (await response.json()) as { sha?: unknown }
    if (typeof body.sha !== 'string' || !SHA_RE.test(body.sha)) {
      throw new Error('GitHub commit check returned no valid SHA')
    }
    return body.sha
  }

  private async installDependencies(cwd: string, args: string[]): Promise<void> {
    try {
      await this.deps.runCommand('npm', args, cwd)
    } catch (error) {
      // Retry only transport failures, reusing verified tarballs from this staging directory.
      if (!(error instanceof Error) ||
          !/npm (?:error|ERR!) code (?:ECONNRESET|ETIMEDOUT|EAI_AGAIN|ERR_SOCKET_TIMEOUT)\b/i.test(error.message)) throw error
      await this.deps.runCommand('npm', [
        ...args, '--prefer-offline', '--maxsockets=2', '--fetch-timeout=90000',
      ], cwd)
    }
  }

  private async manifestTrustedKeys(): Promise<TrustedReleaseKey[]> {
    if (this.deps.manifest?.trustedKeys) return this.deps.manifest.trustedKeys
    const explicit = this.deps.manifest?.trustedKeysFile
    const candidates = explicit
      ? [explicit]
      : [join(process.cwd(), 'release-public-keys.json'), join(process.cwd(), '..', 'release-public-keys.json')]
    for (const path of candidates) {
      if (!explicit && !existsSync(path)) continue
      const keys = await loadTrustedReleaseKeys(path)
      if (keys.length > 0 || explicit) return keys
    }
    return []
  }

  private async fetchPublishedChecksum(
    sha: string,
  ): Promise<{ status: 'present'; expected: string } | { status: 'missing' } | { status: 'invalid'; detail: string }> {
    let response: Response
    try {
      response = await this.deps.fetch(GITHUB_RELEASES, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'mcp-aio-auto-update' },
        signal: AbortSignal.timeout(20_000),
      })
    } catch {
      return { status: 'missing' }
    }
    if (!response.ok) return { status: 'missing' }
    let releases: unknown
    try {
      releases = await response.json()
    } catch {
      return { status: 'missing' }
    }
    if (!Array.isArray(releases)) return { status: 'missing' }
    const archiveName = `mcp-aio-${sha}.tar.gz`
    const checksumUrls: string[] = []
    for (const release of releases) {
      if (!release || typeof release !== 'object') continue
      const assets = (release as { assets?: unknown }).assets
      if (!Array.isArray(assets)) continue
      for (const asset of assets) {
        if (!asset || typeof asset !== 'object') continue
        const name = (asset as { name?: unknown }).name
        const digest = (asset as { digest?: unknown }).digest
        const url = (asset as { browser_download_url?: unknown }).browser_download_url
        if (name === archiveName && typeof digest === 'string' && digest.trim()) {
          const match = /^sha256:([0-9a-fA-F]{64})$/.exec(digest.trim())
          if (!match) return { status: 'invalid', detail: 'release asset digest is not sha256:<64 hex>' }
          return { status: 'present', expected: match[1]!.toLowerCase() }
        }
        if ((name === 'SHA256SUMS' || name === `${archiveName}.sha256`) && typeof url === 'string') {
          checksumUrls.push(url)
        }
      }
    }
    for (const url of checksumUrls) {
      if (!url.startsWith('https://') && !LOOPBACK_HTTP_RE.test(url)) {
        return { status: 'invalid', detail: 'checksum URL must use HTTPS' }
      }
      let fileResponse: Response
      try {
        fileResponse = await this.deps.fetch(url, {
          headers: { 'User-Agent': 'mcp-aio-auto-update' },
          signal: AbortSignal.timeout(20_000),
        })
      } catch {
        continue
      }
      if (!fileResponse.ok) continue
      const text = await fileResponse.text().catch(() => '')
      const result = parseChecksumManifest(text, sha)
      if (result.kind === 'invalid') return { status: 'invalid', detail: result.detail }
      if (result.kind === 'present') return { status: 'present', expected: result.expected }
    }
    return { status: 'missing' }
  }

  private async fetchSignedManifest(sha: string): Promise<ReleaseManifest | null> {
    const configured = this.deps.manifest?.baseUrl
    const base = (configured ?? `${GITHUB_RAW}/${AUTO_UPDATE_OWNER}/${AUTO_UPDATE_REPO}/${sha}`).replace(/\/+$/, '')
    if (
      !base.startsWith('https://') &&
      !/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/.test(base)
    ) {
      throw new Error('release manifest URL must use HTTPS or loopback HTTP')
    }
    const fetchFile = (name: string): Promise<Response> =>
      this.deps.fetch(`${base}/${name}`, {
        headers: { 'User-Agent': 'mcp-aio-auto-update' },
        signal: AbortSignal.timeout(20_000),
      })
    const manifestResponse = await fetchFile(RELEASE_MANIFEST_FILE)
    if (manifestResponse.status === 404) {
      if (this.deps.manifest?.require) throw new Error('release manifest is missing (HTTP 404)')
      return null
    }
    if (!manifestResponse.ok) throw new Error(`release manifest download answered ${manifestResponse.status}`)
    const raw = await manifestResponse.text()
    const signatureResponse = await fetchFile(RELEASE_SIGNATURE_FILE)
    if (!signatureResponse.ok) {
      throw new Error(`release manifest signature download answered ${signatureResponse.status}`)
    }
    const signature = await signatureResponse.text()
    const trustedKeys = await this.manifestTrustedKeys()
    if (trustedKeys.length === 0) {
      throw new Error('MANIFEST_KEY_UNKNOWN: no trusted release public key is installed')
    }
    return verifyReleaseManifestSignature({
      raw,
      signature,
      trustedKeys,
      expectedCommit: sha,
      now: this.deps.now(),
    })
  }

  private async downloadAndPrepare(
    sha: string,
    onStage?: (stage: string) => void,
    onAttempt?: (attempt: AutoUpdateAttemptInfo) => void,
  ): Promise<{ versionDir: string; manifest: ReleaseManifest | null }> {
    if (!SHA_RE.test(sha)) throw new Error('refusing invalid SHA')
    const versionsDir = join(this.config.dir, 'versions')
    const tempDir = join(this.config.dir, 'tmp')
    const versionDir = join(versionsDir, sha)
    const archive = join(tempDir, `${sha}.tgz`)
    await mkdir(versionsDir, { recursive: true, mode: 0o700 })
    await mkdir(tempDir, { recursive: true, mode: 0o700 })
    await rm(archive, { force: true })

    const url = `${GITHUB_CODELOAD}/${AUTO_UPDATE_OWNER}/${AUTO_UPDATE_REPO}/tar.gz/${sha}`
    onAttempt?.({ sourceUrl: url, expectedSha256: null, actualSha256: null, checksumStatus: 'not_checked' })
    let response: Response
    try {
      response = await this.deps.fetch(url, {
        headers: { 'User-Agent': 'mcp-aio-auto-update' },
        // Large source archives can exceed two minutes on a busy host. Keep the
        // metadata deadline separate and bound the full archive transfer to five minutes.
        signal: AbortSignal.timeout(5 * 60_000),
      })
    } catch (error) {
      const detail = oneLine(error instanceof Error ? error.message : String(error))
      const cause = error instanceof Error && error.cause instanceof Error ? ` (${oneLine(error.cause.message)})` : ''
      throw new Error(`tarball download was incomplete or interrupted: ${detail}${cause}`)
    }
    if (!response.ok) throw new Error(`tarball download answered ${response.status}`)
    const declaredRaw = response.headers.get('content-length')
    const declared = declaredRaw === null ? Number.NaN : Number.parseInt(declaredRaw, 10)
    let bytes: Buffer
    try {
      bytes = await readBoundedBody(
        response,
        declared,
        this.deps.maxArchiveBytes ?? AUTO_UPDATE_MAX_ARCHIVE_BYTES,
      )
    } catch (error) {
      const detail = oneLine(error instanceof Error ? error.message : String(error))
      if (detail.startsWith('tarball download')) throw error
      const size = Number.isFinite(declared) ? ` (declared ${declared} bytes)` : ''
      throw new Error(`tarball download was incomplete${size}: ${detail}`)
    }
    if (bytes.length === 0) throw new Error('tarball download was empty')
    if (Number.isFinite(declared) && declared > 0 && bytes.length !== declared) {
      throw new Error(`tarball download was incomplete (received ${bytes.length} of ${declared} bytes)`)
    }
    const staging = join(tempDir, `${sha}-src`)
    try {
      await rm(staging, { recursive: true, force: true })
      await writeFile(archive, bytes, { mode: 0o600 })
      const actualSha256 = sha256Hex(bytes)
      const published = await this.fetchPublishedChecksum(sha)
      if (published.status === 'invalid') {
        onAttempt?.({ sourceUrl: url, expectedSha256: null, actualSha256, checksumStatus: 'invalid' })
        throw new Error(`published sha256 checksum is invalid: ${published.detail}`)
      }
      if (published.status === 'missing') {
        onAttempt?.({ sourceUrl: url, expectedSha256: null, actualSha256, checksumStatus: 'missing' })
        if (this.config.requireChecksum) {
          throw new Error(`no published sha256 checksum for ${sha} (strict mode)`)
        }
        this.logSafe('[auto-update]', `no sha256 checksum published for ${sha}; checksum not verified (compatible mode)`)
      } else {
        const expected = published.expected
        if (!SHA256_RE.test(expected)) {
          onAttempt?.({ sourceUrl: url, expectedSha256: null, actualSha256, checksumStatus: 'invalid' })
          throw new Error('published sha256 checksum is not 64 hex characters')
        }
        if (actualSha256 !== expected) {
          onAttempt?.({ sourceUrl: url, expectedSha256: expected, actualSha256, checksumStatus: 'mismatch' })
          await rm(archive, { force: true })
          throw new Error(`tarball sha256 mismatch (expected ${expected}, got ${actualSha256})`)
        }
        onAttempt?.({ sourceUrl: url, expectedSha256: expected, actualSha256, checksumStatus: 'matched' })
      }
      await mkdir(staging, { recursive: true })
      try {
        await this.deps.extractTarball(archive, staging)
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        throw new Error(`tarball archive is incomplete or unreadable: ${oneLine(detail)}`)
      }
      const packageJson = join(staging, 'console', 'package.json')
      const rootPackageJson = join(staging, 'package.json')
      if (!existsSync(packageJson) || !existsSync(rootPackageJson)) {
        throw new Error('downloaded archive is not the mcp-aio repository')
      }
      onStage?.('manifest')
      const manifest = await this.fetchSignedManifest(sha)
      if (manifest) {
        await verifyManifestPackageVersions(staging, manifest)
        await verifyReleaseTree(staging, manifest, { checkUnlisted: true })
      } else {
        this.logSafe('[auto-update]', `no signed manifest published for ${sha}; using the HTTPS archive and health check`)
      }
      onStage?.('build')
      const consoleDir = join(staging, 'console')
      await this.installDependencies(consoleDir, ['ci', '--include=dev', '--no-audit', '--no-fund'])
      await this.deps.runCommand('npm', ['run', 'build'], consoleDir)
      if (!existsSync(join(staging, 'console', 'dist-server', 'server.mjs'))) {
        throw new Error('build finished without console/dist-server/server.mjs')
      }
      if (manifest) {
        onStage?.('manifest')
        await verifyReleaseTree(staging, manifest, { checkUnlisted: false })
      }
      // A failed probe must leave both the live version and any cached
      // rollback build intact. Probe while the candidate is still temporary.
      onStage?.('health')
      await this.verifyVersion(staging)
      onStage?.('publish')
      // An external supervisor can change the link while npm is running.
      if ((await this.readCurrentSha()) === sha && existsSync(versionDir)) {
        throw new Error('refusing to replace the active version')
      }
      await rm(versionDir, { recursive: true, force: true })
      await rename(staging, versionDir)
      return { versionDir, manifest }
    } finally {
      try {
        await rm(archive, { force: true })
      } finally {
        await rm(staging, { recursive: true, force: true })
      }
    }
  }

  private async verifyVersion(versionDir: string): Promise<void> {
    const tmp = join(this.config.dir, 'tmp')
    await mkdir(tmp, { recursive: true, mode: 0o700 })
    const home = await mkdtemp(join(tmp, 'probe-'))
    try {
      const context = { versionDir, port: await this.deps.freePort(), home }
      if (this.deps.healthCheck) await this.deps.healthCheck(context)
      else await defaultHealthCheck(context, this.deps.healthTimeoutMs ?? 30_000)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 5 })
    }
  }

  private async watchVersion(versionDir: string, sha: string, previousSha: string | null): Promise<void> {
    const tmp = join(this.config.dir, 'tmp')
    await mkdir(tmp, { recursive: true, mode: 0o700 })
    const home = await mkdtemp(join(tmp, 'watch-'))
    try {
      const context = { versionDir, sha, previousSha, port: await this.deps.freePort(), home }
      if (this.deps.watch) await this.deps.watch(context)
      else await defaultPostSwitchWatch(context, this.deps.watchTimeoutMs ?? 10_000)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 5 })
    }
  }

  /**
   * One check-and-update pass. Returns the new state; never throws for an
   * expected remote/build failure, because the failure is recorded instead.
   */
  checkOnce(): Promise<AutoUpdateState> {
    this.running ??= this.performCheck().finally(() => { this.running = null })
    return this.running
  }

  private get lockDir(): string {
    return join(this.config.dir, '.locks')
  }

  private async performCheck(): Promise<AutoUpdateState> {
    return withLock(this.lockDir, AUTO_UPDATE_LOCK_NAME, () => this.performCheckLocked(), {
      timeoutMs: this.deps.lockTimeoutMs ?? AUTO_UPDATE_LOCK_TIMEOUT_MS,
    })
  }

  private async performCheckLocked(): Promise<AutoUpdateState> {
    const state = await this.loadState()
    if (!this.config.enabled) return state
    const now = this.deps.now()
    const nowIso = new Date(now).toISOString()
    state.lastCheckAt = nowIso
    state.updatedAt = nowIso
    state.nextCheckAt = new Date(now + this.intervalMs()).toISOString()
    state.lastSourceUrl = null
    state.lastExpectedSha256 = null
    state.lastActualSha256 = null
    state.lastChecksumStatus = null

    let sha: string
    try {
      sha = await this.fetchOriginSha()
    } catch (error) {
      state.lastResult = 'failure'
      state.reason = redactAutoUpdateText(`github check failed: ${error instanceof Error ? error.message : String(error)}`)
      await this.saveState(state)
      this.logSafe('[auto-update]', state.reason)
      return state
    }

    state.foundSha = sha
    // The link can outlive a lost state file. A pending switch still needs
    // markBooted(), so never acknowledge its success from a periodic check.
    const linkedSha = await this.readCurrentSha()
    const previousSha = linkedSha ?? state.currentSha
    if (previousSha === sha && versionDirFor(this.config.dir, sha)) {
      if (!state.pendingSha && !state.switching) state.currentSha = previousSha
      state.lastResult = 'idle'
      state.reason = 'up_to_date'
      await this.saveState(state)
      return state
    }
    if (state.failedSha === sha && state.failedAttempts >= AUTO_UPDATE_MAX_ATTEMPTS) {
      state.lastResult = 'failure'
      state.reason = 'attempt_limit_reached'
      await this.saveState(state)
      this.logSafe('[auto-update]', `update refused: attempt limit reached for ${sha}; old version kept`)
      return state
    }
    if (state.failedSha === sha && state.retryAfterAt && now < Date.parse(state.retryAfterAt)) {
      state.lastResult = 'idle'
      state.reason = 'backoff'
      await this.saveState(state)
      this.logSafe('[auto-update]', `update skipped: waiting until ${state.retryAfterAt} before retrying ${sha}`)
      return state
    }

    const previousAssetsSha = state.previousSha
    let switched = false
    let stage = 'download'
    const attempt: AutoUpdateAttemptInfo = {
      sourceUrl: null,
      expectedSha256: null,
      actualSha256: null,
      checksumStatus: null,
    }
    const noteAttempt = (info: AutoUpdateAttemptInfo): void => {
      Object.assign(attempt, info)
    }
    const applyAttempt = (): void => {
      state.lastSourceUrl = attempt.sourceUrl
      state.lastExpectedSha256 = attempt.expectedSha256
      state.lastActualSha256 = attempt.actualSha256
      state.lastChecksumStatus = attempt.checksumStatus
    }
    try {
      const { versionDir } = await this.downloadAndPrepare(sha, (next) => { stage = next }, noteAttempt)
      stage = 'switch'
      // R404: tell the watchdog that this replacement is intentional.
      state.switching = true
      state.updatedAt = new Date(this.deps.now()).toISOString()
      await this.saveState(state)
      await this.pointCurrentTo(sha)
      switched = true
      state.rollbackAssetsSha = previousAssetsSha
      state.pendingSha = sha
      state.previousSha = previousSha
      state.currentSha = previousSha
      await this.saveState(state)

      // R395: current already points at the new build. Watch it for a short
      // window: health check plus one real tool call. On failure the catch
      // below restores the previous build and restarts it.
      stage = 'watch'
      await this.watchVersion(versionDir, sha, previousSha)

      stage = 'restart'
      const handler = this.deps.restart ?? this.restartHandler
      if (!handler) throw new Error('no restart handler is registered')
      await handler({ versionDir, sha, previousSha })

      // In production a successful restart exits this process and the next
      // boot calls markBooted(). Tests and supervisors that return here get
      // the same final state immediately.
      state.currentSha = sha
      state.lastSuccessSha = sha
      state.previousSha = previousSha
      delete state.rollbackAssetsSha
      state.pendingSha = null
      state.switching = false
      state.lastResult = 'success'
      state.reason = 'updated'
      state.failedSha = null
      state.failedAttempts = 0
      state.retryAfterAt = null
      applyAttempt()
      state.updatedAt = new Date(this.deps.now()).toISOString()
      await this.saveState(state)
      this.logSafe('[auto-update]', `updated to ${sha}`)
      return state
    } catch (error) {
      if (switched) await this.rollbackLink(previousSha)
      applyAttempt()
      const detail = oneLine(error instanceof Error ? error.message : String(error))
      const watchRollback = switched && stage === 'watch'
      const reason = watchRollback
        ? redactAutoUpdateText(`watch failed: ${detail}; rolled back to ${previousSha ?? 'previous version'}; old version kept`)
        : redactAutoUpdateText(`${stage} failed: ${detail}; old version kept`)
      const previousFailedSha = state.failedSha
      const previousFailedAttempts = state.failedAttempts
      state.currentSha = switched ? previousSha : (previousSha ?? state.currentSha)
      state.previousSha = previousAssetsSha
      delete state.rollbackAssetsSha
      state.pendingSha = null
      state.switching = false
      state.lastResult = 'rollback'
      state.reason = reason
      state.failedSha = sha
      // A build that broke after the switch is not retried in a loop.
      state.failedAttempts = watchRollback
        ? AUTO_UPDATE_MAX_ATTEMPTS
        : previousFailedSha === sha ? previousFailedAttempts + 1 : 1
      noteFailedSha(state, sha, state.failedAttempts)
      state.retryAfterAt = new Date(this.deps.now() + this.intervalMs()).toISOString()
      state.nextCheckAt = state.retryAfterAt
      state.updatedAt = new Date(this.deps.now()).toISOString()
      await this.saveState(state)
      this.logSafe('[auto-update]', reason)
      if (watchRollback && previousSha && SHA_RE.test(previousSha)) {
        const previousDir = join(this.config.dir, 'versions', previousSha)
        const handler = this.deps.restart ?? this.restartHandler
        if (existsSync(previousDir) && handler) {
          try {
            await handler({ versionDir: previousDir, sha: previousSha, previousSha: null })
          } catch (restartError) {
            const restartDetail = oneLine(restartError instanceof Error ? restartError.message : String(restartError))
            this.logSafe('[auto-update]', `previous version restart failed: ${restartDetail}`)
          }
        }
      }
      return state
    }
  }

  /**
   * Called after the HTTP server is listening. A pending update becomes the
   * recorded current version only after the new process actually boots.
   */
  async markBooted(): Promise<void> {
    if (!existsSync(this.statePath)) return
    const state = await this.loadState()
    if (!state.pendingSha) return
    const active = await this.readCurrentSha()
    if (active !== state.pendingSha) return
    state.currentSha = state.pendingSha
    state.lastSuccessSha = state.pendingSha
    delete state.rollbackAssetsSha
    state.pendingSha = null
    state.switching = false
    state.lastResult = 'success'
    state.reason = 'updated'
    state.failedSha = null
    state.failedAttempts = 0
    state.retryAfterAt = null
    state.updatedAt = new Date(this.deps.now()).toISOString()
    await this.saveState(state)
  }

  private watchdogIntervalMs(): number {
    return this.deps.watchdogIntervalMs ?? AUTO_UPDATE_WATCHDOG_INTERVAL_MS
  }

  private watchdogPort(): number {
    if (this.deps.watchdogPort !== undefined) return this.deps.watchdogPort
    const parsed = Number.parseInt(process.env.PORT ?? '3000', 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 3000
  }

  private rollbackTarget(state: AutoUpdateState, currentSha: string | null): string | null {
    const available = (sha: unknown): sha is string =>
      typeof sha === 'string' && SHA_RE.test(sha) && sha !== currentSha && versionDirFor(this.config.dir, sha) !== null
    for (const candidate of [state.previousSha, state.lastSuccessSha]) {
      if (available(candidate)) return candidate
    }
    return null
  }

  private async ensureWatchdogToken(): Promise<string> {
    if (this.watchdogToken) return this.watchdogToken.token
    const tokens = new TokenStore(join(this.home, 'tokens.json'))
    await tokens.init()
    const created = await tokens.create({ label: 'auto-update-watchdog', role: 'agent', scopes: ['mcp:call'] })
    this.watchdogToken = { id: created.record.id, token: created.token }
    return created.token
  }

  private async releaseWatchdogToken(): Promise<void> {
    const held = this.watchdogToken
    this.watchdogToken = null
    if (!held) return
    try {
      const tokens = new TokenStore(join(this.home, 'tokens.json'))
      await tokens.init()
      await tokens.revoke(held.id)
    } catch {
      // Best effort cleanup only.
    }
  }

  /**
   * R404: one watchdog check. Takes the updater lock without waiting. When the
   * lock is held it does nothing and returns `lock_held`.
   */
  async watchdogOnce(): Promise<'ok' | 'restart' | 'rollback' | 'skipped' | 'lock_held'> {
    try {
      const result = await tryWithLock(this.lockDir, AUTO_UPDATE_LOCK_NAME, () => this.performWatchdogLocked(), { timeoutMs: 0 })
      return result.acquired ? result.value : 'lock_held'
    } catch (error) {
      if (error instanceof LockTimeoutError) return 'lock_held'
      throw error
    }
  }

  private async performWatchdogLocked(): Promise<'ok' | 'restart' | 'rollback' | 'skipped'> {
    const state = await this.loadState()
    const now = this.deps.now()
    const nowIso = new Date(now).toISOString()
    const interval = this.watchdogIntervalMs()
    if (state.switching) {
      state.lastWatchdogEvent = 'watchdog_skipped'
      state.watchdogReason = 'update switch in progress'
      state.lastWatchdogAt = nowIso
      state.watchdogNextCheckAt = new Date(now + interval).toISOString()
      state.updatedAt = nowIso
      await this.saveState(state)
      this.logSafe('[auto-update]', 'watchdog skipped: update switch in progress')
      return 'skipped'
    }
    const currentSha = (await this.readCurrentSha()) ?? state.currentSha
    const currentDir = versionDirFor(this.config.dir, currentSha)
    const previousCandidate = typeof state.previousSha === 'string' && SHA_RE.test(state.previousSha) ? state.previousSha : null
    const timeout = this.deps.watchdogTimeoutMs ?? AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS
    const maxRetries = Math.max(0, this.deps.watchdogRetries ?? AUTO_UPDATE_WATCHDOG_MAX_RESTARTS)
    const baseBackoff = Math.max(0, this.deps.watchdogBackoffMs ?? AUTO_UPDATE_WATCHDOG_BACKOFF_MS)
    const sleep = this.deps.watchdogSleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    const handler = this.deps.watchdogRestart ?? this.deps.restart ?? this.restartHandler
    const probe = async (): Promise<void> => {
      if (this.deps.watchdogProbe) {
        await this.deps.watchdogProbe({
          versionDir: currentDir, sha: currentSha, previousSha: previousCandidate,
          port: this.watchdogPort(), home: this.home, timeoutMs: timeout,
        })
        return
      }
      const token = await this.ensureWatchdogToken()
      await probeServingBuild(`http://127.0.0.1:${this.watchdogPort()}`, token, timeout)
    }
    const nextCheck = (at: number): string => new Date(at + interval).toISOString()
    let failureDetail = ''
    try {
      await probe()
    } catch (error) {
      failureDetail = redactAutoUpdateText(oneLine(error instanceof Error ? error.message : String(error)))
      while (true) {
        const retries = typeof state.watchdogRetries === 'number' ? state.watchdogRetries : 0
        if (retries >= maxRetries) break
        const attempt = retries + 1
        state.watchdogRetries = attempt
        state.watchdogRestarts = (state.watchdogRestarts ?? 0) + 1
        state.lastWatchdogEvent = 'watchdog_restart'
        state.watchdogReason = redactAutoUpdateText(
          `watchdog failed: ${failureDetail}; restarted ${currentSha ?? 'current version'} (attempt ${attempt}/${maxRetries})`,
        )
        state.lastWatchdogAt = new Date(this.deps.now()).toISOString()
        state.watchdogNextCheckAt = new Date(this.deps.now() + baseBackoff * attempt).toISOString()
        state.updatedAt = state.lastWatchdogAt
        await this.saveState(state)
        this.logSafe('[auto-update]', state.watchdogReason)
        if (baseBackoff > 0) await sleep(baseBackoff * attempt)
        if (handler) {
          try {
            await handler({ versionDir: currentDir ?? '', sha: currentSha ?? '', previousSha: previousCandidate })
          } catch (restartError) {
            const restartDetail = oneLine(restartError instanceof Error ? restartError.message : String(restartError))
            failureDetail = redactAutoUpdateText(`${failureDetail}; restart failed: ${restartDetail}`)
          }
        } else {
          failureDetail = `${failureDetail}; no restart handler is registered`
        }
        if (baseBackoff > 0) await sleep(baseBackoff)
        try {
          await probe()
          state.watchdogRetries = 0
          state.lastWatchdogAt = new Date(this.deps.now()).toISOString()
          state.watchdogNextCheckAt = nextCheck(this.deps.now())
          state.updatedAt = state.lastWatchdogAt
          await this.saveState(state)
          this.logSafe('[auto-update]', `watchdog restarted ${currentSha ?? 'current version'}; serving build answers again`)
          return 'restart'
        } catch (retryError) {
          failureDetail = redactAutoUpdateText(oneLine(retryError instanceof Error ? retryError.message : String(retryError)))
        }
      }
    }
    if (failureDetail) {
      const target = this.rollbackTarget(state, currentSha)
      const rollbackAssetsSha = state.rollbackAssetsSha
      if (target) await this.pointCurrentTo(target)
      state.currentSha = target ?? currentSha
      state.previousSha = target
        ? (rollbackAssetsSha && rollbackAssetsSha !== target && versionDirFor(this.config.dir, rollbackAssetsSha)
            ? rollbackAssetsSha
            : previousCandidate && previousCandidate !== target ? previousCandidate : null)
        : state.previousSha ?? null
      if (target) state.lastSuccessSha = target
      state.pendingSha = null
      state.switching = false
      delete state.rollbackAssetsSha
      const failedSha = currentSha && SHA_RE.test(currentSha) ? currentSha : state.failedSha
      if (target && failedSha && failedSha !== target) {
        state.failedSha = failedSha
        state.failedAttempts = AUTO_UPDATE_MAX_ATTEMPTS
        noteFailedSha(state, failedSha, AUTO_UPDATE_MAX_ATTEMPTS)
      }
      const reason = redactAutoUpdateText(
        `watchdog failed: ${failureDetail}; restarted ${maxRetries} times; ` +
        (target ? `rolled back to ${target}; old version kept` : 'no previous good build is available'),
      )
      const at = this.deps.now()
      state.lastWatchdogEvent = 'watchdog_rollback'
      state.watchdogReason = reason
      state.lastWatchdogAt = new Date(at).toISOString()
      state.watchdogNextCheckAt = nextCheck(at)
      state.watchdogRetries = 0
      state.lastResult = 'rollback'
      state.reason = reason
      if (target) {
        const retryAfterAt = new Date(at + this.intervalMs()).toISOString()
        state.retryAfterAt = retryAfterAt
        state.nextCheckAt = retryAfterAt
      }
      state.updatedAt = new Date(at).toISOString()
      await this.saveState(state)
      this.logSafe('[auto-update]', reason)
      if (target && handler) {
        const targetDir = versionDirFor(this.config.dir, target)
        if (targetDir) {
          try {
            await handler({ versionDir: targetDir, sha: target, previousSha: null })
          } catch (restartError) {
            const restartDetail = oneLine(restartError instanceof Error ? restartError.message : String(restartError))
            this.logSafe('[auto-update]', `previous version restart failed: ${restartDetail}`)
          }
        }
      }
      return 'rollback'
    }
    state.lastWatchdogAt = nowIso
    state.watchdogNextCheckAt = nextCheck(now)
    state.watchdogRetries = 0
    if (!state.lastWatchdogEvent) {
      state.lastWatchdogEvent = 'watchdog_ok'
      state.watchdogReason = null
    }
    state.updatedAt = nowIso
    await this.saveState(state)
    return 'ok'
  }

  start(): void {
    if (!this.config.enabled || this.scheduler) return
    const generation = Symbol()
    this.scheduler = generation
    const schedule = (delayMs: number) => {
      if (this.scheduler !== generation) return
      this.timer = setTimeout(() => {
        this.timer = null
        void this.checkOnce().then((state) => {
          // A build may take minutes. Use the deadline already shown to the operator.
          const remaining = Date.parse(state.nextCheckAt ?? '') - this.deps.now()
          schedule(remaining > 0 ? Math.min(remaining, this.intervalMs()) : this.intervalMs())
        }).catch((error) => {
          this.logSafe('[auto-update]', `scheduler error: ${error instanceof Error ? error.message : String(error)}`)
          schedule(this.intervalMs())
        })
      }, Math.max(0, delayMs))
      this.timer.unref?.()
    }
    void this.loadState().then((state) => {
      const remaining = Date.parse(state.nextCheckAt ?? '') - this.deps.now()
      schedule(Math.min(remaining > 0 ? remaining : (this.deps.initialDelayMs ?? 60_000), this.intervalMs()))
    })

    // R404: the serving build is checked on its own short interval.
    const watchdogGeneration = Symbol()
    this.watchdogGeneration = watchdogGeneration
    const scheduleWatch = (delayMs: number) => {
      if (this.watchdogGeneration !== watchdogGeneration) return
      this.watchdogTimer = setTimeout(() => {
        this.watchdogTimer = null
        void this.watchdogOnce().then((result) => {
          if (result === 'lock_held') this.logSafe('[auto-update]', 'watchdog skipped: update lock is held')
          scheduleWatch(this.watchdogIntervalMs())
        }).catch((error) => {
          this.logSafe('[auto-update]', `watchdog error: ${error instanceof Error ? error.message : String(error)}`)
          scheduleWatch(this.watchdogIntervalMs())
        })
      }, Math.max(0, delayMs))
      this.watchdogTimer.unref?.()
    }
    scheduleWatch(this.watchdogIntervalMs())
  }

  stop(): void {
    this.scheduler = null
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.watchdogGeneration = null
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer)
    this.watchdogTimer = null
    void this.releaseWatchdogToken()
  }
}

export interface UpdateWatchCommandOptions {
  home?: string
  env?: NodeJS.ProcessEnv
  stdout?: (text: string) => void
  stderr?: (text: string) => void
  port?: number
}

/**
 * R404: `mcp-aio update --watch`. Runs the serving build as a child process in
 * the foreground and checks it on the watchdog interval. A held update lock
 * makes it exit clean without starting a second build.
 */
export async function runUpdateWatchCommand(options: UpdateWatchCommandOptions = {}): Promise<number> {
  const env = options.env ?? process.env
  const home = options.home ?? (env.AGENT_ENV_HOME?.trim() || join(homedir(), '.agent-env'))
  const config = readAutoUpdateConfig(env, home)
  const dir = config.dir
  const lockDir = join(dir, '.locks')
  const log = options.stderr ?? ((text: string) => process.stderr.write(text))
  const port = options.port ?? (() => {
    const parsed = Number.parseInt(env.PORT ?? '3000', 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 3000
  })()
  void (options.stdout ?? ((text: string) => process.stdout.write(text)))
  let child: ReturnType<typeof spawn> | null = null
  let stopping = false
  let wake: (() => void) | null = null

  const readLinkSha = async (): Promise<string | null> => {
    try {
      const match = /(?:^|\/)([0-9a-f]{40})\/?$/.exec(await readlink(join(dir, 'current')))
      return match ? match[1]! : null
    } catch {
      return null
    }
  }

  const stopChild = async (): Promise<void> => {
    const current = child
    child = null
    if (!current || current.exitCode !== null || current.killed) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        current.kill('SIGKILL')
        resolve()
      }, 3000)
      current.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      current.kill('SIGTERM')
    })
  }

  const spawnServing = (versionDir: string | null): void => {
    let entry = servingEntryFor(versionDir)
    let cwd = versionDir ? join(versionDir, 'console') : process.cwd()
    if (versionDir && !existsSync(join(versionDir, 'console', 'dist-server', 'server.mjs'))) {
      entry = servingEntryFor(null)
      cwd = process.cwd()
    }
    if (!existsSync(entry)) throw new Error(`serving build entry is missing: ${entry}`)
    const spawned = spawn(
      process.execPath,
      ['--enable-source-maps', '--max-old-space-size=192', entry],
      { cwd, env: { ...env, PORT: String(port) }, stdio: 'inherit' },
    )
    child = spawned
    spawned.once('exit', (code) => {
      if (child === spawned) child = null
      if (!stopping && code === 75) {
        void (async () => {
          try {
            spawnServing(versionDirFor(dir, await readLinkSha()))
          } catch (error) {
            log(`[auto-update] watchdog restart failed: ${oneLine(error instanceof Error ? error.message : String(error))}\n`)
          }
        })()
      }
    })
    spawned.once('error', (error) => {
      if (child === spawned) child = null
      log(`[auto-update] watchdog child error: ${oneLine(error.message)}\n`)
    })
  }

  const startup = await tryWithLock(lockDir, AUTO_UPDATE_LOCK_NAME, async () => {
    spawnServing(versionDirFor(dir, await readLinkSha()))
  }, { timeoutMs: 0 })
  if (!startup.acquired) {
    log('[auto-update] watchdog: update lock is held; exiting clean\n')
    return 0
  }

  const manager = new AutoUpdateManager(home, {
    env,
    log,
    watchdogPort: port,
    watchdogRestart: async ({ versionDir, sha }) => {
      await stopChild()
      spawnServing(versionDir || versionDirFor(dir, sha))
    },
  })

  const onSignal = (): void => {
    stopping = true
    wake?.()
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  try {
    while (!stopping) {
      let result: Awaited<ReturnType<AutoUpdateManager['watchdogOnce']>>
      try {
        result = await manager.watchdogOnce()
      } catch (error) {
        log(`[auto-update] watchdog error: ${oneLine(error instanceof Error ? error.message : String(error))}\n`)
        result = 'ok'
      }
      if (result === 'lock_held') log('[auto-update] watchdog skipped: update lock is held\n')
      if (stopping) break
      await new Promise<void>((resolve) => {
        const done = (): void => {
          clearTimeout(timer)
          wake = null
          resolve()
        }
        const timer = setTimeout(done, AUTO_UPDATE_WATCHDOG_INTERVAL_MS)
        wake = done
      })
    }
  } finally {
    stopping = true
    process.removeListener('SIGINT', onSignal)
    process.removeListener('SIGTERM', onSignal)
    await stopChild()
    manager.stop()
  }
  return 0
}

