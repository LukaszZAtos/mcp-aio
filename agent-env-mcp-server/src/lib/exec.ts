import { spawn } from 'node:child_process'

export interface ExecOptions {
  command: string
  cwd: string
  shell: string
  timeoutMs: number
  env: Record<string, string>
  /** Hard cap on captured bytes per stream before we stop buffering. */
  bufferLimit: number
}

export interface ExecOutcome {
  stdout: string
  stderr: string
  exitCode: number | null
  signal: NodeJS.Signals | null
  timedOut: boolean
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
    let settled = false

    const append = (current: string, chunk: Buffer): string =>
      current.length >= options.bufferLimit ? current : current + chunk.toString('utf8').slice(0, options.bufferLimit - current.length)

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = append(stdout, chunk)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = append(stderr, chunk)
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

    const finish = (outcome: Omit<ExecOutcome, 'stdout' | 'stderr' | 'durationMs'>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ...outcome, stdout, stderr, durationMs: Date.now() - startedAt })
    }

    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })

    child.on('close', (exitCode, signal) => {
      finish({ exitCode, signal, timedOut })
    })
  })
}
