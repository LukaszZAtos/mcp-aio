import { createHash, randomBytes } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import type { ArtifactSpillStore } from './artifacts.js'
import type { GoalStore } from './goals.js'
import type { AgentPatternAnalyzerStore } from './pattern-analyzer.js'
import type { RoiTelemetryAndCacheStore } from './roi-engine.js'
import type { RunStore } from './runs.js'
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

export type OptimizationJournalPdfExportSection =
  | 'executive_summary'
  | 'refactorings_ledger'
  | 'macro_patterns'
  | 'insight_findings'
  | 'finops_roi'

export interface OptimizationJournalPdfExportReceipt {
  exportId: string
  reportTitle: string
  generatedAt: string
  generatedBy: string
  skillFilter: string | null
  includedSections: OptimizationJournalPdfExportSection[]
  includeDiffExcerpts: boolean
  optimizationsCompiledCount: number
  macroToolsCompiledCount: number
  insightFindingsCompiledCount: number
  pageCount: number
  byteLength: number
  fileName: string
  reportSha256: string
}

export interface OptimizationJournalPdfExportReport {
  exportId: string
  schemaVersion: 'mcp-aio.optimization-journal-pdf.v1'
  reportTitle: string
  generatedAt: string
  generatedBy: string
  skillFilter: string | null
  includedSections: OptimizationJournalPdfExportSection[]
  includeDiffExcerpts: boolean
  reportSha256: string
  summaryMetrics: {
    optimizationsCount: number
    distinctSkillsCount: number
    avgLatencyDeltaPct: number
    avgTokenCostDeltaPct: number
    avgSuccessRateLiftPct: number
    totalLatencySavedMsPerCycle: number
    totalTokensSavedPerCycle: number
    detectedPatternsCount: number
    activeMacroToolsCount: number
    insightFindingsCount: number
    estimatedMonthlySavingsUsd: number | null
    roiMultiplier: number | null
  }
  compiledPdfDocument: {
    fileName: string
    mimeType: 'application/pdf'
    pageCount: number
    byteLength: number
    base64Pdf: string
    textPreviewExcerpt: string
  }
  recentExportsHistory: OptimizationJournalPdfExportReceipt[]
}

interface OptimizationJournalFile {
  version: 1
  optimizations: SkillOptimizationRecord[]
  pdfExportHistory?: OptimizationJournalPdfExportReceipt[]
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

const DEFAULT_PDF_SECTIONS: OptimizationJournalPdfExportSection[] = [
  'executive_summary',
  'refactorings_ledger',
  'macro_patterns',
  'insight_findings',
  'finops_roi',
]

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

  private async loadFileState(): Promise<OptimizationJournalFile> {
    const raw = await readTextFile(this.file)
    if (!raw) {
      return { version: 1, optimizations: [], pdfExportHistory: [] }
    }
    try {
      const parsed = JSON.parse(raw) as Partial<OptimizationJournalFile>
      const optimizations = Array.isArray(parsed.optimizations)
        ? parsed.optimizations.filter(
            (item): item is SkillOptimizationRecord =>
              Boolean(item) && typeof item.id === 'string' && typeof item.skillSlug === 'string',
          )
        : []
      const pdfExportHistory = Array.isArray(parsed.pdfExportHistory)
        ? parsed.pdfExportHistory.filter(
            (item): item is OptimizationJournalPdfExportReceipt =>
              Boolean(item) && typeof item.exportId === 'string',
          )
        : []
      return {
        version: 1,
        optimizations,
        pdfExportHistory,
      }
    } catch {
      return { version: 1, optimizations: [], pdfExportHistory: [] }
    }
  }

