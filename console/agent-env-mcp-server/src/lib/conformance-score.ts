/**
 * R582: deterministic A-F score for the pinned MCP conformance summary.
 *
 * The score is derived only from the committed summary JSON and its SHA-256
 * pin. It starts no server, proxy, network suite or CI job; D15 stays open.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { consoleRoot, shippedAsset } from './asset-paths.js'

export const PINNED_CONFORMANCE_SUITE_VERSION = '0.2.0'
export const PINNED_CONFORMANCE_SUMMARY_SHA256 =
  '4c126d3c362016696bd933ff32fdb40c3061c93f4576d503282cd69028d8e1b6'
export const PINNED_CONFORMANCE_SUMMARY_PATH = 'console/docs/mcp-conformance-summary.json'

/** Named weights, summing to 100 points. */
export const CONFORMANCE_SCORE_WEIGHTS = {
  server2026: 50,
  server2025: 25,
  authorization: 15,
  baselineIntegrity: 10,
} as const

/** Named grade thresholds; the first threshold not above the score wins. */
export const CONFORMANCE_GRADE_THRESHOLDS = [
  { grade: 'A', minScore: 95 },
  { grade: 'B', minScore: 85 },
  { grade: 'C', minScore: 70 },
  { grade: 'D', minScore: 60 },
  { grade: 'F', minScore: 0 },
] as const

/** Named penalties (percentage points inside the 10-point baseline component). */
export const CONFORMANCE_BASELINE_PENALTIES = {
  unexpected: 25,
  stale: 15,
} as const

export const CONFORMANCE_SERVER_REVISIONS = ['2026-07-28', '2025-11-25'] as const

export type ConformanceGrade = (typeof CONFORMANCE_GRADE_THRESHOLDS)[number]['grade']
export type ConformanceRevision = (typeof CONFORMANCE_SERVER_REVISIONS)[number]

export class ConformanceScoreError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message)
    this.name = 'ConformanceScoreError'
  }
}

export interface ConformanceScoreSummary {
  schemaVersion?: unknown
  suiteVersion?: unknown
  auditDate?: unknown
  baseCommit?: unknown
  suiteGitHead?: unknown
  ok?: unknown
  baseline?: {
    path?: unknown
    entries?: unknown
    matched?: unknown
    matchedEntries?: unknown
    unexpected?: unknown
    stale?: unknown
  }
  server?: Partial<Record<ConformanceRevision, unknown>>
  authorization?: Partial<Record<ConformanceRevision, unknown>>
}

export interface ConformanceGap {
  requirement: string
  checkId: string | null
  revision: string | null
  category: 'regression' | 'expected-baseline' | 'baseline-stale' | 'required-checks' | 'auth' | 'coverage' | 'not-measured'
  severity: 'blocker' | 'minor'
  affectsScore: boolean
  pointsLost: number
  codeLocation: {
    path: string
    note: string
  }
  action: string
}

export interface ConformanceComponentScore {
  id: keyof typeof CONFORMANCE_SCORE_WEIGHTS
  label: string
  weight: number
  measured: boolean
  scorePct: number
  points: number
  passed: number
  failures: number
  total: number
}

export interface ConformanceScoreResult {
  ok: true
  schemaVersion: 1
  pin: {
    suiteVersion: string
    expectedSuiteVersion: string
    suiteVersionMatches: boolean
    summaryPath: string
    summarySha256: string
    expectedSummarySha256: string
    summarySha256Matches: boolean
    pinned: boolean
    auditDate: string | null
    baseCommit: string | null
  }
  score: number
  maxScore: 100
  grade: ConformanceGrade
  weights: typeof CONFORMANCE_SCORE_WEIGHTS
  thresholds: typeof CONFORMANCE_GRADE_THRESHOLDS
  baselinePenalties: typeof CONFORMANCE_BASELINE_PENALTIES
  components: ConformanceComponentScore[]
  server: Record<ConformanceRevision, { passed: number; failures: number; skipped: number; total: number; measured: boolean }>
  authorization: Record<ConformanceRevision, { passed: number; failed: number; total: number; measured: boolean }>
  baseline: {
    entries: number
    matched: number
    matchedEntries: string[]
    unexpected: string[]
    stale: string[]
  }
  gaps: ConformanceGap[]
  notMeasured: string[]
}

