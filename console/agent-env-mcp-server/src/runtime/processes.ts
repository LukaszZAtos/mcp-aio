import { spawn, type ChildProcess } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { randomBytes } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import type { Config } from '../config.js'
import { ensureDir, resolveInsideReal } from '../lib/fsx.js'
import { checkCommand } from '../lib/guard.js'
import { redactText } from '../lib/redact.js'
import { safeSlice } from '../lib/text-safety.js'

export interface ManagedProcessSummary {
  id: string
  name: string
  command: string
  workdir: 'sandbox' | 'workspace'
  cwd: string
  pid: number | null
  status: 'running' | 'exited' | 'stopped' | 'error'
  exitCode: number | null
  signal: string | null
  startedAt: string
  endedAt: string | null
  logLinesCount: number
}

interface ManagedProcessEntry extends ManagedProcessSummary {
  child: ChildProcess | null
  logs: string[]
  logBytes: number
}

const MAX_CONCURRENT_RUNNING = 6
const MAX_TOTAL_HISTORY = 24
const MAX_LOG_LINES = 500
const MAX_LOG_BYTES = 96_000

function minimalChildEnv(config: Config, extra?: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: config.sandboxDir,
    TMPDIR: join(config.sandboxDir, '.tmp'),
    TMP: join(config.sandboxDir, '.tmp'),
    TERM: 'dumb',
    LANG: process.env.LANG ?? 'C.UTF-8',
    AGENT_ENV_SANDBOX: config.sandboxDir,
    AGENT_ENV_WORKSPACE: config.workspaceDir,
  }
  for (const [k, v] of Object.entries(extra ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) continue
    env[k] = String(v).slice(0, 2000)
  }
  return env
}

export class ProcessManager {
  private readonly processes = new Map<string, ManagedProcessEntry>()

  constructor(private readonly config: Config) {}

  private toSummary(entry: ManagedProcessEntry): ManagedProcessSummary {
    return {
      id: entry.id,
      name: entry.name,
      command: entry.command,
      workdir: entry.workdir,
      cwd: entry.cwd,
      pid: entry.pid,
      status: entry.status,
      exitCode: entry.exitCode,
      signal: entry.signal,
      startedAt: entry.startedAt,
      endedAt: entry.endedAt,
      logLinesCount: entry.logs.length,
    }
  }

  private appendLog(entry: ManagedProcessEntry, stream: 'stdout' | 'stderr', rawText: string): void {
    if (!rawText) return
    const text = redactText(rawText)
    const lines = text.replace(/\r\n/g, '\n').split('\n')
    const ts = new Date().toISOString().slice(11, 19)
    for (const line of lines) {
      if (!line) continue
      const formatted = `[${ts} ${stream}] ${safeSlice(line, 0, 1200)}`
      entry.logs.push(formatted)
      entry.logBytes += formatted.length
    }
    while (entry.logs.length > MAX_LOG_LINES || entry.logBytes > MAX_LOG_BYTES) {
      const removed = entry.logs.shift()
      if (!removed) break
      entry.logBytes -= removed.length
    }
  }

  private pruneOldHistory(): void {
    if (this.processes.size <= MAX_TOTAL_HISTORY) return
    const nonRunning = [...this.processes.values()]
      .filter((p) => p.status !== 'running')
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    while (this.processes.size > MAX_TOTAL_HISTORY && nonRunning.length > 0) {
      const oldest = nonRunning.shift()!
      this.processes.delete(oldest.id)
    }
  }

  list(): ManagedProcessSummary[] {
    return [...this.processes.values()]
      .map((p) => this.toSummary(p))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  }

  get(id: string): ManagedProcessSummary | null {
    const entry = this.processes.get(id)
    return entry ? this.toSummary(entry) : null
  }

