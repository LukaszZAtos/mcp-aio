import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import type { Config } from '../config.js'
import { ensureDir, resolveInside } from '../lib/fsx.js'
import { checkCommand } from '../lib/guard.js'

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
  stopping?: Promise<ManagedProcessSummary>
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

  private appendLog(entry: ManagedProcessEntry, stream: 'stdout' | 'stderr', text: string): void {
    const lines = text.replace(/\r\n/g, '\n').split('\n')
    const ts = new Date().toISOString().slice(11, 19)
    for (const line of lines) {
      if (!line) continue
      const clipped = line.slice(0, 1200).replace(/[\uD800-\uDBFF]$/, '')
      const formatted = `[${ts} ${stream}] ${clipped}`
      entry.logs.push(formatted)
      entry.logBytes += Buffer.byteLength(formatted)
    }
    while (entry.logs.length > MAX_LOG_LINES || entry.logBytes > MAX_LOG_BYTES) {
      const removed = entry.logs.shift()
      if (!removed) break
      entry.logBytes -= Buffer.byteLength(removed)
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
      throw new Error('Polecenie procesu musi mieć od 1 do 4000 znaków.')
    }

    const blocked = this.config.allowUnsafeCommands ? null : checkCommand(command)
    if (blocked) {
      throw new Error(`Odrzucono uruchomienie procesu: polecenie wygląda na próbę (${blocked}).`)
    }

    const workdir = input.workdir === 'workspace' ? 'workspace' : 'sandbox'
    const root = workdir === 'workspace' ? this.config.workspaceDir : this.config.sandboxDir
    const relCwd = (input.cwd ?? '.').trim() || '.'
    const absCwd = resolveInside(root, relCwd)
    const info = await stat(absCwd).catch(() => null)
    if (!info || !info.isDirectory()) {
      throw new Error(`Katalog "${relCwd}" nie istnieje w ${workdir}.`)
    }
    await ensureDir(join(this.config.sandboxDir, '.tmp'))

    // No await between checking capacity and registering the child.
    const runningCount = [...this.processes.values()].filter((p) => p.status === 'running').length
    if (runningCount >= MAX_CONCURRENT_RUNNING) {
      throw new Error(`Osiągnięto limit ${MAX_CONCURRENT_RUNNING} równolegle uruchomionych procesów w tle. Zatrzymaj jeden z nich.`)
    }

    const id = `proc_${randomBytes(4).toString('hex')}`
    const name = (input.name?.trim() || command.slice(0, 48)).slice(0, 80)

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
      command,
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

    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => this.appendLog(entry, 'stdout', chunk))
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => this.appendLog(entry, 'stderr', chunk))
    child.on('error', (err) => {
      entry.status = 'error'
      entry.endedAt = new Date().toISOString()
      this.appendLog(entry, 'stderr', `[error] ${err.message}`)
      entry.child = null
    })
    child.on('close', (code, signal) => {
      if (entry.status === 'running') {
        entry.status = entry.stopping ? 'stopped' : code === 0 ? 'exited' : 'error'
      }
      entry.exitCode = code
      entry.signal = signal
      entry.endedAt = new Date().toISOString()
      entry.child = null
    })

    return this.toSummary(entry)
  }

  logs(id: string, tail = 100): { process: ManagedProcessSummary; lines: string[] } {
    const entry = this.processes.get(id)
    if (!entry) throw new Error(`Nie znaleziono procesu "${id}".`)
    const count = Math.min(Math.max(tail, 1), MAX_LOG_LINES)
    return {
      process: this.toSummary(entry),
      lines: entry.logs.slice(-count),
    }
  }

  async stop(id: string): Promise<ManagedProcessSummary> {
    const entry = this.processes.get(id)
    if (!entry) throw new Error(`Nie znaleziono procesu "${id}".`)
    if (entry.status !== 'running' || !entry.child) {
      return this.toSummary(entry)
    }

    if (entry.stopping) return entry.stopping
    entry.stopping = this.stopChild(entry, entry.child)
    try {
      return await entry.stopping
    } finally {
      entry.stopping = undefined
    }
  }

  private async stopChild(entry: ManagedProcessEntry, child: ChildProcess): Promise<ManagedProcessSummary> {
    const signal = (name: NodeJS.Signals) => {
      try {
        if (child.pid && process.platform !== 'win32') {
          process.kill(-child.pid, name)
        } else {
          child.kill(name)
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
      }
    }

    // Keep the slot occupied until the child and its output streams have closed.
    const waitForClose = () => new Promise<boolean>((resolve) => {
      if (!entry.child) return resolve(true)
      const onClose = () => {
        clearTimeout(timer)
        resolve(true)
      }
      const timer = setTimeout(() => {
        child.off('close', onClose)
        resolve(false)
      }, 1500)
      child.once('close', onClose)
    })

    signal('SIGTERM')
    if (!(await waitForClose())) {
      signal('SIGKILL')
      if (!(await waitForClose())) throw new Error('Nie potwierdzono zakończenia procesu.')
    }
    return this.toSummary(entry)
  }

  async stopAll(): Promise<void> {
    const running = [...this.processes.values()].filter((p) => p.status === 'running')
    await Promise.all(running.map((p) => this.stop(p.id).catch(() => undefined)))
  }
}
