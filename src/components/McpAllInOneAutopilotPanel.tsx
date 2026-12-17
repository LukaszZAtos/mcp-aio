import {
  ArrowRight,
  Check,
  Copy,
  Play,
  RefreshCw,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AllInOneMcpReadinessReport,
  AutopilotMissionBrief,
  SemanticToolSearchResponse,
} from '../types'
import { McpAutopilotExecutionWorkbench } from './McpAutopilotExecutionWorkbench'

interface McpAllInOneAutopilotPanelProps {
  refreshSignal: number
  groups: Array<{ group: string; tools: string[] }>
  onOpenToolInCatalog: (toolName: string) => void
}

const PRESET_SEMANTIC_QUERIES: Array<{ label: string; query: string }> = [
  {
    label: 'Rollback transakcji plików',
    query: 'rollback file transaction snapshot workspace',
  },
  {
    label: 'Trend zużycia VRAM GPU',
    query: 'trend historycznego zużycia pamięci vram gpu',
  },
  {
    label: 'Równoległa orkiestracja DAG',
    query: 'parallel subagent DAG workflow delegation',
  },
  {
    label: 'Weryfikacja celów i dowodów',
    query: 'verify goal completion criteria seal evidence',
  },
]

const PRESET_AUTOPILOT_TASKS: Array<{ label: string; task: string; paths: string }> = [
  {
    label: 'Audyt i refaktoryzacja bramy MCP',
    task: 'Przeprowadź audyt bezpieczeństwa i ergonomii bramy MCP, zweryfikuj kontrakty narzędzi oraz zapisz potwierdzone ustalenia w pamięci i Knowledge Vault.',
    paths: 'agent-env-mcp-server/src/tools/gateway.ts, server.ts',
  },
  {
    label: 'Diagnostyka pamięci VRAM i alertów Dojo',
    task: 'Sprawdź limity ostrzegawcze VRAM/RAM, przeanalizuj historię przekroczeń w środowisku Dojo i przygotuj raport naprawczy bez modyfikacji plików produkcyjnych.',
    paths: 'src/components/DojoRealtimeHardwareMonitor.tsx',
  },
]

function formatVerdictLabel(verdict: AllInOneMcpReadinessReport['verdict']): string {
  if (verdict === 'ELITE_ALL_IN_ONE') return 'Gotowość All-in-One (Optymalna)'
  if (verdict === 'PRODUCTION_READY') return 'Gotowość Operacyjna'
  return 'Wymaga dostrojenia katalogu'
}

function formatPillarStatusLabel(status: 'optimal' | 'attention' | 'degraded'): string {
  if (status === 'optimal') return 'Optymalny'
  if (status === 'attention') return 'Uwaga'
  return 'Obniżony'
}

function formatAnnotationsSummary(ann: {
  readOnlyHint: boolean
  destructiveHint: boolean
  idempotentHint: boolean
  openWorldHint: boolean
}): string {
  const parts: string[] = []
  parts.push(ann.readOnlyHint ? 'read-only' : 'mutating')
  if (ann.destructiveHint) parts.push('destructive')
  if (ann.idempotentHint) parts.push('idempotent')
  if (ann.openWorldHint) parts.push('open-world')
  return parts.join(' · ')
}

