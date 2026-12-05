/**
 * The local half of `explain_error`: pull the failure signal out of a log
 * without guessing. Every field here is something the text actually said — an
 * error line, a frame with a file and a line, a command, an exit code — so the
 * model mode can be given facts instead of the whole transcript.
 *
 * Resolution of a frame against the workspace and the repository needs the
 * filesystem, so it happens in the runner; this module stays pure and testable.
 */

export interface ErrorLine {
  type: string
  message: string
  /** 1-based line in the input where the error line was found. */
  line: number
}

export interface FrameRef {
  raw: string
  file: string | null
  line: number | null
  column: number | null
}

export interface CommandRef {
  command: string
  source: string
  line: number
}

export interface ErrorSignal {
  error: ErrorLine | null
  errors: ErrorLine[]
  frames: FrameRef[]
  command: CommandRef | null
  exitCode: number | null
}

export interface Cause {
  cause: string
  rule: string
  confidence: 'high' | 'medium'
  evidence: string[]
  next: string
}

const MAX_ERRORS = 5
const MAX_FRAMES = 8

// `TypeError: x is not a function`, `Uncaught Error: boom`, `ModuleNotFoundError:
// No module named 'x'`. The type must look like an error class, so a log line
// that merely contains a colon is not mistaken for one.
const ERROR_LINE = /^\s*(?:Uncaught\s+|Unhandled\s+)?((?:[A-Za-z_$][\w.$]*)?(?:Error|Exception|Panic))\s*:\s*(.+?)\s*$/
// `src/app.ts(12,5): error TS2345: Argument of type …`
const TS_ERROR = /^\s*(.+?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s*(.+?)\s*$/
// Rust: `error[E0382]: borrow of moved value: `x``
const RUST_ERROR = /^\s*error(?:\[[A-Z]\d+\])?:\s+(.+?)\s*$/
// Python: `pytest.… - AssertionError: assert 1 == 2`
const PY_ERROR = /^([A-Za-z_][\w.]*(?:Error|Exception)):\s*(.+?)\s*$/
// `npm ERR! code ELIFECYCLE`
const NPM_CODE = /^\s*npm (?:ERR!|error) code (\S+)\s*$/

const FRAME_PATTERNS: Array<{ pattern: RegExp; source: 'js' | 'python' | 'compiler' | 'vitest' }> = [
  // `at fn (/app/src/a.ts:12:34)` and `at /app/src/a.ts:12:34`
  { pattern: /^\s+at\s+(?:async\s+)?(?:[^\s()]+\s+\()?([^()\s]+):(\d+):(\d+)\)?\s*$/, source: 'js' },
  // `File "/app/app.py", line 12, in main`
  { pattern: /^\s*File "([^"]+)", line (\d+), in .+$/, source: 'python' },
  // `src/app.ts(12,5): error TS2345: …`
  { pattern: /^\s*(.+?)\((\d+),(\d+)\):\s+(?:error|warning)\s+\w+:/, source: 'compiler' },
  // vitest prints a frame as `❯ src/app.test.ts:12:18`
  { pattern: /^\s*[❯›]\s+([^()\s]+):(\d+):(\d+)\s*$/, source: 'vitest' },
  // `src/app.ts:12:5 - error TS2345: …`
  { pattern: /^\s*(.+?):(\d+):(\d+)\s+-\s+(?:error|warning)\s+\w+:/, source: 'compiler' },
]

const EXIT_CODE = /(?:process completed with exit code|exited with (?:code|status)|exit (?:code|status)|code:?)\s*(\d{1,3})\b/i
const COMMAND_PATTERNS: Array<{ pattern: RegExp; source: string }> = [
  { pattern: /^\s*(?:Command failed|command failed):\s*(.+?)\s*$/, source: 'command failed' },
  { pattern: /^\s*Run\s+(npm|npx|pnpm|yarn|bun|node|tsc|vitest|jest|pytest|cargo|go|make|docker)\b(.+?)\s*$/, source: 'ci step' },
  { pattern: /^\s*\$\s+(.+?)\s*$/, source: 'prompt' },
  { pattern: /^\s*>\s+([\w@./-]+(?:\s+[\w@./-]+)*)\s*$/, source: 'package script' },
]

