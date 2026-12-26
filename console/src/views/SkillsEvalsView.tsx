import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { ROUTE_TABS, type SkillTabId } from '../lib/view-tabs'
import { useUrlTab } from '../lib/view-state'
import {
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  GitBranch,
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
import { lazy, Suspense, type FormEvent, useCallback, useEffect, useState } from 'react'

import { AutomatedBenchmarkingSuitePanel } from '../components/AutomatedBenchmarkingSuitePanel'
import { SkillBuilderModal } from '../components/SkillBuilderModal'

const SkillRepoImportPanel = lazy(() => import('../components/SkillRepoImportPanel'))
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

  // The open tab lives in `?tab=`; a click replaces the URL, so Back stays on
  // the route rather than walking through tabs.
  const [activeTab, setActiveTab] = useUrlTab<SkillTabId>(ROUTE_TABS['skills-evals'], 'instructions')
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
  const [assertionDesc, setAssertionDesc] = useState(__t('brak-bledow-narzedziowych-w-trakcie-2u5agy'))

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
  const [showRepoImportPanel, setShowRepoImportPanel] = useState(false)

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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przeanalizowac-duplikatow-8qc8s9'))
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
      setError(err instanceof Error ? err.message : __t('blad-ladowania-biblioteki-skilli-1eq9uy'))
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
        __t('skonsolidowano-wspolna-logike-narzedzi-do-g9wcr1', { 0: res.sharedSkill.slug, 1: res.sharedSkill.versionId, 2: res.refactoredMembers.length, 3: res.totalSavedTokens }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-konsolidacji-klastra-skilli-sl3irk'))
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
      setError(err instanceof Error ? err.message : __t('blad-wyszukiwania-semantycznego-skilli-fbev93'))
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
        __t('zindeksowano-wektory-dla-0-1-74evi0', { 0: res.indexedCount, 1: res.totalSkills, 2: res.engine }),
      )
      if (semanticQuery.trim().length >= 2) {
        await runSemanticSearch(semanticQuery)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przeindeksowac-wektorow-hhhpt0'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-odczytac-szczegolow-dtww6r'))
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
          reason: editReason.trim() || __t('reczna-edycja-w-laboratorium-skilli-bey308'),
          overwrite: true,
        },
      })
      await loadSkills()
      await loadSkillDetail(detail.skill.slug)
      setFeedback(__t('zapisano-niezmienna-migawke-wersji-0-s0t2q1', { 0: res.version.versionId, 1: detail.skill.name }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-nowej-d5n545'))
    } finally {
      setSavingSkill(false)
    }
  }

  async function handleCreateSkill(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    if (!newName.trim() || !newDesc.trim() || !newInstructions.trim()) {
      setError(__t('wypelnij-nazwe-opis-oraz-instrukcje-x12jca'))
      return
    }
    try {
      const res = await apiRequest<{ record: SkillRecord; version: SkillVersionRecord }>('/api/skills', {
        method: 'POST',
        body: {
          name: newName.trim(),
          description: newDesc.trim(),
          instructions: newInstructions.trim(),
          reason: __t('utworzenie-nowego-skilla-przez-operatora-633jek'),
          overwrite: false,
        },
      })
      setShowNewSkill(false)
      setNewName('')
      setNewDesc('')
      setNewInstructions('')
      await loadSkills()
      setSelectedSlug(res.record.slug)
      setFeedback(__t('utworzono-skill-0-1-wh5bol', { 0: res.record.name, 1: res.version.versionId }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-tworzenia-skilla-9m608l'))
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
      setFeedback(__t('przywrocono-tresc-z-0-jako-5n1x1g', { 0: targetVersion, 1: res.version.versionId }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-przywracania-wersji-lmbwvz'))
    }
  }

  async function handleCreateSuite(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    if (!suiteName.trim() || !suitePrompt.trim()) {
      setError(__t('podaj-nazwe-i-prompt-testowy-kp2mxw'))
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
      setFeedback(__t('zapisano-nowy-zestaw-testow-regresyjnych-8ktrbh'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-zestawu-n0kr6b'))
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
      setFeedback(__t('uruchomiono-benchmark-0-wyniki-asercji-xjw37v', { 0: res.run.id }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-zestawu-415kfn'))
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
      setError(err instanceof Error ? err.message : __t('blad-usuwania-zestawu-e0ow2e'))
    }
  }

  const displayedSuites = detail ? (detail.suites.length > 0 ? detail.suites : allSuites) : allSuites
  const displayedResults = detail ? (detail.results.length > 0 ? detail.results : allResults) : allResults

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-ink">
          {__t('kazda-zmiana-instrukcji-qnz1cw')}{' '}<code className="font-mono">SKILL.md</code> {__t('tworzy-niezmienna-migawke-wersji-umozliwiajac-r415u9')}{' '}</p>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBenchmarkSuitePanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showBenchmarkSuitePanel
                ? 'bg-accent text-on-accent border-accent'
                : 'bg-surface text-ink border-line hover:bg-raised'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{__t('automated-benchmarking-suite-0vy8p6')}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSkillBuilderModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-ok/40 bg-ok/10 text-ink hover:bg-ok/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>{__t('skill-builder-live-sandbox-k2dwg7')}</span>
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
                ? 'bg-raised text-ink border-line-strong'
                : 'bg-surface text-ink border-line hover:bg-raised'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>
              {__t('r130.skillPruningPrefix')}{pruningReport?.clustersCount ?? 0} {__t('duplikatow-pccwwg')}{' '}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowRepoImportPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showRepoImportPanel
                ? 'bg-raised text-ink border-line-strong'
                : 'bg-surface text-ink border-line hover:bg-raised'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>{__t('wave17.repo.toggle')}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowNewSkill((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showNewSkill ? __t('anuluj-nowy-skill-g4ifry') : __t('nowy-skill-nhor3b')}
          </button>
        </div>
      </div>

      {showRepoImportPanel && (
        <Suspense fallback={null}>
          <SkillRepoImportPanel
            refreshSignal={refreshSignal}
            onInstalled={(slug, message) => {
              void loadSkills()
              setSelectedSlug(slug)
              setFeedback(message)
            }}
          />
        </Suspense>
      )}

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
        <section className="bg-surface border border-line rounded-lg overflow-hidden">
          <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                {__t('automatyczny-skill-pruning-konsolidacja-logiki-5gpx4w')}</h2>
              <p className="text-xs text-muted-ink mt-0.5 font-mono tabular-nums">
                {__t('przeskanowane-skille-seglxv')}{' '}{pruningReport?.totalSkillsScanned ?? 0} {__t('przestrzenie-nazw-agentow-drdrli')}{' '}
                {pruningReport?.totalNamespacesCount ?? 0} {__t('wykryte-klastry-duplikatow-ijkzdb')}{' '}
                {pruningReport?.clustersCount ?? 0} {__t('szacowana-redukcja-kontekstu-4tvdc6')}{' '}
                <span className="text-ok font-semibold">
                  -{pruningReport?.totalEstimatedTokenSavings ?? 0} tok
                </span>
              </p>
            </div>
            <button
              type="button"
              disabled={pruningLoading}
              onClick={() => void loadPruningReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pruningLoading ? 'animate-spin' : ''}`} />
              <span>{pruningLoading ? __t('skanowanie-gh7icb') : __t('odswiez-analize-duplikatow-gnfjka')}</span>
            </button>
          </div>

          {!pruningReport || pruningReport.clusters.length === 0 ? (
            <div className="p-6 text-xs text-muted-ink">
              {__t('brak-zduplikowanych-lancuchow-wywolan-narzedziow-aj5fhn')}</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-line">
              {/* Left: Duplicate Tool Logic Clusters Table */}
              <div tabIndex={0} className="lg:col-span-6 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                    <tr>
                      <th className="px-4 py-2.5">{__t('klaster-i-wspolne-narzedzia-u7wy72')}</th>
                      <th className="px-4 py-2.5">{__t('przestrzenie-nazw-jhn4iq')}</th>
                      <th className="px-4 py-2.5 text-right">{__t('pokrycie-2a1wjz')}</th>
                      <th className="px-4 py-2.5 text-right">{__t('zysk-tokenow-1ivhkl')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pruningReport.clusters.map((cluster) => {
                      const active = cluster.id === selectedClusterId
                      return (
                        <tr
                          key={cluster.id}
                          onClick={() => selectPruningCluster(cluster)}
                          className={`cursor-pointer transition-colors ${
                            active
                              ? 'bg-accent-soft/70'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-ink">{cluster.title}</p>
                            <p className="font-mono text-xs text-muted-ink mt-0.5">
                              {cluster.sharedTools.length > 0
                                ? cluster.sharedTools.join(' · ')
                                : __t('grupa-0-m19ows', { 0: cluster.primaryToolGroup })}
                            </p>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-ink">
                            {cluster.agentNamespaces.join(' · ')}
                            <span className="block text-muted-ink">
                              {cluster.memberSkills.map((m) => m.slug).join(', ')}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-accent">
                            {cluster.similarityScorePct}%
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-ok">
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
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
                        <div>
                          <h3 className="text-xs font-semibold text-ink">
                            {__t('konsolidacja-do-wspoldzielonego-komponentu-bibli-05yy4z')}</h3>
                          <p className="text-xs text-muted-ink font-mono tabular-nums mt-0.5">
                            {__t('skille-zrodlowe-vhbqwn')}{' '}{activeCluster.memberSkills.map((m) => `${m.slug} (${m.namespace})`).join(' · ')}
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums font-semibold text-ok">
                          {__t('oszczednosc-4ejejp')}{activeCluster.estimatedTokenSavings} tok
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block font-medium mb-1">{__t('docelowy-slug-komponentu-mcp-1eucvu')}</label>
                          <input aria-label={__t('docelowy-slug-komponentu-mcp-1eucvu')}
                            type="text"
                            value={consolidateName}
                            onChange={(e) => setConsolidateName(e.target.value)}
                            className="w-full px-2.5 py-1.5 font-mono text-xs rounded-md bg-raised border border-line"
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">{__t('opis-wspoldzielonego-komponentu-lyjf8r')}</label>
                          <input aria-label={__t('opis-wspoldzielonego-komponentu-lyjf8r')}
                            type="text"
                            value={consolidateDesc}
                            onChange={(e) => setConsolidateDesc(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium mb-1">
                          {__t('zsyntetyzowana-procedura-wspoldzielona-skill-md-dvs0y0')}</label>
                        <textarea aria-label={__t('zsyntetyzowana-procedura-wspoldzielona-skill-md-dvs0y0')}
                          rows={6}
                          value={consolidateInstructions}
                          onChange={(e) => setConsolidateInstructions(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line leading-relaxed"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pruneMembersToggle}
                            onChange={(e) => setPruneMembersToggle(e.target.checked)}
                            className="rounded border-line"
                          />
                          <span>{__t('zrefaktoruj-skille-czlonkowskie-zastap-duplikaty-tclddd')}</span>
                        </label>

                        <button
                          type="button"
                          disabled={consolidating}
                          onClick={() => void handleConsolidateCluster(activeCluster)}
                          className="px-4 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {consolidating ? 'Konsolidowanie…' : __t('skonsoliduj-do-biblioteki-mcp-81p22t')}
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
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadSkills()}
        />
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      {showNewSkill && (
        <form
          onSubmit={handleCreateSkill}
          className="bg-surface border border-line rounded-lg p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold">{__t('utworz-nowy-skill-procedure-agenta-y005oa')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="new-skill-name" className="block text-xs font-medium mb-1">{__t('nazwa-slug-52o85c')}</label>
              <input aria-label={__t('nazwa-slug-52o85c')}
                id="new-skill-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={__t('r130.example', { example: 'api-security-review' })}
                className="w-full px-3 py-2 text-sm font-mono rounded-md bg-raised border border-line"
              />
            </div>
            <div>
              <label htmlFor="new-skill-desc" className="block text-xs font-medium mb-1">{__t('krotki-opis-kiedy-stosowac-08o1co')}</label>
              <input aria-label={__t('krotki-opis-kiedy-stosowac-08o1co')}
                id="new-skill-desc"
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder={__t('jednozdaniowy-opis-celu-procedury-88h5ax')}
                className="w-full px-3 py-2 text-sm rounded-md bg-raised border border-line"
              />
            </div>
          </div>
          <div>
            <label htmlFor="new-skill-body" className="block text-xs font-medium mb-1">{__t('instrukcje-markdown-hlz9jw')}</label>
            <textarea aria-label={__t('instrukcje-markdown-hlz9jw')}
              id="new-skill-body"
              rows={6}
              value={newInstructions}
              onChange={(e) => setNewInstructions(e.target.value)}
              placeholder={__t('r130.procedureStepsPlaceholder')}
              className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewSkill(false)}
              className="px-3.5 py-2 text-xs rounded-md border border-line cursor-pointer"
            >
              {__t('anuluj-kr93jw')}</button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              {__t('zapisz-jako-v1-vaaq3e')}</button>
          </div>
        </form>
      )}

      {/* Vector Semantic Search Bar */}
      <section className="bg-surface border border-line rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-semibold">{__t('wyszukiwanie-semantyczne-skilli-podobienstwo-wek-iz193z')}</h2>
          </div>
          <button
            type="button"
            disabled={reindexingVectors}
            onClick={() => void handleReindexVectors()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${reindexingVectors ? 'animate-spin' : ''}`} />
            {reindexingVectors ? __t('indeksowanie-vzq1te') : __t('przeindeksuj-wektory-egl8te')}
          </button>
        </div>

        <form onSubmit={handleSemanticSubmit} className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-muted-ink absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={semanticQuery}
              onChange={(e) => setSemanticQuery(e.target.value)}
              placeholder={__t('opisz-intencje-lub-cel-agenta-8gp4j9')}
              aria-label={__t('semantyczne-wyszukiwanie-skilli-po-intencji-op2hm9')}
              className="w-full pl-9 pr-8 py-2 text-sm rounded-md bg-raised border border-line focus:outline-none focus:border-accent"
            />
            {semanticQuery && (
              <button
                type="button"
                aria-label={__t('wyczysc-wyszukiwanie-k3rxvb')}
                onClick={() => {
                  setSemanticQuery('')
                  setSemanticResult(null)
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-ink hover:text-ink cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={semanticSearching || semanticQuery.trim().length < 2}
            className="px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            {semanticSearching ? __t('dopasowuje-wektory-jzcket') : __t('szukaj-po-intencji-396b9m')}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-ink">
          <span>{__t('przykladowe-intencje-m88eir')}</span>
          {[
            __t('bezpieczny-audyt-repozytorium-i-kontrola-s9a2o0'),
            __t('migracje-bazy-danych-sql-i-hc4703'),
            __t('optymalizacja-tokenow-i-eliminacja-powtorzen-nah5a7'),
          ].map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => {
                setSemanticQuery(example)
                void runSemanticSearch(example)
              }}
              className="px-2 py-0.5 rounded border border-line text-ink hover:border-accent hover:text-accent transition-colors cursor-pointer"
            >
              {example}
            </button>
          ))}
        </div>

        {semanticResult && (
          <div className="pt-3 border-t border-line space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-muted-ink">
              <span>
                {__t('dopasowania-g6hcc7')}{' '}{semanticResult.hits.length} / {semanticResult.totalSkills} {__t('skilli-silnik-wektorowy-i92i2p')}{' '}
                <strong className="text-ink">{semanticResult.engine}</strong> ({__t('r130.indexedCount', { count: semanticResult.indexedSkills })})
              </span>
              <button
                type="button"
                onClick={() => setSemanticResult(null)}
                className="text-muted-ink hover:text-ink underline cursor-pointer font-sans"
              >
                {__t('zamknij-wyniki-euu1u2')}</button>
            </div>

            {semanticResult.hits.length === 0 ? (
              <p className="text-xs text-muted-ink py-1">
                {__t('nie-znaleziono-skilli-o-wystarczajacym-cr2inm')}</p>
            ) : (
              <div className="divide-y divide-line border border-line rounded-md overflow-hidden">
                {semanticResult.hits.map((hit) => (
                  <div
                    key={hit.slug}
                    className={`p-3 flex flex-wrap items-start justify-between gap-3 transition-colors ${
                      selectedSlug === hit.slug
                        ? 'bg-accent-soft/60'
                        : 'bg-raised/40'
                    }`}
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedSlug(hit.slug)}
                          className="text-xs font-semibold font-mono text-ink hover:text-accent cursor-pointer"
                        >
                          {hit.name}
                        </button>
                        <span className="text-xs font-mono tabular-nums text-muted-ink">
                          {hit.latestVersion}
                        </span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-accent">
                          cosine {hit.similarityPct}% ({hit.similarity.toFixed(2)})
                        </span>
                      </div>
                      <div className="w-40 h-1 rounded-full bg-raised overflow-hidden">
                        <div
                          className="h-full bg-accent"
                          style={{ width: `${Math.max(4, Math.min(100, hit.similarityPct))}%` }}
                        />
                      </div>
                      <p className="text-xs text-ink line-clamp-2">
                        {hit.excerpt || hit.description}
                      </p>
                      {(Array.isArray(hit.matchedConcepts) && hit.matchedConcepts.length > 0) ||
                      (Array.isArray(hit.matchedTerms) && hit.matchedTerms.length > 0) ? (
                        <p className="text-xs text-muted-ink">
                          {Array.isArray(hit.matchedConcepts) && hit.matchedConcepts.length > 0
                            ? __t('obszar-intencji-0-8uzo78', { 0: hit.matchedConcepts.join(', ') })
                            : ''}
                          {Array.isArray(hit.matchedConcepts) &&
                          hit.matchedConcepts.length > 0 &&
                          Array.isArray(hit.matchedTerms) &&
                          hit.matchedTerms.length > 0
                            ? ' · '
                            : ''}
                          {Array.isArray(hit.matchedTerms) && hit.matchedTerms.length > 0
                            ? __t('sygnaly-0-qu2v56', { 0: hit.matchedTerms.join(', ') })
                            : ''}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedSlug(hit.slug)}
                        className="px-2.5 py-1 text-xs font-medium rounded border border-line hover:bg-raised cursor-pointer"
                      >
                        {__t('inspekcjonuj-isz2c6')}</button>
                      <button
                        type="button"
                        onClick={() => onNavigate('dojo')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded text-ink hover:bg-accent-soft cursor-pointer"
                      >
                        {__t('dojo-9gr4pb')}{' '}<ArrowUpRight className="w-3 h-3" />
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
        <div className="lg:col-span-4 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-4 py-3.5 border-b border-line">
            <h2 className="text-sm font-semibold">{__t('biblioteka-skilli-7n7g3f')}{skills.length})</h2>
            <a className="text-xs text-accent underline" href="?view=workspace&tab=sources">{__t('przegladaj-katalog-zrb9eg')} · skills.sh / Anthropic</a>
          </div>
          {loading ? (
            <div className="p-4 space-y-2">
              {[1, 2].map((n) => (
                <div key={n} className="h-14 rounded bg-raised animate-pulse" />
              ))}
            </div>
          ) : skills.length === 0 ? (
            <div className="p-5 text-xs text-muted-ink">
              {__t('brak-zapisanych-skilli-utworz-pierwszy-1rfkjp')}</div>
          ) : (
            <div className="divide-y divide-line">
              {skills.map((s) => {
                const semHit = semanticResult?.hits.find((h) => h.slug === s.slug)
                return (
                  <button
                    key={s.slug}
                    type="button"
                    onClick={() => setSelectedSlug(s.slug)}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      selectedSlug === s.slug ? 'bg-accent-soft/70' : 'hover:bg-raised'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold font-mono truncate" title={s.name}>{s.name}</span>
                      <span className="text-xs font-mono tabular-nums text-muted-ink shrink-0">
                        {semHit ? (
                          <span className="text-accent font-semibold mr-1.5">
                            {semHit.similarityPct}%
                          </span>
                        ) : null}
                        {s.latestVersion ?? 'v1'} · {s.versionCount ?? 1} wer.
                      </span>
                    </div>
                    <p className="text-xs text-muted-ink mt-1 line-clamp-2">{s.description}</p>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Skill Inspector */}
        <div className="lg:col-span-8 bg-surface border border-line rounded-lg p-5 space-y-5">
          {!detail ? (
            <p className="text-sm text-muted-ink">{__t('wybierz-skill-z-listy-po-v3iflr')}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-line">
                <div>
                  <h2 className="text-base font-semibold font-mono">{detail.skill.name}</h2>
                  <p className="text-xs text-muted-ink mt-0.5">
                    {__t('aktualna-wersja-o4gauy')}{' '}<span className="font-mono">{detail.skill.latestVersion ?? 'v1'}</span> · {__t('r130.authors')} {(Array.isArray(detail.skill.authors) ? detail.skill.authors.join(', ') : '') || '—'} {__t('aktualizacja-vduxt0')}{' '}{formatTimestamp(detail.skill.updatedAt)}
                  </p>
                </div>

                <div className="inline-flex p-1 rounded-md bg-raised border border-line">
                  <button
                    type="button"
                    onClick={() => setActiveTab('instructions')}
                    className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                      activeTab === 'instructions'
                        ? 'bg-surface text-ink'
                        : 'text-ink'
                    }`}
                  >
                    {__t('edycja-i-historia-k0ytep')}{detail.versions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('diff')}
                    className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                      activeTab === 'diff'
                        ? 'bg-surface text-ink'
                        : 'text-ink'
                    }`}
                  >
                    {__t('porownanie-wersji-diff-5m79cj')}</button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('evals')}
                    className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                      activeTab === 'evals'
                        ? 'bg-surface text-ink'
                        : 'text-ink'
                    }`}
                  >
                    {__t('benchmarki-s3gywv')}{displayedSuites.length})
                  </button>
                </div>
              </div>

              {activeTab === 'instructions' && (
                <div className="space-y-6">
                  <form onSubmit={handleSaveSkillUpdate} className="space-y-3">
                    <div>
                      <label htmlFor="edit-desc" className="block text-xs font-medium mb-1">{__t('opis-przeznaczenia-rz3bd8')}</label>
                      <input aria-label={__t('opis-przeznaczenia-rz3bd8')}
                        id="edit-desc"
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-body" className="block text-xs font-medium mb-1">{__t('tresc-procedury-skill-md-2xwne0')}</label>
                      <textarea aria-label={__t('tresc-procedury-skill-md-2xwne0')}
                        id="edit-body"
                        rows={10}
                        value={editInstructions}
                        onChange={(e) => setEditInstructions(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line leading-relaxed"
                      />
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="flex-1 min-w-[220px]">
                        <label htmlFor="edit-reason" className="block text-xs font-medium mb-1">{__t('uzasadnienie-zmiany-zapisywane-w-historii-ebc3sx')}</label>
                        <input aria-label={__t('uzasadnienie-zmiany-zapisywane-w-historii-ebc3sx')}
                          id="edit-reason"
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          placeholder={__t('np-dodano-weryfikacje-sciezek-przed-oe671j')}
                          className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingSkill}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingSkill ? __t('zapisywanie-ara9b5') : __t('zapisz-nowa-wersje-2fqi5p')}
                      </button>
                    </div>
                  </form>

                  {/* Immutable Version History */}
                  <div className="pt-4 border-t border-line space-y-2.5">
                    <div className="flex items-center gap-1.5">
                      <History className="w-4 h-4 text-muted-ink" />
                      <h3 className="text-xs font-semibold">{__t('historia-niezmiennych-migawek-wersji-ttxx0m')}</h3>
                    </div>
                    <div className="divide-y divide-line border border-line rounded-md">
                      {detail.versions.map((ver, idx) => (
                        <div key={ver.versionId} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-mono font-semibold">
                              {ver.versionId} · hash {ver.contentHash} · {ver.chars} {__t('znakow-0rdmrv')}{' '}{idx === 0 ? __t('aktywna-eb7ell') : ''}
                            </p>
                            <p className="text-ink">
                              {ver.reason ?? __t('aktualizacja-amqm1x')} {__t('autor-7nykol')}{' '}{ver.author ?? '—'} · {formatTimestamp(ver.createdAt)}
                            </p>
                          </div>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => handleRollback(ver.versionId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> {__t('przywroc-895aqh')}{' '}{ver.versionId}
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
                    <GitCompare className="w-4 h-4 text-accent" />
                    <label className="flex items-center gap-2">
                      <span className="text-muted-ink">{__t('bazowa-tj79bf')}</span>
                      <select
                        value={diffFrom}
                        onChange={(e) => setDiffFrom(e.target.value)}
                        className="px-2.5 py-1 font-mono rounded-md bg-raised border border-line"
                      >
                        {detail.versions.map((v) => (
                          <option key={v.versionId} value={v.versionId}>{v.versionId}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2">
                      <span className="text-muted-ink">{__t('docelowa-tt0ltl')}</span>
                      <select
                        value={diffTo}
                        onChange={(e) => setDiffTo(e.target.value)}
                        className="px-2.5 py-1 font-mono rounded-md bg-raised border border-line"
                      >
                        {detail.versions.map((v) => (
                          <option key={v.versionId} value={v.versionId}>{v.versionId}</option>
                        ))}
                      </select>
                    </label>
                    {diffResult && (
                      <span className="font-mono tabular-nums text-muted-ink ml-auto">
                        <span className="text-ok">+{diffResult.addedLines}</span>
                        {' / '}
                        <span className="text-danger">-{diffResult.removedLines}</span> {__t('linii-mrcf8e')}{' '}</span>
                    )}
                  </div>

                  {!diffResult ? (
                    <p className="text-xs text-muted-ink">{__t('wybierz-dwie-rozne-wersje-aby-gzcszv')}</p>
                  ) : (
                    <div tabIndex={0} className="rounded-md border border-line overflow-x-auto bg-raised text-ink font-mono text-xs">
                      {diffResult.lines.map((line, i) => (
                        <div
                          key={i}
                          className={`px-3 py-0.5 whitespace-pre-wrap break-words flex gap-3 ${
                            line.type === 'add'
                              ? 'bg-ok/80 text-ok'
                              : line.type === 'remove'
                                ? 'bg-danger/80 text-danger'
                                : 'text-muted-ink'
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
                      <span className="text-muted-ink">{__t('wersja-testowana-w-benchmarku-4c7qdi')}</span>
                      <select
                        value={benchmarkVersion}
                        onChange={(e) => setBenchmarkVersion(e.target.value)}
                        className="px-2.5 py-1 font-mono rounded-md bg-raised border border-line"
                      >
                        <option value="latest">{__t('najnowsza-xkqylm')}{detail.skill.latestVersion ?? 'v1'})</option>
                        {detail.versions.map((v) => (
                          <option key={v.versionId} value={v.versionId}>{v.versionId}</option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowNewSuite((v) => !v)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> {__t('nowy-zestaw-asercji-oasi9l')}{' '}</button>
                  </div>

                  {showNewSuite && (
                    <form
                      onSubmit={handleCreateSuite}
                      className="p-4 rounded-md bg-raised border border-line space-y-3"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={suiteName}
                          onChange={(e) => setSuiteName(e.target.value)}
                          placeholder={__t('nazwa-benchmarku-qc26v0')}
                          className="px-3 py-1.5 text-xs rounded-md bg-surface border border-line"
                        />
                        <input
                          type="text"
                          value={suiteDesc}
                          onChange={(e) => setSuiteDesc(e.target.value)}
                          placeholder={__t('co-weryfikuje-test-afy051')}
                          className="px-3 py-1.5 text-xs rounded-md bg-surface border border-line"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={suitePrompt}
                        onChange={(e) => setSuitePrompt(e.target.value)}
                        placeholder={__t('prompt-zadania-uruchamianego-w-benchmarku-8n4nb6')}
                        className="w-full px-3 py-1.5 text-xs rounded-md bg-surface border border-line"
                      />
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <select
                          value={assertionKind}
                          onChange={(e) => setAssertionKind(e.target.value as EvalAssertionKind)}
                          className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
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
                          placeholder={__t('wartosc-cel-asercji-lp81ny')}
                          className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                        />
                        <input
                          type="text"
                          value={assertionDesc}
                          onChange={(e) => setAssertionDesc(e.target.value)}
                          placeholder={__t('opis-kryterium-8ve46u')}
                          className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setShowNewSuite(false)} className="px-3 py-1.5 text-xs cursor-pointer">
                          {__t('anuluj-kr93jw')}</button>
                        <button type="submit" className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent cursor-pointer">
                          {__t('zapisz-zestaw-wskwnc')}</button>
                      </div>
                    </form>
                  )}

                  {/* Suites list */}
                  <div className="space-y-2.5">
                    {displayedSuites.map((suite) => (
                      <div
                        key={suite.id}
                        className="p-4 rounded-md border border-line space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h4 className="text-xs font-semibold">{suite.name}</h4>
                            <p className="text-xs text-muted-ink mt-0.5">{suite.description}</p>
                          </div>
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={runningSuiteId === suite.id}
                              onClick={() => handleRunSuite(suite.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              {runningSuiteId === suite.id ? __t('uruchamianie-1rqxaw') : __t('uruchom-0-0iezer', { 0: benchmarkVersion })}
                            </button>
                            <button
                              type="button"
                              aria-label={__t('usun-zestaw-0-xy50pg', { 0: suite.name })}
                              onClick={() => handleDeleteSuite(suite.id)}
                              className="p-1.5 text-muted-ink hover:text-danger cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        <ul className="text-xs font-mono text-muted-ink space-y-0.5">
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
                  <div className="pt-3 border-t border-line space-y-2">
                    <h3 className="text-xs font-semibold">{__t('historia-wynikow-benchmarkow-dowody-weryfikacji-s02wt2')}</h3>
                    {displayedResults.length === 0 ? (
                      <p className="text-xs text-muted-ink">
                        {__t('brak-ukonczonych-uruchomien-benchmarku-dla-7f8nv1')}</p>
                    ) : (
                      <div className="divide-y divide-line border border-line rounded-md">
                        {displayedResults.map((res) => (
                          <div key={res.id} className="p-3.5 space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 font-mono">
                                {res.passed ? (
                                  <CheckCircle2 className="w-4 h-4 text-ok shrink-0" />
                                ) : (
                                  <XCircle className="w-4 h-4 text-danger shrink-0" />
                                )}
                                <span className="font-semibold">
                                  {res.passed ? 'ZALICZONY' : 'NIEZALICZONY'} ({res.passedAssertions}/{res.totalAssertions})
                                </span>
                                <span className="text-muted-ink">
                                  {__t('wersja-0lmw6c')}{' '}{res.skillVersion ?? 'latest'} · {res.tokensUsed} tok · {res.durationMs} ms
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => onNavigate('dojo', res.runId)}
                                className="text-accent hover:underline font-mono cursor-pointer"
                              >
                                {__t('proces-r71ryl')}{' '}{res.runId}
                              </button>
                            </div>
                            <div className="space-y-1 pl-6 text-xs font-mono text-muted-ink">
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
            __t('zweryfikowano-parametry-w-zywej-piaskownicy-7zklqx', { 0: committedSlug }),
          )
        }}
      />
    </div>
  )
}
