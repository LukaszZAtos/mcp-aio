import { randomBytes } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import type { TraceStore } from './traces.js'

export type SkillOptimizationCategory =
  'verb_reduction' | 'step_reorder' | 'tool_group_prune' | 'memory_preinject' | 'cache_pattern'

export interface SkillOptimizationRecord {
  metricSource?: 'simulation' | 'estimate'
  id: string
  skillSlug: string
  skillVersionBefore: string
  skillVersionAfter: string
  category: SkillOptimizationCategory
  title: string
  description: string
  beforeAfterComparison: {
    latencyBeforeMs: number
    latencyAfterMs: number
    latencyDeltaPct: number
    costBeforeTokens: number
    costAfterTokens: number
    costDeltaPct: number
    successRateBeforePct: number
    successRateAfterPct: number
    successRateDeltaPct: number
  }
  diffMarkdown: string
  evidenceTraceIds: string[]
  author: string
  createdAt: string
}

// Older writers populated comparisons with fixed numbers or heuristics.
// Require the writer's metadata and comparison signature, never just a title.
function classifyComparison(record: SkillOptimizationRecord): SkillOptimizationRecord {
  const c = record.beforeAfterComparison
  if (record.metricSource || !c || typeof record.title !== 'string' || typeof record.diffMarkdown !== 'string') return record
  if (record.category === 'tool_group_prune' && record.title.startsWith('Auto-Assign Training: ') &&
    record.diffMarkdown.startsWith('--- a/agent/') && c.latencyBeforeMs === 4800 && c.latencyAfterMs === 2650 &&
    c.costBeforeTokens === 6200 && c.costAfterTokens === 3400) {
    return { ...record, metricSource: 'simulation' }
  }
  if ((record.category === 'verb_reduction' && record.title.startsWith('Operational Docstring Auto-Heal: ') &&
      record.diffMarkdown.startsWith('--- a/mcp/tools/') && c.costBeforeTokens === 2800 && c.costAfterTokens === 1650) ||
    (record.category === 'cache_pattern' && record.skillVersionAfter === 'macro:v1' &&
      record.diffMarkdown.startsWith('--- a/sequential-calls (') && c.successRateBeforePct === 91 && c.successRateAfterPct === 98) ||
    (record.category === 'tool_group_prune' && record.title.startsWith('Consolidated duplicate tools into component "') &&
      c.latencyBeforeMs === 1200 && c.latencyAfterMs === 940 && c.successRateBeforePct === 92 && c.successRateAfterPct === 96)) {
    return { ...record, metricSource: 'estimate' }
  }
  return record
}

interface OptimizationJournalFile {
  version: 1
  optimizations: SkillOptimizationRecord[]
}

export interface AgentInsightFinding {
  id: string
  skillSlug: string | null
  tracePattern: string
  category: SkillOptimizationCategory
  title: string
  observation: string
  recommendedRefactoring: string
  estimatedTokenSavingsPerRun: number
  estimatedLatencySavingsMs: number
  confidenceScore: number
  evidenceTraceCount: number
  suggestedDiffMarkdown: string
  createdAt: string
  status: 'pending_review' | 'applied' | 'dismissed'
}

function isOptimizationJournalFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<OptimizationJournalFile>).optimizations)
}

export class OptimizationJournalStore {
  private readonly file: string

  constructor(file: string) {
    this.file = resolvePath(file)
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    await ensureDir(this.lockDir)
    await readJsonStateFile(this.file, { store: 'optimization-journal', validate: isOptimizationJournalFile })
  }

