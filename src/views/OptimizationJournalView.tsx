import {
  ArrowDownRight,
  ArrowUpRight,
  FileCode2,
  FileDown,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { OptimizationJournalPdfExportModal } from '../components/OptimizationJournalPdfExportModal'
import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  AgentInsightFinding,
  DetectedToolSequencePattern,
  MacroToolExecutionOutcome,
  MacroToolRecord,
  NavSection,
  PatternAnalyzerReport,
  RoiBusinessCaseReport,
  SkillOptimizationRecord,
} from '../types'

interface OptimizationJournalViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

export function OptimizationJournalView({ refreshSignal, onNavigate }: OptimizationJournalViewProps) {
  const [subTab, setSubTab] = useState<'journal' | 'patterns' | 'insights' | 'roi'>('patterns')
  const [optimizations, setOptimizations] = useState<SkillOptimizationRecord[]>([])
  const [findings, setFindings] = useState<AgentInsightFinding[]>([])
  const [patternReport, setPatternReport] = useState<PatternAnalyzerReport | null>(null)
  const [roiReport, setRoiReport] = useState<RoiBusinessCaseReport | null>(null)
  const [roiSeatsDraft, setRoiSeatsDraft] = useState(5)
  const [roiHourlyRateDraft, setRoiHourlyRateDraft] = useState(95)
  const [roiLicenseDraft, setRoiLicenseDraft] = useState(199)
  const [savingRoiConfig, setSavingRoiConfig] = useState(false)
  const [seedingCache, setSeedingCache] = useState(false)
  const [copiedMemo, setCopiedMemo] = useState(false)
  const [selectedOptId, setSelectedOptId] = useState<string | null>(null)
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null)
  const [selectedPatternId, setSelectedPatternId] = useState<string | null>(null)
  const [selectedMacroId, setSelectedMacroId] = useState<string | null>(null)
  const [macroArgsDraft, setMacroArgsDraft] = useState<Record<string, string>>({})
  const [lastMacroOutcome, setLastMacroOutcome] = useState<MacroToolExecutionOutcome | null>(null)
  const [skillFilter, setSkillFilter] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const [scanningPatterns, setScanningPatterns] = useState(false)
  const [promotingPatternId, setPromotingPatternId] = useState<string | null>(null)
  const [executingMacroId, setExecutingMacroId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [pdfModalOpen, setPdfModalOpen] = useState(false)

  const loadData = useCallback(async () => {
    try {
      const [optRes, patRes, roiRes] = await Promise.all([
        apiRequest<{ optimizations: SkillOptimizationRecord[] }>('/api/optimization-journal'),
        apiRequest<PatternAnalyzerReport>('/api/pattern-analyzer'),
        apiRequest<RoiBusinessCaseReport>('/api/roi/business-case'),
      ])
      setOptimizations(optRes.optimizations)
      if (optRes.optimizations.length > 0 && !selectedOptId) {
        setSelectedOptId(optRes.optimizations[0]!.id)
      }
      setPatternReport(patRes)
      if (patRes.patterns.length > 0 && !selectedPatternId) {
        setSelectedPatternId(patRes.patterns[0]!.id)
      }
      if (patRes.macros.length > 0 && !selectedMacroId) {
        setSelectedMacroId(patRes.macros[0]!.id)
      }
      setRoiReport(roiRes)
      setRoiSeatsDraft(roiRes.config.teamSizeSeats)
      setRoiHourlyRateDraft(roiRes.config.engineerHourlyRateUsd)
      setRoiLicenseDraft(roiRes.config.monthlyLicenseCostUsd)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać dziennika optymalizacji i wzorców.')
    } finally {
      setLoading(false)
    }
  }, [selectedMacroId, selectedOptId, selectedPatternId])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  async function handleAnalyzeTraces() {
    setAnalyzing(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        analyzedAt: string
        totalFindings: number
        findings: AgentInsightFinding[]
      }>('/api/optimization-journal/analyze', {
        method: 'POST',
      })
      setFindings(res.findings)
      if (res.findings.length > 0) {
        setSelectedFindingId(res.findings[0]!.id)
      }
      setSubTab('insights')
      setFeedback(`Agent Insight Engine przeanalizował ślady i wykrył ${res.findings.length} zaleceń optymalizacyjnych.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd analizy śladów przez Insight Engine.')
    } finally {
      setAnalyzing(false)
    }
  }

  async function handleScanPatterns() {
    setScanningPatterns(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<PatternAnalyzerReport>('/api/pattern-analyzer')
      setPatternReport(res)
      if (res.patterns.length > 0) {
        setSelectedPatternId(res.patterns[0]!.id)
      }
      setSubTab('patterns')
      setFeedback(
        `Agent Pattern Analyzer przeskanował logi Dojo i wykrył ${res.patternsDetected} powtarzających się sekwencji narzędziowych (potencjał redukcji opóźnienia: -${res.totalEstimatedLatencySavingsMs} ms).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd skanowania sekwencji narzędziowych.')
    } finally {
      setScanningPatterns(false)
    }
  }

  async function handlePromoteMacro(pattern: DetectedToolSequencePattern) {
    setPromotingPatternId(pattern.id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ macro: MacroToolRecord }>('/api/pattern-analyzer/macros', {
        method: 'POST',
        body: JSON.stringify({
          patternId: pattern.id,
          macroName: pattern.proposedMacro.macroName,
          title: pattern.proposedMacro.title,
          description: pattern.proposedMacro.description,
          sequence: pattern.sequence,
          steps: pattern.proposedMacro.steps,
          parameters: pattern.proposedMacro.parameters,
          latencyBeforeMs: pattern.avgSequentialLatencyMs,
          latencyAfterMs: pattern.estimatedMacroLatencyMs,
          tokenSavingsPerCall: pattern.estimatedTokenSavingsPerCall,
        }),
      })
      setSelectedMacroId(res.macro.id)
      const initialArgs: Record<string, string> = {}
      for (const p of res.macro.parameters) {
        if (p.defaultValue !== undefined) {
          initialArgs[p.name] = String(p.defaultValue)
        }
      }
      setMacroArgsDraft(initialArgs)
      setFeedback(
        `Zarejestrowano Macro-Tool "${res.macro.macroName}" (redukcja opóźnienia -${res.macro.latencyReductionPct}%) oraz zapisano wpis przed/po w Dzienniku Optymalizacji.`,
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zarejestrować Macro-Toola.')
    } finally {
      setPromotingPatternId(null)
    }
  }

  async function handleExecuteMacro(macro: MacroToolRecord) {
    setExecutingMacroId(macro.id)
    setError(null)
    setFeedback(null)
    try {
      const parsedArgs: Record<string, unknown> = {}
      for (const param of macro.parameters) {
        const raw = macroArgsDraft[param.name]
        const fallback = param.defaultValue
        if (raw !== undefined && raw.trim() !== '') {
          parsedArgs[param.name] =
            param.type === 'number'
              ? Number(raw)
              : param.type === 'boolean'
                ? raw.trim().toLowerCase() === 'true'
                : raw
        } else if (fallback !== undefined) {
          parsedArgs[param.name] = fallback
        }
      }
      const res = await apiRequest<{ outcome: MacroToolExecutionOutcome }>(
        `/api/pattern-analyzer/macros/${encodeURIComponent(macro.id)}/execute`,
        {
          method: 'POST',
          body: JSON.stringify({ args: parsedArgs }),
        },
      )
      setLastMacroOutcome(res.outcome)
      setFeedback(
        `Wykonano Macro-Tool "${macro.macroName}" w ${res.outcome.totalDurationMs} ms (zaoszczędzono ~${res.outcome.latencySavedMs} ms względem sekwencji wieloturowej).`,
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wykonania Macro-Toola.')
    } finally {
      setExecutingMacroId(null)
    }
  }

  async function handleDeleteMacro(macro: MacroToolRecord) {
    setError(null)
    try {
      await apiRequest(`/api/pattern-analyzer/macros/${encodeURIComponent(macro.id)}`, {
        method: 'DELETE',
      })
      if (selectedMacroId === macro.id) {
        setSelectedMacroId(null)
      }
      setFeedback(`Usunięto Macro-Tool "${macro.macroName}".`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć Macro-Toola.')
    }
  }

  async function handleSaveRoiConfig() {
    setSavingRoiConfig(true)
    setError(null)
    setFeedback(null)
    try {
      const updated = await apiRequest<RoiBusinessCaseReport>('/api/roi/config', {
        method: 'PATCH',
        body: JSON.stringify({
          teamSizeSeats: roiSeatsDraft,
          engineerHourlyRateUsd: roiHourlyRateDraft,
          monthlyLicenseCostUsd: roiLicenseDraft,
        }),
      })
      setRoiReport(updated)
      setFeedback(
        `Przeliczono Business Case ROI dla zespołu ${updated.config.teamSizeSeats} os. — zwrot z inwestycji: ${updated.monthlyProjection.roiMultiplier}x (okres zwrotu: ${updated.monthlyProjection.paybackPeriodDays} dni).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zaktualizować parametrów kalkulatora ROI.')
    } finally {
      setSavingRoiConfig(false)
    }
  }

  async function handleSimulateCrossAgentCacheHit() {
    setSeedingCache(true)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/roi/cache/store', {
        method: 'POST',
        body: JSON.stringify({
          toolName: 'fs_grep',
          args: { pattern: 'buildMcpServerInstance', path: 'agent-env-mcp-server/src' },
          output: 'agent-env-mcp-server/src/runtime.ts:518: export function buildMcpServerInstance(...)',
          producerAgent: 'agent-alpha-architect',
          estimatedLatencyMs: 420,
          tags: ['files', 'architecture'],
        }),
      })
      const lookup = await apiRequest<{
        hit: boolean
        matchType: string
        similarity: number
      }>('/api/roi/cache/lookup', {
        method: 'POST',
        body: JSON.stringify({
          toolName: 'fs_grep',
          args: { pattern: 'buildMcpServerInstance', path: 'agent-env-mcp-server/src' },
          consumerAgent: 'agent-beta-reviewer',
        }),
      })
      await loadData()
      setFeedback(
        `Cross-Agent Semantic Tool Cache: Agent Beta pobrał gotowy wynik od Agenta Alpha (${lookup.matchType}, podobieństwo ${Math.round(lookup.similarity * 100)}%, 0 tokenów LLM, 0 ms opóźnienia).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przetestować Cross-Agent Cache.')
    } finally {
      setSeedingCache(false)
    }
  }

  function handleCopyJustificationMemo() {
    if (!roiReport?.justificationMarkdown) return
    void navigator.clipboard?.writeText(roiReport.justificationMarkdown)
    setCopiedMemo(true)
    setTimeout(() => setCopiedMemo(false), 2500)
  }

  const filteredOptimizations = useMemo(() => {
    const q = skillFilter.trim().toLowerCase()
    return optimizations.filter((o) => {
      if (!q) return true
      return o.skillSlug.toLowerCase().includes(q) || o.title.toLowerCase().includes(q) || o.category.toLowerCase().includes(q)
    })
  }, [optimizations, skillFilter])

  const selectedOpt = optimizations.find((o) => o.id === selectedOptId) ?? optimizations[0] ?? null
  const selectedFinding = findings.find((f) => f.id === selectedFindingId) ?? findings[0] ?? null
  const patterns = patternReport?.patterns ?? []
  const macros = patternReport?.macros ?? []
  const selectedPattern = patterns.find((p) => p.id === selectedPatternId) ?? patterns[0] ?? null
  const selectedMacro = macros.find((m) => m.id === selectedMacroId) ?? macros[0] ?? null

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                Dziennik Optymalizacji, Agent Pattern Analyzer &amp; Insight Engine
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Wykrywanie nieefektywnych sekwencji wywołań narzędzi w Dojo, automatyczna generacja Macro-Tooli MCP oraz analiza przed/po opóźnień i kosztów tokenowych.
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setPdfModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Eksportuj Dziennik PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void handleScanPatterns()}
            disabled={scanningPatterns}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{scanningPatterns ? 'Skanowanie sekwencji...' : 'Skanuj Sekwencje Macro-Tools'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleAnalyzeTraces()}
            disabled={analyzing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{analyzing ? 'Analiza...' : 'Agent Insight Engine'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
            title="Odśwież dane"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-md text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-emerald-600 hover:text-emerald-800 font-bold cursor-pointer">×</button>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-md text-xs text-red-800 dark:text-red-200 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-600 hover:text-red-800 font-bold cursor-pointer">×</button>
        </div>
      )}

      {/* Sub-tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setSubTab('patterns')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            subTab === 'patterns'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Agent Pattern Analyzer &amp; Macro-Tools ({patterns.length} wzorców · {macros.length} aktywnych)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('journal')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            subTab === 'journal'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Dziennik Refaktoryzacji Przed/Po ({optimizations.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('insights')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            subTab === 'insights'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Agent Insight Engine ({findings.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('roi')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            subTab === 'roi'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          FinOps ROI &amp; Cross-Agent Cache ({roiReport?.monthlyProjection.roiMultiplier ?? 0}x ROI · Uzasadnienie Zakupu)
        </button>
      </div>

      {subTab === 'patterns' && (
        <div className="space-y-6">
          {/* Telemetry summary strip */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="pt-2 sm:pt-0 sm:px-3 first:pl-0">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Przeskanowane ślady Dojo</span>
              <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {patternReport?.totalTracesScanned ?? 0}
              </span>
              <span className="text-[11px] text-slate-500 block">
                {patternReport?.totalSessionsScanned ?? 0} sesji wykonawczych
              </span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Wykryte nieefektywne sekwencje</span>
              <span className="text-lg font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                {patterns.length}
              </span>
              <span className="text-[11px] text-slate-500 block">Powtarzalne łańcuchy 2–3 narzędzi</span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Aktywne Macro-Toole MCP</span>
              <span className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {macros.length}
              </span>
              <span className="text-[11px] text-slate-500 block">Gotowe do wywołania w 1 turze</span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Łączny potencjał redukcji latencji</span>
              <span className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                -{patternReport?.totalEstimatedLatencySavingsMs ?? 0} ms
              </span>
              <span className="text-[11px] text-slate-500 block">Eliminacja pośrednich tur LLM</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Recurring Inefficient Tool Sequences Table */}
            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Wykryte Nieefektywne Sekwencje Wywołań w Dojo
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Kliknij wiersz, aby przejrzeć proponowany Macro-Tool i skonsolidować łańcuch wywołań.
                  </p>
                </div>
                <span className="font-mono tabular-nums text-xs text-slate-500">
                  {patterns.length} wzorców
                </span>
              </div>

              <div className="overflow-x-auto flex-1">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3">Sekwencja Narzędzi / Proponowane Makro</th>
                      <th className="px-4 py-3 text-right">Wystąpienia</th>
                      <th className="px-4 py-3 text-right">Sekwencyjnie vs Makro</th>
                      <th className="px-4 py-3 text-right">Zysk Latencji</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {patterns.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                          Brak wykrytych sekwencji. Kliknij „Skanuj Sekwencje Macro-Tools”.
                        </td>
                      </tr>
                    ) : (
                      patterns.map((pat) => {
                        const isSelected = pat.id === selectedPattern?.id
                        return (
                          <tr
                            key={pat.id}
                            onClick={() => setSelectedPatternId(pat.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="px-4 py-3">
                              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                {pat.sequence.join(' → ')}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                <span className="font-mono text-indigo-600 dark:text-indigo-400">
                                  {pat.proposedMacro.macroName}
                                </span>
                                <span aria-hidden="true"> · </span>
                                <span>
                                  {pat.alreadyPromotedMacroId ? 'Zarejestrowane w MCP' : 'Propozycja konsolidacji'}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {pat.occurrences}×
                              <span className="block text-[10px] text-slate-400">
                                {pat.affectedSessionIds.length} sesji
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <span className="text-slate-400 line-through mr-1.5">
                                {pat.avgSequentialLatencyMs}ms
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {pat.estimatedMacroLatencyMs}ms
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                -{pat.latencyReductionPct}% (-{pat.latencyReductionMs}ms)
                              </span>
                              <span className="block text-[10px] text-slate-400">
                                -{pat.estimatedTokenSavingsPerCall} tok/wywołanie
                              </span>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right: Proposed Macro-Tool Inspector & 1-Click Promotion */}
            <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col space-y-4">
              {selectedPattern ? (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                    <div>
                      <div className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                        <span>{selectedPattern.proposedMacro.macroName}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{selectedPattern.sequence.length} kroki w 1 wywołaniu</span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                        {selectedPattern.proposedMacro.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePromoteMacro(selectedPattern)}
                      disabled={promotingPatternId === selectedPattern.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {promotingPatternId === selectedPattern.id
                          ? 'Rejestrowanie...'
                          : selectedPattern.alreadyPromotedMacroId
                            ? 'Aktualizuj Macro-Tool'
                            : 'Zarejestruj Macro-Tool'}
                      </span>
                    </button>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2">
                    <p>{selectedPattern.proposedMacro.description}</p>
                    <div className="p-3 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-md">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 block mb-0.5">
                        Diagnoza wąskiego gardła latencji:
                      </span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {selectedPattern.inefficiencyReason}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 text-xs font-mono tabular-nums">
                    <div className="p-2.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-md">
                      <span className="text-[11px] font-sans text-slate-500 block">Przed (Sekwencja)</span>
                      <span className="text-sm font-bold text-slate-700 dark:text-slate-300">
                        {selectedPattern.avgSequentialLatencyMs} ms
                      </span>
                    </div>
                    <div className="p-2.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-md">
                      <span className="text-[11px] font-sans text-slate-500 block">Po (Macro-Tool)</span>
                      <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                        {selectedPattern.estimatedMacroLatencyMs} ms
                      </span>
                    </div>
                    <div className="p-2.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-md">
                      <span className="text-[11px] font-sans text-slate-500 block">Zysk tokenów</span>
                      <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                        -{selectedPattern.estimatedTokenSavingsPerCall} tok
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
                      Skonsolidowany potok wykonawczy Macro-Toola:
                    </span>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                      {selectedPattern.proposedMacro.steps.map((step) => (
                        <div key={step.stepIndex} className="p-2.5 bg-slate-50/50 dark:bg-slate-900/40 text-xs flex items-start justify-between gap-2">
                          <div>
                            <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                              {step.stepIndex}. {step.toolName}
                            </span>
                            <p className="text-[11px] text-slate-500 mt-0.5">{step.description}</p>
                          </div>
                          <code className="font-mono text-[10px] text-slate-500 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded shrink-0">
                            {JSON.stringify(step.argsTemplate)}
                          </code>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="py-12 text-center text-slate-500 text-xs">
                  Wybierz wzorzec sekwencji z tabeli, aby zobaczyć specyfikację Macro-Toola.
                </div>
              )}
            </div>
          </div>

          {/* Active Registered Macro-Tools & Single-Turn Execution Tester */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Zarejestrowane Macro-Toole MCP i Konsola Wykonawcza 1-Turn
                </h3>
                <p className="text-xs text-slate-500">
                  Każdy aktywny Macro-Tool jest automatycznie montowany w serwerze MCP jako natywne narzędzie <code className="font-mono">macro_*</code> oraz powiązany z przepływem w WorkflowStore.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('mcp-catalog')}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                Otwórz Katalog Narzędzi MCP →
              </button>
            </div>

            {macros.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Brak aktywnych Macro-Tooli. Kliknij „Zarejestruj Macro-Tool” przy wybranej sekwencji powyżej, aby utworzyć pierwsze makro.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2.5">Macro-Tool</th>
                        <th className="px-3 py-2.5">Łańcuch</th>
                        <th className="px-3 py-2.5 text-right">Zysk Latencji</th>
                        <th className="px-3 py-2.5 text-right">Wywołania</th>
                        <th className="px-3 py-2.5 text-right">Akcje</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {macros.map((m) => {
                        const isSel = m.id === selectedMacro?.id
                        return (
                          <tr
                            key={m.id}
                            onClick={() => setSelectedMacroId(m.id)}
                            className={`cursor-pointer transition-colors ${
                              isSel ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="px-3 py-2.5 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                              {m.macroName}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              {m.sequence.join(' → ')}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                              -{m.latencyReductionPct}%
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {m.invocationsCount}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleDeleteMacro(m)
                                }}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                title="Usuń Macro-Tool"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="lg:col-span-6 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-3 bg-slate-50/40 dark:bg-slate-900/30">
                  {selectedMacro ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                            {selectedMacro.macroName}
                          </span>
                          <p className="text-xs text-slate-600 dark:text-slate-300">{selectedMacro.title}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleExecuteMacro(selectedMacro)}
                          disabled={executingMacroId === selectedMacro.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>
                            {executingMacroId === selectedMacro.id ? 'Wykonywanie...' : 'Uruchom Macro-Tool (1-Turn)'}
                          </span>
                        </button>
                      </div>

                      {selectedMacro.parameters.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {selectedMacro.parameters.map((param) => (
                            <label key={param.name} className="block text-xs">
                              <span className="text-slate-600 dark:text-slate-400 font-mono block mb-1">
                                {param.name} ({param.type})
                              </span>
                              <input
                                type="text"
                                value={macroArgsDraft[param.name] ?? String(param.defaultValue ?? '')}
                                onChange={(e) =>
                                  setMacroArgsDraft((prev) => ({ ...prev, [param.name]: e.target.value }))
                                }
                                className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded text-xs font-mono text-slate-900 dark:text-slate-100"
                              />
                            </label>
                          ))}
                        </div>
                      )}

                      {lastMacroOutcome && lastMacroOutcome.macroId === selectedMacro.id && (
                        <div className="pt-2 space-y-2 border-t border-slate-200 dark:border-slate-800">
                          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              Status: {lastMacroOutcome.status} · Czas całkowity: {lastMacroOutcome.totalDurationMs} ms
                            </span>
                            <span className="text-slate-500">
                              Zaoszczędzono ~{lastMacroOutcome.latencySavedMs} ms
                            </span>
                          </div>
                          <div className="space-y-1.5 max-h-48 overflow-y-auto">
                            {lastMacroOutcome.stepResults.map((sr) => (
                              <div
                                key={sr.stepIndex}
                                className="p-2 bg-slate-950 text-slate-200 rounded font-mono text-[11px]"
                              >
                                <div className="flex items-center justify-between text-emerald-400">
                                  <span>
                                    #{sr.stepIndex} {sr.toolName} ({sr.status})
                                  </span>
                                  <span>{sr.durationMs} ms</span>
                                </div>
                                <pre className="text-[10px] text-slate-400 truncate mt-0.5">
                                  {sr.outputExcerpt || '(brak wyjścia tekstowego)'}
                                </pre>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'journal' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Optimization Records Table */}
          <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Historia Zmian i Metryki Przed/Po
              </h3>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    placeholder="Filtruj skill lub tytuł..."
                    value={skillFilter}
                    onChange={(e) => setSkillFilter(e.target.value)}
                    className="pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 rounded-md text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-1 focus:ring-indigo-500 w-44 sm:w-56"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setPdfModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3">Skill / Kategoria</th>
                    <th className="px-4 py-3">Opis i Wersje</th>
                    <th className="px-4 py-3 text-right">Delta Opóźnienia</th>
                    <th className="px-4 py-3 text-right">Delta Kosztu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredOptimizations.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                        Brak zarejestrowanych optymalizacji w dzienniku.
                      </td>
                    </tr>
                  ) : (
                    filteredOptimizations.map((item) => {
                      const isSelected = item.id === selectedOpt?.id
                      const latDelta = item.beforeAfterComparison.latencyDeltaPct
                      const costDelta = item.beforeAfterComparison.costDeltaPct
                      return (
                        <tr
                          key={item.id}
                          onClick={() => setSelectedOptId(item.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 block">
                              {item.skillSlug}
                            </span>
                            <span className="text-[11px] text-slate-500 font-mono">
                              {item.category}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-xs">{item.title}</p>
                            <span className="font-mono text-[11px] text-slate-500">
                              {item.skillVersionBefore} → {item.skillVersionAfter}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            <span
                              className={`inline-flex items-center gap-0.5 font-semibold ${
                                latDelta <= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {latDelta <= 0 ? <ArrowDownRight className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                              {latDelta > 0 ? `+${latDelta}%` : `${latDelta}%`}
                            </span>
                            <span className="block text-[10px] text-slate-400">
                              {item.beforeAfterComparison.latencyBeforeMs}ms → {item.beforeAfterComparison.latencyAfterMs}ms
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            <span
                              className={`inline-flex items-center gap-0.5 font-semibold ${
                                costDelta <= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {costDelta <= 0 ? <ArrowDownRight className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                              {costDelta > 0 ? `+${costDelta}%` : `${costDelta}%`}
                            </span>
                            <span className="block text-[10px] text-slate-400">
                              {item.beforeAfterComparison.costBeforeTokens}tok → {item.beforeAfterComparison.costAfterTokens}tok
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right: Detailed Diff & Before/After Comparison Inspector */}
          <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col space-y-4">
            {selectedOpt ? (
              <>
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 block">
                      {selectedOpt.skillSlug} · {selectedOpt.category}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{selectedOpt.title}</h3>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                    {formatTimestamp(selectedOpt.createdAt)}
                  </span>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{selectedOpt.description}</p>

                {/* Metric Cards Before / After */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-md border border-slate-200 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500 block">Opóźnienie (Latency)</span>
                    <div className="flex items-baseline justify-between mt-1 font-mono tabular-nums">
                      <span className="text-xs text-slate-400 line-through">
                        {selectedOpt.beforeAfterComparison.latencyBeforeMs} ms
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {selectedOpt.beforeAfterComparison.latencyAfterMs} ms
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-mono tabular-nums font-semibold block mt-1 ${
                        selectedOpt.beforeAfterComparison.latencyDeltaPct <= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600'
                      }`}
                    >
                      Zysk opóźnienia: {selectedOpt.beforeAfterComparison.latencyDeltaPct}%
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-md border border-slate-200 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500 block">Koszt Tokenowy</span>
                    <div className="flex items-baseline justify-between mt-1 font-mono tabular-nums">
                      <span className="text-xs text-slate-400 line-through">
                        {selectedOpt.beforeAfterComparison.costBeforeTokens} tok
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {selectedOpt.beforeAfterComparison.costAfterTokens} tok
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-mono tabular-nums font-semibold block mt-1 ${
                        selectedOpt.beforeAfterComparison.costDeltaPct <= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600'
                      }`}
                    >
                      Oszczędność tokenów: {selectedOpt.beforeAfterComparison.costDeltaPct}%
                    </span>
                  </div>
                </div>

                {/* Visual Diff Markdown Inspector */}
                <div className="space-y-1.5 flex-1 flex flex-col">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <FileCode2 className="w-3.5 h-3.5 text-indigo-500" />
                      Wizualny Diff ({selectedOpt.skillVersionBefore} → {selectedOpt.skillVersionAfter})
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">Autor: {selectedOpt.author}</span>
                  </div>
                  <pre className="p-3 bg-slate-950 text-emerald-400 font-mono text-[11px] rounded-md overflow-x-auto flex-1 max-h-64 whitespace-pre-wrap leading-relaxed">
                    {selectedOpt.diffMarkdown}
                  </pre>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-slate-500 text-xs">
                Wybierz rekord optymalizacji z tabeli, aby zobaczyć szczegóły.
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'insights' && (
        /* Agent Insight Engine Tab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Wykryte Wzorce i Zalecenia Insight Engine
              </h3>
              <span className="font-mono tabular-nums text-xs text-slate-500">{findings.length} zaleceń</span>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3">Zalecenie / Kategoria</th>
                    <th className="px-4 py-3">Wzorzec w Śladach</th>
                    <th className="px-4 py-3 text-right">Szacowany Zysk</th>
                    <th className="px-4 py-3 text-right">Pewność</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {findings.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                        Brak wygenerowanych zaleceń. Kliknij „Agent Insight Engine”, aby przeskanować ślady.
                      </td>
                    </tr>
                  ) : (
                    findings.map((finding) => {
                      const isSelected = finding.id === selectedFinding?.id
                      return (
                        <tr
                          key={finding.id}
                          onClick={() => setSelectedFindingId(finding.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{finding.title}</p>
                            <span className="text-[11px] text-slate-500 font-mono">
                              {finding.category}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 block truncate max-w-xs">
                              {finding.tracePattern}
                            </span>
                            <span className="text-[10px] text-slate-400">Skill: {finding.skillSlug ?? 'ogólny'}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                            -{finding.estimatedTokenSavingsPerRun} tok
                            <span className="block text-[10px] text-slate-400">-{finding.estimatedLatencySavingsMs}ms</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400">
                            {finding.confidenceScore}%
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col space-y-4">
            {selectedFinding ? (
              <>
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 block">
                      Zalecenie Insight Engine · Pewność {selectedFinding.confidenceScore}%
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{selectedFinding.title}</h3>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Obserwacja ze śladów Dojo:</span>
                    <p className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-md text-slate-600 dark:text-slate-300 leading-relaxed border border-slate-200 dark:border-slate-800">
                      {selectedFinding.observation}
                    </p>
                  </div>

                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Rekomendowana Refaktoryzacja:</span>
                    <p className="p-3 bg-indigo-50/50 dark:bg-indigo-950/20 rounded-md text-indigo-900 dark:text-indigo-200 leading-relaxed border border-indigo-200 dark:border-indigo-800/60">
                      {selectedFinding.recommendedRefactoring}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2 font-mono tabular-nums">
                    <div className="p-2.5 bg-slate-50 dark:bg-slate-900/60 rounded-md border border-slate-200 dark:border-slate-800">
                      <span className="text-[11px] font-sans text-slate-500 block">Szac. Zysk Tokenów</span>
                      <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                        -{selectedFinding.estimatedTokenSavingsPerRun} tok / run
                      </span>
                    </div>
                    <div className="p-2.5 bg-slate-50 dark:bg-slate-900/60 rounded-md border border-slate-200 dark:border-slate-800">
                      <span className="text-[11px] font-sans text-slate-500 block">Szac. Zysk Opóźnienia</span>
                      <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                        -{selectedFinding.estimatedLatencySavingsMs} ms
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <FileCode2 className="w-3.5 h-3.5 text-indigo-500" />
                      Sugerowany Patch (SKILL.md)
                    </span>
                    <pre className="p-3 bg-slate-950 text-emerald-400 font-mono text-[11px] rounded-md overflow-x-auto max-h-48 whitespace-pre-wrap leading-relaxed">
                      {selectedFinding.suggestedDiffMarkdown}
                    </pre>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-slate-500 text-xs">
                Wybierz zalecenie z tabeli, aby zobaczyć szczegóły i sugerowany patch.
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'roi' && roiReport && (
        <div className="space-y-6">
          {/* Top Executive ROI KPI Strip */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="pt-2 sm:pt-0 sm:px-3 first:pl-0">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Miesięczna Wartość Brutto</span>
              <span className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                ${roiReport.monthlyProjection.monthlyGrossValueUsd.toLocaleString('en-US')} / mies.
              </span>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
                Netto: +${roiReport.monthlyProjection.monthlyNetValueUsd.toLocaleString('en-US')} · ${roiReport.monthlyProjection.valuePerSeatUsd}/seat
              </span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Mnożnik Zwrotu (ROI Multiple)</span>
              <span className="text-lg font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                {roiReport.monthlyProjection.roiMultiplier}x ROI
              </span>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
                Zwrot licencji po {roiReport.monthlyProjection.paybackPeriodDays} dniach roboczych
              </span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Oszczędność Czasu Inżynierów</span>
              <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {roiReport.monthlyProjection.projectedMonthlyEngineeringHoursSaved} h / mies.
              </span>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
                Wartość: ${roiReport.monthlyProjection.projectedMonthlyEngineeringValueUsd.toLocaleString('en-US')} (@ ${roiReport.config.engineerHourlyRateUsd}/h)
              </span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Redukcja Tokenów &amp; Cross-Agent Cache</span>
              <span className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {(roiReport.monthlyProjection.projectedMonthlyTokenSavings / 1_000_000).toFixed(2)}M tok / mies.
              </span>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums block">
                ${roiReport.monthlyProjection.projectedMonthlyApiSavingsUsd}/mies. API · {roiReport.observedMetrics.cacheHitsCount} trafień 0-tok
              </span>
            </div>
          </div>

          {/* Interactive Team & Financial Parameters Calculator */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Kalkulator Uzasadnienia Zakupu (FinOps Procurement &amp; Team ROI Model)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Dostosuj wielkość zespołu, stawkę godzinową inżyniera i koszt licencji, aby wygenerować audytowalny Business Case dla CTO / działu zakupów.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleSaveRoiConfig()}
                  disabled={savingRoiConfig}
                  className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {savingRoiConfig ? 'Przeliczanie...' : 'Przelicz Business Case'}
                </button>
                <button
                  type="button"
                  onClick={handleCopyJustificationMemo}
                  className="px-3.5 py-1.5 rounded-md text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedMemo ? 'Skopiowano Memo Markdown!' : 'Kopiuj Memo dla CTO (Markdown)'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Liczba stanowisk w zespole (Seats)
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={roiSeatsDraft}
                  onChange={(e) => setRoiSeatsDraft(Math.max(1, Number.parseInt(e.target.value || '1', 10)))}
                  className="w-full px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Koszt godziny pracy inżyniera (USD / h)
                </label>
                <input
                  type="number"
                  min={15}
                  max={500}
                  value={roiHourlyRateDraft}
                  onChange={(e) => setRoiHourlyRateDraft(Math.max(15, Number.parseInt(e.target.value || '15', 10)))}
                  className="w-full px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Miesięczny koszt licencji platformy (USD / mies.)
                </label>
                <input
                  type="number"
                  min={10}
                  max={50000}
                  value={roiLicenseDraft}
                  onChange={(e) => setRoiLicenseDraft(Math.max(10, Number.parseInt(e.target.value || '10', 10)))}
                  className="w-full px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>

          {/* 5 Audited Value Pillars Table */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  5 Filarów Wartości MCP-AIO (Dowody z Telemetrii Środowiska)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Każdy filar opiera się na rzeczywistych zdarzeniach zarejestrowanych w magazynie .agent-env (ślady, artefakty SHA-256, Macro-Toole i przebiegi Dojo).
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs text-slate-500">
                {roiReport.observedMetrics.totalObservedTokensSaved.toLocaleString('en-US')} tok zaoszczędzonych lokalnie
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Filar Wartości i Mechanizm</th>
                    <th className="px-4 py-2.5 text-right">Zdarzenia</th>
                    <th className="px-4 py-2.5 text-right">Zaoszczędzone Tokeny</th>
                    <th className="px-4 py-2.5 text-right">Zredukowana Latencja</th>
                    <th className="px-4 py-2.5 text-right">Projekcja USD / mies.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {roiReport.pillars.map((pillar) => (
                    <tr key={pillar.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                          {pillar.title}
                        </span>
                        <span className="text-[11px] text-slate-500 block mt-0.5">
                          {pillar.evidenceSummary}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {pillar.observedEventsCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                        -{pillar.tokensSaved.toLocaleString('en-US')} tok
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        -{(pillar.latencySavedMs / 1000).toFixed(1)} s · {pillar.engineeringHoursSaved} h
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400">
                        ${pillar.monthlyProjectedUsd.toLocaleString('en-US')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Cross-Agent Semantic Tool Cache & Executive Procurement Memo */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Cross-Agent Semantic Tool Cache (Współdzielone Wyniki 0-Token)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Narzędzia MCP: <code className="font-mono">roi_cache_lookup</code> · <code className="font-mono">roi_cache_store</code> · <code className="font-mono">roi_budget_guard</code>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSimulateCrossAgentCacheHit()}
                  disabled={seedingCache}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {seedingCache ? 'Weryfikacja...' : 'Testuj Wymianę Alpha → Beta (0-Token)'}
                </button>
              </div>

              {roiReport.cacheEntries.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  Brak wpisów w pamięci podręcznej narzędzi. Kliknij „Testuj Wymianę Alpha → Beta (0-Token)”, aby zarejestrować współdzielony wynik SHA-256 i zweryfikować trafienie cache.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2">Narzędzie &amp; Skrót SHA-256</th>
                        <th className="px-3 py-2">Producent → Konsumenci</th>
                        <th className="px-3 py-2 text-right">Trafienia / Zysk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {roiReport.cacheEntries.map((entry) => (
                        <tr key={entry.id}>
                          <td className="px-3 py-2.5">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 block">
                              {entry.toolName}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500 block truncate max-w-[200px]">
                              #{entry.canonicalArgsHash} · {entry.argsPreview}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                            {entry.producerAgent} →{' '}
                            {entry.consumers.length > 0 ? entry.consumers.join(', ') : 'oczekuje'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                            {entry.hitCount}× · -{entry.totalSavedTokens} tok
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Gotowy Dokument Uzasadnienia Zakupu (Executive Procurement Memo)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Raport generowany na żywo przez narzędzie MCP <code className="font-mono">roi_business_case_report</code>.
                  </p>
                </div>
              </div>
              <pre className="p-3.5 bg-slate-950 text-slate-200 font-mono text-[11px] rounded-md overflow-x-auto max-h-72 whitespace-pre-wrap leading-relaxed">
                {roiReport.justificationMarkdown}
              </pre>
            </div>
          </div>
        </div>
      )}

      <OptimizationJournalPdfExportModal
        open={pdfModalOpen}
        initialSkillFilter={skillFilter}
        onClose={() => setPdfModalOpen(false)}
        onExportSuccess={(report) => {
          setFeedback(
            `Wyeksportowano raport PDF dziennika optymalizacji (${report.compiledPdfDocument.fileName}, ${report.compiledPdfDocument.pageCount} str., SHA-256: ${report.reportSha256.slice(0, 14)}…).`,
          )
        }}
      />
    </div>
  )
}