function frameOf(line: string): FrameRef | null {
  for (const { pattern } of FRAME_PATTERNS) {
    const match = pattern.exec(line)
    if (!match) continue
    return {
      raw: line.trim().slice(0, 300),
      file: match[1]?.trim() ?? null,
      line: Number.isFinite(Number(match[2])) ? Number(match[2]) : null,
      column: Number.isFinite(Number(match[3])) ? Number(match[3]) : null,
    }
  }
  return null
}

/** Every fact the log states about its own failure, in the order it stated it. */
export function extractErrorSignal(text: string, maxFrames = MAX_FRAMES): ErrorSignal {
  const lines = text.split(/\r?\n/)
  const errors: ErrorLine[] = []
  const frames: FrameRef[] = []
  const seenFrames = new Set<string>()
  let exitCode: number | null = null

  const pushError = (type: string, message: string, index: number) => {
    if (errors.length >= MAX_ERRORS) return
    const clean = message.trim()
    if (!clean) return
    if (errors.some((entry) => entry.type === type && entry.message === clean)) return
    errors.push({ type, message: clean.slice(0, 500), line: index + 1 })
  }

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]

    const typed = ERROR_LINE.exec(raw) ?? PY_ERROR.exec(raw)
    if (typed) pushError(typed[1], typed[2], index)

    const ts = TS_ERROR.exec(raw)
    if (ts) pushError(ts[4], `${ts[1]}(${ts[2]},${ts[3]}): ${ts[5]}`, index)

    const rust = RUST_ERROR.exec(raw)
    if (rust) pushError('error', rust[1], index)

    const npm = NPM_CODE.exec(raw)
    if (npm) pushError('npm', `npm exited with code ${npm[1]}`, index)

    const frame = frameOf(raw)
    if (frame && frames.length < maxFrames) {
      const key = `${frame.file}:${frame.line}:${frame.column}`
      if (!seenFrames.has(key)) {
        seenFrames.add(key)
        frames.push(frame)
      }
    }

    if (exitCode === null) {
      const exit = EXIT_CODE.exec(raw)
      if (exit) exitCode = Number(exit[1])
    }
  }

  // A command is searched by priority, not by position: the CI step that ran the
  // suite matters more than a later `$ echo` in its output.
  let command: CommandRef | null = null
  for (const { pattern, source } of COMMAND_PATTERNS) {
    for (let index = 0; index < lines.length; index += 1) {
      const match = pattern.exec(lines[index])
      if (!match) continue
      const value = (match[2] !== undefined ? `${match[1]}${match[2]}` : match[1]).trim()
      if (!value) continue
      command = { command: value.slice(0, 300), source, line: index + 1 }
      break
    }
    if (command) break
  }

  return { error: errors[0] ?? null, errors, frames, command, exitCode }
}

interface CauseRule {
  rule: string
  cause: string
  confidence: 'high' | 'medium'
  pattern: RegExp
  next: string
}

