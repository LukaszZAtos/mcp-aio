import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  BookMarked,
  CheckCircle2,
  Coins,
  Copy,
  Database,
  FileCheck2,
  Filter,
  GitCommit,
  History,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { apiRequest as apiFetch } from '../lib/api'
import type {
  AgentCostAttributionItem,
  AgentCostAttributionReport,
  KnowledgeVaultCategory,
  KnowledgeVaultEntry,
  KnowledgeVaultIntegrityReport,
} from '../types'

const VAULT_CATEGORY_LABELS: Record<KnowledgeVaultCategory, string> = {
  security_finding: 'Ustalenie bezpieczeństwa',
  architecture_decision: 'Decyzja architektoniczna',
  verified_protocol: 'Zweryfikowany protokół',
  domain_invariant: 'Niezmiennik domenowy',
  incident_postmortem: 'Postmortem incydentu',
}

export const AgentCostAttributionView: React.FC<{
  refreshKey?: number
  onChanged?: () => void
}> = ({ refreshKey, onChanged }) => {
  const [report, setReport] = useState<AgentCostAttributionReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [workflowFilter, setWorkflowFilter] = useState('')
  const [workflowKindFilter, setWorkflowKindFilter] = useState<string>('all')

  // Budget allocation editor state
  const [budgetTargetType, setBudgetTargetType] = useState<'agent' | 'project'>('agent')
  const [budgetTargetId, setBudgetTargetId] = useState('architect-alpha')
  const [budgetAmountUsd, setBudgetAmountUsd] = useState('1.80')
  const [budgetJustification, setBudgetJustification] = useState('')
  const [savingBudget, setSavingBudget] = useState(false)
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null)

  // New attribution record form state
  const [showRecordForm, setShowRecordForm] = useState(false)
  const [recAgentId, setRecAgentId] = useState('coder-beta')
  const [recProjectId, setRecProjectId] = useState('proj_mcp_platform_core')
  const [recWorkflowName, setRecWorkflowName] = useState('')
  const [recModel, setRecModel] = useState('gemini-2.5-flash')
  const [recPromptTokens, setRecPromptTokens] = useState('42000')
  const [recCompletionTokens, setRecCompletionTokens] = useState('18000')
  const [recToolTokens, setRecToolTokens] = useState('15000')
  const [recNote, setRecNote] = useState('')
  const [recordingCost, setRecordingCost] = useState(false)

  // Future Cost Predictor & Budget Alert Threshold state
  const [selectedPredictorProjectId, setSelectedPredictorProjectId] = useState<string>('proj_mcp_platform_core')
  const [planProjectId, setPlanProjectId] = useState('proj_mcp_platform_core')
  const [planProjectName, setPlanProjectName] = useState('MCP-AIO Core & FinOps Governance')
  const [planAgentId, setPlanAgentId] = useState('verifier-gamma')
  const [planTaskTitle, setPlanTaskTitle] = useState('')
  const [planModel, setPlanModel] = useState('gemini-2.5-pro')
  const [planRunsCount, setPlanRunsCount] = useState('6')
  const [planTokensPerRun, setPlanTokensPerRun] = useState('68000')
  const [planComplexity, setPlanComplexity] = useState<'standard' | 'intensive' | 'deep_audit'>('intensive')
  const [addingPlannedTask, setAddingPlannedTask] = useState(false)

  const [alertConfigProjectId, setAlertConfigProjectId] = useState('proj_mcp_platform_core')
  const [alertDefinedLimitUsd, setAlertDefinedLimitUsd] = useState('0.55')
  const [alertThresholdPct, setAlertThresholdPct] = useState('85')
  const [alertHorizonDays, setAlertHorizonDays] = useState('14')
  const [savingAlertConfig, setSavingAlertConfig] = useState(false)
  const [acknowledgingAlertId, setAcknowledgingAlertId] = useState<string | null>(null)

  const loadReport = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await apiFetch<AgentCostAttributionReport>('/api/cost-attribution')
      setReport(data)
      if (!selectedAgentId && data.agentAttributions.length > 0) {
        setSelectedAgentId(data.agentAttributions[0]!.agentId)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać raportu atrybucji kosztów.')
    } finally {
      setLoading(false)
    }
  }, [selectedAgentId])

  useEffect(() => {
    void loadReport()
  }, [loadReport, refreshKey])

  const selectedAgent: AgentCostAttributionItem | null = useMemo(() => {
    if (!report) return null
    return (
      report.agentAttributions.find((a) => a.agentId === selectedAgentId) ??
      report.agentAttributions[0] ??
      null
    )
  }, [report, selectedAgentId])

  const filteredWorkflows = useMemo(() => {
    if (!report) return []
    const q = workflowFilter.trim().toLowerCase()
    return report.workflowConsumptions.filter((w) => {
      if (workflowKindFilter !== 'all' && w.kind !== workflowKindFilter) return false
      if (!q) return true
      return (
        w.workflowName.toLowerCase().includes(q) ||
        w.agentId.toLowerCase().includes(q) ||
        w.projectId.toLowerCase().includes(q) ||
        w.model.toLowerCase().includes(q)
      )
    })
  }, [report, workflowFilter, workflowKindFilter])

  const handleSelectAgentForBudget = (agent: AgentCostAttributionItem) => {
    setSelectedAgentId(agent.agentId)
    setBudgetTargetType('agent')
    setBudgetTargetId(agent.agentId)
    setBudgetAmountUsd(agent.allocatedBudgetUsd.toFixed(2))
    setBudgetJustification(agent.allocationJustification)
  }

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = Number.parseFloat(budgetAmountUsd)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Podaj dodatnią kwotę budżetu USD.')
      return
    }
    setSavingBudget(true)
    setError(null)
    setFeedbackMsg(null)
    try {
      const res = await apiFetch<{ report: AgentCostAttributionReport }>('/api/cost-attribution/budgets', {
        method: 'PATCH',
        body: JSON.stringify({
          targetType: budgetTargetType,
          targetId: budgetTargetId.trim(),
          allocatedBudgetUsd: amount,
          justificationNote: budgetJustification.trim() || undefined,
        }),
      })
      setReport(res.report)
      setFeedbackMsg(`Zaktualizowano budżet dla ${budgetTargetType === 'agent' ? 'agenta' : 'projektu'} ${budgetTargetId} ($${amount.toFixed(2)}).`)
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać alokacji budżetu.')
    } finally {
      setSavingBudget(false)
    }
  }

  const handleRecordAttribution = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!recWorkflowName.trim()) {
      setError('Podaj nazwę workflow lub zadania.')
      return
    }
    setRecordingCost(true)
    setError(null)
    setFeedbackMsg(null)
    try {
      const res = await apiFetch<{ report: AgentCostAttributionReport }>('/api/cost-attribution/record', {
        method: 'POST',
        body: JSON.stringify({
          agentId: recAgentId.trim(),
          projectId: recProjectId.trim(),
          workflowName: recWorkflowName.trim(),
          model: recModel,
          promptTokens: Number.parseInt(recPromptTokens, 10) || 0,
          completionTokens: Number.parseInt(recCompletionTokens, 10) || 0,
          toolResultTokens: Number.parseInt(recToolTokens, 10) || 0,
          verifiedOutcome: true,
          note: recNote.trim() || null,
        }),
      })
      setReport(res.report)
      setRecWorkflowName('')
      setRecNote('')
      setShowRecordForm(false)
      setFeedbackMsg('Zarejestrowano nowy wpis atrybucji kosztu inferencji.')
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zarejestrować kosztu.')
    } finally {
      setRecordingCost(false)
    }
  }

  const handleAddPlannedDojoTask = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!planTaskTitle.trim()) {
      setError('Podaj tytuł planowanego zadania Dojo.')
      return
    }
    setAddingPlannedTask(true)
    setError(null)
    setFeedbackMsg(null)
    try {
      const res = await apiFetch<{
        report: AgentCostAttributionReport
        triggeredAlert: { message: string } | null
      }>('/api/cost-attribution/predictor/tasks', {
        method: 'POST',
        body: JSON.stringify({
          projectId: planProjectId.trim(),
          projectName: planProjectName.trim() || undefined,
          agentId: planAgentId.trim(),
          taskTitle: planTaskTitle.trim(),
          model: planModel,
          plannedRunsCount: Number.parseInt(planRunsCount, 10) || 1,
          estimatedTokensPerRun: Number.parseInt(planTokensPerRun, 10) || 40000,
          complexityTier: planComplexity,
        }),
      })
      setReport(res.report)
      setSelectedPredictorProjectId(planProjectId.trim())
      setPlanTaskTitle('')
      setFeedbackMsg(
        res.triggeredAlert
          ? `Dodano planowane zadanie Dojo — wyzwolono powiadomienie systemowe: ${res.triggeredAlert.message}`
          : `Dodano planowane zadanie Dojo dla projektu ${planProjectId.trim()} i przeliczono prognozę kosztów.`,
      )
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się dodać planowanego zadania Dojo.')
    } finally {
      setAddingPlannedTask(false)
    }
  }

  const handleSaveAlertThreshold = async (e: React.FormEvent) => {
    e.preventDefault()
    const limitUsd = Number.parseFloat(alertDefinedLimitUsd)
    const thresholdPct = Number.parseFloat(alertThresholdPct)
    const horizonDays = Number.parseInt(alertHorizonDays, 10) || 14
    if (!Number.isFinite(limitUsd) || limitUsd <= 0) {
      setError('Podaj dodatni limit budżetowy projektu (USD).')
      return
    }
    setSavingAlertConfig(true)
    setError(null)
    setFeedbackMsg(null)
    try {
      const res = await apiFetch<{
        report: AgentCostAttributionReport
        triggeredAlert: { message: string } | null
      }>('/api/cost-attribution/predictor/thresholds', {
        method: 'PATCH',
        body: JSON.stringify({
          projectId: alertConfigProjectId.trim(),
          definedLimitUsd: limitUsd,
          alertThresholdPct: Number.isFinite(thresholdPct) ? thresholdPct : 85,
          projectionHorizonDays: horizonDays,
        }),
      })
      setReport(res.report)
      setSelectedPredictorProjectId(alertConfigProjectId.trim())
      setFeedbackMsg(
        res.triggeredAlert
          ? `Zaktualizowano limit projektu ${alertConfigProjectId} ($${limitUsd.toFixed(2)}, próg ${thresholdPct}%) — aktywowano alert budżetowy!`
          : `Zaktualizowano próg alertu budżetowego projektu ${alertConfigProjectId} ($${limitUsd.toFixed(2)}, próg ${thresholdPct}%).`,
      )
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać progu alertu budżetowego.')
    } finally {
      setSavingAlertConfig(false)
    }
  }

  const handleAcknowledgeAlert = async (alertId: string) => {
    setAcknowledgingAlertId(alertId)
    setError(null)
    try {
      const res = await apiFetch<{ report: AgentCostAttributionReport }>(
        `/api/cost-attribution/predictor/alerts/${encodeURIComponent(alertId)}/acknowledge`,
        { method: 'POST' },
      )
      setReport(res.report)
      setFeedbackMsg(`Powiadomienie alertu budżetowego (${alertId}) zostało oznaczone jako potwierdzone przez operatora.`)
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się potwierdzić alertu budżetowego.')
    } finally {
      setAcknowledgingAlertId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-sky-600 dark:text-sky-400">
            <Coins className="w-3.5 h-3.5" />
            <span>FinOps & Atrybucja Zasobów AI · Future Cost Predictor</span>
          </div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
            Atrybucja Kosztów Agentów i Predyktor Przyszłych Kosztów (Cost Attribution & Predictor)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl">
            Mapowanie rzeczywistego zużycia tokenów (Prompt · Completion · Tool Result) do agentów i projektów oraz prognozowanie przyszłych kosztów inferencji na podstawie historycznych wzorców wykonań i zaplanowanych zadań Dojo z automatycznym progiem alertów budżetowych.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRecordForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 text-xs font-medium transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showRecordForm ? 'Ukryj formularz wpisu' : 'Zarejestruj atrybucję kosztu'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadReport()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Odśwież</span>
          </button>
        </div>
      </div>

      {/* System Budget Alert Notifications Banner */}
      {report && report.futureCostPredictor?.activeAlerts?.length > 0 && (
        <div
          role="region"
          aria-label="Systemowe Powiadomienia Alertów Budżetowych"
          className="border border-amber-500/50 bg-amber-500/10 dark:bg-amber-950/30 rounded p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 pb-2">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-700 dark:text-amber-300 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
              <span>
                Systemowe Powiadomienia Budżetowe ({report.futureCostPredictor.activeAlerts.length} aktywne alerty prognozy kosztów)
              </span>
            </div>
            <span className="text-xs font-mono tabular-nums text-amber-700/80 dark:text-amber-300/80">
              Horyzont predykcji: {report.futureCostPredictor.projectionHorizonDays} dni · Przekroczenia limitów: {report.futureCostPredictor.summary.projectsExceedingLimitCount}
            </span>
          </div>
          <div className="space-y-2.5">
            {report.futureCostPredictor.activeAlerts.map((alert) => (
              <div
                key={alert.id}
                className={`p-3 rounded border text-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                  alert.severity === 'critical'
                    ? 'border-rose-500/50 bg-rose-500/10 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100'
                    : 'border-amber-500/40 bg-white/80 dark:bg-slate-900/80 text-slate-900 dark:text-slate-100'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-mono">
                    <span
                      className={`uppercase font-semibold ${
                        alert.severity === 'critical'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      [{alert.severity === 'critical' ? 'CRITICAL BUDGET OVERAGE' : 'BUDGET THRESHOLD WARNING'}]
                    </span>
                    <span className="font-semibold">{alert.projectName}</span>
                    <span className="text-slate-500">({alert.projectId})</span>
                    <span className="tabular-nums">
                      · Prognoza: ${alert.projectedTotalCostUsd.toFixed(4)} / Limit: ${alert.definedLimitUsd.toFixed(2)} ({alert.projectedUtilizationPct}%)
                    </span>
                    {alert.overageUsd > 0 && (
                      <span className="text-rose-600 dark:text-rose-400 font-semibold tabular-nums">
                        · Nadwyżka: +${alert.overageUsd.toFixed(4)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed">{alert.message}</p>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                    Zadania wyzwalające: {alert.triggeringTasks.join(' · ') || 'Bieżące obciążenie Dojo'} · Rekomendacja: {alert.recommendedMitigation}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {alert.acknowledged ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono text-[11px]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Potwierdzono</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleAcknowledgeAlert(alert.id)}
                      disabled={acknowledgingAlertId === alert.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-amber-500/50 bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-100 font-medium text-xs transition-colors disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {acknowledgingAlertId === alert.id ? 'Potwierdzanie…' : 'Potwierdź alert (Acknowledge)'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 px-4 py-3 rounded text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="underline">
            Zamknij
          </button>
        </div>
      )}

      {feedbackMsg && (
        <div className="border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-4 py-2.5 rounded text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
          <button type="button" onClick={() => setFeedbackMsg(null)} className="underline">
            OK
          </button>
        </div>
      )}

      {/* Optional Record Form */}
      {showRecordForm && (
        <form
          onSubmit={handleRecordAttribution}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded p-4 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Rejestracja wpisu księgi atrybucji kosztów (`POST /api/cost-attribution/record`)
            </h2>
            <span className="text-xs font-mono text-slate-500">Automatyczna wycena wg tabeli modeli</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Agent ID
              </label>
              <input
                type="text"
                value={recAgentId}
                onChange={(e) => setRecAgentId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Project ID
              </label>
              <input
                type="text"
                value={recProjectId}
                onChange={(e) => setRecProjectId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Model inferencji
              </label>
              <select
                value={recModel}
                onChange={(e) => setRecModel(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
              >
                <option value="gemini-2.5-flash">gemini-2.5-flash ($0.30 / $2.50 / 1M)</option>
                <option value="gemini-2.5-pro">gemini-2.5-pro ($1.25 / $10.00 / 1M)</option>
                <option value="claude-3-7-sonnet">claude-3-7-sonnet ($3.00 / $15.00 / 1M)</option>
                <option value="gpt-4o">gpt-4o ($2.50 / $10.00 / 1M)</option>
                <option value="hermes-3-llama-3.1-70b">hermes-3-llama-3.1-70b ($0.60 / $0.90 / 1M)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nazwa workflow / zadania
              </label>
              <input
                type="text"
                value={recWorkflowName}
                onChange={(e) => setRecWorkflowName(e.target.value)}
                placeholder="np. Audyt kontraktów SHA-256 i testy Dojo"
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tokeny Prompt (Input)
              </label>
              <input
                type="number"
                min={0}
                value={recPromptTokens}
                onChange={(e) => setRecPromptTokens(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tokeny Completion (Output)
              </label>
              <input
                type="number"
                min={0}
                value={recCompletionTokens}
                onChange={(e) => setRecCompletionTokens(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tokeny Wyników Narzędzi MCP
              </label>
              <input
                type="number"
                min={0}
                value={recToolTokens}
                onChange={(e) => setRecToolTokens(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Uzasadnienie biznesowe / Notatka
              </label>
              <input
                type="text"
                value={recNote}
                onChange={(e) => setRecNote(e.target.value)}
                placeholder="Zweryfikowany efekt operacyjny..."
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRecordForm(false)}
              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={recordingCost}
              className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium disabled:opacity-50"
            >
              {recordingCost ? 'Zapisywanie…' : 'Zapisz wpis atrybucji'}
            </button>
          </div>
        </form>
      )}

      {loading && !report ? (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded p-8 text-center text-sm text-slate-500">
          Agregacja telemetrii kosztów inferencji z RunStore, TraceStore i OrchestratorStore…
        </div>
      ) : report ? (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Łączny koszt inferencji (USD)</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                ${report.summary.totalInferenceCostUsd.toFixed(4)}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                Budżet: ${report.summary.totalAllocatedBudgetUsd.toFixed(2)} · Wykorzystanie: {report.summary.budgetUtilizationPct}%
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Łączne zużycie tokenów</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {report.summary.totalTokensConsumed.toLocaleString()}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                In: {report.summary.totalPromptTokens.toLocaleString()} · Out: {report.summary.totalCompletionTokens.toLocaleString()} · Tool: {report.summary.totalToolResultTokens.toLocaleString()}
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Śr. koszt za zweryfikowany wynik</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                ${report.summary.avgCostPerVerifiedOutcomeUsd.toFixed(4)}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                {report.summary.workflowsAnalyzedCount} przeanalizowanych workflow · {report.summary.activeAgentsCount} agentów
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Główny konsument tokenów</div>
              <div className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100 mt-1 truncate">
                {report.summary.topConsumingAgent?.agentId ?? '—'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums truncate">
                ${report.summary.topConsumingAgent?.costUsd.toFixed(4) ?? '0.0000'} · {report.summary.topConsumingAgent?.tokens.toLocaleString() ?? 0} tok · Projekt: {report.summary.topConsumingProject?.projectId ?? '—'}
              </div>
            </div>
          </div>

          {/* Future Cost Predictor & Budget Alert Threshold Engine */}
          {report.futureCostPredictor && (
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-sky-600 dark:text-sky-400">
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>Future Cost Predictor · Horyzont {report.futureCostPredictor.projectionHorizonDays} dni</span>
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    Predyktor Przyszłych Kosztów i Alerty Budżetowe (Historical Patterns + Planned Dojo Tasks)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Prognoza kosztów inferencji na podstawie historycznych wzorców wykonań (śr. tokeny/run, P95, narzut retry) oraz zaplanowanych zadań Dojo wraz z progiem powiadomień Budget Alert.
                  </p>
                </div>
                <div className="text-right font-mono tabular-nums text-xs">
                  <div className="text-slate-900 dark:text-slate-100 font-semibold">
                    Prognoza łączna: ${report.futureCostPredictor.summary.totalProjectedCostUsd.toFixed(4)} / Limity: ${report.futureCostPredictor.summary.totalDefinedLimitsUsd.toFixed(2)} ({report.futureCostPredictor.summary.overallProjectedUtilizationPct}%)
                  </div>
                  <div className="text-slate-500">
                    Bieżące: ${report.futureCostPredictor.summary.totalCurrentSpendUsd.toFixed(4)} · Planowane Dojo: +${report.futureCostPredictor.summary.totalProjectedAdditionalCostUsd.toFixed(4)} · Aktywne alerty: {report.futureCostPredictor.summary.activeBudgetAlertsCount}
                  </div>
                </div>
              </div>

              {/* Historical Calibration Strip */}
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                <span>
                  Kalibracja historyczna: {report.futureCostPredictor.historicalCalibration.totalHistoricalRunsSampled} przebiegów · Śr. {report.futureCostPredictor.historicalCalibration.historicalAvgTokensPerRun.toLocaleString()} tok/run · P95 {report.futureCostPredictor.historicalCalibration.historicalP95TokensPerRun.toLocaleString()} tok/run · Narzut retry ×{report.futureCostPredictor.historicalCalibration.historicalRetryMultiplier.toFixed(2)}
                </span>
                <span>
                  Struktura tokenów: Prompt {report.futureCostPredictor.historicalCalibration.promptTokenSharePct}% · Completion {report.futureCostPredictor.historicalCalibration.completionTokenSharePct}% · Tool Result {report.futureCostPredictor.historicalCalibration.toolResultTokenSharePct}%
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
                {/* Left 7 cols: Project Future Cost Projections & Planned Dojo Tasks */}
                <div className="lg:col-span-7 divide-y divide-slate-200 dark:divide-slate-800">
                  {report.futureCostPredictor.projectProjections.map((proj) => {
                    const isSelected = selectedPredictorProjectId === proj.projectId
                    const barPct = Math.min(100, Math.round(proj.projectedUtilizationPct))
                    const currentPct = Math.min(
                      100,
                      Math.round((proj.currentSpendUsd / Math.max(0.01, proj.definedProjectLimitUsd)) * 100),
                    )
                    return (
                      <div
                        key={proj.projectId}
                        onClick={() => {
                          setSelectedPredictorProjectId(proj.projectId)
                          setPlanProjectId(proj.projectId)
                          setPlanProjectName(proj.projectName)
                          setAlertConfigProjectId(proj.projectId)
                          setAlertDefinedLimitUsd(proj.definedProjectLimitUsd.toFixed(2))
                          setAlertThresholdPct(String(proj.alertThresholdPct))
                        }}
                        className={`p-4 space-y-3 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-sky-500/5 dark:bg-sky-500/10'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-sky-600 dark:text-sky-400 font-semibold">
                                {proj.projectId}
                              </span>
                              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {proj.projectName}
                              </span>
                              <span
                                className={`font-mono text-[11px] uppercase px-2 py-0.5 rounded border ${
                                  proj.status === 'budget_alert_triggered'
                                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                    : proj.status === 'approaching_threshold'
                                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                      : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {proj.status === 'budget_alert_triggered'
                                  ? 'Przekroczony limit — Budget Alert'
                                  : proj.status === 'approaching_threshold'
                                    ? `Przekroczono próg alertu (${proj.alertThresholdPct}%)`
                                    : 'W bezpiecznym budżecie'}
                              </span>
                            </div>
                            <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                              Wzorzec historyczny ({proj.historicalExecutionPattern.sampleRunsCount} runów): śr. {proj.historicalExecutionPattern.avgTokensPerRun.toLocaleString()} tok/run (${proj.historicalExecutionPattern.avgCostPerRunUsd.toFixed(4)}) · Retry ×{proj.historicalExecutionPattern.retryOverheadMultiplier.toFixed(2)} · Model: {proj.historicalExecutionPattern.dominantModel}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums text-xs">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              Prognoza: ${proj.projectedTotalCostUsd.toFixed(4)} / Limit: ${proj.definedProjectLimitUsd.toFixed(2)} ({proj.projectedUtilizationPct}%)
                            </div>
                            <div className="text-slate-500">
                              Bieżące: ${proj.currentSpendUsd.toFixed(4)} + Dojo ({proj.plannedRunsTotal} runów): +${proj.projectedAdditionalCostUsd.toFixed(4)} · P90: ${proj.p90ProjectedTotalCostUsd.toFixed(4)}
                            </div>
                          </div>
                        </div>

                        {/* Visual Projection Bar with Budget Alert Threshold marker */}
                        <div className="space-y-1">
                          <div className="relative h-2.5 w-full rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="absolute left-0 top-0 bottom-0 bg-sky-600 dark:bg-sky-500"
                              style={{ width: `${currentPct}%` }}
                              title={`Bieżące wydatki: $${proj.currentSpendUsd.toFixed(4)}`}
                            />
                            <div
                              className={`absolute top-0 bottom-0 ${
                                proj.status === 'budget_alert_triggered'
                                  ? 'bg-rose-500'
                                  : proj.status === 'approaching_threshold'
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500/80'
                              }`}
                              style={{
                                left: `${currentPct}%`,
                                width: `${Math.max(0, barPct - currentPct)}%`,
                              }}
                              title={`Prognozowany koszt zaplanowanych zadań Dojo: +$${proj.projectedAdditionalCostUsd.toFixed(4)}`}
                            />
                            <div
                              className="absolute top-0 bottom-0 w-0.5 bg-amber-400 dark:bg-amber-300"
                              style={{ left: `${Math.min(100, proj.alertThresholdPct)}%` }}
                              title={`Próg alertu budżetowego: ${proj.alertThresholdPct}% ($${proj.alertTriggerUsd.toFixed(4)})`}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                            <span>Bieżące: ${proj.currentSpendUsd.toFixed(4)}</span>
                            <span>
                              Próg alertu ({proj.alertThresholdPct}%): ${proj.alertTriggerUsd.toFixed(4)}
                            </span>
                            <span>
                              Limit projektu: ${proj.definedProjectLimitUsd.toFixed(2)}
                              {proj.projectedOverageUsd > 0 ? ` (Nadwyżka: +$${proj.projectedOverageUsd.toFixed(4)})` : ''}
                            </span>
                          </div>
                        </div>

                        {/* Planned Dojo Tasks for this Project */}
                        <div className="space-y-1.5 pt-1">
                          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                            Zaplanowane zadania Dojo ({proj.plannedDojoTasksCount} zadań · {proj.plannedRunsTotal} przebiegów):
                          </div>
                          <div className="space-y-1">
                            {proj.plannedTasks.map((task) => (
                              <div
                                key={task.id}
                                className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 px-2.5 rounded border border-slate-200 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-900/50"
                              >
                                <div className="min-w-0">
                                  <span className="font-medium text-slate-900 dark:text-slate-100">
                                    {task.taskTitle}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-500 ml-2">
                                    {task.agentId} · {task.model} · {task.complexityTier} · {task.source}
                                  </span>
                                </div>
                                <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                                  {task.plannedRunsCount}× ({task.projectedAdditionalTokens.toLocaleString()} tok) · +${task.projectedAdditionalCostUsd.toFixed(4)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Right 5 cols: Interactive Planned Dojo Task Modeler & Budget Alert Threshold Configuration */}
                <div className="lg:col-span-5 p-4 space-y-5">
                  <form onSubmit={handleAddPlannedDojoTask} className="space-y-3">
                    <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
                      <div className="text-xs font-mono uppercase tracking-wider text-sky-600 dark:text-sky-400">
                        Symulacja Obciążenia Dojo (`POST /api/cost-attribution/predictor/tasks`)
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        Dodaj planowane zadanie Dojo do prognozy projektu
                      </h3>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Project ID</label>
                        <input
                          type="text"
                          value={planProjectId}
                          onChange={(e) => setPlanProjectId(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Agent wykonawczy</label>
                        <input
                          type="text"
                          value={planAgentId}
                          onChange={(e) => setPlanAgentId(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        Tytuł zaplanowanego zadania treningowego / audytowego Dojo
                      </label>
                      <input
                        type="text"
                        value={planTaskTitle}
                        onChange={(e) => setPlanTaskTitle(e.target.value)}
                        placeholder="np. Pełny audyt regresji kontraktów MCP i testy obciążeniowe Dojo"
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                        required
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Model</label>
                        <select
                          value={planModel}
                          onChange={(e) => setPlanModel(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
                        >
                          <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                          <option value="gemini-2.5-pro">gemini-2.5-pro</option>
                          <option value="claude-3-7-sonnet">claude-3-7-sonnet</option>
                          <option value="gpt-4o">gpt-4o</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Liczba runów</label>
                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={planRunsCount}
                          onChange={(e) => setPlanRunsCount(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Tokeny / run</label>
                        <input
                          type="number"
                          min={1000}
                          step={1000}
                          value={planTokensPerRun}
                          onChange={(e) => setPlanTokensPerRun(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Złożoność</label>
                        <select
                          value={planComplexity}
                          onChange={(e) =>
                            setPlanComplexity(e.target.value as 'standard' | 'intensive' | 'deep_audit')
                          }
                          className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
                        >
                          <option value="standard">standard (1.0×)</option>
                          <option value="intensive">intensive (1.28×)</option>
                          <option value="deep_audit">deep_audit (1.6×)</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={addingPlannedTask}
                      className="w-full py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors disabled:opacity-50"
                    >
                      {addingPlannedTask
                        ? 'Przeliczanie prognozy kosztów…'
                        : 'Dodaj planowane zadanie Dojo i przelicz prognozę'}
                    </button>
                  </form>

                  <form
                    onSubmit={handleSaveAlertThreshold}
                    className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div>
                      <div className="text-xs font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        Próg Powiadomień Budget Alert (`PATCH /api/cost-attribution/predictor/thresholds`)
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        Skonfiguruj limit projektu i próg wyzwalania alertu systemowego
                      </h3>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Project ID</label>
                        <input
                          type="text"
                          value={alertConfigProjectId}
                          onChange={(e) => setAlertConfigProjectId(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Limit projektu ($)</label>
                        <input
                          type="number"
                          step="0.05"
                          min="0.05"
                          value={alertDefinedLimitUsd}
                          onChange={(e) => setAlertDefinedLimitUsd(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Próg alertu (%)</label>
                        <input
                          type="number"
                          min="50"
                          max="100"
                          value={alertThresholdPct}
                          onChange={(e) => setAlertThresholdPct(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums"
                          required
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={savingAlertConfig}
                      className="w-full py-1.5 rounded border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-200 text-xs font-medium transition-colors disabled:opacity-50"
                    >
                      {savingAlertConfig
                        ? 'Zapisywanie progu alertu…'
                        : 'Zapisz limit projektu i próg Budget Alert'}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {/* Master-Detail: Per-Agent Attribution Table + Selected Agent Inspector & Budget Editor */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Atrybucja Kosztów per Agent (Indywidualne Zużycie i ROI)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Kliknij wiersz agenta, aby zbadać rozkład tokenów i zmodyfikować przydzielony budżet.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {report.agentAttributions.length} agentów
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono uppercase">
                      <th className="py-2.5 px-3">Agent / Rola</th>
                      <th className="py-2.5 px-3 text-right">Tokeny</th>
                      <th className="py-2.5 px-3 text-right">Koszt USD</th>
                      <th className="py-2.5 px-3 text-right">Budżet</th>
                      <th className="py-2.5 px-3 text-right">Koszt / Sukces</th>
                      <th className="py-2.5 px-3">Status Uzasadnienia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                    {report.agentAttributions.map((agent) => {
                      const isSelected = selectedAgent?.agentId === agent.agentId
                      return (
                        <tr
                          key={agent.agentId}
                          onClick={() => handleSelectAgentForBudget(agent)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-sky-500/10 dark:bg-sky-500/15'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                              {agent.agentId}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                              {agent.role} · {agent.dominantModel}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {agent.totalTokens.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            ${agent.inferenceCostUsd.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="text-slate-700 dark:text-slate-300">
                              ${agent.allocatedBudgetUsd.toFixed(2)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {agent.budgetUtilizationPct}%
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            ${agent.costPerVerifiedOutcomeUsd.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            {agent.roiJustificationStatus === 'over_budget_review' ? (
                              <span className="text-amber-600 dark:text-amber-400">
                                Przekroczony budżet — rewizja
                              </span>
                            ) : agent.roiJustificationStatus === 'high_consumption_justified' ? (
                              <span className="text-sky-600 dark:text-sky-400">
                                Wysoki pobór — uzasadniony
                              </span>
                            ) : (
                              <span className="text-emerald-600 dark:text-emerald-400">
                                Optymalne ROI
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

            {/* Right Inspector: Selected Agent Breakdown & Resource Budget Justification Editor */}
            <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded p-4 space-y-4">
              {selectedAgent ? (
                <>
                  <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase tracking-wider text-sky-600 dark:text-sky-400">
                        Profil Kosztowy Agenta
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {selectedAgent.succeededRunsCount}/{selectedAgent.runsCount} zweryfikowanych przebiegów
                      </span>
                    </div>
                    <h3 className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100 mt-1">
                      {selectedAgent.agentName} ({selectedAgent.agentId})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {selectedAgent.role} · Model dominujący: <span className="font-mono">{selectedAgent.dominantModel}</span>
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                    <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
                      <div className="text-slate-500">Prompt</div>
                      <div className="text-slate-900 dark:text-slate-100 font-semibold mt-0.5">
                        {selectedAgent.promptTokens.toLocaleString()}
                      </div>
                    </div>
                    <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
                      <div className="text-slate-500">Completion</div>
                      <div className="text-slate-900 dark:text-slate-100 font-semibold mt-0.5">
                        {selectedAgent.completionTokens.toLocaleString()}
                      </div>
                    </div>
                    <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
                      <div className="text-slate-500">Tool Result</div>
                      <div className="text-slate-900 dark:text-slate-100 font-semibold mt-0.5">
                        {selectedAgent.toolResultTokens.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Uzasadnienie alokacji zasobów (Resource Justification)
                    </div>
                    <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-xs text-slate-700 dark:text-slate-300">
                      {selectedAgent.allocationJustification}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Najbardziej zasobożerne workflow agenta
                    </div>
                    <div className="space-y-1.5">
                      {selectedAgent.topWorkflows.map((wf, idx) => (
                        <div
                          key={`${wf.workflowName}_${idx}`}
                          className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded border border-slate-200 dark:border-slate-800/80"
                        >
                          <span className="truncate max-w-[230px] text-slate-800 dark:text-slate-200">
                            {wf.workflowName}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {wf.tokens.toLocaleString()} tok · ${wf.costUsd.toFixed(4)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <form
                    onSubmit={handleSaveBudget}
                    className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Zarządzaj alokacją budżetu USD (`PATCH /api/cost-attribution/budgets`)
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Typ celu</label>
                        <select
                          value={budgetTargetType}
                          onChange={(e) => setBudgetTargetType(e.target.value as 'agent' | 'project')}
                          className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                        >
                          <option value="agent">Agent</option>
                          <option value="project">Projekt</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">ID celu</label>
                        <input
                          type="text"
                          value={budgetTargetId}
                          onChange={(e) => setBudgetTargetId(e.target.value)}
                          className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Budżet (USD)</label>
                        <input
                          type="number"
                          step="0.05"
                          min="0.01"
                          value={budgetAmountUsd}
                          onChange={(e) => setBudgetAmountUsd(e.target.value)}
                          className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">
                        Notatka uzasadniająca przydział zasobów
                      </label>
                      <input
                        type="text"
                        value={budgetJustification}
                        onChange={(e) => setBudgetJustification(e.target.value)}
                        placeholder="Uzasadnienie biznesowe przydziału budżetu..."
                        className="w-full px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingBudget}
                      className="w-full py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors disabled:opacity-50"
                    >
                      {savingBudget ? 'Aktualizowanie budżetu…' : 'Zatwierdź budżet i uzasadnienie'}
                    </button>
                  </form>
                </>
              ) : (
                <div className="text-xs text-slate-500">Wybierz agenta z tabeli po lewej stronie.</div>
              )}
            </div>
          </div>

          {/* Per-Project Cost Attribution Matrix */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Atrybucja Kosztów per Projekt i Strumień Roboczy Orkiestratora
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Rozkład zużycia tokenów i kosztów USD pomiędzy projektami oraz udział poszczególnych agentów.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {report.projectAttributions.length} projektów
              </span>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {report.projectAttributions.map((proj) => (
                <div key={proj.projectId} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-sky-600 dark:text-sky-400">
                          {proj.projectId}
                        </span>
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {proj.projectName}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {proj.justificationSummary}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums text-xs">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        ${proj.inferenceCostUsd.toFixed(4)} / ${proj.allocatedBudgetUsd.toFixed(2)} ({proj.budgetUtilizationPct}%)
                      </div>
                      <div className="text-slate-500">
                        {proj.totalTokens.toLocaleString()} tokenów · {proj.verifiedOutcomesCount}/{proj.workflowsCount} zweryfikowanych workflow
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 pt-1">
                    <span className="text-slate-500">Udział agentów:</span>
                    {proj.contributingAgents.map((ca) => (
                      <span
                        key={ca.agentId}
                        className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900"
                      >
                        {ca.agentId}: {ca.tokens.toLocaleString()} tok (${ca.costUsd.toFixed(4)} · {ca.sharePct}%)
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Workflow Token Consumption Ranking Table */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Ranking Zużycia Tokenów przez Workflow i Przebiegi Dojo
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Identyfikacja najbardziej tokenochłonnych przepływów wraz z rekomendacją optymalizacji FinOps.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={workflowFilter}
                    onChange={(e) => setWorkflowFilter(e.target.value)}
                    placeholder="Filtruj workflow, agenta, model…"
                    className="pl-8 pr-3 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  />
                </div>
                <select
                  value={workflowKindFilter}
                  onChange={(e) => setWorkflowKindFilter(e.target.value)}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                >
                  <option value="all">Wszystkie typy</option>
                  <option value="dojo_run">Przebiegi Dojo (dojo_run)</option>
                  <option value="workflow_pipeline">Potoki Workflow (workflow_pipeline)</option>
                  <option value="multi_agent_collab">Współpraca Agentów (multi_agent_collab)</option>
                  <option value="mcp_tool_session">Sesje Narzędziowe MCP (mcp_tool_session)</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-mono uppercase">
                    <th className="py-2.5 px-3">Workflow / Przepływ</th>
                    <th className="py-2.5 px-3">Agent · Projekt</th>
                    <th className="py-2.5 px-3">Model</th>
                    <th className="py-2.5 px-3 text-right">Tokeny (Udział %)</th>
                    <th className="py-2.5 px-3 text-right">Koszt USD</th>
                    <th className="py-2.5 px-3">Rekomendacja Optymalizacji</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {filteredWorkflows.map((wf) => (
                    <tr key={wf.workflowId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {wf.workflowName}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {wf.workflowId} · {wf.kind}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        <div className="text-slate-800 dark:text-slate-200">{wf.agentId}</div>
                        <div className="text-[11px] text-slate-500">{wf.projectId}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300">
                        {wf.model}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="text-slate-900 dark:text-slate-100 font-medium">
                          {wf.tokensConsumed.toLocaleString()}
                        </div>
                        <div className="text-[11px] text-slate-500">{wf.shareOfTotalPct}% całości</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        ${wf.costUsd.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 max-w-xs">
                        {wf.optimizationRecommendation}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

// ============================================================================
// IMMUTABLE, VERSIONED KNOWLEDGE VAULT VIEW
// ============================================================================

export const KnowledgeVaultView: React.FC<{
  refreshKey?: number
  onChanged?: () => void
}> = ({ refreshKey, onChanged }) => {
  const [entries, setEntries] = useState<KnowledgeVaultEntry[]>([])
  const [integrity, setIntegrity] = useState<KnowledgeVaultIntegrityReport | null>(null)
  const [memoryCandidates, setMemoryCandidates] = useState<
    Array<{ key: string; excerpt: string; tags: string[]; author: string | null; updatedAt: string }>
  >([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null)
  const [selectedVersionNum, setSelectedVersionNum] = useState<number | null>(null)

  // Commit form state
  const [showCommitForm, setShowCommitForm] = useState(false)
  const [commitSlug, setCommitSlug] = useState('')
  const [commitTitle, setCommitTitle] = useState('')
  const [commitCategory, setCommitCategory] = useState<KnowledgeVaultCategory>('verified_protocol')
  const [commitSummary, setCommitSummary] = useState('')
  const [commitContent, setCommitContent] = useState('')
  const [commitTags, setCommitTags] = useState('verified, cross-run, invariant')
  const [commitProjectId, setCommitProjectId] = useState('proj_mcp_platform_core')
  const [commitAgent, setCommitAgent] = useState('architect-alpha')
  const [commitEvidence, setCommitEvidence] = useState('')
  const [committing, setCommitting] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [promotingKey, setPromotingKey] = useState<string | null>(null)

  const loadVault = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (categoryFilter !== 'all') params.set('category', categoryFilter)
      if (searchQuery.trim()) params.set('q', searchQuery.trim())
      const res = await apiFetch<{
        entries: KnowledgeVaultEntry[]
        integrity: KnowledgeVaultIntegrityReport
        ephemeralMemoryCandidates: Array<{
          key: string
          excerpt: string
          tags: string[]
          author: string | null
          updatedAt: string
        }>
      }>(`/api/knowledge-vault?${params.toString()}`)
      setEntries(res.entries)
      setIntegrity(res.integrity)
      setMemoryCandidates(res.ephemeralMemoryCandidates ?? [])
      if (res.entries.length > 0 && (!selectedSlug || !res.entries.some((e) => e.slug === selectedSlug))) {
        setSelectedSlug(res.entries[0]!.slug)
        setSelectedVersionNum(res.entries[0]!.latestVersion)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować Skarbca Wiedzy.')
    } finally {
      setLoading(false)
    }
  }, [categoryFilter, searchQuery, selectedSlug])

  useEffect(() => {
    void loadVault()
  }, [loadVault, refreshKey])

  const selectedEntry = useMemo(() => {
    return entries.find((e) => e.slug === selectedSlug) ?? entries[0] ?? null
  }, [entries, selectedSlug])

  const activeVersionRecord = useMemo(() => {
    if (!selectedEntry) return null
    if (selectedVersionNum !== null) {
      const found = selectedEntry.versions.find((v) => v.version === selectedVersionNum)
      if (found) return found
    }
    return selectedEntry.versions[selectedEntry.versions.length - 1] ?? null
  }, [selectedEntry, selectedVersionNum])

  const handleSelectEntry = (entry: KnowledgeVaultEntry) => {
    setSelectedSlug(entry.slug)
    setSelectedVersionNum(entry.latestVersion)
  }

  const handlePrepareAppendVersion = (entry: KnowledgeVaultEntry) => {
    const latest = entry.versions[entry.versions.length - 1]!
    setCommitSlug(entry.slug)
    setCommitTitle(entry.title)
    setCommitCategory(entry.category)
    setCommitSummary(`Aktualizacja wersji v${entry.latestVersion + 1}: `)
    setCommitContent(latest.content)
    setCommitTags(entry.tags.join(', '))
    setCommitProjectId(entry.projectId ?? 'proj_mcp_platform_core')
    setCommitAgent(latest.verifiedByAgent)
    setCommitEvidence(latest.evidenceRefs.join(', '))
    setShowCommitForm(true)
  }

  const handleCommitChunk = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!commitTitle.trim() || !commitContent.trim()) {
      setError('Podaj tytuł oraz treść zweryfikowanego fragmentu wiedzy.')
      return
    }
    setCommitting(true)
    setError(null)
    setFeedbackMsg(null)
    try {
      const res = await apiFetch<{
        entry: KnowledgeVaultEntry
        committedVersion: { versionId: string; contentSha256: string }
        createdNewEntry: boolean
        integrity: KnowledgeVaultIntegrityReport
      }>('/api/knowledge-vault/commit', {
        method: 'POST',
        body: JSON.stringify({
          slug: commitSlug.trim() || undefined,
          title: commitTitle.trim(),
          category: commitCategory,
          summary: commitSummary.trim() || undefined,
          content: commitContent.trim(),
          tags: commitTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          projectId: commitProjectId.trim() || null,
          verifiedByAgent: commitAgent.trim() || 'operator',
          evidenceRefs: commitEvidence
            .split(',')
            .map((r) => r.trim())
            .filter(Boolean),
        }),
      })
      setIntegrity(res.integrity)
      setShowCommitForm(false)
      setCommitSlug('')
      setCommitTitle('')
      setCommitSummary('')
      setCommitContent('')
      setSelectedSlug(res.entry.slug)
      setSelectedVersionNum(res.entry.latestVersion)
      setFeedbackMsg(
        res.createdNewEntry
          ? `Utworzono niezmienny wpis '${res.entry.slug}' (${res.committedVersion.versionId} · SHA-256: ${res.committedVersion.contentSha256.slice(0, 12)}…).`
          : `Dołączono nową wersję ${res.committedVersion.versionId} do '${res.entry.slug}' (łańcuch SHA-256 zachowany).`,
      )
      await loadVault()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zatwierdzić wpisu w Skarbcu Wiedzy.')
    } finally {
      setCommitting(false)
    }
  }

  const handleVerifyIntegrity = async () => {
    setVerifying(true)
    setError(null)
    try {
      const res = await apiFetch<KnowledgeVaultIntegrityReport>('/api/knowledge-vault/verify', {
        method: 'POST',
      })
      setIntegrity(res)
      setFeedbackMsg(
        res.intact
          ? `Zweryfikowano kryptograficznie ${res.totalVersionsChecked} wersji w ${res.totalEntries} wpisach — łańcuch SHA-256 nienaruszony.`
          : 'Wykryto niezgodność skrótu SHA-256 w Skarbcu Wiedzy!',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd weryfikacji SHA-256.')
    } finally {
      setVerifying(false)
    }
  }

  const handlePromoteMemory = async (memoryKey: string) => {
    setPromotingKey(memoryKey)
    setError(null)
    setFeedbackMsg(null)
    try {
      const res = await apiFetch<{
        entry: KnowledgeVaultEntry
        committedVersion: { versionId: string; contentSha256: string }
        promotedMemoryKey: string
        integrity: KnowledgeVaultIntegrityReport
      }>('/api/knowledge-vault/promote-memory', {
        method: 'POST',
        body: JSON.stringify({
          memoryKey,
          category: 'verified_protocol',
          projectId: 'proj_mcp_platform_core',
        }),
      })
      setIntegrity(res.integrity)
      setSelectedSlug(res.entry.slug)
      setSelectedVersionNum(res.entry.latestVersion)
      setFeedbackMsg(
        `Wypromowano klucz pamięci '${res.promotedMemoryKey}' do niezmiennego Skarbca Wiedzy jako '${res.entry.slug}' (${res.committedVersion.versionId}).`,
      )
      await loadVault()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wypromować klucza pamięci.')
    } finally {
      setPromotingKey(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            <Lock className="w-3.5 h-3.5" />
            <span>Niezmienna Biblioteka Wiedzy SHA-256 (Append-Only Versioned Library)</span>
          </div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
            Skarbiec Wiedzy Agentów (Immutable Knowledge Vault)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl">
            Trwała, wersjonowana biblioteka zweryfikowanych ustaleń bezpieczeństwa, kontraktów architektonicznych i protokołów domenowych. Każdy wpis jest pieczętowany łańcuchem skrótów SHA-256 (`contentSha256` + `previousVersionSha256`), dzięki czemu krytyczne odkrycia przetrwają pomiędzy przebiegami agentów i nie giną w pamięci ulotnej.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCommitSlug('')
              setCommitTitle('')
              setCommitSummary('')
              setCommitContent('')
              setShowCommitForm((v) => !v)
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 text-xs font-medium transition-colors"
          >
            <GitCommit className="w-3.5 h-3.5" />
            <span>{showCommitForm ? 'Ukryj formularz Commit' : 'Zatwierdź wiedzę (Commit Chunk)'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleVerifyIntegrity()}
            disabled={verifying}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>{verifying ? 'Weryfikacja…' : 'Weryfikuj łańcuch SHA-256'}</span>
          </button>
        </div>
      </div>

      {/* Cryptographic Integrity Strip */}
      {integrity && (
        <div
          className={`border rounded px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums ${
            integrity.intact
              ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              Status łańcucha SHA-256:{' '}
              <strong>{integrity.intact ? 'ZWERYFIKOWANY (IMMUTABLE & INTACT)' : 'NARUSZONY'}</strong>
            </span>
          </div>
          <div>
            Wpisów w skarbcu: {integrity.totalEntries} · Zweryfikowanych wersji (v1..vN):{' '}
            {integrity.totalVersionsChecked} · Ostatnia kontrola:{' '}
            {new Date(integrity.verifiedAt).toLocaleTimeString()}
          </div>
        </div>
      )}

      {error && (
        <div className="border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 px-4 py-3 rounded text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="underline">
            Zamknij
          </button>
        </div>
      )}

      {feedbackMsg && (
        <div className="border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-4 py-2.5 rounded text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
          <button type="button" onClick={() => setFeedbackMsg(null)} className="underline">
            OK
          </button>
        </div>
      )}

      {/* Commit Knowledge Chunk Form */}
      {showCommitForm && (
        <form
          onSubmit={handleCommitChunk}
          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded p-4 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Zatwierdź zweryfikowany fragment wiedzy (`POST /api/knowledge-vault/commit`)
            </h2>
            <span className="text-xs font-mono text-slate-500">
              Istniejący slug utworzy kolejną niezmienną wersję vN+1 powiązaną z poprzednim skrótem SHA-256
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Slug (opcjonalny identyfikator)
              </label>
              <input
                type="text"
                value={commitSlug}
                onChange={(e) => setCommitSlug(e.target.value)}
                placeholder="np. zero-trust-token-clamping"
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tytuł ustalenia / protokołu
              </label>
              <input
                type="text"
                value={commitTitle}
                onChange={(e) => setCommitTitle(e.target.value)}
                placeholder="np. Reguła klamrowania uprawnień tokenu MCP"
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kategoria wiedzy
              </label>
              <select
                value={commitCategory}
                onChange={(e) => setCommitCategory(e.target.value as KnowledgeVaultCategory)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              >
                <option value="verified_protocol">Zweryfikowany protokół</option>
                <option value="security_finding">Ustalenie bezpieczeństwa</option>
                <option value="architecture_decision">Decyzja architektoniczna</option>
                <option value="domain_invariant">Niezmiennik domenowy</option>
                <option value="incident_postmortem">Postmortem incydentu</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Agent weryfikujący
              </label>
              <input
                type="text"
                value={commitAgent}
                onChange={(e) => setCommitAgent(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Krótkie podsumowanie (Summary)
              </label>
              <input
                type="text"
                value={commitSummary}
                onChange={(e) => setCommitSummary(e.target.value)}
                placeholder="1-zdaniowa synteza dla szybkiego przeglądu…"
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tagi (oddzielone przecinkami)
              </label>
              <input
                type="text"
                value={commitTags}
                onChange={(e) => setCommitTags(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Referencje dowodowe (traceId, pliki)
              </label>
              <input
                type="text"
                value={commitEvidence}
                onChange={(e) => setCommitEvidence(e.target.value)}
                placeholder="np. trc_01, server.ts"
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Treść kanoniczna (Markdown — zostanie zapieczętowana skrótem SHA-256)
            </label>
            <textarea
              rows={5}
              value={commitContent}
              onChange={(e) => setCommitContent(e.target.value)}
              placeholder="# Zweryfikowane ustalenie..."
              className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
              required
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCommitForm(false)}
              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={committing}
              className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium disabled:opacity-50"
            >
              {committing ? 'Pieczętowanie SHA-256…' : 'Zatwierdź w Skarbcu Wiedzy'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Przeszukaj Skarbiec Wiedzy po tytule, slugu, treści, tagach lub agencie…"
            className="w-full pl-9 pr-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-slate-400" />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs"
          >
            <option value="all">Wszystkie kategorie ({entries.length})</option>
            <option value="security_finding">Ustalenia bezpieczeństwa</option>
            <option value="architecture_decision">Decyzje architektoniczne</option>
            <option value="verified_protocol">Zweryfikowane protokoły</option>
            <option value="domain_invariant">Niezmienniki domenowe</option>
            <option value="incident_postmortem">Postmortem incydentów</option>
          </select>
        </div>
      </div>

      {/* Master-Detail: Vault Entries List + Immutable Version History Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left List */}
        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Wpisy w Skarbcu Wiedzy ({entries.length})
            </h2>
            <span className="text-xs font-mono text-slate-500">Append-Only · SHA-256</span>
          </div>
          {loading && entries.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">Ładowanie Skarbca Wiedzy…</div>
          ) : entries.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Brak wpisów spełniających kryteria filtra.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {entries.map((entry) => {
                const isSelected = selectedEntry?.slug === entry.slug
                const latest = entry.versions[entry.versions.length - 1]!
                return (
                  <button
                    key={entry.slug}
                    type="button"
                    onClick={() => handleSelectEntry(entry)}
                    className={`w-full text-left p-3.5 transition-colors ${
                      isSelected
                        ? 'bg-emerald-500/10 dark:bg-emerald-500/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        {entry.latestVersionId} · {VAULT_CATEGORY_LABELS[entry.category]}
                      </span>
                      <span className="text-slate-500 tabular-nums">
                        {entry.versions.length} {entry.versions.length === 1 ? 'wersja' : 'wersje'}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1">
                      {entry.title}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {latest.summary}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 mt-2 truncate tabular-nums">
                      {entry.slug} · {latest.verifiedByAgent} · SHA-256: {entry.latestSha256.slice(0, 12)}…
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Right Detail Inspector */}
        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded p-4 space-y-4">
          {selectedEntry && activeVersionRecord ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono text-emerald-600 dark:text-emerald-400">
                    <span>{selectedEntry.slug}</span>
                    <span>·</span>
                    <span>{VAULT_CATEGORY_LABELS[selectedEntry.category]}</span>
                    {selectedEntry.projectId && (
                      <>
                        <span>·</span>
                        <span>{selectedEntry.projectId}</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                    {selectedEntry.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => handlePrepareAppendVersion(selectedEntry)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 text-xs font-mono"
                >
                  <GitCommit className="w-3.5 h-3.5" />
                  <span>Dołącz wersję v{selectedEntry.latestVersion + 1}</span>
                </button>
              </div>

              {/* Immutable Version Chain Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900/60 p-2.5 rounded border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-xs font-mono">
                  <History className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-slate-500">Historia niezmiennych wersji:</span>
                  {selectedEntry.versions.map((v) => (
                    <button
                      key={v.versionId}
                      type="button"
                      onClick={() => setSelectedVersionNum(v.version)}
                      className={`px-2 py-0.5 rounded font-mono text-xs transition-colors ${
                        activeVersionRecord.version === v.version
                          ? 'bg-emerald-600 text-white font-semibold'
                          : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      {v.versionId}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  Zatwierdzono: {new Date(activeVersionRecord.committedAt).toLocaleString()} przez{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {activeVersionRecord.verifiedByAgent}
                  </strong>
                </span>
              </div>

              {/* Cryptographic Provenance Metadata */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono">
                <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40">
                  <div className="text-[11px] text-slate-500">Pieczęć SHA-256 wersji ({activeVersionRecord.versionId})</div>
                  <div className="text-slate-900 dark:text-slate-100 break-all mt-0.5 tabular-nums">
                    {activeVersionRecord.contentSha256}
                  </div>
                </div>
                <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40">
                  <div className="text-[11px] text-slate-500">Poprzedni skrót łańcucha (previousVersionSha256)</div>
                  <div className="text-slate-700 dark:text-slate-300 break-all mt-0.5 tabular-nums">
                    {activeVersionRecord.previousVersionSha256 ?? 'GENESIS (v1 — pierwszy wpis w łańcuchu)'}
                  </div>
                </div>
              </div>

              {/* Provenance & Evidence References */}
              <div className="text-xs font-mono text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Run: {activeVersionRecord.sourceRunId ?? '—'}</span>
                <span>·</span>
                <span>Sesja: {activeVersionRecord.sourceSessionId ?? '—'}</span>
                {activeVersionRecord.sourceMemoryKey && (
                  <>
                    <span>·</span>
                    <span>Promowano z pamięci: {activeVersionRecord.sourceMemoryKey}</span>
                  </>
                )}
                {activeVersionRecord.evidenceRefs.length > 0 && (
                  <>
                    <span>·</span>
                    <span>Dowody: {activeVersionRecord.evidenceRefs.join(', ')}</span>
                  </>
                )}
              </div>

              {/* Canonical Content View */}
              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Treść kanoniczna wersji {activeVersionRecord.versionId}
                </div>
                <pre className="p-3.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 text-xs font-mono whitespace-pre-wrap overflow-x-auto max-h-[360px]">
                  {activeVersionRecord.content}
                </pre>
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500">Wybierz wpis ze Skarbca Wiedzy po lewej stronie.</div>
          )}
        </div>
      </div>

      {/* Ephemeral Memory Promotion Panel */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Promocja z Pamięci Ulotnej do Niezmiennego Skarbca (`POST /api/knowledge-vault/promote-memory`)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Wybierz klucz z roboczej pamięci `MemoryStore`, aby zapieczętować go w wersjonowanym Skarbcu Wiedzy i uchronić przed nadpisaniem w kolejnych sesjach.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">
            {memoryCandidates.length} kluczy w pamięci roboczej
          </span>
        </div>
        {memoryCandidates.length === 0 ? (
          <div className="p-4 text-xs text-slate-500">
            Brak kluczy w pamięci roboczej `MemoryStore`.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {memoryCandidates.slice(0, 8).map((cand) => (
              <div
                key={cand.key}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {cand.key}
                  </div>
                  <div className="text-slate-600 dark:text-slate-400 truncate max-w-2xl">
                    {cand.excerpt}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePromoteMemory(cand.key)}
                  disabled={promotingKey === cand.key}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 font-mono text-xs shrink-0 disabled:opacity-50"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>
                    {promotingKey === cand.key ? 'Promowanie…' : 'Zapieczętuj w Skarbcu'}
                  </span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
