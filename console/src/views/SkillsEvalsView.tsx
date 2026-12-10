import {
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  GitCompare,
  History,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { AutomatedBenchmarkingSuitePanel } from '../components/AutomatedBenchmarkingSuitePanel'
import { SkillBuilderModal } from '../components/SkillBuilderModal'
import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  EvalAssertionKind,
  EvalRunRecord,
  EvalSuite,
  NavSection,
  SkillDiffResult,
  SkillMeta,
  SkillPruningAnalysisReport,
  SkillPruningCandidateCluster,
  SkillPruningConsolidationResult,
  SkillRecord,
  SkillSemanticSearchResponse,
  SkillVersionRecord,
} from '../types'

interface SkillsEvalsViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

export function SkillsEvalsView({ refreshSignal, onNavigate }: SkillsEvalsViewProps) {
  const [skills, setSkills] = useState<SkillMeta[]>([])
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null)
  const [detail, setDetail] = useState<{
    skill: SkillRecord
    versions: SkillVersionRecord[]
    suites: EvalSuite[]
    results: EvalRunRecord[]
  } | null>(null)
  const [allSuites, setAllSuites] = useState<EvalSuite[]>([])
  const [allResults, setAllResults] = useState<EvalRunRecord[]>([])

  const [activeTab, setActiveTab] = useState<'instructions' | 'diff' | 'evals'>('instructions')
  const [diffFrom, setDiffFrom] = useState<string>('v1')
  const [diffTo, setDiffTo] = useState<string>('v2')
  const [diffResult, setDiffResult] = useState<SkillDiffResult | null>(null)

  const [editDesc, setEditDesc] = useState('')
  const [editInstructions, setEditInstructions] = useState('')
  const [editReason, setEditReason] = useState('')
  const [savingSkill, setSavingSkill] = useState(false)

  // New Skill form
  const [showNewSkill, setShowNewSkill] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newInstructions, setNewInstructions] = useState('')

  // New Eval Suite form
  const [showNewSuite, setShowNewSuite] = useState(false)
  const [suiteName, setSuiteName] = useState('')
  const [suiteDesc, setSuiteDesc] = useState('')
  const [suitePrompt, setSuitePrompt] = useState('')
  const [assertionKind, setAssertionKind] = useState<EvalAssertionKind>('no_tool_errors')
  const [assertionTarget, setAssertionTarget] = useState('0')
  const [assertionDesc, setAssertionDesc] = useState('Brak błędów narzędziowych w trakcie uruchomienia')

  const [benchmarkVersion, setBenchmarkVersion] = useState<string>('latest')
  const [runningSuiteId, setRunningSuiteId] = useState<string | null>(null)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Semantic Vector Search state
  const [semanticQuery, setSemanticQuery] = useState('')
  const [semanticSearching, setSemanticSearching] = useState(false)
  const [reindexingVectors, setReindexingVectors] = useState(false)
  const [semanticResult, setSemanticResult] = useState<SkillSemanticSearchResponse | null>(null)

  // Automated Skill Pruning state
  const [showPruningPanel, setShowPruningPanel] = useState(false)
  const [pruningReport, setPruningReport] = useState<SkillPruningAnalysisReport | null>(null)
  const [pruningLoading, setPruningLoading] = useState(false)
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null)
  const [consolidateName, setConsolidateName] = useState('')
  const [consolidateDesc, setConsolidateDesc] = useState('')
  const [consolidateInstructions, setConsolidateInstructions] = useState('')
  const [pruneMembersToggle, setPruneMembersToggle] = useState(true)
  const [consolidating, setConsolidating] = useState(false)
  const [showSkillBuilderModal, setShowSkillBuilderModal] = useState(false)
  const [showBenchmarkSuitePanel, setShowBenchmarkSuitePanel] = useState(true)

  const selectPruningCluster = useCallback((cluster: SkillPruningCandidateCluster | null) => {
    if (!cluster) {
      setSelectedClusterId(null)
      return
    }
    setSelectedClusterId(cluster.id)
    setConsolidateName(cluster.suggestedConsolidatedName)
    setConsolidateDesc(cluster.suggestedDescription)
    setConsolidateInstructions(cluster.suggestedInstructions)
  }, [])

  const loadPruningReport = useCallback(async () => {
    setPruningLoading(true)
    try {
      const report = await apiRequest<SkillPruningAnalysisReport>('/api/skills/pruning')
      setPruningReport(report)
      if (report.clusters.length > 0) {
        const current = report.clusters.find((c) => c.id === selectedClusterId) ?? report.clusters[0]!
        selectPruningCluster(current)
      } else {
        selectPruningCluster(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przeanalizować duplikatów skilli.')
    } finally {
      setPruningLoading(false)
    }
  }, [selectedClusterId, selectPruningCluster])

  const loadSkills = useCallback(async () => {
    try {
      const [sRes, eRes, pRes] = await Promise.all([
        apiRequest<{ skills: SkillMeta[] }>('/api/skills'),
        apiRequest<{ suites: EvalSuite[]; results: EvalRunRecord[] }>('/api/evals'),
        apiRequest<SkillPruningAnalysisReport>('/api/skills/pruning').catch(() => null),
      ])
      setSkills(sRes.skills)
      setAllSuites(eRes.suites)
      setAllResults(eRes.results)
      if (pRes) {
        setPruningReport(pRes)
        if (pRes.clusters.length > 0 && !selectedClusterId) {
          selectPruningCluster(pRes.clusters[0]!)
        }
      }
      setSelectedSlug((prev) => prev ?? sRes.skills[0]?.slug ?? null)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd ładowania biblioteki skilli.')
    } finally {
      setLoading(false)
    }
  }, [selectedClusterId, selectPruningCluster])

  async function handleConsolidateCluster(cluster: SkillPruningCandidateCluster) {
    setConsolidating(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<SkillPruningConsolidationResult>('/api/skills/pruning/consolidate', {
        method: 'POST',
        body: {
          clusterId: cluster.id,
          targetName: consolidateName.trim() || cluster.suggestedConsolidatedName,
          targetDescription: consolidateDesc.trim() || cluster.suggestedDescription,
          targetInstructions: consolidateInstructions.trim() || cluster.suggestedInstructions,
          memberSlugs: cluster.memberSkills.map((m) => m.slug),
          pruneMemberInstructions: pruneMembersToggle,
        },
      })
      await loadSkills()
      await loadPruningReport()
      setSelectedSlug(res.sharedSkill.slug)
      setFeedback(
        `Skonsolidowano wspólną logikę narzędzi do komponentu "${res.sharedSkill.slug}" (${res.sharedSkill.versionId}) i zoptymalizowano ${res.refactoredMembers.length} skilli (oszczędność: -${res.totalSavedTokens} tokenów).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd konsolidacji klastra skilli.')
    } finally {
      setConsolidating(false)
    }
  }

  const runSemanticSearch = useCallback(async (queryText: string) => {
    const clean = queryText.trim()
    if (clean.length < 2) {
      setSemanticResult(null)
      return
    }
    setSemanticSearching(true)
    setError(null)
    try {
      const res = await apiRequest<SkillSemanticSearchResponse>('/api/skills/semantic-search', {
        method: 'POST',
        body: { query: clean, limit: 8 },
      })
      setSemanticResult(res)
      if (res.hits[0]) {
        setSelectedSlug(res.hits[0].slug)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wyszukiwania semantycznego skilli.')
    } finally {
      setSemanticSearching(false)
    }
  }, [])

  async function handleSemanticSubmit(e: FormEvent) {
    e.preventDefault()
    await runSemanticSearch(semanticQuery)
  }

  async function handleReindexVectors() {
    setReindexingVectors(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        engine: 'gemini-embedding-2' | 'local-vector-cosine'
        totalSkills: number
        indexedCount: number
        failedCount: number
      }>('/api/skills/reindex-vectors', { method: 'POST' })
      setFeedback(
        `Zindeksowano wektory dla ${res.indexedCount}/${res.totalSkills} skilli (silnik: ${res.engine}).`,
      )
      if (semanticQuery.trim().length >= 2) {
        await runSemanticSearch(semanticQuery)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przeindeksować wektorów skilli.')
    } finally {
      setReindexingVectors(false)
    }
  }

  const loadSkillDetail = useCallback(async (slug: string) => {
    try {
      const res = await apiRequest<{
        skill: SkillRecord
        versions: SkillVersionRecord[]
        suites: EvalSuite[]
        results: EvalRunRecord[]
      }>(`/api/skills/${encodeURIComponent(slug)}`)
      setDetail(res)
      setEditDesc(res.skill.description)
      setEditInstructions(res.skill.instructions)
      setEditReason('')
      if (res.versions.length >= 2) {
        const newest = res.versions[0]!.versionId
        const previous = res.versions[1]!.versionId
        setDiffFrom(previous)
        setDiffTo(newest)
      } else if (res.versions.length === 1) {
        setDiffFrom(res.versions[0]!.versionId)
        setDiffTo(res.versions[0]!.versionId)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się odczytać szczegółów skilla.')
    }
  }, [])

  useEffect(() => {
    void loadSkills()
  }, [loadSkills, refreshSignal])

  useEffect(() => {
    if (selectedSlug) void loadSkillDetail(selectedSlug)
  }, [selectedSlug, loadSkillDetail, refreshSignal])

  useEffect(() => {
    if (!selectedSlug || activeTab !== 'diff' || !diffFrom || !diffTo) return
    apiRequest<{ diff: SkillDiffResult }>(
      `/api/skills/${encodeURIComponent(selectedSlug)}/diff?from=${encodeURIComponent(diffFrom)}&to=${encodeURIComponent(diffTo)}`,
    )
      .then((res) => setDiffResult(res.diff))
      .catch(() => setDiffResult(null))
  }, [selectedSlug, activeTab, diffFrom, diffTo, detail?.versions.length])

  async function handleSaveSkillUpdate(e: FormEvent) {
    e.preventDefault()
    if (!detail) return
    setSavingSkill(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ version: SkillVersionRecord }>('/api/skills', {
        method: 'POST',
        body: {
          name: detail.skill.name,
          description: editDesc,
          instructions: editInstructions,
          reason: editReason.trim() || 'Ręczna edycja w Laboratorium Skilli',
          overwrite: true,
        },
      })
      await loadSkills()
      await loadSkillDetail(detail.skill.slug)
      setFeedback(`Zapisano niezmienną migawkę wersji ${res.version.versionId} dla "${detail.skill.name}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać nowej wersji skilla.')
    } finally {
      setSavingSkill(false)
    }
  }

  async function handleCreateSkill(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    if (!newName.trim() || !newDesc.trim() || !newInstructions.trim()) {
      setError('Wypełnij nazwę, opis oraz instrukcje nowego skilla.')
      return
    }
    try {
      const res = await apiRequest<{ record: SkillRecord; version: SkillVersionRecord }>('/api/skills', {
        method: 'POST',
        body: {
          name: newName.trim(),
          description: newDesc.trim(),
          instructions: newInstructions.trim(),
          reason: 'Utworzenie nowego skilla przez operatora',
          overwrite: false,
        },
      })
      setShowNewSkill(false)
      setNewName('')
      setNewDesc('')
      setNewInstructions('')
      await loadSkills()
      setSelectedSlug(res.record.slug)
      setFeedback(`Utworzono skill "${res.record.name}" (${res.version.versionId}).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd tworzenia skilla.')
    }
  }

  async function handleRollback(targetVersion: string) {
    if (!detail) return
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ version: SkillVersionRecord }>(
        `/api/skills/${encodeURIComponent(detail.skill.slug)}/rollback`,
        {
          method: 'POST',
          body: { targetVersion },
        },
      )
      await loadSkills()
      await loadSkillDetail(detail.skill.slug)
      setFeedback(`Przywrócono treść z ${targetVersion} jako nową audytowalną wersję ${res.version.versionId}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd przywracania wersji.')
    }
  }

  async function handleCreateSuite(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    if (!suiteName.trim() || !suitePrompt.trim()) {
      setError('Podaj nazwę i prompt testowy dla zestawu ewaluacyjnego.')
      return
    }
    try {
      await apiRequest('/api/evals/suites', {
        method: 'POST',
        body: {
          name: suiteName.trim(),
          description: suiteDesc.trim() || suiteName.trim(),
          targetSkillSlug: detail?.skill.slug ?? null,
          prompt: suitePrompt.trim(),
          assertions: [
            {
              kind: assertionKind,
              target: assertionTarget.trim() || '0',
              description: assertionDesc.trim() || `Asercja ${assertionKind}`,
            },
          ],
        },
      })
      setShowNewSuite(false)
      setSuiteName('')
      setSuiteDesc('')
      setSuitePrompt('')
      await loadSkills()
      if (selectedSlug) await loadSkillDetail(selectedSlug)
      setFeedback('Zapisano nowy zestaw testów regresyjnych (EvalSuite).')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć zestawu ewaluacyjnego.')
    }
  }

  async function handleRunSuite(suiteId: string) {
    setRunningSuiteId(suiteId)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ run: { id: string } }>(`/api/evals/suites/${encodeURIComponent(suiteId)}/run`, {
        method: 'POST',
        body: {
          skillVersion: benchmarkVersion === 'latest' ? undefined : benchmarkVersion,
        },
      })
      setFeedback(`Uruchomiono benchmark (${res.run.id}). Wyniki asercji pojawią się automatycznie po zakończeniu procesu.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić zestawu ewaluacyjnego.')
    } finally {
      setRunningSuiteId(null)
    }
  }

  async function handleDeleteSuite(suiteId: string) {
    try {
      await apiRequest(`/api/evals/suites/${encodeURIComponent(suiteId)}`, { method: 'DELETE' })
      await loadSkills()
      if (selectedSlug) await loadSkillDetail(selectedSlug)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd usuwania zestawu.')
    }
  }

  const displayedSuites = detail ? (detail.suites.length > 0 ? detail.suites : allSuites) : allSuites
  const displayedResults = detail ? (detail.results.length > 0 ? detail.results : allResults) : allResults

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Każda zmiana instrukcji <code className="font-mono">SKILL.md</code> tworzy niezmienną migawkę wersji, umożliwiając porównanie diff, rollback, deduplikację między przestrzeniami nazw i testy regresyjne.
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowBenchmarkSuitePanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showBenchmarkSuitePanel
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Automated Benchmarking Suite</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSkillBuilderModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Skill Builder (Live Sandbox)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !showPruningPanel
              setShowPruningPanel(next)
              if (next) void loadPruningReport()
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showPruningPanel
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                : 'bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>
              Skill Pruning ({pruningReport?.clustersCount ?? 0} duplikatów)
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowNewSkill((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showNewSkill ? 'Anuluj nowy skill' : 'Nowy skill'}
          </button>
        </div>
      </div>

      {showBenchmarkSuitePanel && (
        <AutomatedBenchmarkingSuitePanel
          selectedSkillSlug={selectedSlug}
          refreshSignal={refreshSignal}
          onBenchmarkCompleted={(summaryText) => {
            setFeedback(summaryText)
          }}
        />
      )}

      {showPruningPanel && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Automatyczny Skill Pruning — konsolidacja logiki narzędzi między przestrzeniami nazw
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                Przeskanowane skille: {pruningReport?.totalSkillsScanned ?? 0} · Przestrzenie nazw agentów:{' '}
                {pruningReport?.totalNamespacesCount ?? 0} · Wykryte klastry duplikatów:{' '}
                {pruningReport?.clustersCount ?? 0} · Szacowana redukcja kontekstu:{' '}
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  -{pruningReport?.totalEstimatedTokenSavings ?? 0} tok
                </span>
              </p>
            </div>
            <button
              type="button"
              disabled={pruningLoading}
              onClick={() => void loadPruningReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pruningLoading ? 'animate-spin' : ''}`} />
              <span>{pruningLoading ? 'Skanowanie…' : 'Odśwież analizę duplikatów'}</span>
            </button>
          </div>

          {!pruningReport || pruningReport.clusters.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Brak zduplikowanych łańcuchów wywołań narzędziowych pomiędzy przestrzeniami nazw agentów. Gdy pojawią się skille dzielące powtarzalną logikę narzędzi MCP, moduł zaproponuje tutaj wyodrębnienie współdzielonego komponentu biblioteki MCP.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
              {/* Left: Duplicate Tool Logic Clusters Table */}
              <div className="lg:col-span-6 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5">Klaster i Wspólne Narzędzia</th>
                      <th className="px-4 py-2.5">Przestrzenie Nazw</th>
                      <th className="px-4 py-2.5 text-right">Pokrycie</th>
                      <th className="px-4 py-2.5 text-right">Zysk Tokenów</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {pruningReport.clusters.map((cluster) => {
                      const active = cluster.id === selectedClusterId
                      return (
                        <tr
                          key={cluster.id}
                          onClick={() => selectPruningCluster(cluster)}
                          className={`cursor-pointer transition-colors ${
                            active
                              ? 'bg-blue-50/70 dark:bg-blue-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{cluster.title}</p>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {cluster.sharedTools.length > 0
                                ? cluster.sharedTools.join(' · ')
                                : `grupa: ${cluster.primaryToolGroup}`}
                            </p>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {cluster.agentNamespaces.join(' · ')}
                            <span className="block text-slate-400">
                              {cluster.memberSkills.map((m) => m.slug).join(', ')}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                            {cluster.similarityScorePct}%
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                            -{cluster.estimatedTokenSavings} tok
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Right: Consolidation Preview & Action Inspector */}
              <div className="lg:col-span-6 p-4 space-y-4">
                {(() => {
                  const activeCluster =
                    pruningReport.clusters.find((c) => c.id === selectedClusterId) ??
                    pruningReport.clusters[0]
                  if (!activeCluster) return null
                  return (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                        <div>
                          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Konsolidacja do współdzielonego komponentu biblioteki MCP
                          </h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                            Skille źródłowe: {activeCluster.memberSkills.map((m) => `${m.slug} (${m.namespace})`).join(' · ')}
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                          Oszczędność -{activeCluster.estimatedTokenSavings} tok
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block font-medium mb-1">Docelowy slug komponentu MCP</label>
                          <input
                            type="text"
                            value={consolidateName}
                            onChange={(e) => setConsolidateName(e.target.value)}
                            className="w-full px-2.5 py-1.5 font-mono text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">Opis współdzielonego komponentu</label>
                          <input
                            type="text"
                            value={consolidateDesc}
                            onChange={(e) => setConsolidateDesc(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium mb-1">
                          Zsyntetyzowana procedura współdzielona (SKILL.md)
                        </label>
                        <textarea
                          rows={6}
                          value={consolidateInstructions}
                          onChange={(e) => setConsolidateInstructions(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 leading-relaxed"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pruneMembersToggle}
                            onChange={(e) => setPruneMembersToggle(e.target.checked)}
                            className="rounded border-slate-300 dark:border-slate-700"
                          />
                          <span>Zrefaktoruj skille członkowskie (zastąp duplikaty delegacją do biblioteki)</span>
                        </label>

                        <button
                          type="button"
                          disabled={consolidating}
                          onClick={() => void handleConsolidateCluster(activeCluster)}
                          className="px-4 py-2 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {consolidating ? 'Konsolidowanie…' : 'Skonsoliduj do biblioteki MCP'}
                        </button>
                      </div>
                    </>
                  )
                })()}
              </div>
            </div>
          )}
        </section>
      )}

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {showNewSkill && (
        <form
          onSubmit={handleCreateSkill}
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold">Utwórz nowy skill (procedurę agenta)</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="new-skill-name" className="block text-xs font-medium mb-1">Nazwa (slug)</label>
              <input
                id="new-skill-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="np. api-security-review"
                className="w-full px-3 py-2 text-sm font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label htmlFor="new-skill-desc" className="block text-xs font-medium mb-1">Krótki opis (kiedy stosować)</label>
              <input
                id="new-skill-desc"
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Jednozdaniowy opis celu procedury"
                className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div>
            <label htmlFor="new-skill-body" className="block text-xs font-medium mb-1">Instrukcje Markdown</label>
            <textarea
              id="new-skill-body"
              rows={6}
              value={newInstructions}
              onChange={(e) => setNewInstructions(e.target.value)}
              placeholder="# Kroki procedury..."
              className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewSkill(false)}
              className="px-3.5 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              Anuluj
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              Zapisz jako v1
            </button>
          </div>
        </form>
      )}

      {/* Vector Semantic Search Bar */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 className="text-sm font-semibold">Wyszukiwanie semantyczne skilli (podobieństwo wektorowe)</h2>
          </div>
          <button
            type="button"
            disabled={reindexingVectors}
            onClick={() => void handleReindexVectors()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${reindexingVectors ? 'animate-spin' : ''}`} />
            {reindexingVectors ? 'Indeksowanie…' : 'Przeindeksuj wektory'}
          </button>
        </div>

        <form onSubmit={handleSemanticSubmit} className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={semanticQuery}
              onChange={(e) => setSemanticQuery(e.target.value)}
              placeholder='Opisz intencję lub cel agenta, np. "bezpieczny audyt repozytorium i zapis wniosków"…'
              aria-label="Semantyczne wyszukiwanie skilli po intencji"
              className="w-full pl-9 pr-8 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-blue-500"
            />
            {semanticQuery && (
              <button
                type="button"
                aria-label="Wyczyść wyszukiwanie"
                onClick={() => {
                  setSemanticQuery('')
                  setSemanticResult(null)
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={semanticSearching || semanticQuery.trim().length < 2}
            className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {semanticSearching ? 'Dopasowuję wektory…' : 'Szukaj po intencji'}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Przykładowe intencje:</span>
          {[
            'bezpieczny audyt repozytorium i kontrola kodu',
            'migracje bazy danych SQL i plan rollbacku',
            'optymalizacja tokenów i eliminacja powtórzeń narzędzi',
          ].map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => {
                setSemanticQuery(example)
                void runSemanticSearch(example)
              }}
              className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              {example}
            </button>
          ))}
        </div>

        {semanticResult && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                Dopasowania: {semanticResult.hits.length} / {semanticResult.totalSkills} skilli · Silnik wektorowy:{' '}
                <strong className="text-slate-800 dark:text-slate-200">{semanticResult.engine}</strong> ({semanticResult.indexedSkills} zindeksowanych)
              </span>
              <button
                type="button"
                onClick={() => setSemanticResult(null)}
                className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer font-sans"
              >
                Zamknij wyniki
              </button>
            </div>

            {semanticResult.hits.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
                Nie znaleziono skilli o wystarczającym podobieństwie wektorowym dla podanej intencji. Spróbuj opisać zadanie szerszymi pojęciami lub utwórz nowy skill.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                {semanticResult.hits.map((hit) => (
                  <div
                    key={hit.slug}
                    className={`p-3 flex flex-wrap items-start justify-between gap-3 transition-colors ${
                      selectedSlug === hit.slug
                        ? 'bg-blue-50/60 dark:bg-blue-950/25'
                        : 'bg-slate-50/40 dark:bg-[#0B0F17]/60'
                    }`}
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedSlug(hit.slug)}
                          className="text-xs font-semibold font-mono text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                        >
                          {hit.name}
                        </button>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {hit.latestVersion}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                          cosine {hit.similarityPct}% ({hit.similarity.toFixed(2)})
                        </span>
                      </div>
                      <div className="w-40 h-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-blue-600 dark:bg-blue-400"
                          style={{ width: `${Math.max(4, Math.min(100, hit.similarityPct))}%` }}
                        />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {hit.excerpt || hit.description}
                      </p>
                      {(Array.isArray(hit.matchedConcepts) && hit.matchedConcepts.length > 0) ||
                      (Array.isArray(hit.matchedTerms) && hit.matchedTerms.length > 0) ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {Array.isArray(hit.matchedConcepts) && hit.matchedConcepts.length > 0
                            ? `Obszar intencji: ${hit.matchedConcepts.join(', ')}`
                            : ''}
                          {Array.isArray(hit.matchedConcepts) &&
                          hit.matchedConcepts.length > 0 &&
                          Array.isArray(hit.matchedTerms) &&
                          hit.matchedTerms.length > 0
                            ? ' · '
                            : ''}
                          {Array.isArray(hit.matchedTerms) && hit.matchedTerms.length > 0
                            ? `Sygnały: ${hit.matchedTerms.join(', ')}`
                            : ''}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedSlug(hit.slug)}
                        className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Inspekcjonuj
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('dojo')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 cursor-pointer"
                      >
                        Dojo <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Master-Detail Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Skills List */}
        <aside className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold">Biblioteka skilli ({skills.length})</h2>
          </div>
          {loading ? (
            <div className="p-4 space-y-2">
              {[1, 2].map((n) => (
                <div key={n} className="h-14 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : skills.length === 0 ? (
            <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Brak zapisanych skilli. Utwórz pierwszy skill lub zaimportuj go ze źródeł w zakładce Narzędzia i Pliki.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {skills.map((s) => {
                const semHit = semanticResult?.hits.find((h) => h.slug === s.slug)
                return (
                  <button
                    key={s.slug}
                    type="button"
                    onClick={() => setSelectedSlug(s.slug)}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      selectedSlug === s.slug ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold font-mono truncate">{s.name}</span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                        {semHit ? (
                          <span className="text-blue-600 dark:text-blue-400 font-semibold mr-1.5">
                            {semHit.similarityPct}%
                          </span>
                        ) : null}
                        {s.latestVersion ?? 'v1'} · {s.versionCount ?? 1} wer.
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{s.description}</p>
                  </button>
                )
              })}
            </div>
          )}
        </aside>

        {/* Skill Inspector */}
        <div className="lg:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          {!detail ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Wybierz skill z listy po lewej stronie.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-semibold font-mono">{detail.skill.name}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Aktualna wersja: <span className="font-mono">{detail.skill.latestVersion ?? 'v1'}</span> · Autorzy: {(Array.isArray(detail.skill.authors) ? detail.skill.authors.join(', ') : '') || '—'} · Aktualizacja: {formatTimestamp(detail.skill.updatedAt)}
                  </p>
                </div>

                <div className="inline-flex p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setActiveTab('instructions')}
                    className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                      activeTab === 'instructions'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Edycja i Historia ({detail.versions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('diff')}
                    className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                      activeTab === 'diff'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Porównanie wersji (Diff)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('evals')}
                    className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                      activeTab === 'evals'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Benchmarki ({displayedSuites.length})
                  </button>
                </div>
              </div>

              {activeTab === 'instructions' && (
                <div className="space-y-6">
                  <form onSubmit={handleSaveSkillUpdate} className="space-y-3">
                    <div>
                      <label htmlFor="edit-desc" className="block text-xs font-medium mb-1">Opis przeznaczenia</label>
                      <input
                        id="edit-desc"
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-body" className="block text-xs font-medium mb-1">Treść procedury (SKILL.md)</label>
                      <textarea
                        id="edit-body"
                        rows={10}
                        value={editInstructions}
                        onChange={(e) => setEditInstructions(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 leading-relaxed"
                      />
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="flex-1 min-w-[220px]">
                        <label htmlFor="edit-reason" className="block text-xs font-medium mb-1">Uzasadnienie zmiany (zapisywane w historii wersji)</label>
                        <input
                          id="edit-reason"
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          placeholder="Np. dodano weryfikację ścieżek przed edycją"
                          className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingSkill}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingSkill ? 'Zapisywanie…' : 'Zapisz nową wersję'}
                      </button>
                    </div>
                  </form>

                  {/* Immutable Version History */}
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center gap-1.5">
                      <History className="w-4 h-4 text-slate-500" />
                      <h3 className="text-xs font-semibold">Historia niezmiennych migawek wersji</h3>
                    </div>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                      {detail.versions.map((ver, idx) => (
                        <div key={ver.versionId} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-mono font-semibold">
                              {ver.versionId} · hash {ver.contentHash} · {ver.chars} znaków
                              {idx === 0 ? ' (aktywna)' : ''}
                            </p>
                            <p className="text-slate-600 dark:text-slate-400">
                              {ver.reason ?? 'Aktualizacja'} · autor: {ver.author ?? '—'} · {formatTimestamp(ver.createdAt)}
                            </p>
                          </div>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => handleRollback(ver.versionId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Przywróć {ver.versionId}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'diff' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <GitCompare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <label className="flex items-center gap-2">
                      <span className="text-slate-500">Bazowa:</span>
                      <select
                        value={diffFrom}
                        onChange={(e) => setDiffFrom(e.target.value)}
                        className="px-2.5 py-1 font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      >
                        {detail.versions.map((v) => (
                          <option key={v.versionId} value={v.versionId}>{v.versionId}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2">
                      <span className="text-slate-500">Docelowa:</span>
                      <select
                        value={diffTo}
                        onChange={(e) => setDiffTo(e.target.value)}
                        className="px-2.5 py-1 font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      >
                        {detail.versions.map((v) => (
                          <option key={v.versionId} value={v.versionId}>{v.versionId}</option>
                        ))}
                      </select>
                    </label>
                    {diffResult && (
                      <span className="font-mono tabular-nums text-slate-500 ml-auto">
                        <span className="text-emerald-600 dark:text-emerald-400">+{diffResult.addedLines}</span>
                        {' / '}
                        <span className="text-red-600 dark:text-red-400">-{diffResult.removedLines}</span> linii
                      </span>
                    )}
                  </div>

                  {!diffResult ? (
                    <p className="text-xs text-slate-500">Wybierz dwie różne wersje, aby zobaczyć różnice wiersz po wierszu.</p>
                  ) : (
                    <div className="rounded-md border border-slate-200 dark:border-slate-800 overflow-x-auto bg-slate-950 text-slate-100 font-mono text-xs">
                      {diffResult.lines.map((line, i) => (
                        <div
                          key={i}
                          className={`px-3 py-0.5 whitespace-pre-wrap break-words flex gap-3 ${
                            line.type === 'add'
                              ? 'bg-emerald-950/60 text-emerald-200'
                              : line.type === 'remove'
                                ? 'bg-red-950/60 text-red-200'
                                : 'text-slate-400'
                          }`}
                        >
                          <span className="w-8 text-right select-none opacity-60 tabular-nums shrink-0">
                            {line.lineNumberOld ?? ''}
                          </span>
                          <span className="w-8 text-right select-none opacity-60 tabular-nums shrink-0">
                            {line.lineNumberNew ?? ''}
                          </span>
                          <span className="w-3 select-none shrink-0">
                            {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                          </span>
                          <span className="flex-1">{line.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'evals' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-500">Wersja testowana w benchmarku:</span>
                      <select
                        value={benchmarkVersion}
                        onChange={(e) => setBenchmarkVersion(e.target.value)}
                        className="px-2.5 py-1 font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      >
                        <option value="latest">Najnowsza ({detail.skill.latestVersion ?? 'v1'})</option>
                        {detail.versions.map((v) => (
                          <option key={v.versionId} value={v.versionId}>{v.versionId}</option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowNewSuite((v) => !v)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Nowy zestaw asercji
                    </button>
                  </div>

                  {showNewSuite && (
                    <form
                      onSubmit={handleCreateSuite}
                      className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={suiteName}
                          onChange={(e) => setSuiteName(e.target.value)}
                          placeholder="Nazwa benchmarku"
                          className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                        <input
                          type="text"
                          value={suiteDesc}
                          onChange={(e) => setSuiteDesc(e.target.value)}
                          placeholder="Co weryfikuje test?"
                          className="px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={suitePrompt}
                        onChange={(e) => setSuitePrompt(e.target.value)}
                        placeholder="Prompt zadania uruchamianego w benchmarku…"
                        className="w-full px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      />
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <select
                          value={assertionKind}
                          onChange={(e) => setAssertionKind(e.target.value as EvalAssertionKind)}
                          className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        >
                          <option value="no_tool_errors">no_tool_errors</option>
                          <option value="tool_called">tool_called</option>
                          <option value="output_contains">output_contains</option>
                          <option value="output_not_contains">output_not_contains</option>
                          <option value="file_exists">file_exists</option>
                          <option value="max_tokens">max_tokens</option>
                        </select>
                        <input
                          type="text"
                          value={assertionTarget}
                          onChange={(e) => setAssertionTarget(e.target.value)}
                          placeholder="Wartość / cel asercji"
                          className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                        <input
                          type="text"
                          value={assertionDesc}
                          onChange={(e) => setAssertionDesc(e.target.value)}
                          placeholder="Opis kryterium"
                          className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setShowNewSuite(false)} className="px-3 py-1.5 text-xs cursor-pointer">
                          Anuluj
                        </button>
                        <button type="submit" className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white cursor-pointer">
                          Zapisz zestaw
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Suites list */}
                  <div className="space-y-2.5">
                    {displayedSuites.map((suite) => (
                      <div
                        key={suite.id}
                        className="p-4 rounded-md border border-slate-200 dark:border-slate-800 space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h4 className="text-xs font-semibold">{suite.name}</h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{suite.description}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={runningSuiteId === suite.id}
                              onClick={() => handleRunSuite(suite.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              {runningSuiteId === suite.id ? 'Uruchamianie…' : `Uruchom (${benchmarkVersion})`}
                            </button>
                            <button
                              type="button"
                              aria-label={`Usuń zestaw ${suite.name}`}
                              onClick={() => handleDeleteSuite(suite.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        <ul className="text-[11px] font-mono text-slate-500 dark:text-slate-400 space-y-0.5">
                          {suite.assertions.map((a) => (
                            <li key={a.id}>
                              [{a.kind}: {a.target}] — {a.description}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>

                  {/* Historical Eval Results Comparison */}
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <h3 className="text-xs font-semibold">Historia wyników benchmarków (dowody weryfikacji)</h3>
                    {displayedResults.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Brak ukończonych uruchomień benchmarku dla tego skilla. Uruchom powyższy zestaw, aby porównać skuteczność i koszt tokenów między wersjami.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                        {displayedResults.map((res) => (
                          <div key={res.id} className="p-3.5 space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 font-mono">
                                {res.passed ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                ) : (
                                  <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                                )}
                                <span className="font-semibold">
                                  {res.passed ? 'ZALICZONY' : 'NIEZALICZONY'} ({res.passedAssertions}/{res.totalAssertions})
                                </span>
                                <span className="text-slate-500">
                                  · wersja {res.skillVersion ?? 'latest'} · {res.tokensUsed} tok · {res.durationMs} ms
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => onNavigate('dojo', res.runId)}
                                className="text-blue-600 dark:text-blue-400 hover:underline font-mono cursor-pointer"
                              >
                                Proces {res.runId}
                              </button>
                            </div>
                            <div className="space-y-1 pl-6 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {res.assertionOutcomes.map((o) => (
                                <p key={o.assertionId}>
                                  [{o.passed ? 'PASS' : 'FAIL'}] {o.description} — {o.evidence}
                                </p>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <SkillBuilderModal
        isOpen={showSkillBuilderModal}
        onClose={() => setShowSkillBuilderModal(false)}
        onSkillCommitted={(committedSlug) => {
          void loadSkills()
          setSelectedSlug(committedSlug)
          setFeedback(
            `Zweryfikowano parametry w żywej piaskownicy i zapisano umiejętność "${committedSlug}" w SkillStore.`,
          )
        }}
      />
    </div>
  )
}
