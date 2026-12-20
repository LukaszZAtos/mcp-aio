import { __t } from '../lib/i18n'
import { useViewSearchField } from '../lib/view-state'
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
import { useInferenceModels } from '../lib/use-inference-models'
import type {
  AgentCostAttributionItem,
  AgentCostAttributionReport,
  KnowledgeVaultCategory,
  KnowledgeVaultEntry,
  KnowledgeVaultIntegrityReport,
} from '../types'

const MODEL_PRICE_HINTS: Record<string, string> = {
  'gemini-2.5-flash': '$0.30 / $2.50 / 1M',
  'gemini-2.5-pro': '$1.25 / $10.00 / 1M',
  'claude-3-7-sonnet': '$3.00 / $15.00 / 1M',
  'gpt-4o': '$2.50 / $10.00 / 1M',
  'hermes-3-llama-3.1-70b': '$0.60 / $0.90 / 1M',
}

const VAULT_CATEGORY_LABELS: Record<KnowledgeVaultCategory, string> = {
  security_finding: __t('ustalenie-bezpieczenstwa-bnn8jj'),
  architecture_decision: __t('ui.architecturalDecision'),
  verified_protocol: __t('zweryfikowany-protokol-aut2l0'),
  domain_invariant: __t('niezmiennik-domenowy-eld240'),
  incident_postmortem: __t('postmortem-incydentu-8ewi1y'),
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
  const inferenceModels = useInferenceModels(refreshKey)
  const withCurrentModel = useCallback(
    (current: string) => {
      const list = inferenceModels.models
      if (list.length === 0) return current ? [current] : []
      return list.includes(current) ? list : [current, ...list]
    },
    [inferenceModels.models],
  )
  const recModelOptions = withCurrentModel(recModel)
  const modelStatus = inferenceModels.loading
    ? __t('r192.models.loading')
    : inferenceModels.error
      ? inferenceModels.error
      : inferenceModels.usingFallback
        ? __t('r192.models.fallback')
        : inferenceModels.providerName
          ? __t('r192.models.fromProvider', { 0: inferenceModels.providerName })
          : ''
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
  const planModelOptions = withCurrentModel(planModel)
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

  useEffect(() => {
    if (!recModel && inferenceModels.models.length > 0) setRecModel(inferenceModels.models[0]!)
    if (!planModel && inferenceModels.models.length > 0) setPlanModel(inferenceModels.models[0]!)
  }, [recModel, planModel, inferenceModels.models])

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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-raportu-0yfxjd'))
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
      setError(__t('podaj-dodatnia-kwote-budzetu-usd-hp62za'))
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
      setFeedbackMsg(__t('zaktualizowano-budzet-dla-0-1-pbgs3r', { 0: budgetTargetType === 'agent' ? __t('agenta-49oc3p') : __t('projektu-6uk9ll'), 1: budgetTargetId, 2: amount.toFixed(2) }))
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-alokacji-raxoe9'))
    } finally {
      setSavingBudget(false)
    }
  }

  const handleRecordAttribution = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!recWorkflowName.trim()) {
      setError(__t('podaj-nazwe-workflow-lub-zadania-rirmxg'))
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
      setFeedbackMsg(__t('zarejestrowano-nowy-wpis-atrybucji-kosztu-4y6h13'))
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zarejestrowac-kosztu-2kffnn'))
    } finally {
      setRecordingCost(false)
    }
  }

  const handleAddPlannedDojoTask = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!planTaskTitle.trim()) {
      setError(__t('podaj-tytul-planowanego-zadania-dojo-ivq2a0'))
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
          ? __t('dodano-planowane-zadanie-dojo-wyzwolono-w3x5gv', { 0: res.triggeredAlert.message })
          : __t('dodano-planowane-zadanie-dojo-dla-3j4kn1', { 0: planProjectId.trim() }),
      )
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-dodac-planowanego-sfg6c9'))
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
      setError(__t('podaj-dodatni-limit-budzetowy-projektu-cpu77x'))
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
          ? __t('zaktualizowano-limit-projektu-0-1-wgl330', { 0: alertConfigProjectId, 1: limitUsd.toFixed(2), 2: thresholdPct })
          : __t('zaktualizowano-prog-alertu-budzetowego-projektu-9p3fab', { 0: alertConfigProjectId, 1: limitUsd.toFixed(2), 2: thresholdPct }),
      )
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-progu-5o1zu7'))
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
      setFeedbackMsg(__t('powiadomienie-alertu-budzetowego-0-zostalo-wfrdou', { 0: alertId }))
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-potwierdzic-alertu-2zpm05'))
    } finally {
      setAcknowledgingAlertId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-accent">
            <Coins className="w-3.5 h-3.5" />
            <span>{__t('finops-atrybucja-zasobow-ai-future-ufsx3l')}</span>
          </div>
          <h1 className="text-xl font-semibold text-ink mt-1">
            {__t('atrybucja-kosztow-agentow-i-predyktor-ia7bsj')}</h1>
          <p className="text-sm text-ink mt-1 max-w-3xl">
            {__t('mapowanie-rzeczywistego-zuzycia-tokenow-prompt-8gi8vr')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRecordForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-accent/40 bg-accent/10 text-ink hover:bg-accent/20 text-xs font-medium transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showRecordForm ? __t('ukryj-formularz-wpisu-7b8nb6') : __t('zarejestruj-atrybucje-kosztu-dq9ubh')}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadReport()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-line bg-surface text-ink hover:bg-raised text-xs font-medium transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{__t('odswiez-rx68qi')}</span>
          </button>
        </div>
      </div>

      {/* System Budget Alert Notifications Banner */}
      {report && report.futureCostPredictor?.activeAlerts?.length > 0 && (
        <div
          role="region"
          aria-label={__t('systemowe-powiadomienia-alertow-budzetowych-a8u2ml')}
          className="border border-warn/50 bg-warn/10 rounded p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warn/30 pb-2">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-warn font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 text-warn" />
              <span>
                {__t('systemowe-powiadomienia-budzetowe-fdpzvq')}{report.futureCostPredictor.activeAlerts.length} {__t('aktywne-alerty-prognozy-kosztow-rsy73r')}{' '}</span>
            </div>
            <span className="text-xs font-mono tabular-nums text-warn">
              {__t('horyzont-predykcji-fsdfyx')}{' '}{report.futureCostPredictor.projectionHorizonDays} {__t('dni-przekroczenia-limitow-lwmhbh')}{' '}{report.futureCostPredictor.summary.projectsExceedingLimitCount}
            </span>
          </div>
          <div className="space-y-2.5">
            {report.futureCostPredictor.activeAlerts.map((alert) => (
              <div
                key={alert.id}
                className={`p-3 rounded border text-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                  alert.severity === 'critical'
                    ? 'border-danger/50 bg-danger/10 text-danger'
                    : 'border-warn/40 bg-surface/80 text-ink'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-mono">
                    <span
                      className={`uppercase font-semibold ${
                        alert.severity === 'critical'
                          ? 'text-danger'
                          : 'text-warn'
                      }`}
                    >
                      [{alert.severity === 'critical' ? __t('critical-budget-overage-mmyyhk') : __t('budget-threshold-warning-bgk70z')}]
                    </span>
                    <span className="font-semibold">{alert.projectName}</span>
                    <span className="text-muted-ink">({alert.projectId})</span>
                    <span className="tabular-nums">
                      {__t('prognoza-8ss5wi')}{alert.projectedTotalCostUsd.toFixed(4)} / Limit: ${alert.definedLimitUsd.toFixed(2)} ({alert.projectedUtilizationPct}%)
                    </span>
                    {alert.overageUsd > 0 && (
                      <span className="text-danger font-semibold tabular-nums">
                        {__t('nadwyzka-p5cypu')}{alert.overageUsd.toFixed(4)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed">{alert.message}</p>
                  <div className="text-xs text-ink font-mono">
                    {__t('zadania-wyzwalajace-v2l6vx')}{' '}{alert.triggeringTasks.join(' · ') || __t('biezace-obciazenie-dojo-tvwxhh')} {__t('rekomendacja-yhnfee')}{' '}{alert.recommendedMitigation}
                  </div>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {alert.acknowledged ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-ok/40 bg-ok/10 text-ink font-mono text-xs">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{__t('potwierdzono-pmug61')}</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleAcknowledgeAlert(alert.id)}
                      disabled={acknowledgingAlertId === alert.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-warn/60 bg-transparent hover:bg-warn/10 text-ink font-medium text-xs transition-colors disabled:cursor-not-allowed disabled:border-warn/30 disabled:bg-warn/10"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {acknowledgingAlertId === alert.id ? 'Potwierdzanie…' : __t('potwierdz-alert-acknowledge-sogfgg')}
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
        <div className="border border-danger/40 bg-danger/10 text-ink px-4 py-3 rounded text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="underline">
            {__t('zamknij-0pdbt5')}</button>
        </div>
      )}

      {feedbackMsg && (
        <div className="border border-ok/40 bg-ok/10 text-ink px-4 py-2.5 rounded text-xs flex items-center justify-between">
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
          className="border border-line bg-surface rounded p-4 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-line pb-2">
            <h2 className="text-sm font-semibold text-ink">
              {__t('rejestracja-wpisu-ksiegi-atrybucji-kosztow-ia9tz7')}</h2>
            <span className="text-xs font-mono text-muted-ink">{__t('automatyczna-wycena-wg-tabeli-modeli-yfb02t')}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('id-agenta-td8v5s')}</label>
              <input aria-label={__t('systemowe-powiadomienia-alertow-budzetowych-a8u2ml')}
                type="text"
                value={recAgentId}
                onChange={(e) => setRecAgentId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                Project ID
              </label>
              <input
                type="text"
                aria-label="Project ID"
                value={recProjectId}
                onChange={(e) => setRecProjectId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono"
                required
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor="cost-rec-model" className="block text-xs font-medium text-ink">
                  {__t('model-inferencji-92uc2r')}</label>
                <button
                  type="button"
                  onClick={inferenceModels.refresh}
                  disabled={inferenceModels.loading || inferenceModels.refreshing}
                  aria-label={__t('r192.models.refresh')}
                  title={__t('r192.models.refresh')}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-ink hover:bg-raised hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${inferenceModels.loading || inferenceModels.refreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <select
                id="cost-rec-model"
                aria-label={__t('model-inferencji-92uc2r')}
                value={recModel}
                onChange={(e) => setRecModel(e.target.value)}
                disabled={inferenceModels.loading && recModelOptions.length === 0}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono text-ink disabled:opacity-60"
              >
                {recModelOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                    {MODEL_PRICE_HINTS[option] ? ` (${MODEL_PRICE_HINTS[option]})` : ''}
                    {inferenceModels.models.length > 0 && !inferenceModels.models.includes(option)
                      ? ` ${__t('r192.models.notOnList')}`
                      : ''}
                  </option>
                ))}
              </select>
              {modelStatus && (
                <p className="mt-1 text-xs text-muted-ink" role="status">
                  {modelStatus}
                </p>
              )}
              {inferenceModels.models.length > 0 && !inferenceModels.models.includes(recModel) && (
                <p className="mt-1 text-xs text-muted-ink">
                  {__t('r192.models.notOnListNote', { 0: recModel })}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('nazwa-workflow-zadania-mcm4a8')}</label>
              <input aria-label={__t('nazwa-workflow-zadania-mcm4a8')}
                type="text"
                value={recWorkflowName}
                onChange={(e) => setRecWorkflowName(e.target.value)}
                placeholder={__t('np-audyt-kontraktow-sha-256-znxjlc')}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('tokeny-prompt-input-ncqbui')}</label>
              <input aria-label={__t('tokeny-prompt-input-ncqbui')}
                type="number"
                min={0}
                value={recPromptTokens}
                onChange={(e) => setRecPromptTokens(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('tokeny-completion-output-tgrxfz')}</label>
              <input aria-label={__t('tokeny-completion-output-tgrxfz')}
                type="number"
                min={0}
                value={recCompletionTokens}
                onChange={(e) => setRecCompletionTokens(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('tokeny-wynikow-narzedzi-mcp-400uva')}</label>
              <input aria-label={__t('tokeny-wynikow-narzedzi-mcp-400uva')}
                type="number"
                min={0}
                value={recToolTokens}
                onChange={(e) => setRecToolTokens(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('uzasadnienie-biznesowe-notatka-vixjfg')}</label>
              <input aria-label={__t('uzasadnienie-biznesowe-notatka-vixjfg')}
                type="text"
                value={recNote}
                onChange={(e) => setRecNote(e.target.value)}
                placeholder={__t('zweryfikowany-efekt-operacyjny-erf4r3')}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRecordForm(false)}
              className="px-3 py-1.5 rounded border border-line text-xs"
            >
              {__t('anuluj-kr93jw')}</button>
            <button
              type="submit"
              disabled={recordingCost}
              className="px-3 py-1.5 rounded bg-accent hover:bg-accent text-on-accent text-xs font-medium disabled:grayscale disabled:cursor-not-allowed"
            >
              {recordingCost ? __t('zapisywanie-ara9b5') : __t('zapisz-wpis-atrybucji-9z3mky')}
            </button>
          </div>
        </form>
      )}

      {loading && !report ? (
        <div className="border border-line bg-surface rounded p-8 text-center text-sm text-muted-ink">
          {__t('agregacja-telemetrii-kosztow-inferencji-z-uyej8w')}</div>
      ) : report ? (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="border border-line bg-surface rounded p-3.5">
              <div className="text-xs text-muted-ink">{__t('laczny-koszt-inferencji-usd-f9wl5s')}</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-ink mt-1">
                ${report.summary.totalInferenceCostUsd.toFixed(4)}
              </div>
              <div className="text-xs text-muted-ink mt-1 font-mono tabular-nums">
                {__t('budzet-wi0x1h')}{report.summary.totalAllocatedBudgetUsd.toFixed(2)} {__t('wykorzystanie-jjvgyp')}{' '}{report.summary.budgetUtilizationPct}%
              </div>
            </div>

            <div className="border border-line bg-surface rounded p-3.5">
              <div className="text-xs text-muted-ink">{__t('laczne-zuzycie-tokenow-ob5or5')}</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-ink mt-1">
                {report.summary.totalTokensConsumed.toLocaleString()}
              </div>
              <div className="text-xs text-muted-ink mt-1 font-mono tabular-nums">
                In: {report.summary.totalPromptTokens.toLocaleString()} · Out: {report.summary.totalCompletionTokens.toLocaleString()} · Tool: {report.summary.totalToolResultTokens.toLocaleString()}
              </div>
            </div>

            <div className="border border-line bg-surface rounded p-3.5">
              <div className="text-xs text-muted-ink">{__t('sr-koszt-za-zweryfikowany-wynik-5gt35u')}</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-ok mt-1">
                ${report.summary.avgCostPerVerifiedOutcomeUsd.toFixed(4)}
              </div>
              <div className="text-xs text-muted-ink mt-1 font-mono tabular-nums">
                {__t('r130.workflowsAnalyzed', { workflows: report.summary.workflowsAnalyzedCount, agents: report.summary.activeAgentsCount })}{' '}</div>
            </div>

            <div className="border border-line bg-surface rounded p-3.5">
              <div className="text-xs text-muted-ink">{__t('glowny-konsument-tokenow-p5wtas')}</div>
              <div className="text-base font-semibold font-mono text-ink mt-1 break-words" title={report.summary.topConsumingAgent?.agentId ?? '—'}>
                {report.summary.topConsumingAgent?.agentId ?? '—'}
              </div>
              <div className="text-xs text-muted-ink mt-1 font-mono tabular-nums break-words" title={`$${report.summary.topConsumingAgent?.costUsd.toFixed(4) ?? '0.0000'} · ${report.summary.topConsumingAgent?.tokens.toLocaleString() ?? 0} ${__t('tok-projekt-geajyd')} ${report.summary.topConsumingProject?.projectId ?? '—'}`}>
                ${report.summary.topConsumingAgent?.costUsd.toFixed(4) ?? '0.0000'} · {report.summary.topConsumingAgent?.tokens.toLocaleString() ?? 0} {__t('tok-projekt-geajyd')}{' '}{report.summary.topConsumingProject?.projectId ?? '—'}
              </div>
            </div>
          </div>

          {/* Future Cost Predictor & Budget Alert Threshold Engine */}
          {report.futureCostPredictor && (
            <div className="border border-line bg-surface rounded overflow-hidden">
              <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-accent">
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>{__t('future-cost-predictor-horyzont-dd4v9r')}{' '}{report.futureCostPredictor.projectionHorizonDays} {__t('dni-mxs1fu')}</span>
                  </div>
                  <h2 className="text-sm font-semibold text-ink mt-0.5">
                    {__t('predyktor-przyszlych-kosztow-i-alerty-jgib7y')}</h2>
                  <p className="text-xs text-muted-ink">
                    {__t('prognoza-kosztow-inferencji-na-podstawie-r80r6y')}</p>
                </div>
                <div className="text-right font-mono tabular-nums text-xs">
                  <div className="text-ink font-semibold">
                    {__t('prognoza-laczna-ob6jbm')}{report.futureCostPredictor.summary.totalProjectedCostUsd.toFixed(4)} {__t('limity-e0j4qi')}{report.futureCostPredictor.summary.totalDefinedLimitsUsd.toFixed(2)} ({report.futureCostPredictor.summary.overallProjectedUtilizationPct}%)
                  </div>
                  <div className="text-muted-ink">
                    {__t('biezace-en0oae')}{report.futureCostPredictor.summary.totalCurrentSpendUsd.toFixed(4)} {__t('planowane-dojo-bkqdvi')}{report.futureCostPredictor.summary.totalProjectedAdditionalCostUsd.toFixed(4)} {__t('aktywne-alerty-baf652')}{' '}{report.futureCostPredictor.summary.activeBudgetAlertsCount}
                  </div>
                </div>
              </div>

              {/* Historical Calibration Strip */}
              <div className="px-4 py-2.5 border-b border-line bg-raised/70 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-ink">
                <span>
                  {__t('kalibracja-historyczna-uqzjpf')}{' '}{report.futureCostPredictor.historicalCalibration.totalHistoricalRunsSampled} {__t('przebiegow-sr-a0kzvy')}{' '}{report.futureCostPredictor.historicalCalibration.historicalAvgTokensPerRun.toLocaleString()} tok/run · P95 {report.futureCostPredictor.historicalCalibration.historicalP95TokensPerRun.toLocaleString()} {__t('tok-run-narzut-retry-rl73hp')}{report.futureCostPredictor.historicalCalibration.historicalRetryMultiplier.toFixed(2)}
                </span>
                <span>
                  {__t('struktura-tokenow-prompt-cjnilx')}{' '}{report.futureCostPredictor.historicalCalibration.promptTokenSharePct}% · Completion {report.futureCostPredictor.historicalCalibration.completionTokenSharePct}% · Tool Result {report.futureCostPredictor.historicalCalibration.toolResultTokenSharePct}%
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-line">
                {/* Left 7 cols: Project Future Cost Projections & Planned Dojo Tasks */}
                <div className="lg:col-span-7 divide-y divide-line">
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
                            ? 'bg-accent/5'
                            : 'hover:bg-raised/70'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-accent font-semibold">
                                {proj.projectId}
                              </span>
                              <span className="text-sm font-semibold text-ink">
                                {proj.projectName}
                              </span>
                              <span
                                className={`font-mono text-xs uppercase px-2 py-0.5 rounded border ${
                                  proj.status === 'budget_alert_triggered'
                                    ? 'border-danger/40 bg-danger/10 text-danger'
                                    : proj.status === 'approaching_threshold'
                                      ? 'border-warn/40 bg-warn/10 text-warn'
                                      : 'border-ok/40 bg-ok/10 text-ok'
                                }`}
                              >
                                {proj.status === 'budget_alert_triggered'
                                  ? __t('przekroczony-limit-budget-alert-cmsefz')
                                  : proj.status === 'approaching_threshold'
                                    ? __t('przekroczono-prog-alertu-0-y9c20s', { 0: proj.alertThresholdPct })
                                    : __t('w-bezpiecznym-budzecie-t0aovt')}
                              </span>
                            </div>
                            <div className="text-xs font-mono tabular-nums text-muted-ink mt-1">
                              {__t('wzorzec-historyczny-65fmtx')}{proj.historicalExecutionPattern.sampleRunsCount} {__t('runow-sr-kuvqz6')}{' '}{proj.historicalExecutionPattern.avgTokensPerRun.toLocaleString()} tok/run (${proj.historicalExecutionPattern.avgCostPerRunUsd.toFixed(4)}) · Retry ×{proj.historicalExecutionPattern.retryOverheadMultiplier.toFixed(2)} {__t('model-1lq4ov')}{' '}{proj.historicalExecutionPattern.dominantModel}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums text-xs">
                            <div className="text-sm font-semibold text-ink">
                              {__t('prognoza-6m59qf')}{proj.projectedTotalCostUsd.toFixed(4)} / Limit: ${proj.definedProjectLimitUsd.toFixed(2)} ({proj.projectedUtilizationPct}%)
                            </div>
                            <div className="text-muted-ink">
                              {__t('biezace-en0oae')}{proj.currentSpendUsd.toFixed(4)} + Dojo ({proj.plannedRunsTotal} {__t('runow-bufy9m')}{proj.projectedAdditionalCostUsd.toFixed(4)} · P90: ${proj.p90ProjectedTotalCostUsd.toFixed(4)}
                            </div>
                          </div>
                        </div>

                        {/* Visual Projection Bar with Budget Alert Threshold marker */}
                        <div className="space-y-1">
                          <div className="relative h-2.5 w-full rounded bg-raised overflow-hidden">
                            <div
                              className="absolute left-0 top-0 bottom-0 bg-accent"
                              style={{ width: `${currentPct}%` }}
                              title={__t('biezace-wydatki-0-xqrrw5', { 0: proj.currentSpendUsd.toFixed(4) })}
                            />
                            <div
                              className={`absolute top-0 bottom-0 ${
                                proj.status === 'budget_alert_triggered'
                                  ? 'bg-danger'
                                  : proj.status === 'approaching_threshold'
                                    ? 'bg-warn'
                                    : 'bg-ok/80'
                              }`}
                              style={{
                                left: `${currentPct}%`,
                                width: `${Math.max(0, barPct - currentPct)}%`,
                              }}
                              title={__t('prognozowany-koszt-zaplanowanych-zadan-dojo-95pp9h', { 0: proj.projectedAdditionalCostUsd.toFixed(4) })}
                            />
                            <div
                              className="absolute top-0 bottom-0 w-0.5 bg-warn"
                              style={{ left: `${Math.min(100, proj.alertThresholdPct)}%` }}
                              title={__t('prog-alertu-budzetowego-0-1-2hnvqs', { 0: proj.alertThresholdPct, 1: proj.alertTriggerUsd.toFixed(4) })}
                            />
                          </div>
                          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-muted-ink">
                            <span>{__t('biezace-en0oae')}{proj.currentSpendUsd.toFixed(4)}</span>
                            <span>
                              {__t('prog-alertu-f1yg7i')}{proj.alertThresholdPct}%): ${proj.alertTriggerUsd.toFixed(4)}
                            </span>
                            <span>
                              {__t('limit-projektu-mytx3y')}{proj.definedProjectLimitUsd.toFixed(2)}
                              {proj.projectedOverageUsd > 0 ? __t('nadwyzka-0-5yzmbw', { 0: proj.projectedOverageUsd.toFixed(4) }) : ''}
                            </span>
                          </div>
                        </div>

                        {/* Planned Dojo Tasks for this Project */}
                        <div className="space-y-1.5 pt-1">
                          <div className="text-xs font-mono uppercase tracking-wider text-muted-ink">
                            {__t('zaplanowane-zadania-dojo-svb68r')}{proj.plannedDojoTasksCount} {__t('zadan-a03348')}{' '}{proj.plannedRunsTotal} {__t('przebiegow-0isxaa')}{' '}</div>
                          <div className="space-y-1">
                            {proj.plannedTasks.map((task) => (
                              <div
                                key={task.id}
                                className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 px-2.5 rounded border border-line bg-raised/60"
                              >
                                <div className="min-w-0">
                                  <span className="font-medium text-ink">
                                    {task.taskTitle}
                                  </span>
                                  <span className="font-mono text-xs text-muted-ink ml-2">
                                    {task.agentId} · {task.model} · {task.complexityTier} · {task.source}
                                  </span>
                                </div>
                                <div className="font-mono tabular-nums text-ink shrink-0">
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
                    <div className="border-b border-line pb-2">
                      <div className="text-xs font-mono uppercase tracking-wider text-accent">
                        {__t('symulacja-obciazenia-dojo-post-api-vn0vwp')}</div>
                      <h3 className="text-sm font-semibold text-ink mt-0.5">
                        {__t('dodaj-planowane-zadanie-dojo-do-pu2xgl')}</h3>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5" htmlFor="project-id-field">Project ID</label>
                        <input
                          type="text"
                          aria-label="Project ID"
                          value={planProjectId}
                          onChange={(e) => setPlanProjectId(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5">{__t('agent-wykonawczy-d3u2nm')}</label>
                        <input aria-label={__t('agent-wykonawczy-d3u2nm')}
                          type="text"
                          value={planAgentId}
                          onChange={(e) => setPlanAgentId(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-muted-ink mb-0.5">
                        {__t('tytul-zaplanowanego-zadania-treningowego-audytow-a4nnjq')}</label>
                      <input aria-label={__t('tytul-zaplanowanego-zadania-treningowego-audytow-a4nnjq')}
                        type="text"
                        value={planTaskTitle}
                        onChange={(e) => setPlanTaskTitle(e.target.value)}
                        placeholder={__t('np-pelny-audyt-regresji-kontraktow-4oj4tm')}
                        className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs"
                        required
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div>
                        <div className="mb-0.5 flex items-center justify-between gap-1">
                          <label htmlFor="cost-plan-model" className="block text-xs text-muted-ink">{__t('model-07rbay')}</label>
                          <button
                            type="button"
                            onClick={inferenceModels.refresh}
                            disabled={inferenceModels.loading || inferenceModels.refreshing}
                            aria-label={__t('r192.models.refresh')}
                            title={__t('r192.models.refresh')}
                            className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs text-muted-ink hover:bg-raised hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3 w-3 ${inferenceModels.loading || inferenceModels.refreshing ? 'animate-spin' : ''}`} />
                          </button>
                        </div>
                        <select
                          id="cost-plan-model"
                          aria-label={__t('model-07rbay')}
                          value={planModel}
                          onChange={(e) => setPlanModel(e.target.value)}
                          disabled={inferenceModels.loading && planModelOptions.length === 0}
                          className="w-full px-2 py-1.5 rounded border border-line bg-raised text-xs font-mono text-ink disabled:opacity-60"
                        >
                          {planModelOptions.map((option) => (
                            <option key={option} value={option}>
                              {option}
                              {inferenceModels.models.length > 0 && !inferenceModels.models.includes(option)
                                ? ` ${__t('r192.models.notOnList')}`
                                : ''}
                            </option>
                          ))}
                        </select>
                        {modelStatus && (
                          <p className="mt-1 text-xs text-muted-ink" role="status">
                            {modelStatus}
                          </p>
                        )}
                        {inferenceModels.models.length > 0 && !inferenceModels.models.includes(planModel) && (
                          <p className="mt-1 text-xs text-muted-ink">
                            {__t('r192.models.notOnListNote', { 0: planModel })}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5">{__t('liczba-runow-d3kz4p')}</label>
                        <input aria-label={__t('liczba-runow-d3kz4p')}
                          type="number"
                          min={1}
                          max={200}
                          value={planRunsCount}
                          onChange={(e) => setPlanRunsCount(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-line bg-raised text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5">{__t('tokeny-run-vbmtxl')}</label>
                        <input aria-label={__t('tokeny-run-vbmtxl')}
                          type="number"
                          min={1000}
                          step={1000}
                          value={planTokensPerRun}
                          onChange={(e) => setPlanTokensPerRun(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-line bg-raised text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5">{__t('zlozonosc-obknre')}</label>
                        <select aria-label={__t('zlozonosc-obknre')}
                          value={planComplexity}
                          onChange={(e) =>
                            setPlanComplexity(e.target.value as 'standard' | 'intensive' | 'deep_audit')
                          }
                          className="w-full px-2 py-1.5 rounded border border-line bg-raised text-xs font-mono"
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
                      className="w-full py-1.5 rounded bg-accent hover:bg-accent text-on-accent text-xs font-medium transition-colors disabled:grayscale disabled:cursor-not-allowed"
                    >
                      {addingPlannedTask
                        ? __t('przeliczanie-prognozy-kosztow-oc4z5g')
                        : __t('dodaj-planowane-zadanie-dojo-i-yxhn48')}
                    </button>
                  </form>

                  <form
                    onSubmit={handleSaveAlertThreshold}
                    className="pt-4 border-t border-line space-y-3"
                  >
                    <div>
                      <div className="text-xs font-mono uppercase tracking-wider text-warn">
                        {__t('prog-powiadomien-budget-alert-patch-pvejp4')}</div>
                      <h3 className="text-sm font-semibold text-ink mt-0.5">
                        {__t('skonfiguruj-limit-projektu-i-prog-j6s1s6')}</h3>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5" htmlFor="project-id-field">Project ID</label>
                        <input
                          type="text"
                          aria-label="Project ID"
                          value={alertConfigProjectId}
                          onChange={(e) => setAlertConfigProjectId(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-line bg-raised text-xs font-mono"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5">{__t('limit-projektu-dguc77')}</label>
                        <input aria-label={__t('limit-projektu-dguc77')}
                          type="number"
                          step="0.05"
                          min="0.05"
                          value={alertDefinedLimitUsd}
                          onChange={(e) => setAlertDefinedLimitUsd(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-line bg-raised text-xs font-mono tabular-nums"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5">{__t('prog-alertu-l15mtk')}</label>
                        <input aria-label={__t('prog-alertu-l15mtk')}
                          type="number"
                          min="50"
                          max="100"
                          value={alertThresholdPct}
                          onChange={(e) => setAlertThresholdPct(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border border-line bg-raised text-xs font-mono tabular-nums"
                          required
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={savingAlertConfig}
                      className="w-full py-1.5 rounded border border-warn/50 bg-warn/15 hover:bg-warn/25 text-ink text-xs font-medium transition-colors disabled:grayscale disabled:cursor-not-allowed"
                    >
                      {savingAlertConfig
                        ? __t('zapisywanie-progu-alertu-qrsqw7')
                        : __t('zapisz-limit-projektu-i-prog-kdfk1z')}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {/* Master-Detail: Per-Agent Attribution Table + Selected Agent Inspector & Budget Editor */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 border border-line bg-surface rounded overflow-hidden">
              <div className="px-4 py-3 border-b border-line flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    {__t('atrybucja-kosztow-per-agent-indywidualne-byr4el')}</h2>
                  <p className="text-xs text-muted-ink">
                    {__t('kliknij-wiersz-agenta-aby-zbadac-sd8az9')}</p>
                </div>
                <span className="text-xs font-mono tabular-nums text-muted-ink">
                  {report.agentAttributions.length} {__t('agentow-f9z548')}{' '}</span>
              </div>
              <div tabIndex={0} className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line text-muted-ink font-mono uppercase">
                      <th className="py-2.5 px-3">{__t('agent-rola-9c17xh')}</th>
                      <th className="py-2.5 px-3 text-right">{__t('tokeny-ld3rch')}</th>
                      <th className="py-2.5 px-3 text-right">{__t('koszt-usd-x3tpza')}</th>
                      <th className="py-2.5 px-3 text-right">{__t('budzet-k2fuwh')}</th>
                      <th className="py-2.5 px-3 text-right">{__t('koszt-sukces-hiv54v')}</th>
                      <th className="py-2.5 px-3">{__t('status-uzasadnienia-mkf2vj')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {report.agentAttributions.map((agent) => {
                      const isSelected = selectedAgent?.agentId === agent.agentId
                      return (
                        <tr
                          key={agent.agentId}
                          onClick={() => handleSelectAgentForBudget(agent)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-accent/10'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-medium text-ink">
                              {agent.agentId}
                            </div>
                            <div className="text-xs text-muted-ink break-words sm:max-w-[200px]" title={`${agent.role} · ${agent.dominantModel}`}>
                              {agent.role} · {agent.dominantModel}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                            {agent.totalTokens.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-ink">
                            ${agent.inferenceCostUsd.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="text-ink">
                              ${agent.allocatedBudgetUsd.toFixed(2)}
                            </div>
                            <div className="text-xs text-muted-ink">
                              {agent.budgetUtilizationPct}%
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ok">
                            ${agent.costPerVerifiedOutcomeUsd.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs">
                            {agent.roiJustificationStatus === 'over_budget_review' ? (
                              <span className="text-warn">
                                {__t('przekroczony-budzet-rewizja-kg8al5')}</span>
                            ) : agent.roiJustificationStatus === 'high_consumption_justified' ? (
                              <span className="text-accent">
                                {__t('wysoki-pobor-uzasadniony-t0x5x2')}</span>
                            ) : (
                              <span className="text-ok">
                                {__t('optymalne-roi-56ng5q')}</span>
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
            <div className="lg:col-span-5 border border-line bg-surface rounded p-4 space-y-4">
              {selectedAgent ? (
                <>
                  <div className="border-b border-line pb-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase tracking-wider text-accent">
                        {__t('profil-kosztowy-agenta-0ksnwx')}</span>
                      <span className="text-xs font-mono tabular-nums text-muted-ink">
                        {selectedAgent.succeededRunsCount}/{selectedAgent.runsCount} {__t('zweryfikowanych-przebiegow-kpmhbb')}{' '}</span>
                    </div>
                    <h3 className="text-base font-semibold font-mono text-ink mt-1">
                      {selectedAgent.agentName} ({selectedAgent.agentId})
                    </h3>
                    <p className="text-xs text-muted-ink mt-0.5">
                      {selectedAgent.role} {__t('model-dominujacy-gouyhc')}{' '}<span className="font-mono">{selectedAgent.dominantModel}</span>
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                    <div className="p-2.5 rounded border border-line bg-raised">
                      <div className="text-muted-ink">{__t('prompt-lmzxp7')}</div>
                      <div className="text-ink font-semibold mt-0.5">
                        {selectedAgent.promptTokens.toLocaleString()}
                      </div>
                    </div>
                    <div className="p-2.5 rounded border border-line bg-raised">
                      <div className="text-muted-ink">{__t('completion-tatcxz')}</div>
                      <div className="text-ink font-semibold mt-0.5">
                        {selectedAgent.completionTokens.toLocaleString()}
                      </div>
                    </div>
                    <div className="p-2.5 rounded border border-line bg-raised">
                      <div className="text-muted-ink">{__t('tool-result-s0ns1w')}</div>
                      <div className="text-ink font-semibold mt-0.5">
                        {selectedAgent.toolResultTokens.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-medium text-ink mb-1.5">
                      {__t('uzasadnienie-alokacji-zasobow-resource-justifica-xf53an')}</div>
                    <div className="p-2.5 rounded border border-line bg-raised text-xs text-ink">
                      {selectedAgent.allocationJustification}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-medium text-ink mb-1.5">
                      {__t('najbardziej-zasobozerne-workflow-agenta-ei995q')}</div>
                    <div className="space-y-1.5">
                      {selectedAgent.topWorkflows.map((wf, idx) => (
                        <div
                          key={`${wf.workflowName}_${idx}`}
                          className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded border border-line"
                        >
                          <span className="min-w-0 break-words text-ink sm:max-w-[230px]" title={wf.workflowName}>
                            {wf.workflowName}
                          </span>
                          <span className="font-mono tabular-nums text-muted-ink">
                            {wf.tokens.toLocaleString()} tok · ${wf.costUsd.toFixed(4)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <form
                    onSubmit={handleSaveBudget}
                    className="pt-3 border-t border-line space-y-2.5"
                  >
                    <div className="text-xs font-semibold text-ink">
                      {__t('zarzadzaj-alokacja-budzetu-usd-patch-3lirka')}</div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5">{__t('typ-celu-vyn4n5')}</label>
                        <select aria-label={__t('typ-celu-vyn4n5')}
                          value={budgetTargetType}
                          onChange={(e) => setBudgetTargetType(e.target.value as 'agent' | 'project')}
                          className="w-full px-2 py-1 rounded border border-line bg-raised text-xs"
                        >
                          <option value="agent">{__t('agent-w5o8jq')}</option>
                          <option value="project">{__t('projekt-trrpme')}</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5">{__t('id-celu-lfct6v')}</label>
                        <input aria-label={__t('id-celu-lfct6v')}
                          type="text"
                          value={budgetTargetId}
                          onChange={(e) => setBudgetTargetId(e.target.value)}
                          className="w-full px-2 py-1 rounded border border-line bg-raised text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-ink mb-0.5">{__t('budzet-usd-hp9oxy')}</label>
                        <input aria-label={__t('budzet-usd-hp9oxy')}
                          type="number"
                          step="0.05"
                          min="0.01"
                          value={budgetAmountUsd}
                          onChange={(e) => setBudgetAmountUsd(e.target.value)}
                          className="w-full px-2 py-1 rounded border border-line bg-raised text-xs font-mono tabular-nums"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-muted-ink mb-0.5">
                        {__t('notatka-uzasadniajaca-przydzial-zasobow-hy9rq2')}</label>
                      <input aria-label={__t('notatka-uzasadniajaca-przydzial-zasobow-hy9rq2')}
                        type="text"
                        value={budgetJustification}
                        onChange={(e) => setBudgetJustification(e.target.value)}
                        placeholder={__t('uzasadnienie-biznesowe-przydzialu-budzetu-t81rqs')}
                        className="w-full px-2.5 py-1 rounded border border-line bg-raised text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingBudget}
                      className="w-full py-1.5 rounded bg-accent hover:bg-accent text-on-accent text-xs font-medium transition-colors disabled:grayscale disabled:cursor-not-allowed"
                    >
                      {savingBudget ? __t('aktualizowanie-budzetu-q3cxny') : __t('zatwierdz-budzet-i-uzasadnienie-0n05ga')}
                    </button>
                  </form>
                </>
              ) : (
                <div className="text-xs text-muted-ink">{__t('wybierz-agenta-z-tabeli-po-zv3um0')}</div>
              )}
            </div>
          </div>

          {/* Per-Project Cost Attribution Matrix */}
          <div className="border border-line bg-surface rounded overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  {__t('atrybucja-kosztow-per-projekt-i-0aa8mh')}</h2>
                <p className="text-xs text-muted-ink">
                  {__t('rozklad-zuzycia-tokenow-i-kosztow-8cvwin')}</p>
              </div>
              <span className="text-xs font-mono tabular-nums text-muted-ink">
                {report.projectAttributions.length} {__t('projektow-2aiwrc')}{' '}</span>
            </div>
            <div className="divide-y divide-line">
              {report.projectAttributions.map((proj) => (
                <div key={proj.projectId} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-accent">
                          {proj.projectId}
                        </span>
                        <span className="text-sm font-semibold text-ink">
                          {proj.projectName}
                        </span>
                      </div>
                      <p className="text-xs text-muted-ink mt-0.5">
                        {proj.justificationSummary}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums text-xs">
                      <div className="text-sm font-semibold text-ink">
                        ${proj.inferenceCostUsd.toFixed(4)} / ${proj.allocatedBudgetUsd.toFixed(2)} ({proj.budgetUtilizationPct}%)
                      </div>
                      <div className="text-muted-ink">
                        {proj.totalTokens.toLocaleString()} {__t('tokenow-apt6zt')}{' '}{proj.verifiedOutcomesCount}/{proj.workflowsCount} {__t('zweryfikowanych-workflow-j9zv3a')}{' '}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-ink pt-1">
                    <span className="text-muted-ink">{__t('udzial-agentow-4chtn5')}</span>
                    {proj.contributingAgents.map((ca) => (
                      <span
                        key={ca.agentId}
                        className="px-2 py-0.5 rounded border border-line bg-raised"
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
          <div className="border border-line bg-surface rounded overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  {__t('ranking-zuzycia-tokenow-przez-workflow-9mzqw3')}</h2>
                <p className="text-xs text-muted-ink">
                  {__t('identyfikacja-najbardziej-tokenochlonnych-przepl-7l2udp')}</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-ink absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={workflowFilter}
                    onChange={(e) => setWorkflowFilter(e.target.value)}
                    placeholder={__t('filtruj-workflow-agenta-model-z935qj')}
                    className="pl-8 pr-3 py-1 rounded border border-line bg-raised text-xs"
                  />
                </div>
                <select
                  aria-label={__t('ui.workflowKind')}
                  value={workflowKindFilter}
                  onChange={(e) => setWorkflowKindFilter(e.target.value)}
                  className="px-2.5 py-1 rounded border border-line bg-raised text-xs"
                >
                  <option value="all">{__t('wszystkie-typy-w2jtsw')}</option>
                  <option value="dojo_run">{__t('przebiegi-dojo-dojo-run-74yvq3')}</option>
                  <option value="workflow_pipeline">{__t('potoki-workflow-workflow-pipeline-yyyc0t')}</option>
                  <option value="multi_agent_collab">{__t('wspolpraca-agentow-multi-agent-collab-17a3me')}</option>
                  <option value="mcp_tool_session">{__t('sesje-narzedziowe-mcp-mcp-tool-fgxcqo')}</option>
                </select>
              </div>
            </div>
            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line text-muted-ink font-mono uppercase">
                    <th className="py-2.5 px-3">{__t('workflow-przeplyw-4p5lu6')}</th>
                    <th className="py-2.5 px-3">{__t('agent-projekt-c5sbtq')}</th>
                    <th className="py-2.5 px-3">{__t('model-07rbay')}</th>
                    <th className="py-2.5 px-3 text-right">{__t('tokeny-udzial-w9v25s')}</th>
                    <th className="py-2.5 px-3 text-right">{__t('koszt-usd-x3tpza')}</th>
                    <th className="py-2.5 px-3">{__t('rekomendacja-optymalizacji-skwfuz')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredWorkflows.map((wf) => (
                    <tr key={wf.workflowId} className="hover:bg-raised">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-ink">
                          {wf.workflowName}
                        </div>
                        <div className="font-mono text-xs text-muted-ink">
                          {wf.workflowId} · {wf.kind}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        <div className="text-ink">{wf.agentId}</div>
                        <div className="text-xs text-muted-ink">{wf.projectId}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-ink">
                        {wf.model}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="text-ink font-medium">
                          {wf.tokensConsumed.toLocaleString()}
                        </div>
                        <div className="text-xs text-muted-ink">{wf.shareOfTotalPct}{__t('calosci-chzmzs')}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-ink">
                        ${wf.costUsd.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 text-ink max-w-xs">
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

  const [searchQuery, setSearchQuery] = useViewSearchField()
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-skarbca-p169hy'))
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
    setCommitSummary(__t('aktualizacja-wersji-v-0-bxe6wx', { 0: entry.latestVersion + 1 }))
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
      setError(__t('podaj-tytul-oraz-tresc-zweryfikowanego-obff9k'))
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
          ? __t('utworzono-niezmienny-wpis-0-1-6q6ite', { 0: res.entry.slug, 1: res.committedVersion.versionId, 2: res.committedVersion.contentSha256.slice(0, 12) })
          : __t('dolaczono-nowa-wersje-0-do-f1vrcw', { 0: res.committedVersion.versionId, 1: res.entry.slug }),
      )
      await loadVault()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zatwierdzic-wpisu-k9cj7p'))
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
          ? __t('zweryfikowano-kryptograficznie-0-wersji-w-ne9bad', { 0: res.totalVersionsChecked, 1: res.totalEntries })
          : __t('wykryto-niezgodnosc-skrotu-sha-256-ke4scu'),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-weryfikacji-sha-256-qtxim4'))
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
        __t('wypromowano-klucz-pamieci-0-do-bzp01t', { 0: res.promotedMemoryKey, 1: res.entry.slug, 2: res.committedVersion.versionId }),
      )
      await loadVault()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wypromowac-klucza-1q45yx'))
    } finally {
      setPromotingKey(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-ok">
            <Lock className="w-3.5 h-3.5" />
            <span>{__t('niezmienna-biblioteka-wiedzy-sha-256-gu5vrv')}</span>
          </div>
          <h1 className="text-xl font-semibold text-ink mt-1">
            {__t('skarbiec-wiedzy-agentow-immutable-knowledge-hj7ytv')}</h1>
          <p className="text-sm text-ink mt-1 max-w-3xl">
            {__t('trwala-wersjonowana-biblioteka-zweryfikowanych-u-dqmeyz')}</p>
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-ok/40 bg-ok/10 text-ink hover:bg-ok/20 text-xs font-medium transition-colors"
          >
            <GitCommit className="w-3.5 h-3.5" />
            <span>{showCommitForm ? __t('ukryj-formularz-commit-hgl6vx') : __t('zatwierdz-wiedze-commit-chunk-74xo3y')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleVerifyIntegrity()}
            disabled={verifying}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-line bg-surface text-ink hover:bg-raised text-xs font-medium transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-ok" />
            <span>{verifying ? __t('weryfikacja-8wwdqf') : __t('weryfikuj-lancuch-sha-256-ykp893')}</span>
          </button>
        </div>
      </div>

      {/* Cryptographic Integrity Strip */}
      {integrity && (
        <div
          className={`border rounded px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums ${
            integrity.intact
              ? 'border-ok/30 bg-ok/5 text-ok'
              : 'border-danger/40 bg-danger/10 text-danger'
          }`}
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              {__t('status-lancucha-sha-256-gd9i3m')}{' '}
              <strong>{integrity.intact ? __t('zweryfikowany-immutable-intact-6lz1wa') : __t('naruszony-vq0puc')}</strong>
            </span>
          </div>
          <div>
            {__t('wpisow-w-skarbcu-vdrk5e')}{' '}{integrity.totalEntries} {__t('zweryfikowanych-wersji-v1-vn-go76ho')}{' '}
            {integrity.totalVersionsChecked} {__t('ostatnia-kontrola-js64zl')}{' '}
            {new Date(integrity.verifiedAt).toLocaleTimeString()}
          </div>
        </div>
      )}

      {error && (
        <div className="border border-danger/40 bg-danger/10 text-ink px-4 py-3 rounded text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="underline">
            {__t('zamknij-0pdbt5')}</button>
        </div>
      )}

      {feedbackMsg && (
        <div className="border border-ok/40 bg-ok/10 text-ink px-4 py-2.5 rounded text-xs flex items-center justify-between">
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
          className="border border-line bg-surface rounded p-4 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-line pb-2">
            <h2 className="text-sm font-semibold text-ink">
              {__t('zatwierdz-zweryfikowany-fragment-wiedzy-post-v0tdfq')}</h2>
            <span className="text-xs font-mono text-muted-ink">
              {__t('istniejacy-slug-utworzy-kolejna-niezmienna-b943hy')}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('slug-opcjonalny-identyfikator-fybalz')}</label>
              <input aria-label={__t('slug-opcjonalny-identyfikator-fybalz')}
                type="text"
                value={commitSlug}
                onChange={(e) => setCommitSlug(e.target.value)}
                placeholder={__t('r130.example', { example: 'zero-trust-token-clamping' })}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('tytul-ustalenia-protokolu-asuzox')}</label>
              <input aria-label={__t('tytul-ustalenia-protokolu-asuzox')}
                type="text"
                value={commitTitle}
                onChange={(e) => setCommitTitle(e.target.value)}
                placeholder={__t('np-regula-klamrowania-uprawnien-tokenu-8g256u')}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('kategoria-wiedzy-pyqk44')}</label>
              <select aria-label={__t('kategoria-wiedzy-pyqk44')}
                value={commitCategory}
                onChange={(e) => setCommitCategory(e.target.value as KnowledgeVaultCategory)}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs"
              >
                <option value="verified_protocol">{__t('zweryfikowany-protokol-aut2l0')}</option>
                <option value="security_finding">{__t('ustalenie-bezpieczenstwa-bnn8jj')}</option>
                <option value="architecture_decision">{__t('ui.architecturalDecision')}</option>
                <option value="domain_invariant">{__t('niezmiennik-domenowy-eld240')}</option>
                <option value="incident_postmortem">{__t('postmortem-incydentu-8ewi1y')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('agent-weryfikujacy-iuv7f7')}</label>
              <input aria-label={__t('agent-weryfikujacy-iuv7f7')}
                type="text"
                value={commitAgent}
                onChange={(e) => setCommitAgent(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('krotkie-podsumowanie-summary-83ai1k')}</label>
              <input aria-label={__t('krotkie-podsumowanie-summary-83ai1k')}
                type="text"
                value={commitSummary}
                onChange={(e) => setCommitSummary(e.target.value)}
                placeholder={__t('1-zdaniowa-synteza-dla-szybkiego-x6gngs')}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('tagi-oddzielone-przecinkami-c06j3n')}</label>
              <input aria-label={__t('tagi-oddzielone-przecinkami-c06j3n')}
                type="text"
                value={commitTags}
                onChange={(e) => setCommitTags(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('referencje-dowodowe-traceid-pliki-18vwua')}</label>
              <input aria-label={__t('referencje-dowodowe-traceid-pliki-18vwua')}
                type="text"
                value={commitEvidence}
                onChange={(e) => setCommitEvidence(e.target.value)}
                placeholder={__t('r130.example', { example: 'trc_01, server.ts' })}
                className="w-full px-2.5 py-1.5 rounded border border-line bg-raised text-xs font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink mb-1">
              {__t('tresc-kanoniczna-markdown-zostanie-zapieczetowan-1mw9gb')}</label>
            <textarea aria-label={__t('tresc-kanoniczna-markdown-zostanie-zapieczetowan-1mw9gb')}
              rows={5}
              value={commitContent}
              onChange={(e) => setCommitContent(e.target.value)}
              placeholder={__t('r130.verifiedFindingPlaceholder')}
              className="w-full px-3 py-2 rounded border border-line bg-raised text-xs font-mono"
              required
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCommitForm(false)}
              className="px-3 py-1.5 rounded border border-line text-xs"
            >
              {__t('anuluj-kr93jw')}</button>
            <button
              type="submit"
              disabled={committing}
              className="px-3 py-1.5 rounded bg-ok hover:bg-ok text-on-accent text-xs font-medium disabled:grayscale disabled:cursor-not-allowed"
            >
              {committing ? __t('pieczetowanie-sha-256-dnhw7q') : __t('zatwierdz-w-skarbcu-wiedzy-wzuaw3')}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-muted-ink absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={__t('przeszukaj-skarbiec-wiedzy-po-tytule-m9oumx')}
            className="w-full pl-9 pr-3 py-1.5 rounded border border-line bg-surface text-xs"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-muted-ink" />
          <select
            aria-label={__t('ui.categoryFilter')}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded border border-line bg-surface text-xs"
          >
            <option value="all">{__t('wszystkie-kategorie-m0an63')}{entries.length})</option>
            <option value="security_finding">{__t('ustalenia-bezpieczenstwa-ug9pgr')}</option>
            <option value="architecture_decision">{__t('decyzje-architektoniczne-01vuz2')}</option>
            <option value="verified_protocol">{__t('zweryfikowane-protokoly-7heqtb')}</option>
            <option value="domain_invariant">{__t('niezmienniki-domenowe-9a87xh')}</option>
            <option value="incident_postmortem">{__t('postmortem-incydentow-p70hb5')}</option>
          </select>
        </div>
      </div>

      {/* Master-Detail: Vault Entries List + Immutable Version History Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left List */}
        <div className="lg:col-span-5 border border-line bg-surface rounded overflow-hidden">
          <div className="px-4 py-3 border-b border-line flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">
              {__t('wpisy-w-skarbcu-wiedzy-rxc3fn')}{entries.length})
            </h2>
            <span className="text-xs font-mono text-muted-ink">Append-Only · SHA-256</span>
          </div>
          {loading && entries.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-ink">{__t('ladowanie-skarbca-wiedzy-4wtaqx')}</div>
          ) : entries.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-ink">
              {__t('brak-wpisow-spelniajacych-kryteria-filtra-cglixf')}</div>
          ) : (
            <div className="divide-y divide-line">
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
                        ? 'bg-ok/10'
                        : 'hover:bg-raised'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="text-ok font-semibold">
                        {entry.latestVersionId} · {VAULT_CATEGORY_LABELS[entry.category]}
                      </span>
                      <span className="text-muted-ink tabular-nums">
                        {entry.versions.length} {entry.versions.length === 1 ? __t('wersja-j0i31r') : __t('wersje-hwjo9v')}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-ink mt-1">
                      {entry.title}
                    </div>
                    <div className="text-xs text-ink mt-1 line-clamp-2">
                      {latest.summary}
                    </div>
                    <div className="text-xs font-mono text-muted-ink mt-2 break-words tabular-nums" title={`${entry.slug} · ${latest.verifiedByAgent} · SHA-256: ${entry.latestSha256.slice(0, 12)}…`}>
                      {entry.slug} · {latest.verifiedByAgent} · SHA-256: {entry.latestSha256.slice(0, 12)}…
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Right Detail Inspector */}
        <div className="lg:col-span-7 border border-line bg-surface rounded p-4 space-y-4">
          {selectedEntry && activeVersionRecord ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono text-ok">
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
                  <h2 className="text-base font-semibold text-ink mt-1">
                    {selectedEntry.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => handlePrepareAppendVersion(selectedEntry)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-ok/40 bg-ok/10 text-ink hover:bg-ok/20 text-xs font-mono"
                >
                  <GitCommit className="w-3.5 h-3.5" />
                  <span>{__t('dolacz-wersje-v-ijp32g')}{selectedEntry.latestVersion + 1}</span>
                </button>
              </div>

              {/* Immutable Version Chain Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-raised p-2.5 rounded border border-line">
                <div className="flex items-center gap-1.5 text-xs font-mono">
                  <History className="w-3.5 h-3.5 text-muted-ink" />
                  <span className="text-muted-ink">{__t('historia-niezmiennych-wersji-y4z1br')}</span>
                  {selectedEntry.versions.map((v) => (
                    <button
                      key={v.versionId}
                      type="button"
                      onClick={() => setSelectedVersionNum(v.version)}
                      className={`px-2 py-0.5 rounded font-mono text-xs transition-colors ${
                        activeVersionRecord.version === v.version
                          ? 'bg-ok text-on-accent font-semibold'
                          : 'border border-line text-ink hover:bg-raised'
                      }`}
                    >
                      {v.versionId}
                    </button>
                  ))}
                </div>
                <span className="text-xs font-mono text-muted-ink tabular-nums">
                  {__t('zatwierdzono-phn971')}{' '}{new Date(activeVersionRecord.committedAt).toLocaleString()} {__t('przez-whxf4k')}{' '}
                  <strong className="text-ink">
                    {activeVersionRecord.verifiedByAgent}
                  </strong>
                </span>
              </div>

              {/* Cryptographic Provenance Metadata */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono">
                <div className="p-2.5 rounded border border-line bg-raised">
                  <div className="text-xs text-muted-ink">{__t('pieczec-sha-256-wersji-wr02yo')}{activeVersionRecord.versionId})</div>
                  <div className="text-ink break-all mt-0.5 tabular-nums">
                    {activeVersionRecord.contentSha256}
                  </div>
                </div>
                <div className="p-2.5 rounded border border-line bg-raised">
                  <div className="text-xs text-muted-ink">{__t('poprzedni-skrot-lancucha-previousversionsha256-b7totl')}</div>
                  <div className="text-ink break-all mt-0.5 tabular-nums">
                    {activeVersionRecord.previousVersionSha256 ?? __t('genesis-v1-pierwszy-wpis-w-tyj2i1')}
                  </div>
                </div>
              </div>

              {/* Provenance & Evidence References */}
              <div className="text-xs font-mono text-ink flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>{__t('run-m3dddc')}{' '}{activeVersionRecord.sourceRunId ?? '—'}</span>
                <span>·</span>
                <span>{__t('sesja-bl52wj')}{' '}{activeVersionRecord.sourceSessionId ?? '—'}</span>
                {activeVersionRecord.sourceMemoryKey && (
                  <>
                    <span>·</span>
                    <span>{__t('promowano-z-pamieci-yahrph')}{' '}{activeVersionRecord.sourceMemoryKey}</span>
                  </>
                )}
                {activeVersionRecord.evidenceRefs.length > 0 && (
                  <>
                    <span>·</span>
                    <span>{__t('dowody-b7ctgx')}{' '}{activeVersionRecord.evidenceRefs.join(', ')}</span>
                  </>
                )}
              </div>

              {/* Canonical Content View */}
              <div>
                <div className="text-xs font-medium text-ink mb-1">
                  {__t('tresc-kanoniczna-wersji-kysg0o')}{' '}{activeVersionRecord.versionId}
                </div>
                <pre tabIndex={0} className="p-3.5 rounded border border-line bg-raised text-ink text-xs font-mono whitespace-pre-wrap overflow-x-auto max-h-[360px]">
                  {activeVersionRecord.content}
                </pre>
              </div>
            </>
          ) : (
            <div className="text-xs text-muted-ink">{__t('wybierz-wpis-ze-skarbca-wiedzy-0th5aq')}</div>
          )}
        </div>
      </div>

      {/* Ephemeral Memory Promotion Panel */}
      <div className="border border-line bg-surface rounded overflow-hidden">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              {__t('promocja-z-pamieci-ulotnej-do-bhoz5y')}</h2>
            <p className="text-xs text-muted-ink">
              {__t('wybierz-klucz-z-roboczej-pamieci-knwu21')}</p>
          </div>
          <span className="text-xs font-mono text-muted-ink">
            {memoryCandidates.length} {__t('kluczy-w-pamieci-roboczej-th0e0c')}{' '}</span>
        </div>
        {memoryCandidates.length === 0 ? (
          <div className="p-4 text-xs text-muted-ink">
            {__t('brak-kluczy-w-pamieci-roboczej-6cgh3g')}</div>
        ) : (
          <div className="divide-y divide-line">
            {memoryCandidates.slice(0, 8).map((cand) => (
              <div
                key={cand.key}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-mono font-semibold text-ink">
                    {cand.key}
                  </div>
                  <div className="min-w-0 max-w-2xl break-words text-ink" title={cand.excerpt}>
                    {cand.excerpt}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePromoteMemory(cand.key)}
                  disabled={promotingKey === cand.key}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-ok/40 bg-ok/10 text-ink hover:bg-ok/20 font-mono text-xs shrink-0 disabled:grayscale disabled:cursor-not-allowed"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>
                    {promotingKey === cand.key ? 'Promowanie…' : __t('zapieczetuj-w-skarbcu-63k925')}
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
