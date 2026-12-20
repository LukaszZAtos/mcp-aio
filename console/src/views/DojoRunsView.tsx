import { recommendSkill } from '../lib/skill-recommend'
import { ListState, safeErrorMessage } from '../components/ListState'
import { __t } from '../lib/i18n'
import { useViewSearchField } from '../lib/view-state'
import {
  Activity,
  AlertCircle,
  ArrowDown,
  Check,
  Copy,
  Download,
  Eye,
  FileCode2,
  Flame,
  History,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { AgentPersonaModelerPanel } from '../components/AgentPersonaModelerPanel'
import { AgentProfiler } from '../components/AgentProfiler'
import { DojoMultimodalAndDriftPanel } from '../components/DojoMultimodalAndDriftPanel'
import { SessionReportExportModal } from '../components/SessionReportExportModal'
import {
  extractArtifactIdsFromText,
  TechnicalEvidenceModal,
  type TechnicalEvidenceSubject,
} from '../components/TechnicalEvidenceModal'
import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AgentPersonaModelerReport,
  AgentRunRecord,
  AgentRunStatus,
  ApprovalRequestRecord,
  ArtifactRecord,
  DojoAutoScaleResponse,
  DojoComparisonReport,
  DojoRunPrefillDraft,
  DojoRunTemplate,
  DojoSkillSuggestionApplyReceipt,
  DojoSkillSuggestionEngineReport,
  DojoTemplateCategory,
  DojoTemplateDeployResult,
  DojoTemplateWorkflowStep,
  EvalRunRecord,
  HealthGuardianConfig,
  HealthGuardianResetRetryResult,
  HealthGuardianScanResult,
  InferenceProvidersResponse,
  InferenceProviderView,
  NavSection,
  OptimizePromptResult,
  ReflectionReport,
  SkillMeta,
  SkillVersionRecord,
  TraceEvent,
  WorkspaceSnapshotSummary,
} from '../types'

interface DojoRunsViewProps {
  initialRunId: string | null
  initialDraft?: DojoRunPrefillDraft | null
  onClearDraft?: () => void
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string, draft?: DojoRunPrefillDraft) => void
}

interface CatalogTool {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
}

const ALL_STATUSES: Array<{ value: 'all' | AgentRunStatus; label: string }> = [
  { value: 'all', label: __t('wszystkie-h9h1as') },
  { value: 'running', label: __t('w-toku-9dycib') },
  { value: 'awaiting_approval', label: __t('czeka-na-zgode-h2b9nv') },
  { value: 'succeeded', label: __t('zakonczone-twvbi5') },
  { value: 'failed', label: __t('blad-nm8izw') },
  { value: 'cancelled', label: __t('anulowane-mn4s6x') },
]

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function hasSuggestionData(report: DojoSkillSuggestionEngineReport) {
  return Number.isFinite(report?.recommendedDojoPatch?.combinedSuccessRateLiftPct)
    && isStringList(report.detectedTaskDomains)
    && isStringList(report.alreadyUtilizedMcpTools)
    && Array.isArray(report.suggestedMcpTools)
    && report.suggestedMcpTools.every(tool => tool
      && [tool.toolName, tool.toolGroup, tool.sourceSkillSlug, tool.sourceSkillSemver, tool.whySuggested]
        .every(value => typeof value === 'string')
      && [tool.estimatedSuccessRateLiftPct, tool.relevanceScorePct, tool.historicalSuccessRatePct, tool.avgTokensSaved]
        .every(Number.isFinite))
}

