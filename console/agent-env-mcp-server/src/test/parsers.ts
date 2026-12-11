/**
 * Parsers that turn a test runner's own report into one shape.
 *
 * The tools must not hand a model a log and hope. Every runner below writes a
 * machine-readable report (or a stable line format we can read), so the result
 * carries counts, a failure list with a place, and the report the runner wrote.
 * When a runner's output cannot be parsed, the caller gets `null` counts and a
 * failure list it can trust, never invented numbers.
 */

export type TestRunnerId = 'vitest' | 'jest' | 'node' | 'pytest' | 'go' | 'cargo' | 'script'

export interface TestFailure {
  test: string
  suite?: string
  file?: string
  line?: number
  message: string
}

export interface TestSummary {
  total: number
  passed: number
  failed: number
  skipped: number
}

export interface ParsedReport {
  summary: TestSummary | null
  failures: TestFailure[]
  parser: string
}

const MESSAGE_CAP = 4000
const MAX_FAILURES = 200

function cap(message: string, cap = MESSAGE_CAP): string {
  const clean = message.replace(/\r\n/g, '\n').trim()
  return clean.length > cap ? `${clean.slice(0, cap)}\n... [truncated]` : clean
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&')
}

function attr(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(tag)
  return match ? decodeXml(match[1]!) : undefined
}

function numberOrUndefined(value: string | undefined): number | undefined {
  if (!value) return undefined
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : undefined
}

interface JestAssertion {
  title?: string
  fullName?: string
  status?: string
  failureMessages?: string[]
  duration?: number | null
  ancestorTitles?: string[]
  location?: { line?: number; column?: number } | null
}

interface JestResultFile {
  name?: string
  status?: string
  message?: string
  assertionResults?: JestAssertion[]
}

interface JestReport {
  numTotalTests?: number
  numPassedTests?: number
  numFailedTests?: number
  numPendingTests?: number
  numTodoTests?: number
  testResults?: JestResultFile[]
}

/**
 * Vitest and Jest both write this shape with their JSON reporter, so one
 * reader covers both. `--outputFile` is used by the runner, so the text here is
 * the file, not stdout mixed with other output.
 */
export function parseJestLike(raw: string, parser: 'vitest-json' | 'jest-json'): ParsedReport {
  let report: JestReport
  try {
    report = JSON.parse(raw) as JestReport
  } catch {
    return { summary: null, failures: [], parser }
  }

  const failures: TestFailure[] = []
  let passed = 0
  let failed = 0
  let skipped = 0
  let counted = 0

  for (const file of report.testResults ?? []) {
    for (const assertion of file.assertionResults ?? []) {
      counted += 1
      const status = (assertion.status ?? '').toLowerCase()
      const test = assertion.fullName?.trim() || assertion.title?.trim() || '(unnamed test)'
      if (status === 'passed') {
        passed += 1
      } else if (status === 'failed') {
        failed += 1
        if (failures.length < MAX_FAILURES) {
          const message = (assertion.failureMessages ?? []).join('\n\n')
          failures.push({
            test,
            ...(assertion.ancestorTitles?.length ? { suite: assertion.ancestorTitles.join(' › ') } : {}),
            ...(file.name ? { file: file.name } : {}),
            ...(assertion.location?.line ? { line: assertion.location.line } : {}),
            message: cap(message || file.message || 'test failed without a message'),
          })
        }
      } else {
        skipped += 1
      }
    }
  }

  const total = typeof report.numTotalTests === 'number' ? report.numTotalTests : counted
  // A file that failed to load has no assertion results and carries its own
  // message; without this branch a syntax error would look like a clean run.
  for (const file of report.testResults ?? []) {
    if ((file.assertionResults ?? []).length === 0 && (file.message ?? '').trim()) {
      failed += 1
      if (failures.length < MAX_FAILURES) {
        failures.push({
          test: file.name || '(suite did not load)',
          ...(file.name ? { file: file.name } : {}),
          message: cap(file.message!),
        })
      }
    }
  }

  const summary: TestSummary = {
    total: Math.max(total, passed + failed + skipped),
    passed: typeof report.numPassedTests === 'number' ? report.numPassedTests : passed,
    failed: Math.max(typeof report.numFailedTests === 'number' ? report.numFailedTests : failed, failures.length),
    skipped:
      (typeof report.numPendingTests === 'number' ? report.numPendingTests : 0) +
      (typeof report.numTodoTests === 'number' ? report.numTodoTests : 0),
  }
  if (summary.skipped === 0) summary.skipped = skipped

  return { summary, failures, parser }
}

