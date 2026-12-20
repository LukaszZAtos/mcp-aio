import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useViewSearchField } from '../lib/view-state'
import {
  ArrowDownRight,
  ArrowUpRight,
  FileCode2,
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
  const [skillFilter, setSkillFilter] = useViewSearchField()
  const [analyzing, setAnalyzing] = useState(false)
  const [scanningPatterns, setScanningPatterns] = useState(false)
  const [promotingPatternId, setPromotingPatternId] = useState<string | null>(null)
  const [executingMacroId, setExecutingMacroId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-dziennika-nxaw23'))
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
      setFeedback(__t('agent-insight-engine-przeanalizowal-slady-87cjoh', { 0: res.findings.length }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-analizy-sladow-przez-insight-dq7wiv'))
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
        __t('agent-pattern-analyzer-przeskanowal-logi-wop7zu', { 0: res.patternsDetected, 1: res.totalEstimatedLatencySavingsMs }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-skanowania-sekwencji-narzedziowych-5aq6ee'))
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
        __t('zarejestrowano-macro-tool-0-redukcja-vkz1n8', { 0: res.macro.macroName, 1: res.macro.latencyReductionPct }),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zarejestrowac-macro-v4ys91'))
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
        __t('wykonano-macro-tool-0-w-2ner7e', { 0: macro.macroName, 1: res.outcome.totalDurationMs, 2: res.outcome.latencySavedMs }),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wykonania-macro-toola-6nk0i5'))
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
      setFeedback(__t('usunieto-macro-tool-0-kb3ul2', { 0: macro.macroName }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-macro-uxzmvk'))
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
        __t('przeliczono-business-case-roi-dla-5cgv3c', { 0: updated.config.teamSizeSeats, 1: updated.monthlyProjection.roiMultiplier, 2: updated.monthlyProjection.paybackPeriodDays }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaktualizowac-parametrow-4ripnn'))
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
        __t('cross-agent-semantic-tool-cache-ku7w5o', { 0: lookup.matchType, 1: Math.round(lookup.similarity * 100) }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przetestowac-cross-z6k99g'))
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
      <div className="bg-surface border border-line rounded-lg p-5 flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent text-on-accent flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink tracking-tight">
                {__t('dziennik-optymalizacji-agent-pattern-analyzer-vyfy5m')}</h2>
              <p className="text-xs text-muted-ink">
                {__t('wykrywanie-nieefektywnych-sekwencji-wywolan-narz-82d9cy')}</p>
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleScanPatterns()}
            disabled={scanningPatterns}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{scanningPatterns ? __t('skanowanie-sekwencji-2bk0w6') : __t('skanuj-sekwencje-macro-tools-92rb7i')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleAnalyzeTraces()}
            disabled={analyzing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border border-line hover:bg-raised text-ink cursor-pointer disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{analyzing ? __t('analiza-m3rgsr') : __t('agent-insight-engine-8uyc7c')}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="p-2 rounded-md border border-line hover:bg-raised text-ink cursor-pointer shrink-0"
            title={__t('odswiez-dane-5l1jas')}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-ok-soft border border-ok-soft rounded-md text-xs text-ink flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-ok hover:text-ok font-bold cursor-pointer">×</button>
        </div>
      )}

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadData()}
        />
      )}

      {/* Sub-tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-2">
        <button
          type="button"
          onClick={() => setSubTab('patterns')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer text-left ${
            subTab === 'patterns'
              ? 'bg-accent text-on-accent'
              : 'text-ink hover:bg-raised'
          }`}
        >
          {__t('r130.patternsTabPrefix')}{patterns.length} {__t('wzorcow-yh8w85')}{' '}{macros.length} {__t('aktywnych-hf5b4o')}{' '}</button>
        <button
          type="button"
          onClick={() => setSubTab('journal')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer text-left ${
            subTab === 'journal'
              ? 'bg-accent text-on-accent'
              : 'text-ink hover:bg-raised'
          }`}
        >
          {__t('dziennik-refaktoryzacji-przed-po-20dotu')}{optimizations.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('insights')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer text-left ${
            subTab === 'insights'
              ? 'bg-accent text-on-accent'
              : 'text-ink hover:bg-raised'
          }`}
        >
          {__t('r130.insightEnginePrefix')}{findings.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('roi')}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer text-left ${
            subTab === 'roi'
              ? 'bg-accent text-on-accent'
              : 'text-ink hover:bg-raised'
          }`}
        >
          {__t('r130.roiTabPrefix')}{roiReport?.monthlyProjection.roiMultiplier ?? 0}{__t('x-roi-uzasadnienie-zakupu-ng77wz')}{' '}</button>
      </div>

      {subTab === 'patterns' && (
        <div className="space-y-6">
          {/* Telemetry summary strip */}
          <div className="bg-surface border border-line rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-line">
            <div className="pt-2 sm:pt-0 sm:px-3 first:pl-0">
              <span className="text-xs text-muted-ink block">{__t('przeskanowane-slady-dojo-4skghq')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-ink">
                {patternReport?.totalTracesScanned ?? 0}
              </span>
              <span className="text-xs text-muted-ink block">
                {patternReport?.totalSessionsScanned ?? 0} {__t('sesji-wykonawczych-ydxosa')}{' '}</span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-muted-ink block">{__t('wykryte-nieefektywne-sekwencje-9ds7n7')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-accent">
                {patterns.length}
              </span>
              <span className="text-xs text-muted-ink block">{__t('powtarzalne-lancuchy-2-3-narzedzi-e54l12')}</span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-muted-ink block">{__t('aktywne-macro-toole-mcp-2e5xrm')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-ok">
                {macros.length}
              </span>
              <span className="text-xs text-muted-ink block">{__t('gotowe-do-wywolania-w-1-hjtedu')}</span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-muted-ink block">{__t('laczny-potencjal-redukcji-latencji-k5re1g')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-ok">
                -{patternReport?.totalEstimatedLatencySavingsMs ?? 0} ms
              </span>
              <span className="text-xs text-muted-ink block">{__t('eliminacja-posrednich-tur-llm-ico2mn')}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Recurring Inefficient Tool Sequences Table */}
            <div className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden flex flex-col">
              <div className="p-4 border-b border-line flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold text-ink">
                    {__t('wykryte-nieefektywne-sekwencje-wywolan-w-qqt77f')}</h3>
                  <p className="text-xs text-muted-ink">
                    {__t('kliknij-wiersz-aby-przejrzec-proponowany-9olp2b')}</p>
                </div>
                <span className="font-mono tabular-nums text-xs text-muted-ink">
                  {patterns.length} {__t('wzorcow-kbv8wg')}{' '}</span>
              </div>

              <div tabIndex={0} className="overflow-x-auto flex-1">
                <table className="w-full text-left text-xs">
                  <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                    <tr>
                      <th className="px-4 py-3">{__t('sekwencja-narzedzi-proponowane-makro-1tn1j4')}</th>
                      <th className="px-4 py-3 text-right">{__t('wystapienia-uugpn7')}</th>
                      <th className="px-4 py-3 text-right">{__t('sekwencyjnie-vs-makro-s2nv8p')}</th>
                      <th className="px-4 py-3 text-right">{__t('zysk-latencji-5cgvus')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {patterns.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-muted-ink">
                          {__t('brak-wykrytych-sekwencji-kliknij-skanuj-igrf7y')}</td>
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
                                ? 'bg-accent-soft/70'
                                : 'hover:bg-raised'
                            }`}
                          >
                            <td className="px-4 py-3">
                              <div className="font-mono font-semibold text-ink">
                                {pat.sequence.join(' → ')}
                              </div>
                              <div className="text-xs text-muted-ink mt-0.5">
                                <span className="font-mono text-accent">
                                  {pat.proposedMacro.macroName}
                                </span>
                                <span aria-hidden="true"> · </span>
                                <span>
                                  {pat.alreadyPromotedMacroId ? __t('zarejestrowane-w-mcp-59npd4') : __t('propozycja-konsolidacji-buyvqm')}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-ink">
                              {pat.occurrences}×
                              <span className="block text-micro text-muted-ink">
                                {pat.affectedSessionIds.length} {__t('sesji-5mecpv')}{' '}</span>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <span className="text-muted-ink line-through mr-1.5">
                                {pat.avgSequentialLatencyMs}ms
                              </span>
                              <span className="font-semibold text-ink">
                                {pat.estimatedMacroLatencyMs}ms
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <span className="text-ok font-semibold">
                                -{pat.latencyReductionPct}% (-{pat.latencyReductionMs}ms)
                              </span>
                              <span className="block text-micro text-muted-ink">
                                -{pat.estimatedTokenSavingsPerCall} {__t('tok-wywolanie-021j2j')}{' '}</span>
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
            <div className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 flex flex-col space-y-4">
              {selectedPattern ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-mono text-accent">
                        <span>{selectedPattern.proposedMacro.macroName}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{selectedPattern.sequence.length} {__t('kroki-w-1-wywolaniu-p14hma')}</span>
                      </div>
                      <h3 className="text-sm font-bold text-ink mt-0.5">
                        {selectedPattern.proposedMacro.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePromoteMacro(selectedPattern)}
                      disabled={promotingPatternId === selectedPattern.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {promotingPatternId === selectedPattern.id
                          ? 'Rejestrowanie...'
                          : selectedPattern.alreadyPromotedMacroId
                            ? __t('aktualizuj-macro-tool-qjfxck')
                            : __t('zarejestruj-macro-tool-x2v0qh')}
                      </span>
                    </button>
                  </div>

                  <div className="text-xs text-ink space-y-2">
                    <p>{selectedPattern.proposedMacro.description}</p>
                    <div className="p-3 bg-raised border border-line rounded-md">
                      <span className="font-semibold text-ink block mb-0.5">
                        {__t('diagnoza-waskiego-gardla-latencji-5fa821')}</span>
                      <span className="text-ink">
                        {selectedPattern.inefficiencyReason}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 text-xs font-mono tabular-nums">
                    <div className="p-2.5 bg-raised border border-line rounded-md">
                      <span className="text-xs font-sans text-muted-ink block">{__t('przed-sekwencja-opa1gs')}</span>
                      <span className="text-sm font-bold text-ink">
                        {selectedPattern.avgSequentialLatencyMs} ms
                      </span>
                    </div>
                    <div className="p-2.5 bg-raised border border-line rounded-md">
                      <span className="text-xs font-sans text-muted-ink block">{__t('po-macro-tool-0q2e30')}</span>
                      <span className="text-sm font-bold text-ok">
                        {selectedPattern.estimatedMacroLatencyMs} ms
                      </span>
                    </div>
                    <div className="p-2.5 bg-raised border border-line rounded-md">
                      <span className="text-xs font-sans text-muted-ink block">{__t('zysk-tokenow-35u0k5')}</span>
                      <span className="text-sm font-bold text-accent">
                        -{selectedPattern.estimatedTokenSavingsPerCall} tok
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-ink block">
                      {__t('skonsolidowany-potok-wykonawczy-macro-toola-8ib8kg')}</span>
                    <div className="divide-y divide-line border border-line rounded-md overflow-hidden">
                      {selectedPattern.proposedMacro.steps.map((step) => (
                        <div key={step.stepIndex} className="p-2.5 bg-raised/50 text-xs flex items-start justify-between gap-2">
                          <div>
                            <span className="font-mono font-semibold text-accent">
                              {step.stepIndex}. {step.toolName}
                            </span>
                            <p className="text-xs text-muted-ink mt-0.5">{step.description}</p>
                          </div>
                          <code className="font-mono text-micro text-muted-ink bg-raised px-1.5 py-0.5 rounded shrink-0">
                            {JSON.stringify(step.argsTemplate)}
                          </code>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="py-12 text-center text-muted-ink text-xs">
                  {__t('wybierz-wzorzec-sekwencji-z-tabeli-y56wal')}</div>
              )}
            </div>
          </div>

          {/* Active Registered Macro-Tools & Single-Turn Execution Tester */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <h3 className="text-sm font-bold text-ink">
                  {__t('zarejestrowane-macro-toole-mcp-i-cfae9e')}</h3>
                <p className="text-xs text-muted-ink">
                  {__t('kazdy-aktywny-macro-tool-jest-9va810')}{' '}<code className="font-mono">macro_*</code> {__t('oraz-powiazany-z-przeplywem-w-iiy2dn')}{' '}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('mcp-catalog')}
                className="text-xs font-medium text-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                {__t('otworz-katalog-narzedzi-mcp-skbph2')}</button>
            </div>

            {macros.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-ink">
                {__t('brak-aktywnych-macro-tooli-kliknij-kb5rb4')}</div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div tabIndex={0} className="lg:col-span-6 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                      <tr>
                        <th className="px-3 py-2.5">Macro-Tool</th>
                        <th className="px-3 py-2.5">{__t('lancuch-cjutyy')}</th>
                        <th className="px-3 py-2.5 text-right">{__t('zysk-latencji-5cgvus')}</th>
                        <th className="px-3 py-2.5 text-right">{__t('wywolania-w5kfx2')}</th>
                        <th className="px-3 py-2.5 text-right">{__t('akcje-g30rfb')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {macros.map((m) => {
                        const isSel = m.id === selectedMacro?.id
                        return (
                          <tr
                            key={m.id}
                            onClick={() => setSelectedMacroId(m.id)}
                            className={`cursor-pointer transition-colors ${
                              isSel ? 'bg-accent-soft/70' : 'hover:bg-raised'
                            }`}
                          >
                            <td className="px-3 py-2.5 font-mono font-semibold text-accent">
                              {m.macroName}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs text-ink">
                              {m.sequence.join(' → ')}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ok font-semibold">
                              -{m.latencyReductionPct}%
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink">
                              {m.invocationsCount}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleDeleteMacro(m)
                                }}
                                className="p-1 text-muted-ink hover:text-danger cursor-pointer"
                                title={__t('usun-macro-tool-bqncfp')}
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

                <div className="lg:col-span-6 border border-line rounded-md p-4 space-y-3 bg-raised/40">
                  {selectedMacro ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs font-bold text-accent">
                            {selectedMacro.macroName}
                          </span>
                          <p className="text-xs text-ink">{selectedMacro.title}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleExecuteMacro(selectedMacro)}
                          disabled={executingMacroId === selectedMacro.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-ok hover:bg-ok text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>
                            {executingMacroId === selectedMacro.id ? __t('wykonywanie-631a74') : __t('uruchom-macro-tool-1-turn-hlmyhx')}
                          </span>
                        </button>
                      </div>

                      {selectedMacro.parameters.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {selectedMacro.parameters.map((param) => (
                            <label key={param.name} className="block text-xs">
                              <span className="text-ink font-mono block mb-1">
                                {param.name} ({param.type})
                              </span>
                              <input
                                type="text"
                                value={macroArgsDraft[param.name] ?? String(param.defaultValue ?? '')}
                                onChange={(e) =>
                                  setMacroArgsDraft((prev) => ({ ...prev, [param.name]: e.target.value }))
                                }
                                className="w-full px-2.5 py-1.5 bg-surface border border-line rounded text-xs font-mono text-ink"
                              />
                            </label>
                          ))}
                        </div>
                      )}

                      {lastMacroOutcome && lastMacroOutcome.macroId === selectedMacro.id && (
                        <div className="pt-2 space-y-2 border-t border-line">
                          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                            <span className="text-ok font-semibold">
                              {__t('status-k6dje7')}{' '}{lastMacroOutcome.status} {__t('czas-calkowity-xyfs2e')}{' '}{lastMacroOutcome.totalDurationMs} ms
                            </span>
                            <span className="text-muted-ink">
                              {__t('zaoszczedzono-4yl5my')}{lastMacroOutcome.latencySavedMs} ms
                            </span>
                          </div>
                          <div className="space-y-1.5 max-h-48 overflow-y-auto">
                            {lastMacroOutcome.stepResults.map((sr) => (
                              <div
                                key={sr.stepIndex}
                                className="p-2 bg-raised text-ink rounded font-mono text-xs"
                              >
                                <div className="flex items-center justify-between text-ok">
                                  <span>
                                    #{sr.stepIndex} {sr.toolName} ({sr.status})
                                  </span>
                                  <span>{sr.durationMs} ms</span>
                                </div>
                                <pre tabIndex={0} className="text-micro text-muted-ink truncate mt-0.5">
                                  {sr.outputExcerpt || __t('brak-wyjscia-tekstowego-vhwh3k')}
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
          <div className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-line flex items-center justify-between gap-3">
              <h3 className="text-xs font-semibold text-ink">
                {__t('historia-zmian-i-metryki-przed-4t9p3w')}</h3>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder={__t('filtruj-skill-lub-tytul-25w0s9')}
                  value={skillFilter}
                  onChange={(e) => setSkillFilter(e.target.value)}
                  className="pl-8 pr-3 py-1.5 bg-raised border border-line rounded-md text-xs text-ink focus:outline-hidden focus:ring-1 focus:ring-accent w-48 sm:w-60"
                />
              </div>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                  <tr>
                    <th className="px-4 py-3">{__t('skill-kategoria-e8g3uw')}</th>
                    <th className="px-4 py-3">{__t('opis-i-wersje-lwyho1')}</th>
                    <th className="px-4 py-3 text-right">{__t('delta-opoznienia-oe7sqt')}</th>
                    <th className="px-4 py-3 text-right">{__t('delta-kosztu-qyrqsz')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredOptimizations.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-muted-ink">
                        {__t('brak-zarejestrowanych-optymalizacji-w-dzienniku-bqg5e0')}</td>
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
                              ? 'bg-accent-soft/70'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <span className="font-mono font-semibold text-accent block">
                              {item.skillSlug}
                            </span>
                            <span className="text-xs text-muted-ink font-mono">
                              {item.category}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {item.metricSource && (
                              <span className="text-xs font-semibold text-warn">
                                {item.metricSource === 'simulation' ? __t('learning.sim.badge') : __t('costs.budget.estimated')}
                              </span>
                            )}
                            <p className="font-medium text-ink truncate max-w-xs">{item.title}</p>
                            <span className="font-mono text-xs text-muted-ink">
                              {item.skillVersionBefore} → {item.skillVersionAfter}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            <span
                              className={`inline-flex items-center gap-0.5 font-semibold ${
                                latDelta <= 0 ? 'text-ok' : 'text-danger'
                              }`}
                            >
                              {latDelta <= 0 ? <ArrowDownRight className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                              {latDelta > 0 ? `+${latDelta}%` : `${latDelta}%`}
                            </span>
                            <span className="block text-micro text-muted-ink">
                              {item.beforeAfterComparison.latencyBeforeMs}ms → {item.beforeAfterComparison.latencyAfterMs}ms
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            <span
                              className={`inline-flex items-center gap-0.5 font-semibold ${
                                costDelta <= 0 ? 'text-ok' : 'text-danger'
                              }`}
                            >
                              {costDelta <= 0 ? <ArrowDownRight className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                              {costDelta > 0 ? `+${costDelta}%` : `${costDelta}%`}
                            </span>
                            <span className="block text-micro text-muted-ink">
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
          <div className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 flex flex-col space-y-4">
            {selectedOpt ? (
              <>
                <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
                  <div>
                    <span className="text-xs font-mono text-accent block">
                      {selectedOpt.skillSlug} · {selectedOpt.category}
                    </span>
                    {selectedOpt.metricSource && (
                      <span className="text-xs font-semibold text-warn">
                        {selectedOpt.metricSource === 'simulation' ? __t('learning.sim.badge') : __t('costs.budget.estimated')}
                      </span>
                    )}
                    <h3 className="text-sm font-bold text-ink">{selectedOpt.title}</h3>
                  </div>
                  <span className="font-mono tabular-nums text-xs text-muted-ink whitespace-nowrap">
                    {formatTimestamp(selectedOpt.createdAt)}
                  </span>
                </div>

                <p className="text-xs text-ink leading-relaxed">{selectedOpt.description}</p>

                {/* Metric Cards Before / After */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="p-3 bg-raised rounded-md border border-line">
                    <span className="text-xs text-muted-ink block">{__t('opoznienie-latency-hq32sy')}</span>
                    <div className="flex items-baseline justify-between mt-1 font-mono tabular-nums">
                      <span className="text-xs text-muted-ink line-through">
                        {selectedOpt.beforeAfterComparison.latencyBeforeMs} ms
                      </span>
                      <span className="text-sm font-bold text-ink">
                        {selectedOpt.beforeAfterComparison.latencyAfterMs} ms
                      </span>
                    </div>
                    <span
                      className={`text-xs font-mono tabular-nums font-semibold block mt-1 ${
                        selectedOpt.beforeAfterComparison.latencyDeltaPct <= 0
                          ? 'text-ok'
                          : 'text-danger'
                      }`}
                    >
                      {__t('zysk-opoznienia-isq1dy')}{' '}{selectedOpt.beforeAfterComparison.latencyDeltaPct}%
                    </span>
                  </div>

                  <div className="p-3 bg-raised rounded-md border border-line">
                    <span className="text-xs text-muted-ink block">{__t('koszt-tokenowy-auedc8')}</span>
                    <div className="flex items-baseline justify-between mt-1 font-mono tabular-nums">
                      <span className="text-xs text-muted-ink line-through">
                        {selectedOpt.beforeAfterComparison.costBeforeTokens} tok
                      </span>
                      <span className="text-sm font-bold text-ink">
                        {selectedOpt.beforeAfterComparison.costAfterTokens} tok
                      </span>
                    </div>
                    <span
                      className={`text-xs font-mono tabular-nums font-semibold block mt-1 ${
                        selectedOpt.beforeAfterComparison.costDeltaPct <= 0
                          ? 'text-ok'
                          : 'text-danger'
                      }`}
                    >
                      {__t('oszczednosc-tokenow-d6y0ix')}{' '}{selectedOpt.beforeAfterComparison.costDeltaPct}%
                    </span>
                  </div>
                </div>

                {/* Visual Diff Markdown Inspector */}
                <div className="space-y-1.5 flex-1 flex flex-col">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <FileCode2 className="w-3.5 h-3.5 text-accent" />
                      {__t('wizualny-diff-829pmf')}{selectedOpt.skillVersionBefore} → {selectedOpt.skillVersionAfter})
                    </span>
                    <span className="text-xs font-mono text-muted-ink">{__t('autor-8waw76')}{' '}{selectedOpt.author}</span>
                  </div>
                  <pre tabIndex={0} className="p-3 bg-raised text-ok font-mono text-xs rounded-md overflow-x-auto flex-1 max-h-64 whitespace-pre-wrap leading-relaxed">
                    {selectedOpt.diffMarkdown}
                  </pre>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-muted-ink text-xs">
                {__t('wybierz-rekord-optymalizacji-z-tabeli-0p88fc')}</div>
            )}
          </div>
        </div>
      )}

      {subTab === 'insights' && (
        /* Agent Insight Engine Tab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-line flex items-center justify-between">
              <h3 className="text-xs font-semibold text-ink">
                {__t('wykryte-wzorce-i-zalecenia-insight-e7foih')}</h3>
              <span className="font-mono tabular-nums text-xs text-muted-ink">{findings.length} {__t('zalecen-zlgrel')}</span>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                  <tr>
                    <th className="px-4 py-3">{__t('zalecenie-kategoria-kbocvn')}</th>
                    <th className="px-4 py-3">{__t('wzorzec-w-sladach-90z7j1')}</th>
                    <th className="px-4 py-3 text-right">{__t('szacowany-zysk-q2ghxv')}</th>
                    <th className="px-4 py-3 text-right">{__t('pewnosc-gjvtfm')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {findings.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-muted-ink">
                        {__t('brak-wygenerowanych-zalecen-kliknij-agent-vsvg28')}</td>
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
                              ? 'bg-accent-soft/70'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-ink">{finding.title}</p>
                            <span className="text-xs text-muted-ink font-mono">
                              {finding.category}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-mono text-xs text-ink block truncate max-w-xs">
                              {finding.tracePattern}
                            </span>
                            <span className="text-micro text-muted-ink">{__t('skill-v9fq10')}{' '}{finding.skillSlug ?? __t('ogolny-pri3kt')}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-ok font-semibold">
                            -{finding.estimatedTokenSavingsPerRun} tok
                            <span className="block text-micro text-muted-ink">-{finding.estimatedLatencySavingsMs}ms</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-accent">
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

          <div className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 flex flex-col space-y-4">
            {selectedFinding ? (
              <>
                <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
                  <div>
                    <span className="text-xs font-mono text-accent block">
                      {__t('zalecenie-insight-engine-pewnosc-owvge5')}{' '}{selectedFinding.confidenceScore}%
                    </span>
                    <h3 className="text-sm font-bold text-ink">{selectedFinding.title}</h3>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <span className="font-semibold text-ink block mb-1">{__t('obserwacja-ze-sladow-dojo-fdwi0l')}</span>
                    <p className="p-3 bg-raised rounded-md text-ink leading-relaxed border border-line">
                      {selectedFinding.observation}
                    </p>
                  </div>

                  <div>
                    <span className="font-semibold text-ink block mb-1">{__t('rekomendowana-refaktoryzacja-3n4tl8')}</span>
                    <p className="p-3 bg-accent-soft/50 rounded-md text-ink leading-relaxed border border-accent-soft">
                      {selectedFinding.recommendedRefactoring}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2 font-mono tabular-nums">
                    <div className="p-2.5 bg-raised rounded-md border border-line">
                      <span className="text-xs font-sans text-muted-ink block">{__t('szac-zysk-tokenow-wqjo0m')}</span>
                      <span className="text-sm font-bold text-ok">
                        -{selectedFinding.estimatedTokenSavingsPerRun} tok / run
                      </span>
                    </div>
                    <div className="p-2.5 bg-raised rounded-md border border-line">
                      <span className="text-xs font-sans text-muted-ink block">{__t('szac-zysk-opoznienia-5hapox')}</span>
                      <span className="text-sm font-bold text-ok">
                        -{selectedFinding.estimatedLatencySavingsMs} ms
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2">
                    <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <FileCode2 className="w-3.5 h-3.5 text-accent" />
                      {__t('sugerowany-patch-skill-md-ucv4cs')}{' '}</span>
                    <pre tabIndex={0} className="p-3 bg-raised text-ok font-mono text-xs rounded-md overflow-x-auto max-h-48 whitespace-pre-wrap leading-relaxed">
                      {selectedFinding.suggestedDiffMarkdown}
                    </pre>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-muted-ink text-xs">
                {__t('wybierz-zalecenie-z-tabeli-aby-2ipu8s')}</div>
            )}
          </div>
        </div>
      )}

      {subTab === 'roi' && roiReport && (
        <div className="space-y-6">
          {/* Top Executive ROI KPI Strip */}
          <div className="bg-surface border border-line rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-line">
            <div className="pt-2 sm:pt-0 sm:px-3 first:pl-0">
              <span className="text-xs text-muted-ink block">{__t('miesieczna-wartosc-brutto-i1kac8')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-ok">
                ${roiReport.monthlyProjection.monthlyGrossValueUsd.toLocaleString('en-US')} {__t('mies-x4defu')}{' '}</span>
              <span className="text-xs text-muted-ink font-mono tabular-nums block">
                {__t('r130.optNet', { net: roiReport.monthlyProjection.monthlyNetValueUsd.toLocaleString('en-US'), seat: roiReport.monthlyProjection.valuePerSeatUsd })}
              </span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-muted-ink block">{__t('mnoznik-zwrotu-roi-multiple-k644u5')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-accent">
                {__t('r130.roiMultiple', { value: roiReport.monthlyProjection.roiMultiplier })}
              </span>
              <span className="text-xs text-muted-ink font-mono tabular-nums block">
                {__t('zwrot-licencji-po-6v24xh')}{' '}{roiReport.monthlyProjection.paybackPeriodDays} {__t('dniach-roboczych-okhgsl')}{' '}</span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-muted-ink block">{__t('oszczednosc-czasu-inzynierow-a5cm5m')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-ink">
                {roiReport.monthlyProjection.projectedMonthlyEngineeringHoursSaved} {__t('h-mies-nytc16')}{' '}</span>
              <span className="text-xs text-muted-ink font-mono tabular-nums block">
                {__t('wartosc-6h1vc0')}{roiReport.monthlyProjection.projectedMonthlyEngineeringValueUsd.toLocaleString('en-US')} (@ ${roiReport.config.engineerHourlyRateUsd}/h)
              </span>
            </div>
            <div className="pt-2 sm:pt-0 sm:px-3">
              <span className="text-xs text-muted-ink block">{__t('redukcja-tokenow-cross-agent-cache-r2b8k3')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-ok">
                {(roiReport.monthlyProjection.projectedMonthlyTokenSavings / 1_000_000).toFixed(2)}{__t('m-tok-mies-ke7s1r')}{' '}</span>
              <span className="text-xs text-muted-ink font-mono tabular-nums block">
                ${roiReport.monthlyProjection.projectedMonthlyApiSavingsUsd}{__t('mies-api-6jbr5j')}{' '}{roiReport.observedMetrics.cacheHitsCount} {__t('trafien-0-tok-r641jx')}{' '}</span>
            </div>
          </div>

          {/* Interactive Team & Financial Parameters Calculator */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line pb-3">
              <div>
                <h3 className="text-xs font-semibold text-ink">
                  {__t('kalkulator-uzasadnienia-zakupu-finops-procuremen-v7aawb')}</h3>
                <p className="text-xs text-muted-ink">
                  {__t('dostosuj-wielkosc-zespolu-stawke-godzinowa-ycaedk')}</p>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveRoiConfig()}
                  disabled={savingRoiConfig}
                  className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  {savingRoiConfig ? __t('przeliczanie-upvvi1') : __t('przelicz-business-case-9yacru')}
                </button>
                <button
                  type="button"
                  onClick={handleCopyJustificationMemo}
                  className="px-3.5 py-1.5 rounded-md text-xs font-semibold border border-line hover:bg-raised text-ink cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedMemo ? __t('skopiowano-memo-markdown-96uk8n') : __t('kopiuj-memo-dla-cto-markdown-esqioc')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-xs text-muted-ink mb-1">
                  {__t('liczba-stanowisk-w-zespole-seats-wm0jst')}</label>
                <input aria-label={__t('liczba-stanowisk-w-zespole-seats-wm0jst')}
                  type="number"
                  min={1}
                  max={500}
                  value={roiSeatsDraft}
                  onChange={(e) => setRoiSeatsDraft(Math.max(1, Number.parseInt(e.target.value || '1', 10)))}
                  className="w-full px-3 py-1.5 rounded-md border border-line bg-raised font-mono tabular-nums text-ink"
                />
              </div>
              <div>
                <label className="block text-xs text-muted-ink mb-1">
                  {__t('koszt-godziny-pracy-inzyniera-usd-0lcpl0')}</label>
                <input aria-label={__t('koszt-godziny-pracy-inzyniera-usd-0lcpl0')}
                  type="number"
                  min={15}
                  max={500}
                  value={roiHourlyRateDraft}
                  onChange={(e) => setRoiHourlyRateDraft(Math.max(15, Number.parseInt(e.target.value || '15', 10)))}
                  className="w-full px-3 py-1.5 rounded-md border border-line bg-raised font-mono tabular-nums text-ink"
                />
              </div>
              <div>
                <label className="block text-xs text-muted-ink mb-1">
                  {__t('miesieczny-koszt-licencji-platformy-usd-b8t933')}</label>
                <input aria-label={__t('miesieczny-koszt-licencji-platformy-usd-b8t933')}
                  type="number"
                  min={10}
                  max={50000}
                  value={roiLicenseDraft}
                  onChange={(e) => setRoiLicenseDraft(Math.max(10, Number.parseInt(e.target.value || '10', 10)))}
                  className="w-full px-3 py-1.5 rounded-md border border-line bg-raised font-mono tabular-nums text-ink"
                />
              </div>
            </div>
          </div>

          {/* 5 Audited Value Pillars Table */}
          <div className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="p-4 border-b border-line flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-ink">
                  {__t('5-filarow-wartosci-mcp-aio-92cuus')}</h3>
                <p className="text-xs text-muted-ink">
                  {__t('kazdy-filar-opiera-sie-na-gah6jq')}</p>
              </div>
              <span className="font-mono tabular-nums text-xs text-muted-ink">
                {roiReport.observedMetrics.totalObservedTokensSaved.toLocaleString('en-US')} {__t('tok-zaoszczedzonych-lokalnie-bhmn2k')}{' '}</span>
            </div>
            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                  <tr>
                    <th className="px-4 py-2.5">{__t('filar-wartosci-i-mechanizm-2c1w8a')}</th>
                    <th className="px-4 py-2.5 text-right">{__t('zdarzenia-meuv9f')}</th>
                    <th className="px-4 py-2.5 text-right">{__t('zaoszczedzone-tokeny-9f27ki')}</th>
                    <th className="px-4 py-2.5 text-right">{__t('zredukowana-latencja-waq3fe')}</th>
                    <th className="px-4 py-2.5 text-right">{__t('projekcja-usd-mies-c8ng2v')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {roiReport.pillars.map((pillar) => (
                    <tr key={pillar.id} className="hover:bg-raised">
                      <td className="px-4 py-3">
                        <span className="font-semibold text-ink block">
                          {pillar.title}
                        </span>
                        <span className="text-xs text-muted-ink block mt-0.5">
                          {pillar.evidenceSummary}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-ink">
                        {pillar.observedEventsCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-ok font-semibold">
                        -{pillar.tokensSaved.toLocaleString('en-US')} tok
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-ink">
                        -{(pillar.latencySavedMs / 1000).toFixed(1)} s · {pillar.engineeringHoursSaved} h
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-accent">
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
            <div className="lg:col-span-6 bg-surface border border-line rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
                <div>
                  <h3 className="text-xs font-semibold text-ink">
                    {__t('cross-agent-semantic-tool-cache-yndj9e')}</h3>
                  <p className="text-xs text-muted-ink">
                    {__t('narzedzia-mcp-6e948n')}{' '}<code className="font-mono">roi_cache_lookup</code> · <code className="font-mono">roi_cache_store</code> · <code className="font-mono">roi_budget_guard</code>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSimulateCrossAgentCacheHit()}
                  disabled={seedingCache}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold bg-ok hover:bg-ok text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  {seedingCache ? __t('weryfikacja-tyv70n') : __t('testuj-wymiane-alpha-beta-0-o3vhe9')}
                </button>
              </div>

              {roiReport.cacheEntries.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-ink">
                  {__t('brak-wpisow-w-pamieci-podrecznej-h7pua5')}</div>
              ) : (
                <div tabIndex={0} className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                      <tr>
                        <th className="px-3 py-2">{__t('narzedzie-skrot-sha-256-or66tc')}</th>
                        <th className="px-3 py-2">{__t('r130.producerConsumers')}</th>
                        <th className="px-3 py-2 text-right">{__t('trafienia-zysk-8qgw5y')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {roiReport.cacheEntries.map((entry) => (
                        <tr key={entry.id}>
                          <td className="px-3 py-2.5">
                            <span className="font-mono font-semibold text-ink block">
                              {entry.toolName}
                            </span>
                            <span className="font-mono text-micro text-muted-ink block truncate max-w-[200px]">
                              #{entry.canonicalArgsHash} · {entry.argsPreview}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-ink">
                            {entry.producerAgent} →{' '}
                            {entry.consumers.length > 0 ? entry.consumers.join(', ') : __t('oczekuje-6qq4z7')}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ok font-semibold">
                            {entry.hitCount}× · -{entry.totalSavedTokens} tok
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 bg-surface border border-line rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-line pb-3">
                <div>
                  <h3 className="text-xs font-semibold text-ink">
                    {__t('gotowy-dokument-uzasadnienia-zakupu-executive-jyxvj4')}</h3>
                  <p className="text-xs text-muted-ink">
                    {__t('raport-generowany-na-zywo-przez-n99egr')}{' '}<code className="font-mono">roi_business_case_report</code>.
                  </p>
                </div>
              </div>
              <pre tabIndex={0} className="p-3.5 bg-raised text-ink font-mono text-xs rounded-md overflow-x-auto max-h-72 whitespace-pre-wrap leading-relaxed">
                {roiReport.justificationMarkdown}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
