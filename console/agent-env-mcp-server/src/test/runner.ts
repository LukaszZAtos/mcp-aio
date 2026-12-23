/**
 * Detection and execution of a project's own test suite.
 *
 * The contract: a caller names a directory, this module says which runner owns
 * it (and why), runs it without a shell, and returns the runner's report as
 * counts and failures. It never guesses a count: when the output cannot be
 * parsed, `summary` is null and the exit code plus the explanation carry the
 * verdict.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { redactMessage, redactText } from '../lib/redact.js'
import { safeHead, safeTail } from '../lib/text-safety.js'
import { buildScrubbedSandboxEnv } from '../store/sandboxes.js'
import {
  parseRunnerOutput,
  type ParsedReport,
  type TestFailure,
  type TestRunnerId,
  type TestSummary,
} from './parsers.js'

export const DEFAULT_TEST_TIMEOUT_MS = 180_000
export const MIN_TEST_TIMEOUT_MS = 1_000
export const MAX_TEST_TIMEOUT_MS = 900_000
const MAX_STORED_FAILURES = 50
const MAX_RAW_OUTPUT = 1_000_000
const KILL_GRACE_MS = 3_000

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'

export interface TestDetection {
  cwd: string
  runner: TestRunnerId | null
  projectFile?: string
  packageManager?: PackageManager
  evidence: string[]
  command: string[]
  displayCommand: string
  rejected: Array<{ source: string; reason: string }>
  reason?: string
}

async function exists(path: string): Promise<boolean> {
  try {
    await fs.stat(path)
    return true
  } catch {
    return false
  }
}

async function readJson(path: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await fs.readFile(path, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

async function firstExisting(dir: string, names: string[]): Promise<string | null> {
  for (const name of names) {
    if (await exists(join(dir, name))) return name
  }
  return null
}

async function hasFilesMatching(dir: string, pattern: RegExp): Promise<boolean> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isFile() && pattern.test(entry.name)) return true
    }
  } catch {
    return false
  }
  return false
}

async function detectPackageManager(cwd: string): Promise<PackageManager> {
  if ((await exists(join(cwd, 'bun.lock'))) || (await exists(join(cwd, 'bun.lockb')))) return 'bun'
  if (await exists(join(cwd, 'pnpm-lock.yaml'))) return 'pnpm'
  if (await exists(join(cwd, 'yarn.lock'))) return 'yarn'
  return 'npm'
}

function binPath(cwd: string, name: string): string {
  const suffix = process.platform === 'win32' ? '.cmd' : ''
  return join(cwd, 'node_modules', '.bin', `${name}${suffix}`)
}

async function runnerCommand(
  runner: TestRunnerId,
  opts: { cwd: string; packageManager: PackageManager; filter?: string; reportFile?: string },
): Promise<string[]> {
  const filter = opts.filter?.trim() || undefined
  if (runner === 'node') {
    return ['node', '--test', '--test-reporter=tap', ...(filter ? ['--test-name-pattern', filter] : [])]
  }
  if (runner === 'go') {
    return ['go', 'test', '-json', './...', ...(filter ? ['-run', filter] : [])]
  }
  if (runner === 'cargo') {
    return ['cargo', 'test', '--no-fail-fast', ...(filter ? [filter] : [])]
  }
  if (runner === 'script') {
    return opts.packageManager === 'npm' ? ['npm', 'run', 'test'] : [opts.packageManager, 'run', 'test']
  }
  if (runner === 'pytest') {
    const python = process.platform === 'win32' ? 'python' : 'python3'
    const report = opts.reportFile ?? '<junit.xml>'
    return [python, '-m', 'pytest', '-q', '--junitxml', report, ...(filter ? ['-k', filter] : [])]
  }
  const report = opts.reportFile ?? (runner === 'vitest' ? '<vitest.json>' : '<jest.json>')
  const tail = runner === 'vitest'
    ? ['run', '--reporter=json', '--outputFile', report, ...(filter ? ['-t', filter] : [])]
    : ['--json', '--outputFile', report, '--ci', ...(filter ? ['-t', filter] : [])]
  // An installed runner is called by its own binary. When the project has not
  // installed it, the package manager's executor is used, and its own error
  // ("command not found") reaches the caller instead of a fabricated result.
  const local = binPath(opts.cwd, runner)
  return (await exists(local)) ? [local, ...tail] : executor(opts.packageManager, runner, tail)
}

function executor(packageManager: PackageManager, runner: TestRunnerId, tail: string[]): string[] {
  if (packageManager === 'pnpm') return ['pnpm', 'exec', runner, ...tail]
  if (packageManager === 'yarn') return ['yarn', runner, ...tail]
  if (packageManager === 'bun') return ['bunx', runner, ...tail]
  return ['npm', 'exec', '--', runner, ...tail]
}

/**
 * Which runner owns this directory, and the evidence for that answer. The
 * order is deliberate: a Node project that also has a `go.mod` at its root is
 * still a Node project for the `test` script it declares.
 */
