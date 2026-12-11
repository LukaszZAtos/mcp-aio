/**
 * Run the golden tasks the way the plan says: a command per task, a real exit
 * code, an optional stdout fragment, a timeout. No model is asked whether it
 * thinks the command passed.
 */
import { spawn } from 'node:child_process'

import type { GoldenRunResult, GoldenTask } from '../store/golden.js'

export interface GoldenExecution {
  results: GoldenRunResult[]
  total: number
  passed: number
  failed: number
  passRate: number
  durationMs: number
  p95Ms: number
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

    let child
    try {
      child = spawn('/bin/sh', ['-c', command], { cwd, env: { ...process.env, CI: '1' } })
    } catch (error) {
      finish(null, error instanceof Error ? error.message : String(error))
      return
    }

    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
      if (stdout.length > OUTPUT_LIMIT * 2) stdout = stdout.slice(0, OUTPUT_LIMIT * 2)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
      if (stderr.length > OUTPUT_LIMIT * 2) stderr = stderr.slice(0, OUTPUT_LIMIT * 2)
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

export async function runGoldenTasks(
  tasks: GoldenTask[],
  options: { cwd?: string; onlyIds?: string[] } = {},
): Promise<GoldenExecution> {
  const startedAt = Date.now()
  const baseCwd = options.cwd ?? process.cwd()
  const wanted = options.onlyIds && options.onlyIds.length > 0 ? new Set(options.onlyIds) : null
  const selected = wanted ? tasks.filter((task) => wanted.has(task.id)) : tasks

  const results: GoldenRunResult[] = []
  for (const task of selected) {
    const cwd = task.cwd ? task.cwd : baseCwd
    const outcome = await runCommand(task.command, cwd, task.timeoutMs)
    const exitOk = outcome.exitCode === task.expectExitCode
    const stdoutOk = !task.expectStdoutContains || outcome.stdout.includes(task.expectStdoutContains)
    const passed = exitOk && stdoutOk && !outcome.timedOut
    let detail: string
    if (outcome.timedOut) {
      detail = `timeout after ${task.timeoutMs} ms`
    } else if (!exitOk) {
      detail = `exit ${outcome.exitCode ?? 'none'}, expected ${task.expectExitCode}${
        outcome.stderr.trim() ? `: ${outcome.stderr.trim().split('\n').slice(-2).join(' ')}` : ''
      }`
    } else if (!stdoutOk) {
      detail = `stdout does not contain "${task.expectStdoutContains}"`
    } else {
      detail = `exit ${outcome.exitCode} in ${outcome.durationMs} ms`
    }
    results.push({ id: task.id, passed, durationMs: outcome.durationMs, detail: detail.slice(0, 400) })
  }

  const passed = results.filter((result) => result.passed).length
  const total = results.length
  return {
    results,
    total,
    passed,
    failed: total - passed,
    passRate: total === 0 ? 0 : passed / total,
    durationMs: Date.now() - startedAt,
    p95Ms: p95(results.map((result) => result.durationMs)),
  }
}