/**
 * pytest's JSON report needs a plugin; its JUnit XML is core. Each `<testcase>`
 * is one test, and a nested `<failure>` or `<error>` makes it red.
 */
export function parsePytestJunit(raw: string): ParsedReport {
  const failures: TestFailure[] = []
  let total = 0
  let failed = 0
  let skipped = 0

  const cases = raw.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)
  for (const match of cases) {
    const tag = match[1] ?? ''
    const body = match[2] ?? ''
    total += 1
    const name = attr(tag, 'name') ?? '(unnamed test)'
    const classname = attr(tag, 'classname')
    const file = attr(tag, 'file') ?? (classname ? classname.replace(/\./g, '/') : undefined)
    const line = numberOrUndefined(attr(tag, 'line'))
    if (/<skipped\b/.test(body)) {
      skipped += 1
      continue
    }
    const bad = /<failure\b([^>]*)>([\s\S]*?)<\/failure>/.exec(body) ?? /<error\b([^>]*)>([\s\S]*?)<\/error>/.exec(body)
    if (!bad) continue
    failed += 1
    if (failures.length >= MAX_FAILURES) continue
    const failureTag = bad[1] ?? ''
    const message = attr(failureTag, 'message') ?? bad[2] ?? 'test failed'
    failures.push({
      test: name,
      ...(classname ? { suite: classname } : {}),
      ...(file ? { file } : {}),
      ...(line ? { line } : {}),
      message: cap(message),
    })
  }

  if (total === 0) return { summary: null, failures: [], parser: 'pytest-junit' }

  const root = /<testsuite\b([^>]*)>/.exec(raw)
  const declared = numberOrUndefined(root ? attr(root[1]!, 'tests') : undefined)
  const summary: TestSummary = {
    total: declared ?? total,
    passed: Math.max(0, (declared ?? total) - failed - skipped),
    failed,
    skipped,
  }
  return { summary, failures, parser: 'pytest-junit' }
}

interface GoEvent {
  Action?: string
  Package?: string
  Test?: string
  Elapsed?: number
  Output?: string
}

/** `go test -json` writes one event per line; package-level events carry no Test. */
export function parseGoTestJson(raw: string): ParsedReport {
  const failures: TestFailure[] = []
  const state = new Map<string, 'pass' | 'fail' | 'skip'>()
  const output = new Map<string, string[]>()
  let total = 0
  let parseErrors = 0

  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let event: GoEvent
    try {
      event = JSON.parse(trimmed) as GoEvent
    } catch {
      parseErrors += 1
      continue
    }
    if (!event.Test) continue
    const key = `${event.Package ?? ''}::${event.Test}`
    if (!state.has(key) && event.Action === 'run') {
      total += 1
      state.set(key, 'pass')
    }
    if (!state.has(key)) {
      total += 1
      state.set(key, 'pass')
    }
    if (event.Output) {
      const log = output.get(key) ?? []
      log.push(event.Output)
      output.set(key, log)
    }
    if (event.Action === 'pass' || event.Action === 'fail' || event.Action === 'skip') {
      state.set(key, event.Action)
    }
  }

  let passed = 0
  let failed = 0
  let skipped = 0
  for (const [key, action] of state) {
    if (action === 'pass') {
      passed += 1
      continue
    }
    if (action === 'skip') {
      skipped += 1
      continue
    }
    failed += 1
    if (failures.length >= MAX_FAILURES) continue
    const [pkg, test] = key.split('::')
    const log = (output.get(key) ?? []).join('').trim()
    const place = /([\w./-]+_test\.go):(\d+):/.exec(log)
    failures.push({
      test: test ?? '(unnamed test)',
      ...(pkg ? { suite: pkg } : {}),
      ...(place?.[1] ? { file: place[1] } : {}),
      ...(place?.[2] ? { line: Number.parseInt(place[2], 10) } : {}),
      message: cap(log || 'test failed without output'),
    })
  }

  if (total === 0 && parseErrors === 0) return { summary: null, failures, parser: 'go-test-json' }
  return { summary: { total, passed, failed, skipped }, failures, parser: 'go-test-json' }
}

