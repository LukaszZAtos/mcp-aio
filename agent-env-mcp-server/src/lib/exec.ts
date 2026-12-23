import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'

import { reportProgress, requestSignal } from './request.js'
import { safeHead } from './text-safety.js'

export interface ExecOptions {
  command: string
  cwd: string
  shell: string
  timeoutMs: number
  env: Record<string, string>
  /** Hard cap on captured bytes per stream before we stop buffering. */
  bufferLimit: number
  /** Defaults to the abort signal of the tool call in progress. */
  signal?: AbortSignal
}

export interface ExecOutcome {
  stdout: string
  stderr: string
  exitCode: number | null
  signal: NodeJS.Signals | null
  timedOut: boolean
  /** True when the client cancelled the call and the process group was killed. */
  cancelled: boolean
  durationMs: number
}

const isWindows = process.platform === 'win32'

export function runCommand(options: ExecOptions): Promise<ExecOutcome> {
  const args = isWindows ? ['-NoProfile', '-NonInteractive', '-Command', options.command] : ['-c', options.command]
  const startedAt = Date.now()

  return new Promise<ExecOutcome>((resolve, reject) => {
    const child = spawn(options.shell, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Own process group, so a timeout can take the whole tree down.
      detached: !isWindows,
    })

    let stdout = ''
    let stderr = ''
    let timedOut = false
    let cancelled = false
    let settled = false

    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')
    const append = (current: string, text: string): string => {
      if (!text || current.length >= options.bufferLimit) return current
      return current + safeHead(text, options.bufferLimit - current.length)
    }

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

    const killTree = (signal: NodeJS.Signals) => {
      if (child.pid === undefined) return
      try {
        if (isWindows) child.kill(signal)
        else process.kill(-child.pid, signal)
      } catch {
        try {
          child.kill(signal)
        } catch {
          /* already gone */
        }
      }
    }

    const timer = setTimeout(() => {
      timedOut = true
      killTree('SIGTERM')
      setTimeout(() => killTree('SIGKILL'), 2_000).unref()
    }, options.timeoutMs)

    // A host that cancels the call (Ctrl+C, a timeout on its side, a dropped
    // connection) must not leave the build running: stop the whole group.
    const abortSignal = options.signal ?? requestSignal()
    const onAbort = () => {
      if (settled || cancelled) return
      cancelled = true
      killTree('SIGTERM')
      setTimeout(() => killTree('SIGKILL'), 2_000).unref()
    }
    if (abortSignal) {
      if (abortSignal.aborted) onAbort()
      else abortSignal.addEventListener('abort', onAbort, { once: true })
    }

    // An indeterminate heartbeat lets a host that asked for progress show that
    // the call is alive rather than hung. A no-op without a progress token.
    reportProgress(0, undefined, 'started')
    const heartbeat = setInterval(() => {
      reportProgress(Math.round((Date.now() - startedAt) / 1000), undefined, 'still running')
    }, 5_000)
    heartbeat.unref()

    const finish = (outcome: Omit<ExecOutcome, 'stdout' | 'stderr' | 'durationMs' | 'cancelled'>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearInterval(heartbeat)
      abortSignal?.removeEventListener('abort', onAbort)
      resolve({ ...outcome, cancelled, stdout, stderr, durationMs: Date.now() - startedAt })
    }

    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearInterval(heartbeat)
      abortSignal?.removeEventListener('abort', onAbort)
      reject(error)
    })

    child.on('close', (exitCode, signal) => {
      finish({ exitCode, signal, timedOut })
    })
  })
}
