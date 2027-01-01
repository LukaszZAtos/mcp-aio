#!/usr/bin/env tsx
/**
 * R408 / T136: parser and checker for the SEP-3371 conformance requirement
 * watchlist (PR #632). R416 / T144 adds the related watched row for Events
 * conformance PR #521 and pins its PR page facts and updated date. The
 * watchlist is documentation data only; this script changes no baseline,
 * workflow or product behavior.
 *
 * Usage (from console/):
 *   npx tsx scripts/mcp-conformance-watchlist.mts --check
 *
 * The check fails when a requirement is marked resolved without both
 * implementation and test evidence, when counts/IDs drift from the 36 PR #632
 * requirements, when the pinned 0.2.0 baseline is no longer one entry, or when
 * a blocking conformance workflow job appears while D15 is open. R611 adds the
 * informational conformance job (continue-on-error) for one week; the checker
 * accepts that job and rejects a blocking one while D15 is open.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const CONFORMANCE_WATCHLIST_PATH = join(consoleRoot, 'docs', 'mcp-conformance-watchlist.json')
export const CONFORMANCE_WATCHLIST_DOC_PATH = join(consoleRoot, 'docs', 'mcp-conformance-watchlist.md')
export const WATCHLIST_AREAS = ['tools', 'resources', 'prompts', 'events', 'auth', 'discovery'] as const
export type WatchlistArea = (typeof WATCHLIST_AREAS)[number]

export interface WatchlistEvidence {
  path: string
  contains?: string
}

export interface WatchlistResolution {
  implemented: boolean
  tested: boolean
  implementationEvidence: WatchlistEvidence[]
  testEvidence: WatchlistEvidence[]
}

export interface WatchlistRequirement {
  index: number
  id: string
  checkId: string | null
  classification: 'tested' | 'not_testable' | 'excluded_by_choice'
  category: string
  text: string
  status: 'watched' | 'resolved'
  stateToday: string
  earliestBinding: string
  areas: WatchlistArea[]
  serverImpact: string
  action: string
  resolution: WatchlistResolution
  sources: string[]
  excludedReason?: string
}

export interface WatchlistPullRequest {
  number: number
  repository: string
  url: string
  title: string
  sep: number
  state: string
  merged: boolean
  updatedAt: string
  requirement: string
  inPinnedBaseline: boolean
  liveSuiteManual: boolean
  workflowJobAdded: boolean
  areas: WatchlistArea[]
  sources: string[]
}

export interface ConformanceWatchlist {
  schemaVersion: number
  task: string
  reviewDate: string
  watch: {
    id: string
    sep: number
    sepState: string
    sepPr: { url: string; state: string; merged: boolean; createdAt: string; updatedAt: string }
    conformancePr: {
      number: number
      url: string
      state: string
      merged: boolean
      head: string
      createdAt: string
      updatedAt: string
    }
    pinnedBaseline: {
      package: string
      version: string
      baselinePath: string
      entries: number
      containsSep3371: boolean
      unchanged: boolean
    }
    earliestBinding: string
    nextReview: string
    d15Open: boolean
    liveSuiteManual: boolean
    workflowJobAdded: boolean
    workflowJob?: string
    informationalJob?: boolean
    informationalUntil?: string
    blockingJob?: boolean
    sources: Array<{ label: string; url: string; accessedAt: string }>
  }
  counts: {
    total: number
    tested: number
    notTestable: number
    excludedByChoice: number
    watched: number
    resolved: number
  }
  relatedPullRequests: WatchlistPullRequest[]
  requirements: WatchlistRequirement[]
}

export interface WatchlistCheckOptions {
  consoleDir?: string
  repoRoot?: string
}

export interface WatchlistCheckResult {
  ok: boolean
  errors: string[]
  counts: {
    total: number
    tested: number
    notTestable: number
    excludedByChoice: number
    watched: number
    resolved: number
  }
  baselineEntries: number
  conformanceWorkflowMatches: string[]
}

function conformanceWorkflowMatches(repoRoot: string): string[] {
  const workflowsDir = join(repoRoot, '.github', 'workflows')
  if (!existsSync(workflowsDir)) return []
  const matches: string[] = []
  for (const name of readdirSync(workflowsDir).sort()) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue
    const path = join(workflowsDir, name)
    const lines = readFileSync(path, 'utf8').split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      if (/mcp-conformance-audit|mcp-conformance-watchlist|@modelcontextprotocol\/conformance|conformance-audit/i.test(lines[i])) {
        matches.push(`.github/workflows/${name}:${i + 1}: ${lines[i].trim()}`)
      }
    }
  }
  return matches
}

interface ConformanceWorkflowJob {
  file: string
  key: string
  informational: boolean
  text: string
}

/** R611: find conformance jobs and whether each one is informational. */
export function conformanceWorkflowJobs(repoRoot: string): ConformanceWorkflowJob[] {
  const workflowsDir = join(repoRoot, '.github', 'workflows')
  if (!existsSync(workflowsDir)) return []
  const jobs: ConformanceWorkflowJob[] = []
  for (const name of readdirSync(workflowsDir).sort()) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue
    const lines = readFileSync(join(workflowsDir, name), 'utf8').split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      const start = /^  ([a-z0-9_-]+):\s*$/.exec(lines[i]!)
      if (!start) continue
      let end = i + 1
      while (end < lines.length && !/^  [a-z0-9_-]+:\s*$/.test(lines[end]!) && !/^\S/.test(lines[end]!)) end += 1
      const block = lines.slice(i, end).join('\n')
      if (/mcp-conformance-audit|mcp-conformance-watchlist|@modelcontextprotocol\/conformance|conformance-audit/i.test(block)) {
        jobs.push({
          file: `.github/workflows/${name}`,
          key: start[1]!,
          informational: /^    continue-on-error:\s*true\s*$/m.test(block),
          text: block,
        })
      }
    }
  }
  return jobs
}

