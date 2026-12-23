import { randomBytes } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import type { Config } from '../config.js'
import { ensureDir, resolveInsideReal } from '../lib/fsx.js'
import { checkCommand } from '../lib/guard.js'
import { redactText } from '../lib/redact.js'
import { isHigh, isLow } from '../lib/text-safety.js'

const isWindows = process.platform === 'win32'
/** SIGTERM first, then this long before SIGKILL. */
const GRACE_MS = 3_000
/** How long a SIGKILL may take to be reaped before the call gives up waiting. */
const KILL_WAIT_MS = 2_000
/** Ended records kept for their logs; the oldest are dropped first. */
const MAX_RETAINED = 32
/** A chunk is appended to its predecessor until it would exceed this. */
const COALESCE_CHARS = 64_000

type Stream = 'stdout' | 'stderr'

interface Chunk {
  stream: Stream
  /** Absolute character offset of this chunk's first character. */
  start: number
  text: string
}

export type ProcessState = 'running' | 'exited' | 'killed'

export interface ProcessRecord {
  id: string
  name: string
  command: string
  argv: string[]
  cwd: string
  pid: number | null
  state: ProcessState
  startedAt: string
  endedAt: string | null
  exitCode: number | null
  signal: string | null
  /** Why the spawn failed, when it did. */
  error: string | null
  /** Milliseconds since the start while running, or the total once ended. */
  durationMs: number
}

export interface LogDelta {
  /** The offset this delta starts at (clamped to what is still retained). */
  offset: number
  /** Pass this back as `offset` to read only what came after it. */
  nextOffset: number
  stdout: string
  stderr: string
  /** Characters the caller missed because the ring had already dropped them. */
  dropped: number
  /** True when more text is waiting at `nextOffset`. */
  truncated: boolean
  totalChars: number
  retainedChars: number
  capChars: number
}

interface Entry {
  base: Omit<ProcessRecord, 'durationMs'>
  child: ChildProcess | null
  chunks: Chunk[]
  totalChars: number
  /** A stop was requested, so the exit is reported as killed, not exited. */
  stopRequested: boolean
  waiters: Array<() => void>
}

/**
 * Long-running processes started by `proc_start` and owned by this server
 * process for as long as it lives. The registry is memory only: a process an
 * agent started is not meant to outlive the session that can still see its
 * output, and there is no pid file to go stale.
 */
export class ProcessManager {
  private readonly entries = new Map<string, Entry>()
  private counter = 0

  constructor(private readonly config: Config) {}

  private get capChars(): number {
    return this.config.processLogChars
  }

  private env(): Record<string, string> {
    const sandbox = this.config.sandboxDir
    return {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: sandbox,
      TMPDIR: join(sandbox, '.tmp'),
      TMP: join(sandbox, '.tmp'),
      TERM: 'dumb',
      LANG: process.env.LANG ?? 'C.UTF-8',
      AGENT_ENV_SANDBOX: sandbox,
      AGENT_ENV_WORKSPACE: this.config.workspaceDir,
    }
  }

  private snapshot(entry: Entry): ProcessRecord {
    const startedMs = Date.parse(entry.base.startedAt)
    const endedMs = entry.base.endedAt ? Date.parse(entry.base.endedAt) : Date.now()
    return { ...entry.base, durationMs: Math.max(0, endedMs - startedMs) }
  }

  private running(): Entry[] {
    return [...this.entries.values()].filter((entry) => entry.base.state === 'running')
  }

  /** Exact id first, then the only id that starts with what was passed. */
  private require(id: string): Entry {
    const wanted = id.trim()
    const exact = this.entries.get(wanted)
    if (exact) return exact
    const matches = [...this.entries.values()].filter((entry) => entry.base.id.startsWith(wanted))
    if (matches.length === 1) return matches[0]!
    if (matches.length > 1) {
      throw new Error(
        `"${id}" matches ${matches.length} processes: ${matches.map((entry) => `${entry.base.id} (${entry.base.name})`).join(', ')}. Pass a longer id.`,
      )
    }
    const known = [...this.entries.values()].map((entry) => entry.base.id)
    throw new Error(
      known.length > 0
        ? `No process with id "${id}". Known: ${known.join(', ')}.`
        : `No process with id "${id}". ${this.config.maxProcesses} slots are free; start one with proc_start.`,
    )
  }

