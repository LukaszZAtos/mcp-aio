import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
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
  budget_steps_exceeded: __t('przekroczony-limit-krokow-maxsteps-okcxfj'),
  budget_tokens_exceeded: __t('przekroczony-budzet-tokenow-4nvi16'),
  timeout_exceeded: __t('przekroczony-czas-wykonania-timeout-mxri5r'),
  missing_tool_group: __t('brakujaca-grupa-narzedzi-mcp-lkbs67'),
  tool_argument_error: __t('blad-argumentow-wywolania-narzedzia-1l1gi0'),
  hallucinated_path: __t('nieistniejaca-sciezka-pliku-enoent-btcat7'),
  policy_rejection: __t('odrzucenie-przez-bramke-zgod-b3mo4i'),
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-sesji-2vcxi9'))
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
      setFeedback(__t('zapisano-nowy-punkt-kontrolny-ewolucji-ig046r', { 0: res.checkpoint.title }))
      await loadSessions()
      setSelectedSkillSlug(res.checkpoint.skillSlug)
      setSelectedCheckpointId(res.checkpoint.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-punktu-jeayoh'))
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
      <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-accent" />
              {__t('sesje-treningowe-agentow-punkty-kontrolne-rbxbdv')}<code className="font-mono text-xs">skill-evolution-checkpoints</code>)
            </h2>
            <p className="text-xs text-ink max-w-3xl">
              {__t('sledz-historie-dostrajania-parametrow-uruchomien-5k8v4t')}<code className="font-mono">maxSteps</code>, <code className="font-mono">maxTokenBudget</code>, <code className="font-mono">maxDurationMs</code>, <code className="font-mono">allowedToolGroups</code>{__t('wersje-upldd3')}{' '}<code className="font-mono">SKILL.md</code>{__t('po-nieudanych-przebiegach-w-poligonie-nfy6ta')}{' '}</p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadSessions()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> {__t('odswiez-rx68qi')}{' '}</button>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {__t('zarejestruj-checkpoint-ewolucji-vmdfwk')}{' '}</button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-line">
            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">
                {__t('sesje-treningowe-skille-6y3y3s')}</span>
              <span className="text-lg font-bold font-mono tabular-nums">
                {data.totals.totalSessions} {__t('skille-w03fs9')}{' '}</span>
              <span className="text-xs font-mono text-muted-ink block">
                {data.totals.totalCheckpoints} {__t('punktow-kontrolnych-ewolucji-vkbup4')}{' '}</span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">
                {__t('sredni-przyrost-skutecznosci-dojo-eval-v2svwc')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-ok flex items-center gap-1">
                <TrendingUp className="w-4 h-4" /> +{data.totals.avgSuccessRateLiftPct}%
              </span>
              <span className="text-xs font-mono text-muted-ink block">
                {data.totals.verifiedRecoveriesCount} {__t('potwierdzonych-napraw-dojo-vadq5j')}{' '}</span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">
                {__t('srednia-redukcja-kosztu-tokenow-gz4tto')}</span>
              <span className="text-lg font-bold font-mono tabular-nums text-accent flex items-center gap-1">
                <TrendingDown className="w-4 h-4" /> -{data.totals.avgTokenReductionPct}%
              </span>
              <span className="text-xs font-mono text-muted-ink block">
                {__t('eliminacja-petli-retry-i-duplikatow-zkcj3h')}</span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">
                {__t('zastosowane-korekty-parametrow-m3tyt4')}</span>
              <span className="text-lg font-bold font-mono tabular-nums">
                {totalTweaksCount} {__t('zmian-9ecxw0')}{' '}</span>
              <span className="text-xs font-mono text-muted-ink break-words block">
                {__t('kroki-483se1')}{' '}{data.totals.parameterTweakCounts.maxSteps} {__t('budzet-men2t0')}{' '}{data.totals.parameterTweakCounts.maxTokenBudget} {__t('grupy-0gmjdt')}{' '}{data.totals.parameterTweakCounts.allowedToolGroups}
              </span>
            </div>
          </div>
        )}
      </section>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadSessions()}
        />
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {/* Record New Skill-Evolution-Checkpoint Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateCheckpoint}
          className="bg-surface border border-accent rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Sliders className="w-4 h-4 text-accent" />
              {__t('rejestracja-nowego-punktu-kontrolnego-lv5uwb')}<code className="font-mono text-xs">skill-evolution-checkpoint</code>)
            </h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-xs text-muted-ink hover:text-ink cursor-pointer"
            >
              {__t('zamknij-0pdbt5')}</button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="ckpt-skill" className="block text-xs font-medium mb-1">
                {__t('docelowy-skill-slug-7oqf1a')}</label>
              <input aria-label={__t('docelowy-skill-slug-7oqf1a')}
                id="ckpt-skill"
                type="text"
                required
                value={formSkillSlug}
                onChange={(e) => setFormSkillSlug(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>

            <div>
              <label htmlFor="ckpt-title" className="block text-xs font-medium mb-1">
                {__t('tytul-korekty-hipotezy-treningowej-dio4ob')}</label>
              <input aria-label={__t('tytul-korekty-hipotezy-treningowej-dio4ob')}
                id="ckpt-title"
                type="text"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder={__t('np-redukcja-maxsteps-z-8-4oxta9')}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </div>

            <div>
              <label htmlFor="ckpt-cat" className="block text-xs font-medium mb-1">
                {__t('kategoria-awarii-w-dojo-9b4gva')}</label>
              <select aria-label={__t('kategoria-awarii-w-dojo-9b4gva')}
                id="ckpt-cat"
                value={formFailureCategory}
                onChange={(e) =>
                  setFormFailureCategory(e.target.value as SkillEvolutionCheckpoint['failureCategory'])
                }
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              >
                <option value="budget_steps_exceeded">{__t('przekroczony-limit-krokow-maxsteps-okcxfj')}</option>
                <option value="budget_tokens_exceeded">{__t('przekroczony-budzet-tokenow-4nvi16')}</option>
                <option value="timeout_exceeded">{__t('przekroczony-czas-wykonania-timeout-mxri5r')}</option>
                <option value="missing_tool_group">{__t('brakujaca-grupa-narzedzi-mcp-lkbs67')}</option>
                <option value="tool_argument_error">{__t('blad-argumentow-narzedzia-fb8asp')}</option>
                <option value="hallucinated_path">{__t('nieistniejaca-sciezka-pliku-enoent-btcat7')}</option>
                <option value="policy_rejection">{__t('odrzucenie-przez-bramke-zgod-b3mo4i')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ckpt-symptom" className="block text-xs font-medium mb-1">
                {__t('objaw-nieudanego-przebiegu-dojo-failure-ifjkim')}</label>
              <textarea aria-label={__t('objaw-nieudanego-przebiegu-dojo-failure-ifjkim')}
                id="ckpt-symptom"
                rows={2}
                required
                value={formSymptom}
                onChange={(e) => setFormSymptom(e.target.value)}
                placeholder={__t('opisz-przekroczenie-budzetu-blad-narzedzia-3h9hdw')}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </div>
            <div>
              <label htmlFor="ckpt-rootcause" className="block text-xs font-medium mb-1">
                {__t('analiza-przyczyny-zrodlowej-root-cause-5w4x6c')}</label>
              <textarea aria-label={__t('analiza-przyczyny-zrodlowej-root-cause-5w4x6c')}
                id="ckpt-rootcause"
                rows={2}
                required
                value={formRootCause}
                onChange={(e) => setFormRootCause(e.target.value)}
                placeholder={__t('dlaczego-zmiana-parametrow-agenta-eliminuje-mvfov3')}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 pt-2 border-t border-line">
            <div>
              <label htmlFor="ckpt-steps-before" className="block text-xs font-mono text-muted-ink mb-1">
                {__t('maxsteps-przed-po-3w8p0j')}</label>
              <div className="flex items-center gap-1">
                <input aria-label={__t('maxsteps-przed-po-3w8p0j')}
                  id="ckpt-steps-before"
                  type="number"
                  value={formBeforeMaxSteps}
                  onChange={(e) => setFormBeforeMaxSteps(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
                <span>→</span>
                <input
                  aria-label={__t('maxsteps-po-geb4fx')}
                  type="number"
                  value={formAfterMaxSteps}
                  onChange={(e) => setFormAfterMaxSteps(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-budget-before" className="block text-xs font-mono text-muted-ink mb-1">
                {__t('budzet-tok-przed-po-3dvlui')}</label>
              <div className="flex items-center gap-1">
                <input aria-label={__t('budzet-tok-przed-po-3dvlui')}
                  id="ckpt-budget-before"
                  type="number"
                  value={formBeforeBudget}
                  onChange={(e) => setFormBeforeBudget(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
                <span>→</span>
                <input
                  aria-label={__t('budzet-tokenow-po-5qzvfz')}
                  type="number"
                  value={formAfterBudget}
                  onChange={(e) => setFormAfterBudget(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-dur-before" className="block text-xs font-mono text-muted-ink mb-1">
                {__t('timeout-ms-przed-po-ujn34n')}</label>
              <div className="flex items-center gap-1">
                <input aria-label={__t('budzet-tokenow-po-5qzvfz')}
                  id="ckpt-dur-before"
                  type="number"
                  value={formBeforeDuration}
                  onChange={(e) => setFormBeforeDuration(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
                <span>→</span>
                <input
                  aria-label={__t('timeout-ms-po-gphvch')}
                  type="number"
                  value={formAfterDuration}
                  onChange={(e) => setFormAfterDuration(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-ver-before" className="block text-xs font-mono text-muted-ink mb-1">
                {__t('wersja-skilla-przed-po-oxxsz8')}</label>
              <div className="flex items-center gap-1">
                <input aria-label={__t('wersja-skilla-przed-po-oxxsz8')}
                  id="ckpt-ver-before"
                  type="text"
                  value={formFromVersion}
                  onChange={(e) => setFormFromVersion(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
                <span>→</span>
                <input
                  aria-label={__t('wersja-skilla-po-6go7cu')}
                  type="text"
                  value={formToVersion}
                  onChange={(e) => setFormToVersion(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-sr-before" className="block text-xs font-mono text-muted-ink mb-1">
                {__t('skutecznosc-przed-po-8r8i89')}</label>
              <div className="flex items-center gap-1">
                <input aria-label={__t('wersja-skilla-po-6go7cu')}
                  id="ckpt-sr-before"
                  type="number"
                  value={formSuccessBefore}
                  onChange={(e) => setFormSuccessBefore(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
                <span>→</span>
                <input
                  aria-label={__t('skutecznosc-po-q2gi0i')}
                  type="number"
                  value={formSuccessAfter}
                  onChange={(e) => setFormSuccessAfter(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ckpt-tok-before" className="block text-xs font-mono text-muted-ink mb-1">
                {__t('sr-tokeny-przed-po-67rou6')}</label>
              <div className="flex items-center gap-1">
                <input aria-label={__t('skutecznosc-po-q2gi0i')}
                  id="ckpt-tok-before"
                  type="number"
                  value={formTokensBefore}
                  onChange={(e) => setFormTokensBefore(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
                <span>→</span>
                <input
                  aria-label={__t('srednie-tokeny-po-iw0rkx')}
                  type="number"
                  value={formTokensAfter}
                  onChange={(e) => setFormTokensAfter(Number(e.target.value))}
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ckpt-tools-before" className="block text-xs font-medium mb-1">
                {__t('grupy-narzedzi-przed-allowedtoolgroups-par4zl')}</label>
              <input aria-label={__t('srednie-tokeny-po-iw0rkx')}
                id="ckpt-tools-before"
                type="text"
                value={formBeforeTools}
                onChange={(e) => setFormBeforeTools(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>
            <div>
              <label htmlFor="ckpt-tools-after" className="block text-xs font-medium mb-1">
                {__t('grupy-narzedzi-po-allowedtoolgroups-gqkzxf')}</label>
              <input aria-label={__t('grupy-narzedzi-po-allowedtoolgroups-gqkzxf')}
                id="ckpt-tools-after"
                type="text"
                value={formAfterTools}
                onChange={(e) => setFormAfterTools(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              {__t('anuluj-kr93jw')}</button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              {creating ? __t('zapisywanie-ara9b5') : __t('zapisz-checkpoint-ewolucji-upps4u')}
            </button>
          </div>
        </form>
      )}

      {/* Main Workbench: Left Session List + Right Checkpoint Trajectory & Diff Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Training Sessions by Skill */}
        <section className="lg:col-span-4 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="px-4 py-3.5 border-b border-line flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              {__t('sciezki-treningowe-skilli-n26nrw')}{data?.sessions.length ?? 0})
            </h3>
            <span className="text-xs font-mono text-muted-ink">Dojo → Checkpoint</span>
          </div>

          {loading ? (
            <div className="p-4 space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-24 rounded bg-raised animate-pulse" />
              ))}
            </div>
          ) : (data?.sessions.length ?? 0) === 0 ? (
            <div className="p-4">
              <ListState
                kind="empty"
                message={__t('r352.empty.none')}
                actionLabel={__t('r352.action.refresh')}
                onAction={() => void loadSessions()}
              />
            </div>
          ) : (
            <div className="divide-y divide-line">
              {(data?.sessions ?? []).map((sess) => {
                const active = selectedSession?.skillSlug === sess.skillSlug
                return (
                  <button
                    key={sess.skillSlug}
                    type="button"
                    onClick={() => setSelectedSkillSlug(sess.skillSlug)}
                    className={`w-full p-4 text-left space-y-2.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-accent/10 border-l-4 border-l-blue-600'
                        : 'hover:bg-raised'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-sm font-semibold block truncate" title={sess.skillName}>
                          {sess.skillName}
                        </span>
                        <span className="text-xs font-mono text-muted-ink block truncate" title={`skill:${sess.skillSlug} · ${sess.initialVersion} → ${sess.latestVersion}`}>
                          skill:{sess.skillSlug} · {sess.initialVersion} → {sess.latestVersion}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 text-xs font-mono font-semibold rounded bg-ok/15 text-ink shrink-0">
                        +{sess.netSuccessRateLiftPct}{__t('skutecznosci-3m4zh5')}{' '}</span>
                    </div>

                    {/* Success Rate Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-muted-ink">
                          {__t('skutecznosc-r8lve9')}{' '}{sess.initialSuccessRatePct}% →{' '}
                          <strong className="text-ok">
                            {sess.currentSuccessRatePct}%
                          </strong>
                        </span>
                        <span className="text-accent">
                          -{sess.avgTokenReductionPct}% tok
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-raised overflow-hidden flex">
                        <div
                          className="bg-raised h-full"
                          style={{ width: `${Math.min(100, sess.initialSuccessRatePct)}%` }}
                          title={__t('bazowa-skutecznosc-0-0m0ny2', { 0: sess.initialSuccessRatePct })}
                        />
                        <div
                          className="bg-ok h-full"
                          style={{
                            width: `${Math.max(
                              0,
                              Math.min(100 - sess.initialSuccessRatePct, sess.netSuccessRateLiftPct),
                            )}%`,
                          }}
                          title={__t('przyrost-po-treningu-0-xi4svz', { 0: sess.netSuccessRateLiftPct })}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-mono text-muted-ink">
                      <span>{sess.checkpointsCount} checkpoint(y)</span>
                      <span className="truncate" title={`${__t('parametry-pl76ek')} ${Array.isArray(sess.tweakedParameters) ? sess.tweakedParameters.join(', ') : ''}`}>
                        {__t('parametry-pl76ek')}{' '}{Array.isArray(sess.tweakedParameters) ? sess.tweakedParameters.join(', ') : ''}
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
            <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-accent" />
                    {__t('trajektoria-ewolucji-skilla-7bsewx')}{' '}<span className="font-mono">{selectedSession.skillSlug}</span>
                  </h3>
                  <p className="text-xs text-muted-ink">
                    {__t('os-lewa-zielona-wskaznik-sukcesu-7bbozj')}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('skills', selectedSession.skillSlug)}
                    className="px-2.5 py-1 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                  >
                    {__t('otworz-w-rejestrze-skilli-lob0kx')}</button>
                  <button
                    type="button"
                    onClick={() => onNavigate('dojo')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded bg-accent hover:bg-accent text-on-accent cursor-pointer"
                  >
                    <Play className="w-3 h-3" /> {__t('testuj-w-dojo-sv4uxb')}{' '}</button>
                </div>
              </div>

              {/* D3 Trajectory SVG */}
              {d3Trajectory && (
                <div className="rounded-lg border border-line bg-raised/70 p-3">
                  <svg
                    viewBox={`0 0 ${d3Trajectory.width} ${d3Trajectory.height}`}
                    className="w-full h-52 overflow-visible select-none"
                    role="img"
                    aria-label={__t('wykres-d3-trajektorii-skutecznosci-i-bf1bew')}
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
                            className="text-ink"
                            strokeDasharray="3 3"
                          />
                          <text
                            x={-8}
                            y={4}
                            textAnchor="end"
                            className="fill-ok text-micro font-mono"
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
                          className="fill-accent text-micro font-mono"
                        >
                          {Math.round(t.value)}t
                        </text>
                      ))}

                      {/* Lines */}
                      <path
                        d={d3Trajectory.tokenPath}
                        fill="none"
                        style={{ stroke: 'var(--chart-1)' }}
                        strokeWidth={2}
                        strokeDasharray="4 3"
                      />
                      <path
                        d={d3Trajectory.successPath}
                        fill="none"
                        style={{ stroke: 'var(--chart-3)' }}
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
                              style={{ fill: 'var(--chart-1)', stroke: 'var(--bg)' }}
                              strokeWidth={1.5}
                            />
                            <circle
                              cx={node.x}
                              cy={node.ySuccess}
                              r={isSelected ? 6 : 4}
                              style={{ fill: 'var(--chart-3)', stroke: 'var(--bg)' }}
                              strokeWidth={1.5}
                            />
                            <text
                              x={node.x}
                              y={d3Trajectory.innerHeight + 18}
                              textAnchor="middle"
                              className="fill-ink text-micro font-mono font-semibold"
                            >
                              {node.checkpointNumber === 0
                                ? __t('bazowy-0-xhom2y', { 0: node.version })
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
                <span className="text-xs font-medium text-muted-ink">
                  {__t('punkty-kontrolne-z4vq5q')}<code className="font-mono">skill-evolution-checkpoints</code>):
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
                          ? 'bg-accent text-on-accent border-accent'
                          : 'bg-raised border-line hover:bg-raised'
                      }`}
                    >
                      <GitCommit className="w-3.5 h-3.5" />
                      <span>#{idx + 1}</span>
                      <span>
                        {ckpt.fromSkillVersion}→{ckpt.toSkillVersion}
                      </span>
                      <span className={active ? 'text-on-accent' : 'text-ok'}>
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
            <section className="bg-surface border border-line rounded-lg p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 text-xs font-mono font-semibold rounded bg-accent/15 text-ink">
                      {selectedCheckpoint.id}
                    </span>
                    <span className="px-2 py-0.5 text-xs font-mono rounded bg-raised text-ink">
                      {FAILURE_CATEGORY_LABELS[selectedCheckpoint.failureCategory]}
                    </span>
                    <span className="text-xs font-mono text-muted-ink">
                      {formatTimestamp(selectedCheckpoint.createdAt)} {__t('autor-7nykol')}{' '}{selectedCheckpoint.author}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold">{selectedCheckpoint.title}</h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedCheckpoint.reflectionId && (
                    <button
                      type="button"
                      onClick={() => onNavigate('reflections', selectedCheckpoint.reflectionId!)}
                      className="px-2.5 py-1 text-xs font-mono rounded border border-line hover:bg-raised cursor-pointer"
                    >
                      {__t('refleksja-qt5164')}{' '}{selectedCheckpoint.reflectionId}
                    </button>
                  )}
                  {selectedCheckpoint.snapshotId && (
                    <button
                      type="button"
                      onClick={() => onNavigate('workspace', selectedCheckpoint.snapshotId!)}
                      className="px-2.5 py-1 text-xs font-mono rounded border border-line hover:bg-raised cursor-pointer"
                    >
                      {__t('snapshot-fg5fp1')}{' '}{selectedCheckpoint.snapshotId}
                    </button>
                  )}
                </div>
              </div>

              {/* Failed Dojo Run -> Tweaks -> Recovered Dojo Run Comparison Cards */}
              <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-stretch">
                {/* Failed Dojo Run */}
                <div className="md:col-span-5 p-3.5 rounded-lg border border-danger-soft bg-danger-soft/40 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-danger">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {__t('stan-przed-pnhw6s')}{selectedCheckpoint.failedRunStatus.toUpperCase()})
                    </span>
                    <span className="text-xs font-mono text-muted-ink">
                      {selectedCheckpoint.fromSkillVersion} · {selectedCheckpoint.failedRunId ?? 'run-before'}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-ink bg-danger-soft/70 p-2 rounded">
                    {__t('skutecznosc-r8lve9')}{' '}{selectedCheckpoint.metricsBefore.successRatePct}{__t('bledy-narzedzi-wnhgdw')}{' '}{selectedCheckpoint.metricsBefore.toolErrorsCount}
                  </p>
                  <div className="flex flex-wrap items-center justify-between text-xs font-mono text-ink pt-1">
                    <span>maxSteps: {selectedCheckpoint.beforeParams.maxSteps}</span>
                    <span>{__t('sr-tokeny-swqzrf')}{' '}{selectedCheckpoint.metricsBefore.avgTokensUsed}</span>
                    <span>{__t('czas-k7yvpi')}{' '}{(selectedCheckpoint.metricsBefore.avgDurationMs / 1000).toFixed(1)}s</span>
                  </div>
                </div>

                {/* Arrow Transition */}
                <div className="md:col-span-1 flex flex-col items-center justify-center py-2 text-accent">
                  <ArrowRight className="w-5 h-5" />
                  <span className="text-micro font-mono font-semibold mt-1">
                    {__t('training.correctionCount', { 0: selectedCheckpoint.parameterTweaks.length })}
                  </span>
                </div>

                {/* Recovered Dojo Run */}
                <div className="md:col-span-5 p-3.5 rounded-lg border border-ok-soft bg-ok-soft/40 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ok">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {__t('stan-po-ai7l4e')}{selectedCheckpoint.recoveryRunStatus.toUpperCase()})
                    </span>
                    <span className="text-xs font-mono text-muted-ink">
                      {selectedCheckpoint.toSkillVersion} · {selectedCheckpoint.recoveryRunId ?? 'run-after'}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-ok-soft/70 text-xs font-mono text-ink flex items-center justify-between">
                    <span>{__t('skutecznosc-r8lve9')}{' '}{selectedCheckpoint.metricsAfter.successRatePct}% (+{selectedCheckpoint.successRateLiftPct}%)</span>
                    <span>{__t('tokeny-122hca')}{selectedCheckpoint.tokenReductionPct}%</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between text-xs font-mono text-ink pt-1">
                    <span>maxSteps: {selectedCheckpoint.afterParams.maxSteps}</span>
                    <span>{__t('sr-tokeny-swqzrf')}{' '}{selectedCheckpoint.metricsAfter.avgTokensUsed}</span>
                    <span>{__t('czas-k7yvpi')}{' '}{(selectedCheckpoint.metricsAfter.avgDurationMs / 1000).toFixed(1)}s</span>
                  </div>
                </div>
              </div>

              {/* Failure Symptom & Root Cause Analysis */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-lg bg-raised border border-line space-y-1">
                  <span className="text-xs font-mono uppercase tracking-wider text-warn font-semibold">
                    {__t('diagnoza-niepowodzenia-failure-symptom-fla8ys')}</span>
                  <p className="text-xs text-ink leading-relaxed">
                    {selectedCheckpoint.failureSymptom}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-raised border border-line space-y-1">
                  <span className="text-xs font-mono uppercase tracking-wider text-accent font-semibold">
                    {__t('przyczyna-zrodlowa-i-mechanizm-naprawy-eo4aaa')}</span>
                  <p className="text-xs text-ink leading-relaxed">
                    {selectedCheckpoint.rootCauseAnalysis}
                  </p>
                </div>
              </div>

              {/* Parameter Tweaks Table (Before vs After) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-ink flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-accent" />
                    {__t('dostrojone-parametry-agenta-0zbyal')}{selectedCheckpoint.parameterTweaks.length})
                  </h4>
                  <span className="text-xs font-mono text-muted-ink">
                    {__t('porownanie-konfiguracji-uruchomieniowej-przed-i-ixoqwd')}</span>
                </div>

                <div tabIndex={0} className="overflow-x-auto border border-line rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line bg-raised text-xs font-mono text-muted-ink">
                        <th className="py-2.5 px-3">{__t('parametr-agenta-t7h0yh')}</th>
                        <th className="py-2.5 px-3">{__t('wartosc-przed-yeqr8r')}</th>
                        <th className="py-2.5 px-3">{__t('wartosc-po-vlux8j')}</th>
                        <th className="py-2.5 px-3">{__t('zmiana-delta-pytqim')}</th>
                        <th className="py-2.5 px-3">{__t('uzasadnienie-inzynieryjne-n39121')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {selectedCheckpoint.parameterTweaks.map((tweak) => (
                        <tr key={tweak.param} className="hover:bg-raised/70">
                          <td className="py-2.5 px-3 align-top">
                            <span className="font-mono font-semibold text-ink block">
                              {tweak.param}
                            </span>
                            <span className="text-xs text-muted-ink block">
                              {tweak.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-danger align-top">
                            {tweak.beforeValue}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-ok font-semibold align-top">
                            {tweak.afterValue}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-accent align-top">
                            {tweak.deltaSummary}
                          </td>
                          <td className="py-2.5 px-3 text-ink align-top max-w-md">
                            {tweak.rationale}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SKILL.md Diff View between fromSkillVersion and toSkillVersion */}
              <div className="space-y-2 pt-2 border-t border-line">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSkillDiff((v) => !v)}
                    className="inline-flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer"
                  >
                    <FileDiff className="w-4 h-4 text-accent" />
                    <span>
                      {__t('diff-instrukcji-skill-md-wspjxs')}{selectedCheckpoint.fromSkillVersion} → {selectedCheckpoint.toSkillVersion})
                    </span>
                    {skillDiff && (
                      <span className="font-mono text-xs text-muted-ink">
                        (+{skillDiff.addedLines} / -{skillDiff.removedLines} {__t('linii-62y4yd')}{' '}</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowSkillDiff((v) => !v)}
                    className="text-xs text-accent hover:underline cursor-pointer"
                  >
                    {showSkillDiff ? __t('zwin-diff-102tbq') : __t('rozwin-diff-hwtfwb')}
                  </button>
                </div>

                {showSkillDiff && (
                  <div className="rounded-lg border border-line bg-raised text-ink overflow-hidden">
                    {loadingDiff ? (
                      <p className="p-4 text-xs font-mono text-muted-ink">{__t('ladowanie-porownania-wersji-skill-md-izctkc')}</p>
                    ) : skillDiff && (skillDiff.addedLines > 0 || skillDiff.removedLines > 0) ? (
                      <div className="max-h-72 overflow-y-auto font-mono text-xs divide-y divide-line-strong">
                        {skillDiff.lines.map((line, idx) => (
                          <div
                            key={idx}
                            className={`px-3 py-1 flex items-start gap-3 ${
                              line.type === 'add'
                                ? 'bg-ok/80 text-ok'
                                : line.type === 'remove'
                                  ? 'bg-danger/80 text-danger'
                                  : 'text-muted-ink'
                            }`}
                          >
                            <span className="w-12 shrink-0 text-right text-micro text-ink select-none">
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
                      <div className="p-4 text-xs font-mono text-muted-ink flex items-center gap-2">
                        <Layers className="w-4 h-4 text-muted-ink shrink-0" />
                        <span>
                          {__t('w-tym-punkcie-kontrolnym-dostrojono-34ch26')}{Array.isArray(selectedCheckpoint.parameterTweaks) ? selectedCheckpoint.parameterTweaks.map((t) => t.param).join(', ') : ''}{__t('na-wersji-skill-md-psgry3')}{selectedCheckpoint.fromSkillVersion} → {selectedCheckpoint.toSkillVersion}).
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
