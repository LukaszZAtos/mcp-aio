import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import {
  ArrowRight,
  CheckCircle2,
  GraduationCap,
  Grid,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  AutoAssignedTrainingRecord,
  EvalSuite,
  NavSection,
  RequirementPriority,
  SkillKnowledgeGap,
  SkillProficiencyLevel,
  TeamAgentProfile,
  TeamSkillMatrixReport,
} from '../types'

interface TeamSkillMatrixViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

function TrainingVerification({ training, onNavigate }: {
  training: AutoAssignedTrainingRecord
  onNavigate: TeamSkillMatrixViewProps['onNavigate']
}) {
  const [suites, setSuites] = useState<EvalSuite[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [startedRunId, setRunId] = useState('')
  const runId = training.evaluationId ? training.dojoRunId : startedRunId

  async function loadSuites() {
    setBusy(true)
    setMessage('')
    try {
      const { suites } = await apiRequest<{ suites: EvalSuite[] }>(
        `/api/evals?skillSlug=${encodeURIComponent(training.skillSlug)}`,
      )
      const matches = suites.filter(s => s.targetSkillSlug === training.skillSlug && s.assertions.length > 0)
      if (matches.length) setSuites(matches)
      else setMessage(__t('nie-znaleziono-zestawu-ewaluacyjnego-na5htx'))
    } catch (error) {
      setMessage(safeErrorMessage(error, __t('nie-udalo-sie-zaladowac-zestawu-vtn8qn')))
    } finally {
      setBusy(false)
    }
  }

  async function verify(suite: EvalSuite) {
    setBusy(true)
    setMessage('')
    try {
      const { run } = await apiRequest<{ run: { id: string } }>(
        `/api/evals/suites/${encodeURIComponent(suite.id)}/run`,
        { method: 'POST', body: { trainingId: training.id, skillVersion: training.assignedVersion } },
      )
      setRunId(run.id)
    } catch (error) {
      setMessage(safeErrorMessage(error, __t('nie-udalo-sie-uruchomic-zestawu-415kfn')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-1 flex max-w-xs flex-col items-end gap-1 whitespace-normal font-sans font-normal text-ink">
      {runId ? (
        <button type="button" className="text-accent hover:underline" onClick={() => onNavigate('dojo', runId)}>
          {__t('otworz-przebieg-w-dojo-kr4sen')} · {runId}
        </button>
      ) : suites ? (
        <>
          {suites.map(suite => (
            <button type="button" className="text-accent hover:underline" key={suite.id}
              disabled={busy} onClick={() => verify(suite)}>
              {__t('uruchomienie-u7t6ic')} · {suite.name}
            </button>
          ))}
          <button type="button" disabled={busy} onClick={() => { setSuites(null); setMessage('') }}>
            {__t('anuluj-kr93jw')}
          </button>
        </>
      ) : (
        <button type="button" className="text-accent hover:underline" disabled={busy} onClick={loadSuites}>
          {busy ? __t('ladowanie-yhi63s') : __t('zweryfikuj-w-benchmarkach-0kn9uv')}
        </button>
      )}
      {message && <span role="alert" className="text-danger">{message}</span>}
    </div>
  )
}

function proficiencyDotColor(level: SkillProficiencyLevel): string {
  switch (level) {
    case 'expert':
      return 'bg-ok'
    case 'competent':
      return 'bg-accent'
    case 'training':
      return 'bg-warn'
    default:
      return 'bg-danger'
  }
}

function proficiencyTextColor(level: SkillProficiencyLevel): string {
  switch (level) {
    case 'expert':
      return 'text-ok'
    case 'competent':
      return 'text-accent'
    case 'training':
      return 'text-warn'
    default:
      return 'text-danger'
  }
}

function proficiencyLabel(level: SkillProficiencyLevel): string {
  switch (level) {
    case 'expert':
      return __t('ekspert-sacnlf')
    case 'competent':
      return __t('kompetentny-elfuwp')
    case 'training':
      return __t('w-trakcie-qw0onb')
    default:
      return __t('brak-skilla-98u8nz')
  }
}

export function TeamSkillMatrixView({ refreshSignal, onNavigate }: TeamSkillMatrixViewProps) {
  const [report, setReport] = useState<TeamSkillMatrixReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [trainingBusyKey, setTrainingBusyKey] = useState<string | null>(null)
  const [selectedCell, setSelectedCell] = useState<{ agentId: string; skillSlug: string } | null>(null)

  // Add incoming project requirement form state
  const [showAddReqForm, setShowAddReqForm] = useState(false)
  const [reqProjectTitle, setReqProjectTitle] = useState(__t('wdrozenie-brama-progresywna-finops-75nbi9'))
  const [reqTitle, setReqTitle] = useState(__t('audyt-budzetu-tokenow-i-deduplikacji-aa0g0e'))
  const [reqSkillSlug, setReqSkillSlug] = useState('finops-cache-budget-audit')
  const [reqSkillName, setReqSkillName] = useState(__t('audyt-finops-i-cross-agent-c2q4dq'))
  const [reqPriority, setReqPriority] = useState<RequirementPriority>('critical')
  const [reqMinScore, setReqMinScore] = useState(85)
  const [reqTargetAgentId, setReqTargetAgentId] = useState<string>('agent-qa-verifier')
  const [reqToolGroups, setReqToolGroups] = useState('environment, traces, optimization_journal, artifacts')
  const [addingReq, setAddingReq] = useState(false)

  const loadMatrix = useCallback(async () => {
    try {
      const res = await apiRequest<TeamSkillMatrixReport>('/api/skill-matrix')
      setReport(res)
      if (!selectedCell && res.agents.length > 0 && res.skillsCatalog.length > 0) {
        const firstGap = res.knowledgeGaps.find((g) => g.isGap)
        if (firstGap) {
          setSelectedCell({
            agentId: firstGap.recommendedAgentId,
            skillSlug: firstGap.requiredSkillSlug,
          })
        } else {
          setSelectedCell({
            agentId: res.agents[0]!.agentId,
            skillSlug: res.skillsCatalog[0]!.slug,
          })
        }
      }
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-team-bv9hgh'))
    } finally {
      setLoading(false)
    }
  }, [selectedCell])

  useEffect(() => {
    void loadMatrix()
  }, [loadMatrix, refreshSignal])

  async function handleAutoAssignTraining(params: {
    agentId: string
    skillSlug: string
    requirementId?: string | null
  }) {
    const busyKey = `${params.agentId}:${params.skillSlug}`
    setTrainingBusyKey(busyKey)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        training: AutoAssignedTrainingRecord
        agent: TeamAgentProfile
        report: TeamSkillMatrixReport
      }>('/api/skill-matrix/auto-assign-training', {
        method: 'POST',
        body: JSON.stringify({
          agentId: params.agentId,
          skillSlug: params.skillSlug,
          requirementId: params.requirementId ?? null,
        }),
      })
      setReport(res.report)
      setSelectedCell({ agentId: params.agentId, skillSlug: params.skillSlug })
      setFeedback(res.training.summary)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-sesji-wzfhst'))
    } finally {
      setTrainingBusyKey(null)
    }
  }

  async function handleAutoAssignAllGaps() {
    if (!report) return
    const activeGaps = report.knowledgeGaps.filter((g) => g.isGap)
    if (activeGaps.length === 0) return

    setTrainingBusyKey('ALL_GAPS')
    setError(null)
    setFeedback(null)
    try {
      let latestReport = report
      for (const gap of activeGaps) {
        const res = await apiRequest<{
          training: AutoAssignedTrainingRecord
          report: TeamSkillMatrixReport
        }>('/api/skill-matrix/auto-assign-training', {
          method: 'POST',
          body: JSON.stringify({
            agentId: gap.recommendedAgentId,
            skillSlug: gap.requiredSkillSlug,
            requirementId: gap.requirementId,
          }),
        })
        latestReport = res.report
      }
      setReport(latestReport)
      setFeedback(
        __t('ukonczono-serie-auto-assign-training-0enbr0', { 0: activeGaps.length, 1: latestReport.summary.teamCoveragePct }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przeszkolic-wszystkich-jc865l'))
    } finally {
      setTrainingBusyKey(null)
    }
  }

  async function handleAddRequirement(e: FormEvent) {
    e.preventDefault()
    if (!reqProjectTitle.trim() || !reqTitle.trim() || !reqSkillSlug.trim()) return
    setAddingReq(true)
    setError(null)
    setFeedback(null)
    try {
      const toolGroups = reqToolGroups
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{
        requirement: { id: string; requiredSkillSlug: string }
        report: TeamSkillMatrixReport
      }>('/api/skill-matrix/requirements', {
        method: 'POST',
        body: JSON.stringify({
          projectTitle: reqProjectTitle.trim(),
          requirementTitle: reqTitle.trim(),
          priority: reqPriority,
          requiredSkillSlug: reqSkillSlug.trim(),
          requiredSkillName: reqSkillName.trim() || reqSkillSlug.trim(),
          requiredToolGroups: toolGroups,
          minProficiencyScore: reqMinScore,
          targetAgentId: reqTargetAgentId || null,
        }),
      })
      setReport(res.report)
      setShowAddReqForm(false)
      setFeedback(
        __t('dodano-nowe-wymaganie-projektowe-0-oe3jk4', { 0: res.requirement.requiredSkillSlug }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-dodac-wymagania-2c243o'))
    } finally {
      setAddingReq(false)
    }
  }

  const agents = report?.agents ?? []
  const skillsCatalog = report?.skillsCatalog ?? []
  const knowledgeGaps = report?.knowledgeGaps ?? []
  const activeGaps = knowledgeGaps.filter((g) => g.isGap)
  const recentTrainings = report?.recentTrainings ?? []

  const inspectedAgent = selectedCell ? agents.find((a) => a.agentId === selectedCell.agentId) ?? null : null
  const inspectedSkill = selectedCell ? skillsCatalog.find((s) => s.slug === selectedCell.skillSlug) ?? null : null
  const inspectedProficiency =
    inspectedAgent && inspectedSkill ? inspectedAgent.skillProficiencies[inspectedSkill.slug] ?? null : null

  return (
    <div className="space-y-6">
      {/* Top Header Banner */}
      <div className="bg-surface border border-line rounded-lg p-5 flex flex-col flex-wrap sm:flex-row sm:flex-wrap items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-accent text-on-accent flex items-center justify-center shrink-0">
            <Grid className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-ink tracking-tight">
              {__t('team-skill-matrix-detektor-luk-5v112v')}</h2>
            <p className="text-xs text-muted-ink">
              {__t('mapowanie-umiejetnosci-przypisanych-do-poszczego-iqefm5')}</p>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {activeGaps.length > 0 && (
            <button
              type="button"
              onClick={() => void handleAutoAssignAllGaps()}
              disabled={trainingBusyKey !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>
                {trainingBusyKey === 'ALL_GAPS'
                  ? __t('trenowanie-zespolu-uq57e5')
                  : __t('auto-assign-training-dla-wszystkich-1e0bg1', { 0: activeGaps.length })}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddReqForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border border-line hover:bg-raised text-ink cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{__t('dodaj-wymaganie-projektowe-t9d50l')}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadMatrix()}
            className="p-2 rounded-md border border-line hover:bg-raised text-ink cursor-pointer shrink-0"
            title={__t('odswiez-macierz-t13dsv')}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-ok-soft border border-ok-soft rounded-md text-xs text-ink flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-ok hover:text-ok font-bold cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadMatrix()}
        />
      )}

      {/* KPI Summary Strip */}
      <div className="bg-surface border border-line rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-line">
        <div className="pt-2 sm:pt-0 sm:px-3 first:pl-0">
          <span className="text-xs text-muted-ink block">{__t('agenci-i-zmapowane-skille-fi14f3')}</span>
          <span className="text-lg font-bold font-mono tabular-nums text-ink">
            {report?.summary.totalAgents ?? 0} {__t('agentow-7nwxvh')}{' '}{report?.summary.totalSkillsMapped ?? 0} {__t('skilli-zbyo3x')}{' '}</span>
          <span className="text-xs text-muted-ink block">
            {__t('zsynchronizowano-z-skillstore-i-orkiestratorem-vlsljo')}</span>
        </div>
        <div className="pt-2 sm:pt-0 sm:px-3">
          <span className="text-xs text-muted-ink block">{__t('pokrycie-wymagan-projektowych-n8e4cm')}</span>
          <span className="text-lg font-bold font-mono tabular-nums text-accent">
            {report?.summary.teamCoveragePct ?? 0}%
          </span>
          <span className="text-xs text-muted-ink font-mono tabular-nums block">
            {report?.summary.totalRequirements ?? 0} {__t('nadchodzacych-wymagan-projektowych-43nbx1')}{' '}</span>
        </div>
        <div className="pt-2 sm:pt-0 sm:px-3">
          <span className="text-xs text-muted-ink block">{__t('luki-kompetencyjne-knowledge-gaps-wqdtji')}</span>
          <span
            className={`text-lg font-bold font-mono tabular-nums ${
              (report?.summary.knowledgeGapsCount ?? 0) > 0
                ? 'text-warn'
                : 'text-ok'
            }`}
          >
            {report?.summary.knowledgeGapsCount ?? 0} {__t('luk-n6rig3')}{' '}</span>
          <span className="text-xs text-muted-ink font-mono tabular-nums block">
            {__t('r130.criticalGaps', { count: report?.summary.criticalGapsCount ?? 0 })}
          </span>
        </div>
        <div className="pt-2 sm:pt-0 sm:px-3">
          <span className="text-xs text-muted-ink block">{__t('zrealizowane-auto-szkolenia-kxaw9s')}</span>
          <span className="text-lg font-bold font-mono tabular-nums text-ok">
            {report?.summary.completedTrainingsCount ?? 0} {__t('sesji-5mecpv')}{' '}</span>
          <span className="text-xs text-muted-ink block">
            {__t('zapisane-w-sesjach-treningowych-i-b80ffb')}</span>
        </div>
      </div>

      {/* Add Project Requirement Drawer */}
      {showAddReqForm && (
        <form
          onSubmit={(e) => void handleAddRequirement(e)}
          className="bg-surface border border-line rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-line pb-3">
            <div>
              <h3 className="text-xs font-semibold text-ink">
                {__t('rejestracja-nadchodzacego-wymagania-projektowego-tzfijp')}</h3>
              <p className="text-xs text-muted-ink">
                {__t('okresl-projekt-wymagany-skill-oraz-ejc88x')}</p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddReqForm(false)}
              className="text-xs text-muted-ink hover:text-ink cursor-pointer"
            >
              {__t('zamknij-0pdbt5')}</button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block text-xs text-muted-ink mb-1">{__t('nazwa-projektu-misji-pexp75')}</label>
              <input aria-label={__t('nazwa-projektu-misji-pexp75')}
                type="text"
                value={reqProjectTitle}
                onChange={(e) => setReqProjectTitle(e.target.value)}
                required
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised text-ink"
              />
            </div>
            <div>
              <label className="block text-xs text-muted-ink mb-1">{__t('opis-wymagania-technicznego-0ydmqv')}</label>
              <input aria-label={__t('opis-wymagania-technicznego-0ydmqv')}
                type="text"
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                required
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised text-ink"
              />
            </div>
            <div>
              <label className="block text-xs text-muted-ink mb-1">{__t('wymagany-identyfikator-skilla-slug-w1jhal')}</label>
              <input aria-label={__t('wymagany-identyfikator-skilla-slug-w1jhal')}
                type="text"
                value={reqSkillSlug}
                onChange={(e) => setReqSkillSlug(e.target.value)}
                required
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised font-mono text-ink"
              />
            </div>
            <div>
              <label className="block text-xs text-muted-ink mb-1">{__t('czytelna-nazwa-skilla-iru4lg')}</label>
              <input aria-label={__t('czytelna-nazwa-skilla-iru4lg')}
                type="text"
                value={reqSkillName}
                onChange={(e) => setReqSkillName(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised text-ink"
              />
            </div>
            <div>
              <label className="block text-xs text-muted-ink mb-1">{__t('przypisany-agent-docelowy-mq57yz')}</label>
              <select aria-label={__t('przypisany-agent-docelowy-mq57yz')}
                value={reqTargetAgentId}
                onChange={(e) => setReqTargetAgentId(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised text-ink"
              >
                <option value="">{__t('dowolny-agent-z-zespolu-t1jne6')}</option>
                {agents.map((a) => (
                  <option key={a.agentId} value={a.agentId}>
                    {a.agentName} ({a.agentId})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-muted-ink mb-1">{__t('priorytet-6zsmwr')}</label>
                <select aria-label={__t('priorytet-6zsmwr')}
                  value={reqPriority}
                  onChange={(e) => setReqPriority(e.target.value as RequirementPriority)}
                  className="w-full px-2.5 py-1.5 rounded-md border border-line bg-raised text-ink"
                >
                  <option value="critical">{__t('r130.priority.critical')}</option>
                  <option value="high">{__t('r130.priority.high')}</option>
                  <option value="normal">{__t('r130.priority.normal')}</option>
                  <option value="low">{__t('r130.priority.low')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-muted-ink mb-1">{__t('min-bieglosc-9gw49i')}</label>
                <input aria-label={__t('min-bieglosc-9gw49i')}
                  type="number"
                  min={50}
                  max={100}
                  value={reqMinScore}
                  onChange={(e) => setReqMinScore(Number.parseInt(e.target.value || '85', 10))}
                  className="w-full px-2.5 py-1.5 rounded-md border border-line bg-raised font-mono tabular-nums text-ink"
                />
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-muted-ink mb-1">
                {__t('wymagane-grupy-narzedzi-mcp-oddzielone-3cwy2b')}</label>
              <input aria-label={__t('wymagane-grupy-narzedzi-mcp-oddzielone-3cwy2b')}
                type="text"
                value={reqToolGroups}
                onChange={(e) => setReqToolGroups(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised font-mono text-ink"
              />
            </div>
            <div className="flex items-end justify-end">
              <button
                type="submit"
                disabled={addingReq}
                className="px-4 py-1.5 rounded-md text-xs font-semibold bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                {addingReq ? __t('zapisywanie-ux4p3l') : __t('zarejestruj-wymaganie-i-wykryj-luki-apv4co')}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Incoming Project Requirements & Knowledge Gaps Table with Auto-Assign Training */}
      <div className="bg-surface border border-line rounded-lg overflow-hidden">
        <div className="p-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-ink">
              {__t('analiza-luk-kompetencyjnych-wg-nadchodzacych-p5ht86')}</h3>
            <p className="text-xs text-muted-ink">
              {__t('system-porownuje-wymagany-prog-bieglosci-pusjzu')}</p>
          </div>
          <span className="font-mono tabular-nums text-xs text-muted-ink">
            {__t('r130.gapsSummary', { active: activeGaps.length, covered: knowledgeGaps.length - activeGaps.length })}
          </span>
        </div>

        <div tabIndex={0} className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
              <tr>
                <th className="px-4 py-2.5">{__t('projekt-i-wymaganie-r8j9t3')}</th>
                <th className="px-4 py-2.5">{__t('wymagany-skill-narzedzia-c8iu41')}</th>
                <th className="px-4 py-2.5">{__t('przypisany-rekomendowany-agent-7xj7yh')}</th>
                <th className="px-4 py-2.5 text-right">{__t('bieglosc-vs-prog-06mkik')}</th>
                <th className="px-4 py-2.5 text-right">{__t('akcja-treningowa-7pm9gt')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {knowledgeGaps.map((gap: SkillKnowledgeGap) => {
                const busyKey = `${gap.recommendedAgentId}:${gap.requiredSkillSlug}`
                const isBusy = trainingBusyKey === busyKey || trainingBusyKey === 'ALL_GAPS'
                return (
                  <tr
                    key={gap.id}
                    onClick={() =>
                      setSelectedCell({
                        agentId: gap.recommendedAgentId,
                        skillSlug: gap.requiredSkillSlug,
                      })
                    }
                    className="hover:bg-raised cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            gap.isGap
                              ? gap.severity === 'critical_unowned'
                                ? 'bg-danger'
                                : 'bg-warn'
                              : 'bg-ok'
                          }`}
                        />
                        <span className="font-semibold text-ink">
                          {gap.projectTitle}
                        </span>
                      </div>
                      <span className="text-xs text-muted-ink block mt-0.5">
                        {gap.requirementTitle} {__t('priorytet-bu2xt6')}{' '}{gap.priority.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono font-semibold text-accent block">
                        {gap.requiredSkillSlug}
                      </span>
                      <span className="text-xs text-muted-ink font-mono block">
                        {gap.requiredToolGroups.join(' · ')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-ink block">
                        {gap.recommendedAgentName}
                      </span>
                      <span className="text-xs text-muted-ink block">
                        {gap.rationale}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span
                        className={`font-bold ${
                          gap.isGap
                            ? 'text-danger'
                            : 'text-ok'
                        }`}
                      >
                        {gap.currentProficiencyScore}%
                      </span>
                      <span className="text-muted-ink"> / {gap.minProficiencyScore}%</span>
                      {gap.isGap && (
                        <span className="block text-micro text-danger">
                          {__t('r130.deficit', { pct: gap.scoreDeficit })}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {gap.isGap ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleAutoAssignTraining({
                              agentId: gap.recommendedAgentId,
                              skillSlug: gap.requiredSkillSlug,
                              requirementId: gap.requirementId,
                            })
                          }}
                          disabled={isBusy}
                          className="inline-flex min-h-8 items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                        >
                          <GraduationCap className="w-3.5 h-3.5" />
                          <span>{isBusy ? __t('trenowanie-v55j73') : __t('auto-assign-training-fgtp5i')}</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-ok whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{__t('wymaganie-pokryte-cibigx')}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Team Skill Matrix Grid (Agents x Skills) + Cell Detail Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-surface border border-line rounded-lg overflow-hidden flex flex-col">
          <div className="p-4 border-b border-line flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-ink">
                {__t('macierz-kompetencji-zespolu-agentow-agents-idsj8b')}</h3>
              <p className="text-xs text-muted-ink">
                {__t('kliknij-dowolna-komorke-agent-skill-xkzwj7')}</p>
            </div>
            <div className="hidden sm:flex items-center gap-3 text-xs text-muted-ink">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-ok" /> {__t('r130.expertThreshold')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-accent" /> {__t('r130.competentThreshold')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-warn" /> {__t('w-trakcie-1-59-sqd23z')}{' '}</span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-danger" /> {__t('brak-0-2lg8tx')}{' '}</span>
            </div>
          </div>

          <div tabIndex={0} className="overflow-x-auto flex-1">
            <table className="w-full text-left text-xs">
              <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                <tr>
                  <th className="px-4 py-2.5 min-w-[200px]">{__t('agent-zespolu-s486es')}</th>
                  {skillsCatalog.map((sk) => (
                    <th key={sk.slug} className="px-3 py-2.5 min-w-[140px]">
                      <span className="font-mono text-xs text-ink block truncate max-w-[150px]" title={sk.slug}>
                        {sk.slug}
                      </span>
                      <span className="text-micro font-normal text-muted-ink font-mono tabular-nums block">
                        {sk.latestVersion} · {sk.competentAgentsCount}/{agents.length} {__t('agentow-f9z548')}{' '}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {agents.map((agent) => (
                  <tr key={agent.agentId}>
                    <td className="px-4 py-3 bg-raised/40">
                      <div className="flex items-center gap-2">
                        <Users className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span className="font-semibold text-ink">
                          {agent.agentName}
                        </span>
                      </div>
                      <span className="text-xs text-muted-ink font-mono block mt-0.5">
                        {agent.agentId} · {agent.primaryToolGroups.length} {__t('grup-mcp-lfbh69')}{' '}</span>
                    </td>
                    {skillsCatalog.map((sk) => {
                      const prof = agent.skillProficiencies[sk.slug]
                      const level: SkillProficiencyLevel = prof?.proficiencyLevel ?? 'untrained'
                      const score = prof?.proficiencyScore ?? 0
                      const isSelected =
                        selectedCell?.agentId === agent.agentId && selectedCell?.skillSlug === sk.slug
                      return (
                        <td
                          key={sk.slug}
                          onClick={() =>
                            setSelectedCell({ agentId: agent.agentId, skillSlug: sk.slug })
                          }
                          className={`px-3 py-3 cursor-pointer transition-colors border-l border-line ${
                            isSelected
                              ? 'bg-accent-soft/80 ring-1 ring-inset ring-accent'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${proficiencyDotColor(level)}`} />
                              <span className={`font-semibold ${proficiencyTextColor(level)}`}>
                                {proficiencyLabel(level)}
                              </span>
                            </span>
                            <span className="font-mono tabular-nums font-bold text-ink">
                              {score}%
                            </span>
                          </div>
                          <span className="text-micro text-muted-ink font-mono tabular-nums block mt-0.5">
                            {prof ? `${prof.assignedVersion} · ${prof.verifiedRunsCount} wyk.` : 'nieprzypisany'}
                          </span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Selected Matrix Cell Inspector & Direct Auto-Assign Training Control */}
        <div className="lg:col-span-4 bg-surface border border-line rounded-lg p-5 flex flex-col space-y-4">
          {inspectedAgent && inspectedSkill ? (
            <>
              <div className="border-b border-line pb-3">
                <span className="text-xs font-mono text-accent block">
                  {__t('inspektor-komorki-macierzy-agent-skill-4ebk7a')}</span>
                <h3 className="text-sm font-bold text-ink mt-0.5">
                  {inspectedAgent.agentName} → {inspectedSkill.name}
                </h3>
                <p className="text-xs text-muted-ink mt-1">{inspectedSkill.description}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 font-mono tabular-nums text-xs">
                <div className="p-2.5 bg-raised rounded-md border border-line">
                  <span className="text-xs font-sans text-muted-ink block">{__t('aktualna-bieglosc-winrde')}</span>
                  <span
                    className={`text-sm font-bold ${proficiencyTextColor(
                      inspectedProficiency?.proficiencyLevel ?? 'untrained',
                    )}`}
                  >
                    {inspectedProficiency?.proficiencyScore ?? 0}% (
                    {proficiencyLabel(inspectedProficiency?.proficiencyLevel ?? 'untrained')})
                  </span>
                </div>
                <div className="p-2.5 bg-raised rounded-md border border-line">
                  <span className="text-xs font-sans text-muted-ink block">{__t('wersja-i-przebiegi-hbas6d')}</span>
                  <span className="text-sm font-bold text-ink">
                    {inspectedProficiency?.assignedVersion ?? __t('brak-vgti7p')} ·{' '}
                    {inspectedProficiency?.verifiedRunsCount ?? 0} {__t('runow-1zrl0k')}{' '}</span>
                  <span className="block text-xs text-muted-ink">
                    {__t('skills.table.successful')} · {inspectedAgent.recentSuccessfulRuns?.[inspectedSkill.slug] ?? 0}
                  </span>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <span className="font-semibold text-ink block mb-1">
                    {__t('wymagane-grupy-narzedzi-mcp-dla-w7lc3b')}</span>
                  <p className="font-mono text-xs text-ink">
                    {inspectedSkill.requiredToolGroups.join(' · ')}
                  </p>
                </div>
                <div>
                  <span className="font-semibold text-ink block mb-1">
                    {__t('aktualne-grupy-narzedzi-agenta-hkgneu')}{inspectedAgent.agentId}):
                  </span>
                  <p className="font-mono text-xs text-ink">
                    {inspectedAgent.primaryToolGroups.join(' · ')}
                  </p>
                </div>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleAutoAssignTraining({
                      agentId: inspectedAgent.agentId,
                      skillSlug: inspectedSkill.slug,
                    })
                  }
                  disabled={trainingBusyKey !== null}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed text-center"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>
                    {trainingBusyKey === `${inspectedAgent.agentId}:${inspectedSkill.slug}`
                      ? __t('uruchamianie-sesji-treningowej-jv06pa')
                      : (inspectedProficiency?.proficiencyScore ?? 0) < 85
                        ? __t('auto-assign-training-0-92-ixhwe2', { 0: inspectedProficiency?.proficiencyScore ?? 0 })
                        : __t('doszkol-agenta-re-train-skill-ibwi8b')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('training', inspectedSkill.slug)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium border border-line hover:bg-raised text-ink cursor-pointer text-center"
                >
                  <span>{__t('otworz-historie-w-sesjach-treningowych-leqawo')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-muted-ink">
              {__t('wybierz-komorke-z-macierzy-po-bjnvgg')}</div>
          )}
        </div>
      </div>

      {/* Recent Auto-Assigned Training Sessions History */}
      <div className="bg-surface border border-line rounded-lg p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div>
            <h3 className="text-xs font-semibold text-ink">
              {__t('rejestr-automatycznie-przypisanych-sesji-trening-ug0yhk')}</h3>
            <p className="text-xs text-muted-ink">
              {__t('kazde-auto-szkolenie-tworzy-lub-b8kzng')}{' '}<code className="font-mono">SKILL.md</code>{__t('rozszerza-grupy-narzedzi-mcp-agenta-pw72ze')}{' '}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('training')}
            className="text-xs font-medium text-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
          >
            {__t('przejdz-do-sesji-treningowych-nlvvrs')}</button>
        </div>

        {recentTrainings.length === 0 ? (
          <div className="p-4">
            <ListState
              kind="empty"
              message={__t('r352.empty.none')}
              actionLabel={__t('r352.action.refresh')}
              onAction={() => void loadMatrix()}
            />
          </div>
        ) : (
          <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                <tr>
                  <th className="px-3 py-2">{__t('czas-xlq0t4')}</th>
                  <th className="px-3 py-2">{__t('agent-w5o8jq')}</th>
                  <th className="px-3 py-2">{__t('przeszkolony-skill-h9hy14')}</th>
                  <th className="px-3 py-2">{__t('rozszerzone-grupy-mcp-3bjnx3')}</th>
                  <th className="px-3 py-2 text-right">{__t('przyrost-bieglosci-gduygx')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {recentTrainings.map((trn) => (
                  <tr key={trn.id}>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-xs text-muted-ink">
                      {formatTimestamp(trn.assignedAt)}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-ink">
                      {trn.agentName}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-accent">
                      {trn.skillSlug} {trn.assignedVersion}
                      <div className="text-xs text-muted-ink">{trn.id}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-ink">
                      {trn.addedToolGroups.length > 0 ? `+${trn.addedToolGroups.join(', +')}` : __t('pelne-pokrycie-bqa42d')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-ok">
                      {trn.status === 'in_progress' ? __t('w-trakcie-weryfikacji-in-progress-ciwup1') : trn.evaluationId ? __t('skills.history.success') : __t('brak-vgti7p')}
                      {((trn.evaluationId && trn.dojoRunId) ||
                        (trn.status === 'in_progress' && trn.assignedVersion &&
                          skillsCatalog.some(s => s.slug === trn.skillSlug && s.latestVersion === trn.assignedVersion))) && (
                        <TrainingVerification training={trn} onNavigate={onNavigate} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