  async start(options: { argv: string[]; cwd: string; name?: string }): Promise<ProcessRecord> {
    const argv = options.argv.map((part) => part.trim()).filter((part) => part.length > 0)
    if (argv.length === 0) throw new Error('Pass at least one argument: the program and its arguments.')

    const blocked = this.config.allowUnsafeCommands ? null : checkCommand(argv.join(' '))
    if (blocked) {
      throw new Error(
        `Refusing to start this command: it looks like it would ${blocked}. AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1 disables this check.`,
      )
    }

    let cwd: string
    try {
      cwd = await resolveInsideReal(this.config.workspaceDir, options.cwd)
    } catch (error) {
      if (error instanceof Error) throw new Error(`${error.message} Processes run inside the workspace: ${this.config.workspaceDir}.`)
      throw error
    }
    const info = await stat(cwd).catch(() => null)
    if (!info || !info.isDirectory()) throw new Error(`No folder at "${options.cwd}" in the workspace ${this.config.workspaceDir}.`)

    const active = this.running()
    if (active.length >= this.config.maxProcesses) {
      throw new Error(
        `Refusing to start another process: AGENT_ENV_MAX_PROCESSES is ${this.config.maxProcesses} and ${active.length} are running (${active
          .map((entry) => `${entry.base.id} ${entry.base.name}`)
          .join(', ')}). Stop one with proc_stop first.`,
      )
    }

    await ensureDir(join(this.config.sandboxDir, '.tmp'))

    const program = argv[0]!
    this.counter += 1
    const id = `proc_${Date.now().toString(36)}_${this.counter}${randomBytes(2).toString('hex')}`
    const name = redactText((options.name ?? program.split(/[\\/]/).pop() ?? program).slice(0, 80))
    const entry: Entry = {
      base: {
        id,
        name,
        command: redactText(argv.join(' ')),
        argv: argv.map((part) => redactText(part)),
        cwd,
        pid: null,
        state: 'running',
        startedAt: new Date().toISOString(),
        endedAt: null,
        exitCode: null,
        signal: null,
        error: null,
      },
      child: null,
      chunks: [],
      totalChars: 0,
      stopRequested: false,
      waiters: [],
    }

    const child = spawn(program, argv.slice(1), {
      cwd,
      env: this.env(),
      stdio: ['ignore', 'pipe', 'pipe'],
      // Own process group, so proc_stop can take a dev server and its children down.
      detached: !isWindows,
      windowsHide: true,
    })
    entry.child = child

    const spawned = new Promise<void>((resolve, reject) => {
      const onSpawn = () => {
        child.off('error', onError)
        resolve()
      }
      const onError = (error: NodeJS.ErrnoException) => {
        child.off('spawn', onSpawn)
        reject(
          new Error(
            error.code === 'ENOENT'
              ? `The program "${program}" was not found on PATH. Start a command the machine has, or install it first.`
              : `Could not start "${program}": ${error.message}`,
          ),
        )
      }
      child.once('spawn', onSpawn)
      child.once('error', onError)
    })

    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')
    child.stdout?.on('data', (chunk: Buffer) => this.append(entry, 'stdout', stdoutDecoder.write(chunk)))
    child.stdout?.on('end', () => this.append(entry, 'stdout', stdoutDecoder.end()))
    child.stderr?.on('data', (chunk: Buffer) => this.append(entry, 'stderr', stderrDecoder.write(chunk)))
    child.stderr?.on('end', () => this.append(entry, 'stderr', stderrDecoder.end()))
    child.on('error', (error: NodeJS.ErrnoException) => {
      // After a successful spawn this is rare (a broken pipe, for example).
      this.append(entry, 'stderr', `\n[agent-env] ${redactText(error.message)}\n`)
    })
    child.on('close', (code, signal) => this.finish(entry, code, signal))

    try {
      await spawned
    } catch (error) {
      this.entries.delete(id)
      throw error
    }

    entry.base.pid = child.pid ?? null
    this.entries.set(id, entry)
    this.prune()
    return this.snapshot(entry)
  }

  private finish(entry: Entry, code: number | null, signal: NodeJS.Signals | null): void {
    entry.base.state = entry.stopRequested ? 'killed' : 'exited'
    entry.base.exitCode = code
    entry.base.signal = signal
    entry.base.endedAt = new Date().toISOString()
    entry.child = null
    for (const waiter of entry.waiters.splice(0)) waiter()
  }

  private append(entry: Entry, stream: Stream, rawText: string): void {
    if (rawText.length === 0) return
    const text = redactText(rawText)
    if (text.length === 0) return
    const start = entry.totalChars
    entry.totalChars += text.length

    const limit = Math.min(COALESCE_CHARS, this.capChars)
    const last = entry.chunks[entry.chunks.length - 1]
    if (last && last.stream === stream && start === last.start + last.text.length && last.text.length + text.length <= limit) {
      last.text += text
    } else {
      entry.chunks.push({ stream, start, text })
    }
    this.trim(entry)
  }

  /**
   * Keeps at most `processLogChars` characters of stdout+stderr. The head of the
   * oldest chunk is cut, not only whole chunks, so one enormous write cannot
   * leave the ring over its cap.
   */
  private trim(entry: Entry): void {
    const cap = this.capChars
    while (entry.chunks.length > 0) {
      const first = entry.chunks[0]!
      const overflow = entry.totalChars - first.start - cap
      if (overflow <= 0) return
      if (first.text.length <= overflow) {
        entry.chunks.shift()
        continue
      }
      let cut = overflow
      if (cut < first.text.length && isLow(first.text.charCodeAt(cut)) && isHigh(first.text.charCodeAt(cut - 1))) cut += 1
      first.text = first.text.slice(cut)
      first.start += cut
      return
    }
  }