export function DojoRunsView({
  initialRunId,
  initialDraft,
  onClearDraft,
  refreshSignal,
  onNavigate,
}: DojoRunsViewProps) {
  const [mode, setMode] = useState<
    | 'runner'
    | 'personas'
    | 'multimodal-drift'
    | 'comparison'
    | 'guardian'
    | 'templates'
    | 'profiler'
    | 'toolbench'
  >('runner')
  const [profilerRunId, setProfilerRunId] = useState<string | null>(null)
  const [runs, setRuns] = useState<AgentRunRecord[]>([])
  const [selectedRunId, setSelectedRunId] = useState<string | null>(initialRunId)
  const [selectedDetail, setSelectedDetail] = useState<{
    run: AgentRunRecord
    traces: TraceEvent[]
    approvals: ApprovalRequestRecord[]
    snapshots?: WorkspaceSnapshotSummary[]
    reflections?: ReflectionReport[]
    evalRuns?: EvalRunRecord[]
    artifacts?: ArtifactRecord[]
  } | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [evidenceSubject, setEvidenceSubject] = useState<TechnicalEvidenceSubject | null>(null)
  const [copiedIdKey, setCopiedIdKey] = useState<string | null>(null)
  const [skills, setSkills] = useState<Array<SkillMeta & { approvedVersion?: string | null }>>([])
  const [skillVersions, setSkillVersions] = useState<SkillVersionRecord[]>([])
  const [toolGroups, setToolGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [catalogTools, setCatalogTools] = useState<CatalogTool[]>([])
  const [inferenceProviders, setInferenceProviders] = useState<InferenceProviderView[]>([])
  const [defaultProviderId, setDefaultProviderId] = useState<string>('gemini-builtin')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Filters
  const [searchQuery, setSearchQuery] = useViewSearchField()
  const [statusFilter, setStatusFilter] = useState<'all' | AgentRunStatus>('all')
  const [stepSearch, setStepSearch] = useState('')

  // Launch form state with idempotency token per draft
  const [showNewForm, setShowNewForm] = useState(false)
  const [accountingAgentId, setAccountingAgentId] = useState('')
  const [quotaAgents, setQuotaAgents] = useState<Array<{ id: string; name: string }>>([])
  const [quotaLoadFailed, setQuotaLoadFailed] = useState(false)
  useEffect(() => {
    if (!showNewForm) {
      setAccountingAgentId('')
      setQuotaAgents([])
      setQuotaLoadFailed(false)
      return
    }
    let active = true
    void apiRequest<{ agents: Array<{ id: string; name: string }> }>('/api/agents?view=run-quotas')
      .then(({ agents }) => { if (active) setQuotaAgents(agents) })
      .catch(() => { if (active) setQuotaLoadFailed(true) })
    return () => { active = false }
  }, [showNewForm])
  const [draftIdemKey, setDraftIdemKey] = useState(() => `idem_${Date.now().toString(36)}`)
  const [title, setTitle] = useState(__t('inspekcja-repozytorium-i-zapis-wnioskow-39whoa'))
  const [prompt, setPrompt] = useState(
    __t('sprawdz-strukture-projektu-przez-narzedzia-bt8q3u'),
  )
  const [chosenSkill, setChosenSkill] = useState('')
  const [autoSelectSkill, setAutoSelectSkill] = useState(true)
  const suggestion = useMemo(() => {
    if (!autoSelectSkill || chosenSkill || !prompt.trim()) return null
    const hit = recommendSkill(skills.map(skill => ({ ...skill, dir: '', instructions: '' })), prompt)?.skill
    return hit?.approvedVersion && hit.approvedVersion === hit.latestVersion ? hit : null
  }, [autoSelectSkill, chosenSkill, prompt, skills])
  const [chosenVersion, setChosenVersion] = useState<string>('latest')
  const [selectedGroups, setSelectedGroups] = useState<string[]>([
    'environment',
    'files',
    'memory',
    'skills',
    'graph',
    'tasks',
  ])
  const [selectedProviderId, setSelectedProviderId] = useState<string>('')
  const [selectedModel, setSelectedModel] = useState<string>('')
  const [maxSteps, setMaxSteps] = useState(6)
  const [maxTokenBudget, setMaxTokenBudget] = useState(24000)
  const [launching, setLaunching] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [draftBannerLabel, setDraftBannerLabel] = useState<string | null>(null)
  const [activeSourceForkId, setActiveSourceForkId] = useState<string | null>(null)
  const [optimizingPrompt, setOptimizingPrompt] = useState(false)
  const [inlineOptimization, setInlineOptimization] = useState<{
    result: OptimizePromptResult
    previousPrompt: string
    previousGroups: string[]
    previousMaxSteps: number
  } | null>(null)

  // Dojo Skill Suggestion Engine (Universal Registry Unutilized Tools) state
  const [skillSuggestionReport, setSkillSuggestionReport] = useState<DojoSkillSuggestionEngineReport | null>(null)
  const [suggestionError, setSuggestionError] = useState<string | null>(null)
  const [skillSuggestionLoading, setSkillSuggestionLoading] = useState(false)
  const [skillSuggestionApplying, setSkillSuggestionApplying] = useState(false)
  const [showSkillSuggestionPanel, setShowSkillSuggestionPanel] = useState(true)
  const [lastSkillSuggestionReceipt, setLastSkillSuggestionReceipt] =
    useState<DojoSkillSuggestionApplyReceipt | null>(null)

  // Agent Persona Modeler (YAML Archetypes & Dojo System-Prompt Auto-Injection) state
  const [personaReport, setPersonaReport] = useState<AgentPersonaModelerReport | null>(null)
  const [chosenPersonaSlug, setChosenPersonaSlug] = useState<string>('')
  const [showExportSessionReportModal, setShowExportSessionReportModal] = useState(false)

  // Direct MCP Tool Tester state
  const [benchTool, setBenchTool] = useState('env_overview')
  const [benchArgsRaw, setBenchArgsRaw] = useState('{}')
  const [benchBypassGate, setBenchBypassGate] = useState(false)
  const [benchRunning, setBenchRunning] = useState(false)
  const [benchOutput, setBenchOutput] = useState<{
    tool: string
    isError: boolean
    durationMs: number
    output: string
    sessionId: string
  } | null>(null)

  // Smart log scroll-lock (never jump scroll while user inspects older entries!)
  const logContainerRef = useRef<HTMLDivElement | null>(null)
  const [stickToBottom, setStickToBottom] = useState(true)
  const [copiedLog, setCopiedLog] = useState(false)
  const [generatingReflection, setGeneratingReflection] = useState(false)

  // Dojo Settings: Auto-Scale Concurrency (OOM & Token Budget Guard)
  const [autoScaleData, setAutoScaleData] = useState<DojoAutoScaleResponse | null>(null)
  const [showAutoScaleSettings, setShowAutoScaleSettings] = useState(false)
  const [autoScaleBusy, setAutoScaleBusy] = useState(false)
  const [simulatedGovernor, setSimulatedGovernor] = useState<DojoAutoScaleResponse['governor'] | null>(null)
  const [draftMaxConcurrencyCeiling, setDraftMaxConcurrencyCeiling] = useState(4)
  const [draftMinAvailableMemoryMb, setDraftMinAvailableMemoryMb] = useState(256)
  const [draftMaxParallelTokenBudget, setDraftMaxParallelTokenBudget] = useState(96_000)
  const [draftMemoryThresholdPct, setDraftMemoryThresholdPct] = useState(82)

  // Dojo Runs Template Library state
  const [dojoTemplates, setDojoTemplates] = useState<DojoRunTemplate[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState<'all' | DojoTemplateCategory>('all')
  const [templateSearchQuery, setTemplateSearchQuery] = useState('')
  const [showSaveTemplatePanel, setShowSaveTemplatePanel] = useState(false)
  const [showImportTemplatePanel, setShowImportTemplatePanel] = useState(false)
  const [templateBusy, setTemplateBusy] = useState(false)
  const [copiedTemplateId, setCopiedTemplateId] = useState<string | null>(null)
  const [showRawJsonPreview, setShowRawJsonPreview] = useState(false)
  const [importJsonText, setImportJsonText] = useState('')
  const [tplName, setTplName] = useState(__t('wielokrokowy-audyt-bezpieczenstwa-i-weryfikacji-eejkzb'))
  const [tplCategory, setTplCategory] = useState<DojoTemplateCategory>('security_audit')
  const [tplDescription, setTplDescription] = useState(
    __t('szablon-wielokrokowego-przeplywu-dojo-laczacy-7ga7y1'),
  )
  const [tplTagsRaw, setTplTagsRaw] = useState('dojo-workflow, multi-step, verification-gate')
  const [tplWorkflowSteps, setTplWorkflowSteps] = useState<DojoTemplateWorkflowStep[]>([
    {
      stepOrder: 1,
      phaseTitle: __t('inicjalizacja-kontekstu-i-pre-walidacja-k947yz'),
      objective: __t('zweryfikuj-stan-srodowiska-oraz-uprawnienia-n1j1mg'),
      recommendedTool: 'env_overview',
      expectedArtifactOrMemoryKey: 'workflow:step1:baseline',
      verificationGate: __t('srodowisko-gotowe-brak-naruszen-polityk-wgfo3x'),
    },
    {
      stepOrder: 2,
      phaseTitle: __t('wykonanie-wielokrokowej-analizy-i-zapis-p6sgq1'),
      objective: __t('przeprowadz-glowna-operacje-analityczna-i-hs2i1s'),
      recommendedTool: 'knowledge_vault_commit',
      expectedArtifactOrMemoryKey: 'workflow:step2:verified_finding',
      verificationGate: __t('wynik-posiada-potwierdzony-skrot-sha-0hopk0'),
    },
  ])

  // Dojo Comparison View state
  const [comparisonReport, setComparisonReport] = useState<DojoComparisonReport | null>(null)
  const [compareRunAId, setCompareRunAId] = useState<string>('')
  const [compareRunBId, setCompareRunBId] = useState<string>('')
  const comparisonRequest = useRef({ query: '', pending: false })
  const [comparisonBusy, setComparisonBusy] = useState(false)
  const [showDiffHighlightOverlay, setShowDiffHighlightOverlay] = useState(true)
  const [diffOverlayViewMode, setDiffOverlayViewMode] = useState<'overlay' | 'split'>('overlay')
  const [diffOverlayCategoryFilter, setDiffOverlayCategoryFilter] = useState<
    'all' | 'json_memory' | 'tool_arguments' | 'code_payload' | 'prompt_directive'
  >('all')
  const [selectedDiffArtifactId, setSelectedDiffArtifactId] = useState<string>('diff_art_json_memory')
  const [diffOnlyChangedLines, setDiffOnlyChangedLines] = useState(false)

  // Agent Health Guardian state
  const [guardianData, setGuardianData] = useState<HealthGuardianScanResult | null>(null)
  const [guardianBusy, setGuardianBusy] = useState(false)
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null)
  const [customRetryPrompts, setCustomRetryPrompts] = useState<Record<string, string>>({})
  const [guardianThresholdDraft, setGuardianThresholdDraft] = useState(2)
  const [guardianWindowDraft, setGuardianWindowDraft] = useState(6)
  const [guardianStepBonusDraft, setGuardianStepBonusDraft] = useState(2)
  const [guardianTokenMultiplierDraft, setGuardianTokenMultiplierDraft] = useState(1.25)
  const [guardianLogFilter, setGuardianLogFilter] = useState<
    'all' | 'stuck_detected' | 'auto_reset_executed' | 'prompt_mutated' | 'retry_launched' | 'recovery_verified'
  >('all')

  useEffect(() => {
    if (initialRunId) setSelectedRunId(initialRunId)
  }, [initialRunId])

  useEffect(() => {
    if (!initialDraft) return
    setMode('runner')
    setShowNewForm(true)
    setDraftIdemKey(`idem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)
    setTitle(initialDraft.title)
    setPrompt(initialDraft.prompt)
    setAutoSelectSkill(initialDraft.skillSlug === undefined)
    setChosenSkill(initialDraft.skillSlug ?? '')
    setChosenVersion(initialDraft.skillVersion ?? 'latest')
    if (initialDraft.allowedToolGroups && initialDraft.allowedToolGroups.length > 0) {
      setSelectedGroups(initialDraft.allowedToolGroups)
    }
    if (initialDraft.maxSteps) setMaxSteps(Math.min(20, Math.max(1, initialDraft.maxSteps)))
    if (initialDraft.maxTokenBudget) setMaxTokenBudget(Math.min(150_000, Math.max(500, initialDraft.maxTokenBudget)))
    setDraftBannerLabel(initialDraft.sourceLabel ?? __t('przekazany-szkic-uruchomienia-4tkee1'))
    setActiveSourceForkId(initialDraft.sourceForkId ?? null)
    onClearDraft?.()
  }, [initialDraft, onClearDraft])

  const loadRunsAndCatalog = useCallback(async () => {
    const selection = comparisonRequest.current
    try {
      const [
        runsRes,
        skillsRes,
        catRes,
        infRes,
        autoScaleRes,
        templatesRes,
        compareRes,
        guardianRes,
        personasRes,
      ] = await Promise.all([
        apiRequest<{ runs: AgentRunRecord[] }>('/api/runs'),
        apiRequest<{ skills: Array<SkillMeta & { approvedVersion?: string | null }> }>('/api/skills?view=dojo'),
        apiRequest<{ groups: Array<{ group: string; tools: string[] }>; tools: CatalogTool[] }>('/api/tools/catalog'),
        apiRequest<InferenceProvidersResponse>('/api/inference/providers').catch(() => null),
        apiRequest<DojoAutoScaleResponse>('/api/dojo/auto-scale').catch(() => null),
        apiRequest<{ count: number; templates: DojoRunTemplate[] }>('/api/dojo/templates').catch(() => null),
        selection.pending ? null : apiRequest<DojoComparisonReport>(`/api/dojo/compare${selection.query}`).catch(() => null),
        apiRequest<HealthGuardianScanResult>('/api/dojo/health-guardian').catch(() => null),
        apiRequest<AgentPersonaModelerReport>('/api/dojo/personas').catch(() => null),
      ])
      setRuns(runsRes.runs)
      setSkills(skillsRes.skills)
      setToolGroups(catRes.groups)
      setCatalogTools(catRes.tools)
      if (infRes) {
        setInferenceProviders(infRes.providers)
        setDefaultProviderId(infRes.defaultProviderId)
      }
      if (autoScaleRes) {
        setAutoScaleData(autoScaleRes)
        setDraftMaxConcurrencyCeiling(autoScaleRes.governor.config.maxConcurrencyCeiling)
        setDraftMinAvailableMemoryMb(autoScaleRes.governor.config.minAvailableMemoryMb ?? 256)
        setDraftMaxParallelTokenBudget(autoScaleRes.governor.config.maxParallelTokenBudget ?? 96_000)
        setDraftMemoryThresholdPct(autoScaleRes.governor.config.memoryThresholdPct)
      }
      if (templatesRes) {
        setDojoTemplates(templatesRes.templates)
        setSelectedTemplateId((prev) => prev ?? templatesRes.templates[0]?.id ?? null)
      }
      if (compareRes && selection === comparisonRequest.current) {
        setComparisonReport(compareRes)
        setCompareRunAId(compareRes.runA.id)
        setCompareRunBId(compareRes.runB.id)
      }
      if (guardianRes) {
        setGuardianData(guardianRes)
        setGuardianThresholdDraft(guardianRes.config.repeatErrorThreshold)
        setGuardianWindowDraft(guardianRes.config.loopSignatureWindow)
        setGuardianStepBonusDraft(guardianRes.config.retryStepLimitBonus)
        setGuardianTokenMultiplierDraft(guardianRes.config.retryTokenBudgetMultiplier)
        setSelectedIncidentId((prev) => prev ?? guardianRes.incidents[0]?.id ?? null)
      }
      if (personasRes) {
        setPersonaReport(personasRes)
      }
      setError(null)
      setSelectedRunId((prev) => prev ?? runsRes.runs[0]?.id ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-pobierania-danych-poligonu-56580y'))
    } finally {
      setLoading(false)
    }
  }, [])

  const handleLoadComparison = async (nextRunAId: string, nextRunBId: string) => {
    const qs = new URLSearchParams()
    if (nextRunAId) qs.set('runAId', nextRunAId)
    if (nextRunBId) qs.set('runBId', nextRunBId)
    const request = { query: `?${qs.toString()}`, pending: true }
    comparisonRequest.current = request
    setComparisonBusy(true)
    setActionError(null)
    setCompareRunAId(nextRunAId)
    setCompareRunBId(nextRunBId)
    try {
      const res = await apiRequest<DojoComparisonReport>(`/api/dojo/compare${request.query}`)
      if (comparisonRequest.current !== request) return
      setComparisonReport(res)
      setCompareRunAId(res.runA.id)
      setCompareRunBId(res.runB.id)
    } catch (err) {
      if (comparisonRequest.current !== request) return
      const previous = comparisonReport
      setCompareRunAId(previous?.runA.id ?? '')
      setCompareRunBId(previous?.runB.id ?? '')
      request.query = previous ? '?' + new URLSearchParams({ runAId: previous.runA.id, runBId: previous.runB.id }) : ''
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-porownania-y97qvy'))
    } finally {
      if (comparisonRequest.current === request) {
        request.pending = false
        setComparisonBusy(false)
      }
    }
  }

  const handleScanHealthGuardian = async (autoTrigger = false) => {
    setGuardianBusy(true)
    setActionError(null)
    try {
      const res = await apiRequest<HealthGuardianScanResult>('/api/dojo/health-guardian/scan', {
        method: 'POST',
        body: JSON.stringify({ autoTriggerResetAndRetry: autoTrigger }),
      })
      setGuardianData(res)
      if (res.incidents[0] && !selectedIncidentId) {
        setSelectedIncidentId(res.incidents[0].id)
      }
      await loadRunsAndCatalog()
      setActionSuccess(
        res.autoRetriedResults.length > 0
          ? __t('health-guardian-przeskanowal-0-przebiegow-0kf82s', { 0: res.totalRunsInspected, 1: res.autoRetriedResults.length })
          : __t('health-guardian-przeskanowal-0-przebiegow-2y3bst', { 0: res.totalRunsInspected, 1: res.activeStuckCount, 2: res.totalRetriedCount }),
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-przeskanowac-logow-00zosq'))
    } finally {
      setGuardianBusy(false)
    }
  }

  const handleUpdateGuardianConfig = async (patch: Partial<HealthGuardianConfig>) => {
    setGuardianBusy(true)
    setActionError(null)
    try {
      const res = await apiRequest<{ config: HealthGuardianConfig }>('/api/dojo/health-guardian/config', {
        method: 'POST',
        body: JSON.stringify(patch),
      })
      setGuardianData((prev) => (prev ? { ...prev, config: res.config } : prev))
      setActionSuccess(
        __t('zaktualizowano-konfiguracje-agent-health-guardia-e59k4d', { 0: res.config.enabled ? 'ON' : 'OFF', 1: res.config.autoResetAndRetry ? 'ON' : 'OFF', 2: res.config.repeatErrorThreshold }),
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-konfiguracji-5bh395'))
    } finally {
      setGuardianBusy(false)
    }
  }

  const handleTriggerResetAndRetry = async (incidentId: string, runId: string) => {
    setGuardianBusy(true)
    setActionError(null)
    try {
      const customPrompt = customRetryPrompts[incidentId]
      const res = await apiRequest<HealthGuardianResetRetryResult>('/api/dojo/health-guardian/reset-retry', {
        method: 'POST',
        body: JSON.stringify({
          incidentId,
          runId,
          ...(customPrompt ? { customPromptOverride: customPrompt } : {}),
        }),
      })
      const refreshedGuardian = await apiRequest<HealthGuardianScanResult>('/api/dojo/health-guardian')
      setGuardianData(refreshedGuardian)
      setSelectedIncidentId(res.incident.id)
      await loadRunsAndCatalog()
      setActionSuccess(
        __t('wykonano-reset-and-retry-dla-j0ntrh', { 0: res.incident.runId, 1: res.retryRun.id }),
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-wykonac-procedury-s6dfn0'))
    } finally {
      setGuardianBusy(false)
    }
  }

  const handleSimulateStuckRun = async () => {
    setGuardianBusy(true)
    setActionError(null)
    try {
      const sim = await apiRequest<{
        stuckRun: AgentRunRecord
        scanResult: HealthGuardianScanResult
      }>('/api/dojo/health-guardian/simulate-stuck', {
        method: 'POST',
      })
      setGuardianData(sim.scanResult)
      const createdInc = sim.scanResult.incidents.find((i) => i.runId === sim.stuckRun.id)
      if (createdInc) {
        setSelectedIncidentId(createdInc.id)
      }
      await loadRunsAndCatalog()
      setActionSuccess(
        __t('zasymulowano-zawieszony-proces-0-z-end7su', { 0: sim.stuckRun.id }),
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-zasymulowac-zawieszonego-9ypisk'))
    } finally {
      setGuardianBusy(false)
    }
  }

  const handleSaveCurrentAsTemplate = async (e: FormEvent) => {
    e.preventDefault()
    if (!tplName.trim() || !prompt.trim()) return
    setTemplateBusy(true)
    setActionError(null)
    try {
      const tags = tplTagsRaw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
      const res = await apiRequest<{ template: DojoRunTemplate }>('/api/dojo/templates', {
        method: 'POST',
        body: JSON.stringify({
          name: tplName.trim(),
          category: tplCategory,
          description: tplDescription.trim() || title.trim(),
          tags,
          executionConfig: {
            title: title.trim() || tplName.trim(),
            prompt: prompt.trim(),
            skillSlug: chosenSkill || undefined,
            providerId: selectedProviderId || undefined,
            model: selectedModel || undefined,
            allowedToolGroups: selectedGroups,
            maxSteps,
            maxTokenBudget,
            maxDurationMs: 45000,
          },
          multiStepWorkflow: tplWorkflowSteps.map((s, idx) => ({
            stepOrder: idx + 1,
            phaseTitle: s.phaseTitle,
            objective: s.objective,
            recommendedTool: s.recommendedTool,
            expectedArtifactOrMemoryKey: s.expectedArtifactOrMemoryKey,
            verificationGate: s.verificationGate,
          })),
        }),
      })
      const refreshed = await apiRequest<{ count: number; templates: DojoRunTemplate[] }>('/api/dojo/templates')
      setDojoTemplates(refreshed.templates)
      setSelectedTemplateId(res.template.id)
      setShowSaveTemplatePanel(false)
      setActionSuccess(__t('zapisano-wielokrokowy-szablon-json-0-m9w4wl', { 0: res.template.name, 1: res.template.version }))
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-szablonu-1btzfq'))
    } finally {
      setTemplateBusy(false)
    }
  }

  const handleImportTemplateJson = async (e: FormEvent) => {
    e.preventDefault()
    if (!importJsonText.trim()) return
    setTemplateBusy(true)
    setActionError(null)
    try {
      const res = await apiRequest<{ template: DojoRunTemplate }>('/api/dojo/templates/import', {
        method: 'POST',
        body: JSON.stringify({ templateJson: importJsonText.trim() }),
      })
      const refreshed = await apiRequest<{ count: number; templates: DojoRunTemplate[] }>('/api/dojo/templates')
      setDojoTemplates(refreshed.templates)
      setSelectedTemplateId(res.template.id)
      setImportJsonText('')
      setShowImportTemplatePanel(false)
      setActionSuccess(__t('zaimportowano-udostepniony-szablon-json-0-55lai4', { 0: res.template.name, 1: res.template.slug }))
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nieprawidlowy-pakiet-json-szablonu-dojo-owyweb'))
    } finally {
      setTemplateBusy(false)
    }
  }

  const handleDeployTemplate = async (templateId: string, autoStart: boolean) => {
    setTemplateBusy(true)
    setActionError(null)
    try {
      const deployed = await apiRequest<DojoTemplateDeployResult>(`/api/dojo/templates/${encodeURIComponent(templateId)}/deploy`, {
        method: 'POST',
        body: JSON.stringify({ autoStart }),
      })
      setDojoTemplates((prev) =>
        prev.map((t) => (t.id === deployed.template.id ? deployed.template : t)),
      )
      setDraftIdemKey(`idem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)
      setTitle(deployed.prefillDraft.title)
      setPrompt(deployed.prefillDraft.prompt)
      setAutoSelectSkill(deployed.prefillDraft.skillSlug === undefined)
      setChosenSkill(deployed.prefillDraft.skillSlug ?? '')
      setChosenVersion('latest')
      if (deployed.prefillDraft.allowedToolGroups?.length) {
        setSelectedGroups(deployed.prefillDraft.allowedToolGroups)
      }
      if (deployed.prefillDraft.maxSteps) setMaxSteps(deployed.prefillDraft.maxSteps)
      if (deployed.prefillDraft.maxTokenBudget) setMaxTokenBudget(deployed.prefillDraft.maxTokenBudget)
      setDraftBannerLabel(__t('szablon-json-0-v-1-9xndrq', { 0: deployed.template.name, 1: deployed.template.version }))

      if (autoStart && deployed.run) {
        await loadRunsAndCatalog()
        setSelectedRunId(deployed.run.id)
        setMode('runner')
        setShowNewForm(false)
        setActionSuccess(__t('wdrozono-i-uruchomiono-szablon-0-0ex1nz', { 0: deployed.template.name, 1: deployed.run.id }))
      } else {
        setMode('runner')
        setShowNewForm(true)
        setActionSuccess(__t('wczytano-wielokrokowy-szablon-0-do-8c43gg', { 0: deployed.template.name }))
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-wdrozyc-szablonu-gie99z'))
    } finally {
      setTemplateBusy(false)
    }
  }

  const handleDeleteTemplate = async (templateId: string) => {
    setTemplateBusy(true)
    setActionError(null)
    try {
      await apiRequest(`/api/dojo/templates/${encodeURIComponent(templateId)}`, {
        method: 'DELETE',
      })
      const refreshed = await apiRequest<{ count: number; templates: DojoRunTemplate[] }>('/api/dojo/templates')
      setDojoTemplates(refreshed.templates)
      setSelectedTemplateId(refreshed.templates[0]?.id ?? null)
      setActionSuccess(__t('usunieto-szablon-z-biblioteki-szablonow-g0pgw1'))
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-szablonu-hla8jq'))
    } finally {
      setTemplateBusy(false)
    }
  }

  const handleCopyTemplateJson = async (template: DojoRunTemplate) => {
    const jsonPayload = JSON.stringify(template, null, 2)
    await copyTextSafe(jsonPayload)
    setCopiedTemplateId(template.id)
    setTimeout(() => setCopiedTemplateId((prev) => (prev === template.id ? null : prev)), 2000)
  }

  const handleToggleAutoScaleConcurrency = async (nextEnabled: boolean) => {
    setAutoScaleBusy(true)
    setActionError(null)
    try {
      const updated = await apiRequest<DojoAutoScaleResponse>('/api/dojo/auto-scale', {
        method: 'PATCH',
        body: JSON.stringify({
          autoScaleConcurrencyEnabled: nextEnabled,
          autoThrottleEnabled: nextEnabled,
        }),
      })
      setAutoScaleData(updated)
      setSimulatedGovernor(null)
      setActionSuccess(
        nextEnabled
          ? __t('wlaczono-auto-scale-concurrency-dynamiczne-g8n9lq', { 0: updated.governor.metrics.memoryAvailableMb, 1: updated.governor.config.maxParallelTokenBudget.toLocaleString('pl-PL') })
          : __t('wylaczono-auto-scale-concurrency-uzywany-duh72p', { 0: updated.governor.config.maxConcurrencyCeiling }),
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-stanu-5ar7ds'))
    } finally {
      setAutoScaleBusy(false)
    }
  }

  const handleSaveAutoScaleSettings = async (e: FormEvent) => {
    e.preventDefault()
    setAutoScaleBusy(true)
    setActionError(null)
    try {
      const updated = await apiRequest<DojoAutoScaleResponse>('/api/dojo/auto-scale', {
        method: 'PATCH',
        body: JSON.stringify({
          maxConcurrencyCeiling: draftMaxConcurrencyCeiling,
          minAvailableMemoryMb: draftMinAvailableMemoryMb,
          maxParallelTokenBudget: draftMaxParallelTokenBudget,
          memoryThresholdPct: draftMemoryThresholdPct,
        }),
      })
      setAutoScaleData(updated)
      setSimulatedGovernor(null)
      setActionSuccess(
        __t('zapisano-ustawienia-auto-scale-concurrency-ga8tkh', { 0: updated.governor.config.maxConcurrencyCeiling, 1: updated.governor.config.minAvailableMemoryMb, 2: updated.governor.config.maxParallelTokenBudget.toLocaleString('pl-PL') }),
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-progow-tjw77d'))
    } finally {
      setAutoScaleBusy(false)
    }
  }

  const handleSimulateAutoScaleLoad = async (scenario: 'oom_ram' | 'token_budget' | 'reset') => {
    if (scenario === 'reset') {
      setSimulatedGovernor(null)
      return
    }
    setAutoScaleBusy(true)
    setActionError(null)
    try {
      const payload =
        scenario === 'oom_ram'
          ? {
              memoryAvailableMb: Math.max(64, Math.round((draftMinAvailableMemoryMb || 256) * 0.5)),
              memoryUtilizationPct: 94,
              cpuLoadPct: 86,
            }
          : {
              activeTokenBudgetCommitted: Math.round((draftMaxParallelTokenBudget || 96_000) * 1.15),
              memoryUtilizationPct: 76,
              cpuLoadPct: 68,
            }
      const res = await apiRequest<DojoAutoScaleResponse>('/api/dojo/auto-scale/simulate', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setSimulatedGovernor(res.governor)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('blad-symulacji-obciazenia-auto-scale-ccats7'))
    } finally {
      setAutoScaleBusy(false)
    }
  }

  useEffect(() => {
    void loadRunsAndCatalog()
  }, [loadRunsAndCatalog, refreshSignal])

  // Load versions when chosenSkill changes
  useEffect(() => {
    setSkillVersions([])
    if (!chosenSkill) return
    const controller = new AbortController()
    apiRequest<{ versions: SkillVersionRecord[] }>(`/api/skills/${encodeURIComponent(chosenSkill)}`, { signal: controller.signal })
      .then(res => { if (!controller.signal.aborted) setSkillVersions(res.versions) })
      .catch(() => undefined)
    return () => controller.abort()
  }, [chosenSkill])

  const loadRunDetail = useCallback(async (id: string, isBackgroundPoll = false) => {
    if (!isBackgroundPoll) {
      setDetailLoading(true)
      setDetailError(null)
      setSelectedDetail((prev) => (prev && prev.run.id === id ? prev : null))
    }
    try {
      const detail = await apiRequest<{
        run: AgentRunRecord
        traces: TraceEvent[]
        approvals: ApprovalRequestRecord[]
        snapshots?: WorkspaceSnapshotSummary[]
        reflections?: ReflectionReport[]
        evalRuns?: EvalRunRecord[]
        artifacts?: ArtifactRecord[]
      }>(`/api/runs/${encodeURIComponent(id)}`)
      setSelectedDetail(detail)
      setDetailError(null)
    } catch (err) {
      if (!isBackgroundPoll) {
        setDetailError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-szczegolow-ko16ry'))
      }
    } finally {
      if (!isBackgroundPoll) {
        setDetailLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    if (!selectedRunId) {
      setSelectedDetail(null)
      setDetailError(null)
      return
    }
    void loadRunDetail(selectedRunId, false)
  }, [selectedRunId, refreshSignal, loadRunDetail])

  // Poll active run every 1.5s while non-terminal so fallback works even if SSE disconnects
  useEffect(() => {
    const st = selectedDetail?.run.status
    if (!selectedRunId || !st || ['succeeded', 'failed', 'cancelled', 'timed_out'].includes(st)) {
      return
    }
    const timer = setInterval(() => {
      void loadRunDetail(selectedRunId, true)
      void apiRequest<{ runs: AgentRunRecord[] }>('/api/runs')
        .then((r) => setRuns(r.runs))
        .catch(() => undefined)
    }, 1500)
    return () => clearInterval(timer)
  }, [selectedRunId, selectedDetail?.run.status, loadRunDetail])

  // Smart auto-scroll when stickToBottom is true
  useEffect(() => {
    if (stickToBottom && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight
    }
  }, [selectedDetail?.run.steps.length, stickToBottom])

  function handleLogScroll() {
    const el = logContainerRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    setStickToBottom(distanceFromBottom < 36)
  }

  const filteredRuns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return runs.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (!q) return true
      return (
        r.title.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.prompt.toLowerCase().includes(q) ||
        (r.skillSlug ?? '').toLowerCase().includes(q)
      )
    })
  }, [runs, searchQuery, statusFilter])

  const filteredSteps = useMemo(() => {
    const steps = selectedDetail?.run.steps ?? []
    const q = stepSearch.trim().toLowerCase()
    if (!q) return steps
    return steps.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.tool ?? '').toLowerCase().includes(q) ||
        (s.outputExcerpt ?? '').toLowerCase().includes(q) ||
        (s.argsSummary ?? '').toLowerCase().includes(q),
    )
  }, [selectedDetail?.run.steps, stepSearch])

  const schemaOverhead = useMemo(() => {
    const selectedToolsCount = toolGroups
      .filter((g) => selectedGroups.includes(g.group))
      .reduce((acc, g) => acc + g.tools.length, 0)
    const estimatedTokensPerTurn = selectedToolsCount * 65
    return {
      selectedToolsCount,
      estimatedTokensPerTurn,
      isHigh: estimatedTokensPerTurn > 4500,
    }
  }, [toolGroups, selectedGroups])

  function applyGroupPreset(targetGroups: string[]) {
    const available = new Set(toolGroups.map((g) => g.group))
    const filtered = available.size > 0 ? targetGroups.filter((g) => available.has(g)) : targetGroups
    setSelectedGroups(filtered.length > 0 ? filtered : targetGroups)
  }

  async function handleOptimizeDraftPrompt() {
    setActionError(null)
    setActionSuccess(null)
    if (!prompt.trim()) {
      setActionError(__t('wprowadz-najpierw-tresc-polecenia-zadania-seb457'))
      return
    }
    setOptimizingPrompt(true)
    const prevSnapshot = {
      previousPrompt: prompt,
      previousGroups: selectedGroups,
      previousMaxSteps: maxSteps,
    }
    try {
      const res = await apiRequest<OptimizePromptResult>('/api/traces/prompt-optimizer/optimize', {
        method: 'POST',
        body: {
          prompt: prompt.trim(),
          skillSlug: chosenSkill || null,
          autoSelectSkill: autoSelectSkill && !chosenSkill,
          skillVersion: !chosenSkill || chosenVersion === 'latest' ? null : chosenVersion,
          allowedToolGroups: selectedGroups.length > 0 ? selectedGroups : undefined,
          maxSteps,
          includeMemoryHints: true,
        },
      })
      setPrompt(res.optimization.optimizedPrompt)
      if (res.optimization.recommendedToolGroups.length > 0) {
        setSelectedGroups(res.optimization.recommendedToolGroups)
      }
      setMaxSteps(Math.min(20, Math.max(1, res.optimization.recommendedMaxSteps)))
      // Keep automatic selection live so submission checks the current approval.
      setInlineOptimization({
        result: res,
        ...prevSnapshot,
      })
      setActionSuccess(
        __t('zoptymalizowano-prompt-ze-sladow-szacowana-h1n3ck', { 0: res.optimization.tokenSavingsPct, 1: res.optimization.originalMaxSteps, 2: res.optimization.recommendedMaxSteps }),
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-zoptymalizowac-promptu-68nbmi'))
    } finally {
      setOptimizingPrompt(false)
    }
  }

  function handleRevertInlineOptimization() {
    if (!inlineOptimization) return
    setPrompt(inlineOptimization.previousPrompt)
    setSelectedGroups(inlineOptimization.previousGroups)
    setMaxSteps(inlineOptimization.previousMaxSteps)
    setInlineOptimization(null)
  }

  const handleAnalyzeSkillSuggestions = useCallback(
    async (overrideDescription?: string) => {
      const taskText = (overrideDescription ?? `${title} — ${prompt}`).trim()
      if (!taskText) return
      setSkillSuggestionLoading(true)
      try {
        const utilizedFromSelectedRun = Array.from(
          new Set(
            (selectedDetail?.run.steps ?? [])
              .map((s) => s.tool)
              .filter((t): t is string => Boolean(t && t.trim())),
          ),
        )
        const report = await apiRequest<DojoSkillSuggestionEngineReport>('/api/dojo/skill-suggestions', {
          method: 'POST',
          body: {
            taskDescription: taskText,
            agentId: 'dojo-runner',
            currentRunId: selectedRunId,
            currentSkillSlug: chosenSkill || null,
            currentAllowedToolGroups: selectedGroups,
            alreadyUtilizedTools: utilizedFromSelectedRun,
            limit: 6,
          },
        })
        if (!hasSuggestionData(report)) throw new Error(__t('nie-udalo-sie-przeanalizowac-opisu-ucrbjv'))
        setSuggestionError(null)
        setSkillSuggestionReport(report)
        setShowSkillSuggestionPanel(true)
      } catch (err) {
        setSuggestionError(
          err instanceof Error
            ? err.message
            : __t('nie-udalo-sie-przeanalizowac-opisu-ucrbjv'),
        )
      } finally {
        setSkillSuggestionLoading(false)
      }
    },
    [title, prompt, selectedDetail?.run.steps, selectedRunId, chosenSkill, selectedGroups],
  )

  async function handleApplySkillSuggestion(options?: {
    skillSlug?: string | null
    toolNames?: string[]
    injectDirectiveIntoPrompt?: boolean
  }) {
    const taskText = prompt.trim() || title.trim()
    if (!taskText) {
      setActionError(__t('wprowadz-opis-zadania-przed-zastosowaniem-aksluk'))
      return
    }
    setSkillSuggestionApplying(true)
    setActionError(null)
    try {
      const res = await apiRequest<{ receipt: DojoSkillSuggestionApplyReceipt }>(
        '/api/dojo/skill-suggestions/apply',
        {
          method: 'POST',
          body: {
            taskDescription: taskText,
            targetAgentId: 'dojo-runner',
            skillSlug: options?.skillSlug,
            toolNames: options?.toolNames,
            currentAllowedToolGroups: selectedGroups,
            injectDirectiveIntoPrompt: options?.injectDirectiveIntoPrompt ?? true,
          },
        },
      )
      // Validate before changing any part of the current draft.
      const receipt = res?.receipt
      if (!receipt || !isStringList(receipt.adoptedMcpTools) || !isStringList(receipt.mergedAllowedToolGroups)
        || typeof receipt.receiptSha256 !== 'string' || typeof receipt.augmentedPrompt !== 'string'
        || !Number.isFinite(receipt.estimatedSuccessRateLiftPct)
        || (receipt.adoptedSkillSlug !== null && typeof receipt.adoptedSkillSlug !== 'string')) {
        throw new Error(__t('nie-udalo-sie-zastosowac-sugestii-w7x0x8'))
      }
      setLastSkillSuggestionReceipt(receipt)
      if (res.receipt.adoptedSkillSlug) {
        setChosenSkill(res.receipt.adoptedSkillSlug)
        setChosenVersion('latest')
      }
      if (res.receipt.mergedAllowedToolGroups.length > 0) {
        setSelectedGroups(res.receipt.mergedAllowedToolGroups)
      }
      if (res.receipt.augmentedPrompt) {
        setPrompt(res.receipt.augmentedPrompt)
      }
      setShowNewForm(true)
      await loadRunsAndCatalog()
      await handleAnalyzeSkillSuggestions(res.receipt.augmentedPrompt)
      setActionSuccess(
        __t('zaadoptowano-sugestie-universal-registry-0-i0wybg', { 0: res.receipt.adoptedSkillSlug ?? __t('ai-mcp-tools'), 1: res.receipt.adoptedMcpTools.join(', '), 2: res.receipt.estimatedSuccessRateLiftPct, 3: res.receipt.receiptSha256.slice(0, 12) }),
      )
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : __t('nie-udalo-sie-zastosowac-sugestii-w7x0x8'),
      )
    } finally {
      setSkillSuggestionApplying(false)
    }
  }

  useEffect(() => {
    if (!skillSuggestionReport && prompt.trim()) {
      void handleAnalyzeSkillSuggestions()
    }
  }, [skillSuggestionReport, prompt, handleAnalyzeSkillSuggestions])

  async function handleStartRun(e: FormEvent) {
    e.preventDefault()
    setActionError(null)
    setActionSuccess(null)
    if (!prompt.trim()) {
      setActionError(__t('wprowadz-tresc-zadania-dla-agenta-oorkc7'))
      return
    }
    setLaunching(true)
    try {
      const res = await apiRequest<{ created: boolean; run: AgentRunRecord }>('/api/runs', {
        method: 'POST',
        body: {
          idempotencyKey: draftIdemKey,
          accountingAgentId: accountingAgentId || undefined,
          title: title.trim() || prompt.trim().slice(0, 80),
          prompt: prompt.trim(),
          skillSlug: chosenSkill || null,
          autoSelectSkill: autoSelectSkill && !chosenSkill,
          skillVersion: !chosenSkill || chosenVersion === 'latest' ? null : chosenVersion,
          personaSlug: chosenPersonaSlug || undefined,
          allowedToolGroups: selectedGroups,
          providerId: selectedProviderId || undefined,
          model: selectedModel.trim() || undefined,
          maxSteps,
          maxTokenBudget,
          replayForkId: activeSourceForkId ?? undefined,
        },
      })
      setDraftIdemKey(`idem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)
      setActiveSourceForkId(null)
      setDraftBannerLabel(null)
      setShowNewForm(false)
      setSelectedRunId(res.run.id)
      setStickToBottom(true)
      await loadRunsAndCatalog()
      await loadRunDetail(res.run.id)
      setActionSuccess(res.created ? __t('uruchomiono-proces-0-lgeaml', { 0: res.run.id }) : __t('zwrocono-istniejacy-proces-0-ochrona-8ue2yp', { 0: res.run.id }))
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-procesu-ryfqeh'))
    } finally {
      setLaunching(false)
    }
  }

  async function handleCancelRun(runId: string) {
    setActionError(null)
    try {
      const res = await apiRequest<{ run: AgentRunRecord }>(`/api/runs/${encodeURIComponent(runId)}/cancel`, {
        method: 'POST',
      })
      setSelectedDetail((prev) => (prev && prev.run.id === runId ? { ...prev, run: res.run } : prev))
      await loadRunsAndCatalog()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-wyslac-zadania-0xc86l'))
    }
  }

  async function handleInlineApproval(approvalId: string, decision: 'approved' | 'rejected') {
    setActionError(null)
    try {
      await apiRequest(`/api/approvals/${encodeURIComponent(approvalId)}/decide`, {
        method: 'POST',
        body: { decision },
      })
      if (selectedRunId) await loadRunDetail(selectedRunId)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('blad-zatwierdzania-operacji-na5s72'))
    }
  }

  async function handleGenerateReflection(sessionId: string) {
    setGeneratingReflection(true)
    setActionError(null)
    try {
      const res = await apiRequest<{ report: { id: string } }>('/api/reflections/generate', {
        method: 'POST',
        body: { sessionId },
      })
      onNavigate('reflections', res.report.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-wygenerowac-refleksji-twsb0s'))
    } finally {
      setGeneratingReflection(false)
    }
  }

  async function handleInvokeTool(e: FormEvent) {
    e.preventDefault()
    setActionError(null)
    let parsedArgs: Record<string, unknown> = {}
    try {
      const raw = JSON.parse(benchArgsRaw || '{}') as unknown
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        setActionError(__t('argumenty-narzedzia-musza-byc-obiektem-6tll4n'))
        return
      }
      parsedArgs = raw as Record<string, unknown>
    } catch {
      setActionError(__t('niepoprawny-format-json-w-polu-i4hcqq'))
      return
    }

    setBenchRunning(true)
    try {
      const res = await apiRequest<{
        tool: string
        sessionId: string
        isError: boolean
        durationMs: number
        output: string
      }>('/api/tools/invoke', {
        method: 'POST',
        body: {
          tool: benchTool,
          args: parsedArgs,
          bypassApprovalGate: benchBypassGate,
        },
      })
      setBenchOutput(res)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('blad-wywolania-narzedzia-mcp-cak7r1'))
    } finally {
      setBenchRunning(false)
    }
  }

  function toggleGroup(group: string) {
    setSelectedGroups((prev) => (prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group]))
  }

  const activeBenchMeta = useMemo(
    () => catalogTools.find((t) => t.name === benchTool) ?? null,
    [catalogTools, benchTool],
  )

  const activeSelectedProvider = useMemo(() => {
    const targetId = selectedProviderId || defaultProviderId
    return inferenceProviders.find((p) => p.id === targetId) ?? inferenceProviders[0] ?? null
  }, [inferenceProviders, selectedProviderId, defaultProviderId])

  return (
    <div className="space-y-5">
      {/* Segmented interactive mode bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap p-1 rounded-lg bg-raised/70 border border-line">
          <button
            type="button"
            onClick={() => setMode('runner')}
            className={`px-3.5 py-1.5 text-xs font-medium max-w-full rounded-md transition-colors whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              mode === 'runner'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            {__t('scenariusze-agentowe-poligon-ai-80gbp2')}</button>
          <button
            type="button"
            onClick={() => setMode('personas')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium max-w-full rounded-md transition-colors whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              mode === 'personas'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {__t('r130.personaTabPrefix')}{personaReport?.archetypes.length ?? 4})
          </button>
          <button
            type="button"
            onClick={() => setMode('multimodal-drift')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium max-w-full rounded-md transition-colors whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              mode === 'multimodal-drift'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {__t('multi-modal-intake-drift-detector-sbkp9b')}{' '}</button>
          <button
            type="button"
            onClick={() => {
              setMode('comparison')
              if (!comparisonReport) {
                void handleLoadComparison(compareRunAId, compareRunBId)
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium max-w-full rounded-md transition-colors whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              mode === 'comparison'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {__t('porownanie-przebiegow-a-b-ywh6t7')}{' '}</button>
          <button
            type="button"
            onClick={() => setMode('guardian')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium max-w-full rounded-md transition-colors whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              mode === 'guardian'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            {__t('r130.healthGuardianPrefix')}{guardianData?.activeStuckCount ?? 0} {__t('zawieszonych-3grdlo')}{' '}</button>
          <button
            type="button"
            onClick={() => setMode('templates')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium max-w-full rounded-md transition-colors whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              mode === 'templates'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            {__t('biblioteka-szablonow-json-3hgfbe')}{dojoTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setProfilerRunId(null)
              setMode('profiler')
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium max-w-full rounded-md transition-colors whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              mode === 'profiler'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            {__t('agent-profiler-lqzvvr')}{' '}</button>
          <button
            type="button"
            onClick={() => setMode('toolbench')}
            className={`px-3.5 py-1.5 text-xs font-medium max-w-full rounded-md transition-colors whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              mode === 'toolbench'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            {__t('bezposredni-tester-narzedzi-mcp-e01yzi')}{catalogTools.length})
          </button>
        </div>

        {mode === 'runner' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowExportSessionReportModal(true)}
              className="inline-flex max-w-full items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-accent/15 border border-accent/60 text-ink hover:bg-accent/25 transition-colors whitespace-normal text-left shrink-0 cursor-pointer sm:whitespace-nowrap"
              title={__t('kompiluj-logi-wykonania-dojo-graf-70twxu')}
            >
              <Download className="w-3.5 h-3.5" />
              {__t('eksportuj-raport-sesji-pdf-markdown-0zvqxf')}{' '}</button>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(autoScaleData?.governor.config.autoScaleConcurrencyEnabled ?? true)}
              disabled={autoScaleBusy}
              onClick={() =>
                void handleToggleAutoScaleConcurrency(
                  !(autoScaleData?.governor.config.autoScaleConcurrencyEnabled ?? true),
                )
              }
              className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                (autoScaleData?.governor.config.autoScaleConcurrencyEnabled ?? true)
                  ? 'bg-ok-soft/80 border-ok/70 text-ok'
                  : 'bg-raised border-line text-ink'
              }`}
              title={__t('przelacz-dynamiczne-skalowanie-wspolbieznosci-in-6105zc')}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  (autoScaleData?.governor.config.autoScaleConcurrencyEnabled ?? true)
                    ? 'bg-ok'
                    : 'bg-raised'
                }`}
              />
              <span>{__t('auto-scale-concurrency-fadzj2')}</span>
              <span className="font-mono tabular-nums font-semibold">
                {(autoScaleData?.governor.config.autoScaleConcurrencyEnabled ?? true)
                  ? `ON (×${(simulatedGovernor ?? autoScaleData?.governor)?.effectiveConcurrencyLimit ?? 4})`
                  : `OFF (×${autoScaleData?.governor.config.maxConcurrencyCeiling ?? 4})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowAutoScaleSettings((v) => !v)}
              className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showAutoScaleSettings
                  ? 'bg-raised text-ink border-line-strong'
                  : 'bg-surface border-line text-ink hover:bg-raised'
              }`}
            >
              {showAutoScaleSettings ? __t('ukryj-ustawienia-dojo-jyo5ti') : __t('ustawienia-dojo-oom-limity-u75e1n')}
            </button>

            <button
              type="button"
              onClick={() => setShowNewForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {showNewForm ? __t('zamknij-formularz-uruchomienia-umc6uk') : __t('nowy-scenariusz-w-poligonie-h0o7lu')}
            </button>
          </div>
        )}
      </div>

      {actionError && (
        <div role="alert" className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink flex items-center justify-between gap-4">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-4">
          <span>{actionSuccess}</span>
          <button type="button" onClick={() => setActionSuccess(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {mode === 'comparison' ? (
        (() => {
          const rep = comparisonReport
          if (!rep) {
            return (
              <div className="bg-surface border border-line rounded-lg p-6 text-xs text-muted-ink">
                {__t('ladowanie-danych-porownawczych-przebiegow-dojo-chi4zv')}</div>
            )
          }
          const { runA, runB, deltas, availableRuns } = rep
          const maxTokensPair = Math.max(1, runA.tokensUsed, runB.tokensUsed)
          const maxLatencyPair = Math.max(1, runA.totalLatencyMs, runB.totalLatencyMs)
          const maxMemPair = Math.max(1, runA.peakMemoryMb, runB.peakMemoryMb)
          const speedVar = deltas.executionSpeedVariance
          const memGraph = deltas.memoryGraphMutations
          const regAnalysis = deltas.regressionAnalysis

          return (
            <div className="space-y-5">
              {/* Header & Side-by-Side Card-Based Run Selectors */}
              <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <History className="w-4 h-4 text-accent" />
                      <h2 className="text-base font-semibold text-ink">
                        {__t('porownanie-przebiegow-dojo-card-based-67f65z')}</h2>
                    </div>
                    <p className="text-xs text-ink max-w-3xl">
                      {__t('wybierz-dwa-historyczne-przebiegi-agenta-dhju31')}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDiffHighlightOverlay((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                        showDiffHighlightOverlay
                          ? 'bg-raised text-ink border-line-strong'
                          : 'bg-surface border-line text-ink hover:bg-raised'
                      }`}
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      {showDiffHighlightOverlay ? __t('ukryj-nakladke-diff-highlight-v9ze42') : __t('nakladka-diff-highlight-kod-i-hl1c8k')}
                    </button>
                    <button
                      type="button"
                      disabled={comparisonBusy}
                      onClick={() => void handleLoadComparison(runB.id, runA.id)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                    >
                      {__t('zamien-przebiegi-a-b-3cijc6')}</button>
                    <button
                      type="button"
                      disabled={comparisonBusy}
                      onClick={() => void handleLoadComparison(compareRunAId || runA.id, compareRunBId || runB.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${comparisonBusy ? 'animate-spin' : ''}`} />
                      {__t('odswiez-porownanie-8kyg0g')}{' '}</button>
                  </div>
                </div>

                {/* Card-Based Side-by-Side Layout: Run A Card vs Run B Card */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-line">
                  {/* Run A Card */}
                  <div className="p-4 rounded-lg bg-raised border border-line space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="dojo-compare-run-a"
                        className="text-xs font-semibold text-ink"
                      >
                        {__t('karta-przebiegu-a-bazowy-referencyjny-496ix4')}</label>
                      <span className="text-xs font-mono tabular-nums text-ink">
                        {__t('efektywnosc-2lrjyz')}{' '}<strong>{runA.efficiencyScore}/100</strong>
                      </span>
                    </div>

                    <select aria-label={__t('wszystkie-h9h1as')}
                      id="dojo-compare-run-a"
                      value={runA.id}
                      onChange={(e) => {
                        const nextA = e.target.value
                        void handleLoadComparison(nextA, compareRunBId || runB.id)
                      }}
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-surface border border-line"
                    >
                      {availableRuns.map((item) => (
                        <option key={`a-${item.id}`} value={item.id}>
                          [{item.id}] {item.title} ({item.tokensUsed.toLocaleString('pl-PL')} tok · {item.totalLatencyMs} ms · {item.peakMemoryMb} MB)
                        </option>
                      ))}
                    </select>

                    {/* Side-by-Side Card Metric Tiles for Run A */}
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="p-2.5 rounded-md bg-surface border border-line">
                        <span className="text-xs text-muted-ink block">{__t('zuzycie-tokenow-a-aeshra')}</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-ink">
                          {runA.tokensUsed.toLocaleString('pl-PL')} tok
                        </span>
                        <span className="block text-micro font-mono tabular-nums text-muted-ink">
                          {runA.tokenUtilizationPct}{__t('budzetu-ezhryf')}{runA.maxTokenBudget.toLocaleString('pl-PL')})
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md bg-surface border border-line">
                        <span className="text-xs text-muted-ink block">{__t('szybkosc-wykonania-a-c15529')}</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-ink">
                          {runA.totalLatencyMs.toLocaleString('pl-PL')} ms
                        </span>
                        <span className="block text-micro font-mono tabular-nums text-muted-ink">
                          {speedVar?.tokensPerSecA ?? 0} tok/s · p95: {runA.p95StepLatencyMs} ms
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md bg-surface border border-line">
                        <span className="text-xs text-muted-ink block">{__t('graf-pamieci-i-ram-a-h12pbf')}</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-ink">
                          {runA.peakMemoryMb} {__t('mb-szczyt-ts6zr7')}{' '}</span>
                        <span className="block text-micro font-mono tabular-nums text-muted-ink">
                          {memGraph?.runAMutations.totalMutationCount ?? 0} {__t('mutacji-grafu-pamieci-pg95pm')}{' '}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-muted-ink">
                      <span>{__t('status-k6dje7')}{' '}{runA.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>{__t('skill-v9fq10')}{' '}{runA.skillSlug || __t('brak-vgti7p')}</span>
                      <span aria-hidden="true">·</span>
                      <span>{__t('model-frds1s')}{' '}{runA.model || __t('domyslny-jpjhgc')}</span>
                      <span aria-hidden="true">·</span>
                      <span>{__t('kroki-483se1')}{' '}{runA.stepsUsed}/{runA.maxSteps} {__t('bledy-kmdu5l')}{' '}{runA.errorStepCount})</span>
                    </div>
                  </div>

                  {/* Run B Card */}
                  <div className="p-4 rounded-lg bg-raised border border-line space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="dojo-compare-run-b"
                        className="text-xs font-semibold text-ink"
                      >
                        {__t('karta-przebiegu-b-porownywany-kandydat-vds7cw')}</label>
                      <span className="text-xs font-mono tabular-nums text-ok">
                        {__t('efektywnosc-2lrjyz')}{' '}<strong>{runB.efficiencyScore}/100</strong> (Δ {deltas.efficiencyScoreB - deltas.efficiencyScoreA >= 0 ? `+${deltas.efficiencyScoreB - deltas.efficiencyScoreA}` : deltas.efficiencyScoreB - deltas.efficiencyScoreA})
                      </span>
                    </div>

                    <select aria-label={__t('karta-przebiegu-b-porownywany-kandydat-vds7cw')}
                      id="dojo-compare-run-b"
                      value={runB.id}
                      onChange={(e) => {
                        const nextB = e.target.value
                        void handleLoadComparison(compareRunAId || runA.id, nextB)
                      }}
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-surface border border-line"
                    >
                      {availableRuns.map((item) => (
                        <option key={`b-${item.id}`} value={item.id}>
                          [{item.id}] {item.title} ({item.tokensUsed.toLocaleString('pl-PL')} tok · {item.totalLatencyMs} ms · {item.peakMemoryMb} MB)
                        </option>
                      ))}
                    </select>

                    {/* Side-by-Side Card Metric Tiles for Run B with Delta Highlights */}
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="p-2.5 rounded-md bg-surface border border-line">
                        <span className="text-xs text-muted-ink block">{__t('zuzycie-tokenow-b-a98kx0')}</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-ink">
                          {runB.tokensUsed.toLocaleString('pl-PL')} tok
                        </span>
                        <span
                          className={`block text-micro font-mono tabular-nums font-semibold ${
                            deltas.tokenDelta <= 0
                              ? 'text-ok'
                              : 'text-warn'
                          }`}
                        >
                          {deltas.tokenDelta > 0 ? `+${deltas.tokenDelta.toLocaleString('pl-PL')}` : deltas.tokenDelta.toLocaleString('pl-PL')} tok ({deltas.tokenDeltaPct > 0 ? `+${deltas.tokenDeltaPct}` : deltas.tokenDeltaPct}%)
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md bg-surface border border-line">
                        <span className="text-xs text-muted-ink block">{__t('szybkosc-wykonania-b-qy4iv3')}</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-ink">
                          {runB.totalLatencyMs.toLocaleString('pl-PL')} ms
                        </span>
                        <span
                          className={`block text-micro font-mono tabular-nums font-semibold ${
                            deltas.latencyDeltaMs <= 0
                              ? 'text-ok'
                              : 'text-warn'
                          }`}
                        >
                          {speedVar?.tokensPerSecB ?? 0} tok/s ({deltas.latencyDeltaPct > 0 ? `+${deltas.latencyDeltaPct}` : deltas.latencyDeltaPct}%)
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md bg-surface border border-line">
                        <span className="text-xs text-muted-ink block">{__t('graf-pamieci-i-ram-b-d4p55p')}</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-ink">
                          {runB.peakMemoryMb} {__t('mb-szczyt-ts6zr7')}{' '}</span>
                        <span
                          className={`block text-micro font-mono tabular-nums font-semibold ${
                            deltas.memoryDeltaMb <= 0
                              ? 'text-ok'
                              : 'text-warn'
                          }`}
                        >
                          {memGraph?.runBMutations.totalMutationCount ?? 0} {__t('mutacji-plqra8')}{deltas.memoryDeltaPct > 0 ? `+${deltas.memoryDeltaPct}` : deltas.memoryDeltaPct}% RAM)
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-muted-ink">
                      <span>{__t('status-k6dje7')}{' '}{runB.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>{__t('skill-v9fq10')}{' '}{runB.skillSlug || __t('brak-vgti7p')}</span>
                      <span aria-hidden="true">·</span>
                      <span>{__t('model-frds1s')}{' '}{runB.model || __t('domyslny-jpjhgc')}</span>
                      <span aria-hidden="true">·</span>
                      <span>{__t('kroki-483se1')}{' '}{runB.stepsUsed}/{runB.maxSteps} {__t('bledy-kmdu5l')}{' '}{runB.errorStepCount})</span>
                    </div>
                  </div>
                </div>

                {/* Performance Regression Detection & Verdict Banner */}
                <div
                  className={`p-4 rounded-lg border space-y-3 ${
                    regAnalysis?.hasPerformanceRegression
                      ? 'bg-warn-soft/70 border-warn'
                      : 'bg-ok-soft/60 border-ok/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-ink">
                          {__t('detektor-regresji-wydajnosci-performance-regress-w4qqtn')}{' '}
                          {regAnalysis?.hasPerformanceRegression
                            ? __t('wykryto-regresje-0-tcymgd', { 0: regAnalysis.regressionSeverity.toUpperCase() })
                            : __t('brak-regresji-poprawa-stabilnosc-wydajnosci-1toxfc')}
                        </span>
                      </div>
                      <p className="text-xs text-ink">
                        {deltas.verdictSummary}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                      <span>
                        {__t('werdykt-by4885')}{' '}<strong className="text-ink">{deltas.winnerLabel}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {__t('wyniku-efektywnosci-l4tsz3')}{' '}
                        <strong
                          className={
                            (regAnalysis?.regressionScoreDelta ?? 0) >= 0
                              ? 'text-ok'
                              : 'text-warn'
                          }
                        >
                          {(regAnalysis?.regressionScoreDelta ?? 0) >= 0
                            ? `+${regAnalysis?.regressionScoreDelta ?? 0}`
                            : regAnalysis?.regressionScoreDelta ?? 0}{' '}
                          {__t('pkt-s37xrc')}{' '}</strong>
                      </span>
                    </div>
                  </div>

                  {regAnalysis && regAnalysis.regressionFlags.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-line/70">
                      {regAnalysis.regressionFlags.map((flag) => (
                        <div
                          key={flag.id}
                          className="p-3 rounded-md bg-surface border border-line space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-ink">
                              {flag.title}
                            </span>
                            <span
                              className={`text-xs font-mono tabular-nums font-semibold shrink-0 ${
                                flag.severity === 'info'
                                  ? 'text-ok'
                                  : flag.severity === 'regression'
                                    ? 'text-danger'
                                    : 'text-warn'
                              }`}
                            >
                              {flag.metricDeltaLabel}
                            </span>
                          </div>
                          <p className="text-xs text-ink">
                            {flag.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* 5-Column Delta KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {deltas.metricComparisons.map((mc) => {
                  const isImprovement = mc.delta < 0
                  const isRegression = mc.delta > 0
                  return (
                    <div
                      key={mc.metric}
                      className="p-3.5 rounded-lg bg-surface border border-line space-y-1.5"
                    >
                      <span className="text-xs text-muted-ink block">
                        {mc.label}
                      </span>
                      <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                        <span className="text-xs text-ink">
                          A: {mc.metric === 'cost' ? `$${mc.valueA.toFixed(4)}` : `${mc.valueA.toLocaleString('pl-PL')} ${mc.unit}`}
                        </span>
                        <span className="text-xs font-semibold text-ink">
                          B: {mc.metric === 'cost' ? `$${mc.valueB.toFixed(4)}` : `${mc.valueB.toLocaleString('pl-PL')} ${mc.unit}`}
                        </span>
                      </div>
                      <p
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          isImprovement
                            ? 'text-ok'
                            : isRegression
                              ? 'text-warn'
                              : 'text-muted-ink'
                        }`}
                      >
                        Δ B vs A: {mc.delta > 0 ? '+' : ''}
                        {mc.metric === 'cost' ? `$${mc.delta.toFixed(4)}` : mc.delta.toLocaleString('pl-PL')} ({mc.deltaPct > 0 ? `+${mc.deltaPct}` : mc.deltaPct}%)
                      </p>
                    </div>
                  )
                })}
              </div>

              {/* Execution Speed Variances & Token Consumption Deltas Card Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left 7 Cols: Visual Side-by-Side Comparison Cards (Token Deltas, Execution Speed, Memory) */}
                <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-ink">
                    {__t('kafelkowe-porownanie-delt-zuzycie-tokenow-5qblv4')}</h3>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* 1. Token Consumption Deltas */}
                    <div className="p-4 rounded-md bg-raised border border-line space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-ink">
                          {__t('1-delta-tokenow-l3lv4b')}</span>
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            deltas.tokenDeltaPct <= 0
                              ? 'text-ok'
                              : 'text-warn'
                          }`}
                        >
                          {deltas.tokenDeltaPct > 0 ? `+${deltas.tokenDeltaPct}` : deltas.tokenDeltaPct}%
                        </span>
                      </div>

                      <div className="space-y-2 text-xs font-mono tabular-nums">
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-ink">A ({runA.tokenUtilizationPct}%)</span>
                            <span className="font-semibold">{runA.tokensUsed.toLocaleString('pl-PL')} tok</span>
                          </div>
                          <div className="h-2 rounded bg-raised overflow-hidden">
                            <div
                              className="h-full bg-raised"
                              style={{ width: `${Math.min(100, Math.round((runA.tokensUsed / maxTokensPair) * 100))}%` }}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-ink">B ({runB.tokenUtilizationPct}%)</span>
                            <span className="font-semibold text-accent">{runB.tokensUsed.toLocaleString('pl-PL')} tok</span>
                          </div>
                          <div className="h-2 rounded bg-raised overflow-hidden">
                            <div
                              className="h-full bg-accent"
                              style={{ width: `${Math.min(100, Math.round((runB.tokensUsed / maxTokensPair) * 100))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 2. Execution Speed Variances */}
                    <div className="p-4 rounded-md bg-raised border border-line space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-ink">
                          {__t('2-wariancja-szybkosci-p2tqoi')}</span>
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            deltas.latencyDeltaPct <= 0
                              ? 'text-ok'
                              : 'text-warn'
                          }`}
                        >
                          {deltas.latencyDeltaPct > 0 ? `+${deltas.latencyDeltaPct}` : deltas.latencyDeltaPct}%
                        </span>
                      </div>

                      <div className="space-y-2 text-xs font-mono tabular-nums">
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-ink">A ({speedVar?.tokensPerSecA ?? 0} tok/s)</span>
                            <span className="font-semibold">{runA.totalLatencyMs.toLocaleString('pl-PL')} ms</span>
                          </div>
                          <div className="h-2 rounded bg-raised overflow-hidden">
                            <div
                              className="h-full bg-raised"
                              style={{ width: `${Math.min(100, Math.round((runA.totalLatencyMs / maxLatencyPair) * 100))}%` }}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-ink">B ({speedVar?.tokensPerSecB ?? 0} tok/s)</span>
                            <span className="font-semibold text-ok">{runB.totalLatencyMs.toLocaleString('pl-PL')} ms</span>
                          </div>
                          <div className="h-2 rounded bg-raised overflow-hidden">
                            <div
                              className="h-full bg-ok"
                              style={{ width: `${Math.min(100, Math.round((runB.totalLatencyMs / maxLatencyPair) * 100))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3. Memory Footprint Comparison */}
                    <div className="p-4 rounded-md bg-raised border border-line space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-ink">
                          {__t('3-szczyt-pamieci-ram-2x0mjt')}</span>
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            deltas.memoryDeltaPct <= 0
                              ? 'text-ok'
                              : 'text-warn'
                          }`}
                        >
                          {deltas.memoryDeltaPct > 0 ? `+${deltas.memoryDeltaPct}` : deltas.memoryDeltaPct}%
                        </span>
                      </div>

                      <div className="space-y-2 text-xs font-mono tabular-nums">
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-ink">{__t('a-sr-8r09it')}{' '}{runA.avgMemoryMb} MB)</span>
                            <span className="font-semibold">{runA.peakMemoryMb} MB</span>
                          </div>
                          <div className="h-2 rounded bg-raised overflow-hidden">
                            <div
                              className="h-full bg-raised"
                              style={{ width: `${Math.min(100, Math.round((runA.peakMemoryMb / maxMemPair) * 100))}%` }}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-ink">{__t('b-sr-jza5di')}{' '}{runB.avgMemoryMb} MB)</span>
                            <span className="font-semibold text-accent">{runB.peakMemoryMb} MB</span>
                          </div>
                          <div className="h-2 rounded bg-raised overflow-hidden">
                            <div
                              className="h-full bg-accent"
                              style={{ width: `${Math.min(100, Math.round((runB.peakMemoryMb / maxMemPair) * 100))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right 5 Cols: Detailed Execution Speed Variance Breakdown Card */}
                {speedVar && (
                  <div className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-ink">
                        {__t('profil-wariancji-szybkosci-wykonania-execution-p86tnw')}</h3>
                      <span
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          speedVar.speedRegressionDetected
                            ? 'text-warn'
                            : 'text-ok'
                        }`}
                      >
                        {speedVar.speedRegressionDetected ? __t('wariancja-spowolnienie-qq48dm') : __t('szybkosc-optymalna-7n9pda')}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                      <div className="p-3 rounded-md bg-raised border border-line">
                        <span className="text-xs font-sans text-muted-ink block">{__t('przepustowosc-throughput-tok-s-x5tj30')}</span>
                        <span className="font-semibold text-ink">
                          A: {speedVar.tokensPerSecA} → B: {speedVar.tokensPerSecB} tok/s
                        </span>
                        <span
                          className={`block text-xs ${
                            speedVar.throughputDeltaPct >= 0
                              ? 'text-ok'
                              : 'text-warn'
                          }`}
                        >
                          Δ {speedVar.throughputDeltaPct >= 0 ? `+${speedVar.throughputDeltaPct}` : speedVar.throughputDeltaPct}% tok/s
                        </span>
                      </div>

                      <div className="p-3 rounded-md bg-raised border border-line">
                        <span className="text-xs font-sans text-muted-ink block">{__t('srednia-szybkosc-kroku-avg-step-0g1fzt')}</span>
                        <span className="font-semibold text-ink">
                          A: {speedVar.avgStepSpeedMsA} ms → B: {speedVar.avgStepSpeedMsB} ms
                        </span>
                        <span className="block text-xs text-muted-ink">
                          p95: {speedVar.p95StepSpeedMsA} ms vs {speedVar.p95StepSpeedMsB} ms
                        </span>
                      </div>

                      <div className="p-3 rounded-md bg-raised border border-line">
                        <span className="text-xs font-sans text-muted-ink block">{__t('odchylenie-std-krokow-jitter-77rj23')}</span>
                        <span className="font-semibold text-ink">
                          A: ±{speedVar.stepSpeedStdDevMsA} ms · B: ±{speedVar.stepSpeedStdDevMsB} ms
                        </span>
                      </div>

                      <div className="p-3 rounded-md bg-raised border border-line">
                        <span className="text-xs font-sans text-muted-ink block">{__t('calkowita-roznica-czasu-latency-9e2sgd')}</span>
                        <span
                          className={`font-semibold ${
                            speedVar.latencyDeltaMs <= 0
                              ? 'text-ok'
                              : 'text-warn'
                          }`}
                        >
                          {speedVar.latencyDeltaMs > 0 ? `+${speedVar.latencyDeltaMs}` : speedVar.latencyDeltaMs} ms ({speedVar.latencyDeltaPct > 0 ? `+${speedVar.latencyDeltaPct}` : speedVar.latencyDeltaPct}%)
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-ink">
                      {speedVar.varianceSummary}
                    </p>
                  </div>
                )}
              </div>

              {/* Memory Graph Mutations Side-by-Side Comparison Card Section */}
              {memGraph && (
                <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-semibold text-ink">
                        {__t('mutacje-grafu-pamieci-i-skarbca-s96ngt')}</h3>
                      <p className="text-xs text-ink">
                        {__t('porownanie-zapisanych-kluczy-pamieci-mcp-eupvfd')}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                      <span>
                        {__t('spojnosc-mutacji-oyxck1')}{' '}<strong className="text-ink">{memGraph.mutationConsistencyPct}%</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {__t('klucze-pamieci-t08823')}{' '}{memGraph.netMemoryKeysDelta >= 0 ? `+${memGraph.netMemoryKeysDelta}` : memGraph.netMemoryKeysDelta}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {__t('krawedzie-grafu-42hm2s')}{' '}{memGraph.netGraphEdgesDelta >= 0 ? `+${memGraph.netGraphEdgesDelta}` : memGraph.netGraphEdgesDelta}
                      </span>
                    </div>
                  </div>

                  {/* Side-by-side Memory Graph Snapshot Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-md bg-raised border border-line space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-ink">
                          {__t('graf-pamieci-przebiegu-a-tg6z5l')}{memGraph.runAMutations.totalMutationCount} {__t('mutacji-rhober')}{' '}</span>
                        <span className="font-mono tabular-nums text-muted-ink">
                          {__t('krawedzie-8qjdun')}{' '}{memGraph.runAMutations.graphEdgesLinked} · Payload: {memGraph.runAMutations.payloadBytesMutated} B
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-xs font-mono">
                        {memGraph.runAMutations.memoryKeysMutated.map((k) => (
                          <span key={`a-mem-${k}`} className="px-2 py-0.5 rounded bg-surface border border-line text-ink">
                            mem:{k}
                          </span>
                        ))}
                        {memGraph.runAMutations.graphNodesMutated.map((n) => (
                          <span key={`a-gn-${n}`} className="px-2 py-0.5 rounded bg-surface border border-accent-soft text-accent">
                            {n}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-md bg-raised border border-line space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-ink">
                          {__t('graf-pamieci-przebiegu-b-gk80y0')}{memGraph.runBMutations.totalMutationCount} {__t('mutacji-rhober')}{' '}</span>
                        <span className="font-mono tabular-nums text-muted-ink">
                          {__t('krawedzie-8qjdun')}{' '}{memGraph.runBMutations.graphEdgesLinked} · Payload: {memGraph.runBMutations.payloadBytesMutated} B
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-xs font-mono">
                        {memGraph.runBMutations.memoryKeysMutated.map((k) => (
                          <span key={`b-mem-${k}`} className="px-2 py-0.5 rounded bg-surface border border-line text-ink">
                            mem:{k}
                          </span>
                        ))}
                        {memGraph.runBMutations.graphNodesMutated.map((n) => (
                          <span key={`b-gn-${n}`} className="px-2 py-0.5 rounded bg-surface border border-accent-soft text-accent">
                            {n}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Memory Graph Mutation Diff Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {memGraph.mutationDiffs.map((diff) => (
                      <div
                        key={diff.entityKey}
                        className="p-3 rounded-md bg-raised border border-line space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono font-semibold text-ink truncate">
                            {diff.entityKey}
                          </span>
                          <span
                            className={`text-micro font-mono tabular-nums font-semibold shrink-0 ${
                              diff.status === 'added_in_b'
                                ? 'text-ok'
                                : diff.status === 'missing_in_b'
                                  ? 'text-warn'
                                  : 'text-accent'
                            }`}
                          >
                            {diff.status === 'added_in_b'
                              ? __t('nowa-mutacja-w-b-7xwwgh')
                              : diff.status === 'missing_in_b'
                                ? __t('pominieta-w-b-f4rsxp')
                                : __t('zachowana-a-b-1n24gj')}
                          </span>
                        </div>
                        <p className="text-xs text-ink">
                          {diff.summary}
                        </p>
                        <div className="flex items-center justify-between text-micro font-mono tabular-nums text-muted-ink">
                          <span>
                            A: {diff.operationA} → B: {diff.operationB}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setShowDiffHighlightOverlay(true)
                              setSelectedDiffArtifactId('diff_art_json_memory')
                            }}
                            className="text-accent hover:underline cursor-pointer"
                          >
                            {__t('pokaz-diff-json-c2324f')}</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Diff Highlight Overlay: Visual Code & JSON Memory Overlay (Why One Run Succeeded and the Other Failed) */}
              {showDiffHighlightOverlay && deltas.diffHighlightOverlay && (() => {
                const diffOverlay = deltas.diffHighlightOverlay
                const filteredArtifacts = diffOverlay.diffArtifacts.filter(
                  (a) => diffOverlayCategoryFilter === 'all' || a.category === diffOverlayCategoryFilter,
                )
                const activeArtifact =
                  filteredArtifacts.find((a) => a.id === selectedDiffArtifactId) ??
                  filteredArtifacts[0] ??
                  diffOverlay.diffArtifacts[0] ??
                  null
                const visibleLines = (activeArtifact?.lines ?? []).filter(
                  (l) => !diffOnlyChangedLines || l.kind !== 'unchanged',
                )

                return (
                  <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <FileCode2 className="w-4 h-4 text-accent" />
                          <h3 className="text-sm font-semibold text-ink">
                            {__t('nakladka-diff-highlight-kod-i-9wpdd0')}</h3>
                        </div>
                        <p className="text-xs text-ink max-w-4xl">
                          {__t('wizualna-nakladka-zmian-w-kodzie-csc6bb')}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                        <span className="text-ok font-semibold">
                          +{diffOverlay.addedLinesCount} {__t('linii-w-b-gx9fg5')}{' '}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-danger font-semibold">
                          −{diffOverlay.removedLinesCount} {__t('linii-z-a-35xplf')}{' '}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-muted-ink">
                          {diffOverlay.totalHunksCount} {__t('blokow-diff-pwf03n')}{' '}{diffOverlay.modifiedKeysCount} {__t('kluczy-pahsk3')}{' '}</span>
                      </div>
                    </div>

                    {/* Root Cause Verdict Banner */}
                    <div className="p-3.5 rounded-md bg-raised border border-line space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-ink">
                          {__t('werdykt-przyczyny-zrodlowej-failure-vs-4e11xf')}</span>
                        <span className="font-mono text-xs text-accent">
                          {__t('kategoria-nongp2')}{' '}{diffOverlay.rootCauseCategory}
                        </span>
                      </div>
                      <p className="text-xs text-ink leading-relaxed">
                        {diffOverlay.failureVsSuccessVerdict}
                      </p>
                    </div>

                    {/* Controls: Category Filter, Artifact Selector Cards, View Mode (Overlay vs Split), Only Changed Toggle */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { id: 'all', label: __t('wszystkie-warstwy-4-1r5376') },
                            { id: 'json_memory', label: __t('pamiec-json-vault-iaqtw4') },
                            { id: 'tool_arguments', label: __t('argumenty-narzedzi-sciezki-f5rztn') },
                            { id: 'code_payload', label: __t('kod-przeplywu-i-asercje-umlxc7') },
                            { id: 'prompt_directive', label: __t('prompt-i-dyrektywy-hzk42k') },
                          ] as const
                        ).map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setDiffOverlayCategoryFilter(cat.id)}
                            className={`px-2.5 py-1 text-xs rounded border cursor-pointer ${
                              diffOverlayCategoryFilter === cat.id
                                ? 'bg-accent text-on-accent border-accent'
                                : 'bg-raised border-line text-ink'
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer">
                          <input aria-label={__t('wszystkie-warstwy-4-1r5376')}
                            type="checkbox"
                            checked={diffOnlyChangedLines}
                            onChange={(e) => setDiffOnlyChangedLines(e.target.checked)}
                            className="rounded border-line"
                          />
                          <span>{__t('tylko-zmienione-linie-paweo2')}</span>
                        </label>

                        <div className="inline-flex rounded-md border border-line overflow-hidden text-xs">
                          <button
                            type="button"
                            onClick={() => setDiffOverlayViewMode('overlay')}
                            className={`px-2.5 py-1 cursor-pointer ${
                              diffOverlayViewMode === 'overlay'
                                ? 'bg-raised text-ink font-medium'
                                : 'bg-surface text-ink'
                            }`}
                          >
                            {__t('widok-nakladki-unified-overlay-fi553b')}</button>
                          <button
                            type="button"
                            onClick={() => setDiffOverlayViewMode('split')}
                            className={`px-2.5 py-1 cursor-pointer ${
                              diffOverlayViewMode === 'split'
                                ? 'bg-raised text-ink font-medium'
                                : 'bg-surface text-ink'
                            }`}
                          >
                            {__t('widok-obok-siebie-split-a-yaoibc')}</button>
                        </div>
                      </div>
                    </div>

                    {/* Artifact Selection Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                      {filteredArtifacts.map((art) => {
                        const isSelected = activeArtifact?.id === art.id
                        const addedCnt = art.lines.filter((l) => l.kind === 'added').length
                        const removedCnt = art.lines.filter((l) => l.kind === 'removed').length
                        return (
                          <button
                            key={art.id}
                            type="button"
                            onClick={() => setSelectedDiffArtifactId(art.id)}
                            className={`text-left p-3 rounded-md border transition-colors cursor-pointer space-y-1.5 ${
                              isSelected
                                ? 'bg-accent-soft/70 border-accent'
                                : 'bg-raised border-line hover:border-line'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                              <span className="text-muted-ink truncate">{art.targetKey}</span>
                              <span>
                                <strong className="text-ok">+{addedCnt}</strong> /{' '}
                                <strong className="text-danger">−{removedCnt}</strong>
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-ink">
                              {art.title}
                            </p>
                            <p className="text-xs text-ink line-clamp-2">
                              {art.whyItMatters}
                            </p>
                          </button>
                        )
                      })}
                    </div>

                    {/* Active Diff Highlight Viewer */}
                    {activeArtifact && (
                      <div className="rounded-md border border-line overflow-hidden bg-raised">
                        <div className="px-4 py-2.5 border-b border-line flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-ink">
                              {activeArtifact.title}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-muted-ink">{activeArtifact.targetKey}</span>
                          </div>
                          <span className="text-xs text-ink">
                            {__t('wplyw-aczfmy')}{' '}<strong className="font-mono">{activeArtifact.impactOnOutcome}</strong>
                          </span>
                        </div>

                        <div className="px-4 py-2 border-b border-line bg-surface/60 text-xs text-ink">
                          <strong>{__t('dlaczego-ta-zmiana-zadecydowala-o-1thn9p')}</strong> {activeArtifact.whyItMatters}
                        </div>

                        {diffOverlayViewMode === 'overlay' ? (
                          <div className="overflow-x-auto max-h-[420px] overflow-y-auto font-mono text-xs divide-y divide-line/60">
                            {visibleLines.map((line, idx) => {
                              const rowClass =
                                line.kind === 'added'
                                  ? 'bg-ok/10 text-ok'
                                  : line.kind === 'removed'
                                    ? 'bg-danger/10 text-danger'
                                    : 'text-ink'
                              const prefix = line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '
                              return (
                                <div
                                  key={`${activeArtifact.id}-line-${idx}`}
                                  className={`flex items-start gap-3 px-3 py-1 tabular-nums ${rowClass}`}
                                >
                                  <span className="w-8 text-right text-xs text-muted-ink select-none shrink-0">
                                    {line.lineNumberA ?? '·'}
                                  </span>
                                  <span className="w-8 text-right text-xs text-muted-ink select-none shrink-0">
                                    {line.lineNumberB ?? '·'}
                                  </span>
                                  <span
                                    className={`w-4 font-bold select-none shrink-0 ${
                                      line.kind === 'added'
                                        ? 'text-ok'
                                        : line.kind === 'removed'
                                          ? 'text-danger'
                                          : 'text-muted-ink'
                                    }`}
                                  >
                                    {prefix}
                                  </span>
                                  <pre tabIndex={0} className="whitespace-pre-wrap break-all flex-1 font-mono">{line.content}</pre>
                                  {line.annotation && (
                                    <span className="text-micro px-1.5 py-0.5 rounded bg-surface/80 border border-line text-ink shrink-0">
                                      {line.annotation}
                                    </span>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-line font-mono text-xs">
                            <div className="p-3 space-y-1.5 overflow-x-auto max-h-[420px] overflow-y-auto">
                              <div className="text-xs font-semibold text-danger pb-1 border-b border-line">
                                {__t('przebieg-a-dxa78o')}{runA.id} — {runA.status})
                              </div>
                              <pre tabIndex={0} className="whitespace-pre-wrap break-all text-ink">
                                {activeArtifact.rawA}
                              </pre>
                            </div>
                            <div className="p-3 space-y-1.5 overflow-x-auto max-h-[420px] overflow-y-auto">
                              <div className="text-xs font-semibold text-ok pb-1 border-b border-line">
                                {__t('przebieg-b-pud7fd')}{runB.id} — {runB.status})
                              </div>
                              <pre tabIndex={0} className="whitespace-pre-wrap break-all text-ink">
                                {activeArtifact.rawB}
                              </pre>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })()}

              {/* Step-by-Step Execution Alignment Table */}
              <div className="bg-surface border border-line rounded-lg overflow-hidden">
                <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">
                    {__t('zestawienie-krok-po-kroku-przebieg-r1le5o')}</h3>
                  <span className="text-xs font-mono tabular-nums text-muted-ink">
                    {__t('wyrownane-kroki-g31k3l')}{' '}{deltas.stepByStepAlignment.length}
                  </span>
                </div>

                <div tabIndex={0} className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line bg-raised text-xs font-semibold text-muted-ink">
                        <th className="py-2.5 px-3 font-mono">#</th>
                        <th className="py-2.5 px-3">{__t('przebieg-a-krok-i-narzedzie-hmok3s')}</th>
                        <th className="py-2.5 px-3 text-right font-mono">{__t('a-tok-czas-ram-7l141c')}</th>
                        <th className="py-2.5 px-3">{__t('przebieg-b-krok-i-narzedzie-uskj2f')}</th>
                        <th className="py-2.5 px-3 text-right font-mono">{__t('b-tok-czas-ram-7yvhn3')}</th>
                        <th className="py-2.5 px-3 text-right font-mono">{__t('roznica-b-a-a7eofd')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {deltas.stepByStepAlignment.map((row) => (
                        <tr key={row.stepIndex} className="hover:bg-raised/70">
                          <td className="py-2.5 px-3 font-mono tabular-nums text-muted-ink">
                            #{row.stepIndex}
                          </td>
                          <td className="py-2.5 px-3">
                            {row.stepA ? (
                              <div className="space-y-0.5">
                                <p className="font-medium text-ink">
                                  {row.stepA.title}
                                </p>
                                <p className="text-xs font-mono text-muted-ink">
                                  {row.stepA.kind} {row.stepA.tool ? `· ${row.stepA.tool}` : ''}
                                </p>
                              </div>
                            ) : (
                              <span className="text-muted-ink italic">{__t('brak-kroku-cw7b7f')}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                            {row.stepA
                              ? `${row.stepA.tokens} tok · ${row.stepA.durationMs} ms · ${row.stepA.memoryMb} MB`
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3">
                            {row.stepB ? (
                              <div className="space-y-0.5">
                                <p className="font-medium text-ink">
                                  {row.stepB.title}
                                </p>
                                <p className="text-xs font-mono text-muted-ink">
                                  {row.stepB.kind} {row.stepB.tool ? `· ${row.stepB.tool}` : ''}
                                </p>
                              </div>
                            ) : (
                              <span className="text-muted-ink italic">{__t('zakonczono-wczesniej-70kiz5')}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                            {row.stepB
                              ? `${row.stepB.tokens} tok · ${row.stepB.durationMs} ms · ${row.stepB.memoryMb} MB`
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <span
                              className={
                                row.tokenDiff < 0
                                  ? 'text-ok'
                                  : row.tokenDiff > 0
                                    ? 'text-warn'
                                    : 'text-muted-ink'
                              }
                            >
                              {row.tokenDiff > 0 ? `+${row.tokenDiff}` : row.tokenDiff} tok ·{' '}
                              {row.latencyDiffMs > 0 ? `+${row.latencyDiffMs}` : row.latencyDiffMs} ms ·{' '}
                              {row.memoryDiffMb > 0 ? `+${row.memoryDiffMb}` : row.memoryDiffMb} MB
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )
        })()
      ) : mode === 'guardian' ? (
        (() => {
          const gData = guardianData
          const incidents = gData?.incidents ?? []
          const activeIncident =
            incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0] ?? null
          const analytics = gData?.recoveryAnalytics
          const completed = analytics?.recoveryCycles.filter(c => !c.simulated && c.recoveryEfficacyPct != null) ?? []
          const filteredLogs = (analytics?.aggregatedLogs ?? []).filter(
            (ev) => guardianLogFilter === 'all' || ev.eventType === guardianLogFilter,
          )

          return (
            <div className="space-y-5">
              {/* Top Control & Configuration Strip for Agent Health Guardian */}
              <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-accent" />
                      <h2 className="text-base font-semibold text-ink">
                        {__t('straznik-zdrowia-agentow-przegladarka-cyklu-79u0nj')}</h2>
                    </div>
                    <p className="text-xs text-ink max-w-3xl">
                      {__t('agreguje-zdarzenia-automatycznego-resetu-i-l8lu5q')}{' '}<strong>{__t('recovery-efficacy-score-ar5sme')}</strong> {__t('dla-kazdej-konfiguracji-agenta-3ljb0j')}{' '}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={guardianBusy}
                      onClick={() => void handleSimulateStuckRun()}
                      className="px-3 py-2 text-xs font-medium rounded-md border border-warn/70 text-ink hover:bg-warn-soft cursor-pointer"
                    >
                      {__t('symuluj-zawieszony-proces-z-petla-qqje56')}</button>
                    <button
                      type="button"
                      disabled={guardianBusy}
                      onClick={() => void handleScanHealthGuardian(false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${guardianBusy ? 'animate-spin' : ''}`} />
                      {__t('skanuj-logi-procesow-teraz-va0t7e')}{' '}</button>
                  </div>
                </div>

                {/* Recovery Efficacy Score KPI Strip */}
                {analytics && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
                    <div className="p-3.5 rounded-lg bg-raised border border-line space-y-1">
                      <span className="text-xs text-muted-ink block">
                        {__t('ogolny-wskaznik-skutecznosci-odzyskiwania-recove-41ui2j')}</span>
                      <div className="flex items-baseline justify-between font-mono tabular-nums">
                        <span className="text-lg font-semibold text-ok">
                          {analytics.overallRecoveryEfficacyScore == null ? '—' : analytics.overallRecoveryEfficacyScore + '%'}
                        </span>
                        <span className="text-xs text-muted-ink">
                          {completed.filter(c => c.cycleStatus === 'recovered').length}/{completed.length} {__t('dojo.recovery.recoveredSuffix')}
                        </span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-raised border border-line space-y-1">
                      <span className="text-xs text-muted-ink block">
                        {__t('zagregowane-zdarzenia-auto-reset-i-8pdugp')}</span>
                      <div className="flex items-baseline justify-between font-mono tabular-nums">
                        <span className="text-lg font-semibold text-ink">
                          {analytics.totalAutoResetEvents} {__t('resetow-tb6d17')}{' '}{__t('dojo.recovery.retryCount', { 0: analytics.totalRetryEvents })}
                        </span>
                        <span className="text-xs text-ok">
                          {analytics.successfulRecoveryRatePct == null ? '—' : analytics.successfulRecoveryRatePct + __t('sukcesu-35jkct')}{' '}</span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-raised border border-line space-y-1">
                      <span className="text-xs text-muted-ink block">
                        {__t('sredni-czas-odzyskania-procesu-mttr-vu22bi')}</span>
                      <div className="flex items-baseline justify-between font-mono tabular-nums">
                        <span className="text-lg font-semibold text-ink">
                          {analytics.timedRecoveryCount ? analytics.avgTimeToRecoverMs.toLocaleString('pl-PL') + ' ms' : '—'}
                        </span>
                        <span className="text-xs text-muted-ink">{__t('od-detekcji-do-weryfikacji-kz4tve')}</span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-raised border border-line space-y-1">
                      <span className="text-xs text-muted-ink block">
                        {__t('zaoszczedzony-budzet-tokenow-ominiete-petle-l9pzu8')}</span>
                      <div className="flex items-baseline justify-between font-mono tabular-nums">
                        <span className="text-lg font-semibold text-accent">
                          {analytics.tokenSavingsMeasured ? analytics.totalTokensSavedByGuardian.toLocaleString('pl-PL') + ' tok' : '—'}
                        </span>
                        <span className="text-xs text-muted-ink">{__t('przerwane-kaskady-jki03f')}</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Guardian Telemetry & Toggles */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-3 border-t border-line items-center">
                  <div className="md:col-span-6 flex flex-wrap items-center gap-4 text-xs">
                    <label className="inline-flex items-center gap-2 font-medium text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(gData?.config.enabled ?? true)}
                        disabled={guardianBusy}
                        onChange={(e) => void handleUpdateGuardianConfig({ enabled: e.target.checked })}
                        className="rounded border-line"
                      />
                      <span>{__t('monitoring-petli-bledow-aktywny-19ksk1')}</span>
                    </label>

                    <label className="inline-flex items-center gap-2 font-medium text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(gData?.config.autoResetAndRetry ?? false)}
                        disabled={guardianBusy}
                        onChange={(e) => void handleUpdateGuardianConfig({ autoResetAndRetry: e.target.checked })}
                        className="rounded border-line"
                      />
                      <span>{__t('automatyczny-reset-and-retry-przy-po86yx')}</span>
                    </label>
                  </div>

                  <div className="md:col-span-6 flex flex-wrap items-center justify-end gap-3 text-xs font-mono tabular-nums text-ink">
                    <span>{__t('przeskanowane-przebiegi-ue76ve')}{' '}{gData?.totalRunsInspected ?? 0}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-warn font-semibold">
                      {__t('wykryte-zawieszone-9wyw1v')}{' '}{gData?.activeStuckCount ?? 0}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-ok font-semibold">
                      {__t('r130.dojoResetRetried', { count: gData?.totalRetriedCount ?? 0 })}
                    </span>
                  </div>
                </div>

                {/* Threshold & Retry Parameter Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-line items-end">
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      {__t('prog-powtorzen-bledu-2-8-8razej')}</label>
                    <input aria-label={__t('prog-powtorzen-bledu-2-8-8razej')}
                      type="number"
                      min={2}
                      max={8}
                      value={guardianThresholdDraft}
                      onChange={(e) => setGuardianThresholdDraft(Number.parseInt(e.target.value, 10) || 2)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      {__t('okno-inspekcji-krokow-3-20-zo9j70')}</label>
                    <input aria-label={__t('okno-inspekcji-krokow-3-20-zo9j70')}
                      type="number"
                      min={3}
                      max={20}
                      value={guardianWindowDraft}
                      onChange={(e) => setGuardianWindowDraft(Number.parseInt(e.target.value, 10) || 6)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      {__t('bonus-krokow-przy-retry-krokow-v49lc1')}</label>
                    <input aria-label={__t('bonus-krokow-przy-retry-krokow-v49lc1')}
                      type="number"
                      min={0}
                      max={10}
                      value={guardianStepBonusDraft}
                      onChange={(e) => setGuardianStepBonusDraft(Number.parseInt(e.target.value, 10) || 2)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      {__t('mnoznik-budzetu-tokenow-przy-retry-4gd07m')}</label>
                    <input aria-label={__t('mnoznik-budzetu-tokenow-przy-retry-4gd07m')}
                      type="number"
                      min={1.0}
                      max={2.5}
                      step={0.05}
                      value={guardianTokenMultiplierDraft}
                      onChange={(e) => setGuardianTokenMultiplierDraft(Number.parseFloat(e.target.value) || 1.25)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                    />
                  </div>
                  <div>
                    <button
                      type="button"
                      disabled={guardianBusy}
                      onClick={() =>
                        void handleUpdateGuardianConfig({
                          repeatErrorThreshold: guardianThresholdDraft,
                          loopSignatureWindow: guardianWindowDraft,
                          retryStepLimitBonus: guardianStepBonusDraft,
                          retryTokenBudgetMultiplier: guardianTokenMultiplierDraft,
                        })
                      }
                      className="w-full py-1.5 px-3 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                    >
                      {__t('zapisz-parametry-guardian-cpwcly')}</button>
                  </div>
                </div>
              </div>

              {/* Per-Agent-Configuration Recovery Efficacy Score Cards & 4-Stage Recovery Cycle Visualizer */}
              {analytics && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left 5 Cols: Recovery Efficacy Score per Agent Configuration */}
                  <div className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-ink">
                        {__t('skutecznosc-odzyskiwania-wg-konfiguracji-agenta-x38h6c')}</h3>
                      <span className="text-xs font-mono tabular-nums text-muted-ink">
                        {analytics.configEfficacyScores.length} {__t('konfiguracji-29jlpl')}{' '}</span>
                    </div>

                    <div className="space-y-3">
                      {analytics.configEfficacyScores.map((cfg) => (
                        <div
                          key={cfg.configId}
                          className="p-3.5 rounded-md bg-raised border border-line space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-semibold text-ink font-mono">
                                {cfg.configLabel}
                              </p>
                              <p className="text-xs font-mono text-muted-ink truncate max-w-xs">
                                {__t('wzorzec-d8kad9')}{' '}{cfg.dominantErrorPattern}
                              </p>
                            </div>
                            <div className="text-right font-mono tabular-nums shrink-0">
                              <span className="text-sm font-semibold text-ok">
                                {cfg.recoveryEfficacyScore == null ? '—' : cfg.recoveryEfficacyScore + '% (' + cfg.efficacyGrade.toUpperCase() + ')'}
                              </span>
                              <span className="block text-micro text-muted-ink">
                                {__t('recovery-efficacy-35vivo')}</span>
                            </div>
                          </div>

                          <div className="h-1.5 rounded bg-raised overflow-hidden">
                            <div
                              className="h-full bg-ok"
                              style={{ width: `${Math.min(100, cfg.recoveryEfficacyScore ?? 0)}%` }}
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-muted-ink">
                            <span>{__t('incydenty-rhx6pc')}{' '}{cfg.totalStuckIncidents}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('r130.autoResetLabel', { count: cfg.autoResetCount })}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-ok">
                              {__t('odzyskane-645e4x')}{' '}{cfg.successfulRecoveries}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>MTTR: {cfg.avgRecoveryTimeMs == null ? '—' : cfg.avgRecoveryTimeMs + ' ms'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('zaoszczedzone-4y4mv0')}{' '}{analytics.tokenSavingsMeasured ? cfg.totalTokensPreserved.toLocaleString('pl-PL') + ' tok' : '—'}</span>
                          </div>
                          <p className="text-xs text-ink">
                            {cfg.recommendedConfigTuning}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Right 7 Cols: 4-Stage Recovery Cycle Visualizer */}
                  <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-ink">
                        {__t('wizualizacja-4-etapowego-cyklu-odzyskiwania-sopyjo')}</h3>
                      <span className="text-xs font-mono tabular-nums text-muted-ink">
                        {__t('cykle-l8h1ll')}{' '}{analytics.recoveryCycles.length}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {analytics.recoveryCycles.map((cycle) => (
                        <div
                          key={cycle.incidentId}
                          className="p-3.5 rounded-md bg-raised border border-line space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <p className="text-xs font-semibold text-ink">
                                {cycle.simulated && <span className="text-warn">{__t('learning.sim.badge')} · </span>}{cycle.runTitle}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-muted-ink">
                                <span>{__t('run-m3dddc')}{' '}{cycle.stuckRunId}</span>
                                {cycle.retryRunId && (
                                  <>
                                    <span aria-hidden="true">→</span>
                                    <span className="text-ok">
                                      {__t('retry-fu7w7t')}{' '}{cycle.retryRunId}
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>{__t('konfiguracja-1bwd35')}{' '}{cycle.agentConfigLabel}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                              <span>
                                MTTR: <strong>{cycle.mttrMs == null ? '—' : cycle.mttrMs + ' ms'}</strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-semibold ${
                                  cycle.cycleStatus === 'recovered'
                                    ? 'text-ok'
                                    : 'text-warn'
                                }`}
                              >
                                {__t('skutecznosc-cyklu-vyj92j')}{' '}{cycle.recoveryEfficacyPct == null ? '—' : cycle.recoveryEfficacyPct + '%'}
                              </span>
                            </div>
                          </div>

                          {/* 4-Stage Pipeline Cards */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                            {cycle.stages.map((st) => (
                              <div
                                key={`${cycle.incidentId}-stage-${st.stage}`}
                                className={`p-2.5 rounded border text-xs space-y-1 ${
                                  st.status === 'completed'
                                    ? 'bg-ok-soft/50 border-ok/80'
                                    : st.status === 'active'
                                      ? 'bg-warn-soft/60 border-warn'
                                      : 'bg-surface border-line opacity-75'
                                }`}
                              >
                                <div className="flex items-center justify-between font-mono tabular-nums text-micro">
                                  <span className="font-semibold text-ink">
                                    ETAP {st.stage}/4
                                  </span>
                                  <span
                                    className={
                                      st.status === 'completed'
                                        ? 'text-ok font-semibold'
                                        : st.status === 'active'
                                          ? 'text-warn font-semibold'
                                          : 'text-muted-ink'
                                    }
                                  >
                                    {st.metricBadge}
                                  </span>
                                </div>
                                <p className="font-semibold text-xs text-ink">
                                  {st.label}
                                </p>
                                <p className="text-micro text-ink line-clamp-2">
                                  {st.detail}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Master-Detail Incidents & Reset-and-Retry Workflow */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left Column: Detected Stuck Process Incidents */}
                <div className="lg:col-span-5 bg-surface border border-line rounded-lg divide-y divide-line">
                  <div className="p-4 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                      {__t('incydenty-zawieszonych-procesow-oql7go')}{incidents.length})
                    </h3>
                    <span className="text-xs font-mono text-muted-ink">
                      {__t('prog-jg6rtu')}{' '}{gData?.config.repeatErrorThreshold ?? 2}{__t('x-blad-jzoyss')}{' '}</span>
                  </div>

                  {incidents.length === 0 ? (
                    <div className="p-6 text-center space-y-2">
                      <p className="text-xs text-muted-ink">
                        {__t('brak-wykrytych-zawieszonych-procesow-z-f44jyl')}</p>
                      <button
                        type="button"
                        disabled={guardianBusy}
                        onClick={() => void handleSimulateStuckRun()}
                        className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        {__t('utworz-testowy-zawieszony-proces-3x-qq5b7t')}</button>
                    </div>
                  ) : (
                    incidents.map((inc) => {
                      const isSelected = activeIncident?.id === inc.id
                      return (
                        <button
                          key={inc.id}
                          type="button"
                          onClick={() => setSelectedIncidentId(inc.id)}
                          className={`w-full text-left p-4 transition-colors cursor-pointer block ${
                            isSelected
                              ? 'bg-accent-soft/60'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-ink">
                              {inc.runTitle}
                            </p>
                            <span
                              className={`text-xs font-mono tabular-nums font-semibold shrink-0 ${
                                inc.status === 'retried'
                                  ? 'text-ok'
                                  : 'text-warn'
                              }`}
                            >
                              {inc.status === 'retried' ? `RETRIED (#${inc.retryAttempt})` : __t('stuck-detected-cmswvr')}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-danger mt-1 truncate">
                            {inc.errorSignature}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-muted-ink">
                            <span>{__t('run-m3dddc')}{' '}{inc.runId}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('guardian.sequence', { 0: inc.repeatingErrorCount })}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('wzorzec-d8kad9')}{' '}{inc.patternKind}</span>
                          </div>
                        </button>
                      )
                    })
                  )}
                </div>

                {/* Right Column: Selected Incident Log Evidence & Reset-and-Retry Parameters */}
                <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-5">
                  {!activeIncident ? (
                    <p className="text-sm text-muted-ink">
                      {__t('wybierz-incydent-zawieszonego-procesu-po-3vrn1z')}</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-line">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-ink">
                            <span>{__t('incydent-vfei0n')}{' '}{activeIncident.id}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('proces-nu4l2t')}{' '}{activeIncident.runId}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('proby-retry-3wvgkr')}{' '}{activeIncident.retryAttempt}/{activeIncident.maxRetryAttempts}</span>
                          </div>
                          <h3 className="text-base font-semibold text-ink">
                            {activeIncident.runTitle}
                          </h3>
                          <p className="text-xs font-mono text-danger">
                            {__t('guardian.sequence', { 0: activeIncident.repeatingErrorCount })} · {__t('guardian.lastError', { 0: activeIncident.errorSignature })}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={guardianBusy}
                            onClick={() => void handleTriggerResetAndRetry(activeIncident.id, activeIncident.runId)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${guardianBusy ? 'animate-spin' : ''}`} />
                            {activeIncident.status === 'retried'
                              ? __t('ponow-reset-and-retry-zvnvdk')
                              : __t('wykonaj-reset-and-retry-ze-h4117v')}
                          </button>
                        </div>
                      </div>

                      {/* Repeating Error Sequence Log Excerpts */}
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                          {__t('dowody-z-logow-wykonawczych-powtarzajaca-j7rwp2')}{activeIncident.errorExcerpts.length})
                        </h4>
                        <div className="p-3.5 rounded-md bg-raised text-ink font-mono text-xs space-y-1.5">
                          {activeIncident.errorExcerpts.map((line, idx) => (
                            <div key={idx} className="text-danger">
                              {line}
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Parameter Adjustments Applied by Health Guardian */}
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                          {__t('korekty-parametrow-procedury-reset-and-5ecqb9')}</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-md bg-raised border border-line text-xs font-mono tabular-nums">
                          <div>
                            <span className="text-xs text-muted-ink block font-sans">{__t('limit-krokow-wykonania-fu9pi4')}</span>
                            <span className="font-semibold text-ink">
                              {activeIncident.updatedPromptParameters.originalMaxSteps} → {activeIncident.updatedPromptParameters.updatedMaxSteps} {__t('krokow-2444tg')}{' '}</span>
                          </div>
                          <div>
                            <span className="text-xs text-muted-ink block font-sans">{__t('budzet-tokenow-przebiegu-lckrvz')}</span>
                            <span className="font-semibold text-ink">
                              {activeIncident.updatedPromptParameters.originalMaxTokenBudget.toLocaleString('pl-PL')} → {activeIncident.updatedPromptParameters.updatedMaxTokenBudget.toLocaleString('pl-PL')} tok
                            </span>
                          </div>
                          <div>
                            <span className="text-xs text-muted-ink block font-sans">{__t('grupy-narzedzi-diagnostycznych-klgdtk')}</span>
                            <span className="font-semibold text-ink">
                              {activeIncident.updatedPromptParameters.updatedToolGroups.join(', ')}
                            </span>
                          </div>
                        </div>

                        <ul className="space-y-1 text-xs text-ink">
                          {activeIncident.updatedPromptParameters.parameterAdjustments.map((adj, idx) => (
                            <li key={idx}>• {adj}</li>
                          ))}
                        </ul>
                      </div>

                      {/* Updated Prompt Parameter Editor */}
                      <div className="space-y-1.5">
                        <label
                          htmlFor="guardian-updated-prompt"
                          className="block text-xs font-semibold text-ink"
                        >
                          {__t('zaktualizowany-prompt-dla-przebiegu-naprawczego-ozo10b')}</label>
                        <textarea aria-label={__t('zaktualizowany-prompt-dla-przebiegu-naprawczego-ozo10b')}
                          id="guardian-updated-prompt"
                          rows={6}
                          value={
                            customRetryPrompts[activeIncident.id] ??
                            activeIncident.updatedPromptParameters.updatedPrompt
                          }
                          onChange={(e) =>
                            setCustomRetryPrompts((prev) => ({
                              ...prev,
                              [activeIncident.id]: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                        />
                      </div>

                      {/* Resolution Summary & Retry Run Link */}
                      {activeIncident.status === 'retried' && activeIncident.retryRunId && (
                        <div className="p-4 rounded-md bg-ok-soft/70 border border-ok-soft space-y-2">
                          <p className="text-xs font-semibold text-ok">
                            {__t('procedura-reset-and-retry-wykonana-se7k6d')}{' '}{activeIncident.retryRunId})
                          </p>
                          <p className="text-xs text-ok">
                            {activeIncident.resolutionSummary}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRunId(activeIncident.retryRunId)
                                setMode('runner')
                              }}
                              className="px-3 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent cursor-pointer"
                            >
                              {__t('otworz-przebieg-naprawczy-oieymv')}{activeIncident.retryRunId}{__t('w-poligonie-ge6qc1')}{' '}</button>
                            <button
                              type="button"
                              onClick={() => {
                                setMode('comparison')
                                void handleLoadComparison(activeIncident.runId, activeIncident.retryRunId!)
                              }}
                              className="px-3 py-1.5 text-xs font-medium rounded-md border border-ok/60 text-ink hover:bg-ok-soft/60 cursor-pointer"
                            >
                              {__t('porownaj-zawieszony-proces-z-naprawczym-2bz6vr')}</button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Aggregated Auto-Reset & Retry Logs Viewer */}
              {analytics && (
                <div className="bg-surface border border-line rounded-lg overflow-hidden">
                  <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-semibold text-ink">
                        {__t('przegladarka-zagregowanych-logow-auto-reset-7n7zx6')}</h3>
                      <p className="text-xs text-ink">
                        {__t('chronologiczny-strumien-zdarzen-detekcji-petli-flncyq')}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: __t('wszystkie-0-ggy2x9', { 0: analytics.aggregatedLogs.length }) },
                          { id: 'stuck_detected', label: __t('1-detekcja-petli-2a6ojz') },
                          { id: 'auto_reset_executed', label: '2. Auto-Reset' },
                          { id: 'prompt_mutated', label: __t('3-mutacja-promptu-9fuo7e') },
                          { id: 'retry_launched', label: __t('4a-start-retry-u7u2ee') },
                          { id: 'recovery_verified', label: __t('4b-weryfikacja-odzyskania-ed9qgw') },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setGuardianLogFilter(tab.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                            guardianLogFilter === tab.id
                              ? 'bg-raised text-ink border-line-strong'
                              : 'bg-raised border-line text-ink hover:bg-raised'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="divide-y divide-line">
                    {filteredLogs.length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted-ink">
                        {__t('brak-zdarzen-w-logach-health-imyh3q')}</div>
                    ) : (
                      filteredLogs.map((ev) => (
                        <div
                          key={ev.id}
                          className="p-4 hover:bg-raised/70 flex flex-wrap items-start justify-between gap-3"
                        >
                          <div className="space-y-1 max-w-3xl">
                            <div className="flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-muted-ink">
                              <span
                                className={`font-semibold ${
                                  ev.eventType === 'recovery_verified'
                                    ? 'text-ok'
                                    : ev.eventType === 'stuck_detected'
                                      ? 'text-warn'
                                      : 'text-accent'
                                }`}
                              >
                                {__t('r130.dojoStage', { stage: ev.stageIndex, event: ev.eventType.toUpperCase() })}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{__t('run-m3dddc')}{' '}{ev.stuckRunId}</span>
                              {ev.retryRunId && (
                                <>
                                  <span aria-hidden="true">→</span>
                                  <span>{__t('retry-fu7w7t')}{' '}{ev.retryRunId}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{__t('konfiguracja-1bwd35')}{' '}{ev.agentConfigurationId}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatTimestamp(ev.ts)}</span>
                            </div>
                            <p className="text-xs font-semibold text-ink">
                              {ev.logMessage}
                            </p>
                            <p className="text-xs font-mono text-ink">
                              {ev.promptDiffExcerpt}
                            </p>
                          </div>

                          <div className="text-right font-mono tabular-nums text-xs shrink-0 space-y-0.5">
                            <span className="block text-ink">
                              MTTR: {ev.durationToRecoverMs == null ? '—' : ev.durationToRecoverMs + ' ms'}
                            </span>
                            {ev.tokensSavedByEarlyReset != null && ev.tokensSavedByEarlyReset > 0 && (
                              <span className="block text-ok font-semibold">
                                {__t('zaoszczedzone-hf19kd')}{ev.tokensSavedByEarlyReset.toLocaleString('pl-PL')} tok
                              </span>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        })()
      ) : mode === 'templates' ? (
        (() => {
          const filteredTemplates = dojoTemplates.filter((t) => {
            if (templateCategoryFilter !== 'all' && t.category !== templateCategoryFilter) return false
            if (templateSearchQuery.trim()) {
              const q = templateSearchQuery.trim().toLowerCase()
              const match =
                t.name.toLowerCase().includes(q) ||
                t.slug.toLowerCase().includes(q) ||
                t.description.toLowerCase().includes(q) ||
                t.tags.some((tag) => tag.toLowerCase().includes(q))
              if (!match) return false
            }
            return true
          })
          const activeTemplate =
            filteredTemplates.find((t) => t.id === selectedTemplateId) ??
            filteredTemplates[0] ??
            dojoTemplates[0] ??
            null

          const CATEGORY_LABELS: Record<'all' | DojoTemplateCategory, string> = {
            all: __t('wszystkie-kategorie-e7nchn'),
            security_audit: __t('audyt-bezpieczenstwa-policygate-jcxhct'),
            progressive_coding: __t('progresywne-kodowanie-l1-l2-i18b0o'),
            rag_knowledge_vault: __t('hybrid-rag-knowledge-vault-0nkip3'),
            multi_agent_collab: __t('orkiestracja-wieloagentowa-y0el5v'),
            finops_optimization: __t('finops-kompresja-sladow-2m2gjr'),
            custom: __t('szablony-wlasne-operatora-5gysxu'),
          }

          return (
            <div className="space-y-5">
              {/* Top control strip for Template Library */}
              <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <FileCode2 className="w-4 h-4 text-accent" />
                      <h2 className="text-base font-semibold text-ink">
                        {__t('biblioteka-szablonow-przeplywow-dojo-reusable-pfqpc6')}</h2>
                    </div>
                    <p className="text-xs text-ink max-w-3xl">
                      {__t('zapisuj-eksportuj-importuj-i-wdrazaj-iny8b0')}<code className="font-mono">mcp-aio.dojo-template.v1</code>{__t('z-wbudowanymi-bramkami-weryfikacji-e38wf6')}{' '}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowImportTemplatePanel((v) => !v)
                        setShowSaveTemplatePanel(false)
                      }}
                      className="px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                    >
                      {showImportTemplatePanel ? __t('zamknij-import-json-kg7ehc') : __t('importuj-udostepniony-json-4bjfhg')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTplName(title || __t('wielokrokowy-przeplyw-dojo-ovvto6'))
                        setShowSaveTemplatePanel((v) => !v)
                        setShowImportTemplatePanel(false)
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      {showSaveTemplatePanel ? __t('zamknij-kreator-szablonu-rb7fjd') : __t('zapisz-biezacy-przeplyw-jako-szablon-1u5928')}
                    </button>
                  </div>
                </div>

                {/* Filter & Search bar */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-line">
                  <div className="md:col-span-5 relative">
                    <Search className="w-3.5 h-3.5 text-muted-ink absolute left-3 top-1/2 -translate-y-1/2" />
                    <input aria-label={__t('wszystkie-0-ggy2x9')}
                      type="text"
                      value={templateSearchQuery}
                      onChange={(e) => setTemplateSearchQuery(e.target.value)}
                      placeholder={__t('szukaj-szablonu-po-nazwie-slugu-067g6h')}
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                    />
                  </div>
                  <div className="md:col-span-7 flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        'all',
                        'security_audit',
                        'progressive_coding',
                        'rag_knowledge_vault',
                        'finops_optimization',
                        'custom',
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setTemplateCategoryFilter(cat)}
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                          templateCategoryFilter === cat
                            ? 'bg-raised text-ink border-line-strong font-medium'
                            : 'bg-raised border-line text-ink hover:text-ink'
                        }`}
                      >
                        {CATEGORY_LABELS[cat]}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Import JSON Template Panel */}
                {showImportTemplatePanel && (
                  <form
                    onSubmit={handleImportTemplateJson}
                    className="p-4 rounded-md bg-raised border border-line space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-ink">
                        {__t('importuj-udostepniony-szablon-json-mcp-tbocfe')}</h3>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeTemplate) {
                            setImportJsonText(JSON.stringify(activeTemplate, null, 2))
                          }
                        }}
                        className="text-xs text-accent hover:underline cursor-pointer"
                      >
                        {__t('wstaw-przykladowy-schemat-z-wybranego-h2hyjg')}</button>
                    </div>
                    <textarea
                      rows={7}
                      value={importJsonText}
                      onChange={(e) => setImportJsonText(e.target.value)}
                      placeholder='{"schemaVersion": "mcp-aio.dojo-template.v1", "name": "...", "executionConfig": {...}, "multiStepWorkflow": [...]}'
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-surface border border-line"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowImportTemplatePanel(false)}
                        className="px-3 py-1.5 text-xs rounded-md border border-line cursor-pointer"
                      >
                        {__t('anuluj-kr93jw')}</button>
                      <button
                        type="submit"
                        disabled={templateBusy || !importJsonText.trim()}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        {templateBusy ? 'Importowanie…' : __t('zaimportuj-szablon-do-biblioteki-gk05rq')}
                      </button>
                    </div>
                  </form>
                )}

                {/* Save Current Workflow as JSON Template Panel */}
                {showSaveTemplatePanel && (
                  <form
                    onSubmit={handleSaveCurrentAsTemplate}
                    className="p-4 rounded-md bg-raised border border-line space-y-4"
                  >
                    <h3 className="text-xs font-semibold text-ink">
                      {__t('zapisz-wielokrokowy-przeplyw-wykonawczy-jako-1qk0q5')}</h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-ink mb-1">
                          {__t('nazwa-szablonu-sif75g')}</label>
                        <input aria-label={__t('nazwa-szablonu-sif75g')}
                          type="text"
                          value={tplName}
                          onChange={(e) => setTplName(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-ink mb-1">
                          {__t('kategoria-przeplywu-fxde1c')}</label>
                        <select aria-label={__t('kategoria-przeplywu-fxde1c')}
                          value={tplCategory}
                          onChange={(e) => setTplCategory(e.target.value as DojoTemplateCategory)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                        >
                          <option value="security_audit">{__t('audyt-bezpieczenstwa-policygate-jcxhct')}</option>
                          <option value="progressive_coding">{__t('progresywne-kodowanie-l1-l2-i18b0o')}</option>
                          <option value="rag_knowledge_vault">{__t('hybrid-rag-knowledge-vault-0nkip3')}</option>
                          <option value="multi_agent_collab">{__t('orkiestracja-wieloagentowa-y0el5v')}</option>
                          <option value="finops_optimization">{__t('finops-kompresja-sladow-2m2gjr')}</option>
                          <option value="custom">{__t('szablon-wlasny-operatora-y3goar')}</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-ink mb-1">
                          {__t('tagi-rozdzielone-przecinkami-4yn6wv')}</label>
                        <input aria-label={__t('tagi-rozdzielone-przecinkami-4yn6wv')}
                          type="text"
                          value={tplTagsRaw}
                          onChange={(e) => setTplTagsRaw(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-ink mb-1">
                        {__t('opis-przeznaczenia-szablonu-dmul7m')}</label>
                      <input aria-label={__t('opis-przeznaczenia-szablonu-dmul7m')}
                        type="text"
                        value={tplDescription}
                        onChange={(e) => setTplDescription(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-ink">
                          {__t('kroki-przeplywu-wykonawczego-i-bramki-ls7ub8')}{tplWorkflowSteps.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setTplWorkflowSteps((prev) => [
                              ...prev,
                              {
                                stepOrder: prev.length + 1,
                                phaseTitle: __t('faza-0-weryfikacja-i-komit-9qp7ww', { 0: prev.length + 1 }),
                                objective: __t('sprawdz-spojnosc-rezultatow-i-zapisz-5xhd1d'),
                                recommendedTool: 'memory_set',
                                expectedArtifactOrMemoryKey: `workflow:step${prev.length + 1}:output`,
                                verificationGate: __t('potwierdzono-zapis-klucza-bez-bledow-q6z6md'),
                              },
                            ])
                          }
                          className="px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
                        >
                          {__t('dodaj-krok-przeplywu-25f7qd')}</button>
                      </div>

                      <div className="space-y-2">
                        {tplWorkflowSteps.map((step, idx) => (
                          <div
                            key={idx}
                            className="p-3 rounded-md bg-surface border border-line grid grid-cols-1 md:grid-cols-12 gap-2 items-start"
                          >
                            <div className="md:col-span-3">
                              <label className="block text-micro font-mono text-muted-ink mb-0.5">
                                {__t('krok-d5oxt3')}{idx + 1} {__t('tytul-fazy-a3j307')}{' '}</label>
                              <input aria-label={__t('krok-d5oxt3')}
                                type="text"
                                value={step.phaseTitle}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setTplWorkflowSteps((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, phaseTitle: val } : s)),
                                  )
                                }}
                                className="w-full px-2 py-1 text-xs rounded bg-raised border border-line"
                              />
                            </div>
                            <div className="md:col-span-3">
                              <label className="block text-micro font-mono text-muted-ink mb-0.5">
                                {__t('cel-operacyjny-kroku-ni1r6h')}</label>
                              <input aria-label={__t('cel-operacyjny-kroku-ni1r6h')}
                                type="text"
                                value={step.objective}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setTplWorkflowSteps((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, objective: val } : s)),
                                  )
                                }}
                                className="w-full px-2 py-1 text-xs rounded bg-raised border border-line"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-micro font-mono text-muted-ink mb-0.5">
                                {__t('narzedzie-mcp-kw3ijv')}</label>
                              <input aria-label={__t('narzedzie-mcp-kw3ijv')}
                                type="text"
                                value={step.recommendedTool}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setTplWorkflowSteps((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, recommendedTool: val } : s)),
                                  )
                                }}
                                className="w-full px-2 py-1 text-xs font-mono rounded bg-raised border border-line"
                              />
                            </div>
                            <div className="md:col-span-3">
                              <label className="block text-micro font-mono text-muted-ink mb-0.5">
                                {__t('bramka-weryfikacji-verification-gate-zpu9k2')}</label>
                              <input aria-label={__t('bramka-weryfikacji-verification-gate-zpu9k2')}
                                type="text"
                                value={step.verificationGate}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setTplWorkflowSteps((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, verificationGate: val } : s)),
                                  )
                                }}
                                className="w-full px-2 py-1 text-xs rounded bg-raised border border-line"
                              />
                            </div>
                            <div className="md:col-span-1 flex justify-end pt-4">
                              {tplWorkflowSteps.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTplWorkflowSteps((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-xs text-danger hover:underline cursor-pointer"
                                >
                                  {__t('usun-t27asg')}</button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-line">
                      <span className="text-xs font-mono text-muted-ink">
                        {__t('konfiguracja-bazowa-skill-6r3o0v')}{chosenSkill || __t('brak-vgti7p')} {__t('grupy-d5vhas')}{selectedGroups.length} · maxSteps={maxSteps} {__t('budzet-55mltt')}{maxTokenBudget.toLocaleString('pl-PL')} tok
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setShowSaveTemplatePanel(false)}
                          className="px-3 py-1.5 text-xs rounded-md border border-line cursor-pointer"
                        >
                          {__t('anuluj-kr93jw')}</button>
                        <button
                          type="submit"
                          disabled={templateBusy}
                          className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          {templateBusy ? __t('zapisywanie-ara9b5') : __t('zapisz-szablon-json-8ayusl')}
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>

              {/* Master-Detail Template Library Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left column: Template Catalog List */}
                <div className="lg:col-span-5 bg-surface border border-line rounded-lg divide-y divide-line">
                  <div className="p-4 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                      {__t('dostepne-szablony-json-p1z2wb')}{filteredTemplates.length})
                    </h3>
                    <span className="text-xs font-mono text-muted-ink">
                      mcp-aio.dojo-template.v1
                    </span>
                  </div>

                  {filteredTemplates.length === 0 ? (
                    <div className="p-6 text-center text-xs text-muted-ink">
                      {__t('brak-szablonow-spelniajacych-kryteria-filtra-ly7pjt')}</div>
                  ) : (
                    filteredTemplates.map((tpl) => {
                      const isSelected = activeTemplate?.id === tpl.id
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => setSelectedTemplateId(tpl.id)}
                          className={`w-full text-left p-4 transition-colors cursor-pointer block ${
                            isSelected
                              ? 'bg-accent-soft/60 border-l-2 border-l-blue-600'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-ink">
                              {tpl.name}
                            </p>
                            <span className="text-xs font-mono tabular-nums text-muted-ink shrink-0">
                              v{tpl.version} · {tpl.multiStepWorkflow.length} {__t('krokow-2444tg')}{' '}</span>
                          </div>
                          <p className="text-xs text-ink mt-1 line-clamp-2">
                            {tpl.description}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-muted-ink">
                            <span>{__t('kategoria-nongp2')}{' '}{tpl.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('wdrozenia-xiqh9o')}{' '}{tpl.deploymentsCount}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('budzet-ajkor5')}{' '}{tpl.executionConfig.maxTokenBudget.toLocaleString('pl-PL')} tok</span>
                          </div>
                        </button>
                      )
                    })
                  )}
                </div>

                {/* Right column: Selected Template Multi-Step Workflow & JSON Export/Deploy */}
                <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-5">
                  {!activeTemplate ? (
                    <p className="text-sm text-muted-ink">
                      {__t('wybierz-szablon-z-listy-po-lls4i7')}</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-line">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-ink">
                            <span>slug: {activeTemplate.slug}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('wersja-v-1bmpht')}{activeTemplate.version}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('autor-oyuvoi')}{' '}{activeTemplate.author}</span>
                            <span aria-hidden="true">·</span>
                            <span>{__t('wdrozen-uzxcss')}{' '}{activeTemplate.deploymentsCount}</span>
                          </div>
                          <h3 className="text-lg font-semibold text-ink">
                            {activeTemplate.name}
                          </h3>
                          <p className="text-xs text-ink">
                            {activeTemplate.description}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={templateBusy}
                            onClick={() => void handleDeployTemplate(activeTemplate.id, false)}
                            className="px-3 py-2 text-xs font-medium rounded-md border border-accent/70 text-ink hover:bg-accent-soft cursor-pointer"
                          >
                            {__t('wczytaj-do-formularza-poligonu-juwl80')}</button>
                          <button
                            type="button"
                            disabled={templateBusy}
                            onClick={() => void handleDeployTemplate(activeTemplate.id, true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            {__t('wdroz-i-uruchom-teraz-b5c2n9')}{' '}</button>
                        </div>
                      </div>

                      {/* Execution Parameters Summary */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-md bg-raised border border-line text-xs">
                        <div>
                          <span className="text-xs text-muted-ink block">{__t('przypiety-skill-qxkekq')}</span>
                          <span className="font-mono font-semibold text-ink">
                            {activeTemplate.executionConfig.skillSlug || __t('brak-vgti7p')}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-muted-ink block">{__t('limit-krokow-react-gk0eli')}</span>
                          <span className="font-mono tabular-nums font-semibold text-ink">
                            {activeTemplate.executionConfig.maxSteps} {__t('krokow-2444tg')}{' '}</span>
                        </div>
                        <div>
                          <span className="text-xs text-muted-ink block">{__t('budzet-tokenow-yvnj6i')}</span>
                          <span className="font-mono tabular-nums font-semibold text-ink">
                            {activeTemplate.executionConfig.maxTokenBudget.toLocaleString('pl-PL')} tok
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-muted-ink block">{__t('grupy-narzedzi-mcp-9n3x89')}</span>
                          <span className="font-mono font-semibold text-ink">
                            {activeTemplate.executionConfig.allowedToolGroups.join(', ')}
                          </span>
                        </div>
                      </div>

                      {/* Ordered Multi-Step Workflow Phases */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
                            {__t('wielokrokowy-przeplyw-wykonawczy-2be8gw')}{activeTemplate.multiStepWorkflow.length} {__t('etapow-kcm8ua')}{' '}</h4>
                          <span className="text-xs font-mono text-muted-ink">
                            {__t('tagi-uqf3zw')}{' '}{activeTemplate.tags.join(', ')}
                          </span>
                        </div>

                        <div className="divide-y divide-line border border-line rounded-md">
                          {activeTemplate.multiStepWorkflow.map((step) => (
                            <div key={step.stepOrder} className="p-3.5 space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-ink">
                                  {__t('krok-7keyi2')}{' '}{step.stepOrder}: {step.phaseTitle}
                                </span>
                                <span className="text-xs font-mono text-accent">
                                  {__t('narzedzie-ix3cyn')}{' '}{step.recommendedTool}
                                </span>
                              </div>
                              <p className="text-xs text-ink">
                                {step.objective}
                              </p>
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-mono text-muted-ink">
                                <span>{__t('klucz-artefaktu-pamieci-hnrmeg')}{' '}{step.expectedArtifactOrMemoryKey}</span>
                                <span className="text-ok">
                                  {__t('bramka-akbker')}{' '}{step.verificationGate}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Shareable JSON Bundle Actions & Raw Preview */}
                      <div className="pt-3 border-t border-line space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleCopyTemplateJson(activeTemplate)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                            >
                              {copiedTemplateId === activeTemplate.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-ok" />
                                  {__t('skopiowano-pakiet-json-u63uvb')}{' '}</>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  {__t('kopiuj-przenosny-szablon-json-gpc9s6')}{' '}</>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowRawJsonPreview((v) => !v)}
                              className="px-3 py-1.5 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
                            >
                              {showRawJsonPreview ? __t('ukryj-kod-json-h5s3sy') : __t('podglad-surowego-json-ei6kf7')}
                            </button>
                          </div>

                          {!activeTemplate.builtIn && (
                            <button
                              type="button"
                              disabled={templateBusy}
                              onClick={() => void handleDeleteTemplate(activeTemplate.id)}
                              className="px-3 py-1.5 text-xs text-danger hover:underline cursor-pointer"
                            >
                              {__t('usun-wlasny-szablon-pd0czz')}</button>
                          )}
                        </div>

                        {showRawJsonPreview && (
                          <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink text-xs font-mono overflow-auto max-h-72">
                            {JSON.stringify(activeTemplate, null, 2)}
                          </pre>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )
        })()
      ) : mode === 'profiler' ? (
        <AgentProfiler
          initialRunId={profilerRunId}
          refreshSignal={refreshSignal}
          onSelectRun={(runId) => {
            setSelectedRunId(runId)
            setMode('runner')
          }}
          onNavigate={onNavigate}
        />
      ) : mode === 'toolbench' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleInvokeTool}
            className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-accent" />
              <h2 className="text-sm font-semibold">{__t('wywolaj-pojedyncze-narzedzie-mcp-kc067x')}</h2>
            </div>

            <div>
              <label htmlFor="bench-tool" className="block text-xs font-medium text-ink mb-1.5">
                {__t('narzedzie-z-rejestru-2mb9wt')}{catalogTools.length})
              </label>
              <select
                id="bench-tool"
                value={benchTool}
                onChange={(e) => setBenchTool(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-raised border border-line font-mono"
              >
                {toolGroups.map((grp) => (
                  <optgroup key={grp.group} label={__t('grupa-0-3x4kn0', { 0: grp.group })}>
                    {grp.tools.map((tName) => (
                      <option key={tName} value={tName}>
                        {tName}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {activeBenchMeta && (
              <div className="p-3 rounded-md bg-raised border border-line text-xs space-y-1.5">
                <p className="font-medium text-ink">{activeBenchMeta.title}</p>
                <p className="text-ink line-clamp-4 whitespace-pre-line">
                  {activeBenchMeta.description}
                </p>
              </div>
            )}

            <div>
              <label htmlFor="bench-args" className="block text-xs font-medium text-ink mb-1.5">
                {__t('argumenty-wejsciowe-json-foquuu')}</label>
              <textarea aria-label={__t('grupa-0-3x4kn0')}
                id="bench-args"
                rows={5}
                value={benchArgsRaw}
                onChange={(e) => setBenchArgsRaw(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={benchBypassGate}
                onChange={(e) => setBenchBypassGate(e.target.checked)}
                className="rounded border-line"
              />
              <span>{__t('wykonaj-bezposrednio-z-uprawnieniami-operatora-yszf2h')}</span>
            </label>

            <button
              type="submit"
              disabled={benchRunning}
              className="w-full py-2 px-4 rounded-md text-xs font-medium bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              {benchRunning ? __t('wykonywanie-narzedzia-ftnvno') : __t('uruchom-narzedzie-mcp-al2bea')}
            </button>
          </form>

          <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5">
            <h2 className="text-sm font-semibold mb-3">{__t('surowa-odpowiedz-protokolu-mcp-i-qmsm3v')}</h2>
            {!benchOutput ? (
              <p className="text-sm text-muted-ink">
                {__t('wybierz-narzedzie-po-lewej-stronie-8vwyv1')}{' '}<code className="font-mono">env_overview</code>, <code className="font-mono">skill_list</code>, <code className="font-mono">knowledge_context</code>{__t('i-uruchom-je-aby-zobaczyc-q3ifb4')}{' '}</p>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-muted-ink font-mono tabular-nums">
                  <span>{__t('narzedzie-cscev3')}{' '}{benchOutput.tool}</span>
                  <span aria-hidden="true"> · </span>
                  <span className={benchOutput.isError ? 'text-danger' : 'text-ok'}>
                    {__t('status-k6dje7')}{' '}{benchOutput.isError ? 'isError=true' : 'ok'}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>{__t('czas-k7yvpi')}{' '}{benchOutput.durationMs} ms</span>
                  <span aria-hidden="true"> · </span>
                  <span>{__t('sesja-bl52wj')}{' '}{benchOutput.sessionId}</span>
                </div>
                <pre tabIndex={0} className="p-4 rounded-md bg-raised text-ink text-xs font-mono overflow-auto max-h-[480px] whitespace-pre-wrap break-words">
                  {benchOutput.output}
                </pre>
              </div>
            )}
          </div>
        </div>
      ) : mode === 'personas' ? (
        <AgentPersonaModelerPanel
          refreshSignal={refreshSignal}
          onPersonaReportChanged={setPersonaReport}
          onApplyPersonaToDojoDraft={(persona) => {
            setChosenPersonaSlug(persona.slug)
            if (persona.parsedSpec.recommendedToolGroups.length > 0) {
              setSelectedGroups(persona.parsedSpec.recommendedToolGroups)
            }
            setDraftBannerLabel(__t('archetyp-yaml-0-1-8o7nwy', { 0: persona.name, 1: persona.slug }))
            setShowNewForm(true)
            setMode('runner')
            void loadRunsAndCatalog()
            setActionSuccess(
              __t('aktywowano-archetyp-yaml-0-jako-5tte8s', { 0: persona.name }),
            )
          }}
        />
      ) : mode === 'multimodal-drift' ? (
        <DojoMultimodalAndDriftPanel
          runs={runs}
          selectedRunId={selectedRunId}
          currentDraftPrompt={prompt}
          currentChosenSkill={chosenSkill}
          currentAllowedGroups={selectedGroups}
          refreshSignal={refreshSignal}
          onInjectGroundedPrompt={(groundedPrompt, summaryMessage) => {
            setPrompt(groundedPrompt)
            setDraftBannerLabel(__t('multi-modal-context-grounders-obraz-v0u1qx'))
            setShowNewForm(true)
            setMode('runner')
            setActionSuccess(summaryMessage)
          }}
          onApplyReanchorToDojo={(reanchorPrompt, reportId) => {
            setPrompt(reanchorPrompt)
            setDraftBannerLabel(__t('korekta-agent-drift-detector-0-kpv2vp', { 0: reportId }))
            setShowNewForm(true)
            setMode('runner')
            setActionSuccess(__t('zastosowano-dyrektywe-naprawcza-re-anchor-i6l3f7', { 0: reportId }))
          }}
        />
      ) : (
        <>
          {/* Agent Health Guardian Live Alert Banner when Stuck Agent Processes are Detected */}
          {guardianData && guardianData.activeStuckCount > 0 && (() => {
            const firstStuck = guardianData.incidents.find(i =>
              guardianData.activeIncidentIds?.includes(i.id) ?? (i.status === 'detected' && i.runStatus === 'running'),
            )
            if (!firstStuck) return null
            return (
              <div className="p-4 rounded-lg bg-warn-soft/80 border border-warn flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-warn shrink-0" />
                    <span className="text-xs font-semibold text-warn">
                      {__t('guardian.active', { 0: guardianData.activeStuckCount, 1: firstStuck.runId })}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-warn">
                    {__t('guardian.sequence', { 0: firstStuck.repeatingErrorCount })} · {__t('guardian.lastError', { 0: firstStuck.errorSignature })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={guardianBusy}
                    onClick={() => void handleTriggerResetAndRetry(firstStuck.id, firstStuck.runId)}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-warn hover:bg-warn text-on-accent cursor-pointer"
                  >
                    {__t('uruchom-reset-and-retry-teraz-fn1fnm')}</button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIncidentId(firstStuck.id)
                      setMode('guardian')
                    }}
                    className="px-3 py-1.5 text-xs font-medium rounded-md border border-warn/70 text-ink hover:bg-warn-soft/60 cursor-pointer"
                  >
                    {__t('otworz-health-guardian-ofu1jp')}</button>
                </div>
              </div>
            )
          })()}

          {/* Dojo Auto-Scale Concurrency Live Telemetry Bar & Collapsible Settings */}
          {autoScaleData && (() => {
            const activeGov = simulatedGovernor ?? autoScaleData.governor
            const autoScaleEnabled = activeGov.config.autoScaleConcurrencyEnabled ?? activeGov.config.autoThrottleEnabled
            return (
              <div className="bg-surface border border-line rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-ink">
                        {__t('auto-scale-concurrency-ochrona-oom-b3rjhz')}</span>
                      <span aria-hidden="true" className="text-muted-ink">·</span>
                      <span
                        className={`font-mono tabular-nums font-medium ${
                          activeGov.metrics.oomPreventionActive
                            ? 'text-danger'
                            : activeGov.metrics.tokenBudgetThrottled || activeGov.pressureLevel !== 'nominal'
                              ? 'text-warn'
                              : 'text-ok'
                        }`}
                      >
                        {activeGov.metrics.oomPreventionActive
                          ? __t('ochrona-oom-aktywna-redukcja-instancji-t0qb92')
                          : activeGov.metrics.tokenBudgetThrottled
                            ? __t('throttling-budzetu-tokenow-ekm07d')
                            : __t('stan-0-gwlzcz', { 0: activeGov.pressureLevel.toUpperCase() })}
                      </span>
                      {simulatedGovernor && (
                        <>
                          <span aria-hidden="true" className="text-muted-ink">·</span>
                          <span className="font-mono text-xs text-warn">
                            {__t('tryb-symulacji-przeciazenia-3xlsxe')}</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs font-mono tabular-nums text-ink">
                      {__t('aktywne-instancje-rownolegle-913k0p')}{' '}
                      <strong className="text-ink">
                        {autoScaleData.runnerConcurrency.activeInstancesCount} / ×{activeGov.effectiveConcurrencyLimit}
                      </strong>{' '}
                      {__t('pulap-2wtzym')}{activeGov.config.maxConcurrencyCeiling}{__t('w-kolejce-oom-j9eigy')}{' '}
                      <strong className="text-ink">
                        {autoScaleData.runnerConcurrency.queuedInstancesCount}
                      </strong>{' '}
                      {__t('wolny-ram-1f53z9')}{' '}
                      <strong
                        className={
                          activeGov.metrics.oomPreventionActive
                            ? 'text-danger'
                            : 'text-ink'
                        }
                      >
                        {activeGov.metrics.memoryAvailableMb} MB
                      </strong>{' '}
                      (min. {activeGov.config.minAvailableMemoryMb} {__t('mb-uzycie-qikzqd')}{' '}{activeGov.metrics.memoryUtilizationPct}{__t('budzet-tokenow-w-locie-p49jq6')}{' '}
                      <strong
                        className={
                          activeGov.metrics.tokenBudgetThrottled
                            ? 'text-warn'
                            : 'text-ink'
                        }
                      >
                        {activeGov.metrics.activeTokenBudgetCommitted.toLocaleString('pl-PL')} /{' '}
                        {activeGov.config.maxParallelTokenBudget.toLocaleString('pl-PL')} tok
                      </strong>{' '}
                      ({activeGov.metrics.tokenBudgetUtilizationPct}%)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex max-w-full min-h-6 min-w-0 items-center gap-2 py-0.5 text-xs font-medium text-ink cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoScaleEnabled}
                        disabled={autoScaleBusy}
                        onChange={(e) => void handleToggleAutoScaleConcurrency(e.target.checked)}
                        className="rounded border-line"
                      />
                      <span>{__t('dynamiczne-skalowanie-instancji-auto-scale-krajkp')}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAutoScaleSettings((v) => !v)}
                      className="px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
                    >
                      {showAutoScaleSettings ? __t('zwin-konfiguracje-0cvo9x') : __t('konfiguruj-progi-oom-i-tokenow-3wrr49')}
                    </button>
                  </div>
                </div>

                <p className="text-xs text-muted-ink">
                  {activeGov.adaptationReason}
                </p>

                {showAutoScaleSettings && (
                  <form
                    onSubmit={handleSaveAutoScaleSettings}
                    className="pt-3 border-t border-line space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label
                          htmlFor="autoscale-max-ceiling"
                          className="block text-xs font-medium text-ink mb-1"
                        >
                          {__t('maks-instancje-rownolegle-1-6-voi7op')}</label>
                        <input aria-label={__t('maks-instancje-rownolegle-1-6-voi7op')}
                          id="autoscale-max-ceiling"
                          type="number"
                          min={1}
                          max={6}
                          value={draftMaxConcurrencyCeiling}
                          onChange={(e) => setDraftMaxConcurrencyCeiling(Number.parseInt(e.target.value, 10) || 4)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="autoscale-min-ram"
                          className="block text-xs font-medium text-ink mb-1"
                        >
                          {__t('rezerwa-wolnego-ram-przed-oom-dmpwlu')}</label>
                        <input aria-label={__t('rezerwa-wolnego-ram-przed-oom-dmpwlu')}
                          id="autoscale-min-ram"
                          type="number"
                          min={64}
                          max={4096}
                          step={32}
                          value={draftMinAvailableMemoryMb}
                          onChange={(e) => setDraftMinAvailableMemoryMb(Number.parseInt(e.target.value, 10) || 256)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="autoscale-token-budget"
                          className="block text-xs font-medium text-ink mb-1"
                        >
                          {__t('rownolegly-budzet-tokenow-tok-wvzv4h')}</label>
                        <input aria-label={__t('rownolegly-budzet-tokenow-tok-wvzv4h')}
                          id="autoscale-token-budget"
                          type="number"
                          min={10000}
                          max={1000000}
                          step={6000}
                          value={draftMaxParallelTokenBudget}
                          onChange={(e) => setDraftMaxParallelTokenBudget(Number.parseInt(e.target.value, 10) || 96000)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="autoscale-mem-pct"
                          className="block text-xs font-medium text-ink mb-1"
                        >
                          {__t('prog-utylizacji-pamieci-ram-30-qexqz0')}</label>
                        <input aria-label={__t('prog-utylizacji-pamieci-ram-30-qexqz0')}
                          id="autoscale-mem-pct"
                          type="number"
                          min={30}
                          max={98}
                          value={draftMemoryThresholdPct}
                          onChange={(e) => setDraftMemoryThresholdPct(Number.parseInt(e.target.value, 10) || 82)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={autoScaleBusy}
                          onClick={() => void handleSimulateAutoScaleLoad('oom_ram')}
                          className="px-2.5 py-1 text-xs rounded-md border border-warn/70 text-ink hover:bg-warn-soft/60 cursor-pointer"
                        >
                          {__t('testuj-ochrone-oom-niski-ram-8jjcta')}</button>
                        <button
                          type="button"
                          disabled={autoScaleBusy}
                          onClick={() => void handleSimulateAutoScaleLoad('token_budget')}
                          className="px-2.5 py-1 text-xs rounded-md border border-warn/70 text-ink hover:bg-warn-soft/60 cursor-pointer"
                        >
                          {__t('testuj-przeciazenie-budzetu-tokenow-hywh51')}</button>
                        {simulatedGovernor && (
                          <button
                            type="button"
                            onClick={() => void handleSimulateAutoScaleLoad('reset')}
                            className="px-2.5 py-1 text-xs rounded-md border border-line text-ink hover:bg-raised cursor-pointer"
                          >
                            {__t('przywroc-odczyt-rzeczywisty-s1hzf9')}</button>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={autoScaleBusy}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        {__t('zapisz-progi-auto-scale-632srn')}</button>
                    </div>
                  </form>
                )}
              </div>
            )
          })()}

          {/* Launch Form */}
          {showNewForm && (
            <form
              onSubmit={handleStartRun}
              className="bg-surface border border-line rounded-lg p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold">{__t('konfiguracja-procesu-agentowego-z-kontrola-puig3v')}</h2>
              {draftBannerLabel && (
                <div className="p-2.5 rounded-md border border-accent bg-accent-soft/70 text-xs text-ink flex items-center justify-between gap-2">
                  <span>
                    {__t('wstepnie-wypelniono-formularz-ze-zrodla-986nib')}{' '}<strong>{draftBannerLabel}</strong>
                    {activeSourceForkId ? __t('powiazanie-z-forkiem-0-b5nhji', { 0: activeSourceForkId }) : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftBannerLabel(null)
                      setActiveSourceForkId(null)
                    }}
                    className="text-xs underline cursor-pointer"
                  >
                    {__t('ukryj-c7lkb2')}</button>
                </div>
              )}
              {quotaLoadFailed && <p role="status" className="text-xs text-muted">{__t('runQuota.unavailable')}</p>}
              {quotaAgents.length > 0 && (
                <div>
                  <label htmlFor="run-quota" className="block text-xs font-medium text-ink mb-1">
                    {__t('runQuota.label')}
                  </label>
                  <select id="run-quota" value={accountingAgentId} disabled={launching}
                    onChange={event => setAccountingAgentId(event.target.value)}
                    aria-describedby="run-quota-help"
                    className="w-full px-3 py-2 text-sm rounded-md bg-raised border border-line">
                    <option value="">{__t('runQuota.none')}</option>
                    {quotaAgents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                  </select>
                  <p id="run-quota-help" className="mt-1 text-xs text-muted">{__t('runQuota.help')}</p>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="run-title" className="block text-xs font-medium text-ink mb-1">
                    {__t('nazwa-zadania-laqumc')}</label>
                  <input aria-label={__t('nazwa-zadania-laqumc')}
                    id="run-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-raised border border-line"
                  />
                </div>

                <div>
                  <label htmlFor="run-skill" className="block text-xs font-medium text-ink mb-1">
                    {__t('aktywny-skill-procedura-fcwbc3')}</label>
                  <select aria-label={__t('aktywny-skill-procedura-fcwbc3')}
                    id="run-skill"
                    value={chosenSkill || (autoSelectSkill ? '@auto' : '')}
                    onChange={(e) => {
                      setAutoSelectSkill(e.target.value === '@auto')
                      setChosenSkill(e.target.value === '@auto' ? '' : e.target.value)
                      setChosenVersion('latest')
                    }}
                    className="w-full px-3 py-2 text-sm rounded-md bg-raised border border-line"
                  >
                    <option value="@auto">{__t('auto-540b06')} · {__t('skillRouting.approved')}</option>
                    <option value="">{__t('brak-przypietego-skilla-28ijgm')}</option>
                    {skills.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.name} ({s.latestVersion ?? 'v1'})
                      </option>
                    ))}
                  </select>
                  {suggestion && (
                    <button type="button" className="mt-1 text-xs text-accent underline" title={suggestion.description}
                      onClick={() => { setAutoSelectSkill(false); setChosenSkill(suggestion.slug); setChosenVersion(suggestion.approvedVersion ?? 'latest') }}>
                      {__t('r130.suggested', { value: suggestion.name })}
                    </button>
                  )}
                </div>

                <div>
                  <label htmlFor="run-version" className="block text-xs font-medium text-ink mb-1">
                    {__t('przypieta-wersja-skilla-68o5u1')}</label>
                  <select aria-label={__t('przypieta-wersja-skilla-68o5u1')}
                    id="run-version"
                    value={chosenVersion}
                    disabled={!chosenSkill}
                    onChange={(e) => setChosenVersion(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-raised border border-line font-mono disabled:grayscale disabled:cursor-not-allowed"
                  >
                    <option value="latest">{__t('najnowsza-aktywna-uxvbbr')}</option>
                    {skillVersions.map((v) => (
                      <option key={v.versionId} value={v.versionId}>
                        {v.versionId} — {v.reason?.slice(0, 45) ?? v.createdAt.slice(0, 10)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="run-persona" className="block text-xs font-medium text-ink">
                      {__t('archetyp-behawioralny-agent-persona-modeler-u5dqql')}</label>
                    <button
                      type="button"
                      onClick={() => setMode('personas')}
                      className="text-xs text-accent hover:underline cursor-pointer"
                    >
                      {__t('edytuj-szablony-yaml-rg1t7t')}</button>
                  </div>
                  <select aria-label={__t('archetyp-behawioralny-agent-persona-modeler-u5dqql')}
                    id="run-persona"
                    value={chosenPersonaSlug}
                    onChange={(e) => setChosenPersonaSlug(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-raised border border-line"
                  >
                    <option value="">
                      {__t('auto-inject-domyslny-hazgvl')}{personaReport?.activeDefaultPersona?.name ?? __t('conservative-debugger-dbajn7')})
                    </option>
                    {(personaReport?.archetypes ?? []).map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name} ({p.slug}){p.autoInjectInDojo ? ' [AUTO-INJECT]' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="run-provider" className="block text-xs font-medium text-ink">
                      {__t('dostawca-ai-inference-api-yo9wax')}</label>
                    <button
                      type="button"
                      onClick={() => onNavigate('inference')}
                      className="text-xs text-accent hover:underline cursor-pointer"
                    >
                      {__t('zarzadzaj-dostawcami-xgnq4o')}</button>
                  </div>
                  <select aria-label={__t('dostawca-ai-inference-api-yo9wax')}
                    id="run-provider"
                    value={selectedProviderId}
                    onChange={(e) => {
                      setSelectedProviderId(e.target.value)
                      setSelectedModel('')
                    }}
                    className="w-full px-3 py-2 text-sm rounded-md bg-raised border border-line"
                  >
                    <option value="">
                      {__t('domyslny-dostawca-rvks0e')}{inferenceProviders.find((p) => p.id === defaultProviderId)?.name ?? 'Gemini'})
                    </option>
                    {inferenceProviders
                      .filter((p) => p.enabled)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.defaultModel}
                          {!p.configured ? __t('brak-klucza-im84z9') : p.isDefault ? __t('domyslny-to4xm8') : ''}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="run-model" className="block text-xs font-medium text-ink mb-1">
                    {__t('model-opcjonalne-nadpisanie-wjaevq')}</label>
                  <input aria-label={__t('model-opcjonalne-nadpisanie-wjaevq')}
                    id="run-model"
                    type="text"
                    list="dojo-provider-models"
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    placeholder={activeSelectedProvider?.defaultModel || __t('domyslny-model-dostawcy-ao4su1')}
                    className="w-full px-3 py-2 text-sm font-mono rounded-md bg-raised border border-line"
                  />
                  <datalist id="dojo-provider-models">
                    {activeSelectedProvider && (
                      <>
                        <option value={activeSelectedProvider.defaultModel} />
                        {activeSelectedProvider.models
                          .filter((m) => m !== activeSelectedProvider.defaultModel)
                          .map((m) => (
                            <option key={m} value={m} />
                          ))}
                      </>
                    )}
                  </datalist>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label htmlFor="run-prompt" className="block text-xs font-medium text-ink">
                    {__t('polecenie-wejsciowe-zadania-4ggxu3')}</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={skillSuggestionLoading || !prompt.trim()}
                      onClick={() => void handleAnalyzeSkillSuggestions()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-accent text-ink hover:bg-accent-soft disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {skillSuggestionLoading
                        ? __t('skanowanie-universal-registry-uxauh5')
                        : __t('skill-suggestion-engine-universal-regist-dlpxp3')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('multimodal-drift')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-ok text-ink hover:bg-ok-soft whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      {__t('multi-modal-grounders-kamera-schowek-3ngypd')}{' '}</button>
                    <button
                      type="button"
                      disabled={optimizingPrompt || !prompt.trim()}
                      onClick={() => void handleOptimizeDraftPrompt()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-accent text-ink hover:bg-accent-soft disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {optimizingPrompt ? __t('analizowanie-sladow-fjdno1') : __t('optymalizuj-prompt-i-grupy-ze-vu88ti')}
                    </button>
                  </div>
                </div>
                <textarea aria-label={__t('polecenie-wejsciowe-zadania-4ggxu3')}
                  id="run-prompt"
                  rows={inlineOptimization ? 6 : 3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-raised border border-line"
                />
                {inlineOptimization && (
                  <div className="mt-2 p-3 rounded-md bg-raised border border-line text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-ink">
                        {__t('zastosowano-dyrektywy-trace-auto-optimizer-jet4td')}{inlineOptimization.result.appliedDirectives.length})
                      </p>
                      <button
                        type="button"
                        onClick={handleRevertInlineOptimization}
                        className="text-xs text-ink hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {__t('cofnij-do-oryginalu-93k2yl')}</button>
                    </div>
                    <p className="font-mono tabular-nums text-xs text-ink">
                      {__t('tokeny-i0bp01')}{' '}{inlineOptimization.result.optimization.estimatedTokensBefore.toLocaleString('pl-PL')} →{' '}
                      {inlineOptimization.result.optimization.estimatedTokensAfter.toLocaleString('pl-PL')} (
                      <span className="text-ok">
                        -{inlineOptimization.result.optimization.tokenSavingsPct}%
                      </span>
                      {__t('czas-r1np34')}{' '}{inlineOptimization.result.optimization.estimatedDurationMsBefore} →{' '}
                      {inlineOptimization.result.optimization.estimatedDurationMsAfter} ms (
                      <span className="text-ok">
                        -{inlineOptimization.result.optimization.speedupPct}%
                      </span>
                      {__t('kotwice-pamieci-lvwna3')}{' '}{inlineOptimization.result.matchedMemories.length}
                      {inlineOptimization.result.matchedSkill
                        ? ` · Skill: ${inlineOptimization.result.matchedSkill.slug} (${inlineOptimization.result.matchedSkill.similarityPct}%)`
                        : ''}
                    </p>
                    {inlineOptimization.result.matchedMemories.length > 0 && (
                      <p className="text-xs font-mono text-muted-ink truncate">
                        {__t('wstrzykniete-klucze-kxzdcg')}{' '}{inlineOptimization.result.matchedMemories.map((m) => m.key).join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div>
                  <label htmlFor="run-steps" className="block text-xs font-medium text-ink mb-1">
                    {__t('maksymalna-liczba-krokow-1-20-280pas')}</label>
                  <input aria-label={__t('maksymalna-liczba-krokow-1-20-280pas')}
                    id="run-steps"
                    type="number"
                    min={1}
                    max={20}
                    value={maxSteps}
                    onChange={(e) => setMaxSteps(Number.parseInt(e.target.value, 10) || 6)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-md bg-raised border border-line"
                  />
                </div>
                <div>
                  <label htmlFor="run-tokens" className="block text-xs font-medium text-ink mb-1">
                    {__t('budzet-tokenow-wyjsc-500-150000-atsna3')}</label>
                  <input aria-label={__t('budzet-tokenow-wyjsc-500-150000-atsna3')}
                    id="run-tokens"
                    type="number"
                    min={500}
                    max={150000}
                    step={1}
                    value={maxTokenBudget}
                    onChange={(e) => setMaxTokenBudget(Number.parseInt(e.target.value, 10) || 24000)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-md bg-raised border border-line"
                  />
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTplName(title || __t('wielokrokowy-przeplyw-dojo-ovvto6'))
                      setShowSaveTemplatePanel(true)
                      setMode('templates')
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    {__t('zapisz-jako-szablon-json-1tz1l0')}{' '}</button>
                  <button
                    type="button"
                    onClick={() => setShowNewForm(false)}
                    className="px-4 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                  >
                    {__t('anuluj-kr93jw')}</button>
                  <button
                    type="submit"
                    disabled={launching}
                    className="px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                  >
                    {launching ? __t('r130.queuing') : __t('uruchom-proces-e26ue6')}
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-line">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-ink">
                      {__t('dozwolone-grupy-narzedzi-mcp-w-n8avn8')}</p>
                    <p className="text-xs font-mono tabular-nums text-muted-ink">
                      {__t('aktywne-grupy-rtp9mh')}{' '}{selectedGroups.length} {__t('narzedzia-g1ovi4')}{' '}{schemaOverhead.selectedToolsCount} {__t('szacowany-narzut-schematu-5no68l')}{' '}
                      <span
                        className={
                          schemaOverhead.isHigh
                            ? 'text-warn font-semibold'
                            : 'text-ink'
                        }
                      >
                        ~{schemaOverhead.estimatedTokensPerTurn.toLocaleString('pl-PL')} {__t('tok-ture-8cocg8')}{' '}{schemaOverhead.isHigh ? __t('wysoki-narzut-rozwaz-zawezenie-grup-s5yerb') : ''}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyGroupPreset(['memory', 'skills', 'evolution'])}
                      className="px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {__t('minimalny-3-grupy-hlwvgg')}</button>
                    <button
                      type="button"
                      onClick={() => applyGroupPreset(['environment', 'files', 'memory', 'skills', 'sandbox', 'git'])}
                      className="px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {__t('audyt-sandbox-git-8o5pjb')}</button>
                    <button
                      type="button"
                      onClick={() =>
                        applyGroupPreset(['memory', 'skills', 'orchestrator', 'graph', 'tasks', 'handovers'])
                      }
                      className="px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {__t('orkiestracja-68fzqv')}</button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {toolGroups.map((g) => {
                    const checked = selectedGroups.includes(g.group)
                    return (
                      <button
                        key={g.group}
                        type="button"
                        onClick={() => toggleGroup(g.group)}
                        className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                          checked
                            ? 'bg-accent/15 border-accent text-accent'
                            : 'bg-raised border-line text-muted-ink'
                        }`}
                      >
                        {g.group} ({g.tools.length})
                      </button>
                    )
                  })}
                </div>
              </div>
            </form>
          )}

          {/* Dojo Skill Suggestion Engine (Universal Registry Unutilized MCP Tools & Skills) */}
          <div className="bg-surface border border-line rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Sparkles className="w-4 h-4 text-accent shrink-0" />
                  <span className="font-semibold text-ink">
                    {__t('dojo-skill-suggestion-engine-niewykorzystane-7n8b3t')}</span>
                  {skillSuggestionReport && (
                    <>
                      <span aria-hidden="true" className="text-muted-ink">·</span>
                      <span className="font-mono tabular-nums text-ok font-semibold">
                        +{skillSuggestionReport.recommendedDojoPatch.combinedSuccessRateLiftPct}{__t('prognozowany-wzrost-skutecznosci-2j9e3z')}{' '}</span>
                      <span aria-hidden="true" className="text-muted-ink">·</span>
                      <span className="font-mono tabular-nums text-muted-ink">
                        {skillSuggestionReport.suggestedMcpTools.length} {__t('sugerowanych-narzedzi-mcp-rpqa6o')}{' '}
                        {skillSuggestionReport.alreadyUtilizedMcpTools.length} {__t('juz-uzytych-v0rubs')}{' '}</span>
                    </>
                  )}
                </div>
                <p className="text-xs text-ink">
                  {__t('analizuje-opis-biezacego-zadania-dojo-a59wud')}</p>
                {suggestionError && <p role="alert" className="text-xs text-danger">{suggestionError}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={skillSuggestionLoading}
                  onClick={() =>
                    void handleAnalyzeSkillSuggestions(
                      selectedDetail?.run && !showNewForm
                        ? `${selectedDetail.run.title} — ${selectedDetail.run.prompt}`
                        : undefined,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${skillSuggestionLoading ? 'animate-spin' : ''}`} />
                  {skillSuggestionLoading ? __t('analizowanie-zadania-wiq0gh') : __t('analizuj-opis-zadania-z8kliw')}
                </button>
                {skillSuggestionReport && skillSuggestionReport.suggestedMcpTools.length > 0 && (
                  <button
                    type="button"
                    disabled={skillSuggestionApplying}
                    onClick={() => void handleApplySkillSuggestion()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {skillSuggestionApplying
                      ? __t('wdrazanie-sugestii-rt7i4l')
                      : __t('zastosuj-rekomendowany-pakiet-0-sukcesu-xaxwyn', { 0: skillSuggestionReport.recommendedDojoPatch.combinedSuccessRateLiftPct })}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSkillSuggestionPanel((v) => !v)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
                >
                  {showSkillSuggestionPanel ? __t('zwin-bl631v') : __t('rozwin-sugestie-up801h')}
                </button>
              </div>
            </div>

            {lastSkillSuggestionReceipt && (
              <div className="p-2.5 rounded-md bg-ok-soft/70 border border-ok text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <span className="font-semibold text-ok">
                    {__t('wdrozono-sugestie-universal-registry-xrfuym')}{' '}
                    <code className="font-mono">
                      {lastSkillSuggestionReceipt.adoptedSkillSlug ?? 'unutilized-mcp-tools'}
                    </code>{' '}
                    {__t('r130.estLift', { pct: lastSkillSuggestionReceipt.estimatedSuccessRateLiftPct })}
                  </span>
                  <p className="text-xs font-mono tabular-nums text-ok">
                    {__t('zaadoptowane-narzedzia-mcp-k1tyqg')}{' '}{lastSkillSuggestionReceipt.adoptedMcpTools.join(', ')} {__t('pokwitowanie-sha-256-iugyf1')}{' '}
                    {lastSkillSuggestionReceipt.receiptSha256.slice(0, 16)}…
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLastSkillSuggestionReceipt(null)}
                  className="text-xs text-ok underline cursor-pointer"
                >
                  {__t('ukryj-c7lkb2')}</button>
              </div>
            )}

            {showSkillSuggestionPanel && skillSuggestionReport && (
              <div className="pt-2 border-t border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-muted-ink">
                  <span>
                    {__t('wykryte-domeny-zadania-k7r1vi')}{' '}{skillSuggestionReport.detectedTaskDomains.join(', ')}
                  </span>
                  <span>
                    {__t('juz-uzyte-narzedzia-l4h34j')}{skillSuggestionReport.alreadyUtilizedMcpTools.length}):{' '}
                    {skillSuggestionReport.alreadyUtilizedMcpTools.length > 0
                      ? skillSuggestionReport.alreadyUtilizedMcpTools.slice(0, 6).join(', ')
                      : __t('brak-czysta-sesja-p48w3a')}
                  </span>
                </div>

                {/* Suggested Unutilized MCP Tools Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {skillSuggestionReport.suggestedMcpTools.map((toolSug) => (
                    <div
                      key={toolSug.toolName}
                      className="p-3 rounded-md bg-raised border border-line flex flex-col justify-between gap-2.5"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-col gap-1">
                          <div className="min-w-0">
                            <code className="break-words text-xs font-mono font-semibold text-accent">
                              {toolSug.toolName}
                            </code>
                            <span className="block text-micro font-mono text-muted-ink">
                              {__t('grupa-pydrny')}{' '}{toolSug.toolGroup} · skill: {toolSug.sourceSkillSlug}@{toolSug.sourceSkillSemver}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                            <span className="text-xs font-semibold text-ok block">
                              {toolSug.estimatedSuccessRateLiftPct > 0
                                ? <>+{toolSug.estimatedSuccessRateLiftPct}{__t('sukcesu-35jkct')}</>
                                : '—'}
                            </span>
                            <span className="text-micro text-muted-ink">
                              {__t('trafnosc-27ogcx')}{' '}{toolSug.relevanceScorePct}%
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-ink leading-relaxed">
                          {toolSug.whySuggested}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-line/80 flex items-center justify-between gap-2">
                        <span className="text-micro font-mono tabular-nums text-muted-ink">
                          {toolSug.usageCount === 0 ? '—' : (
                            <>{__t('hist-skutecznosc-75ild7')}{' '}{toolSug.historicalSuccessRatePct}{__t('oszczednosc-7mdof0')}{toolSug.tokensSavedSamples === 0 ? '—' : toolSug.avgTokensSaved} tok</>
                          )}
                        </span>
                        <button
                          type="button"
                          disabled={skillSuggestionApplying}
                          onClick={() =>
                            void handleApplySkillSuggestion({
                              skillSlug: toolSug.sourceSkillSlug,
                              toolNames: [toolSug.toolName],
                              injectDirectiveIntoPrompt: true,
                            })
                          }
                          className="px-2.5 py-1 text-xs font-medium rounded bg-accent/15 border border-accent/60 text-ink hover:bg-accent/25 whitespace-nowrap cursor-pointer"
                        >
                          {__t('dodaj-do-zadania-ahtvid')}</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Master-Detail Flow: Runs List -> Selected Run Lifecycle, Logs & Evidence */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="p-4 border-b border-line space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-muted-ink absolute left-3 top-2.5 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={__t('szukaj-po-tytule-id-lub-gznie7')}
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {ALL_STATUSES.map((st) => (
                    <button
                      key={st.value}
                      type="button"
                      onClick={() => setStatusFilter(st.value)}
                      className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer ${
                        statusFilter === st.value
                          ? 'bg-raised text-ink font-medium'
                          : 'text-ink hover:bg-raised'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <div className="p-4 space-y-2">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-14 rounded bg-raised animate-pulse" />
                  ))}
                </div>
              ) : error ? (
                <ListState
                  kind="error"
                  message={safeErrorMessage(error, __t('r352.error.none'))}
                  onAction={() => void loadRunsAndCatalog()}
                />
              ) : runs.length === 0 ? (
                <div className="p-6 text-xs text-muted-ink space-y-3">
                  <p>{__t('brak-uruchomionych-procesow-w-poligonie-m7p5a9')}</p>
                  <button
                    type="button"
                    onClick={() => setShowNewForm(true)}
                    className="px-3 py-1.5 rounded-md bg-accent text-on-accent font-medium cursor-pointer"
                  >
                    {__t('uruchom-pierwsze-zadanie-9s52kv')}</button>
                </div>
              ) : filteredRuns.length === 0 ? (
                <div className="p-6 text-xs text-muted-ink space-y-2">
                  <p>{__t('brak-procesow-pasujacych-do-aktualnego-me3eja')}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('')
                      setStatusFilter('all')
                    }}
                    className="text-accent underline cursor-pointer"
                  >
                    {__t('wyczysc-filtry-m0tqlz')}</button>
                </div>
              ) : (
                <div className="divide-y divide-line max-h-[600px] overflow-y-auto">
                  {filteredRuns.map((run) => {
                    const active = run.id === selectedRunId
                    return (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => {
                          setSelectedRunId(run.id)
                          setStickToBottom(true)
                        }}
                        className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                          active ? 'bg-accent-soft/70' : 'hover:bg-raised'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold line-clamp-1">{run.title}</p>
                          <span className="text-xs font-mono tabular-nums shrink-0 text-muted-ink">
                            {run.metricSource === 'simulation' ? __t('learning.sim.badge') : run.status}
                          </span>
                        </div>
                        <p className="text-xs text-muted-ink font-mono tabular-nums mt-1 truncate">
                          {run.id} {__t('kroki-r5nras')}{' '}{run.stepsUsed}/{run.maxSteps} · {run.tokensUsed} tok
                          {run.model ? ` · ${run.model}` : ''}
                        </p>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Selected Run Detail */}
            <div className="lg:col-span-7 space-y-4">
              {detailLoading && !selectedDetail ? (
                <div className="p-6 rounded-lg bg-surface border border-line space-y-3">
                  <div className="h-6 w-2/3 rounded bg-raised animate-pulse" />
                  <div className="h-4 w-1/2 rounded bg-raised animate-pulse" />
                  <div className="h-48 rounded bg-raised animate-pulse" />
                </div>
              ) : detailError && !selectedDetail ? (
                <div
                  role="alert"
                  className="p-6 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink space-y-3"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">{__t('blad-pobierania-szczegolow-i-dowodow-gt8xg2')}</p>
                      <p className="mt-1">{detailError}</p>
                    </div>
                  </div>
                  {selectedRunId && (
                    <button
                      type="button"
                      onClick={() => void loadRunDetail(selectedRunId, false)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-danger hover:bg-danger text-on-accent cursor-pointer"
                    >
                      {__t('ponow-ladowanie-szczegolow-d4ee87')}</button>
                  )}
                </div>
              ) : !selectedDetail ? (
                <div className="p-8 rounded-lg bg-surface border border-line text-sm text-muted-ink">
                  {__t('wybierz-uruchomienie-z-listy-po-plqk8i')}</div>
              ) : (
                <div className="bg-surface border border-line rounded-lg p-5 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-line">
                    <div className="space-y-1.5 min-w-0">
                      <h2 className="text-base font-semibold break-words">{selectedDetail.run.title}</h2>
                      {selectedDetail.run.metricSource === 'simulation' && <p className="text-sm text-warn">{__t('learning.sim.badge')}</p>}
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-muted-ink">
                        <span className="break-all">ID: {selectedDetail.run.id}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyTextSafe(selectedDetail.run.id)) {
                              setCopiedIdKey('runId')
                              setTimeout(() => setCopiedIdKey(null), 1500)
                            }
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-line text-xs hover:bg-raised cursor-pointer"
                          title={__t('kopiuj-pelne-id-uruchomienia-1zcscz')}
                        >
                          {copiedIdKey === 'runId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedIdKey === 'runId' ? __t('skopiowano-qkqmur') : __t('kopiuj-id-p3z9f0')}
                        </button>
                        <span aria-hidden="true">·</span>
                        <span className="break-all">{__t('sesja-bl52wj')}{' '}{selectedDetail.run.sessionId}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyTextSafe(selectedDetail.run.sessionId)) {
                              setCopiedIdKey('sessionId')
                              setTimeout(() => setCopiedIdKey(null), 1500)
                            }
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-line text-xs hover:bg-raised cursor-pointer"
                          title={__t('kopiuj-pelne-id-sesji-qeaf6y')}
                        >
                          {copiedIdKey === 'sessionId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedIdKey === 'sessionId' ? __t('skopiowano-qkqmur') : __t('kopiuj-sesje-f82rc7')}
                        </button>
                      </div>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        {__t('stan-op6x5p')}{' '}<strong className="text-ink">{selectedDetail.run.status}</strong> {__t('kroki-jr2xbe')}{' '}{selectedDetail.run.stepsUsed}/{selectedDetail.run.maxSteps} {__t('tokeny-wyjsc-as6pjw')}{' '}
                        {selectedDetail.run.tokensUsed}/{selectedDetail.run.maxTokenBudget} · {__t('r130.startedAtLabel')}{' '}
                        {formatTimestamp(selectedDetail.run.startedAt ?? selectedDetail.run.createdAt)}
                        {selectedDetail.run.skillSlug
                          ? ` · Skill: ${selectedDetail.run.skillSlug}@${selectedDetail.run.skillVersion ?? 'latest'}`
                          : ''}
                        {selectedDetail.run.personaName
                          ? __t('persona-yaml-0-1-mxm80f', { 0: selectedDetail.run.personaName, 1: selectedDetail.run.personaSlug })
                          : ''}
                        {selectedDetail.run.providerId || selectedDetail.run.model
                          ? ` · AI: ${selectedDetail.run.providerId ?? 'default'}${selectedDetail.run.model ? ` (${selectedDetail.run.model})` : ''}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowExportSessionReportModal(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                        title={__t('pobierz-raport-audytowy-sesji-dojo-g8pupo')}
                      >
                        <Download className="w-3.5 h-3.5" /> {__t('eksportuj-raport-pdf-md-xeie9z')}{' '}</button>

                      <button
                        type="button"
                        onClick={() => onNavigate('timeline', selectedDetail.run.sessionId)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-accent" /> {__t('os-czasu-d66yrj')}{' '}</button>

                      <button
                        type="button"
                        onClick={() => {
                          setProfilerRunId(selectedDetail.run.id)
                          setMode('profiler')
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5 text-accent" /> {__t('profiluj-przebieg-20vyoe')}{' '}</button>

                      <button
                        type="button"
                        onClick={() => setMode('multimodal-drift')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5 text-warn" /> {__t('drift-detector-3kcbj6')}{' '}</button>

                      <button
                        type="button"
                        onClick={() => void loadRunDetail(selectedDetail.run.id, false)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${detailLoading ? 'animate-spin' : ''}`} /> {__t('synchronizuj-j80eg5')}{' '}</button>

                      {['queued', 'running', 'awaiting_approval', 'cancelling'].includes(selectedDetail.run.status) && (
                        <button
                          type="button"
                          disabled={selectedDetail.run.status === 'cancelling'}
                          onClick={() => handleCancelRun(selectedDetail.run.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-danger hover:bg-danger text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5" />
                          {selectedDetail.run.status === 'cancelling' ? __t('zatrzymywanie-cancelling-xbo4t6') : __t('anuluj-proces-0kc16o')}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onNavigate('heatmap')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        <Flame className="w-3.5 h-3.5 text-warn" /> {__t('mapa-ciepla-uc4tic')}{' '}</button>

                      {['succeeded', 'failed', 'cancelled', 'timed_out'].includes(selectedDetail.run.status) && (
                        <button
                          type="button"
                          disabled={generatingReflection}
                          onClick={() => handleGenerateReflection(selectedDetail.run.sessionId)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {generatingReflection ? __t('analiza-z56q5n') : __t('refleksja-z-sesji-lqvbik')}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Separated Verification Status, Eval Assertions, Reflections & Spilled Artifacts Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-md bg-raised border border-line space-y-1">
                      <span className="text-muted-ink block">{__t('asercje-ewaluacyjne-eval-suite-t9k4ch')}</span>
                      {selectedDetail.evalRuns && selectedDetail.evalRuns.length > 0 ? (
                        <div>
                          <p
                            className={`font-mono font-semibold ${
                              selectedDetail.evalRuns[0]!.passed
                                ? 'text-ok'
                                : 'text-warn'
                            }`}
                          >
                            {selectedDetail.evalRuns[0]!.passed ? __t('verified-pass-gd92rm') : __t('assertion-fail-yv9lwl')} (
                            {selectedDetail.evalRuns[0]!.passedAssertions}/{selectedDetail.evalRuns[0]!.totalAssertions} {__t('asercji-igd8rt')}{' '}</p>
                          <p className="text-xs text-muted-ink truncate">
                            {__t('suite-89h073')}{' '}{selectedDetail.evalRuns[0]!.suiteName}
                          </p>
                        </div>
                      ) : (
                        <p className="font-mono text-ink">
                          {__t('brak-przypietego-benchmarku-uruchomienie-ad-1v7f7b')}</p>
                      )}
                    </div>

                    <div className="p-3 rounded-md bg-raised border border-line space-y-1">
                      <span className="text-muted-ink block">{__t('raporty-refleksji-i-weryfikacji-iy3pls')}</span>
                      {selectedDetail.reflections && selectedDetail.reflections.length > 0 ? (
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono font-semibold truncate">
                              {__t('waga-ntey9p')}{' '}{selectedDetail.reflections[0]!.severity} {__t('status-et0hdu')}{' '}
                              {selectedDetail.reflections[0]!.verificationStatus}
                            </p>
                            <p className="text-xs text-muted-ink font-mono">
                              {__t('pewnosc-etpwp4')}{' '}{selectedDetail.reflections[0]!.confidence} {__t('dowody-wbtpd0')}{' '}
                              {selectedDetail.reflections[0]!.evidence.length}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onNavigate('reflections', selectedDetail.reflections![0]!.id)}
                            className="text-accent hover:underline shrink-0 cursor-pointer"
                          >
                            {__t('otworz-tkhnrm')}</button>
                        </div>
                      ) : (
                        <p className="font-mono text-ink">
                          {__t('brak-raportu-uzyj-refleksja-z-acov36')}</p>
                      )}
                    </div>

                    <div className="p-3 rounded-md bg-raised border border-line space-y-1">
                      <span className="text-muted-ink block">{__t('dowody-i-artefakty-sha-256-csr08d')}</span>
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-mono font-semibold">
                          {selectedDetail.traces.length} {__t('sladow-2jc8fw')}{' '}{selectedDetail.artifacts?.length ?? 0} {__t('artefaktow-gr9j8p')}{' '}</p>
                        {selectedDetail.artifacts && selectedDetail.artifacts.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setEvidenceSubject({
                                title: __t('przelany-artefakt-0-3br7es', { 0: selectedDetail.artifacts![0]!.id }),
                                sessionId: selectedDetail.run.sessionId,
                                tool: selectedDetail.artifacts![0]!.tool,
                                artifactId: selectedDetail.artifacts![0]!.id,
                              })
                            }
                            className="inline-flex items-center gap-1 text-ok hover:underline shrink-0 cursor-pointer"
                          >
                            <FileCode2 className="w-3.5 h-3.5" /> {__t('artefakty-9ywcsy')}{' '}</button>
                        )}
                      </div>
                      <p className="text-xs text-muted-ink font-mono">
                        {__t('kroki-z-dowodem-qi7r5e')}{' '}{selectedDetail.run.steps.filter((s) => s.traceId || s.outputExcerpt).length}
                      </p>
                    </div>
                  </div>

                  {/* Signed Auto-Snapshot Checkpoint Banner when milestone recorded */}
                  {selectedDetail.snapshots && selectedDetail.snapshots.length > 0 && (
                    <div className="p-3 rounded-md bg-raised border border-line flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Lock className="w-4 h-4 text-ok shrink-0" />
                        <span className="truncate font-mono text-xs text-ink">
                          {__t('podpisany-auto-snapshot-ed25519-q2yvdt')}{' '}{selectedDetail.snapshots[0]!.id} · root{' '}
                          {selectedDetail.snapshots[0]!.envelope.stateRootHash.slice(0, 14)}…
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('workspace', selectedDetail.snapshots![0]!.id)}
                        className="text-xs font-medium text-accent hover:underline whitespace-nowrap cursor-pointer"
                      >
                        {__t('sprawdz-podpis-przywroc-bhagh6')}</button>
                    </div>
                  )}

                  {/* Inline Approval Gate if awaiting_approval */}
                  {selectedDetail.run.status === 'awaiting_approval' && selectedDetail.run.pendingApprovalId && (
                    <div className="p-4 rounded-md bg-warn-soft border border-warn space-y-3">
                      <div className="flex items-start gap-2.5">
                        <ShieldAlert className="w-5 h-5 text-warn shrink-0 mt-0.5" />
                        <div className="text-xs space-y-1">
                          <p className="font-semibold text-ink">
                            {__t('proces-wstrzymany-na-bramce-zgod-2zvlds')}{selectedDetail.run.pendingApprovalId})
                          </p>
                          {selectedDetail.approvals
                            .filter((a) => a.id === selectedDetail.run.pendingApprovalId)
                            .map((a) => (
                              <div key={a.id} className="space-y-1 text-ink">
                                <p>{a.reason}</p>
                                <p className="font-mono break-all">
                                  {__t('narzedzie-cscev3')}{' '}{a.tool} {__t('skrot-parametrow-vd45ez')}{' '}{a.paramsHash.slice(0, 16)} {__t('argumenty-mj6hlu')}{' '}{a.argsSummary}
                                </p>
                              </div>
                            ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleInlineApproval(selectedDetail.run.pendingApprovalId!, 'approved')}
                          className="px-3 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent cursor-pointer"
                        >
                          {__t('zatwierdz-i-wznow-wykonanie-sm4yig')}</button>
                        <button
                          type="button"
                          onClick={() => handleInlineApproval(selectedDetail.run.pendingApprovalId!, 'rejected')}
                          className="px-3 py-1.5 text-xs font-medium rounded-md bg-danger hover:bg-danger text-on-accent cursor-pointer"
                        >
                          {__t('odrzuc-wywolanie-narzedzia-4f72pn')}</button>
                      </div>
                    </div>
                  )}

                  {/* Error / Budget Exceeded Notice */}
                  {selectedDetail.run.errorReason && (
                    <div className="p-3.5 rounded-md bg-danger-soft border border-danger-soft text-xs text-ink flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          {__t('przyczyna-zatrzymania-uh5rvr')}{selectedDetail.run.budgetExceeded ? __t('przekroczono-limit-0-gea9s5', { 0: selectedDetail.run.budgetExceeded }) : ''}:
                        </p>
                        <p className="mt-0.5 break-words">{selectedDetail.run.errorReason}</p>
                      </div>
                    </div>
                  )}

                  {/* Prompt */}
                  <div className="p-3 rounded-md bg-raised border border-line text-xs">
                    <span className="font-semibold text-ink">{__t('zadanie-wejsciowe-kscpw5')}</span>
                    <span className="text-ink whitespace-pre-wrap">{selectedDetail.run.prompt}</span>
                  </div>

                  {/* Searchable & Copyable Step Log Stream */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-ink">
                        {__t('dziennik-krokow-procesu-i-material-lotfu9')}{filteredSteps.length})
                      </h3>
                      <div className="flex items-center gap-2">
                        <input
                          type="search"
                          value={stepSearch}
                          onChange={(e) => setStepSearch(e.target.value)}
                          placeholder={__t('filtruj-logi-4rbxww')}
                          className="px-2.5 py-1 text-xs rounded-md bg-raised border border-line"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const text = filteredSteps
                              .map((s) => `[#${s.index} ${s.ts}] ${s.title}\n${s.argsSummary ?? ''}\n${s.outputExcerpt ?? ''}`)
                              .join('\n---\n')
                            if (await copyTextSafe(text)) {
                              setCopiedLog(true)
                              setTimeout(() => setCopiedLog(false), 2000)
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
                        >
                          {copiedLog ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedLog ? __t('skopiowano-qkqmur') : __t('kopiuj-log-66rrx1')}
                        </button>
                      </div>
                    </div>

                    <div
                      ref={logContainerRef}
                      onScroll={handleLogScroll}
                      className="max-h-[400px] overflow-y-auto rounded-md bg-raised text-ink p-3.5 space-y-3 font-mono text-xs select-text"
                    >
                      {filteredSteps.length === 0 ? (
                        <p className="text-muted-ink">{__t('brak-zarejestrowanych-krokow-dla-biezacego-h3k00l')}</p>
                      ) : (
                        filteredSteps.map((step) => {
                          const stepArtifactIds = extractArtifactIdsFromText(step.outputExcerpt, step.argsSummary)
                          const correlatedTrace =
                            (step.traceId && selectedDetail.traces.find((t) => t.id === step.traceId)) ||
                            (step.tool && selectedDetail.traces.find((t) => t.tool === step.tool)) ||
                            null
                          return (
                            <div key={step.index} className="pb-2.5 border-b border-line-strong last:border-b-0 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-muted-ink">
                                <span>
                                  #{step.index} · {step.kind} · <strong className="text-ink">{step.title}</strong>
                                  {step.traceId ? __t('slad-0-otv5kg', { 0: step.traceId }) : ''}
                                </span>
                                <div className="flex min-w-0 flex-wrap items-center gap-2">
                                  <span className="tabular-nums">
                                    {step.durationMs !== undefined ? `${step.durationMs} ms · ` : ''}
                                    {step.tokens !== undefined ? `${step.tokens} tok · ` : ''}
                                    {step.ts.slice(11, 19)}
                                  </span>
                                  {(step.outputExcerpt || step.argsSummary || step.traceId || correlatedTrace) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEvidenceSubject({
                                          title: __t('krok-0-1-wiau9c', { 0: step.index, 1: step.title }),
                                          sessionId: selectedDetail.run.sessionId,
                                          traceId: step.traceId ?? correlatedTrace?.id ?? null,
                                          trace: correlatedTrace,
                                          stepIndex: step.index,
                                          tool: step.tool ?? correlatedTrace?.tool ?? null,
                                          status: step.kind === 'error' ? 'error' : 'ok',
                                          ts: step.ts,
                                          durationMs: step.durationMs ?? correlatedTrace?.durationMs ?? null,
                                          tokens: step.tokens ?? correlatedTrace?.tokens ?? null,
                                          argsText: step.argsSummary ?? correlatedTrace?.args ?? null,
                                          rawOutputOrExcerpt: step.outputExcerpt ?? null,
                                          errorText: step.kind === 'error' ? step.outputExcerpt : correlatedTrace?.error ?? null,
                                          truncated: step.truncated,
                                          artifactId: stepArtifactIds[0] ?? null,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-raised hover:bg-raised text-accent text-xs font-sans cursor-pointer"
                                    >
                                      <Eye className="w-3 h-3" />
                                      {step.truncated || stepArtifactIds.length > 0 ? __t('pelna-tresc-artefakt-wjnyfj') : __t('dowod-zx5yum')}
                                    </button>
                                  )}
                                </div>
                              </div>
                              {step.argsSummary && (
                                <pre tabIndex={0} className="mt-1 text-accent whitespace-pre-wrap break-all">
                                  args: {step.argsSummary}
                                </pre>
                              )}
                              {step.outputExcerpt && (
                                <pre tabIndex={0} className="mt-1 text-ink whitespace-pre-wrap break-words">
                                  {step.outputExcerpt}
                                  {step.truncated ? __t('wyjscie-skrocone-inline-kliknij-pelna-19bbmh') : ''}
                                </pre>
                              )}
                            </div>
                          )
                        })
                      )}
                    </div>

                    {!stickToBottom && (
                      <button
                        type="button"
                        onClick={() => {
                          setStickToBottom(true)
                          if (logContainerRef.current) {
                            logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight
                          }
                        }}
                        className="inline-flex items-center gap-1 text-xs text-accent hover:underline cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" /> {__t('wroc-do-najnowszych-zdarzen-8q165l')}{' '}</button>
                    )}
                  </div>

                  {/* Final AI Synthesis explicitly separated from Raw Trace Evidence */}
                  {selectedDetail.run.finalOutput && (
                    <div className="space-y-1.5 pt-2 border-t border-line">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-ink">
                          {__t('synteza-koncowa-agenta-interpretacja-modelu-5t7o1y')}</h3>
                        <button
                          type="button"
                          onClick={() =>
                            setEvidenceSubject({
                              title: __t('pelna-synteza-koncowa-0-k7dwsc', { 0: selectedDetail.run.id }),
                              sessionId: selectedDetail.run.sessionId,
                              tool: selectedDetail.run.model ?? 'final_answer',
                              status: selectedDetail.run.status,
                              ts: selectedDetail.run.finishedAt ?? selectedDetail.run.updatedAt,
                              tokens: selectedDetail.run.tokensUsed,
                              rawOutputOrExcerpt: selectedDetail.run.finalOutput,
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs text-accent hover:underline cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> {__t('widok-dedykowany-iii25k')}{' '}</button>
                      </div>
                      <div className="p-3.5 rounded-md bg-raised border border-line text-xs whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                        {selectedDetail.run.finalOutput}
                      </div>
                    </div>
                  )}

                  {/* Raw Protocol Traces with Full Inspector Action */}
                  <div className="space-y-1.5 pt-2 border-t border-line">
                    <h3 className="text-xs font-semibold text-ink">
                      {__t('powiazane-surowe-slady-protokolu-mcp-oiqk42')}{selectedDetail.traces.length})
                    </h3>
                    {selectedDetail.traces.length === 0 ? (
                      <p className="text-xs text-muted-ink">
                        {__t('brak-zarejestrowanych-surowych-sladow-protokolu-alepi9')}</p>
                    ) : (
                      <div className="max-h-52 overflow-y-auto divide-y divide-line border border-line rounded-md text-xs font-mono">
                        {selectedDetail.traces.map((tr) => (
                          <div
                            key={tr.id}
                            className="px-3 py-2 flex flex-wrap items-center justify-between gap-3 hover:bg-raised"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-ink">
                                  {tr.tool ?? tr.kind}
                                </span>
                                <span
                                  className={
                                    tr.status === 'error'
                                      ? 'text-danger font-semibold'
                                      : 'text-ok'
                                  }
                                >
                                  {tr.status}
                                </span>
                                <span className="text-muted-ink">{tr.id}</span>
                              </div>
                              {(tr.error || tr.args) && (
                                <p className="text-xs text-muted-ink truncate">
                                  {tr.error ? __t('blad-0-5uiqag', { 0: tr.error }) : `args: ${tr.args}`}
                                </p>
                              )}
                            </div>
                            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                              <span className="tabular-nums text-muted-ink">
                                {tr.durationMs ?? 0} ms · {tr.tokens ?? 0} tok
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setEvidenceSubject({
                                    title: __t('slad-protokolu-mcp-0-1-r3w0g7', { 0: tr.id, 1: tr.tool ?? tr.kind }),
                                    sessionId: tr.sessionId,
                                    traceId: tr.id,
                                    trace: tr,
                                    tool: tr.tool ?? tr.kind,
                                    status: tr.status,
                                    ts: tr.ts,
                                    durationMs: tr.durationMs ?? null,
                                    tokens: tr.tokens ?? null,
                                    argsText: tr.args ?? null,
                                    errorText: tr.error ?? null,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line font-sans text-xs text-accent hover:bg-raised cursor-pointer"
                              >
                                <Eye className="w-3 h-3" /> {__t('inspekcja-wapl67')}{' '}</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <TechnicalEvidenceModal
        subject={evidenceSubject}
        onClose={() => setEvidenceSubject(null)}
        onOpenTimeline={(sid) => onNavigate('timeline', sid)}
      />

      <SessionReportExportModal
        open={showExportSessionReportModal}
        onClose={() => setShowExportSessionReportModal(false)}
        selectedRunId={selectedRunId}
        availableRuns={runs}
      />
    </div>
  )
}
