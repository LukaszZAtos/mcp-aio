import { randomBytes, createHash } from 'node:crypto'
import { readFile, readdir, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { canonicalJson } from '../lib/canonical.js'
import type { AgentContext } from '../lib/context.js'
import { toPosix, ensureDir, resolveInsideReal, writeFileAtomic } from '../lib/fsx.js'
import { buildAndSaveOsirisRoundBrief, fetchAndSaveOsirisRoundResults } from '../lib/osiris-round-results.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { SurfaceScanReport } from '../lib/surface-scan.js'
import {
  AUDIT_BUNDLE_MAX_BYTES,
  AUDIT_MAX_EVENTS,
  AUDIT_VERIFY_CODES,
  prepareAuditBundle,
  sealAuditBundle,
  serializeAuditBundle,
  verifyAuditBundle,
  type AuditFileHash,
} from '../store/audit-bundle.js'
import type { ConsentStore } from '../store/consents.js'
import type { OutcomeStore } from '../store/outcomes.js'
import { ReceiptStore } from '../store/routing.js'
import type { SnapshotStore } from '../store/snapshots.js'
import type { TraceStore } from '../store/traces.js'

export interface AuditToolDeps {
  config: Config
  traces: TraceStore
  outcomes: OutcomeStore
  consents: ConsentStore
  snapshots: SnapshotStore
  context?: AgentContext
  /** R219: warn-only scan of tool descriptions, skills and bridge-pinned tools. */
  surfaceScan?: () => Promise<SurfaceScanReport>
}

/** One stable code per way the work can stop, so a caller can branch on it. */
const BUNDLE_REFUSAL_CODES = {
  tooLarge: AUDIT_VERIFY_CODES.tooLarge,
  notFound: AUDIT_VERIFY_CODES.notFound,
} as const

function sha256Hex(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex')
}

function withinWindow(at: string | undefined, since: string | null, until: string | null): boolean {
  if (!at) return since === null && until === null
  if (since && at < since) return false
  if (until && at > until) return false
  return true
}

function byTime<T extends Record<string, unknown>>(records: T[], field: string): T[] {
  return [...records].sort((a, b) => {
    const left = typeof a[field] === 'string' ? (a[field] as string) : ''
    const right = typeof b[field] === 'string' ? (b[field] as string) : ''
    return left.localeCompare(right) || String(a.id ?? '').localeCompare(String(b.id ?? ''))
  })
}


const OSIRIS_MAX_FILE_BYTES = 2 * 1024 * 1024
const OSIRIS_MAX_FILES = 500
const OSIRIS_METRICS = ['read5', 'read50', 'longestLoopGapMs'] as const
type OsirisMetric = (typeof OSIRIS_METRICS)[number]
interface OsirisRound {
  round: number | null
  label: string
  read5: number | null
  read50: number | null
  longestLoopGapMs: number | null
  sources: string[]
}
interface OsirisRun {
  name: string
  status: string
  conclusion: string | null
  createdAt: string | null
  runId: string | null
}

function osirisRoundFromName(name: string): number | null {
  const match = /(?:^|[/\\])R(\d+)(?:[-_.]|$)/i.exec(name)
  return match ? Number.parseInt(match[1]!, 10) : null
}

function osirisNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function osirisFindNumber(node: unknown, patterns: RegExp[], depth = 0): number | null {
  if (!node || typeof node !== 'object' || depth > 6) return null
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = osirisFindNumber(item, patterns, depth + 1)
      if (found !== null) return found
    }
    return null
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (patterns.some((pattern) => pattern.test(key))) {
      const direct = osirisNumber(value)
      if (direct !== null) return direct
      if (value && typeof value === 'object') {
        for (const nested of Object.values(value as Record<string, unknown>)) {
          const num = osirisNumber(nested)
          if (num !== null) return num
        }
      }
    }
  }
  for (const value of Object.values(node as Record<string, unknown>)) {
    const found = osirisFindNumber(value, patterns, depth + 1)
    if (found !== null) return found
  }
  return null
}

function osirisExtractRound(parsed: unknown, source: string, isLive: boolean): OsirisRound {
  const root = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  const explicitRound = root.round ?? root.roundId ?? root.run
  const fromJson = typeof explicitRound === 'number' && Number.isInteger(explicitRound)
    ? explicitRound
    : typeof explicitRound === 'string' && /^R?\d+$/i.test(explicitRound.trim())
      ? Number.parseInt(explicitRound.trim().replace(/^R/i, ''), 10)
      : null
  const readPatterns = /^(read[_-]?5(?:ms)?|read5ms|read5Ms|p50ReadMs|readP50Ms)$/i
  const read50Patterns = /^(read[_-]?50(?:ms)?|read50ms|read50Ms|p95ReadMs|readP95Ms)$/i
  const gapPatterns = /^(longest[_-]?(?:loop[_-]?)?(?:gap|pause|break)(?:ms|Ms)?|max[_-]?(?:loop[_-]?)?(?:gap|pause)(?:ms|Ms)?|loopGapMs|longestLoopGapMs)$/i
  const read5 = osirisFindNumber(parsed, [readPatterns, /read5/i])
  const read50 = osirisFindNumber(parsed, [read50Patterns, /read50/i])
  const longestLoopGapMs = osirisFindNumber(parsed, [gapPatterns, /longest.*gap/i, /loop.*gap/i, /max.*pause/i])
  return {
    round: fromJson ?? osirisRoundFromName(source),
    label: isLive ? 'live-proof' : 'bench',
    read5,
    read50,
    longestLoopGapMs,
    sources: [source],
  }
}