/**
 * `cargo test` prints libtest's stable line format; there is no JSON report in
 * stable Rust. Counts come from the `test result:` line, names from the
 * `test … FAILED` lines, and the panic text from the `---- name stdout ----`
 * block that libtest prints for each failure.
 */
export function parseCargoLibtest(raw: string): ParsedReport {
  const failures: TestFailure[] = []
  let passed = 0
  let failed = 0
  let skipped = 0
  let declaredTotal: number | null = null

  const resultLine = /test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored;/.exec(raw)
  if (resultLine) {
    passed = Number.parseInt(resultLine[1]!, 10)
    failed = Number.parseInt(resultLine[2]!, 10)
    skipped = Number.parseInt(resultLine[3]!, 10)
    declaredTotal = passed + failed + skipped
  } else {
    for (const match of raw.matchAll(/^test (\S+) \.\.\. (ok|FAILED|ignored)$/gm)) {
      if (match[2] === 'ok') passed += 1
      else if (match[2] === 'ignored') skipped += 1
    }
  }

  // libtest prints one `---- <name> stdout ----` section per failure, followed
  // by the `failures:` recap or the `test result:` line. Sections are cut by
  // hand: a lazy regex with `$` stops at the first line, not at the section end.
  const blocks = new Map<string, string>()
  const marks: Array<{ name: string; start: number }> = []
  for (const match of raw.matchAll(/^---- (\S+) stdout ----$/gm)) {
    marks.push({ name: match[1]!, start: (match.index ?? 0) + match[0].length })
  }
  marks.forEach((mark, index) => {
    const end = index + 1 < marks.length ? marks[index + 1]!.start : raw.length
    let body = raw.slice(mark.start, end)
    const cut = body.search(/^\s*(failures:|test result:)/m)
    if (cut >= 0) body = body.slice(0, cut)
    blocks.set(mark.name, body.trim())
  })

  for (const match of raw.matchAll(/^test (\S+) \.\.\. FAILED$/gm)) {
    const name = match[1]!
    if (failures.length >= MAX_FAILURES) break
    const [suite, test] = name.includes('::') ? [name.split('::').slice(0, -1).join('::'), name.split('::').pop()!] : [undefined, name]
    failures.push({
      test,
      ...(suite ? { suite } : {}),
      message: cap(blocks.get(name)?.trim() || 'test failed without captured output'),
    })
  }

  if (declaredTotal === null && passed + skipped === 0 && failures.length === 0) {
    return { summary: null, failures, parser: 'cargo-libtest' }
  }
  const failedCount = Math.max(failed, failures.length)
  const total = declaredTotal ?? passed + failedCount + skipped
  return {
    summary: { total: Math.max(total, passed + failedCount + skipped), passed, failed: failedCount, skipped },
    failures,
    parser: 'cargo-libtest',
  }
}

interface TapEntry {
  depth: number
  ok: boolean
  name: string
  durationMs?: number
  details: string[]
}

/**
 * `node --test --test-reporter=tap` prints nested TAP. A leaf entry (indent > 0)
 * is one test; the `# Subtest: <path>` line above it names the file.
 */
function tapYamlBlock(details: string[], key: string): string {
  const joined = details.join('\n')
  const head = new RegExp(`${key}:\\s*\\|-\\n([\\s\\S]*?)(?=\\n\\s{0,4}[a-zA-Z_]+:|\\n\\s*\\.\\.\\.|$)`).exec(joined)
  if (!head) {
    const single = new RegExp(`${key}:\\s*(.+)`).exec(joined)
    return single ? single[1]!.trim() : ''
  }
  return head[1]!
    .split('\n')
    .map((line) => line.replace(/^\s{2,4}/, '').replace(/^\s{6}/, ''))
    .join('\n')
    .trim()
}

