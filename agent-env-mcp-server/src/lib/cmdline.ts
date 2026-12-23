import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'

import { reportProgress, requestSignal } from './request.js'
import { safeHead } from './text-safety.js'

/**
 * One process call and everything it produced. Shared by the Docker CLI, the
 * headless browser and the toolchain checks, so a missing binary, a timeout and
 * a non-zero exit are all reported the same way.
 */
export interface ExecResult {
  argv: string[]
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  /** True when the client cancelled the call and the process group was killed. */
  cancelled: boolean
  durationMs: number
  /** "not found" when the executable is not on PATH, otherwise the spawn message. */
  spawnError: string | null
}

export interface RunOptions {
  timeoutMs: number
  env?: Record<string, string>
  cwd?: string
  /** Hard cap on captured characters per stream. */
  outputCap?: number
  /** Defaults to the abort signal of the tool call in progress. */
  signal?: AbortSignal
  /** Cleanup work (docker rm -f) must finish even though the call is cancelled. */
  ignoreCancellation?: boolean
}

/** Splits `sudo docker` into ["sudo", "docker"], keeping quoted groups whole. */
export function parseCommandLine(command: string): string[] {
  return (command.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((part) =>
    (part.startsWith('"') && part.endsWith('"')) || (part.startsWith("'") && part.endsWith("'")) ? part.slice(1, -1) : part,
  )
}

/** The first line of output that says something useful. */
export function firstLine(text: string, fallback: string): string {
  const line = text
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part.length > 0)
  return line ?? fallback
}

const PASSTHROUGH = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'XDG_RUNTIME_DIR',
  // A browser installed without root finds its libraries through these; the
  // host sets them once and every browser_* call inherits them.
  'LD_LIBRARY_PATH',
  'FONTCONFIG_PATH',
  'FONTCONFIG_FILE',
  'XDG_DATA_DIRS',
  'XDG_CONFIG_HOME',
  'XDG_CACHE_HOME',
  'DOCKER_HOST',
  'DOCKER_CONTEXT',
  'DOCKER_CONFIG',
  'DOCKER_TLS_VERIFY',
  'DOCKER_CERT_PATH',
  'APPDATA',
  'USERPROFILE',
  'SYSTEMROOT',
]

/** The host variables a CLI needs; tokens and secrets are not among them. */
export function hostEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of PASSTHROUGH) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  return env
}

const isWindows = process.platform === 'win32'

export function runExecutable(argv: string[], options: RunOptions): Promise<ExecResult> {
  const startedAt = Date.now()
  const env = options.env ?? hostEnv()
  const outputCap = options.outputCap ?? 400_000
  const executable = argv[0]

  return new Promise<ExecResult>((resolve) => {
    if (!executable) {
      resolve({ argv, code: null, stdout: '', stderr: '', timedOut: false, cancelled: false, durationMs: 0, spawnError: 'empty command' })
      return
    }

    let settled = false
    let stdout = ''
    let stderr = ''
    let cancelled = false
    let heartbeat: NodeJS.Timeout | undefined

    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')
    const append = (current: string, text: string) => {
      if (!text || current.length >= outputCap) return current
      return current + safeHead(text, outputCap - current.length)
    }

    const finish = (outcome: Pick<ExecResult, 'code' | 'timedOut' | 'spawnError'>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (heartbeat) clearInterval(heartbeat)
      abortSignal?.removeEventListener('abort', onAbort)
      resolve({ ...outcome, argv, stdout, stderr, cancelled, durationMs: Date.now() - startedAt })
    }

    const child = spawn(executable, argv.slice(1), {
      ...(options.cwd ? { cwd: options.cwd } : {}),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
      // Own process group on POSIX, so a timeout can take a whole browser tree down.
      detached: !isWindows,
    })

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = append(stdout, stdoutDecoder.write(chunk))
    })
    child.stdout?.on('end', () => {
      stdout = append(stdout, stdoutDecoder.end())
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = append(stderr, stderrDecoder.write(chunk))
    })
    child.stderr?.on('end', () => {
      stderr = append(stderr, stderrDecoder.end())
    })

    const killGroup = (signal: NodeJS.Signals) => {
      try {
        if (isWindows || child.pid === undefined) child.kill(signal)
        else process.kill(-child.pid, signal)
      } catch {
        try {
          child.kill(signal)
        } catch {
          /* already gone */
        }
      }
    }

    // A host that cancels the call (Ctrl+C, its own timeout, a dropped
    // connection) must stop the CLI, the browser and its children at once.
    const abortSignal = options.signal ?? (options.ignoreCancellation ? undefined : requestSignal())
    const onAbort = () => {
      if (settled || cancelled) return
      cancelled = true
      killGroup('SIGKILL')
      finish({ code: null, timedOut: false, spawnError: null })
    }
    if (abortSignal) {
      if (abortSignal.aborted) onAbort()
      else abortSignal.addEventListener('abort', onAbort, { once: true })
    }

    // Indeterminate heartbeat for a host that asked for progress: a long build
    // or a slow page shows as alive instead of hung.
    reportProgress(0, undefined, 'started')
    heartbeat = setInterval(() => {
      reportProgress(Math.round((Date.now() - startedAt) / 1000), undefined, 'still running')
    }, 5_000)
    heartbeat.unref()

    const timer = setTimeout(() => {
      killGroup('SIGKILL')
      finish({ code: null, timedOut: true, spawnError: null })
    }, options.timeoutMs)

    child.on('error', (error: NodeJS.ErrnoException) => {
      finish({ code: null, timedOut: false, spawnError: error.code === 'ENOENT' ? 'not found' : error.message })
    })
    child.on('close', (code) => {
      finish({ code, timedOut: false, spawnError: null })
    })
  })
}