function countBaselineEntries(text: string): number {
  let inServer = false
  let count = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '')
    if (/^\S/.test(line)) {
      inServer = /^server:\s*$/.test(line)
      continue
    }
    if (inServer && /^\s+-\s+/.test(line)) count += 1
  }
  return count
}

function validateEvidence(
  requirementId: string,
  kind: 'implementation' | 'test',
  entries: WatchlistEvidence[] | undefined,
  consoleDir: string,
  errors: string[],
): void {
  const list = Array.isArray(entries) ? entries : []
  if (list.length === 0) {
    errors.push(`${requirementId}: missing ${kind} evidence`)
    return
  }
  for (const evidence of list) {
    const pathValue = typeof evidence === 'string' ? evidence : evidence?.path
    if (typeof pathValue !== 'string' || pathValue.trim() === '') {
      errors.push(`${requirementId}: ${kind} evidence needs a file path`)
      continue
    }
    const normalizedPath = normalize(pathValue).replaceAll('\\', '/')
    if (normalizedPath.startsWith('/') || normalizedPath.startsWith('..')) {
      errors.push(`${requirementId}: ${kind} evidence path must be relative to console/: ${pathValue}`)
      continue
    }
    if (kind === 'test' && !normalizedPath.startsWith('tests/')) {
      errors.push(`${requirementId}: test evidence must be under tests/: ${pathValue}`)
    }
    const fullPath = join(consoleDir, normalizedPath)
    if (!existsSync(fullPath)) {
      errors.push(`${requirementId}: ${kind} evidence file does not exist: ${pathValue}`)
      continue
    }
    if (typeof evidence === 'object' && evidence.contains !== undefined) {
      if (typeof evidence.contains !== 'string' || evidence.contains.length === 0) {
        errors.push(`${requirementId}: ${kind} evidence contains must be a non-empty string: ${pathValue}`)
      } else if (!readFileSync(fullPath, 'utf8').includes(evidence.contains)) {
        errors.push(`${requirementId}: ${kind} evidence file ${pathValue} does not contain: ${evidence.contains}`)
      }
    }
  }
}

