/**
 * Runs one sandbox task and says what happened, with a code that does not
 * change between releases.
 *
 * Two backends. `directory` runs the command as a child process with a scrubbed
 * environment, resource limits from `ulimit` and the sandbox directory as home.
 * `container` runs it inside `docker run` with no host mount but the sandbox
 * directory, no capabilities, a memory cap, a PID cap and no network unless the
 * allowlist says otherwise. A backend that cannot run — no Docker daemon, no
 * image — is a refusal with `SANDBOX_BACKEND_UNAVAILABLE`, never a success.
 *
 * Per-task secrets are injected into this run only: they go to the child
 * environment (directory) or to a 0600 env file that is removed after the run
 * (container). They never enter argv, the ledger or the reply, and every output
 * is scrubbed with their values before it is stored.
 */
import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix, relative, sep } from 'node:path'
import { randomBytes } from 'node:crypto'

import { runDocker, engineInfo } from '../lib/docker.js'
import { safeHead } from '../lib/text-safety.js'
import { currentBudgetSignal } from '../lib/resilience.js'
import { ensureDir } from '../lib/fsx.js'
import type { EgressPolicy } from './egress.js'

export type SandboxErrorCode =
  | 'SANDBOX_BACKEND_UNAVAILABLE'
  | 'SANDBOX_TIMEOUT'
  | 'SANDBOX_MEMORY_LIMIT'
  | 'SANDBOX_CPU_LIMIT'
  | 'SANDBOX_OUTPUT_LIMIT'
  | 'SANDBOX_EGRESS_DENIED'
  | 'SANDBOX_SECRET_MISSING'
  | 'SANDBOX_COMMAND_BLOCKED'
  | 'SANDBOX_DOCKER_ERROR'

export interface SandboxLimits {
  timeoutMs: number
  maxMemoryMb: number
  maxCpuSeconds: number
  maxOutputBytes: number
}

export interface SandboxRunInput {
  backend: 'directory' | 'container'
  command: string
  cwd: string
  rootDir: string
  limits: SandboxLimits
  secrets: Record<string, string>
  secretNames: string[]
  egress: EgressPolicy
  dockerBinary: string
  dockerImage: string
  shell: string
  /** Proxy URL handed to the run when the egress policy is an allowlist. */
  proxyUrl?: string | null
}

export interface SandboxRunResult {
  ok: boolean
  backend: 'directory' | 'container'
  exitCode: number | null
  signal: string | null
  timedOut: boolean
  durationMs: number
  stdout: string
  stderr: string
  truncated: boolean
  stdoutTruncated: boolean
  stderrTruncated: boolean
  errorCode: SandboxErrorCode | null
  errorMessage: string | null
  limitHit: 'time' | 'memory' | 'cpu' | 'output' | null
  secretNames: string[]
}

const MEMORY_PATTERN =
  /(out of memory|heap out of memory|Cannot allocate memory|Array buffer allocation failed|allocation failed|bad_alloc|std::bad_alloc)/i

/**
 * Which limit the exit explains, if any. A shell reports both a CPU limit and
 * an OOM kill as "Killed", so the CPU case is read from the clock: the kernel
 * sends SIGXCPU after the limit, which is why the run lasts about that long and
 * ends far before the wall-clock timeout.
 */
export function limitFromExit(
  exitCode: number | null,
  signal: string | null,
  stderr: string,
  elapsedMs = 0,
  maxCpuSeconds = 0,
): 'memory' | 'cpu' | null {
  if (MEMORY_PATTERN.test(stderr)) return 'memory'
  const killed = signal === 'SIGXCPU' || signal === 'SIGKILL' || exitCode === 152 || exitCode === 24 || exitCode === 137
  if (!killed) return null
  if (signal === 'SIGXCPU' || exitCode === 152 || exitCode === 24) return 'cpu'
  if (maxCpuSeconds > 0 && elapsedMs >= maxCpuSeconds * 800) return 'cpu'
  return 'memory'
}

/**
 * `ulimit` wrapper: the limit is in force for the shell and every child.
 *
 * `ulimit -v` counts virtual address space, and a runtime such as Node reserves
 * several times the heap it uses. The cap therefore allows headroom over the
 * nominal memory limit, and the heap itself is capped with
 * `--max-old-space-size`, so a run is stopped for using memory, not for being
 * a 64-bit process. Inside a container the memory limit is a cgroup, which
 * counts what is used rather than what is reserved, so the virtual cap is left
 * off there: `--memory` already stops the run.
 */