  async start(input: {
    name?: string
    command: string
    workdir?: 'sandbox' | 'workspace'
    cwd?: string
    env?: Record<string, string>
  }): Promise<ManagedProcessSummary> {
    const command = input.command.trim()
    if (!command || command.length > 4000) {
      throw new Error('The process command must be 1 to 4000 characters.')
    }

    const blocked = this.config.allowUnsafeCommands ? null : checkCommand(command)
    if (blocked) {
      throw new Error(`Process start rejected: the command looks like an attempt (${blocked}).`)
    }

    const runningCount = [...this.processes.values()].filter((p) => p.status === 'running').length
    if (runningCount >= MAX_CONCURRENT_RUNNING) {
      throw new Error(
        `Reached the limit of ${MAX_CONCURRENT_RUNNING} concurrent background processes. Stop one of them.`,
      )
    }

    const workdir = input.workdir === 'workspace' ? 'workspace' : 'sandbox'
    const root = workdir === 'workspace' ? this.config.workspaceDir : this.config.sandboxDir
    const relCwd = (input.cwd ?? '.').trim() || '.'
    const absCwd = await resolveInsideReal(root, relCwd)
    const info = await stat(absCwd).catch(() => null)
    if (!info || !info.isDirectory()) {
      throw new Error(`Directory "${relCwd}" does not exist in ${workdir}.`)
    }
    await ensureDir(join(this.config.sandboxDir, '.tmp'))

    const id = `proc_${randomBytes(4).toString('hex')}`
    const name = redactText((input.name?.trim() || command.slice(0, 48)).slice(0, 80))

    const shellArgs = process.platform === 'win32' ? ['-NoProfile', '-Command', command] : ['-lc', command]
    const child = spawn(this.config.shell, shellArgs, {
      cwd: absCwd,
      env: minimalChildEnv(this.config, input.env),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    })

    const entry: ManagedProcessEntry = {
      id,
      name,
      command: redactText(command),
      workdir,
      cwd: relCwd,
      pid: child.pid ?? null,
      status: 'running',
      exitCode: null,
      signal: null,
      startedAt: new Date().toISOString(),
      endedAt: null,
      logLinesCount: 0,
      child,
      logs: [],
      logBytes: 0,
    }

    this.processes.set(id, entry)
    this.pruneOldHistory()

    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')
    child.stdout?.on('data', (chunk: Buffer) => this.appendLog(entry, 'stdout', stdoutDecoder.write(chunk)))
    child.stdout?.on('end', () => this.appendLog(entry, 'stdout', stdoutDecoder.end()))
    child.stderr?.on('data', (chunk: Buffer) => this.appendLog(entry, 'stderr', stderrDecoder.write(chunk)))
    child.stderr?.on('end', () => this.appendLog(entry, 'stderr', stderrDecoder.end()))
    child.on('error', (err) => {
      entry.status = 'error'
      entry.endedAt = new Date().toISOString()
      entry.logs.push(`[error] ${safeSlice(redactText(err.message), 0, 1200)}`)
      entry.child = null
    })
    child.on('exit', (code, signal) => {
      if (entry.status === 'running') {
        entry.status = code === 0 ? 'exited' : 'error'
      }
      entry.exitCode = code
      entry.signal = signal
      entry.endedAt = new Date().toISOString()
      entry.child = null
    })

    return this.toSummary(entry)
  }

  logs(id: string, tail = 100): {
    process: ManagedProcessSummary
    lines: string[]
    totalLines: number
    returnedLines: number
    truncated: boolean
    lineCharCap: number
    maxLogLines: number
    maxLogBytes: number
  } {
    const entry = this.processes.get(id)
    if (!entry) throw new Error(`No process "${id}" found.`)
    const count = Math.min(Math.max(tail, 1), MAX_LOG_LINES)
    const lines = entry.logs.slice(-count)
    return {
      process: this.toSummary(entry),
      lines,
      totalLines: entry.logs.length,
      returnedLines: lines.length,
      truncated: entry.logs.length > lines.length,
      lineCharCap: 1200,
      maxLogLines: MAX_LOG_LINES,
      maxLogBytes: MAX_LOG_BYTES,
    }
  }

  async stop(id: string): Promise<ManagedProcessSummary> {
    const entry = this.processes.get(id)
    if (!entry) throw new Error(`No process "${id}" found.`)
    if (entry.status !== 'running' || !entry.child) {
      return this.toSummary(entry)
    }

    entry.status = 'stopped'
    const pid = entry.child.pid
    try {
      if (pid && process.platform !== 'win32') {
        process.kill(-pid, 'SIGTERM')
      } else {
        entry.child.kill('SIGTERM')
      }
    } catch {
      // Process may have already exited
    }

    await new Promise<void>((resolveWait) => {
      const timer = setTimeout(() => {
        try {
          if (pid && process.platform !== 'win32') {
            process.kill(-pid, 'SIGKILL')
          } else {
            entry.child?.kill('SIGKILL')
          }
        } catch {
          // ignore
        }
        resolveWait()
      }, 1500)
      if (!entry.child) {
        clearTimeout(timer)
        resolveWait()
        return
      }
      entry.child.once('exit', () => {
        clearTimeout(timer)
        resolveWait()
      })
    })

    entry.endedAt = entry.endedAt ?? new Date().toISOString()
    entry.child = null
    return this.toSummary(entry)
  }

  async stopAll(): Promise<void> {
    const running = [...this.processes.values()].filter((p) => p.status === 'running')
    await Promise.all(running.map((p) => this.stop(p.id).catch(() => undefined)))
  }
}
