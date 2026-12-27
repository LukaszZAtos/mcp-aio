/**
 * Reproducible model benchmark leaderboard and monthly cost/quality reporter (all-in-one-plan.md E5).
 * Pure ASCII English, zero external dependencies.
 */
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../store/schema.js'
import { ensureDir, writeFileAtomic } from './fsx.js'
import { CorruptStateFileError, readJsonStateFile } from './json-store.js'
import { withLock } from './lock.js'

export interface ModelBenchmarkRunRecord {
  runId: string
  month: string
  suiteId: string
  suiteDigestSha256: string
  modelId: string
  provider: string
  taskCount: number
  passedCount: number
  medianLatencyMs: number
  p95LatencyMs: number
  totalInputTokens: number
  totalOutputTokens: number
  totalCostUsd: number
  recordedAt: string
  recordedBy: string
  notes: string | null
}

export interface RecordModelBenchmarkInput {
  month: string
  suiteId: string
  suiteDigestSha256: string
  modelId: string
  provider: string
  taskCount: number
  passedCount: number
  medianLatencyMs: number
  p95LatencyMs: number
  totalInputTokens: number
  totalOutputTokens: number
  totalCostUsd: number
  recordedBy?: string
  notes?: string | null
}

export interface ModelBenchmarkLeaderboardEntry {
  rank: number
  modelId: string
  provider: string
  runsCount: number
  totalTasks: number
  totalPassed: number
  passRate: number
  wilsonLowerBound95: number
  totalCostUsd: number
  avgCostUsdPerTask: number
  costPerPassedTaskUsd: number | null
  medianLatencyMs: number
  p95LatencyMs: number
  totalTokens: number
  qualityPerDollar: number | null
  suiteDigests: string[]
}

export interface ModelBenchmarkLeaderboardReport {
  format: 'mcp-aio-model-benchmark-v1'
  generatedAt: string
  month: string | null
  suiteId: string | null
  totalRuns: number
  totalModels: number
  methodology: {
    wilsonConfidence: 0.95
    rankingOrder: string
  }
  entries: ModelBenchmarkLeaderboardEntry[]
}

interface ModelBenchmarkFileShape {
  schemaVersion: number
  version: 1
  runs: ModelBenchmarkRunRecord[]
}

const MAX_RUNS = 2000
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DIGEST_RE = /^[a-f0-9]{16,64}$/i
const Z_95 = 1.959963984540054

export function wilsonLowerBound95(passed: number, total: number): number {
  if (!Number.isFinite(passed) || !Number.isFinite(total) || total <= 0) return 0
  const p = Math.max(0, Math.min(1, passed / total))
  const z2 = Z_95 * Z_95
  const denom = 1 + z2 / total
  const center = p + z2 / (2 * total)
  const margin = Z_95 * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)
  return Math.max(0, Math.round(((center - margin) / denom) * 10000) / 10000)
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