export async function detectTestRunner(cwd: string): Promise<TestDetection> {
  const rejected: Array<{ source: string; reason: string }> = []
  const detection = async (runner: TestRunnerId, projectFile: string, evidence: string[], packageManager?: PackageManager): Promise<TestDetection> => {
    const command = await runnerCommand(runner, { cwd, packageManager: packageManager ?? 'npm' })
    return {
      cwd,
      runner,
      projectFile,
      ...(packageManager ? { packageManager } : {}),
      evidence,
      command,
      displayCommand: command.join(' '),
      rejected,
    }
  }

  if (await exists(join(cwd, 'package.json'))) {
    const pkg = await readJson(join(cwd, 'package.json'))
    if (!pkg) {
      rejected.push({ source: 'package.json', reason: 'package.json exists but is not valid JSON' })
    } else {
      const packageManager = await detectPackageManager(cwd)
      const deps = {
        ...((pkg['devDependencies'] as Record<string, string> | undefined) ?? {}),
        ...((pkg['dependencies'] as Record<string, string> | undefined) ?? {}),
      }
      const script = typeof (pkg['scripts'] as Record<string, string> | undefined)?.['test'] === 'string'
        ? ((pkg['scripts'] as Record<string, string>)['test'] as string)
        : ''
      const vitestConfig = await firstExisting(cwd, [
        'vitest.config.ts',
        'vitest.config.js',
        'vitest.config.mjs',
        'vitest.config.mts',
      ])
      const jestConfig = await firstExisting(cwd, [
        'jest.config.js',
        'jest.config.ts',
        'jest.config.mjs',
        'jest.config.cjs',
        'jest.config.json',
      ])

      if (deps['vitest'] || /(^|[^a-z])vitest($|[^a-z])/i.test(script) || vitestConfig) {
        return detection('vitest', 'package.json', [
          deps['vitest'] ? `devDependency vitest@${deps['vitest']}` : `no vitest dependency`,
          vitestConfig ? `config file ${vitestConfig}` : '',
          script ? `test script: ${script}` : '',
        ].filter(Boolean), packageManager)
      }
      if (deps['jest'] || /(^|[^a-z])jest($|[^a-z])/i.test(script) || jestConfig) {
        return detection('jest', 'package.json', [
          deps['jest'] ? `devDependency jest@${deps['jest']}` : 'no jest dependency',
          jestConfig ? `config file ${jestConfig}` : '',
          script ? `test script: ${script}` : '',
        ].filter(Boolean), packageManager)
      }
      if (/node\s+--test/.test(script)) {
        return detection('node', 'package.json', [`test script: ${script}`], packageManager)
      }
      if (script) {
        // The project already says how to run its tests. Running that script is
        // better than guessing, and `summary: null` says the report is the exit
        // code. This branch only runs when no runner above claimed the project.
        return detection('script', 'package.json', [
          `test script: ${script}`,
          'the script writes no report this tool can parse, so the verdict is the exit code',
        ], packageManager)
      }
      const nodeTestFile =
        (await hasFilesMatching(join(cwd, 'test'), /\.(test|spec)\.(mjs|cjs|js|mts|ts)$/)) ||
        (await hasFilesMatching(join(cwd, 'tests'), /\.(test|spec)\.(mjs|cjs|js|mts|ts)$/)) ||
        (await hasFilesMatching(join(cwd, 'src'), /\.(test|spec)\.(mjs|cjs|js|mts|ts)$/))
      if (nodeTestFile) {
        return detection('node', 'package.json', [
          'test files named *.test.* or *.spec.* and no test script and no vitest/jest dependency',
        ], packageManager)
      }
      rejected.push({
        source: 'package.json',
        reason: 'no "test" script, no test files and no vitest/jest dependency',
      })
    }
  }

  if (await exists(join(cwd, 'go.mod'))) {
    return detection('go', 'go.mod', ['go.mod present'])
  }
  if (await exists(join(cwd, 'Cargo.toml'))) {
    return detection('cargo', 'Cargo.toml', ['Cargo.toml present'])
  }

  const pythonMarker = await firstExisting(cwd, ['pyproject.toml', 'pytest.ini', 'setup.cfg', 'tox.ini'])
  const pythonTests =
    (await hasFilesMatching(join(cwd, 'tests'), /^test_.*\.py$/)) ||
    (await hasFilesMatching(join(cwd, 'test'), /^test_.*\.py$/)) ||
    (await hasFilesMatching(cwd, /^test_.*\.py$/))
  if (pythonMarker || pythonTests) {
    return detection('pytest', pythonMarker ?? 'tests/', [
      pythonMarker ? `${pythonMarker} present` : '',
      pythonTests ? 'test_*.py files present' : '',
    ].filter(Boolean))
  }
  rejected.push({ source: 'python', reason: 'no pyproject.toml, pytest.ini, setup.cfg, tox.ini or test_*.py file' })

  const checked = ['package.json (vitest, jest, node --test, test script)', 'go.mod', 'Cargo.toml', 'pytest markers or test_*.py']
  return {
    cwd,
    runner: null,
    evidence: [],
    command: [],
    displayCommand: '',
    rejected,
    reason: `No supported test runner found in ${cwd}. Checked: ${checked.join('; ')}. ${rejected.length > 0 ? rejected.map((r) => `${r.source}: ${r.reason}`).join(' / ') : ''}`.trim(),
  }
}

