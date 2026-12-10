import { randomBytes } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import type { TraceStore } from './traces.js'

export type SkillOptimizationCategory =
  | 'verb_reduction'
  | 'step_reorder'
  | 'tool_group_prune'
  | 'memory_preinject'
  | 'cache_pattern'

export interface SkillOptimizationRecord {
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
  }

  private async load(): Promise<SkillOptimizationRecord[]> {
    const raw = await readTextFile(this.file)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<OptimizationJournalFile>
      if (!Array.isArray(parsed.optimizations)) return []
      return parsed.optimizations.filter(
        (item): item is SkillOptimizationRecord =>
          Boolean(item) && typeof item.id === 'string' && typeof item.skillSlug === 'string',
      )
    } catch {
      return []
    }
  }

  private async save(optimizations: SkillOptimizationRecord[]): Promise<void> {
    const payload: OptimizationJournalFile = {
      version: 1,
      optimizations,
    }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(filter?: { skillSlug?: string; limit?: number }): Promise<SkillOptimizationRecord[]> {
    const all = await this.load()
    const filtered = all.filter((o) => {
      if (filter?.skillSlug && o.skillSlug !== filter.skillSlug) return false
      return true
    })
    const limit = Math.min(Math.max(filter?.limit ?? 50, 1), 200)
    return filtered.slice(0, limit)
  }

  async get(id: string): Promise<SkillOptimizationRecord | null> {
    const all = await this.load()
    return all.find((o) => o.id === id) ?? null
  }

  async record(input: {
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
      return record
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
          skillSlug: t.tool.startsWith('fs_') ? 'file-operations' : t.tool.startsWith('memory_') ? 'memory-management' : 'core-agent-workflow',
          tracePattern: `High token/latency footprint in tool "${t.tool}" (${t.calls} calls, ~${Math.round(t.averageTokens)} tokens)`,
          category: t.averageTokens > 2000 ? 'verb_reduction' : 'step_reorder',
          title: `Refaktoruj instrukcje dla narzędzia "${t.tool}" w celu redukcji zbędnych tokenów`,
          observation: `Narzędzie "${t.tool}" wywołano ${t.calls} razy z średnim zużyciem ~${Math.round(t.averageTokens)} tokenów i opóźnieniem p95 ${Math.round(t.p95Ms)} ms. Analiza trejsem wskazuje na powtarzalne pełne zrzuty bez filtrowania.`,
          recommendedRefactoring: `Ogranicz zakres zwracanych danych w instrukcjach skilla i dodaj parametry paginacji lub filtrowania przed wywołaniem "${t.tool}".`,
          estimatedTokenSavingsPerRun: Math.round(t.averageTokens * 0.35),
          estimatedLatencySavingsMs: Math.round(t.p95Ms * 0.3),
          confidenceScore: t.errors > 0 ? 92 : 84,
          evidenceTraceCount: t.calls,
          suggestedDiffMarkdown: `--- a/SKILL.md\n+++ b/SKILL.md\n@@ -12,4 +12,4 @@\n-- Zwracaj pełny zrzut wyników z narzędzia ${t.tool}.\n++ Zwracaj wyłącznie zfiltrowane podsumowanie z narzędzia ${t.tool} (max 50 linii).`,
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
        title: 'Zmień kolejność kroków tak, aby unikać powtarzania tych samych odczytów',
        observation: `Wykryto ${dupCount} przypadków powielania identycznych zapytań narzędziowych w tej samej sesji bez zmiany stanu.`,
        recommendedRefactoring: 'Wprowadź kotwiczenie stanu w pamięci roboczej (`memory_set`) przed rozpoczęciem wieloetapowych analiz.',
        estimatedTokenSavingsPerRun: 850,
        estimatedLatencySavingsMs: 420,
        confidenceScore: 89,
        evidenceTraceCount: dupCount,
        suggestedDiffMarkdown: `--- a/SKILL.md\n+++ b/SKILL.md\n@@ -5,3 +5,3 @@\n- Zawsze sprawdzaj stan bezpośrednio przez narzędzia odczytu.\n+ Sprawdzaj cache w pamięci roboczej przed ponownym odpytywaniem systemów zewnętrznych.`,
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
