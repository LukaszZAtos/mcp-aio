import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  checkConformanceWatchlist,
  conformanceWorkflowJobs,
  loadConformanceWatchlist,
} from '../scripts/mcp-conformance-watchlist.mts'
import { redactProgressNotificationLine, redactText } from '../agent-env-mcp-server/src/lib/redact.js'

const consoleRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const repoRoot = resolve(consoleRoot, '..')
const tsxBin = join(consoleRoot, 'node_modules', '.bin', 'tsx')
const i18nScript = join(consoleRoot, 'scripts', 'i18n-build.mts')

// ---------------------------------------------------------------------------
// 1. R611: tsx scripts/i18n-build.mts --check fails on duplicate and missing keys.
// ---------------------------------------------------------------------------
const i18nInputs = [
  'i18n-base.json',
  'i18n-catalog.json',
  'i18n-en.json',
  'i18n-de-allow-english.json',
  'i18n-es-allow-english.json',
  'i18n-uk-allow-english.json',
  'i18n-fr-allow-english.json',
]
const i18nDirs = ['i18n-de', 'i18n-es', 'i18n-uk', 'i18n-fr']

async function makeI18nFixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'r611-i18n-'))
  await mkdir(join(dir, 'scripts'), { recursive: true })
  for (const name of i18nInputs) {
    await cp(join(consoleRoot, 'scripts', name), join(dir, 'scripts', name))
  }
  for (const name of i18nDirs) {
    await cp(join(consoleRoot, 'scripts', name), join(dir, 'scripts', name), { recursive: true })
  }
  // The build scans src/ for keys; a symlink keeps the fixture light.
  await symlink(join(consoleRoot, 'src'), join(dir, 'src'), 'dir')
  return dir
}