export interface TestRunOutcome extends ParsedReport {
  ok: boolean
  runId: string
  runner: TestRunnerId
  cwd: string
  command: string[]
  displayCommand: string
  exitCode: number | null
  signal: string | null
  timedOut: boolean
  durationMs: number
  explanation: string
  output: string
  truncated: boolean
  outputChars: number
  startedAt: string
  finishedAt: string
  reportSource: 'runner-file' | 'stdout'
}

export interface TestRunOptions {
  cwd: string
  runner?: TestRunnerId
  filter?: string
  timeoutMs?: number
  maxOutputChars: number
}

interface SpawnOutcome {
  exitCode: number | null
  signal: string | null
  timedOut: boolean
  durationMs: number
  stdout: string
  stderr: string
  truncated: boolean
  spawnError?: string
}

/** R311: arguments that cmd.exe would interpret when a .cmd/.bat runner needs a shell. */
export function hasWindowsShellMetacharacter(value: string): boolean {
  return /[&|<>^%!\r\n"()]/.test(value)
}

function runChild(argv: string[], cwd: string, timeoutMs: number, capChars: number): Promise<SpawnOutcome> {
  return new Promise((resolvePromise) => {
    const started = Date.now()
    const env = buildScrubbedSandboxEnv(cwd, {
      scrubHostEnv: false,
      maxMemoryMb: 2048,
      networkPolicy: 'loopback-only',
    })
    // The runner needs the real home (caches, toolchains) and a writable temp
    // directory; the secret-scrubbed copy above keeps every token out of it.
    if (process.env.HOME) env.HOME = process.env.HOME
    if (process.env.USERPROFILE) env.USERPROFILE = process.env.USERPROFILE
    env.TMPDIR = tmpdir()
    env.TEMP = tmpdir()
    env.TMP = tmpdir()
    env.CI = '1'

    const needsShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(argv[0] ?? '')
    if (needsShell && argv.some(hasWindowsShellMetacharacter)) {
      resolvePromise({
        exitCode: null,
        signal: null,
        timedOut: false,
        durationMs: Date.now() - started,
        stdout: '',
        stderr: '',
        truncated: false,
        spawnError: 'Windows shell metacharacters are not allowed in .cmd/.bat runner arguments.',
      })
      return
    }
    let child
    try {
      child = spawn(argv[0]!, argv.slice(1), {
        cwd,
        env,
        shell: needsShell,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      resolvePromise({
        exitCode: null,
        signal: null,
        timedOut: false,
        durationMs: Date.now() - started,
        stdout: '',
        stderr: '',
        truncated: false,
        spawnError: error instanceof Error ? error.message : String(error),
      })
      return
    }

    let stdout = ''
    let stderr = ''
    let truncated = false
    const keep = (text: string, current: string): string => {
      if (!text) return current
      if (current.length >= capChars) {
        truncated = true
        return current
      }
      const next = current + text
      if (next.length > capChars) {
        truncated = true
        return safeHead(next, capChars)
      }
      return next
    }
    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_RAW_OUTPUT) stdout = keep(stdoutDecoder.write(chunk), stdout)
    })
    child.stdout?.on('end', () => {
      if (stdout.length < MAX_RAW_OUTPUT) stdout = keep(stdoutDecoder.end(), stdout)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_RAW_OUTPUT) stderr = keep(stderrDecoder.write(chunk), stderr)
    })
    child.stderr?.on('end', () => {
      if (stderr.length < MAX_RAW_OUTPUT) stderr = keep(stderrDecoder.end(), stderr)
    })

    let timedOut = false
    let killTimer: NodeJS.Timeout | undefined
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
      killTimer = setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS)
    }, timeoutMs)

    let settled = false
    const finish = (outcome: SpawnOutcome): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (killTimer) clearTimeout(killTimer)
      resolvePromise(outcome)
    }

    child.once('error', (error: NodeJS.ErrnoException) => {
      finish({
        exitCode: null,
        signal: null,
        timedOut,
        durationMs: Date.now() - started,
        stdout,
        stderr,
        truncated,
        spawnError: error.code === 'ENOENT' ? `${argv[0]} was not found on PATH` : error.message,
      })
    })
    child.once('close', (code, signal) => {
      finish({
        exitCode: code,
        signal: signal ?? null,
        timedOut,
        durationMs: Date.now() - started,
        stdout,
        stderr,
        truncated,
      })
    })
  })
}