function osirisExtractRuns(parsed: unknown): OsirisRun[] {
  const candidates: unknown[] = []
  if (Array.isArray(parsed)) candidates.push(...parsed)
  else if (parsed && typeof parsed === 'object') {
    const root = parsed as Record<string, unknown>
    for (const key of ['runs', 'recentRuns', 'history', 'checks', 'entries', 'jobs']) {
      if (Array.isArray(root[key])) { candidates.push(...(root[key] as unknown[])); break }
    }
    if (candidates.length === 0 && (root.status !== undefined || root.conclusion !== undefined)) candidates.push(root)
  }
  const runs: OsirisRun[] = []
  for (const item of candidates) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    const rawStatus = String(row.status ?? row.state ?? '').toLowerCase()
    const rawConclusion = row.conclusion ?? row.result ?? row.outcome
    const conclusion = rawConclusion === null || rawConclusion === undefined ? null : String(rawConclusion).toLowerCase()
    let status = 'unknown'
    if (['failure', 'failed', 'error', 'timed_out', 'timeout', 'cancelled', 'canceled', 'red'].includes(rawStatus) ||
        (conclusion !== null && ['failure', 'failed', 'error', 'timed_out', 'timeout', 'cancelled', 'canceled', 'red'].includes(conclusion))) {
      status = 'failed'
    } else if (['in_progress', 'queued', 'pending', 'running', 'requested', 'waiting'].includes(rawStatus) ||
      (conclusion === null && ['in_progress', 'queued', 'pending', 'running'].includes(rawStatus))) {
      status = 'pending'
    } else if (['success', 'succeeded', 'completed', 'passed', 'pass', 'ok', 'green'].includes(rawStatus) ||
      (conclusion !== null && ['success', 'succeeded', 'passed', 'pass', 'ok', 'green'].includes(conclusion))) {
      status = 'success'
    }
    runs.push({
      name: String(row.name ?? row.workflow ?? row.job ?? row.title ?? 'CI run').slice(0, 160),
      status,
      conclusion: conclusion ? conclusion.slice(0, 60) : null,
      createdAt: typeof row.createdAt === 'string' ? row.createdAt.slice(0, 40) : typeof row.updatedAt === 'string' ? row.updatedAt.slice(0, 40) : null,
      runId: row.id !== undefined ? String(row.id).slice(0, 80) : row.runId !== undefined ? String(row.runId).slice(0, 80) : null,
    })
  }
  return runs
}

function osirisCiStatus(runs: OsirisRun[]): 'green' | 'red' | 'pending' | 'unknown' {
  if (runs.length === 0) return 'unknown'
  if (runs.some((run) => run.status === 'failed')) return 'red'
  if (runs.some((run) => run.status === 'pending')) return 'pending'
  if (runs.every((run) => run.status === 'success')) return 'green'
  return 'unknown'
}