function runI18nCheck(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(tsxBin, [i18nScript, '--check'], { cwd, encoding: 'utf8' })
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` }
}

const realI18n = runI18nCheck(consoleRoot)
assert.equal(realI18n.status, 0, `the real tree passes i18n-build --check: ${realI18n.output.slice(-400)}`)
assert.match(realI18n.output, /i18n build: 9253 keys .* 0 gaps/)

// 1a. Duplicate raw key inside one German part file.
{
  const dir = await makeI18nFixture()
  try {
    const partPath = join(dir, 'scripts', 'i18n-de', 'part-104-quality.json')
    const raw = await readFile(partPath, 'utf8')
    const firstLine = raw.split('\n').find((line) => /^\s*"[^"]+"\s*:/.test(line))!
    assert.ok(firstLine, 'a German part file has a key line')
    const key = /^\s*"([^"]+)"/.exec(firstLine)![1]!
    const broken = raw.replace(/\n}\s*$/, `,\n  "${key}": "doppelt"\n}\n`)
    await writeFile(partPath, broken)
    const result = runI18nCheck(dir)
    assert.notEqual(result.status, 0, 'duplicate key in a translation part file fails --check')
    assert.match(result.output, new RegExp(`i18n-de/part-104-quality\\.json has a duplicate key ${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 1b. Duplicate key entry in i18n-base.json.
{
  const dir = await makeI18nFixture()
  try {
    const basePath = join(dir, 'scripts', 'i18n-base.json')
    const base = JSON.parse(await readFile(basePath, 'utf8')) as Array<{ key: string; pl: string; en: string }>
    base.push({ ...base[0]! })
    await writeFile(basePath, `${JSON.stringify(base, null, 2)}\n`)
    const result = runI18nCheck(dir)
    assert.notEqual(result.status, 0, 'duplicate key in i18n-base.json fails --check')
    assert.match(result.output, /i18n-base\.json has a duplicate key/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 1c. Duplicate key in i18n-catalog.json.
{
  const dir = await makeI18nFixture()
  try {
    const catalogPath = join(dir, 'scripts', 'i18n-catalog.json')
    const catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as Array<{ key: string; pl: string }>
    catalog.push({ ...catalog[0]! })
    await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`)
    const result = runI18nCheck(dir)
    assert.notEqual(result.status, 0, 'duplicate key in i18n-catalog.json fails --check')
    assert.match(result.output, /i18n-catalog\.json has a duplicate key/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 1d. Duplicate raw key in i18n-en.json.
{
  const dir = await makeI18nFixture()
  try {
    const enPath = join(dir, 'scripts', 'i18n-en.json')
    const raw = await readFile(enPath, 'utf8')
    const firstLine = raw.split('\n').find((line) => /^\s*"[^"]+"\s*:/.test(line))!
    const key = /^\s*"([^"]+)"/.exec(firstLine)![1]!
    await writeFile(enPath, raw.replace(/\n}\s*$/, `,\n  "${key}": "duplicate"\n}\n`))
    const result = runI18nCheck(dir)
    assert.notEqual(result.status, 0, 'duplicate key in i18n-en.json fails --check')
    assert.match(result.output, new RegExp(`i18n-en\\.json has a duplicate key ${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 1e. Missing English key.
{
  const dir = await makeI18nFixture()
  try {
    const enPath = join(dir, 'scripts', 'i18n-en.json')
    const en = JSON.parse(await readFile(enPath, 'utf8')) as Record<string, string>
    delete en[Object.keys(en)[0]!]
    await writeFile(enPath, `${JSON.stringify(en, null, 2)}\n`)
    const result = runI18nCheck(dir)
    assert.notEqual(result.status, 0, 'a missing English key fails --check')
    assert.match(result.output, /english is missing 1 keys/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 1f. Missing German key.
{
  const dir = await makeI18nFixture()
  try {
    const partPath = join(dir, 'scripts', 'i18n-de', 'part-104-quality.json')
    const part = JSON.parse(await readFile(partPath, 'utf8')) as Record<string, string>
    delete part[Object.keys(part)[0]!]
    await writeFile(partPath, `${JSON.stringify(part, null, 2)}\n`)
    const result = runI18nCheck(dir)
    assert.notEqual(result.status, 0, 'a missing German key fails --check')
    assert.match(result.output, /german is missing \d+ keys/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 1g. Base entry with empty text.
{
  const dir = await makeI18nFixture()
  try {
    const basePath = join(dir, 'scripts', 'i18n-base.json')
    const base = JSON.parse(await readFile(basePath, 'utf8')) as Array<{ key: string; pl: string; en: string }>
    base[0]!.en = ''
    await writeFile(basePath, `${JSON.stringify(base, null, 2)}\n`)
    const result = runI18nCheck(dir)
    assert.notEqual(result.status, 0, 'a base entry without English text fails --check')
    assert.match(result.output, /i18n-base\.json entry 1 .* is missing its pl or en text/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------
// 2. R611: every proof path named in a CHANGELOG entry exists.
// ---------------------------------------------------------------------------
const PROOF_PATH_RE = /(?:console\/)?docs\/proof\/[A-Za-z0-9_./-]+\.(?:md|json|csv|png|svg)/g

function proofPathsInChangelog(text: string): string[] {
  return [...new Set([...text.matchAll(PROOF_PATH_RE)].map((match) => match[0]))].sort()
}

function missingProofPaths(text: string, root: string): string[] {
  return proofPathsInChangelog(text).filter((path) => {
    const candidates = path.startsWith('console/')
      ? [join(root, path)]
      : [join(root, 'console', path), join(root, path)]
    return !candidates.some((candidate) => existsSync(candidate))
  })
}

const changelog = await readFile(join(consoleRoot, 'CHANGELOG.md'), 'utf8')
const changelogProofPaths = proofPathsInChangelog(changelog)
assert.ok(changelogProofPaths.length > 300, `CHANGELOG names many proof paths, found ${changelogProofPaths.length}`)
assert.ok(changelogProofPaths.includes('console/docs/proof/R610-tool-alerts.md'), 'the newest R610 proof is named')
assert.ok(changelogProofPaths.includes('console/docs/proof/R609-quality-panel.md'), 'the R609 proof is named')
assert.deepEqual(missingProofPaths(changelog, repoRoot), [], 'every proof path named in CHANGELOG exists on disk')
const brokenChangelog = '# Changelog\n\n- Proof: `console/docs/proof/r605-missing-snapshots.md` and `console/docs/proof/R610-tool-alerts.md`.\n'
assert.deepEqual(missingProofPaths(brokenChangelog, repoRoot), ['console/docs/proof/r605-missing-snapshots.md'], 'a missing proof path is reported')
const brokenTemp = await mkdtemp(join(tmpdir(), 'r611-proof-'))
try {
  await mkdir(join(brokenTemp, 'console', 'docs', 'proof'), { recursive: true })
  await writeFile(join(brokenTemp, 'console', 'docs', 'proof', 'ok.md'), '# ok\n')
  await writeFile(join(brokenTemp, 'console', 'CHANGELOG.md'), brokenChangelog)
  assert.deepEqual(
    missingProofPaths(await readFile(join(brokenTemp, 'console', 'CHANGELOG.md'), 'utf8'), brokenTemp),
    ['console/docs/proof/R610-tool-alerts.md', 'console/docs/proof/r605-missing-snapshots.md'],
    'the guard fails on a missing file in a temporary tree before a push',
  )
} finally {
  await rm(brokenTemp, { recursive: true, force: true })
}

// ---------------------------------------------------------------------------
// 3. R611: informational conformance CI job, pinned version, cache and summary.
// ---------------------------------------------------------------------------
const ci = await readFile(join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8')
const jobStart = ci.indexOf('\n  conformance:\n')
assert.ok(jobStart >= 0, 'the conformance job exists in ci.yml')
const jobBlock = ci.slice(jobStart + 1)
assert.match(jobBlock, /^  conformance:\n    name: Official conformance audit \(informational\)/, 'job name is clear about the informational mode')
assert.match(jobBlock, /^    continue-on-error: true$/m, 'the job is informational and cannot block merge while D15 is open')
assert.ok(!/^    if: false$/m.test(jobBlock), 'the job is enabled')
assert.ok(jobBlock.includes('@modelcontextprotocol/conformance@${CONFORMANCE_VERSION}'), 'the CLI install is pinned through CONFORMANCE_VERSION')
assert.ok(jobBlock.includes("CONFORMANCE_VERSION: '0.2.0'"), 'the pinned suite version is 0.2.0')
assert.ok(jobBlock.includes('actions/cache@v6'), 'the pinned CLI install is cached')
assert.match(jobBlock, /key: \$\{\{ runner\.os \}\}-conformance-\$\{\{ env\.CONFORMANCE_VERSION \}\}/, 'the cache key includes the pinned version')
assert.ok(jobBlock.includes('path: .conformance-cli'), 'the cache stores the installed CLI directory')
assert.ok(jobBlock.includes('MCP_CONFORMANCE_BIN: ${{ github.workspace }}/.conformance-cli/node_modules/.bin/conformance'), 'the job points the audit at the cached binary')
assert.ok(jobBlock.includes('scripts/mcp-conformance-audit.mts'), 'the job runs the local fixture adapter audit helper')
assert.ok(jobBlock.includes('--expected-failures scripts/mcp-conformance-expected-failures.yaml'), 'the one-entry expected-failures baseline is used')
assert.ok(jobBlock.includes('--summary-out "$RUNNER_TEMP/mcp-conformance-summary.json"'), 'the summary is saved')
assert.ok(jobBlock.includes('mcp-conformance-summary.json') && jobBlock.includes('mcp-conformance.log'), 'the summary and log are kept as artifacts')
assert.ok(jobBlock.includes('actions/upload-artifact@v4'), 'the job uploads the summary and log')
const auditScript = await readFile(join(consoleRoot, 'scripts', 'mcp-conformance-audit.mts'), 'utf8')
assert.ok(auditScript.includes('MCP_CONFORMANCE_BIN'), 'the audit helper uses the cached binary when present')
assert.ok(auditScript.includes('existsSync(cachedBin)'), 'a missing cached binary falls back to the pinned npx path')
assert.ok(auditScript.includes('@modelcontextprotocol/conformance@${CONFORMANCE_VERSION}'), 'the npx fallback keeps the pinned version')

// Watchlist: D15 stays open; the informational job is accepted; blocking or stale metadata is rejected.
const watchlist = loadConformanceWatchlist()
const watchResult = checkConformanceWatchlist(watchlist)
assert.equal(watchResult.ok, true, `watchlist passes: ${watchResult.errors.join('; ')}`)
assert.equal(watchlist.watch.d15Open, true, 'D15 owner decision stays open')
assert.equal(watchlist.watch.workflowJobAdded, true, 'the informational job is recorded in the watchlist')
assert.equal(watchlist.watch.informationalJob, true)
assert.equal(watchlist.watch.blockingJob, false)
assert.equal(watchlist.watch.informationalUntil, '2027-01-08', 'informational window is one week from 2027-01-01')
const jobs = conformanceWorkflowJobs(repoRoot)
assert.ok(jobs.length > 0, 'the conformance workflow job is found')
assert.ok(jobs.every((job) => job.informational), 'every conformance workflow job is informational while D15 is open')
assert.ok(jobs.some((job) => job.key === 'conformance' && job.file.endsWith('/ci.yml')), 'the job is named conformance in ci.yml')
const blocking = structuredClone(watchlist)
blocking.watch.blockingJob = true
assert.equal(checkConformanceWatchlist(blocking).ok, false, 'blockingJob true is rejected while D15 is open')
const staleManual = structuredClone(watchlist)
staleManual.watch.liveSuiteManual = true
assert.equal(checkConformanceWatchlist(staleManual).ok, false, 'liveSuiteManual true with the job present is rejected')
const missingJob = structuredClone(watchlist)
missingJob.watch.workflowJobAdded = false
assert.equal(checkConformanceWatchlist(missingJob).ok, false, 'claiming no workflow job while the job exists is rejected')
const missingInfo = structuredClone(watchlist)
missingInfo.watch.informationalJob = false
assert.equal(checkConformanceWatchlist(missingInfo).ok, false, 'a non-informational job flag is rejected')
const closedD15 = structuredClone(watchlist)
closedD15.watch.d15Open = false
assert.equal(checkConformanceWatchlist(closedD15).ok, false, 'D15 must stay recorded as open')

// 3b. A blocking conformance job in a temporary repo is rejected by the checker.
const blockingRepo = await mkdtemp(join(tmpdir(), 'r611-blocking-'))
try {
  await mkdir(join(blockingRepo, '.github', 'workflows'), { recursive: true })
  await writeFile(
    join(blockingRepo, '.github', 'workflows', 'ci.yml'),
    'name: CI\njobs:\n  conformance:\n    runs-on: ubuntu-latest\n    steps:\n      - run: tsx scripts/mcp-conformance-audit.mts\n',
  )
  const blockingJobs = conformanceWorkflowJobs(blockingRepo)
  assert.equal(blockingJobs.length, 1)
  assert.equal(blockingJobs[0]!.informational, false, 'a job without continue-on-error is blocking')
  const check = checkConformanceWatchlist(watchlist, {
    consoleDir: join(repoRoot, 'console'),
    repoRoot: blockingRepo,
  })
  assert.equal(check.ok, false, 'a blocking conformance job is rejected while D15 is open')
  assert.ok(check.errors.some((error) => error.includes('blocking conformance workflow job')), 'the error names the blocking job')
} finally {
  await rm(blockingRepo, { recursive: true, force: true })
}

// ---------------------------------------------------------------------------
// 4. R611: notifications/progress keep the client progressToken after redaction.
// ---------------------------------------------------------------------------
{
  const progressLine =
    'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progressToken":"abc123def456ghi","progress":50,"total":100,"message":"Progress: 50% ghp_abcdefgh12345678"}}\n'
  // The shared redactor alone would mask the client token; that was the bug.
  assert.ok(redactText(progressLine).includes('"progressToken":"[REDACTED]"'), 'the shared redactor masks the progressToken field')
  const safe = redactProgressNotificationLine(progressLine, redactText)
  const safeMessage = JSON.parse(safe.trim().slice(5).trim())
  assert.equal(safeMessage.method, 'notifications/progress')
  assert.equal(safeMessage.params.progressToken, 'abc123def456ghi', 'the client progressToken survives redaction')
  assert.ok(safe.endsWith('\n'), 'the line ending is preserved')
  assert.ok(!safe.includes('ghp_abcdefgh12345678'), 'every other value stays redacted')
  assert.ok(safeMessage.params.message.includes('[REDACTED:github_token]'), 'the message text is still redacted')

  const numericLine =
    'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progressToken":123456789012345,"progress":0}}\r\n'
  const safeNumeric = redactProgressNotificationLine(numericLine, redactText)
  const numericMessage = JSON.parse(safeNumeric.trim().slice(5).trim())
  assert.equal(numericMessage.params.progressToken, 123456789012345, 'a numeric progressToken is kept too')
  assert.ok(safeNumeric.endsWith('\r\n'), 'a CRLF line ending is preserved')

  // A tool result or another notification that merely contains the field stays fully redacted.
  const resultLine =
    'data: {"jsonrpc":"2.0","id":7,"result":{"content":[{"type":"text","text":"notifications/progress progressToken=long-secret-value-123456"}]}}\n'
  const redactedResult = redactText(resultLine)
  assert.equal(redactProgressNotificationLine(resultLine, redactText), redactedResult, 'a tool result line is not exempted')
  assert.ok(!redactedResult.includes('long-secret-value-123456'), 'the tool result value is redacted')
  const otherLine =
    'data: {"jsonrpc":"2.0","method":"notifications/message","params":{"progressToken":"abc123def456ghi","message":"x"}}\n'
  assert.equal(
    redactProgressNotificationLine(otherLine, redactText),
    redactText(otherLine),
    'a non-progress notification is not exempted',
  )
  const malformed = 'data: {not json\n'
  assert.equal(redactProgressNotificationLine(malformed, redactText), redactText(malformed), 'a malformed line is passed through')

  const routeSource = await readFile(join(consoleRoot, 'src', 'server', 'routes', 'r569-routes-3407.ts'), 'utf8')
  assert.ok(
    routeSource.includes('redactProgressNotificationLine(line, redactChunk)'),
    'the MCP SSE forwarding path keeps the progressToken after redaction',
  )
}

console.log(
  `PASS R611 testability: i18n-build --check fails on duplicate and missing keys (${i18nInputs.length} inputs, 7 fixtures), ${changelogProofPaths.length} CHANGELOG proof paths exist and a missing one fails, conformance job is pinned 0.2.0 with cached CLI, expected-failures baseline and summary artifact, watchlist keeps D15 open and rejects a blocking job, notifications/progress keep the client progressToken after redaction`,
)