  private async saveFileState(state: OptimizationJournalFile): Promise<void> {
    const payload: OptimizationJournalFile = {
      version: 1,
      optimizations: state.optimizations,
      pdfExportHistory: state.pdfExportHistory ?? [],
    }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(filter?: { skillSlug?: string; limit?: number }): Promise<SkillOptimizationRecord[]> {
    const state = await this.loadFileState()
    const needle = filter?.skillSlug?.trim().toLowerCase()
    const filtered = state.optimizations.filter((o) => {
      if (!needle) return true
      return (
        o.skillSlug.toLowerCase().includes(needle) ||
        o.title.toLowerCase().includes(needle) ||
        o.category.toLowerCase().includes(needle)
      )
    })
    const limit = Math.min(Math.max(filter?.limit ?? 50, 1), 200)
    return filtered.slice(0, limit)
  }

  async get(id: string): Promise<SkillOptimizationRecord | null> {
    const state = await this.loadFileState()
    return state.optimizations.find((o) => o.id === id) ?? null
  }

  async getPdfExportHistory(limit = 20): Promise<OptimizationJournalPdfExportReceipt[]> {
    const state = await this.loadFileState()
    return (state.pdfExportHistory ?? []).slice(0, Math.min(Math.max(limit, 1), 50))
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
      const state = await this.loadFileState()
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
      await this.saveFileState({
        version: 1,
        optimizations: [record, ...state.optimizations],
        pdfExportHistory: state.pdfExportHistory ?? [],
      })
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

  async exportOptimizationJournalPdfReport(
    deps?: {
      traces?: TraceStore
      runs?: RunStore
      patternAnalyzer?: AgentPatternAnalyzerStore
      roiEngine?: RoiTelemetryAndCacheStore
      artifacts?: ArtifactSpillStore
      goals?: GoalStore
    },
    options?: {
      reportTitle?: string
      skillSlug?: string
      includedSections?: OptimizationJournalPdfExportSection[]
      includeDiffExcerpts?: boolean
      generatedBy?: string
      limit?: number
    },
  ): Promise<OptimizationJournalPdfExportReport> {
    const requestedSections =
      options?.includedSections && options.includedSections.length > 0
        ? Array.from(new Set(options.includedSections))
        : DEFAULT_PDF_SECTIONS
    const includeDiffExcerpts = options?.includeDiffExcerpts ?? true
    const generatedBy = options?.generatedBy?.trim() || 'operator-console'
    const skillFilter = options?.skillSlug?.trim() || null
    const reportTitle =
      options?.reportTitle?.trim() ||
      (skillFilter
        ? `Raport Dziennika Optymalizacji Agentow MCP (Filtr: ${skillFilter})`
        : 'Pelny Raport Dziennika Optymalizacji Agentow MCP & Macro-Tools')

    // Gather optional cross-store context outside the journal file lock
    const [patternReport, insightFindings, roiBusinessCase] = await Promise.all([
      requestedSections.includes('macro_patterns') && deps?.patternAnalyzer && deps?.traces && deps?.runs
        ? deps.patternAnalyzer.analyze(deps.traces, deps.runs).catch(() => null)
        : Promise.resolve(null),
      requestedSections.includes('insight_findings') && deps?.traces
        ? this.analyzeTracesAndGenerateInsights(deps.traces).catch(() => [])
        : Promise.resolve([]),
      requestedSections.includes('finops_roi') &&
      deps?.roiEngine &&
      deps?.traces &&
      deps?.runs &&
      deps?.artifacts &&
      deps?.patternAnalyzer &&
      deps?.goals
        ? deps.roiEngine
            .buildBusinessCaseReport({
              traces: deps.traces,
              runs: deps.runs,
              artifacts: deps.artifacts,
              optimizationJournal: this,
              patternAnalyzer: deps.patternAnalyzer,
              goals: deps.goals,
            })
            .catch(() => null)
        : Promise.resolve(null),
    ])

    return withLock(this.lockDir, 'optimization-journal', async () => {
      const state = await this.loadFileState()
      const generatedAt = new Date().toISOString()
      const exportId = `opt_pdf_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`

      const needle = skillFilter ? skillFilter.toLowerCase() : null
      const maxRecords =
        typeof options?.limit === 'number' && Number.isFinite(options.limit)
          ? Math.max(1, Math.min(100, Math.floor(options.limit)))
          : 100
      const filteredOpt = state.optimizations
        .filter((item) => {
          if (!needle) return true
          return (
            item.skillSlug.toLowerCase().includes(needle) ||
            item.title.toLowerCase().includes(needle) ||
            item.category.toLowerCase().includes(needle)
          )
        })
        .slice(0, maxRecords)

      const optCount = filteredOpt.length
      const distinctSkillsCount = new Set(filteredOpt.map((o) => o.skillSlug)).size
      const avgLatencyDeltaPct =
        optCount > 0
          ? Number(
              (
                filteredOpt.reduce((acc, o) => acc + o.beforeAfterComparison.latencyDeltaPct, 0) /
                optCount
              ).toFixed(1),
            )
          : 0
      const avgTokenCostDeltaPct =
        optCount > 0
          ? Number(
              (
                filteredOpt.reduce((acc, o) => acc + o.beforeAfterComparison.costDeltaPct, 0) /
                optCount
              ).toFixed(1),
            )
          : 0
      const avgSuccessRateLiftPct =
        optCount > 0
          ? Number(
              (
                filteredOpt.reduce(
                  (acc, o) =>
                    acc +
                    (o.beforeAfterComparison.successRateAfterPct -
                      o.beforeAfterComparison.successRateBeforePct),
                  0,
                ) / optCount
              ).toFixed(1),
            )
          : 0
      const totalLatencySavedMsPerCycle = filteredOpt.reduce(
        (acc, o) =>
          acc +
          Math.max(
            0,
            o.beforeAfterComparison.latencyBeforeMs - o.beforeAfterComparison.latencyAfterMs,
          ),
        0,
      )
      const totalTokensSavedPerCycle = filteredOpt.reduce(
        (acc, o) =>
          acc +
          Math.max(
            0,
            o.beforeAfterComparison.costBeforeTokens - o.beforeAfterComparison.costAfterTokens,
          ),
        0,
      )

      const patterns = patternReport?.patterns ?? []
      const macros = patternReport?.macros ?? []
      const estimatedMonthlySavingsUsd =
        roiBusinessCase?.monthlyProjection?.monthlyNetValueUsd ?? null
      const roiMultiplier = roiBusinessCase?.monthlyProjection?.roiMultiplier ?? null

      const summaryMetrics: OptimizationJournalPdfExportReport['summaryMetrics'] = {
        optimizationsCount: optCount,
        distinctSkillsCount,
        avgLatencyDeltaPct,
        avgTokenCostDeltaPct,
        avgSuccessRateLiftPct,
        totalLatencySavedMsPerCycle,
        totalTokensSavedPerCycle,
        detectedPatternsCount: patterns.length,
        activeMacroToolsCount: macros.length,
        insightFindingsCount: insightFindings.length,
        estimatedMonthlySavingsUsd,
        roiMultiplier,
      }

      const canonicalSealInput = JSON.stringify({
        exportId,
        generatedAt,
        generatedBy,
        skillFilter,
        includedSections: requestedSections,
        summaryMetrics,
        optimizationIds: filteredOpt.map((o) => o.id),
        macroIds: macros.map((m) => m.id),
      })
      const reportSha256 = createHash('sha256').update(canonicalSealInput).digest('hex')

      const compiled = compileOptimizationJournalToPdfBuffer({
        exportId,
        reportTitle,
        generatedAt,
        generatedBy,
        skillFilter,
        includedSections: requestedSections,
        includeDiffExcerpts,
        reportSha256,
        summaryMetrics,
        optimizations: filteredOpt,
        patterns: patterns.map((p) => ({
          id: p.id,
          macroName: p.proposedMacro?.macroName ?? p.id,
          title: p.proposedMacro?.title ?? p.signature,
          sequence: p.sequence,
          occurrences: p.occurrences,
          latencyReductionPct: p.latencyReductionPct,
          latencyReductionMs: p.latencyReductionMs,
          tokenSavingsPerCall: p.estimatedTokenSavingsPerCall,
        })),
        macros: macros.map((m) => ({
          id: m.id,
          macroName: m.macroName,
          title: m.title,
          stepsCount: Array.isArray(m.steps) ? m.steps.length : 0,
          invocationsCount: m.invocationsCount ?? 0,
          avgLatencySavedMs: Math.max(0, (m.latencyBeforeMs ?? 0) - (m.latencyAfterMs ?? 0)),
        })),
        findings: insightFindings,
        finopsSummary: roiBusinessCase?.monthlyProjection
          ? {
              totalTokensSaved:
                roiBusinessCase.observedMetrics?.totalObservedTokensSaved ??
                roiBusinessCase.monthlyProjection.projectedMonthlyTokenSavings ??
                0,
              tokenCostSavedUsd:
                roiBusinessCase.monthlyProjection.projectedMonthlyApiSavingsUsd ?? 0,
              engineeringHoursSaved:
                roiBusinessCase.monthlyProjection.projectedMonthlyEngineeringHoursSaved ?? 0,
              netMonthlyBenefitUsd:
                roiBusinessCase.monthlyProjection.monthlyNetValueUsd ?? 0,
              roiMultiplier: roiBusinessCase.monthlyProjection.roiMultiplier ?? 0,
              paybackDays: roiBusinessCase.monthlyProjection.paybackPeriodDays ?? 0,
            }
          : null,
      })

      const safeDateSlug = generatedAt.slice(0, 19).replace(/[:T]/g, '-')
      const fileName = `mcp-optimization-journal-${safeDateSlug}.pdf`

      const receipt: OptimizationJournalPdfExportReceipt = {
        exportId,
        reportTitle,
        generatedAt,
        generatedBy,
        skillFilter,
        includedSections: requestedSections,
        includeDiffExcerpts,
        optimizationsCompiledCount: optCount,
        macroToolsCompiledCount: macros.length,
        insightFindingsCompiledCount: insightFindings.length,
        pageCount: compiled.pageCount,
        byteLength: compiled.buffer.byteLength,
        fileName,
        reportSha256,
      }

      const nextHistory = [receipt, ...(state.pdfExportHistory ?? [])].slice(0, 30)
      await this.saveFileState({
        version: 1,
        optimizations: state.optimizations,
        pdfExportHistory: nextHistory,
      })

      return {
        exportId,
        schemaVersion: 'mcp-aio.optimization-journal-pdf.v1',
        reportTitle,
        generatedAt,
        generatedBy,
        skillFilter,
        includedSections: requestedSections,
        includeDiffExcerpts,
        reportSha256,
        summaryMetrics,
        compiledPdfDocument: {
          fileName,
          mimeType: 'application/pdf',
          pageCount: compiled.pageCount,
          byteLength: compiled.buffer.byteLength,
          base64Pdf: compiled.buffer.toString('base64'),
          textPreviewExcerpt: compiled.textPreviewExcerpt,
        },
        recentExportsHistory: nextHistory,
      }
    })
  }
}

const POLISH_ASCII_MAP: Record<string, string> = {
  ą: 'a',
  ć: 'c',
  ę: 'e',
  ł: 'l',
  ń: 'n',
  ó: 'o',
  ś: 's',
  ź: 'z',
  ż: 'z',
  Ą: 'A',
  Ć: 'C',
  Ę: 'E',
  Ł: 'L',
  Ń: 'N',
  Ó: 'O',
  Ś: 'S',
  Ź: 'Z',
  Ż: 'Z',
  '→': '->',
  '←': '<-',
  '·': '|',
  '—': '-',
  '–': '-',
  '„': '"',
  '”': '"',
  '…': '...',
}

function normalizePdfAsciiText(input: string): string {
  let out = ''
  for (const ch of input) {
    if (POLISH_ASCII_MAP[ch] !== undefined) {
      out += POLISH_ASCII_MAP[ch]
    } else {
      const code = ch.charCodeAt(0)
      out += code >= 32 && code <= 126 ? ch : ' '
    }
  }
  return out
}

function escapePdfStringLiteral(input: string): string {
  const ascii = normalizePdfAsciiText(input)
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function wrapPdfLine(text: string, maxWidthChars: number): string[] {
  const cleaned = normalizePdfAsciiText(text).replace(/\r?\n/g, ' ')
  if (cleaned.length <= maxWidthChars) return [cleaned]
  const words = cleaned.split(' ')
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (!current) {
      if (word.length > maxWidthChars) {
        for (let i = 0; i < word.length; i += maxWidthChars) {
          lines.push(word.slice(i, i + maxWidthChars))
        }
      } else {
        current = word
      }
    } else if (current.length + 1 + word.length <= maxWidthChars) {
      current += ` ${word}`
    } else {
      lines.push(current)
      if (word.length > maxWidthChars) {
        for (let i = 0; i < word.length; i += maxWidthChars) {
          lines.push(word.slice(i, i + maxWidthChars))
        }
        current = ''
      } else {
        current = word
      }
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['']
}

function compileOptimizationJournalToPdfBuffer(params: {
  exportId: string
  reportTitle: string
  generatedAt: string
  generatedBy: string
  skillFilter: string | null
  includedSections: OptimizationJournalPdfExportSection[]
  includeDiffExcerpts: boolean
  reportSha256: string
  summaryMetrics: OptimizationJournalPdfExportReport['summaryMetrics']
  optimizations: SkillOptimizationRecord[]
  patterns: Array<{
    id: string
    macroName: string
    title: string
    sequence: string[]
    occurrences: number
    latencyReductionPct: number
    latencyReductionMs: number
    tokenSavingsPerCall: number
  }>
  macros: Array<{
    id: string
    macroName: string
    title: string
    stepsCount: number
    invocationsCount: number
    avgLatencySavedMs: number
  }>
  findings: AgentInsightFinding[]
  finopsSummary: {
    totalTokensSaved: number
    tokenCostSavedUsd: number
    engineeringHoursSaved: number
    netMonthlyBenefitUsd: number
    roiMultiplier: number
    paybackDays: number
  } | null
}): { buffer: Buffer; pageCount: number; textPreviewExcerpt: string } {
  const structuredLines: Array<{ text: string; bold?: boolean; size?: number }> = []
  const previewLines: string[] = []

  const addLine = (text: string, bold = false, size = 9) => {
    const wrapped = wrapPdfLine(text, bold ? 86 : 94)
    for (const w of wrapped) {
      structuredLines.push({ text: w, bold, size })
    }
    if (previewLines.length < 36 && text.trim()) {
      previewLines.push(text.trim())
    }
  }

  addLine('================================================================================', true, 10)
  addLine('RAPORT AUDYTOWY DZIENNIKA OPTYMALIZACJI AGENTOW MCP (PDF 1.4)', true, 12)
  addLine('================================================================================', true, 10)
  addLine(`Tytul raportu:      ${params.reportTitle}`, true, 10)
  addLine(`Identyfikator:      ${params.exportId}`)
  addLine(`Data kompilacji:    ${params.generatedAt} (Operator: ${params.generatedBy})`)
  addLine(`Filtr skilla:       ${params.skillFilter ?? 'WSZYSTKIE SKILLE I SEKWENCJE'}`)
  addLine(`Sekcje raportu:     ${params.includedSections.join(', ')}`)
  addLine(`Pieczec SHA-256:    ${params.reportSha256}`)
  addLine('--------------------------------------------------------------------------------')

  if (params.includedSections.includes('executive_summary')) {
    const m = params.summaryMetrics
    addLine('1. PODSUMOWANIE WYKONAWCZE OPTYMALIZACJI AGENTOW (EXECUTIVE SUMMARY)', true, 11)
    addLine(
      `Zarejestrowane refaktoryzacje Przed/Po: ${m.optimizationsCount} | Unikalne skille: ${m.distinctSkillsCount}`,
      true,
      9,
    )
    addLine(
      `Srednia delta latencji: ${m.avgLatencyDeltaPct}% | Srednia delta kosztu tokenow: ${m.avgTokenCostDeltaPct}% | Wzrost skutecznosci: ${m.avgSuccessRateLiftPct >= 0 ? '+' : ''}${m.avgSuccessRateLiftPct} pp`,
    )
    addLine(
      `Laczna redukcja czasu na cykl: -${m.totalLatencySavedMsPerCycle} ms | Laczna oszczednosc tokenow na cykl: -${m.totalTokensSavedPerCycle} tok`,
    )
    addLine(
      `Wykryte wzorce sekwencji: ${m.detectedPatternsCount} | Aktywne Macro-Toole MCP: ${m.activeMacroToolsCount} | Rekomendacje Insight Engine: ${m.insightFindingsCount}`,
    )
    addLine('--------------------------------------------------------------------------------')
  }

  if (params.includedSections.includes('refactorings_ledger')) {
    addLine('2. DZIENNIK REFAKTORYZACJI SKILLI PRZED / PO (SKILL OPTIMIZATION LEDGER)', true, 11)
    if (params.optimizations.length === 0) {
      addLine('Brak zarejestrowanych wpisow refaktoryzacji Przed/Po dla podanego kryterium filtra.')
    } else {
      params.optimizations.forEach((opt, idx) => {
        const cmp = opt.beforeAfterComparison
        addLine(
          `[#${idx + 1}] ${opt.skillSlug} (${opt.skillVersionBefore} -> ${opt.skillVersionAfter}) | Kategoria: ${opt.category} | ID: ${opt.id}`,
          true,
          9,
        )
        addLine(`   Tytul: ${opt.title}`)
        addLine(`   Autor: ${opt.author} | Utworzono: ${opt.createdAt}`)
        addLine(
          `   Latencja: ${cmp.latencyBeforeMs} ms -> ${cmp.latencyAfterMs} ms (${cmp.latencyDeltaPct > 0 ? '+' : ''}${cmp.latencyDeltaPct}%) | Tokeny: ${cmp.costBeforeTokens} -> ${cmp.costAfterTokens} (${cmp.costDeltaPct > 0 ? '+' : ''}${cmp.costDeltaPct}%)`,
        )
        addLine(
          `   Success Rate: ${cmp.successRateBeforePct}% -> ${cmp.successRateAfterPct}% (Delta: ${cmp.successRateDeltaPct > 0 ? '+' : ''}${cmp.successRateDeltaPct}%) | Dowody Trace IDs: ${opt.evidenceTraceIds.length > 0 ? opt.evidenceTraceIds.join(', ') : 'brak'}`,
        )
        addLine(`   Uzasadnienie: ${opt.description}`)
        if (params.includeDiffExcerpts && opt.diffMarkdown) {
          const diffLines = opt.diffMarkdown.split(/\r?\n/).slice(0, 6)
          for (const dl of diffLines) {
            addLine(`      DIFF: ${dl}`, false, 8)
          }
        }
        addLine('')
      })
    }
    addLine('--------------------------------------------------------------------------------')
  }

  if (params.includedSections.includes('macro_patterns')) {
    addLine('3. WZORCE SEKWENCJI NARZEDZI I AKTYWNE MACRO-TOOLE MCP', true, 11)
    if (params.patterns.length === 0 && params.macros.length === 0) {
      addLine('Brak wykrytych wzorcow sekwencji lub aktywnych Macro-Tooli w bieżącym oknie.')
    } else {
      for (const pat of params.patterns.slice(0, 12)) {
        addLine(
          `* Wzorzec ${pat.macroName} (${pat.occurrences} wystapien): ${pat.sequence.join(' -> ')}`,
          true,
          9,
        )
        addLine(
          `  Redukcja latencji: -${pat.latencyReductionPct}% (-${pat.latencyReductionMs} ms) | Zysk tokenow: -${pat.tokenSavingsPerCall} tok/wywolanie`,
        )
      }
      if (params.macros.length > 0) {
        addLine('Zarejestrowane aktywne Macro-Toole 1-Turn:', true, 9)
        for (const mac of params.macros.slice(0, 12)) {
          addLine(
            `  - ${mac.macroName}: ${mac.title} (${mac.stepsCount} krokow, ${mac.invocationsCount} uruchomien, sredni zysk: ~${mac.avgLatencySavedMs} ms)`,
          )
        }
      }
    }
    addLine('--------------------------------------------------------------------------------')
  }

  if (params.includedSections.includes('insight_findings')) {
    addLine('4. ZALECENIA AGENT INSIGHT ENGINE (TRACE DIAGNOSTICS)', true, 11)
    if (params.findings.length === 0) {
      addLine('Brak otwartych zalecen diagnostycznych Agent Insight Engine.')
    } else {
      for (const fnd of params.findings.slice(0, 12)) {
        addLine(
          `* [${fnd.category.toUpperCase()}] ${fnd.title} (Skill: ${fnd.skillSlug ?? 'global'}, Pewnosc: ${fnd.confidenceScore}%)`,
          true,
          9,
        )
        addLine(`  Obserwacja: ${fnd.observation}`)
        addLine(
          `  Rekomendacja: ${fnd.recommendedRefactoring} (Szac. zysk: -${fnd.estimatedTokenSavingsPerRun} tok, -${fnd.estimatedLatencySavingsMs} ms)`,
        )
      }
    }
    addLine('--------------------------------------------------------------------------------')
  }

  if (params.includedSections.includes('finops_roi')) {
    addLine('5. UZASADNIENIE BIZNESOWE FINOPS ROI & CACHE TELEMETRY', true, 11)
    if (!params.finopsSummary) {
      addLine('Dane kalkulatora FinOps ROI nie zostaly dolaczone do tego przebiegu.')
    } else {
      const f = params.finopsSummary
      addLine(
        `Zaoszczedzone tokeny ogolem: ${f.totalTokensSaved} | Oszczednosc kosztow API: $${f.tokenCostSavedUsd.toFixed(2)} USD`,
        true,
        9,
      )
      addLine(
        `Zaoszczedzone godziny inzynierskie: ${f.engineeringHoursSaved.toFixed(1)} h | Korzysc netto / mies.: $${f.netMonthlyBenefitUsd.toFixed(2)} USD`,
      )
      addLine(
        `Mnoznik ROI: ${f.roiMultiplier.toFixed(2)}x | Szacowany okres zwrotu (Payback): ${f.paybackDays} dni`,
      )
    }
    addLine('--------------------------------------------------------------------------------')
  }

  const LINES_PER_PAGE = 44
  const pages: Array<Array<{ text: string; bold?: boolean; size?: number }>> = []
  for (let i = 0; i < structuredLines.length; i += LINES_PER_PAGE) {
    pages.push(structuredLines.slice(i, i + LINES_PER_PAGE))
  }
  if (pages.length === 0) {
    pages.push([{ text: 'Optimization Journal Audit Report', bold: true, size: 12 }])
  }

  const objects: Array<{ id: number; body: string }> = []
  const pageObjIds: number[] = []
  for (let p = 0; p < pages.length; p++) {
    pageObjIds.push(5 + p * 2)
  }

  objects.push({ id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' })
  objects.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  })
  objects.push({ id: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' })
  objects.push({ id: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>' })

  for (let p = 0; p < pages.length; p++) {
    const pageObjId = 5 + p * 2
    const contentObjId = 6 + p * 2
    const pageLines = pages[p]!

    const streamOps: string[] = ['BT']
    let currentY = 795
    for (const lineItem of pageLines) {
      const fontRef = lineItem.bold ? '/F2' : '/F1'
      const fontSize = lineItem.size ?? 9
      const escaped = escapePdfStringLiteral(lineItem.text)
      streamOps.push(`${fontRef} ${fontSize} Tf`)
      streamOps.push(`1 0 0 1 42 ${currentY} Tm`)
      streamOps.push(`(${escaped}) Tj`)
      currentY -= fontSize + 6
    }
    streamOps.push('/F1 8 Tf')
    streamOps.push('1 0 0 1 42 28 Tm')
    streamOps.push(
      `(${escapePdfStringLiteral(`Strona ${p + 1} z ${pages.length} | MCP-AIO Optimization Journal PDF | SHA-256: ${params.reportSha256.slice(0, 24)}...`)}) Tj`,
    )
    streamOps.push('ET')

    const streamContent = streamOps.join('\n')
    const streamByteLength = Buffer.byteLength(streamContent, 'utf8')

    objects.push({
      id: pageObjId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`,
    })
    objects.push({
      id: contentObjId,
      body: `<< /Length ${streamByteLength} >>\nstream\n${streamContent}\nendstream`,
    })
  }

  let pdfText = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
  const offsets: number[] = [0]

  for (const obj of objects) {
    offsets[obj.id] = Buffer.byteLength(pdfText, 'utf8')
    pdfText += `${obj.id} 0 obj\n${obj.body}\nendobj\n`
  }

  const xrefOffset = Buffer.byteLength(pdfText, 'utf8')
  const totalObjCount = objects.length + 1
  pdfText += `xref\n0 ${totalObjCount}\n`
  pdfText += '0000000000 65535 f \n'
  for (let i = 1; i < totalObjCount; i++) {
    const off = String(offsets[i] ?? 0).padStart(10, '0')
    pdfText += `${off} 00000 n \n`
  }

  pdfText += `trailer\n<< /Size ${totalObjCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  return {
    buffer: Buffer.from(pdfText, 'utf8'),
    pageCount: pages.length,
    textPreviewExcerpt: previewLines.join('\n'),
  }
}

function resolvePath(p: string): string {
  return resolve(p)
}