interface ParsedServerCounts {
  passed: number
  failures: number
  skipped: number
  warnings: number
  info: number
  totalChecks: number
}

interface ParsedAuthCounts {
  passed: number
  failed: number
  total: number
}

const RUNTIME_LOCATION = {
  path: 'console/agent-env-mcp-server/src/runtime.ts',
  note: 'Tool/resource/prompt dispatch, protocol version negotiation and transport handlers.',
}
const TRANSPORT_LOCATION = {
  path: 'console/server.ts',
  note: 'Streamable HTTP /mcp route, session and header handling.',
}
const OAUTH_LOCATION = {
  path: 'console/src/server/oauth.ts',
  note: 'OAuth discovery, DCR/CIMD metadata and token endpoint.',
}
const TASKS_FIXTURE_LOCATION = {
  path: 'console/scripts/mcp-conformance-fixtures.mjs',
  note: 'Official fixture adapter; tasks-required-task-error is the optional Tasks fixture semantic difference.',
}
const AUDIT_LOCATION = {
  path: 'console/scripts/mcp-conformance-audit.mts',
  note: 'Pinned conformance audit helper and summary parser (0.2.0).',
}
const EXTENSIONS_LOCATION = {
  path: 'console/docs/mcp-conformance-extensions.md',
  note: 'Separate extension/pending/draft sweep, not part of the required A-F score.',
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function requireNonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ConformanceScoreError('invalid-count', `${label} must be a non-negative integer.`)
  }
  return value
}

function stringArray(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !item.trim())) {
    throw new ConformanceScoreError('invalid-list', `${label} must be an array of non-empty strings.`)
  }
  return value as string[]
}

function rejectDuplicates(entries: string[], label: string): void {
  const seen = new Set<string>()
  for (const entry of entries) {
    if (seen.has(entry)) {
      throw new ConformanceScoreError('duplicate-entry', `${label} contains duplicate entry ${entry}.`)
    }
    seen.add(entry)
  }
}

function parseServer(value: unknown, revision: ConformanceRevision): ParsedServerCounts | null {
  if (value === undefined) return null
  const record = asRecord(value)
  if (!record) throw new ConformanceScoreError('invalid-server', `server.${revision} must be an object.`)
  const passed = requireNonNegativeInt(record.passed ?? 0, `server.${revision}.passed`)
  const failures = requireNonNegativeInt(record.failures ?? 0, `server.${revision}.failures`)
  const skipped = requireNonNegativeInt(record.skipped ?? 0, `server.${revision}.skipped`)
  const warnings = requireNonNegativeInt(record.warnings ?? 0, `server.${revision}.warnings`)
  const info = requireNonNegativeInt(record.info ?? 0, `server.${revision}.info`)
  const totalChecks = requireNonNegativeInt(record.totalChecks, `server.${revision}.totalChecks`)
  if (totalChecks !== passed + failures + skipped + warnings + info) {
    throw new ConformanceScoreError(
      'wrong-check-counts',
      `server.${revision}.totalChecks=${totalChecks} does not equal passed+failures+skipped+warnings+info=${passed + failures + skipped + warnings + info}.`,
    )
  }
  return { passed, failures, skipped, warnings, info, totalChecks }
}