export function checkConformanceWatchlist(
  data: ConformanceWatchlist,
  options: WatchlistCheckOptions = {},
): WatchlistCheckResult {
  const consoleDir = options.consoleDir ?? consoleRoot
  const repoRoot = options.repoRoot ?? resolve(consoleDir, '..')
  const errors: string[] = []

  if (!data || typeof data !== 'object') {
    return {
      ok: false,
      errors: ['watchlist data must be an object'],
      counts: { total: 0, tested: 0, notTestable: 0, excludedByChoice: 0, watched: 0, resolved: 0 },
      baselineEntries: 0,
      conformanceWorkflowMatches: [],
    }
  }

  const requirements = Array.isArray(data.requirements) ? data.requirements : []
  const actual = {
    total: requirements.length,
    tested: requirements.filter((r) => r.classification === 'tested').length,
    notTestable: requirements.filter((r) => r.classification === 'not_testable').length,
    excludedByChoice: requirements.filter((r) => r.classification === 'excluded_by_choice').length,
    watched: requirements.filter((r) => r.status === 'watched').length,
    resolved: requirements.filter((r) => r.status === 'resolved').length,
  }
  const declared = data.counts
  if (!declared || typeof declared !== 'object') {
    errors.push('missing counts object')
  } else {
    for (const key of ['total', 'tested', 'notTestable', 'excludedByChoice', 'watched', 'resolved'] as const) {
      if (declared[key] !== actual[key]) {
        errors.push(`counts.${key} is ${String(declared[key])}, parsed value is ${actual[key]}`)
      }
    }
  }
  if (actual.total !== 36) errors.push(`expected 36 SEP-3371 requirements, found ${actual.total}`)
  if (actual.tested !== 19) errors.push(`expected 19 tested requirements, found ${actual.tested}`)
  if (actual.notTestable !== 11) errors.push(`expected 11 not-testable requirements, found ${actual.notTestable}`)
  if (actual.excludedByChoice !== 6) errors.push(`expected 6 excluded-by-choice requirements, found ${actual.excludedByChoice}`)

  const watch = data.watch
  if (!watch || typeof watch !== 'object') {
    errors.push('missing watch metadata')
  } else {
    if (watch.sep !== 3371) errors.push(`watch.sep must be 3371, found ${String(watch.sep)}`)
    if (watch.conformancePr?.number !== 632) errors.push(`watch.conformancePr.number must be 632`)
    if (watch.pinnedBaseline?.version !== '0.2.0') {
      errors.push(`pinned baseline version must stay 0.2.0, found ${String(watch.pinnedBaseline?.version)}`)
    }
    if (watch.pinnedBaseline?.containsSep3371 !== false) errors.push('pinned 0.2.0 baseline must not contain SEP-3371')
    if (watch.earliestBinding !== '2027-03-30') errors.push(`earliestBinding must be 2027-03-30, found ${String(watch.earliestBinding)}`)
    if (watch.nextReview !== '2027-01-08') errors.push(`nextReview must be 2027-01-08, found ${String(watch.nextReview)}`)
    if (watch.d15Open !== true) errors.push('D15 must be recorded as open')
    if (watch.workflowJobAdded === true) {
      if (watch.liveSuiteManual !== false) errors.push('liveSuiteManual must be false when the informational conformance job exists')
      if (watch.informationalJob !== true) errors.push('informationalJob must be true for the R611 informational conformance job')
      if (watch.blockingJob !== false) errors.push('blockingJob must be false while D15 is open')
      if (typeof watch.informationalUntil !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(watch.informationalUntil)) {
        errors.push('informationalUntil must be a YYYY-MM-DD date for the one-week informational window')
      }
      if (typeof watch.workflowJob !== 'string' || watch.workflowJob.trim() === '') {
        errors.push('workflowJob must name the informational conformance job')
      }
    } else {
      if (watch.liveSuiteManual !== true) errors.push('live conformance suite must stay manual while D15 is open')
      if (watch.workflowJobAdded !== false) errors.push('no conformance workflow job may be added while D15 is open')
    }
    if (!Array.isArray(watch.sources) || watch.sources.length === 0) {
      errors.push('watchlist needs dated, linked sources')
    } else {
      for (const source of watch.sources) {
        if (!source || typeof source.url !== 'string' || !/^https:\/\//.test(source.url)) {
          errors.push(`source needs an https URL: ${String(source?.label)}`)
        }
        if (!source || typeof source.accessedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.accessedAt)) {
          errors.push(`source needs an accessedAt date: ${String(source?.label)}`)
        }
      }
    }
  }

  const relatedPullRequests = Array.isArray(data.relatedPullRequests) ? data.relatedPullRequests : []
  const seenPullRequests = new Set<number>()
  for (const row of relatedPullRequests) {
    if (!row || typeof row !== 'object') {
      errors.push('relatedPullRequests row must be an object')
      continue
    }
    if (!Number.isInteger(row.number) || row.number <= 0) {
      errors.push(`relatedPullRequests row has invalid number: ${String(row.number)}`)
    } else if (seenPullRequests.has(row.number)) {
      errors.push(`relatedPullRequests duplicate PR #${row.number}`)
    } else {
      seenPullRequests.add(row.number)
    }
    if (typeof row.url !== 'string' || !/^https:\/\//.test(row.url)) {
      errors.push(`relatedPullRequests PR #${String(row.number)} needs an https URL`)
    }
    if (typeof row.title !== 'string' || row.title.trim() === '') {
      errors.push(`relatedPullRequests PR #${String(row.number)} needs a title`)
    }
    if (typeof row.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.updatedAt)) {
      errors.push(`relatedPullRequests PR #${String(row.number)} needs an updatedAt date`)
    }
    if (typeof row.requirement !== 'string' || row.requirement.trim() === '') {
      errors.push(`relatedPullRequests PR #${String(row.number)} needs a requirement`)
    }
    if (row.inPinnedBaseline !== false) {
      errors.push(`relatedPullRequests PR #${String(row.number)} must not be in the pinned baseline`)
    }
    if (row.liveSuiteManual !== true) {
      errors.push(`relatedPullRequests PR #${String(row.number)} must keep the live suite manual`)
    }
    if (row.workflowJobAdded !== false) {
      errors.push(`relatedPullRequests PR #${String(row.number)} must not add a workflow job`)
    }
    if (!Array.isArray(row.areas) || row.areas.length === 0) {
      errors.push(`relatedPullRequests PR #${String(row.number)} needs server areas`)
    } else {
      for (const area of row.areas) {
        if (!(WATCHLIST_AREAS as readonly string[]).includes(area)) {
          errors.push(`relatedPullRequests PR #${String(row.number)}: unknown server area ${String(area)}`)
        }
      }
    }
    if (!Array.isArray(row.sources) || !row.sources.some((url) => typeof url === 'string' && url.includes(`/pull/${row.number}`))) {
      errors.push(`relatedPullRequests PR #${String(row.number)} sources must link the PR`)
    }
  }
  const pr521Rows = relatedPullRequests.filter((row) => row && row.number === 521)
  if (pr521Rows.length !== 1) {
    errors.push(`relatedPullRequests must contain exactly one watched row for conformance PR #521, found ${pr521Rows.length}`)
  }
  const pr521 = pr521Rows[0]
  if (pr521) {
    if (pr521.url !== 'https://github.com/modelcontextprotocol/conformance/pull/521') {
      errors.push(`PR #521 url must be the conformance PR #521 link, found ${String(pr521.url)}`)
    }
    if (pr521.title !== 'feat(sep-3415): Conformance suite for triggers and events') {
      errors.push(`PR #521 title must match the PR page, found ${String(pr521.title)}`)
    }
    if (pr521.updatedAt !== '2026-12-20') {
      errors.push(`PR #521 updatedAt must be the pinned real date 2026-12-20, found ${String(pr521.updatedAt)}`)
    }
    if (pr521.sep !== 3415) errors.push(`PR #521 sep must be 3415, found ${String(pr521.sep)}`)
    if (!Array.isArray(pr521.areas) || !pr521.areas.includes('events')) {
      errors.push('PR #521 areas must include events')
    }
    if (typeof pr521.requirement !== 'string' || !/SEP-3415/.test(pr521.requirement) || !/events/i.test(pr521.requirement)) {
      errors.push('PR #521 requirement must name SEP-3415 and the Events extension')
    }
    const docPath = join(consoleDir, 'docs', 'mcp-conformance-watchlist.md')
    if (existsSync(docPath)) {
      const doc = readFileSync(docPath, 'utf8')
      const rowLine = doc.split(/\r?\n/).find((line) => /^\|\s*PR #521\s*\|/.test(line))
      if (!rowLine) {
        errors.push('watchlist doc is missing the PR #521 row')
      } else {
        for (const fact of [pr521.title, pr521.url, pr521.updatedAt]) {
          if (typeof fact === 'string' && !rowLine.includes(fact)) {
            errors.push(`watchlist doc PR #521 row is missing: ${fact}`)
          }
        }
      }
    }
  }

  let baselineEntries = 0
  if (watch?.pinnedBaseline) {
    const baselinePath = join(consoleDir, watch.pinnedBaseline.baselinePath)
    if (!existsSync(baselinePath)) {
      errors.push(`pinned baseline file does not exist: ${watch.pinnedBaseline.baselinePath}`)
    } else {
      const baselineText = readFileSync(baselinePath, 'utf8')
      baselineEntries = countBaselineEntries(baselineText)
      if (baselineEntries !== 1) errors.push(`pinned 0.2.0 baseline must have one entry, found ${baselineEntries}`)
      if (watch.pinnedBaseline.entries !== 1) errors.push('watch metadata must record one pinned baseline entry')
      if (!baselineText.includes('@modelcontextprotocol/conformance@0.2.0')) {
        errors.push('pinned baseline file is not marked @modelcontextprotocol/conformance@0.2.0')
      }
      if (/sep-3371/i.test(baselineText.split(/\r?\n/).filter((line) => !line.trimStart().startsWith('#')).join('\n'))) {
        errors.push('pinned 0.2.0 baseline must not contain a SEP-3371 entry')
      }
    }
  }

  const workflowMatches = conformanceWorkflowMatches(repoRoot)
  const workflowJobs = conformanceWorkflowJobs(repoRoot)
  if (data.watch?.workflowJobAdded === true) {
    if (workflowMatches.length === 0 || workflowJobs.length === 0) {
      errors.push('workflowJobAdded is true but no conformance workflow job was found')
    }
    for (const job of workflowJobs) {
      if (data.watch?.d15Open && !job.informational) {
        errors.push(`blocking conformance workflow job present while D15 is open: ${job.file}:${job.key}`)
      }
    }
  } else if (workflowMatches.length > 0 && data.watch?.d15Open) {
    errors.push(`conformance workflow job present while D15 is open: ${workflowMatches[0]}`)
  }
  assertSafeJson(data, errors)

  const ids = new Set<string>()
  const checkIds = new Set<string>()
  const requirementsByIndex = new Map<number, WatchlistRequirement>()
  for (const req of requirements) {
    const label = req.id || `requirement[${String(req.index)}]`
    if (!req.id || !/^sep-3371-[a-z0-9-]+$/.test(req.id)) errors.push(`${label}: invalid id`)
    if (ids.has(req.id)) errors.push(`${req.id}: duplicate id`)
    ids.add(req.id)
    if (!Number.isInteger(req.index) || req.index < 1 || req.index > 36) errors.push(`${label}: index must be 1..36`)
    if (requirementsByIndex.has(req.index)) errors.push(`${label}: duplicate index ${req.index}`)
    requirementsByIndex.set(req.index, req)
    if (!['tested', 'not_testable', 'excluded_by_choice'].includes(req.classification)) {
      errors.push(`${label}: invalid classification ${String(req.classification)}`)
    }
    if (req.classification === 'tested') {
      if (!req.checkId || !req.checkId.startsWith('sep-3371-')) errors.push(`${label}: tested requirement needs a sep-3371 checkId`)
      if (req.checkId && checkIds.has(req.checkId)) errors.push(`${label}: duplicate checkId ${req.checkId}`)
      if (req.checkId) checkIds.add(req.checkId)
    } else if (req.checkId !== null) {
      errors.push(`${label}: non-tested requirement must have checkId null`)
    }
    if (!['watched', 'resolved'].includes(req.status)) errors.push(`${label}: invalid status ${String(req.status)}`)
    if (!Array.isArray(req.areas)) {
      errors.push(`${label}: areas must be an array`)
    } else {
      for (const area of req.areas) {
        if (!(WATCHLIST_AREAS as readonly string[]).includes(area)) errors.push(`${label}: unknown server area ${String(area)}`)
      }
    }
    if (typeof req.text !== 'string' || req.text.trim() === '') errors.push(`${label}: missing requirement text`)
    if (typeof req.serverImpact !== 'string' || req.serverImpact.trim() === '') errors.push(`${label}: missing serverImpact`)
    if (typeof req.action !== 'string' || req.action.trim() === '') errors.push(`${label}: missing action`)
    if (req.earliestBinding !== '2027-03-30') errors.push(`${label}: earliestBinding must be 2027-03-30`)
    if (!Array.isArray(req.sources) || req.sources.length === 0) errors.push(`${label}: missing linked sources`)
    else if (!req.sources.some((u) => u.includes('modelcontextprotocol/conformance/pull/632'))) {
      errors.push(`${label}: sources must link conformance PR #632`)
    }
    const resolution = req.resolution
    if (!resolution || typeof resolution !== 'object') {
      errors.push(`${label}: missing resolution object`)
      continue
    }
    if (req.status === 'resolved') {
      if (resolution.implemented !== true) errors.push(`${label}: marked resolved but not implemented`)
      if (resolution.tested !== true) errors.push(`${label}: marked resolved but not tested`)
      validateEvidence(label, 'implementation', resolution.implementationEvidence, consoleDir, errors)
      validateEvidence(label, 'test', resolution.testEvidence, consoleDir, errors)
    } else {
      if (resolution.implemented === true) {
        validateEvidence(label, 'implementation', resolution.implementationEvidence, consoleDir, errors)
      }
      if (resolution.tested === true) {
        validateEvidence(label, 'test', resolution.testEvidence, consoleDir, errors)
      }
      if (resolution.implemented === false && (resolution.implementationEvidence?.length ?? 0) > 0) {
        errors.push(`${label}: implemented is false but implementationEvidence is not empty`)
      }
      if (resolution.tested === false && (resolution.testEvidence?.length ?? 0) > 0) {
        errors.push(`${label}: tested is false but testEvidence is not empty`)
      }
    }
  }
  for (let i = 1; i <= 36; i += 1) {
    if (!requirementsByIndex.has(i)) errors.push(`missing requirement index ${i}`)
  }

  return {
    ok: errors.length === 0,
    errors,
    counts: actual,
    baselineEntries,
    conformanceWorkflowMatches: workflowMatches,
  }
}