  /** Ended records keep their logs, but only the newest handful. */
  private prune(): void {
    const ended = [...this.entries.values()].filter((entry) => entry.base.state !== 'running')
    if (ended.length <= MAX_RETAINED) return
    ended
      .sort((left, right) => left.base.startedAt.localeCompare(right.base.startedAt))
      .slice(0, ended.length - MAX_RETAINED)
      .forEach((entry) => this.entries.delete(entry.base.id))
  }

  list(): ProcessRecord[] {
    return [...this.entries.values()]
      .sort((left, right) => left.base.startedAt.localeCompare(right.base.startedAt))
      .map((entry) => this.snapshot(entry))
  }

  get(id: string): ProcessRecord {
    return this.snapshot(this.require(id))
  }

  read(id: string, offset: number, limitChars: number): LogDelta {
    const entry = this.require(id)
    const firstRetained = entry.chunks.length > 0 ? entry.chunks[0]!.start : entry.totalChars
    const dropped = Math.max(0, firstRetained - offset)
    let cursor = Math.max(offset, firstRetained)
    if (cursor > entry.totalChars) cursor = entry.totalChars
    const charCodeAt = (position: number): number => {
      for (const chunk of entry.chunks) {
        if (position >= chunk.start && position < chunk.start + chunk.text.length) {
          return chunk.text.charCodeAt(position - chunk.start)
        }
      }
      return 0
    }
    if (cursor > 0 && cursor < entry.totalChars && isLow(charCodeAt(cursor)) && isHigh(charCodeAt(cursor - 1))) {
      cursor += 1
    }
    const start = cursor

    let budget = Math.max(1, limitChars)
    const out: Record<Stream, string[]> = { stdout: [], stderr: [] }
    for (const chunk of entry.chunks) {
      if (budget <= 0) break
      const end = chunk.start + chunk.text.length
      if (end <= cursor) continue
      const skip = cursor > chunk.start ? cursor - chunk.start : 0
      let take = Math.min(chunk.text.length - skip, budget)
      if (take > 0 && skip + take < chunk.text.length) {
        const endIndex = skip + take
        if (isLow(chunk.text.charCodeAt(endIndex)) && isHigh(chunk.text.charCodeAt(endIndex - 1))) take -= 1
      }
      if (take <= 0) break
      out[chunk.stream].push(chunk.text.slice(skip, skip + take))
      cursor += take
      budget -= take
    }

    return {
      offset: start,
      nextOffset: cursor,
      stdout: out.stdout.join(''),
      stderr: out.stderr.join(''),
      dropped,
      truncated: cursor < entry.totalChars,
      totalChars: entry.totalChars,
      retainedChars: entry.totalChars - firstRetained,
      capChars: Math.max(1, limitChars),
    }
  }

  private signalGroup(child: ChildProcess, signal: NodeJS.Signals): string | null {
    if (child.pid === undefined) return null
    try {
      if (isWindows) child.kill(signal)
      else process.kill(-child.pid, signal)
      return signal
    } catch {
      try {
        child.kill(signal)
        return signal
      } catch {
        return null
      }
    }
  }

  private waitForExit(entry: Entry, timeoutMs: number): Promise<boolean> {
    if (entry.base.state !== 'running') return Promise.resolve(true)
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(entry.base.state !== 'running'), timeoutMs)
      timer.unref()
      entry.waiters.push(() => {
        clearTimeout(timer)
        resolve(true)
      })
    })
  }

  async stop(id: string): Promise<{ record: ProcessRecord; alreadyStopped: boolean; signal: string | null }> {
    const entry = this.require(id)
    const child = entry.child
    if (entry.base.state !== 'running' || !child) {
      return { record: this.snapshot(entry), alreadyStopped: true, signal: null }
    }

    entry.stopRequested = true
    const signal = this.signalGroup(child, 'SIGTERM')
    if (await this.waitForExit(entry, GRACE_MS)) return { record: this.snapshot(entry), alreadyStopped: false, signal }

    this.signalGroup(child, 'SIGKILL')
    await this.waitForExit(entry, KILL_WAIT_MS)
    return { record: this.snapshot(entry), alreadyStopped: false, signal: signal ? 'SIGKILL' : null }
  }

  /** Called on shutdown so no dev server outlives the session that started it. */
  async stopAll(): Promise<number> {
    const active = this.running()
    if (active.length === 0) return 0
    for (const entry of active) {
      entry.stopRequested = true
      if (entry.child) this.signalGroup(entry.child, 'SIGTERM')
    }
    await Promise.all(active.map((entry) => this.waitForExit(entry, GRACE_MS)))
    for (const entry of active) {
      if (entry.base.state === 'running' && entry.child) this.signalGroup(entry.child, 'SIGKILL')
    }
    await Promise.all(active.map((entry) => this.waitForExit(entry, KILL_WAIT_MS)))
    return active.length
  }

  /** The last resort for `process.on('exit')`, where only sync work can run. */
  killAllSync(): void {
    for (const entry of this.running()) {
      if (entry.child) this.signalGroup(entry.child, 'SIGKILL')
    }
  }

  get limits(): { maxProcesses: number; logChars: number; retainedRecords: number } {
    return { maxProcesses: this.config.maxProcesses, logChars: this.config.processLogChars, retainedRecords: MAX_RETAINED }
  }
}