/**
 * `node --test --test-reporter=tap` writes one entry per test plus a trailing
 * summary (`# tests`, `# pass`, `# fail`). Newer Node prints a flat stream and
 * puts the file and line in the entry's `location:` field; older Node wraps
 * each file in a subtest whose name is a path. Both shapes are read here, and
 * the summary block wins when it exists because it counts what the runner
 * counted, not what this parser could recognise.
 */
export function parseTap(raw: string): ParsedReport {
  const lines = raw.split('\n')
  const failures: TestFailure[] = []
  const tests: Array<{ ok: boolean; name: string }> = []
  const summary: Record<string, number> = {}

  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const summaryLine = /^#\s+(tests|pass|fail|skipped|todo|cancelled)\s+(\d+)$/.exec(line.trim())
    if (summaryLine) {
      summary[summaryLine[1]!] = Number.parseInt(summaryLine[2]!, 10)
      i += 1
      continue
    }
    const entry = /^(\s*)(not ok|ok)\s+\d+\s*(?:-\s*)?(.*)$/.exec(line)
    if (!entry) {
      i += 1
      continue
    }
    const ok = entry[2] === 'ok'
    const name = (entry[3] ?? '').trim()
    const details: string[] = []
    i += 1
    while (i < lines.length) {
      const next = lines[i]!
      const trimmed = next.trim()
      if (
        /^\s*(not ok|ok)\s+\d+/.test(next) ||
        /^#\s+Subtest:/.test(trimmed) ||
        /^1\.\.\d+$/.test(trimmed) ||
        /^#\s+(tests|pass|fail|skipped|todo|cancelled)\s+\d+$/.test(trimmed)
      ) {
        break
      }
      details.push(next)
      i += 1
    }

    tests.push({ ok, name })
    if (ok) continue
    const location = /location:\s*'([^']+):(\d+):(\d+)'/.exec(details.join('\n'))
    const failureType = /failureType:\s*'([^']+)'/.exec(details.join('\n'))
    const body = tapYamlBlock(details, 'error') || tapYamlBlock(details, 'stack')
    const message = [failureType?.[1], body].filter(Boolean).join(': ')
    if (failures.length < MAX_FAILURES) {
      const file = location?.[1]
      failures.push({
        test: name.replace(/#\s*(SKIP|TODO).*$/i, '').trim() || '(unnamed test)',
        ...(file ? { file } : {}),
        ...(location?.[2] ? { line: Number.parseInt(location[2]!, 10) } : {}),
        message: cap(message || 'test failed without a message'),
      })
    }
  }

  const pathLike = (name: string): boolean => /^[\w./\\-]+\.(mjs|js|cjs|mts|ts)$/.test(name)
  const declared = typeof summary['tests'] === 'number'
  const counted = tests.filter((t) => !(pathLike(t.name) && tests.length > 1 && !declared))
  const passed = summary['pass'] ?? counted.filter((t) => t.ok).length
  const failed = Math.max(summary['fail'] ?? 0, failures.length)
  const skipped = (summary['skipped'] ?? 0) + (summary['todo'] ?? 0)
  const total = Math.max(summary['tests'] ?? 0, counted.length, passed + failed + skipped)

  if (total === 0) return { summary: null, failures: [], parser: 'node-tap' }
  return { summary: { total, passed, failed, skipped }, failures, parser: 'node-tap' }
}

export function parseRunnerOutput(runner: TestRunnerId, stdout: string, stderr = ''): ParsedReport {
  // A project's own test script has no agreed report format. The caller gets
  // the exit code and the output tail, and `summary: null` says so plainly.
  if (runner === 'script') return { summary: null, failures: [], parser: 'none' }
  const combined = stdout.trim() ? stdout : stderr
  if (runner === 'vitest') {
    const fromStdout = parseJestLike(stdout, 'vitest-json')
    return fromStdout.summary ? fromStdout : parseJestLike(combined, 'vitest-json')
  }
  if (runner === 'jest') {
    const fromStdout = parseJestLike(stdout, 'jest-json')
    return fromStdout.summary ? fromStdout : parseJestLike(combined, 'jest-json')
  }
  if (runner === 'pytest') return parsePytestJunit(combined)
  if (runner === 'go') return parseGoTestJson(stdout || stderr)
  if (runner === 'cargo') return parseCargoLibtest(`${stdout}\n${stderr}`)
  return parseTap(stdout || stderr)
}