// Keep the validator safe if an unexpected type sneaks in: call the function
// only with parsed JSON, and reject non-finite counts.
function assertSafeJson(data: ConformanceWatchlist, errors: string[]): void {
  for (const key of Object.keys(data.counts ?? {})) {
    const value = (data.counts as Record<string, unknown>)[key]
    if (typeof value !== 'number' || !Number.isFinite(value)) errors.push(`counts.${key} must be a finite number`)
  }
}

export function loadConformanceWatchlist(path = CONFORMANCE_WATCHLIST_PATH): ConformanceWatchlist {
  return JSON.parse(readFileSync(path, 'utf8')) as ConformanceWatchlist
}

function main(): void {
  const args = process.argv.slice(2)
  const checkOnly = args.includes('--check') || args.length === 0
  if (!checkOnly || (args.length > 0 && !args.every((a) => a === '--check'))) {
    console.error('Usage: npx tsx scripts/mcp-conformance-watchlist.mts --check')
    process.exit(2)
  }
  let data: ConformanceWatchlist
  try {
    data = loadConformanceWatchlist()
  } catch (error) {
    console.error(`[watchlist] cannot read ${CONFORMANCE_WATCHLIST_PATH}: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
  const result = checkConformanceWatchlist(data)
  console.log(
    `[watchlist] SEP-3371 requirements=${result.counts.total} tested=${result.counts.tested} ` +
      `notTestable=${result.counts.notTestable} excludedByChoice=${result.counts.excludedByChoice} ` +
      `watched=${result.counts.watched} resolved=${result.counts.resolved} ` +
      `baselineEntries=${result.baselineEntries} workflowJobs=${result.conformanceWorkflowMatches.length} ok=${result.ok}`,
  )
  if (!result.ok) {
    for (const error of result.errors) console.error(`[watchlist] FAIL ${error}`)
    process.exit(1)
  }
}

const isMain = process.argv[1] ? import.meta.url === pathToFileURL(resolve(process.argv[1])).href : false
if (isMain) main()