// Ordered from the most specific signal to the most general: the first rules
// that match are the ones worth reading first.
const CAUSE_RULES: CauseRule[] = [
  {
    rule: 'module-not-found',
    cause: 'A module, package or import path could not be resolved.',
    confidence: 'high',
    pattern:
      /Cannot find module|MODULE_NOT_FOUND|Module not found|ModuleNotFoundError|No module named|ERR_MODULE_NOT_FOUND|Could not resolve/i,
    next: 'Check the import path and the package name, then install the dependency (npm ci, pip install -r requirements.txt) in the same folder the command ran in.',
  },
  {
    rule: 'type-error',
    cause: 'The compiler rejected a type, so the code does not match its own declarations.',
    confidence: 'high',
    pattern: /error TS\d+|is not assignable to type|Type '.*' is not assignable|tsc.*error|mypy|type error/i,
    next: 'Read the first TS error and fix it before the rest: later errors are usually consequences. Re-run the type check alone to confirm.',
  },
  {
    rule: 'assertion',
    cause: 'A test or assertion failed: the code ran and produced a different value than expected.',
    confidence: 'high',
    pattern: /AssertionError|Assertion failed|expected .* (?:to be|to equal|received)|toBe\(|toEqual\(|assert\s|FAIL\s+\S+\.(?:test|spec)\./i,
    next: 'Run that single test file, then compare the expected value with what the code produced; the diff is the bug or the wrong expectation.',
  },
  {
    rule: 'network',
    cause: 'A network call failed: the host was unreachable, refused the connection or timed out.',
    confidence: 'high',
    pattern: /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|getaddrinfo|socket hang up|timed out|timeout of \d+ms exceeded|fetch failed/i,
    next: 'Check that the service is running and that the URL, port and credentials are the ones this environment expects; retry once the dependency answers.',
  },
  {
    rule: 'permission',
    cause: 'A file or folder was not accessible with the permissions this process has.',
    confidence: 'high',
    pattern: /EACCES|EPERM|Permission denied|permission denied|Operation not permitted/i,
    next: 'Check the owner and mode of the path in the message, and whether the process runs as a user that may write there.',
  },
  {
    rule: 'missing-file',
    cause: 'A path the command needed does not exist.',
    confidence: 'medium',
    pattern: /ENOENT|no such file or directory|cannot find the path|does not exist/i,
    next: 'Confirm the working directory and the relative path: the file is usually one folder above or below where the command looked.',
  },
  {
    rule: 'syntax',
    cause: 'The source could not be parsed, so nothing in that file ran.',
    confidence: 'high',
    pattern: /SyntaxError|Unexpected token|Unexpected end of|ParseError|invalid syntax/i,
    next: 'Open the file and line in the message; a missing bracket, comma or quote is the usual cause.',
  },
  {
    rule: 'address-in-use',
    cause: 'The port the process tried to bind is already taken.',
    confidence: 'high',
    pattern: /EADDRINUSE|address already in use/i,
    next: 'Stop the process holding the port (proc_list and proc_stop, or lsof -i) or start this one on another port.',
  },
  {
    rule: 'undefined-access',
    cause: 'A property was read from a value that was undefined or null.',
    confidence: 'high',
    pattern: /Cannot read propert(?:y|ies) of (?:undefined|null)|undefined is not an object|NoneType.*not subscriptable/i,
    next: 'Follow the stack frame that points at your own file: the value is missing before the access, so fix where it should have been set.',
  },
  {
    rule: 'out-of-memory',
    cause: 'The process ran out of memory.',
    confidence: 'medium',
    pattern: /JavaScript heap out of memory|ENOMEM|out of memory|Killed.*memory/i,
    next: 'Raise the heap (NODE_OPTIONS=--max-old-space-size=4096) or reduce what the step holds at once; a build that grew is the usual reason.',
  },
  {
    rule: 'exit-code',
    cause: 'The command exited with a non-zero status, and the log does not say why on its own line.',
    confidence: 'medium',
    pattern: /(?:Process completed with exit code|exited with (?:code|status)|exit code)\s*[1-9]/i,
    next: 'Read the lines above the exit for the first error; run the command alone to see its output without the wrapper.',
  },
]

function evidenceFor(pattern: RegExp | null, lines: string[]): string[] {
  if (!pattern) return []
  const found: string[] = []
  for (const line of lines) {
    if (found.length >= 2) break
    if (!line.trim()) continue
    if (pattern.test(line)) found.push(line.trim().slice(0, 160))
  }
  return found
}

/**
 * Candidate causes from the patterns in the text, most specific first. A rule
 * that matched but whose evidence is empty is still reported when the error type
 * itself matched (e.g. a TS code), because the signal is in the error field.
 */
export function causesFrom(text: string, signal: ErrorSignal, limit = 5): Cause[] {
  const lines = text.split(/\r?\n/)
  const causes: Cause[] = []
  for (const rule of CAUSE_RULES) {
    if (causes.length >= limit) break
    if (!rule.pattern.test(text) && !(signal.error && rule.pattern.test(signal.error.message))) continue
    const evidence = evidenceFor(rule.pattern, lines)
    causes.push({
      cause: rule.cause,
      rule: rule.rule,
      confidence: rule.confidence,
      evidence: evidence.length > 0 ? evidence : [signal.error ? `${signal.error.type}: ${signal.error.message}`.slice(0, 160) : ''],
      next: rule.next,
    })
  }
  // A bare exit code is only a cause when nothing more specific matched: it is a
  // symptom, not a diagnosis.
  if (causes.length === 0 && signal.exitCode !== null && signal.exitCode !== 0) {
    causes.push({
      cause: `The command exited with code ${signal.exitCode}.`,
      rule: 'exit-code',
      confidence: 'medium',
      evidence: [`exit code ${signal.exitCode}`],
      next: CAUSE_RULES[CAUSE_RULES.length - 1].next,
    })
  }
  return causes.sort((a, b) => (a.confidence === b.confidence ? 0 : a.confidence === 'high' ? -1 : 1))
}