export function buildLimitWrapper(command: string, limits: SandboxLimits, memoryLimit = true): string {
  const virtualKb = Math.max(32, limits.maxMemoryMb) * 4 * 1024
  const cpu = Math.max(1, limits.maxCpuSeconds)
  const memoryLine = memoryLimit ? [`ulimit -v ${virtualKb} 2>/dev/null || true`] : []
  return [
    `ulimit -t ${cpu} 2>/dev/null || true`,
    ...memoryLine,
    `ulimit -f 262144 2>/dev/null || true`,
    `exec sh -c ${shellQuote(command)}`,
  ].join('; ')
}

export function shellQuote(value: string): string {
  return `'${value.split("'").join(`'\\''`)}'`
}

export async function containerAvailable(
  binary: string,
  timeoutMs = 8_000,
): Promise<{ available: boolean; error?: string }> {
  const info = await engineInfo(binary, timeoutMs)
  if (info.available) return { available: true }
  return {
    available: false,
    error: info.error ?? 'Docker daemon is not available.',
  }
}

interface ProcessOutcome {
  exitCode: number | null
  signal: string | null
  stdout: string
  stderr: string
  timedOut: boolean
  durationMs: number
  truncated: boolean
  stdoutTruncated: boolean
  stderrTruncated: boolean
  killedForOutput: boolean
}

function collectOutput(
  stream: NodeJS.ReadableStream | null,
  limit: number,
  sink: { text: string; truncated: boolean },
  onLimit: () => void,
): void {
  const decoder = new StringDecoder('utf8')
  const append = (text: string): void => {
    if (!text || sink.truncated) return
    if (sink.text.length + text.length > limit) {
      sink.text += safeHead(text, Math.max(0, limit - sink.text.length))
      sink.truncated = true
      // The cap is a limit, not a note: the process stops here.
      onLimit()
      return
    }
    sink.text += text
  }
  stream?.on('data', (chunk: Buffer) => append(decoder.write(chunk)))
  stream?.on('end', () => append(decoder.end()))
}

async function spawnWithLimits(options: {
  program: string
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
  timeoutMs: number
  maxOutputBytes: number
  onStop?: () => Promise<void>
}): Promise<ProcessOutcome> {
  const budget = currentBudgetSignal()
  budget?.throwIfAborted()
  return new Promise((resolvePromise) => {
    const started = Date.now()
    const out = { text: '', truncated: false }
    const err = { text: '', truncated: false }
    let timedOut = false
    let killedForOutput = false
    let settled = false

    // Its own process group, so a limit stops the whole tree: a shell that
    // spawned `yes` keeps the pipe open after the shell itself is gone.
    const child = spawn(options.program, options.args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    })

    const killTree = (): void => {
      if (child.pid && process.platform !== 'win32') {
        try {
          process.kill(-child.pid, 'SIGKILL')
          return
        } catch {
          // fall through to the single process
        }
      }
      child.kill('SIGKILL')
    }

    // The MCP budget can expire before the sandbox's own command limit.
    // Killing the Docker CLI alone does not stop the container it started.
    let cleanup: Promise<void> | undefined
    const stop = (output: boolean): void => {
      if (settled || timedOut || killedForOutput) return
      killedForOutput = output
      timedOut = !output
      killTree()
      cleanup = options.onStop?.().catch(() => undefined)
    }
    const stopForOutput = () => stop(true)
    const stopForTime = () => stop(false)
    collectOutput(child.stdout, options.maxOutputBytes, out, stopForOutput)
    collectOutput(child.stderr, options.maxOutputBytes, err, stopForOutput)
    const timer = setTimeout(stopForTime, options.timeoutMs)
    budget?.addEventListener('abort', stopForTime, { once: true })

    const finish = (exitCode: number | null, signal: string | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      budget?.removeEventListener('abort', stopForTime)
      const outcome = {
        exitCode,
        signal,
        stdout: out.text,
        stderr: err.text,
        timedOut,
        durationMs: Date.now() - started,
        truncated: out.truncated || err.truncated,
        stdoutTruncated: out.truncated,
        stderrTruncated: err.truncated,
        killedForOutput,
      }
      resolvePromise(cleanup ? cleanup.then(() => outcome) : outcome)
    }

    child.once('error', (error) => {
      err.text = `${err.text}\n${error.message}`.trim()
      finish(127, null)
    })
    child.once('close', (code, signal) => finish(code, signal))
  })
}

function baseEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    LANG: process.env.LANG || 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    NO_COLOR: '1',
    TERM: 'dumb',
  }
  return { ...env, ...extra }
}

export async function runInDirectory(input: SandboxRunInput): Promise<SandboxRunResult> {
  const started = Date.now()
  await ensureDir(input.rootDir)
  const cwd = input.cwd
  const env = baseEnv({
    HOME: input.rootDir,
    TMPDIR: join(input.rootDir, '.tmp'),
    SANDBOX_ROOT: input.rootDir,
    SANDBOX_ISOLATED: '1',
    SANDBOX_EGRESS: input.egress.mode,
    NODE_OPTIONS: `--max-old-space-size=${Math.max(32, input.limits.maxMemoryMb)}`,
    ...input.secrets,
  })
  if (input.egress.mode === 'allowlist' && input.proxyUrl) {
    env.http_proxy = input.proxyUrl
    env.https_proxy = input.proxyUrl
    env.HTTP_PROXY = input.proxyUrl
    env.HTTPS_PROXY = input.proxyUrl
    env.all_proxy = input.proxyUrl
    env.ALL_PROXY = input.proxyUrl
    env.no_proxy = 'localhost,127.0.0.1'
    env.NO_PROXY = 'localhost,127.0.0.1'
  } else {
    // Nothing listens there: a client that tries to reach out fails at once.
    env.http_proxy = 'http://127.0.0.1:0'
    env.https_proxy = 'http://127.0.0.1:0'
    env.HTTP_PROXY = 'http://127.0.0.1:0'
    env.HTTPS_PROXY = 'http://127.0.0.1:0'
    env.no_proxy = ''
    env.NO_PROXY = ''
  }

  const shellPath = input.shell || 'bash'
  const proc = await spawnWithLimits({
    program: shellPath,
    args: ['-c', buildLimitWrapper(input.command, input.limits)],
    cwd,
    env,
    timeoutMs: input.limits.timeoutMs,
    maxOutputBytes: input.limits.maxOutputBytes,
  })

  const limit = limitFromExit(proc.exitCode, proc.signal, proc.stderr, proc.durationMs, input.limits.maxCpuSeconds)
  return buildResult('directory', proc, input, limit, started)
}

export async function runInContainer(input: SandboxRunInput): Promise<SandboxRunResult> {
  const started = Date.now()
  currentBudgetSignal()?.throwIfAborted()
  const availability = await containerAvailable(input.dockerBinary)
  if (!availability.available) {
    return {
      ok: false,
      backend: 'container',
      exitCode: null,
      signal: null,
      timedOut: false,
      durationMs: Date.now() - started,
      stdout: '',
      stderr: '',
      truncated: false,
      stdoutTruncated: false,
      stderrTruncated: false,
      errorCode: 'SANDBOX_BACKEND_UNAVAILABLE',
      errorMessage: `The container cannot start: ${availability.error ?? 'no Docker daemon.'} Nothing was run.`,
      limitHit: null,
      secretNames: input.secretNames,
    }
  }

  await ensureDir(input.rootDir)
  await ensureDir(join(input.rootDir, '.tmp'))
  const name = `mcp-aio-sbx-${randomBytes(6).toString('hex')}`
  const envLines: string[] = ['HOME=/work', 'TMPDIR=/tmp', `SANDBOX_EGRESS=${input.egress.mode}`, 'LANG=C.UTF-8']
  for (const [key, value] of Object.entries(input.secrets)) {
    envLines.push(`${key}=${value}`)
  }
  if (input.egress.mode === 'allowlist' && input.proxyUrl) {
    for (const key of ['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY']) {
      envLines.push(`${key}=${input.proxyUrl}`)
    }
    envLines.push('no_proxy=localhost,127.0.0.1')
  }
  // The run keeps the caller's numeric identity so the one mount it gets is
  // writable and its files stay removable afterwards; a server running as root
  // drops to `nobody` and opens the mount to that user instead. Isolation comes
  // from the namespaces, the dropped capabilities and the single mount, not from
  // the uid.
  const ownUid = typeof process.getuid === 'function' ? process.getuid() : 0
  const ownGid = typeof process.getgid === 'function' ? process.getgid() : 0
  const containerUser = ownUid === 0 ? '65534:65534' : `${ownUid}:${ownGid}`
  if (ownUid === 0) await chmod(input.rootDir, 0o777).catch(() => undefined)

  const workdir = posix.join('/work', ...relative(input.rootDir, input.cwd).split(sep))
  currentBudgetSignal()?.throwIfAborted()
  const envDir = await mkdtemp(join(tmpdir(), 'mcp-aio-sbx-env-'))
  const envFile = join(envDir, 'run.env')
  let outcome: ProcessOutcome
  try {
    await writeFile(envFile, `${envLines.join('\n')}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    })
    await chmod(envDir, 0o700).catch(() => undefined)
    await chmod(envFile, 0o600).catch(() => undefined)

    const args = [
      'run',
      '--rm',
      '--name',
      name,
      '--network',
      input.egress.mode === 'allowlist' ? 'bridge' : 'none',
      ...(input.egress.mode === 'allowlist' ? ['--add-host', 'host.docker.internal:host-gateway'] : []),
      '--memory',
      `${Math.max(32, input.limits.maxMemoryMb)}m`,
      '--memory-swap',
      `${Math.max(32, input.limits.maxMemoryMb)}m`,
      '--cpus',
      '1',
      '--pids-limit',
      '256',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--user',
      containerUser,
      '--read-only',
      '--tmpfs',
      '/tmp:rw,size=64m',
      '-v',
      `${input.rootDir}:/work:rw`,
      '--workdir',
      workdir,
      '--env-file',
      envFile,
      '--entrypoint',
      '/bin/sh',
      input.dockerImage,
      '-c',
      buildLimitWrapper(input.command, input.limits, false),
    ]

    outcome = await spawnWithLimits({
      program: input.dockerBinary,
      args,
      cwd: input.rootDir,
      env: baseEnv({ DOCKER_CLI_HINTS: 'false' }),
      timeoutMs: input.limits.timeoutMs,
      maxOutputBytes: input.limits.maxOutputBytes,
      onStop: async () => {
        await runDocker(input.dockerBinary, ['rm', '-f', name], {
          timeoutMs: 15_000,
        }).catch(() => undefined)
      },
    })
  } finally {
    await rm(envDir, { recursive: true, force: true, maxRetries: 3 })
  }

  const limit = limitFromExit(
    outcome.exitCode,
    outcome.signal,
    outcome.stderr,
    outcome.durationMs,
    input.limits.maxCpuSeconds,
  )
  const result = buildResult('container', outcome, input, limit, started)
  if (outcome.exitCode === 125 && !result.errorCode) {
    result.errorCode = 'SANDBOX_DOCKER_ERROR'
    result.errorMessage = 'Docker rejected the container start (code 125). See stderr.'
    result.ok = false
  }
  return result
}

