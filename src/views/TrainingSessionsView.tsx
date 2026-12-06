import * as d3 from 'd3'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileDiff,
  GitCommit,
  GraduationCap,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  NavSection,
  SkillDiffResult,
  SkillEvolutionCheckpoint,
  TrainingSessionsOverviewResponse,
  TrainingSessionSummary,
} from '../types'

interface TrainingSessionsViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

const FAILURE_CATEGORY_LABELS: Record<SkillEvolutionCheckpoint['failureCategory'], string> = {
  budget_steps_exceeded: 'Przekroczony limit kroków (maxSteps)',
  budget_tokens_exceeded: 'Przekroczony budżet tokenów',
  timeout_exceeded: 'Przekroczony czas wykonania (timeout)',
  missing_tool_group: 'Brakująca grupa narzędzi MCP',
  tool_argument_error: 'Błąd argumentów wywołania narzędzia',
  hallucinated_path: 'Nieistniejąca ścieżka pliku (ENOENT)',
  policy_rejection: 'Odrzucenie przez Bramkę Zgód',
}

export function TrainingSessionsView({ refreshSignal, onNavigate }: TrainingSessionsViewProps) {
  const [data, setData] = useState<TrainingSessionsOverviewResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string | null>(null)
  const [selectedCheckpointId, setSelectedCheckpointId] = useState<string | null>(null)

  // Lazy-loaded SKILL.md diff for selected checkpoint
  const [skillDiff, setSkillDiff] = useState<SkillDiffResult | null>(null)
  const [loadingDiff, setLoadingDiff] = useState(false)
  const [showSkillDiff, setShowSkillDiff] = useState(true)

  // Record new checkpoint form state
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [formSkillSlug, setFormSkillSlug] = useState('workspace-audit-protocol')
  const [formTitle, setFormTitle] = useState('')
  const [formFailureCategory, setFormFailureCategory] =
    useState<SkillEvolutionCheckpoint['failureCategory']>('budget_steps_exceeded')
  const [formSymptom, setFormSymptom] = useState('')
  const [formRootCause, setFormRootCause] = useState('')
  const [formBeforeMaxSteps, setFormBeforeMaxSteps] = useState(8)
  const [formAfterMaxSteps, setFormAfterMaxSteps] = useState(5)
  const [formBeforeBudget, setFormBeforeBudget] = useState(14000)
  const [formAfterBudget, setFormAfterBudget] = useState(8000)
  const [formBeforeDuration, setFormBeforeDuration] = useState(60000)
  const [formAfterDuration, setFormAfterDuration] = useState(35000)
  const [formBeforeTools, setFormBeforeTools] = useState('environment, files, memory')
  const [formAfterTools, setFormAfterTools] = useState('environment, files, memory, graph, rag')
  const [formFromVersion, setFormFromVersion] = useState('v1')
  const [formToVersion, setFormToVersion] = useState('v2')
  const [formSuccessBefore, setFormSuccessBefore] = useState(50)
  const [formSuccessAfter, setFormSuccessAfter] = useState(95)
  const [formTokensBefore, setFormTokensBefore] = useState(6400)
  const [formTokensAfter, setFormTokensAfter] = useState(3100)
  const [creating, setCreating] = useState(false)

  const loadSessions = useCallback(async () => {
    try {
      const res = await apiRequest<TrainingSessionsOverviewResponse>('/api/training/sessions')
      setData(res)
      setError(null)
      setSelectedSkillSlug((prev) => {
        if (prev && res.sessions.some((s) => s.skillSlug === prev)) return prev
        return res.sessions[0]?.skillSlug ?? null
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać sesji treningowych skilli.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions, refreshSignal])

  const selectedSession: TrainingSessionSummary | null = useMemo(() => {
    if (!data) return null
    return data.sessions.find((s) => s.skillSlug === selectedSkillSlug) ?? data.sessions[0] ?? null
  }, [data, selectedSkillSlug])

  // Chronological checkpoints for selected skill (oldest -> newest)
  const chronologicalCheckpoints = useMemo(() => {
    if (!selectedSession) return []
    return [...selectedSession.checkpoints].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }, [selectedSession])

  useEffect(() => {
    if (chronologicalCheckpoints.length === 0) {
      setSelectedCheckpointId(null)
      return
    }
    setSelectedCheckpointId((prev) => {
      if (prev && chronologicalCheckpoints.some((c) => c.id === prev)) return prev
      const latest = chronologicalCheckpoints[chronologicalCheckpoints.length - 1]
      return latest?.id ?? null
    })
  }, [chronologicalCheckpoints])

  const selectedCheckpoint: SkillEvolutionCheckpoint | null = useMemo(() => {
    if (chronologicalCheckpoints.length === 0) return null
    return (
      chronologicalCheckpoints.find((c) => c.id === selectedCheckpointId) ??
      chronologicalCheckpoints[chronologicalCheckpoints.length - 1] ??
      null
    )
  }, [chronologicalCheckpoints, selectedCheckpointId])

  useEffect(() => {
    if (!selectedCheckpoint) {
      setSkillDiff(null)
      return
    }
    let cancelled = false
    setLoadingDiff(true)
    apiRequest<{ checkpoint: SkillEvolutionCheckpoint; skillDiff: SkillDiffResult | null }>(
      `/api/training/checkpoints/${encodeURIComponent(selectedCheckpoint.id)}/diff`,
    )
      .then((res) => {
        if (!cancelled) {
          setSkillDiff(res.skillDiff)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSkillDiff(null)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingDiff(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [selectedCheckpoint])

  // Build trajectory points (Baseline -> Checkpoint #1 -> Checkpoint #2 ...) for D3 Chart
  const d3Trajectory = useMemo(() => {
    if (chronologicalCheckpoints.length === 0) return null
    const first = chronologicalCheckpoints[0]!
    const pts: Array<{
      checkpointId: string
      checkpointNumber: number
      version: string
      successRatePct: number
      avgTokens: number
    }> = [
      {
        checkpointId: 'baseline',
        checkpointNumber: 0,
        version: first.fromSkillVersion,
        successRatePct: first.metricsBefore.successRatePct,
        avgTokens: first.metricsBefore.avgTokensUsed,
      },
      ...chronologicalCheckpoints.map((c, idx) => ({
        checkpointId: c.id,
        checkpointNumber: idx + 1,
        version: c.toSkillVersion,
        successRatePct: c.metricsAfter.successRatePct,
        avgTokens: c.metricsAfter.avgTokensUsed,
      })),
    ]

    const width = 760
    const height = 210
    const margin = { top: 20, right: 56, bottom: 34, left: 48 }
    const innerWidth = width - margin.left - margin.right
    const innerHeight = height - margin.top - margin.bottom

    const xScale = d3
      .scalePoint<number>()
      .domain(pts.map((_, idx) => idx))
      .range([0, innerWidth])
      .padding(0.25)

    const ySuccessScale = d3.scaleLinear().domain([0, 100]).range([innerHeight, 0])
    const maxTokens = Math.max(1000, d3.max(pts, (p) => p.avgTokens) ?? 5000)
    const yTokenScale = d3
      .scaleLinear()
      .domain([0, maxTokens * 1.15])
      .nice()
      .range([innerHeight, 0])

    const successLine = d3
      .line<(typeof pts)[number]>()
      .x((_, idx) => xScale(idx) ?? 0)
      .y((d) => ySuccessScale(d.successRatePct))
      .curve(d3.curveMonotoneX)

    const tokenLine = d3
      .line<(typeof pts)[number]>()
      .x((_, idx) => xScale(idx) ?? 0)
      .y((d) => yTokenScale(d.avgTokens))
      .curve(d3.curveMonotoneX)

    return {
      width,
      height,
      margin,
      innerWidth,
      innerHeight,
      successPath: successLine(pts) ?? '',
      tokenPath: tokenLine(pts) ?? '',
      nodes: pts.map((p, idx) => ({
        ...p,
        idx,
        x: xScale(idx) ?? 0,
        ySuccess: ySuccessScale(p.successRatePct),
        yTokens: yTokenScale(p.avgTokens),
      })),
      ySuccessTicks: [0, 25, 50, 75, 100].map((v) => ({ value: v, y: ySuccessScale(v) })),
      yTokenTicks: yTokenScale.ticks(4).map((v) => ({ value: v, y: yTokenScale(v) })),
    }
  }, [chronologicalCheckpoints])

  async function handleCreateCheckpoint(e: FormEvent) {
    e.preventDefault()
    if (!formTitle.trim() || !formSymptom.trim() || !formRootCause.trim()) return
    setCreating(true)
    setError(null)
    setFeedback(null)
    try {
      const beforeGroups = formBeforeTools
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const afterGroups = formAfterTools
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const slug = formSkillSlug.trim()

      const res = await apiRequest<{ checkpoint: SkillEvolutionCheckpoint }>('/api/training/checkpoints', {
        method: 'POST',
        body: {
          skillSlug: slug,
          title: formTitle.trim(),
          failureCategory: formFailureCategory,
          failureSymptom: formSymptom.trim(),
          rootCauseAnalysis: formRootCause.trim(),
          fromSkillVersion: formFromVersion.trim() || 'v1',
          toSkillVersion: formToVersion.trim() || 'v2',
          beforeParams: {
            skillSlug: slug,
            skillVersion: formFromVersion.trim() || 'v1',
            providerId: 'gemini',
            model: 'gemini-4-hydrogen',
            maxSteps: Number(formBeforeMaxSteps),
            maxTokenBudget: Number(formBeforeBudget),
            maxDurationMs: Number(formBeforeDuration),
            allowedToolGroups: beforeGroups,
          },
          afterParams: {
            skillSlug: slug,
            skillVersion: formToVersion.trim() || 'v2',
            providerId: 'gemini',
            model: 'gemini-4-hydrogen',
            maxSteps: Number(formAfterMaxSteps),
            maxTokenBudget: Number(formAfterBudget),
            maxDurationMs: Number(formAfterDuration),
            allowedToolGroups: afterGroups,
          },
          metricsBefore: {
            successRatePct: Number(formSuccessBefore),
            avgTokensUsed: Number(formTokensBefore),
            avgDurationMs: Math.round(Number(formBeforeDuration) * 0.65),
            toolErrorsCount: 2,
          },
          metricsAfter: {
            successRatePct: Number(formSuccessAfter),
            avgTokensUsed: Number(formTokensAfter),
            avgDurationMs: Math.round(Number(formAfterDuration) * 0.35),
            toolErrorsCount: 0,
          },
        },
      })
      setShowCreateForm(false)
      setFormTitle('')
      setFormSymptom('')
      setFormRootCause('')
      setFeedback(`Zapisano nowy punkt kontrolny ewolucji skilla: "${res.checkpoint.title}".`)
      await loadSessions()
      setSelectedSkillSlug(res.checkpoint.skillSlug)
      setSelectedCheckpointId(res.checkpoint.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać punktu kontrolnego.')
    } finally {
      setCreating(false)
    }
  }

  const totalTweaksCount = useMemo(() => {
    if (!data) return 0
    return Object.values(data.totals.parameterTweakCounts).reduce((a, b) => a + b, 0)
  }, [data])

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Sesje Treningowe Agentów &amp; Punkty Kontrolne Ewolucji (<code className="font-mono text-xs">skill-evolution-checkpoints</code>)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl">
              Śledź historię dostrajania parametrów uruchomieniowych (<code className="font-mono">maxSteps</code>, <code className="font-mono">maxTokenBudget</code>, <code className="font-mono">maxDurationMs</code>, <code className="font-mono">allowedToolGroups</code>, wersje <code className="font-mono">SKILL.md</code>) po nieudanych przebiegach w Poligonie (Dojo) oraz analizuj ich wpływ na skuteczność ewaluacji i redukcję zużycia tokenów.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadSessions()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Odśwież
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Zarejestruj Checkpoint Ewolucji
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                Sesje Treningowe / Skille
              </span>
              <span className="text-lg font-bold font-mono tabular-nums">
                {data.totals.totalSessions} skille
              </span>
              <span className="text-[11px] font-mono text-slate-500 block">
                {data.totals.totalCheckpoints} punktów kontrolnych ewolucji
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                Średni przyrost skuteczności (Dojo &amp; Eval)
              </span>
              <span className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <TrendingUp className="w-4 h-4" /> +{data.totals.avgSuccessRateLiftPct}%
              </span>
              <span className="text-[11px] font-mono text-slate-500 block">
                {data.totals.verifiedRecoveriesCount} potwierdzonych napraw Dojo
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                Średnia redukcja kosztu tokenów
              </span>
              <span className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 flex items-center gap-1">
                <TrendingDown className="w-4 h-4" /> -{data.totals.avgTokenReductionPct}%
              </span>
              <span className="text-[11px] font-mono text-slate-500 block">
                Eliminacja pętli retry i duplikatów
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                Zastosowane korekty parametrów
              </span>
              <span className="text-lg font-bold font-mono tabular-nums">
                {totalTweaksCount} zmian
              </span>
              <span className="text-[11px] font-mono text-slate-500 truncate block">
                Kroki: {data.totals.parameterTweakCounts.maxSteps} · Budżet: {data.totals.parameterTweakCounts.maxTokenBudget} · Grupy: {data.totals.parameterTweakCounts.allowedToolGroups}
              </span>
            </div>
          </div>
        )}
      </section>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {/* Record New Skill-Evolution-Checkpoint Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateCheckpoint}
          className="bg-white dark:bg-[#111827] border border-blue-300 dark:border-blue-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Sliders className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Rejestracja nowego punktu kontrolnego (<code className="font-mono text-xs">skill-evolution-checkpoint</code>)
            </h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Zamknij
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="ckpt-skill" className="block text-xs font-medium mb-1">
                Docelowy Skill (slug)
              </label>
              <input
                id="ckpt-skill"
                type="text"
                required
                value={formSkillSlug}
                onChange={(e) => setFormSkillSlug(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div>
              <label htmlFor="ckpt-title" className="block text-xs font-medium mb-1">
                Tytuł korekty / hipotezy treningowej
              </label>
              <input
                id="ckpt-title"
                type="text"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="np. Redukcja maxSteps z 8 do 5 po pętli workspace_walk"
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div>
              <label htmlFor="ckpt-cat" className="block text-xs font-medium mb-1">
                Kategoria awarii w Dojo
              </label>
              <select
                id="ckpt-cat"
                value={formFailureCategory}
                onChange={(e) =>
                  setFormFailureCategory(e.target.value as SkillEvolutionCheckpoint['failureCategory'])
                }
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="budget_steps_exceeded">Przekroczony limit kroków (maxSteps)</option>
                <option value="budget_tokens_exceeded">Przekroczony budżet tokenów</option>
                <option value="timeout_exceeded">Przekroczony czas wykonania (timeout)</option>
                <option value="missing_tool_group">Brakująca grupa narzędzi MCP</option>
                <option value="tool_argument_error">Błąd argumentów narzędzia</option>
                <option value="hallucinated_path">Nieistniejąca ścieżka pliku (ENOENT)</option>
                <option value="policy_rejection">Odrzucenie przez Bramkę Zgód</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ckpt-symptom" className="block text-xs font-medium mb-1">
                Objaw nieudanego przebiegu Dojo (Failure Symptom)
              </label>
              <textarea
                id="ckpt-symptom"
                rows={2}
                required
                value={formSymptom}
                onChange={(e) => setFormSymptom(e.target.value)}
                placeholder="Opisz przekroczenie budżetu, błąd narzędzia lub pętlę powtórzeń…"
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label htmlFor="ckpt-rootcause" className="block text-xs font-medium mb-1">
                Analiza przyczyny źródłowej (Root Cause &amp; Tweak Rationale)
              </label>
              <textarea
                id="ckpt-rootcause"
                rows={2}
                required
                value={formRootCause}
                onChange={(e) => setFormRootCause(e.target.value)}
                placeholder="Dlaczego zmiana parametrów agenta eliminuje ten problem?"
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label htmlFor="ckpt-steps-before" className="block text-[11px] font-mono text-slate-500 mb-1">
                maxSteps (PRZED → PO)
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="ckpt-steps-before"
                  type="number"
                  value={formBeforeMaxSteps}
                  onChange={(e) => setFormBeforeMaxSteps(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <span>→</span>
                <input
                  aria-label="maxSteps po"
                  type="number"
                  value={formAfterMaxSteps}
                  onChange={(e) => setFormAfterMaxSteps(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-budget-before" className="block text-[11px] font-mono text-slate-500 mb-1">
                Budżet tok (PRZED → PO)
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="ckpt-budget-before"
                  type="number"
                  value={formBeforeBudget}
                  onChange={(e) => setFormBeforeBudget(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <span>→</span>
                <input
                  aria-label="Budżet tokenów po"
                  type="number"
                  value={formAfterBudget}
                  onChange={(e) => setFormAfterBudget(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-dur-before" className="block text-[11px] font-mono text-slate-500 mb-1">
                Timeout ms (PRZED → PO)
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="ckpt-dur-before"
                  type="number"
                  value={formBeforeDuration}
                  onChange={(e) => setFormBeforeDuration(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <span>→</span>
                <input
                  aria-label="Timeout ms po"
                  type="number"
                  value={formAfterDuration}
                  onChange={(e) => setFormAfterDuration(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-ver-before" className="block text-[11px] font-mono text-slate-500 mb-1">
                Wersja Skilla (PRZED → PO)
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="ckpt-ver-before"
                  type="text"
                  value={formFromVersion}
                  onChange={(e) => setFormFromVersion(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <span>→</span>
                <input
                  aria-label="Wersja skilla po"
                  type="text"
                  value={formToVersion}
                  onChange={(e) => setFormToVersion(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-sr-before" className="block text-[11px] font-mono text-slate-500 mb-1">
                Skuteczność % (PRZED → PO)
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="ckpt-sr-before"
                  type="number"
                  value={formSuccessBefore}
                  onChange={(e) => setFormSuccessBefore(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <span>→</span>
                <input
                  aria-label="Skuteczność po"
                  type="number"
                  value={formSuccessAfter}
                  onChange={(e) => setFormSuccessAfter(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-tok-before" className="block text-[11px] font-mono text-slate-500 mb-1">
                Śr. Tokeny (PRZED → PO)
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="ckpt-tok-before"
                  type="number"
                  value={formTokensBefore}
                  onChange={(e) => setFormTokensBefore(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <span>→</span>
                <input
                  aria-label="Średnie tokeny po"
                  type="number"
                  value={formTokensAfter}
                  onChange={(e) => setFormTokensAfter(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ckpt-tools-before" className="block text-xs font-medium mb-1">
                Grupy narzędzi PRZED (allowedToolGroups)
              </label>
              <input
                id="ckpt-tools-before"
                type="text"
                value={formBeforeTools}
                onChange={(e) => setFormBeforeTools(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label htmlFor="ckpt-tools-after" className="block text-xs font-medium mb-1">
                Grupy narzędzi PO (allowedToolGroups)
              </label>
              <input
                id="ckpt-tools-after"
                type="text"
                value={formAfterTools}
                onChange={(e) => setFormAfterTools(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              {creating ? 'Zapisywanie…' : 'Zapisz Checkpoint Ewolucji'}
            </button>
          </div>
        </form>
      )}

      {/* Main Workbench: Left Session List + Right Checkpoint Trajectory & Diff Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Training Sessions by Skill */}
        <section className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              Ścieżki Treningowe Skilli ({data?.sessions.length ?? 0})
            </h3>
            <span className="text-[11px] font-mono text-slate-500">Dojo → Checkpoint</span>
          </div>

          {loading ? (
            <div className="p-4 space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-24 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : (data?.sessions.length ?? 0) === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Brak zarejestrowanych sesji treningowych.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {(data?.sessions ?? []).map((sess) => {
                const active = selectedSession?.skillSlug === sess.skillSlug
                return (
                  <button
                    key={sess.skillSlug}
                    type="button"
                    onClick={() => setSelectedSkillSlug(sess.skillSlug)}
                    className={`w-full p-4 text-left space-y-2.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-600/10 border-l-4 border-l-blue-600'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-sm font-semibold block truncate">
                          {sess.skillName}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 block truncate">
                          skill:{sess.skillSlug} · {sess.initialVersion} → {sess.latestVersion}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                        +{sess.netSuccessRateLiftPct}% skuteczności
                      </span>
                    </div>

                    {/* Success Rate Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-slate-500">
                          Skuteczność: {sess.initialSuccessRatePct}% →{' '}
                          <strong className="text-emerald-600 dark:text-emerald-400">
                            {sess.currentSuccessRatePct}%
                          </strong>
                        </span>
                        <span className="text-blue-600 dark:text-blue-400">
                          -{sess.avgTokenReductionPct}% tok
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                        <div
                          className="bg-slate-400 dark:bg-slate-600 h-full"
                          style={{ width: `${Math.min(100, sess.initialSuccessRatePct)}%` }}
                          title={`Bazowa skuteczność: ${sess.initialSuccessRatePct}%`}
                        />
                        <div
                          className="bg-emerald-500 h-full"
                          style={{
                            width: `${Math.max(
                              0,
                              Math.min(100 - sess.initialSuccessRatePct, sess.netSuccessRateLiftPct),
                            )}%`,
                          }}
                          title={`Przyrost po treningu: +${sess.netSuccessRateLiftPct}%`}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                      <span>{sess.checkpointsCount} checkpoint(y)</span>
                      <span className="truncate">
                        Parametry: {Array.isArray(sess.tweakedParameters) ? sess.tweakedParameters.join(', ') : ''}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        {/* Right Column: Trajectory Chart + Selected Skill-Evolution-Checkpoint Inspector */}
        <div className="lg:col-span-8 space-y-6">
          {selectedSession && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Trajektoria Ewolucji Skilla: <span className="font-mono">{selectedSession.skillSlug}</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Oś lewa (zielona): wskaźnik sukcesu uruchomień Dojo (%). Oś prawa (niebieska): średnie zużycie tokenów na przebieg.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('skills', selectedSession.skillSlug)}
                    className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Otwórz w Rejestrze Skilli
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('dojo')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                  >
                    <Play className="w-3 h-3" /> Testuj w Dojo
                  </button>
                </div>
              </div>

              {/* D3 Trajectory SVG */}
              {d3Trajectory && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] p-3">
                  <svg
                    viewBox={`0 0 ${d3Trajectory.width} ${d3Trajectory.height}`}
                    className="w-full h-52 overflow-visible select-none"
                    role="img"
                    aria-label="Wykres D3 trajektorii skuteczności i zużycia tokenów w kolejnych punktach kontrolnych"
                  >
                    <g transform={`translate(${d3Trajectory.margin.left}, ${d3Trajectory.margin.top})`}>
                      {/* Horizontal gridlines (Success Rate %) */}
                      {d3Trajectory.ySuccessTicks.map((t) => (
                        <g key={t.value} transform={`translate(0, ${t.y})`}>
                          <line
                            x1={0}
                            x2={d3Trajectory.innerWidth}
                            y1={0}
                            y2={0}
                            stroke="currentColor"
                            className="text-slate-200 dark:text-slate-800"
                            strokeDasharray="3 3"
                          />
                          <text
                            x={-8}
                            y={4}
                            textAnchor="end"
                            className="fill-emerald-600 dark:fill-emerald-400 text-[10px] font-mono"
                          >
                            {t.value}%
                          </text>
                        </g>
                      ))}

                      {/* Right Y Axis Labels (Avg Tokens) */}
                      {d3Trajectory.yTokenTicks.map((t) => (
                        <text
                          key={`tok-${t.value}`}
                          x={d3Trajectory.innerWidth + 8}
                          y={t.y + 4}
                          textAnchor="start"
                          className="fill-blue-600 dark:fill-blue-400 text-[10px] font-mono"
                        >
                          {Math.round(t.value)}t
                        </text>
                      ))}

                      {/* Lines */}
                      <path
                        d={d3Trajectory.tokenPath}
                        fill="none"
                        stroke="#3b82f6"
                        strokeWidth={2}
                        strokeDasharray="4 3"
                      />
                      <path
                        d={d3Trajectory.successPath}
                        fill="none"
                        stroke="#10b981"
                        strokeWidth={2.5}
                      />

                      {/* Nodes */}
                      {d3Trajectory.nodes.map((node) => {
                        const isSelected = node.checkpointId === selectedCheckpoint?.id
                        return (
                          <g
                            key={`${node.checkpointId}-${node.idx}`}
                            className="cursor-pointer"
                            onClick={() => {
                              if (node.checkpointNumber > 0) {
                                setSelectedCheckpointId(node.checkpointId)
                              }
                            }}
                          >
                            <circle
                              cx={node.x}
                              cy={node.yTokens}
                              r={isSelected ? 5 : 3.5}
                              fill="#3b82f6"
                              stroke="#0B0F17"
                              strokeWidth={1.5}
                            />
                            <circle
                              cx={node.x}
                              cy={node.ySuccess}
                              r={isSelected ? 6 : 4}
                              fill="#10b981"
                              stroke="#0B0F17"
                              strokeWidth={1.5}
                            />
                            <text
                              x={node.x}
                              y={d3Trajectory.innerHeight + 18}
                              textAnchor="middle"
                              className="fill-slate-600 dark:fill-slate-300 text-[10px] font-mono font-semibold"
                            >
                              {node.checkpointNumber === 0
                                ? `Bazowy (${node.version})`
                                : `Checkpoint #${node.checkpointNumber} (${node.version})`}
                            </text>
                          </g>
                        )
                      })}
                    </g>
                  </svg>
                </div>
              )}

              {/* Checkpoint Selector Timeline Pills */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs font-medium text-slate-500">
                  Punkty kontrolne (<code className="font-mono">skill-evolution-checkpoints</code>):
                </span>
                {chronologicalCheckpoints.map((ckpt, idx) => {
                  const active = selectedCheckpoint?.id === ckpt.id
                  return (
                    <button
                      key={ckpt.id}
                      type="button"
                      onClick={() => setSelectedCheckpointId(ckpt.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono border transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <GitCommit className="w-3.5 h-3.5" />
                      <span>#{idx + 1}</span>
                      <span>
                        {ckpt.fromSkillVersion}→{ckpt.toSkillVersion}
                      </span>
                      <span className={active ? 'text-emerald-200' : 'text-emerald-600 dark:text-emerald-400'}>
                        (+{ckpt.successRateLiftPct}%)
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {/* Selected Skill-Evolution-Checkpoint Deep Dive */}
          {selectedCheckpoint && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded bg-blue-500/15 text-blue-600 dark:text-blue-400">
                      {selectedCheckpoint.id}
                    </span>
                    <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {FAILURE_CATEGORY_LABELS[selectedCheckpoint.failureCategory]}
                    </span>
                    <span className="text-xs font-mono text-slate-500">
                      {formatTimestamp(selectedCheckpoint.createdAt)} · autor: {selectedCheckpoint.author}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold">{selectedCheckpoint.title}</h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedCheckpoint.reflectionId && (
                    <button
                      type="button"
                      onClick={() => onNavigate('reflections', selectedCheckpoint.reflectionId!)}
                      className="px-2.5 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Refleksja: {selectedCheckpoint.reflectionId}
                    </button>
                  )}
                  {selectedCheckpoint.snapshotId && (
                    <button
                      type="button"
                      onClick={() => onNavigate('workspace', selectedCheckpoint.snapshotId!)}
                      className="px-2.5 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Snapshot: {selectedCheckpoint.snapshotId}
                    </button>
                  )}
                </div>
              </div>

              {/* Failed Dojo Run -> Tweaks -> Recovered Dojo Run Comparison Cards */}
              <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-stretch">
                {/* Failed Dojo Run */}
                <div className="md:col-span-5 p-3.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Stan PRZED ({selectedCheckpoint.failedRunStatus.toUpperCase()})
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {selectedCheckpoint.fromSkillVersion} · {selectedCheckpoint.failedRunId ?? 'run-before'}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-red-700 dark:text-red-300 bg-red-100/70 dark:bg-red-950/50 p-2 rounded">
                    Skuteczność: {selectedCheckpoint.metricsBefore.successRatePct}% · Błędy narzędzi: {selectedCheckpoint.metricsBefore.toolErrorsCount}
                  </p>
                  <div className="flex flex-wrap items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400 pt-1">
                    <span>maxSteps: {selectedCheckpoint.beforeParams.maxSteps}</span>
                    <span>Śr. tokeny: {selectedCheckpoint.metricsBefore.avgTokensUsed}</span>
                    <span>Czas: {(selectedCheckpoint.metricsBefore.avgDurationMs / 1000).toFixed(1)}s</span>
                  </div>
                </div>

                {/* Arrow Transition */}
                <div className="md:col-span-1 flex flex-col items-center justify-center py-2 text-blue-600 dark:text-blue-400">
                  <ArrowRight className="w-5 h-5" />
                  <span className="text-[10px] font-mono font-semibold mt-1">
                    {selectedCheckpoint.parameterTweaks.length} korekt
                  </span>
                </div>

                {/* Recovered Dojo Run */}
                <div className="md:col-span-5 p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Stan PO ({selectedCheckpoint.recoveryRunStatus.toUpperCase()})
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {selectedCheckpoint.toSkillVersion} · {selectedCheckpoint.recoveryRunId ?? 'run-after'}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-emerald-100/70 dark:bg-emerald-950/50 text-[11px] font-mono text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                    <span>Skuteczność: {selectedCheckpoint.metricsAfter.successRatePct}% (+{selectedCheckpoint.successRateLiftPct}%)</span>
                    <span>Tokeny: -{selectedCheckpoint.tokenReductionPct}%</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400 pt-1">
                    <span>maxSteps: {selectedCheckpoint.afterParams.maxSteps}</span>
                    <span>Śr. tokeny: {selectedCheckpoint.metricsAfter.avgTokensUsed}</span>
                    <span>Czas: {(selectedCheckpoint.metricsAfter.avgDurationMs / 1000).toFixed(1)}s</span>
                  </div>
                </div>
              </div>

              {/* Failure Symptom & Root Cause Analysis */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400 font-semibold">
                    Diagnoza niepowodzenia (Failure Symptom)
                  </span>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {selectedCheckpoint.failureSymptom}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400 font-semibold">
                    Przyczyna źródłowa i mechanizm naprawy (Root Cause)
                  </span>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {selectedCheckpoint.rootCauseAnalysis}
                  </p>
                </div>
              </div>

              {/* Parameter Tweaks Table (Before vs After) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Dostrojone parametry agenta ({selectedCheckpoint.parameterTweaks.length})
                  </h4>
                  <span className="text-[11px] font-mono text-slate-500">
                    Porównanie konfiguracji uruchomieniowej PRZED i PO
                  </span>
                </div>

                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[11px] font-mono text-slate-500">
                        <th className="py-2.5 px-3">Parametr Agenta</th>
                        <th className="py-2.5 px-3">Wartość PRZED</th>
                        <th className="py-2.5 px-3">Wartość PO</th>
                        <th className="py-2.5 px-3">Zmiana (Delta)</th>
                        <th className="py-2.5 px-3">Uzasadnienie inżynieryjne</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {selectedCheckpoint.parameterTweaks.map((tweak) => (
                        <tr key={tweak.param} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-3 align-top">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 block">
                              {tweak.param}
                            </span>
                            <span className="text-[11px] text-slate-500 block">
                              {tweak.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-red-600 dark:text-red-400 align-top">
                            {tweak.beforeValue}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-emerald-600 dark:text-emerald-400 font-semibold align-top">
                            {tweak.afterValue}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-blue-600 dark:text-blue-400 align-top">
                            {tweak.deltaSummary}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 align-top max-w-md">
                            {tweak.rationale}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SKILL.md Diff View between fromSkillVersion and toSkillVersion */}
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSkillDiff((v) => !v)}
                    className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <FileDiff className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>
                      Diff instrukcji SKILL.md ({selectedCheckpoint.fromSkillVersion} → {selectedCheckpoint.toSkillVersion})
                    </span>
                    {skillDiff && (
                      <span className="font-mono text-[11px] text-slate-500">
                        (+{skillDiff.addedLines} / -{skillDiff.removedLines} linii)
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowSkillDiff((v) => !v)}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {showSkillDiff ? 'Zwiń diff' : 'Rozwiń diff'}
                  </button>
                </div>

                {showSkillDiff && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 overflow-hidden">
                    {loadingDiff ? (
                      <p className="p-4 text-xs font-mono text-slate-400">Ładowanie porównania wersji SKILL.md…</p>
                    ) : skillDiff && (skillDiff.addedLines > 0 || skillDiff.removedLines > 0) ? (
                      <div className="max-h-72 overflow-y-auto font-mono text-xs divide-y divide-slate-900">
                        {skillDiff.lines.map((line, idx) => (
                          <div
                            key={idx}
                            className={`px-3 py-1 flex items-start gap-3 ${
                              line.type === 'add'
                                ? 'bg-emerald-950/60 text-emerald-300'
                                : line.type === 'remove'
                                  ? 'bg-red-950/60 text-red-300'
                                  : 'text-slate-400'
                            }`}
                          >
                            <span className="w-12 shrink-0 text-right text-[10px] text-slate-600 select-none">
                              {line.lineNumberOld ?? ' '} : {line.lineNumberNew ?? ' '}
                            </span>
                            <span className="w-3 shrink-0 select-none font-bold">
                              {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                            </span>
                            <span className="whitespace-pre-wrap break-all">{line.text}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-4 text-xs font-mono text-slate-400 flex items-center gap-2">
                        <Layers className="w-4 h-4 text-slate-500 shrink-0" />
                        <span>
                          W tym punkcie kontrolnym dostrojono parametry wykonawcze agenta ({Array.isArray(selectedCheckpoint.parameterTweaks) ? selectedCheckpoint.parameterTweaks.map((t) => t.param).join(', ') : ''}) na wersji SKILL.md ({selectedCheckpoint.fromSkillVersion} → {selectedCheckpoint.toSkillVersion}).
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