function parseAuth(value: unknown, revision: ConformanceRevision): ParsedAuthCounts | null {
  if (value === undefined) return null
  const record = asRecord(value)
  if (!record) throw new ConformanceScoreError('invalid-auth', `authorization.${revision} must be an object.`)
  const passed = requireNonNegativeInt(record.passed ?? 0, `authorization.${revision}.passed`)
  const failed = requireNonNegativeInt(record.failed ?? 0, `authorization.${revision}.failed`)
  const total = requireNonNegativeInt(record.total ?? passed + failed, `authorization.${revision}.total`)
  if (total !== passed + failed) {
    throw new ConformanceScoreError(
      'wrong-check-counts',
      `authorization.${revision}.total=${total} does not equal passed+failed=${passed + failed}.`,
    )
  }
  return { passed, failed, total }
}

function locationForCheck(checkId: string | null): { requirement: string; location: { path: string; note: string } } {
  const id = checkId ?? ''
  if (/tasks-required|sep-2663/i.test(id)) {
    return {
      requirement: 'SEP-2663 tasks-required-task-error (optional Tasks extension)',
      location: TASKS_FIXTURE_LOCATION,
    }
  }
  if (/auth|oauth|pkce|metadata/i.test(id)) return { requirement: id || 'OAuth metadata conformance', location: OAUTH_LOCATION }
  if (/stateless|sse|caching|header|dns|session|http/i.test(id)) {
    return { requirement: id || 'Streamable HTTP transport conformance', location: TRANSPORT_LOCATION }
  }
  if (/tool|resource|prompt|completion|logging|progress/i.test(id)) {
    return { requirement: id || 'MCP primitive conformance', location: RUNTIME_LOCATION }
  }
  return { requirement: id || 'MCP conformance requirement', location: RUNTIME_LOCATION }
}

function scoreRounded(value: number): number {
  return Math.round(value * 10) / 10
}

export function gradeForConformanceScore(score: number): ConformanceGrade {
  for (const threshold of CONFORMANCE_GRADE_THRESHOLDS) {
    if (score >= threshold.minScore) return threshold.grade
  }
  return 'F'
}

/**
 * Deterministic score from one saved summary. Unknown schema versions, bad
 * counts, duplicate check IDs and a mismatched suite/hash pin are rejected.
 * Missing revisions or auth data become explicit `not-measured` gaps instead
 * of a fake A.
 */
