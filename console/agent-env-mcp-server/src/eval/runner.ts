/**
 * Run the golden tasks the way the plan says: a command per task, a real exit
 * code, an optional stdout fragment, a timeout. No model is asked whether it
 * thinks the command passed.
 *
 * R311: a golden task command is data (tools can save it with
 * `golden_task_save`), so it is never handed to a shell. The command is parsed
 * into one program and an argument array, shell control syntax is refused, and
 * the child gets the same secret-scrubbed environment as the test runner. A
 * task that needs a pipe, redirection or `&&` must be split into separate
 * tasks or moved into an explicit sandbox call.
 */
import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { tmpdir } from 'node:os'

import { buildScrubbedSandboxEnv } from '../store/sandboxes.js'
import type { GoldenRunResult, GoldenTask } from '../store/golden.js'

export interface GoldenSlowTask {
  id: string
  durationMs: number
  passed: boolean
}

export interface GoldenExecution {
  results: GoldenRunResult[]
  total: number
  passed: number
  failed: number
  passRate: number
  durationMs: number
  p95Ms: number
  /** R567: tasks at or above the slow threshold (default 500 ms), slowest first, capped at 20. */
  slowTasks: GoldenSlowTask[]
  /** R567: five slowest tasks of this run, always present for a quick client summary. */
  slowestTasks: GoldenSlowTask[]
  slowThresholdMs: number
}

interface CommandOutcome {
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  durationMs: number
  error?: string
}

const OUTPUT_LIMIT = 4_000

/** Parse a golden task command into argv without any shell interpretation. */
export function parseGoldenCommand(
  command: string,
): { ok: true; argv: string[] } | { ok: false; reason: string } {
  const argv: string[] = []
  let current = ''
  let tokenStarted = false
  let quote: "'" | '"' | null = null
  let escaped = false

  const pushToken = (): void => {
    if (tokenStarted) {
      argv.push(current)
      current = ''
      tokenStarted = false
    }
  }

  for (const char of command) {
    if (char === '\0') return { ok: false, reason: 'the command contains a NUL byte' }
    if (char === '\n' || char === '\r') return { ok: false, reason: 'shell syntax is not allowed: newlines are refused' }
    if (escaped) {
      if (quote === '"' && !['"', '\\', '$', '`'].includes(char)) {
        current += '\\'
      }
      current += char
      escaped = false
      tokenStarted = true
      continue
    }
    if (quote === "'") {
      if (char === "'") quote = null
      else current += char
      continue
    }
    if (char === '\\') {
      escaped = true
      tokenStarted = true
      continue
    }
    if (quote === '"') {
      if (char === '"') quote = null
      else if (char === '$' || char === '`') {
        return { ok: false, reason: 'shell syntax is not allowed: variable and command expansion are refused' }
      } else current += char
      continue
    }
    if (char === "'" || char === '"') {
      quote = char
      tokenStarted = true
      continue
    }
    if (/\s/.test(char)) {
      pushToken()
      continue
    }
    if ('|&;<>()$`'.includes(char)) {
      return { ok: false, reason: `shell syntax is not allowed (${char}); use a plain program and arguments` }
    }
    current += char
    tokenStarted = true
  }
  if (escaped) return { ok: false, reason: 'the command ends with an incomplete escape' }
  if (quote) return { ok: false, reason: 'the command has an unclosed quote' }
  pushToken()
  if (argv.length === 0 || !argv[0]) return { ok: false, reason: 'the command has no program' }
  return { ok: true, argv }
}

function runCommand(command: string, cwd: string, timeoutMs: number): Promise<CommandOutcome> {
  const startedAt = Date.now()
  return new Promise<CommandOutcome>((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false

    const finish = (exitCode: number | null, error?: string): void => {
      if (settled) return
      settled = true
      resolve({
        exitCode,
        stdout: stdout.slice(0, OUTPUT_LIMIT),
        stderr: stderr.slice(0, OUTPUT_LIMIT),
        timedOut,
        durationMs: Date.now() - startedAt,
        ...(error ? { error } : {}),
      })
    }

    const parsed = parseGoldenCommand(command)
    if (!parsed.ok) {
      finish(null, `command rejected: ${parsed.reason}`)
      return
    }

    const env = buildScrubbedSandboxEnv(cwd, {
      scrubHostEnv: false,
      // R566: short golden checks do not need a 2 GB V8 heap reservation;
      // a small heap cuts Node child startup on the default 30-task suite.
      maxMemoryMb: 256,
      networkPolicy: 'loopback-only',
    })
    if (process.env.HOME) env.HOME = process.env.HOME
    if (process.env.USERPROFILE) env.USERPROFILE = process.env.USERPROFILE
    env.TMPDIR = tmpdir()
    env.TEMP = tmpdir()
    env.TMP = tmpdir()
    env.CI = '1'

    let child
    try {
      // Resolve the current Node binary directly for `node ...` tasks; PATH
      // discovery adds avoidable latency to every short golden check.
      const program = /^node(\.exe)?$/i.test(parsed.argv[0]!) ? process.execPath : parsed.argv[0]!
      child = spawn(program, parsed.argv.slice(1), {
        cwd,
        env,
        shell: false,
        windowsHide: true,
      })
    } catch (error) {
      finish(null, error instanceof Error ? error.message : String(error))
      return
    }

    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)

    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')
    const append = (current: string, text: string): string => {
      if (!text || current.length >= OUTPUT_LIMIT * 2) return current
      return `${current + text}`.slice(0, OUTPUT_LIMIT * 2)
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
    child.on('error', (error) => {
      clearTimeout(timer)
      finish(null, error.message)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      finish(code)
    })
  })
}