const osirisCsvCell = (value: unknown): string => {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
const osirisCsvRow = (cells: unknown[]): string => cells.map(osirisCsvCell).join(',')

export interface OsirisReportArgs {
  path?: string
  file?: string
  rounds?: Array<string | number>
  fromRound?: string | number
  toRound?: string | number
  roundLimit?: number
  format?: 'json' | 'csv' | 'regressions-csv'
  minZeroRegressionPct?: number
  minRegressionPct?: number
  regressionMetric?: string
  regressionMinDelta?: number
  hasRegression?: boolean
}

export async function runOsirisReport(args: OsirisReportArgs): Promise<{ content: Array<{ type: 'text'; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean }> {
        try {
          const target = (args.file ?? args.path ?? '').trim()
          if (!target) return fail('OSIRIS_PATH_REQUIRED: pass path to the osiris-lite checkout or file with one attached JSON file.')
          if (target.includes('\0')) return fail('OSIRIS_PATH_INVALID: path contains a NUL byte.')
          const maxBytes = OSIRIS_MAX_FILE_BYTES
          const entries: Array<{ name: string; text: string; kind: 'bench' | 'live' | 'ci' | 'bundle' }> = []
          const addFile = async (path: string): Promise<void> => {
            const info = await stat(path)
            if (!info.isFile()) return
            if (info.size > maxBytes) throw new Error(`OSIRIS_FILE_TOO_LARGE: ${path} exceeds ${maxBytes} bytes`)
            const base = path.split(/[/\\]/).pop() ?? path
            const kind = /ci-runner-health\.json$/i.test(base) ? 'ci' : /-bench\.json$/i.test(base) ? 'bench' : /-live-proof\.json$/i.test(base) ? 'live' : 'bundle'
            entries.push({ name: path, text: await readFile(path, 'utf8'), kind })
          }
          let info
          try { info = await stat(target) } catch { return fail(`OSIRIS_NOT_FOUND: no file or directory at "${target}".`) }
          if (info.isFile()) {
            await addFile(target)
          } else {
            const proofDir = join(target, 'docs', 'proof')
            const proofInfo = await stat(proofDir).catch(() => null)
            const roots = proofInfo?.isDirectory() ? [proofDir, target] : [target]
            let count = 0
            for (const root of roots) {
              const names = await readdir(root).catch(() => [])
              for (const name of names.sort()) {
                if (count >= OSIRIS_MAX_FILES) break
                if (!/(^R\d+.*-(bench|live-proof)\.json$|^ci-runner-health\.json$)/i.test(name)) continue
                await addFile(join(root, name)); count += 1
              }
            }
          }
          if (entries.length === 0) return fail(`OSIRIS_FILES_NOT_FOUND: no R*-bench.json, R*-live-proof.json or ci-runner-health.json under "${target}".`)
          const roundMap = new Map<number, OsirisRound>()
          const bundleRounds: OsirisRound[] = []
          let runs: OsirisRun[] = []
          let ciFiles = 0
          for (const entry of entries) {
            let parsed: unknown
            try { parsed = JSON.parse(entry.text) } catch { continue }
            if (entry.kind === 'ci') {
              runs = osirisExtractRuns(parsed); ciFiles += 1
              continue
            }
            if (entry.kind === 'bundle') {
              // Attached single file: accept {bench, liveProof, ciRunnerHealth, runs}, arrays or one record.
              const root = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
              let matched = false
              for (const key of ['bench', 'benchmarks', 'benchResults']) {
                const value = root[key]
                if (!value) continue
                const records = Array.isArray(value) ? value : [value]
                for (const record of records) {
                  const r = osirisExtractRound(record, `${entry.name}#${key}`, false)
                  bundleRounds.push(r); matched = true
                }
              }
              for (const key of ['liveProof', 'live', 'liveProofs']) {
                const value = root[key]
                if (!value) continue
                const records = Array.isArray(value) ? value : [value]
                for (const record of records) {
                  const r = osirisExtractRound(record, `${entry.name}#${key}`, true)
                  bundleRounds.push(r); matched = true
                }
              }
              for (const key of ['ciRunnerHealth', 'ci', 'runs', 'ciRuns']) {
                if (root[key] !== undefined) {
                  const extracted = osirisExtractRuns(root[key])
                  if (extracted.length > 0) { runs = extracted; ciFiles += 1; matched = true }
                }
              }
              if (!matched) bundleRounds.push(osirisExtractRound(parsed, entry.name, false))
              continue
            }
            const r = osirisExtractRound(parsed, entry.name, entry.kind === 'live')
            if (r.round !== null) {
              const existing = roundMap.get(r.round)
              if (existing) {
                existing.read5 ??= r.read5; existing.read50 ??= r.read50; existing.longestLoopGapMs ??= r.longestLoopGapMs
                existing.sources.push(...r.sources)
              } else roundMap.set(r.round, r)
            } else bundleRounds.push(r)
          }
          const parsedRounds = [...roundMap.values()].sort((a, b) => (b.round ?? -1) - (a.round ?? -1))
          bundleRounds.sort((a, b) => (b.round ?? -1) - (a.round ?? -1))
          const allRounds = [...parsedRounds, ...bundleRounds].map((r) => ({
            round: r.round,
            label: r.label,
            read5: r.read5,
            read50: r.read50,
            longestLoopGapMs: r.longestLoopGapMs,
            sources: r.sources.map((source) => source.split(/[/\\]/).slice(-2).join('/')),
          }))
          const roundId = (round: { round: number | null; label: string | null }): string =>
            round.round !== null ? `R${round.round}` : (round.label ?? '')
          const roundNumber = (value: string | number): number | null => {
            if (typeof value === 'number') return Number.isInteger(value) ? value : null
            const match = /^R?(\d+)$/i.exec(value.trim())
            return match ? Number.parseInt(match[1]!, 10) : null
          }
          const inRoundRange = (round: { round: number | null; label: string | null }, from: string | number | undefined, to: string | number | undefined): boolean => {
            if (from === undefined && to === undefined) return true
            const rn = round.round
            const fn = from === undefined ? null : roundNumber(from)
            const tn = to === undefined ? null : roundNumber(to)
            if (rn !== null && (fn !== null || tn !== null)) {
              if (fn !== null && rn < fn) return false
              if (tn !== null && rn > tn) return false
              return true
            }
            const id = roundId(round).toLowerCase()
            if (from !== undefined && roundNumber(from) === null && id < String(from).toLowerCase()) return false
            if (to !== undefined && roundNumber(to) === null && id > String(to).toLowerCase()) return false
            return true
          }
          const wantedRounds = args.rounds?.map((value) => String(value).trim().toLowerCase()).filter(Boolean) ?? []
          let selectedRounds = allRounds.filter((round) => {
            if (wantedRounds.length > 0 && !wantedRounds.includes(roundId(round).toLowerCase()) && !(round.round !== null && wantedRounds.includes(String(round.round)))) return false
            return inRoundRange(round, args.fromRound, args.toRound)
          })
          if (args.roundLimit !== undefined) selectedRounds = selectedRounds.slice(0, args.roundLimit)
          const filteredRounds = selectedRounds
          const rounds = filteredRounds
          const metricValue = (round: OsirisRound, metric: OsirisMetric): number | null => round[metric]
          const latestWith = (metric: OsirisMetric, skip?: OsirisRound): OsirisRound | null =>
            filteredRounds.find((round) => round !== skip && metricValue(round, metric) !== null) ?? null
          const latestRound = filteredRounds.find((round) => OSIRIS_METRICS.some((metric) => round[metric] !== null)) ?? null
          const regressions: Array<Record<string, unknown>> = []
          for (const metric of OSIRIS_METRICS) {
            const currentRound = latestWith(metric)
            if (!currentRound) continue
            const previousRound = latestWith(metric, currentRound)
            if (!previousRound) continue
            const before = currentRound[metric] as number
            const after = previousRound[metric] as number
            // Rounds are sorted newest first: `currentRound` is newer.
            const current = before
            const previous = after
            if (current > previous + 1e-9) {
              const delta = Math.round((current - previous) * 1000) / 1000
              const zeroBase = previous === 0
              regressions.push({
                metric,
                previousRound: currentRound.round === previousRound.round ? null : previousRound.round,
                currentRound: currentRound.round,
                before: previous,
                after: current,
                delta,
                deltaPct: previous > 0 ? Math.round(((current - previous) / previous) * 10000) / 100 : null,
                zeroBase,
                growthFromZeroPct: zeroBase ? Math.round((current - previous) * 100 * 100) / 100 : null,
                direction: 'higher-is-worse',
              })
            }
          }
          const regressionFilter = {
            minRegressionPct: args.minRegressionPct ?? null,
            minZeroRegressionPct: args.minZeroRegressionPct ?? null,
            regressionMetric: args.regressionMetric?.trim() || null,
            regressionMinDelta: args.regressionMinDelta ?? null,
            hasRegression: args.hasRegression ?? null,
          }
          const filteredRegressions = regressions.filter((row) => {
            if (row.zeroBase === true) {
              if (regressionFilter.minZeroRegressionPct !== null && regressionFilter.minZeroRegressionPct > 0) {
                const growth = typeof row.growthFromZeroPct === 'number' ? row.growthFromZeroPct : null
                if (growth === null || growth < regressionFilter.minZeroRegressionPct) return false
              }
            } else if (regressionFilter.minRegressionPct !== null && regressionFilter.minRegressionPct > 0) {
              const pct = typeof row.deltaPct === 'number' ? row.deltaPct : null
              if (pct === null || pct < regressionFilter.minRegressionPct) return false
            }
            if (regressionFilter.regressionMetric && row.metric !== regressionFilter.regressionMetric) return false
            if (regressionFilter.regressionMinDelta !== null && regressionFilter.regressionMinDelta !== 0) {
              const delta = typeof row.delta === 'number' ? row.delta : 0
              if (Math.abs(delta) < Math.abs(regressionFilter.regressionMinDelta)) return false
            }
            return true
          })
          const regressionRoundIds = new Set(filteredRegressions.map((row) => (row.currentRound as number | null)))
          if (args.hasRegression === true) selectedRounds = selectedRounds.filter((round) => round.round !== null && regressionRoundIds.has(round.round))
          if (args.hasRegression === false) selectedRounds = selectedRounds.filter((round) => round.round === null || !regressionRoundIds.has(round.round))
          const recentRuns = runs.slice(-5).reverse()
          const ciStatus = osirisCiStatus(recentRuns.length > 0 ? recentRuns : runs)
          const latestMetric = (metric: OsirisMetric): number | null => latestWith(metric)?.[metric] ?? null
          const trendRounds = [...filteredRounds]
            .filter((round) => OSIRIS_METRICS.some((metric) => round[metric] !== null))
            .sort((a, b) => {
              const ar = a.round ?? Number.POSITIVE_INFINITY
              const br = b.round ?? Number.POSITIVE_INFINITY
              return ar === br ? roundId(a).localeCompare(roundId(b)) : ar - br
            })
          const trendMetrics: Record<string, unknown> = {}
          for (const metric of OSIRIS_METRICS) {
            const points = trendRounds
              .filter((round) => round[metric] !== null)
              .map((round) => ({ round: round.round, label: round.label, id: roundId(round), value: round[metric] }))
            const first = points[0] ?? null
            const last = points[points.length - 1] ?? null
            const steps: Array<Record<string, unknown>> = []
            for (let index = 1; index < points.length; index += 1) {
              const before = points[index - 1]!
              const after = points[index]!
              const beforeValue = before.value as number
              const afterValue = after.value as number
              steps.push({
                fromRound: before.id,
                toRound: after.id,
                before: beforeValue,
                after: afterValue,
                delta: Math.round((afterValue - beforeValue) * 1000) / 1000,
                deltaPct: beforeValue > 0 ? Math.round(((afterValue - beforeValue) / beforeValue) * 10000) / 100 : null,
              })
            }
            const firstValue = first ? (first.value as number) : null
            const lastValue = last ? (last.value as number) : null
            trendMetrics[metric] = {
              points,
              firstRound: first?.id ?? null,
              lastRound: last?.id ?? null,
              first: firstValue,
              last: lastValue,
              delta: firstValue !== null && lastValue !== null ? Math.round((lastValue - firstValue) * 1000) / 1000 : null,
              deltaPct: firstValue !== null && lastValue !== null && firstValue > 0 ? Math.round(((lastValue - firstValue) / firstValue) * 10000) / 100 : null,
              direction: 'higher-is-worse',
              steps,
            }
          }
          const trend = {
            fromRound: trendRounds[0] ? roundId(trendRounds[0]) : null,
            toRound: trendRounds.length > 0 ? roundId(trendRounds[trendRounds.length - 1]!) : null,
            rounds: trendRounds.map((round) => roundId(round)),
            direction: 'higher-is-worse',
            metrics: trendMetrics,
          }
          const roundFilter = {
            rounds: wantedRounds,
            fromRound: args.fromRound ?? null,
            toRound: args.toRound ?? null,
            roundLimit: args.roundLimit ?? null,
            selectedCount: filteredRounds.length,
          }
          const csvHeader = ['round', 'label', 'read5', 'read50', 'longestLoopGapMs', 'regressions', 'regressionMetrics', 'sourceCount']
          const csvRows = selectedRounds.map((round) => {
            const roundRegressions = filteredRegressions.filter((row) => row.currentRound === round.round)
            return osirisCsvRow([
              round.round === null ? '' : round.round,
              round.label ?? '',
              round.read5 ?? '',
              round.read50 ?? '',
              round.longestLoopGapMs ?? '',
              roundRegressions.length,
              roundRegressions.map((row) => row.metric).join(';'),
              round.sources.length,
            ])
          })
          const csv = [osirisCsvRow(csvHeader), ...csvRows].join('\r\n') + '\r\n'
          const regressionsCsvHeader = ['metric', 'previousRound', 'currentRound', 'before', 'after', 'delta', 'deltaPct', 'zeroBase', 'growthFromZeroPct', 'direction']
          const regressionsCsvRows = filteredRegressions.map((row) => osirisCsvRow([
            row.metric ?? '',
            row.previousRound ?? '',
            row.currentRound ?? '',
            row.before ?? '',
            row.after ?? '',
            row.delta ?? '',
            row.deltaPct ?? '',
            row.zeroBase === true ? 'true' : 'false',
            row.growthFromZeroPct ?? '',
            row.direction ?? '',
          ]))
          const regressionsCsv = [osirisCsvRow(regressionsCsvHeader), ...regressionsCsvRows].join('\r\n') + '\r\n'
          if (args.format === 'regressions-csv') {
            return {
              content: [{ type: 'text' as const, text: regressionsCsv }],
              structuredContent: {
                ok: true,
                format: 'regressions-csv',
                rows: filteredRegressions.length,
                columns: regressionsCsvHeader,
                regressionFilter,
                regressions: filteredRegressions.length,
                hasRegressions: filteredRegressions.length > 0,
                secretsReturned: false,
                networkUsed: false,
              },
            }
          }
          if (args.format === 'csv') {
            return {
              content: [{ type: 'text' as const, text: csv }],
              structuredContent: {
                ok: true,
                format: 'csv',
                rows: selectedRounds.length,
                columns: csvHeader,
                selectedRounds: selectedRounds.length,
                roundFilter,
                regressionFilter,
                regressions: filteredRegressions.length,
                hasRegressions: filteredRegressions.length > 0,
                secretsReturned: false,
                networkUsed: false,
              },
            }
          }
          return okJson({
            ok: true,
            path: target,
            read5: latestMetric('read5'),
            read50: latestMetric('read50'),
            longestLoopGapMs: latestMetric('longestLoopGapMs'),
            latestRound,
            rounds,
            selectedRounds: filteredRounds,
            roundFilter,
            trend,
            ci: {
              status: ciStatus,
              recentRuns,
              totalRunsRead: runs.length,
              ciFiles,
            },
            regressions: filteredRegressions,
            regressionFilter,
            hasRegressions: filteredRegressions.length > 0,
            csv,
            regressionsCsv,
            units: 'milliseconds',
            filesRead: entries.length,
            secretsReturned: false,
            networkUsed: false,
          })
        } catch (error) {
          return fail(describeError(error))
        }
}

export function registerAuditTools(server: McpServer, deps: AuditToolDeps): void {
  const { config, traces, outcomes, consents, snapshots, context } = deps
  const bundlesDir = join(config.home, 'audit', 'bundles')

  /** The state files the bundle fingerprints, named the way a reader sees them. */
  const stateFiles = (): string[] => [
    join(config.tracesDir, 'events.jsonl'),
    config.outcomesFile,
    config.consentsFile,
    config.receiptsFile,
    config.budgetsFile,
    config.budgetsJournalFile,
    config.policiesFile,
    config.graphFile,
    join(config.home, '.schema.json'),
  ]

  const hashStateFiles = async (): Promise<AuditFileHash[]> => {
    const hashes: AuditFileHash[] = []
    for (const file of stateFiles()) {
      const path = toPosix(relative(config.home, file))
      try {
        const bytes = await readFile(file)
        hashes.push({ path, bytes: bytes.byteLength, sha256: sha256Hex(bytes), missing: false })
      } catch {
        hashes.push({ path, bytes: null, sha256: null, missing: true })
      }
    }
    return hashes.sort((a, b) => a.path.localeCompare(b.path))
  }

  server.registerTool(
    'audit_bundle',
    {
      title: 'Build, sign and export one audit bundle',
      description:
        'Collect the trace, the outcome ledger, the consents, the cost receipts and the SHA-256 of every state file into one JSON file, sign it with the Ed25519 key the checkpoints use, and write it under the home directory. The reply reports the file, its size, its digest and the result of verifying what was just written. A bundle larger than 5 MB is refused with AUDIT_BUNDLE_TOO_LARGE instead of being trimmed.',
      inputSchema: z.object({
        since: z.string().max(40).optional().describe('Keep records at or after this ISO timestamp'),
        until: z.string().max(40).optional().describe('Keep records at or before this ISO timestamp'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(AUDIT_MAX_EVENTS)
          .optional()
          .default(1000)
          .describe('Most records per section, newest first'),
        label: z.string().max(200).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      const since = args.since?.trim() || null
      const until = args.until?.trim() || null
      const limit = args.limit ?? 1000
      try {
        // Newest records inside the window, then oldest-first, so two runs over
        // the same records produce the same bundle.
        const traceEvents = byTime(
          (
            await traces.read({ limit: AUDIT_MAX_EVENTS })
          ).filter((event) => withinWindow(event.ts, since, until)) as unknown as Array<Record<string, unknown>>,
          'ts',
        ).slice(-limit)

        const outcomePage = await outcomes.query({
          since: since ?? undefined,
          until: until ?? undefined,
          limit: Math.min(limit, 500),
          order: 'newest',
        })
        const outcomeRecords = byTime(
          outcomePage.records as unknown as Array<Record<string, unknown>>,
          'at',
        ).slice(-limit)

        const consentPage = await consents.list({ includeInactive: true })
        const consentRecords = byTime(
          consentPage.consents
            .filter((record) => withinWindow(record.grantedAt, since, until))
            .map((record) => record as unknown as Record<string, unknown>),
          'grantedAt',
        ).slice(-limit)

        const receiptRecords = byTime(
          (await new ReceiptStore(config.receiptsFile).all())
            .filter((receipt) => withinWindow(receipt.at, since, until))
            .map((receipt) => receipt as unknown as Record<string, unknown>),
          'at',
        ).slice(-limit)

        const files = await hashStateFiles()
        const surfaceReport = deps.surfaceScan ? await deps.surfaceScan().catch(() => null) : null
        const poisoning = surfaceReport
          ? {
              warnOnly: true as const,
              tools: surfaceReport.counts.tools,
              skills: surfaceReport.counts.skills,
              bridgeTools: surfaceReport.counts.bridgeTools,
              blocking: surfaceReport.counts.blocking,
              warnings: surfaceReport.counts.warnings,
              findings: surfaceReport.findings.map((row) => ({
                surface: row.surface,
                name: row.name,
                class: row.class,
                severity: row.severity,
                reason: row.reason,
                ...(row.code ? { code: row.code } : {}),
                ...(row.count !== undefined ? { count: row.count } : {}),
                ...(row.classes ? { classes: row.classes } : {}),
              })),
            }
          : undefined
        const createdAt = new Date().toISOString()
        const id = `aud_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
        const { body, signingPayload } = prepareAuditBundle({
          id,
          createdAt,
          createdBy: { agent: context?.agent ?? config.agentLabel, sessionId: context?.sessionId ?? 'unknown' },
          window: { since, until },
          traces: traceEvents,
          outcomes: outcomeRecords,
          consents: consentRecords,
          receipts: receiptRecords,
          files,
          ...(poisoning ? { poisoning } : {}),
        })
        const stamp = await snapshots.signCanonicalPayload(signingPayload)
        const bundle = sealAuditBundle(body, stamp)
        const text = serializeAuditBundle(bundle)
        const bytes = Buffer.byteLength(text, 'utf8')

        if (bytes > AUDIT_BUNDLE_MAX_BYTES) {
          await outcomes
            .record({
              source: 'audit',
              kind: 'audit_refused',
              outcome: 'failed',
              sessionId: context?.sessionId,
              agent: context?.agent,
              evidence: {
                code: BUNDLE_REFUSAL_CODES.tooLarge,
                bytes,
                maxBytes: AUDIT_BUNDLE_MAX_BYTES,
                counts: body.counts,
                workPerformed: false,
              },
            })
            .catch(() => undefined)
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: `AUDIT_BUNDLE_TOO_LARGE: the bundle would be ${bytes} bytes, over the ${AUDIT_BUNDLE_MAX_BYTES}-byte limit. Nothing was written; narrow the window with since/until or a smaller limit.`,
              },
            ],
          }
        }

        await ensureDir(bundlesDir)
        const file = join(bundlesDir, `${id}.json`)
        await writeFileAtomic(file, text)
        const verification = verifyAuditBundle(text)

        await outcomes
          .record({
            source: 'audit',
            kind: 'audit_bundle',
            outcome: verification.valid ? 'success' : 'failed',
            sessionId: context?.sessionId,
            agent: context?.agent,
            evidence: {
              bundleId: id,
              file: toPosix(relative(config.home, file)),
              bytes,
              events: body.counts.events,
              counts: body.counts,
              contentDigest: body.integrity.contentDigest,
              signature: {
                algorithm: 'Ed25519',
                keyId: stamp.keyId,
                publicKeyFingerprint: stamp.publicKeyFingerprint,
              },
              verified: verification.valid,
              code: verification.code,
              ...(poisoning
                ? {
                    poisoning: {
                      warnOnly: true,
                      tools: poisoning.tools,
                      skills: poisoning.skills,
                      bridgeTools: poisoning.bridgeTools,
                      blocking: poisoning.blocking,
                      warnings: poisoning.warnings,
                    },
                  }
                : {}),
              workPerformed: true,
            },
          })
          .catch(() => undefined)

        return okJson({
          ok: verification.valid,
          bundleId: id,
          label: args.label ?? null,
          file,
          relativeFile: toPosix(relative(config.home, file)),
          bytes,
          maxBytes: AUDIT_BUNDLE_MAX_BYTES,
          counts: body.counts,
          caps: { outcomes: 500 },
          costs: body.costs,
          files: body.files,
          ...(body.poisoning ? { poisoning: body.poisoning } : {}),
          integrity: {
            hashAlgorithm: body.integrity.hashAlgorithm,
            contentDigest: body.integrity.contentDigest,
            eventRoot: body.integrity.eventRoot,
            signature: {
              algorithm: 'Ed25519',
              keyId: stamp.keyId,
              publicKeyFingerprint: stamp.publicKeyFingerprint,
              signedAt: stamp.signedAt,
            },
          },
          verification: {
            valid: verification.valid,
            code: verification.code,
            reason: verification.reason,
            events: verification.events,
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'audit_verify',
    {
      title: 'Verify an audit bundle offline',
      description:
        'Check one audit bundle without any store, home or signing key: recompute the SHA-256 of every record, the content digest and the event root, verify the Ed25519 signature with the public key the bundle carries, and compare the file bytes to the canonical form that was signed. A bundle with one changed byte comes back with isError, a stable code (AUDIT_CONTENT_CHANGED, AUDIT_SIGNATURE_INVALID, AUDIT_BYTES_CHANGED, AUDIT_BUNDLE_UNREADABLE, AUDIT_BUNDLE_FORMAT_UNSUPPORTED) and the section, index and id of the record that changed.',
      inputSchema: z
        .object({
          file: z.string().min(1).max(600).optional().describe('Path to a bundle: absolute, or relative to the home or the workspace'),
          bundle: z.union([z.string(), z.record(z.string(), z.unknown())]).optional().describe('The bundle itself, when it is not on this disk'),
        })
        .refine((value) => Boolean(value.file) || value.bundle !== undefined, {
          message: 'Pass either file or bundle.',
        }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const recordVerification = async (
        verification: ReturnType<typeof verifyAuditBundle>,
        file: string | null,
      ): Promise<void> => {
        await outcomes
          .record({
            source: 'audit',
            kind: 'audit_verify',
            outcome: verification.valid ? 'success' : 'failed',
            sessionId: context?.sessionId,
            agent: context?.agent,
            evidence: {
              bundleId: verification.bundleId,
              file,
              valid: verification.valid,
              code: verification.code,
              events: verification.events,
              changedEvents: verification.changedEvents.slice(0, 20),
              sizeBytes: verification.sizeBytes,
              workPerformed: false,
            },
          })
          .catch(() => undefined)
      }

      try {
        let rawText: string
        let reportedFile: string | null = null
        if (args.file) {
          const raw = args.file.trim()
          // Absolute paths are accepted only inside the home or workspace
          // roots; resolveInsideReal applies both lexical containment and the
          // symlink check before any stat/read happens.
          const candidates: string[] = []
          for (const root of [config.home, config.workspaceDir]) {
            try {
              candidates.push(await resolveInsideReal(root, raw))
            } catch {
              // A path outside this root is not a match; try the next root.
            }
          }
          let found: string | null = null
          for (const candidate of candidates) {
            const info = await stat(candidate).catch(() => null)
            if (info?.isFile()) {
              found = candidate
              break
            }
          }
          if (!found) {
            await outcomes
              .record({
                source: 'audit',
                kind: 'audit_refused',
                outcome: 'failed',
                sessionId: context?.sessionId,
                agent: context?.agent,
                evidence: {
                  code: BUNDLE_REFUSAL_CODES.notFound,
                  file: raw,
                  workPerformed: false,
                },
              })
              .catch(() => undefined)
            return {
              isError: true,
              content: [
                {
                  type: 'text' as const,
                  text: `AUDIT_BUNDLE_NOT_FOUND: no bundle at "${raw}". Nothing was read, and no verdict was given.`,
                },
              ],
            }
          }
          const info = await stat(found)
          if (info.size > AUDIT_BUNDLE_MAX_BYTES * 2) {
            await outcomes
              .record({
                source: 'audit',
                kind: 'audit_refused',
                outcome: 'failed',
                sessionId: context?.sessionId,
                agent: context?.agent,
                evidence: {
                  code: BUNDLE_REFUSAL_CODES.tooLarge,
                  bytes: info.size,
                  workPerformed: false,
                },
              })
              .catch(() => undefined)
            return {
              isError: true,
              content: [
                {
                  type: 'text' as const,
                  text: `AUDIT_BUNDLE_TOO_LARGE: the file is ${info.size} bytes and a bundle is at most ${AUDIT_BUNDLE_MAX_BYTES}. Nothing was read.`,
                },
              ],
            }
          }
          rawText = await readFile(found, 'utf8')
          reportedFile = toPosix(relative(config.home, found)).startsWith('..')
            ? found
            : toPosix(relative(config.home, found))
        } else if (typeof args.bundle === 'string') {
          rawText = args.bundle
        } else {
          // The bundle arrives as an object: seal it in the same canonical form
          // the file uses, so the byte check still means something.
          rawText = `${canonicalJson(args.bundle)}\n`
        }

        const verification = verifyAuditBundle(rawText)
        await recordVerification(verification, reportedFile)
        const payload = { ...verification, file: reportedFile }
        if (!verification.valid) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
          }
        }
        return okJson(payload)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )


  server.registerTool(
    'osiris_report',
    {
      title: 'Read an osiris-lite proof report without network or secrets',
      description:
        'Read docs/proof/R*-bench.json, R*-live-proof.json and ci-runner-health.json from an osiris-lite checkout (path) or one attached JSON file (file). Returns read5, read50, the longest loop gap, the state of the most recent CI runs and metric regressions against the previous round. Optional round filters (`rounds`, `fromRound`, `toRound`, `roundLimit`) and a multi-round `trend` comparison are supported. `format=csv` returns the selected rounds as RFC 4180 CSV (with formula-injection protection). Optional regression filters (`minRegressionPct`, `minZeroRegressionPct`, `regressionMetric`, `regressionMinDelta`, `hasRegression`) narrow the regressions and, with `hasRegression`, the selected rounds. `format=regressions-csv` exports the filtered regressions as RFC 4180 CSV. Only numeric metrics and CI status fields are extracted; file bodies and secrets are never returned and the tool makes no network call.',
      inputSchema: z.object({
        path: z.string().min(1).max(2000).optional().describe('Path to the osiris-lite repo, its docs/proof folder, or one JSON file'),
        file: z.string().min(1).max(2000).optional().describe('Path to one attached JSON file (bundle or a single bench/live-proof/CI file)'),
        rounds: z.array(z.union([z.string().max(40), z.number().int().min(0).max(1_000_000_000)])).max(50).optional().describe('Keep only these round ids/labels (for example R11 or 11)'),
        fromRound: z.union([z.string().max(40), z.number().int().min(0).max(1_000_000_000)]).optional().describe('Oldest round to keep (inclusive)'),
        toRound: z.union([z.string().max(40), z.number().int().min(0).max(1_000_000_000)]).optional().describe('Newest round to keep (inclusive)'),
        roundLimit: z.number().int().min(1).max(50).optional().describe('Keep at most this many newest rounds after filtering'),
        format: z.enum(['json', 'csv', 'regressions-csv']).optional().describe('Response format: json (default), csv (RFC 4180 selected rounds) or regressions-csv (RFC 4180 filtered regressions)'),
        minZeroRegressionPct: z.number().min(0).max(100000).optional().describe('R570: for a regression from previous value 0, require growthFromZeroPct = delta*100 to be at least this value (0->1 is 100)'),
        minRegressionPct: z.number().min(0).max(1000).optional().describe('Only report regressions whose deltaPct is at least this value (0 or omitted keeps all)'),
        regressionMetric: z.string().max(60).optional().describe('Only report regressions for this metric (for example read5)'),
        regressionMinDelta: z.number().optional().describe('Only report regressions whose absolute delta is at least this value'),
        hasRegression: z.boolean().optional().describe('When true return only rounds that contain a filtered regression; when false return only rounds without one'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => runOsirisReport(args),
  )

  server.registerTool(
    'osiris_round_results',
    {
      title: 'Fetch osiris-lite R139 round results and build the next-round brief',
      description:
        'Fetch the osiris-lite R139 export from the mcp/r139/round-results endpoint, validate the response against osiris.r139-mcp-round-results/v1 and save it as round input material under the home directory; mode=brief reads the saved material and builds and saves the next-round brief (mcp.osiris-round-brief/v1) from next_round and next_inputs. Returns the records, next_round, next_inputs or the brief. Supports bounded filters and pagination. The base URL comes from the argument or OSIRIS_LITE_URL / OSIRIS_MCP_REST_BASE_URL, loopback is the default and non-loopback hosts need an explicit opt-in; the bearer token comes from env or a token file and is never returned or saved. Secrets are not included in saved files or responses.',
      inputSchema: z.object({
        mode: z.enum(['fetch', 'brief']).optional().default('fetch').describe('fetch (default) downloads and saves R139 results; brief builds and saves the next-round brief from osiris-round-input.json without network access'),
        url: z.string().min(1).max(2000).optional().describe('osiris-lite base URL or full round-results URL; defaults to OSIRIS_LITE_URL / OSIRIS_MCP_REST_BASE_URL or the loopback osiris REST bridge port'),
        round: z.union([z.string().max(40), z.array(z.string().max(40)).max(50)]).optional().describe('Round id or label (for example R139); a list is sent as repeated round parameters'),
        kind: z.enum(['proof_json', 'proof_markdown']).optional().describe('Keep only this proof kind'),
        id: z.string().max(120).optional().describe('Stable id, record id or proof id to match'),
        limit: z.number().int().min(1).max(200).optional().describe('Maximum records to return (1-200)'),
        offset: z.number().int().min(0).max(1_000_000).optional().describe('Record offset for pagination'),
        next_round: z.boolean().optional().describe('When true keep only records that need attention'),
        max_files: z.number().int().min(1).max(5000).optional().describe('Maximum proof files osiris may scan (1-5000)'),
        max_file_bytes: z.number().int().min(1).max(16 * 1024 * 1024).optional().describe('Per-file read cap in bytes'),
        locale: z.enum(['pl', 'en', 'de', 'es', 'fr', 'uk']).optional().describe('osiris error-message locale'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        if (args.mode === 'brief') {
          return okJson(await buildAndSaveOsirisRoundBrief(config.home))
        }
        const { mode: _mode, ...fetchArgs } = args
        return okJson(await fetchAndSaveOsirisRoundResults(config.home, fetchArgs))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