export function scoreConformanceSummary(
  input: unknown,
  options: { summarySha256?: string; summaryPath?: string } = {},
): ConformanceScoreResult {
  const summary = asRecord(input) as ConformanceScoreSummary | null
  if (!summary) throw new ConformanceScoreError('invalid-summary', 'Conformance summary must be a JSON object.')
  if (summary.schemaVersion !== undefined && summary.schemaVersion !== 1) {
    throw new ConformanceScoreError('unknown-schema', `Unsupported summary schemaVersion ${String(summary.schemaVersion)}.`)
  }
  if (typeof summary.suiteVersion !== 'string' || summary.suiteVersion !== PINNED_CONFORMANCE_SUITE_VERSION) {
    throw new ConformanceScoreError(
      'pin-suite-version-mismatch',
      `Summary suiteVersion ${String(summary.suiteVersion)} does not match pinned ${PINNED_CONFORMANCE_SUITE_VERSION}.`,
    )
  }
  const summarySha256 = options.summarySha256 ?? ''
  if (summarySha256 && summarySha256 !== PINNED_CONFORMANCE_SUMMARY_SHA256) {
    throw new ConformanceScoreError(
      'pin-sha256-mismatch',
      `Summary SHA-256 ${summarySha256} does not match pinned ${PINNED_CONFORMANCE_SUMMARY_SHA256}.`,
    )
  }

  const baselineRecord = asRecord(summary.baseline) ?? {}
  const matchedEntries = stringArray(baselineRecord.matchedEntries, 'baseline.matchedEntries')
  const unexpected = stringArray(baselineRecord.unexpected, 'baseline.unexpected')
  const stale = stringArray(baselineRecord.stale, 'baseline.stale')
  rejectDuplicates(matchedEntries, 'baseline.matchedEntries')
  rejectDuplicates(unexpected, 'baseline.unexpected')
  rejectDuplicates(stale, 'baseline.stale')
  const overlap = unexpected.filter((entry) => matchedEntries.includes(entry))
  if (overlap.length > 0) {
    throw new ConformanceScoreError('duplicate-entry', `Baseline entries appear in both matched and unexpected: ${overlap.join(', ')}.`)
  }
  const baselineMeta = asRecord(summary.baseline)
  const baselineEntries =
    baselineMeta?.entries !== undefined
      ? requireNonNegativeInt(baselineMeta.entries, 'baseline.entries')
      : matchedEntries.length + stale.length
  const baselineMatched =
    baselineMeta?.matched !== undefined
      ? requireNonNegativeInt(baselineMeta.matched, 'baseline.matched')
      : matchedEntries.length

  const serverRecord = asRecord(summary.server) ?? {}
  const authRecord = asRecord(summary.authorization) ?? {}
  const serverParsed = {} as Record<ConformanceRevision, ParsedServerCounts | null>
  const authParsed = {} as Record<ConformanceRevision, ParsedAuthCounts | null>
  for (const revision of CONFORMANCE_SERVER_REVISIONS) {
    serverParsed[revision] = parseServer(serverRecord[revision], revision)
    authParsed[revision] = parseAuth(authRecord[revision], revision)
  }

  const notMeasured: string[] = []
  const gaps: ConformanceGap[] = []

  const component = (
    id: keyof typeof CONFORMANCE_SCORE_WEIGHTS,
    label: string,
    passed: number,
    failures: number,
    measured: boolean,
  ): ConformanceComponentScore => {
    const total = passed + failures
    const scorePct = measured && total > 0 ? (passed / total) * 100 : 0
    const weight = CONFORMANCE_SCORE_WEIGHTS[id]
    return {
      id,
      label,
      weight,
      measured,
      scorePct: scoreRounded(scorePct),
      points: scoreRounded((weight * scorePct) / 100),
      passed,
      failures,
      total,
    }
  }

  const server2026Parsed = serverParsed['2026-07-28']
  const server2025Parsed = serverParsed['2025-11-25']
  const server2026 = server2026Parsed
    ? component(
        'server2026',
        'Server conformance 2026-07-28',
        server2026Parsed.passed,
        server2026Parsed.failures,
        server2026Parsed.totalChecks > 0,
      )
    : component('server2026', 'Server conformance 2026-07-28', 0, 0, false)
  const server2025 = server2025Parsed
    ? component(
        'server2025',
        'Server conformance 2025-11-25',
        server2025Parsed.passed,
        server2025Parsed.failures,
        server2025Parsed.totalChecks > 0,
      )
    : component('server2025', 'Server conformance 2025-11-25', 0, 0, false)

  let authPassed = 0
  let authFailed = 0
  let authAnyMeasured = false
  for (const revision of CONFORMANCE_SERVER_REVISIONS) {
    const parsed = authParsed[revision]
    const measured = Boolean(parsed && parsed.total > 0)
    if (measured) authAnyMeasured = true
    authPassed += parsed?.passed ?? 0
    authFailed += parsed?.failed ?? 0
  }
  const authorization = component('authorization', 'Authorization metadata (both revisions)', authPassed, authFailed, authAnyMeasured)
  const baselinePct = Math.max(
    0,
    100 -
      unexpected.length * CONFORMANCE_BASELINE_PENALTIES.unexpected -
      stale.length * CONFORMANCE_BASELINE_PENALTIES.stale,
  )
  const baselineComponent: ConformanceComponentScore = {
    id: 'baselineIntegrity',
    label: 'Expected-failures baseline integrity',
    weight: CONFORMANCE_SCORE_WEIGHTS.baselineIntegrity,
    measured: true,
    scorePct: scoreRounded(baselinePct),
    points: scoreRounded((CONFORMANCE_SCORE_WEIGHTS.baselineIntegrity * baselinePct) / 100),
    passed: Math.max(0, baselineEntries - unexpected.length - stale.length),
    failures: unexpected.length + stale.length,
    total: Math.max(baselineEntries, unexpected.length + stale.length),
  }
  const components = [server2026, server2025, authorization, baselineComponent]
  const rawScore = components.reduce((sum, item) => sum + item.points, 0)
  const score = scoreRounded(rawScore)
  const grade = gradeForConformanceScore(score)

  const addGap = (gap: ConformanceGap): void => {
    gaps.push(gap)
  }

  // Expected baseline entries are documented semantic differences, not regressions.
  for (const checkId of matchedEntries) {
    const mapping = locationForCheck(checkId)
    addGap({
      requirement: mapping.requirement,
      checkId,
      revision: /tasks-required|sep-2663/i.test(checkId) ? '2026-07-28' : null,
      category: 'expected-baseline',
      severity: 'minor',
      affectsScore: true,
      pointsLost: scoreRounded((CONFORMANCE_SCORE_WEIGHTS.server2026 / 100) * (100 / Math.max(1, server2026.total))),
      codeLocation: mapping.location,
      action:
        'This is the pinned known semantic difference. Implement the required missing-capability behavior only if product scope and the upstream suite semantics agree; otherwise keep the baseline entry and document it.',
    })
  }
  for (const checkId of unexpected) {
    const mapping = locationForCheck(checkId)
    addGap({
      requirement: mapping.requirement,
      checkId,
      revision: null,
      category: 'regression',
      severity: 'blocker',
      affectsScore: true,
      pointsLost: CONFORMANCE_BASELINE_PENALTIES.unexpected / 10 + 1,
      codeLocation: mapping.location,
      action: 'Fix the behavior at the named code location, rerun the pinned audit, and keep the baseline unchanged.',
    })
  }
  for (const checkId of stale) {
    const mapping = locationForCheck(checkId)
    addGap({
      requirement: mapping.requirement,
      checkId,
      revision: null,
      category: 'baseline-stale',
      severity: 'minor',
      affectsScore: true,
      pointsLost: CONFORMANCE_BASELINE_PENALTIES.stale / 10,
      codeLocation: {
        path: 'console/scripts/mcp-conformance-expected-failures.yaml',
        note: 'Pinned one-entry expected-failures baseline.',
      },
      action: 'Remove the stale baseline entry together with proof, or check why the audit artifacts no longer contain that failure.',
    })
  }
  for (const revision of CONFORMANCE_SERVER_REVISIONS) {
    const parsed = serverParsed[revision]
    const revisionLabel = revision === '2026-07-28' ? '2026-07-28' : '2025-11-25'
    if (!parsed || parsed.totalChecks === 0) {
      notMeasured.push(`server:${revision}`)
      addGap({
        requirement: `MCP ${revision} required conformance checks`,
        checkId: null,
        revision,
        category: 'not-measured',
        severity: 'blocker',
        affectsScore: true,
        pointsLost: revision === '2026-07-28' ? CONFORMANCE_SCORE_WEIGHTS.server2026 : CONFORMANCE_SCORE_WEIGHTS.server2025,
        codeLocation: AUDIT_LOCATION,
        action: `Run the pinned 0.2.0 audit for ${revisionLabel} and save checks.json before scoring.`,
      })
      continue
    }
    const expectedForRevision =
      revision === '2026-07-28' ? matchedEntries.filter((entry) => /tasks-required|sep-2663/i.test(entry)).length : 0
    const remainingFailures = Math.max(0, parsed.failures - expectedForRevision)
    const listedUnexpected = unexpected.length
    if (remainingFailures > 0 && listedUnexpected === 0) {
      addGap({
        requirement: `MCP ${revision} required conformance checks`,
        checkId: null,
        revision,
        category: 'required-checks',
        severity: 'blocker',
        affectsScore: true,
        pointsLost: scoreRounded(((revision === '2026-07-28' ? CONFORMANCE_SCORE_WEIGHTS.server2026 : CONFORMANCE_SCORE_WEIGHTS.server2025) * remainingFailures) / Math.max(1, parsed.passed + parsed.failures)),
        codeLocation: RUNTIME_LOCATION,
        action: `Inspect the failed ${revisionLabel} checks, fix the behavior, and rerun the pinned audit.`,
      })
    }
    if (parsed.skipped > 0) {
      addGap({
        requirement: `MCP ${revision} coverage: ${parsed.skipped} skipped check(s)`,
        checkId: null,
        revision,
        category: 'coverage',
        severity: 'minor',
        affectsScore: false,
        pointsLost: 0,
        codeLocation: AUDIT_LOCATION,
        action: `Run the skipped ${revisionLabel} scenarios (requirements set must be complete) before relying on full coverage.`,
      })
    }
  }
  for (const revision of CONFORMANCE_SERVER_REVISIONS) {
    const parsed = authParsed[revision]
    if (!parsed || parsed.total === 0) {
      notMeasured.push(`authorization:${revision}`)
      addGap({
        requirement: `MCP ${revision} authorization-server-metadata conformance`,
        checkId: null,
        revision,
        category: 'not-measured',
        severity: 'blocker',
        affectsScore: true,
        pointsLost: 0,
        codeLocation: OAUTH_LOCATION,
        action: `Run the authorization-server-metadata scenario for ${revision} and save its checks.json.`,
      })
      continue
    }
    if (parsed.failed > 0) {
      addGap({
        requirement: `MCP ${revision} authorization-server-metadata conformance`,
        checkId: 'authorization-server-metadata',
        revision,
        category: 'auth',
        severity: 'blocker',
        affectsScore: true,
        pointsLost: scoreRounded((CONFORMANCE_SCORE_WEIGHTS.authorization * parsed.failed) / Math.max(1, authPassed + authFailed)),
        codeLocation: OAUTH_LOCATION,
        action: 'Fix the OAuth metadata/endpoint behavior, then rerun the pinned auth scenario.',
      })
    }
  }

  // Optional extension/pending/draft results are recorded separately, never as a fake A.
  const extensionRecord = asRecord((summary as Record<string, unknown>).extensions)
  if (!extensionRecord) {
    notMeasured.push('optional-extensions')
    addGap({
      requirement: 'Optional / extension / pending conformance sweep (separate from required grade)',
      checkId: null,
      revision: null,
      category: 'not-measured',
      severity: 'minor',
      affectsScore: false,
      pointsLost: 0,
      codeLocation: EXTENSIONS_LOCATION,
      action: 'Run the extension sweep and record it separately; it does not change the required A-F grade.',
    })
  } else {
    const extFailed = requireNonNegativeInt(extensionRecord.failed ?? 0, 'extensions.failed')
    if (extFailed > 0) {
      addGap({
        requirement: 'Optional / extension / pending conformance sweep',
        checkId: null,
        revision: null,
        category: 'coverage',
        severity: 'minor',
        affectsScore: false,
        pointsLost: 0,
        codeLocation: EXTENSIONS_LOCATION,
        action: `${extFailed} optional/extension check(s) failed; review the extension report separately (not part of the required A-F grade).`,
      })
    }
  }

  return {
    ok: true,
    schemaVersion: 1,
    pin: {
      suiteVersion: summary.suiteVersion,
      expectedSuiteVersion: PINNED_CONFORMANCE_SUITE_VERSION,
      suiteVersionMatches: summary.suiteVersion === PINNED_CONFORMANCE_SUITE_VERSION,
      summaryPath: options.summaryPath ?? PINNED_CONFORMANCE_SUMMARY_PATH,
      summarySha256,
      expectedSummarySha256: PINNED_CONFORMANCE_SUMMARY_SHA256,
      summarySha256Matches: summarySha256 === PINNED_CONFORMANCE_SUMMARY_SHA256,
      pinned: summary.suiteVersion === PINNED_CONFORMANCE_SUITE_VERSION && summarySha256 === PINNED_CONFORMANCE_SUMMARY_SHA256,
      auditDate: typeof summary.auditDate === 'string' ? summary.auditDate : null,
      baseCommit: typeof summary.baseCommit === 'string' ? summary.baseCommit : null,
    },
    score,
    maxScore: 100,
    grade,
    weights: CONFORMANCE_SCORE_WEIGHTS,
    thresholds: CONFORMANCE_GRADE_THRESHOLDS,
    baselinePenalties: CONFORMANCE_BASELINE_PENALTIES,
    components,
    server: {
      '2026-07-28': {
        passed: serverParsed['2026-07-28']?.passed ?? 0,
        failures: serverParsed['2026-07-28']?.failures ?? 0,
        skipped: serverParsed['2026-07-28']?.skipped ?? 0,
        total: serverParsed['2026-07-28']?.totalChecks ?? 0,
        measured: Boolean(serverParsed['2026-07-28'] && serverParsed['2026-07-28']!.totalChecks > 0),
      },
      '2025-11-25': {
        passed: serverParsed['2025-11-25']?.passed ?? 0,
        failures: serverParsed['2025-11-25']?.failures ?? 0,
        skipped: serverParsed['2025-11-25']?.skipped ?? 0,
        total: serverParsed['2025-11-25']?.totalChecks ?? 0,
        measured: Boolean(serverParsed['2025-11-25'] && serverParsed['2025-11-25']!.totalChecks > 0),
      },
    },
    authorization: {
      '2026-07-28': {
        passed: authParsed['2026-07-28']?.passed ?? 0,
        failed: authParsed['2026-07-28']?.failed ?? 0,
        total: authParsed['2026-07-28']?.total ?? 0,
        measured: Boolean(authParsed['2026-07-28'] && authParsed['2026-07-28']!.total > 0),
      },
      '2025-11-25': {
        passed: authParsed['2025-11-25']?.passed ?? 0,
        failed: authParsed['2025-11-25']?.failed ?? 0,
        total: authParsed['2025-11-25']?.total ?? 0,
        measured: Boolean(authParsed['2025-11-25'] && authParsed['2025-11-25']!.total > 0),
      },
    },
    baseline: {
      entries: baselineEntries,
      matched: baselineMatched,
      matchedEntries,
      unexpected,
      stale,
    },
    gaps,
    notMeasured,
  }
}

