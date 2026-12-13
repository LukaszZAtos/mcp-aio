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
      return 'Ekspert'
    case 'competent':
      return 'Kompetentny'
    case 'training':
      return 'W trakcie'
    default:
      return 'Brak skilla'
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
  const [reqProjectTitle, setReqProjectTitle] = useState('Wdrożenie Brama Progresywna & FinOps')
  const [reqTitle, setReqTitle] = useState('Audyt budżetu tokenów i deduplikacji Cross-Agent Cache')
  const [reqSkillSlug, setReqSkillSlug] = useState('finops-cache-budget-audit')
  const [reqSkillName, setReqSkillName] = useState('Audyt FinOps i Cross-Agent Cache')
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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać Team Skill Matrix.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić sesji Auto-Assign Training.')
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
        `Ukończono serię Auto-Assign Training dla ${activeGaps.length} luk kompetencyjnych — pokrycie wymagań projektowych wynosi teraz ${latestReport.summary.teamCoveragePct}%.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przeszkolić wszystkich luk kompetencyjnych.')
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
        `Dodano nowe wymaganie projektowe (${res.requirement.requiredSkillSlug}) i przeliczono luki kompetencyjne w macierzy zespołu.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się dodać wymagania projektowego.')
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
              Team Skill Matrix &amp; Detektor Luk Kompetencyjnych (Knowledge Gaps)
            </h2>
            <p className="text-xs text-muted-ink">
              Mapowanie umiejętności przypisanych do poszczególnych agentów względem nadchodzących wymagań projektowych oraz jedno-klikowe wyzwalanie sesji treningowych (Auto-Assign Training).
            </p>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {activeGaps.length > 0 && (
            <button
              type="button"
              onClick={() => void handleAutoAssignAllGaps()}
              disabled={trainingBusyKey !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>
                {trainingBusyKey === 'ALL_GAPS'
                  ? 'Trenowanie zespołu...'
                  : `Auto-Assign Training dla wszystkich luk (${activeGaps.length})`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddReqForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border border-line hover:bg-raised text-ink cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Dodaj wymaganie projektowe</span>
          </button>
          <button
            type="button"
            onClick={() => void loadMatrix()}
            className="p-2 rounded-md border border-line hover:bg-raised text-ink cursor-pointer shrink-0"
            title="Odśwież macierz"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-ok-soft border border-ok-soft rounded-md text-xs text-ok flex items-center justify-between">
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
        <div className="p-3 bg-danger-soft border border-danger-soft rounded-md text-xs text-danger flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-danger hover:text-danger font-bold cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="bg-surface border border-line rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-line">
        <div className="pt-2 sm:pt-0 sm:px-3 first:pl-0">
          <span className="text-xs text-muted-ink block">Agenci i Zmapowane Skille</span>
          <span className="text-lg font-bold font-mono tabular-nums text-ink">
            {report?.summary.totalAgents ?? 0} agentów · {report?.summary.totalSkillsMapped ?? 0} skilli
          </span>
          <span className="text-[11px] text-muted-ink block">
            Zsynchronizowano z SkillStore i Orkiestratorem
          </span>
        </div>
        <div className="pt-2 sm:pt-0 sm:px-3">
          <span className="text-xs text-muted-ink block">Pokrycie Wymagań Projektowych</span>
          <span className="text-lg font-bold font-mono tabular-nums text-accent">
            {report?.summary.teamCoveragePct ?? 0}%
          </span>
          <span className="text-[11px] text-muted-ink font-mono tabular-nums block">
            {report?.summary.totalRequirements ?? 0} nadchodzących wymagań projektowych
          </span>
        </div>
        <div className="pt-2 sm:pt-0 sm:px-3">
          <span className="text-xs text-muted-ink block">Luki Kompetencyjne (Knowledge Gaps)</span>
          <span
            className={`text-lg font-bold font-mono tabular-nums ${
              (report?.summary.knowledgeGapsCount ?? 0) > 0
                ? 'text-warn'
                : 'text-ok'
            }`}
          >
            {report?.summary.knowledgeGapsCount ?? 0} luk
          </span>
          <span className="text-[11px] text-muted-ink font-mono tabular-nums block">
            {report?.summary.criticalGapsCount ?? 0} o priorytecie krytycznym
          </span>
        </div>
        <div className="pt-2 sm:pt-0 sm:px-3">
          <span className="text-xs text-muted-ink block">Zrealizowane Auto-Szkolenia</span>
          <span className="text-lg font-bold font-mono tabular-nums text-ok">
            {report?.summary.completedTrainingsCount ?? 0} sesji
          </span>
          <span className="text-[11px] text-muted-ink block">
            Zapisane w Sesjach Treningowych i Dzienniku
          </span>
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
                Rejestracja Nadchodzącego Wymagania Projektowego
              </h3>
              <p className="text-[11px] text-muted-ink">
                Określ projekt, wymagany skill oraz docelowego agenta, aby system automatycznie zidentyfikował ewentualną lukę kompetencyjną.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddReqForm(false)}
              className="text-xs text-muted-ink hover:text-ink cursor-pointer"
            >
              Zamknij
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block text-[11px] text-muted-ink mb-1">Nazwa projektu / misji</label>
              <input
                type="text"
                value={reqProjectTitle}
                onChange={(e) => setReqProjectTitle(e.target.value)}
                required
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised text-ink"
              />
            </div>
            <div>
              <label className="block text-[11px] text-muted-ink mb-1">Opis wymagania technicznego</label>
              <input
                type="text"
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                required
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised text-ink"
              />
            </div>
            <div>
              <label className="block text-[11px] text-muted-ink mb-1">Wymagany identyfikator skilla (slug)</label>
              <input
                type="text"
                value={reqSkillSlug}
                onChange={(e) => setReqSkillSlug(e.target.value)}
                required
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised font-mono text-ink"
              />
            </div>
            <div>
              <label className="block text-[11px] text-muted-ink mb-1">Czytelna nazwa skilla</label>
              <input
                type="text"
                value={reqSkillName}
                onChange={(e) => setReqSkillName(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised text-ink"
              />
            </div>
            <div>
              <label className="block text-[11px] text-muted-ink mb-1">Przypisany agent docelowy</label>
              <select
                value={reqTargetAgentId}
                onChange={(e) => setReqTargetAgentId(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md border border-line bg-raised text-ink"
              >
                <option value="">Dowolny agent z zespołu</option>
                {agents.map((a) => (
                  <option key={a.agentId} value={a.agentId}>
                    {a.agentName} ({a.agentId})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-muted-ink mb-1">Priorytet</label>
                <select
                  value={reqPriority}
                  onChange={(e) => setReqPriority(e.target.value as RequirementPriority)}
                  className="w-full px-2.5 py-1.5 rounded-md border border-line bg-raised text-ink"
                >
                  <option value="critical">CRITICAL</option>
                  <option value="high">HIGH</option>
                  <option value="normal">NORMAL</option>
                  <option value="low">LOW</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-muted-ink mb-1">Min. biegłość %</label>
                <input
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
              <label className="block text-[11px] text-muted-ink mb-1">
                Wymagane grupy narzędzi MCP (oddzielone przecinkiem)
              </label>
              <input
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
                className="px-4 py-1.5 rounded-md text-xs font-semibold bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {addingReq ? 'Zapisywanie...' : 'Zarejestruj wymaganie i wykryj luki'}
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
              Analiza Luk Kompetencyjnych wg Nadchodzących Wymagań Projektowych (Knowledge Gaps)
            </h3>
            <p className="text-[11px] text-muted-ink">
              System porównuje wymagany próg biegłości skilla i grupy narzędzi MCP z aktualnym profilem agentów i umożliwia natychmiastowe uruchomienie treningu.
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-muted-ink">
            {activeGaps.length} luk do uzupełnienia · {knowledgeGaps.length - activeGaps.length} pokrytych
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
              <tr>
                <th className="px-4 py-2.5">Projekt i Wymaganie</th>
                <th className="px-4 py-2.5">Wymagany Skill &amp; Narzędzia</th>
                <th className="px-4 py-2.5">Przypisany / Rekomendowany Agent</th>
                <th className="px-4 py-2.5 text-right">Biegłość vs Próg</th>
                <th className="px-4 py-2.5 text-right">Akcja Treningowa</th>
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
                      <span className="text-[11px] text-muted-ink block mt-0.5">
                        {gap.requirementTitle} · priorytet {gap.priority.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono font-semibold text-accent block">
                        {gap.requiredSkillSlug}
                      </span>
                      <span className="text-[11px] text-muted-ink font-mono block">
                        {gap.requiredToolGroups.join(' · ')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-ink block">
                        {gap.recommendedAgentName}
                      </span>
                      <span className="text-[11px] text-muted-ink block">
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
                        <span className="block text-[10px] text-danger">
                          deficyt -{gap.scoreDeficit}%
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <GraduationCap className="w-3.5 h-3.5" />
                          <span>{isBusy ? 'Trenowanie...' : 'Auto-Assign Training'}</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-ok whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Wymaganie pokryte</span>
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
                Macierz Kompetencji Zespołu Agentów (Agents × Skills Matrix)
              </h3>
              <p className="text-[11px] text-muted-ink">
                Kliknij dowolną komórkę (Agent × Skill), aby przejrzeć biegłość, brakujące grupy narzędzi lub uruchomić Auto-Assign Training.
              </p>
            </div>
            <div className="hidden sm:flex items-center gap-3 text-[11px] text-muted-ink">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-ok" /> Ekspert (≥85%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-accent" /> Kompetentny (60–84%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-warn" /> W trakcie (1–59%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-danger" /> Brak (0%)
              </span>
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left text-xs">
              <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                <tr>
                  <th className="px-4 py-2.5 min-w-[200px]">Agent Zespołu</th>
                  {skillsCatalog.map((sk) => (
                    <th key={sk.slug} className="px-3 py-2.5 min-w-[140px]">
                      <span className="font-mono text-[11px] text-ink block truncate max-w-[150px]">
                        {sk.slug}
                      </span>
                      <span className="text-[10px] font-normal text-muted-ink font-mono tabular-nums block">
                        {sk.latestVersion} · {sk.competentAgentsCount}/{agents.length} agentów
                      </span>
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
                      <span className="text-[11px] text-muted-ink font-mono block mt-0.5">
                        {agent.agentId} · {agent.primaryToolGroups.length} grup MCP
                      </span>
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
                          <span className="text-[10px] text-muted-ink font-mono tabular-nums block mt-0.5">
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
                <span className="text-[11px] font-mono text-accent block">
                  Inspektor Komórki Macierzy (Agent × Skill)
                </span>
                <h3 className="text-sm font-bold text-ink mt-0.5">
                  {inspectedAgent.agentName} → {inspectedSkill.name}
                </h3>
                <p className="text-xs text-muted-ink mt-1">{inspectedSkill.description}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 font-mono tabular-nums text-xs">
                <div className="p-2.5 bg-raised rounded-md border border-line">
                  <span className="text-[11px] font-sans text-muted-ink block">Aktualna Biegłość</span>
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
                  <span className="text-[11px] font-sans text-muted-ink block">Wersja i Przebiegi</span>
                  <span className="text-sm font-bold text-ink">
                    {inspectedProficiency?.assignedVersion ?? 'brak'} ·{' '}
                    {inspectedProficiency?.verifiedRunsCount ?? 0} runów
                  </span>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <span className="font-semibold text-ink block mb-1">
                    Wymagane grupy narzędzi MCP dla skilla:
                  </span>
                  <p className="font-mono text-[11px] text-ink">
                    {inspectedSkill.requiredToolGroups.join(' · ')}
                  </p>
                </div>
                <div>
                  <span className="font-semibold text-ink block mb-1">
                    Aktualne grupy narzędzi agenta ({inspectedAgent.agentId}):
                  </span>
                  <p className="font-mono text-[11px] text-ink">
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
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold bg-accent hover:bg-accent text-on-accent cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>
                    {trainingBusyKey === `${inspectedAgent.agentId}:${inspectedSkill.slug}`
                      ? 'Uruchamianie sesji treningowej...'
                      : (inspectedProficiency?.proficiencyScore ?? 0) < 85
                        ? `Auto-Assign Training (${inspectedProficiency?.proficiencyScore ?? 0}% → 92%)`
                        : 'Doszkol Agenta (Re-Train Skill)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('training', inspectedSkill.slug)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium border border-line hover:bg-raised text-ink cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Otwórz historię w Sesjach Treningowych</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-muted-ink">
              Wybierz komórkę z macierzy po lewej stronie, aby wyświetlić szczegóły kompetencji agenta.
            </div>
          )}
        </div>
      </div>

      {/* Recent Auto-Assigned Training Sessions History */}
      <div className="bg-surface border border-line rounded-lg p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div>
            <h3 className="text-xs font-semibold text-ink">
              Rejestr Automatycznie Przypisanych Sesji Treningowych (Auto-Assign Training Log)
            </h3>
            <p className="text-[11px] text-muted-ink">
              Każde auto-szkolenie tworzy lub aktualizuje procedurę <code className="font-mono">SKILL.md</code>, rozszerza grupy narzędzi MCP agenta i zapisuje punkt kontrolny w Sesjach Treningowych.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('training')}
            className="text-xs font-medium text-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
          >
            Przejdź do Sesji Treningowych →
          </button>
        </div>

        {recentTrainings.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-ink">
            Brak uruchomionych auto-szkoleń w bieżącej sesji. Kliknij „Auto-Assign Training” przy dowolnej luce kompetencyjnej powyżej.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-raised text-muted-ink font-semibold border-b border-line">
                <tr>
                  <th className="px-3 py-2">Czas</th>
                  <th className="px-3 py-2">Agent</th>
                  <th className="px-3 py-2">Przeszkolony Skill</th>
                  <th className="px-3 py-2">Rozszerzone Grupy MCP</th>
                  <th className="px-3 py-2 text-right">Przyrost Biegłości</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {recentTrainings.map((trn) => (
                  <tr key={trn.id}>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-[11px] text-muted-ink">
                      {formatTimestamp(trn.assignedAt)}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-ink">
                      {trn.agentName}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-accent">
                      {trn.skillSlug}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-ink">
                      {trn.addedToolGroups.length > 0 ? `+${trn.addedToolGroups.join(', +')}` : 'pełne pokrycie'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-ok">
                      {trn.previousScore}% → {trn.newScore}%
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