/** p95 of the task durations: the slow tail the plan asks the nightly run to publish. */
export function p95(durations: number[]): number {
  if (durations.length === 0) return 0
  const sorted = [...durations].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1))
  return sorted[index]
}

export const GOLDEN_CONCURRENCY_DEFAULT = 8
export const GOLDEN_CONCURRENCY_MAX = 64
export const GOLDEN_SLOW_TASK_THRESHOLD_MS = 500
export const GOLDEN_SLOW_TASKS_MAX = 20
export const GOLDEN_SLOWEST_TASKS_MAX = 5

/** Resolve the golden task worker count: explicit option, env, then default 8. */
export function resolveGoldenConcurrency(explicit?: number): number {
  const envRaw = process.env.AGENT_ENV_GOLDEN_CONCURRENCY
  const envParsed = envRaw && /^[1-9]\d*$/.test(envRaw.trim()) ? Number.parseInt(envRaw.trim(), 10) : undefined
  const raw = explicit ?? envParsed ?? GOLDEN_CONCURRENCY_DEFAULT
  if (!Number.isFinite(raw)) return GOLDEN_CONCURRENCY_DEFAULT
  return Math.min(GOLDEN_CONCURRENCY_MAX, Math.max(1, Math.trunc(raw)))
}

export async function runGoldenTasks(
  tasks: GoldenTask[],
  options: { cwd?: string; onlyIds?: string[]; concurrency?: number; timeoutMs?: number; slowThresholdMs?: number } = {},
): Promise<GoldenExecution> {
  const startedAt = Date.now()
  const baseCwd = options.cwd ?? process.cwd()
  const wanted = options.onlyIds && options.onlyIds.length > 0 ? new Set(options.onlyIds) : null
  const selected = wanted ? tasks.filter((task) => wanted.has(task.id)) : tasks

  // R565: golden tasks are independent commands. Run a bounded pool in
  // parallel instead of one by one, and keep the result order equal to the
  // selected task order so readers and tests see the same stable list.
  const taskTimeoutMs = (task: GoldenTask): number => {
    if (options.timeoutMs === undefined) return task.timeoutMs
    const override = Math.trunc(options.timeoutMs)
    if (!Number.isFinite(override) || override < 1) return task.timeoutMs
    return override
  }
  const runOne = async (task: GoldenTask): Promise<GoldenRunResult> => {
    const cwd = task.cwd ? task.cwd : baseCwd
    const effectiveTimeoutMs = taskTimeoutMs(task)
    const outcome = await runCommand(task.command, cwd, effectiveTimeoutMs)
    const exitOk = outcome.exitCode === task.expectExitCode
    const stdoutOk = !task.expectStdoutContains || outcome.stdout.includes(task.expectStdoutContains)
    const passed = exitOk && stdoutOk && !outcome.timedOut
    let detail: string
    if (outcome.timedOut) {
      detail = `timeout after ${effectiveTimeoutMs} ms`
    } else if (outcome.exitCode === null && outcome.error) {
      detail = outcome.error
    } else if (!exitOk) {
      detail = `exit ${outcome.exitCode ?? 'none'}, expected ${task.expectExitCode}${
        outcome.stderr.trim() ? `: ${outcome.stderr.trim().split('\n').slice(-2).join(' ')}` : ''
      }`
    } else if (!stdoutOk) {
      detail = `stdout does not contain "${task.expectStdoutContains}"`
    } else {
      detail = `exit ${outcome.exitCode} in ${outcome.durationMs} ms`
    }
    return { id: task.id, passed, durationMs: outcome.durationMs, detail: detail.slice(0, 400) }
  }
  const concurrency = Math.min(resolveGoldenConcurrency(options.concurrency), Math.max(1, selected.length))
  const results: GoldenRunResult[] = new Array(selected.length)
  let nextIndex = 0
  const worker = async (): Promise<void> => {
    while (true) {
      const current = nextIndex
      nextIndex += 1
      if (current >= selected.length) return
      results[current] = await runOne(selected[current]!)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))

  const passed = results.filter((result) => result.passed).length
  const total = results.length
  const slowThresholdMs = typeof options.slowThresholdMs === 'number' && Number.isFinite(options.slowThresholdMs)
    ? Math.max(1, Math.trunc(options.slowThresholdMs))
    : GOLDEN_SLOW_TASK_THRESHOLD_MS
  const bySlow = [...results].sort((a, b) => b.durationMs - a.durationMs || a.id.localeCompare(b.id))
  const slowTasks: GoldenSlowTask[] = bySlow
    .filter((result) => result.durationMs >= slowThresholdMs)
    .slice(0, GOLDEN_SLOW_TASKS_MAX)
    .map((result) => ({ id: result.id, durationMs: result.durationMs, passed: result.passed }))
  const slowestTasks: GoldenSlowTask[] = bySlow
    .slice(0, GOLDEN_SLOWEST_TASKS_MAX)
    .map((result) => ({ id: result.id, durationMs: result.durationMs, passed: result.passed }))
  return {
    results,
    total,
    passed,
    failed: total - passed,
    passRate: total === 0 ? 0 : passed / total,
    durationMs: Date.now() - startedAt,
    p95Ms: p95(results.map((result) => result.durationMs)),
    slowTasks,
    slowestTasks,
    slowThresholdMs,
  }
}