function capTail(text: string, cap: number): string {
  if (text.length <= cap) return text
  return `... [first ${text.length - cap} chars omitted; cap ${cap} chars, total ${text.length} chars]\n${safeTail(text, cap)}`
}

export async function runTests(options: TestRunOptions): Promise<TestRunOutcome> {
  const cwd = options.cwd
  let runner: TestRunnerId
  let packageManager: PackageManager
  if (options.runner) {
    runner = options.runner
    packageManager = await detectPackageManager(cwd)
  } else {
    const detection = await detectTestRunner(cwd)
    if (!detection.runner) {
      throw new Error(detection.reason ?? `No supported test runner found in ${cwd}.`)
    }
    runner = detection.runner
    packageManager = detection.packageManager ?? 'npm'
  }

  const timeoutMs = Math.min(
    Math.max(options.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS, MIN_TEST_TIMEOUT_MS),
    MAX_TEST_TIMEOUT_MS,
  )
  const runId = `trun_${randomUUID().replace(/-/g, '').slice(0, 20)}`
  const reportDir = await fs.mkdtemp(join(tmpdir(), 'mcp-aio-test-'))
  const reportFile = join(reportDir, runner === 'pytest' ? 'report.xml' : 'report.json')
  const command = await runnerCommand(runner, {
    cwd,
    packageManager,
    ...(options.filter ? { filter: options.filter } : {}),
    reportFile,
  })
  const startedAt = new Date().toISOString()
  const outcome = await runChild(command, cwd, timeoutMs, options.maxOutputChars)
  const finishedAt = new Date().toISOString()

  let reportText = ''
  let reportSource: TestRunOutcome['reportSource'] = 'stdout'
  try {
    reportText = await fs.readFile(reportFile, 'utf8')
    if (reportText.trim()) reportSource = 'runner-file'
  } catch {
    reportText = ''
  }
  await fs.rm(reportDir, { recursive: true, force: true }).catch(() => undefined)

  const parsed = parseRunnerOutput(
    runner,
    reportText || outcome.stdout,
    reportText ? '' : outcome.stderr,
  )

  const failures = redactMessage(parsed.failures)
  const summary = parsed.summary
  const ok =
    !outcome.timedOut &&
    !outcome.spawnError &&
    outcome.exitCode === 0 &&
    (summary ? summary.failed === 0 : true)

  const explanation = redactText(buildExplanation({
    runner,
    ok,
    timedOut: outcome.timedOut,
    timeoutMs,
    exitCode: outcome.exitCode,
    signal: outcome.signal,
    spawnError: outcome.spawnError ? redactText(outcome.spawnError) : outcome.spawnError,
    summary,
    failures,
    filter: options.filter,
    reportSource,
    stderr: redactText(outcome.stderr),
  }))

  const combined = redactText([outcome.stdout, outcome.stderr]
    .filter((part) => part.trim())
    .join('\n--- stderr ---\n'))
  const output = capTail(combined, options.maxOutputChars)

  return {
    ok,
    runId,
    runner,
    cwd,
    command,
    displayCommand: redactText(command.join(' ')),
    exitCode: outcome.exitCode,
    signal: outcome.signal,
    timedOut: outcome.timedOut,
    durationMs: outcome.durationMs,
    summary,
    failures,
    parser: parsed.parser,
    explanation,
    output,
    truncated: outcome.truncated || combined.length > options.maxOutputChars,
    outputChars: combined.length,
    startedAt,
    finishedAt,
    reportSource,
  }
}