export class ModelBenchmarkStore {
  readonly filePath: string
  private readonly lockDir: string

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'model-benchmarks.json')
    this.lockDir = join(homeDir, '.locks')
  }

  private emptyState(): ModelBenchmarkFileShape {
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      runs: [],
    }
  }

  private async readState(): Promise<ModelBenchmarkFileShape> {
    const read = await readJsonStateFile(this.filePath, { store: 'model-benchmarks' })
    if (!read.ok) {
      if (read.corrupt && read.error instanceof CorruptStateFileError) throw read.error
      throw read.error
    }
    if (read.missing || read.value === null) return this.emptyState()
    assertKnownSchema(read.value, this.filePath)
    const parsed = read.value as Partial<ModelBenchmarkFileShape>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return this.emptyState()
    }
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
    }
  }

  private async writeState(state: ModelBenchmarkFileShape): Promise<void> {
    await ensureDir(this.lockDir)
    const bounded: ModelBenchmarkFileShape = {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      runs: state.runs.slice(-MAX_RUNS),
    }
    await writeFileAtomic(this.filePath, JSON.stringify(bounded, null, 2) + '\n')
  }

  async recordRun(input: RecordModelBenchmarkInput): Promise<ModelBenchmarkRunRecord> {
    const month = input.month.trim()
    const suiteId = input.suiteId.trim()
    const suiteDigestSha256 = input.suiteDigestSha256.trim().toLowerCase()
    const modelId = input.modelId.trim()
    const provider = input.provider.trim()

    if (!MONTH_RE.test(month)) {
      throw new Error('month must match YYYY-MM.')
    }
    if (!suiteId) throw new Error('suiteId is required.')
    if (!DIGEST_RE.test(suiteDigestSha256)) {
      throw new Error('suiteDigestSha256 must be 16 to 64 hex characters.')
    }
    if (!modelId) throw new Error('modelId is required.')
    if (!provider) throw new Error('provider is required.')
    if (!Number.isInteger(input.taskCount) || input.taskCount < 1) {
      throw new Error('taskCount must be an integer >= 1.')
    }
    if (!Number.isInteger(input.passedCount) || input.passedCount < 0 || input.passedCount > input.taskCount) {
      throw new Error('passedCount must be an integer between 0 and taskCount.')
    }
    if (!Number.isFinite(input.medianLatencyMs) || input.medianLatencyMs < 0) {
      throw new Error('medianLatencyMs must be >= 0.')
    }
    if (!Number.isFinite(input.p95LatencyMs) || input.p95LatencyMs < 0) {
      throw new Error('p95LatencyMs must be >= 0.')
    }
    if (input.p95LatencyMs < input.medianLatencyMs) {
      throw new Error('p95LatencyMs must be >= medianLatencyMs.')
    }
    if (!Number.isFinite(input.totalInputTokens) || input.totalInputTokens < 0) {
      throw new Error('totalInputTokens must be >= 0.')
    }
    if (!Number.isFinite(input.totalOutputTokens) || input.totalOutputTokens < 0) {
      throw new Error('totalOutputTokens must be >= 0.')
    }
    if (!Number.isFinite(input.totalCostUsd) || input.totalCostUsd < 0) {
      throw new Error('totalCostUsd must be >= 0.')
    }

    const record: ModelBenchmarkRunRecord = {
      runId: `mbmk_${randomBytes(8).toString('hex')}`,
      month,
      suiteId,
      suiteDigestSha256,
      modelId,
      provider,
      taskCount: input.taskCount,
      passedCount: input.passedCount,
      medianLatencyMs: round4(input.medianLatencyMs),
      p95LatencyMs: round4(input.p95LatencyMs),
      totalInputTokens: Math.round(input.totalInputTokens),
      totalOutputTokens: Math.round(input.totalOutputTokens),
      totalCostUsd: round6(input.totalCostUsd),
      recordedAt: new Date().toISOString(),
      recordedBy: (input.recordedBy ?? 'operator').trim() || 'operator',
      notes: input.notes?.trim() || null,
    }

    return withLock(this.lockDir, 'model-benchmarks', async () => {
      const state = await this.readState()
      state.runs.push(record)
      await this.writeState(state)
      return record
    })
  }

  async buildLeaderboard(options?: {
    month?: string | null
    suiteId?: string | null
    minTasks?: number
  }): Promise<ModelBenchmarkLeaderboardReport> {
    const state = await this.readState()
    const monthFilter = options?.month?.trim() || null
    const suiteFilter = options?.suiteId?.trim() || null
    const minTasks = Math.max(1, Math.round(options?.minTasks ?? 1))

    const filtered = state.runs.filter((r) => {
      if (monthFilter && r.month !== monthFilter) return false
      if (suiteFilter && r.suiteId !== suiteFilter) return false
      return true
    })

    const groups = new Map<
      string,
      {
        modelId: string
        provider: string
        runsCount: number
        totalTasks: number
        totalPassed: number
        totalCostUsd: number
        totalTokens: number
        weightedMedianLatencySum: number
        p95s: number[]
        digests: Set<string>
      }
    >()

    for (const run of filtered) {
      const key = `${run.provider}\u0000${run.modelId}`
      let acc = groups.get(key)
      if (!acc) {
        acc = {
          modelId: run.modelId,
          provider: run.provider,
          runsCount: 0,
          totalTasks: 0,
          totalPassed: 0,
          totalCostUsd: 0,
          totalTokens: 0,
          weightedMedianLatencySum: 0,
          p95s: [],
          digests: new Set(),
        }
        groups.set(key, acc)
      }
      acc.runsCount += 1
      acc.totalTasks += run.taskCount
      acc.totalPassed += run.passedCount
      acc.totalCostUsd += run.totalCostUsd
      acc.totalTokens += run.totalInputTokens + run.totalOutputTokens
      acc.weightedMedianLatencySum += run.medianLatencyMs * run.taskCount
      acc.p95s.push(run.p95LatencyMs)
      acc.digests.add(run.suiteDigestSha256)
    }

    const entries: ModelBenchmarkLeaderboardEntry[] = []
    for (const acc of groups.values()) {
      if (acc.totalTasks < minTasks) continue
      const passRate = round4(acc.totalPassed / acc.totalTasks)
      const lb = wilsonLowerBound95(acc.totalPassed, acc.totalTasks)
      const totalCostUsd = round6(acc.totalCostUsd)
      const avgCostUsdPerTask = round6(totalCostUsd / acc.totalTasks)
      const costPerPassedTaskUsd = acc.totalPassed > 0 ? round6(totalCostUsd / acc.totalPassed) : null
      const qualityPerDollar = avgCostUsdPerTask > 0 ? round4(lb / avgCostUsdPerTask) : null

      entries.push({
        rank: 0,
        modelId: acc.modelId,
        provider: acc.provider,
        runsCount: acc.runsCount,
        totalTasks: acc.totalTasks,
        totalPassed: acc.totalPassed,
        passRate,
        wilsonLowerBound95: lb,
        totalCostUsd,
        avgCostUsdPerTask,
        costPerPassedTaskUsd,
        medianLatencyMs: round4(acc.weightedMedianLatencySum / acc.totalTasks),
        p95LatencyMs: round4(Math.max(...acc.p95s)),
        totalTokens: acc.totalTokens,
        qualityPerDollar,
        suiteDigests: [...acc.digests].sort(),
      })
    }

    entries.sort((a, b) => {
      if (b.wilsonLowerBound95 !== a.wilsonLowerBound95) return b.wilsonLowerBound95 - a.wilsonLowerBound95
      if (b.passRate !== a.passRate) return b.passRate - a.passRate
      const aCost = a.costPerPassedTaskUsd ?? Number.POSITIVE_INFINITY
      const bCost = b.costPerPassedTaskUsd ?? Number.POSITIVE_INFINITY
      if (aCost !== bCost) return aCost - bCost
      return a.modelId.localeCompare(b.modelId)
    })
    entries.forEach((entry, idx) => {
      entry.rank = idx + 1
    })

    return {
      format: 'mcp-aio-model-benchmark-v1',
      generatedAt: new Date().toISOString(),
      month: monthFilter,
      suiteId: suiteFilter,
      totalRuns: filtered.length,
      totalModels: entries.length,
      methodology: {
        wilsonConfidence: 0.95,
        rankingOrder: 'wilsonLowerBound95 desc, passRate desc, costPerPassedTaskUsd asc',
      },
      entries,
    }
  }
}