function buildResult(
  backend: 'directory' | 'container',
  proc: ProcessOutcome,
  input: SandboxRunInput,
  limit: 'memory' | 'cpu' | null,
  started: number,
): SandboxRunResult {
  let errorCode: SandboxErrorCode | null = null
  let errorMessage: string | null = null
  let limitHit: 'time' | 'memory' | 'cpu' | 'output' | null = null

  if (proc.timedOut) {
    errorCode = 'SANDBOX_TIMEOUT'
    limitHit = 'time'
    errorMessage = `The task exceeded the ${input.limits.timeoutMs} ms time limit and was stopped.`
  } else if (proc.killedForOutput) {
    errorCode = 'SANDBOX_OUTPUT_LIMIT'
    limitHit = 'output'
    errorMessage = `The output exceeded the ${input.limits.maxOutputBytes} byte limit; the process was stopped.`
  } else if (limit === 'memory') {
    errorCode = 'SANDBOX_MEMORY_LIMIT'
    limitHit = 'memory'
    errorMessage = `The task exceeded the ${input.limits.maxMemoryMb} MB memory limit.`
  } else if (limit === 'cpu') {
    errorCode = 'SANDBOX_CPU_LIMIT'
    limitHit = 'cpu'
    errorMessage = `The task exceeded the ${input.limits.maxCpuSeconds} s CPU time limit.`
  } else if (proc.truncated) {
    errorCode = 'SANDBOX_OUTPUT_LIMIT'
    limitHit = 'output'
    errorMessage = `The output exceeded the ${input.limits.maxOutputBytes} byte limit and was truncated.`
  }

  const ok = proc.exitCode === 0 && !proc.timedOut && !limit && !proc.truncated && !proc.killedForOutput
  return {
    ok,
    backend,
    exitCode: proc.exitCode,
    signal: proc.signal,
    timedOut: proc.timedOut,
    durationMs: Date.now() - started,
    stdout: proc.stdout,
    stderr: proc.stderr,
    truncated: proc.truncated,
    stdoutTruncated: proc.stdoutTruncated,
    stderrTruncated: proc.stderrTruncated,
    errorCode,
    errorMessage,
    limitHit,
    secretNames: input.secretNames,
  }
}

/** Reads one secret by name for one run; a missing name is a refusal, not a skip. */
export async function resolveTaskSecrets(
  get: (name: string) => Promise<string | null>,
  names: string[],
): Promise<{ values: Record<string, string>; missing: string[] }> {
  const values: Record<string, string> = {}
  const missing: string[] = []
  for (const raw of names) {
    const name = raw.trim()
    if (!name) continue
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) {
      missing.push(name)
      continue
    }
    const value = await get(name)
    if (value === null || value === '') {
      missing.push(name)
      continue
    }
    values[name] = value
  }
  return { values, missing }
}