/** Read and score the committed pinned summary; the file hash must match the pin. */
export function loadPinnedConformanceScore(summaryPath?: string): ConformanceScoreResult {
  const candidates = summaryPath
    ? [summaryPath]
    : [
        shippedAsset('docs/mcp-conformance-summary.json'),
        join(consoleRoot(), 'docs', 'mcp-conformance-summary.json'),
        join(process.cwd(), 'console', 'docs', 'mcp-conformance-summary.json'),
        join(process.cwd(), 'docs', 'mcp-conformance-summary.json'),
      ]
  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) throw new ConformanceScoreError('summary-missing', 'Pinned conformance summary file is missing.')
  const bytes = readFileSync(found)
  const summarySha256 = createHash('sha256').update(bytes).digest('hex')
  if (summarySha256 !== PINNED_CONFORMANCE_SUMMARY_SHA256) {
    throw new ConformanceScoreError(
      'pin-sha256-mismatch',
      `Summary SHA-256 ${summarySha256} does not match pinned ${PINNED_CONFORMANCE_SUMMARY_SHA256}.`,
    )
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new ConformanceScoreError('invalid-summary-json', 'Pinned conformance summary is not valid JSON.')
  }
  return scoreConformanceSummary(parsed, {
    summarySha256,
    summaryPath: PINNED_CONFORMANCE_SUMMARY_PATH,
  })
}