function markdownCell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim()
}

export function renderLeaderboardMarkdown(report: ModelBenchmarkLeaderboardReport): string {
  const scopeParts = [
    report.month ? `month=${markdownCell(report.month)}` : 'month=all',
    report.suiteId ? `suite=${markdownCell(report.suiteId)}` : 'suite=all',
  ]
  const lines: string[] = [
    `# Model Benchmark Leaderboard (${scopeParts.join(', ')})`,
    '',
    `Generated: ${report.generatedAt} | Runs: ${report.totalRuns} | Models: ${report.totalModels}`,
    `Methodology: Wilson 95% lower bound (${report.methodology.rankingOrder})`,
    '',
    '| Rank | Model | Provider | Passed | Pass Rate | Wilson 95% LB | Cost/Pass USD | Median ms | P95 ms | Tokens |',
    '| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]

  if (report.entries.length === 0) {
    lines.push('| - | (no runs recorded) | - | 0/0 | 0.0% | 0.0% | - | 0 | 0 | 0 |')
  } else {
    for (const e of report.entries) {
      const costCell = e.costPerPassedTaskUsd === null ? 'n/a' : e.costPerPassedTaskUsd.toFixed(4)
      lines.push(
        `| ${e.rank} | \`${markdownCell(e.modelId)}\` | ${markdownCell(e.provider)} | ${e.totalPassed}/${e.totalTasks} | ${(e.passRate * 100).toFixed(1)}% | ${(e.wilsonLowerBound95 * 100).toFixed(1)}% | $${costCell} | ${e.medianLatencyMs.toFixed(0)} | ${e.p95LatencyMs.toFixed(0)} | ${e.totalTokens} |`,
      )
    }
  }

  const allDigests = [...new Set(report.entries.flatMap((e) => e.suiteDigests))].sort()
  if (allDigests.length > 0) {
    lines.push('')
    lines.push(`Suite digests: ${allDigests.map((d) => `\`${d.slice(0, 12)}\``).join(', ')}`)
  }
  return lines.join('\n') + '\n'
}