export function McpAllInOneAutopilotPanel({
  refreshSignal,
  groups,
  onOpenToolInCatalog,
}: McpAllInOneAutopilotPanelProps) {
  const [readiness, setReadiness] = useState<AllInOneMcpReadinessReport | null>(null)
  const [readinessLoading, setReadinessLoading] = useState(true)
  const [readinessError, setReadinessError] = useState<string | null>(null)
  const [optimizeBusy, setOptimizeBusy] = useState(false)
  const [showBenchmarkCases, setShowBenchmarkCases] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)

  // Semantic tool_search v2 state
  const [searchQuery, setSearchQuery] = useState('rollback file transaction snapshot workspace')
  const [searchGroup, setSearchGroup] = useState('all')
  const [onlyReadOnly, setOnlyReadOnly] = useState(false)
  const [excludeDestructive, setExcludeDestructive] = useState(false)
  const [searchLimit, setSearchLimit] = useState(8)
  const [searchBusy, setSearchBusy] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchResponse, setSearchResponse] = useState<SemanticToolSearchResponse | null>(null)

  // Autopilot Mission Brief state
  const [briefTask, setBriefTask] = useState(PRESET_AUTOPILOT_TASKS[0]!.task)
  const [briefPathsText, setBriefPathsText] = useState(PRESET_AUTOPILOT_TASKS[0]!.paths)
  const [briefMaxTools, setBriefMaxTools] = useState(6)
  const [briefOnlyReadOnly, setBriefOnlyReadOnly] = useState(false)
  const [briefBusy, setBriefBusy] = useState(false)
  const [briefError, setBriefError] = useState<string | null>(null)
  const [briefResult, setBriefResult] = useState<AutopilotMissionBrief | null>(null)
  const [importedStepsJson, setImportedStepsJson] = useState<string | null>(null)
  const [importedStepsSeq, setImportedStepsSeq] = useState(0)
  const [importedCodeModeJs, setImportedCodeModeJs] = useState<string | null>(null)
  const [importedCodeModeSeq, setImportedCodeModeSeq] = useState(0)

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyTextSafe(text)
    if (ok) {
      setCopiedKey(key)
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev))
      }, 1800)
    }
  }

  const loadReadiness = useCallback(async () => {
    setReadinessLoading(true)
    setReadinessError(null)
    try {
      const data = await apiRequest<AllInOneMcpReadinessReport>('/api/mcp/all-in-one/readiness')
      setReadiness(data)
    } catch (err) {
      setReadinessError(
        err instanceof Error
          ? err.message
          : 'Nie udało się pobrać raportu gotowości All-in-One MCP.',
      )
    } finally {
      setReadinessLoading(false)
    }
  }, [])

  const runSemanticSearch = useCallback(
    async (overrideQuery?: string) => {
      const effectiveQuery = (overrideQuery ?? searchQuery).trim()
      if (!effectiveQuery) {
        setSearchError('Wprowadź wielowyrazowe zapytanie intencyjne (PL lub EN).')
        return
      }
      setSearchBusy(true)
      setSearchError(null)
      try {
        const res = await apiRequest<SemanticToolSearchResponse>('/api/mcp/all-in-one/search', {
          method: 'POST',
          body: {
            query: effectiveQuery,
            group: searchGroup !== 'all' ? searchGroup : undefined,
            onlyReadOnly,
            excludeDestructive,
            limit: searchLimit,
          },
        })
        setSearchResponse(res)
      } catch (err) {
        setSearchError(
          err instanceof Error
            ? err.message
            : 'Nie udało się wykonać wyszukiwania semantycznego BM25F.',
        )
      } finally {
        setSearchBusy(false)
      }
    },
    [excludeDestructive, onlyReadOnly, searchGroup, searchLimit, searchQuery],
  )

  const runBuildBrief = useCallback(async () => {
    const trimmedTask = briefTask.trim()
    if (trimmedTask.length < 3) {
      setBriefError('Opisz zadanie misji agenta (co najmniej 3 znaki).')
      return
    }
    setBriefBusy(true)
    setBriefError(null)
    try {
      const candidatePaths = briefPathsText
        .split(/[\n,]+/)
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 20)
      const res = await apiRequest<{ brief: AutopilotMissionBrief }>(
        '/api/mcp/all-in-one/autopilot-brief',
        {
          method: 'POST',
          body: {
            task: trimmedTask,
            candidatePaths,
            maxTools: briefMaxTools,
            maxContextTokens: 1800,
            onlyReadOnly: briefOnlyReadOnly,
          },
        },
      )
      setBriefResult(res.brief)
    } catch (err) {
      setBriefError(
        err instanceof Error
          ? err.message
          : 'Nie udało się wygenerować pakietu startowego Autopilota MCP.',
      )
    } finally {
      setBriefBusy(false)
    }
  }, [briefMaxTools, briefOnlyReadOnly, briefPathsText, briefTask])

  const handleAutoOptimizeCatalog = async () => {
    setOptimizeBusy(true)
    setReadinessError(null)
    setActionNotice(null)
    try {
      const updated = await apiRequest<AllInOneMcpReadinessReport>(
        '/api/mcp/all-in-one/autopilot-optimize',
        {
          method: 'POST',
          body: { autoHealTopTools: 8 },
        },
      )
      setReadiness(updated)
      setActionNotice(
        `Wzbogacono kontrakty operacyjne [WHEN] / [PARAMS] / [RECOVERY]. Aktualna liczba wzbogaconych narzędzi: ${updated.catalogStats.healedDocstringsCount}, wynik całkowity: ${updated.overallScorePct}%.`,
      )
    } catch (err) {
      setReadinessError(
        err instanceof Error
          ? err.message
          : 'Nie udało się wykonać automatycznego wzbogacenia docstringów MCP.',
      )
    } finally {
      setOptimizeBusy(false)
    }
  }

  useEffect(() => {
    void loadReadiness()
  }, [loadReadiness, refreshSignal])

  useEffect(() => {
    void runSemanticSearch('rollback file transaction snapshot workspace')
    // Trigger initial deterministic query once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="space-y-6">
      {/* Section 1: 6-Pillar All-in-One Readiness & Empirical Recall@5 Benchmark */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              01. Architektura All-in-One MCP 2.0 i Benchmark Odkrywania Narzędzi
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Empiryczna ocena ergonomii serwera dla agentów AI: wyszukiwanie semantyczne BM25F + synonimy PL/EN,
              potoki DAG w Super-Gateway, równoległy Code Mode ze scratchpadem sesyjnym oraz transakcyjny Autopilot z
              rollbackiem SHA-256.
            </p>
            {readiness && (
              <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 pt-0.5">
                Protokół {readiness.protocolVersion} · {formatVerdictLabel(readiness.verdict)} · Pomiar:{' '}
                {formatTimestamp(readiness.generatedAt)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {readiness?.wellKnownUrl && (
              <button
                type="button"
                onClick={() => void handleCopy('well-known', readiness.wellKnownUrl!)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedKey === 'well-known' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {copiedKey === 'well-known'
                    ? 'Skopiowano URL manifestu'
                    : 'Kopiuj /.well-known/mcp.json'}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={optimizeBusy || readinessLoading}
              onClick={() => void handleAutoOptimizeCatalog()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>
                {optimizeBusy ? 'Wzbogacanie kontraktów…' : 'Wzbogać docstringi (Auto-Heal)'}
              </span>
            </button>
            <button
              type="button"
              disabled={readinessLoading}
              onClick={() => void loadReadiness()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${readinessLoading ? 'animate-spin' : ''}`} />
              <span>Odśwież pomiar</span>
            </button>
          </div>
        </div>

        {actionNotice && (
          <div className="px-5 py-3 border-b border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
            {actionNotice}
          </div>
        )}

        {readinessError ? (
          <div
            role="alert"
            className="p-5 flex flex-wrap items-center justify-between gap-3 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
          >
            <span>{readinessError}</span>
            <button
              type="button"
              onClick={() => void loadReadiness()}
              className="px-3 py-1.5 rounded-md border border-red-300 dark:border-red-800 font-medium hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer whitespace-nowrap shrink-0"
            >
              Ponów próbę
            </button>
          </div>
        ) : readinessLoading && !readiness ? (
          <div className="p-5 grid grid-cols-1 md:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-20 rounded-md bg-slate-100 dark:bg-slate-800/70 animate-pulse"
              />
            ))}
          </div>
        ) : readiness ? (
          <>
            {/* Top Quantitative Metrics Strip (Tabular Numerals, Hairline Dividers, Zero Nested Cards) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800">
              <div className="p-4 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Indeks gotowości All-in-One
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {readiness.overallScorePct}%
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {readiness.catalogStats.totalRegisteredTools} narzędzi ·{' '}
                  {readiness.catalogStats.totalGroups} grup
                </div>
              </div>

              <div className="p-4 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Multi-Word Recall@5 (BM25F vs Substring)
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {readiness.discoveryBenchmark.semanticRecallAt5Pct}%
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Poprzednio: {readiness.discoveryBenchmark.legacyRecallAt5Pct}% · Skok: +
                  {readiness.discoveryBenchmark.recallLiftPctPoints} pp · MRR{' '}
                  {readiness.discoveryBenchmark.semanticMrr}
                </div>
              </div>

              <div className="p-4 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Oszczędność okna kontekstu (?profile=gateway)
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {readiness.catalogStats.gatewayTokenSavingsPct}%
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {readiness.catalogStats.gatewayProfileTools} meta-narzędzia (
                  {readiness.catalogStats.gatewaySchemaTokens} tok vs{' '}
                  {readiness.catalogStats.fullCatalogSchemaTokens} tok)
                </div>
              </div>

              <div className="p-4 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Adnotacje bezpieczeństwa i Code Mode 2.0
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {readiness.catalogStats.annotationsCoveragePct}%
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Read-only: {readiness.catalogStats.readOnlyToolsCount} · Destrukcyjne:{' '}
                  {readiness.catalogStats.destructiveToolsCount} · Scratchpad:{' '}
                  {readiness.codeModeStats.scratchpadStoredKeys} kluczy
                </div>
              </div>
            </div>

            {/* 6 Pillars Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-[#0B0F17]">
                    <th className="py-2.5 px-4">Filar architektury</th>
                    <th className="py-2.5 px-4">Stan</th>
                    <th className="py-2.5 px-4 text-right">Wynik</th>
                    <th className="py-2.5 px-4">Metryka operacyjna</th>
                    <th className="py-2.5 px-4">Dowód weryfikacyjny</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {readiness.pillars.map((pillar) => (
                    <tr
                      key={pillar.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {pillar.title}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            pillar.status === 'optimal'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : pillar.status === 'attention'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {formatPillarStatusLabel(pillar.status)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {pillar.scorePct}%
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {pillar.metricSummary}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                        {pillar.evidence}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Expandable 12-Query Benchmark Evidence Table */}
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-[#0B0F17]/60">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Rekomendacja:{' '}
                <span className="text-slate-900 dark:text-slate-200">
                  {readiness.recommendations[0] ?? 'Wszystkie filary działają w paśmie docelowym.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowBenchmarkCases((prev) => !prev)}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                {showBenchmarkCases
                  ? 'Ukryj przypadki testowe Recall@5'
                  : `Pokaż ${readiness.discoveryBenchmark.evaluatedCases} zapytań benchmarku PL/EN`}
              </button>
            </div>

            {showBenchmarkCases && (
              <div className="border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-[#0B0F17]">
                      <th className="py-2 px-4">Zapytanie intencyjne agenta (PL / EN)</th>
                      <th className="py-2 px-4 text-right">Legacy Substring</th>
                      <th className="py-2 px-4 text-right">BM25F + Synonimy</th>
                      <th className="py-2 px-4">Top-3 dopasowania BM25F</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {readiness.discoveryBenchmark.cases.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-4 font-mono text-slate-800 dark:text-slate-200">
                          {item.intentQuery}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          <span
                            className={
                              item.legacyHitAt5
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }
                          >
                            {item.legacyHitAt5 ? 'TRAFIENIE' : 'BRAK (0)'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          <span
                            className={
                              item.semanticHitAt5
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {item.semanticHitAt5 ? `#${item.semanticRank}` : 'POZA TOP-5'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          {item.semanticBm25Top5.slice(0, 3).join(' · ') || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
      </section>

      {/* Section 2 & 3 Split: Semantic tool_search v2 Explorer + 1-Call Autopilot Mission Brief */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Section 2: Semantic tool_search v2 */}
        <section className="xl:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                02. Wyszukiwarka Semantyczna tool_search v2 (BM25F + PL/EN)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Wielo-polowy ranking po nazwie, grupie, tytule, parametrach JSON Schema i dwujęzycznych klastrach
                intencji wraz z filtrowaniem po adnotacjach bezpieczeństwa MCP 2026.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                void runSemanticSearch()
              }}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor="semantic-tool-query"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Zapytanie intencyjne agenta
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="semantic-tool-query"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="np. rollback file transaction albo trend zużycia pamięci vram…"
                      className="w-full pl-8 pr-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searchBusy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{searchBusy ? 'Szukanie…' : 'Szukaj BM25F'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {PRESET_SEMANTIC_QUERIES.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setSearchQuery(preset.query)
                      void runSemanticSearch(preset.query)
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <select
                  aria-label="Filtruj po grupie narzędzi"
                  value={searchGroup}
                  onChange={(e) => setSearchGroup(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="all">Wszystkie grupy ({groups.length})</option>
                  {groups.map((g) => (
                    <option key={g.group} value={g.group}>
                      {g.group} ({g.tools.length})
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer px-2 py-1.5">
                  <input
                    type="checkbox"
                    checked={onlyReadOnly}
                    onChange={(e) => setOnlyReadOnly(e.target.checked)}
                  />
                  <span>Tylko readOnlyHint</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer px-2 py-1.5">
                  <input
                    type="checkbox"
                    checked={excludeDestructive}
                    onChange={(e) => setExcludeDestructive(e.target.checked)}
                  />
                  <span>Ukryj destrukcyjne</span>
                </label>
              </div>
            </form>
          </div>

          {searchError && (
            <div
              role="alert"
              className="px-5 py-3 border-b border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
            >
              {searchError}
            </div>
          )}

          {searchBusy && !searchResponse ? (
            <div className="p-5 space-y-2.5">
              {[1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="h-14 rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse"
                />
              ))}
            </div>
          ) : searchResponse ? (
            <>
              <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B0F17]/60 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  Dopasowania: {searchResponse.matchCount} / {searchResponse.totalCatalogCandidates}{' '}
                  · TTL cache: {searchResponse.ttlMs} ms
                </span>
                {searchResponse.expandedSynonyms.length > 0 && (
                  <span className="truncate max-w-xs" title={searchResponse.expandedSynonyms.join(', ')}>
                    Synonimy: +{searchResponse.expandedSynonyms.slice(0, 5).join(', ')}
                  </span>
                )}
              </div>

              {searchResponse.matches.length === 0 ? (
                <div className="p-6 space-y-2 text-xs text-slate-500 dark:text-slate-400">
                  <p>Brak narzędzi spełniających podane zapytanie i ograniczenia bezpieczeństwa.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchGroup('all')
                      setOnlyReadOnly(false)
                      setExcludeDestructive(false)
                      setSearchLimit(8)
                      void runSemanticSearch(searchQuery)
                    }}
                    className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Zresetuj ograniczenia filtrów
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
                  {searchResponse.matches.map((hit, idx) => (
                    <div
                      key={`${hit.name}-${idx}`}
                      className="p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-mono tabular-nums text-slate-400">
                            #{idx + 1}
                          </span>
                          <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {hit.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            score {hit.relevanceScore}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopy(`hit-${hit.name}`, hit.gatewayDispatchHint)}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {copiedKey === `hit-${hit.name}` ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>
                              {copiedKey === `hit-${hit.name}` ? 'Skopiowano' : 'Kopiuj dispatch'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenToolInCatalog(hit.name)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <span>Otwórz w Katalogu</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {hit.group} · {formatAnnotationsSummary(hit.annotations)}
                        {hit.matchedTerms.length > 0
                          ? ` · trafione terminy: ${hit.matchedTerms.slice(0, 6).join(', ')}`
                          : ''}
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        {hit.description}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </section>

        {/* Section 3: 1-Call Agent Autopilot Cold-Start Mission Brief */}
        <section className="xl:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                03. Pakiet Startowy Misji Agenta (mcp_autopilot_brief)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Zastępuje 5–7 wywołań rozpoznawczych jednym deterministycznym pakietem z budżetem tokenów: dobiera
                narzędzia, skille, workflowy, fakty z Memory/Vault, dzierżawy plików oraz gotowy szablon potoku DAG.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {PRESET_AUTOPILOT_TASKS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setBriefTask(preset.task)
                    setBriefPathsText(preset.paths)
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Szablon: {preset.label}
                </button>
              ))}
            </div>

            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="autopilot-task-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Cel zadania lub misji agenta
                </label>
                <textarea
                  id="autopilot-task-input"
                  rows={3}
                  value={briefTask}
                  onChange={(e) => setBriefTask(e.target.value)}
                  placeholder="Opisz cel zadania, które ma wykonać agent AI…"
                  className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-7">
                  <label
                    htmlFor="autopilot-paths-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Ścieżki plików do sprawdzenia dzierżawy (opcjonalnie)
                  </label>
                  <input
                    id="autopilot-paths-input"
                    type="text"
                    value={briefPathsText}
                    onChange={(e) => setBriefPathsText(e.target.value)}
                    placeholder="np. server.ts, src/App.tsx"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="autopilot-max-tools"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Limit narzędzi
                  </label>
                  <input
                    id="autopilot-max-tools"
                    type="number"
                    min={2}
                    max={12}
                    value={briefMaxTools}
                    onChange={(e) => setBriefMaxTools(Number(e.target.value) || 6)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                <div className="sm:col-span-3">
                  <button
                    type="button"
                    disabled={briefBusy}
                    onClick={() => void runBuildBrief()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{briefBusy ? 'Składanie…' : 'Zbuduj Brief'}</span>
                  </button>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={briefOnlyReadOnly}
                  onChange={(e) => setBriefOnlyReadOnly(e.target.checked)}
                />
                <span>Tryb czysto analityczny (rekomenduj wyłącznie narzędzia read-only)</span>
              </label>
            </div>
          </div>

          {briefError && (
            <div
              role="alert"
              className="px-5 py-3 border-b border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
            >
              {briefError}
            </div>
          )}

          {briefBusy && !briefResult ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-16 rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse"
                />
              ))}
            </div>
          ) : !briefResult ? (
            <div className="p-6 space-y-2 text-xs text-slate-500 dark:text-slate-400">
              <p>
                Kliknij „Zbuduj Brief”, aby wygenerować kompletny pakiet kontekstowy misji i gotowy szablon
                wywołania wsadowego Super-Gateway.
              </p>
              <button
                type="button"
                onClick={() => void runBuildBrief()}
                className="text-blue-600 dark:text-blue-400 font-medium hover:underline cursor-pointer"
              >
                Wygeneruj pierwszy pakiet startowy
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              <div className="px-5 py-3 bg-slate-50/60 dark:bg-[#0B0F17]/60 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                <span>
                  ID: {briefResult.briefId} · Budżet: ~{briefResult.estimatedBriefTokens} /{' '}
                  {briefResult.tokenBudgetLimit} tok · Zastąpione wywołania cold-start:{' '}
                  {briefResult.coldStartCallsReplaced}
                </span>
                <span>Tryb: {briefResult.executionStrategy.recommendedMode}</span>
              </div>

              <div className="p-5 space-y-2">
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  Rekomendowane narzędzia i polityki Bramki Zgód ({briefResult.recommendedTools.length})
                </div>
                <div className="space-y-1.5">
                  {briefResult.recommendedTools.map((tool) => (
                    <div
                      key={tool.tool}
                      className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800/60 last:border-b-0"
                    >
                      <div className="font-mono text-slate-800 dark:text-slate-200">
                        <button
                          type="button"
                          onClick={() => onOpenToolInCatalog(tool.tool)}
                          className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          {tool.tool}
                        </button>
                        <span className="text-slate-500 dark:text-slate-400">
                          {' '}
                          · {tool.group} · score {tool.relevanceScore}
                        </span>
                      </div>
                      <span
                        className={`font-mono text-[11px] ${
                          tool.policyAction === 'require_approval'
                            ? 'text-amber-700 dark:text-amber-400'
                            : tool.policyAction === 'deny'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {tool.policyAction} ({tool.riskLevel})
                      </span>
                    </div>
                  ))}
                </div>
                {briefResult.executionStrategy.approvalWarnings.length > 0 && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400 pt-1">
                    {briefResult.executionStrategy.approvalWarnings.join(' · ')}
                  </p>
                )}
              </div>

              {briefResult.pathLeaseChecks.length > 0 && (
                <div className="px-5 py-3.5 space-y-1.5">
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    Status dzierżawy ścieżek roboczych (File Leases)
                  </div>
                  <div className="space-y-1 font-mono text-[11px]">
                    {briefResult.pathLeaseChecks.map((check) => (
                      <div key={check.path} className="flex items-center justify-between gap-2">
                        <span className="text-slate-700 dark:text-slate-300 truncate">
                          {check.path}
                        </span>
                        <span
                          className={
                            check.allowed
                              ? 'text-emerald-700 dark:text-emerald-400 shrink-0'
                              : 'text-red-700 dark:text-red-400 shrink-0'
                          }
                        >
                          {check.allowed ? 'wolna do edycji' : (check.reason ?? 'zablokowana')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="px-5 py-3.5 space-y-1.5">
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  Uziemione fakty z Memory / Knowledge Vault / Blackboard (
                  {briefResult.groundedKnowledge.length}), dopasowane Workflowy (
                  {briefResult.matchedWorkflows.length}) i Przepisy DAG (
                  {briefResult.matchedRecipes?.length ?? 0})
                </div>
                {briefResult.matchedWorkflows.length > 0 && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                    Workflowy:{' '}
                    {briefResult.matchedWorkflows
                      .map((wf) => `${wf.name} (${wf.domainLabel})`)
                      .join(' · ')}
                  </p>
                )}
                {briefResult.matchedRecipes && briefResult.matchedRecipes.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      Dopasowane przepisy DAG gotowe w 1 wywołaniu (matchedRecipes):
                    </div>
                    {briefResult.matchedRecipes.map((rec) => (
                      <div key={rec.slug} className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                        <span className="font-semibold text-blue-600 dark:text-blue-400">{rec.slug}</span>{' '}
                        [{rec.category} · {rec.parametersCount} param. · score {rec.score}] — {rec.title}
                      </div>
                    ))}
                  </div>
                )}
                {briefResult.groundedKnowledge.length === 0 ? (
                  <p className="text-slate-500 dark:text-slate-400">
                    Brak powiązanych wpisów w pamięci dla słów kluczowych zadania.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {briefResult.groundedKnowledge.slice(0, 4).map((fact, idx) => (
                      <div key={`${fact.key}-${idx}`} className="text-[11px]">
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          [{fact.source}:{fact.status}] {fact.key}
                        </span>
                        <span className="text-slate-600 dark:text-slate-400"> — {fact.excerpt}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    Gotowy szablon potoku DAG (tool_dispatch batch) i Code Mode (mcp.parallel)
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setImportedStepsJson(
                          JSON.stringify(briefResult.executionStrategy.gatewayBatchTemplate.args.batch, null, 2),
                        )
                        setImportedStepsSeq((prev) => prev + 1)
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3 h-3" />
                      <span>Załaduj do Runnera DAG</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportedCodeModeJs(briefResult.executionStrategy.codeModeTemplate)
                        setImportedCodeModeSeq((prev) => prev + 1)
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Terminal className="w-3 h-3" />
                      <span>Załaduj do Code Mode 2.3</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(
                          'brief-batch',
                          JSON.stringify(briefResult.executionStrategy.gatewayBatchTemplate, null, 2),
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedKey === 'brief-batch' ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>
                        {copiedKey === 'brief-batch' ? 'Skopiowano JSON' : 'Kopiuj batch DAG'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy('brief-code', briefResult.executionStrategy.codeModeTemplate)
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedKey === 'brief-code' ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>
                        {copiedKey === 'brief-code' ? 'Skopiowano JS' : 'Kopiuj mcp.parallel'}
                      </span>
                    </button>
                  </div>
                </div>
                <pre className="p-3 rounded-md bg-slate-950 text-slate-100 font-mono text-[11px] overflow-x-auto max-h-48">
                  {briefResult.executionStrategy.codeModeTemplate}
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Sections 04-06: Interactive DAG Pipeline Runner, Verify & Seal, Client Configs & Scratchpad */}
      <McpAutopilotExecutionWorkbench
        refreshSignal={refreshSignal}
        gatewayUrl={readiness?.recommendedGatewayUrl ?? ''}
        wellKnownUrl={readiness?.wellKnownUrl ?? ''}
        importedStepsJson={importedStepsJson}
        importedStepsSeq={importedStepsSeq}
        importedCodeModeJs={importedCodeModeJs}
        importedCodeModeSeq={importedCodeModeSeq}
      />
    </div>
  )
}