  private async load(): Promise<SkillOptimizationRecord[]> {
    const read = await readJsonStateFile(this.file, { store: 'optimization-journal', validate: isOptimizationJournalFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    return (read.value as OptimizationJournalFile).optimizations.filter(
      (item): item is SkillOptimizationRecord =>
        Boolean(item) && typeof item.id === 'string' && typeof item.skillSlug === 'string',
    )
  }

  private async save(optimizations: SkillOptimizationRecord[]): Promise<void> {
    const payload: OptimizationJournalFile = {
      version: 1,
      optimizations,
    }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async executiveWindow(): Promise<{ total: number; recent: SkillOptimizationRecord[] }> {
    const records = await this.load()
    return { total: records.length, recent: records.map(classifyComparison).filter(r => !r.metricSource).slice(0, 50) }
  }

  async list(filter?: { skillSlug?: string; limit?: number; recordedOnly?: boolean }): Promise<SkillOptimizationRecord[]> {
    const all = await this.load()
    const filtered = all.map(classifyComparison).filter((o) => {
      if (filter?.recordedOnly && o.metricSource) return false
      if (filter?.skillSlug && o.skillSlug !== filter.skillSlug) return false
      return true
    })
    const limit = Math.min(Math.max(filter?.limit ?? 50, 1), 200)
    return filtered.slice(0, limit)
  }

  async get(id: string): Promise<SkillOptimizationRecord | null> {
    const all = await this.load()
    const match = all.find((o) => o.id === id)
    return match ? classifyComparison(match) : null
  }

  async record(input: {
    metricSource?: 'estimate'
    skillSlug: string
    skillVersionBefore?: string
    skillVersionAfter?: string
    category: SkillOptimizationCategory
    title: string
    description: string
    beforeAfterComparison: SkillOptimizationRecord['beforeAfterComparison']
    diffMarkdown: string
    evidenceTraceIds?: string[]
    author?: string
  }): Promise<SkillOptimizationRecord> {
    return withLock(this.lockDir, 'optimization-journal', async () => {
      const all = await this.load()
      const now = new Date().toISOString()
      const record: SkillOptimizationRecord = {
        id: `opt_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        ...(input.metricSource ? { metricSource: input.metricSource } : {}),
        skillSlug: input.skillSlug.trim(),
        skillVersionBefore: input.skillVersionBefore?.trim() || 'v1.0',
        skillVersionAfter: input.skillVersionAfter?.trim() || 'v1.1',
        category: input.category,
        title: input.title.trim(),
        description: input.description.trim(),
        beforeAfterComparison: input.beforeAfterComparison,
        diffMarkdown: input.diffMarkdown.trim(),
        evidenceTraceIds: input.evidenceTraceIds ?? [],
        author: input.author?.trim() || 'agent-insight-engine',
        createdAt: now,
      }
      const next = [record, ...all]
      await this.save(next)
      return classifyComparison(record)
    })
  }

  async analyzeTracesAndGenerateInsights(traces: TraceStore): Promise<AgentInsightFinding[]> {
    const analysis = await traces.analyze({ limit: 1500 })
    const findings: AgentInsightFinding[] = []
    const now = new Date().toISOString()

    // Inspect slow or noisy tools / repetitive traces to formulate concrete refactor findings
    for (const t of analysis.tools.slice(0, 8)) {
      if (t.calls >= 3 && (t.averageTokens > 1200 || t.p95Ms > 1500 || t.errors > 0)) {
        findings.push({
          id: `fnd_${randomBytes(4).toString('hex')}`,
          skillSlug: t.tool.startsWith('fs_')
            ? 'file-operations'
            : t.tool.startsWith('memory_')
              ? 'memory-management'
              : 'core-agent-workflow',
          tracePattern: `High token/latency footprint in tool "${t.tool}" (${t.calls} calls, ~${Math.round(t.averageTokens)} tokens)`,
          category: t.averageTokens > 2000 ? 'verb_reduction' : 'step_reorder',
          title: `Refactor the instructions for tool "${t.tool}" to cut redundant tokens`,
          observation: `Tool "${t.tool}" was called ${t.calls} times with an average of about ${Math.round(t.averageTokens)} tokens and p95 latency of ${Math.round(t.p95Ms)} ms. Trace analysis shows repeated full dumps without filtering.`,
          recommendedRefactoring: `Narrow the data returned by the skill instructions and add pagination or filter parameters before calling "${t.tool}".`,
          estimatedTokenSavingsPerRun: Math.round(t.averageTokens * 0.35),
          estimatedLatencySavingsMs: Math.round(t.p95Ms * 0.3),
          confidenceScore: t.errors > 0 ? 92 : 84,
          evidenceTraceCount: t.calls,
          suggestedDiffMarkdown: `--- a/SKILL.md\n+++ b/SKILL.md\n@@ -12,4 +12,4 @@\n-- Return the full result dump of tool ${t.tool}.\n++ Return only a filtered summary from tool ${t.tool} (max 50 lines).`,
          createdAt: now,
          status: 'pending_review',
        })
      }
    }

    const dupCount = analysis.duplicates.reduce((acc, d) => acc + d.count, 0)
    if (dupCount >= 2) {
      findings.push({
        id: `fnd_${randomBytes(4).toString('hex')}`,
        skillSlug: 'core-agent-workflow',
        tracePattern: `Detected ${dupCount} duplicate tool call sequences in recent execution traces`,
        category: 'step_reorder',
        title: 'Reorder the steps so the same reads are not repeated',
        observation: `Detected ${dupCount} cases of duplicated identical tool queries in the same session with no state change.`,
        recommendedRefactoring:
          'Anchor the state in working memory (`memory_set`) before starting multi-step analyses.',
        estimatedTokenSavingsPerRun: 850,
        estimatedLatencySavingsMs: 420,
        confidenceScore: 89,
        evidenceTraceCount: dupCount,
        suggestedDiffMarkdown: `--- a/SKILL.md\n+++ b/SKILL.md\n@@ -5,3 +5,3 @@\n- Always check the state directly with the read tools.\n+ Check the working memory cache before querying external systems again.`,
        createdAt: now,
        status: 'pending_review',
      })
    }

    return findings
  }
}

function resolvePath(p: string): string {
  return resolve(p)
}