function buildExplanation(input: {
  runner: TestRunnerId
  ok: boolean
  timedOut: boolean
  timeoutMs: number
  exitCode: number | null
  signal: string | null
  spawnError?: string
  summary: TestSummary | null
  failures: TestFailure[]
  filter?: string
  reportSource: 'runner-file' | 'stdout'
  stderr: string
}): string {
  if (input.timedOut) {
    return `Timed out after ${input.timeoutMs} ms; the runner was killed. Partial results may be incomplete.`
  }
  if (input.spawnError) return `Could not start the test runner: ${input.spawnError}.`
  if (!input.summary) {
    if (input.runner === 'script' && input.exitCode === 0) {
      return "The project's own test script exited 0. It writes no report this tool can parse, so the verdict is the exit code and `summary` is null."
    }
    const tail = input.stderr.trim().split('\n').slice(-3).join(' | ')
    return `Runner exited with code ${input.exitCode ?? 'null'} and wrote no parseable report${tail ? `: ${tail.slice(0, 400)}` : '.'}`
  }
  const first = input.summary
  const head = `${first.passed} passed, ${first.failed} failed, ${first.skipped} skipped of ${first.total}`
  if (input.ok) return `${head}.`
  const names = input.failures.slice(0, 5).map((f) => f.test).join(', ')
  const more = input.failures.length > 5 ? ` and ${input.failures.length - 5} more` : ''
  return `${head}. Failed: ${names || 'see output'}${more}.${input.filter ? ` Filter: ${input.filter}.` : ''}`
}

export interface StoredRun {
  version: 1
  runId: string
  at: string
  cwd: string
  runner: TestRunnerId
  ok: boolean
  timedOut: boolean
  exitCode: number | null
  summary: TestSummary | null
  failures: TestFailure[]
  outputTail: string
}

export async function saveLastRun(dir: string, run: TestRunOutcome): Promise<string> {
  await fs.mkdir(dir, { recursive: true })
  const file = join(dir, 'last.json')
  const stored: StoredRun = {
    version: 1,
    runId: run.runId,
    at: run.finishedAt,
    cwd: run.cwd,
    runner: run.runner,
    ok: run.ok,
    timedOut: run.timedOut,
    exitCode: run.exitCode,
    summary: run.summary,
    failures: redactMessage(run.failures.slice(0, MAX_STORED_FAILURES)),
    outputTail: redactText(safeTail(run.output, 4000)),
  }
  const temp = `${file}.${process.pid}.tmp`
  await fs.writeFile(temp, `${JSON.stringify(stored, null, 2)}\n`, 'utf8')
  await fs.rename(temp, file)
  return file
}

export async function readLastRun(dir: string): Promise<StoredRun | null> {
  try {
    const raw = await fs.readFile(join(dir, 'last.json'), 'utf8')
    const parsed = JSON.parse(raw) as StoredRun
    return parsed && parsed.version === 1 ? parsed : null
  } catch {
    return null
  }
}

/**
 * A rerun narrows the suite to the names that failed. Each runner has its own
 * filter syntax, and a name is a literal, so every regex metacharacter is
 * escaped before it becomes a pattern.
 */
export function buildFailureFilter(
  runner: TestRunnerId,
  names: string[],
): { filter?: string; applied: boolean; reason?: string; names: string[] } {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
  if (unique.length === 0) return { applied: false, reason: 'the last run recorded no failures', names: [] }
  if (runner === 'script') {
    return {
      applied: false,
      reason: 'the project test script writes no per-test report, so a single failure cannot be selected',
      names: unique,
    }
  }
  if (runner === 'cargo') {
    return unique.length === 1
      ? { filter: unique[0], applied: true, names: unique }
      : { applied: false, reason: 'cargo accepts a single name filter, so a rerun of several failures is not supported', names: unique }
  }
  const escaped = unique.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const filter = runner === 'pytest' ? escaped.join(' or ') : escaped.join('|')
  if (filter.length > 400) {
    return { applied: false, reason: `the combined filter is ${filter.length} characters, above the 400 character limit`, names: unique }
  }
  return { filter, applied: true, names: unique }
}
